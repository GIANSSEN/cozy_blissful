<?php

namespace App\Http\Controllers\API;

use App\Http\Controllers\Controller;
use App\Mail\BookingApprovedMail;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Notification;
use App\Models\TherapistAvailability;
use App\Models\User;
use App\Support\BookingGroup;
use App\Support\SessionWindow;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\Rules\Password;

/**
 * Therapist portal.
 *
 * Session lifecycle a therapist may drive:
 *   Pending / Confirmed ──start──▶ In Progress ──finish──▶ Completed by Therapist
 * The front desk / admin then signs off "Completed by Therapist" → "Completed".
 *
 * A multi-service booking (same booking_group_id) always moves as one session.
 */
class TherapistController extends Controller
{
    /** Statuses a session is still "on the therapist's plate". */
    private const ACTIVE = ['Pending', 'Confirmed', 'In Progress'];

    /** Statuses that keep the therapist's time blocked. */
    private const BLOCKING = ['Pending', 'Confirmed', 'In Progress'];

    /** How early a session may be started before its scheduled time. */
    public const START_EARLY_MINUTES = 60;

    /** How far ahead a therapist may declare duty days. */
    public const MAX_DUTY_DAYS_AHEAD = 90;

    /** Allowed therapist-driven transitions: target => allowed current statuses. */
    private const TRANSITIONS = [
        'In Progress'            => ['Pending', 'Confirmed'],
        'Completed by Therapist' => ['In Progress'],
    ];

    // ── Dashboard ─────────────────────────────────────────────────────────────

    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $now  = now();

        /** @var \Illuminate\Database\Eloquent\Collection<int, Appointment> $rows */
        $rows = Appointment::with(['client', 'service'])
            ->where('therapist_id', $user->id)
            ->whereIn('status', ['Pending', 'Confirmed', 'In Progress', 'Completed by Therapist', 'Completed'])
            ->orderBy('datetime')
            ->orderBy('id')
            ->get();

        $sessions = $rows
            ->groupBy(fn (Appointment $a) => $a->booking_group_id ?: ('single_' . $a->id))
            ->map(fn (Collection $group) => $this->sessionPayload($group, $now))
            ->values();

        $availability = $this->dutyDates($user->id);
        $jobs         = $this->openJobs($user, $availability, $now);

        $todayStr = $now->toDateString();
        $hours = $rows
            ->whereIn('status', ['Completed by Therapist', 'Completed'])
            ->sum(fn (Appointment $a) => (int) ($a->service->duration ?? 60)) / 60;

        return response()->json([
            'message' => 'Therapist dashboard retrieved.',
            'server_time' => $now->toIso8601String(),
            'start_early_minutes' => self::START_EARLY_MINUTES,
            'therapist_stats' => [
                'today_sessions'     => $sessions->filter(fn ($s) => str_starts_with($s['datetime'], $todayStr) && in_array($s['status'], self::ACTIVE, true))->count(),
                'my_appointments'    => $sessions->whereIn('status', self::ACTIVE)->count(),
                'awaiting_signoff'   => $sessions->where('status', 'Completed by Therapist')->count(),
                'completed_sessions' => $sessions->whereIn('status', ['Completed by Therapist', 'Completed'])->count(),
                'hours_worked'       => round($hours, 1),
            ],
            'therapist_profile' => $this->profilePayload($user),
            'availabilities'    => $availability,
            'appointments'      => $sessions,
            'available_jobs'    => $jobs,
        ]);
    }

    // ── Availability ──────────────────────────────────────────────────────────

    public function getAvailability(Request $request): JsonResponse
    {
        return response()->json(['availabilities' => $this->dutyDates($request->user()->id)]);
    }

    public function toggleAvailability(Request $request): JsonResponse
    {
        $request->validate($this->dateRules('date'), $this->dateMessages('date'));

        $user = $request->user();
        $date = $request->string('date')->toString();

        $existing = TherapistAvailability::query()->where('therapist_id', $user->id)->whereDate('date', '=', $date)->first();

        if ($existing) {
            $busy = $this->activeSessionCountOn($user->id, $date);
            if ($busy > 0) {
                return response()->json([
                    'message' => "You have {$busy} active session" . ($busy > 1 ? 's' : '') . ' on ' . Carbon::parse($date)->format('M j')
                        . '. Ask the front desk to reassign ' . ($busy > 1 ? 'them' : 'it') . ' before marking this day off.',
                    'errors' => ['date' => ['Day has active sessions.']],
                ], 422);
            }

            $existing->delete();

            return response()->json([
                'message'        => 'Marked off duty for ' . Carbon::parse($date)->format('D, M j') . '.',
                'available'      => false,
                'availabilities' => $this->dutyDates($user->id),
            ]);
        }

        TherapistAvailability::create(['therapist_id' => $user->id, 'date' => $date]);

        return response()->json([
            'message'        => 'Marked on duty for ' . Carbon::parse($date)->format('D, M j') . '.',
            'available'      => true,
            'availabilities' => $this->dutyDates($user->id),
        ]);
    }

    /** Set several days on or off duty at once. Idempotent. */
    public function bulkAvailability(Request $request): JsonResponse
    {
        $request->validate(array_merge([
            'dates'     => 'required|array|min:1|max:31',
            'available' => 'required|boolean',
        ], $this->dateRules('dates.*')), $this->dateMessages('dates.*'));

        $user      = $request->user();
        $available = $request->boolean('available');
        $dates     = collect($request->input('dates'))->unique()->values();
        $existing  = $this->dutyDates($user->id);
        $changed   = 0;
        $skipped   = [];

        DB::transaction(function () use ($dates, $existing, $available, $user, &$changed, &$skipped) {
            foreach ($dates as $date) {
                $isOn = in_array($date, $existing, true);

                if ($available && ! $isOn) {
                    TherapistAvailability::create(['therapist_id' => $user->id, 'date' => $date]);
                    $changed++;
                } elseif (! $available && $isOn) {
                    if ($this->activeSessionCountOn($user->id, $date) > 0) {
                        $skipped[] = $date;
                        continue;
                    }
                    TherapistAvailability::query()->where('therapist_id', $user->id)->whereDate('date', '=', $date)->delete();
                    $changed++;
                }
            }
        });

        $message = $available
            ? ($changed ? "Marked {$changed} day" . ($changed > 1 ? 's' : '') . ' on duty.' : 'Those days were already on duty.')
            : ($changed ? "Marked {$changed} day" . ($changed > 1 ? 's' : '') . ' off duty.' : 'No days were changed.');

        if ($skipped !== []) {
            $message .= ' Kept ' . count($skipped) . ' day' . (count($skipped) > 1 ? 's' : '') . ' on duty because you have sessions booked.';
        }

        return response()->json([
            'message'        => $message,
            'changed'        => $changed,
            'skipped'        => $skipped,
            'availabilities' => $this->dutyDates($user->id),
        ]);
    }

    // ── Session status ────────────────────────────────────────────────────────

    public function updateStatus(Request $request, $id): JsonResponse
    {
        $request->validate([
            'status' => 'required|string|in:In Progress,Completed,Completed by Therapist',
        ], [
            'status.in' => 'You can only start or finish a session.',
        ]);

        $user   = $request->user();
        $target = $request->status === 'Completed' ? 'Completed by Therapist' : $request->status;

        $appt = Appointment::with(['client', 'service'])
            ->where('id', (int) $id)
            ->where('therapist_id', $user->id)
            ->first();

        if (! $appt) {
            return response()->json(['message' => 'This session is not assigned to you.'], 404);
        }

        $allowedFrom = self::TRANSITIONS[$target];

        $result = DB::transaction(function () use ($appt, $user, $target, $allowedFrom) {
            $siblings = $this->groupRowsQuery($appt)
                ->where('therapist_id', $user->id)
                ->lockForUpdate()
                ->get();

            $movable = $siblings->filter(fn (Appointment $a) => in_array($a->status, $allowedFrom, true));

            if ($movable->isEmpty()) {
                return ['error' => $this->transitionError($siblings, $target)];
            }

            if ($target === 'In Progress') {
                $start     = $movable->min('datetime');
                $earliest  = Carbon::parse($start)->subMinutes(self::START_EARLY_MINUTES);
                if (now()->lt($earliest)) {
                    return ['error' => 'This session is scheduled for ' . Carbon::parse($start)->format('D, M j · g:i A')
                        . '. You can start it from ' . $earliest->format('g:i A') . ' onwards.'];
                }
            }

            foreach ($movable as $row) {
                $row->status = $target;
                $row->save();
            }

            return ['rows' => $movable->values()];
        });

        if (isset($result['error'])) {
            return response()->json(['message' => $result['error']], 422);
        }

        /** @var Collection $moved */
        $moved      = $result['rows'];
        $clientName = $appt->client?->name ?? 'Client';
        $serviceDesc = $moved->count() > 1
            ? $moved->count() . ' treatments (' . $moved->map(fn ($a) => $a->service?->name)->filter()->implode(', ') . ')'
            : ($appt->service?->name ?? 'Service');

        if ($target === 'In Progress') {
            Notification::create([
                'type'           => 'in_progress',
                'title'          => 'Session Started',
                'description'    => "{$user->name} started the session with {$clientName} — {$serviceDesc}.",
                'appointment_id' => $appt->id,
            ]);
        } else {
            Notification::create([
                'type'           => 'completed_by_therapist',
                'title'          => 'Session Finished — Needs Sign-off',
                'description'    => "{$user->name} finished booking #" . str_pad((string) $appt->id, 5, '0', STR_PAD_LEFT) . " with {$clientName} ({$serviceDesc}). Please verify and close it.",
                'appointment_id' => $appt->id,
            ]);
        }

        AuditLog::log('update', 'Appointment', "Therapist {$user->name} marked booking #{$appt->id} ({$serviceDesc}) as {$target}", [
            'actor'      => $user->name,
            'actor_role' => 'therapist',
            'module'     => 'Therapist Portal',
            'severity'   => 'info',
            'metadata'   => [
                'appointment_id'  => $appt->id,
                'appointment_ids' => $moved->pluck('id')->all(),
                'new_status'      => $target,
            ],
        ]);

        return response()->json([
            'message' => $target === 'In Progress'
                ? 'Session started. The front desk has been notified.'
                : 'Session finished and sent to the front desk for sign-off.',
            'status'          => $target,
            'appointment_ids' => $moved->pluck('id')->values(),
        ]);
    }

    // ── Claim an open job ─────────────────────────────────────────────────────

    public function claimJob(Request $request, $id): JsonResponse
    {
        $user = $request->user();

        $result = DB::transaction(function () use ($id, $user) {
            $appt = Appointment::with(['client', 'service'])->whereKey((int) $id)->lockForUpdate()->first();

            if (! $appt || $appt->therapist_id !== null || ! in_array($appt->status, ['Pending', 'Confirmed'], true)) {
                return ['code' => 409, 'message' => 'Another therapist has already taken this job, or it was cancelled.'];
            }

            /** @var \Illuminate\Database\Eloquent\Collection<int, Appointment> $group */
            $group = $this->groupRowsQuery($appt)
                ->whereNull('therapist_id')
                ->whereIn('status', ['Pending', 'Confirmed'])
                ->with(['client', 'service'])
                ->lockForUpdate()
                ->get();

            $start = Carbon::parse($group->min('datetime'));
            $end   = $this->windowEnd($group);

            if ($start->lte(now())) {
                return ['code' => 422, 'message' => 'This job has already started or passed and can no longer be claimed.'];
            }

            $onDuty = TherapistAvailability::query()->where('therapist_id', $user->id)
                ->whereDate('date', '=', $start->toDateString())
                ->exists();
            if (! $onDuty) {
                return ['code' => 422, 'message' => 'Mark yourself on duty for ' . $start->format('D, M j') . ' before claiming this job.'];
            }

            $clash = $this->conflictingSession($user->id, $start, $end, $group->pluck('id')->all());
            if ($clash) {
                return ['code' => 422, 'message' => 'This overlaps your session with ' . ($clash->client?->name ?? 'another client')
                    . ' at ' . $clash->datetime->format('g:i A') . '. You cannot take two clients at the same time.'];
            }

            $wasPending = $group->contains('status', 'Pending');
            foreach ($group as $row) {
                $row->therapist_id = $user->id;
                $row->status       = 'Confirmed';
                $row->save();
            }

            return ['code' => 200, 'appt' => $appt, 'group' => $group, 'was_pending' => $wasPending];
        });

        if ($result['code'] !== 200) {
            return response()->json(['message' => $result['message']], $result['code']);
        }

        /** @var Appointment $appt */
        $appt  = $result['appt'];
        $group = $result['group'];
        $ref   = '#' . str_pad((string) $appt->id, 5, '0', STR_PAD_LEFT);

        AuditLog::log('update', 'Appointment', "Therapist '{$user->name}' claimed booking {$ref} ({$group->count()} treatment(s))", [
            'actor'      => $user->name,
            'actor_role' => 'therapist',
            'module'     => 'Therapist Portal',
            'severity'   => 'info',
            'metadata'   => [
                'appointment_id'  => $appt->id,
                'appointment_ids' => $group->pluck('id')->all(),
                'therapist_id'    => $user->id,
            ],
        ]);

        Notification::create([
            'type'           => 'therapist_assigned',
            'title'          => 'Job Claimed by Therapist',
            'description'    => "{$user->name} accepted booking {$ref} — " . $group->map(fn ($a) => $a->service?->name)->filter()->implode(', ') . '.',
            'appointment_id' => $appt->id,
        ]);

        if ($result['was_pending'] && $appt->client?->email && ! BookingGroup::alreadyMailed($appt)) {
            try {
                $group->each->load('therapist');
                Mail::to($appt->client->email)->queue(new BookingApprovedMail($group));
                BookingGroup::markMailed($appt);
            } catch (\Throwable $e) {
                Log::error('Failed to send booking approved email after claim: ' . $e->getMessage());
            }
        }

        return response()->json([
            'message'         => "Booking {$ref} is now on your schedule.",
            'appointment_ids' => $group->pluck('id')->values(),
        ]);
    }

    // ── Profile ───────────────────────────────────────────────────────────────

    public function updateProfile(Request $request): JsonResponse
    {
        $user = $request->user();

        $validated = $request->validate([
            'phone'            => ['nullable', 'string', 'max:20', 'regex:/^(\+?63|0)?9\d{2}[\s-]?\d{3}[\s-]?\d{4}$/'],
            'specialty'        => 'nullable|string|max:100',
            'notes'            => 'nullable|string|max:500',
            'current_password' => 'nullable|required_with:new_password|string',
            'new_password'     => ['nullable', 'required_with:current_password', 'confirmed', Password::min(8)->mixedCase()->numbers()],
        ], [
            'phone.regex'                   => 'Enter a valid PH mobile number (e.g. 0917 123 4567).',
            'new_password.required_with'    => 'Enter a new password.',
            'current_password.required_with' => 'Enter your current password to change it.',
            'new_password.confirmed'        => 'Password confirmation does not match.',
        ]);

        if (! empty($validated['new_password'])) {
            if (! Hash::check($validated['current_password'], $user->password)) {
                return response()->json([
                    'message' => 'Current password is incorrect.',
                    'errors'  => ['current_password' => ['Current password is incorrect.']],
                ], 422);
            }
            if (Hash::check($validated['new_password'], $user->password)) {
                return response()->json([
                    'message' => 'Choose a password different from your current one.',
                    'errors'  => ['new_password' => ['Choose a password different from your current one.']],
                ], 422);
            }
            $user->password = $validated['new_password'];
        }

        foreach (['phone', 'specialty', 'notes'] as $field) {
            if (array_key_exists($field, $validated)) {
                $value = $validated[$field] === null ? null : trim(strip_tags($validated[$field]));
                $user->{$field} = $value === '' ? null : $value;
            }
        }

        $user->save();

        AuditLog::log('update', 'User', "Therapist '{$user->name}' updated their profile", [
            'actor'      => $user->name,
            'actor_role' => 'therapist',
            'module'     => 'Therapist Portal',
            'severity'   => 'info',
        ]);

        return response()->json([
            'message'           => ! empty($validated['new_password']) ? 'Profile and password updated.' : 'Profile updated.',
            'therapist_profile' => $this->profilePayload($user),
        ]);
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private function sessionPayload(Collection $group, Carbon $now): array
    {
        /** @var Appointment $first */
        $first    = $group->sortBy('datetime')->first();
        $start    = SessionWindow::start($group);
        $end      = $this->windowEnd($group);
        $status   = $this->groupStatus($group);
        $billable = $group->reject(fn ($a) => $a->status === 'Cancelled');

        $amountDue = (float) $billable->where('payment_status', '!=', 'paid')
            ->sum(fn (Appointment $a) => (float) ($a->service->price ?? 0));
        $paymentStatus = $billable->every(fn ($a) => $a->payment_status === 'paid')
            ? 'paid'
            : ($billable->contains(fn ($a) => $a->payment_status === 'paid') ? 'partially_paid' : 'unpaid');

        $startFrom = $start->copy()->subMinutes(self::START_EARLY_MINUTES);
        $canStart  = in_array($status, ['Pending', 'Confirmed'], true) && $now->gte($startFrom);

        $services = $group->map(fn (Appointment $a) => [
            'id'       => $a->id,
            'name'     => $a->service->name ?? 'Spa treatment',
            'duration' => (int) ($a->service->duration ?? 60),
            'price'    => (float) ($a->service->price ?? 0),
            'category' => $a->service->category ?? null,
            'status'   => $a->status,
        ])->values();

        return [
            'id'               => $first->id,
            'appointment_ids'  => $group->pluck('id')->sort()->values(),
            'booking_group_id' => $first->booking_group_id,
            'is_multi_service' => $group->count() > 1,
            'services_count'   => $group->count(),
            'client_name'      => $first->client->name ?? 'Client',
            'client_phone'     => $first->client->phone ?? null,
            'service'          => $services->pluck('name')->implode(', '),
            'services'         => $services,
            'duration'         => SessionWindow::duration($group),
            'price'            => (float) $group->sum(fn (Appointment $a) => (float) ($a->service->price ?? 0)),
            'datetime'         => $start->format('Y-m-d H:i:s'),
            'starts_at'        => $start->toIso8601String(),
            'ends_at'          => $end->toIso8601String(),
            'notes'            => self::clientNotes($group),
            'service_type'     => $first->service_type ?? 'walk_in',
            'client_address'   => $first->client_address,
            'status'           => $status,
            'payment_status'   => $paymentStatus,
            'payment_method'   => $first->payment_method,
            'amount_due'       => round($amountDue, 2),
            'can_start'        => $canStart,
            'start_available_at' => in_array($status, ['Pending', 'Confirmed'], true) ? $startFrom->toIso8601String() : null,
            'is_overdue'       => in_array($status, ['Pending', 'Confirmed'], true) && $now->gt($end),
        ];
    }

    private function groupStatus(Collection $group): string
    {
        return SessionWindow::status($group);
    }

    private function openJobs(User $user, array $dutyDates, Carbon $now): Collection
    {
        $upcomingDuty = array_values(array_filter($dutyDates, fn ($d) => $d >= $now->toDateString()));
        if ($upcomingDuty === []) {
            return collect();
        }

        /** @var \Illuminate\Database\Eloquent\Collection<int, Appointment> $rows */
        $rows = Appointment::with(['client', 'service'])
            ->whereNull('therapist_id')
            ->whereIn('status', ['Pending', 'Confirmed'])
            ->where('datetime', '>', $now)
            ->where(function ($q) use ($upcomingDuty) {
                foreach ($upcomingDuty as $date) {
                    $q->orWhere(fn ($q) => $q->onDate($date));
                }
            })
            ->orderBy('datetime')
            ->get();

        return $rows
            ->groupBy(fn (Appointment $a) => $a->booking_group_id ?: ('single_' . $a->id))
            ->map(function (Collection $group) use ($user) {
                /** @var Appointment $first */
                $first = $group->sortBy('datetime')->first();
                $start = $first->datetime->copy();
                $end   = $this->windowEnd($group);
                $clash = $this->conflictingSession($user->id, $start, $end, $group->pluck('id')->all());
                $isHome = ($first->service_type ?? 'walk_in') === 'home_service';

                return [
                    'id'               => $first->id,
                    'appointment_ids'  => $group->pluck('id')->sort()->values(),
                    'is_multi_service' => $group->count() > 1,
                    'services_count'   => $group->count(),
                    'title'            => $group->map(fn ($a) => $a->service->name ?? 'Spa treatment')->implode(' + '),
                    'services'         => $group->map(fn (Appointment $a) => [
                        'id'       => $a->id,
                        'name'     => $a->service->name ?? 'Spa treatment',
                        'duration' => (int) ($a->service->duration ?? 60),
                    ])->values(),
                    'description'      => self::clientNotes($group),
                    'service_type'     => $first->service_type ?? 'walk_in',
                    'client_address'   => $first->client_address,
                    'location'         => $isHome ? ($first->client_address ?: 'Client home (address on file)') : 'At the salon',
                    'datetime'         => $start->format('Y-m-d H:i:s'),
                    'starts_at'        => $start->toIso8601String(),
                    'ends_at'          => $end->toIso8601String(),
                    'duration'         => (int) $group->sum(fn (Appointment $a) => (int) ($a->service->duration ?? 60)),
                    'price'            => (float) $group->sum(fn (Appointment $a) => (float) ($a->service->price ?? 0)),
                    'client_name'      => $first->client->name ?? 'Client',
                    'conflict'         => $clash ? 'Overlaps your ' . $clash->datetime->format('g:i A') . ' session' : null,
                ];
            })
            ->values();
    }

    /** First row of an active session of this therapist overlapping [start, end), ignoring the given booking rows. */
    private function conflictingSession(int $therapistId, Carbon $start, Carbon $end, array $ignoreIds = []): ?Appointment
    {
        $rows = SessionWindow::therapistConflict($therapistId, $start, $end, $ignoreIds);

        return $rows ? $rows->sortBy('datetime')->first() : null;
    }

    /**
     * End of a session: treatments run back to back from the start time.
     *
     * @param  Collection<int, Appointment>  $group
     */
    private function windowEnd(Collection $group): Carbon
    {
        return SessionWindow::end($group);
    }

    private function groupRowsQuery(Appointment $appt)
    {
        return $appt->booking_group_id
            ? Appointment::where('booking_group_id', $appt->booking_group_id)
            : Appointment::whereKey($appt->id);
    }

    private function transitionError(Collection $rows, string $target): string
    {
        $current = $this->groupStatus($rows);

        return match (true) {
            $current === 'Cancelled'              => 'This booking was cancelled.',
            $current === 'Completed'              => 'This session is already completed and signed off.',
            $current === 'Completed by Therapist' => 'You already finished this session. It is waiting for front-desk sign-off.',
            $target === 'In Progress'             => 'This session is already in progress.',
            default                               => 'Start the session before marking it finished.',
        };
    }

    private function activeSessionCountOn(int $therapistId, string $date): int
    {
        return Appointment::where('therapist_id', $therapistId)
            ->whereIn('status', self::ACTIVE)
            ->onDate($date)
            ->get(['id', 'booking_group_id'])
            ->groupBy(fn ($a) => $a->booking_group_id ?: ('single_' . $a->id))
            ->count();
    }

    private function dutyDates(int $therapistId): array
    {
        return TherapistAvailability::where('therapist_id', $therapistId)
            ->orderBy('date')
            ->pluck('date')
            ->map(fn ($d) => Carbon::parse($d)->format('Y-m-d'))
            ->unique()->values()->all();
    }

    private function dateRules(string $field): array
    {
        return [
            $field => [
                'required',
                'date_format:Y-m-d',
                'after_or_equal:' . now()->toDateString(),
                'before_or_equal:' . now()->addDays(self::MAX_DUTY_DAYS_AHEAD)->toDateString(),
            ],
        ];
    }

    private function dateMessages(string $field): array
    {
        return [
            "{$field}.after_or_equal"  => 'You cannot change duty for a day that has already passed.',
            "{$field}.before_or_equal" => 'You can only plan up to ' . self::MAX_DUTY_DAYS_AHEAD . ' days ahead.',
            "{$field}.date_format"     => 'Choose a valid date.',
        ];
    }

    private function profilePayload(User $user): array
    {
        return [
            'id'        => $user->id,
            'name'      => $user->name,
            'email'     => $user->email,
            'phone'     => $user->phone ?? '',
            'specialty' => $user->specialty ?? '',
            'notes'     => $user->notes ?? '',
        ];
    }

    /** Client-written notes only: drop the internal billing block and system tags. */
    private static function clientNotes(Collection $group): string
    {
        return $group->pluck('notes')
            ->filter()
            ->map(function ($notes) {
                $text = (string) $notes;
                $pos  = strpos($text, '[Billing & Contact Info]');
                if ($pos !== false) {
                    $text = substr($text, 0, $pos);
                }

                return trim(preg_replace('/\[System:[^\]]*\]/', '', $text));
            })
            ->filter()
            ->unique()
            ->implode(' | ');
    }
}
