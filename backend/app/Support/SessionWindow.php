<?php

namespace App\Support;

use App\Models\Appointment;
use Carbon\Carbon;
use Illuminate\Support\Collection;

/**
 * One "session" = every appointment row of one booking (same booking_group_id),
 * or a single row when it has no group.
 *
 * All treatments of a booking share one start time and are done back to back,
 * so a session occupies [start, start + sum of durations).
 */
class SessionWindow
{
    /** Statuses that keep a therapist / chair busy. */
    public const BLOCKING = ['Pending', 'Confirmed', 'In Progress'];

    public const OPEN_HOUR = 9;
    public const CLOSE_HOUR = 21;

    public static function key(Appointment $a): string
    {
        return $a->booking_group_id ?: ('single_' . $a->id);
    }

    /** Every row of the booking $a belongs to. */
    public static function rowsOf(Appointment $a, array $with = ['service']): Collection
    {
        $q = Appointment::with($with);

        return ($a->booking_group_id ? $q->where('booking_group_id', $a->booking_group_id) : $q->whereKey($a->id))
            ->orderBy('datetime')->orderBy('id')->get();
    }

    /**
     * Rows that still count (cancelled treatments are ignored unless everything is cancelled).
     *
     * @param  Collection<int, Appointment>  $rows
     * @return Collection<int, Appointment>
     */
    public static function live(Collection $rows): Collection
    {
        $live = $rows->reject(fn (Appointment $a) => $a->status === 'Cancelled');

        return $live->isEmpty() ? $rows : $live->values();
    }

    public static function minutes(Appointment $a): int
    {
        return max(15, (int) ($a->service->duration ?? 60));
    }

    /** @param  Collection<int, Appointment>  $rows */
    public static function duration(Collection $rows): int
    {
        return (int) self::live($rows)->sum(fn (Appointment $a) => self::minutes($a));
    }

    /** @param  Collection<int, Appointment>  $rows */
    public static function start(Collection $rows): Carbon
    {
        return Carbon::parse(self::live($rows)->min('datetime'));
    }

    /** @param  Collection<int, Appointment>  $rows */
    public static function end(Collection $rows): Carbon
    {
        return self::start($rows)->addMinutes(self::duration($rows));
    }

    /**
     * Overall status of a booking.
     *
     * @param  Collection<int, Appointment>  $rows
     */
    public static function status(Collection $rows): string
    {
        $live = $rows->reject(fn ($a) => $a->status === 'Cancelled');
        if ($live->isEmpty()) {
            return 'Cancelled';
        }
        if ($live->contains('status', 'In Progress')) {
            return 'In Progress';
        }
        if ($live->every(fn ($a) => $a->status === 'Completed')) {
            return 'Completed';
        }
        if ($live->every(fn ($a) => in_array($a->status, ['Completed', 'Completed by Therapist'], true))) {
            return 'Completed by Therapist';
        }
        if ($live->contains('status', 'Confirmed')) {
            return 'Confirmed';
        }

        return 'Pending';
    }

    /**
     * Sessions (grouped rows) that match $query, keyed by session key.
     *
     * @return Collection<string, Collection<int, Appointment>>
     */
    public static function sessions($query): Collection
    {
        return $query->get()->groupBy(fn (Appointment $a) => self::key($a));
    }

    /**
     * The first session of $therapistId overlapping [start, end), ignoring the rows in
     * $ignoreIds (and the rest of their bookings). Returns its rows, or null.
     *
     * @return Collection<int, Appointment>|null
     */
    public static function therapistConflict(int $therapistId, Carbon $start, Carbon $end, array $ignoreIds = []): ?Collection
    {
        $query = Appointment::with(['service', 'client'])
            ->where('therapist_id', $therapistId)
            ->whereIn('status', self::BLOCKING)
            ->whereBetween('datetime', [$start->copy()->startOfDay()->subDay(), $end->copy()->endOfDay()]);

        $ignore = self::expandIgnore($ignoreIds);

        return self::sessions($query)
            ->reject(fn (Collection $rows) => $rows->pluck('id')->intersect($ignore)->isNotEmpty())
            ->first(fn (Collection $rows) => $start->lt(self::end($rows)) && $end->gt(self::start($rows)));
    }

    /** Number of other active sessions overlapping [start, end) salon-wide. */
    public static function overlappingSessionCount(Carbon $start, Carbon $end, array $ignoreIds = []): int
    {
        $query = Appointment::with('service')
            ->whereIn('status', ['Pending', 'Confirmed'])
            ->whereBetween('datetime', [$start->copy()->startOfDay()->subDay(), $end->copy()->endOfDay()]);
        $ignore = self::expandIgnore($ignoreIds);

        return self::sessions($query)
            ->reject(fn (Collection $rows) => $rows->pluck('id')->intersect($ignore)->isNotEmpty())
            ->filter(fn (Collection $rows) => $start->lt(self::end($rows)) && $end->gt(self::start($rows)))
            ->count();
    }

    /** True when [start, end) fits inside salon opening hours on start's day. */
    public static function withinHours(Carbon $start, Carbon $end): bool
    {
        $open  = $start->copy()->setTime(self::OPEN_HOUR, 0);
        $close = $start->copy()->setTime(self::CLOSE_HOUR, 0);

        return $start->gte($open) && $end->lte($close);
    }

    /** An ignored row means its whole booking is ignored. */
    private static function expandIgnore(array $ids): array
    {
        $ids = array_values(array_filter(array_map('intval', $ids)));
        if ($ids === []) {
            return [];
        }

        $groups = Appointment::whereIn('id', $ids)->whereNotNull('booking_group_id')->pluck('booking_group_id');

        return $groups->isEmpty()
            ? $ids
            : Appointment::whereIn('booking_group_id', $groups)->pluck('id')->merge($ids)->unique()->values()->all();
    }
}
