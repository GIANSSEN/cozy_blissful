<?php

namespace App\Console\Commands;

use App\Models\InventoryBatch;
use App\Models\InventoryItem;
use App\Models\Notification;
use App\Services\InventoryService;
use Illuminate\Console\Command;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;

/**
 * Daily stock check (scheduled 07:00 Asia/Manila):
 *  - flags batches whose expiry date has passed as "expired" (no automatic
 *    write-off — the admin confirms that);
 *  - notifies admins, in one grouped notification each, of items at/below
 *    their reorder point, batches expiring within the warning window and
 *    batches that just expired.
 * An item or batch is notified at most once per day.
 */
class CheckInventory extends Command
{
    protected $signature = 'inventory:check';

    protected $description = 'Flag expired batches and notify admins about low stock and expiring products';

    public function handle(InventoryService $inventory): int
    {
        if (! config('inventory.enabled')) {
            $this->info('Inventory is disabled (INVENTORY_ENABLED=false) — nothing to check.');

            return self::SUCCESS;
        }

        $tz = config('inventory.timezone');
        $today = InventoryService::today();
        $days = (int) config('inventory.expiry_warning_days');
        $until = now($tz)->addDays($days)->toDateString();

        // 1. Expired batches (status change only).
        $justExpired = InventoryBatch::with('item:id,name')
            ->where('status', 'active')->whereNotNull('expiry_date')->where('expiry_date', '<', $today)
            ->where('qty_remaining', '>', 0)->get();
        $inventory->markExpiredBatches();

        // 2. Low stock.
        $low = InventoryItem::query()->select('inventory_items.*')->withStock()
            ->where('is_active', true)->lowStock()->orderBy('name')->get();

        // 3. Expiring soon.
        $expiring = InventoryBatch::with('item:id,name,is_active')
            ->where('status', 'active')->where('qty_remaining', '>', 0)
            ->whereNotNull('expiry_date')->whereBetween('expiry_date', [$today, $until])
            ->orderBy('expiry_date')->get()
            ->filter(fn ($b) => $b->item?->is_active);

        $sent = 0;
        $sent += $this->notify('inventory_low', 'low', $today, $low, fn ($i) => $i->id, fn ($i) => $i->name . ((float) $i->on_hand <= 0 ? ' (out)' : ''),
            fn ($n) => $n === 1 ? '1 item is low on stock' : "{$n} items are low on stock", 'Reorder soon: ');
        $sent += $this->notify('inventory_expiring', 'expiring', $today, $expiring, fn ($b) => $b->id, fn ($b) => ($b->item?->name ?? 'Item') . ' (' . $b->expiry_date->format('M j') . ')',
            fn ($n) => $n === 1 ? '1 batch expires soon' : "{$n} batches expire soon", "Expiring within {$days} days: ");
        $sent += $this->notify('inventory_expired', 'expired', $today, $justExpired, fn ($b) => $b->id, fn ($b) => $b->item?->name ?? 'Item',
            fn ($n) => $n === 1 ? '1 batch has expired' : "{$n} batches have expired", 'Confirm the write-off: ');

        $this->info("Checked inventory: {$low->count()} low, {$expiring->count()} expiring, {$justExpired->count()} newly expired; {$sent} notification(s) sent.");

        return self::SUCCESS;
    }

    /**
     * One grouped notification for the records not yet notified today.
     *
     * @return int 1 when a notification was created
     */
    private function notify(string $type, string $kind, string $today, Collection $records, callable $key, callable $label, callable $title, string $prefix): int
    {
        $fresh = $records->filter(fn ($r) => Cache::add("inventory_alert:{$kind}:{$key($r)}:{$today}", true, now()->addDays(2)))->values();
        if ($fresh->isEmpty()) {
            return 0;
        }

        $names = $fresh->take(6)->map($label)->implode(', ');
        $more = $fresh->count() > 6 ? ' and ' . ($fresh->count() - 6) . ' more' : '';

        Notification::create([
            'type'        => $type,
            'title'       => $title($fresh->count()),
            'description' => mb_substr($prefix . $names . $more . '.', 0, 255),
        ]);

        return 1;
    }
}
