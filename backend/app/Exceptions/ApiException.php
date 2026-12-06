<?php

namespace App\Exceptions;

use App\Support\ApiResponse;
use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

class ApiException extends RuntimeException implements ShouldntReport
{
    /**
     * @param  array<string, mixed>  $extra
     */
    public function __construct(
        string $message,
        public readonly string $errorCode = 'API_ERROR',
        public readonly int $statusCode = 422,
        public readonly array $extra = [],
    ) {
        parent::__construct($message);
    }

    public static function conflict(string $message, string $errorCode = 'CONFLICT'): self
    {
        return new self($message, $errorCode, 409);
    }

    public static function unprocessable(string $message, string $errorCode = 'BUSINESS_RULE_VIOLATION'): self
    {
        return new self($message, $errorCode, 422);
    }

    public static function notFound(string $message, string $errorCode = 'NOT_FOUND'): self
    {
        return new self($message, $errorCode, 404);
    }

    public static function forbidden(string $message, string $errorCode = 'FORBIDDEN'): self
    {
        return new self($message, $errorCode, 403);
    }

    public function render(Request $request): JsonResponse
    {
        return ApiResponse::error(
            $this->errorCode,
            $this->getMessage(),
            $this->statusCode,
            $this->extra,
        );
    }
}
