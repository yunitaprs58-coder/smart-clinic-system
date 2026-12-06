<?php

namespace App\Http\Requests\Appointment;

use App\Models\User;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest;

class StoreAppointmentRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'doctor_schedule_id' => ['required', 'integer'],
            'patient_id' => ['nullable', 'integer'],
            'complaint' => ['nullable', 'string', 'max:2000'],
        ];
    }

    /**
     * Receptionists book on behalf of a patient, so a patient id is required.
     *
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                if ($this->user()?->hasRole(User::ROLE_RECEPTIONIST) && ! $this->filled('patient_id')) {
                    $validator->errors()->add(
                        'patient_id',
                        'Pasien wajib dipilih untuk reservasi yang dibuat oleh resepsionis.',
                    );
                }
            },
        ];
    }
}
