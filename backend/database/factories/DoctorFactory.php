<?php

namespace Database\Factories;

use App\Models\Doctor;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Doctor>
 */
class DoctorFactory extends Factory
{
    /**
     * Define the model's default state.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'user_id' => null,
            'full_name' => 'dr. '.fake()->name(),
            'specialization' => fake()->randomElement(['Umum', 'Gigi', 'KIA', 'Penyakit Dalam']),
            'sip_number' => fake()->unique()->numerify('SIP-########'),
            'is_active' => true,
        ];
    }
}
