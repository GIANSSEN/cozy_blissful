<?php

namespace App\Http\Resources\Inventory;

use App\Models\Supplier;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Supplier */
class SupplierResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id'             => $this->id,
            'name'           => $this->name,
            'contact_person' => $this->contact_person,
            'phone'          => $this->phone,
            'email'          => $this->email,
            'address'        => $this->address,
            'lead_time_days' => (int) $this->lead_time_days,
            'notes'          => $this->notes,
            'is_active'      => (bool) $this->is_active,
            'items_count'    => $this->items_count ?? null,
            'open_po_count'  => $this->open_po_count ?? null,
            'last_delivery_at' => $this->last_delivery_at ?? null,
        ];
    }
}
