<?php

namespace App\Http\Resources\Inventory;

use App\Models\StockCount;
use App\Models\StockCountLine;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin StockCount */
class StockCountResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $lines = $this->relationLoaded('lines') ? $this->lines : null;

        return [
            'id'           => $this->id,
            'count_no'     => $this->count_no,
            'status'       => $this->status,
            'scope'        => $this->scope,
            'counted_by'   => $this->whenLoaded('counter', fn () => $this->counter?->name),
            'approved_by'  => $this->whenLoaded('approver', fn () => $this->approver?->name),
            'submitted_at' => $this->submitted_at?->toIso8601String(),
            'approved_at'  => $this->approved_at?->toIso8601String(),
            'notes'        => $this->notes,
            'created_at'   => $this->created_at?->toIso8601String(),
            'lines_count'  => $lines ? $lines->count() : ($this->lines_count ?? null),
            'counted_count' => $lines ? $lines->whereNotNull('counted_qty')->count() : ($this->counted_count ?? null),
            'variance_count' => $lines ? $lines->filter(fn ($l) => $l->variance !== null && abs((float) $l->variance) > 0.0005)->count() : ($this->variance_count ?? null),
            'lines'        => $lines ? $lines->map(fn (StockCountLine $l) => [
                'id'          => $l->id,
                'item_id'     => $l->item_id,
                'item_name'   => $l->item?->name,
                'item_sku'    => $l->item?->sku,
                'category'    => $l->item?->category,
                'usage_unit'  => $l->item?->usage_unit,
                'cost_per_usage_unit' => (float) ($l->item?->cost_per_usage_unit ?? 0),
                'system_qty'  => (float) $l->system_qty,
                'counted_qty' => $l->counted_qty !== null ? (float) $l->counted_qty : null,
                'variance'    => $l->variance !== null ? (float) $l->variance : null,
                'reason'      => $l->reason,
            ])->values() : null,
        ];
    }
}
