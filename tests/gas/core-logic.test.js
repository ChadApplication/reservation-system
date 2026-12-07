'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const Overlap = require('../../gas/core/overlap.js');
const State = require('../../gas/core/state.js');
const Token = require('../../gas/core/token.js');
const Template = require('../../gas/core/template.js');
const Defaults = require('../../gas/core/defaults.js');
const Validation = require('../../gas/core/validation.js');
const RateLimit = require('../../gas/core/ratelimit.js');
const Settings = require('../../gas/core/settings.js');
const Ids = require('../../gas/core/ids.js');
const Tz = require('../../gas/core/timezone.js');

const hmacHex = (m, s) => crypto.createHmac('sha256', s).update(m).digest('hex');
const T = (s) => Date.parse(s);

// ---------- overlap ----------

test('overlap: touching edges are allowed', () => {
  assert.equal(Overlap.overlaps(T('2026-12-08T10:00+09:00'), T('2026-12-08T11:00+09:00'), T('2026-12-08T11:00+09:00'), T('2026-12-08T12:00+09:00')), false);
  assert.equal(Overlap.overlaps(T('2026-12-08T11:00+09:00'), T('2026-12-08T12:00+09:00'), T('2026-12-08T10:00+09:00'), T('2026-12-08T11:00+09:00')), false);
});

test('overlap: a one-minute overlap is rejected', () => {
  assert.equal(Overlap.overlaps(T('2026-12-08T10:00+09:00'), T('2026-12-08T11:01+09:00'), T('2026-12-08T11:00+09:00'), T('2026-12-08T12:00+09:00')), true);
  const hit = Overlap.findConflict(T('2026-12-08T10:59+09:00'), T('2026-12-08T12:00+09:00'), [{ startMs: T('2026-12-08T10:00+09:00'), endMs: T('2026-12-08T11:00+09:00') }]);
  assert.ok(hit);
});

test('overlap: an all-day block covers time slots inside that day only', () => {
  const day = [{ startMs: T('2026-12-08T00:00+09:00'), endMs: T('2026-12-09T00:00+09:00') }];
  assert.ok(Overlap.findConflict(T('2026-12-08T16:00+09:00'), T('2026-12-08T17:00+09:00'), day));
  assert.equal(Overlap.findConflict(T('2026-12-09T00:00+09:00'), T('2026-12-09T01:00+09:00'), day), null);
});

// ---------- state ----------

test('state: allowed transitions', () => {
  assert.deepEqual(State.transition('대기', 'confirm'), { ok: true, from: '대기', to: '확정' });
  assert.deepEqual(State.transition('대기', 'reject'), { ok: true, from: '대기', to: '거절' });
  assert.deepEqual(State.transition('확정', 'cancel'), { ok: true, from: '확정', to: '취소' });
  assert.deepEqual(State.transition('대기', 'cancel'), { ok: true, from: '대기', to: '취소' });
});

test('state: forbidden transitions', () => {
  for (const [from, action] of [['거절', 'confirm'], ['취소', 'confirm'], ['확정', 'reject'], ['취소', 'reject'], ['거절', 'cancel'], ['', 'confirm']]) {
    const r = State.transition(from, action);
    assert.equal(r.ok, false, `${from} ${action}`);
    assert.equal(r.code, 'forbidden');
  }
  assert.equal(State.transition('대기', 'delete').code, 'unknown_action');
});

test('state: repeating an action is a no-op', () => {
  assert.deepEqual(State.transition('확정', 'confirm'), { ok: true, noop: true, from: '확정', to: '확정' });
  assert.equal(State.transition('거절', 'reject').noop, true);
  assert.equal(State.transition('취소', 'cancel').noop, true);
});

test('state: sheet status values map to actions', () => {
  assert.equal(State.actionForStatus('확정'), 'confirm');
  assert.equal(State.actionForStatus('거절'), 'reject');
  assert.equal(State.actionForStatus('취소'), 'cancel');
  assert.equal(State.actionForStatus('대기'), null);
  assert.equal(State.actionForStatus('anything'), null);
});

// ---------- token ----------

test('token: valid token verifies', () => {
  const t = Token.sign('s3cret', 'R1', 'confirm', hmacHex);
  assert.match(t, /^[0-9a-f]{64}$/);
  assert.equal(Token.verify('s3cret', 'R1', 'confirm', t, hmacHex), true);
});

test('token: forged, other id, other action and other secret are rejected', () => {
  const t = Token.sign('s3cret', 'R1', 'confirm', hmacHex);
  const forged = (t[0] === 'a' ? 'b' : 'a') + t.slice(1);
  assert.equal(Token.verify('s3cret', 'R1', 'confirm', forged, hmacHex), false);
  assert.equal(Token.verify('s3cret', 'R2', 'confirm', t, hmacHex), false);
  assert.equal(Token.verify('s3cret', 'R1', 'reject', t, hmacHex), false);
  assert.equal(Token.verify('s3cret', 'R1', 'cancel', t, hmacHex), false);
  assert.equal(Token.verify('other', 'R1', 'confirm', t, hmacHex), false);
  assert.equal(Token.verify('s3cret', 'R1', 'confirm', '', hmacHex), false);
  assert.equal(Token.verify('s3cret', 'R1', 'confirm', undefined, hmacHex), false);
  assert.equal(Token.verify('', 'R1', 'confirm', t, hmacHex), false);
});

test('token: Apps Script signed bytes convert to the same hex as node:crypto', () => {
  const buf = crypto.createHmac('sha256', 'k').update('m').digest();
  const signed = Array.from(buf, (b) => (b > 127 ? b - 256 : b));
  assert.equal(Token.bytesToHex(signed), buf.toString('hex'));
});

// ---------- templates ----------

test('templates: every requester kind exists in en/ko/zh with matching placeholders', () => {
  for (const kind of Defaults.REQUESTER_KINDS) {
    const sets = Defaults.LANGS.map((lang) => {
      const t = Defaults.TEMPLATES.find((x) => x.kind === kind && x.lang === lang);
      assert.ok(t, `missing ${kind}/${lang}`);
      assert.ok(t.subject && t.body);
      return Template.placeholders(t).join(',');
    });
    assert.equal(new Set(sets).size, 1, `${kind} placeholders differ: ${sets.join(' | ')}`);
    for (const p of ['name', 'date', 'time', 'purpose']) assert.ok(sets[0].split(',').includes(p), `${kind} lacks {${p}}`);
  }
  for (const kind of ['confirmed', 'rejected', 'cancelled']) {
    const t = Defaults.TEMPLATES.find((x) => x.kind === kind && x.lang === 'en');
    assert.ok(Template.placeholders(t).includes('link'), `${kind} lacks {link}`);
  }
});

test('templates: owner kinds exist in Korean; alert carries confirm and reject links', () => {
  for (const kind of Defaults.OWNER_KINDS) assert.ok(Defaults.TEMPLATES.find((x) => x.kind === kind && x.lang === 'ko'), kind);
  const alert = Defaults.TEMPLATES.find((x) => x.kind === 'alert');
  assert.ok(Template.placeholders(alert).includes('confirm_link'));
  assert.ok(Template.placeholders(alert).includes('reject_link'));
});

test('templates: missing language falls back to en, then to built-in defaults', () => {
  const sheet = [
    { kind: 'received', lang: 'en', subject: 'EN {name}', body: 'Body {name}' },
    { kind: 'received', lang: 'ko', subject: 'KO {name}', body: '본문 {name}' }
  ];
  assert.equal(Template.pick(sheet, 'received', 'ko').template.subject, 'KO {name}');
  const zh = Template.pick(sheet, 'received', 'zh');
  assert.equal(zh.template.subject, 'EN {name}');
  assert.equal(zh.fallback, true);
  const fromDefaults = Template.pick([], 'confirmed', 'zh');
  assert.equal(fromDefaults.template.lang, 'zh');
  const blankRow = Template.pick([{ kind: 'rejected', lang: 'ko', subject: '', body: '' }], 'rejected', 'ko');
  assert.equal(blankRow.template.subject, Defaults.TEMPLATES.find((x) => x.kind === 'rejected' && x.lang === 'ko').subject);
});

test('templates: fill replaces known placeholders and leaves unknown ones', () => {
  assert.equal(Template.fill('Hi {name}, {date} {unknown}', { name: 'A', date: 'D' }), 'Hi A, D {unknown}');
  assert.equal(Template.fill('{name}{name}', { name: '$&' }), '$&$&');
});

test('templates: date/time text per language', () => {
  const s = T('2026-12-08T10:00:00+09:00');
  const e = T('2026-12-08T11:00:00+09:00');
  assert.deepEqual(Template.describeSlot(s, e, false, 'Asia/Seoul', 'en'), { date: '2026-12-08 (Tue)', time: '10:00–11:00 (Asia/Seoul)' });
  assert.deepEqual(Template.describeSlot(s, e, false, 'Asia/Seoul', 'ko'), { date: '2026-12-08 (화)', time: '10:00–11:00 (Asia/Seoul)' });
  const d0 = T('2026-12-08T00:00:00+09:00');
  const d1 = T('2026-12-09T00:00:00+09:00');
  assert.deepEqual(Template.describeSlot(d0, d1, true, 'Asia/Seoul', 'zh'), { date: '2026-12-08 (周二)', time: '全天' });
});

// ---------- validation ----------

const CFG = Settings.normalize({ field_phone: 'required', field_memo: 'optional' });
const GOOD = { action: 'request', start: 'a', end: 'b', name: ' Alice ', email: 'alice@example.com', purpose: 'Talk', extra: { phone: '010', memo: 'm', evil: 'x' }, lang: 'ko', website: '' };

test('validation: good request is cleaned, unknown extra keys dropped', () => {
  const r = Validation.validateRequest(GOOD, CFG);
  assert.equal(r.ok, true);
  assert.equal(r.value.name, 'Alice');
  assert.deepEqual(r.value.extra, { phone: '010', memo: 'm' });
  assert.equal(r.value.lang, 'ko');
});

test('validation: honeypot, missing fields, bad email, too long, required extra', () => {
  assert.equal(Validation.validateRequest({ ...GOOD, website: 'http://spam' }, CFG).code, 'spam');
  assert.equal(Validation.validateRequest({ ...GOOD, name: '  ' }, CFG).field, 'name');
  assert.equal(Validation.validateRequest({ ...GOOD, email: 'nope' }, CFG).field, 'email');
  assert.equal(Validation.validateRequest({ ...GOOD, purpose: 'x'.repeat(2001) }, CFG).field, 'purpose');
  assert.equal(Validation.validateRequest({ ...GOOD, extra: { memo: 'm' } }, CFG).field, 'phone');
  assert.equal(Validation.validateRequest({ ...GOOD, action: 'other' }, CFG).code, 'invalid');
  assert.equal(Validation.validateRequest(null, CFG).code, 'invalid');
  assert.equal(Validation.validateRequest({ ...GOOD, lang: 'fr' }, CFG).value.lang, 'en');
});

test('validation: spreadsheet formula injection is neutralised', () => {
  assert.equal(Validation.sheetSafe('=HYPERLINK("x")'), '\'=HYPERLINK("x")');
  assert.equal(Validation.sheetSafe('+1'), "'+1");
  assert.equal(Validation.sheetSafe('Alice'), 'Alice');
});

// ---------- rate limit ----------

test('rate limit: counts today (local tz) per email, case-insensitive', () => {
  const now = T('2026-12-07T09:00:00+09:00');
  const entries = [
    { email: 'A@x.com', createdAtMs: T('2026-12-07T00:30:00+09:00') },
    { email: 'a@x.com', createdAtMs: T('2026-12-07T08:00:00+09:00') },
    { email: 'a@x.com', createdAtMs: T('2026-12-06T23:59:00+09:00') },
    { email: 'b@x.com', createdAtMs: T('2026-12-07T08:00:00+09:00') }
  ];
  assert.equal(RateLimit.countToday(entries, 'a@X.com', 'Asia/Seoul', now), 2);
  assert.equal(RateLimit.exceeded(entries, 'a@x.com', 'Asia/Seoul', now, 3), false);
  assert.equal(RateLimit.exceeded(entries, 'a@x.com', 'Asia/Seoul', now, 2), true);
});

// ---------- settings ----------

test('settings: timezone names and numeric ranges are validated', () => {
  assert.equal(Settings.validate('timezone', 'Asia/Shanghai').ok, true);
  assert.equal(Settings.validate('timezone', 'Mars/Base').ok, false);
  assert.equal(Settings.validate('slot_minutes', '10').ok, false);
  assert.equal(Settings.validate('slot_minutes', '30').ok, true);
  assert.equal(Settings.validate('horizon_days', '0').ok, false);
  assert.equal(Settings.validate('horizon_days', '1.5').ok, false);
  assert.equal(Settings.validate('min_lead_days', '0').ok, true);
  assert.equal(Settings.validate('daily_limit_per_email', '51').ok, false);
  assert.equal(Settings.validate('open_hours', '17:00-10:00').ok, false);
  assert.equal(Settings.validate('open_days', 'mon, fri').value, 'MON,FRI');
  assert.equal(Settings.validate('open_days', 'MON,FUNDAY').ok, false);
  assert.equal(Settings.validate('webapp_url', 'http://x').ok, false);
  assert.equal(Settings.validate('nope', 'x').ok, false);
});

test('settings: invalid sheet values fall back to defaults with a warning', () => {
  const c = Settings.normalize({ timezone: 'Bad/Zone', slot_minutes: 60, horizon_days: 'abc' });
  assert.equal(c.tz, 'Asia/Seoul');
  assert.equal(c.slotMinutes, 60);
  assert.equal(c.horizonDays, 60);
  assert.equal(c.warnings.length, 2);
  assert.deepEqual(Settings.normalize({ field_affiliation: 'optional' }).fields, [{ key: 'affiliation', required: false }]);
});

// ---------- ids / tz helpers ----------

test('ids: format and local date', () => {
  const id = Ids.makeId(T('2026-12-07T23:30:00Z'), 'Asia/Seoul');
  assert.match(id, /^R20261208-[0-9A-Z]{6}$/);
  assert.equal(Ids.isWellFormed(id), true);
});

test('timezone: validity, ISO parse/format, flexible owner input', () => {
  assert.equal(Tz.isValidTimeZone('Asia/Seoul'), true);
  assert.equal(Tz.isValidTimeZone('Nowhere/City'), false);
  assert.equal(Tz.parseIso('2026-12-08T10:00:00+09:00'), T('2026-12-08T01:00:00Z'));
  assert.equal(Tz.parseIso('2026-12-08'), null);
  assert.equal(Tz.parseFlexible('2026-12-24', 'Asia/Seoul').instant, T('2026-12-24T00:00:00+09:00'));
  assert.equal(Tz.parseFlexible('2026-12-24 14:30', 'Asia/Shanghai').instant, T('2026-12-24T14:30:00+08:00'));
  assert.equal(Tz.parseFlexible('24/12/2026', 'Asia/Seoul'), null);
});
