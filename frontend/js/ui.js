/**
 * Shared DOM/UI helpers for the Smart Clinic client app.
 *
 * All user supplied text must pass through `escapeHtml` before it is inserted
 * with innerHTML (RULES.md §3.3 — XSS protection).
 */

const ICONS = {
    activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4M12 17h.01"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6M9 16h4"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    loader: '<path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>',
    lock: '<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    shield: '<path d="M12 22s8-3.5 8-10V5l-8-3-8 3v7c0 6.5 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
    stethoscope: '<path d="M4 3v6a4 4 0 0 0 8 0V3"/><path d="M4 3H2M12 3h-2"/><path d="M8 13v2a5 5 0 0 0 10 0v-2"/><circle cx="18" cy="9" r="2"/>',
    trash: '<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M16 4a4 4 0 0 1 0 8M18 21a7 7 0 0 0-2-5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
};

/**
 * @param {keyof typeof ICONS|string} name
 * @param {string} [className]
 * @returns {string} Inline SVG markup.
 */
export function icon(name, className = 'h-5 w-5') {
    const body = ICONS[name] || ICONS.info;

    return `<svg xmlns="http://www.w3.org/2000/svg" class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/**
 * Escape text for safe interpolation into innerHTML.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/**
 * Parse a `YYYY-MM-DD` string as a local date (avoids UTC timezone shifts).
 *
 * @param {string|null|undefined} value
 * @returns {Date|null}
 */
export function parseDateOnly(value) {
    if (!value) {
        return null;
    }

    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));

    if (match) {
        return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }

    const parsed = new Date(String(value));

    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * @param {string|null|undefined} value
 * @param {{ withWeekday?: boolean }} [options]
 * @returns {string}
 */
export function formatDateId(value, { withWeekday = false } = {}) {
    const date = parseDateOnly(value);

    if (!date) {
        return '—';
    }

    return new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        ...(withWeekday ? { weekday: 'long' } : {}),
    }).format(date);
}

/**
 * @param {string|null|undefined} value `HH:MM` or `HH:MM:SS`
 * @returns {string}
 */
export function formatTime(value) {
    if (!value) {
        return '—';
    }

    return String(value).slice(0, 5);
}

/**
 * @param {string|null|undefined} isoString
 * @returns {string}
 */
export function formatDateTime(isoString) {
    if (!isoString) {
        return '—';
    }

    const date = new Date(isoString);

    if (Number.isNaN(date.getTime())) {
        return '—';
    }

    return new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }).format(date);
}

/** @returns {string} Today as a local `YYYY-MM-DD` string. */
export function todayIso() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');

    return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * @param {{ schedule_date: string, start_time: string }} schedule
 * @returns {boolean} True when the slot start is still in the future.
 */
export function isFutureSlot(schedule) {
    const date = parseDateOnly(schedule?.schedule_date);

    if (!date) {
        return false;
    }

    const [hours, minutes] = String(schedule.start_time || '00:00').split(':').map(Number);
    date.setHours(Number.isFinite(hours) ? hours : 0, Number.isFinite(minutes) ? minutes : 0, 0, 0);

    return date.getTime() > Date.now();
}

/**
 * @param {string|null|undefined} name
 * @returns {string}
 */
export function initials(name) {
    const parts = String(name || '')
        .trim()
        .split(/\s+/)
        .filter((part) => part && !part.endsWith('.'));

    const letters = parts.slice(0, 2).map((part) => part[0]).join('');

    return (letters || String(name || '?').slice(0, 1)).toUpperCase();
}

const APPOINTMENT_STATUS = {
    confirmed: {
        label: 'Terkonfirmasi',
        className: 'bg-sky-50 text-sky-700 ring-sky-600/20',
        dot: 'bg-sky-500',
    },
    checked_in: {
        label: 'Check-in',
        className: 'bg-amber-50 text-amber-700 ring-amber-600/20',
        dot: 'bg-amber-500',
    },
    completed: {
        label: 'Selesai',
        className: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
        dot: 'bg-emerald-500',
    },
    cancelled: {
        label: 'Dibatalkan',
        className: 'bg-slate-100 text-slate-600 ring-slate-500/20',
        dot: 'bg-slate-400',
    },
};

/**
 * @param {string} status
 * @returns {string}
 */
export function statusBadge(status) {
    const meta = APPOINTMENT_STATUS[status] || {
        label: status || 'Tidak diketahui',
        className: 'bg-slate-100 text-slate-600 ring-slate-500/20',
        dot: 'bg-slate-400',
    };

    return `<span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${meta.className}"><span class="h-1.5 w-1.5 rounded-full ${meta.dot}"></span>${escapeHtml(meta.label)}</span>`;
}

const SCHEDULE_STATUS = {
    available: {
        label: 'Tersedia',
        className: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
        dot: 'bg-emerald-500',
    },
    booked: {
        label: 'Terisi',
        className: 'bg-rose-50 text-rose-700 ring-rose-600/20',
        dot: 'bg-rose-500',
    },
    cancelled: {
        label: 'Dibatalkan',
        className: 'bg-slate-100 text-slate-600 ring-slate-500/20',
        dot: 'bg-slate-400',
    },
};

/**
 * @param {string} status
 * @returns {string}
 */
export function scheduleBadge(status) {
    const meta = SCHEDULE_STATUS[status] || {
        label: status || 'Tidak diketahui',
        className: 'bg-slate-100 text-slate-600 ring-slate-500/20',
        dot: 'bg-slate-400',
    };

    return `<span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${meta.className}"><span class="h-1.5 w-1.5 rounded-full ${meta.dot}"></span>${escapeHtml(meta.label)}</span>`;
}

/**
 * @param {boolean} verified
 * @param {boolean} [hasNumber]
 * @returns {string}
 */
export function insuranceBadge(verified, hasNumber = true) {
    if (!hasNumber) {
        return '<span class="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600 ring-1 ring-inset ring-slate-500/20"><span class="h-1.5 w-1.5 rounded-full bg-slate-400"></span>Tanpa penjamin</span>';
    }

    if (verified) {
        return '<span class="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20"><span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>Terverifikasi</span>';
    }

    return '<span class="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20"><span class="h-1.5 w-1.5 rounded-full bg-amber-500"></span>Belum diverifikasi</span>';
}

const TOAST_STYLES = {
    success: { box: 'border-emerald-200 bg-white', icon: 'check', iconClass: 'bg-emerald-100 text-emerald-700', title: 'Berhasil' },
    error: { box: 'border-rose-200 bg-white', icon: 'alert', iconClass: 'bg-rose-100 text-rose-700', title: 'Gagal' },
    warning: { box: 'border-amber-200 bg-white', icon: 'alert', iconClass: 'bg-amber-100 text-amber-700', title: 'Perhatian' },
    info: { box: 'border-sky-200 bg-white', icon: 'info', iconClass: 'bg-sky-100 text-sky-700', title: 'Informasi' },
};

/**
 * Show a dismissible toast in the bottom-right corner.
 *
 * @param {string} message
 * @param {{ type?: 'success'|'error'|'warning'|'info', title?: string, duration?: number }} [options]
 */
export function showToast(message, { type = 'info', title = '', duration = 5200 } = {}) {
    let root = document.getElementById('toast-root');

    if (!root) {
        root = document.createElement('div');
        root.id = 'toast-root';
        root.className = 'pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-2 p-4 sm:items-end';
        document.body.appendChild(root);
    }

    const style = TOAST_STYLES[type] || TOAST_STYLES.info;
    const toast = document.createElement('div');
    toast.className = `pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border ${style.box} p-4 shadow-lg ring-1 ring-slate-900/5 transition duration-200 ease-out`;
    toast.setAttribute('role', 'status');
    toast.innerHTML = `
        <span class="grid h-8 w-8 shrink-0 place-items-center rounded-lg ${style.iconClass}">${icon(style.icon, 'h-4 w-4')}</span>
        <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold text-slate-900">${escapeHtml(title || style.title)}</p>
            <p class="mt-0.5 break-words text-sm text-slate-600">${escapeHtml(message)}</p>
        </div>
        <button type="button" data-toast-close class="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600" aria-label="Tutup notifikasi">${icon('x', 'h-4 w-4')}</button>
    `;

    root.appendChild(toast);

    window.requestAnimationFrame(() => {
        toast.classList.add('opacity-100');
    });

    const remove = () => {
        toast.classList.add('opacity-0');
        window.setTimeout(() => toast.remove(), 200);
    };

    const timer = window.setTimeout(remove, duration);

    toast.querySelector('[data-toast-close]')?.addEventListener('click', () => {
        window.clearTimeout(timer);
        remove();
    });
}

const ALERT_STYLES = {
    error: 'border-rose-200 bg-rose-50 text-rose-700',
    warning: 'border-amber-200 bg-amber-50 text-amber-800',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    info: 'border-sky-200 bg-sky-50 text-sky-800',
};

/**
 * Render an inline alert inside a form/modal.
 *
 * @param {HTMLElement|null} element
 * @param {string} message
 * @param {{ type?: 'error'|'warning'|'success'|'info', title?: string }} [options]
 */
export function showAlert(element, message, { type = 'error', title = '' } = {}) {
    if (!element) {
        return;
    }

    const style = ALERT_STYLES[type] || ALERT_STYLES.error;
    const iconName = type === 'success' ? 'check' : type === 'info' ? 'info' : 'alert';

    element.className = `flex items-start gap-2.5 rounded-xl border p-3 text-sm ${style}`;
    element.innerHTML = `
        ${icon(iconName, 'mt-0.5 h-4 w-4 shrink-0')}
        <div class="min-w-0">
            ${title ? `<p class="font-semibold">${escapeHtml(title)}</p>` : ''}
            <p class="leading-relaxed">${escapeHtml(message)}</p>
        </div>
    `;
    element.classList.remove('hidden');
}

/**
 * @param {HTMLElement|null} element
 */
export function hideAlert(element) {
    element?.classList.add('hidden');
}

/**
 * Open a modal declared in HTML with `data-modal` and `hidden` classes.
 *
 * @param {string|HTMLElement} target
 */
export function openModal(target) {
    const modal = typeof target === 'string' ? document.getElementById(target) : target;

    if (!modal) {
        return;
    }

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.body.classList.add('overflow-hidden');

    window.setTimeout(() => {
        const focusable = modal.querySelector(
            'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
        );
        focusable?.focus({ preventScroll: true });
    }, 30);
}

/**
 * @param {string|HTMLElement} target
 */
export function closeModal(target) {
    const modal = typeof target === 'string' ? document.getElementById(target) : target;

    if (!modal) {
        return;
    }

    modal.classList.add('hidden');
    modal.classList.remove('flex');

    if (!document.querySelector('[data-modal]:not(.hidden)')) {
        document.body.classList.remove('overflow-hidden');
    }
}

/**
 * Wire backdrop clicks, `[data-close-modal]` buttons and the Escape key.
 * Call once per page after the DOM is ready.
 */
export function initModals() {
    document.querySelectorAll('[data-modal]').forEach((modal) => {
        modal.addEventListener('click', (event) => {
            if (event.target === modal || event.target.closest('[data-close-modal]')) {
                closeModal(modal);
            }
        });
    });

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') {
            return;
        }

        const openModals = Array.from(document.querySelectorAll('[data-modal]:not(.hidden)'));
        const topmost = openModals[openModals.length - 1];

        if (topmost) {
            closeModal(topmost);
        }
    });
}

/**
 * Promise-based confirmation dialog (replaces window.confirm).
 *
 * @param {{ title?: string, message?: string, confirmLabel?: string, cancelLabel?: string, danger?: boolean }} [options]
 * @returns {Promise<boolean>}
 */
export function confirmDialog({
    title = 'Konfirmasi tindakan',
    message = 'Apakah Anda yakin ingin melanjutkan?',
    confirmLabel = 'Ya, lanjutkan',
    cancelLabel = 'Batal',
    danger = false,
} = {}) {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/60 p-4';
        overlay.innerHTML = `
            <div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
                <div class="flex items-start gap-3">
                    <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl ${danger ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}">${icon(danger ? 'alert' : 'info', 'h-5 w-5')}</span>
                    <div class="min-w-0">
                        <h2 id="confirm-title" class="text-base font-bold text-slate-900">${escapeHtml(title)}</h2>
                        <p class="mt-1 text-sm leading-relaxed text-slate-600">${escapeHtml(message)}</p>
                    </div>
                </div>
                <div class="mt-6 flex justify-end gap-2">
                    <button type="button" data-confirm-cancel class="btn btn-secondary">${escapeHtml(cancelLabel)}</button>
                    <button type="button" data-confirm-ok class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${escapeHtml(confirmLabel)}</button>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);

        const finish = (value) => {
            overlay.remove();
            document.removeEventListener('keydown', onKey);
            resolve(value);
        };

        const onKey = (event) => {
            if (event.key === 'Escape') {
                finish(false);
            }
        };

        overlay.querySelector('[data-confirm-ok]').addEventListener('click', () => finish(true));
        overlay.querySelector('[data-confirm-cancel]').addEventListener('click', () => finish(false));
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) {
                finish(false);
            }
        });
        document.addEventListener('keydown', onKey);
        overlay.querySelector('[data-confirm-ok]').focus();
    });
}

const busyState = new WeakMap();

/**
 * Toggle a button into a loading state while preserving its original markup.
 *
 * @param {HTMLButtonElement|null} button
 * @param {boolean} busy
 * @param {string} [label]
 */
export function setBusy(button, busy, label = 'Memproses...') {
    if (!button) {
        return;
    }

    if (busy) {
        if (!busyState.has(button)) {
            busyState.set(button, button.innerHTML);
        }

        button.disabled = true;
        button.classList.add('opacity-70', 'cursor-not-allowed');
        button.innerHTML = `<span class="inline-flex items-center gap-2">${icon('loader', 'h-4 w-4 animate-spin')}<span>${escapeHtml(label)}</span></span>`;

        return;
    }

    button.disabled = false;
    button.classList.remove('opacity-70', 'cursor-not-allowed');

    const original = busyState.get(button);

    if (original) {
        button.innerHTML = original;
        busyState.delete(button);
    }
}

/**
 * @param {{ iconName?: string, title?: string, message?: string, actionHtml?: string }} [options]
 * @returns {string}
 */
export function emptyState({ iconName = 'info', title = 'Belum ada data', message = '', actionHtml = '' } = {}) {
    return `
        <div class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 px-6 py-10 text-center">
            <div class="grid h-12 w-12 place-items-center rounded-full bg-white text-slate-400 shadow-sm ring-1 ring-slate-200">${icon(iconName, 'h-5 w-5')}</div>
            <p class="mt-3 text-sm font-semibold text-slate-700">${escapeHtml(title)}</p>
            ${message ? `<p class="mt-1 max-w-sm text-sm text-slate-500">${escapeHtml(message)}</p>` : ''}
            ${actionHtml ? `<div class="mt-4">${actionHtml}</div>` : ''}
        </div>
    `;
}

/**
 * Skeleton placeholder cards used while data loads.
 *
 * @param {number} [count]
 * @returns {string}
 */
export function renderSkeletonCards(count = 3) {
    const card = `
        <div class="rounded-2xl border border-slate-200 bg-white p-5">
            <div class="flex items-center gap-3">
                <div class="skeleton h-11 w-11"></div>
                <div class="flex-1 space-y-2">
                    <div class="skeleton h-3.5 w-2/3"></div>
                    <div class="skeleton h-3 w-1/3"></div>
                </div>
            </div>
            <div class="mt-5 flex gap-2">
                <div class="skeleton h-8 w-24"></div>
                <div class="skeleton h-8 w-24"></div>
            </div>
        </div>
    `;

    return `<div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">${card.repeat(count)}</div>`;
}

/**
 * Loading row for a data table.
 *
 * @param {number} colspan
 * @param {string} [message]
 * @returns {string}
 */
export function tableLoading(colspan, message = 'Memuat data...') {
    return `<tr><td colspan="${colspan}" class="px-4 py-10 text-center text-sm text-slate-500"><span class="inline-flex items-center gap-2">${icon('loader', 'h-4 w-4 animate-spin')}${escapeHtml(message)}</span></td></tr>`;
}

/**
 * Wire `[data-password-toggle="input-id"]` buttons.
 *
 * @param {Document|HTMLElement} [root]
 */
export function initPasswordToggles(root = document) {
    root.querySelectorAll('[data-password-toggle]').forEach((button) => {
        button.addEventListener('click', () => {
            const input = document.getElementById(button.dataset.passwordToggle);

            if (!input) {
                return;
            }

            const showing = input.type === 'text';
            input.type = showing ? 'password' : 'text';
            button.textContent = showing ? 'Lihat' : 'Sembunyikan';
            button.setAttribute('aria-pressed', String(!showing));
        });
    });
}

/**
 * @template {(...args: any[]) => void} T
 * @param {T} callback
 * @param {number} [wait]
 * @returns {(...args: Parameters<T>) => void}
 */
export function debounce(callback, wait = 350) {
    let timer;

    return (...args) => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => callback(...args), wait);
    };
}

/**
 * @param {string} id
 * @param {string|number} value
 */
export function setText(id, value) {
    const element = document.getElementById(id);

    if (element) {
        element.textContent = String(value);
    }
}
