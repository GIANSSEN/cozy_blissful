<?php

namespace Database\Seeders;

use App\Models\InventoryItem;
use App\Models\Service;
use App\Models\ServiceItemUsage;
use App\Models\Supplier;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

/**
 * Starter inventory catalogue and service recipes.
 *
 * PLACEHOLDER — CONFIRM WITH OWNER: every supplier, item, reorder level and
 * recipe quantity below is an estimate to start from, not real salon data.
 * No stock is created: on-hand starts at 0 until the first delivery is
 * received (so costs show ₱0 until then).
 *
 * Not part of DatabaseSeeder. Run on purpose, never in production:
 *   php artisan db:seed --class=InventorySeeder
 * Re-running is safe: existing items (by SKU), suppliers (by name) and
 * recipe lines are left as they are.
 */
class InventorySeeder extends Seeder
{
    public function run(): void
    {
        if (app()->environment('production')) {
            $this->command?->error('InventorySeeder holds placeholder data and does not run in production.');

            return;
        }

        DB::transaction(function () {
            $spa = Supplier::firstOrCreate(['name' => 'Spa Supplies (placeholder — confirm with owner)'], [
                'lead_time_days' => 3, 'is_active' => true,
                'notes' => 'Placeholder supplier created by InventorySeeder. Replace with the real supplier details.',
            ]);
            $nails = Supplier::firstOrCreate(['name' => 'Nail & Beauty Supplies (placeholder — confirm with owner)'], [
                'lead_time_days' => 5, 'is_active' => true,
                'notes' => 'Placeholder supplier created by InventorySeeder. Replace with the real supplier details.',
            ]);

            // sku => [name, category, usage unit, purchase unit, units per purchase, reorder point, par level, track expiry, supplier]
            $items = [
                'MAS-OIL'   => ['Massage oil, unscented', 'massage', 'ml', 'bottle 1L', 1000, 1500, 5000, true, $spa],
                'MAS-ESS'   => ['Aromatherapy essential oil blend', 'massage', 'ml', 'bottle 100ml', 100, 40, 300, true, $spa],
                'MAS-LOT'   => ['Massage lotion', 'massage', 'ml', 'bottle 1L', 1000, 800, 3000, true, $spa],
                'MAS-SCRUB' => ['Body scrub', 'massage', 'g', 'tub 1kg', 1000, 1000, 3000, true, $spa],
                'GEN-SHEET' => ['Disposable bed sheet', 'general', 'pcs', 'pack 50', 50, 40, 150, false, $spa],
                'GEN-TOWEL' => ['Towel set (linen use)', 'general', 'pcs', 'set 1', 1, 30, 120, false, $spa],
                'GEN-ALC'   => ['Alcohol 70%', 'general', 'ml', 'bottle 1L', 1000, 1000, 4000, true, $spa],
                'FAC-CLN'   => ['Facial cleanser', 'facial', 'ml', 'bottle 500ml', 500, 150, 1000, true, $spa],
                'FAC-TON'   => ['Toner', 'facial', 'ml', 'bottle 500ml', 500, 150, 1000, true, $spa],
                'FAC-MASK'  => ['Clay mask', 'facial', 'g', 'jar 500g', 500, 150, 1000, true, $spa],
                'FAC-VITC'  => ['Vitamin C serum', 'facial', 'ml', 'bottle 30ml', 30, 20, 120, true, $spa],
                'FAC-MOIST' => ['Moisturizer', 'facial', 'ml', 'jar 250ml', 250, 80, 500, true, $spa],
                'GEN-COTTON' => ['Cotton pads', 'general', 'pcs', 'pack 100', 100, 100, 500, false, $spa],
                'FAC-BAND'  => ['Disposable headband', 'facial', 'pcs', 'pack 50', 50, 20, 100, false, $spa],
                'FAC-LANCET' => ['Sterile lancet', 'facial', 'pcs', 'box 100', 100, 30, 200, true, $spa],
                'NAI-POL'   => ['Nail polish', 'nails', 'application', 'bottle (~40 uses)', 40, 40, 200, false, $nails],
                'NAI-BTC'   => ['Base & top coat', 'nails', 'application', 'bottle (~40 uses)', 40, 40, 160, false, $nails],
                'NAI-GEL'   => ['Gel polish', 'nails', 'application', 'bottle (~25 uses)', 25, 25, 125, false, $nails],
                'NAI-ACE'   => ['Acetone remover', 'nails', 'ml', 'bottle 1L', 1000, 300, 2000, false, $nails],
                'NAI-CUT'   => ['Cuticle oil', 'nails', 'ml', 'bottle 15ml', 15, 10, 60, true, $nails],
                'NAI-FILE'  => ['Nail file', 'nails', 'pcs', 'pack 50', 50, 20, 100, false, $nails],
                'NAI-TIPS'  => ['Nail tips', 'nails', 'pcs', 'box 500', 500, 100, 1000, false, $nails],
                'NAI-ACR'   => ['Acrylic powder', 'nails', 'g', 'jar 100g', 100, 40, 300, false, $nails],
                'NAI-SALT'  => ['Foot soak salt', 'nails', 'g', 'bag 1kg', 1000, 500, 3000, false, $nails],
                'NAI-FSCRUB' => ['Foot scrub', 'nails', 'g', 'tub 500g', 500, 200, 1000, true, $nails],
                'GEN-GLOVE' => ['Gloves', 'general', 'pcs', 'box 100', 100, 50, 300, false, $spa],
                'GEN-DISINF' => ['Disinfectant', 'general', 'ml', 'bottle 1L', 1000, 500, 3000, false, $spa],
                'GEN-CANDLE' => ['Ear candle', 'general', 'pcs', 'pack 10', 10, 5, 30, false, $spa],
                'GEN-THREAD' => ['Threading thread', 'general', 'pcs', 'spool (~100 uses)', 100, 30, 200, false, $spa],
            ];

            $bySku = [];
            foreach ($items as $sku => [$name, $category, $unit, $purchase, $per, $reorder, $par, $expiry, $supplier]) {
                $bySku[$sku] = InventoryItem::withTrashed()->firstOrCreate(['sku' => $sku], [
                    'name'                => $name,
                    'category'            => $category,
                    'type'                => 'backbar',
                    'usage_unit'          => $unit,
                    'purchase_unit'       => $purchase,
                    'units_per_purchase'  => $per,
                    'reorder_point'       => $reorder,
                    'par_level'           => $par,
                    'track_expiry'        => $expiry,
                    'default_supplier_id' => $supplier->id,
                    'is_active'           => true,
                ]);
            }

            $massage = ['MAS-OIL' => 30, 'GEN-SHEET' => 1, 'GEN-TOWEL' => 2];
            $facial = ['FAC-CLN' => 5, 'FAC-TON' => 5, 'FAC-MASK' => 10, 'FAC-MOIST' => 3, 'GEN-COTTON' => 6, 'FAC-BAND' => 1];
            $nailsBasic = ['NAI-POL' => 1, 'NAI-BTC' => 1, 'NAI-FILE' => 1, 'GEN-COTTON' => 4, 'NAI-ACE' => 10];
            $nailsGel = ['NAI-GEL' => 1, 'NAI-BTC' => 1, 'NAI-FILE' => 1, 'NAI-ACE' => 15];

            // service name => [sku => quantity per booking]
            $recipes = [
                'Swedish Massage'              => $massage,
                'Traditional Massage'          => $massage,
                'Deep Tissue Massage'          => $massage,
                'Hard Massage'                 => $massage,
                'Aromatherapy Massage'         => ['MAS-LOT' => 20, 'MAS-ESS' => 2, 'GEN-SHEET' => 1, 'GEN-TOWEL' => 2],
                'Body Scrub / Massage'         => ['MAS-SCRUB' => 100, 'MAS-OIL' => 30, 'GEN-SHEET' => 1, 'GEN-TOWEL' => 3],
                'Couple Massage'               => ['MAS-OIL' => 60, 'GEN-SHEET' => 2, 'GEN-TOWEL' => 4],
                'Classic Facial'               => $facial,
                'Vitamin C Brightening Facial' => $facial + ['FAC-VITC' => 2],
                'Manicure'                     => $nailsBasic,
                'Pedicure'                     => $nailsBasic,
                'Manigel'                      => $nailsGel,
                'Pedigel'                      => $nailsGel,
                'Nails Extension'              => ['NAI-TIPS' => 10, 'NAI-ACR' => 8, 'NAI-FILE' => 2, 'NAI-GEL' => 1],
            ];

            $made = 0;
            foreach ($recipes as $serviceName => $lines) {
                $service = Service::where('name', $serviceName)->first();
                if (! $service) {
                    $this->command?->warn("Service “{$serviceName}” not found — recipe skipped.");
                    continue;
                }
                foreach ($lines as $sku => $qty) {
                    $line = ServiceItemUsage::firstOrCreate(
                        ['service_id' => $service->id, 'item_id' => $bySku[$sku]->id],
                        ['quantity_per_service' => $qty, 'notes' => 'Placeholder — confirm with owner'],
                    );
                    $made += $line->wasRecentlyCreated ? 1 : 0;
                }
            }

            $this->command?->info(count($items) . " items checked, {$made} recipe lines added (placeholders — confirm with the owner).");
        });
    }
}
