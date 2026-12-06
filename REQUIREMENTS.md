# REQUIREMENTS.md — Sistem Reservasi Klinik Pratama (Smart Clinic System)

**Tema Proyek:** Tema 1 — Sistem Reservasi Klinik Pratama (*Smart Clinic System*)
**Level:** Basic — Rekayasa Perangkat Lunak
**Tech Stack:**
* **Tier 1 (Klien App):** HTML5, Vanilla JavaScript (ES6+), Tailwind CSS
* **Tier 2 (Logika Bisnis):** Laravel (PHP MVC REST API + Laravel Sanctum)
* **Tier 3 (Relational Database):** MySQL (InnoDB Engine)

**Paradigma Pengembangan:** 70/30 (*70% AI Scaffolding & Boilerplate, 30% Engineering Foundation & ACID Integrity*)

## 1. Gambaran Umum Sistem

**Smart Clinic System** adalah aplikasi berbasis arsitektur **3-Tier** untuk mengelola operasional reservasi pasien di klinik pratama. Sistem ini mencakup pendaftaran pasien, alokasi jadwal dokter, proses pemesanan (*booking*) slot konsultasi, verifikasi jadwal, serta pencatatan rekam medis dasar.

Fokus rekayasa utama sistem ini adalah menjamin **integritas jadwal dan pencegahan *double-booking*** saat terjadi permintaan pemesanan secara bersamaan (*high concurrency*) pada slot waktu dokter yang sama.

## 2. Aktor & Hak Akses Pengguna

Berdasarkan skenario bisnis dan diagram *use case* pada spesifikasi proyek, terdapat dua aktor utama yang berinteraksi dengan sistem:

1. **Pasien (`patient`)**
   * Melakukan registrasi akun dan melengkapi data identitas pasien.
   * Melihat daftar dokter beserta jadwal praktik dan ketersediaan slot waktu.
   * Melakukan pemesanan (*booking*) slot jadwal konsultasi dokter.
   * Melihat status reservasi dan riwayat rekam medis dasar milik pribadi.

2. **Resepsionis (`receptionist`)**
   * Mengelola pendaftaran pasien (termasuk pendaftaran pasien baru atau verifikasi pasien terdaftar).
   * Mengelola alokasi dan ketersediaan jadwal praktik dokter.
   * Memverifikasi jadwal, asuransi/penjamin, dan status reservasi pasien.
   * Membantu pembuatan reservasi jadwal konsultasi (*walk-in* / bantuan admin).
   * Mencatat atau memperbarui data rekam medis dasar (*update diagnosis*) setelah pemeriksaan selesai.

## 3. Kebutuhan Fungsional (Functional Requirements)

### FR-01: Manajemen & Pendaftaran Pasien
* **FR-01.1:** Sistem menyediakan fitur pendaftaran pasien baru dengan validasi data wajib (nama lengkap, nomor identitas/NIK 16 digit, tanggal lahir, jenis kelamin, nomor telepon, alamat, serta informasi penjamin/asuransi jika ada).
* **FR-01.2:** Sistem mencegah duplikasi pendaftaran menggunakan nomor identitas (NIK) yang sama.
* **FR-01.3:** Pasien dan Resepsionis dapat mencari dan melihat profil data pasien yang terdaftar.

### FR-02: Manajemen Jadwal & Alokasi Dokter
* **FR-02.1:** Resepsionis dapat membuat, memperbarui, dan mengatur jadwal praktik dokter berdasarkan tanggal dan slot waktu tertentu (contoh: slot pukul `10:00`).
* **FR-02.2:** Setiap slot jadwal dokter memiliki status ketersediaan yang jelas (`available`, `booked`, `cancelled`).
* **FR-02.3:** Klien App menampilkan jadwal dokter yang masih tersedia secara dinamis melalui pemanggilan REST API menggunakan JavaScript `fetch`.

### FR-03: Reservasi Jadwal Konsultasi (Core Booking)
* **FR-03.1:** Pasien (melalui Klien App Pasien) maupun Resepsionis (melalui Klien App Resepsionis) dapat mengajukan reservasi pada slot dokter yang berstatus `available`.
* **FR-03.2:** Sebelum menyimpan reservasi, REST API Laravel wajib memverifikasi ulang status jadwal langsung ke basis data MySQL.
* **FR-03.3:** Setiap reservasi yang berhasil dibuat akan mengikat **1 Pasien** ke **1 Slot Jadwal Dokter** secara eksklusif dan mengubah status slot menjadi `booked`.
* **FR-03.4:** Sistem mendukung pembatalan reservasi yang mengembalikan status slot menjadi `available` secara atomik (jika belum melewati waktu konsultasi).

### FR-04: Pencatatan Rekam Medis Dasar
* **FR-04.1:** Sistem menyediakan pencatatan rekam medis dasar yang terhubung dengan reservasi/kunjungan pasien (keluhan/gejala, diagnosis, tindakan/resep, dan catatan tambahan).
* **FR-04.2:** Pembaruan diagnosis (`Update Diagnosis`) hanya dapat dilakukan pada reservasi yang valid/terverifikasi.
* **FR-04.3:** Riwayat rekam medis dasar hanya dapat diakses oleh pihak yang berwenang (Resepsionis/staf klinik terkait dan Pasien pemilik rekam medis).

### FR-05: Klien App & REST API (3-Tier Mandatory)
* **FR-05.1 (Tier 1 — Klien App):** Dibangun menggunakan **HTML5, JavaScript Murni (Vanilla JS), dan Tailwind CSS**, menyediakan antarmuka terpisah untuk **Pasien** dan **Resepsionis**, dilengkapi validasi input di sisi *frontend* dan manajemen *state* berbasis JavaScript (`localStorage` / in-memory state).
* **FR-05.2 (Tier 2 — Logika Bisnis):** Dibangun menggunakan **Laravel MVC REST API** dengan pemisahan tanggung jawab antara *Controller* (routing & HTTP handling), *Service* (orkestrasi transaksi ACID & aturan bisnis), dan *Model Eloquent* (struktur data & relasi).
* **FR-05.3 (Tier 3 — Relational Database):** Menggunakan **MySQL (InnoDB)** dengan relasi kunci asing (*foreign key*), batasan keunikan (*unique constraint*), dan dukungan penuh transaksi ACID.

## 4. The 30% Hard Problem: Spesifikasi Teknis & Integritas Konkurensi

Bagian ini merupakan kriteria evaluasi utama proyek untuk menghindari *The Demo-Quality Trap*:

### 4.1 Skenario Tantangan Ekstrem (*Race Condition*)
* **Kasus Uji:** Dua atau lebih permintaan pemesanan (*booking*) dari pasien berbeda dikirimkan secara bersamaan pada milidetik yang sama untuk **dokter yang sama** dan **slot waktu yang sama persis** (misalnya: `Dokter A`, tanggal `2026-11-25`, pukul `10:00`).

### 4.2 Persyaratan Solusi Wajib
1. **Atomisitas & Transaksi ACID:** Seluruh proses pengecekan ketersediaan slot, pembuatan data reservasi, dan perubahan status jadwal wajib dibungkus dalam satu transaksi database ACID (`DB::transaction()` / `DB::beginTransaction()` $\rightarrow$ `DB::commit()` / `DB::rollBack()`).
2. **Mekanisme Penguncian (*Database Locking*):** Sistem wajib menerapkan pencegahan *race condition* di level basis data MySQL InnoDB melalui:
   * *Pessimistic Row Locking* menggunakan Eloquent `->lockForUpdate()` (`SELECT ... FOR UPDATE` pada baris `doctor_schedules`), **dan**
   * *Database Unique Constraint* pada tabel `doctor_schedules` `(doctor_id, schedule_date, start_time)` serta proteksi keunikan `doctor_schedule_id` pada `appointments`.
3. **Penolakan Absolut & Konsisten:** Hanya **1 permintaan pertama** yang berhasil di-*commit* ke database. Permintaan kedua dan seterusnya **wajib ditolak secara absolut** tanpa menimpa data pemesan pertama (*no lost update*, *no double-booking*).
4. **Respons Error yang Jelas & Stabilitas Server:**
   * Permintaan yang kalah dalam *race condition* menerima respons JSON dengan HTTP **`409 Conflict`** dan pesan error yang jelas (misalnya: `"Slot jadwal dokter pada waktu tersebut sudah dipesan oleh pasien lain"`).
   * Server Laravel REST API tidak boleh mengalami *crash*, *deadlock* tak tertangani, atau *hang* saat menerima beban permintaan bersamaan.

## 5. Kebutuhan Non-Fungsional (Non-Functional Requirements)

* **Keamanan & Otorisasi:** Endpoint REST API dilindungi autentikasi **Laravel Sanctum** (Bearer Token) dan middleware peran (*Role-Based Access Control*) sehingga Pasien tidak dapat mengubah jadwal dokter atau mengakses rekam medis pasien lain.
* **Integritas Data:** Tidak boleh ada data yatim (*orphan records*) antara tabel `users`, `patients`, `doctors`, `doctor_schedules`, `appointments`, dan `medical_records`.
* **Keterujian (*Testability*):** Sistem dapat diuji menggunakan skrip simulasi konkurensi (seperti skrip paralel Node.js/Python/PHP Curl atau Postman Runner) untuk mendemonstrasikan penyelesaian *The 30% Hard Problem*.
* **Dokumentasi & Struktur Repositori:** Root repositori menyertakan 4 dokumen konteks Markdown (`REQUIREMENTS.md`, `ARCHITECTURE.md`, `RULES.md`, `TASKS.md`) beserta folder `backend/` (Laravel) dan `frontend/` (HTML + Vanilla JS + Tailwind CSS).

## 6. Kriteria Penerimaan (Acceptance Criteria)

| ID | Skenario Pengujian | Hasil yang Diharapkan |
| :--- | :--- | :--- |
| **AC-01** | Pasien mendaftar dengan data valid melalui Klien App HTML/JS | Data tersimpan di MySQL dan pasien dapat melakukan login/reservasi. |
| **AC-02** | Resepsionis membuat jadwal dokter baru | Jadwal muncul di daftar ketersediaan pada Klien App Pasien & Resepsionis. |
| **AC-03** | Reservasi normal (*Happy Path*) | 1 pasien memesan 1 slot tersedia $\rightarrow$ reservasi sukses (`201 Created`), status slot berubah menjadi `booked`. |
| **AC-04** | **Simulasi Double-Booking (Edge Case Utama)** | 2 atau lebih request memesan dokter & jam yang sama (`10:00`) secara bersamaan $\rightarrow$ **tepat 1 request sukses (`201 Created`)**, sisanya gagal bersih (`409 Conflict`) dengan pesan error jelas, jumlah record reservasi untuk slot tersebut di MySQL tetap **1**. |
| **AC-05** | Pencatatan rekam medis dasar | Resepsionis memperbarui diagnosis pada kunjungan valid $\rightarrow$ tersimpan dan terhubung ke pasien & reservasi terkait. |