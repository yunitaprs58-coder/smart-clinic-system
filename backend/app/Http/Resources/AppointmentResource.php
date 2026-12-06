<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class AppointmentResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'booking_code' => $this->booking_code,
            'patient_id' => $this->patient_id,
            'doctor_id' => $this->doctor_id,
            'doctor_schedule_id' => $this->doctor_schedule_id,
            'complaint' => $this->complaint,
            'status' => $this->status,
            'patient' => $this->whenLoaded('patient', fn () => new PatientResource($this->patient)),
            'doctor' => $this->whenLoaded('doctor', fn () => new DoctorResource($this->doctor)),
            'doctor_schedule' => $this->whenLoaded(
                'doctorSchedule',
                fn () => new DoctorScheduleResource($this->doctorSchedule),
            ),
            'medical_record' => $this->whenLoaded(
                'medicalRecord',
                fn () => new MedicalRecordResource($this->medicalRecord),
            ),
            'created_at' => $this->created_at?->toISOString(),
            'updated_at' => $this->updated_at?->toISOString(),
        ];
    }
}
