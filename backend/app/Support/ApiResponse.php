<?php

namespace App\Support;

use Illuminate\Http\JsonResponse;

final class ApiResponse
{
    /**
     * Build a consistent success response.
     *
     * @param  array<string, mixed>  $extra
     */
    public static function success(
        mixed $data = null,
        string $message = 'Permintaan berhasil diproses.',
        int $status = 200,
        array $extra = [],
    ): JsonResponse {
        $payload = [
            'success' => true,
            'message' => $message,
        ];

        if ($data !== null) {
            $payload['data'] = $data;
        }

        return response()->json(array_merge($payload, $extra), $status);
    }

    /**
     * Build a consistent error response.
     *
     * @param  array<string, mixed>  $extra
     */
    public static function error(
        string $errorCode,
        string $message,
        int $status,
        array $extra = [],
    ): JsonResponse {
        return response()->json(array_merge([
            'success' => false,
            'error_code' => $errorCode,
            'message' => $message,
        ], $extra), $status);
    }
}
