<?php

namespace Tests\Feature\MedicalRecord;

use App\Models\Appointment;
use App\Models\DoctorSchedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\CreatesClinicData;
use Tests\TestCase;

class MedicalRecordTest extends TestCase
{
    use CreatesClinicData, RefreshDatabase;

    public function test_receptionist_creates_and_updates_a_medical_record(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor, ['status' => DoctorSchedule::STATUS_BOOKED]);
        [, $patient] = $this->makePatientUser();
        $appointment = $this->makeAppointment($patient, $doctor, $schedule, [
            'status' => Appointment::STATUS_CHECKED_IN,
        ]);

        Sanctum::actingAs($this->makeReceptionist());

        $createResponse = $this->postJson('/api/medical-records', [
            'appointment_id' => $appointment->getKey(),
            'symptoms' => 'Demam, batuk, pilek',
            'diagnosis' => 'Infeksi saluran pernapasan atas',
            'treatment' => 'Paracetamol 500mg',
            'notes' => 'Istirahat 3 hari',
        ]);

        $createResponse
            ->assertStatus(201)
            ->assertJsonPath('data.diagnosis', 'Infeksi saluran pernapasan atas');

        $this->assertDatabaseHas('medical_records', [
            'appointment_id' => $appointment->getKey(),
            'patient_id' => $patient->getKey(),
        ]);
        $this->assertDatabaseHas('appointments', [
            'id' => $appointment->getKey(),
            'status' => Appointment::STATUS_COMPLETED,
        ]);

        $this->postJson('/api/medical-records', [
            'appointment_id' => $appointment->getKey(),
            'symptoms' => 'Demam membaik',
            'diagnosis' => 'ISPA ringan',
            'treatment' => 'Vitamin C',
        ])
            ->assertOk()
            ->assertJsonPath('data.diagnosis', 'ISPA ringan');

        $this->assertDatabaseCount('medical_records', 1);
    }

    public function test_medical_record_requires_a_verified_appointment(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor, ['status' => DoctorSchedule::STATUS_BOOKED]);
        [, $patient] = $this->makePatientUser();
        $appointment = $this->makeAppointment($patient, $doctor, $schedule);

        Sanctum::actingAs($this->makeReceptionist());

        $this->postJson('/api/medical-records', [
            'appointment_id' => $appointment->getKey(),
            'symptoms' => 'Batuk',
            'diagnosis' => 'ISPA',
            'treatment' => 'Obat batuk',
        ])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'APPOINTMENT_NOT_VERIFIED');
    }

    public function test_patient_cannot_create_medical_records(): void
    {
        [$user] = $this->makePatientUser();
        Sanctum::actingAs($user);

        $this->postJson('/api/medical-records', [
            'appointment_id' => 1,
            'symptoms' => 'Batuk',
            'diagnosis' => 'ISPA',
            'treatment' => 'Obat batuk',
        ])
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'ROLE_FORBIDDEN');
    }

    public function test_unknown_appointment_returns_404(): void
    {
        Sanctum::actingAs($this->makeReceptionist());

        $this->postJson('/api/medical-records', [
            'appointment_id' => 99999,
            'symptoms' => 'Batuk',
            'diagnosis' => 'ISPA',
            'treatment' => 'Obat batuk',
        ])
            ->assertStatus(404)
            ->assertJsonPath('error_code', 'APPOINTMENT_NOT_FOUND');
    }

    public function test_patient_reads_own_history_and_is_forbidden_from_another_patients_history(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor, ['status' => DoctorSchedule::STATUS_BOOKED]);
        [$ownerUser, $ownerPatient] = $this->makePatientUser();
        [$otherUser] = $this->makePatientUser();
        $appointment = $this->makeAppointment($ownerPatient, $doctor, $schedule, [
            'status' => Appointment::STATUS_CHECKED_IN,
        ]);

        Sanctum::actingAs($this->makeReceptionist());
        $this->postJson('/api/medical-records', [
            'appointment_id' => $appointment->getKey(),
            'symptoms' => 'Demam',
            'diagnosis' => 'ISPA',
            'treatment' => 'Paracetamol',
        ])->assertStatus(201);

        Sanctum::actingAs($ownerUser);
        $this->getJson('/api/medical-records/patient/'.$ownerPatient->getKey())
            ->assertOk()
            ->assertJsonCount(1, 'data');

        Sanctum::actingAs($otherUser);
        $this->getJson('/api/medical-records/patient/'.$ownerPatient->getKey())
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'MEDICAL_RECORD_FORBIDDEN');
    }

    public function test_receptionist_can_read_any_patients_history(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor, ['status' => DoctorSchedule::STATUS_BOOKED]);
        [, $patient] = $this->makePatientUser();
        $appointment = $this->makeAppointment($patient, $doctor, $schedule, [
            'status' => Appointment::STATUS_CHECKED_IN,
        ]);

        Sanctum::actingAs($this->makeReceptionist());
        $this->postJson('/api/medical-records', [
            'appointment_id' => $appointment->getKey(),
            'symptoms' => 'Demam',
            'diagnosis' => 'ISPA',
            'treatment' => 'Paracetamol',
        ])->assertStatus(201);

        $this->getJson('/api/medical-records/patient/'.$patient->getKey())
            ->assertOk()
            ->assertJsonCount(1, 'data');
    }
}
