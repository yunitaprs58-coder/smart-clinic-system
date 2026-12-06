<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Doctor;
use App\Models\DoctorSchedule;
use App\Support\DatabaseError;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

class ScheduleService
{
    /**
     * @param  array<string, mixed>  $filters
     */
    public function paginate(array $filters = []): LengthAwarePaginator
    {
        $perPage = max(1, min((int) ($filters['per_page'] ?? 50), 100));

        return DoctorSchedule::query()
            ->with('doctor')
            ->when($filters['doctor_id'] ?? null, fn ($query, $doctorId) => $query->where('doctor_id', $doctorId))
            ->when($filters['date'] ?? null, fn ($query, $date) => $query->whereDate('schedule_date', $date))
            ->when($filters['from'] ?? null, fn ($query, $from) => $query->whereDate('schedule_date', '>=', $from))
            ->when($filters['to'] ?? null, fn ($query, $to) => $query->whereDate('schedule_date', '<=', $to))
            ->when($filters['status'] ?? null, fn ($query, $status) => $query->where('status', $status))
            ->when(
                $filters['specialization'] ?? null,
                fn ($query, $specialization) => $query->whereHas(
                    'doctor',
                    fn ($doctorQuery) => $doctorQuery->where('specialization', $specialization),
                ),
            )
            ->orderBy('schedule_date')
            ->orderBy('start_time')
            ->orderBy('id')
            ->paginate($perPage);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function create(array $data): DoctorSchedule
    {
        if (! Doctor::query()->whereKey($data['doctor_id'])->exists()) {
            throw ApiException::notFound(
                'Dokter tidak ditemukan.',
                'DOCTOR_NOT_FOUND',
            );
        }

        try {
            return DoctorSchedule::query()->create([
                'doctor_id' => $data['doctor_id'],
                'schedule_date' => $data['schedule_date'],
                'start_time' => $data['start_time'],
                'end_time' => $data['end_time'],
                'status' => $data['status'] ?? DoctorSchedule::STATUS_AVAILABLE,
            ])->load('doctor');
        } catch (QueryException $exception) {
            if (DatabaseError::isDuplicate($exception)) {
                throw ApiException::conflict(
                    'Slot jadwal dokter pada tanggal dan jam tersebut sudah ada.',
                    'SCHEDULE_SLOT_DUPLICATE',
                );
            }

            throw $exception;
        }
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function update(DoctorSchedule $schedule, array $data): DoctorSchedule
    {
        if (array_key_exists('doctor_id', $data) && ! Doctor::query()->whereKey($data['doctor_id'])->exists()) {
            throw ApiException::notFound(
                'Dokter tidak ditemukan.',
                'DOCTOR_NOT_FOUND',
            );
        }

        try {
            return DB::transaction(function () use ($schedule, $data): DoctorSchedule {
                $lockedSchedule = DoctorSchedule::query()
                    ->whereKey($schedule->getKey())
                    ->lockForUpdate()
                    ->firstOrFail();

                if ($lockedSchedule->status === DoctorSchedule::STATUS_BOOKED) {
                    throw ApiException::conflict(
                        'Jadwal yang sudah dibooking tidak dapat diubah sebelum reservasi dibatalkan.',
                        'SCHEDULE_ALREADY_BOOKED',
                    );
                }

                $lockedSchedule->fill($data);
                $lockedSchedule->save();

                return $lockedSchedule->refresh()->load('doctor');
            });
        } catch (QueryException $exception) {
            if (DatabaseError::isDuplicate($exception)) {
                throw ApiException::conflict(
                    'Slot jadwal dokter pada tanggal dan jam tersebut sudah ada.',
                    'SCHEDULE_SLOT_DUPLICATE',
                );
            }

            throw $exception;
        }
    }

    public function delete(DoctorSchedule $schedule): void
    {
        DB::transaction(function () use ($schedule): void {
            $lockedSchedule = DoctorSchedule::query()
                ->whereKey($schedule->getKey())
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedSchedule->appointment()->exists() || $lockedSchedule->status === DoctorSchedule::STATUS_BOOKED) {
                throw ApiException::conflict(
                    'Jadwal yang sudah memiliki reservasi tidak dapat dihapus.',
                    'SCHEDULE_HAS_APPOINTMENT',
                );
            }

            $lockedSchedule->delete();
        });
    }
}
