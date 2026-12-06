<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureUserHasRole
{
    /**
     * Restrict the request to the given application roles.
     *
     * @param  Closure(Request): (Response)  $next
     */
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $user = $request->user();

        if ($user === null) {
            throw new ApiException('Sesi autentikasi tidak valid.', 'UNAUTHENTICATED', 401);
        }

        if ($roles !== [] && ! $user->hasRole(...$roles)) {
            throw ApiException::forbidden(
                'Anda tidak memiliki hak akses untuk melakukan tindakan ini.',
                'ROLE_FORBIDDEN',
            );
        }

        return $next($request);
    }
}
