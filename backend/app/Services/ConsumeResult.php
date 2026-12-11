<?php

namespace App\Services;

use App\Models\StockMovement;
use Illuminate\Support\Collection;

/**
 * What InventoryService::consume() took from the shelf. A shortfall is the
 * part the shelf did not have; it is recorded, never thrown.
 */
final class ConsumeResult
{
    /** @param Collection<int, StockMovement> $movements */
    public function __construct(
        public readonly float $consumed,
        public readonly float $shortfall,
        public readonly Collection $movements,
    ) {
    }

    public function hasShortfall(): bool
    {
        return $this->shortfall > 0;
    }
}
