<?php

namespace Tests\Feature;

use App\Exceptions\InventoryException;
use App\Models\Appointment;
use App\Models\InventoryBatch;
use App\Models\StockMovement;
use App\Models\User;
use App\Services\InventoryService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use LogicException;
use Tests\Concerns\InventoryFixtures;
use Tests\TestCase;

class InventoryServiceTest extends TestCase
{
    use InventoryFixtures, RefreshDatabase;

    private InventoryService $inventory;

    protected function setUp(): void
    {
        parent::setUp();
        $this->inventory = app(InventoryService::class);
    }

    private function reference(): Appointment
    {
        return Appointment::create(['client_id' => User::factory()->create()->id, 'datetime' => now(), 'status' => 'Confirmed']);
    }

    public function test_receive_converts_purchase_units_to_usage_units(): void
    {
        $item = $this->item(['units_per_purchase' => 1000]);
        $batch = $this->receive($item, 2, 450);

        $this->assertSame(2000.0, (float) $batch->qty_received);
        $this->assertSame(0.45, (float) $batch->unit_cost);
        $this->assertSame(2000.0, $this->onHand($item));

        $movement = StockMovement::where('batch_id', $batch->id)->sole();
        $this->assertSame('delivery', $movement->type);
        $this->assertSame(2000.0, (float) $movement->quantity);
        $this->assertSame(900.0, (float) $movement->total_cost);
    }

    public function test_receive_keeps_a_weighted_average_cost(): void
    {
        $item = $this->item(['units_per_purchase' => 1000]);
        $this->receive($item, 1, 400);   // 1000 ml @ 0.40
        $this->receive($item, 3, 600);   // 3000 ml @ 0.60

        // (1000×0.40 + 3000×0.60) / 4000 = 0.55
        $this->assertSame(0.55, (float) $item->fresh()->cost_per_usage_unit);
    }

    public function test_consume_takes_first_expiry_first_and_no_expiry_last(): void
    {
        $item = $this->item(['units_per_purchase' => 100, 'track_expiry' => true]);
        $noExpiry = $this->receive($item, 1, 100, null, now()->subDays(10)->toDateTimeString(), 'NOEXP');
        $late = $this->receive($item, 1, 100, now()->addMonths(6)->toDateString(), null, 'LATE');
        $soon = $this->receive($item, 1, 100, now()->addMonth()->toDateString(), null, 'SOON');

        $this->inventory->consume($item, 150, 'service_usage', $this->reference(), null);

        $this->assertSame(0.0, (float) $soon->fresh()->qty_remaining);
        $this->assertSame('depleted', $soon->fresh()->status);
        $this->assertSame(50.0, (float) $late->fresh()->qty_remaining);
        $this->assertSame(100.0, (float) $noExpiry->fresh()->qty_remaining);
    }

    public function test_consume_uses_older_received_first_when_expiry_is_equal(): void
    {
        $item = $this->item(['units_per_purchase' => 10]);
        $newer = $this->receive($item, 1, 10, null, now()->subDay()->toDateTimeString());
        $older = $this->receive($item, 1, 10, null, now()->subDays(5)->toDateTimeString());

        $this->inventory->consume($item, 4, 'service_usage', $this->reference(), null);

        $this->assertSame(6.0, (float) $older->fresh()->qty_remaining);
        $this->assertSame(10.0, (float) $newer->fresh()->qty_remaining);
    }

    public function test_consume_splits_across_batches_with_each_batch_cost(): void
    {
        $item = $this->item(['units_per_purchase' => 100]);
        $a = $this->receive($item, 1, 100, null, now()->subDays(2)->toDateTimeString()); // 1.00/ml
        $b = $this->receive($item, 1, 200, null, now()->subDay()->toDateTimeString());   // 2.00/ml

        $result = $this->inventory->consume($item, 130, 'service_usage', $this->reference(), null);

        $this->assertSame(130.0, $result->consumed);
        $this->assertSame(0.0, $result->shortfall);
        $this->assertCount(2, $result->movements);
        $this->assertSame(-100.0, (float) $result->movements[0]->total_cost);
        $this->assertSame(-60.0, (float) $result->movements[1]->total_cost);
        $this->assertSame(0.0, (float) $a->fresh()->qty_remaining);
        $this->assertSame(70.0, (float) $b->fresh()->qty_remaining);
    }

    public function test_consume_records_a_shortfall_instead_of_failing(): void
    {
        $item = $this->item(['units_per_purchase' => 10]);
        $batch = $this->receive($item, 1, 10);

        $result = $this->inventory->consume($item, 25, 'service_usage', $this->reference(), null);

        $this->assertSame(10.0, $result->consumed);
        $this->assertSame(15.0, $result->shortfall);
        $this->assertSame(0.0, (float) $batch->fresh()->qty_remaining);

        $short = StockMovement::where('reason', StockMovement::SHORTFALL)->sole();
        $this->assertNull($short->batch_id);
        $this->assertSame(-15.0, (float) $short->quantity);
        $this->assertSame(0.0, $this->onHand($item));
    }

    public function test_no_batch_ever_goes_negative(): void
    {
        $item = $this->item(['units_per_purchase' => 10]);
        $this->receive($item, 1, 10);
        $this->inventory->consume($item, 7, 'service_usage', $this->reference(), null);
        $this->inventory->consume($item, 7, 'service_usage', $this->reference(), null);

        $this->assertSame(0, InventoryBatch::where('qty_remaining', '<', 0)->count());
        $this->assertSame(0.0, $this->onHand($item));
    }

    public function test_expired_batches_are_skipped_and_flagged(): void
    {
        $item = $this->item(['units_per_purchase' => 10, 'track_expiry' => true]);
        $expired = $this->receive($item, 1, 10, now()->subDays(40)->toDateString());
        // received long ago, expiry already passed
        $good = $this->receive($item, 1, 10, now()->addMonth()->toDateString());

        $result = $this->inventory->consume($item, 5, 'service_usage', $this->reference(), null);

        $this->assertSame(5.0, $result->consumed);
        $this->assertSame('expired', $expired->fresh()->status);
        $this->assertSame(10.0, (float) $expired->fresh()->qty_remaining);
        $this->assertSame(5.0, (float) $good->fresh()->qty_remaining);
    }

    public function test_reverse_restores_the_exact_batches_and_is_idempotent(): void
    {
        $item = $this->item(['units_per_purchase' => 100]);
        $a = $this->receive($item, 1, 100, null, now()->subDays(2)->toDateTimeString());
        $b = $this->receive($item, 1, 100, null, now()->subDay()->toDateTimeString());
        $ref = $this->reference();

        $this->inventory->consume($item, 130, 'service_usage', $ref, null);
        $this->assertSame(2, $this->inventory->reverse($ref));

        $this->assertSame(100.0, (float) $a->fresh()->qty_remaining);
        $this->assertSame('active', $a->fresh()->status);
        $this->assertSame(100.0, (float) $b->fresh()->qty_remaining);

        // Reversing again posts nothing.
        $this->assertSame(0, $this->inventory->reverse($ref));
        $this->assertSame(200.0, $this->onHand($item));
        // The ledger for the reference nets to zero.
        $this->assertEqualsWithDelta(0.0, (float) StockMovement::where('reference_id', $ref->id)->where('reference_type', $ref->getMorphClass())->sum('quantity'), 0.0001);
    }

    public function test_reverse_of_a_shortfall_posts_a_batchless_reversal(): void
    {
        $item = $this->item(['units_per_purchase' => 10]);
        $this->receive($item, 1, 10);
        $ref = $this->reference();

        $this->inventory->consume($item, 12, 'service_usage', $ref, null);
        $this->inventory->reverse($ref);

        $this->assertSame(10.0, $this->onHand($item));
        $this->assertSame(1, StockMovement::where('type', 'reversal')->whereNull('batch_id')->count());
    }

    public function test_adjust_in_creates_a_batch_at_average_cost_and_needs_a_reason(): void
    {
        $item = $this->item(['units_per_purchase' => 100]);
        $this->receive($item, 1, 50); // 0.50/ml

        $this->inventory->adjust($item, 20, 'Found a sealed bottle', null);
        $this->assertSame(120.0, $this->onHand($item));
        $this->assertSame(0.5, (float) StockMovement::where('type', 'adjustment_in')->sole()->unit_cost);

        $this->expectException(InventoryException::class);
        $this->inventory->adjust($item, 5, '   ', null);
    }

    public function test_adjust_out_cannot_take_more_than_on_hand(): void
    {
        $item = $this->item(['units_per_purchase' => 10]);
        $this->receive($item, 1, 10);

        $this->inventory->adjust($item, -4, 'Spilled', null);
        $this->assertSame(6.0, $this->onHand($item));

        $this->expectException(InventoryException::class);
        $this->inventory->adjust($item, -7, 'Too much', null);
    }

    public function test_write_off_and_return_to_supplier(): void
    {
        $item = $this->item(['units_per_purchase' => 10]);
        $batch = $this->receive($item, 2, 10);

        $this->inventory->writeOff($batch, 5, 'waste', 'Bottle broke', null);
        $this->inventory->returnToSupplier($batch, 15, 'Wrong scent delivered', null);

        $batch->refresh();
        $this->assertSame(0.0, (float) $batch->qty_remaining);
        $this->assertSame('depleted', $batch->status);
        $this->assertSame(['waste', 'return_to_supplier'], StockMovement::where('batch_id', $batch->id)->where('type', '!=', 'delivery')->orderBy('id')->pluck('type')->all());

        $this->expectException(InventoryException::class);
        $this->inventory->writeOff($batch, 1, 'expired', 'Nothing left', null);
    }

    public function test_suggested_order_qty_rounds_up_to_purchase_units(): void
    {
        $item = $this->item(['units_per_purchase' => 1000, 'reorder_point' => 500, 'par_level' => 3000]);
        $this->receive($item, 1, 500);                // 1000 ml on hand
        $this->inventory->consume($item, 600, 'service_usage', $this->reference(), null); // 400 left

        $this->assertTrue($this->inventory->isLow($item));
        // 3000 − 400 = 2600 ml → 3 bottles
        $this->assertSame(3.0, $this->inventory->suggestedOrderQty($item));
    }

    public function test_movements_are_immutable(): void
    {
        $item = $this->item();
        $batch = $this->receive($item, 1);
        $movement = StockMovement::where('batch_id', $batch->id)->sole();

        try {
            $movement->update(['quantity' => 1]);
            $this->fail('A movement was updated.');
        } catch (LogicException) {
        }

        $this->expectException(LogicException::class);
        $movement->delete();
    }

    /**
     * Two consumers working from the same stale snapshot cannot oversell: the
     * second one re-reads the locked batch rows and only gets what is left.
     * (On PostgreSQL the SELECT … FOR UPDATE makes the second transaction wait
     * for the first; SQLite serialises writers, so the outcome is the same.)
     */
    public function test_concurrent_consumers_cannot_oversell(): void
    {
        $item = $this->item(['units_per_purchase' => 10]);
        $this->receive($item, 1, 10);
        $staleA = $item->fresh();
        $staleB = $item->fresh();

        $first = DB::transaction(fn () => $this->inventory->consume($staleA, 8, 'service_usage', $this->reference(), null));
        $second = DB::transaction(fn () => $this->inventory->consume($staleB, 8, 'service_usage', $this->reference(), null));

        $this->assertSame(8.0, $first->consumed);
        $this->assertSame(2.0, $second->consumed);
        $this->assertSame(6.0, $second->shortfall);
        $this->assertSame(0.0, $this->onHand($item));
        $this->assertSame(0, InventoryBatch::where('qty_remaining', '<', 0)->count());
    }
}
