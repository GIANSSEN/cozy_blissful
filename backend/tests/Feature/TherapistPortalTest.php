<?php

namespace Tests\Feature;

use App\Models\Appointment;
use App\Models\Service;
use App\Models\TherapistAvailability;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class TherapistPortalTest extends TestCase
{
    use RefreshDatabase;

    private User $therapist;
    private User $other;
    private User $client;
    private Service $massage;
    private Service $facial;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();

        Role::create(['name' => 'therapist', 'guard_name' => 'web']);
        Role::create(['name' => 'client', 'guard_name' => 'web']);

        $this->therapist = User::factory()->create(['password' => 'Secret123']);
        $this->therapist->assignRole('therapist');
        $this->other = User::factory()->create();
        $this->other->assignRole('therapist');
        $this->client = User::factory()->create();
        $this->client->assignRole('client');

        $this->massage = Service::create(['name' => 'Swedish', 'category' => 'Massage', 'price' => 800, 'duration' => 60, 'status' => 'active']);
        $this->facial  = Service::create(['name' => 'Facial', 'category' => 'Spa & Facial', 'price' => 1200, 'duration' => 45, 'status' => 'active']);
    }

    private function appt(array $overrides = []): Appointment
    {
        return Appointment::create(array_merge([
            'client_id'      => $this->client->id,
            'service_id'     => $this->massage->id,
            'datetime'       => now()->addDays(2)->setTime(14, 0),
            'status'         => 'Pending',
            'payment_status' => 'unpaid',
            'payment_method' => 'cash',
        ], $overrides));
    }

    private function onDuty(User $t, $date): void
    {
        TherapistAvailability::create(['therapist_id' => $t->id, 'date' => $date->toDateString()]);
    }

    public function test_dashboard_groups_sessions_and_hides_billing_block(): void
    {
        $when = now()->addDay()->setTime(10, 0);
        $a = $this->appt(['therapist_id' => $this->therapist->id, 'status' => 'Confirmed', 'datetime' => $when, 'booking_group_id' => 'g1',
            'notes' => "Light pressure please\n\n[Billing & Contact Info]\nPhone: 0917"]);
        $this->appt(['therapist_id' => $this->therapist->id, 'status' => 'Confirmed', 'datetime' => $when->copy()->addHour(), 'booking_group_id' => 'g1',
            'service_id' => $this->facial->id, 'payment_status' => 'paid']);

        $res = $this->actingAs($this->therapist)->getJson('/api/therapist/dashboard')->assertOk();

        $res->assertJsonCount(1, 'appointments');
        $s = $res->json('appointments.0');
        $this->assertSame($a->id, $s['id']);
        $this->assertSame(2, $s['services_count']);
        $this->assertSame('Light pressure please', $s['notes']);
        $this->assertSame('partially_paid', $s['payment_status']);
        $this->assertEquals(800, $s['amount_due']);
        $this->assertFalse($s['can_start']);
        $this->assertArrayNotHasKey('rating', $res->json('therapist_stats'));
    }

    public function test_session_cannot_start_too_early_but_can_within_window(): void
    {
        $far = $this->appt(['therapist_id' => $this->therapist->id, 'status' => 'Confirmed', 'datetime' => now()->addHours(5)]);
        $this->actingAs($this->therapist)
            ->postJson("/api/therapist/appointments/{$far->id}/status", ['status' => 'In Progress'])
            ->assertStatus(422);
        $this->assertSame('Confirmed', $far->fresh()->status);

        $soon = $this->appt(['therapist_id' => $this->therapist->id, 'status' => 'Confirmed', 'datetime' => now()->addMinutes(30)]);
        $this->actingAs($this->therapist)
            ->postJson("/api/therapist/appointments/{$soon->id}/status", ['status' => 'In Progress'])
            ->assertOk();
        $this->assertSame('In Progress', $soon->fresh()->status);
    }

    public function test_cannot_finish_a_session_that_was_not_started(): void
    {
        $a = $this->appt(['therapist_id' => $this->therapist->id, 'status' => 'Confirmed', 'datetime' => now()->subMinutes(10)]);

        $this->actingAs($this->therapist)
            ->postJson("/api/therapist/appointments/{$a->id}/status", ['status' => 'Completed by Therapist'])
            ->assertStatus(422)
            ->assertJsonPath('message', 'Start the session before marking it finished.');
    }

    public function test_finishing_moves_group_but_leaves_cancelled_rows_alone(): void
    {
        $when = now()->subMinutes(20);
        $a = $this->appt(['therapist_id' => $this->therapist->id, 'status' => 'In Progress', 'datetime' => $when, 'booking_group_id' => 'g2']);
        $b = $this->appt(['therapist_id' => $this->therapist->id, 'status' => 'In Progress', 'datetime' => $when, 'booking_group_id' => 'g2', 'service_id' => $this->facial->id]);
        $c = $this->appt(['therapist_id' => $this->therapist->id, 'status' => 'Cancelled', 'datetime' => $when, 'booking_group_id' => 'g2']);

        $this->actingAs($this->therapist)
            ->postJson("/api/therapist/appointments/{$a->id}/status", ['status' => 'Completed'])
            ->assertOk();

        $this->assertSame('Completed by Therapist', $a->fresh()->status);
        $this->assertSame('Completed by Therapist', $b->fresh()->status);
        $this->assertSame('Cancelled', $c->fresh()->status);

        // Finishing again is refused, not silently repeated.
        $this->actingAs($this->therapist)
            ->postJson("/api/therapist/appointments/{$a->id}/status", ['status' => 'In Progress'])
            ->assertStatus(422);
    }

    public function test_cannot_update_someone_elses_session(): void
    {
        $a = $this->appt(['therapist_id' => $this->other->id, 'status' => 'Confirmed', 'datetime' => now()]);

        $this->actingAs($this->therapist)
            ->postJson("/api/therapist/appointments/{$a->id}/status", ['status' => 'In Progress'])
            ->assertNotFound();
    }

    public function test_claim_requires_duty_day(): void
    {
        $a = $this->appt();

        $this->actingAs($this->therapist)->postJson("/api/therapist/appointments/{$a->id}/claim")->assertStatus(422);
        $this->assertNull($a->fresh()->therapist_id);

        $this->onDuty($this->therapist, $a->datetime);
        $this->actingAs($this->therapist)->postJson("/api/therapist/appointments/{$a->id}/claim")->assertOk();

        $this->assertSame($this->therapist->id, $a->fresh()->therapist_id);
        $this->assertSame('Confirmed', $a->fresh()->status);
    }

    public function test_claim_refuses_overlapping_session(): void
    {
        $when = now()->addDays(3)->setTime(10, 0);
        $this->onDuty($this->therapist, $when);
        $this->appt(['therapist_id' => $this->therapist->id, 'status' => 'Confirmed', 'datetime' => $when]);
        $job = $this->appt(['datetime' => $when->copy()->addMinutes(30)]);

        $dash = $this->actingAs($this->therapist)->getJson('/api/therapist/dashboard')->assertOk();
        $this->assertNotNull($dash->json('available_jobs.0.conflict'));

        $this->actingAs($this->therapist)->postJson("/api/therapist/appointments/{$job->id}/claim")->assertStatus(422);
        $this->assertNull($job->fresh()->therapist_id);
    }

    public function test_claim_already_taken_job_returns_conflict(): void
    {
        $a = $this->appt(['therapist_id' => $this->other->id, 'status' => 'Confirmed']);
        $this->onDuty($this->therapist, $a->datetime);

        $this->actingAs($this->therapist)->postJson("/api/therapist/appointments/{$a->id}/claim")->assertStatus(409);
    }

    public function test_claim_takes_whole_group_and_past_jobs_are_hidden(): void
    {
        $when = now()->addDays(4)->setTime(13, 0);
        $this->onDuty($this->therapist, $when);
        $a = $this->appt(['datetime' => $when, 'booking_group_id' => 'g3']);
        $b = $this->appt(['datetime' => $when->copy()->addHour(), 'booking_group_id' => 'g3', 'service_id' => $this->facial->id]);
        $this->onDuty($this->therapist, now());
        $this->appt(['datetime' => now()->subHour()]); // past, must not be offered

        $dash = $this->actingAs($this->therapist)->getJson('/api/therapist/dashboard')->assertOk();
        $dash->assertJsonCount(1, 'available_jobs');

        $this->actingAs($this->therapist)->postJson("/api/therapist/appointments/{$a->id}/claim")->assertOk();
        $this->assertSame($this->therapist->id, $b->fresh()->therapist_id);
    }

    public function test_availability_rules(): void
    {
        $this->actingAs($this->therapist)
            ->postJson('/api/therapist/availability/toggle', ['date' => now()->subDay()->toDateString()])
            ->assertStatus(422);

        $day = now()->addDays(2);
        $this->actingAs($this->therapist)
            ->postJson('/api/therapist/availability/toggle', ['date' => $day->toDateString()])
            ->assertOk()->assertJsonPath('available', true);

        // A booked day cannot be switched off.
        $this->appt(['therapist_id' => $this->therapist->id, 'status' => 'Confirmed', 'datetime' => $day->copy()->setTime(15, 0)]);
        $this->actingAs($this->therapist)
            ->postJson('/api/therapist/availability/toggle', ['date' => $day->toDateString()])
            ->assertStatus(422);

        $dates = [now()->toDateString(), $day->toDateString(), now()->addDays(3)->toDateString()];
        $this->actingAs($this->therapist)
            ->postJson('/api/therapist/availability/bulk', ['dates' => $dates, 'available' => true])
            ->assertOk();
        $res = $this->actingAs($this->therapist)
            ->postJson('/api/therapist/availability/bulk', ['dates' => $dates, 'available' => false])
            ->assertOk();

        $this->assertSame([$day->toDateString()], $res->json('skipped'));
        $this->assertSame([$day->toDateString()], $res->json('availabilities'));
    }

    public function test_profile_validation(): void
    {
        $this->actingAs($this->therapist)->postJson('/api/therapist/profile', ['phone' => '12345'])
            ->assertStatus(422)->assertJsonValidationErrors('phone');

        // Current password without a new one must not wipe the password.
        $this->actingAs($this->therapist)->postJson('/api/therapist/profile', ['current_password' => 'Secret123'])
            ->assertStatus(422)->assertJsonValidationErrors('new_password');

        $this->actingAs($this->therapist)->postJson('/api/therapist/profile', [
            'current_password' => 'Wrong999', 'new_password' => 'NewPass123', 'new_password_confirmation' => 'NewPass123',
        ])->assertStatus(422)->assertJsonValidationErrors('current_password');

        $this->actingAs($this->therapist)->postJson('/api/therapist/profile', [
            'phone' => '0917 123 4567', 'specialty' => '<b>Shiatsu</b>',
            'current_password' => 'Secret123', 'new_password' => 'NewPass123', 'new_password_confirmation' => 'NewPass123',
        ])->assertOk();

        $fresh = $this->therapist->fresh();
        $this->assertSame('Shiatsu', $fresh->specialty);
        $this->assertTrue(Hash::check('NewPass123', $fresh->password));
    }
}
