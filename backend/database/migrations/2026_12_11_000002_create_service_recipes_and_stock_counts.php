<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Service recipes (back-bar products one booking of a service uses), stock
 * counts, and the two appointment columns that make the automatic deduction
 * idempotent.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('service_item_usages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('service_id')->constrained('services')->cascadeOnDelete();
            $table->foreignId('item_id')->constrained('inventory_items')->restrictOnDelete();
            $table->decimal('quantity_per_service', 12, 3); // usage units, per booking
            $table->string('notes', 300)->nullable();
            $table->timestamps();

            $table->unique(['service_id', 'item_id']);
        });

        Schema::create('stock_counts', function (Blueprint $table) {
            $table->id();
            $table->string('count_no', 30)->unique();
            $table->string('status', 15)->default('draft'); // draft | submitted | approved | cancelled
            $table->string('scope', 20)->default('all');    // all | massage | facial | nails | general | retail
            $table->foreignId('counted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('submitted_at')->nullable();
            $table->timestamp('approved_at')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['status', 'created_at']);
        });

        Schema::create('stock_count_lines', function (Blueprint $table) {
            $table->id();
            $table->foreignId('stock_count_id')->constrained('stock_counts')->cascadeOnDelete();
            $table->foreignId('item_id')->constrained('inventory_items')->restrictOnDelete();
            $table->decimal('system_qty', 12, 3);
            $table->decimal('counted_qty', 12, 3)->nullable();
            $table->decimal('variance', 12, 3)->nullable(); // counted − system
            $table->string('reason', 300)->nullable();
            $table->timestamps();

            $table->unique(['stock_count_id', 'item_id']);
        });

        Schema::table('appointments', function (Blueprint $table) {
            $table->timestamp('inventory_deducted_at')->nullable();
            $table->boolean('inventory_shortfall')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('appointments', function (Blueprint $table) {
            $table->dropColumn(['inventory_deducted_at', 'inventory_shortfall']);
        });
        Schema::dropIfExists('stock_count_lines');
        Schema::dropIfExists('stock_counts');
        Schema::dropIfExists('service_item_usages');
    }
};
