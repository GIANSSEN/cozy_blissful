<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * A product the spa stocks. Stock on hand is NOT a column: it is the sum of
 * the active batches' qty_remaining (see InventoryService::onHand and the
 * withStock() scope).
 *
 * @property int $id
 * @property string $sku
 * @property string $name
 * @property string $category
 * @property string $type
 * @property string $usage_unit
 * @property string $purchase_unit
 * @property string $units_per_purchase
 * @property string $cost_per_usage_unit
 * @property string|null $selling_price
 * @property string $reorder_point
 * @property string $par_level
 * @property bool $track_expiry
 * @property int|null $default_supplier_id
 * @property string|null $image_path
 * @property bool $is_active
 * @property float|null $on_hand        (withStock)
 * @property float|null $expired_qty    (withStock)
 */
class InventoryItem extends Model
{
    use Auditable, SoftDeletes;

    public const CATEGORIES  = ['massage', 'facial', 'nails', 'general', 'retail'];
    public const TYPES       = ['backbar', 'retail', 'both'];
    public const USAGE_UNITS = ['ml', 'g', 'pcs', 'application'];

    protected $fillable = [
        'sku', 'name', 'category', 'type', 'usage_unit', 'purchase_unit', 'units_per_purchase',
        'cost_per_usage_unit', 'selling_price', 'reorder_point', 'par_level', 'track_expiry',
        'default_supplier_id', 'image_path', 'is_active',
    ];

    protected $casts = [
        'units_per_purchase'  => 'decimal:3',
        'cost_per_usage_unit' => 'decimal:4',
        'selling_price'       => 'decimal:2',
        'reorder_point'       => 'decimal:3',
        'par_level'           => 'decimal:3',
        'track_expiry'        => 'boolean',
        'is_active'           => 'boolean',
    ];

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class, 'default_supplier_id')->withTrashed();
    }

    public function batches(): HasMany
    {
        return $this->hasMany(InventoryBatch::class, 'item_id');
    }

    public function movements(): HasMany
    {
        return $this->hasMany(StockMovement::class, 'item_id');
    }

    public function recipeLines(): HasMany
    {
        return $this->hasMany(ServiceItemUsage::class, 'item_id');
    }

    /** Adds on_hand (usable, active batches) and expired_qty (awaiting write-off) as columns. */
    public function scopeWithStock(Builder $query): Builder
    {
        return $query
            ->addSelect([
                'on_hand' => InventoryBatch::query()
                    ->selectRaw('COALESCE(SUM(qty_remaining), 0)')
                    ->whereColumn('inventory_batches.item_id', 'inventory_items.id')
                    ->where('status', 'active'),
                'expired_qty' => InventoryBatch::query()
                    ->selectRaw('COALESCE(SUM(qty_remaining), 0)')
                    ->whereColumn('inventory_batches.item_id', 'inventory_items.id')
                    ->where('status', 'expired'),
            ]);
    }

    /** Subquery for the usable on-hand quantity, for filters and ordering. */
    public static function onHandSql(): string
    {
        return "(SELECT COALESCE(SUM(b.qty_remaining), 0) FROM inventory_batches b WHERE b.item_id = inventory_items.id AND b.status = 'active')";
    }

    public function scopeLowStock(Builder $query): Builder
    {
        return $query->whereRaw(self::onHandSql() . ' <= inventory_items.reorder_point');
    }
}
