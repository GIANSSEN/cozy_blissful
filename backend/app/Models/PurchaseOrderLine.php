<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Quantities and cost are in PURCHASE units (bottles, boxes …).
 *
 * @property int $id
 * @property int $purchase_order_id
 * @property int $item_id
 * @property string $qty_ordered
 * @property string $unit_cost
 * @property string $qty_received
 */
class PurchaseOrderLine extends Model
{
    use Auditable;

    protected $fillable = ['purchase_order_id', 'item_id', 'qty_ordered', 'unit_cost', 'qty_received'];

    protected $casts = [
        'qty_ordered'  => 'decimal:3',
        'unit_cost'    => 'decimal:4',
        'qty_received' => 'decimal:3',
    ];

    public function purchaseOrder(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrder::class);
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(InventoryItem::class, 'item_id')->withTrashed();
    }

    public function remaining(): float
    {
        return max(round((float) $this->qty_ordered - (float) $this->qty_received, 3), 0.0);
    }
}
