/**
 * RS_RateLimit — per-email daily request limit (counted on the local date of 접수시각).
 * Every request counts, whatever its later status.
 */
var RS_RateLimit = (function () {
  function Tz() { return typeof RS_Tz !== 'undefined' ? RS_Tz : require('./timezone.js'); }

  /** entries: [{ email, createdAtMs }] */
  function countToday(entries, email, tzName, nowMs) {
    var tz = Tz();
    var today = tz.localDate(nowMs, tzName);
    var key = String(email || '').trim().toLowerCase();
    var n = 0;
    (entries || []).forEach(function (e) {
      if (String(e.email || '').trim().toLowerCase() !== key) return;
      if (typeof e.createdAtMs !== 'number' || isNaN(e.createdAtMs)) return;
      if (tz.localDate(e.createdAtMs, tzName) === today) n++;
    });
    return n;
  }

  function exceeded(entries, email, tzName, nowMs, limit) {
    return countToday(entries, email, tzName, nowMs) >= limit;
  }

  return { countToday: countToday, exceeded: exceeded };
})();

if (typeof module !== 'undefined') module.exports = RS_RateLimit;
