<?php

use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/**
 * Creates the inventory permissions and gives them to the existing roles:
 * admin gets all of them, staff gets view-inventory and receive-deliveries.
 * Existing permissions of a role are kept (givePermissionTo, not sync).
 */
return new class extends Migration
{
    public function up(): void
    {
        $names = config('inventory.permissions');
        foreach ($names as $name) {
            Permission::firstOrCreate(['name' => $name, 'guard_name' => 'web']);
        }

        Role::where('name', 'admin')->where('guard_name', 'web')->first()?->givePermissionTo($names);
        Role::where('name', 'staff')->where('guard_name', 'web')->first()?->givePermissionTo(config('inventory.staff_defaults'));

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        Permission::whereIn('name', config('inventory.permissions'))->where('guard_name', 'web')->delete();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
