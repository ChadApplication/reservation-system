// F1: the first availability request starts together with the config request,
// before the site knows the owner's time zone, so the first month shows after one
// round trip instead of two. The range is wide enough to hold the first month in
// any time zone and stays inside the server's 100-day limit.

import { addDays } from './dates.js';

export const PREFETCH_DAYS = 91;

/** Date range for the early availability request: from the day before the UTC date. */
export function prefetchRange(now = new Date()) {
  const from = addDays(now.toISOString().slice(0, 10), -1);
  return { from, to: addDays(from, PREFETCH_DAYS) };
}

/** True when the inner {from,to} date range lies inside the outer one. */
export function rangeCovers(outer, inner) {
  return Boolean(outer && inner) && outer.from <= inner.from && inner.to <= outer.to;
}

/** Copy of a date-keyed Map with only the dates in [from, to]. */
export function pickDates(map, from, to) {
  const out = new Map();
  for (const [key, value] of map) if (key >= from && key <= to) out.set(key, value);
  return out;
}
