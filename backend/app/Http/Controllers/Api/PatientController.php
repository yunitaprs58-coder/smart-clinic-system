<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Patient\StorePatientRequest;
use App\Http\Requests\Patient\UpdatePatientRequest;
use App\Http\Resources\PatientResource;
use App\Models\Patient;
use App\Models\User;
use App\Services\PatientService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PatientController extends Controller
{
    public function index(Request $request, PatientService $service): JsonResponse
    {
        $patients = $service->paginate($request->only(['q', 'per_page', 'is_insurance_verified']));

        return ApiResponse::success([
            'patients' => PatientResource::collection($patients->items()),
            'meta' => [
                'current_page' => $patients->currentPage(),
                'per_page' => $patients->perPage(),
                'total' => $patients->total(),
                'last_page' => $patients->lastPage(),
            ],
        ], 'Daftar pasien berhasil diambil.');
    }

    public function store(StorePatientRequest $request, PatientService $service): JsonResponse
    {
        $patient = $service->create($request->validated());

        return ApiResponse::success(
            new PatientResource($patient),
            'Pasien berhasil didaftarkan.',
            201,
        );
    }

    public function show(Request $request, Patient $patient): JsonResponse
    {
        $user = $request->user();

        if ($user->hasRole(User::ROLE_PATIENT) && $patient->user_id !== $user->getKey()) {
            throw ApiException::forbidden(
                'Anda hanya dapat melihat profil pasien milik sendiri.',
                'PATIENT_FORBIDDEN',
            );
        }

        return ApiResponse::success(
            new PatientResource($patient),
            'Profil pasien berhasil diambil.',
        );
    }

    public function update(
        UpdatePatientRequest $request,
        Patient $patient,
        PatientService $service,
    ): JsonResponse {
        $patient = $service->update($patient, $request->validated());

        return ApiResponse::success(
            new PatientResource($patient),
            'Data pasien berhasil diperbarui.',
        );
    }
}
