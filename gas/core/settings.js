/**
 * RS_Settings — turn the raw key/value pairs of the 설정 tab into a typed config,
 * and validate single values (admin page and setup use the same rules).
 */
var RS_Settings = (function () {
  function Tz() { return typeof RS_Tz !== 'undefined' ? RS_Tz : require('./timezone.js'); }
  function Defaults() { return typeof RS_Defaults !== 'undefined' ? RS_Defaults : require('./defaults.js'); }

  var EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
  var FIELD_MODES = ['off', 'optional', 'required'];

  function intInRange(min, max) {
    return function (v) {
      var s = String(v).trim();
      if (!/^\d+$/.test(s)) return 'must be a whole number';
      var n = Number(s);
      if (n < min || n > max) return 'must be between ' + min + ' and ' + max;
      return null;
    };
  }

  function parseHours(v) {
    var m = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(String(v).trim());
    if (!m) return null;
    var a = Number(m[1]) * 60 + Number(m[2]);
    var b = Number(m[3]) * 60 + Number(m[4]);
    if (Number(m[1]) > 24 || Number(m[3]) > 24 || Number(m[2]) > 59 || Number(m[4]) > 59) return null;
    if (a >= b || b > 24 * 60) return null;
    return { startMin: a, endMin: b };
  }

  function parseDays(v) {
    var list = String(v).toUpperCase().split(/[\s,]+/).filter(function (x) { return x; });
    if (!list.length) return null;
    var all = Tz().WEEKDAYS;
    for (var i = 0; i < list.length; i++) if (all.indexOf(list[i]) < 0) return null;
    return list;
  }

  var RULES = {
    timezone: function (v) { return Tz().isValidTimeZone(String(v).trim()) ? null : 'unknown IANA time zone name'; },
    booking_mode: function (v) { return v === 'block' || v === 'open' ? null : 'must be block or open'; },
    slot_mode: function (v) { return v === 'day' || v === 'time' ? null : 'must be day or time'; },
    open_days: function (v) { return parseDays(v) ? null : 'use MON,TUE,WED,THU,FRI,SAT,SUN separated by commas'; },
    open_hours: function (v) { return parseHours(v) ? null : 'use HH:MM-HH:MM with start before end'; },
    slot_minutes: intInRange(15, 480),
    horizon_days: intInRange(1, 365),
    min_lead_days: intInRange(0, 60),
    default_lang: function (v) { return Defaults().LANGS.indexOf(v) >= 0 ? null : 'must be en, ko or zh'; },
    field_phone: function (v) { return FIELD_MODES.indexOf(v) >= 0 ? null : 'must be off, optional or required'; },
    field_affiliation: function (v) { return FIELD_MODES.indexOf(v) >= 0 ? null : 'must be off, optional or required'; },
    field_memo: function (v) { return FIELD_MODES.indexOf(v) >= 0 ? null : 'must be off, optional or required'; },
    calendar_id: function (v) { return String(v).length <= 300 ? null : 'too long'; },
    owner_email: function (v) { return v === '' || EMAIL_RE.test(v) ? null : 'not an email address'; },
    daily_limit_per_email: intInRange(1, 50),
    public_url: function (v) { return v === '' || /^https:\/\/\S+$/.test(v) ? null : 'must start with https://'; },
    webapp_url: function (v) { return v === '' || /^https:\/\/\S+$/.test(v) ? null : 'must start with https://'; }
  };

  /** Validate one setting. Returns { ok, value } or { ok:false, error }. */
  function validate(key, value) {
    var rule = RULES[key];
    if (!rule) return { ok: false, error: 'unknown setting: ' + key };
    var v = value === null || value === undefined ? '' : String(value).trim();
    if (key === 'open_days') v = v.toUpperCase().replace(/\s+/g, '');
    var err = rule(v);
    return err ? { ok: false, error: key + ': ' + err } : { ok: true, value: v };
  }

  function defaultsMap() {
    var out = {};
    Defaults().SETTINGS.forEach(function (s) { out[s.key] = s.value; });
    return out;
  }

  /**
   * Build a typed config. Invalid or missing values fall back to defaults and are
   * reported in `warnings` (so a typo in the sheet never takes the booking page down).
   */
  function normalize(raw) {
    var defs = defaultsMap();
    var values = {};
    var warnings = [];
    Object.keys(defs).forEach(function (key) {
      var has = raw && Object.prototype.hasOwnProperty.call(raw, key) && raw[key] !== '' && raw[key] !== null && raw[key] !== undefined;
      if (!has) { values[key] = defs[key]; return; }
      var r = validate(key, raw[key]);
      if (r.ok) values[key] = r.value;
      else { values[key] = defs[key]; warnings.push(r.error); }
    });
    // Optional free-text settings may legitimately be empty.
    ['calendar_id', 'owner_email', 'public_url', 'webapp_url'].forEach(function (key) {
      if (raw && raw[key] === '') values[key] = '';
    });

    var hours = parseHours(values.open_hours);
    var fields = [];
    Defaults().EXTRA_FIELDS.forEach(function (f) {
      var mode = values['field_' + f];
      if (mode !== 'off') fields.push({ key: f, required: mode === 'required' });
    });

    return {
      tz: values.timezone,
      mode: values.slot_mode,
      bookingMode: values.booking_mode,
      openDays: parseDays(values.open_days),
      openStartMin: hours.startMin,
      openEndMin: hours.endMin,
      slotMinutes: Number(values.slot_minutes),
      horizonDays: Number(values.horizon_days),
      minLeadDays: Number(values.min_lead_days),
      defaultLang: values.default_lang,
      fields: fields,
      calendarId: values.calendar_id,
      ownerEmail: values.owner_email,
      dailyLimit: Number(values.daily_limit_per_email),
      publicUrl: values.public_url,
      webappUrl: values.webapp_url,
      raw: values,
      warnings: warnings
    };
  }

  return {
    validate: validate,
    normalize: normalize,
    defaultsMap: defaultsMap,
    parseHours: parseHours,
    parseDays: parseDays,
    EMAIL_RE: EMAIL_RE,
    KEYS: Object.keys(RULES)
  };
})();

if (typeof module !== 'undefined') module.exports = RS_Settings;
