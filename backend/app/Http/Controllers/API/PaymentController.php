<?php

namespace App\Http\Controllers\API;

use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Services\PayMongoClient;
use Carbon\Carbon;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * PayMongo online payments (GCash, Maya, QR Ph) through hosted checkout.
 *
 * Flow:
 *  1. GET  /payment/summary                → what is still owed and whether it can be paid online
 *  2. POST /payment/create-checkout-session → expires any older checkout, opens a new one, returns its URL
 *  3. PayMongo redirects back to /payment/success or /payment/cancel
 *  4. GET  /payment/verify (polled) and the signed webhook both settle the payment — whichever comes first
 *  5. POST /payment/cancel-checkout          → client backed out: expire the checkout, booking stays unpaid
 *
 * Only appointments that are not cancelled and not yet paid are ever charged.
 */
class PaymentController extends Controller
{
    public function __construct(private PayMongoClient $paymongo)
    {
    }

    // ── 1. Payment summary ────────────────────────────────────────────────────

    public function summary(Request $request): JsonResponse
    {
        $request->validate(['appointment_id' => 'required|integer']);

        PayMongoClient::releaseStaleHolds();

        $group = $this->clientGroupOr404((int) $request->appointment_id);
        if ($group instanceof JsonResponse) {
            return $group;
        }

        return response()->json($this->summaryPayload($group));
    }

    // ── 2. Create checkout session ────────────────────────────────────────────

    public function createCheckoutSession(Request $request): JsonResponse
    {
        $request->validate([
            'appointment_id'         => 'nullable|integer',
            'appointment_ids'        => 'nullable|array|min:1|max:20',
            'appointment_ids.*'      => 'integer',
            'payment_method_types'   => 'required|array|min:1',
            'payment_method_types.*' => 'string|in:gcash,paymaya,qrph',
            'frontend_url'           => 'nullable|string|max:255',
        ]);

        $ids = collect($request->input('appointment_ids') ?: [$request->input('appointment_id')])
            ->filter()->map(fn ($id) => (int) $id)->unique()->values();

        if ($ids->isEmpty()) {
            return response()->json(['message' => 'Choose a booking to pay for.'], 422);
        }

        $owned = Appointment::whereIn('id', $ids)->where('client_id', auth()->id())->count();
        if ($owned !== $ids->count()) {
            return response()->json(['message' => 'You can only pay for your own bookings.'], 403);
        }

        $group = $this->clientGroup($ids->first());
        if ($ids->diff($group->pluck('id'))->isNotEmpty()) {
            return response()->json(['message' => 'Please pay for one booking at a time.'], 422);
        }

        // One checkout at a time per booking — a double click must not open two.
        $lock = Cache::lock('paymongo-checkout:' . $this->groupKey($group), 30);
        if (! $lock->get()) {
            return response()->json(['message' => 'Your checkout is already being prepared. Please wait a moment.'], 409);
        }

        try {
            return $this->openCheckout($request, $group);
        } finally {
            $lock->release();
        }
    }

    private function openCheckout(Request $request, Collection $group): JsonResponse
    {
        // A checkout opened earlier may already have been paid in another tab.
        foreach ($this->openSessionIds($group) as $sessionId) {
            $session = $this->paymongo->fetchSession($sessionId);

            if ($session && PayMongoClient::sessionIsPaid($session)) {
                $this->settleSession($session);

                return response()->json(array_merge(
                    ['message' => 'This booking has already been paid.', 'already_paid' => true],
                    $this->summaryPayload($this->freshGroup($group))
                ), 409);
            }

            // Retire it so the client can never pay twice for the same booking.
            $this->paymongo->expireSession($sessionId);
        }

        $payable = self::payable($group);
        $blocked = $this->onlinePaymentBlockedReason($group, $payable);
        if ($blocked !== null) {
            return response()->json(['message' => $blocked], 422);
        }

        $primary   = $group->first();
        $client    = $primary->client;
        $totalCts  = $payable->sum(fn (Appointment $a) => self::priceCents($a));
        $base      = $this->redirectBase($request->input('frontend_url'));
        $reference = 'CB-' . str_pad((string) $primary->id, 5, '0', STR_PAD_LEFT) . '-' . now()->timestamp;

        $attributes = [
            'billing' => array_filter([
                'name'  => $client->name ?? null,
                'email' => $client->email ?? null,
                'phone' => self::e164($client->phone ?? null),
            ]),
            'send_email_receipt'   => true,
            'show_description'     => true,
            'show_line_items'      => true,
            'line_items'           => $payable->map(fn (Appointment $a) => [
                'currency'    => 'PHP',
                'amount'      => self::priceCents($a),
                'name'        => $a->service->name ?? 'Spa treatment',
                'quantity'    => 1,
                'description' => $a->datetime
                    ? $a->datetime->format('D, M j Y · g:i A') . ' · ' . (int) ($a->service->duration ?? 60) . ' min'
                    : 'Spa treatment',
            ])->values()->all(),
            'payment_method_types' => array_values(array_unique($request->input('payment_method_types'))),
            'success_url'          => $base . '/payment/success?appointment_id=' . $primary->id,
            'cancel_url'           => $base . '/payment/cancel?appointment_id=' . $primary->id,
            'description'          => 'Cozy Blissful Spa — Booking #' . str_pad((string) $primary->id, 5, '0', STR_PAD_LEFT),
            'reference_number'     => $reference,
            'metadata'             => array_filter([
                'appointment_ids'  => $payable->pluck('id')->implode(','),
                'client_id'        => (string) auth()->id(),
                'booking_group_id' => (string) ($primary->booking_group_id ?? ''),
            ], fn ($v) => $v !== ''),
        ];

        try {
            $response = $this->paymongo->createCheckoutSession($attributes);
        } catch (ConnectionException $e) {
            Log::error('PayMongo unreachable', ['error' => $e->getMessage()]);

            return response()->json(['message' => "We couldn't reach PayMongo. Please check your connection and try again."], 503);
        }

        if ($response->failed()) {
            Log::error('PayMongo createCheckoutSession failed', [
                'status' => $response->status(),
                'body'   => $response->body(),
                'ids'    => $payable->pluck('id')->all(),
            ]);
            if (in_array($response->status(), [401, 403], true)) {
                return response()->json([
                    'message' => 'Online payment is temporarily unavailable. Your booking is saved — you can pay at the counter, or try again later.',
                    'error_code' => 'PAYMONGO_UNAVAILABLE',
                ], 503);
            }

            // 4xx validation problems carry a readable detail; anything else is generic.
            $detail = $response->status() === 400 ? $response->json('errors.0.detail') : null;

            return response()->json([
                'message' => $detail
                    ? 'PayMongo could not start this payment: ' . $detail
                    : 'PayMongo could not start this payment right now. Your booking is saved — please try again in a moment or pay at the counter.',
            ], 502);
        }

        $session = $response->json('data') ?? [];
        $url     = $session['attributes']['checkout_url'] ?? null;
        if (empty($session['id']) || ! $url) {
            Log::error('PayMongo returned a checkout without an id or URL', ['body' => $response->body()]);

            return response()->json(['message' => 'PayMongo did not return a payment page. Please try again.'], 502);
        }

        $startedAt = now();
        Appointment::whereIn('id', $payable->pluck('id'))->update([
            'payment_status'      => 'awaiting_payment',
            'paymongo_session_id' => $session['id'],
            'checkout_started_at' => $startedAt,
        ]);

        return response()->json([
            'checkout_url'    => $url,
            'session_id'      => $session['id'],
            'appointment_id'  => $primary->id,
            'appointment_ids' => $payable->pluck('id')->values(),
            'reference'       => $reference,
            'total_amount'    => $totalCts / 100,
            'expires_at'      => $startedAt->copy()->addMinutes(PayMongoClient::HOLD_MINUTES)->toIso8601String(),
        ]);
    }

    // ── 3. Session status (owner only) ────────────────────────────────────────

    public function getSessionStatus(Request $request, string $sessionId): JsonResponse
    {
        $owns = Appointment::where('paymongo_session_id', $sessionId)
            ->where('client_id', auth()->id())
            ->exists();

        if (! $owns) {
            return response()->json(['message' => 'Checkout not found.'], 404);
        }

        $session = $this->paymongo->fetchSession($sessionId);
        if (! $session) {
            return response()->json(['message' => 'Could not reach PayMongo. Please try again.'], 502);
        }

        return response()->json([
            'session_id' => $sessionId,
            'status'     => $session['attributes']['status'] ?? 'unknown',
            'paid'       => PayMongoClient::sessionIsPaid($session),
        ]);
    }

    // ── 4. Verify (polled by the success page) ────────────────────────────────

    public function verifyPayment(Request $request): JsonResponse
    {
        $request->validate(['appointment_id' => 'required|integer']);

        $group = $this->clientGroupOr404((int) $request->appointment_id);
        if ($group instanceof JsonResponse) {
            return $group;
        }

        // The webhook may not have arrived yet — ask PayMongo directly.
        foreach ($this->openSessionIds($group, includeReleased: true) as $sessionId) {
            $session = $this->paymongo->fetchSession($sessionId);
            if ($session && PayMongoClient::sessionIsPaid($session)) {
                $this->settleSession($session);
            }
        }

        return response()->json($this->verifyPayload(
            $this->freshGroup($group),
            (int) $request->appointment_id
        ));
    }

    // ── 5. Client backed out of the checkout ──────────────────────────────────

    public function cancelCheckout(Request $request): JsonResponse
    {
        $request->validate(['appointment_id' => 'required|integer']);

        $group = $this->clientGroupOr404((int) $request->appointment_id);
        if ($group instanceof JsonResponse) {
            return $group;
        }

        foreach ($this->openSessionIds($group) as $sessionId) {
            $session = $this->paymongo->fetchSession($sessionId);

            if ($session && PayMongoClient::sessionIsPaid($session)) {
                $this->settleSession($session);
                continue;
            }

            $this->paymongo->expireSession($sessionId);
            Appointment::where('paymongo_session_id', $sessionId)
                ->where('payment_status', 'awaiting_payment')
                ->update(['payment_status' => 'unpaid', 'checkout_started_at' => null]);
        }

        return response()->json($this->summaryPayload($this->freshGroup($group)));
    }

    // ── 6. Webhook (PayMongo → backend) ───────────────────────────────────────

    public function handleWebhook(Request $request): JsonResponse
    {
        $raw     = $request->getContent();
        $payload = json_decode($raw, true);
        if (! is_array($payload)) {
            return response()->json(['message' => 'Invalid payload.'], 400);
        }

        $attrs  = $payload['data']['attributes'] ?? [];
        $secret = (string) config('services.paymongo.webhook_secret', '');

        if ($secret === '') {
            // Never trust an unsigned "paid" event outside local development.
            if (! app()->environment('local', 'testing')) {
                Log::error('PayMongo webhook rejected: PAYMONGO_WEBHOOK_SECRET is not set.');

                return response()->json(['message' => 'Webhook is not configured.'], 503);
            }
        } elseif (! $this->verifyWebhookSignature(
            $request->header('Paymongo-Signature'),
            $raw,
            $secret,
            (bool) ($attrs['livemode'] ?? false)
        )) {
            Log::warning('PayMongo webhook: invalid signature');

            return response()->json(['message' => 'Invalid signature.'], 401);
        }

        $type     = $attrs['type'] ?? '';
        $resource = $attrs['data'] ?? [];

        Log::info('PayMongo webhook received', ['type' => $type, 'resource_id' => $resource['id'] ?? null]);

        if ($type === 'checkout_session.payment.paid') {
            $this->settleSession($resource);
        } elseif ($type === 'payment.paid') {
            // A bare payment event: re-check the checkout(s) it belongs to with PayMongo.
            $ids = self::idsFromCsv($resource['attributes']['metadata']['appointment_ids'] ?? '');
            $sessionIds = Appointment::whereIn('id', $ids)->whereNotNull('paymongo_session_id')
                ->distinct()->pluck('paymongo_session_id');

            foreach ($sessionIds as $sessionId) {
                $session = $this->paymongo->fetchSession($sessionId);
                if ($session && PayMongoClient::sessionIsPaid($session)) {
                    $this->settleSession($session);
                }
            }
        }

        // Always 200 for events we have read, so PayMongo does not retry them forever.
        return response()->json(['received' => true]);
    }

    // ── 7. Local testing helpers ──────────────────────────────────────────────

    public function simulateTestPayment(Request $request): JsonResponse
    {
        $request->validate([
            'appointment_id' => 'required|integer',
            'payment_method' => 'nullable|string|in:gcash,paymaya,maya,qrph',
        ]);

        $group = $this->clientGroupOr404((int) $request->appointment_id);
        if ($group instanceof JsonResponse) {
            return $group;
        }

        $payable = self::payable($group);
        if ($payable->isEmpty()) {
            return response()->json(['message' => 'Nothing left to pay on this booking.'], 422);
        }

        $this->markPaid(
            $payable->pluck('id')->all(),
            PayMongoClient::canonicalMethod($request->input('payment_method', 'gcash')),
            now(),
            null,
            null
        );

        Log::info('Test payment simulated', ['ids' => $payable->pluck('id')->all()]);

        return response()->json(array_merge(
            ['success' => true, 'message' => 'Test payment confirmed.'],
            $this->verifyPayload($this->freshGroup($group), (int) $request->appointment_id)
        ));
    }

    public function triggerTestWebhook(Request $request): JsonResponse
    {
        $request->validate(['appointment_id' => 'required|integer|exists:appointments,id']);

        $appointment = Appointment::with('service')->findOrFail($request->appointment_id);
        $payable     = self::payable($this->groupOf($appointment));
        $cents       = $payable->sum(fn (Appointment $a) => self::priceCents($a));

        $updated = $this->settleSession([
            'id'         => $appointment->paymongo_session_id ?: ('cs_test_' . uniqid()),
            'attributes' => [
                'metadata' => ['appointment_ids' => $payable->pluck('id')->implode(',')],
                'payments' => [[
                    'attributes' => [
                        'status'  => 'paid',
                        'amount'  => $cents,
                        'paid_at' => now()->timestamp,
                        'source'  => ['type' => 'gcash'],
                    ],
                ]],
            ],
        ]);

        return response()->json([
            'success' => $updated > 0,
            'message' => $updated > 0 ? "Marked {$updated} appointment(s) as paid." : 'Nothing to mark as paid.',
        ]);
    }

    // ── Settlement ────────────────────────────────────────────────────────────

    /**
     * Mark the appointments a paid checkout session covers as paid.
     * Safe to call more than once for the same session.
     *
     * @return int number of appointments newly marked paid
     */
    private function settleSession(array $session): int
    {
        $sessionId = $session['id'] ?? null;
        $payments  = PayMongoClient::paidPayments($session);
        $first     = $payments[0]['attributes'] ?? [];

        $ids = $sessionId
            ? Appointment::where('paymongo_session_id', $sessionId)->pluck('id')->all()
            : [];

        // The checkout was replaced after it was paid (e.g. a second tab): use our metadata.
        if ($ids === []) {
            $ids = self::idsFromCsv($session['attributes']['metadata']['appointment_ids'] ?? '');
            $clientId = $session['attributes']['metadata']['client_id'] ?? null;
            if ($ids !== [] && $clientId !== null) {
                $ids = Appointment::whereIn('id', $ids)->where('client_id', (int) $clientId)->pluck('id')->all();
            }
        }

        if ($ids === []) {
            Log::warning('PayMongo: paid checkout did not match any booking', ['session' => $sessionId]);

            return 0;
        }

        $paidCents = $payments !== []
            ? (int) array_sum(array_map(fn ($p) => (int) ($p['attributes']['amount'] ?? 0), $payments))
            : null;

        $paidAt = isset($first['paid_at']) && is_numeric($first['paid_at'])
            ? Carbon::createFromTimestamp((int) $first['paid_at'])
            : now();

        return $this->markPaid(
            $ids,
            PayMongoClient::canonicalMethod($first['source']['type'] ?? ($session['attributes']['payment_method_used'] ?? null)),
            $paidAt,
            $sessionId,
            $paidCents
        );
    }

    private function markPaid(array $ids, string $method, Carbon $paidAt, ?string $sessionId, ?int $paidCents): int
    {
        return DB::transaction(function () use ($ids, $method, $paidAt, $sessionId, $paidCents) {
            /** @var \Illuminate\Database\Eloquent\Collection<int, Appointment> $rows */
            $rows = Appointment::with('service')
                ->whereIn('id', $ids)
                ->lockForUpdate()
                ->get();
            $rows = $rows->reject(fn (Appointment $a) => $a->payment_status === 'paid');

            if ($rows->isEmpty()) {
                return 0; // already settled — webhook and verify can both arrive
            }

            $expected = $rows->sum(fn (Appointment $a) => self::priceCents($a));
            if ($paidCents !== null && $paidCents < $expected) {
                Log::error('PayMongo: amount paid is lower than the bookings it covers — not marked paid', [
                    'session'  => $sessionId,
                    'paid'     => $paidCents,
                    'expected' => $expected,
                    'ids'      => $rows->pluck('id')->all(),
                ]);

                return 0;
            }

            foreach ($rows as $a) {
                $changes = [
                    'payment_status'      => 'paid',
                    'payment_method'      => $method,
                    'amount_paid'         => self::priceCents($a) / 100,
                    'paid_at'             => $paidAt,
                    'checkout_started_at' => null,
                ];
                if ($sessionId) {
                    $changes['paymongo_session_id'] = $sessionId;
                }
                if ($a->status === 'Cancelled') {
                    $changes['notes'] = trim(($a->notes ?? '') . ' [System: Online payment received after this booking was cancelled — refund or rebook the client.]');
                    Log::warning('PayMongo: payment received for a cancelled appointment', ['id' => $a->id, 'session' => $sessionId]);
                }
                $a->update($changes);
            }

            Log::info('PayMongo: appointments marked paid', [
                'session' => $sessionId,
                'ids'     => $rows->pluck('id')->all(),
                'method'  => $method,
            ]);

            return $rows->count();
        });
    }

    // ── Payloads ──────────────────────────────────────────────────────────────

    private function summaryPayload(Collection $group): array
    {
        $payable = self::payable($group);
        $open    = $payable->first(fn (Appointment $a) => $a->payment_status === 'awaiting_payment' && $a->checkout_started_at);
        $reason  = $this->onlinePaymentBlockedReason($group, $payable);

        return [
            'appointment_id'      => $group->first()->id,
            'appointment_ids'     => $group->pluck('id')->values(),
            'payment_status'      => self::overallStatus($group),
            'currency'            => 'PHP',
            'amount_due'          => $payable->sum(fn (Appointment $a) => self::priceCents($a)) / 100,
            'amount_paid'         => (float) $group->where('payment_status', 'paid')->sum(fn ($a) => (float) $a->amount_paid),
            'minimum_amount'      => PayMongoClient::MIN_AMOUNT_CENTS / 100,
            'can_pay_online'      => $reason === null,
            'reason'              => $reason,
            'checkout_open'       => (bool) $open,
            'checkout_expires_at' => $open
                ? Carbon::parse($open->checkout_started_at)->addMinutes(PayMongoClient::HOLD_MINUTES)->toIso8601String()
                : null,
            'items'               => $group->map(fn (Appointment $a) => [
                'id'             => $a->id,
                'name'           => $a->service->name ?? 'Spa treatment',
                'price'          => self::priceCents($a) / 100,
                'duration'       => (int) ($a->service->duration ?? 60),
                'datetime'       => $a->datetime?->toIso8601String(),
                'status'         => $a->status,
                'payment_status' => $a->payment_status ?? 'unpaid',
                'payable'        => $payable->contains('id', $a->id),
            ])->values(),
        ];
    }

    /** Shape kept compatible with the existing success page. */
    private function verifyPayload(Collection $group, int $requestedId): array
    {
        $primary = $group->firstWhere('id', $requestedId) ?? $group->first();
        $paid    = $group->where('payment_status', 'paid');
        $total   = (float) $paid->sum(fn ($a) => (float) $a->amount_paid);
        $lastPaid = $paid->sortByDesc('paid_at')->first();

        return [
            'payment_status'       => self::overallStatus($group),
            'payment_method'       => $lastPaid->payment_method ?? $primary->payment_method,
            'paid_at'              => $lastPaid?->paid_at?->toIso8601String(),
            'amount_paid'          => $total,
            'total_amount_paid'    => $total,
            'total_expected_price' => $group->sum(fn (Appointment $a) => self::priceCents($a)) / 100,
            'is_multi_service'     => $group->count() > 1,
            'services_count'       => $group->count(),
            'booking_group_id'     => $primary->booking_group_id,
            'appointment_id'       => $primary->id,
            'appointment_ids'      => $group->pluck('id')->values(),
            'datetime'             => $group->first()->datetime?->toIso8601String(),
            'services'             => $group->map(fn (Appointment $a) => [
                'id'             => $a->id,
                'name'           => $a->service->name ?? 'Spa treatment',
                'price'          => self::priceCents($a) / 100,
                'duration'       => (int) ($a->service->duration ?? 60),
                'status'         => $a->status,
                'payment_status' => $a->payment_status ?? 'unpaid',
                'amount_paid'    => (float) ($a->amount_paid ?? 0),
            ])->values(),
        ];
    }

    private function onlinePaymentBlockedReason(Collection $group, Collection $payable): ?string
    {
        if ($payable->isEmpty()) {
            return $group->every(fn ($a) => $a->status === 'Cancelled')
                ? 'This booking was cancelled, so there is nothing to pay.'
                : 'This booking is already paid in full.';
        }
        if ($payable->contains(fn (Appointment $a) => self::priceCents($a) <= 0)) {
            return 'One of your treatments is priced at the salon, so this booking can only be paid at the counter.';
        }
        if ($payable->sum(fn (Appointment $a) => self::priceCents($a)) < PayMongoClient::MIN_AMOUNT_CENTS) {
            return 'Online payments start at ₱100.00. Please pay this booking at the counter.';
        }
        if (! $this->paymongo->isConfigured()) {
            return 'Online payment is not available right now. Your booking is saved — you can pay at the counter.';
        }

        return null;
    }

    private static function overallStatus(Collection $group): string
    {
        $billable = $group->reject(fn ($a) => $a->status === 'Cancelled');
        if ($billable->isEmpty()) {
            $billable = $group;
        }

        if ($billable->every(fn ($a) => $a->payment_status === 'paid')) {
            return 'paid';
        }
        if ($billable->contains(fn ($a) => $a->payment_status === 'paid')) {
            return 'partially_paid';
        }
        if ($billable->contains(fn ($a) => $a->payment_status === 'awaiting_payment')) {
            return 'awaiting_payment';
        }

        return 'unpaid';
    }

    // ── Lookups ───────────────────────────────────────────────────────────────

    /** The authenticated client's booking (all treatments in its group), or null. */
    private function clientGroup(int $appointmentId): ?Collection
    {
        $appointment = Appointment::where('id', $appointmentId)->where('client_id', auth()->id())->first();

        return $appointment ? $this->groupOf($appointment, auth()->id()) : null;
    }

    private function clientGroupOr404(int $appointmentId): Collection|JsonResponse
    {
        $group = $this->clientGroup($appointmentId);
        if ($group) {
            return $group;
        }

        return Appointment::whereKey($appointmentId)->exists()
            ? response()->json(['message' => 'You can only view your own bookings.'], 403)
            : response()->json(['message' => 'Booking not found.'], 404);
    }

    private function groupOf(Appointment $appointment, ?int $clientId = null): Collection
    {
        $query = Appointment::with('service', 'client');

        $appointment->booking_group_id
            ? $query->where('booking_group_id', $appointment->booking_group_id)
            : $query->whereKey($appointment->id);

        if ($clientId !== null) {
            $query->where('client_id', $clientId);
        }

        return $query->orderBy('datetime')->orderBy('id')->get();
    }

    private function freshGroup(Collection $group): Collection
    {
        return Appointment::with('service', 'client')
            ->whereIn('id', $group->pluck('id'))
            ->orderBy('datetime')->orderBy('id')
            ->get();
    }

    /** Checkout sessions still attached to unpaid treatments of this booking. */
    private function openSessionIds(Collection $group, bool $includeReleased = false): array
    {
        return self::payable($group)
            ->filter(fn ($a) => $a->paymongo_session_id
                && ($includeReleased || $a->payment_status === 'awaiting_payment'))
            ->pluck('paymongo_session_id')
            ->unique()->values()->all();
    }

    private static function payable(Collection $group): Collection
    {
        return $group
            ->reject(fn ($a) => $a->status === 'Cancelled' || $a->payment_status === 'paid')
            ->values();
    }

    private function groupKey(Collection $group): string
    {
        return (string) ($group->first()->booking_group_id ?: 'appt-' . $group->first()->id);
    }

    private static function priceCents(Appointment $a): int
    {
        return (int) round((float) ($a->service->price ?? 0) * 100);
    }

    private static function idsFromCsv(mixed $csv): array
    {
        return collect(is_array($csv) ? $csv : explode(',', (string) $csv))
            ->map(fn ($v) => (int) trim((string) $v))
            ->filter(fn ($v) => $v > 0)
            ->unique()->values()->all();
    }

    private static function e164(?string $raw): ?string
    {
        $phone = preg_replace('/[^0-9+]/', '', (string) $raw);
        if ($phone === '' || str_starts_with($phone, '+')) {
            return $phone ?: null;
        }

        return match (true) {
            str_starts_with($phone, '09') && strlen($phone) === 11 => '+63' . substr($phone, 1),
            str_starts_with($phone, '9') && strlen($phone) === 10  => '+63' . $phone,
            str_starts_with($phone, '63') && strlen($phone) === 12 => '+' . $phone,
            default                                                 => null,
        };
    }

    /**
     * PayMongo only sends the client back to our own front end — never to a
     * URL the request supplies. Allowed: FRONTEND_URL, PAYMONGO_REDIRECT_ORIGINS,
     * and localhost while developing.
     */
    private function redirectBase(?string $requested): string
    {
        $default = rtrim((string) config('app.frontend_url', 'http://localhost:5174'), '/');
        $origin  = $requested ? self::originOf($requested) : null;
        if (! $origin) {
            return $default;
        }

        $allowed = collect(explode(',', (string) config('services.paymongo.redirect_origins', '')))
            ->push($default)
            ->map(fn ($u) => self::originOf(trim($u)))
            ->filter();

        if ($allowed->contains($origin)) {
            return $origin;
        }

        $host = parse_url($origin, PHP_URL_HOST);
        if (app()->environment('local', 'testing') && in_array($host, ['localhost', '127.0.0.1'], true)) {
            return $origin;
        }

        return $default;
    }

    private static function originOf(string $url): ?string
    {
        $parts  = parse_url($url);
        $scheme = strtolower($parts['scheme'] ?? '');
        if (! in_array($scheme, ['http', 'https'], true) || empty($parts['host'])) {
            return null;
        }

        return $scheme . '://' . strtolower($parts['host']) . (isset($parts['port']) ? ':' . $parts['port'] : '');
    }

    /**
     * Paymongo-Signature: t=<timestamp>,te=<test hmac>,li=<live hmac>
     * The HMAC-SHA256 of "<t>.<raw body>" must match `li` for live events, `te` for test events.
     */
    private function verifyWebhookSignature(?string $header, string $body, string $secret, bool $livemode): bool
    {
        if (! $header) {
            return false;
        }

        $parts = [];
        foreach (explode(',', $header) as $part) {
            [$key, $value] = array_pad(explode('=', trim($part), 2), 2, '');
            $parts[$key] = $value;
        }

        $timestamp = $parts['t'] ?? '';
        $expected  = $livemode ? ($parts['li'] ?? '') : ($parts['te'] ?? '');
        if ($timestamp === '' || $expected === '') {
            return false;
        }

        return hash_equals(hash_hmac('sha256', $timestamp . '.' . $body, $secret), $expected);
    }
}
