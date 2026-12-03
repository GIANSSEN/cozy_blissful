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
