<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * @property int $id
 * @property string $name
 * @property string $description
 * @property string|null $image
 * @property int $discount_percent
 * @property \Illuminate\Support\Carbon $valid_from
 * @property \Illuminate\Support\Carbon $valid_to
 * @property string $status
 *
 * A promotional bundle of services sold at a percentage discount.
 * Prices are never stored: they always follow the live service prices.
 */
class Offer extends Model
{
    protected $fillable = ['name', 'description', 'image', 'discount_percent', 'valid_from', 'valid_to', 'status'];

    protected $casts = [
        'discount_percent' => 'integer',
        'valid_from'       => 'date',
        'valid_to'         => 'date',
    ];

    public function services(): BelongsToMany
    {
        return $this->belongsToMany(Service::class, 'offer_service');
    }

    public function originalPrice(): float
    {
        return round((float) $this->services->sum(fn ($s) => (float) $s->price), 2);
    }

    public function bundlePrice(): float
    {
        return round($this->originalPrice() * (100 - $this->discount_percent) / 100, 2);
    }

    /** active | scheduled | expired | inactive */
    public function state(): string
    {
        if ($this->status !== 'active') {
            return 'inactive';
        }
        $today = now()->startOfDay();
        if ($this->valid_from->gt($today)) {
            return 'scheduled';
        }
        if ($this->valid_to->lt($today)) {
            return 'expired';
        }

        return 'active';
    }
}
