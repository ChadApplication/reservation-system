import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PREFETCH_DAYS, pickDates, prefetchRange, rangeCovers } from '../../site/js/lib/prefetch.js';
import { monthQueryRange, bookingWindow } from '../../site/js/lib/calendar.js';
import { todayKey } from '../../site/js/lib/dates.js';

describe('prefetch (F1: availability is requested together with config)', () => {
  it('starts one day before the UTC date and stays within the 100-day server limit', () => {
    const r = prefetchRange(new Date('2026-12-07T20:00:00Z'));
    assert.equal(r.from, '2026-12-06');
    assert.ok(PREFETCH_DAYS + 1 <= 100);
    assert.equal(r.to, '2027-03-07');
  });

  it('covers the first month for any time zone on the same instant', () => {
    const now = new Date('2026-12-31T23:30:00Z'); // already 2027-01-01 in Asia/Shanghai
    const spec = prefetchRange(now);
    for (const tz of ['Asia/Shanghai', 'Asia/Seoul', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/New_York']) {
      const w = bookingWindow(todayKey(tz, now), 60);
      const range = monthQueryRange(w.minMonth.year, w.minMonth.month, w.first, w.last);
      assert.ok(rangeCovers(spec, range), tz);
    }
  });

  it('rangeCovers is false for a range that ends after the prefetch', () => {
    assert.equal(rangeCovers({ from: '2026-12-06', to: '2027-03-07' }, { from: '2027-03-01', to: '2027-03-31' }), false);
    assert.equal(rangeCovers(null, { from: '2026-12-06', to: '2026-12-07' }), false);
  });

  it('pickDates keeps only the requested dates', () => {
    const m = new Map([['2026-11-30', [1]], ['2026-12-01', [2]], ['2026-12-31', [3]], ['2027-01-01', [4]]]);
    assert.deepEqual([...pickDates(m, '2026-12-01', '2026-12-31').keys()], ['2026-12-01', '2026-12-31']);
  });
});
