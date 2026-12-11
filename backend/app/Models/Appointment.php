<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

use App\Traits\Auditable;

class Appointment extends Model
{
    use HasFactory, Auditable;

    protected $fillable = [
        'client_id',
        'therapist_id',
        'service_id',
        'datetime',
        'status',
        'notes',
        'booking_group_id',
        'payment_status',
        'payment_method',
        'paymongo_session_id',
        'checkout_started_at',
        'amount_paid',
        'paid_at',
        'service_type',
        'client_address',
        'reminder_24h_sent_at',
        'reminder_2h_sent_at',
    ];

    protected $casts = [
        'datetime' => 'datetime',
        'paid_at' => 'datetime',
        'checkout_started_at' => 'datetime',
        'amount_paid' => 'decimal:2',
        'inventory_deducted_at' => 'datetime',
        'inventory_shortfall' => 'boolean',
    ];

    /**
     * Restrict to appointments on a single calendar day.
     *
     * Uses a half-open range ([day 00:00, next day 00:00)) instead of
     * whereDate(), because DATE(datetime) / datetime::date cannot use the
     * datetime indexes and forces a full table scan on every call.
     */
    public function scopeOnDate($query, $date)
    {
        $start = \Carbon\Carbon::parse($date)->startOfDay();

        return $query->where('datetime', '>=', $start)
            ->where('datetime', '<', $start->copy()->addDay());
    }

    public function client()
    {
        return $this->belongsTo(User::class, 'client_id');
    }

    public function therapist()
    {
        return $this->belongsTo(User::class, 'therapist_id');
    }

    public function service()
    {
        return $this->belongsTo(Service::class, 'service_id');
    }
}
