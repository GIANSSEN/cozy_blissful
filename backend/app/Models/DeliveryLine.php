<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * Quantities and cost are in PURCHASE units; InventoryService::receive()
 * converts them to usage units when it creates the batch.
 *
 * @property int $id
 * @property int $delivery_id
 * @property int $item_id
 * @property int|null $purchase_order_line_id
 * @property string $qty_received
 * @property string $unit_cost
 * @property string|null $batch_no
 * @property \Illuminate\Support\Carbon|null $expiry_date
 * @property string|null $over_delivery_reason
 */
class DeliveryLine extends Model
{
    use Auditable;

    protected $fillable = [
        'delivery_id', 'item_id', 'purchase_order_line_id', 'qty_received', 'unit_cost',
        'batch_no', 'expiry_date', 'over_delivery_reason',
    ];

    protected $casts = [
        'qty_received' => 'decimal:3',
        'unit_cost'    => 'decimal:4',
        'expiry_date'  => 'date',
    ];

    public function delivery(): BelongsTo
    {
        return $this->belongsTo(Delivery::class);
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(InventoryItem::class, 'item_id')->withTrashed();
    }

    public function purchaseOrderLine(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrderLine::class);
    }

    public function batch(): HasOne
    {
        return $this->hasOne(InventoryBatch::class);
    }
}
