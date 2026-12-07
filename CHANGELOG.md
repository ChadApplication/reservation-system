# Changelog

## v0.2.1 — 2026-12-07

### Fixed
- 열음 and 막음 dates that Sheets stored as Date values (a typed `2026-12-10`) were ignored as "format error"; they are now read as the wall clock of the spreadsheet's time zone (midnight = whole day), and the admin page writes period dates as text (F7)

## v0.2.0 — 2026-12-07

### Added
- Booking mode setting `booking_mode`: `block` (default, unchanged: everything in the schedule is open except blocks) or `open` (only slots that lie fully inside an opening can be booked; schedule, booking window, lead time and blocks still apply)
- 열음 (openings) sheet tab and admin tab with add and delete, same layout as 막음; the admin page creates the tab on first use for sheets set up before v0.2.0
- Admin settings: a select box for the booking mode

## v0.1.1 — 2026-12-07

### Changed
- Booking page loads faster: config and availability are requested together at page load, and the first-load hint says it can take a few seconds
- Calendar event title is `[예약] name · purpose` in the owner's language for every requester language

### Added
- Favicon for the booking page

## v0.1.0 — 2026-12-07

First build.

### Added
- Booking page (`site/`): month calendar, day or time slots, request form with three required fields and optional fields switched on in settings, English/Korean/Chinese, demo mode when no API URL is set, GitHub Pages workflow
- Public Apps Script project (`gas/public/`): availability and config API, request handling with honeypot, per-email daily limit, script lock and re-check before writing; signed confirm/reject/cancel links that open a confirmation page; one-time `setup()` for the sheet tabs, defaults, mail texts, secret and edit trigger
- Admin Apps Script project (`gas/admin/`): pending and confirmed lists with confirm/reject/cancel, blocks, settings with validation
- Shared logic (`gas/core/`, `gas/shared/`): slots, time zones, overlap, state transitions, signed tokens, mail templates, calendar events with guest invitation
- Build script `scripts/build-gas.mjs` and 139 tests (`npm test`)
