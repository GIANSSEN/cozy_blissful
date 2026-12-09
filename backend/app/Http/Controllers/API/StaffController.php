<?php

namespace App\Http\Controllers\API;

use App\Http\Controllers\Controller;
use App\Mail\BookingApprovedMail;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Notification;
use App\Models\TherapistAvailability;
use App\Models\User;
use App\Services\PayMongoClient;
use App\Support\BookingGroup;
use App\Support\SessionWindow;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Front-desk (staff) portal.
 *
 * Staff work on whole bookings: every action applies to all treatments of a
 * booking (same booking_group_id) at once. Booking lifecycle at the desk:
 *
 *   Pending ──assign therapist──▶ Confirmed ──(therapist starts)──▶ In Progress
 *     │                              │                                  │
 *     └──────── cancel ◀─────────────┘          (therapist finishes)    ▼
 *                                            Completed by Therapist ──settle──▶ Completed
 *
 * Staff never start or finish a treatment — that is the therapist's job.
 */
class StaffController extends Controller
{
    private const MAX_DUTY_DAYS_AHEAD = 90;
    private const PAY_METHODS = ['cash', 'gcash', 'maya', 'qrph'];
    private const METHOD_LABEL = ['cash' => 'Cash', 'gcash' => 'GCash', 'maya' => 'Maya', 'qrph' => 'QR Ph', 'online' => 'Online'];

    // ── Dashboard ─────────────────────────────────────────────────────────────

    public function index(): JsonResponse
    {
        $now   = now();
        $today = $now->toDateString();

        $todaySessions = $this->sessionList(Appointment::onDate($today));
        $attention     = $this->attentionList();
        $therapists    = $this->therapistRoster($now->copy()->startOfDay(), 1);

        $collectedToday = (float) Appointment::where('payment_status', 'paid')
            ->where('paid_at', '>=', $now->copy()->startOfDay())
            ->sum('amount_paid');

        return response()->json([
            'server_time' => $now->toIso8601String(),
            'stats' => [
                'requests'        => $attention->where('attention', 'approve')->count(),
                'unassigned'      => $attention->where('attention', 'assign')->count(),
                'to_settle'       => $attention->where('attention', 'settle')->count(),
                'today_total'     => $todaySessions->whereNotIn('status', ['Cancelled'])->count(),
                'in_session'      => $todaySessions->where('status', 'In Progress')->count(),
                'completed_today' => $todaySessions->where('status', 'Completed')->count(),
                'on_duty_today'   => $therapists->where('on_duty_today', true)->count(),
                'total_therapists' => $therapists->count(),
                'collected_today' => round($collectedToday, 2),
            ],
            'attention'    => $attention->values(),
            'today'        => $todaySessions->values(),
            'therapists'   => $therapists->values(),
        ]);
    }

    // ── Therapists & duty roster ──────────────────────────────────────────────

    public function getTherapists(Request $request): JsonResponse
    {
        $days = min(31, max(1, (int) $request->query('days', 14)));

        return response()->json([
            'days'       => $days,
            'therapists' => $this->therapistRoster(now()->startOfDay(), $days)->values(),
        ]);
    }

    public function toggleAvailability(Request $request): JsonResponse
    {
        $request->validate([
            'therapist_id' => 'required|integer',
            'date'         => [
                'required', 'date_format:Y-m-d',
                'after_or_equal:' . now()->toDateString(),
                'before_or_equal:' . now()->addDays(self::MAX_DUTY_DAYS_AHEAD)->toDateString(),
            ],
            'available' => 'sometimes|boolean',
        ], [
            'date.after_or_equal'  => 'You cannot change duty for a day that has already passed.',
            'date.before_or_equal' => 'Duty can only be planned up to ' . self::MAX_DUTY_DAYS_AHEAD . ' days ahead.',
        ]);

        $therapist = $this->therapistOr422((int) $request->therapist_id);
        if ($therapist instanceof JsonResponse) {
            return $therapist;
        }

        $date   = $request->date;
        $isOn   = TherapistAvailability::where('therapist_id', $therapist->id)->whereDate('date', $date)->exists();
        $target = $request->has('available') ? $request->boolean('available') : ! $isOn;
        $label  = Carbon::parse($date)->format('D, M j');

        if ($target === $isOn) {
            return response()->json([
                'available' => $isOn,
                'message'   => "{$therapist->name} is already " . ($isOn ? 'on duty' : 'off') . " on {$label}.",
            ]);
        }

        if ($target) {
            if (($therapist->status ?? 'active') !== 'active') {
                return $this->fail("{$therapist->name}'s account is inactive, so they can't be put on duty.");
            }
            TherapistAvailability::create(['therapist_id' => $therapist->id, 'date' => $date]);
        } else {
            $busy = $this->activeSessionsOn($therapist->id, $date);
            if ($busy > 0) {
                return $this->fail("{$therapist->name} has {$busy} booking" . ($busy > 1 ? 's' : '') . " on {$label}. Reassign "
                    . ($busy > 1 ? 'them' : 'it') . ' to another therapist before taking the day off.', 'date');
            }
            TherapistAvailability::where('therapist_id', $therapist->id)->whereDate('date', $date)->delete();
        }

        AuditLog::log('update', 'Therapist Schedule', "Staff marked {$therapist->name} " . ($target ? 'on duty' : 'off duty') . " for {$date}", $this->auditMeta());

        return response()->json([
            'available' => $target,
            'message'   => "{$therapist->name} is now " . ($target ? 'on duty' : 'off') . " on {$label}.",
        ]);
    }

    // ── Bookings ──────────────────────────────────────────────────────────────

    public function getAppointments(Request $request): JsonResponse
    {
        $request->validate([
            'filter' => 'nullable|string|in:attention,today,upcoming,history,all',
            'q'      => 'nullable|string|max:80',
        ]);

        $filter = $request->query('filter', 'today');
        $now    = now();

        if ($filter === 'attention') {
            $list = $this->attentionList();
        } else {
            $query = Appointment::query();
            match ($filter) {
                'today'    => $query->onDate($now->toDateString()),
                'upcoming' => $query->where('datetime', '>=', $now->copy()->addDay()->startOfDay()),
                'history'  => $query->where('datetime', '<', $now->copy()->startOfDay())->limit(600),
                default    => $query->where('datetime', '>=', $now->copy()->startOfDay()),
            };
            $list = $this->sessionList($query, $filter === 'history');
        }

        if ($q = trim((string) $request->query('q', ''))) {
            $needle = mb_strtolower(ltrim($q, '#'));
            $list = $list->filter(fn (array $s) => str_contains(mb_strtolower($s['client']['name']), $needle)
                || str_contains(mb_strtolower($s['service']), $needle)
                || str_contains(mb_strtolower($s['therapist']['name'] ?? ''), $needle)
                || (ctype_digit($needle) && collect($s['appointment_ids'])->contains((int) $needle)));
        }

        return response()->json(['filter' => $filter, 'appointments' => $list->take(200)->values()]);
    }

    /** Therapists for the assign dialog: on duty that day? free at that time? */
    public function assignOptions($id): JsonResponse
    {
        $rows = $this->bookingOr404($id);
        if ($rows instanceof JsonResponse) {
            return $rows;
        }

        $start = SessionWindow::start($rows);
        $end   = SessionWindow::end($rows);
        $ids   = $rows->pluck('id')->all();
        $onDuty = TherapistAvailability::whereDate('date', $start->toDateString())->pluck('therapist_id')->all();
        $current = $rows->pluck('therapist_id')->filter()->first();

        $options = User::role('therapist')->orderBy('name')->get()->map(function (User $t) use ($start, $end, $ids, $onDuty, $current) {
            $clash  = SessionWindow::therapistConflict($t->id, $start, $end, $ids);
            $active = ($t->status ?? 'active') === 'active';
            $duty   = in_array($t->id, $onDuty);

            $reason = match (true) {
                ! $active => 'Account inactive',
                ! $duty   => 'Not on duty this day',
                (bool) $clash => 'Busy ' . SessionWindow::start($clash)->format('g:i') . '–' . SessionWindow::end($clash)->format('g:i A')
                    . ' with ' . ($clash->first()->client->name ?? 'another client'),
                default => null,
            };

            return [
                'id'         => $t->id,
                'name'       => $t->name,
                'specialty'  => $t->specialty ?: 'Spa therapist',
                'on_duty'    => $duty,
                'available'  => $reason === null,
                'reason'     => $reason,
                'is_current' => (int) $current === $t->id,
            ];
        })->sortByDesc(fn ($o) => [$o['available'], $o['on_duty']])->values();

        return response()->json(['booking' => $this->payload($rows), 'therapists' => $options]);
    }

    public function assignTherapist(Request $request, $id): JsonResponse
    {
        $request->validate(['therapist_id' => 'required|integer'], ['therapist_id.required' => 'Choose a therapist.']);

        $therapist = $this->therapistOr422((int) $request->therapist_id);
        if ($therapist instanceof JsonResponse) {
            return $therapist;
        }
        if (($therapist->status ?? 'active') !== 'active') {
            return $this->fail("{$therapist->name}'s account is inactive.", 'therapist_id');
        }

        $result = DB::transaction(function () use ($id, $therapist) {
            $rows = $this->lockedBooking($id);
            if (! $rows) {
                return ['code' => 404, 'message' => 'Booking not found.'];
            }

            $status = SessionWindow::status($rows);
            if (! in_array($status, ['Pending', 'Confirmed'], true)) {
                return ['code' => 422, 'message' => "This booking is {$status}, so its therapist can no longer be changed."];
            }

            $start = SessionWindow::start($rows);
            $end   = SessionWindow::end($rows);
            if ($end->lte(now())) {
                return ['code' => 422, 'message' => 'This booking’s time has already passed. Reschedule it first.'];
            }

            $onDuty = TherapistAvailability::where('therapist_id', $therapist->id)->whereDate('date', $start->toDateString())->exists();
            if (! $onDuty) {
                return ['code' => 422, 'field' => 'therapist_id', 'message' => "{$therapist->name} isn't on duty on " . $start->format('D, M j')
                    . '. Put them on duty in the roster first, or choose someone else.'];
            }

            $clash = SessionWindow::therapistConflict($therapist->id, $start, $end, $rows->pluck('id')->all());
            if ($clash) {
                return ['code' => 422, 'field' => 'therapist_id', 'message' => "{$therapist->name} is busy " . SessionWindow::start($clash)->format('g:i')
                    . '–' . SessionWindow::end($clash)->format('g:i A') . ' with ' . ($clash->first()->client->name ?? 'another client') . '.'];
            }

            $live = $rows->reject(fn ($a) => $a->status === 'Cancelled');
            $previous = $live->pluck('therapist_id')->filter()->first();
            $wasPending = $live->contains('status', 'Pending');
            foreach ($live as $row) {
                $row->therapist_id = $therapist->id;
                if ($row->status === 'Pending') {
                    $row->status = 'Confirmed';
                }
                $row->save();
            }

            return ['code' => 200, 'rows' => $rows, 'was_pending' => $wasPending, 'previous' => $previous];
        });

        if ($result['code'] !== 200) {
            return $this->fail($result['message'], $result['field'] ?? null, $result['code']);
        }

        $rows  = $this->fresh($result['rows']);
        $first = $rows->first();
        $ref   = $this->ref($first);

        Notification::create([
            'type'           => $result['was_pending'] ? 'confirmed' : 'therapist_assigned',
            'title'          => $result['was_pending'] ? 'Booking Confirmed' : 'Therapist Changed',
            'description'    => "{$ref} · " . ($first->client->name ?? 'Client') . " → {$therapist->name} (by " . (auth()->user()->name ?? 'staff') . ')',
            'appointment_id' => $first->id,
        ]);
        AuditLog::log('update', 'Appointment', ($result['was_pending'] ? 'Confirmed' : 'Reassigned') . " booking {$ref} to {$therapist->name}", $this->auditMeta([
            'appointment_ids' => $rows->pluck('id')->all(),
            'therapist_id'    => $therapist->id,
            'previous_therapist_id' => $result['previous'],
        ]));

        if ($result['was_pending']) {
            $this->mailApproved($rows);
        }

        return response()->json([
            'message'     => $result['was_pending']
                ? "Booking {$ref} confirmed with {$therapist->name}. The client has been emailed."
                : "Booking {$ref} is now with {$therapist->name}.",
            'appointment' => $this->payload($rows),
        ]);
    }

    /**
     * Staff may only cancel (Pending/Confirmed) or confirm a booking that already
     * has a therapist. Starting/finishing is the therapist's job; completing is "settle".
     */
    public function updateStatus(Request $request, $id): JsonResponse
    {
        $request->validate([
            'status' => 'required|string|in:Confirmed,Cancelled',
            'reason' => 'required_if:status,Cancelled|nullable|string|min:5|max:300',
        ], [
            'status.in'          => 'Staff can confirm or cancel a booking. Treatments are started and finished by the therapist, and completed by settling payment.',
            'reason.required_if' => 'Please give the reason for cancelling — the client will see it.',
            'reason.min'         => 'Please write a short reason (at least 5 characters).',
        ]);

        $target = $request->status;
        $reason = trim(strip_tags((string) $request->reason));

        $result = DB::transaction(function () use ($id, $target, $reason) {
            $rows = $this->lockedBooking($id);
            if (! $rows) {
                return ['code' => 404, 'message' => 'Booking not found.'];
            }
            $status = SessionWindow::status($rows);
            $live   = $rows->reject(fn ($a) => $a->status === 'Cancelled');

            if ($target === 'Confirmed') {
                if ($status !== 'Pending') {
                    return ['code' => 422, 'message' => "Only a pending booking can be confirmed (this one is {$status})."];
                }
                if ($live->contains(fn ($a) => ! $a->therapist_id)) {
                    return ['code' => 422, 'message' => 'Assign a therapist to confirm this booking.'];
                }
                foreach ($live as $row) {
                    $row->status = 'Confirmed';
                    $row->save();
                }

                return ['code' => 200, 'rows' => $rows];
            }

            if (! in_array($status, ['Pending', 'Confirmed'], true)) {
                return ['code' => 422, 'message' => match ($status) {
                    'In Progress'            => 'This treatment is in progress and can’t be cancelled.',
                    'Completed by Therapist' => 'The treatment is already done — settle the payment instead.',
                    'Completed'              => 'This booking is already completed.',
                    default                  => 'This booking is already cancelled.',
                }];
            }

            $paid = $live->where('payment_status', 'paid');
            $note = 'Cancelled by the salon: ' . $reason
                . ($paid->isNotEmpty() ? ' — ₱' . number_format((float) $paid->sum('amount_paid'), 2) . ' was paid online and must be refunded.' : '');
            $sessions = [];
            foreach ($live as $row) {
                if ($row->payment_status === 'awaiting_payment' && $row->paymongo_session_id) {
                    $sessions[] = $row->paymongo_session_id;
                    $row->payment_status = 'unpaid';
                    $row->checkout_started_at = null;
                }
                $row->status = 'Cancelled';
                $row->notes  = self::withVisibleNote($row->notes, $note);
                $row->save();
            }

            return ['code' => 200, 'rows' => $rows, 'refund' => (float) $paid->sum('amount_paid'), 'sessions' => array_unique($sessions)];
        });

        if ($result['code'] !== 200) {
            return $this->fail($result['message'], 'status', $result['code']);
        }

        $rows  = $this->fresh($result['rows']);
        $first = $rows->first();
        $ref   = $this->ref($first);

        if ($target === 'Confirmed') {
            $this->mailApproved($rows);
            AuditLog::log('update', 'Appointment', "Confirmed booking {$ref}", $this->auditMeta(['appointment_ids' => $rows->pluck('id')->all()]));

            return response()->json(['message' => "Booking {$ref} confirmed.", 'appointment' => $this->payload($rows)]);
        }

        // An unfinished online checkout must not be payable after cancelling.
        if (! empty($result['sessions'])) {
            $paymongo = app(PayMongoClient::class);
            foreach ($result['sessions'] as $sessionId) {
                $paymongo->expireSession($sessionId);
            }
        }

        Notification::create([
            'type'           => 'cancelled',
            'title'          => 'Booking Cancelled',
            'description'    => "{$ref} · " . ($first->client->name ?? 'Client') . " — {$reason}",
            'appointment_id' => $first->id,
        ]);
        AuditLog::log('update', 'Appointment', "Cancelled booking {$ref}: {$reason}", $this->auditMeta([
            'appointment_ids' => $rows->pluck('id')->all(),
            'refund_due'      => $result['refund'],
        ], ['severity' => 'warning']));

        return response()->json([
            'message'     => "Booking {$ref} cancelled."
                . ($result['refund'] > 0 ? ' It was paid online — please refund ₱' . number_format($result['refund'], 2) . ' to the client.' : ''),
            'refund_due'  => $result['refund'],
            'appointment' => $this->payload($rows),
        ]);
    }

    /**
     * Close a finished booking: record payment for what is still unpaid
     * (the server computes the amount) and mark it Completed.
     */
    public function settleCashPayment(Request $request, $id): JsonResponse
    {
        $request->merge(['payment_method' => strtolower(trim((string) $request->input('payment_method', 'cash')))]);
        if ($request->input('payment_method') === 'paymaya') {
            $request->merge(['payment_method' => 'maya']);
        }

        $request->validate([
            'payment_method'  => 'required|string|in:' . implode(',', self::PAY_METHODS),
            'amount_received' => 'nullable|numeric|min:0|max:1000000',
            'reference_no'    => ['nullable', 'string', 'min:4', 'max:40', 'regex:/^[A-Za-z0-9\- ]+$/'],
            'notes'           => 'nullable|string|max:300',
        ], [
            'payment_method.in'   => 'Choose Cash, GCash, Maya or QR Ph.',
            'reference_no.regex'  => 'The reference number can only contain letters, numbers and dashes.',
            'reference_no.min'    => 'The reference number looks too short.',
        ]);

        $method = $request->payment_method;

        $result = DB::transaction(function () use ($id, $request, $method) {
            $rows = $this->lockedBooking($id);
            if (! $rows) {
                return ['code' => 404, 'message' => 'Booking not found.'];
            }

            $status = SessionWindow::status($rows);
            if ($status !== 'Completed by Therapist') {
                return ['code' => 422, 'message' => match ($status) {
                    'Completed'   => 'This booking is already completed and paid.',
                    'In Progress' => 'The therapist hasn’t finished this treatment yet.',
                    'Cancelled'   => 'This booking was cancelled.',
                    default       => 'You can settle a booking once the therapist has finished the treatment.',
                }];
            }

            $live   = $rows->reject(fn ($a) => $a->status === 'Cancelled');
            $unpaid = $live->where('payment_status', '!=', 'paid');
            $due    = round((float) $unpaid->sum(fn ($a) => (float) ($a->service->price ?? 0)), 2);

            $received = null;
            if ($due > 0) {
                if ($method === 'cash') {
                    if (! $request->filled('amount_received')) {
                        return ['code' => 422, 'field' => 'amount_received', 'message' => 'Enter the cash amount received from the client.'];
                    }
                    $received = round((float) $request->amount_received, 2);
                    if ($received < $due) {
                        return ['code' => 422, 'field' => 'amount_received', 'message' => 'Cash received (₱' . number_format($received, 2)
                            . ') is less than the amount due (₱' . number_format($due, 2) . ').'];
                    }
                } elseif (! $request->filled('reference_no')) {
                    return ['code' => 422, 'field' => 'reference_no', 'message' => 'Enter the ' . self::METHOD_LABEL[$method] . ' reference number from the client’s receipt.'];
                }
            }

            $now = now();
            $extra = trim(strip_tags((string) $request->notes));
            $receipt = $due > 0
                ? 'Paid at counter: ' . self::METHOD_LABEL[$method] . ' ₱' . number_format($due, 2)
                    . ($request->filled('reference_no') && $method !== 'cash' ? ' (ref ' . trim($request->reference_no) . ')' : '')
                : null;

            foreach ($live as $row) {
                if ($row->payment_status !== 'paid') {
                    $row->payment_status = 'paid';
                    $row->payment_method = $method;
                    $row->amount_paid    = (float) ($row->service->price ?? 0);
                    $row->paid_at        = $now;
                    $row->checkout_started_at = null;
                }
                $row->status = 'Completed';
                foreach (array_filter([$receipt, $extra]) as $line) {
                    $row->notes = self::withInternalNote($row->notes, $line);
                }
                $row->save();
            }

            return ['code' => 200, 'rows' => $rows, 'due' => $due, 'received' => $received];
        });

        if ($result['code'] !== 200) {
            return $this->fail($result['message'], $result['field'] ?? null, $result['code']);
        }

        $rows   = $this->fresh($result['rows']);
        $first  = $rows->first();
        $ref    = $this->ref($first);
        $due    = $result['due'];
        $change = $result['received'] !== null ? round($result['received'] - $due, 2) : 0.0;
        $label  = self::METHOD_LABEL[$method];

        Notification::create([
            'type'           => 'completed',
            'title'          => 'Booking Completed',
            'description'    => "{$ref} · " . ($first->client->name ?? 'Client') . ($due > 0 ? " paid ₱" . number_format($due, 2) . " by {$label}" : ' (already paid online)'),
            'appointment_id' => $first->id,
        ]);
        AuditLog::log('update', 'Appointment', "Settled booking {$ref}" . ($due > 0 ? ": {$label} ₱" . number_format($due, 2) : ' (prepaid online)'), $this->auditMeta([
            'appointment_ids' => $rows->pluck('id')->all(),
            'amount'          => $due,
            'method'          => $method,
            'reference_no'    => $request->reference_no,
        ], ['module' => 'Payments']));

        return response()->json([
            'message'     => $due > 0
                ? "Payment of ₱" . number_format($due, 2) . " recorded. Booking {$ref} is complete." . ($change > 0 ? ' Change: ₱' . number_format($change, 2) . '.' : '')
                : "Booking {$ref} is complete (already paid online).",
            'amount_due'  => $due,
            'change'      => $change,
            'appointment' => $this->payload($rows),
        ]);
    }

    /** Start times that fit the whole booking on a given day. */
    public function rescheduleSlots(Request $request, $id): JsonResponse
    {
        $request->validate([
            'date' => 'required|date_format:Y-m-d|after_or_equal:' . now()->toDateString() . '|before_or_equal:' . now()->addDays(self::MAX_DUTY_DAYS_AHEAD)->toDateString(),
        ], ['date.after_or_equal' => 'Choose today or a later date.']);

        $rows = $this->bookingOr404($id);
        if ($rows instanceof JsonResponse) {
            return $rows;
        }

        $duration    = SessionWindow::duration($rows);
        $therapistId = $rows->reject(fn ($a) => $a->status === 'Cancelled')->pluck('therapist_id')->filter()->first();
        $day         = Carbon::parse($request->date);
        $onDuty      = ! $therapistId || TherapistAvailability::where('therapist_id', $therapistId)->whereDate('date', $day->toDateString())->exists();
        $current     = SessionWindow::start($rows);

        $slots = [];
        for ($t = $day->copy()->setTime(SessionWindow::OPEN_HOUR, 0); $t->copy()->addMinutes($duration)->lte($day->copy()->setTime(SessionWindow::CLOSE_HOUR, 0)); $t->addMinutes(30)) {
            $reason = $this->slotProblem($rows, $t->copy(), $duration, $therapistId, $onDuty);
            $slots[] = [
                'time'      => $t->format('H:i'),
                'label'     => $t->format('g:i A'),
                'available' => $reason === null,
                'reason'    => $reason,
                'current'   => $t->eq($current),
            ];
        }

        return response()->json([
            'date'      => $day->toDateString(),
            'duration'  => $duration,
            'therapist_on_duty' => $onDuty,
            'slots'     => $slots,
        ]);
    }

    public function reschedule(Request $request, $id): JsonResponse
    {
        $request->validate([
            'datetime' => 'required|date_format:Y-m-d H:i',
            'notes'    => 'nullable|string|max:300',
        ], ['datetime.date_format' => 'Choose a date and one of the listed times.']);

        $newStart = Carbon::createFromFormat('Y-m-d H:i', $request->datetime)->seconds(0);

        $result = DB::transaction(function () use ($id, $newStart) {
            $rows = $this->lockedBooking($id);
            if (! $rows) {
                return ['code' => 404, 'message' => 'Booking not found.'];
            }
            $status = SessionWindow::status($rows);
            if (! in_array($status, ['Pending', 'Confirmed'], true)) {
                return ['code' => 422, 'message' => "A booking that is {$status} can’t be rescheduled."];
            }
            if ($newStart->eq(SessionWindow::start($rows))) {
                return ['code' => 422, 'field' => 'datetime', 'message' => 'That is already the booking’s time. Pick a different time.'];
            }

            $duration    = SessionWindow::duration($rows);
            $therapistId = $rows->reject(fn ($a) => $a->status === 'Cancelled')->pluck('therapist_id')->filter()->first();
            $onDuty      = ! $therapistId || TherapistAvailability::where('therapist_id', $therapistId)->whereDate('date', $newStart->toDateString())->exists();

            if ($problem = $this->slotProblem($rows, $newStart, $duration, $therapistId, $onDuty)) {
                return ['code' => 422, 'field' => 'datetime', 'message' => $problem];
            }

            $old = SessionWindow::start($rows);
            foreach ($rows->reject(fn ($a) => $a->status === 'Cancelled') as $row) {
                $row->datetime = $newStart;
                $row->reminder_24h_sent_at = null;
                $row->reminder_2h_sent_at  = null;
                $row->save();
            }

            return ['code' => 200, 'rows' => $rows, 'old' => $old];
        });

        if ($result['code'] !== 200) {
            return $this->fail($result['message'], $result['field'] ?? null, $result['code']);
        }

        $rows  = $this->fresh($result['rows']);
        $first = $rows->first();
        $ref   = $this->ref($first);
        $note  = trim(strip_tags((string) $request->notes));
        if ($note !== '') {
            foreach ($rows as $row) {
                $row->update(['notes' => self::withVisibleNote($row->notes, 'Rescheduled: ' . $note)]);
            }
        }

        Notification::create([
            'type'           => 'confirmed',
            'title'          => 'Booking Rescheduled',
            'description'    => "{$ref} · " . ($first->client->name ?? 'Client') . ' moved from ' . $result['old']->format('M j g:i A') . ' to ' . $newStart->format('M j g:i A'),
            'appointment_id' => $first->id,
        ]);
        AuditLog::log('update', 'Appointment', "Rescheduled booking {$ref} from " . $result['old']->format('Y-m-d H:i') . ' to ' . $newStart->format('Y-m-d H:i'), $this->auditMeta([
            'appointment_ids' => $rows->pluck('id')->all(),
        ]));

        return response()->json([
            'message'     => "Booking {$ref} moved to " . $newStart->format('D, M j · g:i A') . '.',
            'appointment' => $this->payload($this->fresh($rows)),
        ]);
    }

    // ── Builders ──────────────────────────────────────────────────────────────

    private function sessionList($query, bool $newestFirst = false): Collection
    {
        $list = SessionWindow::sessions($query->with(['client', 'therapist', 'service']))
            ->map(fn (Collection $rows) => $this->payload($rows))
            ->sortBy('starts_at');

        return ($newestFirst ? $list->reverse() : $list)->values();
    }

    /** Bookings the desk has to act on, most urgent first. */
    private function attentionList(): Collection
    {
        $now = now();
        $query = Appointment::where(function ($q) use ($now) {
            $q->where(fn ($q) => $q->whereIn('status', ['Pending', 'Confirmed'])->where('datetime', '>=', $now->copy()->subHours(12)))
                ->orWhere('status', 'Completed by Therapist');
        });

        $order = ['settle' => 0, 'overdue' => 1, 'approve' => 2, 'assign' => 3];

        return $this->sessionList($query)
            ->filter(fn ($s) => $s['attention'] !== null)
            ->sortBy(fn ($s) => sprintf('%d-%s', $order[$s['attention']] ?? 9, $s['starts_at']))
            ->values();
    }

    private function payload(Collection $rows): array
    {
        $rows   = $rows->sortBy('id')->values();
        $first  = $rows->first();
        $live   = SessionWindow::live($rows);
        $status = SessionWindow::status($rows);
        $start  = SessionWindow::start($rows);
        $end    = SessionWindow::end($rows);
        $therapist = $live->first(fn ($a) => $a->therapist_id)?->therapist;

        $billable = $rows->reject(fn ($a) => $a->status === 'Cancelled');
        $total    = (float) $billable->sum(fn ($a) => (float) ($a->service->price ?? 0));
        $paid     = (float) $billable->where('payment_status', 'paid')->sum(fn ($a) => (float) $a->amount_paid);
        $due      = (float) $billable->where('payment_status', '!=', 'paid')->sum(fn ($a) => (float) ($a->service->price ?? 0));
        $payStatus = $billable->isNotEmpty() && $billable->every(fn ($a) => $a->payment_status === 'paid')
            ? 'paid'
            : ($billable->contains(fn ($a) => $a->payment_status === 'paid') ? 'partially_paid'
                : ($billable->contains(fn ($a) => $a->payment_status === 'awaiting_payment') ? 'awaiting_payment' : 'unpaid'));

        $now = now();
        $attention = match (true) {
            $status === 'Completed by Therapist' => 'settle',
            in_array($status, ['Pending', 'Confirmed'], true) && $end->lt($now) => 'overdue',
            $status === 'Pending' => 'approve',
            $status === 'Confirmed' && ! $therapist => 'assign',
            default => null,
        };

        [$clientNotes, $contact] = self::splitNotes($rows->pluck('notes')->filter()->unique()->implode("\n"));

        return [
            'id'              => $first->id,
            'ref'             => $this->ref($first),
            'appointment_ids' => $rows->pluck('id')->values(),
            'status'          => $status,
            'attention'       => $attention,
            'starts_at'       => $start->toIso8601String(),
            'ends_at'         => $end->toIso8601String(),
            'datetime'        => $start->format('Y-m-d H:i:s'),
            'duration'        => SessionWindow::duration($rows),
            'service'         => $live->map(fn ($a) => $a->service->name ?? 'Treatment')->implode(' + '),
            'services'        => $rows->map(fn (Appointment $a) => [
                'id'             => $a->id,
                'name'           => $a->service->name ?? 'Treatment',
                'duration'       => (int) ($a->service->duration ?? 60),
                'price'          => (float) ($a->service->price ?? 0),
                'status'         => $a->status,
                'payment_status' => $a->payment_status ?? 'unpaid',
            ])->values(),
            'client' => [
                'id'    => $first->client_id,
                'name'  => $first->client->name ?? 'Client',
                'phone' => $first->client->phone ?? ($contact['Phone'] ?? null),
                'email' => $first->client->email ?? null,
            ],
            'therapist'      => $therapist ? ['id' => $therapist->id, 'name' => $therapist->name] : null,
            'service_type'   => $first->service_type ?? 'walk_in',
            'client_address' => $first->client_address,
            'notes'          => $clientNotes,
            'payment' => [
                'status'         => $payStatus,
                'chosen_method'  => $first->payment_method ?? 'cash',
                'paid_method'    => $billable->firstWhere('payment_status', 'paid')?->payment_method,
                'total'          => round($total, 2),
                'paid'           => round($paid, 2),
                'due'            => round($due, 2),
            ],
        ];
    }

    private function therapistRoster(Carbon $from, int $days): Collection
    {
        $to = $from->copy()->addDays($days - 1)->endOfDay();
        $therapists = User::role('therapist')->orderBy('name')->get();
        $ids = $therapists->pluck('id');

        $duty = TherapistAvailability::whereIn('therapist_id', $ids)
            ->whereBetween('date', [$from->toDateString(), $to->toDateString()])
            ->get()
            ->groupBy('therapist_id')
            ->map(fn ($r) => $r->map(fn ($a) => Carbon::parse($a->date)->toDateString())->unique()->values());

        $booked = SessionWindow::sessions(Appointment::with('service')
            ->whereIn('therapist_id', $ids)
            ->whereIn('status', SessionWindow::BLOCKING)
            ->whereBetween('datetime', [$from, $to]))
            ->groupBy(fn ($rows) => $rows->first()->therapist_id);

        $today = now()->toDateString();
        $now   = now();

        return $therapists->map(function (User $t) use ($duty, $booked, $today, $now) {
            $sessions = collect($booked->get($t->id, []));
            $byDay = $sessions->groupBy(fn ($rows) => SessionWindow::start($rows)->toDateString())->map->count();
            $current = $sessions->first(fn ($rows) => SessionWindow::status($rows) === 'In Progress');
            $dutyDays = $duty->get($t->id, collect())->values();

            return [
                'id'             => $t->id,
                'name'           => $t->name,
                'email'          => $t->email,
                'phone'          => $t->phone,
                'specialty'      => $t->specialty ?: 'Spa therapist',
                'active'         => ($t->status ?? 'active') === 'active',
                'availabilities' => $dutyDays,
                'booked_days'    => $byDay,
                'on_duty_today'  => $dutyDays->contains($today),
                'today_sessions' => (int) ($byDay[$today] ?? 0),
                'in_session'     => $current ? ['client' => $current->first()->client->name ?? 'Client', 'until' => SessionWindow::end($current)->format('g:i A')] : null,
            ];
        });
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private function lockedBooking($id): ?Collection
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

    private function bookingOr404($id): Collection|JsonResponse
    {
        $first = Appointment::find((int) $id);

        return $first
            ? SessionWindow::rowsOf($first, ['service', 'client', 'therapist'])
            : response()->json(['message' => 'Booking not found.'], 404);
    }

    private function fresh(Collection $rows): Collection
    {
        return Appointment::with(['service', 'client', 'therapist'])->whereIn('id', $rows->pluck('id'))->orderBy('id')->get();
    }

    /** Why a booking can't move to $start, or null if it can. */
    private function slotProblem(Collection $rows, Carbon $start, int $duration, ?int $therapistId, bool $onDuty): ?string
    {
        $end = $start->copy()->addMinutes($duration);

        if ($start->lte(now())) {
            return 'Time has passed';
        }
        if (! SessionWindow::withinHours($start, $end)) {
            return 'Outside opening hours (9 AM – 9 PM)';
        }
        if ($therapistId) {
            if (! $onDuty) {
                return 'Therapist is off this day';
            }
            if (SessionWindow::therapistConflict($therapistId, $start, $end, $rows->pluck('id')->all())) {
                return 'Therapist is busy';
            }

            return null;
        }

        $working = User::role('therapist')->whereHas('availabilities', fn ($q) => $q->whereDate('date', $start->toDateString()))->count();
        if ($working === 0) {
            return 'No therapist on duty';
        }
        if (SessionWindow::overlappingSessionCount($start, $end, $rows->pluck('id')->all()) >= $working) {
            return 'Fully booked';
        }

        return null;
    }

    private function therapistOr422(int $id): User|JsonResponse
    {
        $user = User::find($id);

        return $user && $user->hasRole('therapist')
            ? $user
            : $this->fail('That person is not a therapist.', 'therapist_id');
    }

    private function activeSessionsOn(int $therapistId, string $date): int
    {
        return SessionWindow::sessions(Appointment::where('therapist_id', $therapistId)->whereIn('status', SessionWindow::BLOCKING)->onDate($date))->count();
    }

    private function mailApproved(Collection $rows): void
    {
        $first = $rows->first();
        if (! $first->client?->email || BookingGroup::alreadyMailed($first)) {
            return;
        }
        try {
            Mail::to($first->client->email)->queue(new BookingApprovedMail($rows->reject(fn ($a) => $a->status === 'Cancelled')->values()));
            BookingGroup::markMailed($first);
        } catch (\Throwable $e) {
            Log::error('Failed to send booking approved email: ' . $e->getMessage());
        }
    }

    private function fail(string $message, ?string $field = null, int $code = 422): JsonResponse
    {
        return response()->json(array_filter([
            'message' => $message,
            'errors'  => $field ? [$field => [$message]] : null,
        ]), $code);
    }

    private function ref(Appointment $a): string
    {
        return '#' . str_pad((string) $a->id, 5, '0', STR_PAD_LEFT);
    }

    private function auditMeta(array $metadata = [], array $overrides = []): array
    {
        return $overrides + [
            'actor'      => auth()->user()->name ?? 'Staff',
            'actor_role' => 'staff',
            'module'     => 'Staff Portal',
            'severity'   => 'info',
            'metadata'   => $metadata ?: null,
        ];
    }

    private const CONTACT_MARKER = '[Billing & Contact Info]';

    /** Add a line the client can read (above the internal contact block). */
    private static function withVisibleNote(?string $notes, string $line): string
    {
        $notes = (string) $notes;
        $pos = strpos($notes, self::CONTACT_MARKER);
        if ($pos === false) {
            return trim($notes . "\n" . $line);
        }

        return trim(rtrim(substr($notes, 0, $pos)) . "\n" . $line) . "\n\n" . substr($notes, $pos);
    }

    /** Add a desk-only line (below the contact block, which clients never see). */
    private static function withInternalNote(?string $notes, string $line): string
    {
        $notes = (string) $notes;

        return str_contains($notes, self::CONTACT_MARKER)
            ? $notes . "\n" . $line
            : trim($notes . "\n\n" . self::CONTACT_MARKER . "\n" . $line);
    }

    /** [client-written notes, contact fields] */
    private static function splitNotes(string $notes): array
    {
        $pos = strpos($notes, self::CONTACT_MARKER);
        $client = trim($pos === false ? $notes : substr($notes, 0, $pos));
        $client = trim(preg_replace('/\[System:[^\]]*\]/', '', $client));
        $contact = [];
        if ($pos !== false) {
            foreach (preg_split('/\R/', substr($notes, $pos + strlen(self::CONTACT_MARKER))) as $line) {
                if (str_contains($line, ':')) {
                    [$k, $v] = array_map('trim', explode(':', $line, 2));
                    $contact[$k] = $v;
                }
            }
        }

        return [$client, $contact];
    }
}
