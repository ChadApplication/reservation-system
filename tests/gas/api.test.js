'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createEnv, plain } = require('./helpers/gasenv.js');

// Tuesday 2026-12-08 is the first bookable day (now = Mon 2026-12-07 09:00 KST, min lead 1).
const DAY = { start: '2026-12-08T00:00:00+09:00', end: '2026-12-09T00:00:00+09:00' };

function request(overrides) {
  return {
    action: 'request', ...DAY, name: 'Alice Kim', email: 'alice@example.com', purpose: 'Thesis meeting',
    extra: {}, lang: 'ko', website: '', ...overrides
  };
}

test('api: normal request writes a 대기 row, locks the slot and sends receipt + owner alert', () => {
  const env = createEnv();
  const res = env.post(request());
  assert.equal(res.ok, true);
  assert.match(res.id, /^R20261207-[0-9A-Z]{6}$/);

  const rows = env.reservations();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, res.id);
  assert.equal(rows[0]['상태'], '대기');
  assert.equal(rows[0]['시작'], DAY.start);
  assert.equal(rows[0]['끝'], DAY.end);
  assert.equal(rows[0]['종일'], true);
  assert.equal(rows[0]['언어'], 'ko');
  assert.equal(rows[0]['접수시각'], '2026-12-07T09:00:00+09:00');

  assert.equal(env.mail.sent.length, 2);
  const [receipt, alert] = env.mail.sent;
  assert.equal(receipt.to, 'alice@example.com');
  assert.match(receipt.subject, /예약 신청을 받았습니다/);
  assert.match(receipt.body, /2026-12-08 \(화\)/);
  assert.equal(alert.to, 'owner@example.com');
  assert.equal(alert.replyTo, 'alice@example.com');
  assert.ok(alert.body.includes(`action=confirm&id=${res.id}&t=${env.token(res.id, 'confirm')}`));
  assert.ok(alert.body.includes(`action=reject&id=${res.id}&t=${env.token(res.id, 'reject')}`));

  const av = env.get({ action: 'availability', from: '2026-12-08', to: '2026-12-08' });
  assert.equal(av.slots[0].status, 'pending');
  assert.equal(env.lock.held, false, 'lock released');
});

test('api: two concurrent requests for one slot -> exactly one succeeds, the other gets taken', () => {
  const env = createEnv();
  let second;
  // The second execution runs while the first is waiting for the lock (after its pre-check).
  env.lock.beforeAcquire = () => { second = env.post(request({ name: 'Bob', email: 'bob@example.com' })); };
  const first = env.post(request());
  assert.equal(second.ok, true);
  assert.equal(first.ok, false);
  assert.equal(first.code, 'taken');
  assert.equal(env.reservations().length, 1);
  assert.equal(env.reservations()[0]['이름'], 'Bob');
  assert.equal(env.mail.sent.filter((m) => m.to === 'alice@example.com').length, 0);
});

test('api: request for an already pending slot is taken (pre-check)', () => {
  const env = createEnv();
  assert.equal(env.post(request()).ok, true);
  const res = env.post(request({ email: 'carol@example.com' }));
  assert.deepEqual([res.ok, res.code], [false, 'taken']);
});

test('api: honeypot filled -> spam, no row, no mail', () => {
  const env = createEnv();
  const res = env.post(request({ website: 'http://buy.example' }));
  assert.deepEqual([res.ok, res.code], [false, 'spam']);
  assert.equal(env.reservations().length, 0);
  assert.equal(env.mail.sent.length, 0);
  assert.ok(env.logRows().some((l) => l['결과'].startsWith('spam')));
});

test('api: daily limit per email exceeded -> limit', () => {
  const env = createEnv({ settings: { daily_limit_per_email: '2' } });
  assert.equal(env.post(request({ ...DAY })).ok, true);
  assert.equal(env.post(request({ start: '2026-12-09T00:00:00+09:00', end: '2026-12-10T00:00:00+09:00' })).ok, true);
  const res = env.post(request({ email: 'ALICE@example.com', start: '2026-12-10T00:00:00+09:00', end: '2026-12-11T00:00:00+09:00' }));
  assert.deepEqual([res.ok, res.code], [false, 'limit']);
  assert.equal(env.reservations().length, 2);
});

test('api: blocked slot -> closed and shown as blocked', () => {
  const env = createEnv();
  env.sheet('막음').appendRow(['2026-12-08', '', 'conference']);
  const res = env.post(request());
  assert.deepEqual([res.ok, res.code], [false, 'closed']);
  const av = env.get({ action: 'availability', from: '2026-12-08', to: '2026-12-09' });
  assert.deepEqual(av.slots.map((s) => s.status), ['blocked', 'free']);
});

test('api: closed slot (weekend, inside min lead, beyond horizon) -> closed', () => {
  const env = createEnv();
  const sat = env.post(request({ start: '2026-12-12T00:00:00+09:00', end: '2026-12-13T00:00:00+09:00' }));
  const today = env.post(request({ start: '2026-12-07T00:00:00+09:00', end: '2026-12-08T00:00:00+09:00' }));
  const far = env.post(request({ start: '2027-03-01T00:00:00+09:00', end: '2027-03-02T00:00:00+09:00' }));
  for (const r of [sat, today, far]) assert.deepEqual([r.ok, r.code], [false, 'closed']);
  assert.equal(env.reservations().length, 0);
});

test('api: invalid inputs -> invalid with field', () => {
  const env = createEnv({ settings: { field_phone: 'required' } });
  assert.equal(env.post('not json').code, 'invalid');
  assert.equal(env.post(request({ email: 'bad' })).field, 'email');
  assert.equal(env.post(request()).field, 'phone');
  assert.equal(env.post(request({ extra: { phone: '010-1234' }, start: '2026-12-08T10:00:00+09:00' })).code, 'invalid');
  assert.equal(env.post(request({ extra: { phone: '010-1234' } })).ok, true);
  assert.equal(JSON.parse(env.reservations()[0]['추가항목(JSON)']).phone, '010-1234');
});

test('api: user text starting with = is stored as text, not a formula', () => {
  const env = createEnv();
  const res = env.post(request({ name: '=IMPORTXML("http://x")' }));
  assert.equal(res.ok, true);
  // The fake strips the leading apostrophe exactly like Sheets displays it.
  assert.equal(env.reservations()[0]['이름'], '=IMPORTXML("http://x")');
  const nameCol = env.sheet('예약').headers().indexOf('이름');
  assert.equal(env.sheet('예약').appended[0][nameCol], '\'=IMPORTXML("http://x")');
});

test('api: availability contains no personal data', () => {
  const env = createEnv({ settings: { slot_mode: 'time' } });
  env.post(request({ start: '2026-12-08T10:00:00+09:00', end: '2026-12-08T11:00:00+09:00', name: 'Secret Name', email: 'secret@example.com', purpose: 'Secret purpose' }));
  const id = env.reservations()[0].id;
  env.pub.performAction(id, 'confirm', env.token(id, 'confirm'));
  env.post(request({ start: '2026-12-08T11:00:00+09:00', end: '2026-12-08T12:00:00+09:00', name: 'Other', email: 'o@example.com' }));
  const av = env.get({ action: 'availability', from: '2026-12-08', to: '2026-12-08' });
  const text = JSON.stringify(av);
  for (const secret of ['Secret', 'secret@', 'Other', 'o@example.com', id, 'R2026']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(Object.keys(av).sort(), ['mode', 'ok', 'slots', 'tz']);
  for (const s of av.slots) assert.deepEqual(Object.keys(s).sort(), ['allDay', 'end', 'start', 'status']);
  assert.deepEqual(av.slots.slice(0, 3).map((s) => s.status), ['booked', 'pending', 'free']);
});

test('api: config response follows the contract', () => {
  const env = createEnv({ settings: { field_phone: 'required', field_memo: 'optional' } });
  const cfg = env.get({ action: 'config' });
  assert.deepEqual(plain(cfg), {
    ok: true, tz: 'Asia/Seoul', mode: 'day', defaultLang: 'en',
    fields: [{ key: 'phone', required: true }, { key: 'memo', required: false }],
    horizonDays: 60, minLeadDays: 1
  });
});

test('api: unknown action and bad range return JSON errors', () => {
  const env = createEnv();
  assert.deepEqual(plain(env.get({ action: 'nope' })), { ok: false, code: 'invalid', message: 'Unknown action.' });
  assert.equal(env.get({ action: 'availability', from: '2026-12-31', to: '2026-12-01' }).code, 'invalid');
});

test('api: mail quota error is logged, request still recorded', () => {
  const env = createEnv();
  env.mail.failWith = 'Service invoked too many times for one day: email.';
  const res = env.post(request());
  assert.equal(res.ok, true);
  assert.equal(env.reservations().length, 1);
  const errors = env.logRows().filter((l) => l['결과'].startsWith('error'));
  assert.equal(errors.length, 2);
  assert.match(errors[0]['결과'], /100 recipients\/day/);
});

test('api: changing tz to Asia/Shanghai shows the same booking one hour earlier', () => {
  const env = createEnv({ settings: { slot_mode: 'time', open_hours: '09:00-17:00' } });
  env.post(request({ start: '2026-12-08T10:00:00+09:00', end: '2026-12-08T11:00:00+09:00' }));
  env.setSettings({ timezone: 'Asia/Shanghai' });
  const av = env.get({ action: 'availability', from: '2026-12-08', to: '2026-12-08' });
  assert.equal(av.tz, 'Asia/Shanghai');
  const pending = av.slots.filter((s) => s.status === 'pending');
  assert.deepEqual(pending.map((s) => s.start), ['2026-12-08T09:00:00+08:00']);
});

test('api: Apps Script files load in any order (reverse order works)', () => {
  const env = createEnv({ reverse: true });
  assert.equal(env.post(request()).ok, true);
});
