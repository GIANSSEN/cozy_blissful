<?php

namespace App\Http\Controllers\API;

use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\Notification;
use App\Models\Service;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Str;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\DB;
use Illuminate\Http\JsonResponse;
use App\Models\AuditLog;
use App\Mail\BookingConfirmationMail;
use App\Traits\ValidatesBookingCapacity;
use App\Services\PayMongoClient;

class ClientController extends Controller
{
    use ValidatesBookingCapacity;

    /**
     * Display client bookings and active options.
     */
    public function index(Request $request)
    {
        $user = $request->user();

        // Fetch real appointments for this user
        $appointments = Appointment::with(['therapist', 'service'])
            ->where('client_id', $user->id)
            ->orderBy('datetime', 'desc')
            ->get();

        // Group appointments by booking_group_id so multi-service packages appear as ONE logical record.
        // Single appointments with null booking_group_id remain their own distinct record.
        $grouped = $appointments->groupBy(function ($appt) {
            return $appt->booking_group_id ?: ('single_' . $appt->id);
        });

        $bookings = $grouped->map(function ($group) {
            $first = $group->first();
            $isMulti = $group->count() > 1;

            $totalPrice = (float) $group->sum(fn($a) => (float) ($a->service->price ?? 0));
            $totalDuration = (int) $group->sum(fn($a) => (int) ($a->service->duration ?? 60));
            $totalPaid = (float) $group->sum(fn($a) => (float) ($a->amount_paid ?? 0));

            $allPaid = $group->every(fn($a) => $a->payment_status === 'paid');
            $anyAwaiting = $group->contains(fn($a) => $a->payment_status === 'awaiting_payment');
            $paymentStatus = $allPaid ? 'paid' : ($anyAwaiting ? 'awaiting_payment' : 'unpaid');

            $servicesList = $group->map(function ($a) {
                return [
                    'id'               => $a->id,
                    'service_id'       => $a->service_id,
                    'name'             => $a->service ? $a->service->name : 'Custom Service',
                    'price'            => $a->service ? (float) $a->service->price : 0,
                    'duration'         => $a->service ? (int) $a->service->duration : 60,
                    'category'         => $a->service ? $a->service->category : null,
                    'therapist_name'   => $a->therapist ? $a->therapist->name : 'Awaiting Assignment',
                    'payment_status'   => $a->payment_status ?? 'unpaid',
                ];
            })->values()->toArray();

            $serviceNames = $group->map(fn($a) => $a->service ? $a->service->name : 'Custom Service')->values();
            $serviceLabel = $serviceNames->implode(', ');

            return [
                'id'                  => $first->id,
                'appointment_ids'     => $group->pluck('id')->values()->toArray(),
                'booking_group_id'    => $first->booking_group_id,
                'is_multi_service'    => $isMulti,
                'services_count'      => $group->count(),
                'therapist_name'      => $first->therapist ? $first->therapist->name : 'Awaiting Assignment',
                'therapist_id'        => $first->therapist_id,
                'service'             => $serviceLabel,
                'services'            => $servicesList,
                'service_id'          => $first->service_id,
                'service_price'       => $totalPrice,
                'total_price'         => $totalPrice,
                'service_duration'    => $totalDuration,
                'datetime'            => $first->datetime->format('Y-m-d H:i:s'),
                'status'              => $first->status,
                'notes'               => $first->notes,
                'service_type'        => $first->service_type ?? 'walk_in',
                'client_address'      => $first->client_address,
                'payment_status'      => $paymentStatus,
                'payment_method'      => $first->payment_method ?? 'cash',
                'amount_paid'         => $totalPaid > 0 ? $totalPaid : ($allPaid ? $totalPrice : null),
                'paid_at'             => $first->paid_at ? $first->paid_at->format('Y-m-d H:i:s') : null,
                'paymongo_session_id' => $first->paymongo_session_id,
            ];
        })->values();

        // Fetch active services
        $availableServices = Service::where('status', 'active')->get()->map(function ($s) {
            return [
                'id' => $s->id,
                'name' => $s->name,
                'category' => $s->category,
                'price' => $s->price,
                'duration' => (int) $s->duration,
                'description' => $s->description,
                'image' => $s->image,
            ];
        });

        // Fetch therapist list
        $therapists = User::role('therapist')->active()->orderBy('name')->get()->map(function ($t) {
            return [
                'id' => $t->id,
                'name' => $t->name,
                'specialty' => $t->specialty ?: 'Spa Professional',
            ];
        });

        return response()->json([
            'message' => 'Client bookings retrieved successfully',
            'client_name' => $user->name,
            'client_email' => $user->email,
            'client_phone' => $user->phone ?? '',
            'bookings' => $bookings,
            'available_services' => $availableServices,
            'available_therapists' => $therapists,
        ]);
    }

    /**
     * Return available time slots for a given date and service.
     * GET /booking/available-slots?date=YYYY-MM-DD&service_id=X&therapist_id=Y&total_duration=Z
     * 
     * Optimized with database-level filtering and Redis caching
     */
    public function getAvailableSlots(Request $request)
    {
        $request->validate([
            'date' => 'required|date_format:Y-m-d|after_or_equal:today',
            'service_id' => 'required|exists:services,id',
            'therapist_id' => 'nullable|exists:users,id',
            'total_duration' => 'sometimes|integer|min:15|max:480', // for multi-service bookings
        ]);

        $service = Service::findOrFail($request->service_id);
        $duration = max(15, (int) $service->duration);
        // Use total_duration if provided (for multi-service), otherwise use single service duration
        $effectiveDuration = $request->filled('total_duration')
            ? min(480, max(15, (int) $request->total_duration))
            : $duration;
        $date = Carbon::parse($request->date)->startOfDay();
        $dateString = $date->toDateString();
        $requestedTherapistId = $request->therapist_id;

        // Salon operating hours: 9:00 AM – 9:00 PM (computed live — no stale slot caching)
        $openTime = $date->copy()->setTime(9, 0);
        $closeTime = $date->copy()->setTime(21, 0);

        // Generate candidate slots every 30 minutes - use EFFECTIVE DURATION for boundary check
        $slots = [];
        $cursor = $openTime->copy();
        while ($cursor->copy()->addMinutes($effectiveDuration)->lte($closeTime)) {
            $slots[] = $cursor->format('H:i');
            $cursor->addMinutes(30);
        }

        $basePayload = [
            'date' => $dateString,
            'service_id' => $service->id,
            'service_name' => $service->name,
            'service_duration' => $duration,
            'effective_duration' => $effectiveDuration,
            'therapist_id' => $requestedTherapistId,
        ];

        if (empty($slots)) {
            return response()->json(array_merge($basePayload, [
                'salon_capacity' => 0,
                'available_slots' => [],
                'all_slots' => [],
                'booked_slots' => [],
            ]));
        }

        // Therapists on duty this date. Not cached: the roster can change at any moment
        // (staff/therapist duty toggles) and a stale roster would over- or under-book.
        $workingTherapists = User::role('therapist')->active()
            ->whereHas('availabilities', fn($q) => $q->whereDate('date', $dateString))
            ->pluck('id')
            ->toArray();

        if (empty($workingTherapists)) {
            // Fallback: all active therapists count toward capacity (concierge matching)
            $workingTherapists = User::role('therapist')->active()->pluck('id')->toArray();
        }

        $salonCapacity = max(1, count($workingTherapists));

        // Convert slot times to minutes for overlap checks - use EFFECTIVE DURATION
        $slotMinutes = array_map(function ($slot) {
            [$h, $m] = explode(':', $slot);
            return (int) $h * 60 + (int) $m;
        }, $slots);
        $slotEndMinutes = array_map(fn($start) => $start + $effectiveDuration, $slotMinutes);

        // Release online checkouts left unfinished for 30 minutes. The booking
        // itself is kept: the client can still pay at the counter or try again.
        PayMongoClient::releaseStaleHolds();

        $existingAppointments = Appointment::query()
            ->select('id', 'therapist_id', 'datetime', 'service_id')
            ->with(['service:id,duration'])
            ->whereIn('status', ['Pending', 'Confirmed'])
            ->onDate($dateString)
            ->when($requestedTherapistId, fn($q) => $q->where('therapist_id', $requestedTherapistId))
            ->get();

        // Past-slot guard: slots starting within the lead window are treated as booked.
        // Prevents clients from picking a time that already passed today.
        $now = Carbon::now();
        $isToday = $now->toDateString() === $dateString;
        $pastCutoffMin = ((int) $now->format('H')) * 60 + ((int) $now->format('i')) + 15;

        // Build interval map: therapist_id -> list of [start_min, end_min]
        $therapistIntervals = [];
        foreach ($existingAppointments as $appt) {
            $therapistId = $appt->therapist_id ?? 0; // 0 for unassigned
            $startMin = (int) $appt->datetime->format('H') * 60 + (int) $appt->datetime->format('i');
            $dur = $appt->service ? max(15, (int) $appt->service->duration) : 60;
            $endMin = $startMin + $dur;

            if (!isset($therapistIntervals[$therapistId])) {
                $therapistIntervals[$therapistId] = [];
            }
            $therapistIntervals[$therapistId][] = [$startMin, $endMin];
        }

        // Filter slots - use EFFECTIVE DURATION for overlap check
        $availableSlots = [];
        foreach ($slots as $index => $slotTime) {
            $slotStart = $slotMinutes[$index];
            $slotEnd = $slotEndMinutes[$index];

            if ($isToday && $slotStart <= $pastCutoffMin) {
                continue; // already passed today — mark as booked below
            }

            if ($requestedTherapistId) {
                // Check only requested therapist's intervals
                $intervals = $therapistIntervals[$requestedTherapistId] ?? [];
                $conflict = false;
                foreach ($intervals as [$start, $end]) {
                    if ($slotStart < $end && $slotEnd > $start) {
                        $conflict = true;
                        break;
                    }
                }
                if (!$conflict) {
                    $availableSlots[] = $slotTime;
                }
            } else {
                // Count overlapping appointments across all therapists
                $overlapCount = 0;
                foreach ($therapistIntervals as $intervals) {
                    foreach ($intervals as [$start, $end]) {
                        if ($slotStart < $end && $slotEnd > $start) {
                            $overlapCount++;
                            break; // Count each therapist-block once per slot
                        }
                    }
                }
                if ($overlapCount < $salonCapacity) {
                    $availableSlots[] = $slotTime;
                }
            }
        }

        $bookedSlots = array_values(array_diff($slots, $availableSlots));

        return response()->json(array_merge($basePayload, [
            'salon_capacity' => $salonCapacity,
            'available_slots' => array_values($availableSlots),
            'all_slots' => array_values($slots),
            'booked_slots' => array_values($bookedSlots),
        ]));
    }

    /**
     * Create a real booking for the client (supports multiple services).
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function store(Request $request): JsonResponse
    {
        // Normalise the mobile number (strip spaces, dashes, brackets) so
        // "0917 123 4567" and "+63 917-123-4567" validate the same way.
        if ($request->filled('client_phone')) {
            $request->merge([
                'client_phone' => preg_replace('/[\s\-()]/', '', (string) $request->input('client_phone')),
            ]);
        }

        $request->validate([
            'service_ids' => 'sometimes|array|min:1|max:10',
            'service_ids.*' => 'distinct|exists:services,id',
            'service_id' => 'sometimes|exists:services,id', // backward compat
            'primary_service_id' => 'sometimes|exists:services,id',
            'therapist_id' => 'nullable|exists:users,id',
            'datetime' => 'required|date|after:now',
            'total_duration' => 'sometimes|integer|min:15|max:480',
            'notes' => 'nullable|string|max:2000|not_regex:/<[^>]*>/',
            'client_name' => 'required|string|min:2|max:150',
            'client_phone' => ['required', 'string', 'regex:/^(\+?63|0)9\d{9}$/'],
            'client_address' => 'nullable|string|max:500',
            'service_type' => 'nullable|string|in:walk_in,home_service,salon,home',
            'payment_method' => 'nullable|string|in:cash,gcash,maya,qrph,online',
        ], [
            'client_name.required' => 'Please provide your full name.',
            'client_name.min' => 'Full name must be at least 2 characters.',
            'client_phone.required' => 'Please provide your mobile number.',
            'client_phone.regex' => 'Please enter a valid PH mobile number (e.g. 0917 123 4567).',
            'service_ids.*.distinct' => 'The same treatment was selected twice.',
            'datetime.after' => 'That time slot is already in the past. Please choose a future time.',
            'notes.not_regex' => 'Special requests cannot contain HTML tags.',
        ]);

        /** @var User $user */
        $user = $request->user();

        // Normalize service delivery type: walk_in or home_service
        $rawType = strtolower((string) ($request->input('service_type') ?? 'walk_in'));
        $serviceType = in_array($rawType, ['home', 'home_service'], true) ? 'home_service' : 'walk_in';

        if ($serviceType === 'home_service' && mb_strlen(trim((string) $request->input('client_address'))) < 8) {
            return response()->json([
                'message' => 'Please provide your complete destination address for Home Service.',
                'errors' => ['client_address' => ['Address is required for Home Service delivery.']],
            ], 422);
        }

        // ── Anti-spam & active booking limits guard ───────────────────────────
        if ($spamResponse = $this->enforceAntiSpamAndLimits($user, $request)) {
            return $spamResponse;
        }

        // Determine services: prefer service_ids array, fall back to single service_id
        $serviceIds = (array) ($request->input('service_ids') ?: []);
        if (empty($serviceIds) && $request->filled('service_id')) {
            $serviceIds = [$request->input('service_id')];
        }
        if (empty($serviceIds)) {
            return response()->json(['message' => 'At least one service must be selected.'], 422);
        }

        $services = Service::whereIn('id', $serviceIds)->where('status', 'active')->get();
        if ($services->count() !== count(array_unique($serviceIds))) {
            return response()->json([
                'message' => 'One or more selected treatments are no longer available. Please review your selection.',
                'errors' => ['service_ids' => ['Inactive or unknown service selected.']],
            ], 422);
        }

        // Primary service for slot fetching / capacity check
        $primaryServiceId = $request->input('primary_service_id') ?? $serviceIds[0];
        $primaryService = $services->firstWhere('id', $primaryServiceId) ?? $services->first();
        $totalDuration = $request->filled('total_duration') ? (int) $request->total_duration : (int) $services->sum('duration');

        try {
            $parsedDatetime = Carbon::parse($request->datetime);
        } catch (\Exception $e) {
            return response()->json(['message' => 'Invalid date time format.'], 422);
        }

        // ── Operating-hours guard: the whole visit must fit 9:00 AM – 9:00 PM ──
        $startMin = (int) $parsedDatetime->format('H') * 60 + (int) $parsedDatetime->format('i');
        if ($startMin < 9 * 60 || $startMin + max(15, $totalDuration) > 21 * 60) {
            return response()->json([
                'message' => 'Your visit must fit within salon hours (9:00 AM – 9:00 PM). Please pick an earlier slot or remove a treatment.',
                'errors' => ['datetime' => ['Outside operating hours.']],
            ], 422);
        }

        if ($request->filled('therapist_id') && ! User::role('therapist')->active()->whereKey((int) $request->therapist_id)->exists()) {
            return response()->json([
                'message' => 'The selected specialist is not available. Please choose another specialist or Any Specialist.',
                'errors' => ['therapist_id' => ['This specialist is not available.']],
            ], 422);
        }

        // ── Concurrency & Capacity check (use total duration for capacity) ────
        if ($request->filled('therapist_id')) {
            if ($this->therapistHasConflict((int) $request->therapist_id, $parsedDatetime, $totalDuration)) {
                return response()->json([
                    'message' => 'The selected specialist is not available at this time. Please pick another slot or choose Any Specialist.',
                    'errors' => ['datetime' => ['Specialist time conflict — therapist already has a booking during this window.']],
                ], 422);
            }
        } else {
            if ($this->salonAtCapacity($parsedDatetime, $totalDuration)) {
                return response()->json([
                    'message' => 'All specialist slots are fully booked for this time window. Please select an adjacent time slot.',
                    'errors' => ['datetime' => ['Salon capacity reached for this time window.']],
                ], 422);
            }
        }

        // Auto-update user phone if provided and not yet saved
        if ($request->filled('client_phone') && empty($user->phone)) {
            $user->update(['phone' => $request->client_phone]);
        }

        $validMethods = ['cash', 'gcash', 'maya', 'qrph', 'online'];
        $chosenMethod = in_array(strtolower((string) ($request->payment_method ?? 'cash')), $validMethods, true)
            ? strtolower((string) $request->payment_method)
            : 'cash';

        $combinedNotes = $this->formatBillingNotes($request, $user, $serviceType);

        // ── Create appointments within transaction ─────────────────────────────
        $appointments = $this->createBookingGroup($user, $services, $request, $parsedDatetime, $combinedNotes, $chosenMethod, $serviceType);

        // ── Single consolidated Gmail per checkout (multi-service included) ──
        if ($user->email) {
            try {
                Mail::to($user->email)->queue(new BookingConfirmationMail(collect($appointments)));
            } catch (\Exception $e) {
                Log::error('Failed to send booking confirmation email: ' . $e->getMessage());
            }
        }

        $payload = $this->buildBookingResponse($appointments, $services, $primaryService, $totalDuration, $chosenMethod, $serviceType);

        return response()->json($payload, 201);
    }

    /**
     * Enforce anti-spam rules and check client active booking capacity.
     */
    private function enforceAntiSpamAndLimits(User $user, Request $request): ?JsonResponse
    {
        // 1. Release online checkouts left unfinished for 30 minutes (booking is kept)
        PayMongoClient::releaseStaleHolds();

        // 2. Active bookings limit guard: maximum 3 active uncompleted booking groups per client
        $activeBookingsCount = Appointment::where('client_id', $user->id)
            ->whereIn('status', ['Pending', 'Confirmed'])
            ->where('datetime', '>=', Carbon::now()->subHours(2))
            ->selectRaw('COALESCE(booking_group_id, CAST(id AS text)) as group_key')
            ->distinct()
            ->count();

        if ($activeBookingsCount >= 3) {
            AuditLog::log(
                'booking_limit_blocked',
                'Appointment',
                "Client {$user->name} (#{$user->id}) blocked: reached max limit of 3 active bookings ({$activeBookingsCount} active). Spam/hoarding prevented.",
                [
                    'actor'      => $user->name,
                    'actor_role' => 'client',
                    'severity'   => 'warning',
                    'ip_address' => $request->ip(),
                ]
            );

            return response()->json([
                'message' => "You already have {$activeBookingsCount} upcoming bookings — the most you can hold at once is 3. Please attend, reschedule or cancel one from My Bookings before booking again.",
                'error_code' => 'ACTIVE_BOOKINGS_LIMIT_REACHED',
                'active_count' => $activeBookingsCount,
                'max_allowed'  => 3,
            ], 422);
        }

        return null;
    }

    /**
     * Create appointments in a transaction sharing a group UUID.
     *
     * @param User $user
     * @param \Illuminate\Database\Eloquent\Collection $services
     * @param Request $request
     * @param Carbon $parsedDatetime
     * @param string $combinedNotes
     * @param string $chosenMethod
     * @param string $serviceType
     * @return Appointment[]
     */
    private function createBookingGroup(User $user, $services, Request $request, Carbon $parsedDatetime, string $combinedNotes, string $chosenMethod, string $serviceType = 'walk_in'): array
    {
        $groupId = (string) Str::uuid();
        $clientAddress = $request->input('client_address') ? trim($request->input('client_address')) : null;

        return DB::transaction(function () use ($user, $services, $request, $parsedDatetime, $combinedNotes, $chosenMethod, $groupId, $serviceType, $clientAddress) {
            $created = [];
            foreach ($services as $svc) {
                $appointment = Appointment::create([
                    'client_id'        => $user->id,
                    'therapist_id'     => $request->therapist_id,
                    'service_id'       => $svc->id,
                    'datetime'         => $parsedDatetime,
                    'status'           => 'Pending',
                    'notes'            => $combinedNotes,
                    'booking_group_id' => $groupId,
                    'payment_status'   => 'unpaid',
                    'payment_method'   => $chosenMethod,
                    'service_type'     => $serviceType,
                    'client_address'   => $clientAddress,
                ]);
                $created[] = $appointment;
            }

            // Single admin notification for the entire group
            $serviceNames = $services->pluck('name')->implode(', ');
            $modeTag = $serviceType === 'home_service' ? ' [Home Service]' : ' [Walk-in / In-Spa]';
            Notification::create([
                'type'           => 'new_booking',
                'title'          => 'New ' . ($serviceType === 'home_service' ? 'Home Service' : 'Walk-in') . ' Booking Received',
                'description'    => $user->name . ' — ' . $serviceNames . $modeTag . ' on ' . $parsedDatetime->format('M d, g:i A'),
                'appointment_id' => $created[0]->id,
            ]);

            foreach ($created as $appt) {
                $appt->load(['client', 'therapist', 'service']);
            }

            return $created;
        });
    }

    /**
     * Format response payload for created bookings.
     */
    private function buildBookingResponse(array $appointments, $services, $primaryService, int $totalDuration, string $chosenMethod, string $serviceType = 'walk_in'): array
    {
        $firstAppt = $appointments[0];
        $groupId = $firstAppt->booking_group_id;

        $serviceData = $services->map(function ($svc) {
            return [
                'id'       => $svc->id,
                'name'     => $svc->name,
                'price'    => (float) $svc->price,
                'duration' => (int) $svc->duration,
                'category' => $svc->category,
                'image'    => $svc->image,
            ];
        })->values()->toArray();

        $totalPrice = (float) $services->sum('price');

        return [
            'message' => count($appointments) === 1 ? 'Booking created successfully!' : count($appointments) . ' bookings created successfully!',
            'booking' => [
                'id'               => $firstAppt->id,
                'appointment_ids'  => collect($appointments)->pluck('id')->values()->toArray(),
                'booking_group_id' => $groupId,
                'is_multi_service' => count($appointments) > 1,
                'services_count'   => count($appointments),
                'therapist_name'   => $firstAppt->therapist ? $firstAppt->therapist->name : 'Awaiting Assignment',
                'therapist_id'     => $firstAppt->therapist_id,
                'service'          => $primaryService ? $primaryService->name : 'Service',
                'services'         => $serviceData,
                'service_price'    => $totalPrice,
                'total_price'      => $totalPrice,
                'service_duration' => $totalDuration,
                'datetime'         => $firstAppt->datetime->format('Y-m-d H:i:s'),
                'status'           => 'Pending',
                'notes'            => $firstAppt->notes,
                'service_type'     => $firstAppt->service_type ?? $serviceType,
                'client_address'   => $firstAppt->client_address,
                'payment_status'   => 'unpaid',
                'payment_method'   => $chosenMethod,
            ],
        ];
    }

    /**
     * Client cancels their own appointment.
     * Only Pending or Confirmed appointments can be cancelled.
     */
    public function cancel(Request $request, $id)
    {
        $user = $request->user();
        $appt = Appointment::where('id', $id)
            ->where('client_id', $user->id)
            ->firstOrFail();

        if (in_array($appt->status, ['Cancelled', 'Completed'])) {
            return response()->json([
                'message' => "This appointment is already {$appt->status} and cannot be cancelled.",
            ], 422);
        }

        $result = DB::transaction(function () use ($appt, $user) {
            if ($appt->booking_group_id) {
                Appointment::where('booking_group_id', $appt->booking_group_id)
                    ->where('client_id', $user->id)
                    ->update(['status' => 'Cancelled']);
                $appt->status = 'Cancelled';
            } else {
                $appt->status = 'Cancelled';
                $appt->save();
            }
            return $appt;
        });

        // Close any PayMongo checkout still open for this booking, so it cannot be paid after cancelling.
        $openCheckouts = Appointment::where('client_id', $user->id)
            ->when(
                $appt->booking_group_id,
                fn ($q) => $q->where('booking_group_id', $appt->booking_group_id),
                fn ($q) => $q->whereKey($appt->id)
            )
            ->where('payment_status', 'awaiting_payment')
            ->whereNotNull('paymongo_session_id');
        foreach ((clone $openCheckouts)->distinct()->pluck('paymongo_session_id') as $sessionId) {
            app(PayMongoClient::class)->expireSession($sessionId);
        }
        $openCheckouts->update(['payment_status' => 'unpaid', 'checkout_started_at' => null]);

        return response()->json([
            'message' => 'Appointment cancelled successfully.',
            'booking' => [
                'id' => $result->id,
                'status' => $result->status,
            ],
        ]);
    }

    /**
     * Client reschedules their own appointment to a new datetime.
     * Resets reminder flags so fresh emails are sent for the new time.
     */
    public function reschedule(Request $request, $id)
    {
        $request->validate([
            'datetime' => 'required|date|after:now',
            'therapist_id' => 'nullable|exists:users,id',
        ]);

        $user = $request->user();
        $appt = Appointment::with('service')
            ->where('id', $id)
            ->where('client_id', $user->id)
            ->firstOrFail();

        if (in_array($appt->status, ['Cancelled', 'Completed'])) {
            return response()->json([
                'message' => "This appointment is {$appt->status} and cannot be rescheduled.",
            ], 422);
        }

        try {
            $parsedDatetime = Carbon::parse($request->datetime);
        } catch (\Exception $e) {
            return response()->json(['message' => 'Invalid date time format.'], 422);
        }

        $duration = $appt->booking_group_id
            ? (int) Appointment::where('booking_group_id', $appt->booking_group_id)->with('service')->get()->sum(fn($a) => (int) ($a->service->duration ?? 60))
            : ($appt->service ? (int) $appt->service->duration : 60);

        if ($request->filled('therapist_id') && ! User::role('therapist')->active()->whereKey((int) $request->therapist_id)->exists()) {
            return response()->json([
                'message' => 'The selected specialist is not available. Please choose another specialist or Any Specialist.',
                'errors' => ['therapist_id' => ['This specialist is not available.']],
            ], 422);
        }

        $targetTherapistId = $request->has('therapist_id') ? $request->therapist_id : $appt->therapist_id;

        if ($targetTherapistId) {
            if ($this->therapistHasConflict((int) $targetTherapistId, $parsedDatetime, $duration, (int) $appt->id)) {
                return response()->json([
                    'message' => 'The selected specialist is not available at this rescheduled time. Please choose another slot.',
                    'errors' => ['datetime' => ['Specialist time conflict for requested reschedule window.']],
                ], 422);
            }
        } else {
            if ($this->salonAtCapacity($parsedDatetime, $duration, (int) $appt->id)) {
                return response()->json([
                    'message' => 'All specialist slots are fully booked for this reschedule window. Please choose another time.',
                    'errors' => ['datetime' => ['Salon capacity reached for this reschedule window.']],
                ], 422);
            }
        }

        // Update datetime and reset reminder flags across all siblings in group
        DB::transaction(function () use ($appt, $user, $parsedDatetime, $targetTherapistId, $request) {
            $updateData = [
                'datetime' => $parsedDatetime,
                'reminder_24h_sent_at' => null,
                'reminder_2h_sent_at' => null,
            ];
            if ($request->has('therapist_id')) {
                $updateData['therapist_id'] = $targetTherapistId;
            }

            if ($appt->booking_group_id) {
                Appointment::where('booking_group_id', $appt->booking_group_id)
                    ->where('client_id', $user->id)
                    ->update($updateData);
                $appt->datetime = $parsedDatetime;
                if ($request->has('therapist_id')) {
                    $appt->therapist_id = $targetTherapistId;
                }
            } else {
                $appt->update($updateData);
            }
        });

        return response()->json([
            'message' => 'Appointment rescheduled successfully!',
            'booking' => [
                'id' => $appt->id,
                'datetime' => $appt->datetime->format('Y-m-d H:i:s'),
                'therapist_id' => $appt->therapist_id,
                'status' => $appt->status,
            ],
        ]);
    }

    /**
     * Build structured notes with client billing & address details.
     */
    private function formatBillingNotes(Request $request, $user, string $serviceType = 'walk_in'): string
    {
        $billingDetails = [];
        $typeLabel = ($serviceType === 'home_service') ? 'Home Service (We Come To You)' : 'Walk-in (Visit Salon)';
        $billingDetails[] = 'Service Delivery: ' . $typeLabel;

        if ($request->filled('client_name') && $request->client_name !== $user->name) {
            $billingDetails[] = 'Billing Name: ' . trim($request->client_name);
        }
        if ($request->filled('client_phone')) {
            $billingDetails[] = 'Phone: ' . trim($request->client_phone);
        }
        if ($request->filled('client_address')) {
            $billingDetails[] = 'Address: ' . trim($request->client_address);
        }

        $combinedNotes = trim($request->notes ?? '');
        if (!empty($billingDetails)) {
            $billingBlock = "[Billing & Contact Info]\n" . implode("\n", $billingDetails);
            $combinedNotes = $combinedNotes ? $combinedNotes . "\n\n" . $billingBlock : $billingBlock;
        }

        return $combinedNotes;
    }
}

