/**
 * Sheet repository shared by the public and admin projects.
 * All reads go through a per-call context object (no global caches), so every
 * execution and every lock section sees fresh sheet data.
 */

/** Open the booking spreadsheet: SHEET_ID script property first, else the bound sheet. */
function rs_spreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('No spreadsheet. Run setup() in the bound sheet, or setupAdmin(sheetId, secret) in the admin project.');
  return ss;
}

/** Fresh per-call context. */
function rs_context_() {
  return { ss: rs_spreadsheet_(), now: Date.now(), cache: {} };
}

function rs_sheet_(ctx, tabKey) {
  var name = RS_Defaults.TABS[tabKey];
  var sh = ctx.ss.getSheetByName(name);
  if (!sh) throw new Error('Missing tab "' + name + '". Run setup() first.');
  return sh;
}

/** Map header label -> 1-based column, checked against the expected headers. */
function rs_columns_(sheet, tabKey) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var header = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var cols = {};
  RS_Defaults.HEADERS[tabKey].forEach(function (h) {
    var idx = header.indexOf(h.label);
    if (idx < 0) throw new Error('Tab "' + sheet.getName() + '" is missing column "' + h.label + '". Run setup() again.');
    cols[h.key] = idx + 1;
  });
  cols._width = lastCol;
  return cols;
}

/** Rows as objects keyed by internal field names, with rowIndex (1-based sheet row). */
function rs_readTable_(ctx, tabKey) {
  var cacheKey = 'table:' + tabKey;
  if (ctx.cache[cacheKey]) return ctx.cache[cacheKey];
  var sheet = rs_sheet_(ctx, tabKey);
  var cols = rs_columns_(sheet, tabKey);
  var lastRow = sheet.getLastRow();
  var rows = [];
  if (lastRow >= 2) {
    var values = sheet.getRange(2, 1, lastRow - 1, cols._width).getValues();
    for (var i = 0; i < values.length; i++) {
      var obj = { rowIndex: i + 2 };
      var empty = true;
      RS_Defaults.HEADERS[tabKey].forEach(function (h) {
        var v = values[i][cols[h.key] - 1];
        obj[h.key] = v;
        if (v !== '' && v !== null && v !== undefined) empty = false;
      });
      if (!empty) rows.push(obj);
    }
  }
  var out = { sheet: sheet, cols: cols, rows: rows };
  ctx.cache[cacheKey] = out;
  return out;
}

function rs_invalidate_(ctx, tabKey) {
  delete ctx.cache['table:' + tabKey];
  if (tabKey === 'SETTINGS') delete ctx.cache.config;
  if (tabKey === 'RESERVATIONS') delete ctx.cache.reservations;
}

function rs_settingsRaw_(ctx) {
  var raw = {};
  rs_readTable_(ctx, 'SETTINGS').rows.forEach(function (r) {
    var key = String(r.key).trim();
    if (key) raw[key] = r.value === null || r.value === undefined ? '' : String(r.value).trim();
  });
  return raw;
}

function rs_config_(ctx) {
  if (!ctx.cache.config) ctx.cache.config = RS_Settings.normalize(rs_settingsRaw_(ctx));
  return ctx.cache.config;
}

function rs_toInstant_(value, tz) {
  var p = RS_Tz.parseFlexible(value, tz);
  return p ? p.instant : null;
}

/** Reservations with parsed instants. */
function rs_reservations_(ctx) {
  if (ctx.cache.reservations) return ctx.cache.reservations;
  var cfg = rs_config_(ctx);
  var list = rs_readTable_(ctx, 'RESERVATIONS').rows.map(function (r) {
    var extra = {};
    try { extra = r.extra ? JSON.parse(String(r.extra)) : {}; } catch (err) { extra = {}; }
    return {
      rowIndex: r.rowIndex,
      id: String(r.id),
      createdAt: String(r.createdAt),
      createdAtMs: rs_toInstant_(r.createdAt, cfg.tz),
      start: String(r.start),
      end: String(r.end),
      startMs: rs_toInstant_(r.start, cfg.tz),
      endMs: rs_toInstant_(r.end, cfg.tz),
      allDay: r.allDay === true || String(r.allDay).toUpperCase() === 'TRUE',
      name: String(r.name),
      email: String(r.email),
      purpose: String(r.purpose),
      extra: extra,
      lang: RS_Defaults.LANGS.indexOf(String(r.lang)) >= 0 ? String(r.lang) : 'en',
      status: String(r.status),
      processedAt: String(r.processedAt),
      path: String(r.path),
      eventId: String(r.eventId || ''),
      memo: r.memo
    };
  });
  ctx.cache.reservations = list;
  return list;
}

function rs_findReservation_(ctx, id) {
  var key = String(id || '');
  if (!key) return null;
  var list = rs_reservations_(ctx);
  for (var i = 0; i < list.length; i++) if (list[i].id === key) return list[i];
  return null;
}

/**
 * Periods (막음 or 열음 rows) with parsed instants. Date-only values are whole local days;
 * a date-only end is inclusive (2026-12-24 .. 2026-12-26 covers three days). An empty end
 * means "same day". Rows that cannot be parsed are returned with valid:false (ignored).
 * A missing 열음 tab (sheet set up before v0.2.0) reads as no rows.
 */
/**
 * Period cell as text. Sheets turns a typed "2026-12-10" into a Date value (F7); such a
 * value is read back as the wall clock of the spreadsheet's time zone, and midnight means
 * a whole day ("YYYY-MM-DD"), otherwise "YYYY-MM-DD HH:mm".
 */
function rs_periodText_(ctx, value, fallbackTz) {
  if (Object.prototype.toString.call(value) === '[object Date]') {
    if (isNaN(value.getTime())) return '';
    var tz = (ctx.ss.getSpreadsheetTimeZone && ctx.ss.getSpreadsheetTimeZone()) || fallbackTz;
    var p = RS_Tz.parts(value.getTime(), tz);
    var day = p.year + '-' + RS_Tz.pad(p.month) + '-' + RS_Tz.pad(p.day);
    return p.hour === 0 && p.minute === 0 ? day : day + ' ' + RS_Tz.pad(p.hour) + ':' + RS_Tz.pad(p.minute);
  }
  return value === null || value === undefined ? '' : String(value).trim();
}

function rs_periods_(ctx, tabKey) {
  var cfg = rs_config_(ctx);
  if (tabKey === 'OPENINGS' && !ctx.ss.getSheetByName(RS_Defaults.TABS.OPENINGS)) return [];
  return rs_readTable_(ctx, tabKey).rows.map(function (raw) {
    var r = { rowIndex: raw.rowIndex, memo: raw.memo,
      start: rs_periodText_(ctx, raw.start, cfg.tz), end: rs_periodText_(ctx, raw.end, cfg.tz) };
    var s = RS_Tz.parseFlexible(r.start, cfg.tz);
    var e = RS_Tz.parseFlexible(r.end, cfg.tz);
    var startMs = s ? s.instant : null;
    var endMs = null;
    if (s && !e && (r.end === '' || r.end === null || r.end === undefined) && s.dateOnly) {
      endMs = RS_Tz.startOfDay(RS_Tz.addDays(s.date, 1), cfg.tz);
    } else if (e && e.dateOnly) {
      endMs = RS_Tz.startOfDay(RS_Tz.addDays(e.date, 1), cfg.tz);
    } else if (e) {
      endMs = e.instant;
    }
    var valid = startMs !== null && endMs !== null && endMs > startMs;
    return { rowIndex: r.rowIndex, start: r.start, end: r.end, memo: r.memo, startMs: startMs, endMs: endMs, valid: valid };
  });
}

function rs_blocks_(ctx) { return rs_periods_(ctx, 'BLOCKS'); }

function rs_openings_(ctx) { return rs_periods_(ctx, 'OPENINGS'); }

/** Intervals that make slots unavailable, grouped by kind. */
function rs_busy_(ctx) {
  var S = RS_Defaults.STATUS;
  var busy = { blocked: [], booked: [], pending: [], open: [] };
  rs_blocks_(ctx).forEach(function (b) { if (b.valid) busy.blocked.push({ startMs: b.startMs, endMs: b.endMs }); });
  if (rs_config_(ctx).bookingMode === 'open') {
    rs_openings_(ctx).forEach(function (o) { if (o.valid) busy.open.push({ startMs: o.startMs, endMs: o.endMs }); });
  }
  rs_reservations_(ctx).forEach(function (r) {
    if (r.startMs === null || r.endMs === null) return;
    if (r.status === S.CONFIRMED) busy.booked.push({ startMs: r.startMs, endMs: r.endMs });
    else if (r.status === S.PENDING) busy.pending.push({ startMs: r.startMs, endMs: r.endMs });
  });
  return busy;
}

/** Append a row; `obj` keys are internal names. User text is made sheet-safe. */
function rs_appendRow_(ctx, tabKey, obj, userKeys) {
  var sheet = rs_sheet_(ctx, tabKey);
  var cols = rs_columns_(sheet, tabKey);
  var row = [];
  for (var c = 0; c < cols._width; c++) row.push('');
  RS_Defaults.HEADERS[tabKey].forEach(function (h) {
    var v = obj[h.key];
    if (v === undefined || v === null) v = '';
    if (userKeys && userKeys.indexOf(h.key) >= 0) v = RS_Validation.sheetSafe(v);
    row[cols[h.key] - 1] = v;
  });
  sheet.appendRow(row);
  rs_invalidate_(ctx, tabKey);
}

function rs_appendReservation_(ctx, r) {
  rs_appendRow_(ctx, 'RESERVATIONS', r, ['name', 'email', 'purpose', 'extra', 'memo']);
}

/** Update specific fields of one reservation row. */
function rs_updateReservation_(ctx, rowIndex, patch) {
  var t = rs_readTable_(ctx, 'RESERVATIONS');
  Object.keys(patch).forEach(function (key) {
    if (!t.cols[key]) throw new Error('Unknown reservation field: ' + key);
    t.sheet.getRange(rowIndex, t.cols[key]).setValue(patch[key]);
  });
  rs_invalidate_(ctx, 'RESERVATIONS');
}

function rs_templates_(ctx) {
  if (!ctx.cache.templates) {
    ctx.cache.templates = rs_readTable_(ctx, 'TEMPLATES').rows.map(function (r) {
      return { kind: String(r.kind).trim(), lang: String(r.lang).trim(), subject: String(r.subject), body: String(r.body) };
    });
  }
  return ctx.cache.templates;
}

/** Append to 처리기록. Never throws: logging must not break an action. */
function rs_log_(ctx, id, action, path, result) {
  try {
    var tz = 'Asia/Seoul';
    try { tz = rs_config_(ctx).tz; } catch (e1) { /* keep default */ }
    rs_appendRow_(ctx, 'LOG', {
      at: RS_Tz.toIso(Date.now(), tz),
      id: id || '',
      action: action || '',
      path: path || '',
      result: String(result || '').slice(0, 1000)
    }, ['id', 'result']);
  } catch (err) {
    if (typeof console !== 'undefined') console.error('log failed: ' + err);
  }
}
