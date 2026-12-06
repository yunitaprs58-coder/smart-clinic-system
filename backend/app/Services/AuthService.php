<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Patient;
use App\Models\User;
use App\Support\DatabaseError;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\PersonalAccessToken;

class AuthService
{
    /**
     * Register a patient account and its clinical profile atomically.
     *
     * @param  array<string, mixed>  $data
     * @return array{user: User, patient: Patient, token: string}
     */
    public function register(array $data): array
    {
        try {
            return DB::transaction(function () use ($data): array {
                if (Patient::query()->where('nik', $data['nik'])->exists()) {
                    throw ApiException::conflict(
                        'Pasien dengan NIK tersebut sudah terdaftar.',
                        'DUPLICATE_NIK',
                    );
                }

                $user = User::query()->create([
                    'name' => $data['name'],
                    'email' => $data['email'],
                    'password' => $data['password'],
                    'role' => User::ROLE_PATIENT,
                ]);

                $patient = $user->patient()->create([
                    'nik' => $data['nik'],
                    'full_name' => $data['full_name'],
                    'birth_date' => $data['birth_date'],
                    'gender' => $data['gender'],
                    'phone' => $data['phone'],
                    'address' => $data['address'] ?? null,
                    'insurance_number' => $data['insurance_number'] ?? null,
                    'is_insurance_verified' => false,
                ]);

                return [
                    'user' => $user->load('patient'),
                    'patient' => $patient,
                    'token' => $user->createToken('auth-token')->plainTextToken,
                ];
            });
        } catch (QueryException $exception) {
            if (DatabaseError::isDuplicate($exception)) {
                throw ApiException::conflict(
                    'NIK atau email sudah digunakan oleh akun lain.',
                    'DUPLICATE_ACCOUNT',
                );
            }

            throw $exception;
        }
    }

    /**
     * Authenticate a user and issue a Sanctum personal access token.
     *
     * @return array{user: User, token: string}
     */
    public function login(string $email, string $password): array
    {
        $user = User::query()->where('email', $email)->first();

        if ($user === null || ! Hash::check($password, $user->password)) {
            throw new ApiException(
                'Email atau kata sandi yang dimasukkan salah.',
                'INVALID_CREDENTIALS',
                401,
            );
        }

        return [
            'user' => $user->load(['patient', 'doctor']),
            'token' => $user->createToken('auth-token')->plainTextToken,
        ];
    }

    /**
     * Revoke the token used for the current request.
     */
    public function logout(User $user): void
    {
        $token = $user->currentAccessToken();

        if ($token instanceof PersonalAccessToken) {
            $token->delete();
        }
    }
}
