<?php

namespace Tests\Feature;

use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Service;
use App\Models\TherapistAvailability;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class AdminModuleTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private User $ana;
    private User $staff;
    private User $client;
    private Service $massage;
    private Service $facial;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();

        foreach (['admin', 'staff', 'therapist', 'client'] as $r) {
            Role::create(['name' => $r, 'guard_name' => 'web']);
        }
        $this->admin = User::factory()->create(['name' => 'Boss']);
        $this->admin->assignRole('admin');
        $this->ana = User::factory()->create(['name' => 'Ana', 'status' => 'active']);
        $this->ana->assignRole('therapist');
        $this->staff = User::factory()->create(['name' => 'Desk', 'status' => 'active']);
        $this->staff->assignRole('staff');
        $this->client = User::factory()->create(['name' => 'Carla']);
        $this->client->assignRole('client');

        $this->massage = Service::create(['name' => 'Swedish', 'category' => 'Massage', 'price' => 800, 'duration' => 60, 'status' => 'active']);
        $this->facial  = Service::create(['name' => 'Facial', 'category' => 'Spa', 'price' => 1200, 'duration' => 45, 'status' => 'active']);
    }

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

    private function as()
    {
        return $this->actingAs($this->admin, 'sanctum');
    }

    // ── Bookings ─────────────────────────────────────────────────────────────

    public function test_assign_confirms_whole_booking_and_offduty_needs_override(): void
    {
        [$a, $b] = $this->booking([$this->massage, $this->facial]);

        $this->as()->postJson("/api/admin/appointments/{$a->id}/assign", ['therapist_id' => $this->client->id])
            ->assertStatus(422)->assertJsonValidationErrors('therapist_id');

        $this->as()->postJson("/api/admin/appointments/{$a->id}/assign", ['therapist_id' => $this->ana->id])
            ->assertStatus(422)->assertJsonPath('conflict', true)->assertJsonPath('can_force', true);
        $this->assertSame('Pending', $b->fresh()->status);

        $this->as()->postJson("/api/admin/appointments/{$a->id}/assign", ['therapist_id' => $this->ana->id, 'force_assign' => true])
            ->assertOk()->assertJsonPath('forced_override', true)->assertJsonPath('appointment.status', 'Confirmed');
        $this->assertSame($this->ana->id, $b->fresh()->therapist_id);
        $this->assertSame('Confirmed', $b->fresh()->status);

        // Repeating it for the sibling row is harmless.
        $this->as()->postJson("/api/admin/appointments/{$b->id}/assign", ['therapist_id' => $this->ana->id])->assertOk();
    }

    public function test_assign_refuses_inactive_therapist(): void
    {
        [$a] = $this->booking([$this->massage]);
        $this->ana->update(['status' => 'inactive']);

        $this->as()->postJson("/api/admin/appointments/{$a->id}/assign", ['therapist_id' => $this->ana->id, 'force_assign' => true])
            ->assertStatus(422)->assertJsonValidationErrors('therapist_id');
    }

    public function test_cancel_needs_reason_and_cancels_whole_booking_once(): void
    {
        [$a, $b] = $this->booking([$this->massage, $this->facial]);

        $this->as()->postJson("/api/admin/appointments/{$a->id}/status", ['status' => 'Cancelled'])
            ->assertStatus(422)->assertJsonValidationErrors('reason');

        $this->as()->postJson("/api/admin/appointments/{$a->id}/status", ['status' => 'Cancelled', 'reason' => 'Client asked to cancel'])
            ->assertOk();
        $this->assertSame('Cancelled', $b->fresh()->status);
        $this->assertStringStartsWith("Bring oil\nCancelled by the salon: Client asked to cancel", $b->fresh()->notes);

        // The UI may send the sibling too: answered as already done, not an error.
        $this->as()->postJson("/api/admin/appointments/{$b->id}/status", ['status' => 'Cancelled', 'reason' => 'Client asked to cancel'])
            ->assertOk();
        $this->as()->postJson("/api/admin/appointments/{$a->id}/status", ['status' => 'Completed'])->assertStatus(422);
    }

    public function test_settle_uses_server_amount_and_completes_group(): void
    {
        [$a, $b] = $this->booking([$this->massage, $this->facial], ['status' => 'Completed by Therapist', 'therapist_id' => $this->ana->id]);

        $this->as()->postJson("/api/admin/appointments/{$a->id}/settle-payment", ['amount_paid' => 100, 'payment_method' => 'cash'])
            ->assertStatus(422)->assertJsonValidationErrors('amount_paid');

        $this->as()->postJson("/api/admin/appointments/{$a->id}/settle-payment", ['amount_paid' => 2000, 'payment_method' => 'gcash'])
            ->assertOk()->assertJsonPath('amount_due', 2000);
        $this->assertSame('Completed', $b->fresh()->status);
        $this->assertSame('paid', $b->fresh()->payment_status);
        $this->assertEquals(1200, (float) $b->fresh()->amount_paid);
        $this->assertSame('gcash', $a->fresh()->payment_method);

        $this->as()->postJson("/api/admin/appointments/{$b->id}/settle-payment", ['amount_paid' => 2000])->assertOk()->assertJsonPath('amount_due', 0);
    }

    public function test_reschedule_moves_whole_booking_within_hours(): void
    {
        $when = now()->addDays(4)->setTime(10, 0);
        TherapistAvailability::create(['therapist_id' => $this->ana->id, 'date' => $when->toDateString()]);
        [$a, $b] = $this->booking([$this->massage, $this->facial], ['status' => 'Confirmed', 'therapist_id' => $this->ana->id], now()->addDays(2)->setTime(10, 0));

        // 105 minutes from 20:00 runs past closing time — never allowed, even with force.
        $this->as()->postJson("/api/admin/appointments/{$a->id}/reschedule", ['datetime' => $when->copy()->setTime(20, 0)->format('Y-m-d H:i:s'), 'force_assign' => true])
            ->assertStatus(422)->assertJsonValidationErrors('datetime');

        $this->as()->postJson("/api/admin/appointments/{$a->id}/reschedule", ['datetime' => $when->format('Y-m-d H:i:s')])
            ->assertOk();
        $this->assertSame($when->format('Y-m-d H:i'), $b->fresh()->datetime->format('Y-m-d H:i'));
    }

    // ── Customers ────────────────────────────────────────────────────────────

    public function test_customer_crud_normalizes_and_protects_history(): void
    {
        $this->as()->postJson('/api/admin/customers', ['name' => '  Maria   Cruz ', 'email' => ' Maria@Example.COM ', 'phone' => '0917 123 4567'])
            ->assertCreated()->assertJsonPath('customer.email', 'maria@example.com')->assertJsonPath('customer.phone', '09171234567')
            ->assertJsonPath('customer.name', 'Maria Cruz');

        $this->as()->postJson('/api/admin/customers', ['name' => 'Maria Two', 'email' => 'MARIA@example.com'])
            ->assertStatus(422)->assertJsonValidationErrors('email');

        $this->as()->putJson("/api/admin/customers/{$this->client->id}", ['name' => ''])
            ->assertStatus(422)->assertJsonValidationErrors('name');
        $this->as()->putJson("/api/admin/customers/{$this->staff->id}", ['notes' => 'x'])->assertNotFound();

        $this->booking([$this->massage], ['status' => 'Completed', 'payment_status' => 'paid', 'amount_paid' => 800], now()->subDay());
        $this->as()->deleteJson("/api/admin/customers/{$this->client->id}")->assertStatus(422);
        $this->assertNotNull($this->client->fresh());

        $this->as()->getJson('/api/admin/customers')->assertOk()
            ->assertJsonPath('customers.0.bookings', 1)->assertJsonPath('customers.0.totalSpent', 800);
    }

    // ── Team members ─────────────────────────────────────────────────────────

    public function test_team_endpoints_never_touch_clients_or_admins(): void
    {
        $payload = ['name' => 'Hacked', 'email' => 'h@example.com', 'role' => 'therapist', 'status' => 'active'];
        $this->as()->putJson("/api/admin/team-members/{$this->client->id}", $payload)->assertNotFound();
        $this->as()->putJson("/api/admin/team-members/{$this->admin->id}", $payload)->assertNotFound();
        $this->as()->deleteJson("/api/admin/team-members/{$this->client->id}")->assertNotFound();
        $this->assertTrue($this->client->fresh()->hasRole('client'));
    }

    public function test_team_member_password_rules_and_reset(): void
    {
        $base = ['name' => 'Lia Santos', 'email' => 'lia@example.com', 'role' => 'staff', 'status' => 'active', 'phone' => '+63 917 555 0000'];
        $this->as()->postJson('/api/admin/team-members', $base + ['password' => 'password1', 'password_confirmation' => 'password1'])
            ->assertStatus(422)->assertJsonValidationErrors('password');

        $res = $this->as()->postJson('/api/admin/team-members', $base + ['password' => 'Secret123', 'password_confirmation' => 'Secret123'])
            ->assertCreated()->assertJsonPath('user.phone', '+639175550000');
        $id = $res->json('user.id');

        $temp = $this->as()->postJson("/api/admin/team-members/{$id}/reset-password")->assertOk()->json('temporary_password');
        $this->assertNotEmpty($temp);
        $this->app['auth']->forgetGuards(); $this->app['auth']->shouldUse('web'); // sign in as a guest, like the real login page
        $this->postJson('/api/login', ['email' => 'lia@example.com', 'password' => $temp])->assertOk();
    }

    public function test_deactivation_blocks_login_and_waits_for_reassignment(): void
    {
        [$a] = $this->booking([$this->massage], ['status' => 'Confirmed', 'therapist_id' => $this->ana->id]);

        $this->as()->postJson("/api/admin/team-members/{$this->ana->id}/toggle-status")->assertStatus(422);
        $this->assertSame('active', $this->ana->fresh()->status);

        $a->update(['status' => 'Cancelled']);
        $this->as()->postJson("/api/admin/team-members/{$this->ana->id}/toggle-status")->assertOk()->assertJsonPath('status', 'inactive');

        $this->ana->update(['password' => bcrypt('Secret123')]);
        $this->app['auth']->forgetGuards(); $this->app['auth']->shouldUse('web');
        $this->postJson('/api/login', ['email' => $this->ana->email, 'password' => 'Secret123'])->assertStatus(403);

        // Past treatments keep the account: deleting is refused, deactivating is the way.
        $this->as()->deleteJson("/api/admin/team-members/{$this->ana->id}")->assertStatus(422);
    }

    // ── Permissions & audit trail ────────────────────────────────────────────

    public function test_permissions_accept_only_known_names(): void
    {
        $this->as()->postJson('/api/admin/rbac/permissions', ['permissions' => ['staff' => ['bookings' => true, 'hack' => true]]])
            ->assertStatus(422);
        $this->as()->postJson('/api/admin/rbac/permissions', ['permissions' => ['staff' => ['bookings' => true, 'history' => false], 'admin' => ['bookings' => false]]])
            ->assertOk();
        $this->assertSame(['bookings'], Role::findByName('staff', 'web')->permissions->pluck('name')->all());

        $this->as()->postJson("/api/admin/users/{$this->staff->id}/permissions", ['permissions' => ['root']])->assertStatus(422);
        $this->as()->postJson("/api/admin/users/{$this->staff->id}/permissions", ['permissions' => ['history']])
            ->assertOk()->assertJsonPath('user.effective_permissions', ['history']);
        $this->as()->postJson("/api/admin/users/{$this->admin->id}/permissions", ['permissions' => []])->assertStatus(403);
    }

    public function test_audit_bulk_delete_works_and_leaves_a_trace(): void
    {
        $ids = collect(range(1, 3))->map(fn ($i) => AuditLog::create([
            'actor' => 'x', 'actor_role' => 'admin', 'action' => 'update', 'entity' => 'Test', 'detail' => "entry {$i}", 'severity' => 'info',
        ])->id)->all();

        $this->as()->postJson('/api/admin/audit-logs/bulk-delete', ['ids' => $ids])->assertOk()->assertJsonPath('deleted', 3);
        $this->assertSame(0, AuditLog::whereIn('id', $ids)->count());
        $this->assertTrue(AuditLog::where('entity', 'Audit Log')->where('detail', 'Deleted 3 audit entries')->exists());

        $csv = $this->as()->get('/api/admin/audit-logs/export')->assertOk()->getContent();
        $this->assertStringContainsString('"Deleted 3 audit entries"', $csv);
    }
}
