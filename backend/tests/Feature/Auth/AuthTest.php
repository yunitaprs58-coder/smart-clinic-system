<?php

namespace Tests\Feature\Auth;

use App\Models\Patient;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\CreatesClinicData;
use Tests\TestCase;

class AuthTest extends TestCase
{
    use CreatesClinicData, RefreshDatabase;

    public function test_patient_registration_creates_user_and_patient_profile(): void
    {
        $response = $this->postJson('/api/auth/register', [
            'name' => 'Budi Santoso',
            'email' => 'budi@example.test',
            'password' => 'password123',
            'password_confirmation' => 'password123',
            'nik' => '3201010101010001',
            'full_name' => 'Budi Santoso',
            'birth_date' => '1995-04-12',
            'gender' => 'L',
            'phone' => '081234567801',
            'address' => 'Jl. Merdeka No. 10',
            'insurance_number' => 'BPJS-0001',
        ]);

        $response
            ->assertStatus(201)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.user.role', User::ROLE_PATIENT)
            ->assertJsonPath('data.patient.nik', '3201010101010001')
            ->assertJsonStructure(['data' => ['token', 'token_type', 'user', 'patient']]);

        $this->assertDatabaseHas('users', [
            'email' => 'budi@example.test',
            'role' => User::ROLE_PATIENT,
        ]);
        $this->assertDatabaseHas('patients', ['nik' => '3201010101010001']);
    }

    public function test_registration_returns_409_for_duplicate_nik(): void
    {
        Patient::factory()->create(['nik' => '3201010101010001']);

        $response = $this->postJson('/api/auth/register', [
            'name' => 'Budi Lain',
            'email' => 'budi.lain@example.test',
            'password' => 'password123',
            'password_confirmation' => 'password123',
            'nik' => '3201010101010001',
            'full_name' => 'Budi Lain',
            'birth_date' => '1995-04-12',
            'gender' => 'L',
            'phone' => '081234567801',
        ]);

        $response
            ->assertStatus(409)
            ->assertJsonPath('error_code', 'DUPLICATE_NIK');

        $this->assertDatabaseMissing('users', ['email' => 'budi.lain@example.test']);
    }

    public function test_registration_returns_422_for_invalid_nik(): void
    {
        $response = $this->postJson('/api/auth/register', [
            'name' => 'Budi Santoso',
            'email' => 'budi@example.test',
            'password' => 'password123',
            'password_confirmation' => 'password123',
            'nik' => '123',
            'full_name' => 'Budi Santoso',
            'birth_date' => '1995-04-12',
            'gender' => 'L',
            'phone' => '081234567801',
        ]);

        $response
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'VALIDATION_ERROR')
            ->assertJsonValidationErrors('nik');
    }

    public function test_login_returns_a_bearer_token(): void
    {
        User::factory()->create([
            'email' => 'budi@example.test',
            'password' => 'password123',
        ]);

        $response = $this->postJson('/api/auth/login', [
            'email' => 'budi@example.test',
            'password' => 'password123',
        ]);

        $response
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonStructure(['data' => ['token', 'token_type', 'user']]);
    }

    public function test_login_returns_401_for_invalid_credentials(): void
    {
        User::factory()->create([
            'email' => 'budi@example.test',
            'password' => 'password123',
        ]);

        $this->postJson('/api/auth/login', [
            'email' => 'budi@example.test',
            'password' => 'wrong-password',
        ])
            ->assertStatus(401)
            ->assertJsonPath('error_code', 'INVALID_CREDENTIALS');
    }

    public function test_logout_revokes_the_active_token(): void
    {
        $user = User::factory()->create([
            'email' => 'budi@example.test',
            'password' => 'password123',
        ]);

        $token = $this->postJson('/api/auth/login', [
            'email' => 'budi@example.test',
            'password' => 'password123',
        ])->json('data.token');

        $this->withToken($token)
            ->postJson('/api/auth/logout')
            ->assertOk();

        // The HTTP kernel is reused inside a feature test, so clear the guard
        // cache to simulate a fresh request with the revoked token.
        $this->app['auth']->forgetGuards();

        $this->withToken($token)
            ->getJson('/api/auth/me')
            ->assertStatus(401);
    }

    public function test_protected_endpoint_returns_401_without_a_token(): void
    {
        $this->getJson('/api/appointments')
            ->assertStatus(401)
            ->assertJsonPath('error_code', 'UNAUTHENTICATED');
    }

    public function test_patient_cannot_create_doctor_schedule(): void
    {
        [$user] = $this->makePatientUser();
        Sanctum::actingAs($user);

        $this->postJson('/api/schedules', [
            'doctor_id' => 1,
            'schedule_date' => now()->addDay()->toDateString(),
            'start_time' => '14:00',
            'end_time' => '14:30',
        ])
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'ROLE_FORBIDDEN');
    }
}
