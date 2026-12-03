export const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';
export const TODAY = new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD
export const TYPE_LABELS = { vaccine: 'Vaccine', vet_visit: 'Vet visit', medication: 'Medication', weight: 'Weight', note: 'Note' };

// Guest profile: a random ID this browser keeps, sent with every request. It keeps one browser's
// pets apart from another's; it is not a login. Without storage it lasts for this page only.
const PROFILE_KEY = 'molys:profile:v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function newProfileId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export const PROFILE_ID = (() => {
  try {
    const saved = localStorage.getItem(PROFILE_KEY);
    if (saved && UUID.test(saved)) return saved;
    const id = newProfileId(); localStorage.setItem(PROFILE_KEY, id); return id;
  } catch { return newProfileId(); }
})();
export const withProfile = (path) => `${path}${path.includes('?') ? '&' : '?'}profileId=${PROFILE_ID}`;

// The short tour runs once per profile.
const TOUR_KEY = `molys:tour:${PROFILE_ID}`;
export function tourCompleted() { try { return localStorage.getItem(TOUR_KEY) === 'done'; } catch { return true; } }
export function completeTour() { try { localStorage.setItem(TOUR_KEY, 'done'); } catch { /* storage unavailable */ } }

async function send(path, options) {
  return fetch(`${API_BASE}/api${withProfile(path)}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
  });
}

// Reads get one retry because a sleeping cloud can fail its first request. Writes are never repeated.
async function sendWithRetry(path, options) {
  if (options.method && options.method !== 'GET') return send(path, options);
  const first = await send(path, options).catch(() => null);
  if (first && first.status < 500) return first;
  await new Promise((resolve) => setTimeout(resolve, 1200));
  return send(path, options);
}

export async function api(path, options = {}) {
  const response = await sendWithRetry(path, options).catch(() => { throw new Error("Can't connect. Check your internet and try again."); });
  const contentType = response.headers.get('content-type') ?? '';
  const body = contentType.includes('application/json') ? await response.json() : null;
  if (!response.ok) throw new Error(body?.error ?? `Request failed (${response.status})`);
  if (body === null) throw new Error('The server sent an unexpected response.');
  return body;
}

const day = (value) => new Date(`${value.slice(0, 10)}T00:00:00Z`);

export function formatDate(value, options = { month: 'short', day: 'numeric', year: 'numeric' }) {
  return value ? new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(day(value)) : '—';
}

export function daysUntil(value) { return Math.round((day(value) - day(TODAY)) / 86400000); }

export function dueLabel(days) {
  if (days === 0) return 'Due today';
  const count = Math.abs(days);
  const unit = count === 1 ? 'day' : 'days';
  return days < 0 ? `${count} ${unit} overdue` : `Due in ${count} ${unit}`;
}

// Shared by every due date in the app: red when overdue, amber within 30 days, green after that.
export function careState(days) { return days < 0 ? 'overdue' : days <= 30 ? 'soon' : 'ok'; }

export const STATE_SHORT = { overdue: 'Overdue', soon: 'Due soon', ok: 'Up to date', none: 'No date' };
export function stateOf(record) { return record?.nextDueDate ? careState(daysUntil(record.nextDueDate)) : 'none'; }

// "+0.25 kg since Oct 27", compared with the pet's previous weigh-in. `records` arrive newest first.
export function weightChange(record, records) {
  const weights = records.filter((item) => item.weightKg);
  const previous = record.weightKg && weights[weights.findIndex((item) => item.id === record.id) + 1];
  if (!previous) return null;
  const change = Math.round((record.weightKg - previous.weightKg) * 100) / 100;
  return `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)} kg since ${formatDate(previous.occurredOn, { month: 'short', day: 'numeric' })}`;
}

export function petAge(birthDate) {
  if (!birthDate) return null;
  const [y, m, d] = birthDate.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = TODAY.split('-').map(Number);
  const months = (ty - y) * 12 + tm - m - (td < d ? 1 : 0);
  if (months < 1) return 'Newborn';
  const [count, unit] = months < 24 ? [months, 'month'] : [Math.floor(months / 12), 'year'];
  return `${count} ${unit}${count === 1 ? '' : 's'} old`;
}

export function plural(count, word) { return `${count} ${word}${count === 1 ? '' : 's'}`; }

export function formatSize(bytes) {
  if (!bytes) return '';
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function fileDetails(file) {
  const type = { 'application/pdf': 'PDF', 'image/jpeg': 'JPG', 'image/png': 'PNG' }[file.contentType] ?? 'File';
  return [type, formatSize(file.sizeBytes)].filter(Boolean).join(' · ');
}

// Records arrive newest first. A newer vaccine with the same title replaces the older due date.
export function currentVaccines(records) {
  const latest = new Map();
  for (const record of records) {
    const key = record.title.trim().toLowerCase();
    if (record.recordType === 'vaccine' && !latest.has(key)) latest.set(key, record);
  }
  return [...latest.values()];
}

export function nextCare(records) {
  return currentVaccines(records).filter((record) => record.nextDueDate)
    .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))[0] ?? null;
}

// /alerts also returns doses that were already renewed, so check them against each pet's records.
export async function fetchAlerts() {
  const alerts = await api('/alerts');
  const petIds = [...new Set(alerts.map((alert) => alert.petId))];
  try {
    const lists = await Promise.all(petIds.map((id) => api(`/pets/${id}/records`)));
    const current = new Set(lists.flatMap(currentVaccines).map((record) => record.id));
    return alerts.filter((alert) => current.has(alert.id));
  } catch { return alerts; } // better an extra reminder than a missing one
}
