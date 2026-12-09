<?php

namespace App\Services;

use App\Models\Appointment;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Thin wrapper around the PayMongo Checkout Sessions API.
 */
class PayMongoClient
{
    /** PayMongo will not create a checkout below ₱100.00. */
    public const MIN_AMOUNT_CENTS = 10000;

    /** How long an unfinished checkout keeps a booking marked "awaiting payment". */
    public const HOLD_MINUTES = 30;

    /** How long a rejected secret key keeps online payment switched off. */
    public const AUTH_FAILURE_TTL_MINUTES = 10;

    public function isConfigured(): bool
    {
        return $this->secretKey() !== '' && ! $this->keyWasRejected();
    }

    /** True when PayMongo recently answered 401 for the current secret key. */
    public function keyWasRejected(): bool
    {
        return Cache::has($this->authFailureKey());
    }

    public function createCheckoutSession(array $attributes): \Illuminate\Http\Client\Response
    {
        $response = $this->http(30)->post($this->url('/checkout_sessions'), [
            'data' => ['attributes' => $attributes],
        ]);

        if ($response->status() === 401) {
            // A wrong/revoked key fails every request: stop offering online payment for a
            // while instead of letting each client hit the same error. A new key in .env
            // has a different cache key, so it takes effect immediately.
            Cache::put($this->authFailureKey(), true, now()->addMinutes(self::AUTH_FAILURE_TTL_MINUTES));
            Log::critical('PayMongo rejected PAYMONGO_SECRET_KEY (401). Online payment is disabled until a valid key is set.', [
                'body' => $response->body(),
            ]);
        }

        return $response;
    }

    /** Returns the session's `data` object, or null when it could not be read. */
    public function fetchSession(string $sessionId): ?array
    {
        try {
            $res = $this->http(15)->get($this->url('/checkout_sessions/' . rawurlencode($sessionId)));

            return $res->successful() ? $res->json('data') : null;
        } catch (\Throwable $e) {
            Log::warning('PayMongo fetchSession failed', ['session' => $sessionId, 'error' => $e->getMessage()]);

            return null;
        }
    }

    /** Best effort: an expired session can no longer be paid. */
    public function expireSession(string $sessionId): bool
    {
        try {
            return $this->http(10)
                ->post($this->url('/checkout_sessions/' . rawurlencode($sessionId) . '/expire'))
                ->successful();
        } catch (\Throwable $e) {
            Log::warning('PayMongo expireSession failed', ['session' => $sessionId, 'error' => $e->getMessage()]);

            return false;
        }
    }

    /** Paid payments inside a checkout session resource. */
    public static function paidPayments(array $session): array
    {
        $payments = $session['attributes']['payments'] ?? [];

        return array_values(array_filter(
            is_array($payments) ? $payments : [],
            fn ($p) => ($p['attributes']['status'] ?? '') === 'paid'
        ));
    }

    public static function sessionIsPaid(array $session): bool
    {
        $intentStatus = $session['attributes']['payment_intent']['attributes']['status'] ?? '';

        return $intentStatus === 'succeeded' || self::paidPayments($session) !== [];
    }

    /** Map a PayMongo source type onto the channels the app stores. */
    public static function canonicalMethod(?string $type): string
    {
        return match (strtolower((string) $type)) {
            'gcash'           => 'gcash',
            'paymaya', 'maya' => 'maya',
            'qrph'            => 'qrph',
            default           => 'online',
        };
    }

    /**
     * Release checkouts the client opened but never finished: after
     * HOLD_MINUTES the booking goes back to "unpaid" (it is NOT cancelled —
     * the client can still pay at the counter or start a new checkout).
     */
    public static function releaseStaleHolds(): int
    {
        $cutoff = now()->subMinutes(self::HOLD_MINUTES);

        return Appointment::where('payment_status', 'awaiting_payment')
            ->where(function ($q) use ($cutoff) {
                $q->where('checkout_started_at', '<', $cutoff)
                    ->orWhere(fn ($q) => $q->whereNull('checkout_started_at')->where('updated_at', '<', $cutoff));
            })
            ->update(['payment_status' => 'unpaid', 'checkout_started_at' => null]);
    }

    private function http(int $timeout): PendingRequest
    {
        return Http::withBasicAuth($this->secretKey(), '')
            ->acceptJson()
            ->asJson()
            ->connectTimeout(10)
            ->timeout($timeout)
            // Only network drops are retried ("connection was reset"); HTTP errors are not.
            ->retry(2, 500, fn ($e) => $e instanceof ConnectionException, throw: false);
    }

    private function secretKey(): string
    {
        return trim((string) config('services.paymongo.secret_key'));
    }

    private function authFailureKey(): string
    {
        return 'paymongo:auth-rejected:' . md5($this->secretKey());
    }

    private function url(string $path): string
    {
        return rtrim((string) config('services.paymongo.base_url', 'https://api.paymongo.com/v1'), '/') . $path;
    }
}
