/**
 * RS_Validation — validate and clean a booking request body; sheet-safe strings.
 */
var RS_Validation = (function () {
  function Defaults() { return typeof RS_Defaults !== 'undefined' ? RS_Defaults : require('./defaults.js'); }
  function Settings() { return typeof RS_Settings !== 'undefined' ? RS_Settings : require('./settings.js'); }

  var LIMITS = { name: 100, email: 254, purpose: 2000, extra: 500 };
  // eslint-disable-next-line no-control-regex
  var CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

  function clean(value, multiline) {
    if (value === null || value === undefined) return '';
    var s = String(value).replace(CONTROL, '');
    if (!multiline) s = s.replace(/[\r\n\t]+/g, ' ');
    return s.trim();
  }

  function fail(code, field, message) {
    var r = { ok: false, code: code, message: message };
    if (field) r.field = field;
    return r;
  }

  /**
   * Returns { ok:true, value:{ start, end, name, email, purpose, extra, lang } }
   *      or { ok:false, code:'spam'|'invalid', field?, message }.
   */
  function validateRequest(body, cfg) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('invalid', null, 'Request body must be a JSON object.');
    if (body.website !== undefined && body.website !== null && String(body.website).trim() !== '') {
      return fail('spam', null, 'Request rejected.');
    }
    if (body.action !== 'request') return fail('invalid', 'action', 'Unknown action.');
    if (typeof body.start !== 'string' || typeof body.end !== 'string') return fail('invalid', 'start', 'start and end are required.');

    var name = clean(body.name, false);
    if (!name) return fail('invalid', 'name', 'Name is required.');
    if (name.length > LIMITS.name) return fail('invalid', 'name', 'Name is too long.');

    var email = clean(body.email, false);
    if (!email) return fail('invalid', 'email', 'Email is required.');
    if (email.length > LIMITS.email || !Settings().EMAIL_RE.test(email)) return fail('invalid', 'email', 'Email address is not valid.');

    var purpose = clean(body.purpose, true);
    if (!purpose) return fail('invalid', 'purpose', 'Purpose is required.');
    if (purpose.length > LIMITS.purpose) return fail('invalid', 'purpose', 'Purpose is too long.');

    var rawExtra = body.extra && typeof body.extra === 'object' && !Array.isArray(body.extra) ? body.extra : {};
    var extra = {};
    var fields = (cfg && cfg.fields) || [];
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      var v = clean(rawExtra[f.key], f.key === 'memo');
      if (f.required && !v) return fail('invalid', f.key, f.key + ' is required.');
      if (v.length > LIMITS.extra) return fail('invalid', f.key, f.key + ' is too long.');
      if (v) extra[f.key] = v;
    }

    var lang = Defaults().LANGS.indexOf(body.lang) >= 0 ? body.lang : ((cfg && cfg.defaultLang) || 'en');

    return {
      ok: true,
      value: { start: body.start, end: body.end, name: name, email: email, purpose: purpose, extra: extra, lang: lang }
    };
  }

  /** Prevent formula injection when writing user text into a spreadsheet cell. */
  function sheetSafe(value) {
    var s = value === null || value === undefined ? '' : String(value);
    return /^[=+\-@]/.test(s) ? "'" + s : s;
  }

  return { validateRequest: validateRequest, sheetSafe: sheetSafe, clean: clean, LIMITS: LIMITS };
})();

if (typeof module !== 'undefined') module.exports = RS_Validation;
