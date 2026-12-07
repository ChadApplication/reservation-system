'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const Defaults = require('../../gas/core/defaults.js');
const { createEnv, plain, GAS } = require('./helpers/gasenv.js');

// ---------- setup ----------

test('setup: creates the five tabs with headers, text formats and the status dropdown', () => {
  const env = createEnv();
  for (const [key, name] of Object.entries(Defaults.TABS)) {
    const sh = env.sheet(name);
    assert.ok(sh, name);
    assert.deepEqual(sh.headers(), Defaults.HEADERS[key].map((h) => h.label));
    assert.equal(sh.frozenRows, 1);
  }
  const res = env.sheet('예약');
  const statusCol = res.headers().indexOf('상태') + 1;
  const v = res.validations.find((x) => x.col === statusCol);
  assert.deepEqual(plain(v.rule.values), ['대기', '확정', '거절', '취소']);
  assert.equal(v.rule.allowInvalid, false);
  const startCol = res.headers().indexOf('시작') + 1;
  assert.ok(res.formats.some((f) => f.col === startCol && f.format === '@'));
});

test('setup: seeds default settings and all mail templates, secret, SHEET_ID and one trigger', () => {
  const env = createEnv({ secret: 'preset-secret-value-0123456789abcdef' });
  const keys = env.sheet('설정').rowsAsObjects().map((r) => r.key);
  assert.deepEqual(keys, Defaults.SETTINGS.map((s) => s.key));
  const tpl = env.sheet('메일문구').rowsAsObjects().map((r) => `${r['종류']}/${r['언어']}`);
  assert.equal(tpl.length, Defaults.REQUESTER_KINDS.length * 3 + Defaults.OWNER_KINDS.length);
  for (const kind of Defaults.REQUESTER_KINDS) for (const lang of Defaults.LANGS) assert.ok(tpl.includes(`${kind}/${lang}`));
  assert.equal(env.props.get('SHEET_ID'), 'SHEET_TEST_ID');
  assert.equal(env.props.get('HMAC_SECRET'), 'preset-secret-value-0123456789abcdef', 'existing secret kept');
  assert.equal(env.scriptApp.triggers.length, 1);
  assert.equal(env.scriptApp.triggers[0].handler, 'onStatusEdit');
  assert.equal(env.scriptApp.triggers[0].eventType, 'ON_EDIT');
});

test('setup: re-running never overwrites existing values and adds no duplicates', () => {
  const env = createEnv();
  env.setSettings({ timezone: 'Asia/Shanghai', slot_mode: 'time' });
  const tplSheet = env.sheet('메일문구');
  tplSheet._set(2, 3, 'My own subject {date}');
  env.seedReservation({});
  const before = JSON.stringify(env.ss.sheets.map((s) => s.data));
  const report = plain(env.pub.setup());
  assert.deepEqual(report, []);
  assert.equal(JSON.stringify(env.ss.sheets.map((s) => s.data)), before);
  assert.equal(env.scriptApp.triggers.length, 1);
});

test('setup: a missing setting row or template row is added back on re-run, others untouched', () => {
  const env = createEnv();
  const settings = env.sheet('설정');
  const row = settings.rowsAsObjects().findIndex((r) => r.key === 'horizon_days') + 2;
  settings.deleteRow(row);
  env.setSettings({ slot_minutes: '30' });
  const report = plain(env.pub.setup());
  assert.deepEqual(report, ['setting added: horizon_days']);
  const map = Object.fromEntries(settings.rowsAsObjects().map((r) => [r.key, r.value]));
  assert.equal(map.slot_minutes, '30');
  assert.equal(map.horizon_days, '60');
});

test('setup: generates a secret when none exists', () => {
  const env = createEnv();
  assert.ok(env.props.get('HMAC_SECRET').length >= 32);
  assert.match(env.pub.printAdminSetup(), /^setupAdmin\("SHEET_TEST_ID", ".+"\)$/);
});

// ---------- admin ----------

test('admin: setupAdmin stores sheet id and secret; rejects a wrong id or short secret', () => {
  const env = createEnv();
  const admin = env.admin();
  assert.equal(env._admin.props.get('SHEET_ID'), 'SHEET_TEST_ID');
  assert.equal(env._admin.props.get('HMAC_SECRET'), env.secret);
  assert.throws(() => admin.setupAdmin('OTHER', env.secret), /not found/);
  assert.throws(() => admin.setupAdmin('SHEET_TEST_ID', 'short'), /secret/);
});

test('admin: lists pending and upcoming confirmed reservations sorted by start', () => {
  const env = createEnv();
  env.seedReservation({ id: 'R20261208-PPPPP2', '시작': '2026-12-10T00:00:00+09:00', '끝': '2026-12-11T00:00:00+09:00' });
  env.seedReservation({ id: 'R20261208-PPPPP1' });
  env.seedReservation({ id: 'R20261208-CCCCCC', '상태': '확정', '시작': '2026-12-09T00:00:00+09:00', '끝': '2026-12-10T00:00:00+09:00' });
  env.seedReservation({ id: 'R20261201-OLDOLD', '상태': '확정', '시작': '2026-12-01T00:00:00+09:00', '끝': '2026-12-02T00:00:00+09:00' });
  env.seedReservation({ id: 'R20261208-RRRRRR', '상태': '거절' });
  const list = plain(env.admin().adminListReservations());
  assert.deepEqual(list.pending.map((r) => r.id), ['R20261208-PPPPP1', 'R20261208-PPPPP2']);
  assert.deepEqual(list.confirmed.map((r) => r.id), ['R20261208-CCCCCC']);
  assert.equal(list.pending[0].date, '2026-12-08 (화)');
});

test('admin: add and delete blocks; invalid input rejected; availability follows', () => {
  const env = createEnv();
  const admin = env.admin();
  assert.equal(plain(admin.adminAddBlock('2026-12-24', '2026-12-26', 'holiday')).ok, true);
  assert.equal(plain(admin.adminAddBlock('24/12/2026', '', '')).ok, false);
  assert.equal(plain(admin.adminAddBlock('2026-12-24 10:00', '', '')).ok, false);
  assert.equal(plain(admin.adminAddBlock('2026-12-24', '2026-12-23', '')).ok, false);
  let av = env.get({ action: 'availability', from: '2026-12-23', to: '2026-12-28' });
  assert.deepEqual(av.slots.map((s) => s.status), ['free', 'blocked', 'blocked', 'closed', 'closed', 'free']);
  const blocks = plain(admin.adminListBlocks());
  assert.equal(blocks.length, 1);
  assert.equal(plain(admin.adminDeleteBlock(blocks[0].rowIndex, 'wrong', '')).ok, false);
  assert.equal(plain(admin.adminDeleteBlock(blocks[0].rowIndex, blocks[0].start, blocks[0].end)).ok, true);
  av = env.get({ action: 'availability', from: '2026-12-24', to: '2026-12-24' });
  assert.equal(av.slots[0].status, 'free');
});

test('admin: settings save validates timezone names and numeric ranges; nothing written on error', () => {
  const env = createEnv();
  const admin = env.admin();
  const bad = plain(admin.adminSaveSettings({ timezone: 'Asia/Atlantis', slot_minutes: '5', horizon_days: '30' }));
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length, 2);
  const map = () => Object.fromEntries(env.sheet('설정').rowsAsObjects().map((r) => [r.key, r.value]));
  assert.equal(map().horizon_days, '60', 'valid value in a failed batch is not written');
  const good = plain(admin.adminSaveSettings({ timezone: 'Asia/Shanghai', slot_minutes: '30', open_days: 'mon,wed' }));
  assert.equal(good.ok, true);
  assert.equal(map().timezone, 'Asia/Shanghai');
  assert.equal(map().open_days, 'MON,WED');
  assert.equal(env.get({ action: 'config' }).tz, 'Asia/Shanghai');
  assert.equal(plain(admin.adminGetSettings()).find((s) => s.key === 'slot_minutes').value, '30');
});

test('admin: unknown action is refused', () => {
  const env = createEnv();
  const id = env.seedReservation({});
  assert.equal(plain(env.admin().adminAction(id, 'delete')).code, 'unknown_action');
  assert.equal(env.reservation(id)['상태'], '대기');
});

test('admin: doGet serves the admin page', () => {
  const env = createEnv();
  const out = env.admin().doGet();
  assert.equal(out.title, '예약 관리');
  assert.ok(out.getContent().includes('adminListReservations'));
});

// ---------- build ----------

test('build: build-gas.mjs produces public and admin bundles with core + shared + project files', () => {
  const root = path.join(GAS, '..');
  const out = execFileSync(process.execPath, [path.join(root, 'scripts', 'build-gas.mjs')], { encoding: 'utf8' });
  assert.match(out, /build\/public: \d+ files/);
  const pub = fs.readdirSync(path.join(root, 'build', 'public'));
  const adm = fs.readdirSync(path.join(root, 'build', 'admin'));
  for (const f of ['core-slots.js', 'shared-actions.js', 'api.js', 'setup.js', 'trigger.js', 'appsscript.json']) assert.ok(pub.includes(f), f);
  for (const f of ['core-slots.js', 'shared-actions.js', 'admin.js', 'Admin.html', 'appsscript.json']) assert.ok(adm.includes(f), f);
  assert.ok(!pub.includes('admin.js') && !adm.includes('api.js'));
  assert.ok(!pub.some((f) => f.startsWith('.')), 'no dotfiles');
  const pubManifest = JSON.parse(fs.readFileSync(path.join(root, 'build', 'public', 'appsscript.json'), 'utf8'));
  const admManifest = JSON.parse(fs.readFileSync(path.join(root, 'build', 'admin', 'appsscript.json'), 'utf8'));
  assert.deepEqual(pubManifest.webapp, { executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' });
  assert.deepEqual(admManifest.webapp, { executeAs: 'USER_DEPLOYING', access: 'MYSELF' });
  assert.equal(pubManifest.runtimeVersion, 'V8');
});
