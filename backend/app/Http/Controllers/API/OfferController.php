<?php

namespace App\Http\Controllers\API;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Offer;
use App\Models\Service;
use App\Support\UploadedImage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** Admin CRUD for promotional service bundles. */
class OfferController extends Controller
{
    public function index(): JsonResponse
    {
        $offers = [];
        foreach (Offer::query()->with('services')->orderByDesc('created_at')->get() as $offer) {
            /** @var Offer $offer */
            $offers[] = $this->payload($offer);
        }

        return response()->json(['offers' => $offers]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);

        $offer = DB::transaction(function () use ($data) {
            $offer = Offer::create($data['offer']);
            $offer->services()->sync($data['service_ids']);

            return $offer;
        });

        $this->audit('create', "Created offer “{$offer->name}”", $offer);

        return response()->json(['message' => "Offer “{$offer->name}” created.", 'offer' => $this->payload($offer->load('services'))], 201);
    }

    public function update(Request $request, $id): JsonResponse
    {
        $offer = Offer::with('services')->find($id);
        if (! $offer) {
            return response()->json(['message' => 'Offer not found.'], 404);
        }

        $data = $this->validated($request, $offer);
        $oldImage = $offer->image;
        DB::transaction(function () use ($offer, $data) {
            $offer->update($data['offer']);
            $offer->services()->sync($data['service_ids']);
        });
        if ($oldImage !== $offer->image) {
            UploadedImage::forget($oldImage);
        }

        $this->audit('update', "Updated offer “{$offer->name}”", $offer);

        return response()->json(['message' => "Offer “{$offer->name}” saved.", 'offer' => $this->payload($offer->fresh('services'))]);
    }

    public function toggleStatus($id): JsonResponse
    {
        $offer = Offer::with('services')->find($id);
        if (! $offer) {
            return response()->json(['message' => 'Offer not found.'], 404);
        }

        $next = $offer->status === 'active' ? 'inactive' : 'active';
        if ($next === 'active' && $offer->services->contains(fn ($s) => $s->status !== 'active')) {
            return response()->json(['message' => 'This offer includes a service that is no longer active. Edit the offer first.'], 422);
        }
        $offer->update(['status' => $next]);
        $this->audit('update', ($next === 'active' ? 'Activated' : 'Paused') . " offer “{$offer->name}”", $offer);

        return response()->json([
            'message' => $next === 'active' ? "“{$offer->name}” is active." : "“{$offer->name}” is paused.",
            'offer'   => $this->payload($offer->fresh('services')),
        ]);
    }

    public function destroy($id): JsonResponse
    {
        $offer = Offer::find($id);
        if (! $offer) {
            return response()->json(['message' => 'Offer not found.'], 404);
        }
        $name = $offer->name;
        $image = $offer->image;
        $offer->delete();
        UploadedImage::forget($image);
        $this->audit('delete', "Deleted offer “{$name}”", null, ['offer_id' => (int) $id]);

        return response()->json(['message' => "Offer “{$name}” deleted."]);
    }

    /** @return array{offer: array<string, mixed>, service_ids: array<int, int>} */
    private function validated(Request $request, ?Offer $offer = null): array
    {
        $request->merge([
            'name'        => is_string($request->name) ? preg_replace('/\s+/u', ' ', trim($request->name)) : $request->name,
            'description' => is_string($request->description) ? trim($request->description) : $request->description,
            'image'       => is_string($request->image) && trim($request->image) !== '' ? trim($request->image) : null,
        ]);

        $existing = $offer ? $offer->services->pluck('id')->all() : [];
        $validated = $request->validate([
            'name'             => ['required', 'string', 'min:3', 'max:120', Rule::unique('offers', 'name')->ignore($offer?->id)],
            'description'      => ['required', 'string', 'min:10', 'max:500'],
            'image'            => ['nullable', 'string', 'max:2048', 'regex:/^(https?:\/\/|\/storage\/)/i'],
            'service_ids'      => ['required', 'array', 'min:2', 'max:10'],
            'service_ids.*'    => ['integer', 'distinct', Rule::exists('services', 'id')],
            'discount_percent' => ['required', 'integer', 'min:1', 'max:90'],
            'valid_from'       => ['required', 'date_format:Y-m-d', $offer ? 'nullable' : 'after_or_equal:today'],
            'valid_to'         => ['required', 'date_format:Y-m-d', 'after_or_equal:valid_from', 'after_or_equal:today'],
            'status'           => ['required', 'in:active,inactive'],
        ], [
            'name.unique'               => 'An offer with this name already exists.',
            'image.regex'               => 'Upload a photo or paste a link that starts with https://.',
            'description.min'           => 'Please describe the offer in at least 10 characters.',
            'service_ids.required'      => 'Choose at least 2 services.',
            'service_ids.min'           => 'Choose at least 2 services.',
            'service_ids.max'           => 'An offer can include at most 10 services.',
            'discount_percent.min'      => 'The discount must be at least 1%.',
            'discount_percent.max'      => 'The discount can be at most 90%.',
            'valid_from.after_or_equal' => 'The start date cannot be in the past.',
            'valid_to.after_or_equal'   => 'The end date must be today or later, and not before the start date.',
        ]);

        // New services must be bookable; services already in an existing offer may stay.
        $inactive = Service::whereIn('id', $validated['service_ids'])->where('status', '!=', 'active')
            ->whereNotIn('id', $existing)->pluck('name');
        if ($inactive->isNotEmpty()) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'service_ids' => ['Inactive services cannot be added: ' . $inactive->implode(', ') . '.'],
            ]);
        }

        return [
            'offer'       => collect($validated)->except('service_ids')->all(),
            'service_ids' => array_values(array_unique(array_map('intval', $validated['service_ids']))),
        ];
    }

    private function payload(Offer $o): array
    {
        return [
            'id'               => $o->id,
            'name'             => $o->name,
            'description'      => $o->description,
            'image'            => $o->image,
            'discount_percent' => $o->discount_percent,
            'valid_from'       => Carbon::parse($o->valid_from)->toDateString(),
            'valid_to'         => Carbon::parse($o->valid_to)->toDateString(),
            'status'           => $o->status,
            'state'            => $o->state(),
            'original_price'   => $o->originalPrice(),
            'bundle_price'     => $o->bundlePrice(),
            'total_duration'   => (int) $o->services->sum('duration'),
            'services'         => $o->services->sortBy('name')->values()->map(fn ($s) => [
                'id' => $s->id, 'name' => $s->name, 'category' => $s->category,
                'price' => (float) $s->price, 'duration' => (int) $s->duration, 'status' => $s->status,
            ])->all(),
        ];
    }

    private function audit(string $action, string $detail, ?Offer $offer, array $meta = []): void
    {
        AuditLog::log($action, 'Offer', $detail, [
            'actor'      => auth()->user()->name ?? 'Admin',
            'actor_role' => 'admin',
            'module'     => 'Service Maintenance',
            'severity'   => $action === 'delete' ? 'warning' : 'info',
            'metadata'   => $meta + ($offer ? ['offer_id' => $offer->id] : []),
        ]);
    }
}
