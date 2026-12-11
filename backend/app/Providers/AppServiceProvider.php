<?php

namespace App\Providers;

use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // The admin sidebar badge (GET /api/admin/nav-counts) is cached for 30 s;
        // drop it whenever an appointment changes so a status change shows at once.
        $forgetNavCounts = fn () => \Illuminate\Support\Facades\Cache::forget(\App\Http\Controllers\API\NavCountController::CACHE_KEY);
        \App\Models\Appointment::saved($forgetNavCounts);
        \App\Models\Appointment::deleted($forgetNavCounts);

        // Inventory: deduct a service's products when its booking is completed
        // (no-op unless INVENTORY_ENABLED=true).
        \App\Models\Appointment::observe(\App\Observers\AppointmentObserver::class);

        // Stock changes alter the low-stock badge.
        \App\Models\InventoryBatch::saved($forgetNavCounts);
        \App\Models\InventoryItem::saved($forgetNavCounts);

        \Illuminate\Support\Facades\RateLimiter::for('booking-creation', function (\Illuminate\Http\Request $request) {
            // Maximum 5 booking attempts per 5 minutes per user / IP address
            return \Illuminate\Cache\RateLimiting\Limit::perMinutes(5, 5)
                ->by($request->user()?->id ?: $request->ip())
                ->response(function (\Illuminate\Http\Request $request, array $headers) {
                    return response()->json([
                        'message' => 'Masyadong mabilis ang inyong mga booking request. Pakihintay ang 5 minuto bago sumubok muli upang maiwasan ang spam.',
                        'error_code' => 'RATE_LIMIT_EXCEEDED',
                    ], 429, $headers);
                });
        });
    }
}
