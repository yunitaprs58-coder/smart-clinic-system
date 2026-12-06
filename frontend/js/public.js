/**
 * Login / role selection page controller.
 *
 * Handles: role picker, login + patient registration, the public doctor &
 * available-slot catalogue, and the API base URL setting.
 */

import { DEMO_ACCOUNTS, getApiBaseUrl, resetApiBaseUrl, setApiBaseUrl } from './config.js';
import { api, describeError } from './api.js';
import { displayName, getUser, isAuthenticated } from './session.js';
import { login, logout, redirectToDashboard, registerPatient } from './auth.js';
import {
    emptyState,
    escapeHtml,
    formatDateId,
    formatTime,
    hideAlert,
    icon,
    initials,
    initPasswordToggles,
    isFutureSlot,
    renderSkeletonCards,
    setBusy,
    showAlert,
    showToast,
    todayIso,
} from './ui.js';

const el = (id) => document.getElementById(id);

const state = {
    doctors: [],
    role: 'patient',
    authMode: 'login',
};

const ROLE_TAB_BASE = 'rounded-lg px-3 py-2 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500';
const ROLE_TAB_ACTIVE = 'bg-white text-emerald-700 shadow-sm';
const ROLE_TAB_IDLE = 'text-slate-500 hover:text-slate-700';

const AUTH_TAB_BASE = '-mb-px border-b-2 px-3 pb-3 text-sm font-semibold transition';
const AUTH_TAB_ACTIVE = 'border-emerald-600 text-emerald-700';
const AUTH_TAB_IDLE = 'border-transparent text-slate-500 hover:text-slate-700';

const ROLE_LABELS = {
    patient: 'Pasien',
    receptionist: 'Resepsionis',
    doctor: 'Dokter',
};

function init() {
    el('public-date').min = todayIso();

    initPasswordToggles(document);
    bindRoleTabs();
    bindAuthTabs();
    bindDemoFills();
    bindLoginForm();
    bindRegisterForm();
    bindPublicFilters();
    bindApiSettings();
    bindSessionActions();

    renderDemoEmails();
    setRole('patient');
    setAuthMode('login');
    renderSessionArea();
    handleQueryFlags();
    loadDoctors();
}

/* -------------------------------------------------------------------------
 * Session & header
 * ---------------------------------------------------------------------- */

function renderDemoEmails() {
    el('demo-patient-email').textContent = DEMO_ACCOUNTS.patient.email;
    el('demo-receptionist-email').textContent = DEMO_ACCOUNTS.receptionist.email;
}

function renderSessionArea() {
    const member = isAuthenticated() ? getUser() : null;
    const isMember = Boolean(member);

    el('auth-guest').classList.toggle('hidden', isMember);
    el('auth-member').classList.toggle('hidden', !isMember);

    if (!member) {
        return;
    }

    el('member-avatar').textContent = initials(displayName(member));
    el('member-name').textContent = displayName(member);
    el('member-email').textContent = member.email || '—';
    el('member-role').textContent = ROLE_LABELS[member.role] || 'Pengguna';

    const dashboard = el('member-dashboard');

    if (member.role === 'patient') {
        dashboard.href = 'patient.html';
        dashboard.classList.remove('hidden');
    } else if (member.role === 'receptionist') {
        dashboard.href = 'receptionist.html';
        dashboard.classList.remove('hidden');
    } else {
        dashboard.classList.add('hidden');
    }
}

function bindSessionActions() {
    el('member-logout').addEventListener('click', async () => {
        const button = el('member-logout');
        button.disabled = true;

        await logout();

        showToast('Anda telah keluar dari sesi ini.', { type: 'success', title: 'Logout berhasil' });
        renderSessionArea();
        button.disabled = false;
    });
}

function handleQueryFlags() {
    const params = new URLSearchParams(window.location.search);

    if (params.get('expired') === '1') {
        showToast('Sesi sebelumnya sudah berakhir. Silakan masuk kembali.', {
            type: 'warning',
            title: 'Sesi berakhir',
        });
    }

    if (params.get('login') === '1') {
        window.setTimeout(() => el('login-email')?.focus(), 150);
    }
}

/* -------------------------------------------------------------------------
 * Role + auth mode tabs
 * ---------------------------------------------------------------------- */

function bindRoleTabs() {
    document.querySelectorAll('[data-role-tab]').forEach((button) => {
        button.addEventListener('click', () => setRole(button.dataset.roleTab));
    });
}

function setRole(role) {
    state.role = role === 'receptionist' ? 'receptionist' : 'patient';

    document.querySelectorAll('[data-role-tab]').forEach((button) => {
        const active = button.dataset.roleTab === state.role;
        button.className = `${ROLE_TAB_BASE} ${active ? ROLE_TAB_ACTIVE : ROLE_TAB_IDLE}`;
        button.setAttribute('aria-selected', String(active));
    });

    const isPatient = state.role === 'patient';
    el('auth-tab-register').classList.toggle('hidden', !isPatient);

    if (!isPatient) {
        setAuthMode('login');
    }

    el('role-hint').textContent = isPatient
        ? 'Masuk untuk mencari jadwal, memesan slot, dan melihat rekam medis pribadi.'
        : 'Masuk untuk mengelola pasien, jadwal dokter, antrean, dan rekam medis.';
}

function bindAuthTabs() {
    el('auth-tab-login').addEventListener('click', () => setAuthMode('login'));
    el('auth-tab-register').addEventListener('click', () => setAuthMode('register'));
}

function setAuthMode(mode) {
    state.authMode = mode === 'register' ? 'register' : 'login';
    const isLogin = state.authMode === 'login';

    el('auth-tab-login').className = `${AUTH_TAB_BASE} ${isLogin ? AUTH_TAB_ACTIVE : AUTH_TAB_IDLE}`;
    el('auth-tab-login').setAttribute('aria-selected', String(isLogin));

    el('auth-tab-register').className = `${AUTH_TAB_BASE} ${isLogin ? AUTH_TAB_IDLE : AUTH_TAB_ACTIVE}`;
    el('auth-tab-register').setAttribute('aria-selected', String(!isLogin));

    el('login-panel').classList.toggle('hidden', !isLogin);
    el('register-panel').classList.toggle('hidden', isLogin);

    hideAlert(el('login-error'));
    hideAlert(el('register-error'));
}

function bindDemoFills() {
    document.querySelectorAll('[data-demo-fill]').forEach((button) => {
        button.addEventListener('click', () => {
            const role = button.dataset.demoFill === 'receptionist' ? 'receptionist' : 'patient';
            const account = DEMO_ACCOUNTS[role];

            setRole(role);
            setAuthMode('login');

            el('login-email').value = account.email;
            el('login-password').value = account.password;
            el('login-password').type = 'password';
            hideAlert(el('login-error'));

            showToast(`${account.label} siap. Klik "Masuk ke dashboard".`, {
                type: 'info',
                title: 'Akun demo terisi',
            });

            el('login-submit').focus();
        });
    });
}

/* -------------------------------------------------------------------------
 * Login & registration
 * ---------------------------------------------------------------------- */

function bindLoginForm() {
    el('login-form').addEventListener('submit', async (event) => {
        event.preventDefault();

        const email = el('login-email').value.trim().toLowerCase();
        const password = el('login-password').value;
        const problems = validateLogin(email, password);

        if (problems.length > 0) {
            showAlert(el('login-error'), problems.join(' '), {
                type: 'error',
                title: 'Periksa isian',
            });

            return;
        }

        hideAlert(el('login-error'));
        const button = el('login-submit');
        setBusy(button, true, 'Memverifikasi…');

        try {
            const { user } = await login(email, password);

            if (user.role === 'doctor') {
                await logout();
                showAlert(
                    el('login-error'),
                    'Portal dokter belum tersedia pada tahap ini. Gunakan akun pasien atau resepsionis.',
                    { type: 'warning', title: 'Portal dokter' },
                );

                return;
            }

            showToast(`Selamat datang, ${displayName(user)}.`, {
                type: 'success',
                title: 'Login berhasil',
            });

            renderSessionArea();
            window.setTimeout(() => redirectToDashboard(user.role), 500);
        } catch (error) {
            const { title, message } = describeError(error);
            showAlert(el('login-error'), message, { type: 'error', title });
        } finally {
            setBusy(button, false);
        }
    });
}

/**
 * @param {string} email
 * @param {string} password
 * @returns {string[]}
 */
function validateLogin(email, password) {
    const problems = [];

    if (!email) {
        problems.push('Email wajib diisi.');
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        problems.push('Format email tidak valid.');
    }

    if (!password) {
        problems.push('Kata sandi wajib diisi.');
    }

    return problems;
}

function bindRegisterForm() {
    el('register-form').addEventListener('submit', async (event) => {
        event.preventDefault();

        const payload = {
            name: el('register-name').value.trim(),
            email: el('register-email').value.trim().toLowerCase(),
            password: el('register-password').value,
            password_confirmation: el('register-password-confirmation').value,
            nik: el('register-nik').value.trim(),
            full_name: el('register-full-name').value.trim(),
            birth_date: el('register-birth-date').value,
            gender: el('register-gender').value,
            phone: el('register-phone').value.trim(),
            address: el('register-address').value.trim() || null,
            insurance_number: el('register-insurance').value.trim() || null,
        };

        const problems = validateRegistration(payload);

        if (problems.length > 0) {
            showAlert(el('register-error'), problems.join(' '), {
                type: 'error',
                title: 'Periksa isian',
            });

            return;
        }

        hideAlert(el('register-error'));
        const button = el('register-submit');
        setBusy(button, true, 'Mendaftarkan…');

        try {
            const { user } = await registerPatient(payload);

            showToast('Akun pasien berhasil dibuat. Mengalihkan ke dashboard…', {
                type: 'success',
                title: 'Registrasi berhasil',
            });

            window.setTimeout(() => redirectToDashboard(user.role), 600);
        } catch (error) {
            const { title, message } = describeError(error);
            showAlert(el('register-error'), message, { type: 'error', title });
        } finally {
            setBusy(button, false);
        }
    });
}

/**
 * @param {Object} values
 * @returns {string[]}
 */
function validateRegistration(values) {
    const problems = [];

    if (!values.name || values.name.length < 2) {
        problems.push('Nama akun wajib diisi.');
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
        problems.push('Format email tidak valid.');
    }

    if (!values.password || values.password.length < 8) {
        problems.push('Kata sandi minimal 8 karakter.');
    }

    if (values.password !== values.password_confirmation) {
        problems.push('Konfirmasi kata sandi tidak cocok.');
    }

    if (!/^\d{16}$/.test(values.nik)) {
        problems.push('NIK harus tepat 16 digit angka.');
    }

    if (!values.full_name) {
        problems.push('Nama lengkap wajib diisi.');
    }

    if (!values.birth_date) {
        problems.push('Tanggal lahir wajib diisi.');
    } else if (new Date(values.birth_date).getTime() >= new Date(todayIso()).getTime()) {
        problems.push('Tanggal lahir harus sebelum hari ini.');
    }

    if (!['L', 'P'].includes(values.gender)) {
        problems.push('Pilih jenis kelamin.');
    }

    if (!values.phone || values.phone.replace(/\D/g, '').length < 8) {
        problems.push('Nomor telepon minimal 8 digit.');
    }

    return problems;
}

/* -------------------------------------------------------------------------
 * Public doctor & slot catalogue
 * ---------------------------------------------------------------------- */

function bindPublicFilters() {
    el('public-specialization').addEventListener('change', renderDoctors);
    el('public-date').addEventListener('change', renderDoctors);

    el('public-reset').addEventListener('click', () => {
        el('public-specialization').value = '';
        el('public-date').value = '';
        renderDoctors();
    });

    el('public-refresh').addEventListener('click', () => loadDoctors({ announce: true }));

    el('public-doctors').addEventListener('click', (event) => {
        if (event.target.closest('#public-retry')) {
            loadDoctors({ announce: true });

            return;
        }

        const slotButton = event.target.closest('[data-slot-id]');

        if (slotButton) {
            handleSlotSelect(Number(slotButton.dataset.slotId));
        }
    });
}

async function loadDoctors({ announce = false } = {}) {
    const container = el('public-doctors');
    container.innerHTML = renderSkeletonCards(3);
    el('public-count').textContent = 'Memuat jadwal…';
    setApiStatus('loading');

    try {
        const response = await api.get('/doctors', { auth: false });
        state.doctors = Array.isArray(response.data) ? response.data : [];

        el('api-offline').classList.add('hidden');
        setApiStatus('online');
        populateSpecializations();
        renderDoctors();

        if (announce) {
            showToast('Jadwal terbaru berhasil dimuat.', { type: 'success' });
        }
    } catch (error) {
        const { title, message } = describeError(error);

        setApiStatus('offline');
        el('api-offline').classList.remove('hidden');
        el('api-offline-url').textContent = getApiBaseUrl();
        el('public-count').textContent = 'Jadwal tidak dapat dimuat';
        container.innerHTML = emptyState({
            iconName: 'alert',
            title,
            message,
            actionHtml: '<button type="button" id="public-retry" class="btn btn-secondary btn-sm">Coba lagi</button>',
        });

        if (announce) {
            showToast(message, { type: 'error', title });
        }
    }
}

/**
 * @param {'loading'|'online'|'offline'} status
 */
function setApiStatus(status) {
    const chip = el('api-status-chip');
    chip.classList.remove('hidden');
    chip.classList.add('inline-flex');

    const dot = el('api-status-dot');
    const text = el('api-status-text');

    if (status === 'online') {
        dot.className = 'h-1.5 w-1.5 rounded-full bg-emerald-500';
        text.textContent = 'API aktif';
    } else if (status === 'offline') {
        dot.className = 'h-1.5 w-1.5 rounded-full bg-rose-500';
        text.textContent = 'API offline';
    } else {
        dot.className = 'h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse';
        text.textContent = 'Menghubungkan…';
    }
}

function populateSpecializations() {
    const select = el('public-specialization');
    const current = select.value;
    const values = Array.from(new Set(
        state.doctors.map((doctor) => doctor.specialization).filter(Boolean),
    )).sort((a, b) => String(a).localeCompare(String(b), 'id'));

    select.innerHTML = '<option value="">Semua</option>'
        + values.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join('');

    select.value = values.includes(current) ? current : '';
}

function renderDoctors() {
    const specialization = el('public-specialization').value;
    const date = el('public-date').value;
    const groups = [];
    let slotCount = 0;

    for (const doctor of state.doctors) {
        if (specialization && doctor.specialization !== specialization) {
            continue;
        }

        const slots = (doctor.schedules || [])
            .filter((slot) => slot.status === 'available' && isFutureSlot(slot))
            .filter((slot) => !date || slot.schedule_date === date)
            .sort(compareSchedules);

        if (slots.length === 0) {
            continue;
        }

        groups.push({ doctor, slots });
        slotCount += slots.length;
    }

    const container = el('public-doctors');

    if (groups.length === 0) {
        el('public-count').textContent = 'Tidak ada slot yang cocok dengan filter.';
        container.innerHTML = emptyState({
            iconName: 'calendar',
            title: 'Belum ada slot tersedia',
            message: date
                ? 'Coba pilih tanggal lain atau reset filter.'
                : 'Resepsionis belum menambahkan jadwal praktik yang tersedia.',
        });

        return;
    }

    el('public-count').textContent = `${groups.length} dokter • ${slotCount} slot tersedia${date ? ` pada ${formatDateId(date)}` : ''}`;

    container.innerHTML = `
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            ${groups.map(renderDoctorCard).join('')}
        </div>
    `;
}

/**
 * @param {{ schedule_date: string, start_time: string }} a
 * @param {{ schedule_date: string, start_time: string }} b
 * @returns {number}
 */
function compareSchedules(a, b) {
    return `${a.schedule_date} ${a.start_time}`.localeCompare(`${b.schedule_date} ${b.start_time}`);
}

/**
 * @param {{ doctor: Object, slots: Object[] }} group
 * @returns {string}
 */
function renderDoctorCard({ doctor, slots }) {
    return `
        <article class="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
            <div class="flex items-start gap-3">
                <span class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
                    ${icon('stethoscope', 'h-5 w-5')}
                </span>
                <div class="min-w-0 flex-1">
                    <h3 class="truncate text-base font-semibold text-slate-900">${escapeHtml(doctor.full_name)}</h3>
                    <p class="text-sm text-slate-500">${escapeHtml(doctor.specialization)}</p>
                </div>
                <span class="badge bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20">${slots.length} slot</span>
            </div>
            <p class="mt-3 text-[11px] font-medium uppercase tracking-wide text-slate-400">SIP ${escapeHtml(doctor.sip_number)}</p>
            <div class="mt-4 flex flex-wrap gap-2">
                ${slots.map(renderSlotChip).join('')}
            </div>
        </article>
    `;
}

/**
 * @param {{ id: number, schedule_date: string, start_time: string }} slot
 * @returns {string}
 */
function renderSlotChip(slot) {
    return `
        <button type="button" data-slot-id="${Number(slot.id)}"
            class="group inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-left text-xs font-semibold text-emerald-800 transition hover:border-emerald-400 hover:bg-emerald-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
            ${icon('calendar', 'h-3.5 w-3.5')}
            <span>${formatDateId(slot.schedule_date)}</span>
            <span class="rounded-md bg-white px-1.5 py-0.5 font-mono text-[11px] text-emerald-700 ring-1 ring-emerald-200">${formatTime(slot.start_time)}</span>
        </button>
    `;
}

/**
 * @param {number} slotId
 */
function handleSlotSelect(slotId) {
    const user = isAuthenticated() ? getUser() : null;

    if (!user) {
        showToast('Silakan masuk sebagai pasien untuk memesan slot ini.', {
            type: 'info',
            title: 'Perlu masuk',
        });

        el('masuk')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        window.setTimeout(() => el('login-email')?.focus(), 350);

        return;
    }

    if (user.role === 'patient') {
        window.location.href = `patient.html?slot=${encodeURIComponent(slotId)}`;

        return;
    }

    if (user.role === 'receptionist') {
        window.location.href = `receptionist.html?slot=${encodeURIComponent(slotId)}`;

        return;
    }

    showToast('Portal dokter belum tersedia pada tahap ini.', {
        type: 'warning',
        title: 'Portal dokter',
    });
}

/* -------------------------------------------------------------------------
 * API connection settings
 * ---------------------------------------------------------------------- */

function bindApiSettings() {
    el('api-base-url').value = getApiBaseUrl();
    el('api-current').textContent = getApiBaseUrl();
    el('auth-api-url').textContent = getApiBaseUrl();

    el('api-save').addEventListener('click', () => {
        const value = el('api-base-url').value.trim();

        if (!value) {
            showToast('URL API wajib diisi.', { type: 'warning' });

            return;
        }

        const normalized = setApiBaseUrl(value);
        showToast(`API diarahkan ke ${normalized}. Memuat ulang halaman…`, {
            type: 'success',
            title: 'Pengaturan disimpan',
        });

        window.setTimeout(() => window.location.reload(), 700);
    });

    el('api-reset').addEventListener('click', () => {
        resetApiBaseUrl();
        window.location.reload();
    });
}

init();
