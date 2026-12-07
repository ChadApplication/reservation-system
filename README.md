# Reservation System (GitHub Pages + Google Sheets)

A small booking system for one owner. Visitors see open dates or times on a static page, send a request, and the slot is held as pending until the owner confirms or declines it. Confirmation sends an email in the visitor's language and adds an event to a dedicated Google Calendar.

- Booking page: <https://chadapplication.github.io/reservation-system/> (shows demo data until `site/config.js` points to a deployed Apps Script web app)
- Languages: English (default), Korean, Chinese
- Slots: whole days or time slots, chosen in settings; time zone configurable (default Asia/Seoul)

## How it fits together

| Part | Folder | Runs on |
|---|---|---|
| Booking page (no build step, plain HTML/JS) | `site/` | GitHub Pages |
| Public API, mail links, sheet setup and edit trigger | `gas/public/` | Apps Script project bound to the booking sheet, web app open to anyone |
| Admin page (pending, confirmed, blocks, settings) | `gas/admin/` | Separate Apps Script project, web app for the owner only |
| Shared logic (slots, time zones, overlap, state, signed links, templates) | `gas/core/`, `gas/shared/` | Copied into both projects by the build script |

Data lives in one Google Sheet with six tabs (reservations, blocks, openings, settings, mail texts, log). The setting `booking_mode` chooses between `block` (everything in the schedule is open except blocks) and `open` (only slots inside an opening can be booked). The owner can confirm, decline or cancel from the mail link, the admin page, or the sheet itself; all three go through the same code path.

## API

| Call | Result |
|---|---|
| `GET ?action=config` | `{ok, tz, mode, defaultLang, fields, horizonDays, minLeadDays}` |
| `GET ?action=availability&from=YYYY-MM-DD&to=YYYY-MM-DD` | `{ok, tz, mode, slots:[{start, end, allDay, status}]}` — no personal data |
| `POST` (body `text/plain`, JSON `{action:"request", start, end, name, email, purpose, extra, lang, website}`) | `{ok, id}` or `{ok:false, code}` with code `taken`, `invalid`, `limit`, `closed`, `spam` or `error` |
| `GET ?action=confirm\|reject\|cancel&id&t` | Confirmation page; nothing changes until its button is pressed |

## Development

Requires Node.js (tests use the built-in `node:test`) and [clasp](https://github.com/google/clasp) for pushing Apps Script code.

```bash
npm test              # all tests (Apps Script logic with in-memory fakes + site)
npm run build:gas     # build/public and build/admin for clasp
```

To push, copy `.clasp-public.json.example` and `.clasp-admin.json.example` (repository root) to `.clasp-public.json` and `.clasp-admin.json`, fill in the script IDs, then run `npm run push:public` or `npm run push:admin` (build + `clasp -P <file> push -f`). The config files sit at the root because clasp 3 refuses a `rootDir` outside the folder that holds the config. They are git-ignored.

The booking page deploys to GitHub Pages from `site/` on every push to `main` (`.github/workflows/pages.yml`).

## License

No license has been chosen yet; all rights reserved.
