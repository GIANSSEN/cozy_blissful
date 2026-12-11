<?php

namespace App\Observers;

use App\Models\Appointment;
use App\Models\Notification;
use App\Models\ServiceItemUsage;
use App\Models\User;
use App\Services\InventoryService;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Deducts a service's back-bar products when its appointment becomes
 * "Completed" and puts them back if it stops being completed.
 *
 * Covers every path that completes a booking (admin and staff "Verify &
 * settle"), walk-in and home service alike. It is idempotent
 * (inventory_deducted_at), does nothing while INVENTORY_ENABLED=false, and
 * never blocks the booking: a stock problem is recorded as a shortfall and
 * the admin is notified.
 */
class AppointmentObserver
{
    public function __construct(private readonly InventoryService $inventory)
    {
    }

    public function updated(Appointment $appointment): void
    {
        if (! config('inventory.enabled') || ! $appointment->wasChanged('status')) {
            return;
        }

        $from = $appointment->getOriginal('status');
        $to = $appointment->status;

        try {
            if ($to === 'Completed') {
                $this->deduct($appointment);
            } elseif ($from === 'Completed') {
                $this->restore($appointment);
            }
        } catch (Throwable $e) {
            // The nested transaction rolled back to its savepoint; the booking itself goes through.
            Log::error('Inventory deduction failed for appointment #' . $appointment->id . ': ' . $e->getMessage());
            Notification::create([
                'type'           => 'inventory_error',
                'title'          => 'Stock not updated for a completed booking',
                'description'    => mb_substr("Booking #{$appointment->id}: the products could not be deducted automatically. Please adjust the stock by hand.", 0, 255),
                'appointment_id' => $appointment->id,
            ]);
        }
    }

    private function deduct(Appointment $appointment): void
    {
        DB::transaction(function () use ($appointment) {
            $row = DB::table('appointments')->where('id', $appointment->id)->lockForUpdate()->first(['inventory_deducted_at']);
            if (! $row || $row->inventory_deducted_at) {
                return; // already deducted
            }

            $user = $this->actor();
            $shortfalls = [];
            $lines = $appointment->service_id
                ? ServiceItemUsage::with('item')->where('service_id', $appointment->service_id)->orderBy('id')->get()
                : collect();

            foreach ($lines as $line) {
                $item = $line->item;
                if (! $item || ! $item->is_active || $item->trashed()) {
                    continue;
                }
                $result = $this->inventory->consume($item, (float) $line->quantity_per_service, 'service_usage', $appointment, $user);
                if ($result->hasShortfall()) {
                    $shortfalls[] = $item->name . ' (short ' . rtrim(rtrim(number_format($result->shortfall, 3), '0'), '.') . ' ' . $item->usage_unit . ')';
                }
            }

            $this->mark($appointment, now(), $shortfalls !== []);

            if ($shortfalls) {
                Notification::create([
                    'type'           => 'inventory_shortfall',
                    'title'          => 'Not enough stock for a completed booking',
                    'description'    => mb_substr("Booking #{$appointment->id}: " . implode(', ', $shortfalls) . '. Please check the shelf and adjust the stock.', 0, 255),
                    'appointment_id' => $appointment->id,
                ]);
            }
        });
    }

    private function restore(Appointment $appointment): void
    {
        DB::transaction(function () use ($appointment) {
            $row = DB::table('appointments')->where('id', $appointment->id)->lockForUpdate()->first(['inventory_deducted_at']);
            if (! $row || ! $row->inventory_deducted_at) {
                return;
            }

            $this->inventory->reverse($appointment, $this->actor(), "Booking #{$appointment->id} is no longer completed");
            $this->mark($appointment, null, false);
        });
    }

    /** Writes the two columns without firing model events again. */
    private function mark(Appointment $appointment, $deductedAt, bool $shortfall): void
    {
        $values = ['inventory_deducted_at' => $deductedAt, 'inventory_shortfall' => $shortfall];
        DB::table('appointments')->where('id', $appointment->id)->update($values);
        $appointment->forceFill($values)->syncOriginalAttributes(array_keys($values));
    }

    private function actor(): ?User
    {
        $user = Auth::user();

        return $user instanceof User ? $user : null;
    }
}
