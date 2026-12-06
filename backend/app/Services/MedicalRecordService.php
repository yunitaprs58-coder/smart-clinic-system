<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Appointment;
use App\Models\MedicalRecord;
use App\Models\Patient;
use App\Models\User;
use App\Support\DatabaseError;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class MedicalRecordService
{
    /**
     * Create or update the single medical record attached to an appointment.
     *
     * @param  array<string, mixed>  $data
     */
    public function upsert(array $data): MedicalRecord
    {
        try {
            return DB::transaction(function () use ($data): MedicalRecord {
                $appointment = Appointment::query()
                    ->whereKey($data['appointment_id'])
                    ->lockForUpdate()
                    ->first();

                if ($appointment === null) {
                    throw ApiException::notFound(
                        'Reservasi tidak ditemukan.',
                        'APPOINTMENT_NOT_FOUND',
                    );
                }

                if (! in_array($appointment->status, [
                    Appointment::STATUS_CHECKED_IN,
                    Appointment::STATUS_COMPLETED,
                ], true)) {
                    throw ApiException::unprocessable(
                        'Rekam medis hanya dapat diisi pada reservasi yang sudah diverifikasi.',
                        'APPOINTMENT_NOT_VERIFIED',
                    );
                }

                $record = MedicalRecord::query()->updateOrCreate(
                    ['appointment_id' => $appointment->getKey()],
                    [
                        'patient_id' => $appointment->patient_id,
                        'doctor_id' => $appointment->doctor_id,
                        'symptoms' => $data['symptoms'],
                        'diagnosis' => $data['diagnosis'],
                        'treatment' => $data['treatment'],
                        'notes' => $data['notes'] ?? null,
                    ],
                );

                if ($appointment->status === Appointment::STATUS_CHECKED_IN) {
                    $appointment->status = Appointment::STATUS_COMPLETED;
                    $appointment->save();
                }

                Log::info('medical_record.saved', [
                    'medical_record_id' => $record->getKey(),
                    'appointment_id' => $appointment->getKey(),
                    'patient_id' => $appointment->patient_id,
                ]);

                return $record->load(['patient', 'doctor', 'appointment.doctorSchedule']);
            });
        } catch (QueryException $exception) {
            if (DatabaseError::isDuplicate($exception)) {
                throw ApiException::conflict(
                    'Rekam medis untuk reservasi tersebut sudah ada.',
                    'MEDICAL_RECORD_DUPLICATE',
                );
            }

            throw $exception;
        }
    }

    /**
     * Return the medical history a user is allowed to read.
     *
     * @return Collection<int, MedicalRecord>
     */
    public function historyForPatient(Patient $patient, User $viewer): Collection
    {
        $query = MedicalRecord::query()
            ->with(['patient', 'doctor', 'appointment.doctorSchedule'])
            ->where('patient_id', $patient->getKey())
            ->orderByDesc('created_at')
            ->orderByDesc('id');

        if ($viewer->hasRole(User::ROLE_PATIENT)) {
            if ($patient->user_id !== $viewer->getKey()) {
                throw ApiException::forbidden(
                    'Anda hanya dapat melihat rekam medis milik sendiri.',
                    'MEDICAL_RECORD_FORBIDDEN',
                );
            }
        } elseif ($viewer->hasRole(User::ROLE_DOCTOR)) {
            $doctorId = $viewer->doctor?->getKey();

            if ($doctorId === null) {
                throw ApiException::forbidden(
                    'Akun dokter belum terhubung dengan profil dokter.',
                    'DOCTOR_PROFILE_MISSING',
                );
            }

            $query->where('doctor_id', $doctorId);
        } elseif (! $viewer->hasRole(User::ROLE_RECEPTIONIST)) {
            throw ApiException::forbidden(
                'Anda tidak memiliki hak akses untuk melihat rekam medis.',
                'MEDICAL_RECORD_FORBIDDEN',
            );
        }

        return $query->get();
    }
}
