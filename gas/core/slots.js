/**
 * RS_Slots — generate the slot grid for a date range from a normalized config
 * (RS_Settings.normalize) and decide which slots are closed.
 *
 * closed = not an open weekday, before today + min_lead_days, after today + horizon_days,
 *          or (any mode) a slot whose end is already in the past / time slot already started.
 */
var RS_Slots = (function () {
  function Tz() { return typeof RS_Tz !== 'undefined' ? RS_Tz : require('./timezone.js'); }

  function dayWindow(cfg, nowMs) {
    var tz = Tz();
    var today = tz.localDate(nowMs, cfg.tz);
    return {
      today: today,
      first: tz.addDays(today, cfg.minLeadDays),
      last: tz.addDays(today, cfg.horizonDays)
    };
  }

  function makeSlot(cfg, date, startMs, endMs, allDay, closed) {
    var tz = Tz();
    return {
      date: date,
      start: tz.toIso(startMs, cfg.tz),
      end: tz.toIso(endMs, cfg.tz),
      startMs: startMs,
      endMs: endMs,
      allDay: allDay,
      closed: closed
    };
  }

  function slotsForDay(cfg, date, nowMs, win) {
    var tz = Tz();
    var p = tz.parseLocalDate(date);
    var dayClosed = cfg.openDays.indexOf(tz.weekdayOf(date)) < 0 || date < win.first || date > win.last;
    var out = [];
    if (cfg.mode === 'day') {
      var s = tz.startOfDay(date, cfg.tz);
      var e = tz.startOfDay(tz.addDays(date, 1), cfg.tz);
      out.push(makeSlot(cfg, date, s, e, true, dayClosed || e <= nowMs));
      return out;
    }
    for (var m = cfg.openStartMin; m + cfg.slotMinutes <= cfg.openEndMin; m += cfg.slotMinutes) {
      var endMin = m + cfg.slotMinutes;
      var st = tz.wallToInstant(cfg.tz, p.year, p.month, p.day, Math.floor(m / 60), m % 60);
      var en = tz.wallToInstant(cfg.tz, p.year, p.month, p.day, Math.floor(endMin / 60), endMin % 60);
      out.push(makeSlot(cfg, date, st, en, false, dayClosed || st <= nowMs));
    }
    return out;
  }

  /** All slots for local dates fromDate..toDate (inclusive), sorted by start. */
  function generate(cfg, fromDate, toDate, nowMs) {
    var tz = Tz();
    var win = dayWindow(cfg, nowMs);
    var out = [];
    for (var d = fromDate; d <= toDate; d = tz.addDays(d, 1)) {
      out = out.concat(slotsForDay(cfg, d, nowMs, win));
    }
    return out;
  }

  /**
   * Match a requested start/end (ISO with offset) against the grid.
   * Returns { ok:true, slot } | { ok:false, code:'invalid'|'closed', message }.
   */
  function findSlot(cfg, startIso, endIso, nowMs) {
    var tz = Tz();
    var s = tz.parseIso(startIso);
    var e = tz.parseIso(endIso);
    if (s === null || e === null || e <= s) {
      return { ok: false, code: 'invalid', field: 'start', message: 'start and end must be ISO 8601 instants with an offset' };
    }
    var date = tz.localDate(s, cfg.tz);
    var list = slotsForDay(cfg, date, nowMs, dayWindow(cfg, nowMs));
    for (var i = 0; i < list.length; i++) {
      if (list[i].startMs === s && list[i].endMs === e) {
        if (list[i].closed) return { ok: false, code: 'closed', message: 'This time is not open for booking.' };
        return { ok: true, slot: list[i] };
      }
    }
    return { ok: false, code: 'invalid', field: 'start', message: 'The requested time does not match an available slot.' };
  }

  return { generate: generate, findSlot: findSlot, dayWindow: dayWindow };
})();

if (typeof module !== 'undefined') module.exports = RS_Slots;
