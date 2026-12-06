# TASKS.md — Papan Rencana Eksekusi Bertahap (Smart Clinic System)

**Tema Proyek:** Tema 1 — Sistem Reservasi Klinik Pratama (*Smart Clinic System*)
**Tech Stack:** HTML5 + Vanilla JS + Tailwind CSS (Frontend) | Laravel MVC REST API (Backend) | MySQL InnoDB (Database)
**Siklus Kerja:** Rancang Konteks $\rightarrow$ Generate Code $\rightarrow$ Integrasi & Validasi $\rightarrow$ Review & Solve (Berulang per Fitur)

## Status Board (Kanban Overview)

* [x] **Phase 0: Context Engine (Dokumen Wajib Root Repository)**
  * [x] `REQUIREMENTS.md` — Spesifikasi kebutuhan fungsional & skenario *double-booking* (selaras stack Laravel + MySQL + HTML/JS/Tailwind)
  * [x] `ARCHITECTURE.md` — Desain 3-Tier, ERD MySQL InnoDB, & alur *Pessimistic Locking* (`lockForUpdate`)
  * [x] `RULES.md` — Aturan transaksi ACID, Sanctum RBAC, format JSON API, & konvensi PSR-12 / Vanilla JS
  * [x] `TASKS.md` — Papan rencana kerja bertahap
* [ ] **Phase 1: Fondasi Database MySQL & Boilerplate Laravel REST API (70% Domain AI)**
* [ ] **Phase 2: Autentikasi Sanctum, Manajemen Pasien, & Alokasi Jadwal Dokter (70% Domain AI)**
* [ ] **Phase 3: Core Booking dengan Transaksi ACID & `lockForUpdate()` (30% Hard Problem)**
* [ ] **Phase 4: Rekam Medis Dasar & Integrasi Klien App HTML/JS/Tailwind**
* [ ] **Phase 5: Pengujian Konkurensi Ekstrem & Persiapan Presentasi Demo**

## Phase 1: Fondasi Database MySQL & Boilerplate Laravel REST API (70%)

**Target:** Menyiapkan struktur proyek 3-Tier (`backend/` Laravel dan `frontend/` HTML/JS/Tailwind), skema tabel MySQL InnoDB, dan seeder data awal.

* [ ] **T-1.1:** Inisialisasi proyek Laravel di `backend/`, aktifkan `php artisan install:api` (Laravel Sanctum), dan konfigurasi `config/cors.php` agar mengizinkan akses dari `frontend/`.
* [ ] **T-1.2:** Buat migrasi database MySQL InnoDB untuk seluruh tabel sesuai `ARCHITECTURE.md`:
  * `users` (dengan kolom `role`), `patients`, `doctors`, `doctor_schedules`, `appointments`, `medical_records`.
  * Pastikan *Foreign Key*, *Unique Constraint* `(doctor_id, schedule_date, start_time)`, dan `UNIQUE (doctor_schedule_id)` pada `appointments` terpasang.
* [ ] **T-1.3:** Buat Eloquent Models beserta relasinya (`User`, `Patient`, `Doctor`, `DoctorSchedule`, `Appointment`, `MedicalRecord`).
* [ ] **T-1.4:** Buat `DatabaseSeeder` data awal (1 akun Resepsionis, 2 akun Pasien uji, 2 Dokter, dan beberapa slot jadwal praktik pukul `09:00`, `10:00`, `11:00`).

**Kriteria Lolos Phase 1:** `php artisan migrate --seed` berjalan mulus pada MySQL InnoDB tanpa error, dan server `php artisan serve` siap menerima request API.

## Phase 2: Autentikasi Sanctum, Pendaftaran Pasien, & Jadwal Dokter (70%)

**Target:** Menyelesaikan fitur pendukung operasional klinik dengan pemisahan FormRequest–Controller–Service–Model dan kontrol akses peran (RBAC).

* [ ] **T-2.1 (Auth & RBAC):**
  * Implementasi `AuthController` (`POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`) dengan token Laravel Sanctum.
  * Buat middleware `EnsureUserHasRole` untuk membedakan akses `patient` dan `receptionist`.
* [ ] **T-2.2 (Manajemen Pasien):**
  * Implementasi `PatientController` (`GET /api/patients` dan `POST /api/patients` khusus `receptionist` untuk pasien *walk-in* atau verifikasi data/asuransi).
* [ ] **T-2.3 (Alokasi Jadwal Dokter):**
  * Implementasi `ScheduleController` (`GET /api/doctors`, `GET /api/schedules` dengan filter tanggal/dokter/status).
  * Implementasi `POST /api/schedules` (Resepsionis membuat slot praktik dokter baru; tangkap error duplikat MySQL dan kembalikan `409 Conflict`).

**Kriteria Lolos Phase 2:** Pasien dan Resepsionis dapat login dan memperoleh Bearer Token; Pasien ditolak (`403 Forbidden`) jika mencoba membuat jadwal dokter.

## Phase 3: Core Booking & "The 30% Hard Problem" (Fokus Utama Evaluasi)

**Target:** Membangun endpoint reservasi dan pembatalan di Laravel yang 100% kebal terhadap *double-booking* saat diakses bersamaan pada milidetik yang sama.

* [ ] **T-3.1 (Transaksi ACID & Pessimistic Lock di `AppointmentService`):**
  * Implementasi `bookSlot(int $patientId, int $doctorScheduleId, ?string $complaint)` menggunakan `DB::transaction()`:
    1. Kunci baris jadwal target: `$schedule = DoctorSchedule::where('id', $doctorScheduleId)->lockForUpdate()->firstOrFail();`.
    2. Validasi `$schedule->status === 'available'`.
    3. Jika tidak `available`, lempar `SlotAlreadyBookedException` (otomatis me-rollback transaksi dan mengembalikan HTTP `409 Conflict`).
    4. Jika `available`, buat record baru di `appointments` (dengan `booking_code` unik) dan ubah `$schedule->status` menjadi `'booked'`.
* [ ] **T-3.2 (Verifikasi & Pembatalan Atomik):**
  * Implementasi `PATCH /api/appointments/{id}/verify` (Resepsionis mengubah status reservasi menjadi `checked_in`).
  * Implementasi `PATCH /api/appointments/{id}/cancel` menggunakan `DB::transaction()` + `lockForUpdate()` untuk membatalkan reservasi dan mengembalikan status `doctor_schedules` menjadi `available`.
* [ ] **T-3.3 (Structured Logging Konkurensi):**
  * Tambahkan `Log::info` dan `Log::warning` di `AppointmentService` untuk mencatat proses penguncian slot, transaksi sukses, dan penolakan *race condition* di `storage/logs/laravel.log`.

**Kriteria Lolos Phase 3:** Tidak ada pola *check-then-act* tanpa `lockForUpdate()`; transaksi otomatis melakukan *rollback* jika salah satu langkah gagal.

## Phase 4: Rekam Medis Dasar & Integrasi Klien App (HTML + Vanilla JS + Tailwind CSS)

**Target:** Menyelesaikan API rekam medis dan membangun antarmuka Klien App terpisah di folder `frontend/` untuk Pasien dan Resepsionis.

* [ ] **T-4.1 (API Rekam Medis Dasar):**
  * Implementasi `MedicalRecordController` (`POST /api/medical-records` khusus Resepsionis untuk mencatat/memperbarui diagnosis pada reservasi valid, serta `GET /api/medical-records/patient/{id}` dengan validasi kepemilikan data).
* [ ] **T-4.2 (Klien App — Halaman Auth & Portal Pasien):**
  * `frontend/index.html` + `js/auth.js`: Form Login & Registrasi Pasien dengan Tailwind CSS.
  * `frontend/patient-dashboard.html` + `js/patient.js`: Daftar dokter & kartu slot waktu (`available` vs `booked`), form booking, tampilan notifikasi jelas saat menerima HTTP `409 Conflict`, serta daftar riwayat reservasi & rekam medis pribadi.
* [ ] **T-4.3 (Klien App — Dashboard Resepsionis):**
  * `frontend/receptionist-dashboard.html` + `js/receptionist.js`: Manajemen & pendaftaran pasien, form tambah jadwal praktik dokter, tabel reservasi (tombol Verifikasi Jadwal & modal/form *Update Diagnosis* Rekam Medis).

**Kriteria Lolos Phase 4:** Seluruh alur *end-to-end* dari Klien App HTML/JS (`fetch`) $\rightarrow$ Laravel REST API $\rightarrow$ MySQL berjalan mulus untuk peran Pasien dan Resepsionis.

## Phase 5: Pengujian Konkurensi Ekstrem & Persiapan Presentasi

**Target:** Membuktikan ketahanan sistem pada skenario *Edge Case* / beban ekstrem untuk demonstrasi final di depan dosen.

* [ ] **T-5.1 (Skrip Automated Concurrency Stress Test):**
  * Buat skrip `backend/tests/concurrency-test.js` (menggunakan `Promise.all` dengan `fetch` Node.js) yang menembakkan **20 request HTTP POST paralel bersamaan** dari akun pasien berbeda ke `doctor_schedule_id` yang sama (misal: Dokter A, jam `10:00`).
  * Verifikasi otomatis:
    * Tepat **1 request** mendapat `201 Created`.
    * **19 request** lainnya mendapat `409 Conflict` dengan pesan error terstruktur.
    * **0 request** mengalami `500 Internal Server Error` atau *hang*.
    * Query langsung ke tabel `appointments` di MySQL menunjukkan tepat **1 baris** untuk slot tersebut.
* [ ] **T-5.2 (Simulasi Race Condition Antar Browser):**
  * Siapkan 2 jendela browser berdampingan (Pasien 1 & Pasien 2) pada slot yang sama sebagai demo visual interaktif, didampingi tampilan `storage/logs/laravel.log`.
* [ ] **T-5.3 (Audit Akhir Deliverables):**
  * Pastikan 4 file Markdown (`REQUIREMENTS.md`, `ARCHITECTURE.md`, `RULES.md`, `TASKS.md`) berada di root repositori.
  * Lengkapi `README.md` dengan langkah instalasi Laravel, migrasi & seeder MySQL, cara membuka Frontend, dan perintah menjalankan skrip uji konkurensi.