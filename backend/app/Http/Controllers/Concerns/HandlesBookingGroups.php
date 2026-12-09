<?php

namespace App\Http\Controllers\Concerns;

use App\Mail\BookingApprovedMail;
use App\Models\Appointment;
use App\Support\BookingGroup;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Shared helpers for desk actions (admin + staff) that act on a whole booking:
 * every row of a multi-service checkout moves, confirms, cancels and settles together.
 */
trait HandlesBookingGroups
{
    /** Every row of the booking that $id belongs to, locked for update. Call inside a transaction. */
    protected function lockedBooking($id): ?Collection
    {
        $first = Appointment::whereKey((int) $id)->first();
        if (! $first) {
            return null;
        }
        $query = $first->booking_group_id
            ? Appointment::where('booking_group_id', $first->booking_group_id)
            : Appointment::whereKey($first->id);

        return $query->with(['service', 'client', 'therapist'])->orderBy('id')->lockForUpdate()->get();
    }

    protected function fresh(Collection $rows): Collection
    {
        return Appointment::with(['service', 'client', 'therapist'])->whereIn('id', $rows->pluck('id'))->orderBy('id')->get();
    }

    protected function ref(Appointment $a): string
    {
        return '#' . str_pad((string) $a->id, 5, '0', STR_PAD_LEFT);
    }

    protected function fail(string $message, ?string $field = null, int $code = 422, array $extra = []): JsonResponse
    {
        return response()->json(array_filter([
            'message' => $message,
            'errors'  => $field ? [$field => [$message]] : null,
        ]) + $extra, $code);
    }

    /** One "booking approved" email per booking, never one per treatment. */
    protected function mailApproved(Collection $rows): void
    {
        $first = $rows->first();
        if (! $first?->client?->email || BookingGroup::alreadyMailed($first)) {
            return;
        }
        try {
            Mail::to($first->client->email)->queue(new BookingApprovedMail($rows->reject(fn ($a) => $a->status === 'Cancelled')->values()));
            BookingGroup::markMailed($first);
        } catch (\Throwable $e) {
            Log::error('Failed to send booking approved email: ' . $e->getMessage());
        }
    }

    /** Add a line the client can read (above the internal contact block). */
    protected static function withVisibleNote(?string $notes, string $line): string
    {
        $marker = '[Billing & Contact Info]';
        $notes = (string) $notes;
        $pos = strpos($notes, $marker);
        if ($pos === false) {
            return trim($notes . "\n" . $line);
        }

        return trim(rtrim(substr($notes, 0, $pos)) . "\n" . $line) . "\n\n" . substr($notes, $pos);
    }

    /** Add a desk-only line (below the contact block, which clients never see). */
    protected static function withInternalNote(?string $notes, string $line): string
    {
        $marker = '[Billing & Contact Info]';
        $notes = (string) $notes;

        return str_contains($notes, $marker)
            ? $notes . "\n" . $line
            : trim($notes . "\n\n" . $marker . "\n" . $line);
    }
}
