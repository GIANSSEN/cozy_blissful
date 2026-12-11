<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Status flow: draft → submitted → approved (locked), or cancelled.
 *
 * @property int $id
 * @property string $count_no
 * @property string $status
 * @property string $scope
 * @property int|null $counted_by
 * @property int|null $approved_by
 * @property \Illuminate\Support\Carbon|null $submitted_at
 * @property \Illuminate\Support\Carbon|null $approved_at
 * @property string|null $notes
 */
class StockCount extends Model
{
    use Auditable;

    public const STATUSES = ['draft', 'submitted', 'approved', 'cancelled'];

    protected $fillable = ['count_no', 'status', 'scope', 'counted_by', 'approved_by', 'submitted_at', 'approved_at', 'notes'];

    protected $casts = [
        'submitted_at' => 'datetime',
        'approved_at'  => 'datetime',
    ];

    public function lines(): HasMany
    {
        return $this->hasMany(StockCountLine::class);
    }

    public function counter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'counted_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function isEditable(): bool
    {
        return in_array($this->status, ['draft', 'submitted'], true);
    }
}
