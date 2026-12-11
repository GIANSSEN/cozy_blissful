<?php

namespace App\Http\Requests\Inventory;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Replaces a service's recipe with the given lines (an empty list clears it).
 */
class RecipeRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'lines'                        => ['present', 'array', 'max:50'],
            'lines.*.item_id'              => ['required', 'integer', 'distinct', Rule::exists('inventory_items', 'id')->whereNull('deleted_at')],
            'lines.*.quantity_per_service' => ['required', 'numeric', 'gt:0', 'max:100000'],
            'lines.*.notes'                => ['nullable', 'string', 'max:300'],
        ];
    }

    public function messages(): array
    {
        return [
            'lines.*.item_id.distinct'        => 'Each product can be in the recipe only once.',
            'lines.*.quantity_per_service.gt' => 'The quantity must be more than 0.',
        ];
    }
}
