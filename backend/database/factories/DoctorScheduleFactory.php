<?php

namespace Database\Factories;

use App\Models\Doctor;
use App\Models\DoctorSchedule;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Carbon;

/**
 * @extends Factory<DoctorSchedule>
 */
class DoctorScheduleFactory extends Factory
{
    /**
     * Define the model's default state.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        $startTime = Carbon::createFromTime(8, 0)->addMinutes(
            fake()->unique()->numberBetween(0, 47) * 30,
        );

        return [
            'doctor_id' => Doctor::factory(),
            'schedule_date' => now()->addDay()->toDateString(),
            'start_time' => $startTime->format('H:i:s'),
            'end_time' => $startTime->copy()->addMinutes(30)->format('H:i:s'),
            'status' => DoctorSchedule::STATUS_AVAILABLE,
        ];
    }

    public function booked(): static
    {
        return $this->state(fn (array $attributes): array => [
            'status' => DoctorSchedule::STATUS_BOOKED,
        ]);
    }
}
