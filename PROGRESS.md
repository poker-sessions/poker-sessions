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
- Visual check: `scripts/screenshots.mjs` drives headless **Firefox** (Chromium can't load local pages on this
  machine) at 390 px: live flow, rebuy, end, stats, settings, and a real file import. 97 unit tests.

## Next
- Poker Manager and Poker Bankroll Tracker importers: add one `Importer` each in `src/import/importers.ts`,
  built from the user's sample files (real files in `fixtures/private/`, anonymized snippets in `fixtures/`).
  Acceptance: session count and total profit equal what the source app shows.
- Phase 0 remote part: create repos, enable Pages, first deploy, install on the iPhone; then a real backup test.
- Phase 4: generic column-mapping importer; UX fixes after first real sessions.

## Waiting on the user
- OK to create the GitHub repos `poker-sessions` (public) and `poker-sessions-data` (private), and turn on Pages.
  `gh` is in the flake; it needs `gh auth login` first.
- Sample exports from Poker Manager and Poker Bankroll Tracker, with the totals each app shows.
