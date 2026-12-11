<?php

namespace App\Http\Controllers\API;

use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Support\SessionWindow;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Cache;

/**
 * Numbers for the small badges in the admin sidebar.
 *
 * GET /api/admin/nav-counts  (auth:sanctum + role:admin)
 *   { "pendingBookings": int, "lowStock": int }
 *
 * Cached for 30 seconds: every open admin tab polls it, and a badge that is
 * half a minute behind is fine.
 */
class NavCountController extends Controller
{
    public const CACHE_KEY = 'admin_nav_counts';

    public const CACHE_SECONDS = 30;

    public function index(): JsonResponse
    {
        $counts = Cache::remember(self::CACHE_KEY, self::CACHE_SECONDS, fn () => [
            'pendingBookings' => $this->pendingBookings(),
            'lowStock' => $this->lowStock(),
        ]);

        return response()->json($counts);
    }

    /** Active items at or below their reorder point (0 while the inventory module is off). */
    private function lowStock(): int
    {
        if (! config('inventory.enabled')) {
            return 0;
        }

        return \App\Models\InventoryItem::query()->where('is_active', true)->lowStock()->count();
    }

    /**
     * Pending bookings, counted the way the Bookings page counts its "Pending Queue":
     * one per booking (all rows sharing a booking_group_id), whose overall status
     * is Pending, so a three-treatment booking counts once.
     */
    private function pendingBookings(): int
    {
        $pendingRows = Appointment::query()
            ->where('status', 'Pending')
            ->get(['id', 'booking_group_id']);

        if ($pendingRows->isEmpty()) {
            return 0;
        }

        $groupIds = $pendingRows->pluck('booking_group_id')->filter()->unique()->values();
        $singleIds = $pendingRows->whereNull('booking_group_id')->pluck('id');

        // Load every row of those bookings: one cancelled or confirmed sibling changes the overall status.
        $rows = Appointment::query()
            ->where(function ($q) use ($groupIds, $singleIds) {
                $q->whereIn('booking_group_id', $groupIds)
                    ->orWhereIn('id', $singleIds);
            })
            ->get(['id', 'booking_group_id', 'status']);

        return $rows
            ->groupBy(fn (Appointment $a) => SessionWindow::key($a))
            ->filter(fn ($sessionRows) => SessionWindow::status($sessionRows) === 'Pending')
            ->count();
    }
}
