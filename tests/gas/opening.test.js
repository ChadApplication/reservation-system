'use strict';
// D-017: booking_mode "open" — only slots that lie fully inside an 열음 period can be booked.
const test = require('node:test');
const assert = require('node:assert/strict');
const Settings = require('../../gas/core/settings.js');
const Availability = require('../../gas/core/availability.js');
const Overlap = require('../../gas/core/overlap.js');
const { createEnv, plain } = require('./helpers/gasenv.js');

const NOW = Date.parse('2026-12-07T09:00:00+09:00');
const t = (d, h) => Date.parse(`2026-12-${d}T${h}:00+09:00`);
const status = (c, from, to, busy) => Availability.compute(c, from, to, NOW, busy).map((s) => s.status);

test('overlap: coveredBy needs the whole interval inside the union of the periods', () => {
  const list = [{ startMs: 10, endMs: 20 }, { startMs: 20, endMs: 30 }, { startMs: 40, endMs: 50 }];
  assert.equal(Overlap.coveredBy(12, 28, list), true, 'touching periods join');
  assert.equal(Overlap.coveredBy(25, 45, list), false, 'gap 30-40');
  assert.equal(Overlap.coveredBy(5, 15, list), false, 'starts before');
  assert.equal(Overlap.coveredBy(40, 50, list), true);
  assert.equal(Overlap.coveredBy(1, 2, []), false);
});

test('settings: booking_mode is block (default) or open', () => {
  assert.equal(Settings.normalize({}).bookingMode, 'block');
  assert.equal(Settings.normalize({ booking_mode: 'open' }).bookingMode, 'open');
  assert.equal(Settings.validate('booking_mode', 'open').ok, true);
  assert.equal(Settings.validate('booking_mode', 'sometimes').ok, false);
  const bad = Settings.normalize({ booking_mode: 'x' });
  assert.equal(bad.bookingMode, 'block');
  assert.equal(bad.warnings.length, 1);
});

test('availability: open mode opens only slots inside openings; blocks and bookings still apply', () => {
  const c = Settings.normalize({ slot_mode: 'time', booking_mode: 'open' });
  const busy = {
    open: [{ startMs: t('08', '00:00'), endMs: t('09', '00:00') }, { startMs: t('09', '14:00'), endMs: t('09', '16:00') }],
    blocked: [{ startMs: t('08', '12:00'), endMs: t('08', '13:00') }],
    booked: [{ startMs: t('09', '14:00'), endMs: t('09', '15:00') }],
    pending: []
  };
  assert.deepEqual(status(c, '2026-12-08', '2026-12-08', busy), ['free', 'free', 'blocked', 'free', 'free', 'free', 'free']);
  assert.deepEqual(status(c, '2026-12-09', '2026-12-09', busy), ['closed', 'closed', 'closed', 'closed', 'booked', 'free', 'closed']);
  assert.ok(status(c, '2026-12-10', '2026-12-10', busy).every((s) => s === 'closed'), 'no opening');
  assert.ok(status(c, '2026-12-12', '2026-12-12', { open: [{ startMs: t('12', '00:00'), endMs: t('13', '00:00') }] }).every((s) => s === 'closed'), 'weekend stays closed');
});

test('availability: block mode ignores openings (unchanged behaviour)', () => {
  const c = Settings.normalize({ slot_mode: 'time' });
  assert.ok(status(c, '2026-12-10', '2026-12-10', { open: [] }).every((s) => s === 'free'));
});

test('availability: day mode opens a day only when the opening covers the whole day', () => {
  const c = Settings.normalize({ booking_mode: 'open' });
  const busy = { open: [{ startMs: t('08', '00:00'), endMs: t('09', '00:00') }, { startMs: t('09', '10:00'), endMs: t('09', '12:00') }] };
  assert.deepEqual(status(c, '2026-12-08', '2026-12-10', busy), ['free', 'closed', 'closed']);
});

test('api: open mode — request inside an opening is accepted, outside is closed', () => {
  const env = createEnv();
  env.setSettings({ booking_mode: 'open' });
  env.sheet('열음').appendRow(['2026-12-08', '', 'office hours']);
  const av = env.get({ action: 'availability', from: '2026-12-08', to: '2026-12-09' });
  assert.deepEqual(av.slots.map((s) => s.status), ['free', 'closed']);
  const out = env.post({ action: 'request', start: '2026-12-09T00:00:00+09:00', end: '2026-12-10T00:00:00+09:00',
    name: 'Alice Kim', email: 'alice@example.com', purpose: 'x', extra: {}, lang: 'ko', website: '' });
  assert.deepEqual([out.ok, out.code], [false, 'closed']);
  const ok = env.post({ action: 'request', start: '2026-12-08T00:00:00+09:00', end: '2026-12-09T00:00:00+09:00',
    name: 'Alice Kim', email: 'alice@example.com', purpose: 'x', extra: {}, lang: 'ko', website: '' });
  assert.equal(ok.ok, true);
});

test('admin: add, list and delete openings; list reports the booking mode', () => {
  const env = createEnv();
  const admin = env.admin();
  assert.equal(plain(admin.adminAddOpening('2026-12-08 14:00', '2026-12-08 16:00', 'afternoon')).ok, true);
  assert.equal(plain(admin.adminAddOpening('2026-12-08 14:00', '', '')).ok, false, 'time needs an end');
  assert.equal(plain(admin.adminAddOpening('08/12/2026', '', '')).ok, false);
  let res = plain(admin.adminListOpenings());
  assert.equal(res.mode, 'block');
  assert.equal(res.list.length, 1);
  assert.equal(res.list[0].memo, 'afternoon');
  assert.equal(plain(admin.adminSaveSettings({ booking_mode: 'open' })).ok, true);
  assert.equal(plain(admin.adminListOpenings()).mode, 'open');
  assert.equal(plain(admin.adminDeleteOpening(res.list[0].rowIndex, 'wrong', '')).ok, false);
  assert.equal(plain(admin.adminDeleteOpening(res.list[0].rowIndex, res.list[0].start, res.list[0].end)).ok, true);
  assert.equal(plain(admin.adminListOpenings()).list.length, 0);
  assert.ok(env.logRows().some((r) => r['동작'] === 'opening-add'));
});

test('missing 열음 tab (sheet set up before v0.2.0): no openings, and the first admin add creates the tab', () => {
  const env = createEnv();
  env.ss.sheets = env.ss.sheets.filter((s) => s.name !== '열음');
  env.setSettings({ booking_mode: 'open' });
  const av = env.get({ action: 'availability', from: '2026-12-08', to: '2026-12-08' });
  assert.deepEqual(av.slots.map((s) => s.status), ['closed']);
  const admin = env.admin();
  assert.equal(plain(admin.adminListOpenings()).list.length, 0);
  assert.equal(plain(admin.adminAddOpening('2026-12-08', '', '')).ok, true);
  assert.ok(env.sheet('열음'));
  assert.deepEqual(env.get({ action: 'availability', from: '2026-12-08', to: '2026-12-08' }).slots.map((s) => s.status), ['free']);
});

test('setup: seeds booking_mode = block', () => {
  const env = createEnv();
  const row = env.sheet('설정').rowsAsObjects().find((r) => r.key === 'booking_mode');
  assert.equal(row.value, 'block');
});

// F7 (2026-12-07 real sheet): Sheets stored the typed "2026-12-10" as a Date value, which
// was read as an instant with no end -> "형식 오류 — 무시됨" and nothing opened.
test('F7: a Date cell at midnight (Sheets auto-converted "YYYY-MM-DD") is a whole day for 열음 and 막음', () => {
  const env = createEnv();
  env.setSettings({ booking_mode: 'open' });
  env.sheet('열음').appendRow([new Date('2026-12-08T00:00:00+09:00'), '', 'typed in the sheet']);
  env.sheet('막음').appendRow([new Date('2026-12-09T00:00:00+09:00'), new Date('2026-12-09T00:00:00+09:00'), '']);
  env.sheet('열음').appendRow(['2026-12-09', '', '']);
  const av = env.get({ action: 'availability', from: '2026-12-08', to: '2026-12-10' });
  assert.deepEqual(av.slots.map((s) => s.status), ['free', 'blocked', 'closed']);
  const list = plain(env.admin().adminListOpenings()).list;
  assert.equal(list[0].start, '2026-12-08');
  assert.equal(list[0].valid, true);
  assert.equal(plain(env.admin().adminDeleteOpening(list[0].rowIndex, list[0].start, list[0].end)).ok, true);
});

test('F7: a Date cell with a time keeps the time (sheet time zone wall clock)', () => {
  const env = createEnv();
  env.setSettings({ booking_mode: 'open', slot_mode: 'time' });
  env.sheet('열음').appendRow([new Date('2026-12-08T14:00:00+09:00'), new Date('2026-12-08T16:00:00+09:00'), '']);
  const av = env.get({ action: 'availability', from: '2026-12-08', to: '2026-12-08' });
  assert.deepEqual(av.slots.map((s) => s.status), ['closed', 'closed', 'closed', 'closed', 'free', 'free', 'closed']);
  assert.equal(plain(env.admin().adminListOpenings()).list[0].start, '2026-12-08 14:00');
});

test('F7: the admin page writes period dates as text so Sheets cannot turn them into Date values', () => {
  const env = createEnv();
  env.admin().adminAddOpening('2026-12-08', '2026-12-09', 'x');
  env.admin().adminAddBlock('2026-12-10 10:00', '2026-12-10 12:00', '');
  const raw = (name) => Array.from(env.sheet(name).appended.at(-1), String);
  assert.deepEqual(raw('열음').slice(0, 2), ["'2026-12-08", "'2026-12-09"]);
  assert.deepEqual(raw('막음').slice(0, 2), ["'2026-12-10 10:00", "'2026-12-10 12:00"]);
});
