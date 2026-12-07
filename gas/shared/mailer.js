/**
 * Mail sending with templates from the 메일문구 tab (requester language, fallback en,
 * then built-in defaults). Owner mails are Korean. Failures (e.g. the consumer Gmail
 * quota of 100 recipients/day) are written to 처리기록 and never thrown.
 */

function rs_ownerEmail_(ctx) {
  var cfg = rs_config_(ctx);
  if (cfg.ownerEmail) return cfg.ownerEmail;
  try { return Session.getEffectiveUser().getEmail(); } catch (err) { return ''; }
}

function rs_extraText_(extra) {
  var keys = Object.keys(extra || {});
  if (!keys.length) return '-';
  return keys.map(function (k) { return k + ': ' + extra[k]; }).join(', ');
}

/** Placeholder values for a reservation in a language. */
function rs_mailVars_(ctx, r, lang) {
  var cfg = rs_config_(ctx);
  var when = RS_Template.describeSlot(r.startMs, r.endMs, r.allDay, cfg.tz, lang);
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    purpose: r.purpose,
    date: when.date,
    time: when.time,
    lang: r.lang,
    extra: rs_extraText_(r.extra),
    link: cfg.publicUrl || ''
  };
}

/**
 * Send one templated mail. Returns { ok:true } or { ok:false, error }.
 * Every failure is logged with the reservation id.
 */
function rs_sendTemplate_(ctx, to, kind, lang, vars, options) {
  var opts = options || {};
  var id = vars && vars.id;
  if (!to) {
    rs_log_(ctx, id, 'mail:' + kind, opts.path || '', 'error: no recipient address');
    return { ok: false, error: 'no recipient' };
  }
  var picked = RS_Template.pick(rs_templates_(ctx), kind, lang);
  if (!picked) {
    rs_log_(ctx, id, 'mail:' + kind, opts.path || '', 'error: no template for ' + kind);
    return { ok: false, error: 'no template' };
  }
  var message = {
    to: to,
    subject: RS_Template.fill(picked.template.subject, vars),
    body: RS_Template.fill(picked.template.body, vars)
  };
  if (opts.replyTo) message.replyTo = opts.replyTo;
  try {
    MailApp.sendEmail(message);
    return { ok: true, fallback: picked.fallback };
  } catch (err) {
    var text = String(err && err.message ? err.message : err);
    var hint = /quota|limit|too many|하루|한도/i.test(text) ? ' (daily mail quota reached? consumer Gmail allows 100 recipients/day)' : '';
    rs_log_(ctx, id, 'mail:' + kind, opts.path || '', 'error: ' + text + hint);
    return { ok: false, error: text };
  }
}
