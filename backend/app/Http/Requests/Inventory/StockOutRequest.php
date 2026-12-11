<?php

namespace App\Http\Requests\Inventory;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Manual adjustment (signed quantity), write-off (waste | expired) and
 * return-to-supplier. A reason is always required.
 */
class StockOutRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $this->merge(['reason' => trim(strip_tags((string) $this->input('reason')))]);
    }

    public function rules(): array
    {
        $action = $this->route()?->getActionMethod();

        return match ($action) {
            'adjust' => [
                'direction'   => ['required', Rule::in(['in', 'out'])],
                'quantity'    => ['required', 'numeric', 'gt:0', 'max:100000000'],
                'reason'      => ['required', 'string', 'min:3', 'max:300'],
                'expiry_date' => ['nullable', 'date', 'after_or_equal:today'],
                'batch_no'    => ['nullable', 'string', 'max:60'],
            ],
            'writeOff' => [
                'type'     => ['required', Rule::in(['waste', 'expired'])],
                'quantity' => ['required', 'numeric', 'gt:0', 'max:100000000'],
                'reason'   => ['required', 'string', 'min:3', 'max:300'],
            ],
            default => [
                'quantity' => ['required', 'numeric', 'gt:0', 'max:100000000'],
                'reason'   => ['required', 'string', 'min:3', 'max:300'],
            ],
        };
    }

    public function messages(): array
    {
        return [
            'reason.required' => 'Please give a reason — it is kept in the stock history.',
            'reason.min'      => 'Please write a short reason (at least 3 characters).',
            'quantity.gt'     => 'The quantity must be more than 0.',
        ];
    }
}
