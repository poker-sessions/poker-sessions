# Progress

## Done
- Phase 0 (local part): flake (Node 22, gh), Vite + Preact + TypeScript, PWA manifest and service worker,
  CSP meta tag (build only), chip icons (`npm run icons`), Pages deploy workflow.
- Phase 1: model (cents, blinds SB/BB/3rd, buy-ins + rebuys, currencies), IndexedDB store, app state, live session
  (start, rebuy any time, end with cash-out), add/edit form, session list, stats (per hour, bb/hr in the big blind,
  breakdowns, cumulative chart), settings (games, currencies, default EUR), JSON/CSV export.
- Phase 2: GitHub backup. `src/sync/github.ts` (contents API, no-store cache, raw read over 1 MB),
  `merge.ts` (newer `updatedAt` wins, tombstones), `sync.ts` (pull → merge → push, retry on 409/422 up to 3 times,
  queued raw-file uploads, auto-sync on save / open / online / back to front). Header badge; Settings → Backup
  (refuses a public repo). Tested with an in-memory fake repo and mocked fetch. Not yet tested against real GitHub.
- Phase 3 (infrastructure): `src/import/parse.ts` (CSV with delimiter guess + BOM, date order from the whole column,
  stakes `1/3` `NL 2-5` `1/3/6`, game names → NLHE/PLO), `importers.ts` (Importer interface, dedupe key, own-CSV
  importer as the template), `run.ts` (prepare → preview → apply, raw file queued to `imports/`), Import screen.
- Phase 4 (column matching, done early because no samples exist yet): `src/import/mapped.ts`. Any CSV no importer
  knows goes to "Match the columns": roles guessed from headers (date, start/end times, duration, location, game,
  stakes or SB/BB/3rd, buy-in, cash-out, result, tips, currency, notes, cash/tournament type), source app guessed
  from the file name (Poker Manager / Poker Bankroll Tracker / Other). Handles separate time columns, past-midnight
  ends, durations (h:mm, 4h 30m, minutes vs hours), result-only files, stakes inside the game column, currency
  from header / cells / column, tournament rows skipped. Then the normal preview.
- Visual check: `scripts/screenshots.mjs` drives headless **Firefox** (Chromium can't load local pages on this
  machine) at 390 px: live flow, rebuy, end, stats, settings, own-CSV import, and a column-matched European CSV.
  116 unit tests.

## Next
- When samples arrive: check the column guesses on the real Poker Manager / Poker Bankroll Tracker exports (real files
  in `fixtures/private/`, anonymized snippets in `fixtures/`); add synonyms or a dedicated `Importer` if needed.
  Acceptance: session count and total profit equal what the source app shows.
- UX fixes after the first real sessions on the phone.

## Waiting on the user
- **The user pushes to GitHub themselves, later (decided 2026-12-19). Keep everything local: don't create repos or push.**
  When they do: public repo named `poker-sessions` (the `BASE` path in `vite.config.ts` assumes that name),
  Settings → Pages → Source: GitHub Actions, and a private `poker-sessions-data` repo for the backup (README has the
  token steps). The backup has not yet run against real GitHub.
- Sample exports from Poker Manager and Poker Bankroll Tracker (none yet), with the totals each app shows.
