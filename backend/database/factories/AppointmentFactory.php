<?php

namespace Database\Factories;

use App\Models\Appointment;
use App\Models\Doctor;
use App\Models\DoctorSchedule;
use App\Models\Patient;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Appointment>
 */
class AppointmentFactory extends Factory
{
    /**
     * Define the model's default state.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'booking_code' => 'CLN-'.now()->format('Ymd').'-'.fake()->unique()->numerify('####'),
            'patient_id' => Patient::factory(),
            'doctor_id' => Doctor::factory(),
            'doctor_schedule_id' => DoctorSchedule::factory(),
            'complaint' => fake()->sentence(),
            'status' => Appointment::STATUS_CONFIRMED,
        ];
    }
}
