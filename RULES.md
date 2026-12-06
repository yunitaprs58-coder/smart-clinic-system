# RULES.md — Standar Rekayasa, Aturan ACID, & Konvensi Kode

**Proyek:** Smart Clinic System (Tema 1 — Sistem Reservasi Klinik Pratama)
**Tech Stack:** HTML5 + Vanilla JS + Tailwind CSS (Frontend) | Laravel MVC REST API (Backend) | MySQL InnoDB (Database)
**Peran Dokumen:** Pedoman mutlak (*guardrails*) bagi pengembang dan AI selama pembuatan kode agar sistem terhindar dari *The Demo-Quality Trap*.

## 1. Aturan Emas Integritas Data & Transaksi ACID (Wajib Dipatuhi)

Aturan pada bagian ini berkaitan langsung dengan penilaian **The 30% Hard Problem** dan **tidak boleh dilanggar** dalam kondisi apa pun:

1. **Dilarang Melakukan *Check-Then-Act* Tanpa Lock:**
   * ❌ **SALAH:** Melakukan `DoctorSchedule::find($id)` terlebih dahulu, mengecek `if ($schedule->status === 'available')` di PHP, lalu menjalankan `Appointment::create(...)`. Pola ini pasti menghasilkan *double-booking* saat terjadi *race condition*.
   * ✅ **BENAR:** Seluruh proses wajib berada dalam satu blok `DB::transaction()` dengan *pessimistic row lock*:
     ```php
     $schedule = DoctorSchedule::where('id', $scheduleId)
         ->lockForUpdate()
         ->firstOrFail();
     ```
2. **Gunakan Engine Transaksional MySQL InnoDB:**
   * Seluruh tabel wajib menggunakan storage engine **InnoDB** (bukan MyISAM) agar `lockForUpdate()`, `DB::rollBack()`, dan `FOREIGN KEY` berfungsi sepenuhnya.
3. **Konstrain Unik di Level Database (Defense-in-Depth):**
   * Jangan hanya mengandalkan validasi Laravel (`Rule::unique`). Tabel `doctor_schedules` wajib memiliki `UNIQUE (doctor_id, schedule_date, start_time)` dan tabel `appointments` wajib memiliki `UNIQUE (doctor_schedule_id)`.
4. **Penanganan Konflik Harus Eksplisit (`409 Conflict`):**
   * Jika transaksi gagal karena slot sudah terisi (`$schedule->status !== 'available'`) atau menangkap `QueryException` dengan kode duplikat MySQL (`23000` / error code `1062`), API wajib mengembalikan HTTP **`409 Conflict`** dengan pesan yang jelas, bukan `500 Internal Server Error`.
5. **Batas Waktu Kunci (*Lock Timeout*):**
   * Pastikan konfigurasi `innodb_lock_wait_timeout` pada MySQL bernilai terkendali (misalnya 3–5 detik) sehingga request yang mengantre pada beban ekstrem gagal secara bersih tanpa menggantung server Laravel.

## 2. Aturan Arsitektur 3-Tier & Pemisahan MVC Laravel

1. **Klien App (HTML/JS) Tidak Boleh Mengakses Database Langsung:**
   * Seluruh komunikasi data dari folder `frontend/` wajib melalui endpoint REST API Laravel (`http://localhost:8000/api/...`) menggunakan `fetch()`.
   * Pastikan konfigurasi CORS Laravel (`config/cors.php`) mengizinkan origin dari server lokal Frontend.
2. **Pemisahan Tanggung Jawab di Laravel (Controller – Service – Model):**
   * **FormRequest (`app/Http/Requests/`):** Menangani seluruh validasi bentuk input HTTP (format NIK 16 digit, tanggal valid, field wajib).
   * **Controller (`app/Http/Controllers/Api/`):** Tipis (*thin controller*), hanya menerima request tervalidasi, memanggil `Service`, dan mengembalikan `response()->json(...)`. **Dilarang menulis transaksi database kompleks langsung di Controller.**
   * **Service (`app/Services/`):** Tempat seluruh logika bisnis, pengendalian `DB::transaction()`, `lockForUpdate()`, dan pelemparan *domain exception* berada.
   * **Model (`app/Models/`):** Mendefinisikan `$fillable`, `$casts`, dan relasi Eloquent (`belongsTo`, `hasOne`, `hasMany`).
3. **Zero Trust terhadap Input Frontend:**
   * Validasi HTML5 (`required`, `maxlength="16"`) dan JavaScript di sisi klien hanya untuk kenyamanan UX; Laravel tetap wajib memvalidasi ulang seluruh payload di sisi server.

## 3. Standar Keamanan & Otorisasi (Sanctum & RBAC)

1. **Autentikasi Token:**
   * Gunakan **Laravel Sanctum** untuk menerbitkan Personal Access Token saat login dan memproteksi endpoint privat dengan middleware `auth:sanctum`.
   * Password wajib di-*hash* menggunakan `Hash::make()` (bcrypt).
2. **Otorisasi Berbasis Peran (*Role-Based Access Control*):**
   * Buat middleware khusus (misal `EnsureUserHasRole`) untuk membatasi akses berdasarkan kolom `users.role` (`patient`, `receptionist`, `doctor`).
   * `patient` hanya boleh membuat reservasi untuk profil pasien miliknya sendiri dan melihat rekam medis miliknya sendiri.
   * `receptionist` berwenang mendaftarkan pasien, mengatur jadwal dokter, memverifikasi kedatangan, dan memperbarui rekam medis dasar.
3. **Anti SQL Injection & XSS:**
   * Gunakan Eloquent ORM atau Query Builder terparameterisasi; hindari `DB::raw()` dengan interpolasi variabel langsung.
   * Pada Frontend Vanilla JS, gunakan `textContent` (atau fungsi *escape HTML*) saat merender input teks pengguna (nama pasien, keluhan, diagnosis) ke DOM untuk mencegah XSS.

## 4. Kontrak Format Respons REST API (Konsistensi JSON)

Seluruh endpoint REST API Laravel wajib mengembalikan struktur JSON yang seragam:

### 4.1 Respons Sukses (`200 OK` / `201 Created`)
```json
{
  "success": true,
  "message": "Reservasi jadwal dokter berhasil dibuat.",
  "data": {
    "id": 42,
    "booking_code": "CLN-20261125-042",
    "status": "confirmed"
  }
}
```

### 4.2 Respons Error (`400`, `401`, `403`, `404`, `409`, `422`, `500`)
```json
{
  "success": false,
  "error_code": "SLOT_ALREADY_BOOKED",
  "message": "Slot jadwal dokter pada pukul 10:00 sudah dipesan oleh pasien lain. Silakan pilih waktu lain."
}
```

### 4.3 Daftar HTTP Status Code Wajib
* `200 OK` — Permintaan GET/PATCH berhasil.
* `201 Created` — Data baru (registrasi, jadwal, reservasi, rekam medis) berhasil dibuat.
* `401 Unauthorized` — Token Sanctum tidak ada atau tidak valid.
* `403 Forbidden` — Peran pengguna (`role`) tidak diizinkan mengakses endpoint/data tersebut.
* `404 Not Found` — Data dokter, pasien, atau jadwal tidak ditemukan.
* `409 Conflict` — Konflik integritas data (duplikasi NIK, atau **slot jadwal sudah di-booking saat race condition**).
* `422 Unprocessable Entity` — Validasi input `FormRequest` gagal.

## 5. Konvensi Penamaan & Clean Code

1. **Penamaan Database & Kolom MySQL:** `snake_case` dan jamak untuk tabel (`doctor_schedules`, `medical_records`, `booking_code`), serta huruf kecil untuk nilai enum (`available`, `booked`, `confirmed`, `cancelled`).
2. **Penamaan Kode PHP (Laravel — PSR-12):**
   * Class (Controller, Service, Model, Request): `PascalCase` (`AppointmentService`, `StoreAppointmentRequest`).
   * Method & variabel: `camelCase` (`bookDoctorSlot`, `$doctorScheduleId`).
3. **Penamaan Kode Frontend (Vanilla JS & HTML):**
   * File HTML & JS: `kebab-case` (`patient-dashboard.html`, `receptionist-dashboard.html`).
   * Fungsi & variabel JS: `camelCase` (`fetchAvailableSchedules`, `submitBookingRequest`).
   * Styling murni menggunakan utility class **Tailwind CSS** (hindari penulisan inline style berulang).
4. **Pencatatan Log (*Structured Logging*):**
   * Gunakan `Log::info(...)` dan `Log::warning(...)` pada `AppointmentService` untuk mencatat proses penguncian slot, transaksi sukses, serta penolakan *race condition* di `storage/logs/laravel.log` sebagai bukti audit saat presentasi.
5. **Dilarang Hardcode Kredensial:**
   * Kredensial database dan konfigurasi aplikasi wajib disimpan di `backend/.env` (dan tidak di-commit ke Git).

## 6. Aturan Pengujian (Testing Rules)

1. Setiap endpoint inti wajib diuji alur normal (*Happy Path*) dan alur gagal (*Edge Case*).
2. Wajib tersedia minimal **1 skrip pengujian otomatis konkurensi** di `backend/tests/concurrency-test.js` (atau skrip paralel PHP/Python) yang menembakkan minimal **20 request HTTP POST paralel secara bersamaan** ke `doctor_schedule_id` yang sama, dan memverifikasi bahwa:
   * Jumlah HTTP `201 Created` === **1**
   * Jumlah HTTP `409 Conflict` === $N - 1$
   * Jumlah HTTP `500 Internal Server Error` === **0**