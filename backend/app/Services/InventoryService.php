<?php

namespace App\Services;

use App\Exceptions\InventoryException;
use App\Models\AuditLog;
use App\Models\DeliveryLine;
use App\Models\InventoryBatch;
use App\Models\InventoryItem;
use App\Models\StockMovement;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The only code that changes stock.
 *
 * Rules every method follows:
 *  - one DB transaction; the item row and the affected batch rows are locked
 *    (SELECT … FOR UPDATE) before they are read, so two requests can never
 *    take the same unit twice;
 *  - a batch never goes below zero;
 *  - every change writes a stock_movements row with unit and total cost;
 *  - every operation writes an audit entry.
 *
 * Quantities are in the item's usage unit (ml, g, pcs, application) unless a
 * name says "purchase units".
 */
class InventoryService
{
    /** Movement types consume() may post. */
    private const CONSUME_TYPES = ['service_usage', 'pos_sale', 'adjustment_out'];

    private const EPSILON = 0.0005;

    /* ──────────────────────────── Reading ──────────────────────────── */

    /** Usable stock: the remaining quantity of the item's active batches. */
    public function onHand(InventoryItem $item): float
    {
        return self::qty(InventoryBatch::query()
            ->where('item_id', $item->id)
            ->where('status', 'active')
            ->sum('qty_remaining'));
    }

    public function isLow(InventoryItem $item, ?float $onHand = null): bool
    {
        return ($onHand ?? $this->onHand($item)) <= (float) $item->reorder_point;
    }

    /**
     * Purchase units to order to get back to the par level (or at least above
     * the reorder point when no par level is set). Low items always get ≥ 1.
     */
    public function suggestedOrderQty(InventoryItem $item, ?float $onHand = null): float
    {
        $onHand ??= $this->onHand($item);
        $target = max((float) $item->par_level, (float) $item->reorder_point);
        $perPurchase = max((float) $item->units_per_purchase, 0.001);
        $need = $target - $onHand;
        $units = $need > self::EPSILON ? (int) ceil(round($need / $perPurchase, 6)) : 0;

        if ($units === 0 && $this->isLow($item, $onHand)) {
            $units = 1;
        }

        return (float) $units;
    }

    /** "Today" in the salon's time zone, as Y-m-d. */
    public static function today(): string
    {
        return now(config('inventory.timezone'))->toDateString();
    }

    /**
     * Flags active batches whose expiry date has passed as "expired" so they are
     * no longer counted or used. Quantity is untouched: writing the stock off
     * stays a deliberate admin action.
     *
     * @return int batches marked
     */
    public function markExpiredBatches(?int $itemId = null): int
    {
        return InventoryBatch::query()
            ->where('status', 'active')
            ->whereNotNull('expiry_date')
            ->where('expiry_date', '<', self::today())
            ->when($itemId, fn ($q) => $q->where('item_id', $itemId))
            ->update(['status' => 'expired', 'updated_at' => now()]);
    }

    /* ──────────────────────────── Stock in ──────────────────────────── */

    /**
     * Books a delivery line into stock: converts purchase units to usage units,
     * creates the batch, posts a "delivery" movement and updates the item's
     * weighted-average cost.
     */
    public function receive(DeliveryLine $line, ?User $user = null): InventoryBatch
    {
        return DB::transaction(function () use ($line, $user) {
            $item = $this->lockItem($line->item_id);
            $perPurchase = (float) $item->units_per_purchase;
            if ($perPurchase <= 0) {
                throw new InventoryException("{$item->name} has no valid “units per purchase”.", 'units_per_purchase');
            }

            $qty = self::qty((float) $line->qty_received * $perPurchase);
            if ($qty <= 0) {
                throw new InventoryException('The received quantity must be more than zero.', 'qty_received');
            }
            $unitCost = self::cost((float) $line->unit_cost / $perPurchase);

            $before = $this->lockedOnHand($item->id);

            $batch = InventoryBatch::create([
                'item_id'          => $item->id,
                'batch_no'         => $line->batch_no,
                'expiry_date'      => $line->expiry_date,
                'qty_received'     => $qty,
                'qty_remaining'    => $qty,
                'unit_cost'        => $unitCost,
                'received_at'      => $line->delivery?->received_at ?? now(),
                'delivery_line_id' => $line->id,
                'status'           => 'active',
            ]);

            $this->post($item, $batch, 'delivery', $qty, $unitCost, $line->delivery, $user, null);

            $item->cost_per_usage_unit = $before > self::EPSILON
                ? self::cost(($before * (float) $item->cost_per_usage_unit + $qty * $unitCost) / ($before + $qty))
                : $unitCost;
            $item->save();

            $this->audit($user, "Received {$this->fmt($qty)} {$item->usage_unit} of {$item->name}", [
                'item_id' => $item->id, 'batch_id' => $batch->id, 'delivery_line_id' => $line->id, 'unit_cost' => $unitCost,
            ]);

            return $batch;
        });
    }

    /* ──────────────────────────── Stock out ──────────────────────────── */

    /**
     * Takes stock first-expiry-first-out: batches by expiry date (no expiry
     * last), then by received date, split across batches as needed. Batches
     * that reach zero become "depleted". What the shelf does not have is
     * recorded as a shortfall movement (no batch, reason "shortfall") and
     * returned — never thrown.
     */
    public function consume(InventoryItem $item, float $qty, string $type, ?Model $reference, ?User $user, ?string $reason = null): ConsumeResult
    {
        if (! in_array($type, self::CONSUME_TYPES, true)) {
            throw new InventoryException("“{$type}” is not a stock-out type.");
        }
        $qty = self::qty($qty);
        if ($qty <= 0) {
            return new ConsumeResult(0.0, 0.0, collect());
        }

        return DB::transaction(function () use ($item, $qty, $type, $reference, $user, $reason) {
            $item = $this->lockItem($item->id);
            [$taken, $movements] = $this->takeFefo($item, $qty, $type, $reference, $user, $reason);

            $shortfall = self::qty($qty - $taken);
            if ($shortfall > self::EPSILON) {
                $movements->push($this->post($item, null, $type, -$shortfall, (float) $item->cost_per_usage_unit, $reference, $user, StockMovement::SHORTFALL));
            } else {
                $shortfall = 0.0;
            }

            $this->audit($user, "Used {$this->fmt($taken)} {$item->usage_unit} of {$item->name} ({$type})"
                . ($shortfall > 0 ? " — short by {$this->fmt($shortfall)} {$item->usage_unit}" : ''), [
                'item_id' => $item->id, 'type' => $type, 'consumed' => $taken, 'shortfall' => $shortfall,
                'reference' => $reference ? class_basename($reference) . ' #' . $reference->getKey() : null,
            ], $shortfall > 0 ? 'warning' : 'info');

            return new ConsumeResult($taken, $shortfall, $movements);
        });
    }

    /**
     * Manual correction. Positive: a new batch at the current average cost
     * ("adjustment_in"). Negative: taken first-expiry-first-out
     * ("adjustment_out"); refused when the shelf does not have that much.
     */
    public function adjust(
        InventoryItem $item,
        float $signedQty,
        string $reason,
        ?User $user,
        ?Model $reference = null,
        ?string $expiryDate = null,
        ?string $batchNo = null,
    ): Collection {
        $reason = trim($reason);
        if ($reason === '') {
            throw new InventoryException('A reason is required for every stock adjustment.', 'reason');
        }
        $signedQty = self::qty($signedQty);
        if (abs($signedQty) <= self::EPSILON) {
            throw new InventoryException('The adjustment quantity cannot be zero.', 'quantity');
        }

        return DB::transaction(function () use ($item, $signedQty, $reason, $user, $reference, $expiryDate, $batchNo) {
            $item = $this->lockItem($item->id);

            if ($signedQty > 0) {
                $cost = (float) $item->cost_per_usage_unit;
                $batch = InventoryBatch::create([
                    'item_id'       => $item->id,
                    'batch_no'      => $batchNo ?: null,
                    'expiry_date'   => $expiryDate ?: null,
                    'qty_received'  => $signedQty,
                    'qty_remaining' => $signedQty,
                    'unit_cost'     => $cost,
                    'received_at'   => now(),
                    'status'        => 'active',
                ]);
                $movements = collect([$this->post($item, $batch, 'adjustment_in', $signedQty, $cost, $reference, $user, $reason)]);
            } else {
                $want = abs($signedQty);
                $available = $this->lockedOnHand($item->id, true);
                if ($want - $available > self::EPSILON) {
                    throw new InventoryException(
                        "Only {$this->fmt($available)} {$item->usage_unit} of {$item->name} is on hand; you cannot take out {$this->fmt($want)}.",
                        'quantity'
                    );
                }
                [, $movements] = $this->takeFefo($item, $want, 'adjustment_out', $reference, $user, $reason);
            }

            $this->audit($user, "Adjusted {$item->name} by " . ($signedQty > 0 ? '+' : '') . "{$this->fmt($signedQty)} {$item->usage_unit}: {$reason}", [
                'item_id' => $item->id, 'quantity' => $signedQty, 'reason' => $reason,
            ], 'warning');

            return $movements;
        });
    }

    /** Writes off (part of) a batch as waste or expired stock. */
    public function writeOff(InventoryBatch $batch, float $qty, string $type, string $reason, ?User $user): StockMovement
    {
        if (! in_array($type, ['waste', 'expired'], true)) {
            throw new InventoryException('A write-off is either “waste” or “expired”.', 'type');
        }

        return $this->takeFromBatch($batch, $qty, $type, $reason, $user, null, 'written_off', 'Wrote off');
    }

    /** Sends (part of) a batch back to the supplier. */
    public function returnToSupplier(InventoryBatch $batch, float $qty, string $reason, ?User $user): StockMovement
    {
        $delivery = $batch->deliveryLine?->delivery;

        return $this->takeFromBatch($batch, $qty, 'return_to_supplier', $reason, $user, $delivery, 'depleted', 'Returned to supplier');
    }

    /**
     * Undoes every stock movement of a reference (e.g. an appointment) by
     * posting opposite "reversal" movements that put the quantities back into
     * the very batches they came from. Safe to call more than once: it only
     * reverses what is still un-reversed.
     *
     * @return int reversal movements posted
     */
    public function reverse(Model $reference, ?User $user = null, string $reason = 'Reversal'): int
    {
        return DB::transaction(function () use ($reference, $user, $reason) {
            $movements = StockMovement::query()
                ->where('reference_type', $reference->getMorphClass())
                ->where('reference_id', $reference->getKey())
                ->orderBy('id')
                ->get();
            if ($movements->isEmpty()) {
                return 0;
            }

            // Lock the items (in id order, like every other method) and the batches.
            $items = InventoryItem::withTrashed()->whereIn('id', $movements->pluck('item_id')->unique()->sort()->values())
                ->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $batches = InventoryBatch::query()->whereIn('id', $movements->pluck('batch_id')->filter()->unique()->values())
                ->orderBy('id')->lockForUpdate()->get()->keyBy('id');

            $posted = 0;
            $groups = $movements->groupBy(fn (StockMovement $m) => $m->item_id . ':' . ($m->batch_id ?? '-'));
            foreach ($groups as $rows) {
                $net = self::qty($rows->sum(fn ($m) => (float) $m->quantity));
                if (abs($net) <= self::EPSILON) {
                    continue;
                }
                $netCost = round((float) $rows->sum(fn ($m) => (float) $m->total_cost), 2);
                $first = $rows->first();
                $item = $items[$first->item_id];
                $batch = $first->batch_id ? $batches[$first->batch_id] : null;

                if ($batch) {
                    $remaining = self::qty((float) $batch->qty_remaining - $net);
                    if ($remaining < -self::EPSILON) {
                        throw new InventoryException("Cannot reverse: batch {$batch->batch_no} of {$item->name} no longer holds that stock.");
                    }
                    $batch->qty_remaining = max($remaining, 0);
                    $batch->status = $this->statusAfterChange($batch);
                    $batch->save();
                }

                $unitCost = self::cost(abs($netCost / $net));
                $this->post($item, $batch, 'reversal', -$net, $unitCost, $reference, $user, $reason, -$netCost);
                $posted++;
            }

            if ($posted > 0) {
                $this->audit($user, 'Reversed stock of ' . class_basename($reference) . ' #' . $reference->getKey() . ": {$reason}", [
                    'reference' => class_basename($reference) . ' #' . $reference->getKey(), 'movements' => $posted,
                ], 'warning');
            }

            return $posted;
        });
    }

    /* ──────────────────────────── Internals ──────────────────────────── */

    private function lockItem(int $id): InventoryItem
    {
        /** @var InventoryItem $item */
        $item = InventoryItem::withTrashed()->whereKey($id)->lockForUpdate()->firstOrFail();

        return $item;
    }

    /** Usable on-hand, read with the batch rows locked. */
    private function lockedOnHand(int $itemId, bool $usableOnly = false): float
    {
        if ($usableOnly) {
            $this->markExpiredBatches($itemId);
        }

        return self::qty($this->fefoBatches($itemId)->sum(fn ($b) => (float) $b->qty_remaining));
    }

    /** @return EloquentCollection<int, InventoryBatch> active, unexpired batches in FEFO order, locked */
    private function fefoBatches(int $itemId): EloquentCollection
    {
        return InventoryBatch::query()
            ->where('item_id', $itemId)
            ->where('status', 'active')
            ->where('qty_remaining', '>', 0)
            ->where(fn ($q) => $q->whereNull('expiry_date')->orWhere('expiry_date', '>=', self::today()))
            ->orderByRaw('CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END')
            ->orderBy('expiry_date')
            ->orderBy('received_at')
            ->orderBy('id')
            ->lockForUpdate()
            ->get();
    }

    /**
     * Takes up to $qty from the item's batches, FEFO. Caller holds the item lock.
     *
     * @return array{0: float, 1: Collection<int, StockMovement>} [taken, movements]
     */
    private function takeFefo(InventoryItem $item, float $qty, string $type, ?Model $reference, ?User $user, ?string $reason): array
    {
        $this->markExpiredBatches($item->id);
        $remaining = $qty;
        $movements = collect();

        foreach ($this->fefoBatches($item->id) as $batch) {
            if ($remaining <= self::EPSILON) {
                break;
            }
            $take = self::qty(min($remaining, (float) $batch->qty_remaining));
            $batch->qty_remaining = self::qty((float) $batch->qty_remaining - $take);
            $batch->status = $this->statusAfterChange($batch);
            $batch->save();

            $movements->push($this->post($item, $batch, $type, -$take, (float) $batch->unit_cost, $reference, $user, $reason));
            $remaining = self::qty($remaining - $take);
        }

        return [self::qty($qty - max($remaining, 0)), $movements];
    }

    private function takeFromBatch(InventoryBatch $batch, float $qty, string $type, string $reason, ?User $user, ?Model $reference, string $emptyStatus, string $verb): StockMovement
    {
        $reason = trim($reason);
        if ($reason === '') {
            throw new InventoryException('Please give a reason.', 'reason');
        }
        $qty = self::qty($qty);
        if ($qty <= 0) {
            throw new InventoryException('The quantity must be more than zero.', 'quantity');
        }

        return DB::transaction(function () use ($batch, $qty, $type, $reason, $user, $reference, $emptyStatus, $verb) {
            $item = $this->lockItem($batch->item_id);
            /** @var InventoryBatch $batch */
            $batch = InventoryBatch::query()->whereKey($batch->id)->lockForUpdate()->firstOrFail();

            if (! in_array($batch->status, ['active', 'expired'], true)) {
                throw new InventoryException('This batch has no stock left to take out.', 'batch_id');
            }
            if ($qty - (float) $batch->qty_remaining > self::EPSILON) {
                throw new InventoryException("This batch only has {$this->fmt((float) $batch->qty_remaining)} {$item->usage_unit} left.", 'quantity');
            }

            $batch->qty_remaining = self::qty((float) $batch->qty_remaining - $qty);
            if ((float) $batch->qty_remaining <= self::EPSILON) {
                $batch->qty_remaining = 0;
                $batch->status = $emptyStatus;
            }
            $batch->save();

            $movement = $this->post($item, $batch, $type, -$qty, (float) $batch->unit_cost, $reference, $user, $reason);

            $this->audit($user, "{$verb} {$this->fmt($qty)} {$item->usage_unit} of {$item->name}" . ($batch->batch_no ? " (batch {$batch->batch_no})" : '') . ": {$reason}", [
                'item_id' => $item->id, 'batch_id' => $batch->id, 'type' => $type, 'quantity' => $qty, 'reason' => $reason,
            ], 'warning');

            return $movement;
        });
    }

    /** Status of a batch after its remaining quantity changed. */
    private function statusAfterChange(InventoryBatch $batch): string
    {
        if ((float) $batch->qty_remaining <= self::EPSILON) {
            return in_array($batch->status, ['written_off'], true) ? $batch->status : 'depleted';
        }
        if ($batch->expiry_date && $batch->expiry_date->toDateString() < self::today()) {
            return 'expired';
        }

        return 'active';
    }

    private function post(
        InventoryItem $item,
        ?InventoryBatch $batch,
        string $type,
        float $signedQty,
        float $unitCost,
        ?Model $reference,
        ?User $user,
        ?string $reason,
        ?float $totalCost = null,
    ): StockMovement {
        return StockMovement::create([
            'item_id'        => $item->id,
            'batch_id'       => $batch?->id,
            'type'           => $type,
            'quantity'       => self::qty($signedQty),
            'unit_cost'      => self::cost($unitCost),
            'total_cost'     => round($totalCost ?? $signedQty * $unitCost, 2),
            'reference_type' => $reference?->getMorphClass(),
            'reference_id'   => $reference?->getKey(),
            'reason'         => $reason !== null ? mb_substr($reason, 0, 300) : null,
            'user_id'        => $user?->id,
            'created_at'     => now(),
        ]);
    }

    private function audit(?User $user, string $detail, array $metadata, string $severity = 'info'): void
    {
        AuditLog::log('update', 'Inventory', $detail, [
            'actor'      => $user?->name ?? 'System',
            'actor_role' => $user?->getRoleNames()->first() ?? 'system',
            'module'     => 'Inventory',
            'severity'   => $severity,
            'metadata'   => $metadata,
        ]);
    }

    private function fmt(float $qty): string
    {
        return rtrim(rtrim(number_format($qty, 3, '.', ','), '0'), '.');
    }

    public static function qty(float|int|string|null $value): float
    {
        return round((float) $value, 3);
    }

    public static function cost(float|int|string|null $value): float
    {
        return round((float) $value, 4);
    }
}
