<?php

namespace App\Http\Controllers\API\Inventory;

use App\Http\Resources\Inventory\InventoryItemResource;
use App\Models\Appointment;
use App\Models\InventoryBatch;
use App\Models\InventoryItem;
use App\Models\Service;
use App\Models\ServiceItemUsage;
use App\Models\StockMovement;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Inventory reports. Every report answers JSON (paginated) or, with
 * ?format=csv, a CSV download of all rows for the same filters.
 *
 * Filters: from, to (Y-m-d, salon time zone; default the last 30 days),
 * plus per report: type, item_id, category, supplier_id, days.
 */
class InventoryReportController extends InventoryController
{
    private const CSV_LIMIT = 50000;

    public function show(Request $request, string $report): Response
    {
        $request->validate([
            'from'        => ['nullable', 'date'],
            'to'          => ['nullable', 'date', 'after_or_equal:from'],
            'type'        => ['nullable', Rule::in(StockMovement::TYPES)],
            'item_id'     => ['nullable', 'integer'],
            'category'    => ['nullable', Rule::in(InventoryItem::CATEGORIES)],
            'supplier_id' => ['nullable', 'integer'],
            'days'        => ['nullable', 'integer', 'min:1', 'max:365'],
            'format'      => ['nullable', Rule::in(['json', 'csv'])],
        ]);
        $this->inventory->markExpiredBatches();

        $def = match ($report) {
            'valuation'           => $this->valuation($request),
            'ledger'              => $this->ledger($request),
            'usage-variance'      => $this->usageVariance($request),
            'service-cost'        => $this->serviceCost($request),
            'low-stock'           => $this->lowStock($request),
            'expiring'            => $this->expiring($request),
            'waste'               => $this->waste($request),
            'supplier-deliveries' => $this->supplierDeliveries($request),
        };

        if ($request->input('format') === 'csv') {
            return $this->csv($report, $def);
        }

        $perPage = $this->perPage($request);
        if ($def['query'] instanceof Builder) {
            $page = $def['query']->paginate($perPage);
            $rows = collect($page->items())->map($def['map'])->values();
            $meta = $this->meta($page);
        } else {
            /** @var Collection $all */
            $all = $def['rows'];
            $current = max(1, (int) $request->integer('page', 1));
            $rows = $all->forPage($current, $perPage)->values();
            $meta = [
                'current_page' => $current,
                'last_page'    => max(1, (int) ceil($all->count() / $perPage)),
                'per_page'     => $perPage,
                'total'        => $all->count(),
            ];
        }

        return response()->json([
            'report'  => $report,
            'columns' => collect($def['columns'])->map(fn ($label, $key) => ['key' => $key, 'label' => $label])->values(),
            'rows'    => $rows,
            'summary' => $def['summary'],
            'range'   => $def['range'] ?? null,
            'meta'    => $meta,
        ]);
    }

    /* ─────────────────────────── Reports ─────────────────────────── */

    /** Stock value (on hand × weighted-average cost) by category. */
    private function valuation(Request $request): array
    {
        $items = InventoryItem::query()->select('inventory_items.*')->withStock()
            ->where('is_active', true)
            ->when($request->filled('category'), fn ($q) => $q->where('category', $request->category))
            ->get();

        $rows = $items->groupBy('category')->map(function ($group, $category) {
            $value = $group->sum(fn ($i) => (float) $i->on_hand * (float) $i->cost_per_usage_unit);
            $expiredValue = $group->sum(fn ($i) => (float) $i->expired_qty * (float) $i->cost_per_usage_unit);

            return [
                'category'      => ucfirst($category),
                'items'         => $group->count(),
                'in_stock'      => $group->filter(fn ($i) => (float) $i->on_hand > 0)->count(),
                'stock_value'   => round($value, 2),
                'expired_value' => round($expiredValue, 2),
            ];
        })->sortByDesc('stock_value')->values();

        $total = round($rows->sum('stock_value'), 2);

        return [
            'columns' => ['category' => 'Category', 'items' => 'Items', 'in_stock' => 'In stock', 'stock_value' => 'Stock value (₱)', 'expired_value' => 'Expired, not written off (₱)'],
            'query'   => null,
            'rows'    => $rows->map(fn ($r) => $r + ['share_pct' => $total > 0 ? round($r['stock_value'] / $total * 100, 1) : 0]),
            'summary' => ['stock_value' => $total, 'expired_value' => round($rows->sum('expired_value'), 2), 'items' => $items->count()],
        ];
    }

    /** Every stock movement in the date range. */
    private function ledger(Request $request): array
    {
        [$from, $to, $range] = $this->range($request);

        $base = StockMovement::query()
            ->whereBetween('stock_movements.created_at', [$from, $to])
            ->when($request->filled('type'), fn ($q) => $q->where('stock_movements.type', $request->type))
            ->when($request->filled('item_id'), fn ($q) => $q->where('stock_movements.item_id', $request->integer('item_id')))
            ->when($request->filled('category'), fn ($q) => $q->whereHas('item', fn ($i) => $i->where('category', $request->category)));

        $totals = (clone $base)->selectRaw('COUNT(*) as n, COALESCE(SUM(CASE WHEN quantity > 0 THEN total_cost ELSE 0 END), 0) as cost_in, COALESCE(SUM(CASE WHEN quantity < 0 THEN total_cost ELSE 0 END), 0) as cost_out')->first();

        return [
            'columns' => [
                'date' => 'Date', 'item' => 'Item', 'sku' => 'SKU', 'type' => 'Type', 'quantity' => 'Quantity', 'unit' => 'Unit',
                'unit_cost' => 'Unit cost (₱)', 'total_cost' => 'Total cost (₱)', 'batch' => 'Batch', 'reference' => 'Reference',
                'reason' => 'Reason', 'user' => 'By',
            ],
            'query' => $base->with(['item:id,name,sku,usage_unit', 'batch:id,batch_no', 'user:id,name'])
                ->orderByDesc('stock_movements.created_at')->orderByDesc('stock_movements.id'),
            'map' => fn (StockMovement $m) => [
                'date'       => $this->local($m->created_at),
                'item'       => $m->item?->name,
                'sku'        => $m->item?->sku,
                'type'       => $m->type,
                'quantity'   => (float) $m->quantity,
                'unit'       => $m->item?->usage_unit,
                'unit_cost'  => (float) $m->unit_cost,
                'total_cost' => (float) $m->total_cost,
                'batch'      => $m->batch?->batch_no,
                'reference'  => $m->reference_type ? class_basename($m->reference_type) . ' #' . $m->reference_id : null,
                'reason'     => $m->reason,
                'user'       => $m->user?->name,
            ],
            'summary' => [
                'movements' => (int) ($totals->n ?? 0),
                'cost_in'   => round((float) ($totals->cost_in ?? 0), 2),
                'cost_out'  => round(abs((float) ($totals->cost_out ?? 0)), 2),
            ],
            'range' => $range,
        ];
    }

    /**
     * Expected use (recipes × bookings completed in the range) against what
     * the ledger shows, per item. Count adjustments reveal unrecorded use.
     */
    private function usageVariance(Request $request): array
    {
        [$from, $to, $range] = $this->range($request);

        $completed = Appointment::query()
            ->whereNotNull('inventory_deducted_at')
            ->whereBetween('inventory_deducted_at', [$from, $to])
            ->whereNotNull('service_id')
            ->selectRaw('service_id, COUNT(*) as n')
            ->groupBy('service_id')
            ->pluck('n', 'service_id');

        $expected = [];
        ServiceItemUsage::whereIn('service_id', $completed->keys())->get()
            ->each(function ($line) use (&$expected, $completed) {
                $expected[$line->item_id] = ($expected[$line->item_id] ?? 0) + (float) $line->quantity_per_service * (int) $completed[$line->service_id];
            });

        $moves = StockMovement::query()
            ->whereBetween('created_at', [$from, $to])
            ->whereIn('type', ['service_usage', 'reversal', 'adjustment_in', 'adjustment_out', 'waste', 'expired'])
            ->selectRaw("item_id,
                SUM(CASE WHEN type = 'service_usage' OR (type = 'reversal' AND reference_type = ?) THEN quantity ELSE 0 END) as used,
                SUM(CASE WHEN type IN ('adjustment_in', 'adjustment_out') THEN quantity ELSE 0 END) as adjusted,
                SUM(CASE WHEN type IN ('waste', 'expired') THEN quantity ELSE 0 END) as wasted", [(new Appointment())->getMorphClass()])
            ->groupBy('item_id')
            ->get()->keyBy('item_id');

        $ids = collect(array_keys($expected))->merge($moves->keys())->unique();
        $items = InventoryItem::withTrashed()->whereIn('id', $ids)
            ->when($request->filled('category'), fn ($q) => $q->where('category', $request->category))
            ->orderBy('name')->get();

        $rows = $items->map(function ($item) use ($expected, $moves) {
            /** @var InventoryItem $item */
            $m = $moves->get($item->id);
            $exp = round($expected[$item->id] ?? 0, 3);
            $used = round(-(float) ($m->used ?? 0), 3);
            $countAdj = round(-(float) ($m->adjusted ?? 0), 3); // + = stock missing beyond the recipes
            $actual = round($used + $countAdj, 3);
            $variance = round($actual - $exp, 3);

            return [
                'item'          => $item->name,
                'sku'           => $item->sku,
                'unit'          => $item->usage_unit,
                'expected_qty'  => $exp,
                'recorded_qty'  => $used,
                'adjusted_qty'  => $countAdj,
                'actual_qty'    => $actual,
                'variance_qty'  => $variance,
                'variance_pct'  => $exp > 0 ? round($variance / $exp * 100, 1) : null,
                'variance_cost' => round($variance * (float) $item->cost_per_usage_unit, 2),
                'waste_qty'     => round(-(float) ($m->wasted ?? 0), 3),
            ];
        })->sortByDesc(fn ($r) => abs($r['variance_cost']))->values();

        return [
            'columns' => [
                'item' => 'Item', 'sku' => 'SKU', 'unit' => 'Unit', 'expected_qty' => 'Expected (recipes)', 'recorded_qty' => 'Recorded use',
                'adjusted_qty' => 'Count adjustments', 'actual_qty' => 'Actual use', 'variance_qty' => 'Variance', 'variance_pct' => 'Variance %',
                'variance_cost' => 'Variance cost (₱)', 'waste_qty' => 'Waste / expired',
            ],
            'query'   => null,
            'rows'    => $rows,
            'summary' => [
                'bookings'      => (int) $completed->sum(),
                'variance_cost' => round($rows->sum('variance_cost'), 2),
            ],
            'range' => $range,
        ];
    }

    /** Product cost per completed service and the margin left. */
    private function serviceCost(Request $request): array
    {
        [$from, $to, $range] = $this->range($request);
        $morph = (new Appointment())->getMorphClass();

        $appointments = Appointment::query()
            ->where('status', 'Completed')
            ->whereNotNull('inventory_deducted_at')
            ->whereBetween('inventory_deducted_at', [$from, $to])
            ->whereNotNull('service_id')
            ->get(['id', 'service_id', 'amount_paid', 'inventory_shortfall']);

        $costs = StockMovement::query()
            ->where('reference_type', $morph)
            ->whereIn('reference_id', $appointments->pluck('id'))
            ->whereIn('type', ['service_usage', 'reversal'])
            ->selectRaw('reference_id, SUM(total_cost) as cost')
            ->groupBy('reference_id')
            ->pluck('cost', 'reference_id');

        $services = Service::whereIn('id', $appointments->pluck('service_id')->unique())->get()->keyBy('id');

        $rows = $appointments->groupBy('service_id')->map(function ($group, $serviceId) use ($costs, $services) {
            $service = $services->get($serviceId);
            $revenue = $group->sum(fn ($a) => (float) ($a->amount_paid ?? $service?->price ?? 0));
            $cost = $group->sum(fn ($a) => -(float) ($costs[$a->id] ?? 0));
            $n = $group->count();

            return [
                'service'          => $service?->name ?? 'Service #' . $serviceId,
                'bookings'         => $n,
                'revenue'          => round($revenue, 2),
                'product_cost'     => round($cost, 2),
                'cost_per_booking' => $n ? round($cost / $n, 2) : 0,
                'margin'           => round($revenue - $cost, 2),
                'margin_pct'       => $revenue > 0 ? round(($revenue - $cost) / $revenue * 100, 1) : null,
                'shortfalls'       => $group->where('inventory_shortfall', true)->count(),
            ];
        })->sortByDesc('bookings')->values();

        return [
            'columns' => [
                'service' => 'Service', 'bookings' => 'Bookings', 'revenue' => 'Revenue (₱)', 'product_cost' => 'Product cost (₱)',
                'cost_per_booking' => 'Cost / booking (₱)', 'margin' => 'Margin (₱)', 'margin_pct' => 'Margin %', 'shortfalls' => 'With shortfall',
            ],
            'query'   => null,
            'rows'    => $rows,
            'summary' => [
                'bookings'     => $rows->sum('bookings'),
                'revenue'      => round($rows->sum('revenue'), 2),
                'product_cost' => round($rows->sum('product_cost'), 2),
                'margin'       => round($rows->sum('margin'), 2),
            ],
            'range' => $range,
        ];
    }

    /** Items at or below their reorder point, with what to order. */
    private function lowStock(Request $request): array
    {
        $items = InventoryItem::query()->select('inventory_items.*')->withStock()
            ->where('is_active', true)->lowStock()
            ->when($request->filled('category'), fn ($q) => $q->where('category', $request->category))
            ->when($request->filled('supplier_id'), fn ($q) => $q->where('default_supplier_id', $request->integer('supplier_id')))
            ->with('supplier:id,name')
            ->orderByRaw(InventoryItem::onHandSql() . ' asc')->orderBy('name')
            ->get();

        $rows = $items->map(fn ($i) => [
            'item'          => $i->name,
            'sku'           => $i->sku,
            'status'        => InventoryItemResource::status((float) $i->on_hand, (float) $i->reorder_point),
            'on_hand'       => (float) $i->on_hand,
            'unit'          => $i->usage_unit,
            'reorder_point' => (float) $i->reorder_point,
            'par_level'     => (float) $i->par_level,
            'suggested_qty' => $this->inventory->suggestedOrderQty($i, (float) $i->on_hand),
            'purchase_unit' => $i->purchase_unit,
            'supplier'      => $i->supplier?->name,
        ])->values();

        return [
            'columns' => [
                'item' => 'Item', 'sku' => 'SKU', 'status' => 'Status', 'on_hand' => 'On hand', 'unit' => 'Unit',
                'reorder_point' => 'Reorder point', 'par_level' => 'Par level', 'suggested_qty' => 'Suggested order',
                'purchase_unit' => 'Purchase unit', 'supplier' => 'Supplier',
            ],
            'query'   => null,
            'rows'    => $rows,
            'summary' => ['low' => $rows->where('status', 'low')->count(), 'out' => $rows->where('status', 'out')->count()],
        ];
    }

    /** Batches expiring within N days (default 30) and expired batches not yet written off. */
    private function expiring(Request $request): array
    {
        $days = (int) $request->integer('days', (int) config('inventory.expiry_warning_days'));
        $until = now(config('inventory.timezone'))->addDays($days)->toDateString();

        $query = InventoryBatch::query()
            ->with('item:id,name,sku,usage_unit,category')
            ->where('qty_remaining', '>', 0)
            ->whereNotNull('expiry_date')
            ->where(fn ($q) => $q->where('status', 'expired')
                ->orWhere(fn ($w) => $w->where('status', 'active')->where('expiry_date', '<=', $until)))
            ->when($request->filled('category'), fn ($q) => $q->whereHas('item', fn ($i) => $i->where('category', $request->category)))
            ->orderBy('expiry_date')->orderBy('id');

        $value = (clone $query)->selectRaw('COALESCE(SUM(qty_remaining * unit_cost), 0) as v')->reorder()->value('v');
        $today = now(config('inventory.timezone'))->startOfDay();

        return [
            'columns' => [
                'item' => 'Item', 'sku' => 'SKU', 'batch' => 'Batch', 'expiry_date' => 'Expiry', 'days_left' => 'Days left',
                'status' => 'Status', 'qty' => 'Remaining', 'unit' => 'Unit', 'value' => 'Value (₱)',
            ],
            'query' => $query,
            'map'   => fn (InventoryBatch $b) => [
                'batch_id'    => $b->id,
                'item'        => $b->item?->name,
                'sku'         => $b->item?->sku,
                'batch'       => $b->batch_no,
                'expiry_date' => $b->expiry_date?->toDateString(),
                'days_left'   => (int) $today->diffInDays($b->expiry_date->copy()->startOfDay(), false),
                'status'      => $b->status,
                'qty'         => (float) $b->qty_remaining,
                'unit'        => $b->item?->usage_unit,
                'value'       => round((float) $b->qty_remaining * (float) $b->unit_cost, 2),
            ],
            'summary' => ['days' => $days, 'value' => round((float) $value, 2)],
        ];
    }

    /** Waste, expired write-offs and returns in the date range. */
    private function waste(Request $request): array
    {
        [$from, $to, $range] = $this->range($request);

        $base = StockMovement::query()
            ->whereIn('stock_movements.type', ['waste', 'expired', 'return_to_supplier'])
            ->whereBetween('stock_movements.created_at', [$from, $to])
            ->when($request->filled('type') && in_array($request->type, ['waste', 'expired', 'return_to_supplier'], true), fn ($q) => $q->where('stock_movements.type', $request->type))
            ->when($request->filled('category'), fn ($q) => $q->whereHas('item', fn ($i) => $i->where('category', $request->category)));

        $byType = (clone $base)->selectRaw('type, COALESCE(SUM(total_cost), 0) as cost')->groupBy('type')->pluck('cost', 'type');

        return [
            'columns' => [
                'date' => 'Date', 'item' => 'Item', 'type' => 'Type', 'quantity' => 'Quantity', 'unit' => 'Unit',
                'cost' => 'Cost (₱)', 'batch' => 'Batch', 'reason' => 'Reason', 'user' => 'By',
            ],
            'query' => $base->with(['item:id,name,usage_unit', 'batch:id,batch_no', 'user:id,name'])->orderByDesc('stock_movements.created_at')->orderByDesc('stock_movements.id'),
            'map'   => fn (StockMovement $m) => [
                'date'     => $this->local($m->created_at),
                'item'     => $m->item?->name,
                'type'     => $m->type,
                'quantity' => abs((float) $m->quantity),
                'unit'     => $m->item?->usage_unit,
                'cost'     => abs((float) $m->total_cost),
                'batch'    => $m->batch?->batch_no,
                'reason'   => $m->reason,
                'user'     => $m->user?->name,
            ],
            'summary' => [
                'waste'    => round(abs((float) ($byType['waste'] ?? 0)), 2),
                'expired'  => round(abs((float) ($byType['expired'] ?? 0)), 2),
                'returned' => round(abs((float) ($byType['return_to_supplier'] ?? 0)), 2),
            ],
            'range' => $range,
        ];
    }

    /** Deliveries per supplier in the date range. */
    private function supplierDeliveries(Request $request): array
    {
        [$from, $to, $range] = $this->range($request);

        $rows = DB::table('deliveries')
            ->join('suppliers', 'suppliers.id', '=', 'deliveries.supplier_id')
            ->leftJoin('delivery_lines', 'delivery_lines.delivery_id', '=', 'deliveries.id')
            ->whereBetween('deliveries.received_at', [$from, $to])
            ->when($request->filled('supplier_id'), fn ($q) => $q->where('deliveries.supplier_id', $request->integer('supplier_id')))
            ->groupBy('suppliers.id', 'suppliers.name', 'suppliers.lead_time_days')
            ->selectRaw('suppliers.name as supplier, suppliers.lead_time_days, COUNT(DISTINCT deliveries.id) as deliveries, COUNT(delivery_lines.id) as lines, COALESCE(SUM(delivery_lines.qty_received * delivery_lines.unit_cost), 0) as total, MAX(deliveries.received_at) as last_delivery')
            ->orderByDesc('total')
            ->get()
            ->map(fn ($r) => [
                'supplier'       => $r->supplier,
                'deliveries'     => (int) $r->deliveries,
                'lines'          => (int) $r->lines,
                'total'          => round((float) $r->total, 2),
                'last_delivery'  => $r->last_delivery ? $this->local(Carbon::parse($r->last_delivery)) : null,
                'lead_time_days' => (int) $r->lead_time_days,
            ]);

        return [
            'columns' => [
                'supplier' => 'Supplier', 'deliveries' => 'Deliveries', 'lines' => 'Lines', 'total' => 'Total (₱)',
                'last_delivery' => 'Last delivery', 'lead_time_days' => 'Lead time (days)',
            ],
            'query'   => null,
            'rows'    => $rows,
            'summary' => ['deliveries' => $rows->sum('deliveries'), 'total' => round($rows->sum('total'), 2)],
            'range'   => $range,
        ];
    }

    /* ─────────────────────────── Helpers ─────────────────────────── */

    /** @return array{0: Carbon, 1: Carbon, 2: array{from: string, to: string}} UTC bounds + the local dates */
    private function range(Request $request): array
    {
        $tz = config('inventory.timezone');
        $to = $request->filled('to') ? Carbon::parse($request->to, $tz) : now($tz);
        $from = $request->filled('from') ? Carbon::parse($request->from, $tz) : $to->copy()->subDays(29);

        return [
            $from->copy()->startOfDay()->utc(),
            $to->copy()->endOfDay()->utc(),
            ['from' => $from->toDateString(), 'to' => $to->toDateString()],
        ];
    }

    private function local(?Carbon $at): ?string
    {
        return $at?->copy()->timezone(config('inventory.timezone'))->format('Y-m-d H:i');
    }

    private function csv(string $report, array $def): StreamedResponse
    {
        $columns = $def['columns'];
        $file = 'inventory-' . $report . '-' . now(config('inventory.timezone'))->format('Ymd-His') . '.csv';

        return response()->streamDownload(function () use ($def, $columns) {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF"); // UTF-8 BOM so Excel shows ₱ correctly
            fputcsv($out, array_values($columns));

            $rows = $def['query'] instanceof Builder
                ? $def['query']->lazy(500)->take(self::CSV_LIMIT)->map($def['map'])
                : $def['rows'];

            foreach ($rows as $row) {
                fputcsv($out, array_map(fn ($key) => $this->cell($row[$key] ?? null), array_keys($columns)));
            }
            fclose($out);
        }, $file, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /** Guards against spreadsheet formula injection. */
    private function cell(mixed $value): string|int|float
    {
        if ($value === null) {
            return '';
        }
        if (is_bool($value)) {
            return $value ? 'yes' : 'no';
        }
        if (is_string($value) && $value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'" . $value;
        }

        return $value;
    }
}
