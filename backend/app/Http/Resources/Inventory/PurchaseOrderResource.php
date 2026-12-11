<?php

namespace App\Http\Resources\Inventory;

use App\Models\PurchaseOrder;
use App\Models\PurchaseOrderLine;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin PurchaseOrder */
class PurchaseOrderResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $lines = $this->relationLoaded('lines') ? $this->lines : null;

        return [
            'id'            => $this->id,
            'po_number'     => $this->po_number,
            'supplier_id'   => $this->supplier_id,
            'supplier_name' => $this->whenLoaded('supplier', fn () => $this->supplier?->name),
            'status'        => $this->status,
            'order_date'    => $this->order_date?->toDateString(),
            'expected_date' => $this->expected_date?->toDateString(),
            'notes'         => $this->notes,
            'created_by'    => $this->whenLoaded('creator', fn () => $this->creator?->name),
            'created_at'    => $this->created_at?->toIso8601String(),
            'total'         => $lines ? round($lines->sum(fn ($l) => (float) $l->qty_ordered * (float) $l->unit_cost), 2) : ($this->total !== null ? round((float) $this->total, 2) : null),
            'lines_count'   => $lines ? $lines->count() : ($this->lines_count ?? null),
            'lines'         => $lines ? $lines->map(fn (PurchaseOrderLine $l) => [
                'id'            => $l->id,
                'item_id'       => $l->item_id,
                'item_name'     => $l->item?->name,
                'item_sku'      => $l->item?->sku,
                'purchase_unit' => $l->item?->purchase_unit,
                'usage_unit'    => $l->item?->usage_unit,
                'units_per_purchase' => (float) ($l->item?->units_per_purchase ?? 1),
                'track_expiry'  => (bool) ($l->item?->track_expiry ?? false),
                'qty_ordered'   => (float) $l->qty_ordered,
                'qty_received'  => (float) $l->qty_received,
                'qty_remaining' => $l->remaining(),
                'unit_cost'     => (float) $l->unit_cost,
                'line_total'    => round((float) $l->qty_ordered * (float) $l->unit_cost, 2),
            ])->values() : null,
        ];
    }
}
