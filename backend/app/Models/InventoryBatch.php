<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * One lot of an item, in usage units. Only InventoryService changes
 * qty_remaining, always together with a stock_movements row.
 *
 * @property int $id
 * @property int $item_id
 * @property string|null $batch_no
 * @property \Illuminate\Support\Carbon|null $expiry_date
 * @property string $qty_received
 * @property string $qty_remaining
 * @property string $unit_cost
 * @property \Illuminate\Support\Carbon $received_at
 * @property int|null $delivery_line_id
 * @property string $status
 */
class InventoryBatch extends Model
{
    use Auditable;

    public const STATUSES = ['active', 'depleted', 'expired', 'written_off'];

    protected $fillable = [
        'item_id', 'batch_no', 'expiry_date', 'qty_received', 'qty_remaining', 'unit_cost',
        'received_at', 'delivery_line_id', 'status',
    ];

    protected $casts = [
        'expiry_date'   => 'date',
        'received_at'   => 'datetime',
        'qty_received'  => 'decimal:3',
        'qty_remaining' => 'decimal:3',
        'unit_cost'     => 'decimal:4',
    ];

    public function item(): BelongsTo
    {
        return $this->belongsTo(InventoryItem::class, 'item_id')->withTrashed();
    }

    public function deliveryLine(): BelongsTo
    {
        return $this->belongsTo(DeliveryLine::class);
    }

    public function movements(): HasMany
    {
        return $this->hasMany(StockMovement::class, 'batch_id');
    }
}
