import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { LIMITS, buildExtra, enabledExtraFields, isValidEmail, validateRequest } from '../../site/js/lib/validation.js';

const good = { name: 'Ann Lee', email: 'ann@example.com', purpose: 'Discuss the thesis plan' };

describe('email', () => {
  it('accepts common addresses', () => {
    for (const e of ['ann@example.com', 'a.b+tag@sub.example.co.kr', 'x_y@school.edu.cn', '  ann@example.com  ']) {
      assert.ok(isValidEmail(e), e);
    }
  });

  it('rejects malformed addresses', () => {
    for (const e of ['', 'ann', 'ann@', '@example.com', 'ann@example', 'ann @example.com', 'ann@exa mple.com',
      'ann@@example.com', '.ann@example.com', 'an..n@example.com', 'ann@-example.com', 'ann@example..com']) {
      assert.equal(isValidEmail(e), false, e);
    }
  });

  it('rejects addresses over 254 characters', () => {
    const long = `${'a'.repeat(60)}@${'b'.repeat(200)}.com`;
    assert.equal(isValidEmail(long), false);
  });
});

describe('validateRequest', () => {
  it('passes valid input and trims values', () => {
    const r = validateRequest({ ...good, name: '  Ann Lee  ' });
    assert.equal(r.valid, true);
    assert.deepEqual(r.errors, {});
    assert.equal(r.values.name, 'Ann Lee');
  });

  it('requires name, email and purpose (whitespace counts as empty)', () => {
    const r = validateRequest({ name: '   ', email: '', purpose: '' });
    assert.equal(r.valid, false);
    assert.deepEqual(r.errors, {
      name: { code: 'required' },
      email: { code: 'required' },
      purpose: { code: 'required' },
    });
  });

  it('flags a bad email format', () => {
    const r = validateRequest({ ...good, email: 'not-an-email' });
    assert.deepEqual(r.errors, { email: { code: 'email' } });
  });

  it('enforces maximum lengths at the boundary', () => {
    assert.equal(validateRequest({ ...good, name: 'a'.repeat(LIMITS.name) }).valid, true);
    assert.deepEqual(validateRequest({ ...good, name: 'a'.repeat(LIMITS.name + 1) }).errors, {
      name: { code: 'tooLong', max: LIMITS.name },
    });
    assert.deepEqual(validateRequest({ ...good, purpose: 'p'.repeat(LIMITS.purpose + 1) }).errors.purpose, {
      code: 'tooLong',
      max: LIMITS.purpose,
    });
  });

  it('optional fields: ignored unless enabled, required when config says so', () => {
    const fields = [
      { key: 'phone', required: true },
      { key: 'memo', required: false },
    ];
    assert.deepEqual(validateRequest(good, fields).errors, { phone: { code: 'required' } });
    assert.equal(validateRequest({ ...good, phone: '+82 10-1234-5678' }, fields).valid, true);
    assert.deepEqual(validateRequest({ ...good, phone: 'call me' }, fields).errors, { phone: { code: 'phone' } });
    assert.deepEqual(validateRequest({ ...good, phone: '1', memo: 'm'.repeat(LIMITS.memo + 1) }, fields).errors, {
      memo: { code: 'tooLong', max: LIMITS.memo },
    });
    // affiliation not enabled -> not validated even if too long
    assert.equal(validateRequest({ ...good, affiliation: 'x'.repeat(5000) }, []).valid, true);
  });

  it('enabledExtraFields keeps known keys once, in config order', () => {
    const out = enabledExtraFields([
      { key: 'memo' },
      { key: 'unknown', required: true },
      { key: 'phone', required: 1 },
      { key: 'memo', required: true },
      null,
    ]);
    assert.deepEqual(out, [
      { key: 'memo', required: false },
      { key: 'phone', required: true },
    ]);
  });

  it('buildExtra keeps enabled, non-empty optional values only', () => {
    const fields = [{ key: 'phone' }, { key: 'affiliation' }];
    const { values } = validateRequest({ ...good, phone: ' 010 ', affiliation: '', memo: 'hi' }, fields);
    assert.deepEqual(buildExtra(values, fields), { phone: '010' });
  });
});
