<?php

namespace App\Http\Requests\Inventory;

use Illuminate\Foundation\Http\FormRequest;

class StockCountLinesRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'lines'               => ['required', 'array', 'min:1', 'max:1000'],
            'lines.*.id'          => ['required', 'integer', 'distinct'],
            'lines.*.counted_qty' => ['present', 'nullable', 'numeric', 'min:0', 'max:100000000'],
            'lines.*.reason'      => ['nullable', 'string', 'max:300'],
            'notes'               => ['nullable', 'string', 'max:2000'],
        ];
    }

    public function messages(): array
    {
        return [
            'lines.*.counted_qty.min'     => 'A counted quantity cannot be negative.',
            'lines.*.counted_qty.numeric' => 'Enter a number.',
        ];
    }
}
