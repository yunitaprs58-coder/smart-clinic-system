# ARCHITECTURE.md — Sistem Reservasi Klinik Pratama (Smart Clinic System)

**Tema Proyek:** Tema 1 — Sistem Reservasi Klinik Pratama (*Smart Clinic System*)
**Pola Arsitektur:** 3-Tier Architecture (*HTML/JS/Tailwind Client — Laravel MVC REST API — MySQL InnoDB*)
**Fokus Rekayasa Utama (30%):** Integritas Jadwal, *Pessimistic Row Locking* (`lockForUpdate()`), & Transaksi ACID Anti-*Double-Booking*

## 1. Gambaran Umum Arsitektur 3-Tier

Sesuai spesifikasi wajib pada panduan proyek, **Smart Clinic System** dipisahkan menjadi tiga lapisan (*tier*) independen yang berkomunikasi melalui kontrak RESTful JSON:

```
+-------------------------------------------------------------------------+
| TIER 1: KLIEN APP (HTML5 + Vanilla JavaScript + Tailwind CSS)           |
| - Halaman terpisah untuk Aktor: Pasien & Resepsionis                    |
| - Validasi input form (JS), manajemen state (localStorage), Fetch API   |
+------------------------------------+------------------------------------+
                                     | HTTP / JSON (REST API + Bearer Token)
                                     v
+-------------------------------------------------------------------------+
| TIER 2: LOGIKA BISNIS (Laravel MVC REST API)                            |
| - Routes (api.php) & Middleware (Sanctum Auth + Role Check)             |
| - Controller : Parsing HTTP request, FormRequest validation, JSON Resp  |
| - Service    : Orkestrasi DB::transaction() & aturan bisnis klinik      |
| - Model      : Eloquent ORM & relasi entitas                            |
+------------------------------------+------------------------------------+
                                     | PDO / MySQL Transaction (ACID + Lock)
                                     v
+-------------------------------------------------------------------------+
| TIER 3: RELATIONAL DATABASE (MySQL 8.0+ / MariaDB - InnoDB Engine)      |
| - Foreign Keys, Unique Constraints, Row-Level Locking (FOR UPDATE)      |
+-------------------------------------------------------------------------+
```

### Tanggung Jawab Tiap Tier

1. **Tier 1 — Klien App (HTML5 + Vanilla JS + Tailwind CSS):**
   * Terdiri dari antarmuka berbasis peran: **Portal Pasien** (cari jadwal, booking, lihat rekam medis pribadi) dan **Dashboard Resepsionis** (registrasi pasien, kelola slot dokter, verifikasi jadwal, *update diagnosis*).
   * Menggunakan modul JavaScript (`api.js`, `auth.js`, `patient.js`, `receptionist.js`) untuk mengelola token Sanctum, validasi form sebelum kirim, serta menampilkan peringatan ramah pengguna saat menerima HTTP `409 Conflict`.

2. **Tier 2 — Logika Bisnis (Laravel MVC REST API):**
   * **Controller (`app/Http/Controllers/Api/`):** Menerima request HTTP, memanfaatkan `FormRequest` untuk validasi input, memanggil `Service`, dan mengembalikan respons JSON terstandar.
   * **Service (`app/Services/`):** Menegakkan aturan bisnis (misal: slot harus berstatus `available`, waktu praktik belum lewat) dan membungkus operasi kritis dalam `DB::transaction()`.
   * **Model (`app/Models/`):** Eloquent Model yang memetakan tabel relasional, relasi `hasMany` / `belongsTo`, dan *mass assignment protection*.

3. **Tier 3 — Relational Database (MySQL InnoDB):**
   * Menggunakan storage engine **InnoDB** untuk mendukung transaksi ACID penuh, *row-level locking*, *Foreign Key constraints*, dan *Unique Index*.

## 2. Desain Skema Database Relasional (ERD)

Sistem menggunakan enam tabel utama yang saling berelasi untuk mendukung autentikasi peran, pendaftaran pasien, manajemen jadwal dokter, reservasi eksklusif, dan rekam medis dasar.

### 2.1 Diagram Relasi Entitas (ERD Textual)

```
[users] 1 --- 0..1 [patients]
  | 1                  | 1
  |                    |
  | 0..1               | *
[doctors] 1 ------- * [doctor_schedules] 1 ------- 0..1 [appointments]
                                                              | 1
                                                              |
                                                              | 0..1
                                                      [medical_records]
```

### 2.2 Spesifikasi Tabel & Konstrain (MySQL InnoDB)

#### 1. Tabel `users` (Autentikasi Sanctum & Otorisasi Peran)
| Kolom | Tipe Data (MySQL) | Konstrain | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY, AUTO_INCREMENT` | ID unik pengguna |
| `name` | `VARCHAR(255)` | `NOT NULL` | Nama lengkap pengguna |
| `email` | `VARCHAR(255)` | `UNIQUE, NOT NULL` | Email untuk login |
| `role` | `ENUM('patient', 'receptionist', 'doctor')` | `NOT NULL, DEFAULT 'patient'` | Peran akses sistem |
| `password` | `VARCHAR(255)` | `NOT NULL` | Hash kata sandi (`Hash::make`) |
| `created_at`, `updated_at` | `TIMESTAMP` | `NULLABLE` | Timestamp bawaan Laravel |

#### 2. Tabel `patients` (Data Pasien)
| Kolom | Tipe Data (MySQL) | Konstrain | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY, AUTO_INCREMENT` | ID unik pasien |
| `user_id` | `BIGINT UNSIGNED` | `NULLABLE, FOREIGN KEY -> users(id)` | Terhubung ke akun user (null jika daftar walk-in) |
| `nik` | `VARCHAR(16)` | `UNIQUE, NOT NULL` | Nomor Induk Kependudukan (mencegah duplikasi) |
| `full_name` | `VARCHAR(255)` | `NOT NULL` | Nama lengkap pasien |
| `birth_date` | `DATE` | `NOT NULL` | Tanggal lahir |
| `gender` | `ENUM('L', 'P')` | `NOT NULL` | Jenis kelamin |
| `phone` | `VARCHAR(20)` | `NOT NULL` | Nomor telepon aktif |
| `address` | `TEXT` | `NULLABLE` | Alamat domisili |
| `insurance_number` | `VARCHAR(50)` | `NULLABLE` | Nomor BPJS / Asuransi penjamin |
| `is_insurance_verified` | `BOOLEAN` | `DEFAULT FALSE` | Status verifikasi penjamin |
| `created_at`, `updated_at` | `TIMESTAMP` | `NULLABLE` | Timestamp bawaan Laravel |

#### 3. Tabel `doctors` (Data Dokter)
| Kolom | Tipe Data (MySQL) | Konstrain | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY, AUTO_INCREMENT` | ID unik dokter |
| `user_id` | `BIGINT UNSIGNED` | `NULLABLE, FOREIGN KEY -> users(id)` | Opsional akun dokter |
| `full_name` | `VARCHAR(255)` | `NOT NULL` | Nama lengkap dan gelar dokter |
| `specialization` | `VARCHAR(100)` | `NOT NULL` | Poli / spesialisasi (Umum, Gigi, KIA, dll.) |
| `sip_number` | `VARCHAR(50)` | `UNIQUE, NOT NULL` | Nomor Surat Izin Praktik dokter |
| `is_active` | `BOOLEAN` | `DEFAULT TRUE` | Status aktif praktik |
| `created_at`, `updated_at` | `TIMESTAMP` | `NULLABLE` | Timestamp bawaan Laravel |

#### 4. Tabel `doctor_schedules` (Slot Jadwal Dokter — Kunci Konkurensi)
| Kolom | Tipe Data (MySQL) | Konstrain | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY, AUTO_INCREMENT` | ID unik slot jadwal |
| `doctor_id` | `BIGINT UNSIGNED` | `NOT NULL, FOREIGN KEY -> doctors(id)` | Dokter pemilik jadwal |
| `schedule_date` | `DATE` | `NOT NULL` | Tanggal praktik |
| `start_time` | `TIME` | `NOT NULL` | Jam mulai slot (misal: `10:00:00`) |
| `end_time` | `TIME` | `NOT NULL` | Jam selesai slot (misal: `10:30:00`) |
| `status` | `ENUM('available', 'booked', 'cancelled')` | `NOT NULL, DEFAULT 'available'` | Status ketersediaan slot |
| `created_at`, `updated_at` | `TIMESTAMP` | `NULLABLE` | Timestamp bawaan Laravel |
| *(Composite)* | `UNIQUE` | `UNIQUE (doctor_id, schedule_date, start_time)` | Mencegah slot duplikat pada dokter & jam sama |

#### 5. Tabel `appointments` (Reservasi Pasien)
| Kolom | Tipe Data (MySQL) | Konstrain | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY, AUTO_INCREMENT` | ID unik reservasi |
| `booking_code` | `VARCHAR(20)` | `UNIQUE, NOT NULL` | Kode tiket reservasi (misal: `CLN-20261125-001`) |
| `patient_id` | `BIGINT UNSIGNED` | `NOT NULL, FOREIGN KEY -> patients(id)` | Pasien yang melakukan reservasi |
| `doctor_id` | `BIGINT UNSIGNED` | `NOT NULL, FOREIGN KEY -> doctors(id)` | Dokter tujuan konsultasi |
| `doctor_schedule_id` | `BIGINT UNSIGNED` | `UNIQUE, NOT NULL, FOREIGN KEY -> doctor_schedules(id)` | Slot jadwal yang dipesan (1 slot = 1 reservasi) |
| `complaint` | `TEXT` | `NULLABLE` | Keluhan awal saat mendaftar |
| `status` | `ENUM('confirmed', 'checked_in', 'completed', 'cancelled')` | `NOT NULL, DEFAULT 'confirmed'` | Status alur kunjungan pasien |
| `created_at`, `updated_at` | `TIMESTAMP` | `NULLABLE` | Waktu reservasi dibuat |

> **Lapisan Pertahanan Ganda (Defense-in-Depth) Anti Double-Booking:**
> Selain mengunci baris `doctor_schedules` menggunakan `lockForUpdate()`, kolom `doctor_schedule_id` pada tabel `appointments` memiliki `UNIQUE KEY`. Jika slot dibatalkan, record reservasi dipindahkan/dihapus atau status dikelola secara atomik sehingga tidak pernah ada dua pasien aktif pada slot jadwal yang sama.

#### 6. Tabel `medical_records` (Rekam Medis Dasar)
| Kolom | Tipe Data (MySQL) | Konstrain | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED` | `PRIMARY KEY, AUTO_INCREMENT` | ID unik rekam medis |
| `appointment_id` | `BIGINT UNSIGNED` | `UNIQUE, NOT NULL, FOREIGN KEY -> appointments(id)` | 1 kunjungan menghasilkan 1 catatan rekam medis |
| `patient_id` | `BIGINT UNSIGNED` | `NOT NULL, FOREIGN KEY -> patients(id)` | Referensi cepat riwayat pasien |
| `doctor_id` | `BIGINT UNSIGNED` | `NOT NULL, FOREIGN KEY -> doctors(id)` | Dokter pemeriksa |
| `symptoms` | `TEXT` | `NOT NULL` | Keluhan & gejala klinis |
| `diagnosis` | `TEXT` | `NOT NULL` | Hasil diagnosis pemeriksaan |
| `treatment` | `TEXT` | `NOT NULL` | Tindakan medis & resep obat dasar |
| `notes` | `TEXT` | `NULLABLE` | Catatan tambahan / edukasi pasien |
| `created_at`, `updated_at` | `TIMESTAMP` | `NULLABLE` | Waktu pencatatan & pembaruan |

## 3. Arsitektur Penyelesaian "The 30% Hard Problem"

Masalah utama pada Tema 1 adalah **Race Condition pada Slot Waktu Dokter** (*Double-Booking*), di mana **Request A (Pasien 1)** dan **Request B (Pasien 2)** mencoba memesan `doctor_schedule_id = 10` (Dokter A, jam `10:00`) pada milidetik yang sama.

### 3.1 Alur Eksekusi Transaksi ACID & Pessimistic Locking di Laravel

```
Pasien 1 (Req A)            Laravel AppointmentService               MySQL (InnoDB Engine)
      |                                 |                                         |
      |--- POST /api/appointments ----->|                                         |
      |    { doctor_schedule_id: 10 }   |--- DB::beginTransaction() ------------->|
      |                                 |--- DoctorSchedule::where('id', 10) ---->|
      |                                 |    ->lockForUpdate()->first()           | [ROW 10 LOCKED]
Pasien 2 (Req B)                        |                                         |
      |--- POST /api/appointments ----->|--- DB::beginTransaction() ------------->|
      |    { doctor_schedule_id: 10 }   |--- DoctorSchedule::where('id', 10) ---->| [BLOCKED / WAITING]
      |                                 |    ->lockForUpdate()->first()           |
      |                                 |                                         |
      |                                 | (Cek Req A: status === 'available')     |
      |                                 |--- Appointment::create([...]) --------->|
      |                                 |--- $schedule->update(['status'=>'booked'])|
      |                                 |--- DB::commit() ----------------------->| [LOCK RELEASED]
      |<-- 201 Created (Booking OK) ----|                                         |
      |                                 |                                         | [Req B UNBLOCKED]
      |                                 |<-- Return Row 10 (status === 'booked') -|
      |                                 | (Cek Req B: status !== 'available'!)    |
      |                                 |--- DB::rollBack() --------------------->|
      |<-- 409 Conflict (Slot Terisi) --|                                         |
```

### 3.2 Mengapa Strategi Ini Menjamin Stabilitas Sistem?

1. **Row-Level Lock (`lockForUpdate()`):** MySQL InnoDB hanya mengunci **1 baris jadwal dokter** (`id = 10`), bukan mengunci seluruh tabel. Pasien lain yang memesan dokter berbeda atau jam berbeda (`11:00`) tetap diproses secara paralel tanpa hambatan (*server tidak macet*).
2. **Consistent Read Setelah Lock Dilepas:** Request B yang menunggu kunci dilepaskan akan membaca status terbaru hasil *commit* Request A (`booked`), bukan *snapshot* data lama sebelum transaksi.
3. **Graceful Rollback & Respons Jelas:** Saat kondisi bisnis (`status === 'available'`) tidak terpenuhi, Request B langsung menjalankan `DB::rollBack()` (atau melempar `SlotAlreadyBookedException`) dan mengembalikan status HTTP `409 Conflict`.
4. **Timeout Terkendali:** MySQL dikonfigurasi dengan `innodb_lock_wait_timeout` yang wajar (misal 5 detik) agar antrean ekstrem gagal secara bersih tanpa menggantung PHP-FPM / worker Laravel.

## 4. Kontrak Endpoint REST API Laravel (`routes/api.php`)

| Method | Endpoint | Middleware / Peran | Deskripsi |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Publik | Registrasi akun & profil pasien baru |
| `POST` | `/api/auth/login` | Publik | Login dan mendapatkan token Laravel Sanctum |
| `POST` | `/api/auth/logout` | `auth:sanctum` | Menghapus token akses aktif |
| `GET` | `/api/patients` | `auth:sanctum`, `role:receptionist` | Melihat/mencari daftar pasien terdaftar |
| `POST` | `/api/patients` | `auth:sanctum`, `role:receptionist` | Pendaftaran pasien baru (*walk-in*) |
| `GET` | `/api/doctors` | Publik / `auth:sanctum` | Daftar dokter dan spesialisasi |
| `GET` | `/api/schedules` | Publik / `auth:sanctum` | Melihat slot jadwal dokter (filter tanggal/dokter/status) |
| `POST` | `/api/schedules` | `auth:sanctum`, `role:receptionist` | Membuat slot jadwal praktik dokter baru |
| `POST` | `/api/appointments` | `auth:sanctum`, `role:patient,receptionist` | **Endpoint Kritis (ACID + Lock):** Booking slot jadwal dokter |
| `GET` | `/api/appointments` | `auth:sanctum` | Melihat daftar reservasi (Pasien: miliknya; Resepsionis: semua) |
| `PATCH` | `/api/appointments/{id}/verify` | `auth:sanctum`, `role:receptionist` | Verifikasi kedatangan/jadwal pasien (`checked_in`) |
| `PATCH` | `/api/appointments/{id}/cancel` | `auth:sanctum`, `role:patient,receptionist` | Pembatalan reservasi & pengembalian status slot (`available`) |
| `POST` | `/api/medical-records` | `auth:sanctum`, `role:receptionist` | Input/update diagnosis & rekam medis dasar |
| `GET` | `/api/medical-records/patient/{id}` | `auth:sanctum` | Melihat riwayat rekam medis dasar (dengan cek kepemilikan) |

## 5. Struktur Direktori Repositori

```
smart-clinic-system/
├── REQUIREMENTS.md                  # Dokumen spesifikasi kebutuhan sistem
├── ARCHITECTURE.md                  # Dokumen arsitektur 3-Tier, ERD, & ACID Locking
├── RULES.md                         # Standar clean code, konvensi API, & aturan transaksi
├── TASKS.md                         # Papan Kanban pengerjaan bertahap
├── backend/                         # Tier 2: Laravel MVC REST API
│   ├── app/
│   │   ├── Exceptions/              # Custom Exception (SlotAlreadyBookedException -> 409)
│   │   ├── Http/
│   │   │   ├── Controllers/Api/     # AuthController, PatientController, ScheduleController, AppointmentController, MedicalRecordController
│   │   │   ├── Middleware/          # EnsureUserHasRole (RBAC)
│   │   │   └── Requests/            # FormRequest validation classes
│   │   ├── Models/                  # User, Patient, Doctor, DoctorSchedule, Appointment, MedicalRecord
│   │   └── Services/                # AppointmentService (inti DB::transaction + lockForUpdate)
│   ├── database/
│   │   ├── migrations/              # Skema DDL MySQL InnoDB + Unique Constraints
│   │   └── seeders/                 # Data awal dokter, jadwal, pasien, & resepsionis
│   ├── routes/
│   │   └── api.php                  # Definisi rute REST API
│   ├── tests/
│   │   └── concurrency-test.js      # Skrip simulasi parallel booking (The 30% Hard Problem)
│   └── .env.example
└── frontend/                        # Tier 1: Klien App (HTML5 + Vanilla JS + Tailwind CSS)
    ├── index.html                   # Halaman Login & Registrasi Pasien
    ├── patient-dashboard.html       # Portal Pasien (Pilih Dokter, Booking Slot, Rekam Medis)
    ├── receptionist-dashboard.html  # Dashboard Resepsionis (Kelola Pasien, Jadwal, Verifikasi, Diagnosis)
    └── js/
        ├── config.js                # Base URL API Laravel
        ├── api.js                   # Wrapper Fetch API + Bearer Token + Error 409 handler
        ├── auth.js                  # Manajemen sesi login & proteksi halaman peran
        ├── patient.js               # Logika DOM & interaksi Portal Pasien
        └── receptionist.js          # Logika DOM & interaksi Dashboard Resepsionis
```