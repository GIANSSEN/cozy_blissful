<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Status flow: draft → ordered → partially_received → received, or
 * cancelled (only while nothing has been received).
 *
 * @property int $id
 * @property string $po_number
 * @property int $supplier_id
 * @property string $status
 * @property \Illuminate\Support\Carbon|null $order_date
 * @property \Illuminate\Support\Carbon|null $expected_date
 * @property string|null $notes
 * @property int|null $created_by
 */
class PurchaseOrder extends Model
{
    use Auditable;

    public const STATUSES = ['draft', 'ordered', 'partially_received', 'received', 'cancelled'];

    protected $fillable = ['po_number', 'supplier_id', 'status', 'order_date', 'expected_date', 'notes', 'created_by'];

    protected $casts = [
        'order_date'    => 'date',
        'expected_date' => 'date',
    ];

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class)->withTrashed();
    }

    public function lines(): HasMany
    {
        return $this->hasMany(PurchaseOrderLine::class);
    }

    public function deliveries(): HasMany
    {
        return $this->hasMany(Delivery::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function hasReceivedAnything(): bool
    {
        return $this->lines()->where('qty_received', '>', 0)->exists();
    }
}
