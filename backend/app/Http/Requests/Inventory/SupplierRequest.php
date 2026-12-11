<?php

namespace App\Http\Requests\Inventory;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class SupplierRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $this->merge(['name' => trim((string) $this->input('name'))]);
    }

    public function rules(): array
    {
        $supplier = $this->route('supplier');

        return [
            'name'           => ['required', 'string', 'min:2', 'max:150', Rule::unique('suppliers', 'name')->ignore($supplier?->id)->whereNull('deleted_at')],
            'contact_person' => ['nullable', 'string', 'max:120'],
            'phone'          => ['nullable', 'string', 'max:40', 'regex:/^[0-9+()\-\s]{7,40}$/'],
            'email'          => ['nullable', 'email', 'max:150'],
            'address'        => ['nullable', 'string', 'max:300'],
            'lead_time_days' => ['required', 'integer', 'min:0', 'max:365'],
            'notes'          => ['nullable', 'string', 'max:2000'],
            'is_active'      => ['boolean'],
        ];
    }

    public function messages(): array
    {
        return [
            'name.unique' => 'A supplier with this name already exists.',
            'phone.regex' => 'Enter a valid phone number (digits, spaces, + and dashes).',
        ];
    }
}
