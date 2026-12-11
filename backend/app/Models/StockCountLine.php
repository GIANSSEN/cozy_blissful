<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property int $stock_count_id
 * @property int $item_id
 * @property string $system_qty
 * @property string|null $counted_qty
 * @property string|null $variance
 * @property string|null $reason
 */
class StockCountLine extends Model
{
    use Auditable;

    protected $fillable = ['stock_count_id', 'item_id', 'system_qty', 'counted_qty', 'variance', 'reason'];

    protected $casts = [
        'system_qty'  => 'decimal:3',
        'counted_qty' => 'decimal:3',
        'variance'    => 'decimal:3',
    ];

    protected static function booted(): void
    {
        // variance is always derived, never typed in.
        static::saving(function (StockCountLine $line) {
            $line->variance = $line->counted_qty === null
                ? null
                : round((float) $line->counted_qty - (float) $line->system_qty, 3);
        });
    }

    public function stockCount(): BelongsTo
    {
        return $this->belongsTo(StockCount::class);
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(InventoryItem::class, 'item_id')->withTrashed();
    }
}
