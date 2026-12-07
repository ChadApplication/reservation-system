/**
 * RS_Template — pick a mail template by kind/language (fallback en, then built-in default)
 * and fill {placeholders}. Also formats {date}/{time} per language.
 */
var RS_Template = (function () {
  function Tz() { return typeof RS_Tz !== 'undefined' ? RS_Tz : require('./timezone.js'); }
  function Defaults() { return typeof RS_Defaults !== 'undefined' ? RS_Defaults : require('./defaults.js'); }

  var PLACEHOLDER = /\{([a-z_]+)\}/g;

  /** Replace {key} with vars[key]; unknown placeholders are left untouched. */
  function fill(text, vars) {
    return String(text === null || text === undefined ? '' : text).replace(PLACEHOLDER, function (all, key) {
      if (vars && Object.prototype.hasOwnProperty.call(vars, key) && vars[key] !== null && vars[key] !== undefined) {
        return String(vars[key]);
      }
      return all;
    });
  }

  /** Sorted unique placeholder names used in subject + body. */
  function placeholders(tpl) {
    var seen = {};
    String((tpl.subject || '') + '\n' + (tpl.body || '')).replace(PLACEHOLDER, function (all, key) { seen[key] = true; return all; });
    return Object.keys(seen).sort();
  }

  function find(list, kind, lang) {
    for (var i = 0; i < (list || []).length; i++) {
      var t = list[i];
      if (t.kind === kind && t.lang === lang && String(t.subject || '').trim() && String(t.body || '').trim()) return t;
    }
    return null;
  }

  /**
   * Choose a template: (kind, lang) from the sheet, then (kind, 'en') from the sheet,
   * then the built-in defaults in the same order. Returns { template, usedLang, fallback }.
   */
  function pick(list, kind, lang) {
    var builtIn = Defaults().TEMPLATES;
    var order = [[list, lang], [list, 'en'], [builtIn, lang], [builtIn, 'en'], [builtIn, 'ko']];
    for (var i = 0; i < order.length; i++) {
      var t = find(order[i][0], kind, order[i][1]);
      if (t) return { template: t, usedLang: order[i][1], fallback: i > 0 };
    }
    return null;
  }

  var WEEKDAY_NAMES = {
    en: { SUN: 'Sun', MON: 'Mon', TUE: 'Tue', WED: 'Wed', THU: 'Thu', FRI: 'Fri', SAT: 'Sat' },
    ko: { SUN: '일', MON: '월', TUE: '화', WED: '수', THU: '목', FRI: '금', SAT: '토' },
    zh: { SUN: '周日', MON: '周一', TUE: '周二', WED: '周三', THU: '周四', FRI: '周五', SAT: '周六' }
  };
  var ALL_DAY = { en: 'All day', ko: '종일', zh: '全天' };

  /** { date: '2026-12-08 (Tue)', time: '10:00–11:00 (Asia/Seoul)' | 'All day' } */
  function describeSlot(startMs, endMs, allDay, tzName, lang) {
    var tz = Tz();
    var l = WEEKDAY_NAMES[lang] ? lang : 'en';
    var date = tz.localDate(startMs, tzName);
    var out = { date: date + ' (' + WEEKDAY_NAMES[l][tz.weekdayOf(date)] + ')' };
    if (allDay) {
      var lastDay = tz.localDate(endMs - 1, tzName);
      if (lastDay !== date) out.date += ' – ' + lastDay + ' (' + WEEKDAY_NAMES[l][tz.weekdayOf(lastDay)] + ')';
      out.time = ALL_DAY[l];
    } else {
      out.time = tz.localTime(startMs, tzName) + '–' + tz.localTime(endMs, tzName) + ' (' + tzName + ')';
    }
    return out;
  }

  return { fill: fill, placeholders: placeholders, pick: pick, describeSlot: describeSlot };
})();

if (typeof module !== 'undefined') module.exports = RS_Template;
