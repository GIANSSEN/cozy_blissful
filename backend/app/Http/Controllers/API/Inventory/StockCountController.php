<?php

namespace App\Http\Controllers\API\Inventory;

use App\Exceptions\InventoryException;
use App\Http\Requests\Inventory\StockCountLinesRequest;
use App\Http\Resources\Inventory\StockCountResource;
use App\Models\InventoryItem;
use App\Models\StockCount;
use App\Models\StockCountLine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Physical stock counts: create (snapshots the system quantity), enter
 * counted quantities, submit, and — with approve-stock-counts — approve,
 * which posts one adjustment per non-zero variance. Approved counts are locked.
 */
class StockCountController extends InventoryController
{
    private const EPSILON = 0.0005;

    public function index(Request $request): JsonResponse
    {
        $request->validate(['status' => ['nullable', Rule::in(array_merge(StockCount::STATUSES, ['open']))]]);

        $page = StockCount::query()
            ->with(['counter:id,name', 'approver:id,name'])
            ->withCount([
                'lines',
                'lines as counted_count' => fn ($q) => $q->whereNotNull('counted_qty'),
                'lines as variance_count' => fn ($q) => $q->whereNotNull('variance')->where('variance', '!=', 0),
            ])
            ->when($request->status === 'open', fn ($q) => $q->whereIn('status', ['draft', 'submitted']))
            ->when($request->filled('status') && $request->status !== 'open', fn ($q) => $q->where('status', $request->status))
            ->orderByDesc('created_at')->orderByDesc('id')
            ->paginate($this->perPage($request));

        return response()->json([
            'data' => StockCountResource::collection($page->items()),
            'meta' => $this->meta($page),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $request->validate([
            'scope' => ['required', Rule::in(array_merge(['all'], InventoryItem::CATEGORIES))],
            'notes' => ['nullable', 'string', 'max:2000'],
        ]);

        $count = DB::transaction(function () use ($request) {
            $open = StockCount::whereIn('status', ['draft', 'submitted'])->lockForUpdate()->first();
            if ($open) {
                throw new InventoryException("{$open->count_no} is still open. Finish (approve or cancel) it before starting a new count.", 'scope');
            }

            $this->inventory->markExpiredBatches();
            $items = InventoryItem::query()->select('inventory_items.*')->withStock()
                ->where('is_active', true)
                ->when($request->scope !== 'all', fn ($q) => $q->where('category', $request->scope))
                ->orderBy('name')->get();
            if ($items->isEmpty()) {
                throw new InventoryException('There are no active items to count in this category.', 'scope');
            }

            $count = StockCount::create([
                'count_no'   => $this->nextNumber('CNT', 'stock_counts', 'count_no'),
                'status'     => 'draft',
                'scope'      => $request->scope,
                'counted_by' => $request->user()?->id,
                'notes'      => $request->notes,
            ]);
            foreach ($items as $item) {
                StockCountLine::create([
                    'stock_count_id' => $count->id,
                    'item_id'        => $item->id,
                    'system_qty'     => round((float) $item->on_hand, 3),
                ]);
            }

            return $count;
        });

        return response()->json([
            'message'     => "{$count->count_no} was started — " . $count->lines()->count() . ' items to count.',
            'stock_count' => $this->present($count),
        ], 201);
    }

    public function show(StockCount $stockCount): JsonResponse
    {
        return response()->json(['stock_count' => $this->present($stockCount)]);
    }

    /** Saves counted quantities. Drafts can be edited by counters; submitted counts only by approvers. */
    public function saveLines(StockCountLinesRequest $request, StockCount $stockCount): JsonResponse
    {
        DB::transaction(function () use ($request, $stockCount) {
            $count = StockCount::whereKey($stockCount->id)->lockForUpdate()->firstOrFail();
            $this->assertEditable($count, $request);

            $lines = StockCountLine::where('stock_count_id', $count->id)->get()->keyBy('id');
            foreach ($request->validated('lines') as $data) {
                $line = $lines->get((int) $data['id']);
                if (! $line) {
                    throw new InventoryException('A line does not belong to this count. Reload the page and try again.', 'lines');
                }
                $line->counted_qty = $data['counted_qty'] === null || $data['counted_qty'] === '' ? null : round((float) $data['counted_qty'], 3);
                $line->reason = trim(strip_tags((string) ($data['reason'] ?? ''))) ?: null;
                $line->save();
            }
            if ($request->has('notes')) {
                $count->update(['notes' => $request->notes]);
            }
        });

        return response()->json(['message' => 'Counts saved.', 'stock_count' => $this->present($stockCount->fresh())]);
    }

    public function submit(Request $request, StockCount $stockCount): JsonResponse
    {
        $count = DB::transaction(function () use ($stockCount) {
            $count = StockCount::whereKey($stockCount->id)->lockForUpdate()->firstOrFail();
            if ($count->status !== 'draft') {
                throw new InventoryException('Only a draft count can be submitted.', 'status');
            }
            if (! $count->lines()->whereNotNull('counted_qty')->exists()) {
                throw new InventoryException('Enter at least one counted quantity before submitting.', 'lines');
            }
            $count->update(['status' => 'submitted', 'submitted_at' => now()]);

            return $count;
        });

        return response()->json(['message' => "{$count->count_no} was submitted for approval.", 'stock_count' => $this->present($count)]);
    }

    /**
     * Posts one adjustment per counted line with a variance (reference = the
     * count), then locks the count. A shortage larger than what is on hand now
     * (stock was used after the snapshot) takes out only what is there.
     */
    public function approve(Request $request, StockCount $stockCount): JsonResponse
    {
        $user = $this->actor($request);

        [$count, $posted] = DB::transaction(function () use ($stockCount, $user) {
            $count = StockCount::whereKey($stockCount->id)->lockForUpdate()->firstOrFail();
            if ($count->status !== 'submitted') {
                throw new InventoryException($count->status === 'approved'
                    ? 'This count was already approved.'
                    : 'Submit the count before approving it.', 'status');
            }

            $posted = 0;
            $lines = StockCountLine::with('item')->where('stock_count_id', $count->id)->whereNotNull('variance')->get();
            foreach ($lines as $line) {
                $variance = (float) $line->variance;
                if (abs($variance) <= self::EPSILON || ! $line->item) {
                    continue;
                }
                $reason = "Stock count {$count->count_no}" . ($line->reason ? " — {$line->reason}" : '');
                if ($variance < 0) {
                    $available = $this->inventory->onHand($line->item);
                    $variance = -min(abs($variance), $available);
                    if (abs($variance) <= self::EPSILON) {
                        continue;
                    }
                }
                $this->inventory->adjust($line->item, $variance, $reason, $user, $count);
                $posted++;
            }

            $count->update(['status' => 'approved', 'approved_by' => $user?->id, 'approved_at' => now()]);

            return [$count, $posted];
        });

        return response()->json([
            'message'     => "{$count->count_no} was approved" . ($posted ? " — {$posted} " . ($posted === 1 ? 'adjustment' : 'adjustments') . ' posted.' : ' — no differences to post.'),
            'stock_count' => $this->present($count),
        ]);
    }

    public function cancel(StockCount $stockCount): JsonResponse
    {
        $count = DB::transaction(function () use ($stockCount) {
            $count = StockCount::whereKey($stockCount->id)->lockForUpdate()->firstOrFail();
            if (! $count->isEditable()) {
                throw new InventoryException('An approved or cancelled count cannot be cancelled.', 'status');
            }
            $count->update(['status' => 'cancelled']);

            return $count;
        });

        return response()->json(['message' => "{$count->count_no} was cancelled.", 'stock_count' => $this->present($count)]);
    }

    private function assertEditable(StockCount $count, Request $request): void
    {
        if ($count->status === 'draft') {
            return;
        }
        if ($count->status === 'submitted' && $request->user()?->hasPermission('approve-stock-counts')) {
            return;
        }
        throw new InventoryException(match ($count->status) {
            'submitted' => 'This count was submitted; only an approver can change it now.',
            'approved'  => 'This count was approved and is locked.',
            default     => 'This count was cancelled.',
        }, 'status');
    }

    private function present(StockCount $count): StockCountResource
    {
        $count->load(['counter:id,name', 'approver:id,name']);
        $count->setRelation('lines', StockCountLine::with('item')
            ->where('stock_count_id', $count->id)
            ->join('inventory_items', 'inventory_items.id', '=', 'stock_count_lines.item_id')
            ->orderBy('inventory_items.name')
            ->select('stock_count_lines.*')
            ->get());

        return new StockCountResource($count);
    }
}
