<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Exceptions\SlotAlreadyBookedException;
use App\Models\Appointment;
use App\Models\DoctorSchedule;
use App\Models\Patient;
use App\Models\User;
use App\Support\DatabaseError;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class AppointmentService
{
    /**
     * Book an available doctor slot inside a single ACID transaction.
     *
     * The schedule row is locked with SELECT ... FOR UPDATE before its status
     * is validated. Concurrent requests for the same slot therefore queue on
     * the row lock and only the first committed request can win.
     *
     * @throws SlotAlreadyBookedException
     */
    public function bookSlot(Patient $patient, int $doctorScheduleId, ?string $complaint = null): Appointment
    {
        try {
            return DB::transaction(function () use ($patient, $doctorScheduleId, $complaint): Appointment {
                $schedule = DoctorSchedule::query()
                    ->whereKey($doctorScheduleId)
                    ->lockForUpdate()
                    ->first();

                if ($schedule === null) {
                    throw ApiException::notFound(
                        'Jadwal dokter tidak ditemukan.',
                        'SCHEDULE_NOT_FOUND',
                    );
                }

                Log::info('appointment.slot_locked', [
                    'doctor_schedule_id' => $schedule->getKey(),
                    'patient_id' => $patient->getKey(),
                    'status' => $schedule->status,
                ]);

                if (! $schedule->isAvailable()) {
                    Log::warning('appointment.slot_rejected', [
                        'doctor_schedule_id' => $schedule->getKey(),
                        'patient_id' => $patient->getKey(),
                        'status' => $schedule->status,
                        'reason' => 'slot_not_available',
                    ]);

                    throw new SlotAlreadyBookedException($schedule);
                }

                $schedule->loadMissing('doctor');

                if ($schedule->doctor === null || ! $schedule->doctor->is_active) {
                    throw ApiException::unprocessable(
                        'Dokter pada jadwal tersebut sedang tidak aktif praktik.',
                        'DOCTOR_INACTIVE',
                    );
                }

                $scheduleStart = Carbon::parse(
                    $schedule->schedule_date->toDateString().' '.$schedule->start_time,
                );

                if ($scheduleStart->isPast()) {
                    throw ApiException::unprocessable(
                        'Slot jadwal tersebut sudah melewati waktu praktik.',
                        'SLOT_EXPIRED',
                    );
                }

                $appointment = Appointment::query()->create([
                    'booking_code' => $this->generateBookingCode($schedule),
                    'patient_id' => $patient->getKey(),
                    'doctor_id' => $schedule->doctor_id,
                    'doctor_schedule_id' => $schedule->getKey(),
                    'complaint' => $complaint,
                    'status' => Appointment::STATUS_CONFIRMED,
                ]);

                $schedule->status = DoctorSchedule::STATUS_BOOKED;
                $schedule->save();

                Log::info('appointment.booked', [
                    'appointment_id' => $appointment->getKey(),
                    'booking_code' => $appointment->booking_code,
                    'doctor_schedule_id' => $schedule->getKey(),
                    'patient_id' => $patient->getKey(),
                ]);

                return $appointment->load(['patient', 'doctor', 'doctorSchedule']);
            }, 3);
        } catch (SlotAlreadyBookedException|ApiException $exception) {
            throw $exception;
        } catch (QueryException $exception) {
            if (DatabaseError::isDuplicate($exception)) {
                Log::warning('appointment.slot_rejected', [
                    'doctor_schedule_id' => $doctorScheduleId,
                    'patient_id' => $patient->getKey(),
                    'reason' => 'database_unique_constraint',
                ]);

                throw new SlotAlreadyBookedException;
            }

            if (DatabaseError::isLockConflict($exception)) {
                Log::warning('appointment.lock_conflict', [
                    'doctor_schedule_id' => $doctorScheduleId,
                    'patient_id' => $patient->getKey(),
                ]);

                throw ApiException::conflict(
                    'Terjadi konflik saat mengunci slot jadwal. Silakan coba lagi.',
                    'SLOT_LOCK_CONFLICT',
                );
            }

            throw $exception;
        }
    }

    /**
     * Mark a confirmed appointment as checked in.
     */
    public function verify(Appointment $appointment): Appointment
    {
        return DB::transaction(function () use ($appointment): Appointment {
            $lockedAppointment = Appointment::query()
                ->whereKey($appointment->getKey())
                ->lockForUpdate()
                ->firstOrFail();

            if (in_array($lockedAppointment->status, [
                Appointment::STATUS_CANCELLED,
                Appointment::STATUS_COMPLETED,
            ], true)) {
                throw ApiException::conflict(
                    'Reservasi dengan status '.$lockedAppointment->status.' tidak dapat diverifikasi.',
                    'APPOINTMENT_NOT_VERIFIABLE',
                );
            }

            if ($lockedAppointment->status === Appointment::STATUS_CONFIRMED) {
                $lockedAppointment->status = Appointment::STATUS_CHECKED_IN;
                $lockedAppointment->save();

                Log::info('appointment.checked_in', [
                    'appointment_id' => $lockedAppointment->getKey(),
                ]);
            }

            return $lockedAppointment->load(['patient', 'doctor', 'doctorSchedule', 'medicalRecord']);
        });
    }

    /**
     * Cancel an appointment and release its schedule slot atomically.
     */
    public function cancel(Appointment $appointment, User $actor): DoctorSchedule
    {
        $appointment->loadMissing('patient');

        if ($actor->hasRole(User::ROLE_PATIENT) && $appointment->patient?->user_id !== $actor->getKey()) {
            throw ApiException::forbidden(
                'Anda hanya dapat membatalkan reservasi milik sendiri.',
                'APPOINTMENT_FORBIDDEN',
            );
        }

        try {
            return DB::transaction(function () use ($appointment): DoctorSchedule {
                $scheduleId = Appointment::query()
                    ->whereKey($appointment->getKey())
                    ->value('doctor_schedule_id');

                if ($scheduleId === null) {
                    throw ApiException::notFound(
                        'Reservasi tidak ditemukan.',
                        'APPOINTMENT_NOT_FOUND',
                    );
                }

                // Lock in the same order as booking (schedule first) to avoid deadlocks.
                $schedule = DoctorSchedule::query()
                    ->whereKey($scheduleId)
                    ->lockForUpdate()
                    ->first();

                if ($schedule === null) {
                    throw ApiException::notFound(
                        'Jadwal dokter tidak ditemukan.',
                        'SCHEDULE_NOT_FOUND',
                    );
                }

                $lockedAppointment = Appointment::query()
                    ->whereKey($appointment->getKey())
                    ->lockForUpdate()
                    ->first();

                if ($lockedAppointment === null) {
                    throw ApiException::notFound(
                        'Reservasi tidak ditemukan.',
                        'APPOINTMENT_NOT_FOUND',
                    );
                }

                if ($lockedAppointment->status === Appointment::STATUS_COMPLETED) {
                    throw ApiException::conflict(
                        'Reservasi yang sudah selesai tidak dapat dibatalkan.',
                        'APPOINTMENT_ALREADY_COMPLETED',
                    );
                }

                if ($lockedAppointment->medicalRecord()->exists()) {
                    throw ApiException::conflict(
                        'Reservasi yang sudah memiliki rekam medis tidak dapat dibatalkan.',
                        'APPOINTMENT_HAS_MEDICAL_RECORD',
                    );
                }

                $scheduleStart = Carbon::parse(
                    $schedule->schedule_date->toDateString().' '.$schedule->start_time,
                );

                if ($scheduleStart->isPast()) {
                    throw ApiException::unprocessable(
                        'Reservasi tidak dapat dibatalkan setelah waktu konsultasi terlewati.',
                        'CANCELLATION_WINDOW_CLOSED',
                    );
                }

                // Deleting the appointment frees the UNIQUE(doctor_schedule_id)
                // index so the released slot can be booked again safely.
                $lockedAppointment->delete();

                $schedule->status = DoctorSchedule::STATUS_AVAILABLE;
                $schedule->save();

                Log::info('appointment.cancelled', [
                    'appointment_id' => $appointment->getKey(),
                    'doctor_schedule_id' => $schedule->getKey(),
                ]);

                return $schedule->load('doctor');
            });
        } catch (QueryException $exception) {
            if (DatabaseError::isLockConflict($exception)) {
                throw ApiException::conflict(
                    'Terjadi konflik saat membatalkan reservasi. Silakan coba lagi.',
                    'SLOT_LOCK_CONFLICT',
                );
            }

            throw $exception;
        }
    }

    /**
     * @param  array<string, mixed>  $filters
     */
    public function paginate(User $user, array $filters = []): LengthAwarePaginator
    {
        $perPage = max(1, min((int) ($filters['per_page'] ?? 15), 100));

        $query = Appointment::query()
            ->with(['patient', 'doctor', 'doctorSchedule', 'medicalRecord'])
            ->when($filters['status'] ?? null, fn ($query, $status) => $query->where('status', $status))
            ->when($filters['doctor_id'] ?? null, fn ($query, $doctorId) => $query->where('doctor_id', $doctorId))
            ->when(
                $filters['date'] ?? null,
                fn ($query, $date) => $query->whereHas(
                    'doctorSchedule',
                    fn ($scheduleQuery) => $scheduleQuery->whereDate('schedule_date', $date),
                ),
            );

        if ($user->hasRole(User::ROLE_PATIENT)) {
            $query->where('patient_id', $user->patient?->getKey() ?? 0);
        } elseif ($user->hasRole(User::ROLE_DOCTOR)) {
            $query->where('doctor_id', $user->doctor?->getKey() ?? 0);
        } elseif ($user->hasRole(User::ROLE_RECEPTIONIST) && ($filters['patient_id'] ?? null)) {
            $query->where('patient_id', $filters['patient_id']);
        }

        return $query
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    private function generateBookingCode(DoctorSchedule $schedule): string
    {
        return sprintf(
            'CLN-%s-%s',
            $schedule->schedule_date->format('Ymd'),
            str_pad((string) $schedule->getKey(), 4, '0', STR_PAD_LEFT),
        );
    }
}
