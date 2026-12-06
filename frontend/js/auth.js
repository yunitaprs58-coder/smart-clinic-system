/**
 * Authentication + role guards for the Smart Clinic client app.
 *
 * The Laravel API issues Sanctum personal access tokens. This module is the
 * only place that writes/clears the stored session.
 */

import { api } from './api.js';
import {
    clearSession,
    getToken,
    getUser,
    saveSession,
    updateUser,
} from './session.js';

/**
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{ user: Object, token: string }>}
 */
export async function login(email, password) {
    const response = await api.post(
        '/auth/login',
        { email, password },
        { auth: false },
    );

    const { user, token } = response.data;
    saveSession({ token, user });

    return { user, token };
}

/**
 * Register a patient account (the API also returns a ready-to-use token).
 *
 * @param {Object} payload
 * @returns {Promise<{ user: Object, token: string, patient: Object }>}
 */
export async function registerPatient(payload) {
    const response = await api.post('/auth/register', payload, { auth: false });

    const { user, patient, token } = response.data;
    saveSession({
        token,
        user: { ...user, patient: user?.patient ?? patient },
    });

    return { user, token, patient };
}

/**
 * Revoke the active token, then clear the local session even if the request
 * fails (for example when the token already expired).
 */
export async function logout() {
    try {
        if (getToken()) {
            await api.post('/auth/logout');
        }
    } catch {
        // The local session is cleared regardless of the API result.
    }

    clearSession();
}

/**
 * Refresh the cached profile from GET /auth/me (includes patient/doctor data).
 *
 * @returns {Promise<Object>}
 */
export async function refreshCurrentUser() {
    const response = await api.get('/auth/me');
    updateUser(response.data);

    return response.data;
}

/**
 * @param {'patient'|'receptionist'|'doctor'|undefined} role
 */
export function redirectToDashboard(role = getUser()?.role) {
    if (role === 'patient') {
        window.location.href = 'patient.html';

        return;
    }

    if (role === 'receptionist') {
        window.location.href = 'receptionist.html';

        return;
    }

    window.location.href = 'index.html';
}

/**
 * Guard a protected page. Redirects and returns null when the visitor is not
 * authenticated with the expected role.
 *
 * @param {'patient'|'receptionist'} expectedRole
 * @returns {Object|null}
 */
export function requireRole(expectedRole) {
    const user = getUser();

    if (!getToken() || !user) {
        window.location.replace('index.html?login=1');

        return null;
    }

    if (user.role !== expectedRole) {
        redirectToDashboard(user.role);

        return null;
    }

    return user;
}

/**
 * Bind a logout button: revoke the token, clear storage, go to login page.
 *
 * @param {HTMLElement|null} button
 */
export function initLogoutButton(button) {
    button?.addEventListener('click', async () => {
        button.disabled = true;
        await logout();
        window.location.href = 'index.html';
    });
}
