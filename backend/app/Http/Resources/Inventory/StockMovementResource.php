<?php

namespace App\Http\Resources\Inventory;

use App\Models\Appointment;
use App\Models\Delivery;
use App\Models\StockCount;
use App\Models\StockMovement;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin StockMovement */
class StockMovementResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id'          => $this->id,
            'item_id'     => $this->item_id,
            'item_name'   => $this->whenLoaded('item', fn () => $this->item?->name),
            'item_sku'    => $this->whenLoaded('item', fn () => $this->item?->sku),
            'usage_unit'  => $this->whenLoaded('item', fn () => $this->item?->usage_unit),
            'batch_id'    => $this->batch_id,
            'batch_no'    => $this->whenLoaded('batch', fn () => $this->batch?->batch_no),
            'type'        => $this->type,
            'quantity'    => (float) $this->quantity,
            'unit_cost'   => (float) $this->unit_cost,
            'total_cost'  => (float) $this->total_cost,
            'reference'   => $this->referenceLabel(),
            'reason'      => $this->reason,
            'is_shortfall' => $this->reason === StockMovement::SHORTFALL,
            'user_name'   => $this->whenLoaded('user', fn () => $this->user?->name),
            'created_at'  => $this->created_at?->toIso8601String(),
        ];
    }

    private function referenceLabel(): ?string
    {
        if (! $this->reference_type) {
            return null;
        }
        $ref = $this->relationLoaded('reference') ? $this->reference : null;

        return match ($this->reference_type) {
            (new Appointment())->getMorphClass() => 'Booking #' . $this->reference_id,
            (new Delivery())->getMorphClass()    => $ref?->delivery_no ?? 'Delivery #' . $this->reference_id,
            (new StockCount())->getMorphClass()  => $ref?->count_no ?? 'Count #' . $this->reference_id,
            default => class_basename($this->reference_type) . ' #' . $this->reference_id,
        };
    }
}
