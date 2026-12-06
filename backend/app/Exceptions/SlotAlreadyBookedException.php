<?php

namespace App\Exceptions;

use App\Models\DoctorSchedule;

class SlotAlreadyBookedException extends ApiException
{
    public function __construct(?DoctorSchedule $schedule = null)
    {
        $time = $schedule?->start_time
            ? substr((string) $schedule->start_time, 0, 5)
            : null;

        $message = $time
            ? "Slot jadwal dokter pada pukul {$time} sudah dipesan oleh pasien lain. Silakan pilih waktu lain."
            : 'Slot jadwal dokter pada waktu tersebut sudah dipesan oleh pasien lain. Silakan pilih waktu lain.';

        parent::__construct($message, 'SLOT_ALREADY_BOOKED', 409);
    }
}
