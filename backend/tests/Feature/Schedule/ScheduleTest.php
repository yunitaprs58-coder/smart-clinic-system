<?php

namespace Tests\Feature\Schedule;

use App\Models\DoctorSchedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\CreatesClinicData;
use Tests\TestCase;

class ScheduleTest extends TestCase
{
    use CreatesClinicData, RefreshDatabase;

    public function test_receptionist_can_create_a_doctor_schedule(): void
    {
        $doctor = $this->makeDoctor();
        Sanctum::actingAs($this->makeReceptionist());

        $response = $this->postJson('/api/schedules', [
            'doctor_id' => $doctor->getKey(),
            'schedule_date' => now()->addDay()->toDateString(),
            'start_time' => '09:00',
            'end_time' => '09:30',
        ]);

        $response
            ->assertStatus(201)
            ->assertJsonPath('data.status', DoctorSchedule::STATUS_AVAILABLE)
            ->assertJsonPath('data.start_time', '09:00:00');

        $this->assertDatabaseHas('doctor_schedules', [
            'doctor_id' => $doctor->getKey(),
            'start_time' => '09:00:00',
            'status' => DoctorSchedule::STATUS_AVAILABLE,
        ]);
    }

    public function test_duplicate_doctor_date_and_start_time_returns_409(): void
    {
        $doctor = $this->makeDoctor();
        $this->makeSchedule($doctor, [
            'schedule_date' => now()->addDay()->toDateString(),
            'start_time' => '09:00:00',
        ]);

        Sanctum::actingAs($this->makeReceptionist());

        $this->postJson('/api/schedules', [
            'doctor_id' => $doctor->getKey(),
            'schedule_date' => now()->addDay()->toDateString(),
            'start_time' => '09:00',
            'end_time' => '09:30',
        ])
            ->assertStatus(409)
            ->assertJsonPath('error_code', 'SCHEDULE_SLOT_DUPLICATE');
    }

    public function test_patient_cannot_create_a_schedule(): void
    {
        $doctor = $this->makeDoctor();
        [$user] = $this->makePatientUser();
        Sanctum::actingAs($user);

        $this->postJson('/api/schedules', [
            'doctor_id' => $doctor->getKey(),
            'schedule_date' => now()->addDay()->toDateString(),
            'start_time' => '09:00',
            'end_time' => '09:30',
        ])
            ->assertStatus(403)
            ->assertJsonPath('error_code', 'ROLE_FORBIDDEN');
    }

    public function test_past_schedule_date_returns_422(): void
    {
        $doctor = $this->makeDoctor();
        Sanctum::actingAs($this->makeReceptionist());

        $this->postJson('/api/schedules', [
            'doctor_id' => $doctor->getKey(),
            'schedule_date' => now()->subDay()->toDateString(),
            'start_time' => '09:00',
            'end_time' => '09:30',
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('schedule_date');
    }

    public function test_unknown_doctor_returns_404(): void
    {
        Sanctum::actingAs($this->makeReceptionist());

        $this->postJson('/api/schedules', [
            'doctor_id' => 99999,
            'schedule_date' => now()->addDay()->toDateString(),
            'start_time' => '09:00',
            'end_time' => '09:30',
        ])
            ->assertStatus(404)
            ->assertJsonPath('error_code', 'DOCTOR_NOT_FOUND');
    }

    public function test_end_time_before_start_time_returns_422(): void
    {
        $doctor = $this->makeDoctor();
        Sanctum::actingAs($this->makeReceptionist());

        $this->postJson('/api/schedules', [
            'doctor_id' => $doctor->getKey(),
            'schedule_date' => now()->addDay()->toDateString(),
            'start_time' => '10:00',
            'end_time' => '09:00',
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('end_time');
    }

    public function test_public_schedule_list_can_be_filtered_by_doctor_date_and_status(): void
    {
        $doctor = $this->makeDoctor();
        $otherDoctor = $this->makeDoctor();

        $target = $this->makeSchedule($doctor, [
            'schedule_date' => now()->addDay()->toDateString(),
            'start_time' => '10:00:00',
        ]);
        $this->makeSchedule($otherDoctor, [
            'schedule_date' => now()->addDay()->toDateString(),
            'start_time' => '11:00:00',
        ]);

        $this->getJson('/api/schedules?doctor_id='.$doctor->getKey().'&status=available')
            ->assertOk()
            ->assertJsonCount(1, 'data.schedules')
            ->assertJsonPath('data.schedules.0.id', $target->getKey());
    }

    public function test_receptionist_can_update_and_delete_an_available_schedule(): void
    {
        $doctor = $this->makeDoctor();
        $schedule = $this->makeSchedule($doctor);

        Sanctum::actingAs($this->makeReceptionist());

        $this->patchJson('/api/schedules/'.$schedule->getKey(), [
            'start_time' => '13:00',
            'end_time' => '13:30',
        ])
            ->assertOk()
            ->assertJsonPath('data.start_time', '13:00:00');

        $this->deleteJson('/api/schedules/'.$schedule->getKey())
            ->assertOk();

        $this->assertDatabaseMissing('doctor_schedules', ['id' => $schedule->getKey()]);
    }
}
