// In-browser stand-in for the Apps Script API (demo mode).
// Same methods and response shapes as createApi(); data is generated
// deterministically from the date so the page looks the same on every visit.
//
// Demo helpers:
//   - email "taken@example.com" always gets code "taken" (to try the refresh flow)
//   - a filled honeypot (`website`) gets code "spam"
//   - more than 3 requests from one email in a session gets code "limit"

import {
  DEFAULT_TZ,
  addDays,
  isDateKey,
  isValidTimeZone,
  todayKey,
  toIsoWithOffset,
  weekdayOf,
  zonedTimeToInstant,
} from './dates.js';
import { validateRequest } from './validation.js';

const DEFAULTS = Object.freeze({
  tz: DEFAULT_TZ,
  mode: 'day',
  defaultLang: 'en',
  horizonDays: 60,
  minLeadDays: 1,
  openWeekdays: [1, 2, 3, 4, 5], // Monday-Friday
  openHour: 10,
  closeHour: 17,
  slotMinutes: 60,
  fields: [
    { key: 'phone', required: false },
    { key: 'affiliation', required: false },
    { key: 'memo', required: false },
  ],
  dailyLimit: 3,
  delayMs: 0,
});

const MAX_RANGE_DAYS = 100;

// FNV-1a hash -> [0, 1)
function rand(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 4294967296;
}

function sampleStatus(seed) {
  const r = rand(seed);
  if (r < 0.06) return 'blocked';
  if (r < 0.2) return 'booked';
  if (r < 0.3) return 'pending';
  return 'free';
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} [options] overrides of DEFAULTS plus `now` (() => Date)
 */
export function createMockApi(options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const tz = isValidTimeZone(opts.tz) ? opts.tz : DEFAULT_TZ;
  const mode = opts.mode === 'time' ? 'time' : 'day';
  const now = typeof opts.now === 'function' ? opts.now : () => new Date();
  const requested = new Map(); // start ISO -> request id
  const perEmail = new Map(); // email -> count
  let seq = 0;

  const wait = async () => {
    if (opts.delayMs > 0) await sleep(opts.delayMs);
  };

  function openRange() {
    const today = todayKey(tz, now());
    return {
      firstOpen: addDays(today, opts.minLeadDays),
      last: addDays(today, opts.horizonDays),
    };
  }

  function slotsForDate(key, win) {
    const open = opts.openWeekdays.includes(weekdayOf(key)) && key >= win.firstOpen && key <= win.last;
    const dayBlocked = rand(`${key}#day`) < 0.05;
    if (mode === 'day') {
      const start = toIsoWithOffset(zonedTimeToInstant(key, 0, 0, tz), tz);
      const end = toIsoWithOffset(zonedTimeToInstant(addDays(key, 1), 0, 0, tz), tz);
      let status = 'closed';
      if (open) status = dayBlocked ? 'blocked' : sampleStatus(key);
      if (status === 'free' && requested.has(start)) status = 'pending';
      return [{ start, end, allDay: true, status }];
    }
    const out = [];
    for (let m = opts.openHour * 60; m + opts.slotMinutes <= opts.closeHour * 60; m += opts.slotMinutes) {
      const s = zonedTimeToInstant(key, Math.floor(m / 60), m % 60, tz);
      const e = new Date(s.getTime() + opts.slotMinutes * 60000);
      const start = toIsoWithOffset(s, tz);
      let status = 'closed';
      if (open) status = dayBlocked ? 'blocked' : sampleStatus(`${key}#${m}`);
      if (status === 'free' && requested.has(start)) status = 'pending';
      out.push({ start, end: toIsoWithOffset(e, tz), allDay: false, status });
    }
    return out;
  }

  async function getConfig() {
    await wait();
    return {
      ok: true,
      tz,
      mode,
      defaultLang: opts.defaultLang,
      fields: opts.fields.map((f) => ({ ...f })),
      horizonDays: opts.horizonDays,
      minLeadDays: opts.minLeadDays,
    };
  }

  async function getAvailability(from, to) {
    await wait();
    if (!isDateKey(from) || !isDateKey(to) || from > to || addDays(from, MAX_RANGE_DAYS) < to) {
      return { ok: false, code: 'invalid', message: 'Bad from/to.' };
    }
    const win = openRange();
    const slots = [];
    for (let key = from; key <= to; key = addDays(key, 1)) slots.push(...slotsForDate(key, win));
    return { ok: true, tz, mode, slots };
  }

  async function submitRequest(body) {
    await wait();
    const b = body ?? {};
    if (typeof b.website === 'string' && b.website.trim() !== '') {
      return { ok: false, code: 'spam', message: 'Rejected.' };
    }
    const { valid, values } = validateRequest(b, opts.fields);
    const extraCheck = validateRequest({ name: 'x', email: 'x@x.xx', purpose: 'x', ...(b.extra ?? {}) }, opts.fields);
    if (!valid || !extraCheck.valid || typeof b.start !== 'string') {
      return { ok: false, code: 'invalid', message: 'Invalid input.' };
    }
    const email = values.email.toLowerCase();
    if (email === 'taken@example.com') {
      return { ok: false, code: 'taken', message: 'Slot already requested.' };
    }
    const key = b.start.slice(0, 10);
    if (!isDateKey(key)) return { ok: false, code: 'invalid', message: 'Invalid start.' };
    const slot = slotsForDate(key, openRange()).find((s) => s.start === b.start);
    if (!slot || slot.status === 'closed' || slot.status === 'blocked') {
      return { ok: false, code: 'closed', message: 'Slot not open.' };
    }
    if (slot.status !== 'free') return { ok: false, code: 'taken', message: 'Slot already requested.' };
    const count = perEmail.get(email) ?? 0;
    if (count >= opts.dailyLimit) return { ok: false, code: 'limit', message: 'Daily limit reached.' };
    perEmail.set(email, count + 1);
    seq += 1;
    const id = `demo-${String(seq).padStart(4, '0')}`;
    requested.set(b.start, id);
    return { ok: true, id };
  }

  return { isDemo: true, getConfig, getAvailability, submitRequest };
}
