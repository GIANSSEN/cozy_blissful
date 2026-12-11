<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** The inventory API does not exist (404) while INVENTORY_ENABLED is off. */
class EnsureInventoryEnabled
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! config('inventory.enabled')) {
            return response()->json(['message' => 'Not found.'], 404);
        }

        return $next($request);
    }
}
