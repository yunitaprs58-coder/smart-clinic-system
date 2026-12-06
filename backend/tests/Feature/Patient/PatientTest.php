<?php

namespace Tests\Feature\Patient;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\CreatesClinicData;
use Tests\TestCase;

class PatientTest extends TestCase
{
    use CreatesClinicData, RefreshDatabase;

    public function test_receptionist_can_register_a_walk_in_patient(): void
    {
        Sanctum::actingAs($this->makeReceptionist());

        $response = $this->postJson('/api/patients', [
            'nik' => '3201010101010099',
            'full_name' => 'Rizky Pratama',
            'birth_date' => '1990-01-15',
            'gender' => 'L',
            'phone' => '081234567803',
            'address' => 'Jl. Sukasari No. 7',
            'insurance_number' => 'BPJS-0099',
            'is_insurance_verified' => true,
        ]);

        $response
            ->assertStatus(201)
            ->assertJsonPath('data.nik', '3201010101010099')
            ->assertJsonPath('data.is_insurance_verified', true);

        $this->assertDatabaseHas('patients', [
            'nik' => '3201010101010099',
            'user_id' => null,
        ]);
    }

    public function test_patient_role_cannot_list_registered_patients(): void
    {
        [$user] = $this->makePatientUser();
        Sanctum::actingAs($user);

        $this->getJson('/api/patients')
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'ROLE_FORBIDDEN');
    }

    public function test_receptionist_can_search_patients_by_name_or_nik(): void
    {
        $this->makePatientUser([], ['full_name' => 'Budi Santoso', 'nik' => '3201010101010001']);
        $this->makePatientUser([], ['full_name' => 'Ayu Lestari', 'nik' => '3201010101010002']);

        Sanctum::actingAs($this->makeReceptionist());

        $this->getJson('/api/patients?q=Budi')
            ->assertOk()
            ->assertJsonCount(1, 'data.patients')
            ->assertJsonPath('data.patients.0.full_name', 'Budi Santoso');

        $this->getJson('/api/patients?q=3201010101010002')
            ->assertOk()
            ->assertJsonCount(1, 'data.patients')
            ->assertJsonPath('data.patients.0.nik', '3201010101010002');
    }

    public function test_duplicate_nik_returns_409(): void
    {
        $this->makePatientUser([], ['nik' => '3201010101010001']);
        Sanctum::actingAs($this->makeReceptionist());

        $this->postJson('/api/patients', [
            'nik' => '3201010101010001',
            'full_name' => 'Duplikat',
            'birth_date' => '1990-01-15',
            'gender' => 'L',
            'phone' => '081234567803',
        ])
            ->assertStatus(409)
            ->assertJsonPath('error_code', 'DUPLICATE_NIK');
    }

    public function test_patient_can_view_own_profile_but_not_another_patients_profile(): void
    {
        [$user, $patient] = $this->makePatientUser();
        [, $otherPatient] = $this->makePatientUser();

        Sanctum::actingAs($user);

        $this->getJson('/api/patients/'.$patient->getKey())
            ->assertOk()
            ->assertJsonPath('data.id', $patient->getKey());

        $this->getJson('/api/patients/'.$otherPatient->getKey())
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'PATIENT_FORBIDDEN');
    }

    public function test_invalid_nik_returns_422(): void
    {
        Sanctum::actingAs($this->makeReceptionist());

        $this->postJson('/api/patients', [
            'nik' => '123',
            'full_name' => 'Invalid',
            'birth_date' => '1990-01-15',
            'gender' => 'L',
            'phone' => '081234567803',
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('nik');
    }

    public function test_doctor_cannot_register_patients(): void
    {
        $doctor = $this->makeDoctor();
        Sanctum::actingAs($doctor->user);

        $this->postJson('/api/patients', [
            'nik' => '3201010101010098',
            'full_name' => 'Tidak Boleh',
            'birth_date' => '1990-01-15',
            'gender' => 'L',
            'phone' => '081234567803',
        ])->assertStatus(403);
    }

    public function test_receptionist_can_verify_patient_insurance(): void
    {
        [, $patient] = $this->makePatientUser([], [
            'insurance_number' => 'BPJS-0001',
            'is_insurance_verified' => false,
        ]);

        Sanctum::actingAs($this->makeReceptionist());

        $this->patchJson('/api/patients/'.$patient->getKey(), [
            'is_insurance_verified' => true,
        ])
            ->assertOk()
            ->assertJsonPath('data.is_insurance_verified', true);

        $this->assertDatabaseHas('patients', [
            'id' => $patient->getKey(),
            'is_insurance_verified' => true,
        ]);
    }

    public function test_patient_cannot_update_own_profile_through_receptionist_endpoint(): void
    {
        [$user, $patient] = $this->makePatientUser();
        Sanctum::actingAs($user);

        $this->patchJson('/api/patients/'.$patient->getKey(), [
            'is_insurance_verified' => true,
        ])
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'ROLE_FORBIDDEN');
    }

    public function test_updating_patient_to_an_existing_nik_returns_409(): void
    {
        [, $firstPatient] = $this->makePatientUser([], ['nik' => '3201010101010001']);
        [, $secondPatient] = $this->makePatientUser([], ['nik' => '3201010101010002']);

        Sanctum::actingAs($this->makeReceptionist());

        $this->patchJson('/api/patients/'.$firstPatient->getKey(), [
            'nik' => $secondPatient->nik,
        ])
            ->assertStatus(409)
            ->assertJsonPath('error_code', 'DUPLICATE_NIK');
    }

    public function test_unknown_patient_returns_404(): void
    {
        Sanctum::actingAs(User::factory()->receptionist()->create());

        $this->getJson('/api/patients/99999')
            ->assertStatus(404)
            ->assertJsonPath('error_code', 'NOT_FOUND');
    }
}
