#!/usr/bin/env node

/**
 * Smart Clinic System — The 30% Hard Problem
 * ==========================================
 *
 * Uji konkurensi & double-booking:
 *   N request POST /api/appointments ditulis ke N socket TCP yang sudah
 *   terhubung, dalam satu event-loop tick, menuju SATU doctor_schedule_id.
 *
 * Ekspektasi:
 *   - tepat 1 × HTTP 201 Created
 *   - N - 1 × HTTP 409 Conflict (dengan error_code + pesan yang jelas)
 *   - 0 × HTTP 500 Internal Server Error
 *   - tepat 1 baris appointments untuk slot tersebut di database
 *
 * Catatan penting:
 *   PHP built-in server (`php artisan serve`) di Windows melayani request
 *   secara berurutan (single-threaded), sehingga tidak membuktikan locking
 *   database. Jalankan Apache/XAMPP agar request benar-benar paralel:
 *
 *     API_BASE_URL=http://127.0.0.1/smart-clinic-system/backend/public/api \
 *       node tests/concurrency-test.js
 *
 * Penggunaan:
 *   node tests/concurrency-test.js
 *   node tests/concurrency-test.js --requests=20 --mode=patients
 *   node tests/concurrency-test.js --api=http://localhost/smart-clinic-system/backend/public/api
 *   node tests/concurrency-test.js --keep          # jangan hapus data uji
 *
 * Mode:
 *   receptionist (default) — satu token resepsionis, pasien seed bergiliran.
 *                            Cepat, bersih, dan aman dijalankan berulang.
 *   patients               — mendaftarkan N akun pasien baru, satu token per
 *                            request (skenario "N pasien menekan Pesan").
 *                            Akun uji akan tertinggal; reset dengan
 *                            `php artisan migrate:fresh --seed`.
 *
 * Environment:
 *   API_BASE_URL, CONCURRENCY (default 20), AUTH_MODE, KEEP_TEST_DATA=1,
 *   REQUEST_TIMEOUT_MS (default 30000), RECEPTIONIST_EMAIL.
 */

import { connect } from 'node:net';

/* -------------------------------------------------------------------------
 * Konfigurasi
 * ---------------------------------------------------------------------- */

const PASSWORD = 'password123';

const parseArgs = (argv) => {
    const options = {};

    for (const argument of argv) {
        if (!argument.startsWith('--')) {
            continue;
        }

        const [key, value] = argument.slice(2).split('=');
        options[key] = value === undefined ? true : value;
    }

    return options;
};

const args = parseArgs(process.argv.slice(2));

const API_BASE_URL = String(
    args.api || process.env.API_BASE_URL || 'http://127.0.0.1:8000/api',
).replace(/\/+$/, '');

const REQUEST_COUNT = Number.parseInt(
    args.requests || process.env.CONCURRENCY || process.env.PATIENT_COUNT || '20',
    10,
);

const MODE = String(args.mode || process.env.AUTH_MODE || 'receptionist').toLowerCase();
const KEEP_TEST_DATA = Boolean(args.keep) || process.env.KEEP_TEST_DATA === '1';
const REQUEST_TIMEOUT_MS = Number.parseInt(process.env.REQUEST_TIMEOUT_MS || '30000', 10);
const RECEPTIONIST_EMAIL = process.env.RECEPTIONIST_EMAIL || 'resepsionis@smartclinic.test';

const apiUrl = new URL(API_BASE_URL);

if (apiUrl.protocol !== 'http:') {
    throw new Error('Skrip ini memakai socket HTTP mentah. Gunakan URL API http:// (Apache atau php artisan serve).');
}

if (!['receptionist', 'patients'].includes(MODE)) {
    throw new Error(`Mode tidak dikenal: "${MODE}". Gunakan --mode=receptionist atau --mode=patients.`);
}

if (!Number.isFinite(REQUEST_COUNT) || REQUEST_COUNT < 2) {
    throw new Error('Jumlah request harus minimal 2.');
}

const CONNECT_HOST = apiUrl.hostname === 'localhost' ? '127.0.0.1' : apiUrl.hostname;
const CONNECT_PORT = Number(apiUrl.port || 80);
const HOST_HEADER = apiUrl.host;
const BASE_PATH = apiUrl.pathname.replace(/\/+$/, '');

/* -------------------------------------------------------------------------
 * Utilitas HTTP biasa (login, seeding, verifikasi, cleanup)
 * ---------------------------------------------------------------------- */

/**
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @param {string|null} [token]
 * @returns {Promise<{ status: number, payload: any, headers: Record<string, string> }>}
 */
const request = async (method, path, body, token = null) => {
    const headers = { Accept: 'application/json' };

    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
    });

    let payload = null;

    try {
        payload = await response.json();
    } catch {
        payload = null;
    }

    return {
        status: response.status,
        payload,
        headers: Object.fromEntries(response.headers.entries()),
    };
};

/**
 * @param {string} email
 * @returns {Promise<string>}
 */
const login = async (email) => {
    const result = await request('POST', '/auth/login', { email, password: PASSWORD });

    if (result.status !== 200 || !result.payload?.data?.token) {
        throw new Error(
            `Login gagal untuk ${email}: HTTP ${result.status} ${JSON.stringify(result.payload)}`,
        );
    }

    return result.payload.data.token;
};

/**
 * @param {number} offsetDays
 * @returns {string} YYYY-MM-DD
 */
const localDate = (offsetDays) => {
    const date = new Date();
    date.setDate(date.getDate() + offsetDays);

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
};

/* -------------------------------------------------------------------------
 * Persiapan: jadwal target
 * ---------------------------------------------------------------------- */

/**
 * Buat satu slot baru yang masih kosong, agar test tidak bergantung pada
 * jadwal seed yang mungkin sudah lewat waktunya.
 *
 * @param {string} receptionistToken
 * @returns {Promise<{ schedule: any, doctor: any, scheduleDate: string, startTime: string }>}
 */
const createContendedSchedule = async (receptionistToken) => {
    const doctors = await request('GET', '/doctors', undefined, receptionistToken);
    const doctor = doctors.payload?.data?.[0];

    if (!doctor) {
        throw new Error('Tidak ada dokter aktif. Jalankan `php artisan migrate:fresh --seed` lebih dulu.');
    }

    const times = [];

    for (let hour = 8; hour <= 19; hour += 1) {
        times.push(`${String(hour).padStart(2, '0')}:00`);
        times.push(`${String(hour).padStart(2, '0')}:30`);
    }

    // Mulai dari besok agar tidak bertabrakan dengan jam praktik yang sudah lewat.
    for (let offset = 1; offset <= 7; offset += 1) {
        const scheduleDate = localDate(offset);

        for (const startTime of times) {
            const [hour, minute] = startTime.split(':').map(Number);
            const endTime = minute === 0
                ? `${String(hour).padStart(2, '0')}:30`
                : `${String(hour + 1).padStart(2, '0')}:00`;

            const result = await request('POST', '/schedules', {
                doctor_id: doctor.id,
                schedule_date: scheduleDate,
                start_time: startTime,
                end_time: endTime,
                status: 'available',
            }, receptionistToken);

            if (result.status === 201) {
                return {
                    schedule: result.payload.data,
                    doctor,
                    scheduleDate,
                    startTime,
                };
            }

            if (result.status === 409) {
                continue; // slot sudah dipakai, coba slot berikutnya
            }

            throw new Error(
                `Gagal membuat jadwal uji: HTTP ${result.status} ${JSON.stringify(result.payload)}`,
            );
        }
    }

    throw new Error('Tidak menemukan slot kosong untuk jadwal uji dalam 7 hari ke depan.');
};

/* -------------------------------------------------------------------------
 * Persiapan: token & pasien
 * ---------------------------------------------------------------------- */

/**
 * Daftarkan N akun pasien baru (mode "patients").
 *
 * @param {number} count
 * @returns {Promise<string[]>}
 */
const registerPatients = async (count) => {
    const tokens = [];
    const runId = String(Date.now()).slice(-10);

    for (let index = 0; index < count; index += 1) {
        const suffix = String(index).padStart(4, '0');
        const result = await request('POST', '/auth/register', {
            name: `Load Test Patient ${index + 1}`,
            email: `loadtest.${runId}.${suffix}@example.test`,
            password: PASSWORD,
            password_confirmation: PASSWORD,
            nik: `99${runId}${suffix}`,
            full_name: `Load Test Patient ${index + 1}`,
            birth_date: '1990-01-01',
            gender: index % 2 === 0 ? 'L' : 'P',
            phone: `0812${String(index).padStart(8, '0')}`,
            address: 'Load test address',
        });

        if (result.status === 429) {
            throw new Error(
                'Rate limit registrasi tercapai (60/menit). Tunggu satu menit atau gunakan --mode=receptionist.',
            );
        }

        if (result.status !== 201 || !result.payload?.data?.token) {
            throw new Error(
                `Registrasi gagal: HTTP ${result.status} ${JSON.stringify(result.payload)}`,
            );
        }

        tokens.push(result.payload.data.token);
    }

    return tokens;
};

/* -------------------------------------------------------------------------
 * Eksekusi paralel dengan socket mentah
 * ---------------------------------------------------------------------- */

/**
 * Bangun HTTP request lengkap. `Connection: close` membuat server menutup
 * socket setelah respons, sehingga cukup baca sampai event "end".
 *
 * @param {string} token
 * @param {number} scheduleId
 * @param {number|null} patientId
 * @param {number} sequence
 * @returns {string}
 */
const buildRawBookingRequest = (token, scheduleId, patientId, sequence) => {
    const payload = {
        doctor_schedule_id: scheduleId,
        complaint: `Concurrency test #${sequence}`,
    };

    if (patientId !== null) {
        payload.patient_id = patientId;
    }

    const body = JSON.stringify(payload);

    return [
        `POST ${BASE_PATH}/appointments HTTP/1.1`,
        `Host: ${HOST_HEADER}`,
        'Accept: application/json',
        'Content-Type: application/json',
        `Authorization: Bearer ${token}`,
        `Content-Length: ${Buffer.byteLength(body)}`,
        'Connection: close',
        '',
        body,
    ].join('\r\n');
};

/**
 * @param {string} input
 * @returns {string}
 */
const decodeChunked = (input) => {
    let output = '';
    let offset = 0;

    while (offset < input.length) {
        const lineEnd = input.indexOf('\r\n', offset);

        if (lineEnd === -1) {
            break;
        }

        const size = Number.parseInt(input.slice(offset, lineEnd), 16);

        if (!Number.isFinite(size) || size <= 0) {
            break;
        }

        offset = lineEnd + 2;
        output += input.slice(offset, offset + size);
        offset += size + 2;
    }

    return output;
};

/**
 * @param {Buffer} buffer
 * @param {number} index
 * @param {number} sentAtMs
 * @param {number} receivedAtMs
 * @returns {Object}
 */
const parseRawResponse = (buffer, index, sentAtMs, receivedAtMs) => {
    const text = buffer.toString('utf8');
    const headerEnd = text.indexOf('\r\n\r\n');

    if (headerEnd === -1) {
        return {
            index,
            status: 0,
            payload: null,
            error: 'Respons HTTP tidak lengkap.',
            raw: text.slice(0, 200),
            sentAtMs,
            receivedAtMs,
        };
    }

    const headerText = text.slice(0, headerEnd);
    let bodyText = text.slice(headerEnd + 4);
    const statusLine = headerText.split('\r\n')[0] || '';
    const status = Number((/^HTTP\/\d\.\d\s+(\d{3})/.exec(statusLine) || [])[1] || 0);
    const headers = {};

    for (const line of headerText.split('\r\n').slice(1)) {
        const separator = line.indexOf(':');

        if (separator > 0) {
            headers[line.slice(0, separator).trim().toLowerCase()] = line.slice(separator + 1).trim();
        }
    }

    if ((headers['transfer-encoding'] || '').toLowerCase().includes('chunked')) {
        bodyText = decodeChunked(bodyText);
    }

    let payload = null;

    try {
        payload = JSON.parse(bodyText);
    } catch {
        payload = null;
    }

    return {
        index,
        status,
        payload,
        headers,
        bodySnippet: payload === null ? bodyText.slice(0, 300) : undefined,
        sentAtMs,
        receivedAtMs,
    };
};

/**
 * Hubungkan semua socket terlebih dahulu, lalu tulis seluruh request dalam
 * satu tick. Ini memastikan request benar-benar berangkat bersamaan
 * (spread biasanya < 1 ms), bukan berurutan karena pembuatan koneksi.
 *
 * @param {string[]} rawRequests
 * @returns {Promise<Object[]>}
 */
const fireSimultaneously = async (rawRequests) => {
    const sockets = await Promise.all(rawRequests.map(() => new Promise((resolve, reject) => {
        const socket = connect({ host: CONNECT_HOST, port: CONNECT_PORT });
        socket.setNoDelay(true);
        socket.once('connect', () => resolve(socket));
        socket.once('error', reject);
    })));

    const startedAt = process.hrtime.bigint();
    const elapsedMs = () => Number(process.hrtime.bigint() - startedAt) / 1e6;

    const results = await Promise.all(sockets.map((socket, index) => new Promise((resolve) => {
        const chunks = [];
        let settled = false;
        let sentAtMs = 0;

        const finish = (result) => {
            if (settled) {
                return;
            }

            settled = true;
            resolve(result);
        };

        socket.setTimeout(REQUEST_TIMEOUT_MS, () => {
            socket.destroy();
            finish({
                index,
                status: 0,
                payload: null,
                error: `Timeout setelah ${REQUEST_TIMEOUT_MS} ms.`,
                sentAtMs,
                receivedAtMs: elapsedMs(),
            });
        });

        socket.on('data', (chunk) => chunks.push(chunk));
        socket.on('end', () => finish(
            parseRawResponse(Buffer.concat(chunks), index, sentAtMs, elapsedMs()),
        ));
        socket.on('error', (error) => finish({
            index,
            status: 0,
            payload: null,
            error: error.message,
            sentAtMs,
            receivedAtMs: elapsedMs(),
        }));

        // Semua socket.write() di bawah dieksekusi sinkron dalam map yang sama.
        sentAtMs = elapsedMs();
        socket.write(rawRequests[index]);
    })));

    return { results, elapsedMs };
};

/* -------------------------------------------------------------------------
 * Verifikasi & cleanup
 * ---------------------------------------------------------------------- */

/**
 * @param {string[]} values
 * @returns {Record<string, number>}
 */
const countBy = (values) => values.reduce((accumulator, value) => {
    accumulator[value] = (accumulator[value] || 0) + 1;

    return accumulator;
}, {});

/**
 * @param {Object[]} results
 * @param {number} scheduleId
 * @param {string} scheduleDate
 * @param {string} receptionistToken
 * @returns {Promise<Object>}
 */
const verifyDatabase = async (results, scheduleId, scheduleDate, receptionistToken) => {
    const appointmentsResponse = await request(
        'GET',
        `/appointments?date=${scheduleDate}&per_page=100`,
        undefined,
        receptionistToken,
    );

    const rows = (appointmentsResponse.payload?.data?.appointments || []).filter(
        (appointment) => Number(appointment.doctor_schedule_id) === Number(scheduleId),
    );

    const schedulesResponse = await request(
        'GET',
        `/schedules?date=${scheduleDate}&per_page=100`,
        undefined,
        receptionistToken,
    );

    const scheduleRow = (schedulesResponse.payload?.data?.schedules || []).find(
        (schedule) => Number(schedule.id) === Number(scheduleId),
    );

    const winners = results.filter((result) => result.status === 201);

    return {
        rows,
        scheduleRow,
        winner: winners[0]?.payload?.data ?? null,
        winnerCount: winners.length,
    };
};

/**
 * @param {Object} options
 * @returns {Promise<void>}
 */
const cleanup = async ({ scheduleId, scheduleDate, appointmentId, receptionistToken }) => {
    if (!receptionistToken) {
        return;
    }

    try {
        let finalAppointmentId = appointmentId;

        if (!finalAppointmentId && scheduleId) {
            const list = await request(
                'GET',
                `/appointments?date=${scheduleDate}&per_page=100`,
                undefined,
                receptionistToken,
            );

            finalAppointmentId = (list.payload?.data?.appointments || []).find(
                (appointment) => Number(appointment.doctor_schedule_id) === Number(scheduleId),
            )?.id ?? null;
        }

        if (finalAppointmentId) {
            try {
                await request(
                    'PATCH',
                    `/appointments/${finalAppointmentId}/cancel`,
                    undefined,
                    receptionistToken,
                );
            } catch {
                // Reservasi mungkin sudah tidak ada; abaikan.
            }
        }

        if (scheduleId) {
            try {
                await request('DELETE', `/schedules/${scheduleId}`, undefined, receptionistToken);
            } catch {
                // Jadwal mungkin sudah tidak ada; abaikan.
            }
        }
    } catch {
        // Cleanup tidak boleh menggagalkan atau menyamarkan hasil uji.
    }
};

/* -------------------------------------------------------------------------
 * Main
 * ---------------------------------------------------------------------- */

const main = async () => {
    console.log('=== Smart Clinic — Uji Konkurensi & Double-Booking ===');
    console.log(`API               : ${API_BASE_URL}`);
    console.log(`Mode              : ${MODE}`);
    console.log(`Request paralel   : ${REQUEST_COUNT}`);

    if (REQUEST_COUNT < 20) {
        console.warn('PERINGATAN: RULES.md mensyaratkan minimal 20 request paralel.');
    }

    const warmup = await request('GET', '/doctors');
    const serverHeader = warmup.headers.server || '';
    const poweredBy = warmup.headers['x-powered-by'] || '';

    // PHP's built-in server sends no `Server` header, only `X-Powered-By: PHP/...`.
    // Apache sends `Server: Apache/...` as well, so this reliably distinguishes them.
    const builtInServer = serverHeader === '' && /^PHP\//i.test(poweredBy);

    console.log(
        `Web server        : ${builtInServer ? 'PHP built-in development server' : (serverHeader || 'tidak diketahui')}`,
    );

    if (builtInServer && process.platform === 'win32') {
        console.warn('');
        console.warn('PERINGATAN: API dilayani PHP built-in server (single-threaded di Windows).');
        console.warn('Request akan diproses bergantian, sehingga uji ini TIDAK membuktikan locking DB.');
        console.warn('Jalankan Apache/XAMPP lalu gunakan:');
        console.warn('  node tests/concurrency-test.js --api=http://127.0.0.1/smart-clinic-system/backend/public/api');
        console.warn('');
    }

    const receptionistToken = await login(RECEPTIONIST_EMAIL);
    const { schedule, doctor, scheduleDate, startTime } = await createContendedSchedule(receptionistToken);

    let winnerId = null;

    try {
        console.log(
            `Jadwal target     : #${schedule.id} | ${doctor.full_name} | ${scheduleDate} ${startTime}`,
        );

        let tokens = [];
        let patients = [];

        if (MODE === 'patients') {
            console.log(`Mendaftarkan ${REQUEST_COUNT} akun pasien uji…`);
            tokens = await registerPatients(REQUEST_COUNT);
        } else {
            const patientsResponse = await request('GET', '/patients?per_page=100', undefined, receptionistToken);
            patients = patientsResponse.payload?.data?.patients ?? [];

            if (patients.length === 0) {
                throw new Error('Tidak ada pasien di database. Jalankan `php artisan migrate:fresh --seed`.');
            }

            tokens = Array.from({ length: REQUEST_COUNT }, () => receptionistToken);
            console.log(`Pasien seed       : ${patients.length} (dipakai bergiliran)`);
        }

        const rawRequests = tokens.map((token, index) => buildRawBookingRequest(
            token,
            schedule.id,
            MODE === 'receptionist' ? patients[index % patients.length].id : null,
            index + 1,
        ));

        console.log('');
        console.log('Menembakkan request pada milidetik yang sama…');

        const { results, elapsedMs } = await fireSimultaneously(rawRequests);
        const totalElapsedMs = elapsedMs();

        const sentOffsets = results.map((result) => result.sentAtMs);
        const dispatchSpreadMs = Math.max(...sentOffsets) - Math.min(...sentOffsets);

        const statusCounts = countBy(results.map((result) => String(result.status)));
        const created = statusCounts['201'] || 0;
        const conflicts = statusCounts['409'] || 0;
        const serverErrors = statusCounts['500'] || 0;
        const other = results.length - created - conflicts - serverErrors;

        const conflictResults = results.filter((result) => result.status === 409);
        const conflictCodes = countBy(
            conflictResults.map((result) => result.payload?.error_code || '(tanpa error_code)'),
        );
        const conflictsWithoutMessage = conflictResults.filter((result) => (
            typeof result.payload?.message !== 'string' || result.payload.message.trim() === ''
        )).length;

        const verification = await verifyDatabase(
            results,
            schedule.id,
            scheduleDate,
            receptionistToken,
        );

        winnerId = verification.winner?.id ?? null;

        const latencies = results
            .filter((result) => result.status !== 0)
            .map((result) => result.receivedAtMs - result.sentAtMs)
            .sort((left, right) => left - right);

        const percentile = (quantile) => {
            if (latencies.length === 0) {
                return 0;
            }

            const index = Math.min(latencies.length - 1, Math.floor(quantile * latencies.length));

            return latencies[index];
        };

        const persistedMatchesWinner = verification.rows.length === 1
            && verification.winner !== null
            && Number(verification.rows[0].id) === Number(verification.winner.id);

        const passed = created === 1
            && conflicts === REQUEST_COUNT - 1
            && serverErrors === 0
            && other === 0
            && verification.rows.length === 1
            && verification.winnerCount === 1
            && persistedMatchesWinner
            && verification.scheduleRow?.status === 'booked'
            && conflictsWithoutMessage === 0;

        console.log('');
        console.log('--- Metrik ---');
        console.log(`Dispatch spread   : ${dispatchSpreadMs.toFixed(3)} ms (jarak tulis request pertama → terakhir)`);
        console.log(`Wall clock        : ${totalElapsedMs.toFixed(0)} ms`);
        console.log(
            `Latensi respons   : min ${latencies[0]?.toFixed(0) ?? 0} ms · `
            + `p50 ${percentile(0.5).toFixed(0)} ms · max ${latencies.at(-1)?.toFixed(0) ?? 0} ms`,
        );

        console.log('');
        console.log('--- Distribusi HTTP ---');
        console.log(`201 Created       : ${created}`);
        console.log(`409 Conflict      : ${conflicts}`);
        console.log(`500 Server Error  : ${serverErrors}`);
        console.log(`Lainnya           : ${other}`);
        console.log(`Kode 409          : ${Object.entries(conflictCodes).map(([code, total]) => `${code} ×${total}`).join(', ') || '—'}`);

        const sampleConflict = conflictResults[0];

        if (sampleConflict) {
            console.log('');
            console.log('Contoh respons 409:');
            console.log(`  error_code : ${sampleConflict.payload?.error_code ?? '—'}`);
            console.log(`  message    : ${sampleConflict.payload?.message ?? '—'}`);
        }

        console.log('');
        console.log('--- Verifikasi Database (via API) ---');
        console.log(`Baris appointments untuk slot : ${verification.rows.length}`);
        console.log(`Status slot jadwal            : ${verification.scheduleRow?.status ?? 'tidak ditemukan'}`);
        console.log(`Booking code pemenang         : ${verification.winner?.booking_code ?? '—'}`);
        console.log(`Respons 409 tanpa pesan       : ${conflictsWithoutMessage}`);

        if (other > 0) {
            const unexpected = results
                .filter((result) => ![201, 409, 500].includes(result.status))
                .slice(0, 3)
                .map((result) => ({
                    status: result.status,
                    error: result.error,
                    body: result.payload ?? result.bodySnippet,
                }));

            console.log('Respons tak terduga:', JSON.stringify(unexpected, null, 2));
        }

        console.log('');
        console.log(`RESULT: ${passed ? 'PASS ✅' : 'FAIL ❌'}`);

        return passed;
    } finally {
        if (!KEEP_TEST_DATA) {
            await cleanup({
                scheduleId: schedule.id,
                scheduleDate,
                appointmentId: winnerId,
                receptionistToken,
            });

            console.log('Data uji dibersihkan (reservasi dibatalkan, slot dihapus).');
        } else {
            console.log(`Data uji dipertahankan: schedule #${schedule.id}, appointment #${winnerId ?? '—'}.`);
        }

        if (MODE === 'patients') {
            console.log('Catatan: akun uji loadtest.* tertinggal. Reset dengan `php artisan migrate:fresh --seed`.');
        }
    }
};

main()
    .then((passed) => {
        process.exitCode = passed ? 0 : 1;
    })
    .catch((error) => {
        console.error('');
        console.error('Uji konkurensi gagal dijalankan:', error.message);
        process.exitCode = 1;
    });
