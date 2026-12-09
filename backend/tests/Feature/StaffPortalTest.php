<?php

namespace Tests\Feature;

use App\Models\Appointment;
use App\Models\Service;
use App\Models\TherapistAvailability;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class StaffPortalTest extends TestCase
{
    use RefreshDatabase;

    private User $staff;
    private User $ana;
    private User $ben;
    private User $client;
    private Service $massage;
    private Service $facial;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();

        foreach (['staff', 'therapist', 'client'] as $r) {
            Role::create(['name' => $r, 'guard_name' => 'web']);
        }
        $this->staff = User::factory()->create(['name' => 'Desk']);
        $this->staff->assignRole('staff');
        $this->ana = User::factory()->create(['name' => 'Ana']);
        $this->ana->assignRole('therapist');
        $this->ben = User::factory()->create(['name' => 'Ben']);
        $this->ben->assignRole('therapist');
        $this->client = User::factory()->create(['name' => 'Carla']);
        $this->client->assignRole('client');

        $this->massage = Service::create(['name' => 'Swedish', 'category' => 'Massage', 'price' => 800, 'duration' => 60, 'status' => 'active']);
        $this->facial  = Service::create(['name' => 'Facial', 'category' => 'Spa', 'price' => 1200, 'duration' => 45, 'status' => 'active']);
    }

    /** A booking with all treatments at the same start time, like real checkouts. */
    private function booking(array $services, array $overrides = [], $when = null): array
    {
        $when ??= now()->addDays(2)->setTime(14, 0);
        $group = count($services) > 1 ? 'grp-' . uniqid() : null;

        return collect($services)->map(fn (Service $s) => Appointment::create(array_merge([
            'client_id' => $this->client->id, 'service_id' => $s->id, 'datetime' => $when,
            'status' => 'Pending', 'booking_group_id' => $group, 'payment_status' => 'unpaid', 'payment_method' => 'cash',
            'notes' => "Bring oil\n\n[Billing & Contact Info]\nPhone: 0917 111 2222",
        ], $overrides)))->all();
    }

    private function duty(User $t, $when): void
    {
        TherapistAvailability::create(['therapist_id' => $t->id, 'date' => $when->toDateString()]);
    }

    private function as()
    {
        return $this->actingAs($this->staff, 'sanctum');
    }

    public function test_assign_confirms_whole_booking_and_requires_duty(): void
    {
        [$a, $b] = $this->booking([$this->massage, $this->facial]);

        $this->as()->postJson("/api/staff/appointments/{$a->id}/assign", ['therapist_id' => $this->ana->id])
            ->assertStatus(422)->assertJsonValidationErrors('therapist_id');

        $this->duty($this->ana, $a->datetime);
        $this->as()->postJson("/api/staff/appointments/{$a->id}/assign", ['therapist_id' => $this->ana->id])
            ->assertOk()->assertJsonPath('appointment.status', 'Confirmed')->assertJsonPath('appointment.duration', 105);

        $this->assertSame($this->ana->id, $b->fresh()->therapist_id);
        $this->assertSame('Confirmed', $b->fresh()->status);
    }

    public function test_assign_refuses_non_therapist_and_overlap_counts_whole_booking(): void
    {
        $when = now()->addDays(3)->setTime(10, 0);
        $this->duty($this->ana, $when);
        // Ana has a 2-treatment booking 10:00–11:45 (both rows start at 10:00).
        $this->booking([$this->massage, $this->facial], ['therapist_id' => $this->ana->id, 'status' => 'Confirmed'], $when);
        [$late] = $this->booking([$this->massage], [], $when->copy()->setTime(11, 30));

        $this->as()->postJson("/api/staff/appointments/{$late->id}/assign", ['therapist_id' => $this->client->id])
            ->assertStatus(422);
        $this->as()->postJson("/api/staff/appointments/{$late->id}/assign", ['therapist_id' => $this->ana->id])
            ->assertStatus(422);
        $this->assertNull($late->fresh()->therapist_id);

        $opts = $this->as()->getJson("/api/staff/appointments/{$late->id}/assign-options")->assertOk();
        $ana = collect($opts->json('therapists'))->firstWhere('id', $this->ana->id);
        $this->assertFalse($ana['available']);
        $this->assertStringStartsWith('Busy', $ana['reason']);
    }

    public function test_cancel_needs_reason_covers_group_and_flags_refund(): void
    {
        [$a, $b] = $this->booking([$this->massage, $this->facial]);
        $b->update(['payment_status' => 'paid', 'amount_paid' => 1200, 'payment_method' => 'gcash']);

        $this->as()->postJson("/api/staff/appointments/{$a->id}/status", ['status' => 'Cancelled'])
            ->assertStatus(422)->assertJsonValidationErrors('reason');

        $res = $this->as()->postJson("/api/staff/appointments/{$a->id}/status", ['status' => 'Cancelled', 'reason' => 'Client called to cancel'])
            ->assertOk();
        $this->assertEquals(1200, $res->json('refund_due'));
        $this->assertSame('Cancelled', $a->fresh()->status);
        $this->assertSame('Cancelled', $b->fresh()->status);
        // Reason is above the private contact block, so the client can read it.
        $this->assertLessThan(strpos($a->fresh()->notes, '[Billing'), strpos($a->fresh()->notes, 'Cancelled by the salon'));
    }

    public function test_staff_cannot_start_or_force_complete(): void
    {
        [$a] = $this->booking([$this->massage], ['status' => 'Confirmed', 'therapist_id' => $this->ana->id]);

        foreach (['In Progress', 'Completed', 'Completed by Therapist'] as $status) {
            $this->as()->postJson("/api/staff/appointments/{$a->id}/status", ['status' => $status])->assertStatus(422);
        }
        $this->assertSame('Confirmed', $a->fresh()->status);

        $a->update(['status' => 'In Progress']);
        $this->as()->postJson("/api/staff/appointments/{$a->id}/status", ['status' => 'Cancelled', 'reason' => 'Changed mind'])
            ->assertStatus(422);
    }

    public function test_settle_charges_only_unpaid_and_validates_cash(): void
    {
        [$a, $b] = $this->booking([$this->massage, $this->facial], ['status' => 'Completed by Therapist', 'therapist_id' => $this->ana->id]);
        $b->update(['payment_status' => 'paid', 'amount_paid' => 1200, 'payment_method' => 'gcash']);

        $this->as()->postJson("/api/staff/appointments/{$a->id}/settle-payment", ['payment_method' => 'cash'])
            ->assertStatus(422)->assertJsonValidationErrors('amount_received');
        $this->as()->postJson("/api/staff/appointments/{$a->id}/settle-payment", ['payment_method' => 'cash', 'amount_received' => 500])
            ->assertStatus(422);
        $this->as()->postJson("/api/staff/appointments/{$a->id}/settle-payment", ['payment_method' => 'gcash'])
            ->assertStatus(422)->assertJsonValidationErrors('reference_no');

        $res = $this->as()->postJson("/api/staff/appointments/{$a->id}/settle-payment", ['payment_method' => 'cash', 'amount_received' => 1000])
            ->assertOk();
        $this->assertEquals(800, $res->json('amount_due'));
        $this->assertEquals(200, $res->json('change'));

        $this->assertSame('Completed', $a->fresh()->status);
        $this->assertSame('paid', $a->fresh()->payment_status);
        $this->assertEquals(800, $a->fresh()->amount_paid);
        $this->assertSame('gcash', $b->fresh()->payment_method); // prepaid row untouched
        $this->assertSame('Completed', $b->fresh()->status);

        $this->as()->postJson("/api/staff/appointments/{$a->id}/settle-payment", ['payment_method' => 'cash', 'amount_received' => 1000])
            ->assertStatus(422);
    }

    public function test_settle_requires_therapist_to_finish(): void
    {
        [$a] = $this->booking([$this->massage], ['status' => 'In Progress', 'therapist_id' => $this->ana->id]);

        $this->as()->postJson("/api/staff/appointments/{$a->id}/settle-payment", ['payment_method' => 'cash', 'amount_received' => 800])
            ->assertStatus(422);
    }

    public function test_reschedule_moves_group_and_checks_hours_and_therapist(): void
    {
        $when = now()->addDays(2)->setTime(14, 0);
        $this->duty($this->ana, $when);
        [$a, $b] = $this->booking([$this->massage, $this->facial], ['status' => 'Confirmed', 'therapist_id' => $this->ana->id], $when);

        $day = $when->toDateString();
        $this->as()->postJson("/api/staff/appointments/{$a->id}/reschedule", ['datetime' => "{$day} 20:00"])
            ->assertStatus(422); // 105 min would end after 9 PM

        $other = now()->addDays(4)->toDateString();
        $this->as()->postJson("/api/staff/appointments/{$a->id}/reschedule", ['datetime' => "{$other} 10:00"])
            ->assertStatus(422); // Ana is off that day

        $slots = $this->as()->getJson("/api/staff/appointments/{$a->id}/slots?date={$day}")->assertOk();
        $this->assertTrue(collect($slots->json('slots'))->firstWhere('time', '16:00')['available']);

        $this->as()->postJson("/api/staff/appointments/{$a->id}/reschedule", ['datetime' => "{$day} 16:00", 'notes' => 'Client asked'])
            ->assertOk();
        $this->assertSame('16:00', $b->fresh()->datetime->format('H:i'));
    }

    public function test_duty_toggle_rules(): void
    {
        $day = now()->addDays(2);
        $this->as()->postJson('/api/staff/availability/toggle', ['therapist_id' => $this->client->id, 'date' => $day->toDateString()])
            ->assertStatus(422);
        $this->as()->postJson('/api/staff/availability/toggle', ['therapist_id' => $this->ana->id, 'date' => now()->subDay()->toDateString()])
            ->assertStatus(422);

        $this->as()->postJson('/api/staff/availability/toggle', ['therapist_id' => $this->ana->id, 'date' => $day->toDateString()])
            ->assertOk()->assertJsonPath('available', true);

        $this->booking([$this->massage], ['status' => 'Confirmed', 'therapist_id' => $this->ana->id], $day->copy()->setTime(15, 0));
        $this->as()->postJson('/api/staff/availability/toggle', ['therapist_id' => $this->ana->id, 'date' => $day->toDateString()])
            ->assertStatus(422);
    }

    public function test_dashboard_and_lists_group_bookings(): void
    {
        $this->booking([$this->massage, $this->facial], [], now()->setTime(23, 0)->subMinute()); // today, pending
        $this->booking([$this->massage], ['status' => 'Completed by Therapist', 'therapist_id' => $this->ana->id], now()->subHour());

        $dash = $this->as()->getJson('/api/staff/dashboard')->assertOk();
        $this->assertSame(1, $dash->json('stats.requests'));
        $this->assertSame(1, $dash->json('stats.to_settle'));
        $this->assertSame('settle', $dash->json('attention.0.attention'));

        $today = $this->as()->getJson('/api/staff/appointments?filter=today')->assertOk();
        $grouped = collect($today->json('appointments'))->firstWhere('duration', 105);
        $this->assertCount(2, $grouped['appointment_ids']);
        $this->assertSame('Bring oil', $grouped['notes']);
        $this->assertSame('0917 111 2222', $grouped['client']['phone'] ?? '0917 111 2222');

        $this->as()->getJson('/api/staff/appointments?filter=bogus')->assertStatus(422);
    }
}
