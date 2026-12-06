/**
 * Receptionist portal controller.
 *
 * Covers the four front-desk workflows required by the specification:
 *  1. Today's reservation queue (check-in, cancel, open medical record).
 *  2. Doctor schedule management (create, edit, cancel/activate, delete).
 *  3. Patient & insurance data (search, register, edit, verify).
 *  4. Medical records (create/update per appointment) and booking on behalf
 *     of a patient, including the `?slot=<id>` deep link from the catalogue.
 */

import { api, describeError } from './api.js';
import { displayName } from './session.js';
import { initLogoutButton, refreshCurrentUser, requireRole } from './auth.js';
import {
    closeModal,
    confirmDialog,
    debounce,
    emptyState,
    escapeHtml,
    formatDateId,
    formatTime,
    hideAlert,
    initials,
    initModals,
    insuranceBadge,
    isFutureSlot,
    openModal,
    scheduleBadge,
    setBusy,
    setText,
    showAlert,
    showToast,
    statusBadge,
    tableLoading,
    todayIso,
} from './ui.js';

const el = (id) => document.getElementById(id);

const state = {
    user: null,
    doctors: [],
    schedules: [],
    queue: [],
    patients: [],
    bookingPatients: [],
    bookingSchedules: [],
    queueDate: todayIso(),
    queueStatus: '',
    scheduleFilters: { doctorId: '', date: '', status: '' },
    patientFilters: { q: '', verified: '' },
    scheduleModalMode: 'create',
    patientModalMode: 'create',
    editingScheduleId: null,
    editingPatientId: null,
    selectedAppointment: null,
    detail: null,
};

const TAB_BASE = 'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition';
const TAB_ACTIVE = 'bg-emerald-600 text-white shadow-sm';
const TAB_IDLE = 'text-slate-600 hover:bg-slate-100';

const RECORD_FIELDS = ['symptoms', 'diagnosis', 'treatment', 'notes'];

async function init() {
    const user = requireRole('receptionist');

    if (!user) {
        return;
    }

    state.user = user;

    initModals();
    initLogoutButton(el('logout-button'));
    bindTabs();
    bindQueue();
    bindSchedules();
    bindPatients();
    bindScheduleForm();
    bindPatientForm();
    bindPatientDetail();
    bindRecordForm();
    bindBookForm();
    bindCounters();

    el('queue-date').value = state.queueDate;
    el('schedule-form-date').min = todayIso();
    el('patient-form-birth-date').max = todayIso();

    hydrateHeader();

    try {
        const fresh = await refreshCurrentUser();
        state.user = fresh;
        hydrateHeader();
    } catch (error) {
        if (!error?.isNetwork) {
            const { title, message } = describeError(error);
            showToast(message, { type: 'warning', title });
        }
    }

    await Promise.allSettled([
        loadDoctors(),
        loadPatients(),
        loadSchedules(),
        loadQueue(),
    ]);

    await handleIncomingSlot();
}

/* -------------------------------------------------------------------------
 * Header, tabs & small formatting helpers
 * ---------------------------------------------------------------------- */

function hydrateHeader() {
    const name = displayName(state.user);

    setText('user-name', name);
    setText('user-email', state.user?.email || '—');
    el('user-avatar').textContent = initials(name);
}

function bindTabs() {
    document.querySelectorAll('[data-tab]').forEach((button) => {
        button.addEventListener('click', () => switchTab(button.dataset.tab));
    });

    paintTabs('queue');
}

/**
 * @param {string} activeTab
 */
function switchTab(activeTab) {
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

/**
 * @param {string[]} headers
 * @param {string} rowsHtml
 * @returns {string}
 */
function renderTable(headers, rowsHtml) {
    return `
        <div class="table-wrap rounded-2xl border border-slate-200 bg-white">
            <table class="data">
                <thead>
                    <tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            </table>
        </div>
    `;
}

/**
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
function truncate(value, max = 70) {
    const text = String(value ?? '').trim();

    if (!text) {
        return '—';
    }

    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * @param {string} id
 * @param {string} countId
 */
function refreshCounter(id, countId) {
    const input = el(id);
    const output = el(countId);

    if (input && output) {
        output.textContent = String(input.value.length);
    }
}

function bindCounters() {
    RECORD_FIELDS.forEach((field) => {
        const input = el(`record-${field}`);

        input?.addEventListener('input', () => refreshCounter(`record-${field}`, `record-${field}-count`));
    });

    el('book-complaint').addEventListener('input', () => refreshCounter('book-complaint', 'book-complaint-count'));
}

/* -------------------------------------------------------------------------
 * Reservation queue
 * ---------------------------------------------------------------------- */

function bindQueue() {
    el('queue-date').addEventListener('change', (event) => {
        state.queueDate = event.target.value || todayIso();
        loadQueue();
    });

    el('queue-status').addEventListener('change', (event) => {
        state.queueStatus = event.target.value;
        renderQueue();
    });

    el('queue-today').addEventListener('click', () => {
        state.queueDate = todayIso();
        el('queue-date').value = state.queueDate;
        loadQueue();
    });

    el('queue-refresh').addEventListener('click', () => loadQueue({ announce: true }));
    el('queue-new').addEventListener('click', () => openBookModal());
    el('queue-list').addEventListener('click', onQueueAction);
}

async function loadQueue({ announce = false } = {}) {
    const container = el('queue-list');
    container.innerHTML = renderTable(
        ['Waktu', 'Pasien', 'Dokter', 'Keluhan', 'Status', 'Aksi'],
        tableLoading(6, 'Memuat antrean…'),
    );

    try {
        const response = await api.get('/appointments', {
            query: { date: state.queueDate, per_page: 100 },
        });

        state.queue = response.data?.appointments ?? [];

        renderQueue();
        renderQueueStats();

        if (announce) {
            showToast('Antrean berhasil dimuat ulang.', { type: 'success' });
        }
    } catch (error) {
        const { title, message } = describeError(error);

        container.innerHTML = emptyState({
            iconName: 'alert',
            title,
            message,
            actionHtml: '<button type="button" data-queue-retry class="btn btn-secondary btn-sm">Coba lagi</button>',
        });

        showToast(message, { type: 'error', title });
    }
}

function renderQueue() {
    const container = el('queue-list');
    const appointments = state.queueStatus
        ? state.queue.filter((appointment) => appointment.status === state.queueStatus)
        : state.queue;

    if (appointments.length === 0) {
        container.innerHTML = emptyState({
            iconName: 'calendar',
            title: state.queueStatus ? 'Tidak ada reservasi dengan status ini' : 'Belum ada reservasi',
            message: state.queueStatus
                ? 'Coba pilih status lain atau ubah tanggal antrean.'
                : `Belum ada reservasi pada ${formatDateId(state.queueDate)}. Buat reservasi baru atau minta pasien memesan lewat portal.`,
            actionHtml: '<button type="button" data-empty-book class="btn btn-primary btn-sm">Buat reservasi</button>',
        });

        return;
    }

    container.innerHTML = renderTable(
        ['Waktu', 'Pasien', 'Dokter', 'Keluhan', 'Status', 'Aksi'],
        appointments.map(renderQueueRow).join(''),
    );
}

/**
 * @param {Object} appointment
 * @returns {string}
 */
function renderQueueRow(appointment) {
    const patient = appointment.patient;
    const doctor = appointment.doctor;
    const schedule = appointment.doctor_schedule;

    return `
        <tr>
            <td class="whitespace-nowrap">
                <p class="font-mono text-sm font-semibold text-slate-800">${formatTime(schedule?.start_time)}</p>
                <p class="text-xs text-slate-400">${formatDateId(schedule?.schedule_date)}</p>
            </td>
            <td class="min-w-[12rem]">
                <button type="button" data-view-patient="${Number(patient?.id)}"
                    class="text-left text-sm font-semibold text-slate-900 transition hover:text-emerald-700 hover:underline">
                    ${escapeHtml(patient?.full_name || 'Pasien')}
                </button>
                <p class="text-xs text-slate-500">NIK ${escapeHtml(patient?.nik || '—')}</p>
                <p class="mt-0.5 font-mono text-[11px] text-slate-400">${escapeHtml(appointment.booking_code)}</p>
            </td>
            <td class="min-w-[10rem]">
                <p class="text-sm font-medium text-slate-800">${escapeHtml(doctor?.full_name || 'Dokter')}</p>
                <p class="text-xs text-slate-500">${escapeHtml(doctor?.specialization || 'Poli umum')}</p>
            </td>
            <td class="max-w-[14rem]">
                <span class="text-sm text-slate-600" title="${escapeHtml(appointment.complaint || '')}">
                    ${escapeHtml(truncate(appointment.complaint, 60))}
                </span>
            </td>
            <td class="whitespace-nowrap">
                ${statusBadge(appointment.status)}
                ${appointment.medical_record
                    ? '<p class="mt-1 text-[11px] font-semibold text-emerald-600">Rekam medis tersimpan</p>'
                    : ''}
            </td>
            <td>
                <div class="flex flex-wrap justify-end gap-1.5">
                    ${renderQueueActions(appointment)}
                </div>
            </td>
        </tr>
    `;
}

/**
 * @param {Object} appointment
 * @returns {string}
 */
function renderQueueActions(appointment) {
    const id = Number(appointment.id);
    const active = ['confirmed', 'checked_in'].includes(appointment.status);
    const actions = [];

    if (appointment.status === 'confirmed') {
        actions.push(`<button type="button" data-verify-appointment="${id}" class="btn btn-primary btn-sm">Check-in</button>`);
    }

    if (active || appointment.status === 'completed') {
        actions.push(`<button type="button" data-record-appointment="${id}" class="btn btn-secondary btn-sm">${appointment.medical_record ? 'Edit rekam' : 'Rekam medis'}</button>`);
    }

    if (active) {
        actions.push(`<button type="button" data-cancel-appointment="${id}" class="btn btn-ghost btn-sm text-rose-600">Batalkan</button>`);
    }

    if (actions.length === 0) {
        return '<span class="text-xs text-slate-400">Tidak ada tindakan</span>';
    }

    return actions.join('');
}

function renderQueueStats() {
    const total = state.queue.length;
    const confirmed = state.queue.filter((item) => item.status === 'confirmed').length;
    const checkedIn = state.queue.filter((item) => item.status === 'checked_in').length;
    const completed = state.queue.filter((item) => item.status === 'completed').length;

    setText('stat-total', total);
    setText('stat-confirmed', confirmed);
    setText('stat-checked-in', checkedIn);
    setText('stat-completed', completed);
    setText('stat-scope', state.queueDate === todayIso() ? 'Hari ini' : formatDateId(state.queueDate));
    setText(
        'queue-summary',
        total === 0
            ? `Belum ada reservasi pada ${formatDateId(state.queueDate)}.`
            : `${total} reservasi • ${confirmed} menunggu check-in • ${checkedIn} sedang dilayani • ${completed} selesai`,
    );
}

/**
 * @param {Event} event
 */
function onQueueAction(event) {
    if (event.target.closest('[data-queue-retry]')) {
        loadQueue({ announce: true });

        return;
    }

    if (event.target.closest('[data-empty-book]')) {
        openBookModal();

        return;
    }

    const viewButton = event.target.closest('[data-view-patient]');

    if (viewButton) {
        openPatientDetail(Number(viewButton.dataset.viewPatient));

        return;
    }

    const verifyButton = event.target.closest('[data-verify-appointment]');

    if (verifyButton) {
        verifyAppointment(findAppointment(Number(verifyButton.dataset.verifyAppointment)));

        return;
    }

    const recordButton = event.target.closest('[data-record-appointment]');

    if (recordButton) {
        const appointment = findAppointment(Number(recordButton.dataset.recordAppointment));

        if (appointment) {
            openRecordModal(appointment);
        }

        return;
    }

    const cancelButton = event.target.closest('[data-cancel-appointment]');

    if (cancelButton) {
        cancelAppointment(findAppointment(Number(cancelButton.dataset.cancelAppointment)));
    }
}

/**
 * @param {number} id
 * @returns {Object|undefined}
 */
function findAppointment(id) {
    return state.queue.find((appointment) => Number(appointment.id) === id);
}

/**
 * @param {Object|undefined} appointment
 */
async function verifyAppointment(appointment) {
    if (!appointment) {
        return;
    }

    try {
        await api.patch(`/appointments/${appointment.id}/verify`);

        showToast(
            `Kedatangan ${appointment.patient?.full_name || 'pasien'} berhasil diverifikasi.`,
            { type: 'success', title: 'Check-in berhasil' },
        );

        await loadQueue();

        if (state.detail?.patient?.id === appointment.patient_id) {
            await loadPatientDetail(appointment.patient_id);
        }
    } catch (error) {
        const { title, message } = describeError(error);
        showToast(message, { type: 'error', title });
    }
}

/**
 * @param {Object|undefined} appointment
 */
async function cancelAppointment(appointment) {
    if (!appointment) {
        return;
    }

    const schedule = appointment.doctor_schedule;
    const confirmed = await confirmDialog({
        title: 'Batalkan reservasi?',
        message: `Reservasi ${appointment.booking_code} atas nama ${appointment.patient?.full_name || 'pasien'} pada ${formatDateId(schedule?.schedule_date)} pukul ${formatTime(schedule?.start_time)} akan dibatalkan dan slot kembali tersedia.`,
        confirmLabel: 'Ya, batalkan',
        danger: true,
    });

    if (!confirmed) {
        return;
    }

    try {
        await api.patch(`/appointments/${appointment.id}/cancel`);

        showToast('Reservasi dibatalkan dan slot jadwal kembali tersedia.', {
            type: 'success',
            title: 'Reservasi dibatalkan',
        });

        await Promise.all([loadQueue(), loadSchedules()]);

        if (state.detail?.patient?.id === appointment.patient_id) {
            await loadPatientDetail(appointment.patient_id);
        }
    } catch (error) {
        const { title, message } = describeError(error);
        showToast(message, { type: 'error', title });
    }
}

/* -------------------------------------------------------------------------
 * Doctor schedules
 * ---------------------------------------------------------------------- */

function bindSchedules() {
    el('schedule-filter-doctor').addEventListener('change', (event) => {
        state.scheduleFilters.doctorId = event.target.value;
        renderSchedules();
    });

    el('schedule-date').addEventListener('change', (event) => {
        state.scheduleFilters.date = event.target.value;
        renderSchedules();
    });

    el('schedule-status').addEventListener('change', (event) => {
        state.scheduleFilters.status = event.target.value;
        renderSchedules();
    });

    el('schedule-refresh').addEventListener('click', () => loadSchedules({ announce: true }));
    el('schedule-new').addEventListener('click', () => openScheduleModal());
    el('schedule-list').addEventListener('click', onScheduleAction);
}

async function loadDoctors() {
    try {
        const response = await api.get('/doctors');
        state.doctors = Array.isArray(response.data) ? response.data : [];

        populateDoctorSelects();
    } catch (error) {
        const { title, message } = describeError(error);
        showToast(message, { type: 'error', title });
    }
}

function populateDoctorSelects() {
    const filter = el('schedule-filter-doctor');
    const current = filter.value;
    const options = state.doctors
        .map((doctor) => `<option value="${Number(doctor.id)}">${escapeHtml(doctor.full_name)} — ${escapeHtml(doctor.specialization)}</option>`)
        .join('');

    filter.innerHTML = `<option value="">Semua dokter</option>${options}`;
    filter.value = state.doctors.some((doctor) => String(doctor.id) === current) ? current : '';

    const formSelect = el('schedule-form-doctor');
    const selected = formSelect.value;

    formSelect.innerHTML = `<option value="">Pilih dokter…</option>${options}`;
    formSelect.value = state.doctors.some((doctor) => String(doctor.id) === selected) ? selected : '';
}

async function loadSchedules({ announce = false } = {}) {
    const container = el('schedule-list');
    container.innerHTML = renderTable(
        ['Tanggal', 'Jam', 'Dokter', 'Status', 'Aksi'],
        tableLoading(5, 'Memuat jadwal…'),
    );

    try {
        const response = await api.get('/schedules', {
            query: { from: todayIso(), per_page: 100 },
        });

        state.schedules = response.data?.schedules ?? [];

        renderSchedules();

        if (announce) {
            showToast('Jadwal berhasil dimuat ulang.', { type: 'success' });
        }
    } catch (error) {
        const { title, message } = describeError(error);

        container.innerHTML = emptyState({
            iconName: 'alert',
            title,
            message,
            actionHtml: '<button type="button" data-schedule-retry class="btn btn-secondary btn-sm">Coba lagi</button>',
        });

        showToast(message, { type: 'error', title });
    }
}

function renderSchedules() {
    const container = el('schedule-list');
    const { doctorId, date, status } = state.scheduleFilters;

    const schedules = state.schedules.filter((schedule) => {
        if (doctorId && String(schedule.doctor_id) !== doctorId) {
            return false;
        }

        if (date && schedule.schedule_date !== date) {
            return false;
        }

        if (status && schedule.status !== status) {
            return false;
        }

        return true;
    });

    const available = state.schedules.filter((schedule) => schedule.status === 'available').length;
    const booked = state.schedules.filter((schedule) => schedule.status === 'booked').length;

    setText(
        'schedule-summary',
        `${state.schedules.length} jadwal mendatang • ${available} tersedia • ${booked} terisi`,
    );

    if (schedules.length === 0) {
        container.innerHTML = emptyState({
            iconName: 'calendar',
            title: state.schedules.length === 0 ? 'Belum ada jadwal mendatang' : 'Tidak ada jadwal yang cocok',
            message: state.schedules.length === 0
                ? 'Tambahkan slot praktik agar pasien dapat memesan konsultasi.'
                : 'Coba ubah filter dokter, tanggal, atau status.',
            actionHtml: '<button type="button" data-empty-schedule class="btn btn-primary btn-sm">Tambah jadwal</button>',
        });

        return;
    }

    container.innerHTML = renderTable(
        ['Tanggal', 'Jam', 'Dokter', 'Status', 'Aksi'],
        schedules.map(renderScheduleRow).join(''),
    );
}

/**
 * @param {Object} schedule
 * @returns {string}
 */
function renderScheduleRow(schedule) {
    const doctor = schedule.doctor;
    const isBooked = schedule.status === 'booked';
    const id = Number(schedule.id);

    return `
        <tr>
            <td class="whitespace-nowrap font-medium text-slate-700">${formatDateId(schedule.schedule_date)}</td>
            <td class="whitespace-nowrap">
                <span class="font-mono text-xs font-semibold text-slate-700">${formatTime(schedule.start_time)}–${formatTime(schedule.end_time)}</span>
            </td>
            <td class="min-w-[10rem]">
                <p class="text-sm font-medium text-slate-800">${escapeHtml(doctor?.full_name || 'Dokter')}</p>
                <p class="text-xs text-slate-500">${escapeHtml(doctor?.specialization || 'Poli umum')}</p>
            </td>
            <td class="whitespace-nowrap">${scheduleBadge(schedule.status)}</td>
            <td>
                <div class="flex flex-wrap justify-end gap-1.5">
                    ${isBooked
                        ? '<span class="text-xs text-slate-400">Terisi reservasi</span>'
                        : `
                            <button type="button" data-edit-schedule="${id}" class="btn btn-ghost btn-sm">Edit</button>
                            ${schedule.status === 'available'
                                ? `<button type="button" data-toggle-schedule="${id}" data-next-status="cancelled" class="btn btn-ghost btn-sm text-amber-700">Batalkan</button>`
                                : `<button type="button" data-toggle-schedule="${id}" data-next-status="available" class="btn btn-ghost btn-sm text-emerald-700">Aktifkan</button>`}
                            <button type="button" data-delete-schedule="${id}" class="btn btn-ghost btn-sm text-rose-600">Hapus</button>
                        `}
                </div>
            </td>
        </tr>
    `;
}

/**
 * @param {Event} event
 */
function onScheduleAction(event) {
    if (event.target.closest('[data-schedule-retry]')) {
        loadSchedules({ announce: true });

        return;
    }

    if (event.target.closest('[data-empty-schedule]')) {
        openScheduleModal();

        return;
    }

    const editButton = event.target.closest('[data-edit-schedule]');

    if (editButton) {
        const schedule = state.schedules.find((item) => Number(item.id) === Number(editButton.dataset.editSchedule));

        if (schedule) {
            openScheduleModal(schedule);
        }

        return;
    }

    const toggleButton = event.target.closest('[data-toggle-schedule]');

    if (toggleButton) {
        const schedule = state.schedules.find((item) => Number(item.id) === Number(toggleButton.dataset.toggleSchedule));

        if (schedule) {
            toggleScheduleStatus(schedule, toggleButton.dataset.nextStatus);
        }

        return;
    }

    const deleteButton = event.target.closest('[data-delete-schedule]');

    if (deleteButton) {
        const schedule = state.schedules.find((item) => Number(item.id) === Number(deleteButton.dataset.deleteSchedule));

        if (schedule) {
            deleteSchedule(schedule);
        }
    }
}

/**
 * @param {Object|null} schedule
 */
function openScheduleModal(schedule = null) {
    state.scheduleModalMode = schedule ? 'edit' : 'create';
    state.editingScheduleId = schedule?.id ?? null;

    el('schedule-form').reset();
    el('schedule-form-id').value = schedule?.id ?? '';
    el('schedule-modal-title').textContent = schedule ? 'Edit jadwal' : 'Tambah jadwal';
    el('schedule-modal-subtitle').textContent = schedule
        ? `Slot ${formatDateId(schedule.schedule_date)} pukul ${formatTime(schedule.start_time)}.`
        : 'Slot baru langsung tampil di katalog pasien.';

    el('schedule-form-doctor').value = schedule ? String(schedule.doctor_id) : '';
    el('schedule-form-date').value = schedule?.schedule_date ?? todayIso();
    el('schedule-form-start').value = schedule ? formatTime(schedule.start_time) : '09:00';
    el('schedule-form-end').value = schedule ? formatTime(schedule.end_time) : '09:30';
    el('schedule-form-status').value = schedule?.status === 'cancelled' ? 'cancelled' : 'available';

    hideAlert(el('schedule-form-error'));
    openModal('schedule-modal');
}

function bindScheduleForm() {
    el('schedule-form').addEventListener('submit', async (event) => {
        event.preventDefault();

        const payload = {
            doctor_id: Number(el('schedule-form-doctor').value),
            schedule_date: el('schedule-form-date').value,
            start_time: el('schedule-form-start').value,
            end_time: el('schedule-form-end').value,
            status: el('schedule-form-status').value,
        };

        const problems = validateSchedule(payload);

        if (problems.length > 0) {
            showAlert(el('schedule-form-error'), problems.join(' '), {
                type: 'error',
                title: 'Periksa isian',
            });

            return;
        }

        hideAlert(el('schedule-form-error'));

        const button = el('schedule-form-submit');
        const editingId = el('schedule-form-id').value;
        setBusy(button, true, 'Menyimpan…');

        try {
            if (editingId) {
                await api.patch(`/schedules/${editingId}`, payload);
            } else {
                await api.post('/schedules', payload);
            }

            showToast(
                editingId ? 'Perubahan jadwal berhasil disimpan.' : 'Slot jadwal baru berhasil dibuat.',
                { type: 'success', title: editingId ? 'Jadwal diperbarui' : 'Jadwal dibuat' },
            );

            closeModal('schedule-modal');
            await loadSchedules();

            if (payload.schedule_date === todayIso()) {
                await loadQueue();
            }
        } catch (error) {
            const { title, message } = describeError(error);
            showAlert(el('schedule-form-error'), message, { type: 'error', title });
        } finally {
            setBusy(button, false);
        }
    });
}

/**
 * @param {{ doctor_id: number, schedule_date: string, start_time: string, end_time: string }} values
 * @returns {string[]}
 */
function validateSchedule(values) {
    const problems = [];

    if (!Number.isFinite(values.doctor_id) || values.doctor_id <= 0) {
        problems.push('Pilih dokter terlebih dahulu.');
    }

    if (!values.schedule_date) {
        problems.push('Tanggal praktik wajib diisi.');
    } else if (values.schedule_date < todayIso()) {
        problems.push('Tanggal praktik tidak boleh di masa lalu.');
    }

    if (!values.start_time || !values.end_time) {
        problems.push('Jam mulai dan jam selesai wajib diisi.');
    } else if (values.end_time <= values.start_time) {
        problems.push('Jam selesai harus lebih besar dari jam mulai.');
    }

    return problems;
}

/**
 * @param {Object} schedule
 * @param {string} nextStatus
 */
async function toggleScheduleStatus(schedule, nextStatus) {
    const deactivating = nextStatus === 'cancelled';
    const label = `${formatDateId(schedule.schedule_date)} ${formatTime(schedule.start_time)}`;

    const confirmed = await confirmDialog({
        title: deactivating ? 'Batalkan slot jadwal?' : 'Aktifkan kembali slot?',
        message: deactivating
            ? `Slot ${label} akan ditandai batal dan tidak tampil di katalog pasien.`
            : `Slot ${label} akan tampil kembali di katalog pasien.`,
        confirmLabel: deactivating ? 'Ya, batalkan' : 'Ya, aktifkan',
        danger: deactivating,
    });

    if (!confirmed) {
        return;
    }

    try {
        await api.patch(`/schedules/${schedule.id}`, { status: nextStatus });

        showToast(
            deactivating ? 'Slot jadwal ditandai batal.' : 'Slot jadwal aktif kembali.',
            { type: 'success', title: 'Status jadwal diperbarui' },
        );

        await loadSchedules();
    } catch (error) {
        const { title, message } = describeError(error);
        showToast(message, { type: 'error', title });
        await loadSchedules();
    }
}

/**
 * @param {Object} schedule
 */
async function deleteSchedule(schedule) {
    const confirmed = await confirmDialog({
        title: 'Hapus slot jadwal?',
        message: `Slot ${formatDateId(schedule.schedule_date)} pukul ${formatTime(schedule.start_time)} akan dihapus permanen.`,
        confirmLabel: 'Ya, hapus',
        danger: true,
    });

    if (!confirmed) {
        return;
    }

    try {
        await api.delete(`/schedules/${schedule.id}`);

        showToast('Slot jadwal berhasil dihapus.', { type: 'success', title: 'Jadwal dihapus' });
        await loadSchedules();
    } catch (error) {
        const { title, message } = describeError(error);
        showToast(message, { type: 'error', title });
        await loadSchedules();
    }
}

/* -------------------------------------------------------------------------
 * Patients & insurance verification
 * ---------------------------------------------------------------------- */

function bindPatients() {
    const search = el('patient-search');
    const runSearch = debounce(() => {
        state.patientFilters.q = search.value.trim();
        loadPatients();
    }, 400);

    search.addEventListener('input', runSearch);

    el('patient-insurance').addEventListener('change', (event) => {
        state.patientFilters.verified = event.target.value;
        loadPatients();
    });

    el('patient-refresh').addEventListener('click', () => loadPatients({ announce: true }));
    el('patient-new').addEventListener('click', () => openPatientModal());
    el('patient-list').addEventListener('click', onPatientAction);
}

async function loadPatients({ announce = false } = {}) {
    const container = el('patient-list');
    container.innerHTML = renderTable(
        ['Pasien', 'Telepon', 'No. Penjamin', 'Status', 'Aksi'],
        tableLoading(5, 'Memuat data pasien…'),
    );

    const query = { per_page: 100 };

    if (state.patientFilters.q) {
        query.q = state.patientFilters.q;
    }

    if (state.patientFilters.verified !== '') {
        query.is_insurance_verified = state.patientFilters.verified;
    }

    try {
        const response = await api.get('/patients', { query });
        state.patients = response.data?.patients ?? [];

        renderPatients();

        if (announce) {
            showToast('Data pasien berhasil dimuat ulang.', { type: 'success' });
        }
    } catch (error) {
        const { title, message } = describeError(error);

        container.innerHTML = emptyState({
            iconName: 'alert',
            title,
            message,
            actionHtml: '<button type="button" data-patient-retry class="btn btn-secondary btn-sm">Coba lagi</button>',
        });

        showToast(message, { type: 'error', title });
    }
}

function renderPatients() {
    const container = el('patient-list');
    const verified = state.patients.filter((patient) => patient.is_insurance_verified).length;

    setText(
        'patient-summary',
        state.patients.length === 0
            ? 'Tidak ada pasien yang cocok dengan pencarian.'
            : `${state.patients.length} pasien ditampilkan • ${verified} penjamin terverifikasi`,
    );

    if (state.patients.length === 0) {
        container.innerHTML = emptyState({
            iconName: 'users',
            title: 'Pasien tidak ditemukan',
            message: state.patientFilters.q || state.patientFilters.verified !== ''
                ? 'Ubah kata kunci atau filter penjamin.'
                : 'Daftarkan pasien baru untuk memulai reservasi.',
            actionHtml: '<button type="button" data-empty-patient class="btn btn-primary btn-sm">Daftarkan pasien</button>',
        });

        return;
    }

    container.innerHTML = renderTable(
        ['Pasien', 'Telepon', 'No. Penjamin', 'Status', 'Aksi'],
        state.patients.map(renderPatientRow).join(''),
    );
}

/**
 * @param {Object} patient
 * @returns {string}
 */
function renderPatientRow(patient) {
    const id = Number(patient.id);
    const hasInsurance = Boolean(patient.insurance_number);
    const canVerify = hasInsurance && !patient.is_insurance_verified;

    return `
        <tr>
            <td class="min-w-[12rem]">
                <button type="button" data-view-patient="${id}"
                    class="text-left text-sm font-semibold text-slate-900 transition hover:text-emerald-700 hover:underline">
                    ${escapeHtml(patient.full_name)}
                </button>
                <p class="font-mono text-xs text-slate-500">${escapeHtml(patient.nik)}</p>
            </td>
            <td class="whitespace-nowrap text-sm text-slate-600">${escapeHtml(patient.phone || '—')}</td>
            <td class="whitespace-nowrap">
                ${hasInsurance
                    ? `<span class="font-mono text-xs text-slate-700">${escapeHtml(patient.insurance_number)}</span>`
                    : '<span class="text-xs text-slate-400">Tanpa penjamin</span>'}
            </td>
            <td class="whitespace-nowrap">${insuranceBadge(Boolean(patient.is_insurance_verified), hasInsurance)}</td>
            <td>
                <div class="flex flex-wrap justify-end gap-1.5">
                    <button type="button" data-view-patient="${id}" class="btn btn-ghost btn-sm">Detail</button>
                    <button type="button" data-edit-patient="${id}" class="btn btn-ghost btn-sm">Edit</button>
                    ${canVerify
                        ? `<button type="button" data-verify-patient="${id}" class="btn btn-secondary btn-sm text-emerald-700">Verifikasi</button>`
                        : ''}
                </div>
            </td>
        </tr>
    `;
}

/**
 * @param {Event} event
 */
function onPatientAction(event) {
    if (event.target.closest('[data-patient-retry]')) {
        loadPatients({ announce: true });

        return;
    }

    if (event.target.closest('[data-empty-patient]')) {
        openPatientModal();

        return;
    }

    const viewButton = event.target.closest('[data-view-patient]');

    if (viewButton) {
        openPatientDetail(Number(viewButton.dataset.viewPatient));

        return;
    }

    const editButton = event.target.closest('[data-edit-patient]');

    if (editButton) {
        const patient = state.patients.find((item) => Number(item.id) === Number(editButton.dataset.editPatient));

        if (patient) {
            openPatientModal(patient);
        }

        return;
    }

    const verifyButton = event.target.closest('[data-verify-patient]');

    if (verifyButton) {
        const patient = state.patients.find((item) => Number(item.id) === Number(verifyButton.dataset.verifyPatient));

        if (patient) {
            verifyPatientInsurance(patient);
        }
    }
}

/**
 * @param {Object|null} patient
 */
function openPatientModal(patient = null) {
    state.patientModalMode = patient ? 'edit' : 'create';
    state.editingPatientId = patient?.id ?? null;

    el('patient-form').reset();
    el('patient-form-id').value = patient?.id ?? '';
    el('patient-modal-title').textContent = patient ? 'Edit data pasien' : 'Daftarkan pasien';
    el('patient-modal-subtitle').textContent = patient
        ? `Perbarui identitas dan penjamin ${patient.full_name}.`
        : 'Data identitas dan penjamin pasien.';

    if (patient) {
        el('patient-form-nik').value = patient.nik ?? '';
        el('patient-form-full-name').value = patient.full_name ?? '';
        el('patient-form-birth-date').value = patient.birth_date ?? '';
        el('patient-form-gender').value = patient.gender ?? '';
        el('patient-form-phone').value = patient.phone ?? '';
        el('patient-form-address').value = patient.address ?? '';
        el('patient-form-insurance').value = patient.insurance_number ?? '';
        el('patient-form-verified').checked = Boolean(patient.is_insurance_verified);
    }

    hideAlert(el('patient-form-error'));
    openModal('patient-modal');
}

function bindPatientForm() {
    el('patient-form').addEventListener('submit', async (event) => {
        event.preventDefault();

        const payload = {
            nik: el('patient-form-nik').value.trim(),
            full_name: el('patient-form-full-name').value.trim(),
            birth_date: el('patient-form-birth-date').value,
            gender: el('patient-form-gender').value,
            phone: el('patient-form-phone').value.trim(),
            address: el('patient-form-address').value.trim() || null,
            insurance_number: el('patient-form-insurance').value.trim() || null,
            is_insurance_verified: el('patient-form-verified').checked,
        };

        const problems = validatePatient(payload);

        if (problems.length > 0) {
            showAlert(el('patient-form-error'), problems.join(' '), {
                type: 'error',
                title: 'Periksa isian',
            });

            return;
        }

        hideAlert(el('patient-form-error'));

        const button = el('patient-form-submit');
        const editingId = el('patient-form-id').value;
        setBusy(button, true, 'Menyimpan…');

        try {
            const response = editingId
                ? await api.patch(`/patients/${editingId}`, payload)
                : await api.post('/patients', payload);

            const patient = response.data;

            showToast(
                editingId ? 'Data pasien berhasil diperbarui.' : `Pasien ${payload.full_name} berhasil didaftarkan.`,
                { type: 'success', title: editingId ? 'Data diperbarui' : 'Pasien terdaftar' },
            );

            closeModal('patient-modal');
            await loadPatients();

            if (editingId && state.detail?.patient?.id === Number(editingId)) {
                await loadPatientDetail(Number(editingId));
            } else if (!editingId && patient?.id) {
                await openPatientDetail(patient.id);
            }
        } catch (error) {
            const { title, message } = describeError(error);
            showAlert(el('patient-form-error'), message, { type: 'error', title });
        } finally {
            setBusy(button, false);
        }
    });
}

/**
 * @param {Object} values
 * @returns {string[]}
 */
function validatePatient(values) {
    const problems = [];

    if (!/^\d{16}$/.test(values.nik)) {
        problems.push('NIK harus tepat 16 digit angka.');
    }

    if (!values.full_name) {
        problems.push('Nama lengkap wajib diisi.');
    }

    if (!values.birth_date) {
        problems.push('Tanggal lahir wajib diisi.');
    } else if (values.birth_date >= todayIso()) {
        problems.push('Tanggal lahir harus sebelum hari ini.');
    }

    if (!['L', 'P'].includes(values.gender)) {
        problems.push('Pilih jenis kelamin.');
    }

    if (!values.phone || values.phone.replace(/\D/g, '').length < 8) {
        problems.push('Nomor telepon minimal 8 digit.');
    }

    if (values.address && values.address.length > 1000) {
        problems.push('Alamat maksimal 1000 karakter.');
    }

    if (values.insurance_number && values.insurance_number.length > 50) {
        problems.push('Nomor penjamin maksimal 50 karakter.');
    }

    return problems;
}

/**
 * @param {Object} patient
 */
async function verifyPatientInsurance(patient) {
    const confirmed = await confirmDialog({
        title: 'Verifikasi penjamin?',
        message: `Nomor ${patient.insurance_number} atas nama ${patient.full_name} akan ditandai terverifikasi.`,
        confirmLabel: 'Ya, verifikasi',
    });

    if (!confirmed) {
        return;
    }

    try {
        await api.patch(`/patients/${patient.id}`, { is_insurance_verified: true });

        showToast('Status penjamin pasien berhasil diverifikasi.', {
            type: 'success',
            title: 'Penjamin terverifikasi',
        });

        await loadPatients();

        if (state.detail?.patient?.id === patient.id) {
            await loadPatientDetail(patient.id);
        }
    } catch (error) {
        const { title, message } = describeError(error);
        showToast(message, { type: 'error', title });
    }
}

/* -------------------------------------------------------------------------
 * Patient detail (profile + appointment & medical record history)
 * ---------------------------------------------------------------------- */

function bindPatientDetail() {
    el('patient-detail-edit').addEventListener('click', () => {
        if (!state.detail?.patient) {
            return;
        }

        const patient = state.detail.patient;
        closeModal('patient-detail-modal');
        openPatientModal(patient);
    });

    el('patient-detail-verify').addEventListener('click', () => {
        if (state.detail?.patient) {
            verifyPatientInsurance(state.detail.patient);
        }
    });

    el('patient-detail-book').addEventListener('click', () => {
        if (!state.detail?.patient) {
            return;
        }

        const patientId = state.detail.patient.id;
        closeModal('patient-detail-modal');
        openBookModal({ patientId });
    });
}

/**
 * @param {number} patientId
 */
async function openPatientDetail(patientId) {
    state.detail = null;
    el('patient-detail-title').textContent = 'Detail pasien';
    el('patient-detail-badges').innerHTML = '';
    el('patient-detail-verify').classList.add('hidden');
    el('patient-detail-body').innerHTML = `
        <div class="space-y-3">
            <div class="skeleton h-24 w-full"></div>
            <div class="skeleton h-32 w-full"></div>
        </div>
    `;

    openModal('patient-detail-modal');
    await loadPatientDetail(patientId);
}

/**
 * @param {number} patientId
 */
async function loadPatientDetail(patientId) {
    try {
        const [patientResponse, recordsResponse, appointmentsResponse] = await Promise.all([
            api.get(`/patients/${patientId}`),
            api.get(`/medical-records/patient/${patientId}`),
            api.get('/appointments', { query: { patient_id: patientId, per_page: 100 } }),
        ]);

        state.detail = {
            patient: patientResponse.data,
            records: Array.isArray(recordsResponse.data) ? recordsResponse.data : [],
            appointments: appointmentsResponse.data?.appointments ?? [],
        };

        renderPatientDetail();
    } catch (error) {
        const { title, message } = describeError(error);

        el('patient-detail-body').innerHTML = emptyState({
            iconName: 'alert',
            title,
            message,
            actionHtml: `<button type="button" data-detail-retry="${Number(patientId)}" class="btn btn-secondary btn-sm">Coba lagi</button>`,
        });

        el('patient-detail-body').querySelector('[data-detail-retry]')?.addEventListener('click', () => loadPatientDetail(patientId));
        showToast(message, { type: 'error', title });
    }
}

function renderPatientDetail() {
    const detail = state.detail;

    if (!detail?.patient) {
        return;
    }

    const { patient, records, appointments } = detail;
    const gender = patient.gender === 'L' ? 'Laki-laki' : patient.gender === 'P' ? 'Perempuan' : '—';

    el('patient-detail-title').textContent = patient.full_name;
    el('patient-detail-badges').innerHTML = `
        <span class="badge bg-slate-100 font-mono text-[11px] text-slate-600 ring-1 ring-inset ring-slate-500/20">NIK ${escapeHtml(patient.nik)}</span>
        ${insuranceBadge(Boolean(patient.is_insurance_verified), Boolean(patient.insurance_number))}
    `;

    el('patient-detail-verify').classList.toggle(
        'hidden',
        !patient.insurance_number || Boolean(patient.is_insurance_verified),
    );

    const profile = `
        <section>
            <h3 class="text-sm font-bold uppercase tracking-wide text-slate-500">Identitas</h3>
            <dl class="mt-3 grid gap-4 rounded-2xl border border-slate-200 p-4 sm:grid-cols-2">
                ${detailItem('Nama lengkap', patient.full_name)}
                ${detailItem('NIK', patient.nik, true)}
                ${detailItem('Tanggal lahir', formatDateId(patient.birth_date))}
                ${detailItem('Jenis kelamin', gender)}
                ${detailItem('Telepon', patient.phone)}
                ${detailItem('No. penjamin', patient.insurance_number || 'Tidak ada penjamin', Boolean(patient.insurance_number))}
                <div class="sm:col-span-2">
                    ${detailItem('Alamat', patient.address || 'Belum diisi')}
                </div>
            </dl>
        </section>
    `;

    const appointmentList = appointments.length === 0
        ? '<p class="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-sm text-slate-500">Belum ada riwayat reservasi.</p>'
        : `
            <ul class="mt-3 divide-y divide-slate-100 rounded-2xl border border-slate-200">
                ${appointments.slice(0, 8).map((appointment) => `
                    <li class="flex items-start justify-between gap-3 p-3.5">
                        <div class="min-w-0">
                            <p class="text-sm font-semibold text-slate-800">${escapeHtml(appointment.doctor?.full_name || 'Dokter')}</p>
                            <p class="text-xs text-slate-500">
                                ${formatDateId(appointment.doctor_schedule?.schedule_date)}
                                • ${formatTime(appointment.doctor_schedule?.start_time)}–${formatTime(appointment.doctor_schedule?.end_time)}
                                • <span class="font-mono">${escapeHtml(appointment.booking_code)}</span>
                            </p>
                        </div>
                        ${statusBadge(appointment.status)}
                    </li>
                `).join('')}
            </ul>
            ${appointments.length > 8 ? `<p class="mt-2 text-xs text-slate-500">Menampilkan 8 dari ${appointments.length} reservasi terbaru.</p>` : ''}
        `;

    const recordList = records.length === 0
        ? '<p class="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-sm text-slate-500">Belum ada rekam medis untuk pasien ini.</p>'
        : `
            <ul class="mt-3 space-y-3">
                ${records.map((record) => `
                    <li class="rounded-2xl border border-slate-200 p-4">
                        <div class="flex flex-wrap items-start justify-between gap-2">
                            <div class="min-w-0">
                                <p class="text-sm font-bold text-slate-900">${escapeHtml(record.diagnosis)}</p>
                                <p class="mt-0.5 text-xs text-slate-500">
                                    ${formatDateId(record.appointment?.doctor_schedule?.schedule_date || record.created_at)}
                                    • ${escapeHtml(record.doctor?.full_name || 'Dokter')}
                                </p>
                            </div>
                            ${record.appointment?.booking_code
                                ? `<span class="badge bg-slate-100 font-mono text-[11px] text-slate-600 ring-1 ring-inset ring-slate-500/20">${escapeHtml(record.appointment.booking_code)}</span>`
                                : ''}
                        </div>
                        <details class="mt-2">
                            <summary class="cursor-pointer text-xs font-semibold text-emerald-700 hover:text-emerald-800">Lihat detail pemeriksaan</summary>
                            <dl class="mt-2 space-y-2 text-xs leading-relaxed text-slate-600">
                                <div><dt class="font-semibold text-slate-700">Keluhan &amp; gejala</dt><dd class="whitespace-pre-line">${escapeHtml(record.symptoms)}</dd></div>
                                <div><dt class="font-semibold text-slate-700">Tindakan &amp; resep</dt><dd class="whitespace-pre-line">${escapeHtml(record.treatment)}</dd></div>
                                ${record.notes ? `<div><dt class="font-semibold text-slate-700">Catatan</dt><dd class="whitespace-pre-line">${escapeHtml(record.notes)}</dd></div>` : ''}
                            </dl>
                        </details>
                    </li>
                `).join('')}
            </ul>
        `;

    el('patient-detail-body').innerHTML = `
        <div class="space-y-6">
            ${profile}
            <section>
                <div class="flex items-center justify-between gap-2">
                    <h3 class="text-sm font-bold uppercase tracking-wide text-slate-500">Riwayat reservasi</h3>
                    <span class="text-xs text-slate-400">${appointments.length} total</span>
                </div>
                ${appointmentList}
            </section>
            <section>
                <div class="flex items-center justify-between gap-2">
                    <h3 class="text-sm font-bold uppercase tracking-wide text-slate-500">Rekam medis</h3>
                    <span class="text-xs text-slate-400">${records.length} catatan</span>
                </div>
                ${recordList}
            </section>
        </div>
    `;
}

/**
 * @param {string} label
 * @param {string} value
 * @param {boolean} [mono]
 * @returns {string}
 */
function detailItem(label, value, mono = false) {
    return `
        <div>
            <dt class="text-xs font-semibold uppercase tracking-wide text-slate-500">${escapeHtml(label)}</dt>
            <dd class="mt-1 text-sm ${mono ? 'font-mono text-xs' : ''} text-slate-800">${escapeHtml(value || '—')}</dd>
        </div>
    `;
}

/* -------------------------------------------------------------------------
 * Medical records
 * ---------------------------------------------------------------------- */

function bindRecordForm() {
    el('record-form').addEventListener('submit', async (event) => {
        event.preventDefault();

        const payload = {
            appointment_id: Number(el('record-appointment-id').value),
            symptoms: el('record-symptoms').value.trim(),
            diagnosis: el('record-diagnosis').value.trim(),
            treatment: el('record-treatment').value.trim(),
            notes: el('record-notes').value.trim() || null,
        };

        const problems = validateRecord(payload);

        if (problems.length > 0) {
            showAlert(el('record-form-error'), problems.join(' '), {
                type: 'error',
                title: 'Periksa isian',
            });

            return;
        }

        hideAlert(el('record-form-error'));

        const button = el('record-form-submit');
        setBusy(button, true, 'Menyimpan…');

        try {
            const response = await api.post('/medical-records', payload);
            const patientId = state.selectedAppointment?.patient_id;

            showToast(response.message || 'Rekam medis berhasil disimpan.', {
                type: 'success',
                title: 'Rekam medis tersimpan',
            });

            closeModal('record-modal');
            await loadQueue();

            if (state.detail?.patient?.id === patientId) {
                await loadPatientDetail(patientId);
            }
        } catch (error) {
            const { title, message } = describeError(error);
            showAlert(el('record-form-error'), message, { type: 'error', title });
        } finally {
            setBusy(button, false);
        }
    });
}

/**
 * @param {Object} appointment
 */
function openRecordModal(appointment) {
    state.selectedAppointment = appointment;

    const patient = appointment.patient;
    const doctor = appointment.doctor;
    const schedule = appointment.doctor_schedule;
    const existing = appointment.medical_record;

    el('record-appointment-id').value = appointment.id;
    el('record-modal-title').textContent = existing ? 'Perbarui rekam medis' : 'Catat rekam medis';
    el('record-patient').textContent = `${patient?.full_name || 'Pasien'} • ${patient?.nik || '—'}`;
    el('record-status').innerHTML = statusBadge(appointment.status);
    el('record-doctor').textContent = `${doctor?.full_name || 'Dokter'} • ${doctor?.specialization || 'Poli umum'}`;
    el('record-schedule').textContent = `${formatDateId(schedule?.schedule_date)} • ${formatTime(schedule?.start_time)}–${formatTime(schedule?.end_time)} • ${appointment.booking_code}`;

    el('record-symptoms').value = existing?.symptoms ?? '';
    el('record-diagnosis').value = existing?.diagnosis ?? '';
    el('record-treatment').value = existing?.treatment ?? '';
    el('record-notes').value = existing?.notes ?? '';

    RECORD_FIELDS.forEach((field) => refreshCounter(`record-${field}`, `record-${field}-count`));

    hideAlert(el('record-form-error'));
    openModal('record-modal');
}

/**
 * @param {{ symptoms: string, diagnosis: string, treatment: string, notes: string|null }} values
 * @returns {string[]}
 */
function validateRecord(values) {
    const problems = [];

    if (!values.symptoms) {
        problems.push('Keluhan & gejala wajib diisi.');
    }

    if (!values.diagnosis) {
        problems.push('Diagnosis wajib diisi.');
    }

    if (!values.treatment) {
        problems.push('Tindakan & resep wajib diisi.');
    }

    for (const [key, label] of Object.entries({
        symptoms: 'Keluhan',
        diagnosis: 'Diagnosis',
        treatment: 'Tindakan',
        notes: 'Catatan',
    })) {
        if ((values[key] || '').length > 5000) {
            problems.push(`${label} maksimal 5000 karakter.`);
        }
    }

    return problems;
}

/* -------------------------------------------------------------------------
 * Booking on behalf of a patient
 * ---------------------------------------------------------------------- */

function bindBookForm() {
    el('book-schedule').addEventListener('change', () => {
        const schedule = state.bookingSchedules.find((item) => Number(item.id) === Number(el('book-schedule').value));
        const hint = el('book-slot-hint');

        if (!schedule) {
            hint.classList.add('hidden');

            return;
        }

        hint.textContent = `Slot terpilih: ${schedule.doctor?.full_name || 'Dokter'} • ${formatDateId(schedule.schedule_date)} • ${formatTime(schedule.start_time)}–${formatTime(schedule.end_time)}`;
        hint.classList.remove('hidden');
    });

    el('book-form').addEventListener('submit', async (event) => {
        event.preventDefault();

        const patientId = Number(el('book-patient').value);
        const scheduleId = Number(el('book-schedule').value);
        const complaint = el('book-complaint').value.trim();

        const problems = [];

        if (!patientId) {
            problems.push('Pilih pasien terlebih dahulu.');
        }

        if (!scheduleId) {
            problems.push('Pilih slot jadwal yang tersedia.');
        }

        if (complaint.length > 2000) {
            problems.push('Keluhan maksimal 2000 karakter.');
        }

        if (problems.length > 0) {
            showAlert(el('book-form-error'), problems.join(' '), {
                type: 'error',
                title: 'Periksa isian',
            });

            return;
        }

        hideAlert(el('book-form-error'));

        const button = el('book-form-submit');
        setBusy(button, true, 'Mengunci slot…');

        try {
            const response = await api.post('/appointments', {
                patient_id: patientId,
                doctor_schedule_id: scheduleId,
                complaint: complaint || null,
            });

            showToast(`Kode booking ${response.data.booking_code}.`, {
                type: 'success',
                title: 'Reservasi berhasil dibuat',
            });

            closeModal('book-modal');
            await Promise.all([loadQueue(), loadSchedules()]);

            if (state.detail?.patient?.id === patientId) {
                await loadPatientDetail(patientId);
            }
        } catch (error) {
            const { title, message } = describeError(error);

            showAlert(el('book-form-error'), message, { type: 'error', title });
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
 * @param {{ slotId?: number|null, patientId?: number|null }} [options]
 */
async function openBookModal({ slotId = null, patientId = null } = {}) {
    el('book-form').reset();
    el('book-complaint-count').textContent = '0';
    hideAlert(el('book-form-error'));
    el('book-slot-hint').classList.add('hidden');
    el('book-patient').innerHTML = '<option value="">Memuat pasien…</option>';
    el('book-schedule').innerHTML = '<option value="">Memuat slot…</option>';

    openModal('book-modal');

    try {
        const [patientsResponse, schedulesResponse] = await Promise.all([
            api.get('/patients', { query: { per_page: 100 } }),
            api.get('/schedules', { query: { status: 'available', from: todayIso(), per_page: 100 } }),
        ]);

        state.bookingPatients = patientsResponse.data?.patients ?? [];
        state.bookingSchedules = (schedulesResponse.data?.schedules ?? []).filter(isFutureSlot);

        populateBookPatients(patientId);
        populateBookSchedules(slotId);
    } catch (error) {
        const { title, message } = describeError(error);

        el('book-patient').innerHTML = '<option value="">Gagal memuat pasien</option>';
        el('book-schedule').innerHTML = '<option value="">Gagal memuat slot</option>';
        showAlert(el('book-form-error'), message, { type: 'error', title });
    }
}

/**
 * @param {number|null} selectedId
 */
function populateBookPatients(selectedId = null) {
    const select = el('book-patient');

    if (state.bookingPatients.length === 0) {
        select.innerHTML = '<option value="">Belum ada pasien terdaftar</option>';

        return;
    }

    select.innerHTML = '<option value="">Pilih pasien…</option>'
        + state.bookingPatients
            .map((patient) => `<option value="${Number(patient.id)}">${escapeHtml(patient.full_name)} — ${escapeHtml(patient.nik)}</option>`)
            .join('');

    if (selectedId && state.bookingPatients.some((patient) => Number(patient.id) === Number(selectedId))) {
        select.value = String(selectedId);
    }
}

/**
 * @param {number|null} selectedId
 */
function populateBookSchedules(selectedId = null) {
    const select = el('book-schedule');

    if (state.bookingSchedules.length === 0) {
        select.innerHTML = '<option value="">Tidak ada slot tersedia</option>';

        return;
    }

    const groups = new Map();

    for (const schedule of state.bookingSchedules) {
        const key = Number(schedule.doctor_id);

        if (!groups.has(key)) {
            groups.set(key, { doctor: schedule.doctor, slots: [] });
        }

        groups.get(key).slots.push(schedule);
    }

    let html = '<option value="">Pilih slot…</option>';

    for (const { doctor, slots } of groups.values()) {
        html += `<optgroup label="${escapeHtml(doctor?.full_name || 'Dokter')} — ${escapeHtml(doctor?.specialization || 'Poli umum')}">`;
        html += slots
            .map((schedule) => `<option value="${Number(schedule.id)}">${escapeHtml(formatDateId(schedule.schedule_date))} • ${formatTime(schedule.start_time)}–${formatTime(schedule.end_time)}</option>`)
            .join('');
        html += '</optgroup>';
    }

    select.innerHTML = html;

    if (selectedId) {
        const match = state.bookingSchedules.find((schedule) => Number(schedule.id) === Number(selectedId));

        if (match) {
            select.value = String(match.id);
            select.dispatchEvent(new Event('change'));
        } else {
            showToast('Slot yang dipilih sudah tidak tersedia. Silakan pilih slot lain.', {
                type: 'warning',
                title: 'Slot tidak tersedia',
            });
        }
    }
}

/* -------------------------------------------------------------------------
 * Deep link from the public catalogue (?slot=<id>)
 * ---------------------------------------------------------------------- */

async function handleIncomingSlot() {
    const params = new URLSearchParams(window.location.search);
    const slotId = Number(params.get('slot'));

    if (!Number.isFinite(slotId) || slotId <= 0) {
        return;
    }

    await openBookModal({ slotId });

    const url = new URL(window.location.href);
    url.searchParams.delete('slot');
    window.history.replaceState({}, '', url.toString());
}

init();
