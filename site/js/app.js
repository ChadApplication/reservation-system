// UI wiring for the booking page. All logic that can be tested without a DOM
// lives in ./lib; this file reads state, renders with textContent (never
// innerHTML with data) and handles events.

import { createApi } from './lib/api.js';
import {
  bookingWindow,
  buildMonthGrid,
  compareMonth,
  groupSlotsByDate,
  monthQueryRange,
  shiftMonth,
  statusToCell,
  summarizeDay,
} from './lib/calendar.js';
import {
  DEFAULT_TZ,
  addDays,
  daysInMonth,
  dateKey,
  formatDateLong,
  formatMonthLabel,
  formatTimeRange,
  isValidTimeZone,
  parseDateKey,
  slotDateKey,
  timeZoneLabelParts,
  todayKey,
  weekdayNames,
  weekdayOf,
} from './lib/dates.js';
import {
  LANGUAGES,
  createTranslator,
  isSupportedLang,
  langInfo,
  loadMessages,
  readStoredLang,
  resolveLang,
  writeStoredLang,
} from './lib/i18n.js';
import { createMockApi } from './lib/mock-api.js';
import { pickDates, prefetchRange, rangeCovers } from './lib/prefetch.js';
import { LIMITS, buildExtra, enabledExtraFields, validateRequest } from './lib/validation.js';

// ---------------------------------------------------------------- setup

const siteConfig = window.RESERVATION_CONFIG ?? {};
const params = new URLSearchParams(window.location.search);
const isDemo = !siteConfig.apiUrl || params.get('demo') === '1';
const api = isDemo
  ? createMockApi({ mode: params.get('mode') === 'time' ? 'time' : 'day', delayMs: 350 })
  : createApi({ apiUrl: siteConfig.apiUrl });

const FORM_KEYS = ['name', 'email', 'purpose', 'phone', 'affiliation', 'memo'];

const $ = (id) => document.getElementById(id);
const els = {
  langSelect: $('lang-select'),
  demoBadge: $('demo-badge'),
  demoNote: $('demo-note'),
  tzNote: $('tz-note'),
  live: $('live'),
  loadError: $('load-error'),
  retry: $('retry-button'),
  calendarView: $('calendar-view'),
  calNotice: $('cal-notice'),
  prev: $('prev-month'),
  next: $('next-month'),
  monthLabel: $('month-label'),
  instructions: $('cal-instructions'),
  calendarWrap: $('calendar-wrap'),
  calendarLoading: $('calendar-loading'),
  weekdayRow: $('weekday-row'),
  calendarBody: $('calendar-body'),
  timesView: $('times-view'),
  timesTitle: $('times-title'),
  timesEmpty: $('times-empty'),
  timesList: $('times-list'),
  timesClose: $('times-close'),
  formView: $('form-view'),
  formTitle: $('form-title'),
  formSelected: $('form-selected'),
  formMessage: $('form-message'),
  form: $('request-form'),
  extraFields: $('extra-fields'),
  submit: $('submit-button'),
  back: $('back-button'),
  successView: $('success-view'),
  successTitle: $('success-title'),
  successWhen: $('success-when'),
  successBody: $('success-body'),
  again: $('again-button'),
};

const state = {
  lang: 'en',
  t: createTranslator(),
  config: null,
  configPromise: null, // F1: config request started at page load
  prefetch: null, // F1: { range, promise } availability request started at page load
  tz: DEFAULT_TZ,
  mode: 'day',
  fields: [],
  today: null,
  window: null,
  view: null, // {year, month}
  months: new Map(), // "YYYY-MM" -> Map(dateKey -> slots[])
  loadingMonth: null,
  requestSeq: 0,
  focusKey: null,
  selectedDate: null,
  selectedSlot: null,
  screen: 'calendar', // calendar | form | success
  submitting: false,
  fieldErrors: {},
  formMessageKey: null,
  calNoticeKey: null,
  loadErrorRetry: null,
  lastRequest: null, // {slot, email} shown on the success screen
};

const t = (key, vars) => state.t(key, vars);
const locale = () => langInfo(state.lang).locale;
const weekStart = () => langInfo(state.lang).weekStart;
const monthKeyOf = (year, month) => `${year}-${String(month).padStart(2, '0')}`;

function getStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- i18n

const messageCache = new Map();

function getMessages(lang) {
  if (!messageCache.has(lang)) {
    const p = loadMessages(lang, { baseUrl: document.baseURI }).catch((err) => {
      messageCache.delete(lang);
      throw err;
    });
    messageCache.set(lang, p);
  }
  return messageCache.get(lang);
}

async function setLanguage(lang, { persist = false } = {}) {
  const code = resolveLang(lang);
  let fallback = {};
  let messages = {};
  try {
    fallback = await getMessages('en');
  } catch {
    // keep the English text already in the HTML
  }
  try {
    messages = code === 'en' ? fallback : await getMessages(code);
  } catch {
    messages = fallback;
  }
  state.lang = code;
  state.t = createTranslator(messages, fallback);
  if (persist) writeStoredLang(getStorage(), code);
  els.langSelect.value = code;
  renderAll();
}

function applyStaticText() {
  const info = langInfo(state.lang);
  document.documentElement.lang = info.htmlLang;
  document.title = t('page.docTitle');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-label]')) {
    const text = t(el.dataset.i18nLabel);
    el.setAttribute('aria-label', text);
    el.title = text;
  }
}

function setupLanguageSelect() {
  els.langSelect.replaceChildren(
    ...LANGUAGES.map((l) => {
      const opt = document.createElement('option');
      opt.value = l.code;
      opt.lang = l.htmlLang;
      opt.textContent = l.name;
      return opt;
    }),
  );
  els.langSelect.addEventListener('change', () => setLanguage(els.langSelect.value, { persist: true }));
}

// ---------------------------------------------------------------- helpers

function announce(text) {
  els.live.textContent = '';
  window.setTimeout(() => {
    els.live.textContent = text;
  }, 60);
}

function setNotice(el, text) {
  el.textContent = text ?? '';
}

function showLoadError(retry) {
  state.loadErrorRetry = retry;
  setNotice(els.loadError, t('load.error'));
  els.retry.hidden = false;
}

function hideLoadError() {
  state.loadErrorRetry = null;
  setNotice(els.loadError, '');
  els.retry.hidden = true;
}

function slotsFor(key) {
  if (!state.view) return [];
  const { year, month } = parseDateKey(key);
  return state.months.get(monthKeyOf(year, month))?.get(key) ?? [];
}

function describeSlot(slot) {
  const key = slotDateKey(slot, state.tz);
  const date = formatDateLong(key, locale());
  if (slot.allDay) return t('form.allDay', { date });
  return t('form.timed', { date, time: formatTimeRange(slot.start, slot.end, state.tz, locale()) });
}

function showScreen(name) {
  state.screen = name;
  els.calendarView.hidden = name !== 'calendar';
  els.formView.hidden = name !== 'form';
  els.successView.hidden = name !== 'success';
}

// ---------------------------------------------------------------- rendering

function renderAll() {
  applyStaticText();
  renderTimeZoneNote();
  renderCalendar();
  renderTimes();
  renderFormText();
  renderSuccess();
  if (state.loadErrorRetry) setNotice(els.loadError, t('load.error'));
  setNotice(els.calNotice, state.calNoticeKey ? t(state.calNoticeKey) : '');
}

function renderTimeZoneNote() {
  if (!state.config) {
    els.tzNote.textContent = '';
    return;
  }
  els.tzNote.textContent = t('tz.label', timeZoneLabelParts(state.tz, locale()));
}

function pickFocusKey(grid, data) {
  const inMonth = grid.weeks.flat().filter((c) => c.inMonth).map((c) => c.key);
  if (state.focusKey && inMonth.includes(state.focusKey)) return state.focusKey;
  if (state.selectedDate && inMonth.includes(state.selectedDate)) return state.selectedDate;
  const firstOpen = inMonth.find((k) => summarizeDay(data?.get(k)).selectable);
  if (firstOpen) return firstOpen;
  if (inMonth.includes(state.today)) return state.today;
  return inMonth[0];
}

function renderCalendar() {
  if (!state.view) return;
  const { year, month } = state.view;
  const mk = monthKeyOf(year, month);
  const data = state.months.get(mk);
  const loading = state.loadingMonth === mk;
  const hadFocus = els.calendarBody.contains(document.activeElement);

  els.monthLabel.textContent = formatMonthLabel(year, month, locale());
  els.prev.disabled = compareMonth(state.view, state.window.minMonth) <= 0;
  els.next.disabled = compareMonth(state.view, state.window.maxMonth) >= 0;
  els.instructions.textContent = `${t(state.mode === 'time' ? 'cal.instructions.time' : 'cal.instructions.day')} ${t('cal.keyboard')}`;
  els.calendarWrap.setAttribute('aria-busy', String(loading));
  els.calendarLoading.hidden = !loading;

  const shortNames = weekdayNames(locale(), weekStart(), 'short');
  const longNames = weekdayNames(locale(), weekStart(), 'long');
  els.weekdayRow.replaceChildren(
    ...shortNames.map((name, i) => {
      const th = document.createElement('th');
      th.scope = 'col';
      th.abbr = longNames[i];
      th.textContent = name;
      return th;
    }),
  );

  const grid = buildMonthGrid(year, month, weekStart());
  state.focusKey = pickFocusKey(grid, data);

  const rows = grid.weeks.map((week) => {
    const tr = document.createElement('tr');
    for (const cell of week) {
      const td = document.createElement('td');
      if (!cell.inMonth) {
        td.className = 'outside';
        tr.append(td);
        continue;
      }
      td.append(renderDayButton(cell, data, loading));
      tr.append(td);
    }
    return tr;
  });
  els.calendarBody.replaceChildren(...rows);

  if (hadFocus) els.calendarBody.querySelector(`button[data-date="${state.focusKey}"]`)?.focus();
}

function renderDayButton(cell, data, loading) {
  const pendingData = loading && !data;
  const summary = pendingData
    ? { kind: 'loading', selectable: false, labelKey: 'cal.loading', freeCount: 0 }
    : summarizeDay(data?.get(cell.key));

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `day day--${summary.kind}`;
  btn.dataset.date = cell.key;
  btn.tabIndex = cell.key === state.focusKey ? 0 : -1;
  if (!summary.selectable) btn.setAttribute('aria-disabled', 'true');
  if (cell.key === state.selectedDate) btn.classList.add('day--selected');

  let date = formatDateLong(cell.key, locale());
  if (cell.key === state.today) {
    btn.setAttribute('aria-current', 'date');
    btn.classList.add('day--today');
    date = `${date} (${t('cell.today')})`;
  }
  const status = t(summary.labelKey);
  btn.setAttribute(
    'aria-label',
    state.mode === 'time' && summary.freeCount > 0
      ? t('cell.labelCount', { date, status, count: summary.freeCount })
      : t('cell.label', { date, status }),
  );

  const num = document.createElement('span');
  num.className = 'day-num';
  num.textContent = String(cell.day);
  num.setAttribute('aria-hidden', 'true');
  const mark = document.createElement('span');
  mark.className = 'day-mark';
  mark.setAttribute('aria-hidden', 'true');
  btn.append(num, mark);
  if (!pendingData) {
    const text = document.createElement('span');
    text.className = 'day-status';
    text.setAttribute('aria-hidden', 'true');
    text.textContent = t(`status.short.${summary.kind}`);
    btn.append(text);
  }
  return btn;
}

function renderTimes() {
  const open = state.screen === 'calendar' && state.mode === 'time' && Boolean(state.selectedDate);
  els.timesView.hidden = !open;
  if (!open) return;
  const date = formatDateLong(state.selectedDate, locale());
  els.timesTitle.textContent = t('times.title', { date });
  const slots = slotsFor(state.selectedDate).filter((s) => !s.allDay);
  els.timesEmpty.hidden = slots.some((s) => s.status === 'free');
  els.timesList.replaceChildren(
    ...slots.map((slot) => {
      const cell = statusToCell(slot.status);
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `slot slot--${cell.kind}`;
      btn.dataset.start = slot.start;
      if (!cell.selectable) btn.setAttribute('aria-disabled', 'true');
      const time = formatTimeRange(slot.start, slot.end, state.tz, locale());
      btn.setAttribute('aria-label', t('times.slotLabel', { time, status: t(cell.labelKey) }));
      const mark = document.createElement('span');
      mark.className = 'slot-mark';
      mark.setAttribute('aria-hidden', 'true');
      const timeEl = document.createElement('span');
      timeEl.className = 'slot-time';
      timeEl.setAttribute('aria-hidden', 'true');
      timeEl.textContent = time;
      const statusEl = document.createElement('span');
      statusEl.className = 'slot-status';
      statusEl.setAttribute('aria-hidden', 'true');
      statusEl.textContent = t(cell.labelKey);
      btn.append(mark, timeEl, statusEl);
      li.append(btn);
      return li;
    }),
  );
}

function renderFormText() {
  if (state.selectedSlot) els.formSelected.textContent = t('form.selected', { when: describeSlot(state.selectedSlot) });
  setNotice(els.formMessage, state.formMessageKey ? t(state.formMessageKey) : '');
  renderFieldErrors();
  els.submit.textContent = t(state.submitting ? 'form.sending' : 'form.submit');
}

function renderSuccess() {
  if (!state.lastRequest) return;
  els.successWhen.textContent = t('result.when', { when: describeSlot(state.lastRequest.slot) });
  els.successBody.textContent = t('result.body', { email: state.lastRequest.email });
}

function renderExtraFields() {
  const nodes = state.fields.map((f) => {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    wrap.dataset.field = f.key;

    const label = document.createElement('label');
    label.htmlFor = `f-${f.key}`;
    const name = document.createElement('span');
    name.dataset.i18n = `form.${f.key}`;
    const tag = document.createElement('span');
    tag.className = f.required ? 'req' : 'opt';
    tag.dataset.i18n = f.required ? 'form.required' : 'form.optional';
    label.append(name, ' ', tag);

    let input;
    if (f.key === 'memo') {
      input = document.createElement('textarea');
      input.rows = 3;
    } else {
      input = document.createElement('input');
      input.type = f.key === 'phone' ? 'tel' : 'text';
      input.autocomplete = f.key === 'phone' ? 'tel' : 'organization';
      if (f.key === 'phone') input.inputMode = 'tel';
    }
    input.id = `f-${f.key}`;
    input.name = f.key;
    input.maxLength = LIMITS[f.key];
    if (f.required) {
      input.required = true;
      input.setAttribute('aria-required', 'true');
    }

    const error = document.createElement('p');
    error.className = 'field-error';
    error.id = `f-${f.key}-error`;
    error.hidden = true;

    wrap.append(label, input, error);
    return wrap;
  });
  els.extraFields.replaceChildren(...nodes);
  applyStaticText();
}

function errorText(err) {
  switch (err.code) {
    case 'required':
      return t('err.required');
    case 'email':
      return t('err.email');
    case 'tooLong':
      return t('err.tooLong', { max: err.max });
    case 'phone':
      return t('err.phone');
    default:
      return t('err.required');
  }
}

function renderFieldErrors() {
  for (const key of FORM_KEYS) {
    const input = els.form.elements.namedItem(key);
    const errEl = $(`f-${key}-error`);
    if (!input || !errEl) continue;
    if (input.dataset.describedby === undefined) {
      input.dataset.describedby = input.getAttribute('aria-describedby') ?? '';
    }
    const base = input.dataset.describedby;
    const err = state.fieldErrors[key];
    if (err) {
      input.setAttribute('aria-invalid', 'true');
      errEl.textContent = errorText(err);
      errEl.hidden = false;
      input.setAttribute('aria-describedby', [base, errEl.id].filter(Boolean).join(' '));
    } else {
      input.removeAttribute('aria-invalid');
      errEl.textContent = '';
      errEl.hidden = true;
      if (base) input.setAttribute('aria-describedby', base);
      else input.removeAttribute('aria-describedby');
    }
  }
}

// ---------------------------------------------------------------- data

async function loadConfig() {
  hideLoadError();
  els.calendarLoading.hidden = false;
  const pending = state.configPromise;
  state.configPromise = null;
  const res = await (pending ?? api.getConfig());
  els.calendarLoading.hidden = true;
  if (!res.ok) {
    showLoadError(() => loadConfig());
    return false;
  }
  state.config = res;
  state.tz = isValidTimeZone(res.tz) ? res.tz : DEFAULT_TZ;
  state.mode = res.mode === 'time' ? 'time' : 'day';
  state.fields = enabledExtraFields(res.fields);
  state.today = todayKey(state.tz);
  state.window = bookingWindow(state.today, Number.isFinite(res.horizonDays) ? res.horizonDays : 60);
  state.view = { ...state.window.minMonth };
  renderExtraFields();
  renderAll();
  await loadMonth();
  return true;
}

async function loadMonth({ force = false } = {}) {
  if (!state.view) return;
  const { year, month } = state.view;
  const mk = monthKeyOf(year, month);
  if (!force && state.months.has(mk)) {
    state.loadingMonth = null;
    renderCalendar();
    renderTimes();
    return;
  }
  const range = monthQueryRange(year, month, state.window.first, state.window.last);
  if (!range) {
    state.months.set(mk, new Map());
    renderCalendar();
    return;
  }
  if (force) state.prefetch = null;
  const seq = ++state.requestSeq;
  state.loadingMonth = mk;
  hideLoadError();
  renderCalendar();
  announce(t('cal.loading'));

  let res = null;
  const early = state.prefetch;
  if (early && rangeCovers(early.range, range)) {
    res = await early.promise;
    if (!res.ok && state.prefetch === early) state.prefetch = null;
  }
  if (!res || !res.ok) res = await api.getAvailability(range.from, range.to);
  if (seq !== state.requestSeq) return; // a newer month request superseded this one
  state.loadingMonth = null;
  if (!res.ok) {
    renderCalendar();
    showLoadError(() => loadMonth({ force: true }));
    return;
  }
  const data = pickDates(groupSlotsByDate(res.slots, state.tz), range.from, range.to);
  state.months.set(mk, data);
  renderCalendar();
  renderTimes();
  let openDays = 0;
  for (const slots of data.values()) if (summarizeDay(slots).selectable) openDays += 1;
  announce(t('cal.loaded', { month: formatMonthLabel(year, month, locale()), count: openDays }));
}

function goToMonth(target, focusKey = null) {
  if (compareMonth(target, state.window.minMonth) < 0 || compareMonth(target, state.window.maxMonth) > 0) return false;
  state.view = { year: target.year, month: target.month };
  state.focusKey = focusKey;
  state.calNoticeKey = null;
  setNotice(els.calNotice, '');
  renderCalendar();
  loadMonth();
  return true;
}

// ---------------------------------------------------------------- interaction

function selectDate(key) {
  state.focusKey = key;
  state.calNoticeKey = null;
  setNotice(els.calNotice, '');
  const slots = slotsFor(key);
  if (state.mode === 'day') {
    const slot = slots.find((s) => s.status === 'free');
    if (slot) {
      state.selectedDate = key;
      openForm(slot);
    }
    return;
  }
  state.selectedDate = key;
  renderCalendar();
  renderTimes();
  els.timesTitle.focus();
}

function closeTimes() {
  const key = state.selectedDate;
  state.selectedDate = null;
  renderCalendar();
  renderTimes();
  els.calendarBody.querySelector(`button[data-date="${key}"]`)?.focus();
}

function openForm(slot) {
  state.selectedSlot = slot;
  state.formMessageKey = null;
  state.fieldErrors = {};
  showScreen('form');
  renderFormText();
  els.formTitle.focus();
}

function backToCalendar(noticeKey = null) {
  state.selectedSlot = null;
  state.calNoticeKey = noticeKey;
  showScreen('calendar');
  setNotice(els.calNotice, noticeKey ? t(noticeKey) : '');
  renderCalendar();
  renderTimes();
  const focusTarget =
    state.mode === 'time' && state.selectedDate
      ? els.timesTitle
      : els.calendarBody.querySelector(`button[data-date="${state.focusKey}"]`);
  (focusTarget ?? els.calendarView).focus();
}

function onGridKeydown(ev) {
  const btn = ev.target.closest('button.day');
  if (!btn) return;
  const key = btn.dataset.date;
  const offset = (weekdayOf(key) - weekStart() + 7) % 7;
  let target;
  switch (ev.key) {
    case 'ArrowLeft':
      target = addDays(key, -1);
      break;
    case 'ArrowRight':
      target = addDays(key, 1);
      break;
    case 'ArrowUp':
      target = addDays(key, -7);
      break;
    case 'ArrowDown':
      target = addDays(key, 7);
      break;
    case 'Home':
      target = addDays(key, -offset);
      break;
    case 'End':
      target = addDays(key, 6 - offset);
      break;
    case 'PageUp':
    case 'PageDown': {
      const p = parseDateKey(key);
      const m = shiftMonth(p.year, p.month, ev.key === 'PageUp' ? -1 : 1);
      target = dateKey(m.year, m.month, Math.min(p.day, daysInMonth(m.year, m.month)));
      break;
    }
    default:
      return;
  }
  ev.preventDefault();
  const p = parseDateKey(target);
  const targetMonth = { year: p.year, month: p.month };
  if (compareMonth(targetMonth, state.view) !== 0) {
    if (goToMonth(targetMonth, target)) {
      els.calendarBody.querySelector(`button[data-date="${target}"]`)?.focus();
    }
    return;
  }
  state.focusKey = target;
  for (const b of els.calendarBody.querySelectorAll('button.day')) b.tabIndex = b.dataset.date === target ? 0 : -1;
  els.calendarBody.querySelector(`button[data-date="${target}"]`)?.focus();
}

function readForm() {
  const values = {};
  for (const key of FORM_KEYS) {
    const input = els.form.elements.namedItem(key);
    values[key] = input ? input.value : '';
  }
  return values;
}

function markSlotPending(slot) {
  const key = slotDateKey(slot, state.tz);
  const list = slotsFor(key);
  const i = list.findIndex((s) => s.start === slot.start);
  if (i >= 0) list[i] = { ...list[i], status: 'pending' };
}

function invalidateMonthOf(slot) {
  const p = parseDateKey(slotDateKey(slot, state.tz));
  state.months.delete(monthKeyOf(p.year, p.month));
  state.prefetch = null;
}

async function onSubmit(ev) {
  ev.preventDefault();
  if (state.submitting || !state.selectedSlot) return;
  const result = validateRequest(readForm(), state.fields);
  state.fieldErrors = result.errors;
  if (!result.valid) {
    state.formMessageKey = 'form.errorSummary';
    renderFormText();
    const first = FORM_KEYS.find((k) => result.errors[k]);
    els.form.elements.namedItem(first)?.focus();
    return;
  }
  state.formMessageKey = null;
  state.submitting = true;
  els.submit.disabled = true;
  els.back.disabled = true;
  renderFormText();

  const slot = state.selectedSlot;
  const honeypot = els.form.elements.namedItem('website');
  const res = await api.submitRequest({
    start: slot.start,
    end: slot.end,
    name: result.values.name,
    email: result.values.email,
    purpose: result.values.purpose,
    extra: buildExtra(result.values, state.fields),
    lang: state.lang,
    website: honeypot ? honeypot.value : '',
  });

  state.submitting = false;
  els.submit.disabled = false;
  els.back.disabled = false;
  renderFormText();

  if (res.ok) {
    markSlotPending(slot);
    state.lastRequest = { slot, email: result.values.email };
    state.selectedSlot = null;
    els.form.reset();
    state.fieldErrors = {};
    renderFieldErrors();
    showScreen('success');
    renderSuccess();
    els.successTitle.focus();
    return;
  }
  if (res.code === 'taken' || res.code === 'closed') {
    invalidateMonthOf(slot);
    backToCalendar(`code.${res.code}`);
    loadMonth({ force: true });
    return;
  }
  state.formMessageKey = `code.${res.code}`;
  renderFormText();
}

function onAgain() {
  state.lastRequest = null;
  state.selectedDate = null;
  backToCalendar();
  loadMonth({ force: true });
}

function bindEvents() {
  els.prev.addEventListener('click', () => goToMonth(shiftMonth(state.view.year, state.view.month, -1)));
  els.next.addEventListener('click', () => goToMonth(shiftMonth(state.view.year, state.view.month, 1)));
  els.calendarBody.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button.day');
    if (!btn || btn.getAttribute('aria-disabled') === 'true') return;
    selectDate(btn.dataset.date);
  });
  els.calendarBody.addEventListener('keydown', onGridKeydown);
  els.timesList.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button.slot');
    if (!btn || btn.getAttribute('aria-disabled') === 'true') return;
    const slot = slotsFor(state.selectedDate).find((s) => s.start === btn.dataset.start);
    if (slot && slot.status === 'free') openForm(slot);
  });
  els.timesClose.addEventListener('click', closeTimes);
  els.form.addEventListener('submit', onSubmit);
  els.back.addEventListener('click', () => backToCalendar());
  els.again.addEventListener('click', onAgain);
  els.retry.addEventListener('click', () => state.loadErrorRetry?.());
}

// ---------------------------------------------------------------- start

async function init() {
  // F1: start both data requests at once, before language files and config.
  state.configPromise = api.getConfig();
  const early = prefetchRange();
  state.prefetch = { range: early, promise: api.getAvailability(early.from, early.to) };
  for (const key of ['name', 'email', 'purpose']) {
    const input = els.form.elements.namedItem(key);
    if (input) input.maxLength = LIMITS[key];
  }
  setupLanguageSelect();
  bindEvents();
  showScreen('calendar');
  if (isDemo) {
    els.demoBadge.hidden = false;
    els.demoNote.hidden = false;
  }

  const explicit = [params.get('lang'), readStoredLang(getStorage())].find((c) => isSupportedLang(c)) ?? null;
  await setLanguage(explicit ?? 'en');
  const ok = await loadConfig();
  const preferred = state.config?.defaultLang;
  if (ok && !explicit && isSupportedLang(preferred) && preferred !== state.lang) {
    await setLanguage(preferred);
  }
}

init();
