<?php

namespace App\Http\Requests\Schedule;

use App\Models\DoctorSchedule;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateScheduleRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Normalize HTML time inputs (HH:MM) to database TIME values (HH:MM:SS).
     */
    protected function prepareForValidation(): void
    {
        foreach (['start_time', 'end_time'] as $field) {
            $value = $this->input($field);

            if (is_string($value) && preg_match('/^\d{2}:\d{2}$/', $value) === 1) {
                $this->merge([$field => $value.':00']);
            }
        }
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'doctor_id' => ['sometimes', 'required', 'integer'],
            'schedule_date' => ['sometimes', 'required', 'date', 'after_or_equal:today'],
            'start_time' => ['sometimes', 'required', 'date_format:H:i:s'],
            'end_time' => ['sometimes', 'required', 'date_format:H:i:s'],
            'status' => ['sometimes', 'required', Rule::in(['available', 'cancelled'])],
        ];
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                if ($validator->errors()->hasAny(['start_time', 'end_time'])) {
                    return;
                }

                /** @var DoctorSchedule|null $schedule */
                $schedule = $this->route('schedule');

                $startTime = $this->input('start_time', $schedule?->start_time);
                $endTime = $this->input('end_time', $schedule?->end_time);

                if ($startTime !== null && $endTime !== null && strtotime((string) $endTime) <= strtotime((string) $startTime)) {
                    $validator->errors()->add('end_time', 'Jam selesai harus lebih besar dari jam mulai.');
                }
            },
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'schedule_date.after_or_equal' => 'Tanggal jadwal tidak boleh di masa lalu.',
            'start_time.date_format' => 'Format jam mulai harus HH:MM atau HH:MM:SS.',
            'end_time.date_format' => 'Format jam selesai harus HH:MM atau HH:MM:SS.',
        ];
    }
}
