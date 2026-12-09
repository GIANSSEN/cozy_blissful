<?php

namespace Tests\Feature;

use App\Models\Appointment;
use App\Models\Service;
use App\Models\User;
use App\Support\ServiceCatalog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class AdminServiceManagementTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        Role::create(['name' => 'admin', 'guard_name' => 'web']);
        Role::create(['name' => 'client', 'guard_name' => 'web']);

        $this->admin = User::factory()->create();
        $this->admin->assignRole('admin');
    }

    private function payload(array $overrides = []): array
    {
        return array_merge([
            'name' => 'Bamboo Massage',
            'category' => 'Spa & Facial',
            'price' => 950,
            'duration' => 60,
            'image' => 'https://images.unsplash.com/photo-1600334129128-685c5582fd35',
            'description' => 'Warm bamboo canes roll out tension.',
            'status' => 'active',
        ], $overrides);
    }

    public function test_migration_makes_every_catalogue_service_bookable(): void
    {
        $names = Service::where('status', 'active')->pluck('name')->all();

        foreach (ServiceCatalog::names() as $name) {
            $this->assertContains($name, $names, "Catalogue service \"{$name}\" is missing from the services table.");
        }
    }

    public function test_catalogue_migration_rollback_only_touches_rows_it_added(): void
    {
        $adminMade = Service::create($this->payload(['name' => 'Admin Made Service']));
        $booked = Service::where('name', 'Hot Stone Massage')->firstOrFail();
        $client = User::factory()->create();
        Appointment::create([
            'client_id' => $client->id,
            'service_id' => $booked->id,
            'datetime' => now()->addDay(),
            'status' => 'Pending',
        ]);

        $migration = require database_path('migrations/2026_12_09_000002_add_missing_catalog_services.php');
        $migration->down();

        $this->assertDatabaseHas('services', ['id' => $adminMade->id]);
        $this->assertDatabaseHas('services', ['id' => $booked->id, 'status' => 'inactive']);
        $this->assertDatabaseMissing('services', ['name' => 'Classic Facial']);
    }

    public function test_admin_can_create_a_valid_service(): void
    {
        $this->actingAs($this->admin, 'sanctum')
            ->postJson('/api/admin/services', $this->payload())
            ->assertCreated()
            ->assertJsonPath('service.name', 'Bamboo Massage');

        $this->assertDatabaseHas('services', ['name' => 'Bamboo Massage', 'category' => 'Spa & Facial']);
    }

    public function test_service_fields_are_validated(): void
    {
        $this->actingAs($this->admin, 'sanctum')
            ->postJson('/api/admin/services', $this->payload([
                'name' => 'ab',
                'category' => str_repeat('x', 61),
                'price' => 1000001,
                'duration' => 4,
                'image' => 'javascript:alert(1)',
                'description' => str_repeat('d', 1001),
                'status' => 'archived',
            ]))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['name', 'category', 'price', 'duration', 'image', 'description', 'status']);
    }

    public function test_service_name_must_be_unique_but_ignores_itself_on_update(): void
    {
        $existing = Service::where('name', 'Swedish Massage')->firstOrFail();

        $this->actingAs($this->admin, 'sanctum')
            ->postJson('/api/admin/services', $this->payload(['name' => 'Swedish Massage']))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['name']);

        $this->actingAs($this->admin, 'sanctum')
            ->putJson("/api/admin/services/{$existing->id}", $this->payload([
                'name' => 'Swedish Massage',
                'category' => 'Massage Therapy',
                'price' => 799,
            ]))
            ->assertOk();

        $this->assertEquals(799, (float) $existing->fresh()->price);
    }

    public function test_relative_and_storage_photo_links_are_accepted(): void
    {
        $this->actingAs($this->admin, 'sanctum')
            ->postJson('/api/admin/services', $this->payload(['name' => 'Local Photo One', 'image' => '/storage/services/a.jpg']))
            ->assertCreated();

        $this->actingAs($this->admin, 'sanctum')
            ->postJson('/api/admin/services', $this->payload(['name' => 'Local Photo Two', 'image' => 'storage/services/b.jpg']))
            ->assertCreated();
    }

    public function test_deleting_an_unused_service_removes_it(): void
    {
        $service = Service::create($this->payload());

        $this->actingAs($this->admin, 'sanctum')
            ->deleteJson("/api/admin/services/{$service->id}")
            ->assertOk()
            ->assertJsonPath('deactivated', false);

        $this->assertDatabaseMissing('services', ['id' => $service->id]);
    }

    public function test_deleting_a_booked_service_deactivates_it_instead(): void
    {
        $service = Service::create($this->payload());
        $client = User::factory()->create();
        $client->assignRole('client');

        $appointment = Appointment::create([
            'client_id' => $client->id,
            'service_id' => $service->id,
            'datetime' => now()->addDay(),
            'status' => 'Completed',
        ]);

        $this->actingAs($this->admin, 'sanctum')
            ->deleteJson("/api/admin/services/{$service->id}")
            ->assertOk()
            ->assertJsonPath('deactivated', true);

        $this->assertDatabaseHas('services', ['id' => $service->id, 'status' => 'inactive']);
        $this->assertDatabaseHas('appointments', ['id' => $appointment->id, 'service_id' => $service->id]);
    }

    public function test_non_admins_cannot_manage_services(): void
    {
        $client = User::factory()->create();
        $client->assignRole('client');

        $this->actingAs($client, 'sanctum')
            ->postJson('/api/admin/services', $this->payload())
            ->assertForbidden();
    }
}
