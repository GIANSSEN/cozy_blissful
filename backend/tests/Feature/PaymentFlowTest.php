<?php

namespace Tests\Feature;

use App\Models\Appointment;
use App\Models\Service;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class PaymentFlowTest extends TestCase
{
    use RefreshDatabase;

    private const PM = 'https://api.paymongo.test/v1';

    private User $client;
    private Service $massage;
    private Service $facial;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'services.paymongo.secret_key'     => 'sk_test_dummy',
            'services.paymongo.base_url'       => self::PM,
            'services.paymongo.webhook_secret' => 'whsk_test_secret',
            'app.frontend_url'                 => 'https://spa.example.com',
        ]);
        Http::preventStrayRequests();

        Role::create(['name' => 'client', 'guard_name' => 'web']);
        $this->client = User::factory()->create(['phone' => '09171234567']);
        $this->client->assignRole('client');

        $this->massage = Service::create(['name' => 'Test Swedish', 'category' => 'Massage', 'price' => 800, 'duration' => 60, 'status' => 'active']);
        $this->facial  = Service::create(['name' => 'Test Facial', 'category' => 'Spa & Facial', 'price' => 1200, 'duration' => 45, 'status' => 'active']);
    }

    private function booking(array $services, array $overrides = [], ?User $owner = null): array
    {
        $group = count($services) > 1 ? 'grp-' . uniqid() : null;

        return collect($services)->map(fn (Service $s, $i) => Appointment::create(array_merge([
            'client_id'        => ($owner ?? $this->client)->id,
            'service_id'       => $s->id,
            'datetime'         => now()->addDays(2)->setTime(14, 0)->addMinutes($i * 60),
            'status'           => 'Pending',
            'booking_group_id' => $group,
            'payment_status'   => 'unpaid',
            'payment_method'   => 'cash',
        ], $overrides)))->all();
    }

    private function fakeCreate(string $sessionId = 'cs_new'): void
    {
        Http::fake([
            self::PM . '/checkout_sessions' => Http::response([
                'data' => ['id' => $sessionId, 'attributes' => ['checkout_url' => 'https://checkout.paymongo.com/' . $sessionId]],
            ]),
        ]);
    }

    private function paidSession(string $id, int $cents, array $meta = []): array
    {
        return [
            'id' => $id,
            'attributes' => [
                'status'   => 'active',
                'metadata' => $meta,
                'payments' => [[
                    'attributes' => ['status' => 'paid', 'amount' => $cents, 'paid_at' => now()->timestamp, 'source' => ['type' => 'paymaya']],
                ]],
                'payment_intent' => ['attributes' => ['status' => 'succeeded']],
            ],
        ];
    }

    private function signedWebhook(array $event, bool $live = false)
    {
        $body = json_encode(['data' => ['attributes' => array_merge(['livemode' => $live], $event)]]);
        $t    = (string) time();
        $sig  = hash_hmac('sha256', $t . '.' . $body, 'whsk_test_secret');
        $header = $live ? "t={$t},te=,li={$sig}" : "t={$t},te={$sig},li=";

        return $this->call('POST', '/api/payment/webhook', [], [], [], [
            'CONTENT_TYPE'            => 'application/json',
            'HTTP_PAYMONGO_SIGNATURE' => $header,
        ], $body);
    }

    public function test_checkout_charges_only_unpaid_active_treatments_and_keeps_redirect_on_our_site(): void
    {
        [$a, $b, $c] = $this->booking([$this->massage, $this->facial, $this->massage]);
        $b->update(['payment_status' => 'paid', 'amount_paid' => 1200]);
        $c->update(['status' => 'Cancelled']);
        $this->fakeCreate();

        $res = $this->actingAs($this->client, 'sanctum')->postJson('/api/payment/create-checkout-session', [
            'appointment_id'       => $a->id,
            'payment_method_types' => ['gcash'],
            'frontend_url'         => 'https://evil.example.net',
        ]);

        $res->assertOk()->assertJson(['session_id' => 'cs_new', 'total_amount' => 800]);
        $this->assertSame([$a->id], $res->json('appointment_ids'));

        Http::assertSent(function (HttpRequest $req) use ($a) {
            $attrs = $req['data']['attributes'];

            return count($attrs['line_items']) === 1
                && $attrs['line_items'][0]['amount'] === 80000
                && str_starts_with($attrs['success_url'], 'https://spa.example.com/payment/success')
                && $attrs['metadata']['appointment_ids'] === (string) $a->id
                && $attrs['billing']['phone'] === '+639171234567';
        });

        $a->refresh();
        $this->assertSame('awaiting_payment', $a->payment_status);
        $this->assertSame('cash', $a->payment_method, 'The chosen channel is kept until PayMongo confirms the payment.');
        $this->assertNotNull($a->checkout_started_at);
        $this->assertSame('paid', $b->fresh()->payment_status);
        $this->assertNull($c->fresh()->paymongo_session_id);
    }

    public function test_new_checkout_expires_the_previous_one(): void
    {
        [$a] = $this->booking([$this->massage], [
            'payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_old', 'checkout_started_at' => now(),
        ]);

        Http::fake([
            self::PM . '/checkout_sessions/cs_old/expire' => Http::response(['data' => []]),
            self::PM . '/checkout_sessions/cs_old'        => Http::response(['data' => ['id' => 'cs_old', 'attributes' => ['status' => 'active', 'payments' => []]]]),
            self::PM . '/checkout_sessions'               => Http::response(['data' => ['id' => 'cs_new', 'attributes' => ['checkout_url' => 'https://checkout.paymongo.com/cs_new']]]),
        ]);

        $this->actingAs($this->client, 'sanctum')->postJson('/api/payment/create-checkout-session', [
            'appointment_id' => $a->id, 'payment_method_types' => ['gcash'],
        ])->assertOk();

        Http::assertSent(fn (HttpRequest $r) => $r->url() === self::PM . '/checkout_sessions/cs_old/expire');
        $this->assertSame('cs_new', $a->fresh()->paymongo_session_id);
    }

    public function test_checkout_is_refused_when_the_previous_one_was_already_paid(): void
    {
        [$a] = $this->booking([$this->massage], [
            'payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_old', 'checkout_started_at' => now(),
        ]);
        Http::fake([self::PM . '/checkout_sessions/cs_old' => Http::response(['data' => $this->paidSession('cs_old', 80000)])]);

        $this->actingAs($this->client, 'sanctum')->postJson('/api/payment/create-checkout-session', [
            'appointment_id' => $a->id, 'payment_method_types' => ['gcash'],
        ])->assertStatus(409)->assertJson(['already_paid' => true, 'payment_status' => 'paid']);

        $this->assertSame('maya', $a->fresh()->payment_method);
        Http::assertNotSent(fn (HttpRequest $r) => $r->url() === self::PM . '/checkout_sessions');
    }

    public function test_checkout_below_paymongo_minimum_is_refused_with_a_clear_message(): void
    {
        $cheap = Service::create(['name' => 'Test Polish', 'category' => 'Nails', 'price' => 80, 'duration' => 20, 'status' => 'active']);
        [$a] = $this->booking([$cheap]);

        $this->actingAs($this->client, 'sanctum')->postJson('/api/payment/create-checkout-session', [
            'appointment_id' => $a->id, 'payment_method_types' => ['gcash'],
        ])->assertStatus(422)->assertJsonFragment(['message' => 'Online payments start at ₱100.00. Please pay this booking at the counter.']);

        Http::assertNothingSent();
    }

    public function test_client_cannot_pay_or_read_someone_elses_booking(): void
    {
        $other = User::factory()->create();
        $other->assignRole('client');
        [$theirs] = $this->booking([$this->massage], ['paymongo_session_id' => 'cs_theirs'], $other);

        $this->actingAs($this->client, 'sanctum')->postJson('/api/payment/create-checkout-session', [
            'appointment_id' => $theirs->id, 'payment_method_types' => ['gcash'],
        ])->assertForbidden();
        $this->actingAs($this->client, 'sanctum')->getJson('/api/payment/summary?appointment_id=' . $theirs->id)->assertForbidden();
        $this->actingAs($this->client, 'sanctum')->getJson('/api/payment/session-status/cs_theirs')->assertNotFound();

        Http::assertNothingSent();
    }

    public function test_summary_lists_what_is_still_owed(): void
    {
        [$a, $b] = $this->booking([$this->massage, $this->facial]);
        $b->update(['payment_status' => 'paid', 'amount_paid' => 1200]);

        $this->actingAs($this->client, 'sanctum')->getJson('/api/payment/summary?appointment_id=' . $a->id)
            ->assertOk()
            ->assertJson([
                'amount_due'     => 800,
                'amount_paid'    => 1200,
                'payment_status' => 'partially_paid',
                'can_pay_online' => true,
                'checkout_open'  => false,
            ])
            ->assertJsonPath('items.0.payable', true)
            ->assertJsonPath('items.1.payable', false);
    }

    public function test_signed_webhook_marks_the_booking_paid_once(): void
    {
        [$a, $b] = $this->booking([$this->massage, $this->facial], [
            'payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_paid', 'checkout_started_at' => now(),
        ]);
        $event = ['type' => 'checkout_session.payment.paid', 'data' => $this->paidSession('cs_paid', 200000)];

        $this->signedWebhook($event)->assertOk();

        foreach ([$a, $b] as $appt) {
            $appt->refresh();
            $this->assertSame('paid', $appt->payment_status);
            $this->assertSame('maya', $appt->payment_method);
            $this->assertNull($appt->checkout_started_at);
        }
        $this->assertEquals(800, (float) $a->amount_paid);
        $paidAt = $a->paid_at->toIso8601String();

        // PayMongo retries: a second delivery changes nothing.
        $this->travel(5)->minutes();
        $this->signedWebhook($event)->assertOk();
        $this->assertSame($paidAt, $a->fresh()->paid_at->toIso8601String());
    }

    public function test_live_webhook_is_checked_against_the_live_signature(): void
    {
        [$a] = $this->booking([$this->massage], ['payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_live']);

        $this->signedWebhook(['type' => 'checkout_session.payment.paid', 'data' => $this->paidSession('cs_live', 80000)], live: true)
            ->assertOk();

        $this->assertSame('paid', $a->fresh()->payment_status);
    }

    public function test_webhook_with_a_bad_signature_is_rejected(): void
    {
        [$a] = $this->booking([$this->massage], ['payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_x']);
        $body = json_encode(['data' => ['attributes' => ['livemode' => false, 'type' => 'checkout_session.payment.paid', 'data' => $this->paidSession('cs_x', 80000)]]]);

        $this->call('POST', '/api/payment/webhook', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_PAYMONGO_SIGNATURE' => 't=1,te=forged,li=',
        ], $body)->assertUnauthorized();

        $this->assertSame('awaiting_payment', $a->fresh()->payment_status);
    }

    public function test_unsigned_webhooks_are_refused_in_production_when_no_secret_is_set(): void
    {
        config(['services.paymongo.webhook_secret' => '']);
        $this->app->detectEnvironment(fn () => 'production');
        [$a] = $this->booking([$this->massage], ['payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_y']);

        $this->postJson('/api/payment/webhook', ['data' => ['attributes' => [
            'type' => 'checkout_session.payment.paid', 'data' => $this->paidSession('cs_y', 80000),
        ]]])->assertStatus(503);

        $this->assertSame('awaiting_payment', $a->fresh()->payment_status);
    }

    public function test_underpaid_checkout_is_not_marked_paid(): void
    {
        [$a] = $this->booking([$this->facial], ['payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_low']);

        $this->signedWebhook(['type' => 'checkout_session.payment.paid', 'data' => $this->paidSession('cs_low', 10000)])->assertOk();

        $this->assertSame('awaiting_payment', $a->fresh()->payment_status);
    }

    public function test_payment_for_a_replaced_checkout_is_matched_by_metadata(): void
    {
        [$a] = $this->booking([$this->massage], ['payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_newer']);

        $this->signedWebhook(['type' => 'checkout_session.payment.paid', 'data' => $this->paidSession('cs_older', 80000, [
            'appointment_ids' => (string) $a->id, 'client_id' => (string) $this->client->id,
        ])])->assertOk();

        $this->assertSame('paid', $a->fresh()->payment_status);
    }

    public function test_verify_confirms_with_paymongo_when_the_webhook_is_late(): void
    {
        [$a] = $this->booking([$this->massage], ['payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_v']);
        Http::fake([self::PM . '/checkout_sessions/cs_v' => Http::response(['data' => $this->paidSession('cs_v', 80000)])]);

        $this->actingAs($this->client, 'sanctum')->getJson('/api/payment/verify?appointment_id=' . $a->id)
            ->assertOk()
            ->assertJson(['payment_status' => 'paid', 'payment_method' => 'maya', 'total_amount_paid' => 800]);
    }

    public function test_abandoned_checkout_is_released_not_cancelled(): void
    {
        [$a] = $this->booking([$this->massage], [
            'payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_old', 'checkout_started_at' => now()->subMinutes(31),
        ]);
        // Booked long ago, checkout opened just now: must stay "awaiting payment".
        [$b] = $this->booking([$this->facial], [
            'payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_now', 'checkout_started_at' => now()->subMinutes(2),
        ]);
        Appointment::whereKey($b->id)->update(['created_at' => now()->subDays(3)]);

        $this->actingAs($this->client, 'sanctum')->getJson('/api/payment/summary?appointment_id=' . $a->id)->assertOk();

        $a->refresh();
        $this->assertSame('Pending', $a->status);
        $this->assertSame('unpaid', $a->payment_status);
        $this->assertSame('cs_old', $a->paymongo_session_id, 'A late payment on the old checkout can still be matched.');
        $this->assertSame('awaiting_payment', $b->fresh()->payment_status);
        $this->assertSame('Pending', $b->fresh()->status);
    }

    public function test_cancel_checkout_expires_the_session_and_keeps_the_booking(): void
    {
        [$a] = $this->booking([$this->massage], [
            'payment_status' => 'awaiting_payment', 'paymongo_session_id' => 'cs_c', 'checkout_started_at' => now(),
        ]);
        Http::fake([
            self::PM . '/checkout_sessions/cs_c/expire' => Http::response(['data' => []]),
            self::PM . '/checkout_sessions/cs_c'        => Http::response(['data' => ['id' => 'cs_c', 'attributes' => ['status' => 'active', 'payments' => []]]]),
        ]);

        $this->actingAs($this->client, 'sanctum')->postJson('/api/payment/cancel-checkout', ['appointment_id' => $a->id])
            ->assertOk()
            ->assertJson(['payment_status' => 'unpaid', 'checkout_open' => false, 'amount_due' => 800]);

        Http::assertSent(fn (HttpRequest $r) => $r->url() === self::PM . '/checkout_sessions/cs_c/expire');
        $this->assertSame('Pending', $a->fresh()->status);
    }

    public function test_rejected_secret_key_turns_online_payment_off_with_a_clear_message(): void
    {
        [$a] = $this->booking([$this->massage]);
        Http::fake([
            self::PM . '/checkout_sessions' => Http::response(['errors' => [['code' => 'network_error', 'detail' => 'Received non-200 response: 404']]], 401),
        ]);

        $this->actingAs($this->client, 'sanctum')->postJson('/api/payment/create-checkout-session', [
            'appointment_id' => $a->id, 'payment_method_types' => ['gcash'],
        ])->assertStatus(503)->assertJsonPath('error_code', 'PAYMONGO_UNAVAILABLE');

        $this->assertSame('unpaid', $a->fresh()->payment_status);

        $this->actingAs($this->client, 'sanctum')->getJson('/api/payment/summary?appointment_id=' . $a->id)
            ->assertOk()->assertJsonPath('can_pay_online', false);

        // A corrected key is used right away.
        config(['services.paymongo.secret_key' => 'sk_test_fixed']);
        $this->actingAs($this->client, 'sanctum')->getJson('/api/payment/summary?appointment_id=' . $a->id)
            ->assertJsonPath('can_pay_online', true);
    }

    public function test_audit_log_with_unknown_action_never_breaks_the_request(): void
    {
        $log = \App\Models\AuditLog::log('booking_limit_blocked', 'Appointment', 'blocked');

        $this->assertNotNull($log);
        $this->assertSame('access', $log->action);
        $this->assertSame('booking_limit_blocked', $log->metadata['event']);
    }
}
