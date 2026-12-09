<?php

namespace Tests\Feature;

use App\Models\Offer;
use App\Models\Service;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class OfferTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;
    private Service $massage;
    private Service $facial;
    private Service $retired;

    protected function setUp(): void
    {
        parent::setUp();
        foreach (['admin', 'client'] as $r) {
            Role::create(['name' => $r, 'guard_name' => 'web']);
        }
        $this->admin = User::factory()->create();
        $this->admin->assignRole('admin');

        $this->massage = Service::create(['name' => 'Swedish', 'category' => 'Massage', 'price' => 800, 'duration' => 60, 'status' => 'active']);
        $this->facial  = Service::create(['name' => 'Facial', 'category' => 'Spa', 'price' => 1200, 'duration' => 45, 'status' => 'active']);
        $this->retired = Service::create(['name' => 'Old', 'category' => 'Spa', 'price' => 500, 'duration' => 30, 'status' => 'inactive']);
    }

    private function payload(array $over = []): array
    {
        return array_merge([
            'name' => 'Relax Duo',
            'description' => 'Massage and facial in one visit.',
            'service_ids' => [$this->massage->id, $this->facial->id],
            'discount_percent' => 20,
            'valid_from' => now()->toDateString(),
            'valid_to' => now()->addMonth()->toDateString(),
            'status' => 'active',
        ], $over);
    }

    public function test_create_computes_prices_on_server(): void
    {
        $res = $this->actingAs($this->admin, 'sanctum')->postJson('/api/admin/offers', $this->payload())
            ->assertCreated();

        $this->assertEquals(2000, $res->json('offer.original_price'));
        $this->assertEquals(1600, $res->json('offer.bundle_price'));
        $this->assertEquals(105, $res->json('offer.total_duration'));
        $this->assertSame('active', $res->json('offer.state'));
        $this->assertCount(2, $res->json('offer.services'));
    }

    public function test_validation_rules(): void
    {
        $api = $this->actingAs($this->admin, 'sanctum');

        $api->postJson('/api/admin/offers', $this->payload(['service_ids' => [$this->massage->id]]))
            ->assertStatus(422)->assertJsonValidationErrors('service_ids');
        $api->postJson('/api/admin/offers', $this->payload(['discount_percent' => 95]))
            ->assertStatus(422)->assertJsonValidationErrors('discount_percent');
        $api->postJson('/api/admin/offers', $this->payload(['valid_to' => now()->subDay()->toDateString()]))
            ->assertStatus(422)->assertJsonValidationErrors('valid_to');
        $api->postJson('/api/admin/offers', $this->payload(['service_ids' => [$this->massage->id, $this->retired->id]]))
            ->assertStatus(422);

        $api->postJson('/api/admin/offers', $this->payload())->assertCreated();
        $api->postJson('/api/admin/offers', $this->payload())
            ->assertStatus(422)->assertJsonValidationErrors('name');
    }

    public function test_update_toggle_and_delete(): void
    {
        $api = $this->actingAs($this->admin, 'sanctum');
        $id = $api->postJson('/api/admin/offers', $this->payload())->json('offer.id');

        $api->putJson("/api/admin/offers/{$id}", $this->payload(['discount_percent' => 50]))
            ->assertOk()->assertJsonPath('offer.bundle_price', 1000);

        $api->postJson("/api/admin/offers/{$id}/toggle-status")->assertOk()->assertJsonPath('offer.state', 'inactive');

        $this->facial->update(['status' => 'inactive']);
        $api->postJson("/api/admin/offers/{$id}/toggle-status")->assertStatus(422);

        $api->deleteJson("/api/admin/offers/{$id}")->assertOk();
        $this->assertNull(Offer::find($id));
        $this->assertDatabaseCount('offer_service', 0);
    }

    public function test_photo_upload_rules_and_cleanup(): void
    {
        Storage::fake('public');
        $api = $this->actingAs($this->admin, 'sanctum');

        $api->postJson('/api/admin/uploads/image', ['folder' => 'services', 'image' => UploadedFile::fake()->create('a.pdf', 10, 'application/pdf')])
            ->assertStatus(422)->assertJsonValidationErrors('image');
        $api->postJson('/api/admin/uploads/image', ['folder' => 'services', 'image' => UploadedFile::fake()->image('tiny.jpg', 50, 50)])
            ->assertStatus(422)->assertJsonValidationErrors('image');
        $api->postJson('/api/admin/uploads/image', ['folder' => 'secrets', 'image' => UploadedFile::fake()->image('a.jpg', 800, 600)])
            ->assertStatus(422)->assertJsonValidationErrors('folder');

        $url = $api->postJson('/api/admin/uploads/image', ['folder' => 'offers', 'image' => UploadedFile::fake()->image('a.jpg', 800, 600)])
            ->assertCreated()->json('url');
        $this->assertStringStartsWith('/storage/offers/', $url);
        Storage::disk('public')->assertExists(substr($url, 9));

        $id = $api->postJson('/api/admin/offers', $this->payload(['image' => $url]))
            ->assertCreated()->assertJsonPath('offer.image', $url)->json('offer.id');

        $api->putJson("/api/admin/offers/{$id}", $this->payload(['image' => null]))->assertOk();
        Storage::disk('public')->assertMissing(substr($url, 9));

        $api->postJson('/api/admin/offers', $this->payload(['name' => 'Bad link', 'image' => 'javascript:alert(1)']))
            ->assertStatus(422)->assertJsonValidationErrors('image');
    }

    public function test_service_photo_replaced_file_is_removed(): void
    {
        Storage::fake('public');
        $api = $this->actingAs($this->admin, 'sanctum');
        $url = $api->postJson('/api/admin/uploads/image', ['folder' => 'services', 'image' => UploadedFile::fake()->image('s.png', 600, 400)])->json('url');

        $body = ['name' => 'Swedish', 'category' => 'Massage', 'price' => 800, 'duration' => 60, 'description' => 'Relaxing.'];
        $api->putJson("/api/admin/services/{$this->massage->id}", $body + ['image' => $url])
            ->assertOk()->assertJsonPath('service.image', $url);

        $api->putJson("/api/admin/services/{$this->massage->id}", $body + ['image' => 'https://example.com/x.jpg'])->assertOk();
        Storage::disk('public')->assertMissing(substr($url, 9));
    }

    public function test_non_admin_is_blocked(): void
    {
        $client = User::factory()->create();
        $client->assignRole('client');
        $this->actingAs($client, 'sanctum')->getJson('/api/admin/offers')->assertForbidden();
    }
}
