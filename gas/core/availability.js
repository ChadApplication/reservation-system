/**
 * RS_Availability — public availability view: slot grid minus blocks, pending and
 * confirmed bookings. Output never contains names, emails or ids.
 */
var RS_Availability = (function () {
  function Tz() { return typeof RS_Tz !== 'undefined' ? RS_Tz : require('./timezone.js'); }
  function Slots() { return typeof RS_Slots !== 'undefined' ? RS_Slots : require('./slots.js'); }
  function Overlap() { return typeof RS_Overlap !== 'undefined' ? RS_Overlap : require('./overlap.js'); }

  var MAX_SPAN_DAYS = 100;

  /** Validate the from/to query. Returns { ok, from, to } or { ok:false, code, message }. */
  function checkRange(from, to) {
    var tz = Tz();
    if (!tz.parseLocalDate(from) || !tz.parseLocalDate(to)) {
      return { ok: false, code: 'invalid', message: 'from and to must be YYYY-MM-DD dates' };
    }
    var span = tz.diffDays(from, to);
    if (span < 0) return { ok: false, code: 'invalid', message: 'from must not be after to' };
    if (span >= MAX_SPAN_DAYS) return { ok: false, code: 'invalid', message: 'range must be at most ' + MAX_SPAN_DAYS + ' days' };
    return { ok: true, from: from, to: to };
  }

  /**
   * busy = { blocked:[{startMs,endMs}], booked:[...], pending:[...], open:[...] }
   * Status priority: closed > blocked > booked > pending > free.
   * booking_mode open (D-017): a slot not fully inside busy.open is closed.
   */
  function compute(cfg, from, to, nowMs, busy) {
    var ov = Overlap();
    busy = busy || {};
    return Slots().generate(cfg, from, to, nowMs).map(function (s) {
      var status = 'free';
      if (s.closed) status = 'closed';
      else if (cfg.bookingMode === 'open' && !ov.coveredBy(s.startMs, s.endMs, busy.open)) status = 'closed';
      else if (ov.findConflict(s.startMs, s.endMs, busy.blocked)) status = 'blocked';
      else if (ov.findConflict(s.startMs, s.endMs, busy.booked)) status = 'booked';
      else if (ov.findConflict(s.startMs, s.endMs, busy.pending)) status = 'pending';
      return { start: s.start, end: s.end, allDay: s.allDay, status: status };
    });
  }

  return { compute: compute, checkRange: checkRange, MAX_SPAN_DAYS: MAX_SPAN_DAYS };
})();

if (typeof module !== 'undefined') module.exports = RS_Availability;
