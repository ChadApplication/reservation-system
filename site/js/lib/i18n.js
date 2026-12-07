// Language list, message loading and lookup with English fallback.

export const DEFAULT_LANG = 'en';
export const STORAGE_KEY = 'reservation.lang';

/** Supported languages. `name` is shown in the switcher in its own script. */
export const LANGUAGES = Object.freeze([
  Object.freeze({ code: 'en', name: 'English', locale: 'en-US', htmlLang: 'en', weekStart: 0 }),
  Object.freeze({ code: 'ko', name: '한국어', locale: 'ko-KR', htmlLang: 'ko', weekStart: 0 }),
  Object.freeze({ code: 'zh', name: '简体中文', locale: 'zh-CN', htmlLang: 'zh-Hans', weekStart: 1 }),
]);

export function isSupportedLang(code) {
  return LANGUAGES.some((l) => l.code === code);
}

export function langInfo(code) {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
}

/** First supported candidate, else English. */
export function resolveLang(...candidates) {
  for (const c of candidates) {
    if (typeof c === 'string' && isSupportedLang(c)) return c;
  }
  return DEFAULT_LANG;
}

/** Replace {name} placeholders; unknown placeholders are left as they are. */
export function interpolate(template, vars = {}) {
  return String(template).replace(/\{(\w+)\}/g, (m, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m,
  );
}

/**
 * Lookup function: messages[key] -> fallback[key] -> key itself.
 * @returns {(key:string, vars?:object) => string}
 */
export function createTranslator(messages = {}, fallback = {}) {
  return (key, vars) => {
    let template;
    if (typeof messages[key] === 'string') template = messages[key];
    else if (typeof fallback[key] === 'string') template = fallback[key];
    else template = key;
    return interpolate(template, vars);
  };
}

/** Fetch i18n/<lang>.json relative to `baseUrl`. Throws on failure. */
export async function loadMessages(lang, { fetch: fetchImpl, baseUrl } = {}) {
  const code = resolveLang(lang);
  const doFetch = fetchImpl ?? ((...args) => globalThis.fetch(...args));
  const url = new URL(`i18n/${code}.json`, baseUrl).toString();
  const res = await doFetch(url);
  if (!res.ok) throw new Error(`Could not load ${url}: ${res.status}`);
  return res.json();
}

/** Read the remembered language (storage may be unavailable, e.g. private mode). */
export function readStoredLang(storage) {
  try {
    const v = storage?.getItem(STORAGE_KEY);
    return isSupportedLang(v) ? v : null;
  } catch {
    return null;
  }
}

export function writeStoredLang(storage, lang) {
  try {
    storage?.setItem(STORAGE_KEY, lang);
  } catch {
    // ignore: remembering the language is a convenience only
  }
}
