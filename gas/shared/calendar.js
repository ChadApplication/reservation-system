/**
 * Booking calendar (settings calendar_id). The system only creates and deletes its own
 * events; it never reads other events. All failures become warnings, never exceptions.
 */

var RS_EVENT_TITLE = { en: 'Booking: ', ko: '예약: ', zh: '预约：' };

/** Returns { eventId, warning? }. */
function rs_calendarCreate_(ctx, r) {
  var cfg = rs_config_(ctx);
  if (!cfg.calendarId) return { eventId: '', warning: 'calendar_id is empty: no calendar event was created' };
  try {
    var cal = CalendarApp.getCalendarById(cfg.calendarId);
    if (!cal) return { eventId: '', warning: 'calendar not found or no access: ' + cfg.calendarId };
    var title = (RS_EVENT_TITLE[r.lang] || RS_EVENT_TITLE.en) + r.name;
    var opts = {
      description: r.purpose + '\n\n(' + r.id + ')',
      guests: r.email,
      sendInvites: true
    };
    var ev = r.allDay
      ? cal.createAllDayEvent(title, new Date(r.startMs), new Date(r.endMs), opts)
      : cal.createEvent(title, new Date(r.startMs), new Date(r.endMs), opts);
    return { eventId: ev.getId() };
  } catch (err) {
    return { eventId: '', warning: 'calendar event could not be created: ' + (err && err.message ? err.message : err) };
  }
}

/** Delete an event by id. A missing event is success. Returns { ok:true, warning? }. */
function rs_calendarDelete_(ctx, eventId) {
  if (!eventId) return { ok: true };
  var cfg = rs_config_(ctx);
  if (!cfg.calendarId) return { ok: true, warning: 'calendar_id is empty: event ' + eventId + ' was not deleted' };
  try {
    var cal = CalendarApp.getCalendarById(cfg.calendarId);
    if (!cal) return { ok: true, warning: 'calendar not found or no access: ' + cfg.calendarId };
    var ev = cal.getEventById(eventId);
    if (!ev) return { ok: true, note: 'event already missing' };
    ev.deleteEvent();
    return { ok: true };
  } catch (err) {
    return { ok: true, warning: 'calendar event could not be deleted: ' + (err && err.message ? err.message : err) };
  }
}
