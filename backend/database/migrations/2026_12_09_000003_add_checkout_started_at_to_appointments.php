<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Records when a client opened a PayMongo checkout, so an unfinished checkout
 * can be released after 30 minutes — measured from the checkout, not from when
 * the booking was made.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasColumn('appointments', 'checkout_started_at')) {
            return;
        }

        Schema::table('appointments', function (Blueprint $table) {
            $table->timestamp('checkout_started_at')->nullable()->after('paymongo_session_id');
        });
    }

    public function down(): void
    {
        if (! Schema::hasColumn('appointments', 'checkout_started_at')) {
            return;
        }

        Schema::table('appointments', function (Blueprint $table) {
            $table->dropColumn('checkout_started_at');
        });
    }
};
