<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\Schedule\StoreScheduleRequest;
use App\Http\Requests\Schedule\UpdateScheduleRequest;
use App\Http\Resources\DoctorScheduleResource;
use App\Models\DoctorSchedule;
use App\Services\ScheduleService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ScheduleController extends Controller
{
    public function index(Request $request, ScheduleService $service): JsonResponse
    {
        $schedules = $service->paginate($request->only([
            'doctor_id',
            'date',
            'from',
            'to',
            'status',
            'specialization',
            'per_page',
        ]));

        return ApiResponse::success([
            'schedules' => DoctorScheduleResource::collection($schedules->items()),
            'meta' => [
                'current_page' => $schedules->currentPage(),
                'per_page' => $schedules->perPage(),
                'total' => $schedules->total(),
                'last_page' => $schedules->lastPage(),
            ],
        ], 'Daftar jadwal dokter berhasil diambil.');
    }

    public function store(StoreScheduleRequest $request, ScheduleService $service): JsonResponse
    {
        $schedule = $service->create($request->validated());

        return ApiResponse::success(
            new DoctorScheduleResource($schedule),
            'Jadwal dokter berhasil dibuat.',
            201,
        );
    }

    public function update(
        UpdateScheduleRequest $request,
        DoctorSchedule $schedule,
        ScheduleService $service,
    ): JsonResponse {
        $schedule = $service->update($schedule, $request->validated());

        return ApiResponse::success(
            new DoctorScheduleResource($schedule),
            'Jadwal dokter berhasil diperbarui.',
        );
    }

    public function destroy(DoctorSchedule $schedule, ScheduleService $service): JsonResponse
    {
        $service->delete($schedule);

        return ApiResponse::success(null, 'Jadwal dokter berhasil dihapus.');
    }
}
