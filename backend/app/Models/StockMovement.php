<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\MorphTo;
use LogicException;

/**
 * The inventory ledger. Rows are immutable: they can be created, never
 * updated or deleted. Corrections are new rows (adjustments or reversals).
 *
 * @property int $id
 * @property int $item_id
 * @property int|null $batch_id
 * @property string $type
 * @property string $quantity    signed, usage units
 * @property string $unit_cost
 * @property string $total_cost  signed like quantity
 * @property string|null $reference_type
 * @property int|null $reference_id
 * @property string|null $reason
 * @property int|null $user_id
 * @property \Illuminate\Support\Carbon $created_at
 */
class StockMovement extends Model
{
    use Auditable;

    public const UPDATED_AT = null;

    public const TYPES = [
        'delivery', 'service_usage', 'pos_sale', 'adjustment_in', 'adjustment_out',
        'waste', 'expired', 'return_to_supplier', 'reversal',
    ];

    /** Reason stored on the movement that records stock a service needed but the shelf did not have. */
    public const SHORTFALL = 'shortfall';

    protected $fillable = [
        'item_id', 'batch_id', 'type', 'quantity', 'unit_cost', 'total_cost',
        'reference_type', 'reference_id', 'reason', 'user_id', 'created_at',
    ];

    protected $casts = [
        'quantity'   => 'decimal:3',
        'unit_cost'  => 'decimal:4',
        'total_cost' => 'decimal:2',
        'created_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::updating(function () {
            throw new LogicException('Stock movements cannot be changed. Post an adjustment or a reversal instead.');
        });
        static::deleting(function () {
            throw new LogicException('Stock movements cannot be deleted. Post an adjustment or a reversal instead.');
        });
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(InventoryItem::class, 'item_id')->withTrashed();
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(InventoryBatch::class, 'batch_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function reference(): MorphTo
    {
        return $this->morphTo();
    }
}
