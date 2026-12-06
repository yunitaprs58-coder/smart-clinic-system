<?php

namespace Tests\Feature\Appointment;

use App\Models\Appointment;
use App\Models\DoctorSchedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\CreatesClinicData;
use Tests\TestCase;

class AppointmentTest extends TestCase
{
    use CreatesClinicData, RefreshDatabase;

    public function test_patient_books_an_available_slot_and_slot_becomes_booked(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor);
        [$user, $patient] = $this->makePatientUser();

        Sanctum::actingAs($user);

        $response = $this->postJson('/api/appointments', [
            'doctor_schedule_id' => $schedule->getKey(),
            'complaint' => 'Demam tiga hari',
        ]);

        $response
            ->assertStatus(201)
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.status', Appointment::STATUS_CONFIRMED)
            ->assertJsonPath('data.patient_id', $patient->getKey())
            ->assertJsonPath('data.doctor_schedule_id', $schedule->getKey());

        $this->assertDatabaseHas('appointments', [
            'patient_id' => $patient->getKey(),
            'doctor_schedule_id' => $schedule->getKey(),
            'status' => Appointment::STATUS_CONFIRMED,
        ]);

        $this->assertDatabaseHas('doctor_schedules', [
            'id' => $schedule->getKey(),
            'status' => DoctorSchedule::STATUS_BOOKED,
        ]);
    }

    public function test_second_patient_booking_the_same_slot_returns_409_and_creates_no_extra_record(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor);
        [$firstUser] = $this->makePatientUser();
        [$secondUser] = $this->makePatientUser();

        Sanctum::actingAs($firstUser);
        $this->postJson('/api/appointments', [
            'doctor_schedule_id' => $schedule->getKey(),
        ])->assertStatus(201);

        Sanctum::actingAs($secondUser);
        $this->postJson('/api/appointments', [
            'doctor_schedule_id' => $schedule->getKey(),
        ])
            ->assertStatus(409)
            ->assertJsonPath('error_code', 'SLOT_ALREADY_BOOKED');

        $this->assertDatabaseCount('appointments', 1);
        $this->assertDatabaseHas('doctor_schedules', [
            'id' => $schedule->getKey(),
            'status' => DoctorSchedule::STATUS_BOOKED,
        ]);
    }

    public function test_unique_index_still_returns_409_when_the_schedule_status_is_stale(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor);
        [, $firstPatient] = $this->makePatientUser();

        $this->makeAppointment($firstPatient, $doctor, $schedule);

        // Simulate an inconsistent row (e.g. a manual DB edit): the schedule
        // still says "available" even though UNIQUE(appointments.doctor_schedule_id)
        // is already occupied. The row-lock check alone cannot catch this, so the
        // unique-index fallback must still return a clean 409 instead of a 500.
        $schedule->update(['status' => DoctorSchedule::STATUS_AVAILABLE]);

        [$secondUser] = $this->makePatientUser();
        Sanctum::actingAs($secondUser);

        $this->postJson('/api/appointments', [
            'doctor_schedule_id' => $schedule->getKey(),
        ])
            ->assertStatus(409)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error_code', 'SLOT_ALREADY_BOOKED');

        $this->assertDatabaseCount('appointments', 1);
    }

    public function test_unauthenticated_booking_returns_401(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor);

        $this->postJson('/api/appointments', [
            'doctor_schedule_id' => $schedule->getKey(),
        ])
            ->assertStatus(401)
            ->assertJsonPath('error_code', 'UNAUTHENTICATED');
    }

    public function test_receptionist_can_book_on_behalf_of_a_walk_in_patient(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor);
        [, $patient] = $this->makePatientUser();

        Sanctum::actingAs($this->makeReceptionist());

        $this->postJson('/api/appointments', [
            'doctor_schedule_id' => $schedule->getKey(),
            'patient_id' => $patient->getKey(),
            'complaint' => 'Kontrol rutin',
        ])
            ->assertStatus(201)
            ->assertJsonPath('data.patient_id', $patient->getKey());
    }

    public function test_receptionist_booking_without_patient_id_returns_422(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor);

        Sanctum::actingAs($this->makeReceptionist());

        $this->postJson('/api/appointments', [
            'doctor_schedule_id' => $schedule->getKey(),
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('patient_id');
    }

    public function test_unknown_schedule_returns_404(): void
    {
        [$user] = $this->makePatientUser();
        Sanctum::actingAs($user);

        $this->postJson('/api/appointments', [
            'doctor_schedule_id' => 99999,
        ])
            ->assertStatus(404)
            ->assertJsonPath('error_code', 'SCHEDULE_NOT_FOUND');
    }

    public function test_expired_schedule_returns_422(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor, [
            'schedule_date' => now()->subDay()->toDateString(),
        ]);
        [$user] = $this->makePatientUser();

        Sanctum::actingAs($user);

        $this->postJson('/api/appointments', [
            'doctor_schedule_id' => $schedule->getKey(),
        ])
            ->assertStatus(422)
            ->assertJsonPath('error_code', 'SLOT_EXPIRED');
    }

    public function test_patient_can_cancel_own_appointment_and_slot_becomes_available_again(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor, ['status' => DoctorSchedule::STATUS_BOOKED]);
        [$user, $patient] = $this->makePatientUser();
        $appointment = $this->makeAppointment($patient, $doctor, $schedule);

        Sanctum::actingAs($user);

        $this->patchJson('/api/appointments/'.$appointment->getKey().'/cancel')
            ->assertOk()
            ->assertJsonPath('data.schedule.status', DoctorSchedule::STATUS_AVAILABLE);

        $this->assertDatabaseMissing('appointments', ['id' => $appointment->getKey()]);
        $this->assertDatabaseHas('doctor_schedules', [
            'id' => $schedule->getKey(),
            'status' => DoctorSchedule::STATUS_AVAILABLE,
        ]);
    }

    public function test_patient_cannot_cancel_another_patients_appointment(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor, ['status' => DoctorSchedule::STATUS_BOOKED]);
        [, $owner] = $this->makePatientUser();
        [$otherUser] = $this->makePatientUser();
        $appointment = $this->makeAppointment($owner, $doctor, $schedule);

        Sanctum::actingAs($otherUser);

        $this->patchJson('/api/appointments/'.$appointment->getKey().'/cancel')
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'APPOINTMENT_FORBIDDEN');

        $this->assertDatabaseHas('appointments', ['id' => $appointment->getKey()]);
    }

    public function test_completed_appointment_cannot_be_cancelled(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor, ['status' => DoctorSchedule::STATUS_BOOKED]);
        [$user, $patient] = $this->makePatientUser();
        $appointment = $this->makeAppointment($patient, $doctor, $schedule, [
            'status' => Appointment::STATUS_COMPLETED,
        ]);

        Sanctum::actingAs($user);

        $this->patchJson('/api/appointments/'.$appointment->getKey().'/cancel')
            ->assertStatus(409)
            ->assertJsonPath('error_code', 'APPOINTMENT_ALREADY_COMPLETED');
    }

    public function test_patient_only_sees_own_appointments(): void
    {
        $doctor = $this->makeDoctor();
        $firstSchedule = $this->makeSchedule($doctor, ['start_time' => '10:00:00']);
        $secondSchedule = $this->makeSchedule($doctor, ['start_time' => '11:00:00']);
        [$firstUser, $firstPatient] = $this->makePatientUser();
        [, $secondPatient] = $this->makePatientUser();

        $this->makeAppointment($firstPatient, $doctor, $firstSchedule);
        $this->makeAppointment($secondPatient, $doctor, $secondSchedule);

        Sanctum::actingAs($firstUser);

        $this->getJson('/api/appointments')
            ->assertOk()
            ->assertJsonCount(1, 'data.appointments')
            ->assertJsonPath('data.appointments.0.patient_id', $firstPatient->getKey());
    }

    public function test_receptionist_can_verify_arrival_and_patient_cannot(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor, ['status' => DoctorSchedule::STATUS_BOOKED]);
        [$user, $patient] = $this->makePatientUser();
        $appointment = $this->makeAppointment($patient, $doctor, $schedule);

        Sanctum::actingAs($user);
        $this->patchJson('/api/appointments/'.$appointment->getKey().'/verify')
            ->assertStatus(403);

        Sanctum::actingAs($this->makeReceptionist());
        $this->patchJson('/api/appointments/'.$appointment->getKey().'/verify')
            ->assertOk()
            ->assertJsonPath('data.status', Appointment::STATUS_CHECKED_IN);
    }
}
