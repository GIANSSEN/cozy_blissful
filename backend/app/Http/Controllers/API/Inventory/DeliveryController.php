<?php

namespace App\Http\Controllers\API\Inventory;

use App\Exceptions\InventoryException;
use App\Http\Requests\Inventory\ReceiveDeliveryRequest;
use App\Http\Resources\Inventory\DeliveryResource;
use App\Models\Delivery;
use App\Models\DeliveryLine;
use App\Models\PurchaseOrder;
use App\Models\PurchaseOrderLine;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class DeliveryController extends InventoryController
{
    private const EPSILON = 0.0005;

    public function index(Request $request): JsonResponse
    {
        $request->validate([
            'supplier_id' => ['nullable', 'integer'],
            'search'      => ['nullable', 'string', 'max:60'],
            'from'        => ['nullable', 'date'],
            'to'          => ['nullable', 'date', 'after_or_equal:from'],
        ]);
        $tz = config('inventory.timezone');

        $page = Delivery::query()
            ->select('deliveries.*')
            ->selectSub('SELECT COALESCE(SUM(qty_received * unit_cost), 0) FROM delivery_lines WHERE delivery_lines.delivery_id = deliveries.id', 'total')
            ->with(['supplier:id,name', 'purchaseOrder:id,po_number', 'receiver:id,name'])
            ->withCount('lines')
            ->when($request->filled('supplier_id'), fn ($q) => $q->where('supplier_id', $request->integer('supplier_id')))
            ->when($request->filled('search'), fn ($q) => $q->where(fn ($w) => $w
                ->whereRaw('LOWER(delivery_no) LIKE ?', [$this->like($request->search)])
                ->orWhereRaw('LOWER(delivery_receipt_no) LIKE ?', [$this->like($request->search)])))
            ->when($request->filled('from'), fn ($q) => $q->where('received_at', '>=', Carbon::parse($request->from, $tz)->startOfDay()->utc()))
            ->when($request->filled('to'), fn ($q) => $q->where('received_at', '<', Carbon::parse($request->to, $tz)->addDay()->startOfDay()->utc()))
            ->orderByDesc('received_at')->orderByDesc('id')
            ->paginate($this->perPage($request));

        return response()->json([
            'data' => DeliveryResource::collection($page->items()),
            'meta' => $this->meta($page),
        ]);
    }

    public function show(Delivery $delivery): JsonResponse
    {
        $delivery->load(['supplier', 'purchaseOrder:id,po_number', 'receiver:id,name', 'lines.item']);

        return response()->json(['delivery' => new DeliveryResource($delivery)]);
    }

    /**
     * Receives a delivery, with or without a purchase order. Each line becomes
     * a batch through InventoryService::receive(); the purchase order's
     * received quantities and status follow automatically. Over-delivery
     * against a PO line needs a reason.
     */
    public function store(ReceiveDeliveryRequest $request): JsonResponse
    {
        $user = $this->actor($request);

        $delivery = DB::transaction(function () use ($request, $user) {
            $po = null;
            $supplierId = $request->integer('supplier_id') ?: null;

            if ($request->filled('purchase_order_id')) {
                /** @var PurchaseOrder $po */
                $po = PurchaseOrder::whereKey($request->integer('purchase_order_id'))->lockForUpdate()->firstOrFail();
                if (! in_array($po->status, ['ordered', 'partially_received'], true)) {
                    throw new InventoryException(match ($po->status) {
                        'draft'     => "{$po->po_number} is still a draft — place the order first.",
                        'received'  => "{$po->po_number} was already fully received.",
                        default     => "{$po->po_number} was cancelled.",
                    }, 'purchase_order_id');
                }
                if ($supplierId && $supplierId !== $po->supplier_id) {
                    throw new InventoryException("The supplier does not match {$po->po_number}.", 'supplier_id');
                }
                $supplierId = $po->supplier_id;
            }

            $dr = trim((string) $request->delivery_receipt_no);
            if (Delivery::where('supplier_id', $supplierId)->whereRaw('LOWER(delivery_receipt_no) = ?', [mb_strtolower($dr)])->exists()) {
                throw new InventoryException("DR {$dr} from this supplier was already received.", 'delivery_receipt_no');
            }

            $poLines = $po ? PurchaseOrderLine::where('purchase_order_id', $po->id)->lockForUpdate()->get()->keyBy('id') : collect();

            $delivery = Delivery::create([
                'delivery_no'         => $this->nextNumber('DLV', 'deliveries', 'delivery_no'),
                'supplier_id'         => $supplierId,
                'purchase_order_id'   => $po?->id,
                'delivery_receipt_no' => $dr,
                'received_at'         => $request->filled('received_at') ? Carbon::parse($request->received_at) : now(),
                'received_by'         => $user?->id,
                'notes'               => $request->notes,
            ]);

            $errors = [];
            foreach ($request->validated('lines') as $i => $data) {
                $qty = round((float) $data['qty_received'], 3);
                $poLine = null;
                if ($po) {
                    $poLine = ! empty($data['purchase_order_line_id'])
                        ? $poLines->get((int) $data['purchase_order_line_id'])
                        : $poLines->first(fn ($l) => $l->item_id === (int) $data['item_id']);
                    if (! empty($data['purchase_order_line_id']) && (! $poLine || $poLine->item_id !== (int) $data['item_id'])) {
                        $errors["lines.{$i}.purchase_order_line_id"] = ['This line does not belong to the purchase order.'];
                        continue;
                    }
                    if ($poLine && ((float) $poLine->qty_received + $qty) - (float) $poLine->qty_ordered > self::EPSILON
                        && trim((string) ($data['over_delivery_reason'] ?? '')) === '') {
                        $errors["lines.{$i}.over_delivery_reason"] = ['More than ordered — please give a reason for the extra quantity.'];
                        continue;
                    }
                }

                $line = DeliveryLine::create([
                    'delivery_id'            => $delivery->id,
                    'item_id'                => (int) $data['item_id'],
                    'purchase_order_line_id' => $poLine?->id,
                    'qty_received'           => $qty,
                    'unit_cost'              => round((float) $data['unit_cost'], 4),
                    'batch_no'               => trim((string) ($data['batch_no'] ?? '')) ?: null,
                    'expiry_date'            => $data['expiry_date'] ?? null,
                    'over_delivery_reason'   => trim((string) ($data['over_delivery_reason'] ?? '')) ?: null,
                ]);
                $line->setRelation('delivery', $delivery);

                if ($poLine) {
                    $poLine->qty_received = round((float) $poLine->qty_received + $qty, 3);
                    $poLine->save();
                }

                $this->inventory->receive($line, $user);
            }

            if ($errors) {
                throw ValidationException::withMessages($errors); // rolls the whole delivery back
            }

            if ($po) {
                $this->refreshPoStatus($po, $poLines);
            }

            return $delivery;
        });

        return response()->json([
            'message'  => "{$delivery->delivery_no} was received and the stock is updated.",
            'delivery' => new DeliveryResource($delivery->load(['supplier', 'purchaseOrder:id,po_number', 'receiver:id,name', 'lines.item'])),
        ], 201);
    }

    private function refreshPoStatus(PurchaseOrder $po, $lines): void
    {
        $allIn = $lines->every(fn (PurchaseOrderLine $l) => $l->remaining() <= self::EPSILON);
        $anyIn = $lines->contains(fn (PurchaseOrderLine $l) => (float) $l->qty_received > self::EPSILON);
        $status = $allIn ? 'received' : ($anyIn ? 'partially_received' : $po->status);
        if ($status !== $po->status) {
            $po->update(['status' => $status]);
        }
    }
}
