<?php

namespace App\Http\Controllers\API\Inventory;

use App\Http\Requests\Inventory\RecipeRequest;
use App\Models\Service;
use App\Models\ServiceItemUsage;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

/**
 * Service recipes: the products one booking of a service uses. Completing a
 * booking deducts these quantities (AppointmentObserver).
 */
class ServiceRecipeController extends InventoryController
{
    /** Every service with its recipe size, product cost per booking and margin. */
    public function index(): JsonResponse
    {
        $services = Service::query()->orderBy('category')->orderBy('name')->get(['id', 'name', 'category', 'price', 'status']);
        $lines = ServiceItemUsage::with('item:id,cost_per_usage_unit,is_active,deleted_at')->get()->groupBy('service_id');

        return response()->json([
            'services' => $services->map(function (Service $s) use ($lines) {
                $recipe = $lines->get($s->id, collect());
                $cost = round($recipe->sum(fn ($l) => (float) $l->quantity_per_service * (float) ($l->item?->cost_per_usage_unit ?? 0)), 2);

                return [
                    'id'           => $s->id,
                    'name'         => $s->name,
                    'category'     => $s->category,
                    'status'       => $s->status,
                    'price'        => (float) $s->price,
                    'lines_count'  => $recipe->count(),
                    'product_cost' => $cost,
                    'margin'       => round((float) $s->price - $cost, 2),
                ];
            })->values(),
        ]);
    }

    public function show(Service $service): JsonResponse
    {
        return response()->json($this->payload($service));
    }

    /** Replaces the recipe with the given lines (an empty list clears it). */
    public function upsert(RecipeRequest $request, Service $service): JsonResponse
    {
        DB::transaction(function () use ($request, $service) {
            $keep = [];
            foreach ($request->validated('lines') as $data) {
                $line = ServiceItemUsage::updateOrCreate(
                    ['service_id' => $service->id, 'item_id' => (int) $data['item_id']],
                    ['quantity_per_service' => round((float) $data['quantity_per_service'], 3), 'notes' => $data['notes'] ?? null],
                );
                $keep[] = $line->id;
            }
            ServiceItemUsage::where('service_id', $service->id)->whereNotIn('id', $keep ?: [0])->get()->each->delete();
        });

        return response()->json(['message' => "The recipe for {$service->name} was saved."] + $this->payload($service));
    }

    public function destroy(Service $service, ServiceItemUsage $line): JsonResponse
    {
        abort_unless($line->service_id === $service->id, 404);
        $line->delete();

        return response()->json(['message' => 'Product removed from the recipe.'] + $this->payload($service));
    }

    private function payload(Service $service): array
    {
        $lines = ServiceItemUsage::with('item')->where('service_id', $service->id)->orderBy('id')->get();
        $rows = $lines->map(function (ServiceItemUsage $l) {
            $unitCost = (float) ($l->item?->cost_per_usage_unit ?? 0);

            return [
                'id'                   => $l->id,
                'item_id'              => $l->item_id,
                'item_name'            => $l->item?->name,
                'item_sku'             => $l->item?->sku,
                'usage_unit'           => $l->item?->usage_unit,
                'item_active'          => (bool) ($l->item?->is_active && ! $l->item?->trashed()),
                'quantity_per_service' => (float) $l->quantity_per_service,
                'unit_cost'            => $unitCost,
                'line_cost'            => round((float) $l->quantity_per_service * $unitCost, 2),
                'notes'                => $l->notes,
            ];
        })->values();
        $cost = round($rows->sum('line_cost'), 2);
        $price = (float) $service->price;

        return [
            'service' => [
                'id' => $service->id, 'name' => $service->name, 'category' => $service->category, 'price' => $price,
            ],
            'lines'        => $rows,
            'product_cost' => $cost,
            'margin'       => round($price - $cost, 2),
            'margin_pct'   => $price > 0 ? round(($price - $cost) / $price * 100, 1) : null,
        ];
    }
}
