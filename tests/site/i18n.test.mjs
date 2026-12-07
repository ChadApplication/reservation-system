import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  LANGUAGES,
  STORAGE_KEY,
  createTranslator,
  interpolate,
  loadMessages,
  readStoredLang,
  resolveLang,
  writeStoredLang,
} from '../../site/js/lib/i18n.js';

const read = (lang) =>
  JSON.parse(readFileSync(new URL(`../../site/i18n/${lang}.json`, import.meta.url), 'utf8'));

describe('i18n files', () => {
  const en = read('en');
  const ko = read('ko');
  const zh = read('zh');

  it('en, ko and zh have identical key sets', () => {
    const keys = Object.keys(en).sort();
    assert.deepEqual(Object.keys(ko).sort(), keys);
    assert.deepEqual(Object.keys(zh).sort(), keys);
  });

  it('every value is a non-empty string', () => {
    for (const [lang, dict] of Object.entries({ en, ko, zh })) {
      for (const [key, value] of Object.entries(dict)) {
        assert.equal(typeof value, 'string', `${lang}.${key}`);
        assert.ok(value.length > 0, `${lang}.${key} is empty`);
      }
    }
  });

  it('placeholders match across languages', () => {
    const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(en)) {
      assert.deepEqual(ph(ko[key]), ph(en[key]), `ko ${key}`);
      assert.deepEqual(ph(zh[key]), ph(en[key]), `zh ${key}`);
    }
  });

  it('covers every status, error code and optional field the page uses', () => {
    for (const k of ['free', 'pending', 'booked', 'unavailable']) {
      assert.ok(en[`status.${k}`]);
      assert.ok(en[`status.short.${k}`]);
    }
    for (const c of ['taken', 'invalid', 'limit', 'closed', 'spam', 'error']) assert.ok(en[`code.${c}`]);
    for (const f of ['phone', 'affiliation', 'memo']) assert.ok(en[`form.${f}`]);
  });

  it('a language file exists for every supported language', () => {
    for (const l of LANGUAGES) assert.ok(read(l.code));
  });
});

describe('translator', () => {
  it('falls back to English, then to the key', () => {
    const t = createTranslator({ hello: '안녕' }, { hello: 'Hello', bye: 'Bye' });
    assert.equal(t('hello'), '안녕');
    assert.equal(t('bye'), 'Bye');
    assert.equal(t('missing.key'), 'missing.key');
  });

  it('interpolates placeholders and leaves unknown ones', () => {
    assert.equal(interpolate('Hi {name}, {x}', { name: 'Ann' }), 'Hi Ann, {x}');
    const t = createTranslator({}, { 'err.tooLong': 'Keep under {max}.' });
    assert.equal(t('err.tooLong', { max: 100 }), 'Keep under 100.');
  });

  it('resolveLang picks the first supported code, else en', () => {
    assert.equal(resolveLang('fr', 'ko'), 'ko');
    assert.equal(resolveLang(null, undefined), 'en');
    assert.equal(resolveLang('zh'), 'zh');
  });

  it('remembers the language in storage and survives storage errors', () => {
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    writeStoredLang(storage, 'zh');
    assert.equal(store.get(STORAGE_KEY), 'zh');
    assert.equal(readStoredLang(storage), 'zh');
    store.set(STORAGE_KEY, 'xx');
    assert.equal(readStoredLang(storage), null);
    const broken = {
      getItem() {
        throw new Error('denied');
      },
      setItem() {
        throw new Error('denied');
      },
    };
    assert.equal(readStoredLang(broken), null);
    assert.doesNotThrow(() => writeStoredLang(broken, 'ko'));
  });

  it('loadMessages fetches i18n/<lang>.json relative to the base URL', async () => {
    const calls = [];
    const fetch = async (url) => {
      calls.push(url);
      return { ok: true, json: async () => ({ a: 'b' }) };
    };
    const dict = await loadMessages('ko', { fetch, baseUrl: 'https://example.org/booking/' });
    assert.deepEqual(dict, { a: 'b' });
    assert.deepEqual(calls, ['https://example.org/booking/i18n/ko.json']);
    await loadMessages('fr', { fetch, baseUrl: 'https://example.org/booking/index.html' });
    assert.equal(calls[1], 'https://example.org/booking/i18n/en.json');
  });
});
