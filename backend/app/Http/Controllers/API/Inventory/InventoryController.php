<?php

namespace App\Http\Controllers\API\Inventory;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\InventoryService;
use Illuminate\Http\Request;

/** Shared helpers for the inventory controllers. */
abstract class InventoryController extends Controller
{
    public function __construct(protected readonly InventoryService $inventory)
    {
    }

    protected function actor(Request $request): ?User
    {
        $user = $request->user();

        return $user instanceof User ? $user : null;
    }

    protected function perPage(Request $request, int $default = 25): int
    {
        return max(5, min((int) $request->integer('per_page', $default), 100));
    }

    /** Lower-cased LIKE pattern for a search term (compare against LOWER(column)). */
    protected function like(string $term): string
    {
        return '%' . mb_strtolower(trim($term)) . '%';
    }

    /** Pagination block for list responses. */
    protected function meta(\Illuminate\Contracts\Pagination\LengthAwarePaginator $page): array
    {
        return [
            'current_page' => $page->currentPage(),
            'last_page'    => $page->lastPage(),
            'per_page'     => $page->perPage(),
            'total'        => $page->total(),
        ];
    }

    /** Next number like PO-2026-0007 for the given table/column. */
    protected function nextNumber(string $prefix, string $table, string $column): string
    {
        $base = $prefix . '-' . now(config('inventory.timezone'))->format('Y') . '-';
        $last = \Illuminate\Support\Facades\DB::table($table)->where($column, 'like', $base . '%')->orderByDesc($column)->value($column);
        $next = $last ? ((int) substr($last, strlen($base))) + 1 : 1;

        return $base . str_pad((string) $next, 4, '0', STR_PAD_LEFT);
    }
}
