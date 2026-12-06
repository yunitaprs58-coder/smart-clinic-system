<?php

use App\Http\Controllers\Api\AppointmentController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\DoctorController;
use App\Http\Controllers\Api\MedicalRecordController;
use App\Http\Controllers\Api\PatientController;
use App\Http\Controllers\Api\ScheduleController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Smart Clinic REST API
|--------------------------------------------------------------------------
|
| Public endpoints expose doctor and schedule discovery. Every mutation and
| patient-scoped read is protected by Sanctum plus the role middleware.
|
*/

Route::prefix('auth')->group(function (): void {
    Route::post('/register', [AuthController::class, 'register'])->middleware('throttle:60,1');
    Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:60,1');

    Route::middleware('auth:sanctum')->group(function (): void {
        Route::post('/logout', [AuthController::class, 'logout']);
        Route::get('/me', [AuthController::class, 'me']);
    });
});

Route::get('/doctors', [DoctorController::class, 'index']);
Route::get('/doctors/{doctor}', [DoctorController::class, 'show']);
Route::get('/schedules', [ScheduleController::class, 'index']);

Route::middleware('auth:sanctum')->group(function (): void {
    Route::get('/patients', [PatientController::class, 'index'])->middleware('role:receptionist');
    Route::post('/patients', [PatientController::class, 'store'])->middleware('role:receptionist');
    Route::patch('/patients/{patient}', [PatientController::class, 'update'])->middleware('role:receptionist');
    Route::get('/patients/{patient}', [PatientController::class, 'show']);

    Route::post('/schedules', [ScheduleController::class, 'store'])->middleware('role:receptionist');
    Route::patch('/schedules/{schedule}', [ScheduleController::class, 'update'])->middleware('role:receptionist');
    Route::delete('/schedules/{schedule}', [ScheduleController::class, 'destroy'])->middleware('role:receptionist');

    Route::get('/appointments', [AppointmentController::class, 'index']);
    Route::get('/appointments/{appointment}', [AppointmentController::class, 'show']);
    Route::post('/appointments', [AppointmentController::class, 'store'])->middleware('role:patient,receptionist');
    Route::patch('/appointments/{appointment}/verify', [AppointmentController::class, 'verify'])->middleware('role:receptionist');
    Route::patch('/appointments/{appointment}/cancel', [AppointmentController::class, 'cancel'])->middleware('role:patient,receptionist');

    Route::post('/medical-records', [MedicalRecordController::class, 'store'])->middleware('role:receptionist');
    Route::get('/medical-records/patient/{patient}', [MedicalRecordController::class, 'indexForPatient']);
});
