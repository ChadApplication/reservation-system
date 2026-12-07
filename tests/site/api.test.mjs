import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildAvailabilityUrl,
  buildConfigUrl,
  buildRequestBody,
  createApi,
  normalizeResponse,
} from '../../site/js/lib/api.js';

const API = 'https://script.google.com/macros/s/AKfyc-TEST/exec';

function fakeFetch(responseBody, { throws = false, raw } = {}) {
  const calls = [];
  const fn = async (...args) => {
    calls.push(args);
    if (throws) throw new TypeError('Failed to fetch');
    return { ok: true, status: 200, text: async () => raw ?? JSON.stringify(responseBody) };
  };
  fn.calls = calls;
  return fn;
}

const payload = {
  start: '2026-12-10T00:00:00+09:00',
  end: '2026-12-11T00:00:00+09:00',
  name: 'Ann Lee',
  email: 'ann@example.com',
  purpose: 'Thesis',
  extra: { phone: '010' },
  lang: 'ko',
  website: '',
};

describe('URL building', () => {
  it('config URL', () => {
    assert.equal(buildConfigUrl(API), `${API}?action=config`);
  });

  it('availability URL', () => {
    assert.equal(
      buildAvailabilityUrl(API, '2026-12-07', '2026-12-31'),
      `${API}?action=availability&from=2026-12-07&to=2026-12-31`,
    );
  });
});

describe('api client with injected fetch', () => {
  it('GET config: exact URL, no init (no custom headers)', async () => {
    const fetch = fakeFetch({ ok: true, tz: 'Asia/Seoul', mode: 'day', defaultLang: 'en', fields: [], horizonDays: 60, minLeadDays: 1 });
    const api = createApi({ apiUrl: API, fetch });
    const res = await api.getConfig();
    assert.equal(res.ok, true);
    assert.equal(res.tz, 'Asia/Seoul');
    assert.equal(fetch.calls.length, 1);
    assert.deepEqual(fetch.calls[0], [`${API}?action=config`]);
  });

  it('GET availability: exact URL', async () => {
    const fetch = fakeFetch({ ok: true, tz: 'Asia/Seoul', mode: 'day', slots: [] });
    const api = createApi({ apiUrl: API, fetch });
    await api.getAvailability('2026-12-07', '2026-12-31');
    assert.deepEqual(fetch.calls[0], [`${API}?action=availability&from=2026-12-07&to=2026-12-31`]);
  });

  it('POST request: text/plain, contract body incl. lang and website', async () => {
    const fetch = fakeFetch({ ok: true, id: 'R-1' });
    const api = createApi({ apiUrl: API, fetch });
    const res = await api.submitRequest(payload);
    assert.deepEqual(res, { ok: true, id: 'R-1' });
    const [url, init] = fetch.calls[0];
    assert.equal(url, API);
    assert.equal(init.method, 'POST');
    assert.deepEqual(init.headers, { 'Content-Type': 'text/plain;charset=utf-8' });
    assert.deepEqual(Object.keys(init), ['method', 'headers', 'body']);
    assert.equal(typeof init.body, 'string');
    const body = JSON.parse(init.body);
    assert.deepEqual(body, {
      action: 'request',
      start: payload.start,
      end: payload.end,
      name: 'Ann Lee',
      email: 'ann@example.com',
      purpose: 'Thesis',
      extra: { phone: '010' },
      lang: 'ko',
      website: '',
    });
  });

  it('POST body always includes extra and website even when missing', () => {
    const body = buildRequestBody({ ...payload, extra: undefined, website: undefined });
    assert.deepEqual(body.extra, {});
    assert.equal(body.website, '');
    assert.ok('lang' in body);
  });

  it('passes through API error codes', async () => {
    for (const code of ['taken', 'invalid', 'limit', 'closed', 'spam', 'error']) {
      const api = createApi({ apiUrl: API, fetch: fakeFetch({ ok: false, code, message: 'm' }) });
      assert.deepEqual(await api.submitRequest(payload), { ok: false, code, message: 'm' });
    }
  });

  it('network failure, non-JSON and unknown codes become code "error"', async () => {
    const down = createApi({ apiUrl: API, fetch: fakeFetch(null, { throws: true }) });
    assert.deepEqual(await down.getConfig(), { ok: false, code: 'error' });
    const html = createApi({ apiUrl: API, fetch: fakeFetch(null, { raw: '<html>Sign in</html>' }) });
    assert.deepEqual(await html.getAvailability('2026-12-07', '2026-12-31'), { ok: false, code: 'error' });
    assert.deepEqual(normalizeResponse({ ok: false, code: 'boom' }), { ok: false, code: 'error' });
    assert.deepEqual(normalizeResponse(null), { ok: false, code: 'error' });
  });

  it('requires apiUrl', () => {
    assert.throws(() => createApi({ apiUrl: '' }));
  });
});
