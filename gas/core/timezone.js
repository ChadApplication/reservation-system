/**
 * RS_Tz — time zone math with Intl.DateTimeFormat only (no libraries).
 * Runs unchanged in Apps Script V8 (global scope) and Node (module.exports).
 *
 * Conventions:
 *  - "instant" = epoch milliseconds (number).
 *  - "local date" = 'YYYY-MM-DD' string in a given IANA zone.
 *  - ISO strings always carry an explicit offset, e.g. 2026-12-08T10:00:00+09:00.
 */
var RS_Tz = (function () {
  var formatterCache = {};

  function formatter(tz) {
    if (!formatterCache[tz]) {
      formatterCache[tz] = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        weekday: 'short'
      });
    }
    return formatterCache[tz];
  }

  var WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

  function pad(n, width) {
    var s = String(Math.abs(n));
    while (s.length < (width || 2)) s = '0' + s;
    return s;
  }

  function isValidTimeZone(tz) {
    if (typeof tz !== 'string' || !tz) return false;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0);
      return true;
    } catch (err) {
      return false;
    }
  }

  /** Wall-clock parts of an instant in a zone. */
  function parts(instant, tz) {
    var out = {};
    var list = formatter(tz).formatToParts(new Date(instant));
    for (var i = 0; i < list.length; i++) out[list[i].type] = list[i].value;
    var hour = Number(out.hour);
    if (hour === 24) hour = 0; // defensive: some engines emit 24 at midnight
    return {
      year: Number(out.year),
      month: Number(out.month),
      day: Number(out.day),
      hour: hour,
      minute: Number(out.minute),
      second: Number(out.second),
      weekday: String(out.weekday).slice(0, 3).toUpperCase()
    };
  }

  /** Offset of the zone from UTC at the instant, in minutes (east positive). */
  function offsetMinutes(instant, tz) {
    var p = parts(instant, tz);
    var asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    var floored = Math.floor(instant / 1000) * 1000;
    return Math.round((asUtc - floored) / 60000);
  }

  /** Instant of a wall-clock time in a zone (handles DST gaps by shifting forward). */
  function wallToInstant(tz, year, month, day, hour, minute) {
    var guess = Date.UTC(year, month - 1, day, hour || 0, minute || 0, 0);
    var off1 = offsetMinutes(guess - 0, tz);
    var t = guess - off1 * 60000;
    var off2 = offsetMinutes(t, tz);
    if (off2 !== off1) t = guess - off2 * 60000;
    return t;
  }

  function parseLocalDate(dateStr) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
    if (!m) return null;
    var y = Number(m[1]);
    var mo = Number(m[2]);
    var d = Number(m[3]);
    var check = new Date(Date.UTC(y, mo - 1, d));
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
    return { year: y, month: mo, day: d };
  }

  function formatLocalDate(year, month, day) {
    return pad(year, 4) + '-' + pad(month) + '-' + pad(day);
  }

  /** Calendar arithmetic on local date strings (zone independent). */
  function addDays(dateStr, n) {
    var p = parseLocalDate(dateStr);
    var t = new Date(Date.UTC(p.year, p.month - 1, p.day + n));
    return formatLocalDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }

  function diffDays(fromStr, toStr) {
    var a = parseLocalDate(fromStr);
    var b = parseLocalDate(toStr);
    return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86400000);
  }

  function weekdayOf(dateStr) {
    var p = parseLocalDate(dateStr);
    return WEEKDAYS[new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()];
  }

  function localDate(instant, tz) {
    var p = parts(instant, tz);
    return formatLocalDate(p.year, p.month, p.day);
  }

  function localTime(instant, tz) {
    var p = parts(instant, tz);
    return pad(p.hour) + ':' + pad(p.minute);
  }

  /** Instant of local midnight starting the given date in the zone. */
  function startOfDay(dateStr, tz) {
    var p = parseLocalDate(dateStr);
    return wallToInstant(tz, p.year, p.month, p.day, 0, 0);
  }

  function toIso(instant, tz) {
    var p = parts(instant, tz);
    var off = offsetMinutes(instant, tz);
    var sign = off < 0 ? '-' : '+';
    var abs = Math.abs(off);
    return formatLocalDate(p.year, p.month, p.day) + 'T' + pad(p.hour) + ':' + pad(p.minute) + ':' + pad(p.second) +
      sign + pad(Math.floor(abs / 60)) + ':' + pad(abs % 60);
  }

  var ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

  /** Strict ISO-with-offset parser; returns instant or null. */
  function parseIso(value) {
    if (typeof value !== 'string' || !ISO_RE.test(value)) return null;
    var t = Date.parse(value);
    return isNaN(t) ? null : t;
  }

  /**
   * Parse an owner-typed value from the sheet (blocks tab):
   *  Date object, ISO with offset, 'YYYY-MM-DD' or 'YYYY-MM-DD HH:mm' (local in tz).
   * Returns { instant, dateOnly } or null.
   */
  function parseFlexible(value, tz) {
    if (value === null || value === undefined || value === '') return null;
    if (Object.prototype.toString.call(value) === '[object Date]') {
      return isNaN(value.getTime()) ? null : { instant: value.getTime(), dateOnly: false };
    }
    var s = String(value).trim();
    var iso = parseIso(s);
    if (iso !== null) return { instant: iso, dateOnly: false };
    var m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/.exec(s);
    if (!m) return null;
    var d = parseLocalDate(m[1]);
    if (!d) return null;
    if (m[2] === undefined) return { instant: startOfDay(m[1], tz), dateOnly: true, date: m[1] };
    var h = Number(m[2]);
    var mi = Number(m[3]);
    if (h > 23 || mi > 59) return null;
    return { instant: wallToInstant(tz, d.year, d.month, d.day, h, mi), dateOnly: false };
  }

  return {
    WEEKDAYS: WEEKDAYS,
    isValidTimeZone: isValidTimeZone,
    parts: parts,
    offsetMinutes: offsetMinutes,
    wallToInstant: wallToInstant,
    parseLocalDate: parseLocalDate,
    addDays: addDays,
    diffDays: diffDays,
    weekdayOf: weekdayOf,
    localDate: localDate,
    localTime: localTime,
    startOfDay: startOfDay,
    toIso: toIso,
    parseIso: parseIso,
    parseFlexible: parseFlexible,
    pad: pad
  };
})();

if (typeof module !== 'undefined') module.exports = RS_Tz;
