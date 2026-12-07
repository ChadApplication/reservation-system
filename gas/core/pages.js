/**
 * RS_Pages — HTML for the email-link confirmation page.
 * Opening the page never changes anything; only the button (google.script.run ->
 * performAction) does. Owner pages are Korean, the requester cancel page uses the
 * row's language.
 */
var RS_Pages = (function () {
  var TEXT = {
    ko: {
      confirm: { title: '예약 확정', prompt: '아래 예약을 확정하려면 버튼을 누르세요.', button: '확정하기', done: '확정했습니다. 예약자에게 메일을 보냈습니다.' },
      reject: { title: '예약 거절', prompt: '아래 예약을 거절하려면 버튼을 누르세요.', button: '거절하기', done: '거절했습니다. 예약자에게 메일을 보냈습니다.' },
      cancel: { title: '예약 취소', prompt: '아래 예약을 취소하려면 버튼을 누르세요.', button: '예약 취소하기', done: '예약을 취소했습니다. 확인 메일을 보냈습니다.' },
      invalid: '링크가 올바르지 않거나 만료되었습니다.',
      already: '이미 처리된 예약입니다. 현재 상태: ',
      error: '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
      working: '처리 중…',
      labels: { date: '날짜', time: '시간', name: '이름', purpose: '목적' }
    },
    en: {
      confirm: { title: 'Confirm booking', prompt: 'Press the button to confirm this booking.', button: 'Confirm', done: 'Confirmed. The requester has been emailed.' },
      reject: { title: 'Decline booking', prompt: 'Press the button to decline this booking.', button: 'Decline', done: 'Declined. The requester has been emailed.' },
      cancel: { title: 'Cancel your booking', prompt: 'Press the button below to cancel this booking.', button: 'Cancel this booking', done: 'Your booking has been cancelled. A confirmation email is on its way.' },
      invalid: 'This link is not valid.',
      already: 'This booking has already been processed. Current status: ',
      error: 'Something went wrong. Please try again later.',
      working: 'Working…',
      labels: { date: 'Date', time: 'Time', name: 'Name', purpose: 'Purpose' }
    },
    zh: {
      confirm: { title: '确认预约', prompt: '请点击按钮确认此预约。', button: '确认', done: '已确认，并已通知申请人。' },
      reject: { title: '婉拒预约', prompt: '请点击按钮婉拒此预约。', button: '婉拒', done: '已婉拒，并已通知申请人。' },
      cancel: { title: '取消预约', prompt: '请点击下方按钮取消此预约。', button: '取消此预约', done: '您的预约已取消，确认邮件已发送。' },
      invalid: '此链接无效。',
      already: '此预约已处理。当前状态：',
      error: '处理失败，请稍后再试。',
      working: '处理中…',
      labels: { date: '日期', time: '时间', name: '姓名', purpose: '事由' }
    }
  };

  var STATUS_NAMES = {
    ko: { '대기': '대기', '확정': '확정', '거절': '거절', '취소': '취소' },
    en: { '대기': 'Pending', '확정': 'Confirmed', '거절': 'Declined', '취소': 'Cancelled' },
    zh: { '대기': '待处理', '확정': '已确认', '거절': '已婉拒', '취소': '已取消' }
  };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** JSON safe to embed inside a <script> element. */
  function jsonForScript(v) {
    return JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
      .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  }

  function texts(lang) { return TEXT[lang] || TEXT.en; }

  function statusName(lang, status) {
    var m = STATUS_NAMES[lang] || STATUS_NAMES.en;
    return m[status] || status;
  }

  var STYLE = 'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans KR","Noto Sans SC",sans-serif;' +
    'max-width:520px;margin:40px auto;padding:0 20px;color:#222;line-height:1.5}' +
    'h1{font-size:1.4em}dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px}dt{color:#666}dd{margin:0;white-space:pre-wrap}' +
    'button{font-size:1.05em;padding:10px 20px;border:0;border-radius:6px;background:#1a73e8;color:#fff;cursor:pointer}' +
    'button[disabled]{background:#9bb8e8;cursor:default}.msg{margin-top:16px;padding:12px;border-radius:6px;background:#f1f3f4}';

  function shell(lang, title, inner) {
    return '<!DOCTYPE html><html lang="' + esc(lang) + '"><head><meta charset="utf-8"><title>' + esc(title) + '</title>' +
      '<style>' + STYLE + '</style></head><body>' + inner + '</body></html>';
  }

  function summaryHtml(lang, summary, showPersonal) {
    var L = texts(lang).labels;
    var rows = [['date', summary.date], ['time', summary.time]];
    if (showPersonal) rows.push(['name', summary.name], ['purpose', summary.purpose]);
    return '<dl>' + rows.map(function (r) { return '<dt>' + esc(L[r[0]]) + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('') + '</dl>';
  }

  /** Page for an invalid / unknown link. Reveals nothing about the reservation. */
  function invalidPage(lang) {
    var T = texts(lang);
    return shell(lang, T.invalid, '<p class="msg">' + esc(T.invalid) + '</p>');
  }

  /** Page when the reservation is no longer in a state where the action applies. */
  function alreadyPage(lang, action, status, summary, showPersonal) {
    var T = texts(lang);
    return shell(lang, T[action].title, '<h1>' + esc(T[action].title) + '</h1>' + summaryHtml(lang, summary, showPersonal) +
      '<p class="msg">' + esc(T.already + statusName(lang, status)) + '</p>');
  }

  /** Confirmation page with one button. */
  function actionPage(lang, action, id, token, summary, showPersonal) {
    var T = texts(lang);
    var A = T[action];
    var data = { id: id, action: action, token: token, done: A.done, error: T.error, working: T.working, already: T.already,
      statusNames: STATUS_NAMES[lang] || STATUS_NAMES.en };
    var script = '<script>(function(){var D=' + jsonForScript(data) + ';' +
      'var b=document.getElementById("go"),m=document.getElementById("msg");' +
      'function show(t){m.textContent=t;m.style.display="block";}' +
      'b.addEventListener("click",function(){b.disabled=true;var old=b.textContent;b.textContent=D.working;' +
      'google.script.run.withSuccessHandler(function(r){b.style.display="none";' +
      'if(r&&r.ok&&!r.noop){show(D.done);}else if(r&&r.ok&&r.noop){show(D.already+(D.statusNames[r.status]||r.status));}' +
      'else if(r&&r.code==="forbidden"){show(D.already+(D.statusNames[r.status]||r.status));}' +
      'else{show(D.error);b.style.display="";b.disabled=false;b.textContent=old;}})' +
      '.withFailureHandler(function(){show(D.error);b.disabled=false;b.textContent=old;})' +
      '.performAction(D.id,D.action,D.token);});})();</script>';
    return shell(lang, A.title, '<h1>' + esc(A.title) + '</h1>' + summaryHtml(lang, summary, showPersonal) +
      '<p>' + esc(A.prompt) + '</p><button id="go" type="button">' + esc(A.button) + '</button>' +
      '<p id="msg" class="msg" style="display:none"></p>' + script);
  }

  return { actionPage: actionPage, alreadyPage: alreadyPage, invalidPage: invalidPage, esc: esc, jsonForScript: jsonForScript, statusName: statusName };
})();

if (typeof module !== 'undefined') module.exports = RS_Pages;
