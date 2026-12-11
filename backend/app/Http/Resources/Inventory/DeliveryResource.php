<?php

namespace App\Http\Resources\Inventory;

use App\Models\Delivery;
use App\Models\DeliveryLine;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Delivery */
class DeliveryResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $lines = $this->relationLoaded('lines') ? $this->lines : null;

        return [
            'id'                  => $this->id,
            'delivery_no'         => $this->delivery_no,
            'supplier_id'         => $this->supplier_id,
            'supplier_name'       => $this->whenLoaded('supplier', fn () => $this->supplier?->name),
            'purchase_order_id'   => $this->purchase_order_id,
            'po_number'           => $this->whenLoaded('purchaseOrder', fn () => $this->purchaseOrder?->po_number),
            'delivery_receipt_no' => $this->delivery_receipt_no,
            'received_at'         => $this->received_at?->toIso8601String(),
            'received_by'         => $this->whenLoaded('receiver', fn () => $this->receiver?->name),
            'notes'               => $this->notes,
            'total'               => $lines ? round($lines->sum(fn ($l) => (float) $l->qty_received * (float) $l->unit_cost), 2) : ($this->total !== null ? round((float) $this->total, 2) : null),
            'lines_count'         => $lines ? $lines->count() : ($this->lines_count ?? null),
            'lines'               => $lines ? $lines->map(fn (DeliveryLine $l) => [
                'id'            => $l->id,
                'item_id'       => $l->item_id,
                'item_name'     => $l->item?->name,
                'item_sku'      => $l->item?->sku,
                'purchase_unit' => $l->item?->purchase_unit,
                'qty_received'  => (float) $l->qty_received,
                'unit_cost'     => (float) $l->unit_cost,
                'line_total'    => round((float) $l->qty_received * (float) $l->unit_cost, 2),
                'batch_no'      => $l->batch_no,
                'expiry_date'   => $l->expiry_date?->toDateString(),
                'over_delivery_reason' => $l->over_delivery_reason,
            ])->values() : null,
        ];
    }
}
