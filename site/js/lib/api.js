// Client for the Apps Script web app.
//
// Contract:
//   GET  {apiUrl}?action=config
//   GET  {apiUrl}?action=availability&from=YYYY-MM-DD&to=YYYY-MM-DD
//   POST {apiUrl}  Content-Type: text/plain;charset=utf-8  body: JSON {action:"request", ...}
// text/plain keeps the POST a CORS "simple request" (no preflight, which Apps
// Script cannot answer). No other headers are sent. Apps Script answers through
// a redirect; fetch's default redirect handling follows it.

export const ERROR_CODES = Object.freeze(['taken', 'invalid', 'limit', 'closed', 'spam', 'error']);

const POST_CONTENT_TYPE = 'text/plain;charset=utf-8';

export function buildConfigUrl(apiUrl) {
  const url = new URL(apiUrl);
  url.searchParams.set('action', 'config');
  return url.toString();
}

export function buildAvailabilityUrl(apiUrl, from, to) {
  const url = new URL(apiUrl);
  url.searchParams.set('action', 'availability');
  url.searchParams.set('from', from);
  url.searchParams.set('to', to);
  return url.toString();
}

/** Request body in the contract's shape (fixed key order, all keys present). */
export function buildRequestBody(payload) {
  const p = payload ?? {};
  return {
    action: 'request',
    start: p.start,
    end: p.end,
    name: p.name,
    email: p.email,
    purpose: p.purpose,
    extra: p.extra && typeof p.extra === 'object' ? p.extra : {},
    lang: p.lang,
    website: typeof p.website === 'string' ? p.website : '',
  };
}

/** fetch() init for the POST. */
export function buildRequestInit(payload) {
  return {
    method: 'POST',
    headers: { 'Content-Type': POST_CONTENT_TYPE },
    body: JSON.stringify(buildRequestBody(payload)),
  };
}

/** Normalise any failure into {ok:false, code} with a known code. */
export function normalizeResponse(data) {
  if (!data || typeof data !== 'object') return { ok: false, code: 'error' };
  if (data.ok === true) return data;
  const code = ERROR_CODES.includes(data.code) ? data.code : 'error';
  const out = { ok: false, code };
  if (typeof data.message === 'string') out.message = data.message;
  return out;
}

async function call(fetchImpl, url, init) {
  let data;
  try {
    const res = init === undefined ? await fetchImpl(url) : await fetchImpl(url, init);
    const text = await res.text();
    data = JSON.parse(text);
  } catch {
    return { ok: false, code: 'error' };
  }
  return normalizeResponse(data);
}

/**
 * @param {{apiUrl:string, fetch?:Function}} options
 * Every method resolves to the parsed JSON ({ok:true,...}) or {ok:false, code}; it never throws.
 */
export function createApi({ apiUrl, fetch: fetchImpl } = {}) {
  if (!apiUrl) throw new Error('apiUrl is required');
  // Wrap the global fetch so it is never called with a foreign `this`.
  const doFetch = fetchImpl ?? ((...args) => globalThis.fetch(...args));
  return {
    isDemo: false,
    getConfig: () => call(doFetch, buildConfigUrl(apiUrl)),
    getAvailability: (from, to) => call(doFetch, buildAvailabilityUrl(apiUrl, from, to)),
    submitRequest: (payload) => call(doFetch, apiUrl, buildRequestInit(payload)),
  };
}
