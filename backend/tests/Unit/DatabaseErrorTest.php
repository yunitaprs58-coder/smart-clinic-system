<?php

namespace Tests\Unit;

use App\Support\DatabaseError;
use Illuminate\Database\QueryException;
use PDOException;
use PHPUnit\Framework\TestCase;

class DatabaseErrorTest extends TestCase
{
    public function test_duplicate_entry_is_classified_as_a_duplicate(): void
    {
        $exception = $this->makeQueryException(
            '23000',
            1062,
            "SQLSTATE[23000]: Integrity constraint violation: 1062 Duplicate entry '13' for key 'appointments.doctor_schedule_id'",
        );

        $this->assertTrue(DatabaseError::isDuplicate($exception));
        $this->assertFalse(DatabaseError::isLockConflict($exception));
    }

    public function test_deadlock_is_classified_as_a_lock_conflict(): void
    {
        $exception = $this->makeQueryException(
            '40001',
            1213,
            'SQLSTATE[40001]: Serialization failure: 1213 Deadlock found when trying to get lock; try restarting transaction',
        );

        $this->assertTrue(DatabaseError::isLockConflict($exception));
        $this->assertFalse(DatabaseError::isDuplicate($exception));
    }

    public function test_lock_wait_timeout_is_classified_as_a_lock_conflict(): void
    {
        $exception = $this->makeQueryException(
            'HY000',
            1205,
            'SQLSTATE[HY000]: General error: 1205 Lock wait timeout exceeded; try restarting transaction',
        );

        $this->assertTrue(DatabaseError::isLockConflict($exception));
        $this->assertFalse(DatabaseError::isDuplicate($exception));
    }

    public function test_unrelated_database_error_is_not_a_conflict(): void
    {
        $exception = $this->makeQueryException(
            '42S02',
            1146,
            "SQLSTATE[42S02]: Base table or view not found: 1146 Table 'smart_clinic.appointments' doesn't exist",
        );

        $this->assertFalse(DatabaseError::isDuplicate($exception));
        $this->assertFalse(DatabaseError::isLockConflict($exception));
    }

    /**
     * Build a QueryException whose previous PDOException carries the SQLSTATE,
     * MySQL driver code, and error info exactly like a real failed query.
     */
    private function makeQueryException(string $sqlState, int $driverCode, string $message): QueryException
    {
        $previous = new class($sqlState, $driverCode, $message) extends PDOException
        {
            public function __construct(string $sqlState, int $driverCode, string $message)
            {
                parent::__construct($message);

                $this->code = $sqlState;
                $this->errorInfo = [$sqlState, $driverCode, $message];
            }
        };

        return new QueryException('mysql', 'insert into appointments ...', [], $previous);
    }
}
