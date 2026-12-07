// Calendar model: month grid, slot status -> cell mapping, month bounds.
// Pure functions only (no DOM), so they can be unit tested in Node.

import { addDays, dateKey, daysInMonth, parseDateKey, slotDateKey, weekdayOf } from './dates.js';

/** Statuses the API may return. */
export const SLOT_STATUSES = Object.freeze(['free', 'pending', 'booked', 'blocked', 'closed']);

const CELLS = Object.freeze({
  free: Object.freeze({ kind: 'free', selectable: true, labelKey: 'status.free' }),
  pending: Object.freeze({ kind: 'pending', selectable: false, labelKey: 'status.pending' }),
  booked: Object.freeze({ kind: 'booked', selectable: false, labelKey: 'status.booked' }),
  unavailable: Object.freeze({ kind: 'unavailable', selectable: false, labelKey: 'status.unavailable' }),
});

/**
 * Map one slot status to what the page shows.
 * blocked, closed and anything unknown are shown as "unavailable" (never the reason).
 */
export function statusToCell(status) {
  if (status === 'free') return CELLS.free;
  if (status === 'pending') return CELLS.pending;
  if (status === 'booked') return CELLS.booked;
  return CELLS.unavailable;
}

/** Offset (0-6) of the 1st of the month from the first column. */
export function firstWeekdayOffset(year, month, weekStart = 0) {
  return (weekdayOf(dateKey(year, month, 1)) - weekStart + 7) % 7;
}

/**
 * Month grid as weeks of 7 cells. Cells outside the month have inMonth=false.
 * @returns {{year:number, month:number, weeks:Array<Array<{key:string, day:number, inMonth:boolean}>>}}
 */
export function buildMonthGrid(year, month, weekStart = 0) {
  const offset = firstWeekdayOffset(year, month, weekStart);
  const total = daysInMonth(year, month);
  const rows = Math.ceil((offset + total) / 7);
  const first = dateKey(year, month, 1);
  const weeks = [];
  for (let r = 0; r < rows; r += 1) {
    const week = [];
    for (let c = 0; c < 7; c += 1) {
      const key = addDays(first, r * 7 + c - offset);
      const p = parseDateKey(key);
      week.push({ key, day: p.day, inMonth: p.year === year && p.month === month });
    }
    weeks.push(week);
  }
  return { year, month, weeks };
}

/** Group slots by calendar date in `tz`; each list is sorted by start. */
export function groupSlotsByDate(slots, tz) {
  const map = new Map();
  for (const slot of Array.isArray(slots) ? slots : []) {
    if (!slot || typeof slot.start !== 'string') continue;
    let key;
    try {
      key = slotDateKey(slot, tz);
    } catch {
      continue;
    }
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(slot);
  }
  for (const list of map.values()) {
    list.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  }
  return map;
}

/**
 * Summarise one day's slots into a single cell.
 * Any free slot -> free; else any pending -> pending; else any booked -> booked;
 * else (no slots, or only blocked/closed) -> unavailable.
 */
export function summarizeDay(slots) {
  const list = Array.isArray(slots) ? slots : [];
  const freeCount = list.filter((s) => s.status === 'free').length;
  let cell;
  if (freeCount > 0) cell = CELLS.free;
  else if (list.some((s) => s.status === 'pending')) cell = CELLS.pending;
  else if (list.some((s) => s.status === 'booked')) cell = CELLS.booked;
  else cell = CELLS.unavailable;
  return { ...cell, freeCount, total: list.length };
}

/** Month arithmetic. */
export function shiftMonth(year, month, delta) {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function compareMonth(a, b) {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

/** First and last bookable dates and the months that contain them. */
export function bookingWindow(today, horizonDays) {
  const last = addDays(today, Math.max(0, Number(horizonDays) || 0));
  const t = parseDateKey(today);
  const l = parseDateKey(last);
  return {
    first: today,
    last,
    minMonth: { year: t.year, month: t.month },
    maxMonth: { year: l.year, month: l.month },
  };
}

/** Date range to request for a month, clipped to [first, last]; null when empty. */
export function monthQueryRange(year, month, first, last) {
  const start = dateKey(year, month, 1);
  const end = dateKey(year, month, daysInMonth(year, month));
  const from = start > first ? start : first;
  const to = end < last ? end : last;
  return from <= to ? { from, to } : null;
}
