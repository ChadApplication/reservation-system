/**
 * Public web app (executeAs USER_DEPLOYING, access ANYONE_ANONYMOUS).
 *   GET  ?action=availability&from&to   -> JSON slots (no personal data)
 *   GET  ?action=config                 -> JSON page config
 *   GET  ?action=confirm|reject|cancel&id&t -> confirmation page (changes nothing)
 *   POST text/plain JSON {action:"request", ...} -> JSON {ok, id} | {ok:false, code, message}
 *   performAction(id, action, token)    -> called by the page button via google.script.run
 */

var RS_PROJECT = 'public';

function rs_json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.action === 'availability') return rs_json_(rs_availability_(p));
    if (p.action === 'config') return rs_json_(rs_publicConfig_());
    if (p.action === 'confirm' || p.action === 'reject' || p.action === 'cancel') return rs_actionPageOutput_(p);
    return rs_json_({ ok: false, code: 'invalid', message: 'Unknown action.' });
  } catch (err) {
    rs_safeLog_('doGet', String(err && err.stack ? err.stack : err));
    return rs_json_({ ok: false, code: 'error', message: 'Unexpected server error.' });
  }
}

function rs_safeLog_(action, result) {
  try { rs_log_(rs_context_(), '', action, '', 'error: ' + result); } catch (err) { /* ignore */ }
}

function rs_publicConfig_() {
  var cfg = rs_config_(rs_context_());
  return {
    ok: true,
    tz: cfg.tz,
    mode: cfg.mode,
    defaultLang: cfg.defaultLang,
    fields: cfg.fields,
    horizonDays: cfg.horizonDays,
    minLeadDays: cfg.minLeadDays
  };
}

function rs_availability_(p) {
  var range = RS_Availability.checkRange(p.from, p.to);
  if (!range.ok) return range;
  var ctx = rs_context_();
  var cfg = rs_config_(ctx);
  return {
    ok: true,
    tz: cfg.tz,
    mode: cfg.mode,
    slots: RS_Availability.compute(cfg, range.from, range.to, ctx.now, rs_busy_(ctx))
  };
}

/**
 * Check a validated request against the sheet: overlap (blocked -> closed,
 * pending/confirmed -> taken) and the per-email daily limit.
 */
function rs_checkRequest_(ctx, value, slot) {
  var cfg = rs_config_(ctx);
  var busy = rs_busy_(ctx);
  if (RS_Overlap.findConflict(slot.startMs, slot.endMs, busy.blocked) ||
      (cfg.bookingMode === 'open' && !RS_Overlap.coveredBy(slot.startMs, slot.endMs, busy.open))) {
    return { ok: false, code: 'closed', message: 'This time is not available.' };
  }
  if (RS_Overlap.findConflict(slot.startMs, slot.endMs, busy.booked) ||
      RS_Overlap.findConflict(slot.startMs, slot.endMs, busy.pending)) {
    return { ok: false, code: 'taken', message: 'Sorry, this time has just been taken. Please choose another time.' };
  }
  if (RS_RateLimit.exceeded(rs_reservations_(ctx), value.email, cfg.tz, ctx.now, cfg.dailyLimit)) {
    return { ok: false, code: 'limit', message: 'The daily request limit for this email address has been reached.' };
  }
  return { ok: true };
}

function doPost(e) {
  try {
    var body;
    try {
      body = JSON.parse((e && e.postData && e.postData.contents) || '');
    } catch (parseErr) {
      return rs_json_({ ok: false, code: 'invalid', message: 'Body must be JSON.' });
    }
    var ctx = rs_context_();
    var cfg = rs_config_(ctx);

    var v = RS_Validation.validateRequest(body, cfg);
    if (!v.ok) {
      if (v.code === 'spam') rs_log_(ctx, '', 'request', RS_Defaults.PATH.REQUESTER, 'spam: honeypot filled');
      return rs_json_(v);
    }
    var found = RS_Slots.findSlot(cfg, v.value.start, v.value.end, ctx.now);
    if (!found.ok) return rs_json_(found);

    // Cheap pre-check outside the lock (most rejections end here).
    var pre = rs_checkRequest_(ctx, v.value, found.slot);
    if (!pre.ok) return rs_json_(pre);

    var lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) {
      return rs_json_({ ok: false, code: 'error', message: 'The server is busy. Please try again.' });
    }
    var id;
    var record;
    try {
      // Re-read everything inside the lock and check again right before appending.
      ctx = rs_context_();
      var again = rs_checkRequest_(ctx, v.value, found.slot);
      if (!again.ok) return rs_json_(again);

      var existing = {};
      rs_reservations_(ctx).forEach(function (r) { existing[r.id] = true; });
      do { id = RS_Ids.makeId(ctx.now, cfg.tz); } while (existing[id]);

      record = {
        id: id,
        createdAt: RS_Tz.toIso(ctx.now, cfg.tz),
        start: found.slot.start,
        end: found.slot.end,
        allDay: found.slot.allDay,
        name: v.value.name,
        email: v.value.email,
        purpose: v.value.purpose,
        extra: JSON.stringify(v.value.extra),
        lang: v.value.lang,
        status: RS_Defaults.STATUS.PENDING,
        processedAt: '',
        path: '',
        eventId: '',
        memo: ''
      };
      rs_appendReservation_(ctx, record);
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }

    rs_log_(ctx, id, 'request', RS_Defaults.PATH.REQUESTER, 'ok: ' + RS_Defaults.STATUS.PENDING);
    rs_requestMails_(ctx, id);
    return rs_json_({ ok: true, id: id });
  } catch (err) {
    rs_safeLog_('doPost', String(err && err.stack ? err.stack : err));
    return rs_json_({ ok: false, code: 'error', message: 'Unexpected server error.' });
  }
}

/** Receipt to the requester (their language) and alert to the owner (Korean, with links). */
function rs_requestMails_(ctx, id) {
  var r = rs_findReservation_(ctx, id);
  if (!r) return;
  rs_sendTemplate_(ctx, r.email, 'received', r.lang, rs_mailVars_(ctx, r, r.lang), { path: RS_Defaults.PATH.REQUESTER });
  var vars = rs_mailVars_(ctx, r, 'ko');
  vars.confirm_link = rs_actionLink_(ctx, id, 'confirm');
  vars.reject_link = rs_actionLink_(ctx, id, 'reject');
  rs_sendTemplate_(ctx, rs_ownerEmail_(ctx), 'alert', 'ko', vars, { path: RS_Defaults.PATH.REQUESTER, replyTo: r.email });
}

/** GET confirmation page. Verifies the token before showing anything; changes nothing. */
function rs_actionPageOutput_(p) {
  var html = rs_actionPageHtml_(p);
  return HtmlService.createHtmlOutput(html)
    .setTitle('Booking')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function rs_actionPageHtml_(p) {
  var action = p.action;
  var ctx = rs_context_();
  var r = rs_findReservation_(ctx, p.id);
  var lang = action === 'cancel' ? (r ? r.lang : 'en') : 'ko';
  if (!r || !rs_verifyToken_(String(p.id), action, p.t)) return RS_Pages.invalidPage(lang);
  var cfg = rs_config_(ctx);
  var when = RS_Template.describeSlot(r.startMs, r.endMs, r.allDay, cfg.tz, lang);
  var summary = { date: when.date, time: when.time, name: r.name, purpose: r.purpose };
  var tr = RS_State.transition(r.status, action);
  if (!tr.ok || tr.noop) return RS_Pages.alreadyPage(lang, action, r.status, summary, true);
  return RS_Pages.actionPage(lang, action, r.id, String(p.t), summary, true);
}

/**
 * Called from the confirmation page button. Requires a valid token.
 * confirm/reject come from the owner's alert mail (path 메일); cancel comes from the
 * requester's confirmation mail (path 예약자).
 */
function performAction(id, action, token) {
  if (RS_State.ACTIONS.indexOf(action) < 0 || !rs_verifyToken_(String(id), action, token)) {
    return { ok: false, code: 'invalid_token', message: 'This link is not valid.' };
  }
  var path = action === 'cancel' ? RS_Defaults.PATH.REQUESTER : RS_Defaults.PATH.MAIL;
  return rs_performActionCore_(String(id), action, path);
}
