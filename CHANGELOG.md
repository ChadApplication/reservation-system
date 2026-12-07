# Changelog

## v0.1.0 — 2026-12-07

First build.

### Added
- Booking page (`site/`): month calendar, day or time slots, request form with three required fields and optional fields switched on in settings, English/Korean/Chinese, demo mode when no API URL is set, GitHub Pages workflow
- Public Apps Script project (`gas/public/`): availability and config API, request handling with honeypot, per-email daily limit, script lock and re-check before writing; signed confirm/reject/cancel links that open a confirmation page; one-time `setup()` for the sheet tabs, defaults, mail texts, secret and edit trigger
- Admin Apps Script project (`gas/admin/`): pending and confirmed lists with confirm/reject/cancel, blocks, settings with validation
- Shared logic (`gas/core/`, `gas/shared/`): slots, time zones, overlap, state transitions, signed tokens, mail templates, calendar events with guest invitation
- Build script `scripts/build-gas.mjs` and 139 tests (`npm test`)
