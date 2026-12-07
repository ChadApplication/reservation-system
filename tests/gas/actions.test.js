'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Defaults = require('../../gas/core/defaults.js');
const { createEnv, plain, PUBLIC_URL } = require('./helpers/gasenv.js');

function snapshot(env, id) {
  const row = { ...env.reservation(id) };
  const path = row['처리경로'];
  delete row['처리경로'];
  return {
    path,
    row,
    mails: env.mail.sent.map((m) => ({ ...m })),
    events: env.events().map((e) => ({ title: e.title, startMs: e.startMs, endMs: e.endMs, allDay: e.allDay, options: e.options })),
    log: env.logRows().map((l) => ({ id: l.id, action: l['동작'], result: l['결과'] }))
  };
}

/** Perform `action` on the seeded reservation through one of the three entry points. */
function run(pathName, action, seed) {
  const env = createEnv();
  const id = env.seedReservation(seed || {});
  let result;
  if (pathName === 'mail') {
    const page = env.get({ action, id, t: env.token(id, action) });
    assert.ok(page.getContent().includes('google.script.run'));
    result = env.pub.performAction(id, action, env.token(id, action));
  } else if (pathName === 'sheet') {
    const status = { confirm: '확정', reject: '거절', cancel: '취소' }[action];
    result = env.editStatus(id, status);
  } else {
    result = env.admin().adminAction(id, action);
  }
  return { env, id, result: plain(result) };
}

for (const action of ['confirm', 'reject']) {
  test(`actions: ${action} via mail link, sheet edit and admin produce identical row/mail/calendar results`, () => {
    const runs = ['mail', 'sheet', 'admin'].map((p) => run(p, action));
    const snaps = runs.map((r) => snapshot(r.env, r.id));
    assert.deepEqual(snaps.map((s) => s.path), ['메일', '시트', '관리자']);
    for (const s of snaps.slice(1)) {
      assert.deepEqual(s.row, snaps[0].row);
      assert.deepEqual(s.mails, snaps[0].mails);
      assert.deepEqual(s.events, snaps[0].events);
      assert.deepEqual(s.log, snaps[0].log);
    }
    const expected = action === 'confirm' ? '확정' : '거절';
    assert.equal(snaps[0].row['상태'], expected);
    assert.equal(snaps[0].row['처리시각'], '2026-12-07T09:00:00+09:00');
    assert.equal(snaps[0].mails.length, 1);
    assert.equal(snaps[0].mails[0].to, 'alice@example.com');
    if (action === 'confirm') {
      assert.equal(snaps[0].events.length, 1);
      assert.equal(snaps[0].row['캘린더일정ID'], 'evt-1@google.com');
      assert.match(snaps[0].mails[0].subject, /confirmed/);
    } else {
      assert.equal(snaps[0].events.length, 0);
      assert.match(snaps[0].mails[0].body, /example\.github\.io\/booking/);
    }
  });
}

test('actions: owner cancel of a confirmed booking via sheet and admin is identical', () => {
  const runs = ['sheet', 'admin'].map((p) => {
    const env = createEnv();
    const ev = env.calendar.getCalendarById(env.calendarId).createEvent('x', new Date(0), new Date(1), {});
    const id = env.seedReservation({ '상태': '확정', '캘린더일정ID': ev.getId() });
    const result = p === 'sheet' ? env.editStatus(id, '취소') : env.admin().adminAction(id, 'cancel');
    return { env, id, result };
  });
  const snaps = runs.map((r) => snapshot(r.env, r.id));
  assert.deepEqual(snaps[0].row, snaps[1].row);
  assert.deepEqual(snaps[0].mails, snaps[1].mails);
  assert.equal(snaps[0].row['상태'], '취소');
  assert.equal(snaps[0].row['캘린더일정ID'], '');
  assert.equal(snaps[0].events.length, 0);
  assert.deepEqual(snaps[0].mails.map((m) => m.to), ['alice@example.com']); // no owner notice for owner cancels
});

test('actions: confirm creates an all-day calendar event inviting the requester (day mode)', () => {
  const { env, id } = run('admin', 'confirm');
  const [ev] = env.events();
  assert.equal(ev.allDay, true);
  assert.equal(ev.startMs, Date.parse('2026-12-08T00:00:00+09:00'));
  assert.equal(ev.endMs, Date.parse('2026-12-09T00:00:00+09:00'));
  assert.equal(ev.options.guests, 'alice@example.com');
  assert.equal(ev.options.sendInvites, true);
  assert.equal(ev.title, '[예약] Alice Kim · Thesis meeting');
  assert.ok(ev.options.description.includes(id));
});

test('actions: confirm in time mode creates a timed event and mails in the requester language', () => {
  const env = createEnv({ settings: { slot_mode: 'time' } });
  const id = env.seedReservation({ '시작': '2026-12-08T10:00:00+09:00', '끝': '2026-12-08T11:00:00+09:00', '종일': false, '언어': 'zh' });
  env.admin().adminAction(id, 'confirm');
  const [ev] = env.events();
  assert.equal(ev.allDay, false);
  assert.equal(ev.startMs, Date.parse('2026-12-08T10:00:00+09:00'));
  assert.equal(ev.title, '[예약] Alice Kim · Thesis meeting');
  assert.match(env.mail.sent[0].body, /10:00–11:00 \(Asia\/Seoul\)/);
  const zhConfirmed = Defaults.TEMPLATES.find((x) => x.kind === 'confirmed' && x.lang === 'zh');
  assert.equal(env.mail.sent[0].subject, zhConfirmed.subject.replace('{date}', '2026-12-08 (周二)'));
});

test('actions: opening an email link without pressing the button changes nothing', () => {
  const env = createEnv();
  const id = env.seedReservation({});
  const before = JSON.stringify(env.reservations());
  for (const action of ['confirm', 'reject', 'cancel']) {
    const page = env.get({ action, id, t: env.token(id, action) });
    const html = page.getContent();
    assert.ok(html.includes('<button id="go"'), action);
    assert.ok(html.includes('.performAction(D.id,D.action,D.token)'));
  }
  assert.equal(JSON.stringify(env.reservations()), before);
  assert.equal(env.mail.sent.length, 0);
  assert.equal(env.events().length, 0);
  assert.equal(env.logRows().length, 0);
});

test('actions: link pages are Korean for the owner and in the requester language for cancel', () => {
  const env = createEnv();
  const id = env.seedReservation({ '언어': 'zh', '상태': '확정' });
  const cancel = env.get({ action: 'cancel', id, t: env.token(id, 'cancel') }).getContent();
  assert.ok(cancel.includes('lang="zh"'));
  assert.ok(cancel.includes('<button id="go"'));
  const id2 = env.seedReservation({ id: 'R20261208-BBBBBB', '시작': '2026-12-09T00:00:00+09:00', '끝': '2026-12-10T00:00:00+09:00' });
  const confirm = env.get({ action: 'confirm', id: id2, t: env.token(id2, 'confirm') }).getContent();
  assert.ok(confirm.includes('lang="ko"'));
  assert.ok(confirm.includes('확정하기'));
});

test('actions: invalid or forged link shows an error page without personal data and does nothing', () => {
  const env = createEnv();
  const id = env.seedReservation({});
  const forged = env.get({ action: 'confirm', id, t: 'deadbeef' }).getContent();
  assert.ok(!forged.includes('Alice'));
  assert.ok(!forged.includes('<button'));
  const otherAction = env.get({ action: 'confirm', id, t: env.token(id, 'reject') }).getContent();
  assert.ok(!otherAction.includes('<button'));
  assert.equal(plain(env.pub.performAction(id, 'confirm', env.token(id, 'reject'))).code, 'invalid_token');
  assert.equal(plain(env.pub.performAction('R20261208-ZZZZZZ', 'confirm', env.token(id, 'confirm'))).code, 'invalid_token');
  assert.equal(plain(env.pub.performAction(id, 'confirm', 'deadbeef')).code, 'invalid_token');
  assert.equal(env.reservation(id)['상태'], '대기');
  assert.equal(env.mail.sent.length, 0);
});

test('actions: names are HTML-escaped on the confirmation page', () => {
  const env = createEnv();
  const id = env.seedReservation({ '이름': '<script>alert(1)</script>', '목적': '"><img src=x onerror=alert(1)>' });
  const html = env.get({ action: 'confirm', id, t: env.token(id, 'confirm') }).getContent();
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('actions: processing the same action twice is a no-op without a second mail', () => {
  const env = createEnv();
  const id = env.seedReservation({});
  const t = env.token(id, 'confirm');
  assert.equal(plain(env.pub.performAction(id, 'confirm', t)).ok, true);
  const again = plain(env.pub.performAction(id, 'confirm', t));
  assert.deepEqual([again.ok, again.noop, again.status], [true, true, '확정']);
  assert.equal(plain(env.admin().adminAction(id, 'confirm')).noop, true);
  assert.equal(env.mail.sent.length, 1);
  assert.equal(env.events().length, 1);
  assert.equal(env.reservation(id)['처리경로'], '메일');
  // After the first click the page itself says it is already processed.
  const page = env.get({ action: 'confirm', id, t }).getContent();
  assert.ok(!page.includes('<button'));
  assert.ok(page.includes('이미 처리된 예약입니다'));
});

test('actions: requester cancel via the link in the confirmation mail notifies the owner', () => {
  const env = createEnv();
  const id = env.seedReservation({ '언어': 'en' });
  env.admin().adminAction(id, 'confirm');
  const link = env.mail.sent[0].body.split('\n').find((l) => l.startsWith(PUBLIC_URL));
  assert.ok(link, 'cancel link in confirmation mail');
  const url = new URL(link);
  assert.equal(url.searchParams.get('action'), 'cancel');
  assert.equal(url.searchParams.get('id'), id);
  const t = url.searchParams.get('t');

  const page = env.get({ action: 'cancel', id, t }).getContent();
  assert.ok(page.includes('Cancel this booking'));
  assert.equal(env.reservation(id)['상태'], '확정');

  const res = plain(env.pub.performAction(id, 'cancel', t));
  assert.deepEqual([res.ok, res.status], [true, '취소']);
  const row = env.reservation(id);
  assert.equal(row['처리경로'], '예약자');
  assert.equal(row['캘린더일정ID'], '');
  assert.equal(env.events().length, 0);

  const after = env.mail.sent.slice(1);
  assert.deepEqual(after.map((m) => m.to), ['alice@example.com', 'owner@example.com']);
  assert.match(after[0].subject, /cancelled/);
  assert.match(after[1].subject, /^\[예약 취소\] Alice Kim/);
  assert.equal(after[1].replyTo, 'alice@example.com');

  const av = env.get({ action: 'availability', from: '2026-12-08', to: '2026-12-08' });
  assert.equal(av.slots[0].status, 'free');
});

test('actions: missing calendar_id -> mails still sent and a warning is logged', () => {
  const env = createEnv({ calendarId: '' });
  const id = env.seedReservation({});
  const res = plain(env.admin().adminAction(id, 'confirm'));
  assert.equal(res.ok, true);
  assert.equal(env.reservation(id)['상태'], '확정');
  assert.equal(env.reservation(id)['캘린더일정ID'], '');
  assert.equal(env.mail.sent.length, 1);
  const warn = env.logRows().find((l) => l['동작'] === 'calendar');
  assert.ok(warn);
  assert.match(warn['결과'], /^warning: calendar_id is empty/);
  assert.equal(env.events().length, 0);
});

test('actions: deleting an event that is already gone still succeeds', () => {
  const env = createEnv();
  const id = env.seedReservation({ '상태': '확정', '캘린더일정ID': 'evt-ghost@google.com' });
  const res = plain(env.admin().adminAction(id, 'cancel'));
  assert.deepEqual([res.ok, res.status], [true, '취소']);
  assert.equal(env.reservation(id)['캘린더일정ID'], '');
  assert.equal(env.mail.sent.length, 1);
  assert.ok(!env.logRows().some((l) => l['결과'].startsWith('warning')));
});

test('actions: calendar not found (no access) -> warning, action still completes', () => {
  const env = createEnv({ calendarId: 'unknown@group.calendar.google.com' });
  const id = env.seedReservation({});
  assert.equal(plain(env.admin().adminAction(id, 'confirm')).ok, true);
  assert.match(env.logRows().find((l) => l['동작'] === 'calendar')['결과'], /calendar not found/);
});

test('actions: mail quota error during confirm is logged and the action still completes', () => {
  const env = createEnv();
  const id = env.seedReservation({});
  env.mail.failWith = 'Service invoked too many times for one day: email.';
  assert.equal(plain(env.admin().adminAction(id, 'confirm')).ok, true);
  assert.equal(env.reservation(id)['상태'], '확정');
  assert.ok(env.logRows().some((l) => l['동작'] === 'mail:confirmed' && /quota/.test(l['결과'])));
});

test('actions: forbidden sheet edit is reverted and logged, no mail', () => {
  const env = createEnv();
  const id = env.seedReservation({ '상태': '거절' });
  env.editStatus(id, '확정');
  assert.equal(env.reservation(id)['상태'], '거절');
  env.editStatus(id, '대기');
  assert.equal(env.reservation(id)['상태'], '거절');
  assert.equal(env.mail.sent.length, 0);
  assert.equal(env.events().length, 0);
  assert.equal(env.logRows().filter((l) => l['결과'].startsWith('forbidden')).length, 2);
});

test('actions: sheet edits outside the status column or several cells at once are not processed', () => {
  const env = createEnv();
  env.seedReservation({});
  const sh = env.sheet('예약');
  const memoCol = sh.headers().indexOf('메모') + 1;
  env.pub.onStatusEdit({ range: sh.getRange(2, memoCol), value: 'note', oldValue: undefined });
  const stCol = sh.headers().indexOf('상태') + 1;
  sh._set(2, stCol, '확정');
  env.pub.onStatusEdit({ range: sh.getRange(2, stCol - 1, 1, 2), value: undefined, oldValue: undefined });
  assert.equal(env.mail.sent.length, 0);
  assert.match(env.logRows()[0]['결과'], /several cells/);
  env.pub.onStatusEdit({ range: env.sheet('막음').getRange(2, 1), value: 'x' });
  assert.equal(env.logRows().length, 1);
});

test('actions: admin without webapp_url sends confirmation without a link and logs a warning', () => {
  const env = createEnv({ settings: { webapp_url: '' } });
  const id = env.seedReservation({});
  env.admin().adminAction(id, 'confirm');
  assert.ok(!env.mail.sent[0].body.includes('https://script.google.com'));
  assert.ok(env.logRows().some((l) => /webapp_url is empty/.test(l['결과'])));
});

test('actions: public project falls back to its own deployment URL when webapp_url is empty', () => {
  const env = createEnv({ settings: { webapp_url: '' } });
  const id = env.seedReservation({});
  env.pub.performAction(id, 'confirm', env.token(id, 'confirm'));
  assert.ok(env.mail.sent[0].body.includes(`${PUBLIC_URL}?action=cancel&id=${id}&t=${env.token(id, 'cancel')}`));
});

test('actions: calendar title is in the owner language whatever the requester language (F3)', () => {
  const env = createEnv({ settings: { slot_mode: 'time' } });
  const id = env.seedReservation({ '시작': '2026-12-08T10:00:00+09:00', '끝': '2026-12-08T11:00:00+09:00', '종일': false, '언어': 'zh', '이름': '王芳', '목적': '论文讨论' });
  env.admin().adminAction(id, 'confirm');
  assert.equal(env.events()[0].title, '[예약] 王芳 · 论文讨论');
});

test('actions: a long purpose is shortened in the calendar title (F3)', () => {
  const env = createEnv();
  const id = env.seedReservation({ '목적': 'x'.repeat(80) });
  env.admin().adminAction(id, 'confirm');
  assert.equal(env.events()[0].title, '[예약] Alice Kim · ' + 'x'.repeat(40) + '…');
});
