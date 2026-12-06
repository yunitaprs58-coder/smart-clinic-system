<?php

namespace Tests\Concerns;

use App\Models\Appointment;
use App\Models\Doctor;
use App\Models\DoctorSchedule;
use App\Models\Patient;
use App\Models\User;

trait CreatesClinicData
{
    protected function makeReceptionist(): User
    {
        return User::factory()->receptionist()->create();
    }

    /**
     * @param  array<string, mixed>  $userOverrides
     * @param  array<string, mixed>  $patientOverrides
     * @return array{0: User, 1: Patient}
     */
    protected function makePatientUser(array $userOverrides = [], array $patientOverrides = []): array
    {
        $user = User::factory()->create(array_merge([
            'role' => User::ROLE_PATIENT,
        ], $userOverrides));

        $patient = Patient::factory()->create(array_merge([
            'user_id' => $user->getKey(),
        ], $patientOverrides));

        return [$user, $patient];
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    protected function makeDoctor(array $overrides = []): Doctor
    {
        $user = User::factory()->doctor()->create();

        return Doctor::factory()->create(array_merge([
            'user_id' => $user->getKey(),
        ], $overrides));
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    protected function makeSchedule(Doctor $doctor, array $overrides = []): DoctorSchedule
    {
        return DoctorSchedule::factory()->create(array_merge([
            'doctor_id' => $doctor->getKey(),
            'schedule_date' => now()->addDay()->toDateString(),
            'start_time' => '10:00:00',
            'end_time' => '10:30:00',
            'status' => DoctorSchedule::STATUS_AVAILABLE,
        ], $overrides));
    }

    /**
     * @param  array<string, mixed>  $overrides
     */
    protected function makeAppointment(
        Patient $patient,
        Doctor $doctor,
        DoctorSchedule $schedule,
        array $overrides = [],
    ): Appointment {
        return Appointment::factory()->create(array_merge([
            'patient_id' => $patient->getKey(),
            'doctor_id' => $doctor->getKey(),
            'doctor_schedule_id' => $schedule->getKey(),
            'status' => Appointment::STATUS_CONFIRMED,
        ], $overrides));
    }
}
