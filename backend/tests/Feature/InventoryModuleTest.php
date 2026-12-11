<?php

namespace Tests\Feature;

use App\Models\Appointment;
use App\Models\InventoryBatch;
use App\Models\InventoryItem;
use App\Models\Notification;
use App\Models\PurchaseOrder;
use App\Models\Service;
use App\Models\ServiceItemUsage;
use App\Models\StockMovement;
use App\Models\User;
use Database\Seeders\InventorySeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\InventoryFixtures;
use Tests\TestCase;

class InventoryModuleTest extends TestCase
{
    use InventoryFixtures, RefreshDatabase;

    private User $admin;
    private User $staff;
    private User $therapist;
    private User $client;
    private Service $swedish;
    private InventoryItem $oil;
    private InventoryItem $towel;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        Cache::flush();
        config(['inventory.enabled' => true]);
        $this->seedRolesAndInventoryPermissions();

        $this->admin = $this->userWithRole('admin');
        $this->staff = $this->userWithRole('staff');
        $this->therapist = $this->userWithRole('therapist');
        $this->client = $this->userWithRole('client');

        // The catalogue migration already seeds the services.
        $this->swedish = Service::firstOrCreate(['name' => 'Swedish Massage'], ['category' => 'Massage Therapy', 'price' => 749, 'duration' => 60, 'status' => 'active']);
        $this->swedish->update(['price' => 749]);
        $this->oil = $this->item(['sku' => 'MAS-OIL', 'name' => 'Massage oil', 'units_per_purchase' => 1000, 'reorder_point' => 100, 'par_level' => 2000, 'track_expiry' => true]);
        $this->towel = $this->item(['sku' => 'GEN-TOWEL', 'name' => 'Towel', 'usage_unit' => 'pcs', 'purchase_unit' => 'set 1', 'units_per_purchase' => 1, 'reorder_point' => 1, 'par_level' => 10]);
        ServiceItemUsage::create(['service_id' => $this->swedish->id, 'item_id' => $this->oil->id, 'quantity_per_service' => 30]);
        ServiceItemUsage::create(['service_id' => $this->swedish->id, 'item_id' => $this->towel->id, 'quantity_per_service' => 2]);
    }

    private function finishedBooking(?Service $service = null): Appointment
    {
        return Appointment::create([
            'client_id' => $this->client->id, 'therapist_id' => $this->therapist->id, 'service_id' => ($service ?? $this->swedish)->id,
            'datetime' => now()->subHour(), 'status' => 'Completed by Therapist', 'payment_status' => 'unpaid', 'payment_method' => 'cash',
        ]);
    }

    private function adminSettle(Appointment $a)
    {
        Sanctum::actingAs($this->admin);

        return $this->postJson("/api/admin/appointments/{$a->id}/settle-payment", ['payment_method' => 'cash', 'amount_paid' => 5000]);
    }

    private function staffSettle(Appointment $a)
    {
        Sanctum::actingAs($this->staff);

        return $this->postJson("/api/staff/appointments/{$a->id}/settle-payment", ['payment_method' => 'cash', 'amount_received' => 1000]);
    }

    private function stock(): void
    {
        $this->receive($this->oil, 1, 450, now()->addMonths(3)->toDateString(), null, 'OIL-A');
        $this->receive($this->towel, 10, 50);
    }

    /* ─────────────── Phase 3: automatic deduction ─────────────── */

    public function test_admin_settle_deducts_the_recipe_once(): void
    {
        $this->stock();
        $a = $this->finishedBooking();

        $this->adminSettle($a)->assertOk();
        $this->adminSettle($a)->assertOk(); // second settle is a no-op

        $this->assertSame(970.0, $this->onHand($this->oil));
        $this->assertSame(8.0, $this->onHand($this->towel));
        $this->assertNotNull($a->fresh()->inventory_deducted_at);
        $this->assertSame(2, StockMovement::where('type', 'service_usage')->count());
    }

    public function test_staff_settle_deducts_the_recipe(): void
    {
        $this->stock();
        $a = $this->finishedBooking();

        $this->staffSettle($a)->assertOk();

        $this->assertSame('Completed', $a->fresh()->status);
        $this->assertSame(970.0, $this->onHand($this->oil));
        $this->assertSame($this->staff->id, StockMovement::where('type', 'service_usage')->first()->user_id);
    }

    public function test_saving_completed_again_does_not_deduct_twice(): void
    {
        $this->stock();
        $a = $this->finishedBooking();
        $a->update(['status' => 'Completed']);
        $a->update(['notes' => 'touch']);
        $a->fresh()->update(['status' => 'Completed']);

        $this->assertSame(970.0, $this->onHand($this->oil));
    }

    public function test_leaving_completed_reverses_and_completing_again_deducts_again(): void
    {
        $this->stock();
        $a = $this->finishedBooking();
        $a->update(['status' => 'Completed']);

        $a->update(['status' => 'Completed by Therapist']);
        $this->assertSame(1000.0, $this->onHand($this->oil));
        $this->assertSame(10.0, $this->onHand($this->towel));
        $this->assertNull($a->fresh()->inventory_deducted_at);

        $a->update(['status' => 'Completed']);
        $this->assertSame(970.0, $this->onHand($this->oil));
    }

    public function test_a_shortfall_completes_the_booking_and_notifies_once(): void
    {
        $this->receive($this->oil, 0.01, 450, now()->addMonth()->toDateString(), null, 'TINY'); // 10 ml
        $a = $this->finishedBooking();

        $this->adminSettle($a)->assertOk();

        $a->refresh();
        $this->assertSame('Completed', $a->status);
        $this->assertTrue($a->inventory_shortfall);
        $this->assertSame(1, Notification::where('type', 'inventory_shortfall')->count());
        $this->assertStringContainsString('Massage oil (short 20 ml)', Notification::where('type', 'inventory_shortfall')->first()->description);
    }

    public function test_a_service_without_recipe_completes_normally(): void
    {
        $plain = Service::create(['name' => 'Recipe-less Test Service', 'category' => 'Massage Therapy', 'price' => 849, 'duration' => 60, 'status' => 'active']);
        $a = $this->finishedBooking($plain);

        $this->adminSettle($a)->assertOk();

        $this->assertSame('Completed', $a->fresh()->status);
        $this->assertSame(0, StockMovement::count());
        $this->assertSame(0, Notification::where('type', 'like', 'inventory%')->count());
    }

    public function test_nothing_is_deducted_when_inventory_is_disabled(): void
    {
        $this->stock();
        config(['inventory.enabled' => false]);
        $a = $this->finishedBooking();

        $this->adminSettle($a)->assertOk();

        $this->assertSame(1000.0, $this->onHand($this->oil));
        $this->assertNull($a->fresh()->inventory_deducted_at);
    }

    /* ─────────────── Phase 4: suppliers, POs, deliveries ─────────────── */

    public function test_purchase_order_partial_then_full_delivery_updates_status(): void
    {
        Sanctum::actingAs($this->admin);
        $supplier = $this->supplier();

        $po = $this->postJson('/api/admin/inventory/purchase-orders', [
            'supplier_id' => $supplier->id, 'place_order' => true,
            'lines' => [['item_id' => $this->towel->id, 'qty_ordered' => 10, 'unit_cost' => 50]],
        ])->assertCreated()->json('purchase_order');
        $this->assertSame('ordered', $po['status']);
        $this->assertMatchesRegularExpression('/^PO-\d{4}-0001$/', $po['po_number']);

        $line = ['item_id' => $this->towel->id, 'purchase_order_line_id' => $po['lines'][0]['id'], 'unit_cost' => 50];
        $this->postJson('/api/admin/inventory/deliveries', ['purchase_order_id' => $po['id'], 'delivery_receipt_no' => 'DR-1', 'lines' => [$line + ['qty_received' => 4]]])
            ->assertCreated();
        $this->assertSame('partially_received', PurchaseOrder::find($po['id'])->status);

        // Cannot cancel once something was received.
        $this->postJson("/api/admin/inventory/purchase-orders/{$po['id']}/cancel")->assertStatus(422);

        // Over-delivery needs a reason.
        $this->postJson('/api/admin/inventory/deliveries', ['purchase_order_id' => $po['id'], 'delivery_receipt_no' => 'DR-2', 'lines' => [$line + ['qty_received' => 7]]])
            ->assertStatus(422)->assertJsonValidationErrors('lines.0.over_delivery_reason');
        $this->assertSame(4.0, $this->onHand($this->towel)); // the failed delivery left no trace

        $this->postJson('/api/admin/inventory/deliveries', ['purchase_order_id' => $po['id'], 'delivery_receipt_no' => 'DR-2', 'lines' => [$line + ['qty_received' => 7, 'over_delivery_reason' => 'Supplier added a free set']]])
            ->assertCreated();
        $this->assertSame('received', PurchaseOrder::find($po['id'])->status);
        $this->assertSame(11.0, $this->onHand($this->towel));
    }

    public function test_delivery_rules(): void
    {
        Sanctum::actingAs($this->admin);
        $supplier = $this->supplier();
        $base = ['supplier_id' => $supplier->id, 'delivery_receipt_no' => 'DR-9'];

        // DR number required.
        $this->postJson('/api/admin/inventory/deliveries', ['supplier_id' => $supplier->id, 'lines' => [['item_id' => $this->towel->id, 'qty_received' => 1, 'unit_cost' => 1]]])
            ->assertStatus(422)->assertJsonValidationErrors('delivery_receipt_no');
        // Expiry-tracked items need batch and expiry.
        $this->postJson('/api/admin/inventory/deliveries', $base + ['lines' => [['item_id' => $this->oil->id, 'qty_received' => 1, 'unit_cost' => 400]]])
            ->assertStatus(422)->assertJsonValidationErrors(['lines.0.batch_no', 'lines.0.expiry_date']);
        // Without a PO, with batch + expiry: fine, and the cost is converted to per-ml.
        $this->postJson('/api/admin/inventory/deliveries', $base + ['lines' => [['item_id' => $this->oil->id, 'qty_received' => 2, 'unit_cost' => 400, 'batch_no' => 'L1', 'expiry_date' => now()->addYear()->toDateString()]]])
            ->assertCreated();
        $this->assertSame(2000.0, $this->onHand($this->oil));
        $this->assertSame(0.4, (float) $this->oil->fresh()->cost_per_usage_unit);
        // The same DR from the same supplier cannot be received twice.
        $this->postJson('/api/admin/inventory/deliveries', $base + ['lines' => [['item_id' => $this->towel->id, 'qty_received' => 1, 'unit_cost' => 1]]])
            ->assertStatus(422)->assertJsonValidationErrors('delivery_receipt_no');
    }

    public function test_draft_po_can_be_cancelled_and_low_stock_po_is_prefilled(): void
    {
        Sanctum::actingAs($this->admin);
        $supplier = $this->supplier();
        $this->oil->update(['default_supplier_id' => $supplier->id]);

        $res = $this->postJson('/api/admin/inventory/purchase-orders/from-low-stock')->assertCreated();
        $created = $res->json('purchase_orders');
        $this->assertCount(1, $created);
        $this->assertSame('draft', $created[0]['status']);
        $this->assertCount(1, $created[0]['lines']);
        $this->assertSame($this->oil->id, $created[0]['lines'][0]['item_id']);
        $this->assertEquals(2, $created[0]['lines'][0]['qty_ordered']); // par 2000 ml − 0 on hand → 2 bottles
        // The towel is low too but has no default supplier, so it is listed back.
        $this->assertSame(['Towel'], $res->json('skipped_items'));

        $this->postJson("/api/admin/inventory/purchase-orders/{$created[0]['id']}/cancel")->assertOk()->assertJsonPath('purchase_order.status', 'cancelled');
    }

    public function test_supplier_in_use_cannot_be_deleted_only_deactivated(): void
    {
        Sanctum::actingAs($this->admin);
        $used = $this->supplier();
        $this->oil->update(['default_supplier_id' => $used->id]);
        $unused = $this->supplier();

        $this->deleteJson("/api/admin/inventory/suppliers/{$used->id}")->assertStatus(422);
        $this->postJson("/api/admin/inventory/suppliers/{$used->id}/toggle-status")->assertOk()->assertJsonPath('supplier.is_active', false);
        $this->deleteJson("/api/admin/inventory/suppliers/{$unused->id}")->assertOk();
        $this->assertSoftDeleted('suppliers', ['id' => $unused->id]);
    }

    public function test_batch_return_to_supplier(): void
    {
        Sanctum::actingAs($this->admin);
        $batch = $this->receive($this->towel, 5, 50);

        $this->postJson("/api/admin/inventory/batches/{$batch->id}/return", ['quantity' => 2])->assertStatus(422)->assertJsonValidationErrors('reason');
        $this->postJson("/api/admin/inventory/batches/{$batch->id}/return", ['quantity' => 2, 'reason' => 'Torn'])->assertOk();
        $this->assertSame(3.0, $this->onHand($this->towel));
    }

    /* ─────────────── Phase 5: adjustments, waste, counts ─────────────── */

    public function test_adjustments_and_write_offs_need_manage_inventory(): void
    {
        $batch = $this->receive($this->towel, 5, 50);

        Sanctum::actingAs($this->staff);
        $this->postJson("/api/staff/inventory/items/{$this->towel->id}/adjust", ['direction' => 'out', 'quantity' => 1, 'reason' => 'Torn'])->assertForbidden();
        $this->postJson("/api/staff/inventory/batches/{$batch->id}/write-off", ['type' => 'waste', 'quantity' => 1, 'reason' => 'Torn'])->assertForbidden();

        Sanctum::actingAs($this->admin);
        $this->postJson("/api/admin/inventory/items/{$this->towel->id}/adjust", ['direction' => 'out', 'quantity' => 1])->assertStatus(422)->assertJsonValidationErrors('reason');
        $this->postJson("/api/admin/inventory/items/{$this->towel->id}/adjust", ['direction' => 'out', 'quantity' => 9, 'reason' => 'Too many'])->assertStatus(422);
        $this->postJson("/api/admin/inventory/items/{$this->towel->id}/adjust", ['direction' => 'in', 'quantity' => 2, 'reason' => 'Found in storage'])->assertOk();
        $this->postJson("/api/admin/inventory/batches/{$batch->id}/write-off", ['type' => 'waste', 'quantity' => 1, 'reason' => 'Stained'])->assertOk();
        $this->assertSame(6.0, $this->onHand($this->towel));
    }

    public function test_stock_count_flow_posts_variances_and_locks(): void
    {
        $this->receive($this->towel, 10, 50);

        Sanctum::actingAs($this->staff);
        $count = $this->postJson('/api/staff/inventory/stock-counts', ['scope' => 'massage'])->assertCreated()->json('stock_count');
        $this->assertSame('draft', $count['status']);
        $line = collect($count['lines'])->firstWhere('item_id', $this->towel->id);
        $this->assertEquals(10, $line['system_qty']);

        // A second open count is refused.
        $this->postJson('/api/staff/inventory/stock-counts', ['scope' => 'all'])->assertStatus(422);

        $saved = $this->putJson("/api/staff/inventory/stock-counts/{$count['id']}/lines", ['lines' => [['id' => $line['id'], 'counted_qty' => 7, 'reason' => 'Three torn']]])
            ->assertOk()->json('stock_count.lines');
        $this->assertEquals(-3, collect($saved)->firstWhere('id', $line['id'])['variance']);
        $this->postJson("/api/staff/inventory/stock-counts/{$count['id']}/submit")->assertOk();
        $this->postJson("/api/staff/inventory/stock-counts/{$count['id']}/approve")->assertForbidden();
        $this->putJson("/api/staff/inventory/stock-counts/{$count['id']}/lines", ['lines' => [['id' => $line['id'], 'counted_qty' => 8]]])->assertStatus(422);

        Sanctum::actingAs($this->admin);
        $this->postJson("/api/admin/inventory/stock-counts/{$count['id']}/approve")->assertOk()->assertJsonPath('stock_count.status', 'approved');
        $this->assertSame(7.0, $this->onHand($this->towel));
        $adj = StockMovement::where('type', 'adjustment_out')->sole();
        $this->assertStringStartsWith('Stock count CNT-', $adj->reason);

        $this->putJson("/api/admin/inventory/stock-counts/{$count['id']}/lines", ['lines' => [['id' => $line['id'], 'counted_qty' => 1]]])->assertStatus(422);
        $this->postJson("/api/admin/inventory/stock-counts/{$count['id']}/approve")->assertStatus(422);
    }

    /* ─────────────── Phase 6: alerts + badge ─────────────── */

    public function test_daily_check_notifies_once_per_day_and_flags_expired(): void
    {
        $this->receive($this->towel, 10, 50);
        $old = $this->receive($this->oil, 1, 400, now()->subDays(2)->toDateString(), null, 'OLD');
        $this->receive($this->oil, 1, 400, now()->addDays(10)->toDateString(), null, 'SOON');

        $this->artisan('inventory:check')->assertSuccessful();
        $this->artisan('inventory:check')->assertSuccessful();

        $this->assertSame('expired', $old->fresh()->status);
        $this->assertSame(1, Notification::where('type', 'inventory_expired')->count());
        $this->assertSame(1, Notification::where('type', 'inventory_expiring')->count());
        $this->assertSame(0, Notification::where('type', 'inventory_low')->count()); // nothing is low

        // Push the towels below the reorder point.
        app(\App\Services\InventoryService::class)->adjust($this->towel, -10, 'Laundry lost', null);
        $this->artisan('inventory:check')->assertSuccessful();
        $this->artisan('inventory:check')->assertSuccessful();
        $this->assertSame(1, Notification::where('type', 'inventory_low')->count());
    }

    public function test_nav_counts_report_low_stock(): void
    {
        $this->receive($this->oil, 1, 400, now()->addYear()->toDateString(), null, 'X'); // 1000 ml, well above 100
        Sanctum::actingAs($this->admin);

        // Towel has 0 on hand → low (and out).
        $this->getJson('/api/admin/nav-counts')->assertOk()->assertJsonPath('lowStock', 1);
    }

    /* ─────────────── Phase 7: access + flag ─────────────── */

    public function test_role_access_matrix(): void
    {
        $item = $this->towel->id;

        Sanctum::actingAs($this->staff);
        $this->getJson('/api/staff/inventory/items')->assertOk();
        $this->getJson("/api/staff/inventory/items/{$item}")->assertOk();
        $this->getJson('/api/staff/inventory/suppliers')->assertOk();
        $this->postJson('/api/staff/inventory/suppliers', ['name' => 'X', 'lead_time_days' => 1])->assertForbidden();
        $this->postJson('/api/staff/inventory/items', [])->assertForbidden();
        $this->getJson('/api/staff/inventory/reports/valuation')->assertForbidden();
        $this->putJson("/api/staff/inventory/services/{$this->swedish->id}/recipe", ['lines' => []])->assertForbidden();
        $this->getJson('/api/admin/inventory/items')->assertForbidden(); // wrong portal

        // Receiving is allowed for staff.
        $supplier = $this->supplier();
        $this->postJson('/api/staff/inventory/deliveries', ['supplier_id' => $supplier->id, 'delivery_receipt_no' => 'S-1', 'lines' => [['item_id' => $item, 'qty_received' => 2, 'unit_cost' => 50]]])
            ->assertCreated();

        // A staff member whose custom permissions drop inventory loses it.
        $this->staff->update(['custom_permissions' => ['bookings']]);
        $this->getJson('/api/staff/inventory/items')->assertForbidden();

        foreach ([$this->therapist, $this->client] as $user) {
            Sanctum::actingAs($user);
            $this->getJson('/api/admin/inventory/items')->assertForbidden();
            $this->getJson('/api/staff/inventory/items')->assertForbidden();
        }

        Sanctum::actingAs($this->admin);
        $this->getJson('/api/admin/inventory/items')->assertOk();
        $this->getJson('/api/admin/inventory/summary')->assertOk()->assertJsonPath('total_items', 2);
    }

    public function test_guest_is_unauthorised_and_flag_off_hides_every_route(): void
    {
        $this->getJson('/api/admin/inventory/items')->assertUnauthorized();

        config(['inventory.enabled' => false]);
        Sanctum::actingAs($this->admin);
        $this->getJson('/api/admin/inventory/items')->assertNotFound();
        $this->getJson('/api/admin/inventory/reports/valuation')->assertNotFound();
        $this->getJson('/api/admin/nav-counts')->assertJsonPath('lowStock', 0);
    }

    public function test_movements_have_no_update_or_delete_route(): void
    {
        Sanctum::actingAs($this->admin);
        $batch = $this->receive($this->towel, 1, 50);
        $id = StockMovement::where('batch_id', $batch->id)->value('id');

        $this->putJson("/api/admin/inventory/movements/{$id}", ['quantity' => 5])->assertNotFound();
        $this->deleteJson("/api/admin/inventory/movements/{$id}")->assertNotFound();
    }

    /* ─────────────── Items, recipes, reports ─────────────── */

    public function test_item_crud_and_filters(): void
    {
        Sanctum::actingAs($this->admin);
        $payload = [
            'sku' => 'fac-cln', 'name' => 'Facial cleanser', 'category' => 'facial', 'type' => 'backbar', 'usage_unit' => 'ml',
            'purchase_unit' => 'bottle 500ml', 'units_per_purchase' => 500, 'reorder_point' => 100, 'par_level' => 50,
        ];
        $this->postJson('/api/admin/inventory/items', $payload)->assertStatus(422)->assertJsonValidationErrors('par_level');
        $this->postJson('/api/admin/inventory/items', ['type' => 'retail', 'selling_price' => null] + $payload)->assertStatus(422)->assertJsonValidationErrors('selling_price');

        $item = $this->postJson('/api/admin/inventory/items', ['par_level' => 1000] + $payload)->assertCreated()->json('item');
        $this->assertSame('FAC-CLN', $item['sku']);
        $this->assertSame('out', $item['status']);

        $this->getJson('/api/admin/inventory/items?status=out&category=facial')->assertOk()->assertJsonPath('meta.total', 1);
        $this->getJson('/api/admin/inventory/items?search=clean')->assertOk()->assertJsonPath('data.0.sku', 'FAC-CLN');

        $this->receive(InventoryItem::find($item['id']), 1, 250);
        $this->putJson("/api/admin/inventory/items/{$item['id']}", ['usage_unit' => 'g', 'par_level' => 1000] + $payload)->assertStatus(422);
        $this->getJson("/api/admin/inventory/items/{$item['id']}")->assertOk()
            ->assertJsonPath('item.on_hand', 500)->assertJsonPath('item.on_hand_purchase', 1)->assertJsonCount(1, 'batches');
        $this->getJson("/api/admin/inventory/items/{$item['id']}/movements")->assertOk()->assertJsonPath('data.0.type', 'delivery');
    }

    public function test_recipe_editor_shows_cost_and_margin(): void
    {
        $this->stock(); // oil 0.45/ml, towel 50/pc
        Sanctum::actingAs($this->admin);

        $res = $this->getJson("/api/admin/inventory/services/{$this->swedish->id}/recipe")->assertOk();
        $this->assertEquals(113.5, $res->json('product_cost')); // 30×0.45 + 2×50
        $this->assertEquals(635.5, $res->json('margin'));

        $this->putJson("/api/admin/inventory/services/{$this->swedish->id}/recipe", ['lines' => [
            ['item_id' => $this->oil->id, 'quantity_per_service' => 40],
            ['item_id' => $this->oil->id, 'quantity_per_service' => 5],
        ]])->assertStatus(422);

        $this->putJson("/api/admin/inventory/services/{$this->swedish->id}/recipe", ['lines' => [['item_id' => $this->oil->id, 'quantity_per_service' => 40]]])
            ->assertOk()->assertJsonCount(1, 'lines')->assertJsonPath('product_cost', 18);
        $swedish = collect($this->getJson('/api/admin/inventory/recipes')->assertOk()->json('services'))->firstWhere('id', $this->swedish->id);
        $this->assertSame(1, $swedish['lines_count']);
        $this->assertEquals(18, $swedish['product_cost']);
    }

    public function test_every_report_answers_json_and_csv(): void
    {
        $this->stock();
        $a = $this->finishedBooking();
        $this->adminSettle($a)->assertOk();

        foreach (['valuation', 'ledger', 'usage-variance', 'service-cost', 'low-stock', 'expiring', 'waste', 'supplier-deliveries'] as $report) {
            $this->getJson("/api/admin/inventory/reports/{$report}")->assertOk()->assertJsonStructure(['columns', 'rows', 'summary', 'meta']);
            $csv = $this->get("/api/admin/inventory/reports/{$report}?format=csv");
            $csv->assertOk();
            $this->assertStringContainsString('text/csv', $csv->headers->get('Content-Type'));
        }

        $cost = $this->getJson('/api/admin/inventory/reports/service-cost')->json('rows.0');
        $this->assertSame('Swedish Massage', $cost['service']);
        $this->assertEquals(113.5, $cost['product_cost']);
        $this->assertSame(0.0, (float) $this->getJson('/api/admin/inventory/reports/usage-variance')->json('summary.variance_cost'));
    }

    /* ─────────────── Phase 10: the full scenario ─────────────── */

    public function test_full_scenario_from_the_spec(): void
    {
        $this->seed(InventorySeeder::class);
        $service = Service::where('name', 'Swedish Massage')->first();
        $oil = InventoryItem::where('sku', 'MAS-OIL')->first(); // seeder kept the existing item
        $this->assertSame($this->oil->id, $oil->id);
        Sanctum::actingAs($this->admin);

        // 1) One delivery, two batches with different expiry dates.
        $supplier = $this->supplier();
        $this->postJson('/api/admin/inventory/deliveries', ['supplier_id' => $supplier->id, 'delivery_receipt_no' => 'DR-100', 'lines' => [
            ['item_id' => $oil->id, 'qty_received' => 1, 'unit_cost' => 400, 'batch_no' => 'LATE', 'expiry_date' => now()->addMonths(6)->toDateString()],
            ['item_id' => $oil->id, 'qty_received' => 1, 'unit_cost' => 500, 'batch_no' => 'SOON', 'expiry_date' => now()->addMonth()->toDateString()],
            ['item_id' => $this->towel->id, 'qty_received' => 20, 'unit_cost' => 50],
        ]])->assertCreated();
        $this->assertSame(2000.0, $this->onHand($oil));

        // 2) Staff settles a Swedish Massage → FEFO takes from SOON.
        $a = $this->finishedBooking($service);
        $this->staffSettle($a)->assertOk();
        $this->assertSame(970.0, (float) InventoryBatch::where('batch_no', 'SOON')->value('qty_remaining'));
        $this->assertSame(1000.0, (float) InventoryBatch::where('batch_no', 'LATE')->value('qty_remaining'));

        // 3) Completing again → no double deduction.
        $this->adminSettle($a)->assertOk();
        $this->assertSame(1970.0, $this->onHand($oil));

        // 4) Status leaves Completed → stock restored (no UI path exists; done on the model).
        $a->refresh()->update(['status' => 'Completed by Therapist']);
        $this->assertSame(2000.0, $this->onHand($oil));

        // 5) Below reorder point → one notification.
        app(\App\Services\InventoryService::class)->adjust($oil, -1950, 'Test drain', $this->admin);
        $this->artisan('inventory:check');
        $this->artisan('inventory:check');
        $this->assertSame(1, Notification::where('type', 'inventory_low')->count());

        // 6) Count with a variance → approved adjustment.
        $count = $this->postJson('/api/admin/inventory/stock-counts', ['scope' => 'massage'])->assertCreated()->json('stock_count');
        $line = collect($count['lines'])->firstWhere('item_id', $oil->id);
        $this->putJson("/api/admin/inventory/stock-counts/{$count['id']}/lines", ['lines' => [['id' => $line['id'], 'counted_qty' => 45]]])->assertOk();
        $this->postJson("/api/admin/inventory/stock-counts/{$count['id']}/submit")->assertOk();
        $this->postJson("/api/admin/inventory/stock-counts/{$count['id']}/approve")->assertOk();
        $this->assertSame(45.0, $this->onHand($oil));

        // 8) Flag off → no routes.
        config(['inventory.enabled' => false]);
        $this->getJson('/api/admin/inventory/items')->assertNotFound();
    }
}
