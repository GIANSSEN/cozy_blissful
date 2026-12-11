<?php

namespace App\Http\Resources\Inventory;

use App\Models\InventoryItem;
use App\Services\InventoryService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin InventoryItem
 *
 * Expects the item loaded with the withStock() scope (on_hand, expired_qty)
 * and, for the expiring flag, an `expiring_qty` column (see controller).
 */
class InventoryItemResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $onHand = InventoryService::qty($this->on_hand ?? 0);
        $perPurchase = max((float) $this->units_per_purchase, 0.001);
        $avg = (float) $this->cost_per_usage_unit;
        $reorder = (float) $this->reorder_point;
        $expiring = InventoryService::qty($this->expiring_qty ?? 0);

        return [
            'id'                  => $this->id,
            'sku'                 => $this->sku,
            'name'                => $this->name,
            'category'            => $this->category,
            'type'                => $this->type,
            'usage_unit'          => $this->usage_unit,
            'purchase_unit'       => $this->purchase_unit,
            'units_per_purchase'  => (float) $this->units_per_purchase,
            'cost_per_usage_unit' => $avg,
            'selling_price'       => $this->selling_price !== null ? (float) $this->selling_price : null,
            'reorder_point'       => $reorder,
            'par_level'           => (float) $this->par_level,
            'track_expiry'        => (bool) $this->track_expiry,
            'default_supplier_id' => $this->default_supplier_id,
            'supplier_name'       => $this->whenLoaded('supplier', fn () => $this->supplier?->name),
            'image_path'          => $this->image_path,
            'is_active'           => (bool) $this->is_active,
            'on_hand'             => $onHand,
            'on_hand_purchase'    => round($onHand / $perPurchase, 2),
            'expired_qty'         => InventoryService::qty($this->expired_qty ?? 0),
            'expiring_qty'        => $expiring,
            'stock_value'         => round($onHand * $avg, 2),
            'status'              => self::status($onHand, $reorder, $expiring),
            'updated_at'          => $this->updated_at?->toIso8601String(),
        ];
    }

    /** ok | low | out | expiring — "out" and "low" win over "expiring". */
    public static function status(float $onHand, float $reorderPoint, float $expiringQty = 0): string
    {
        if ($onHand <= 0) {
            return 'out';
        }
        if ($onHand <= $reorderPoint) {
            return 'low';
        }

        return $expiringQty > 0 ? 'expiring' : 'ok';
    }
}
