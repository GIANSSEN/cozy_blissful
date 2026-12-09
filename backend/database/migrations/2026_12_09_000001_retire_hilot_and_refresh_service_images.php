<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Catalogue clean-up:
 *  1. Retire the "Hilot Massage" service. It is deleted when no appointment
 *     references it; otherwise it is only deactivated so booking history,
 *     receipts and reports keep their service name.
 *  2. Replace broken / mismatched service photos with images that were
 *     checked against each service name (free Unsplash License).
 *  3. Re-label the one seeded therapist specialty that advertised Hilot.
 */
return new class extends Migration
{
    private const IMAGES = [
        'Swedish Massage'     => '1639162906614-0603b0ae95fd',
        'Deep Tissue Massage' => '1741522509438-a120c0bb5e88',
        'Traditional Massage' => '1745327883508-b6cd32e5dde5',
        'Thai Massage'        => '1775133262667-316bd4d9e5b5',
        'Post Natal Massage'  => '1519824145371-296894a0daa9',
        'Hard Massage'        => '1591343395082-e120087004b4',
        'Manicure'            => '1690749138086-7422f71dc159',
        'Pedicure'            => '1664643411326-6c589531be3c',
    ];

    private const OLD_SPECIALTY = 'Swedish & Hilot Massage';
    private const NEW_SPECIALTY = 'Swedish & Traditional Massage';

    public static function imageUrl(string $photoId): string
    {
        return "https://images.unsplash.com/photo-{$photoId}?auto=format&fit=crop&crop=entropy&w=800&h=600&q=75";
    }

    public function up(): void
    {
        DB::transaction(function () {
            $hilotIds = DB::table('services')->where('name', 'Hilot Massage')->pluck('id');

            foreach ($hilotIds as $id) {
                $inUse = DB::table('appointments')->where('service_id', $id)->exists();

                if ($inUse) {
                    DB::table('services')->where('id', $id)->update([
                        'status'     => 'inactive',
                        'updated_at' => now(),
                    ]);
                } else {
                    DB::table('services')->where('id', $id)->delete();
                }
            }

            foreach (self::IMAGES as $name => $photoId) {
                DB::table('services')->where('name', $name)->update([
                    'image'      => self::imageUrl($photoId),
                    'updated_at' => now(),
                ]);
            }

            DB::table('users')->where('specialty', self::OLD_SPECIALTY)->update([
                'specialty'  => self::NEW_SPECIALTY,
                'updated_at' => now(),
            ]);
        });

        Cache::forget('all_services');
    }

    public function down(): void
    {
        // Restore the service only if it was fully removed (not just deactivated).
        DB::transaction(function () {
            DB::table('users')->where('specialty', self::NEW_SPECIALTY)->update([
                'specialty'  => self::OLD_SPECIALTY,
                'updated_at' => now(),
            ]);

            $existing = DB::table('services')->where('name', 'Hilot Massage')->first();

            if ($existing) {
                DB::table('services')->where('id', $existing->id)->update([
                    'status'     => 'active',
                    'updated_at' => now(),
                ]);
                return;
            }

            DB::table('services')->insert([
                'name'        => 'Hilot Massage',
                'category'    => 'Massage Therapy',
                'price'       => 749.00,
                'duration'    => 60,
                'image'       => self::imageUrl('1544161515-4ab6ce6db874'),
                'description' => 'Traditional Filipino healing massage using coconut oil.',
                'status'      => 'active',
                'created_at'  => now(),
                'updated_at'  => now(),
            ]);
        });

        Cache::forget('all_services');
    }
};
