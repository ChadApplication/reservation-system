/**
 * RS_Defaults — sheet layout, status vocabulary, default settings and default mail texts.
 * Tab and column names are Korean because the owner works in the sheet directly.
 */
var RS_Defaults = (function () {
  var TABS = {
    RESERVATIONS: '예약',
    BLOCKS: '막음',
    OPENINGS: '열음',
    SETTINGS: '설정',
    TEMPLATES: '메일문구',
    LOG: '처리기록'
  };

  var STATUS = {
    PENDING: '대기',
    CONFIRMED: '확정',
    REJECTED: '거절',
    CANCELLED: '취소'
  };

  // Where a transition came from (처리경로 column).
  var PATH = {
    MAIL: '메일',
    SHEET: '시트',
    ADMIN: '관리자',
    REQUESTER: '예약자'
  };

  // key = internal field name, label = column header in the sheet.
  var HEADERS = {
    RESERVATIONS: [
      { key: 'id', label: 'id', text: true },
      { key: 'createdAt', label: '접수시각', text: true },
      { key: 'start', label: '시작', text: true },
      { key: 'end', label: '끝', text: true },
      { key: 'allDay', label: '종일' },
      { key: 'name', label: '이름', text: true },
      { key: 'email', label: '이메일', text: true },
      { key: 'purpose', label: '목적', text: true },
      { key: 'extra', label: '추가항목(JSON)', text: true },
      { key: 'lang', label: '언어', text: true },
      { key: 'status', label: '상태' },
      { key: 'processedAt', label: '처리시각', text: true },
      { key: 'path', label: '처리경로', text: true },
      { key: 'eventId', label: '캘린더일정ID', text: true },
      { key: 'memo', label: '메모' }
    ],
    BLOCKS: [
      { key: 'start', label: '시작', text: true },
      { key: 'end', label: '끝', text: true },
      { key: 'memo', label: '메모' }
    ],
    // Same layout as BLOCKS; used only when booking_mode = open (D-017).
    OPENINGS: [
      { key: 'start', label: '시작', text: true },
      { key: 'end', label: '끝', text: true },
      { key: 'memo', label: '메모' }
    ],
    SETTINGS: [
      { key: 'key', label: 'key', text: true },
      { key: 'value', label: 'value', text: true },
      { key: 'description', label: '설명' }
    ],
    TEMPLATES: [
      { key: 'kind', label: '종류', text: true },
      { key: 'lang', label: '언어', text: true },
      { key: 'subject', label: '제목' },
      { key: 'body', label: '본문' }
    ],
    LOG: [
      { key: 'at', label: '시각', text: true },
      { key: 'id', label: 'id', text: true },
      { key: 'action', label: '동작', text: true },
      { key: 'path', label: '경로', text: true },
      { key: 'result', label: '결과', text: true }
    ]
  };

  var LANGS = ['en', 'ko', 'zh'];
  var REQUESTER_KINDS = ['received', 'confirmed', 'rejected', 'cancelled'];
  var OWNER_KINDS = ['alert', 'requester_cancelled'];
  var EXTRA_FIELDS = ['phone', 'affiliation', 'memo'];

  var SETTINGS = [
    { key: 'timezone', value: 'Asia/Seoul', description: '시간대 (IANA 이름, 예: Asia/Seoul · Asia/Shanghai)' },
    { key: 'booking_mode', value: 'block', description: '예약 방식: block (모두 열고 막음만 뺌) 또는 open (열음에 적은 날짜·시간만 신청 가능)' },
    { key: 'slot_mode', value: 'day', description: '예약 단위: day (하루 단위) 또는 time (시간 단위)' },
    { key: 'open_days', value: 'MON,TUE,WED,THU,FRI', description: '운영 요일 (MON,TUE,WED,THU,FRI,SAT,SUN 중 쉼표로)' },
    { key: 'open_hours', value: '10:00-17:00', description: '운영 시간 HH:MM-HH:MM (시간 단위일 때 사용)' },
    { key: 'slot_minutes', value: '60', description: '슬롯 길이(분, 15~480) — 시간 단위일 때 사용' },
    { key: 'horizon_days', value: '60', description: '오늘부터 며칠 뒤까지 신청 가능 (1~365)' },
    { key: 'min_lead_days', value: '1', description: '최소 며칠 전에 신청해야 하는지 (0~60)' },
    { key: 'default_lang', value: 'en', description: '예약 페이지 기본 언어: en · ko · zh' },
    { key: 'field_phone', value: 'off', description: '추가 항목 전화번호: off · optional · required' },
    { key: 'field_affiliation', value: 'off', description: '추가 항목 소속: off · optional · required' },
    { key: 'field_memo', value: 'off', description: '추가 항목 메모: off · optional · required' },
    { key: 'calendar_id', value: '', description: '예약 전용 Google 캘린더 ID (비우면 일정은 만들지 않고 처리기록에 경고)' },
    { key: 'owner_email', value: '', description: '알림 받을 메일 (비우면 스크립트 소유자 메일)' },
    { key: 'daily_limit_per_email', value: '3', description: '같은 메일 주소의 하루 신청 한도 (1~50)' },
    { key: 'public_url', value: '', description: '예약 페이지 주소 (GitHub Pages) — 거절 · 취소 메일의 다시 신청 링크' },
    { key: 'webapp_url', value: '', description: '공개 웹앱 주소 (…/exec) — 메일의 확정 · 거절 · 취소 링크. 비우면 공개 프로젝트의 현재 배포 주소' }
  ];

  function t(kind, lang, subject, body) {
    return { kind: kind, lang: lang, subject: subject, body: body.join('\n') };
  }

  var TEMPLATES = [
    // received: {name} {date} {time} {purpose}
    t('received', 'en', 'We received your booking request ({date})', [
      'Dear {name},', '',
      'Thank you for your booking request. We have received it and it is now waiting for review.', '',
      'Date: {date}', 'Time: {time}', 'Purpose: {purpose}', '',
      'The time slot is held for you while we review the request. You will receive another email once it has been confirmed or declined.', '',
      'Best regards'
    ]),
    t('received', 'ko', '예약 신청을 받았습니다 ({date})', [
      '{name}님, 안녕하세요.', '',
      '예약 신청을 잘 받았습니다. 지금은 검토 중입니다.', '',
      '날짜: {date}', '시간: {time}', '목적: {purpose}', '',
      '검토하는 동안 이 시간은 다른 분이 신청할 수 없도록 잡아 두었습니다. 확정 또는 거절되면 다시 메일로 알려 드리겠습니다.', '',
      '감사합니다.'
    ]),
    t('received', 'zh', '我们已收到您的预约申请（{date}）', [
      '{name}，您好：', '',
      '感谢您的预约申请。我们已收到申请，目前正在审核中。', '',
      '日期：{date}', '时间：{time}', '事由：{purpose}', '',
      '审核期间，该时段已为您保留。申请确认或被婉拒后，我们会再发邮件通知您。', '',
      '此致敬礼'
    ]),

    // confirmed: {name} {date} {time} {purpose} {link}=cancel link
    t('confirmed', 'en', 'Your booking is confirmed ({date})', [
      'Dear {name},', '',
      'Your booking has been confirmed. A calendar invitation will also be sent to this email address.', '',
      'Date: {date}', 'Time: {time}', 'Purpose: {purpose}', '',
      'If you can no longer attend, please cancel using the link below so the time can be offered to someone else:',
      '{link}', '',
      'Best regards'
    ]),
    t('confirmed', 'ko', '예약이 확정되었습니다 ({date})', [
      '{name}님, 안녕하세요.', '',
      '예약이 확정되었습니다. 이 메일 주소로 캘린더 초대도 함께 보내 드립니다.', '',
      '날짜: {date}', '시간: {time}', '목적: {purpose}', '',
      '참석이 어려워지시면 아래 링크에서 취소해 주세요. 다른 분이 그 시간을 이용할 수 있습니다.',
      '{link}', '',
      '감사합니다.'
    ]),
    t('confirmed', 'zh', '您的预约已确认（{date}）', [
      '{name}，您好：', '',
      '您的预约已确认。我们也会向此邮箱发送日历邀请。', '',
      '日期：{date}', '时间：{time}', '事由：{purpose}', '',
      '如无法出席，请通过以下链接取消，以便将该时段留给其他人：',
      '{link}', '',
      '此致敬礼'
    ]),

    // rejected: {name} {date} {time} {purpose} {link}=booking page
    t('rejected', 'en', 'About your booking request ({date})', [
      'Dear {name},', '',
      'Thank you for your request. Unfortunately, we are unable to accommodate the booking below.', '',
      'Date: {date}', 'Time: {time}', 'Purpose: {purpose}', '',
      'We apologise for the inconvenience. You are welcome to choose another time here:',
      '{link}', '',
      'Best regards'
    ]),
    t('rejected', 'ko', '예약 신청 결과를 알려 드립니다 ({date})', [
      '{name}님, 안녕하세요.', '',
      '신청해 주셔서 감사합니다. 아쉽게도 아래 예약은 진행하기 어렵게 되었습니다.', '',
      '날짜: {date}', '시간: {time}', '목적: {purpose}', '',
      '불편을 드려 죄송합니다. 다른 시간을 원하시면 아래에서 다시 신청해 주세요.',
      '{link}', '',
      '감사합니다.'
    ]),
    t('rejected', 'zh', '关于您的预约申请（{date}）', [
      '{name}，您好：', '',
      '感谢您的申请。很抱歉，以下预约无法安排。', '',
      '日期：{date}', '时间：{time}', '事由：{purpose}', '',
      '给您带来不便，敬请谅解。欢迎通过以下链接选择其他时间：',
      '{link}', '',
      '此致敬礼'
    ]),

    // cancelled: {name} {date} {time} {purpose} {link}=booking page
    t('cancelled', 'en', 'Your booking has been cancelled ({date})', [
      'Dear {name},', '',
      'The booking below has been cancelled.', '',
      'Date: {date}', 'Time: {time}', 'Purpose: {purpose}', '',
      'If you would like to book another time, please use this page:',
      '{link}', '',
      'Best regards'
    ]),
    t('cancelled', 'ko', '예약이 취소되었습니다 ({date})', [
      '{name}님, 안녕하세요.', '',
      '아래 예약이 취소되었습니다.', '',
      '날짜: {date}', '시간: {time}', '목적: {purpose}', '',
      '다른 시간으로 다시 신청하시려면 아래 페이지를 이용해 주세요.',
      '{link}', '',
      '감사합니다.'
    ]),
    t('cancelled', 'zh', '您的预约已取消（{date}）', [
      '{name}，您好：', '',
      '以下预约已取消。', '',
      '日期：{date}', '时间：{time}', '事由：{purpose}', '',
      '如需预约其他时间，请访问：',
      '{link}', '',
      '此致敬礼'
    ]),

    // Owner mails (Korean only).
    t('alert', 'ko', '[예약 신청] {name} · {date} {time}', [
      '새 예약 신청이 들어왔습니다.', '',
      '이름: {name}', '이메일: {email}', '날짜: {date}', '시간: {time}', '목적: {purpose}',
      '추가 항목: {extra}', '언어: {lang}', '예약 번호: {id}', '',
      '확정하기: {confirm_link}',
      '거절하기: {reject_link}', '',
      '링크를 열면 확인 페이지가 나오고, 그 페이지의 버튼을 눌러야 처리됩니다.',
      '시트의 상태 칸이나 관리자 페이지에서도 처리할 수 있습니다.'
    ]),
    t('requester_cancelled', 'ko', '[예약 취소] {name} · {date} {time}', [
      '예약자가 확정된 예약을 취소했습니다.', '',
      '이름: {name}', '이메일: {email}', '날짜: {date}', '시간: {time}', '목적: {purpose}', '예약 번호: {id}', '',
      '캘린더 일정이 있었다면 함께 삭제했습니다. 이 시간은 다시 신청할 수 있는 상태가 됩니다.'
    ])
  ];

  return {
    TABS: TABS,
    STATUS: STATUS,
    STATUS_LIST: [STATUS.PENDING, STATUS.CONFIRMED, STATUS.REJECTED, STATUS.CANCELLED],
    PATH: PATH,
    HEADERS: HEADERS,
    LANGS: LANGS,
    REQUESTER_KINDS: REQUESTER_KINDS,
    OWNER_KINDS: OWNER_KINDS,
    EXTRA_FIELDS: EXTRA_FIELDS,
    SETTINGS: SETTINGS,
    TEMPLATES: TEMPLATES
  };
})();

if (typeof module !== 'undefined') module.exports = RS_Defaults;
