// In-memory fakes of the Apps Script services used by gas/shared, gas/public and gas/admin.
// They model only the behaviour the code relies on.
'use strict';

const crypto = require('node:crypto');

// ---------- Spreadsheet ----------

function normalizeIn(v) {
  // Sheets hides a leading apostrophe (it only forces text).
  if (typeof v === 'string' && v.startsWith("'")) return v.slice(1);
  return v === undefined || v === null ? '' : v;
}

class FakeRange {
  constructor(sheet, row, col, numRows, numCols) {
    if (row < 1 || col < 1) throw new Error(`bad range ${row},${col}`);
    Object.assign(this, { sheet, row, col, numRows: numRows || 1, numCols: numCols || 1 });
  }
  getSheet() { return this.sheet; }
  getRow() { return this.row; }
  getColumn() { return this.col; }
  getNumRows() { return this.numRows; }
  getNumColumns() { return this.numCols; }
  getValues() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const line = [];
      for (let c = 0; c < this.numCols; c++) line.push(this.sheet._get(this.row + r, this.col + c));
      out.push(line);
    }
    return out;
  }
  getValue() { return this.sheet._get(this.row, this.col); }
  setValue(v) {
    for (let r = 0; r < this.numRows; r++) for (let c = 0; c < this.numCols; c++) this.sheet._set(this.row + r, this.col + c, v);
    return this;
  }
  setValues(values) {
    values.forEach((line, r) => line.forEach((v, c) => this.sheet._set(this.row + r, this.col + c, v)));
    return this;
  }
  setNumberFormat(f) {
    this.sheet.formats.push({ row: this.row, col: this.col, numRows: this.numRows, numCols: this.numCols, format: f });
    return this;
  }
  setDataValidation(rule) {
    this.sheet.validations.push({ row: this.row, col: this.col, numRows: this.numRows, rule });
    return this;
  }
}

class FakeSheet {
  constructor(ss, name) {
    this.ss = ss;
    this.name = name;
    this.data = [];
    this.formats = [];
    this.validations = [];
    this.frozenRows = 0;
    this.appended = []; // raw values passed to appendRow (before Sheets' apostrophe handling)
  }
  getName() { return this.name; }
  getParent() { return this.ss; }
  _get(r, c) {
    const line = this.data[r - 1];
    if (!line) return '';
    const v = line[c - 1];
    return v === undefined ? '' : v;
  }
  _set(r, c, v) {
    while (this.data.length < r) this.data.push([]);
    const line = this.data[r - 1];
    while (line.length < c) line.push('');
    line[c - 1] = normalizeIn(v);
  }
  getLastRow() {
    for (let r = this.data.length; r >= 1; r--) {
      if (this.data[r - 1].some((v) => v !== '' && v !== null && v !== undefined)) return r;
    }
    return 0;
  }
  getLastColumn() {
    let max = 0;
    this.data.forEach((line) => {
      for (let c = line.length; c >= 1; c--) {
        if (line[c - 1] !== '' && line[c - 1] !== null && line[c - 1] !== undefined) { max = Math.max(max, c); break; }
      }
    });
    return max;
  }
  getMaxRows() { return Math.max(1000, this.data.length); }
  getRange(row, col, numRows, numCols) { return new FakeRange(this, row, col, numRows, numCols); }
  getDataRange() { return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  appendRow(values) {
    this.appended.push(values.slice());
    const r = this.getLastRow() + 1;
    values.forEach((v, i) => this._set(r, i + 1, v));
    return this;
  }
  deleteRow(r) { this.data.splice(r - 1, 1); return this; }
  setFrozenRows(n) { this.frozenRows = n; return this; }
  autoResizeColumns() { return this; }

  // Test helpers
  headers() { return (this.data[0] || []).slice(); }
  rowsAsObjects() {
    const h = this.headers();
    const out = [];
    for (let r = 2; r <= this.getLastRow(); r++) {
      const o = {};
      h.forEach((label, i) => { o[label] = this._get(r, i + 1); });
      out.push(o);
    }
    return out;
  }
}

class FakeSpreadsheet {
  constructor(id) {
    this.id = id || 'SHEET_TEST_ID';
    this.sheets = [];
  }
  getId() { return this.id; }
  getSheetByName(name) { return this.sheets.find((s) => s.name === name) || null; }
  insertSheet(name) {
    if (this.getSheetByName(name)) throw new Error('sheet exists: ' + name);
    const s = new FakeSheet(this, name);
    this.sheets.push(s);
    return s;
  }
  getSheets() { return this.sheets.slice(); }
}

function makeSpreadsheetApp(ss) {
  return {
    getActiveSpreadsheet: () => ss,
    openById: (id) => {
      if (id !== ss.id) throw new Error('Spreadsheet not found: ' + id);
      return ss;
    },
    flush: () => {},
    newDataValidation: () => {
      const rule = { values: null, allowInvalid: true };
      const b = {
        requireValueInList: (values, showDropdown) => { rule.values = values.slice(); rule.dropdown = showDropdown; return b; },
        setAllowInvalid: (v) => { rule.allowInvalid = v; return b; },
        build: () => rule
      };
      return b;
    }
  };
}

// ---------- Mail ----------

function makeMailApp() {
  const mail = {
    sent: [],
    failWith: null, // set to an Error message to make every send throw
    sendEmail(arg, subject, body) {
      if (mail.failWith) throw new Error(mail.failWith);
      const msg = typeof arg === 'object' ? { ...arg } : { to: arg, subject, body };
      mail.sent.push(msg);
    },
    getRemainingDailyQuota: () => 100
  };
  return mail;
}

// ---------- Calendar ----------

class FakeEvent {
  constructor(cal, id, data) { Object.assign(this, data); this.cal = cal; this.id = id; }
  getId() { return this.id; }
  deleteEvent() { this.cal.events.delete(this.id); }
}

class FakeCalendar {
  constructor(id) { this.id = id; this.events = new Map(); this.seq = 0; }
  _add(data) {
    const id = `evt-${++this.seq}@google.com`;
    const ev = new FakeEvent(this, id, data);
    this.events.set(id, ev);
    return ev;
  }
  createEvent(title, start, end, options) {
    return this._add({ title, startMs: start.getTime(), endMs: end.getTime(), allDay: false, options: { ...options } });
  }
  createAllDayEvent(title, start, end, options) {
    return this._add({ title, startMs: start.getTime(), endMs: end.getTime(), allDay: true, options: { ...options } });
  }
  getEventById(id) { return this.events.get(id) || null; }
}

function makeCalendarApp() {
  const calendars = new Map();
  return {
    calendars,
    addCalendar(id) { const c = new FakeCalendar(id); calendars.set(id, c); return c; },
    getCalendarById: (id) => calendars.get(id) || null
  };
}

// ---------- Lock ----------

// One script lock per Apps Script project. `beforeAcquire` lets a test run another
// "execution" at the moment this one is about to take the lock (race simulation).
function makeLockService() {
  const lock = {
    held: false,
    acquisitions: 0,
    beforeAcquire: null,
    _take() {
      if (lock.beforeAcquire) {
        const fn = lock.beforeAcquire;
        lock.beforeAcquire = null;
        fn();
      }
      if (lock.held) return false;
      lock.held = true;
      lock.acquisitions++;
      return true;
    },
    waitLock() { if (!lock._take()) throw new Error('Lock timeout'); },
    tryLock() { return lock._take(); },
    releaseLock() { lock.held = false; },
    hasLock() { return lock.held; }
  };
  return { lock, service: { getScriptLock: () => lock } };
}

// ---------- Misc services ----------

function makeUtilities() {
  return {
    computeHmacSha256Signature(value, key) {
      const buf = crypto.createHmac('sha256', Buffer.from(String(key), 'utf8')).update(String(value), 'utf8').digest();
      return Array.from(buf, (b) => (b > 127 ? b - 256 : b)); // Apps Script returns signed bytes
    },
    getUuid: () => crypto.randomUUID()
  };
}

function makeProperties(initial) {
  const store = new Map(Object.entries(initial || {}));
  const props = {
    getProperty: (k) => (store.has(k) ? store.get(k) : null),
    setProperty: (k, v) => { store.set(k, String(v)); return props; },
    getProperties: () => Object.fromEntries(store)
  };
  return { store, service: { getScriptProperties: () => props } };
}

function makeScriptApp(url) {
  const triggers = [];
  return {
    triggers,
    getProjectTriggers: () => triggers.slice(),
    newTrigger(handler) {
      const t = { handler, getHandlerFunction: () => handler };
      const b = {
        forSpreadsheet: (ss) => { t.source = ss; return b; },
        onEdit: () => { t.eventType = 'ON_EDIT'; return b; },
        create: () => { triggers.push(t); return t; }
      };
      return b;
    },
    getService: () => ({ getUrl: () => url })
  };
}

function makeHtmlService(readFile) {
  function output(content) {
    const o = {
      content, title: '', meta: {},
      setTitle(t) { o.title = t; return o; },
      addMetaTag(k, v) { o.meta[k] = v; return o; },
      getContent() { return o.content; }
    };
    return o;
  }
  return {
    createHtmlOutput: (html) => output(html),
    createHtmlOutputFromFile: (name) => output(readFile(name))
  };
}

function makeContentService() {
  return {
    MimeType: { JSON: 'application/json', TEXT: 'text/plain' },
    createTextOutput(text) {
      const o = { text, mime: null, setMimeType(m) { o.mime = m; return o; }, getContent() { return o.text; } };
      return o;
    }
  };
}

module.exports = {
  FakeSpreadsheet,
  makeSpreadsheetApp,
  makeMailApp,
  makeCalendarApp,
  makeLockService,
  makeUtilities,
  makeProperties,
  makeScriptApp,
  makeHtmlService,
  makeContentService
};
