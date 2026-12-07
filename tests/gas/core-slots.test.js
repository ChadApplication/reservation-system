'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Settings = require('../../gas/core/settings.js');
const Slots = require('../../gas/core/slots.js');
const Availability = require('../../gas/core/availability.js');
const Tz = require('../../gas/core/timezone.js');

// Monday 2026-12-07 09:00 Asia/Seoul
const NOW = Date.parse('2026-12-07T09:00:00+09:00');

function cfg(raw) { return Settings.normalize(raw || {}); }

test('day mode: one all-day slot per day from local midnight to next midnight', () => {
  const list = Slots.generate(cfg(), '2026-12-08', '2026-12-09', NOW);
  assert.equal(list.length, 2);
  assert.equal(list[0].start, '2026-12-08T00:00:00+09:00');
  assert.equal(list[0].end, '2026-12-09T00:00:00+09:00');
  assert.equal(list[0].allDay, true);
  assert.equal(list[0].closed, false);
});

test('time mode: open_hours split into slot_minutes, last partial slot dropped', () => {
  const c = cfg({ slot_mode: 'time', open_hours: '10:00-17:00', slot_minutes: '60' });
  const list = Slots.generate(c, '2026-12-08', '2026-12-08', NOW);
  assert.equal(list.length, 7);
  assert.equal(list[0].start, '2026-12-08T10:00:00+09:00');
  assert.equal(list[6].end, '2026-12-08T17:00:00+09:00');
  assert.ok(list.every((s) => s.allDay === false));
  const c90 = cfg({ slot_mode: 'time', open_hours: '10:00-17:00', slot_minutes: '90' });
  const l90 = Slots.generate(c90, '2026-12-08', '2026-12-08', NOW);
  assert.equal(l90.length, 4); // 10:00, 11:30, 13:00, 14:30 (16:00-17:30 does not fit)
  assert.equal(l90[3].end, '2026-12-08T16:00:00+09:00');
});

test('weekend days are closed with the default MON-FRI open days', () => {
  const list = Slots.generate(cfg(), '2026-12-11', '2026-12-14', NOW); // Fri..Mon
  assert.deepEqual(list.map((s) => [s.date, s.closed]), [
    ['2026-12-11', false], ['2026-12-12', true], ['2026-12-13', true], ['2026-12-14', false]
  ]);
});

test('min lead: today is closed with min_lead_days=1; open with 0 only for slots not yet started', () => {
  assert.equal(Slots.generate(cfg(), '2026-12-07', '2026-12-07', NOW)[0].closed, true);
  assert.equal(Slots.generate(cfg(), '2026-12-08', '2026-12-08', NOW)[0].closed, false);
  const c = cfg({ slot_mode: 'time', min_lead_days: '0' });
  const today = Slots.generate(c, '2026-12-07', '2026-12-07', Date.parse('2026-12-07T11:30:00+09:00'));
  assert.deepEqual(today.map((s) => s.closed), [true, true, false, false, false, false, false]); // 10:00 and 11:00 started
  const dayMode = cfg({ min_lead_days: '0' });
  assert.equal(Slots.generate(dayMode, '2026-12-07', '2026-12-07', NOW)[0].closed, false);
});

test('boundary times: a slot starting exactly now is closed, one minute later is open', () => {
  const c = cfg({ slot_mode: 'time', min_lead_days: '0' });
  const at10 = Date.parse('2026-12-07T10:00:00+09:00');
  assert.equal(Slots.generate(c, '2026-12-07', '2026-12-07', at10)[0].closed, true);
  assert.equal(Slots.generate(c, '2026-12-07', '2026-12-07', at10 - 60000)[0].closed, false);
});

test('horizon end: today + horizon_days is the last open day', () => {
  const c = cfg({ horizon_days: '60', open_days: 'MON,TUE,WED,THU,FRI,SAT,SUN' });
  const last = Tz.addDays('2026-12-07', 60); // 2027-02-05
  const list = Slots.generate(c, Tz.addDays(last, -1), Tz.addDays(last, 1), NOW);
  assert.deepEqual(list.map((s) => s.closed), [false, false, true]);
  assert.equal(list[1].date, '2027-02-05');
});

test('time zone change Asia/Seoul -> Asia/Shanghai: same instant shows one hour earlier', () => {
  const seoul = cfg({ slot_mode: 'time', timezone: 'Asia/Seoul' });
  const slot = Slots.generate(seoul, '2026-12-08', '2026-12-08', NOW)[0];
  assert.equal(slot.start, '2026-12-08T10:00:00+09:00');
  assert.equal(Tz.toIso(slot.startMs, 'Asia/Shanghai'), '2026-12-08T09:00:00+08:00');
  // Grids are wall-clock based: 10:00 Shanghai is one hour later in absolute time than 10:00 Seoul.
  const shanghai = cfg({ slot_mode: 'time', timezone: 'Asia/Shanghai' });
  const sh = Slots.generate(shanghai, '2026-12-08', '2026-12-08', NOW)[0];
  assert.equal(sh.start, '2026-12-08T10:00:00+08:00');
  assert.equal(sh.startMs - slot.startMs, 3600000);
});

test('DST zone: day slot spans the real local day length (America/New_York 2026-03-08 is 23h)', () => {
  const c = cfg({ timezone: 'America/New_York', open_days: 'SUN', horizon_days: '365', min_lead_days: '0' });
  const s = Slots.generate(c, '2026-03-08', '2026-03-08', Date.parse('2026-01-01T00:00:00Z'))[0];
  assert.equal(s.start, '2026-03-08T00:00:00-05:00');
  assert.equal(s.end, '2026-03-09T00:00:00-04:00');
  assert.equal(s.endMs - s.startMs, 23 * 3600000);
});

test('findSlot: exact grid match ok, off-grid invalid, closed day closed, bad ISO invalid', () => {
  const c = cfg({ slot_mode: 'time' });
  assert.equal(Slots.findSlot(c, '2026-12-08T10:00:00+09:00', '2026-12-08T11:00:00+09:00', NOW).ok, true);
  // Same instant written in UTC is accepted (instants are compared).
  assert.equal(Slots.findSlot(c, '2026-12-08T01:00:00Z', '2026-12-08T02:00:00Z', NOW).ok, true);
  assert.equal(Slots.findSlot(c, '2026-12-08T10:30:00+09:00', '2026-12-08T11:30:00+09:00', NOW).code, 'invalid');
  assert.equal(Slots.findSlot(c, '2026-12-12T10:00:00+09:00', '2026-12-12T11:00:00+09:00', NOW).code, 'closed');
  assert.equal(Slots.findSlot(c, '2026-12-08 10:00', '2026-12-08 11:00', NOW).code, 'invalid');
});

test('availability: status priority closed > blocked > booked > pending > free', () => {
  const c = cfg({ slot_mode: 'time' });
  const t = (h) => Date.parse(`2026-12-08T${h}:00+09:00`);
  const busy = {
    blocked: [{ startMs: t('10:00'), endMs: t('11:00') }],
    booked: [{ startMs: t('10:00'), endMs: t('12:00') }],
    pending: [{ startMs: t('11:00'), endMs: t('13:00') }]
  };
  const st = Availability.compute(c, '2026-12-08', '2026-12-08', NOW, busy).map((s) => s.status);
  assert.deepEqual(st, ['blocked', 'booked', 'pending', 'free', 'free', 'free', 'free']);
  const sat = Availability.compute(c, '2026-12-12', '2026-12-12', NOW, busy).map((s) => s.status);
  assert.ok(sat.every((s) => s === 'closed'));
});

test('availability range check: bad dates, reversed and too long ranges are invalid', () => {
  assert.equal(Availability.checkRange('2026-12-08', '2026-12-31').ok, true);
  assert.equal(Availability.checkRange('2026-12-31', '2026-12-08').code, 'invalid');
  assert.equal(Availability.checkRange('2026-02-30', '2026-03-01').code, 'invalid');
  assert.equal(Availability.checkRange('2026-12-01', '2027-06-01').code, 'invalid');
});
