<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Allows the request when the user has at least one of the listed permissions,
 * checked with User::hasPermission() so admins always pass and per-user custom
 * permissions are honoured (Spatie's own middleware ignores those).
 *
 * Usage: ->middleware('can.any:view-inventory,receive-deliveries')
 */
class RequireAnyPermission
{
    public function handle(Request $request, Closure $next, string ...$permissions): Response
    {
        $user = $request->user();
        if (! $user instanceof User) {
            return response()->json(['message' => 'Unauthenticated.'], 401);
        }

        foreach ($permissions as $permission) {
            if ($user->hasPermission($permission)) {
                return $next($request);
            }
        }

        return response()->json(['message' => 'You do not have permission to do this.'], 403);
    }
}
