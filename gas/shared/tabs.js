/**
 * Tab creation shared by setup() (public) and the admin project, which creates the
 * 열음 tab on first use when the sheet was set up before v0.2.0.
 */

/** Create the tab and any missing header columns; format text columns and the status dropdown. */
function rs_ensureTab_(ss, tabKey) {
  var name = RS_Defaults.TABS[tabKey];
  var headers = RS_Defaults.HEADERS[tabKey];
  var report = [];
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    report.push('tab created: ' + name);
  }
  var lastCol = sheet.getLastColumn();
  var current = lastCol > 0 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  headers.forEach(function (h) {
    if (current.indexOf(h.label) >= 0) return;
    var col = current.length + 1;
    // Fill the first blank header cell if one exists, otherwise append.
    for (var i = 0; i < current.length; i++) {
      if (current[i] === '' || current[i] === null) { col = i + 1; break; }
    }
    sheet.getRange(1, col).setValue(h.label);
    current[col - 1] = h.label;
    report.push('header added: ' + name + '.' + h.label);
  });
  sheet.setFrozenRows(1);

  var rows = Math.max(sheet.getMaxRows() - 1, 1);
  headers.forEach(function (h) {
    var col = current.indexOf(h.label) + 1;
    // Plain-text columns keep ISO instants, ids and "10:00-17:00" from being auto-converted.
    if (h.text) sheet.getRange(2, col, rows, 1).setNumberFormat('@');
  });
  if (tabKey === 'RESERVATIONS') {
    var statusCol = current.indexOf('상태') + 1;
    var rule = SpreadsheetApp.newDataValidation()
      .requireValueInList(RS_Defaults.STATUS_LIST, true)
      .setAllowInvalid(false)
      .build();
    sheet.getRange(2, statusCol, rows, 1).setDataValidation(rule);
  }
  if (tabKey === 'SETTINGS') {
    var valueCol = current.indexOf('value') + 1;
    sheet.getRange(1, valueCol, rows + 1, 1).setNumberFormat('@');
  }
  return report;
}
