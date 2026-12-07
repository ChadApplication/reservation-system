import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  bookingWindow,
  buildMonthGrid,
  compareMonth,
  firstWeekdayOffset,
  groupSlotsByDate,
  monthQueryRange,
  shiftMonth,
  statusToCell,
  summarizeDay,
} from '../../site/js/lib/calendar.js';
import { daysInMonth } from '../../site/js/lib/dates.js';

const inMonthDays = (grid) => grid.weeks.flat().filter((c) => c.inMonth);

describe('month grid', () => {
  it('first weekday offset (Sunday start)', () => {
    // 2026-12-01 is a Tuesday, 2026-02-01 is a Sunday, 2026-11-01 is a Sunday.
    assert.equal(firstWeekdayOffset(2026, 12, 0), 2);
    assert.equal(firstWeekdayOffset(2026, 2, 0), 0);
    assert.equal(firstWeekdayOffset(2027, 5, 0), 6); // 2027-05-01 is a Saturday
  });

  it('first weekday offset (Monday start)', () => {
    assert.equal(firstWeekdayOffset(2026, 12, 1), 1);
    assert.equal(firstWeekdayOffset(2026, 2, 1), 6);
  });

  it('places the 1st in the right column and pads with other-month cells', () => {
    const grid = buildMonthGrid(2026, 12, 0);
    const firstRow = grid.weeks[0];
    assert.equal(firstRow[0].inMonth, false);
    assert.equal(firstRow[0].key, '2026-11-29');
    assert.equal(firstRow[2].key, '2026-12-01');
    assert.equal(firstRow[2].inMonth, true);
    for (const week of grid.weeks) assert.equal(week.length, 7);
    assert.equal(grid.weeks.length, 5);
    const last = grid.weeks.at(-1);
    assert.equal(last.at(-1).key, '2027-01-02');
  });

  it('month lengths: 31, 30 and the right number of rows', () => {
    assert.equal(inMonthDays(buildMonthGrid(2026, 1)).length, 31);
    assert.equal(inMonthDays(buildMonthGrid(2026, 4)).length, 30);
    assert.equal(inMonthDays(buildMonthGrid(2026, 12)).at(-1).key, '2026-12-31');
    // 2026-02 starts on Sunday and has 28 days: exactly 4 rows.
    assert.equal(buildMonthGrid(2026, 2, 0).weeks.length, 4);
    // 2027-05 starts on Saturday with 31 days: 6 rows.
    assert.equal(buildMonthGrid(2027, 5, 0).weeks.length, 6);
  });

  it('leap February has 29 days; common February 28; century rules', () => {
    assert.equal(daysInMonth(2028, 2), 29);
    assert.equal(daysInMonth(2026, 2), 28);
    assert.equal(daysInMonth(2000, 2), 29);
    assert.equal(daysInMonth(2100, 2), 28);
    const grid = buildMonthGrid(2028, 2);
    const days = inMonthDays(grid);
    assert.equal(days.length, 29);
    assert.equal(days.at(-1).key, '2028-02-29');
  });

  it('crosses the year boundary when shifting months', () => {
    assert.deepEqual(shiftMonth(2026, 12, 1), { year: 2027, month: 1 });
    assert.deepEqual(shiftMonth(2027, 1, -1), { year: 2026, month: 12 });
    assert.ok(compareMonth({ year: 2027, month: 1 }, { year: 2026, month: 12 }) > 0);
  });
});

describe('status to cell', () => {
  it('free is selectable', () => {
    assert.deepEqual(statusToCell('free'), { kind: 'free', selectable: true, labelKey: 'status.free' });
  });

  it('pending shows as requested (on hold), booked as booked', () => {
    assert.equal(statusToCell('pending').kind, 'pending');
    assert.equal(statusToCell('pending').selectable, false);
    assert.equal(statusToCell('pending').labelKey, 'status.pending');
    assert.equal(statusToCell('booked').kind, 'booked');
    assert.equal(statusToCell('booked').selectable, false);
  });

  it('blocked and closed are both shown as unavailable (reason hidden)', () => {
    for (const s of ['blocked', 'closed']) {
      const cell = statusToCell(s);
      assert.equal(cell.kind, 'unavailable');
      assert.equal(cell.selectable, false);
      assert.equal(cell.labelKey, 'status.unavailable');
    }
  });

  it('unknown or missing status is unavailable', () => {
    assert.equal(statusToCell('weird').kind, 'unavailable');
    assert.equal(statusToCell(undefined).kind, 'unavailable');
  });

  it('day summary: free wins, then pending, then booked, else unavailable', () => {
    const s = (status) => ({ start: '2026-12-10T10:00:00+09:00', status });
    assert.equal(summarizeDay([s('booked'), s('free'), s('pending')]).kind, 'free');
    assert.equal(summarizeDay([s('booked'), s('free'), s('free')]).freeCount, 2);
    assert.equal(summarizeDay([s('booked'), s('pending')]).kind, 'pending');
    assert.equal(summarizeDay([s('booked'), s('blocked')]).kind, 'booked');
    assert.equal(summarizeDay([s('closed'), s('blocked')]).kind, 'unavailable');
    assert.equal(summarizeDay([]).kind, 'unavailable');
    assert.equal(summarizeDay(undefined).kind, 'unavailable');
  });
});

describe('grouping and booking window', () => {
  it('groups slots by date in the configured time zone', () => {
    const slots = [
      { start: '2026-12-10T11:00:00+09:00', end: '2026-12-10T12:00:00+09:00', allDay: false, status: 'free' },
      { start: '2026-12-10T10:00:00+09:00', end: '2026-12-10T11:00:00+09:00', allDay: false, status: 'booked' },
      // 2026-12-10 23:30 UTC = 2026-12-11 08:30 in Seoul
      { start: '2026-12-10T23:30:00Z', end: '2026-12-11T00:30:00Z', allDay: false, status: 'free' },
    ];
    const map = groupSlotsByDate(slots, 'Asia/Seoul');
    assert.deepEqual([...map.keys()].sort(), ['2026-12-10', '2026-12-11']);
    assert.equal(map.get('2026-12-10')[0].status, 'booked'); // sorted by start
  });

  it('booking window spans horizon days and their months', () => {
    const w = bookingWindow('2026-12-07', 60);
    assert.equal(w.last, '2027-02-05');
    assert.deepEqual(w.minMonth, { year: 2026, month: 12 });
    assert.deepEqual(w.maxMonth, { year: 2027, month: 2 });
  });

  it('month query range is clipped to the window', () => {
    assert.deepEqual(monthQueryRange(2026, 12, '2026-12-07', '2027-02-05'), { from: '2026-12-07', to: '2026-12-31' });
    assert.deepEqual(monthQueryRange(2027, 1, '2026-12-07', '2027-02-05'), { from: '2027-01-01', to: '2027-01-31' });
    assert.deepEqual(monthQueryRange(2027, 2, '2026-12-07', '2027-02-05'), { from: '2027-02-01', to: '2027-02-05' });
    assert.equal(monthQueryRange(2027, 3, '2026-12-07', '2027-02-05'), null);
  });
});
