<?php

/*
| Inventory API. Mounted twice by routes/api.php — under /api/admin/inventory
| (role:admin) and /api/staff/inventory (role:staff) — behind
| `inventory.enabled`. Every route names the permissions that may use it;
| admins always pass. Stock movements have no update or delete route, ever.
*/

use App\Http\Controllers\API\Inventory\DeliveryController;
use App\Http\Controllers\API\Inventory\InventoryItemController;
use App\Http\Controllers\API\Inventory\InventoryReportController;
use App\Http\Controllers\API\Inventory\PurchaseOrderController;
use App\Http\Controllers\API\Inventory\ServiceRecipeController;
use App\Http\Controllers\API\Inventory\StockCountController;
use App\Http\Controllers\API\Inventory\SupplierController;
use Illuminate\Support\Facades\Route;

$view     = 'can.any:view-inventory';
$see      = 'can.any:view-inventory,receive-deliveries,manage-inventory,manage-suppliers';
$manage   = 'can.any:manage-inventory';
$receive  = 'can.any:receive-deliveries,manage-inventory';
$supplier = 'can.any:manage-suppliers';
$approve  = 'can.any:approve-stock-counts';
$reports  = 'can.any:view-inventory-reports';

// Lookups + KPIs
Route::get('/options', [InventoryItemController::class, 'options'])->middleware($see);
Route::get('/summary', [InventoryItemController::class, 'summary'])->middleware($view);

// Items, batches, movements
Route::get('/items', [InventoryItemController::class, 'index'])->middleware($see);
Route::post('/items', [InventoryItemController::class, 'store'])->middleware($manage);
Route::get('/items/{item}', [InventoryItemController::class, 'show'])->middleware($view);
Route::put('/items/{item}', [InventoryItemController::class, 'update'])->middleware($manage);
Route::post('/items/{item}/toggle-status', [InventoryItemController::class, 'toggleStatus'])->middleware($manage);
Route::get('/items/{item}/movements', [InventoryItemController::class, 'movements'])->middleware($view);
Route::post('/items/{item}/adjust', [InventoryItemController::class, 'adjust'])->middleware($manage);
Route::post('/batches/{batch}/write-off', [InventoryItemController::class, 'writeOff'])->middleware($manage);
Route::post('/batches/{batch}/return', [InventoryItemController::class, 'returnToSupplier'])->middleware($manage);

// Suppliers
Route::get('/suppliers', [SupplierController::class, 'index'])->middleware($see);
Route::post('/suppliers', [SupplierController::class, 'store'])->middleware($supplier);
Route::put('/suppliers/{supplier}', [SupplierController::class, 'update'])->middleware($supplier);
Route::post('/suppliers/{supplier}/toggle-status', [SupplierController::class, 'toggleStatus'])->middleware($supplier);
Route::delete('/suppliers/{supplier}', [SupplierController::class, 'destroy'])->middleware($supplier);

// Purchase orders
Route::get('/purchase-orders', [PurchaseOrderController::class, 'index'])->middleware($see);
Route::get('/purchase-orders/low-stock', [PurchaseOrderController::class, 'lowStock'])->middleware($manage);
Route::post('/purchase-orders/from-low-stock', [PurchaseOrderController::class, 'fromLowStock'])->middleware($manage);
Route::post('/purchase-orders', [PurchaseOrderController::class, 'store'])->middleware($manage);
Route::get('/purchase-orders/{purchaseOrder}', [PurchaseOrderController::class, 'show'])->middleware($see);
Route::put('/purchase-orders/{purchaseOrder}', [PurchaseOrderController::class, 'update'])->middleware($manage);
Route::post('/purchase-orders/{purchaseOrder}/order', [PurchaseOrderController::class, 'markOrdered'])->middleware($manage);
Route::post('/purchase-orders/{purchaseOrder}/cancel', [PurchaseOrderController::class, 'cancel'])->middleware($manage);

// Deliveries (receiving)
Route::get('/deliveries', [DeliveryController::class, 'index'])->middleware($see);
Route::post('/deliveries', [DeliveryController::class, 'store'])->middleware($receive);
Route::get('/deliveries/{delivery}', [DeliveryController::class, 'show'])->middleware($see);

// Stock counts — anyone who can view inventory may count and submit; approving is separate.
Route::get('/stock-counts', [StockCountController::class, 'index'])->middleware($view);
Route::post('/stock-counts', [StockCountController::class, 'store'])->middleware($view);
Route::get('/stock-counts/{stockCount}', [StockCountController::class, 'show'])->middleware($view);
Route::put('/stock-counts/{stockCount}/lines', [StockCountController::class, 'saveLines'])->middleware($view);
Route::post('/stock-counts/{stockCount}/submit', [StockCountController::class, 'submit'])->middleware($view);
Route::post('/stock-counts/{stockCount}/approve', [StockCountController::class, 'approve'])->middleware($approve);
Route::post('/stock-counts/{stockCount}/cancel', [StockCountController::class, 'cancel'])->middleware('can.any:approve-stock-counts,manage-inventory');

// Service recipes
Route::get('/recipes', [ServiceRecipeController::class, 'index'])->middleware($view);
Route::get('/services/{service}/recipe', [ServiceRecipeController::class, 'show'])->middleware($view);
Route::put('/services/{service}/recipe', [ServiceRecipeController::class, 'upsert'])->middleware($manage);
Route::delete('/services/{service}/recipe/{line}', [ServiceRecipeController::class, 'destroy'])->middleware($manage);

// Reports (JSON, or CSV with ?format=csv)
Route::get('/reports/{report}', [InventoryReportController::class, 'show'])->middleware($reports)
    ->where('report', 'valuation|ledger|usage-variance|service-cost|low-stock|expiring|waste|supplier-deliveries');
