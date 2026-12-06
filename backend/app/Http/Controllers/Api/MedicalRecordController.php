<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\MedicalRecord\StoreMedicalRecordRequest;
use App\Http\Resources\MedicalRecordResource;
use App\Models\Patient;
use App\Services\MedicalRecordService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MedicalRecordController extends Controller
{
    public function store(StoreMedicalRecordRequest $request, MedicalRecordService $service): JsonResponse
    {
        $record = $service->upsert($request->validated());
        $wasCreated = $record->wasRecentlyCreated;

        return ApiResponse::success(
            new MedicalRecordResource($record),
            $wasCreated
                ? 'Rekam medis berhasil dibuat.'
                : 'Rekam medis berhasil diperbarui.',
            $wasCreated ? 201 : 200,
        );
    }

    public function indexForPatient(
        Request $request,
        Patient $patient,
        MedicalRecordService $service,
    ): JsonResponse {
        $records = $service->historyForPatient($patient, $request->user());

        return ApiResponse::success(
            MedicalRecordResource::collection($records),
            'Riwayat rekam medis berhasil diambil.',
        );
    }
}
