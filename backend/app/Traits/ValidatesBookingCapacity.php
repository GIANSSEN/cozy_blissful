<?php

namespace App\Traits;

use App\Models\User;
use App\Support\SessionWindow;
use Carbon\Carbon;

/**
 * Shared salon scheduling guards for Admin / Staff / Client booking flows.
 *
 * Single source of truth for the overlap rule used across the system:
 *   a window [S_start, S_end] overlaps an existing booking [E_start, E_end]
 *   iff  S_start < E_end && S_end > E_start.
 *
 * A booking's treatments run back to back from one start time, so an existing
 * booking occupies [start, start + total duration) — see SessionWindow.
 */
trait ValidatesBookingCapacity
{
    /**
     * Check whether a specific therapist is already engaged during the window.
     * The booking of $ignoreAppointmentId (all its treatments) never conflicts with itself.
     */
    protected function therapistHasConflict(
        int $therapistId,
        Carbon $newStart,
        int $durationMin,
        ?int $ignoreAppointmentId = null
    ): bool {
        $end = $newStart->copy()->addMinutes(max(15, $durationMin));

        return SessionWindow::therapistConflict($therapistId, $newStart, $end, array_filter([$ignoreAppointmentId])) !== null;
    }

    /**
     * Check whether every working therapist is engaged during the window
     * (i.e. the salon has no free chair left for an "any specialist" booking).
     */
    protected function salonAtCapacity(
        Carbon $newStart,
        int $durationMin,
        ?int $ignoreAppointmentId = null
    ): bool {
        $end = $newStart->copy()->addMinutes(max(15, $durationMin));

        $workingCount = User::role('therapist')->active()
            ->whereHas('availabilities', fn ($q) => $q->whereDate('date', $newStart->toDateString()))
            ->count();
        if ($workingCount === 0) {
            $workingCount = User::role('therapist')->active()->count();
        }

        return SessionWindow::overlappingSessionCount($newStart, $end, array_filter([$ignoreAppointmentId])) >= max(1, $workingCount);
    }
}
