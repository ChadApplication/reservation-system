/**
 * RS_State — reservation status machine.
 *   confirm: 대기 -> 확정
 *   reject:  대기 -> 거절
 *   cancel:  확정 -> 취소, 대기 -> 취소
 * Re-applying an action whose target status is already reached is a no-op (idempotent).
 */
var RS_State = (function () {
  function Defaults() { return typeof RS_Defaults !== 'undefined' ? RS_Defaults : require('./defaults.js'); }

  var ACTIONS = ['confirm', 'reject', 'cancel'];

  function table() {
    var S = Defaults().STATUS;
    return {
      confirm: { to: S.CONFIRMED, from: [S.PENDING] },
      reject: { to: S.REJECTED, from: [S.PENDING] },
      cancel: { to: S.CANCELLED, from: [S.CONFIRMED, S.PENDING] }
    };
  }

  /**
   * Returns { ok:true, from, to } for a real change,
   *         { ok:true, noop:true, from, to } when already in the target status,
   *         { ok:false, code:'forbidden'|'unknown_action', from, message } otherwise.
   */
  function transition(current, action) {
    var rule = table()[action];
    if (!rule) return { ok: false, code: 'unknown_action', from: current, message: 'Unknown action: ' + action };
    if (current === rule.to) return { ok: true, noop: true, from: current, to: rule.to };
    if (rule.from.indexOf(current) >= 0) return { ok: true, from: current, to: rule.to };
    return { ok: false, code: 'forbidden', from: current, message: 'Cannot ' + action + ' a reservation in status ' + current };
  }

  /** Map a status the owner typed into the sheet to an action (or null). */
  function actionForStatus(status) {
    var S = Defaults().STATUS;
    if (status === S.CONFIRMED) return 'confirm';
    if (status === S.REJECTED) return 'reject';
    if (status === S.CANCELLED) return 'cancel';
    return null;
  }

  /** Statuses that hold a slot. */
  function isActive(status) {
    var S = Defaults().STATUS;
    return status === S.PENDING || status === S.CONFIRMED;
  }

  return { ACTIONS: ACTIONS, transition: transition, actionForStatus: actionForStatus, isActive: isActive };
})();

if (typeof module !== 'undefined') module.exports = RS_State;
