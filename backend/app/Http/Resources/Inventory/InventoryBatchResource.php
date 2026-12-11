<?php

namespace App\Http\Resources\Inventory;

use App\Models\InventoryBatch;
use App\Services\InventoryService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin InventoryBatch */
class InventoryBatchResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $expiry = $this->expiry_date?->toDateString();
        $today = InventoryService::today();

        return [
            'id'            => $this->id,
            'item_id'       => $this->item_id,
            'batch_no'      => $this->batch_no,
            'expiry_date'   => $expiry,
            'days_to_expiry' => $expiry ? (int) now(config('inventory.timezone'))->startOfDay()->diffInDays($this->expiry_date->copy()->startOfDay(), false) : null,
            'is_expired'    => $expiry !== null && $expiry < $today,
            'qty_received'  => (float) $this->qty_received,
            'qty_remaining' => (float) $this->qty_remaining,
            'unit_cost'     => (float) $this->unit_cost,
            'value'         => round((float) $this->qty_remaining * (float) $this->unit_cost, 2),
            'received_at'   => $this->received_at?->toIso8601String(),
            'status'        => $this->status,
            'delivery_no'   => $this->whenLoaded('deliveryLine', fn () => $this->deliveryLine?->delivery?->delivery_no),
        ];
    }
}
