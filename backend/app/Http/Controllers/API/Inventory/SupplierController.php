<?php

namespace App\Http\Controllers\API\Inventory;

use App\Exceptions\InventoryException;
use App\Http\Requests\Inventory\SupplierRequest;
use App\Http\Resources\Inventory\SupplierResource;
use App\Models\Supplier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SupplierController extends InventoryController
{
    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'active' => ['nullable', Rule::in(['1', '0', 'all'])],
        ]);

        $active = $request->input('active', 'all');
        $page = Supplier::query()
            ->withCount([
                'items',
                'purchaseOrders as open_po_count' => fn ($q) => $q->whereIn('status', ['draft', 'ordered', 'partially_received']),
            ])
            ->withMax('deliveries as last_delivery_at', 'received_at')
            ->when($request->filled('search'), fn ($q) => $q->where(fn ($w) => $w
                ->whereRaw('LOWER(name) LIKE ?', [$this->like($request->search)])
                ->orWhereRaw('LOWER(COALESCE(contact_person, \'\')) LIKE ?', [$this->like($request->search)])))
            ->when($active !== 'all', fn ($q) => $q->where('is_active', $active === '1'))
            ->orderByDesc('is_active')->orderBy('name')
            ->paginate($this->perPage($request));

        return response()->json([
            'data' => SupplierResource::collection($page->items()),
            'meta' => $this->meta($page),
        ]);
    }

    public function store(SupplierRequest $request): JsonResponse
    {
        $supplier = Supplier::create($request->validated() + ['is_active' => true]);

        return response()->json(['message' => "{$supplier->name} was added.", 'supplier' => new SupplierResource($supplier)], 201);
    }

    public function update(SupplierRequest $request, Supplier $supplier): JsonResponse
    {
        $supplier->update($request->validated());

        return response()->json(['message' => "{$supplier->name} was updated.", 'supplier' => new SupplierResource($supplier)]);
    }

    public function toggleStatus(Supplier $supplier): JsonResponse
    {
        $supplier->update(['is_active' => ! $supplier->is_active]);

        return response()->json([
            'message'  => $supplier->is_active ? "{$supplier->name} is active again." : "{$supplier->name} was deactivated.",
            'supplier' => new SupplierResource($supplier),
        ]);
    }

    /** Only a supplier nothing refers to can be deleted; otherwise deactivate it. */
    public function destroy(Supplier $supplier): JsonResponse
    {
        if ($supplier->isReferenced()) {
            throw new InventoryException("{$supplier->name} has items, orders or deliveries, so it cannot be deleted. Deactivate it instead.", 'supplier');
        }
        $name = $supplier->name;
        $supplier->delete();

        return response()->json(['message' => "{$name} was deleted."]);
    }
}
