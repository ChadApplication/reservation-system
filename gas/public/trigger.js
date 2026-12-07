/**
 * Installable onEdit trigger handler (installed by setup()). A simple onEdit trigger
 * cannot send mail, so this function is deliberately NOT named onEdit.
 * When the owner changes the 상태 cell of one reservation, the shared action path runs
 * exactly as if the button in the mail or admin page had been pressed.
 */
function onStatusEdit(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  if (sheet.getName() !== RS_Defaults.TABS.RESERVATIONS) return;

  var ctx = rs_context_();
  var cols = rs_columns_(sheet, 'RESERVATIONS');
  var firstCol = e.range.getColumn();
  var lastCol = firstCol + e.range.getNumColumns() - 1;
  if (cols.status < firstCol || cols.status > lastCol) return;
  if (e.range.getRow() < 2 && e.range.getNumRows() === 1) return;

  if (e.range.getNumRows() !== 1 || e.range.getNumColumns() !== 1) {
    // Old values are not available for multi-cell edits, so we cannot act safely.
    rs_log_(ctx, '', 'sheet-edit', RS_Defaults.PATH.SHEET,
      'warning: several cells were changed at once; status changes are only processed one cell at a time');
    return;
  }

  var row = e.range.getRow();
  var newValue = e.value === undefined ? '' : String(e.value);
  var oldValue = e.oldValue === undefined ? '' : String(e.oldValue);
  if (newValue === oldValue) return;

  var id = String(sheet.getRange(row, cols.id).getValue() || '');
  if (!id) return;

  var action = RS_State.actionForStatus(newValue);
  if (!action) {
    sheet.getRange(row, cols.status).setValue(oldValue);
    rs_log_(ctx, id, 'sheet-edit', RS_Defaults.PATH.SHEET, 'forbidden: ' + oldValue + ' -> ' + (newValue || '(empty)') + ', reverted');
    return;
  }
  rs_performActionCore_(id, action, RS_Defaults.PATH.SHEET, { previousStatus: oldValue, revertTo: oldValue });
}
