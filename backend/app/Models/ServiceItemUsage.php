<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One line of a service recipe: how much of an item one booking of the
 * service uses (in the item's usage unit).
 *
 * @property int $id
 * @property int $service_id
 * @property int $item_id
 * @property string $quantity_per_service
 * @property string|null $notes
 */
class ServiceItemUsage extends Model
{
    use Auditable;

    protected $fillable = ['service_id', 'item_id', 'quantity_per_service', 'notes'];

    protected $casts = [
        'quantity_per_service' => 'decimal:3',
    ];

    public function service(): BelongsTo
    {
        return $this->belongsTo(Service::class);
    }

    public function item(): BelongsTo
    {
        return $this->belongsTo(InventoryItem::class, 'item_id')->withTrashed();
    }
}
