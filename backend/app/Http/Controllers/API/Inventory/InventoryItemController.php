<?php

namespace App\Http\Controllers\API\Inventory;

use App\Exceptions\InventoryException;
use App\Http\Requests\Inventory\InventoryItemRequest;
use App\Http\Requests\Inventory\StockOutRequest;
use App\Http\Resources\Inventory\InventoryBatchResource;
use App\Http\Resources\Inventory\InventoryItemResource;
use App\Http\Resources\Inventory\StockMovementResource;
use App\Http\Resources\Inventory\SupplierResource;
use App\Models\InventoryBatch;
use App\Models\InventoryItem;
use App\Models\ServiceItemUsage;
use App\Models\StockMovement;
use App\Models\Supplier;
use App\Services\InventoryService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class InventoryItemController extends InventoryController
{
    /** Lookups for forms and pickers. */
    public function options(): JsonResponse
    {
        $items = $this->itemQuery()->where('is_active', true)->orderBy('name')->get();

        return response()->json([
            'categories'  => InventoryItem::CATEGORIES,
            'types'       => InventoryItem::TYPES,
            'usage_units' => InventoryItem::USAGE_UNITS,
            'movement_types' => StockMovement::TYPES,
            'suppliers'   => SupplierResource::collection(Supplier::where('is_active', true)->orderBy('name')->get()),
            'items'       => InventoryItemResource::collection($items),
            'expiry_warning_days' => (int) config('inventory.expiry_warning_days'),
        ]);
    }

    /** KPI strip: totals over active items. */
    public function summary(): JsonResponse
    {
        $this->inventory->markExpiredBatches();
        $items = $this->itemQuery()->where('is_active', true)->get();

        $low = $out = $expiring = 0;
        $value = 0.0;
        foreach ($items as $item) {
            $onHand = (float) $item->on_hand;
            $status = InventoryItemResource::status($onHand, (float) $item->reorder_point, (float) $item->expiring_qty);
            $out += $status === 'out' ? 1 : 0;
            $low += $status === 'low' ? 1 : 0;
            $expiring += (float) $item->expiring_qty > 0 ? 1 : 0;
            $value += $onHand * (float) $item->cost_per_usage_unit;
        }

        return response()->json([
            'total_items'   => $items->count(),
            'low_stock'     => $low,
            'out_of_stock'  => $out,
            'expiring'      => $expiring,
            'expired_batches' => InventoryBatch::where('status', 'expired')->where('qty_remaining', '>', 0)->count(),
            'stock_value'   => round($value, 2),
            'expiry_warning_days' => (int) config('inventory.expiry_warning_days'),
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'search'      => ['nullable', 'string', 'max:100'],
            'category'    => ['nullable', Rule::in(InventoryItem::CATEGORIES)],
            'type'        => ['nullable', Rule::in(InventoryItem::TYPES)],
            'status'      => ['nullable', Rule::in(['ok', 'low', 'out', 'expiring'])],
            'supplier_id' => ['nullable', 'integer'],
            'active'      => ['nullable', Rule::in(['1', '0', 'all'])],
            'sort'        => ['nullable', Rule::in(['name', 'sku', 'on_hand', 'category', 'updated_at'])],
            'dir'         => ['nullable', Rule::in(['asc', 'desc'])],
        ]);
        $this->inventory->markExpiredBatches();

        $onHand = InventoryItem::onHandSql();
        $query = $this->itemQuery()
            ->when($request->filled('search'), fn (Builder $q) => $q->where(fn ($w) => $w
                ->whereRaw('LOWER(inventory_items.name) LIKE ?', [$this->like($request->search)])
                ->orWhereRaw('LOWER(inventory_items.sku) LIKE ?', [$this->like($request->search)])))
            ->when($request->filled('category'), fn ($q) => $q->where('category', $request->category))
            ->when($request->filled('type'), fn ($q) => $q->where('type', $request->type))
            ->when($request->filled('supplier_id'), fn ($q) => $q->where('default_supplier_id', $request->integer('supplier_id')))
            ->when(($request->input('active', '1')) !== 'all', fn ($q) => $q->where('is_active', $request->input('active', '1') === '1'));

        match ($request->input('status')) {
            'out'      => $query->whereRaw("{$onHand} <= 0"),
            'low'      => $query->whereRaw("{$onHand} > 0")->whereRaw("{$onHand} <= inventory_items.reorder_point"),
            'ok'       => $query->whereRaw("{$onHand} > inventory_items.reorder_point"),
            'expiring' => $query->whereExists($this->expiringBatches()),
            default    => null,
        };

        $dir = $request->input('dir', 'asc');
        match ($request->input('sort', 'name')) {
            'on_hand' => $query->orderByRaw("{$onHand} {$dir}"),
            'sku'     => $query->orderBy('sku', $dir),
            'category' => $query->orderBy('category', $dir)->orderBy('name'),
            'updated_at' => $query->orderBy('inventory_items.updated_at', $dir),
            default   => $query->orderBy('name', $dir),
        };

        $page = $query->paginate($this->perPage($request));

        return response()->json([
            'data' => InventoryItemResource::collection($page->items()),
            'meta' => $this->meta($page),
        ]);
    }

    public function show(InventoryItem $item): JsonResponse
    {
        $this->inventory->markExpiredBatches($item->id);
        $item = $this->itemQuery()->whereKey($item->id)->firstOrFail();

        $batches = InventoryBatch::with('deliveryLine.delivery')
            ->where('item_id', $item->id)
            ->orderByRaw("CASE WHEN status IN ('active', 'expired') AND qty_remaining > 0 THEN 0 ELSE 1 END")
            ->orderByRaw('CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END')
            ->orderBy('expiry_date')
            ->orderByDesc('received_at')
            ->limit(50)
            ->get();

        $recipes = ServiceItemUsage::with('service:id,name,price')->where('item_id', $item->id)->get()
            ->filter(fn ($r) => $r->service)
            ->map(fn ($r) => [
                'service_id'   => $r->service_id,
                'service_name' => $r->service->name,
                'quantity'     => (float) $r->quantity_per_service,
            ])->values();

        return response()->json([
            'item'    => new InventoryItemResource($item),
            'batches' => InventoryBatchResource::collection($batches),
            'used_in' => $recipes,
            'suggested_order_qty' => $this->inventory->suggestedOrderQty($item, (float) $item->on_hand),
        ]);
    }

    public function store(InventoryItemRequest $request): JsonResponse
    {
        $item = InventoryItem::create($request->itemData());

        return response()->json([
            'message' => "{$item->name} was added.",
            'item'    => new InventoryItemResource($this->itemQuery()->whereKey($item->id)->first()),
        ], 201);
    }

    public function update(InventoryItemRequest $request, InventoryItem $item): JsonResponse
    {
        $data = $request->itemData();
        if ($data['usage_unit'] !== $item->usage_unit && $item->movements()->exists()) {
            throw new InventoryException('The usage unit cannot change once the item has stock history. Create a new item instead.', 'usage_unit');
        }
        $item->update($data);

        return response()->json([
            'message' => "{$item->name} was updated.",
            'item'    => new InventoryItemResource($this->itemQuery()->whereKey($item->id)->first()),
        ]);
    }

    public function toggleStatus(InventoryItem $item): JsonResponse
    {
        $item->update(['is_active' => ! $item->is_active]);

        return response()->json([
            'message' => $item->is_active ? "{$item->name} is active again." : "{$item->name} was deactivated. Its history is kept.",
            'item'    => new InventoryItemResource($this->itemQuery()->whereKey($item->id)->first()),
        ]);
    }

    public function movements(Request $request, InventoryItem $item): JsonResponse
    {
        $request->validate([
            'type' => ['nullable', Rule::in(StockMovement::TYPES)],
            'from' => ['nullable', 'date'],
            'to'   => ['nullable', 'date', 'after_or_equal:from'],
        ]);

        $page = StockMovement::with(['batch:id,batch_no', 'user:id,name', 'reference'])
            ->where('item_id', $item->id)
            ->when($request->filled('type'), fn ($q) => $q->where('type', $request->type))
            ->when($request->filled('from'), fn ($q) => $q->where('created_at', '>=', \Carbon\Carbon::parse($request->from, config('inventory.timezone'))->startOfDay()->utc()))
            ->when($request->filled('to'), fn ($q) => $q->where('created_at', '<', \Carbon\Carbon::parse($request->to, config('inventory.timezone'))->addDay()->startOfDay()->utc()))
            ->orderByDesc('created_at')->orderByDesc('id')
            ->paginate($this->perPage($request, 20));

        return response()->json([
            'data' => StockMovementResource::collection($page->items()),
            'meta' => $this->meta($page),
        ]);
    }

    public function adjust(StockOutRequest $request, InventoryItem $item): JsonResponse
    {
        $qty = (float) $request->quantity * ($request->direction === 'out' ? -1 : 1);
        $this->inventory->adjust($item, $qty, $request->reason, $this->actor($request), null, $request->expiry_date, $request->batch_no);

        return $this->itemResponse($item, $request->direction === 'out' ? 'Stock taken out.' : 'Stock added.');
    }

    public function writeOff(StockOutRequest $request, InventoryBatch $batch): JsonResponse
    {
        $this->inventory->writeOff($batch, (float) $request->quantity, $request->type, $request->reason, $this->actor($request));

        return $this->itemResponse($batch->item, 'Stock written off.');
    }

    public function returnToSupplier(StockOutRequest $request, InventoryBatch $batch): JsonResponse
    {
        $this->inventory->returnToSupplier($batch, (float) $request->quantity, $request->reason, $this->actor($request));

        return $this->itemResponse($batch->item, 'Return to supplier recorded.');
    }

    /* ─────────────── helpers ─────────────── */

    private function itemResponse(InventoryItem $item, string $message): JsonResponse
    {
        return response()->json([
            'message' => $message,
            'item'    => new InventoryItemResource($this->itemQuery()->whereKey($item->id)->first()),
        ]);
    }

    /** Items with on_hand, expired_qty and expiring_qty columns and the supplier. */
    private function itemQuery(): Builder
    {
        [$today, $until] = $this->expiryWindow();

        return InventoryItem::query()
            ->select('inventory_items.*')
            ->withStock()
            ->addSelect(['expiring_qty' => InventoryBatch::query()
                ->selectRaw('COALESCE(SUM(qty_remaining), 0)')
                ->whereColumn('inventory_batches.item_id', 'inventory_items.id')
                ->where('status', 'active')
                ->whereNotNull('expiry_date')
                ->whereBetween('expiry_date', [$today, $until])])
            ->with('supplier:id,name');
    }

    private function expiringBatches(): \Closure
    {
        [$today, $until] = $this->expiryWindow();

        return fn ($q) => $q->selectRaw('1')->from('inventory_batches')
            ->whereColumn('inventory_batches.item_id', 'inventory_items.id')
            ->where('status', 'active')
            ->where('qty_remaining', '>', 0)
            ->whereNotNull('expiry_date')
            ->whereBetween('expiry_date', [$today, $until]);
    }

    /** @return array{0: string, 1: string} */
    private function expiryWindow(): array
    {
        $today = InventoryService::today();

        return [$today, now(config('inventory.timezone'))->addDays((int) config('inventory.expiry_warning_days'))->toDateString()];
    }
}
