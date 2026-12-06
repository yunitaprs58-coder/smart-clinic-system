<?php

namespace Database\Factories;

use App\Models\Patient;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Patient>
 */
class PatientFactory extends Factory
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
            'nik' => fake()->unique()->numerify('################'),
            'full_name' => fake()->name(),
            'birth_date' => fake()->dateTimeBetween('-70 years', '-1 year')->format('Y-m-d'),
            'gender' => fake()->randomElement(['L', 'P']),
            'phone' => fake()->numerify('08##########'),
            'address' => fake()->address(),
            'insurance_number' => fake()->optional()->numerify('####################'),
            'is_insurance_verified' => fake()->boolean(30),
        ];
    }
}
