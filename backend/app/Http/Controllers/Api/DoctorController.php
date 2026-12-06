<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\DoctorResource;
use App\Models\Doctor;
use App\Models\DoctorSchedule;
use App\Support\ApiResponse;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DoctorController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $doctors = Doctor::query()
            ->with([
                'schedules' => fn ($query) => $query
                    ->where('status', DoctorSchedule::STATUS_AVAILABLE)
                    ->whereDate('schedule_date', '>=', now()->toDateString())
                    ->orderBy('schedule_date')
                    ->orderBy('start_time'),
            ])
            ->when(
                $request->filled('specialization'),
                fn (Builder $query) => $query->where('specialization', $request->string('specialization')->toString()),
            )
            ->when(
                $request->has('is_active'),
                fn (Builder $query) => $query->where(
                    'is_active',
                    filter_var($request->input('is_active'), FILTER_VALIDATE_BOOLEAN),
                ),
                fn (Builder $query) => $query->where('is_active', true),
            )
            ->orderBy('full_name')
            ->get();

        return ApiResponse::success(
            DoctorResource::collection($doctors),
            'Daftar dokter berhasil diambil.',
        );
    }

    public function show(Doctor $doctor): JsonResponse
    {
        $doctor->load([
            'schedules' => fn ($query) => $query
                ->whereDate('schedule_date', '>=', now()->toDateString())
                ->orderBy('schedule_date')
                ->orderBy('start_time'),
        ]);

        return ApiResponse::success(
            new DoctorResource($doctor),
            'Profil dokter berhasil diambil.',
        );
    }
}
