/**
 * Admin web app (executeAs USER_DEPLOYING, access MYSELF) — a separate standalone
 * Apps Script project that opens the booking sheet by SHEET_ID.
 *
 * One-time: run setupAdmin(sheetId, secret) from the editor with the values printed by
 * printAdminSetup() in the public project, and set webapp_url in the 설정 tab so the
 * confirmation mails sent from here carry a working cancel link.
 */

var RS_PROJECT = 'admin';

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Admin')
    .setTitle('예약 관리')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Store the sheet id and the shared HMAC secret in this project's Script Properties. */
function setupAdmin(sheetId, secret) {
  if (!sheetId || typeof sheetId !== 'string') throw new Error('setupAdmin: sheetId is required');
  if (!secret || typeof secret !== 'string' || secret.length < 32) throw new Error('setupAdmin: secret looks wrong (copy it from printAdminSetup())');
  SpreadsheetApp.openById(sheetId); // fails early if the id is wrong or not accessible
  var props = PropertiesService.getScriptProperties();
  props.setProperty('SHEET_ID', sheetId);
  props.setProperty('HMAC_SECRET', secret);
  Logger.log('admin setup done for sheet ' + sheetId);
  return 'ok';
}

function rs_adminView_(ctx, r) {
  var cfg = rs_config_(ctx);
  var when = (r.startMs !== null && r.endMs !== null)
    ? RS_Template.describeSlot(r.startMs, r.endMs, r.allDay, cfg.tz, 'ko')
    : { date: r.start, time: '' };
  return {
    id: r.id, date: when.date, time: when.time, startMs: r.startMs, name: r.name, email: r.email,
    purpose: r.purpose, extra: rs_extraText_(r.extra), lang: r.lang, status: r.status,
    createdAt: r.createdAt, processedAt: r.processedAt, path: r.path
  };
}

/** Pending and confirmed reservations (confirmed: upcoming only), sorted by start. */
function adminListReservations() {
  var ctx = rs_context_();
  var S = RS_Defaults.STATUS;
  var out = { pending: [], confirmed: [], tz: rs_config_(ctx).tz };
  rs_reservations_(ctx).forEach(function (r) {
    if (r.status === S.PENDING) out.pending.push(rs_adminView_(ctx, r));
    else if (r.status === S.CONFIRMED && (r.endMs === null || r.endMs > ctx.now)) out.confirmed.push(rs_adminView_(ctx, r));
  });
  var byStart = function (a, b) { return (a.startMs || 0) - (b.startMs || 0); };
  out.pending.sort(byStart);
  out.confirmed.sort(byStart);
  return out;
}

/** Confirm / reject / cancel through the shared action path (path 관리자). */
function adminAction(id, action) {
  if (RS_State.ACTIONS.indexOf(action) < 0) return { ok: false, code: 'unknown_action', message: 'Unknown action.' };
  return rs_performActionCore_(String(id), action, RS_Defaults.PATH.ADMIN);
}

/** Cell value as text; Date cells (owner typed into a non-text cell) become ISO strings. */
function rs_cellText_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]') return RS_Tz.toIso(v.getTime(), tz);
  return v === null || v === undefined ? '' : String(v);
}

// 막음 (BLOCKS) and 열음 (OPENINGS) share one layout and one set of helpers (D-017).
var RS_PERIOD_KIND = {
  BLOCKS: { label: '막음', log: 'block' },
  OPENINGS: { label: '열음', log: 'opening' }
};

function rs_listPeriods_(ctx, tabKey) {
  var cfg = rs_config_(ctx);
  return rs_periods_(ctx, tabKey).map(function (b) {
    return {
      rowIndex: b.rowIndex,
      start: rs_cellText_(b.start, cfg.tz),
      end: rs_cellText_(b.end, cfg.tz),
      memo: String(b.memo || ''),
      valid: b.valid
    };
  });
}

/** Add a period. start/end: 'YYYY-MM-DD' or 'YYYY-MM-DD HH:mm' (local in the configured tz). */
function rs_addPeriod_(tabKey, start, end, memo) {
  var kind = RS_PERIOD_KIND[tabKey];
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ctx = rs_context_();
    var cfg = rs_config_(ctx);
    var s = RS_Tz.parseFlexible(String(start || '').trim(), cfg.tz);
    var e = String(end || '').trim() ? RS_Tz.parseFlexible(String(end).trim(), cfg.tz) : null;
    if (!s) return { ok: false, message: '시작 형식: YYYY-MM-DD 또는 YYYY-MM-DD HH:mm' };
    if (String(end || '').trim() && !e) return { ok: false, message: '끝 형식: YYYY-MM-DD 또는 YYYY-MM-DD HH:mm' };
    if (!e && !s.dateOnly) return { ok: false, message: '시각을 넣은 ' + kind.label + '은 끝도 필요합니다' };
    if (e) {
      var endMs = e.dateOnly ? RS_Tz.startOfDay(RS_Tz.addDays(e.date, 1), cfg.tz) : e.instant;
      if (endMs <= s.instant) return { ok: false, message: '끝이 시작보다 뒤여야 합니다' };
    }
    if (!ctx.ss.getSheetByName(RS_Defaults.TABS[tabKey])) rs_ensureTab_(ctx.ss, tabKey);
    // A leading apostrophe keeps Sheets from turning the dates into Date values (F7).
    var asText = function (v) { var t = String(v || '').trim(); return t ? "'" + t : ''; };
    rs_appendRow_(ctx, tabKey, { start: asText(start), end: asText(end), memo: String(memo || '') }, ['memo']);
    rs_invalidate_(ctx, tabKey);
    rs_log_(ctx, '', kind.log + '-add', RS_Defaults.PATH.ADMIN, 'ok: ' + String(start).trim() + ' ~ ' + String(end || '').trim());
    return { ok: true, list: rs_listPeriods_(ctx, tabKey) };
  } finally {
    lock.releaseLock();
  }
}

/** Delete a period row; start/end must still match (the row may have moved). */
function rs_deletePeriod_(tabKey, rowIndex, start, end) {
  var kind = RS_PERIOD_KIND[tabKey];
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ctx = rs_context_();
    var list = rs_listPeriods_(ctx, tabKey);
    var target = null;
    for (var i = 0; i < list.length; i++) if (list[i].rowIndex === Number(rowIndex)) target = list[i];
    if (!target || target.start !== String(start) || target.end !== String(end || '')) {
      return { ok: false, message: '시트가 바뀌었습니다. 새로 고친 뒤 다시 시도하세요.' };
    }
    rs_sheet_(ctx, tabKey).deleteRow(Number(rowIndex));
    rs_invalidate_(ctx, tabKey);
    rs_log_(ctx, '', kind.log + '-delete', RS_Defaults.PATH.ADMIN, 'ok: ' + target.start + ' ~ ' + target.end);
    return { ok: true, list: rs_listPeriods_(ctx, tabKey) };
  } finally {
    lock.releaseLock();
  }
}

function adminListBlocks() { return rs_listPeriods_(rs_context_(), 'BLOCKS'); }

function adminAddBlock(start, end, memo) {
  var r = rs_addPeriod_('BLOCKS', start, end, memo);
  return r.ok ? { ok: true, blocks: r.list } : r;
}

function adminDeleteBlock(rowIndex, start, end) {
  var r = rs_deletePeriod_('BLOCKS', rowIndex, start, end);
  return r.ok ? { ok: true, blocks: r.list } : r;
}

/** 열음 list with the current booking mode, so the page can say when openings are not used. */
function adminListOpenings() {
  var ctx = rs_context_();
  return { mode: rs_config_(ctx).bookingMode, list: rs_listPeriods_(ctx, 'OPENINGS') };
}

function adminAddOpening(start, end, memo) {
  var r = rs_addPeriod_('OPENINGS', start, end, memo);
  return r.ok ? { ok: true, openings: adminListOpenings() } : r;
}

function adminDeleteOpening(rowIndex, start, end) {
  var r = rs_deletePeriod_('OPENINGS', rowIndex, start, end);
  return r.ok ? { ok: true, openings: adminListOpenings() } : r;
}

function adminGetSettings() {
  var ctx = rs_context_();
  var raw = rs_settingsRaw_(ctx);
  var desc = {};
  rs_readTable_(ctx, 'SETTINGS').rows.forEach(function (r) { desc[String(r.key).trim()] = String(r.description || ''); });
  return RS_Defaults.SETTINGS.map(function (s) {
    return {
      key: s.key,
      value: Object.prototype.hasOwnProperty.call(raw, s.key) ? raw[s.key] : s.value,
      description: desc[s.key] || s.description
    };
  });
}

/**
 * Save settings. changes = { key: value }. All values are validated first; nothing is
 * written if any value is invalid. Returns { ok, errors? }.
 */
function adminSaveSettings(changes) {
  var errors = [];
  var clean = {};
  Object.keys(changes || {}).forEach(function (key) {
    var r = RS_Settings.validate(key, changes[key]);
    if (r.ok) clean[key] = r.value;
    else errors.push(r.error);
  });
  if (errors.length) return { ok: false, errors: errors };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ctx = rs_context_();
    var t = rs_readTable_(ctx, 'SETTINGS');
    var rowOf = {};
    t.rows.forEach(function (r) { rowOf[String(r.key).trim()] = r.rowIndex; });
    var defs = {};
    RS_Defaults.SETTINGS.forEach(function (s) { defs[s.key] = s; });
    Object.keys(clean).forEach(function (key) {
      if (rowOf[key]) t.sheet.getRange(rowOf[key], t.cols.value).setValue(clean[key]);
      else rs_appendRow_(ctx, 'SETTINGS', { key: key, value: clean[key], description: defs[key] ? defs[key].description : '' });
    });
    rs_invalidate_(ctx, 'SETTINGS');
    rs_log_(ctx, '', 'settings', RS_Defaults.PATH.ADMIN, 'ok: ' + Object.keys(clean).join(', '));
    return { ok: true, settings: adminGetSettings() };
  } finally {
    lock.releaseLock();
  }
}
