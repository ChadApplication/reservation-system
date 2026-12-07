// Loads the Apps Script sources into a vm context (one shared global scope, exactly like
// an Apps Script project) with in-memory service fakes, and offers test helpers.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const F = require('./fakes.js');

const GAS = path.join(__dirname, '..', '..', '..', 'gas');
const PROJECT_FOLDERS = { public: ['core', 'shared', 'public'], admin: ['core', 'shared', 'admin'] };

const SECRET = 'test-secret-0123456789abcdef0123456789abcdef';
const CAL_ID = 'booking@group.calendar.google.com';
const PUBLIC_URL = 'https://script.google.com/macros/s/PUBLIC/exec';
// Monday 2026-12-07 09:00 Asia/Seoul
const DEFAULT_NOW = Date.parse('2026-12-07T09:00:00+09:00');

function sourceFiles(project) {
  const files = [];
  for (const folder of PROJECT_FOLDERS[project]) {
    const dir = path.join(GAS, folder);
    for (const name of fs.readdirSync(dir).sort()) {
      if (name.endsWith('.js')) files.push(path.join(dir, name));
    }
  }
  return files;
}

/** Plain copy of a value created in another realm (so deepStrictEqual works). */
function plain(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }

function loadProject(project, services, clock, options) {
  const opts = options || {};
  const context = vm.createContext({
    ...services,
    console: { log() {}, error() {}, warn() {} },
    __clock: clock
  });
  vm.runInContext('Date.now = function () { return __clock.now; };', context);
  let files = sourceFiles(project);
  if (opts.reverse) files = files.slice().reverse();
  for (const file of files) vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  return context;
}

function hmacHex(message, secret) {
  return crypto.createHmac('sha256', secret).update(message).digest('hex');
}

function createEnv(options) {
  const opts = options || {};
  const clock = { now: opts.now || DEFAULT_NOW };
  const ss = new F.FakeSpreadsheet('SHEET_TEST_ID');
  const mail = F.makeMailApp();
  const calendar = F.makeCalendarApp();
  calendar.addCalendar(CAL_ID);
  const logs = [];

  function servicesFor(project) {
    const lockPair = F.makeLockService();
    const propsPair = F.makeProperties(project === 'public' ? { HMAC_SECRET: opts.secret || SECRET } : {});
    const scriptApp = F.makeScriptApp(project === 'public' ? PUBLIC_URL : 'https://script.google.com/macros/s/ADMIN/exec');
    const services = {
      SpreadsheetApp: F.makeSpreadsheetApp(ss),
      MailApp: mail,
      CalendarApp: calendar,
      LockService: lockPair.service,
      Utilities: F.makeUtilities(),
      PropertiesService: propsPair.service,
      ScriptApp: scriptApp,
      HtmlService: F.makeHtmlService((name) => fs.readFileSync(path.join(GAS, project, name + '.html'), 'utf8')),
      ContentService: F.makeContentService(),
      Session: { getEffectiveUser: () => ({ getEmail: () => 'deployer@example.com' }) },
      Logger: { log: (m) => logs.push(String(m)) }
    };
    return { services, lock: lockPair.lock, props: propsPair.store, scriptApp };
  }

  const pubParts = servicesFor('public');
  const pub = loadProject('public', pubParts.services, clock, { reverse: opts.reverse });

  const env = {
    clock, ss, mail, calendar, logs, pub,
    lock: pubParts.lock,
    props: pubParts.props,
    scriptApp: pubParts.scriptApp,
    secret: opts.secret || SECRET,
    calendarId: CAL_ID,
    publicUrl: PUBLIC_URL,
    _admin: null,

    sheet(name) { return ss.getSheetByName(name); },

    setSettings(map) {
      const sh = env.sheet('설정');
      const h = sh.headers();
      const keyCol = h.indexOf('key') + 1;
      const valCol = h.indexOf('value') + 1;
      for (const [k, v] of Object.entries(map)) {
        let row = 0;
        for (let r = 2; r <= sh.getLastRow(); r++) if (sh._get(r, keyCol) === k) row = r;
        if (!row) { row = sh.getLastRow() + 1; sh._set(row, keyCol, k); }
        sh._set(row, valCol, v);
      }
    },

    reservations() { return env.sheet('예약').rowsAsObjects(); },
    reservation(id) { return env.reservations().find((r) => r.id === id); },
    logRows() { return env.sheet('처리기록').rowsAsObjects(); },
    events() { return [...calendar.getCalendarById(CAL_ID).events.values()]; },

    /** Write a reservation row directly, as if a request had been recorded earlier. */
    seedReservation(fields) {
      const sh = env.sheet('예약');
      const h = sh.headers();
      const row = sh.getLastRow() + 1;
      const defaults = {
        id: 'R20261208-AAAAAA', '접수시각': '2026-12-07T08:00:00+09:00',
        '시작': '2026-12-08T00:00:00+09:00', '끝': '2026-12-09T00:00:00+09:00', '종일': true,
        '이름': 'Alice Kim', '이메일': 'alice@example.com', '목적': 'Thesis meeting', '추가항목(JSON)': '{}',
        '언어': 'en', '상태': '대기', '처리시각': '', '처리경로': '', '캘린더일정ID': '', '메모': ''
      };
      const values = { ...defaults, ...fields };
      h.forEach((label, i) => sh._set(row, i + 1, values[label] === undefined ? '' : values[label]));
      return values.id;
    },

    post(body) {
      const out = pub.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body), type: 'text/plain' } });
      assertJson(out);
      return JSON.parse(out.getContent());
    },

    get(params) {
      const out = pub.doGet({ parameter: params });
      if (out.mime) return JSON.parse(out.getContent());
      return out; // HtmlOutput
    },

    token(id, action) { return hmacHex(`rs1|${id}|${action}`, env.secret); },

    /** Simulate the owner editing the 상태 cell (value already changed, then trigger fires). */
    editStatus(id, newValue, project) {
      const sh = env.sheet('예약');
      const h = sh.headers();
      const idCol = h.indexOf('id') + 1;
      const stCol = h.indexOf('상태') + 1;
      let row = 0;
      for (let r = 2; r <= sh.getLastRow(); r++) if (sh._get(r, idCol) === id) row = r;
      if (!row) throw new Error('no row for ' + id);
      const oldValue = sh._get(row, stCol);
      sh._set(row, stCol, newValue);
      const e = { range: sh.getRange(row, stCol), value: newValue, oldValue: oldValue === '' ? undefined : oldValue, source: ss };
      return (project || pub).onStatusEdit(e);
    },

    admin() {
      if (!env._admin) {
        const parts = servicesFor('admin');
        const ctx = loadProject('admin', parts.services, clock);
        ctx.setupAdmin(ss.getId(), env.secret);
        env._admin = { ctx, lock: parts.lock, props: parts.props };
      }
      return env._admin.ctx;
    }
  };

  pub.setup();
  const base = {
    calendar_id: opts.calendarId === undefined ? CAL_ID : opts.calendarId,
    owner_email: 'owner@example.com',
    public_url: 'https://example.github.io/booking/',
    webapp_url: PUBLIC_URL
  };
  env.setSettings({ ...base, ...(opts.settings || {}) });
  return env;
}

function assertJson(out) {
  if (!out || out.mime !== 'application/json') throw new Error('expected a JSON ContentService output');
}

module.exports = { createEnv, loadProject, sourceFiles, plain, hmacHex, SECRET, CAL_ID, PUBLIC_URL, DEFAULT_NOW, GAS };
