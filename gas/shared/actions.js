/**
 * The ONE action path for confirm / reject / cancel, used by all entry points:
 * email link page (performAction), sheet status edit (onStatusEdit) and admin page (adminAction).
 * Order: state -> mail -> calendar -> log. Idempotent: the status is written under the
 * script lock before any mail, so a repeated action finds the target status and is a no-op.
 */

function rs_secret_() {
  var s = PropertiesService.getScriptProperties().getProperty('HMAC_SECRET');
  if (!s) throw new Error('HMAC_SECRET is not set. Run setup() (public) or setupAdmin() (admin).');
  return s;
}

function rs_hmacHex_(message, secret) {
  return RS_Token.bytesToHex(Utilities.computeHmacSha256Signature(message, secret));
}

function rs_signToken_(id, action) {
  return RS_Token.sign(rs_secret_(), id, action, rs_hmacHex_);
}

function rs_verifyToken_(id, action, token) {
  try {
    return RS_Token.verify(rs_secret_(), id, action, token, rs_hmacHex_);
  } catch (err) {
    return false;
  }
}

/** Public web app URL used in email links. Admin must have webapp_url set in 설정. */
function rs_webappUrl_(ctx) {
  var cfg = rs_config_(ctx);
  if (cfg.webappUrl) return cfg.webappUrl;
  if (typeof RS_PROJECT !== 'undefined' && RS_PROJECT === 'public') {
    try { return ScriptApp.getService().getUrl() || ''; } catch (err) { return ''; }
  }
  return '';
}

function rs_actionLink_(ctx, id, action) {
  var base = rs_webappUrl_(ctx);
  if (!base) {
    rs_log_(ctx, id, 'link:' + action, '', 'warning: webapp_url is empty, email link omitted');
    return '';
  }
  return base + (base.indexOf('?') >= 0 ? '&' : '?') + 'action=' + action +
    '&id=' + encodeURIComponent(id) + '&t=' + rs_signToken_(id, action);
}

/** Mails for a completed transition. */
function rs_actionMails_(ctx, r, action, path) {
  var P = RS_Defaults.PATH;
  var vars = rs_mailVars_(ctx, r, r.lang);
  if (action === 'confirm') {
    vars.link = rs_actionLink_(ctx, r.id, 'cancel');
    rs_sendTemplate_(ctx, r.email, 'confirmed', r.lang, vars, { path: path });
  } else if (action === 'reject') {
    rs_sendTemplate_(ctx, r.email, 'rejected', r.lang, vars, { path: path });
  } else if (action === 'cancel') {
    rs_sendTemplate_(ctx, r.email, 'cancelled', r.lang, vars, { path: path });
    if (path === P.REQUESTER) {
      rs_sendTemplate_(ctx, rs_ownerEmail_(ctx), 'requester_cancelled', 'ko', rs_mailVars_(ctx, r, 'ko'),
        { path: path, replyTo: r.email });
    }
  }
}

/**
 * Perform an action. opts.previousStatus overrides the status read from the row (sheet
 * edits: the cell already shows the new value); opts.revertTo restores the cell when the
 * transition is not allowed.
 * Returns { ok, noop?, status, code?, message?, warnings? } — plain data (google.script.run safe).
 */
function rs_performActionCore_(id, action, path, opts) {
  opts = opts || {};
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    return { ok: false, code: 'busy', message: 'Another update is running. Please try again.' };
  }
  try {
    var ctx = rs_context_();
    var r = rs_findReservation_(ctx, id);
    if (!r) {
      rs_log_(ctx, id, action, path, 'not_found');
      return { ok: false, code: 'not_found', message: 'Reservation not found.' };
    }
    var current = opts.previousStatus !== undefined ? opts.previousStatus : r.status;
    var tr = RS_State.transition(current, action);
    if (!tr.ok) {
      if (opts.revertTo !== undefined) rs_updateReservation_(ctx, r.rowIndex, { status: opts.revertTo });
      rs_log_(ctx, id, action, path, tr.code + ': status ' + current);
      return { ok: false, code: tr.code, status: current, message: tr.message };
    }
    if (tr.noop) {
      rs_log_(ctx, id, action, path, 'noop: already ' + current);
      return { ok: true, noop: true, status: current };
    }

    // 1. state
    var cfg = rs_config_(ctx);
    rs_updateReservation_(ctx, r.rowIndex, { status: tr.to, processedAt: RS_Tz.toIso(Date.now(), cfg.tz), path: path });
    r.status = tr.to;

    // 2. mail
    rs_actionMails_(ctx, r, action, path);

    // 3. calendar
    var warnings = [];
    if (action === 'confirm') {
      var created = rs_calendarCreate_(ctx, r);
      if (created.eventId) rs_updateReservation_(ctx, r.rowIndex, { eventId: created.eventId });
      if (created.warning) warnings.push(created.warning);
    } else if (r.eventId) {
      var removed = rs_calendarDelete_(ctx, r.eventId);
      rs_updateReservation_(ctx, r.rowIndex, { eventId: '' });
      if (removed.warning) warnings.push(removed.warning);
    }
    warnings.forEach(function (w) { rs_log_(ctx, id, 'calendar', path, 'warning: ' + w); });

    // 4. log
    rs_log_(ctx, id, action, path, 'ok: ' + tr.from + ' -> ' + tr.to);
    return { ok: true, status: tr.to, warnings: warnings };
  } finally {
    lock.releaseLock();
  }
}
