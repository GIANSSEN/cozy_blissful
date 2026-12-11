<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Inventory core: suppliers, items, purchasing, deliveries, batches and the
 * stock-movement ledger.
 *
 * Stock on hand is never stored as an editable number: it is the sum of
 * inventory_batches.qty_remaining, and every change is written through
 * App\Services\InventoryService together with a stock_movements row.
 *
 * Quantities are decimal(12,3), money decimal(12,2), unit costs decimal(12,4).
 * "Enum" columns are plain strings validated in the application, so the
 * schema stays portable between PostgreSQL and the SQLite test database.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('suppliers', function (Blueprint $table) {
            $table->id();
            $table->string('name', 150);
            $table->string('contact_person', 120)->nullable();
            $table->string('phone', 40)->nullable();
            $table->string('email', 150)->nullable();
            $table->string('address', 300)->nullable();
            $table->unsignedSmallInteger('lead_time_days')->default(3);
            $table->text('notes')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->softDeletes();

            $table->index(['is_active', 'name']);
        });

        Schema::create('inventory_items', function (Blueprint $table) {
            $table->id();
            $table->string('sku', 40)->unique();
            $table->string('name', 150);
            $table->string('category', 20);          // massage | facial | nails | general | retail
            $table->string('type', 10);              // backbar | retail | both
            $table->string('usage_unit', 15);        // ml | g | pcs | application
            $table->string('purchase_unit', 40);     // e.g. "bottle 1L", "box 100"
            $table->decimal('units_per_purchase', 12, 3)->default(1);
            $table->decimal('cost_per_usage_unit', 12, 4)->default(0);
            $table->decimal('selling_price', 12, 2)->nullable();
            $table->decimal('reorder_point', 12, 3)->default(0);
            $table->decimal('par_level', 12, 3)->default(0);
            $table->boolean('track_expiry')->default(false);
            $table->foreignId('default_supplier_id')->nullable()->constrained('suppliers')->nullOnDelete();
            $table->text('image_path')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->softDeletes();

            $table->index(['category', 'is_active']);
            $table->index('name');
        });

        Schema::create('purchase_orders', function (Blueprint $table) {
            $table->id();
            $table->string('po_number', 30)->unique();
            $table->foreignId('supplier_id')->constrained('suppliers')->restrictOnDelete();
            $table->string('status', 20)->default('draft'); // draft | ordered | partially_received | received | cancelled
            $table->date('order_date')->nullable();
            $table->date('expected_date')->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['status', 'created_at']);
        });

        Schema::create('purchase_order_lines', function (Blueprint $table) {
            $table->id();
            $table->foreignId('purchase_order_id')->constrained('purchase_orders')->cascadeOnDelete();
            $table->foreignId('item_id')->constrained('inventory_items')->restrictOnDelete();
            $table->decimal('qty_ordered', 12, 3);            // purchase units
            $table->decimal('unit_cost', 12, 4)->default(0);  // per purchase unit
            $table->decimal('qty_received', 12, 3)->default(0);
            $table->timestamps();

            $table->unique(['purchase_order_id', 'item_id']);
        });

        Schema::create('deliveries', function (Blueprint $table) {
            $table->id();
            $table->string('delivery_no', 30)->unique();
            $table->foreignId('supplier_id')->constrained('suppliers')->restrictOnDelete();
            $table->foreignId('purchase_order_id')->nullable()->constrained('purchase_orders')->nullOnDelete();
            $table->string('delivery_receipt_no', 60);
            $table->timestamp('received_at');
            $table->foreignId('received_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['supplier_id', 'received_at']);
        });

        Schema::create('delivery_lines', function (Blueprint $table) {
            $table->id();
            $table->foreignId('delivery_id')->constrained('deliveries')->cascadeOnDelete();
            $table->foreignId('item_id')->constrained('inventory_items')->restrictOnDelete();
            $table->foreignId('purchase_order_line_id')->nullable()->constrained('purchase_order_lines')->nullOnDelete();
            $table->decimal('qty_received', 12, 3);            // purchase units
            $table->decimal('unit_cost', 12, 4)->default(0);   // per purchase unit
            $table->string('batch_no', 60)->nullable();
            $table->date('expiry_date')->nullable();
            $table->string('over_delivery_reason', 300)->nullable();
            $table->timestamps();
        });

        Schema::create('inventory_batches', function (Blueprint $table) {
            $table->id();
            $table->foreignId('item_id')->constrained('inventory_items')->restrictOnDelete();
            $table->string('batch_no', 60)->nullable();
            $table->date('expiry_date')->nullable();
            $table->decimal('qty_received', 12, 3);   // usage units
            $table->decimal('qty_remaining', 12, 3);  // usage units, never below zero
            $table->decimal('unit_cost', 12, 4)->default(0); // per usage unit
            $table->timestamp('received_at');
            $table->foreignId('delivery_line_id')->nullable()->constrained('delivery_lines')->nullOnDelete();
            $table->string('status', 15)->default('active'); // active | depleted | expired | written_off
            $table->timestamps();

            $table->index(['item_id', 'status', 'expiry_date']);
        });

        Schema::create('stock_movements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('item_id')->constrained('inventory_items')->restrictOnDelete();
            $table->foreignId('batch_id')->nullable()->constrained('inventory_batches')->restrictOnDelete();
            // delivery | service_usage | pos_sale | adjustment_in | adjustment_out | waste | expired | return_to_supplier | reversal
            $table->string('type', 20);
            $table->decimal('quantity', 12, 3);            // signed: + in, − out (usage units)
            $table->decimal('unit_cost', 12, 4)->default(0);
            $table->decimal('total_cost', 12, 2)->default(0); // signed like quantity
            $table->nullableMorphs('reference');
            $table->string('reason', 300)->nullable();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['item_id', 'created_at']);
            $table->index(['type', 'created_at']);
            $table->index('created_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_movements');
        Schema::dropIfExists('inventory_batches');
        Schema::dropIfExists('delivery_lines');
        Schema::dropIfExists('deliveries');
        Schema::dropIfExists('purchase_order_lines');
        Schema::dropIfExists('purchase_orders');
        Schema::dropIfExists('inventory_items');
        Schema::dropIfExists('suppliers');
    }
};
