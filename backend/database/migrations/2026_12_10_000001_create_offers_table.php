<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('offers', function (Blueprint $table) {
            $table->id();
            $table->string('name', 120)->unique();
            $table->string('description', 500);
            $table->unsignedTinyInteger('discount_percent');
            $table->date('valid_from');
            $table->date('valid_to');
            $table->string('status', 20)->default('active');
            $table->timestamps();
        });

        Schema::create('offer_service', function (Blueprint $table) {
            $table->foreignId('offer_id')->constrained('offers')->cascadeOnDelete();
            $table->foreignId('service_id')->constrained('services')->cascadeOnDelete();
            $table->primary(['offer_id', 'service_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('offer_service');
        Schema::dropIfExists('offers');
    }
};
