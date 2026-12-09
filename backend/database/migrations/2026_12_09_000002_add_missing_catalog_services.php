<?php

use App\Support\ServiceCatalog;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Make every priced landing-page service bookable.
 *
 * The landing-page cart hands services to the booking form by NAME, so a
 * service missing from `services` was silently dropped at checkout.
 *
 *  - Inserts catalogue services that do not exist yet (name match, case-insensitive).
 *  - Never overwrites existing rows (admins may have edited prices); only an
 *    empty `image` is filled in.
 *  - Records the ids it inserted so down() removes only those rows.
 */
return new class extends Migration
{
    private const TRACKING_TABLE = 'service_catalog_inserts';

    public function up(): void
    {
        if (! Schema::hasTable(self::TRACKING_TABLE)) {
            Schema::create(self::TRACKING_TABLE, function (Blueprint $table) {
                $table->unsignedBigInteger('service_id')->primary();
                $table->timestamp('created_at')->nullable();
            });
        }

        DB::transaction(function () {
            $now = now();

            foreach (ServiceCatalog::services() as $svc) {
                $existing = DB::table('services')
                    ->whereRaw('LOWER(TRIM(name)) = ?', [mb_strtolower(trim($svc['name']))])
                    ->orderBy('id')
                    ->first();

                if ($existing) {
                    if (trim((string) $existing->image) === '') {
                        DB::table('services')->where('id', $existing->id)->update([
                            'image'      => $svc['image'],
                            'updated_at' => $now,
                        ]);
                    }
                    continue;
                }

                $id = DB::table('services')->insertGetId($svc + [
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);

                DB::table(self::TRACKING_TABLE)->insert([
                    'service_id' => $id,
                    'created_at' => $now,
                ]);
            }
        });

        Cache::forget('all_services');
    }

    public function down(): void
    {
        if (! Schema::hasTable(self::TRACKING_TABLE)) {
            return;
        }

        DB::transaction(function () {
            $ids = DB::table(self::TRACKING_TABLE)->pluck('service_id');

            foreach ($ids as $id) {
                $inUse = DB::table('appointments')->where('service_id', $id)->exists();

                if ($inUse) {
                    // Keep booking history and receipts intact.
                    DB::table('services')->where('id', $id)->update([
                        'status'     => 'inactive',
                        'updated_at' => now(),
                    ]);
                } else {
                    DB::table('services')->where('id', $id)->delete();
                }
            }
        });

        Schema::dropIfExists(self::TRACKING_TABLE);
        Cache::forget('all_services');
    }
};
