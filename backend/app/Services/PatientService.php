<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Patient;
use App\Support\DatabaseError;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

class PatientService
{
    /**
     * @param  array<string, mixed>  $filters
     */
    public function paginate(array $filters = []): LengthAwarePaginator
    {
        $perPage = max(1, min((int) ($filters['per_page'] ?? 15), 100));

        return Patient::query()
            ->search($filters['q'] ?? null)
            ->when(
                array_key_exists('is_insurance_verified', $filters) && $filters['is_insurance_verified'] !== null,
                fn ($query) => $query->where('is_insurance_verified', filter_var($filters['is_insurance_verified'], FILTER_VALIDATE_BOOLEAN)),
            )
            ->orderBy('full_name')
            ->orderBy('id')
            ->paginate($perPage);
    }

    /**
     * Register a walk-in patient (without a login account).
     *
     * @param  array<string, mixed>  $data
     */
    public function create(array $data): Patient
    {
        try {
            return DB::transaction(function () use ($data): Patient {
                if (Patient::query()->where('nik', $data['nik'])->exists()) {
                    throw ApiException::conflict(
                        'Pasien dengan NIK tersebut sudah terdaftar.',
                        'DUPLICATE_NIK',
                    );
                }

                return Patient::query()->create([
                    'nik' => $data['nik'],
                    'full_name' => $data['full_name'],
                    'birth_date' => $data['birth_date'],
                    'gender' => $data['gender'],
                    'phone' => $data['phone'],
                    'address' => $data['address'] ?? null,
                    'insurance_number' => $data['insurance_number'] ?? null,
                    'is_insurance_verified' => (bool) ($data['is_insurance_verified'] ?? false),
                ]);
            });
        } catch (QueryException $exception) {
            if (DatabaseError::isDuplicate($exception)) {
                throw ApiException::conflict(
                    'Pasien dengan NIK tersebut sudah terdaftar.',
                    'DUPLICATE_NIK',
                );
            }

            throw $exception;
        }
    }

    /**
     * Update patient data or verify the patient's insurance/guarantor.
     *
     * @param  array<string, mixed>  $data
     */
    public function update(Patient $patient, array $data): Patient
    {
        try {
            return DB::transaction(function () use ($patient, $data): Patient {
                $lockedPatient = Patient::query()
                    ->whereKey($patient->getKey())
                    ->lockForUpdate()
                    ->firstOrFail();

                if (array_key_exists('nik', $data) && $data['nik'] !== $lockedPatient->nik) {
                    $nikTaken = Patient::query()
                        ->where('nik', $data['nik'])
                        ->whereKeyNot($lockedPatient->getKey())
                        ->exists();

                    if ($nikTaken) {
                        throw ApiException::conflict(
                            'Pasien dengan NIK tersebut sudah terdaftar.',
                            'DUPLICATE_NIK',
                        );
                    }
                }

                $lockedPatient->fill($data);
                $lockedPatient->save();

                return $lockedPatient->refresh();
            });
        } catch (QueryException $exception) {
            if (DatabaseError::isDuplicate($exception)) {
                throw ApiException::conflict(
                    'Pasien dengan NIK tersebut sudah terdaftar.',
                    'DUPLICATE_NIK',
                );
            }

            throw $exception;
        }
    }
}
