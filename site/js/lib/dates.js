// Date and time-zone helpers.
//
// Calendar dates are handled as plain "YYYY-MM-DD" keys (no time zone).
// Instants (slot start/end) are ISO 8601 strings with an offset and are
// converted into the configured IANA time zone with Intl.DateTimeFormat.

export const DEFAULT_TZ = 'Asia/Seoul';

const pad = (n, width = 2) => String(n).padStart(width, '0');

/** Build a "YYYY-MM-DD" key. `month` is 1-12. */
export function dateKey(year, month, day) {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Parse a "YYYY-MM-DD" key into numbers (month 1-12). */
export function parseDateKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key));
  if (!m) throw new RangeError(`Invalid date key: ${key}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function isDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function keyToUtcMs(key) {
  const { year, month, day } = parseDateKey(key);
  return Date.UTC(year, month - 1, day);
}

function utcMsToKey(ms) {
  const d = new Date(ms);
  return dateKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Add whole days to a date key. */
export function addDays(key, days) {
  return utcMsToKey(keyToUtcMs(key) + days * 86400000);
}

/** Number of days in a month (month 1-12), leap years included. */
export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Day of week for a date key: 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(key) {
  return new Date(keyToUtcMs(key)).getUTCDay();
}

/** True when the string names a time zone this runtime understands. */
export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || tz === '') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const partsFormatters = new Map();

function zonedParts(instant, tz) {
  let fmt = partsFormatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    partsFormatters.set(tz, fmt);
  }
  const out = {};
  for (const p of fmt.formatToParts(instant)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  if (out.hour === 24) out.hour = 0; // some engines report midnight as 24
  return out;
}

/** Calendar date ("YYYY-MM-DD") of an instant as seen in `tz`. */
export function zonedDateKey(instant, tz) {
  const p = zonedParts(new Date(instant), tz);
  return dateKey(p.year, p.month, p.day);
}

/** Today's date key in `tz`. */
export function todayKey(tz, now = new Date()) {
  return zonedDateKey(now, tz);
}

/** UTC offset of `tz` at `instant`, in minutes (Seoul = +540). */
export function offsetMinutes(instant, tz) {
  const date = new Date(instant);
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const flooredMs = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((asUtc - flooredMs) / 60000);
}

/** "+09:00" style offset for ISO strings. */
export function formatIsoOffset(minutes) {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** "GMT+9" / "GMT+5:30" / "GMT" style label for people. */
export function gmtLabel(minutes) {
  if (minutes === 0) return 'GMT';
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `GMT${sign}${h}${m ? `:${pad(m)}` : ''}`;
}

/** Instant for a wall-clock time on a date in `tz` (handles DST shifts). */
export function zonedTimeToInstant(key, hour, minute, tz) {
  const { year, month, day } = parseDateKey(key);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const off1 = offsetMinutes(new Date(guess), tz);
  let ms = guess - off1 * 60000;
  const off2 = offsetMinutes(new Date(ms), tz);
  if (off2 !== off1) ms = guess - off2 * 60000;
  return new Date(ms);
}

/** ISO 8601 string with the offset of `tz`, e.g. 2026-12-10T10:00:00+09:00. */
export function toIsoWithOffset(instant, tz) {
  const date = new Date(instant);
  const p = zonedParts(date, tz);
  const off = offsetMinutes(date, tz);
  return `${dateKey(p.year, p.month, p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${formatIsoOffset(off)}`;
}

/**
 * Calendar date a slot belongs to, in `tz`.
 * A bare "YYYY-MM-DD" start is taken literally; otherwise the instant is converted.
 */
export function slotDateKey(slot, tz) {
  if (isDateKey(slot.start)) return slot.start;
  return zonedDateKey(new Date(slot.start), tz);
}

/** Localised long date for a date key, e.g. "Thursday, December 10, 2026". */
export function formatDateLong(key, locale) {
  const { year, month, day } = parseDateKey(key);
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

/** Localised month heading, e.g. "December 2026". */
export function formatMonthLabel(year, month, locale) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
  }).format(new Date(Date.UTC(year, month - 1, 15)));
}

/** Seven weekday names starting at `weekStart` (0 = Sunday). */
export function weekdayNames(locale, weekStart = 0, style = 'short') {
  const fmt = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', weekday: style });
  // 2026-01-04 is a Sunday.
  const sunday = Date.UTC(2026, 0, 4, 12);
  return Array.from({ length: 7 }, (_, i) =>
    fmt.format(new Date(sunday + ((weekStart + i) % 7) * 86400000)),
  );
}

/** Localised clock time of an instant in `tz`. */
export function formatTime(instant, tz, locale, options = {}) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: tz,
    hour: 'numeric',
    minute: '2-digit',
    ...options,
  }).format(new Date(instant));
}

/** Localised time range of two instants in `tz`, e.g. "10:00 – 11:00 AM". */
export function formatTimeRange(start, end, tz, locale) {
  const fmt = new Intl.DateTimeFormat(locale, { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  const s = new Date(start);
  const e = new Date(end);
  if (typeof fmt.formatRange === 'function') return fmt.formatRange(s, e);
  return `${fmt.format(s)} – ${fmt.format(e)}`;
}

/** Localised generic zone name, e.g. "Korean Standard Time"; falls back to the city. */
export function zoneDisplayName(tz, locale, instant = new Date()) {
  try {
    const part = new Intl.DateTimeFormat(locale, { timeZone: tz, timeZoneName: 'longGeneric' })
      .formatToParts(new Date(instant))
      .find((p) => p.type === 'timeZoneName');
    if (part && !/^(GMT|UTC)/.test(part.value)) return part.value;
  } catch {
    // fall through to the city name
  }
  return tz.split('/').pop().replace(/_/g, ' ');
}

/** Pieces for the "times shown in ..." label. */
export function timeZoneLabelParts(tz, locale, instant = new Date()) {
  return {
    zone: zoneDisplayName(tz, locale, instant),
    offset: gmtLabel(offsetMinutes(instant, tz)),
  };
}
