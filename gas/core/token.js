/**
 * RS_Token — HMAC-SHA256 action tokens for email links.
 * The hash function is injected: hmacHex(message, secret) -> lowercase hex string
 * (Utilities.computeHmacSha256Signature in Apps Script, node:crypto in tests).
 */
var RS_Token = (function () {
  var ACTIONS = ['confirm', 'reject', 'cancel'];

  function message(id, action) {
    return 'rs1|' + String(id) + '|' + String(action);
  }

  function sign(secret, id, action, hmacHex) {
    if (!secret) throw new Error('HMAC secret is not set');
    if (ACTIONS.indexOf(action) < 0) throw new Error('Unknown action: ' + action);
    return String(hmacHex(message(id, action), secret)).toLowerCase();
  }

  function constantTimeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  function verify(secret, id, action, token, hmacHex) {
    if (!secret || !id || !token || ACTIONS.indexOf(action) < 0) return false;
    return constantTimeEqual(sign(secret, id, action, hmacHex), String(token).toLowerCase());
  }

  /** Convert a signed byte array (Apps Script) to lowercase hex. */
  function bytesToHex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
      out += (b < 16 ? '0' : '') + b.toString(16);
    }
    return out;
  }

  return { sign: sign, verify: verify, bytesToHex: bytesToHex, constantTimeEqual: constantTimeEqual };
})();

if (typeof module !== 'undefined') module.exports = RS_Token;
