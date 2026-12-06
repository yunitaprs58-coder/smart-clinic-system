<?php

namespace App\Support;

use Illuminate\Database\QueryException;

final class DatabaseError
{
    public static function isDuplicate(QueryException $exception): bool
    {
        return (string) $exception->getCode() === '23000'
            || (int) ($exception->errorInfo[1] ?? 0) === 1062;
    }

    public static function isLockConflict(QueryException $exception): bool
    {
        $driverCode = (int) ($exception->errorInfo[1] ?? 0);
        $sqlState = (string) $exception->getCode();

        return in_array($driverCode, [1205, 1213], true)
            || in_array($sqlState, ['40001', '40P01'], true);
    }
}
