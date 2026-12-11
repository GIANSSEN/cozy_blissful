<?php

namespace App\Http\Controllers\API\Inventory;

use App\Exceptions\InventoryException;
use App\Http\Requests\Inventory\PurchaseOrderRequest;
use App\Http\Resources\Inventory\DeliveryResource;
use App\Http\Resources\Inventory\PurchaseOrderResource;
use App\Models\DeliveryLine;
use App\Models\InventoryItem;
use App\Models\PurchaseOrder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class PurchaseOrderController extends InventoryController
{
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'status'      => ['nullable', Rule::in(array_merge(PurchaseOrder::STATUSES, ['open']))],
            'supplier_id' => ['nullable', 'integer'],
            'search'      => ['nullable', 'string', 'max:60'],
        ]);

        $page = PurchaseOrder::query()
            ->select('purchase_orders.*')
            ->selectSub('SELECT COALESCE(SUM(qty_ordered * unit_cost), 0) FROM purchase_order_lines WHERE purchase_order_lines.purchase_order_id = purchase_orders.id', 'total')
            ->with('supplier:id,name')
            ->withCount('lines')
            ->when($request->status === 'open', fn ($q) => $q->whereIn('status', ['draft', 'ordered', 'partially_received']))
            ->when($request->filled('status') && $request->status !== 'open', fn ($q) => $q->where('status', $request->status))
            ->when($request->filled('supplier_id'), fn ($q) => $q->where('supplier_id', $request->integer('supplier_id')))
            ->when($request->filled('search'), fn ($q) => $q->whereRaw('LOWER(po_number) LIKE ?', [$this->like($request->search)]))
            ->orderByDesc('created_at')->orderByDesc('id')
            ->paginate($this->perPage($request));

        return response()->json([
            'data' => PurchaseOrderResource::collection($page->items()),
            'meta' => $this->meta($page),
        ]);
    }

    public function show(PurchaseOrder $purchaseOrder): JsonResponse
    {
        $purchaseOrder->load(['supplier', 'creator:id,name', 'lines.item', 'deliveries.lines', 'deliveries.receiver:id,name']);

        return response()->json([
            'purchase_order' => new PurchaseOrderResource($purchaseOrder),
            'deliveries'     => DeliveryResource::collection($purchaseOrder->deliveries),
        ]);
    }

    public function store(PurchaseOrderRequest $request): JsonResponse
    {
        $po = DB::transaction(function () use ($request) {
            $placeNow = $request->boolean('place_order');
            $po = PurchaseOrder::create([
                'po_number'     => $this->nextNumber('PO', 'purchase_orders', 'po_number'),
                'supplier_id'   => $request->supplier_id,
                'status'        => $placeNow ? 'ordered' : 'draft',
                'order_date'    => $placeNow ? now(config('inventory.timezone'))->toDateString() : null,
                'expected_date' => $request->expected_date,
                'notes'         => $request->notes,
                'created_by'    => $request->user()?->id,
            ]);
            $this->syncLines($po, $request->validated('lines'));

            return $po;
        });

        return response()->json([
            'message'        => "{$po->po_number} was " . ($po->status === 'ordered' ? 'placed.' : 'saved as a draft.'),
            'purchase_order' => new PurchaseOrderResource($po->load(['supplier', 'lines.item'])),
        ], 201);
    }

    /** Only a draft can be edited. */
    public function update(PurchaseOrderRequest $request, PurchaseOrder $purchaseOrder): JsonResponse
    {
        DB::transaction(function () use ($request, $purchaseOrder) {
            $po = PurchaseOrder::whereKey($purchaseOrder->id)->lockForUpdate()->firstOrFail();
            if ($po->status !== 'draft') {
                throw new InventoryException('Only a draft purchase order can be edited.', 'status');
            }
            $po->update([
                'supplier_id'   => $request->supplier_id,
                'expected_date' => $request->expected_date,
                'notes'         => $request->notes,
            ]);
            $this->syncLines($po, $request->validated('lines'));
        });

        return response()->json([
            'message'        => "{$purchaseOrder->po_number} was updated.",
            'purchase_order' => new PurchaseOrderResource($purchaseOrder->fresh()->load(['supplier', 'lines.item'])),
        ]);
    }

    public function markOrdered(PurchaseOrder $purchaseOrder): JsonResponse
    {
        $po = DB::transaction(function () use ($purchaseOrder) {
            $po = PurchaseOrder::whereKey($purchaseOrder->id)->lockForUpdate()->firstOrFail();
            if ($po->status !== 'draft') {
                throw new InventoryException('Only a draft can be placed as an order.', 'status');
            }
            if (! $po->lines()->exists()) {
                throw new InventoryException('Add at least one item before placing the order.', 'lines');
            }
            $po->update(['status' => 'ordered', 'order_date' => now(config('inventory.timezone'))->toDateString()]);

            return $po;
        });

        return response()->json([
            'message'        => "{$po->po_number} is now ordered.",
            'purchase_order' => new PurchaseOrderResource($po->load(['supplier', 'lines.item'])),
        ]);
    }

    /** A purchase order can be cancelled only while nothing has been received on it. */
    public function cancel(PurchaseOrder $purchaseOrder): JsonResponse
    {
        $po = DB::transaction(function () use ($purchaseOrder) {
            $po = PurchaseOrder::whereKey($purchaseOrder->id)->lockForUpdate()->firstOrFail();
            if (! in_array($po->status, ['draft', 'ordered'], true) || $po->hasReceivedAnything()) {
                throw new InventoryException(match ($po->status) {
                    'cancelled' => 'This purchase order is already cancelled.',
                    'received'  => 'This purchase order was fully received and cannot be cancelled.',
                    default     => 'Stock was already received on this order, so it cannot be cancelled.',
                }, 'status');
            }
            $po->update(['status' => 'cancelled']);

            return $po;
        });

        return response()->json([
            'message'        => "{$po->po_number} was cancelled.",
            'purchase_order' => new PurchaseOrderResource($po->load(['supplier', 'lines.item'])),
        ]);
    }

    /** Low-stock items with a suggested order quantity, grouped by default supplier. */
    public function lowStock(): JsonResponse
    {
        return response()->json(['groups' => $this->lowStockGroups()->values()]);
    }

    /**
     * Creates one draft purchase order per supplier from the low-stock list.
     * Optional item_ids limits it to those items. Items without a default
     * supplier are skipped and listed back.
     */
    public function fromLowStock(Request $request): JsonResponse
    {
        $request->validate([
            'item_ids'   => ['nullable', 'array'],
            'item_ids.*' => ['integer'],
        ]);
        $only = collect($request->input('item_ids', []))->map(fn ($id) => (int) $id);

        $groups = $this->lowStockGroups()->map(function ($group) use ($only) {
            if ($only->isNotEmpty()) {
                $group['items'] = collect($group['items'])->filter(fn ($i) => $only->contains($i['item_id']))->values()->all();
            }

            return $group;
        })->filter(fn ($g) => count($g['items']) > 0);

        $skipped = collect($groups->get('none')['items'] ?? [])->pluck('name')->values();
        $groups = $groups->except('none');
        if ($groups->isEmpty()) {
            throw new InventoryException($skipped->isNotEmpty()
                ? 'The low-stock items have no default supplier. Set one on each item first.'
                : 'Nothing is low on stock right now.', 'items');
        }

        $created = DB::transaction(function () use ($groups, $request) {
            return $groups->map(function ($group) use ($request) {
                $po = PurchaseOrder::create([
                    'po_number'   => $this->nextNumber('PO', 'purchase_orders', 'po_number'),
                    'supplier_id' => $group['supplier_id'],
                    'status'      => 'draft',
                    'notes'       => 'Created from the low-stock list.',
                    'created_by'  => $request->user()?->id,
                ]);
                $this->syncLines($po, collect($group['items'])->map(fn ($i) => [
                    'item_id'     => $i['item_id'],
                    'qty_ordered' => $i['suggested_qty'],
                    'unit_cost'   => $i['unit_cost'],
                ])->all());

                return $po->load(['supplier', 'lines.item']);
            })->values();
        });

        return response()->json([
            'message' => $created->count() === 1
                ? "Draft {$created->first()->po_number} was created."
                : $created->count() . ' draft purchase orders were created.',
            'purchase_orders' => PurchaseOrderResource::collection($created),
            'skipped_items'   => $skipped,
        ], 201);
    }

    /* ─────────────── helpers ─────────────── */

    /** @param array<int, array{item_id:int, qty_ordered:float|string, unit_cost:float|string}> $lines */
    private function syncLines(PurchaseOrder $po, array $lines): void
    {
        $po->lines()->delete();
        foreach ($lines as $line) {
            $po->lines()->create([
                'item_id'     => (int) $line['item_id'],
                'qty_ordered' => round((float) $line['qty_ordered'], 3),
                'unit_cost'   => round((float) $line['unit_cost'], 4),
            ]);
        }
    }

    /** @return Collection<string, array{supplier_id:int|null, supplier_name:string, items:array}> */
    private function lowStockGroups(): Collection
    {
        $this->inventory->markExpiredBatches();
        $items = InventoryItem::query()->select('inventory_items.*')->withStock()
            ->where('is_active', true)->lowStock()->with('supplier:id,name,is_active')->orderBy('name')->get();

        $lastCosts = DeliveryLine::query()
            ->whereIn('item_id', $items->pluck('id'))
            ->orderByDesc('id')
            ->get(['item_id', 'unit_cost'])
            ->unique('item_id')
            ->pluck('unit_cost', 'item_id');

        return $items->groupBy(fn ($i) => $i->supplier && $i->supplier->is_active ? (string) $i->default_supplier_id : 'none')
            ->map(function ($rows, $key) use ($lastCosts) {
                $supplier = $key === 'none' ? null : $rows->first()->supplier;

                return [
                    'supplier_id'   => $supplier?->id,
                    'supplier_name' => $supplier?->name ?? 'No default supplier',
                    'items'         => $rows->map(fn (InventoryItem $i) => [
                        'item_id'       => $i->id,
                        'sku'           => $i->sku,
                        'name'          => $i->name,
                        'usage_unit'    => $i->usage_unit,
                        'purchase_unit' => $i->purchase_unit,
                        'units_per_purchase' => (float) $i->units_per_purchase,
                        'on_hand'       => (float) $i->on_hand,
                        'reorder_point' => (float) $i->reorder_point,
                        'par_level'     => (float) $i->par_level,
                        'suggested_qty' => $this->inventory->suggestedOrderQty($i, (float) $i->on_hand),
                        'unit_cost'     => round((float) ($lastCosts[$i->id] ?? ((float) $i->cost_per_usage_unit * (float) $i->units_per_purchase)), 4),
                    ])->values()->all(),
                ];
            });
    }
}
