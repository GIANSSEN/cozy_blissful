<?php

namespace Tests\Concerns;

use App\Models\Delivery;
use App\Models\DeliveryLine;
use App\Models\InventoryBatch;
use App\Models\InventoryItem;
use App\Models\Supplier;
use App\Models\User;
use App\Services\InventoryService;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** Builders shared by the inventory tests. */
trait InventoryFixtures
{
    private int $fixtureSeq = 0;

    protected function seedRolesAndInventoryPermissions(): void
    {
        foreach (['admin', 'staff', 'therapist', 'client'] as $role) {
            Role::firstOrCreate(['name' => $role, 'guard_name' => 'web']);
        }
        foreach (config('inventory.permissions') as $name) {
            Permission::firstOrCreate(['name' => $name, 'guard_name' => 'web']);
        }
        Role::findByName('admin', 'web')->givePermissionTo(config('inventory.permissions'));
        Role::findByName('staff', 'web')->givePermissionTo(config('inventory.staff_defaults'));
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    protected function userWithRole(string $role): User
    {
        $user = User::factory()->create();
        $user->assignRole($role);

        return $user;
    }

    protected function supplier(array $attrs = []): Supplier
    {
        return Supplier::create(array_merge(['name' => 'Supplier ' . (++$this->fixtureSeq), 'is_active' => true], $attrs));
    }

    protected function item(array $attrs = []): InventoryItem
    {
        $n = ++$this->fixtureSeq;

        return InventoryItem::create(array_merge([
            'sku'                => 'SKU-' . $n,
            'name'               => 'Massage oil ' . $n,
            'category'           => 'massage',
            'type'               => 'backbar',
            'usage_unit'         => 'ml',
            'purchase_unit'      => 'bottle 1L',
            'units_per_purchase' => 1000,
            'reorder_point'      => 500,
            'par_level'          => 3000,
            'track_expiry'       => false,
            'is_active'          => true,
        ], $attrs));
    }

    /** Receives $purchaseQty purchase units through a real delivery line. */
    protected function receive(InventoryItem $item, float $purchaseQty, float $costPerPurchase = 500, ?string $expiry = null, ?string $receivedAt = null, ?string $batchNo = null): InventoryBatch
    {
        $supplier = $item->default_supplier_id ? Supplier::find($item->default_supplier_id) : $this->supplier();
        $delivery = Delivery::create([
            'delivery_no'         => 'DLV-T-' . (++$this->fixtureSeq),
            'supplier_id'         => $supplier->id,
            'delivery_receipt_no' => 'DR-' . $this->fixtureSeq,
            'received_at'         => $receivedAt ?? now(),
        ]);
        $line = DeliveryLine::create([
            'delivery_id'  => $delivery->id,
            'item_id'      => $item->id,
            'qty_received' => $purchaseQty,
            'unit_cost'    => $costPerPurchase,
            'batch_no'     => $batchNo,
            'expiry_date'  => $expiry,
        ]);

        return app(InventoryService::class)->receive($line);
    }

    protected function onHand(InventoryItem $item): float
    {
        return app(InventoryService::class)->onHand($item);
    }
}
