<?php

namespace Tests\Feature;

use App\Http\Controllers\API\NavCountController;
use App\Models\Appointment;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class NavCountsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        foreach (['admin', 'staff', 'therapist', 'client'] as $role) {
            Role::create(['name' => $role, 'guard_name' => 'web']);
        }
        Cache::forget(NavCountController::CACHE_KEY);
    }

    private function userWithRole(string $role): User
    {
        $user = User::factory()->create();
        $user->assignRole($role);

        return $user;
    }

    private function appointment(User $client, string $status, ?string $group = null): Appointment
    {
        return Appointment::create([
            'client_id' => $client->id,
            'datetime' => now()->addDay(),
            'status' => $status,
            'booking_group_id' => $group,
        ]);
    }

    public function test_admin_gets_the_counts(): void
    {
        Sanctum::actingAs($this->userWithRole('admin'));

        $this->getJson('/api/admin/nav-counts')
            ->assertOk()
            ->assertExactJson(['pendingBookings' => 0, 'lowStock' => 0]);
    }

    public function test_pending_bookings_counts_bookings_not_rows(): void
    {
        $client = $this->userWithRole('client');

        // One booking with two pending treatments → counts once.
        $groupA = (string) Str::uuid();
        $this->appointment($client, 'Pending', $groupA);
        $this->appointment($client, 'Pending', $groupA);
        // A single pending appointment → counts once.
        $this->appointment($client, 'Pending');
        // A booking where one treatment is already confirmed → overall Confirmed, not counted.
        $groupB = (string) Str::uuid();
        $this->appointment($client, 'Pending', $groupB);
        $this->appointment($client, 'Confirmed', $groupB);
        // Other statuses are not counted.
        $this->appointment($client, 'Confirmed');
        $this->appointment($client, 'Cancelled');

        Sanctum::actingAs($this->userWithRole('admin'));

        $this->getJson('/api/admin/nav-counts')
            ->assertOk()
            ->assertJson(['pendingBookings' => 2, 'lowStock' => 0]);
    }

    public function test_counts_are_cached_for_thirty_seconds(): void
    {
        $client = $this->userWithRole('client');
        Sanctum::actingAs($this->userWithRole('admin'));

        $this->getJson('/api/admin/nav-counts')->assertJson(['pendingBookings' => 0]);

        // A raw insert fires no model events, so only the cache lifetime can refresh the count.
        Appointment::query()->insert([
            'client_id' => $client->id,
            'datetime' => now()->addDay(),
            'status' => 'Pending',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $this->getJson('/api/admin/nav-counts')->assertJson(['pendingBookings' => 0]);

        $this->travel(NavCountController::CACHE_SECONDS + 1)->seconds();
        $this->getJson('/api/admin/nav-counts')->assertJson(['pendingBookings' => 1]);
    }

    public function test_a_status_change_refreshes_the_count_immediately(): void
    {
        $client = $this->userWithRole('client');
        $appt = $this->appointment($client, 'Pending');
        Sanctum::actingAs($this->userWithRole('admin'));

        $this->getJson('/api/admin/nav-counts')->assertJson(['pendingBookings' => 1]);

        $appt->update(['status' => 'Confirmed']);
        $this->getJson('/api/admin/nav-counts')->assertJson(['pendingBookings' => 0]);
    }

    public function test_staff_is_forbidden(): void
    {
        Sanctum::actingAs($this->userWithRole('staff'));

        $this->getJson('/api/admin/nav-counts')->assertForbidden();
    }

    public function test_client_is_forbidden(): void
    {
        Sanctum::actingAs($this->userWithRole('client'));

        $this->getJson('/api/admin/nav-counts')->assertForbidden();
    }

    public function test_guest_is_unauthenticated(): void
    {
        $this->getJson('/api/admin/nav-counts')->assertUnauthorized();
    }
}
