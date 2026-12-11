<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * @property int $id
 * @property string $name
 * @property string|null $contact_person
 * @property string|null $phone
 * @property string|null $email
 * @property string|null $address
 * @property int $lead_time_days
 * @property string|null $notes
 * @property bool $is_active
 */
class Supplier extends Model
{
    use Auditable, SoftDeletes;

    protected $fillable = ['name', 'contact_person', 'phone', 'email', 'address', 'lead_time_days', 'notes', 'is_active'];

    protected $casts = [
        'lead_time_days' => 'integer',
        'is_active'      => 'boolean',
    ];

    public function items(): HasMany
    {
        return $this->hasMany(InventoryItem::class, 'default_supplier_id');
    }

    public function purchaseOrders(): HasMany
    {
        return $this->hasMany(PurchaseOrder::class);
    }

    public function deliveries(): HasMany
    {
        return $this->hasMany(Delivery::class);
    }

    /** Whether any purchase order, delivery or item points at this supplier. */
    public function isReferenced(): bool
    {
        return $this->purchaseOrders()->exists()
            || $this->deliveries()->exists()
            || $this->items()->withTrashed()->exists();
    }
}
