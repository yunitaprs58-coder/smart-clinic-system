<?php

use App\Http\Middleware\EnsureUserHasRole;
use App\Support\ApiResponse;
use App\Support\DatabaseError;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias([
            'role' => EnsureUserHasRole::class,
        ]);

        // API clients always receive a JSON 401 instead of a login redirect.
        $middleware->redirectGuestsTo(
            fn (Request $request) => $request->is('api/*') ? null : '/',
        );
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );

        $exceptions->render(function (ValidationException $exception, Request $request) {
            if (! $request->is('api/*')) {
                return null;
            }

            return ApiResponse::error(
                'VALIDATION_ERROR',
                'Data yang dikirim tidak valid.',
                422,
                ['errors' => $exception->errors()],
            );
        });

        $exceptions->render(function (AuthenticationException $exception, Request $request) {
            if (! $request->is('api/*')) {
                return null;
            }

            return ApiResponse::error(
                'UNAUTHENTICATED',
                'Token autentikasi tidak valid atau tidak tersedia.',
                401,
            );
        });

        $exceptions->render(function (AuthorizationException $exception, Request $request) {
            if (! $request->is('api/*')) {
                return null;
            }

            return ApiResponse::error(
                'FORBIDDEN',
                $exception->getMessage() ?: 'Anda tidak memiliki hak akses untuk tindakan ini.',
                403,
            );
        });

        $exceptions->render(function (AccessDeniedHttpException $exception, Request $request) {
            if (! $request->is('api/*')) {
                return null;
            }

            return ApiResponse::error(
                'FORBIDDEN',
                $exception->getMessage() ?: 'Anda tidak memiliki hak akses untuk tindakan ini.',
                403,
            );
        });

        $exceptions->render(function (ModelNotFoundException|NotFoundHttpException $exception, Request $request) {
            if (! $request->is('api/*')) {
                return null;
            }

            return ApiResponse::error(
                'NOT_FOUND',
                'Data yang diminta tidak ditemukan.',
                404,
            );
        });

        $exceptions->render(function (ThrottleRequestsException $exception, Request $request) {
            if (! $request->is('api/*')) {
                return null;
            }

            return ApiResponse::error(
                'TOO_MANY_REQUESTS',
                'Terlalu banyak permintaan. Silakan coba lagi beberapa saat lagi.',
                429,
            );
        });

        $exceptions->render(function (QueryException $exception, Request $request) {
            if (! $request->is('api/*')) {
                return null;
            }

            if (DatabaseError::isDuplicate($exception)) {
                return ApiResponse::error(
                    'DATABASE_CONFLICT',
                    'Data yang dikirim melanggar aturan keunikan database.',
                    409,
                );
            }

            if (DatabaseError::isLockConflict($exception)) {
                return ApiResponse::error(
                    'DATABASE_LOCK_CONFLICT',
                    'Terjadi konflik penguncian data. Silakan coba lagi.',
                    409,
                );
            }

            return ApiResponse::error(
                'DATABASE_ERROR',
                'Terjadi kesalahan pada database.',
                500,
            );
        });

        $exceptions->render(function (HttpExceptionInterface $exception, Request $request) {
            if (! $request->is('api/*')) {
                return null;
            }

            $status = $exception->getStatusCode();

            return ApiResponse::error(
                'HTTP_'.$status,
                $exception->getMessage() ?: 'Permintaan tidak dapat diproses.',
                $status,
            );
        });

        $exceptions->render(function (Throwable $exception, Request $request) {
            if (! $request->is('api/*')) {
                return null;
            }

            return ApiResponse::error(
                'SERVER_ERROR',
                'Terjadi kesalahan tak terduga pada server.',
                500,
            );
        });
    })->create();
