/**
 * One-time setup, run by the owner from the Apps Script editor of the bound sheet.
 * Safe to re-run: existing tabs, headers, settings, mail texts, secret and trigger are
 * kept; only what is missing is added.
 */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Run setup() from the Apps Script project bound to the booking sheet.');
  var props = PropertiesService.getScriptProperties();
  var report = [];

  if (!props.getProperty('SHEET_ID')) {
    props.setProperty('SHEET_ID', ss.getId());
    report.push('SHEET_ID saved');
  }

  Object.keys(RS_Defaults.TABS).forEach(function (tabKey) {
    report = report.concat(rs_ensureTab_(ss, tabKey));
  });

  report = report.concat(rs_seedSettings_(ss));
  report = report.concat(rs_seedTemplates_(ss));

  if (!props.getProperty('HMAC_SECRET')) {
    props.setProperty('HMAC_SECRET', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
    report.push('HMAC secret generated');
  }

  var hasTrigger = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'onStatusEdit';
  });
  if (!hasTrigger) {
    ScriptApp.newTrigger('onStatusEdit').forSpreadsheet(ss).onEdit().create();
    report.push('onEdit trigger installed (onStatusEdit)');
  }

  Logger.log('setup done: ' + (report.length ? report.join('; ') : 'nothing to change'));
  Logger.log('For the admin project run: setupAdmin("' + props.getProperty('SHEET_ID') + '", "<HMAC_SECRET>") — see printAdminSetup()');
  return report;
}

/** Print the values the admin project needs (owner-only: the editor log is private). */
function printAdminSetup() {
  var props = PropertiesService.getScriptProperties();
  var line = 'setupAdmin("' + props.getProperty('SHEET_ID') + '", "' + props.getProperty('HMAC_SECRET') + '")';
  Logger.log(line);
  return line;
}

function rs_seedSettings_(ss) {
  var sheet = ss.getSheetByName(RS_Defaults.TABS.SETTINGS);
  var ctx = { ss: ss, now: Date.now(), cache: {} };
  var existing = {};
  rs_readTable_(ctx, 'SETTINGS').rows.forEach(function (r) { existing[String(r.key).trim()] = true; });
  var report = [];
  RS_Defaults.SETTINGS.forEach(function (s) {
    if (existing[s.key]) return;
    rs_appendRow_(ctx, 'SETTINGS', { key: s.key, value: s.value, description: s.description });
    report.push('setting added: ' + s.key);
  });
  if (report.length) sheet.autoResizeColumns(1, 3);
  return report;
}

function rs_seedTemplates_(ss) {
  var ctx = { ss: ss, now: Date.now(), cache: {} };
  var existing = {};
  rs_readTable_(ctx, 'TEMPLATES').rows.forEach(function (r) {
    existing[String(r.kind).trim() + '|' + String(r.lang).trim()] = true;
  });
  var report = [];
  RS_Defaults.TEMPLATES.forEach(function (t) {
    if (existing[t.kind + '|' + t.lang]) return;
    rs_appendRow_(ctx, 'TEMPLATES', { kind: t.kind, lang: t.lang, subject: t.subject, body: t.body });
    report.push('template added: ' + t.kind + '/' + t.lang);
  });
  return report;
}
