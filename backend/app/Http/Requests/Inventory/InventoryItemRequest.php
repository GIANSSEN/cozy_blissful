<?php

namespace App\Http\Requests\Inventory;

use App\Models\InventoryItem;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class InventoryItemRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true; // route middleware checks the permission
    }

    protected function prepareForValidation(): void
    {
        $this->merge([
            'sku'  => strtoupper(trim((string) $this->input('sku'))),
            'name' => trim((string) $this->input('name')),
        ]);
    }

    public function rules(): array
    {
        $item = $this->route('item');
        $retail = in_array($this->input('type'), ['retail', 'both'], true);

        return [
            'sku'                 => ['required', 'string', 'max:40', 'regex:/^[A-Z0-9][A-Z0-9\-_.]*$/', Rule::unique('inventory_items', 'sku')->ignore($item?->id)],
            'name'                => ['required', 'string', 'min:2', 'max:150'],
            'category'            => ['required', Rule::in(InventoryItem::CATEGORIES)],
            'type'                => ['required', Rule::in(InventoryItem::TYPES)],
            'usage_unit'          => ['required', Rule::in(InventoryItem::USAGE_UNITS)],
            'purchase_unit'       => ['required', 'string', 'max:40'],
            'units_per_purchase'  => ['required', 'numeric', 'gt:0', 'max:1000000'],
            'selling_price'       => [$retail ? 'required' : 'nullable', 'numeric', 'min:0', 'max:1000000'],
            'reorder_point'       => ['required', 'numeric', 'min:0', 'max:100000000'],
            'par_level'           => ['required', 'numeric', 'min:0', 'max:100000000', 'gte:reorder_point'],
            'track_expiry'        => ['boolean'],
            'default_supplier_id' => ['nullable', 'integer', Rule::exists('suppliers', 'id')->whereNull('deleted_at')],
            'image_path'          => ['nullable', 'string', 'max:2048'],
            'is_active'           => ['boolean'],
        ];
    }

    public function messages(): array
    {
        return [
            'sku.regex'               => 'Use letters, numbers and dashes only (e.g. OIL-001).',
            'sku.unique'              => 'Another item already uses this SKU.',
            'units_per_purchase.gt'   => 'How many usage units come in one purchase unit? It must be more than 0.',
            'par_level.gte'           => 'The par level (full shelf) must be at least the reorder point.',
            'selling_price.required'  => 'Retail items need a selling price.',
        ];
    }

    /** Validated data with the selling price cleared for back-bar-only items. */
    public function itemData(): array
    {
        $data = $this->validated();
        if (($data['type'] ?? null) === 'backbar') {
            $data['selling_price'] = null;
        }

        return $data;
    }
}
