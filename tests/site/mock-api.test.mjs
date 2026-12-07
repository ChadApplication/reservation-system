import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SLOT_STATUSES } from '../../site/js/lib/calendar.js';
import { addDays, weekdayOf } from '../../site/js/lib/dates.js';
import { createMockApi } from '../../site/js/lib/mock-api.js';

// 2026-12-07 10:00 in Seoul
const now = () => new Date('2026-12-07T01:00:00Z');
const ISO_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;

const form = { name: 'Ann Lee', email: 'ann@example.com', purpose: 'Thesis', extra: {}, lang: 'en', website: '' };

describe('mock api: contract shapes', () => {
  it('config matches the contract', async () => {
    const cfg = await createMockApi({ now }).getConfig();
    assert.equal(cfg.ok, true);
    assert.equal(cfg.tz, 'Asia/Seoul');
    assert.equal(cfg.mode, 'day');
    assert.equal(cfg.defaultLang, 'en');
    assert.equal(cfg.horizonDays, 60);
    assert.equal(cfg.minLeadDays, 1);
    assert.ok(Array.isArray(cfg.fields));
    for (const f of cfg.fields) {
      assert.equal(typeof f.key, 'string');
      assert.equal(typeof f.required, 'boolean');
    }
  });

  it('day mode availability: one all-day slot per date with valid status', async () => {
    const api = createMockApi({ now });
    const res = await api.getAvailability('2026-12-07', '2026-12-31');
    assert.equal(res.ok, true);
    assert.equal(res.tz, 'Asia/Seoul');
    assert.equal(res.mode, 'day');
    assert.equal(res.slots.length, 25);
    for (const s of res.slots) {
      assert.match(s.start, ISO_OFFSET);
      assert.match(s.end, ISO_OFFSET);
      assert.equal(s.allDay, true);
      assert.ok(SLOT_STATUSES.includes(s.status), s.status);
      assert.ok(Date.parse(s.end) > Date.parse(s.start));
      assert.equal(Object.keys(s).sort().join(','), 'allDay,end,start,status');
    }
  });

  it('weekends, today (lead time) and beyond the horizon are closed; sample has free days', async () => {
    const api = createMockApi({ now });
    const res = await api.getAvailability('2026-12-07', '2027-02-10');
    const byDate = new Map(res.slots.map((s) => [s.start.slice(0, 10), s.status]));
    assert.equal(byDate.get('2026-12-07'), 'closed'); // today, minLeadDays = 1
    for (const [key, status] of byDate) {
      const wd = weekdayOf(key);
      if (wd === 0 || wd === 6) assert.equal(status, 'closed', key);
      if (key > addDays('2026-12-07', 60)) assert.equal(status, 'closed', key);
    }
    const statuses = new Set(byDate.values());
    assert.ok(statuses.has('free'));
    assert.ok(statuses.has('closed'));
  });

  it('time mode availability: hourly timed slots 10:00-17:00', async () => {
    const api = createMockApi({ now, mode: 'time' });
    const res = await api.getAvailability('2026-12-08', '2026-12-08');
    assert.equal(res.mode, 'time');
    assert.equal(res.slots.length, 7);
    assert.equal(res.slots[0].start, '2026-12-08T10:00:00+09:00');
    assert.equal(res.slots[0].end, '2026-12-08T11:00:00+09:00');
    assert.equal(res.slots.at(-1).end, '2026-12-08T17:00:00+09:00');
    for (const s of res.slots) assert.equal(s.allDay, false);
  });

  it('is deterministic for the same dates', async () => {
    const a = await createMockApi({ now }).getAvailability('2026-12-07', '2026-12-31');
    const b = await createMockApi({ now }).getAvailability('2026-12-07', '2026-12-31');
    assert.deepEqual(a, b);
  });

  it('bad ranges return code invalid', async () => {
    const api = createMockApi({ now });
    assert.equal((await api.getAvailability('2026-12-31', '2026-12-01')).code, 'invalid');
    assert.equal((await api.getAvailability('x', '2026-12-01')).code, 'invalid');
  });
});

describe('mock api: requests', () => {
  async function firstFree(api) {
    const res = await api.getAvailability('2026-12-08', '2027-01-31');
    return res.slots.find((s) => s.status === 'free');
  }

  it('accepts a request, then the slot becomes pending and a second request is taken', async () => {
    const api = createMockApi({ now });
    const slot = await firstFree(api);
    const ok = await api.submitRequest({ ...form, start: slot.start, end: slot.end });
    assert.equal(ok.ok, true);
    assert.match(ok.id, /^demo-\d{4}$/);
    const again = await api.getAvailability(slot.start.slice(0, 10), slot.start.slice(0, 10));
    assert.equal(again.slots[0].status, 'pending');
    const second = await api.submitRequest({ ...form, email: 'bo@example.com', start: slot.start, end: slot.end });
    assert.deepEqual(second, { ok: false, code: 'taken', message: 'Slot already requested.' });
  });

  it('error codes: spam, invalid, closed, limit, demo taken address', async () => {
    const api = createMockApi({ now, dailyLimit: 1 });
    const slot = await firstFree(api);
    const at = { start: slot.start, end: slot.end };
    assert.equal((await api.submitRequest({ ...form, ...at, website: 'http://spam' })).code, 'spam');
    assert.equal((await api.submitRequest({ ...form, ...at, email: 'bad' })).code, 'invalid');
    assert.equal((await api.submitRequest({ ...form, ...at, email: 'taken@example.com' })).code, 'taken');
    assert.equal(
      (await api.submitRequest({ ...form, start: '2026-12-12T00:00:00+09:00', end: '2026-12-13T00:00:00+09:00' })).code,
      'closed',
    ); // Saturday
    assert.equal((await api.submitRequest({ ...form, ...at })).ok, true);
    const other = (await api.getAvailability('2026-12-08', '2027-01-31')).slots.find((s) => s.status === 'free');
    assert.equal((await api.submitRequest({ ...form, start: other.start, end: other.end })).code, 'limit');
  });
});
