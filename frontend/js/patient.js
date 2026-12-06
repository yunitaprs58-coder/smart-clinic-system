/**
 * Patient portal controller.
 *
 * Features: browse available slots, book a slot (with explicit 409 handling),
 * track/cancel reservations, read personal medical records, and view profile.
 */

import { api, describeError } from './api.js';
import { displayName } from './session.js';
import { initLogoutButton, refreshCurrentUser, requireRole } from './auth.js';
import {
    closeModal,
    confirmDialog,
    emptyState,
    escapeHtml,
    formatDateId,
    formatTime,
    hideAlert,
    icon,
    initials,
    initModals,
    insuranceBadge,
    isFutureSlot,
    openModal,
    renderSkeletonCards,
    setBusy,
    setText,
    showAlert,
    showToast,
    statusBadge,
    todayIso,
} from './ui.js';

const el = (id) => document.getElementById(id);

const state = {
    user: null,
    patient: null,
    schedules: [],
    appointments: [],
    records: [],
    filters: { specialization: '', date: '' },
    statusFilter: '',
    selectedSchedule: null,
    activeTab: 'schedules',
};

const TAB_BASE = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition';
const TAB_ACTIVE = 'bg-emerald-600 text-white shadow-sm';
const TAB_IDLE = 'text-slate-600 hover:bg-slate-100';

async function init() {
    const user = requireRole('patient');

    if (!user) {
        return;
    }

    state.user = user;
    state.patient = user.patient ?? null;

    initModals();
    initLogoutButton(el('logout-button'));
    bindTabs();
    bindSchedulePanel();
    bindAppointmentsPanel();
    bindRecordsPanel();
    bindBookingModal();

    el('patient-date').min = todayIso();

    hydrateUser();
    renderProfile();

    await refreshProfileSafely();
    hydrateUser();
    renderProfile();

    await Promise.allSettled([loadSchedules(), loadAppointments(), loadRecords()]);

    await handleIncomingSlot();
}

/* -------------------------------------------------------------------------
 * Header, tabs & profile
 * ---------------------------------------------------------------------- */

function hydrateUser() {
    const name = displayName(state.user);

    setText('user-name', name);
    setText('user-email', state.user?.email || '—');
    el('user-avatar').textContent = initials(name);
}

function bindTabs() {
    document.querySelectorAll('[data-tab]').forEach((button) => {
        button.addEventListener('click', () => switchTab(button.dataset.tab));
    });

    paintTabs('schedules');
}

/**
 * @param {string} activeTab
 */
function switchTab(activeTab) {
    state.activeTab = activeTab;

    paintTabs(activeTab);

    document.querySelectorAll('[data-panel]').forEach((panel) => {
        panel.classList.toggle('hidden', panel.dataset.panel !== activeTab);
    });
}

/**
 * @param {string} activeTab
 */
function paintTabs(activeTab) {
    document.querySelectorAll('[data-tab]').forEach((button) => {
        const active = button.dataset.tab === activeTab;
        button.className = `${TAB_BASE} ${active ? TAB_ACTIVE : TAB_IDLE}`;
        button.setAttribute('aria-selected', String(active));
    });
}

function renderProfile() {
    const patient = state.patient;
    const user = state.user;

    setText('profile-email', user?.email || '—');

    if (!patient) {
        setText('profile-name', displayName(user));
        setText('profile-nik', '—');
        setText('profile-birth', '—');
        setText('profile-gender', '—');
        setText('profile-phone', '—');
        setText('profile-address', '—');
        setText('profile-insurance', '—');
        el('profile-insurance-status').innerHTML = insuranceBadge(false, false);
        el('stat-insurance').innerHTML = insuranceBadge(false, false);

        return;
    }

    setText('profile-name', patient.full_name || '—');
    setText('profile-nik', patient.nik || '—');
    setText('profile-birth', formatDateId(patient.birth_date));
    setText(
        'profile-gender',
        patient.gender === 'L' ? 'Laki-laki' : patient.gender === 'P' ? 'Perempuan' : '—',
    );
    setText('profile-phone', patient.phone || '—');
    setText('profile-address', patient.address || 'Belum diisi');
    setText('profile-insurance', patient.insurance_number || 'Tidak ada penjamin');

    const badge = insuranceBadge(Boolean(patient.is_insurance_verified), Boolean(patient.insurance_number));
    el('profile-insurance-status').innerHTML = badge;
    el('stat-insurance').innerHTML = badge;
}

async function refreshProfileSafely() {
    try {
        const fresh = await refreshCurrentUser();
        state.user = fresh;
        state.patient = fresh.patient ?? state.patient;
    } catch (error) {
        if (!error?.isNetwork) {
            const { title, message } = describeError(error);
            showToast(message, { type: 'warning', title });
        }
    }
}

/* -------------------------------------------------------------------------
 * Available schedules
 * ---------------------------------------------------------------------- */

function bindSchedulePanel() {
    el('patient-specialization').addEventListener('change', (event) => {
        state.filters.specialization = event.target.value;
        loadSchedules();
    });

    el('patient-date').addEventListener('change', (event) => {
        state.filters.date = event.target.value;
        loadSchedules();
    });

    el('patient-refresh-schedules').addEventListener('click', () => loadSchedules({ announce: true }));

    el('patient-schedules').addEventListener('click', (event) => {
        if (event.target.closest('#patient-schedules-retry')) {
            loadSchedules({ announce: true });

            return;
        }

        const button = event.target.closest('[data-book-slot]');

        if (!button) {
            return;
        }

        const schedule = state.schedules.find((item) => Number(item.id) === Number(button.dataset.bookSlot));

        if (schedule) {
            openBooking(schedule);
        }
    });
}

async function loadSchedules({ announce = false } = {}) {
    const container = el('patient-schedules');
    container.innerHTML = renderSkeletonCards(3);

    const query = { status: 'available', from: todayIso(), per_page: 100 };

    if (state.filters.specialization) {
        query.specialization = state.filters.specialization;
    }

    if (state.filters.date) {
        query.date = state.filters.date;
    }

    try {
        const response = await api.get('/schedules', { query });
        state.schedules = (response.data?.schedules ?? []).filter(isFutureSlot);

        populateSpecializations();
        renderSchedules();

        if (announce) {
            showToast('Slot terbaru berhasil dimuat.', { type: 'success' });
        }
    } catch (error) {
        const { title, message } = describeError(error);
        container.innerHTML = emptyState({
            iconName: 'alert',
            title,
            message,
            actionHtml: '<button type="button" id="patient-schedules-retry" class="btn btn-secondary btn-sm">Coba lagi</button>',
        });
        showToast(message, { type: 'error', title });
    }
}

function populateSpecializations() {
    const select = el('patient-specialization');
    const current = select.value;
    const values = Array.from(new Set(
        state.schedules.map((schedule) => schedule.doctor?.specialization).filter(Boolean),
    )).sort((a, b) => String(a).localeCompare(String(b), 'id'));

    select.innerHTML = '<option value="">Semua</option>'
        + values.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join('');

    select.value = values.includes(current) ? current : '';
}

function renderSchedules() {
    const container = el('patient-schedules');
    const groups = new Map();

    for (const schedule of state.schedules) {
        const key = Number(schedule.doctor_id);

        if (!groups.has(key)) {
            groups.set(key, { doctor: schedule.doctor, slots: [] });
        }

        groups.get(key).slots.push(schedule);
    }

    if (groups.size === 0) {
        container.innerHTML = emptyState({
            iconName: 'calendar',
            title: 'Belum ada slot tersedia',
            message: state.filters.date
                ? 'Tidak ada slot pada tanggal tersebut. Coba tanggal lain atau reset filter.'
                : 'Resepsionis belum menambahkan jadwal praktik yang tersedia.',
        });

        return;
    }

    container.innerHTML = `
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            ${Array.from(groups.values()).map(renderDoctorCard).join('')}
        </div>
    `;
}

/**
 * @param {{ doctor: Object|null, slots: Object[] }} group
 * @returns {string}
 */
function renderDoctorCard({ doctor, slots }) {
    const name = doctor?.full_name || 'Dokter';
    const specialization = doctor?.specialization || 'Poli umum';
    const sorted = [...slots].sort((a, b) => `${a.schedule_date} ${a.start_time}`.localeCompare(`${b.schedule_date} ${b.start_time}`));

    return `
        <article class="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
            <div class="flex items-start gap-3">
                <span class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
                    ${icon('stethoscope', 'h-5 w-5')}
                </span>
                <div class="min-w-0 flex-1">
                    <h3 class="truncate text-base font-semibold text-slate-900">${escapeHtml(name)}</h3>
                    <p class="text-sm text-slate-500">${escapeHtml(specialization)}</p>
                </div>
                <span class="badge bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20">${sorted.length} slot</span>
            </div>
            <div class="mt-4 flex flex-col gap-2">
                ${sorted.map(renderSlotButton).join('')}
            </div>
        </article>
    `;
}

/**
 * @param {{ id: number, schedule_date: string, start_time: string, end_time: string }} slot
 * @returns {string}
 */
function renderSlotButton(slot) {
    return `
        <button type="button" data-book-slot="${Number(slot.id)}"
            class="group flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-left transition hover:border-emerald-300 hover:bg-emerald-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
            <span class="flex items-center gap-2 text-sm font-semibold text-slate-700">
                ${icon('calendar', 'h-4 w-4 text-emerald-600')}
                ${formatDateId(slot.schedule_date)}
                <span class="rounded-md bg-white px-1.5 py-0.5 font-mono text-xs text-emerald-700 ring-1 ring-emerald-200">${formatTime(slot.start_time)}</span>
            </span>
            <span class="text-xs font-semibold text-emerald-700 opacity-0 transition group-hover:opacity-100">Pesan →</span>
        </button>
    `;
}

/* -------------------------------------------------------------------------
 * Booking modal
 * ---------------------------------------------------------------------- */

function bindBookingModal() {
    el('booking-complaint').addEventListener('input', updateComplaintCount);

    el('booking-see-slots').addEventListener('click', () => {
        closeModal('booking-modal');
        switchTab('schedules');
        loadSchedules({ announce: true });
    });

    el('booking-form').addEventListener('submit', async (event) => {
        event.preventDefault();

        const schedule = state.selectedSchedule;

        if (!schedule) {
            return;
        }

        const complaint = el('booking-complaint').value.trim();

        if (complaint.length > 2000) {
            showAlert(el('booking-error'), 'Keluhan maksimal 2000 karakter.', {
                type: 'error',
                title: 'Periksa isian',
            });

            return;
        }

        hideAlert(el('booking-error'));
        el('booking-see-slots').classList.add('hidden');

        const button = el('booking-submit');
        setBusy(button, true, 'Mengunci slot…');

        try {
            const response = await api.post('/appointments', {
                doctor_schedule_id: Number(schedule.id),
                complaint: complaint || null,
            });

            const appointment = response.data;

            showToast(`Kode reservasi ${appointment.booking_code}.`, {
                type: 'success',
                title: 'Reservasi berhasil',
            });

            closeModal('booking-modal');
            el('booking-form').reset();
            updateComplaintCount();

            await Promise.all([loadSchedules(), loadAppointments()]);
            switchTab('appointments');
        } catch (error) {
            const { title, message } = describeError(error);

            showAlert(el('booking-error'), message, { type: 'error', title });
            el('booking-see-slots').classList.remove('hidden');
            showToast(message, { type: 'error', title });

            if (error.status === 409 || error.status === 404) {
                await loadSchedules();
            }
        } finally {
            setBusy(button, false);
        }
    });
}

/**
 * @param {Object} schedule
 */
function openBooking(schedule) {
    state.selectedSchedule = schedule;

    el('booking-doctor').textContent = schedule.doctor?.full_name || 'Dokter';
    el('booking-specialization').textContent = schedule.doctor?.specialization || 'Poli umum';
    el('booking-date').textContent = formatDateId(schedule.schedule_date, { withWeekday: true });
    el('booking-time').textContent = `${formatTime(schedule.start_time)} – ${formatTime(schedule.end_time)} WIB`;
    el('booking-complaint').value = '';
    updateComplaintCount();
    hideAlert(el('booking-error'));
    el('booking-see-slots').classList.add('hidden');

    openModal('booking-modal');
}

function updateComplaintCount() {
    setText('booking-complaint-count', el('booking-complaint').value.length);
}

/* -------------------------------------------------------------------------
 * My appointments
 * ---------------------------------------------------------------------- */

function bindAppointmentsPanel() {
    el('patient-status-filter').addEventListener('change', (event) => {
        state.statusFilter = event.target.value;
        renderAppointments();
    });

    el('patient-refresh-appointments').addEventListener('click', () => loadAppointments({ announce: true }));

    el('patient-appointments').addEventListener('click', (event) => {
        if (event.target.closest('#patient-appointments-retry')) {
            loadAppointments({ announce: true });

            return;
        }

        if (event.target.closest('[data-open-records]')) {
            switchTab('records');
            loadRecords();

            return;
        }

        const cancelButton = event.target.closest('[data-cancel-appointment]');

        if (cancelButton) {
            cancelAppointment(Number(cancelButton.dataset.cancelAppointment));
        }
    });
}

async function loadAppointments({ announce = false } = {}) {
    const container = el('patient-appointments');
    container.innerHTML = renderSkeletonCards(2);

    try {
        const response = await api.get('/appointments', { query: { per_page: 100 } });
        state.appointments = response.data?.appointments ?? [];

        renderAppointments();
        renderStats();

        if (announce) {
            showToast('Daftar reservasi berhasil dimuat ulang.', { type: 'success' });
        }
    } catch (error) {
        const { title, message } = describeError(error);
        container.innerHTML = emptyState({
            iconName: 'alert',
            title,
            message,
            actionHtml: '<button type="button" id="patient-appointments-retry" class="btn btn-secondary btn-sm">Coba lagi</button>',
        });
        showToast(message, { type: 'error', title });
    }
}

function renderAppointments() {
    const container = el('patient-appointments');
    const appointments = state.statusFilter
        ? state.appointments.filter((appointment) => appointment.status === state.statusFilter)
        : state.appointments;

    if (appointments.length === 0) {
        container.innerHTML = emptyState({
            iconName: 'calendar',
            title: state.statusFilter ? 'Tidak ada reservasi dengan status ini' : 'Belum ada reservasi',
            message: state.statusFilter
                ? 'Coba pilih status lain.'
                : 'Pilih tab "Cari Jadwal" untuk memesan slot konsultasi pertama Anda.',
            actionHtml: state.statusFilter
                ? ''
                : '<button type="button" data-open-schedules class="btn btn-primary btn-sm">Cari jadwal</button>',
        });

        container.querySelector('[data-open-schedules]')?.addEventListener('click', () => switchTab('schedules'));

        return;
    }

    container.innerHTML = appointments.map(renderAppointmentCard).join('');
}

/**
 * @param {Object} appointment
 * @returns {string}
 */
function renderAppointmentCard(appointment) {
    const schedule = appointment.doctor_schedule;
    const doctor = appointment.doctor;
    const canCancel = ['confirmed', 'checked_in'].includes(appointment.status) && !appointment.medical_record;

    return `
        <article class="card p-5">
            <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div class="flex min-w-0 gap-4">
                    <div class="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
                        <span class="text-sm font-bold">${formatTime(schedule?.start_time)}</span>
                        <span class="text-[10px] font-semibold uppercase tracking-wide">WIB</span>
                    </div>
                    <div class="min-w-0">
                        <div class="flex flex-wrap items-center gap-2">
                            <h3 class="font-semibold text-slate-900">${escapeHtml(doctor?.full_name || 'Dokter')}</h3>
                            ${statusBadge(appointment.status)}
                        </div>
                        <p class="mt-0.5 text-sm text-slate-500">
                            ${escapeHtml(doctor?.specialization || 'Poli umum')}
                            • ${formatDateId(schedule?.schedule_date, { withWeekday: true })}
                            • ${formatTime(schedule?.start_time)}–${formatTime(schedule?.end_time)}
                        </p>
                        <p class="mt-1 text-xs text-slate-500">
                            Kode booking:
                            <span class="font-mono font-semibold text-slate-700">${escapeHtml(appointment.booking_code)}</span>
                        </p>
                        ${appointment.complaint
                            ? `<p class="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">Keluhan: ${escapeHtml(appointment.complaint)}</p>`
                            : ''}
                        ${appointment.medical_record
                            ? `<button type="button" data-open-records class="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800">${icon('clipboard', 'h-3.5 w-3.5')} Lihat rekam medis</button>`
                            : ''}
                    </div>
                </div>
                <div class="flex shrink-0 items-center gap-2">
                    ${canCancel
                        ? `<button type="button" data-cancel-appointment="${Number(appointment.id)}" class="btn btn-secondary btn-sm text-rose-600 hover:bg-rose-50">Batalkan</button>`
                        : ''}
                </div>
            </div>
        </article>
    `;
}

/**
 * @param {number} appointmentId
 */
async function cancelAppointment(appointmentId) {
    const appointment = state.appointments.find((item) => Number(item.id) === appointmentId);

    if (!appointment) {
        return;
    }

    const schedule = appointment.doctor_schedule;
    const confirmed = await confirmDialog({
        title: 'Batalkan reservasi?',
        message: `Reservasi ${appointment.booking_code} pada ${formatDateId(schedule?.schedule_date)} pukul ${formatTime(schedule?.start_time)} akan dibatalkan dan slot kembali tersedia.`,
        confirmLabel: 'Ya, batalkan',
        danger: true,
    });

    if (!confirmed) {
        return;
    }

    try {
        await api.patch(`/appointments/${appointmentId}/cancel`);

        showToast('Reservasi dibatalkan dan slot jadwal kembali tersedia.', {
            type: 'success',
            title: 'Reservasi dibatalkan',
        });

        await Promise.all([loadAppointments(), loadSchedules()]);
    } catch (error) {
        const { title, message } = describeError(error);
        showToast(message, { type: 'error', title });
    }
}

function renderStats() {
    const active = state.appointments.filter((appointment) => ['confirmed', 'checked_in'].includes(appointment.status)).length;
    const completed = state.appointments.filter((appointment) => appointment.status === 'completed').length;

    setText('stat-active', active);
    setText('stat-completed', completed);
    setText('stat-records', state.records.length);
}

/* -------------------------------------------------------------------------
 * Medical records
 * ---------------------------------------------------------------------- */

function bindRecordsPanel() {
    el('patient-refresh-records').addEventListener('click', () => loadRecords({ announce: true }));
}

async function loadRecords({ announce = false } = {}) {
    const container = el('patient-records');

    if (!state.patient?.id) {
        container.innerHTML = emptyState({
            iconName: 'user',
            title: 'Profil pasien belum termuat',
            message: 'Muat ulang halaman atau masuk kembali untuk mengambil data rekam medis.',
        });

        return;
    }

    container.innerHTML = renderSkeletonCards(2);

    try {
        const response = await api.get(`/medical-records/patient/${state.patient.id}`);
        state.records = Array.isArray(response.data) ? response.data : [];

        renderRecords();
        renderStats();

        if (announce) {
            showToast('Riwayat rekam medis berhasil dimuat ulang.', { type: 'success' });
        }
    } catch (error) {
        const { title, message } = describeError(error);
        container.innerHTML = emptyState({
            iconName: 'alert',
            title,
            message,
            actionHtml: '<button type="button" id="patient-records-retry" class="btn btn-secondary btn-sm">Coba lagi</button>',
        });

        container.querySelector('#patient-records-retry')?.addEventListener('click', () => loadRecords({ announce: true }));
        showToast(message, { type: 'error', title });
    }
}

function renderRecords() {
    const container = el('patient-records');

    if (state.records.length === 0) {
        container.innerHTML = emptyState({
            iconName: 'clipboard',
            title: 'Belum ada rekam medis',
            message: 'Rekam medis akan muncul setelah resepsionis mencatat hasil pemeriksaan kunjungan Anda.',
        });

        return;
    }

    container.innerHTML = state.records.map(renderRecordCard).join('');
}

/**
 * @param {Object} record
 * @returns {string}
 */
function renderRecordCard(record) {
    const appointment = record.appointment;
    const schedule = appointment?.doctor_schedule;
    const date = schedule?.schedule_date || record.created_at;

    return `
        <article class="card p-5">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="min-w-0">
                    <p class="text-xs font-semibold uppercase tracking-wide text-emerald-600">${formatDateId(date)}</p>
                    <h3 class="mt-1 text-base font-bold text-slate-900">${escapeHtml(record.diagnosis)}</h3>
                    <p class="mt-0.5 text-sm text-slate-500">
                        ${escapeHtml(record.doctor?.full_name || 'Dokter')}
                        • ${escapeHtml(record.doctor?.specialization || 'Poli umum')}
                    </p>
                </div>
                ${appointment?.booking_code
                    ? `<span class="badge bg-slate-100 font-mono text-[11px] text-slate-600 ring-1 ring-inset ring-slate-500/20">${escapeHtml(appointment.booking_code)}</span>`
                    : ''}
            </div>
            <dl class="mt-4 space-y-3 text-sm">
                <div>
                    <dt class="font-semibold text-slate-700">Keluhan &amp; gejala</dt>
                    <dd class="mt-0.5 whitespace-pre-line leading-relaxed text-slate-600">${escapeHtml(record.symptoms)}</dd>
                </div>
                <div>
                    <dt class="font-semibold text-slate-700">Tindakan &amp; resep</dt>
                    <dd class="mt-0.5 whitespace-pre-line leading-relaxed text-slate-600">${escapeHtml(record.treatment)}</dd>
                </div>
                ${record.notes
                    ? `<div><dt class="font-semibold text-slate-700">Catatan tambahan</dt><dd class="mt-0.5 whitespace-pre-line leading-relaxed text-slate-600">${escapeHtml(record.notes)}</dd></div>`
                    : ''}
            </dl>
        </article>
    `;
}

/* -------------------------------------------------------------------------
 * Deep link from the public catalogue (?slot=<id>)
 * ---------------------------------------------------------------------- */

async function handleIncomingSlot() {
    const slotId = Number(new URLSearchParams(window.location.search).get('slot'));

    if (!Number.isFinite(slotId) || slotId <= 0) {
        return;
    }

    const schedule = state.schedules.find((item) => Number(item.id) === slotId);

    if (schedule) {
        openBooking(schedule);
    } else {
        switchTab('schedules');
        showToast('Slot yang dipilih sudah tidak tersedia. Silakan pilih slot lain.', {
            type: 'warning',
            title: 'Slot tidak tersedia',
        });
    }

    const url = new URL(window.location.href);
    url.searchParams.delete('slot');
    window.history.replaceState({}, '', url.toString());
}

init();
