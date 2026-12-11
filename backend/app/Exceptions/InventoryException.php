<?php

namespace App\Exceptions;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * A stock operation that cannot be done as asked (not enough stock, a locked
 * count, a missing reason …). Rendered as a 422 with a message the user can act on.
 */
class InventoryException extends RuntimeException
{
    public function __construct(string $message, private readonly ?string $field = null)
    {
        parent::__construct($message);
    }

    public function render(): JsonResponse
    {
        return response()->json([
            'message' => $this->getMessage(),
            'errors'  => [$this->field ?? 'inventory' => [$this->getMessage()]],
        ], 422);
    }
}
