<?php

namespace Database\Seeders;

use App\Models\Doctor;
use App\Models\DoctorSchedule;
use App\Models\Patient;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed the application's database.
     */
    public function run(): void
    {
        $password = 'password123';

        $receptionist = User::query()->updateOrCreate(
            ['email' => 'resepsionis@smartclinic.test'],
            [
                'name' => 'Rina Resepsionis',
                'password' => $password,
                'role' => User::ROLE_RECEPTIONIST,
            ],
        );

        $doctorUsers = [
            [
                'user' => User::query()->updateOrCreate(
                    ['email' => 'dokter.andi@smartclinic.test'],
                    [
                        'name' => 'dr. Andi Wijaya',
                        'password' => $password,
                        'role' => User::ROLE_DOCTOR,
                    ],
                ),
                'profile' => [
                    'full_name' => 'dr. Andi Wijaya',
                    'specialization' => 'Umum',
                    'sip_number' => 'SIP-DOK-0001',
                ],
            ],
            [
                'user' => User::query()->updateOrCreate(
                    ['email' => 'dokter.siti@smartclinic.test'],
                    [
                        'name' => 'drg. Siti Lestari',
                        'password' => $password,
                        'role' => User::ROLE_DOCTOR,
                    ],
                ),
                'profile' => [
                    'full_name' => 'drg. Siti Lestari',
                    'specialization' => 'Gigi',
                    'sip_number' => 'SIP-DOK-0002',
                ],
            ],
        ];

        $doctors = [];

        foreach ($doctorUsers as $doctorData) {
            $doctors[] = Doctor::query()->updateOrCreate(
                ['sip_number' => $doctorData['profile']['sip_number']],
                [
                    'user_id' => $doctorData['user']->getKey(),
                    'full_name' => $doctorData['profile']['full_name'],
                    'specialization' => $doctorData['profile']['specialization'],
                    'is_active' => true,
                ],
            );
        }

        $patientUsers = [
            [
                'name' => 'Budi Santoso',
                'email' => 'budi@example.test',
                'nik' => '3201010101010001',
                'birth_date' => '1995-04-12',
                'gender' => 'L',
                'phone' => '081234567801',
                'address' => 'Jl. Merdeka No. 10, Bogor',
                'insurance_number' => 'BPJS-0000000001',
            ],
            [
                'name' => 'Ayu Lestari',
                'email' => 'ayu@example.test',
                'nik' => '3201010101010002',
                'birth_date' => '1998-09-23',
                'gender' => 'P',
                'phone' => '081234567802',
                'address' => 'Jl. Pajajaran No. 25, Bogor',
                'insurance_number' => null,
            ],
        ];

        foreach ($patientUsers as $patientData) {
            $user = User::query()->updateOrCreate(
                ['email' => $patientData['email']],
                [
                    'name' => $patientData['name'],
                    'password' => $password,
                    'role' => User::ROLE_PATIENT,
                ],
            );

            Patient::query()->updateOrCreate(
                ['nik' => $patientData['nik']],
                [
                    'user_id' => $user->getKey(),
                    'full_name' => $patientData['name'],
                    'birth_date' => $patientData['birth_date'],
                    'gender' => $patientData['gender'],
                    'phone' => $patientData['phone'],
                    'address' => $patientData['address'],
                    'insurance_number' => $patientData['insurance_number'],
                    'is_insurance_verified' => $patientData['insurance_number'] !== null,
                ],
            );
        }

        // A walk-in patient registered by the receptionist (no login account).
        Patient::query()->updateOrCreate(
            ['nik' => '3201010101010003'],
            [
                'user_id' => null,
                'full_name' => 'Rizky Pratama',
                'birth_date' => '1990-01-15',
                'gender' => 'L',
                'phone' => '081234567803',
                'address' => 'Jl. Sukasari No. 7, Bogor',
                'insurance_number' => null,
                'is_insurance_verified' => false,
            ],
        );

        $slotTimes = [
            ['09:00:00', '09:30:00'],
            ['10:00:00', '10:30:00'],
            ['11:00:00', '11:30:00'],
        ];

        $dates = [
            Carbon::today()->addDay()->toDateString(),
            Carbon::today()->addDays(2)->toDateString(),
        ];

        foreach ($doctors as $doctor) {
            foreach ($dates as $date) {
                foreach ($slotTimes as [$startTime, $endTime]) {
                    DoctorSchedule::query()->firstOrCreate(
                        [
                            'doctor_id' => $doctor->getKey(),
                            'schedule_date' => $date,
                            'start_time' => $startTime,
                        ],
                        [
                            'end_time' => $endTime,
                            'status' => DoctorSchedule::STATUS_AVAILABLE,
                        ],
                    );
                }
            }
        }

        $this->command?->info('Smart Clinic seeded. Receptionist: resepsionis@smartclinic.test / '.$password);
        $this->command?->info('Patients: budi@example.test, ayu@example.test / '.$password);
        $this->command?->info('Doctors: dokter.andi@smartclinic.test, dokter.siti@smartclinic.test / '.$password);
        $this->command?->info('Receptionist id: '.$receptionist->getKey());
    }
}
