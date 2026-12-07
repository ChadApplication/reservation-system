import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  addDays,
  formatTime,
  gmtLabel,
  offsetMinutes,
  slotDateKey,
  timeZoneLabelParts,
  toIsoWithOffset,
  todayKey,
  zonedDateKey,
  zonedTimeToInstant,
} from '../../site/js/lib/dates.js';

const hhmm = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

describe('time-zone formatting', () => {
  const instant = new Date('2026-12-10T01:30:00Z');

  it('same instant: Seoul 10:30, Shanghai 09:30', () => {
    assert.equal(formatTime(instant, 'Asia/Seoul', 'en-GB', hhmm), '10:30');
    assert.equal(formatTime(instant, 'Asia/Shanghai', 'en-GB', hhmm), '09:30');
  });

  it('same instant can fall on different dates in Seoul and Shanghai', () => {
    const lateUtc = new Date('2026-12-09T15:30:00Z');
    assert.equal(zonedDateKey(lateUtc, 'Asia/Seoul'), '2026-12-10'); // 00:30 next day
    assert.equal(zonedDateKey(lateUtc, 'Asia/Shanghai'), '2026-12-09'); // 23:30
  });

  it('offsets and GMT labels', () => {
    assert.equal(offsetMinutes(instant, 'Asia/Seoul'), 540);
    assert.equal(offsetMinutes(instant, 'Asia/Shanghai'), 480);
    assert.equal(gmtLabel(540), 'GMT+9');
    assert.equal(gmtLabel(480), 'GMT+8');
    assert.equal(gmtLabel(330), 'GMT+5:30');
    assert.equal(gmtLabel(-300), 'GMT-5');
    assert.equal(gmtLabel(0), 'GMT');
  });

  it('time-zone label parts name the zone and offset', () => {
    const seoul = timeZoneLabelParts('Asia/Seoul', 'en-US', instant);
    assert.equal(seoul.offset, 'GMT+9');
    assert.match(seoul.zone, /Korea/);
    const shanghai = timeZoneLabelParts('Asia/Shanghai', 'en-US', instant);
    assert.equal(shanghai.offset, 'GMT+8');
    assert.match(shanghai.zone, /China/);
  });

  it('ISO strings with offset round-trip the same instant', () => {
    assert.equal(toIsoWithOffset(instant, 'Asia/Seoul'), '2026-12-10T10:30:00+09:00');
    assert.equal(toIsoWithOffset(instant, 'Asia/Shanghai'), '2026-12-10T09:30:00+08:00');
    assert.equal(Date.parse('2026-12-10T10:30:00+09:00'), Date.parse('2026-12-10T09:30:00+08:00'));
  });

  it('wall-clock time to instant, including a DST zone', () => {
    assert.equal(zonedTimeToInstant('2026-12-10', 10, 0, 'Asia/Seoul').toISOString(), '2026-12-10T01:00:00.000Z');
    // New York: EST in winter (-5), EDT in summer (-4)
    assert.equal(zonedTimeToInstant('2026-01-15', 9, 0, 'America/New_York').toISOString(), '2026-01-15T14:00:00.000Z');
    assert.equal(zonedTimeToInstant('2026-07-15', 9, 0, 'America/New_York').toISOString(), '2026-07-15T13:00:00.000Z');
  });

  it('slot date key: bare dates literal, instants converted', () => {
    assert.equal(slotDateKey({ start: '2026-12-10' }, 'Asia/Seoul'), '2026-12-10');
    assert.equal(slotDateKey({ start: '2026-12-10T00:00:00+09:00' }, 'Asia/Seoul'), '2026-12-10');
    assert.equal(slotDateKey({ start: '2026-12-10T00:00:00+09:00' }, 'Asia/Shanghai'), '2026-12-09');
  });

  it('today in a zone and day arithmetic', () => {
    const now = new Date('2026-12-06T16:00:00Z'); // 01:00 on the 7th in Seoul
    assert.equal(todayKey('Asia/Seoul', now), '2026-12-07');
    assert.equal(todayKey('Asia/Shanghai', now), '2026-12-07');
    assert.equal(todayKey('America/New_York', now), '2026-12-06');
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  });
});
