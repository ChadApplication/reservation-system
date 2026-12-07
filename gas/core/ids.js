/**
 * RS_Ids — reservation ids like R20261208-K3F9QX (local date + 6 random base36 chars).
 */
var RS_Ids = (function () {
  function Tz() { return typeof RS_Tz !== 'undefined' ? RS_Tz : require('./timezone.js'); }

  var ALPHABET = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O to avoid confusion

  function makeId(nowMs, tzName, random) {
    var rnd = typeof random === 'function' ? random : Math.random;
    var suffix = '';
    for (var i = 0; i < 6; i++) suffix += ALPHABET.charAt(Math.floor(rnd() * ALPHABET.length) % ALPHABET.length);
    return 'R' + Tz().localDate(nowMs, tzName).replace(/-/g, '') + '-' + suffix;
  }

  function isWellFormed(id) {
    return typeof id === 'string' && /^R\d{8}-[0-9A-Z]{6}$/.test(id);
  }

  return { makeId: makeId, isWellFormed: isWellFormed };
})();

if (typeof module !== 'undefined') module.exports = RS_Ids;
