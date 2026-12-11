<?php

namespace App\Http\Requests\Inventory;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class PurchaseOrderRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'supplier_id'         => ['required', 'integer', Rule::exists('suppliers', 'id')->whereNull('deleted_at')->where('is_active', true)],
            'expected_date'       => ['nullable', 'date', 'after_or_equal:today'],
            'notes'               => ['nullable', 'string', 'max:2000'],
            'lines'               => ['required', 'array', 'min:1', 'max:200'],
            'lines.*.item_id'     => ['required', 'integer', 'distinct', Rule::exists('inventory_items', 'id')->whereNull('deleted_at')],
            'lines.*.qty_ordered' => ['required', 'numeric', 'gt:0', 'max:1000000'],
            'lines.*.unit_cost'   => ['required', 'numeric', 'min:0', 'max:10000000'],
        ];
    }

    public function messages(): array
    {
        return [
            'supplier_id.exists'          => 'Choose an active supplier.',
            'lines.required'              => 'Add at least one item.',
            'lines.min'                   => 'Add at least one item.',
            'lines.*.item_id.distinct'    => 'Each item can be on the order only once.',
            'lines.*.qty_ordered.gt'      => 'The quantity must be more than 0.',
        ];
    }
}
