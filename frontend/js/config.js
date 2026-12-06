/**
 * Central client configuration for the Smart Clinic System.
 *
 * The frontend is a static Tier-1 app: every data operation goes through the
 * Laravel REST API defined here. The base URL can be overridden without a
 * rebuild through the `?api=` query string or the "Pengaturan koneksi API"
 * panel on the login page (persisted in localStorage).
 */

const API_BASE_URL_KEY = 'smartclinic.apiBaseUrl';

export const DEFAULT_API_BASE_URL = 'http://127.0.0.1:8000/api';

export const STORAGE_KEYS = {
    token: 'smartclinic.token',
    user: 'smartclinic.user',
    apiBaseUrl: API_BASE_URL_KEY,
};

/** Seeded demo accounts (password is identical for every seeded user). */
export const DEMO_ACCOUNTS = {
    patient: {
        email: 'budi@example.test',
        password: 'password123',
        label: 'Pasien demo — Budi Santoso',
    },
    receptionist: {
        email: 'resepsionis@smartclinic.test',
        password: 'password123',
        label: 'Resepsionis demo — Rina',
    },
};

/**
 * Normalize a user supplied API URL: trim, add a scheme when missing, and
 * remove trailing slashes so `${base}/path` concatenation is predictable.
 *
 * @param {string} value
 * @returns {string}
 */
export function normalizeApiBaseUrl(value) {
    let normalized = String(value ?? '').trim();

    if (!normalized) {
        return DEFAULT_API_BASE_URL;
    }

    if (!/^https?:\/\//i.test(normalized)) {
        normalized = `http://${normalized}`;
    }

    return normalized.replace(/\/+$/, '');
}

/**
 * Resolve the API base URL, honoring the `?api=` override first.
 *
 * @returns {string}
 */
export function getApiBaseUrl() {
    try {
        const fromQuery = new URLSearchParams(window.location.search).get('api');

        if (fromQuery) {
            const normalized = normalizeApiBaseUrl(fromQuery);
            window.localStorage.setItem(API_BASE_URL_KEY, normalized);

            return normalized;
        }

        return normalizeApiBaseUrl(
            window.localStorage.getItem(API_BASE_URL_KEY) || DEFAULT_API_BASE_URL,
        );
    } catch {
        return DEFAULT_API_BASE_URL;
    }
}

/**
 * Persist a new API base URL for every page of the app.
 *
 * @param {string} value
 * @returns {string} The normalized URL that was stored.
 */
export function setApiBaseUrl(value) {
    const normalized = normalizeApiBaseUrl(value);

    try {
        window.localStorage.setItem(API_BASE_URL_KEY, normalized);
    } catch {
        // Storage can be unavailable in private browsing; the app still works
        // with the default URL for the current page load.
    }

    return normalized;
}

/** Remove the override so the default API URL is used again. */
export function resetApiBaseUrl() {
    try {
        window.localStorage.removeItem(API_BASE_URL_KEY);
    } catch {
        // Ignore storage errors.
    }
}
