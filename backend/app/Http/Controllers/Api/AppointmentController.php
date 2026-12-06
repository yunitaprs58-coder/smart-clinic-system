<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\Appointment\StoreAppointmentRequest;
use App\Http\Resources\AppointmentResource;
use App\Http\Resources\DoctorScheduleResource;
use App\Models\Appointment;
use App\Models\Patient;
use App\Models\User;
use App\Services\AppointmentService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AppointmentController extends Controller
{
    public function index(Request $request, AppointmentService $service): JsonResponse
    {
        $appointments = $service->paginate($request->user(), $request->only([
            'status',
            'date',
            'doctor_id',
            'patient_id',
            'per_page',
        ]));

        return ApiResponse::success([
            'appointments' => AppointmentResource::collection($appointments->items()),
            'meta' => [
                'current_page' => $appointments->currentPage(),
                'per_page' => $appointments->perPage(),
                'total' => $appointments->total(),
                'last_page' => $appointments->lastPage(),
            ],
        ], 'Daftar reservasi berhasil diambil.');
    }

    public function store(StoreAppointmentRequest $request, AppointmentService $service): JsonResponse
    {
        $validated = $request->validated();
        $user = $request->user();

        if ($user->hasRole(User::ROLE_PATIENT)) {
            $patient = $user->patient;

            if ($patient === null) {
                throw ApiException::notFound(
                    'Profil pasien untuk akun ini belum tersedia.',
                    'PATIENT_PROFILE_MISSING',
                );
            }
        } else {
            $patient = Patient::query()->findOrFail((int) $validated['patient_id']);
        }

        $appointment = $service->bookSlot(
            $patient,
            (int) $validated['doctor_schedule_id'],
            $validated['complaint'] ?? null,
        );

        return ApiResponse::success(
            new AppointmentResource($appointment),
            'Reservasi jadwal dokter berhasil dibuat.',
            201,
        );
    }

    public function show(Request $request, Appointment $appointment): JsonResponse
    {
        $appointment->load(['patient', 'doctor', 'doctorSchedule', 'medicalRecord']);
        $user = $request->user();

        if ($user->hasRole(User::ROLE_PATIENT) && $appointment->patient?->user_id !== $user->getKey()) {
            throw ApiException::forbidden(
                'Anda hanya dapat melihat reservasi milik sendiri.',
                'APPOINTMENT_FORBIDDEN',
            );
        }

        if ($user->hasRole(User::ROLE_DOCTOR) && $appointment->doctor_id !== $user->doctor?->getKey()) {
            throw ApiException::forbidden(
                'Anda hanya dapat melihat reservasi untuk jadwal praktik Anda.',
                'APPOINTMENT_FORBIDDEN',
            );
        }

        return ApiResponse::success(
            new AppointmentResource($appointment),
            'Detail reservasi berhasil diambil.',
        );
    }

    public function verify(Appointment $appointment, AppointmentService $service): JsonResponse
    {
        $appointment = $service->verify($appointment);

        return ApiResponse::success(
            new AppointmentResource($appointment),
            'Kedatangan pasien berhasil diverifikasi.',
        );
    }

    public function cancel(Request $request, Appointment $appointment, AppointmentService $service): JsonResponse
    {
        $schedule = $service->cancel($appointment, $request->user());

        return ApiResponse::success([
            'appointment_id' => $appointment->getKey(),
            'schedule' => new DoctorScheduleResource($schedule),
        ], 'Reservasi berhasil dibatalkan dan slot jadwal kembali tersedia.');
    }
}
