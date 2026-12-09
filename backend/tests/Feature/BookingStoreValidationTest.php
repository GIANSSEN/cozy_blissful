<?php

namespace Tests\Feature;

use App\Models\Service;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class BookingStoreValidationTest extends TestCase
{
    use RefreshDatabase;

    private User $client;
    private Service $service;

    protected function setUp(): void
    {
        parent::setUp();
        Role::create(['name' => 'client', 'guard_name' => 'web']);
        Role::create(['name' => 'therapist', 'guard_name' => 'web']);

        $this->client = User::factory()->create();
        $this->client->assignRole('client');

        $therapist = User::factory()->create();
        $therapist->assignRole('therapist');

        $this->service = Service::create([
            'name' => 'Swedish Massage', 'category' => 'Massage Therapy',
            'price' => 800, 'duration' => 60, 'status' => 'active',
            'image' => 'https://example.com/swedish.jpg',
        ]);
    }

    private function payload(array $overrides = []): array
    {
        return array_merge([
            'service_ids' => [$this->service->id],
            'datetime' => Carbon::tomorrow()->setTime(10, 0)->format('Y-m-d\TH:i:s'),
            'client_name' => 'Maria Santos',
            'client_phone' => '0917 123 4567',
            'service_type' => 'walk_in',
            'payment_method' => 'cash',
        ], $overrides);
    }

    public function test_valid_booking_succeeds_and_returns_service_image(): void
    {
        $this->actingAs($this->client, 'sanctum')
            ->postJson('/api/booking/store', $this->payload())
            ->assertCreated()
            ->assertJsonPath('booking.services.0.image', 'https://example.com/swedish.jpg');
    }

    public function test_invalid_phone_is_rejected(): void
    {
        $this->actingAs($this->client, 'sanctum')
            ->postJson('/api/booking/store', $this->payload(['client_phone' => '12345']))
            ->assertStatus(422)->assertJsonValidationErrors('client_phone');
    }

    public function test_missing_name_is_rejected(): void
    {
        $this->actingAs($this->client, 'sanctum')
            ->postJson('/api/booking/store', $this->payload(['client_name' => '']))
            ->assertStatus(422)->assertJsonValidationErrors('client_name');
    }

    public function test_inactive_service_cannot_be_booked(): void
    {
        $this->service->update(['status' => 'inactive']);
        $this->actingAs($this->client, 'sanctum')
            ->postJson('/api/booking/store', $this->payload())
            ->assertStatus(422)->assertJsonValidationErrors('service_ids');
    }

    public function test_visit_must_fit_operating_hours(): void
    {
        $late = Carbon::tomorrow()->setTime(20, 30)->format('Y-m-d\TH:i:s');
        $this->actingAs($this->client, 'sanctum')
            ->postJson('/api/booking/store', $this->payload(['datetime' => $late]))
            ->assertStatus(422)->assertJsonValidationErrors('datetime');
    }

    public function test_home_service_requires_full_address(): void
    {
        $this->actingAs($this->client, 'sanctum')
            ->postJson('/api/booking/store', $this->payload(['service_type' => 'home_service', 'client_address' => 'Pasig']))
            ->assertStatus(422)->assertJsonValidationErrors('client_address');
    }

    public function test_duplicate_service_ids_are_rejected(): void
    {
        $this->actingAs($this->client, 'sanctum')
            ->postJson('/api/booking/store', $this->payload(['service_ids' => [$this->service->id, $this->service->id]]))
            ->assertStatus(422);
    }

    public function test_html_in_notes_is_rejected(): void
    {
        $this->actingAs($this->client, 'sanctum')
            ->postJson('/api/booking/store', $this->payload(['notes' => '<script>x</script>']))
            ->assertStatus(422)->assertJsonValidationErrors('notes');
    }
}
