/**
 * Session storage helpers (Sanctum Bearer token + cached user profile).
 *
 * The token is stored in localStorage because the frontend is a separate
 * origin from the API and uses Authorization headers, not cookie-based SPA
 * authentication.
 */

import { STORAGE_KEYS } from './config.js';

/**
 * @typedef {Object} SessionUser
 * @property {number} id
 * @property {string} name
 * @property {string} email
 * @property {'patient'|'receptionist'|'doctor'} role
 * @property {Object|null} [patient]
 * @property {Object|null} [doctor]
 */

/** @returns {string|null} */
export function getToken() {
    try {
        return window.localStorage.getItem(STORAGE_KEYS.token);
    } catch {
        return null;
    }
}

/** @returns {SessionUser|null} */
export function getUser() {
    try {
        const raw = window.localStorage.getItem(STORAGE_KEYS.user);

        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

/**
 * Store a freshly issued token and its user profile.
 *
 * @param {{ token: string, user: SessionUser }} session
 */
export function saveSession({ token, user }) {
    try {
        window.localStorage.setItem(STORAGE_KEYS.token, token);
        window.localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
    } catch {
        // Ignore quota/storage errors; the in-memory page state still works.
    }
}

/**
 * Replace the cached user profile (for example after GET /auth/me).
 *
 * @param {SessionUser} user
 */
export function updateUser(user) {
    try {
        window.localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
    } catch {
        // Ignore storage errors.
    }
}

/** Remove the token and cached profile. */
export function clearSession() {
    try {
        window.localStorage.removeItem(STORAGE_KEYS.token);
        window.localStorage.removeItem(STORAGE_KEYS.user);
    } catch {
        // Ignore storage errors.
    }
}

/** @returns {boolean} */
export function isAuthenticated() {
    return Boolean(getToken() && getUser());
}

/**
 * @param {'patient'|'receptionist'|'doctor'} role
 * @returns {boolean}
 */
export function hasRole(role) {
    return getUser()?.role === role;
}

/**
 * Best display name for a user across roles.
 *
 * @param {SessionUser|null} [user]
 * @returns {string}
 */
export function displayName(user = getUser()) {
    return user?.patient?.full_name || user?.doctor?.full_name || user?.name || 'Pengguna';
}
