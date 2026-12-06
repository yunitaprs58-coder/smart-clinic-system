/**
 * Centralized Fetch API wrapper for the Smart Clinic REST API.
 *
 * Responsibilities:
 *  - JSON headers + Sanctum Bearer token on every authenticated request.
 *  - Uniform error objects (HTTP status, backend error_code, validation map).
 *  - Friendly Indonesian messages, including explicit 409 handling for
 *    double-booking conflicts and 422 validation failures.
 *  - Session cleanup + redirect when a stored token becomes invalid.
 */

import { getApiBaseUrl } from './config.js';
import { clearSession, getToken } from './session.js';

/** Friendly fallback per HTTP status. */
const STATUS_FALLBACK = {
    400: 'Permintaan tidak dapat diproses.',
    401: 'Sesi Anda tidak valid atau sudah berakhir. Silakan masuk kembali.',
    403: 'Anda tidak memiliki hak akses untuk tindakan ini.',
    404: 'Data yang diminta tidak ditemukan.',
    409: 'Terjadi konflik data. Muat ulang data terbaru lalu coba lagi.',
    422: 'Data yang dikirim belum valid. Periksa kembali isian Anda.',
    429: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.',
    500: 'Terjadi kesalahan pada server. Silakan coba lagi.',
};

/** Short, human-friendly titles per backend error_code. */
const ERROR_TITLES = {
    NETWORK_ERROR: 'Koneksi API gagal',
    INVALID_API_URL: 'URL API tidak valid',
    INVALID_CREDENTIALS: 'Login gagal',
    UNAUTHENTICATED: 'Sesi berakhir',
    ROLE_FORBIDDEN: 'Akses ditolak',
    FORBIDDEN: 'Akses ditolak',
    VALIDATION_ERROR: 'Data belum valid',
    DUPLICATE_NIK: 'NIK sudah terdaftar',
    DUPLICATE_ACCOUNT: 'Akun sudah terdaftar',
    SLOT_ALREADY_BOOKED: 'Slot sudah dipesan',
    SLOT_LOCK_CONFLICT: 'Slot sedang diproses',
    SLOT_EXPIRED: 'Slot sudah terlewat',
    SCHEDULE_SLOT_DUPLICATE: 'Jadwal duplikat',
    SCHEDULE_ALREADY_BOOKED: 'Jadwal sudah terisi',
    SCHEDULE_HAS_APPOINTMENT: 'Jadwal tidak dapat dihapus',
    APPOINTMENT_NOT_VERIFIED: 'Reservasi belum diverifikasi',
    APPOINTMENT_NOT_VERIFIABLE: 'Reservasi tidak dapat diverifikasi',
    APPOINTMENT_ALREADY_COMPLETED: 'Reservasi sudah selesai',
    APPOINTMENT_HAS_MEDICAL_RECORD: 'Rekam medis sudah ada',
    CANCELLATION_WINDOW_CLOSED: 'Batas pembatalan terlewat',
    APPOINTMENT_FORBIDDEN: 'Akses ditolak',
    PATIENT_FORBIDDEN: 'Akses ditolak',
    MEDICAL_RECORD_FORBIDDEN: 'Akses ditolak',
    DOCTOR_NOT_FOUND: 'Dokter tidak ditemukan',
    DOCTOR_INACTIVE: 'Dokter tidak aktif',
    SCHEDULE_NOT_FOUND: 'Jadwal tidak ditemukan',
    APPOINTMENT_NOT_FOUND: 'Reservasi tidak ditemukan',
    NOT_FOUND: 'Data tidak ditemukan',
    TOO_MANY_REQUESTS: 'Terlalu banyak permintaan',
    DATABASE_CONFLICT: 'Konflik data',
    DATABASE_LOCK_CONFLICT: 'Konflik penguncian data',
    DATABASE_ERROR: 'Server bermasalah',
    SERVER_ERROR: 'Server bermasalah',
};

/** Short titles per HTTP status when the backend has no specific code. */
const STATUS_TITLES = {
    400: 'Permintaan tidak valid',
    401: 'Sesi berakhir',
    403: 'Akses ditolak',
    404: 'Data tidak ditemukan',
    409: 'Konflik data',
    422: 'Data belum valid',
    429: 'Terlalu banyak permintaan',
    500: 'Server bermasalah',
};

/**
 * Error thrown by every API call. Consumers can inspect `status`, `code`
 * (backend `error_code`) and `errors` (Laravel validation map).
 */
export class ApiError extends Error {
    /**
     * @param {string} message
     * @param {{ status?: number, code?: string, errors?: Object|null, payload?: Object|null }} [options]
     */
    constructor(message, { status = 0, code = '', errors = null, payload = null } = {}) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.code = code;
        this.errors = errors;
        this.payload = payload;
    }

    /** @returns {boolean} */
    get isConflict() {
        return this.status === 409;
    }

    /** @returns {boolean} */
    get isValidation() {
        return this.status === 422;
    }

    /** @returns {boolean} */
    get isNetwork() {
        return this.code === 'NETWORK_ERROR' || this.code === 'INVALID_API_URL';
    }
}

/**
 * Pull the most useful message out of a Laravel error payload.
 *
 * @param {any} data
 * @param {number} status
 * @returns {string}
 */
function extractMessage(data, status) {
    if (data && typeof data === 'object') {
        const validationMessage = firstValidationMessage(data.errors);

        if (validationMessage) {
            return validationMessage;
        }

        if (typeof data.message === 'string' && data.message.trim() !== '') {
            return data.message;
        }
    }

    return STATUS_FALLBACK[status] || 'Permintaan gagal diproses.';
}

/**
 * @param {any} errors
 * @returns {string}
 */
function firstValidationMessage(errors) {
    if (!errors || typeof errors !== 'object') {
        return '';
    }

    for (const value of Object.values(errors)) {
        if (Array.isArray(value) && value.length > 0) {
            return String(value[0]);
        }

        if (typeof value === 'string' && value !== '') {
            return value;
        }
    }

    return '';
}

/** Clear the session and bounce protected pages back to the login screen. */
function handleUnauthorized() {
    clearSession();

    const page = window.location.pathname.split('/').pop() || 'index.html';

    if (page === 'index.html') {
        return;
    }

    const target = new URL('index.html', window.location.href);
    target.searchParams.set('expired', '1');
    window.location.replace(target.toString());
}

/**
 * @param {Response} response
 * @returns {Promise<any>}
 */
async function parseJson(response) {
    const text = await response.text();

    if (!text) {
        return null;
    }

    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

/**
 * Execute an HTTP request against the Laravel API.
 *
 * @param {'GET'|'POST'|'PATCH'|'DELETE'} method
 * @param {string} path Absolute API path such as `/appointments`.
 * @param {{ body?: any, query?: Object, auth?: boolean }} [options]
 * @returns {Promise<any>} Parsed JSON envelope (`{ success, message, data }`).
 * @throws {ApiError}
 */
export async function request(method, path, { body, query, auth = true } = {}) {
    let url;

    try {
        url = new URL(`${getApiBaseUrl()}${path}`);
    } catch {
        throw new ApiError(
            'URL API tidak valid. Periksa pengaturan koneksi API di halaman login.',
            { code: 'INVALID_API_URL' },
        );
    }

    if (query) {
        for (const [key, value] of Object.entries(query)) {
            if (value === undefined || value === null || value === '') {
                continue;
            }

            url.searchParams.set(key, String(value));
        }
    }

    const headers = { Accept: 'application/json' };
    const token = getToken();

    if (auth && token) {
        headers.Authorization = `Bearer ${token}`;
    }

    let payload;

    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
    }

    let response;

    try {
        response = await fetch(url.toString(), { method, headers, body: payload });
    } catch {
        throw new ApiError(
            `Tidak dapat terhubung ke server API di ${getApiBaseUrl()}. `
                + 'Pastikan "php artisan serve" berjalan dan origin frontend diizinkan oleh CORS.',
            { code: 'NETWORK_ERROR' },
        );
    }

    const data = await parseJson(response);

    if (!response.ok) {
        const isLoginRequest = path.endsWith('/auth/login');

        if (response.status === 401 && token && !isLoginRequest) {
            handleUnauthorized();
        }

        throw new ApiError(extractMessage(data, response.status), {
            status: response.status,
            code: typeof data?.error_code === 'string' ? data.error_code : '',
            errors: data?.errors ?? null,
            payload: data,
        });
    }

    return data;
}

/** Convenience verb helpers. */
export const api = {
    /**
     * @param {string} path
     * @param {{ query?: Object, auth?: boolean }} [options]
     */
    get: (path, options = {}) => request('GET', path, options),

    /**
     * @param {string} path
     * @param {any} [body]
     * @param {{ query?: Object, auth?: boolean }} [options]
     */
    post: (path, body, options = {}) => request('POST', path, { ...options, body }),

    /**
     * @param {string} path
     * @param {any} [body]
     * @param {{ query?: Object, auth?: boolean }} [options]
     */
    patch: (path, body, options = {}) => request('PATCH', path, { ...options, body }),

    /**
     * @param {string} path
     * @param {{ query?: Object, auth?: boolean }} [options]
     */
    delete: (path, options = {}) => request('DELETE', path, options),
};

/**
 * Convert any thrown value into a title + message ready for toasts/alerts.
 *
 * @param {unknown} error
 * @returns {{ title: string, message: string, status: number, code: string }}
 */
export function describeError(error) {
    if (error instanceof ApiError) {
        return {
            title: ERROR_TITLES[error.code] || STATUS_TITLES[error.status] || 'Terjadi kesalahan',
            message: error.message,
            status: error.status,
            code: error.code,
        };
    }

    return {
        title: 'Terjadi kesalahan',
        message: error instanceof Error ? error.message : 'Kesalahan tidak diketahui.',
        status: 0,
        code: '',
    };
}
