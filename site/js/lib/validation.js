// Client-side validation of the request form.
// The server validates again; these checks only give fast, friendly feedback.

/** Maximum lengths (characters, after trimming). */
export const LIMITS = Object.freeze({
  name: 100,
  email: 254,
  purpose: 1000,
  phone: 40,
  affiliation: 200,
  memo: 1000,
});

/** Optional fields the page knows how to render (config.fields keys). */
export const EXTRA_FIELD_KEYS = Object.freeze(['phone', 'affiliation', 'memo']);

const CORE_FIELDS = Object.freeze(['name', 'email', 'purpose']);

// Practical address check: local@domain.tld, no spaces, domain labels without
// leading/trailing hyphens, at least one dot in the domain.
const EMAIL_RE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

const PHONE_RE = /^[0-9+()\-.\s]+$/;

export function isValidEmail(value) {
  const s = String(value ?? '').trim();
  if (s.length === 0 || s.length > LIMITS.email) return false;
  if (!EMAIL_RE.test(s)) return false;
  const local = s.slice(0, s.indexOf('@'));
  return local.length <= 64 && !local.startsWith('.') && !local.endsWith('.') && !local.includes('..');
}

/** Known optional fields enabled by config, in config order, without duplicates. */
export function enabledExtraFields(fields) {
  const seen = new Set();
  const out = [];
  for (const f of Array.isArray(fields) ? fields : []) {
    if (!f || !EXTRA_FIELD_KEYS.includes(f.key) || seen.has(f.key)) continue;
    seen.add(f.key);
    out.push({ key: f.key, required: Boolean(f.required) });
  }
  return out;
}

/**
 * Validate form values.
 * @param {Record<string,string>} values raw values (name, email, purpose, phone, ...)
 * @param {Array<{key:string, required:boolean}>} fields config.fields
 * @returns {{valid:boolean, errors:Record<string,{code:string, max?:number}>, values:Record<string,string>}}
 *   error codes: required | email | tooLong | phone
 */
export function validateRequest(values, fields = []) {
  const input = values ?? {};
  const extras = enabledExtraFields(fields);
  const clean = {};
  const errors = {};

  const check = (key, required) => {
    const v = String(input[key] ?? '').trim();
    clean[key] = v;
    if (v === '') {
      if (required) errors[key] = { code: 'required' };
      return;
    }
    if (v.length > LIMITS[key]) {
      errors[key] = { code: 'tooLong', max: LIMITS[key] };
      return;
    }
    if (key === 'email' && !isValidEmail(v)) errors[key] = { code: 'email' };
    if (key === 'phone' && !PHONE_RE.test(v)) errors[key] = { code: 'phone' };
  };

  for (const key of CORE_FIELDS) check(key, true);
  for (const f of extras) check(f.key, f.required);

  return { valid: Object.keys(errors).length === 0, errors, values: clean };
}

/** The `extra` object sent to the API: enabled optional fields with a value. */
export function buildExtra(cleanValues, fields = []) {
  const extra = {};
  for (const f of enabledExtraFields(fields)) {
    const v = cleanValues[f.key];
    if (typeof v === 'string' && v !== '') extra[f.key] = v;
  }
  return extra;
}
