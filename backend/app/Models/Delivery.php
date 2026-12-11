<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * @property int $id
 * @property string $delivery_no
 * @property int $supplier_id
 * @property int|null $purchase_order_id
 * @property string $delivery_receipt_no
 * @property \Illuminate\Support\Carbon $received_at
 * @property int|null $received_by
 * @property string|null $notes
 */
class Delivery extends Model
{
    use Auditable;

    protected $fillable = ['delivery_no', 'supplier_id', 'purchase_order_id', 'delivery_receipt_no', 'received_at', 'received_by', 'notes'];

    protected $casts = [
        'received_at' => 'datetime',
    ];

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class)->withTrashed();
    }

    public function purchaseOrder(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrder::class);
    }

    public function lines(): HasMany
    {
        return $this->hasMany(DeliveryLine::class);
    }

    public function receiver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'received_by');
    }
}
