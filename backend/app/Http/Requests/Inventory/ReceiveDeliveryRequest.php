<?php

namespace App\Http\Requests\Inventory;

use App\Models\InventoryItem;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class ReceiveDeliveryRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $this->merge(['delivery_receipt_no' => trim((string) $this->input('delivery_receipt_no'))]);
    }

    public function rules(): array
    {
        return [
            'supplier_id'          => ['required_without:purchase_order_id', 'nullable', 'integer', Rule::exists('suppliers', 'id')->whereNull('deleted_at')],
            'purchase_order_id'    => ['nullable', 'integer', Rule::exists('purchase_orders', 'id')],
            'delivery_receipt_no'  => ['required', 'string', 'max:60'],
            'received_at'          => ['nullable', 'date', 'before_or_equal:now'],
            'notes'                => ['nullable', 'string', 'max:2000'],
            'lines'                => ['required', 'array', 'min:1', 'max:200'],
            'lines.*.item_id'      => ['required', 'integer', Rule::exists('inventory_items', 'id')->whereNull('deleted_at')],
            'lines.*.purchase_order_line_id' => ['nullable', 'integer', Rule::exists('purchase_order_lines', 'id')],
            'lines.*.qty_received' => ['required', 'numeric', 'gt:0', 'max:1000000'],
            'lines.*.unit_cost'    => ['required', 'numeric', 'min:0', 'max:10000000'],
            'lines.*.batch_no'     => ['nullable', 'string', 'max:60'],
            'lines.*.expiry_date'  => ['nullable', 'date', 'after:today'],
            'lines.*.over_delivery_reason' => ['nullable', 'string', 'max:300'],
        ];
    }

    public function messages(): array
    {
        return [
            'delivery_receipt_no.required' => "Enter the supplier's delivery receipt (DR) number.",
            'supplier_id.required_without' => 'Choose the supplier (or a purchase order).',
            'lines.required'               => 'Add at least one item.',
            'lines.*.qty_received.gt'      => 'The quantity must be more than 0.',
            'lines.*.expiry_date.after'    => 'The expiry date must be in the future — do not receive expired stock.',
            'received_at.before_or_equal'  => 'The received date cannot be in the future.',
        ];
    }

    /** Items that track expiry need a batch number and an expiry date on every line. */
    public function after(): array
    {
        return [
            function (Validator $validator) {
                $lines = (array) $this->input('lines', []);
                $ids = collect($lines)->pluck('item_id')->filter()->unique()->all();
                $tracked = InventoryItem::whereIn('id', $ids)->where('track_expiry', true)->pluck('name', 'id');

                foreach ($lines as $i => $line) {
                    $name = $tracked[$line['item_id'] ?? 0] ?? null;
                    if ($name === null) {
                        continue;
                    }
                    if (trim((string) ($line['batch_no'] ?? '')) === '') {
                        $validator->errors()->add("lines.{$i}.batch_no", "{$name} tracks expiry — enter its batch / lot number.");
                    }
                    if (empty($line['expiry_date'])) {
                        $validator->errors()->add("lines.{$i}.expiry_date", "{$name} tracks expiry — enter its expiry date.");
                    }
                }
            },
        ];
    }
}
