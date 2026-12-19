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
- Visual check: `scripts/screenshots.mjs` drives headless **Firefox** (Chromium can't load local pages on this
  machine) through the live flow at 390 px and saves screenshots; run against `npx vite --host 127.0.0.1 --port 5317`.
  `?demo` on the dev server seeds made-up sessions.

## Next
- Phase 3: import infrastructure (CSV reading, money/date/stakes parsing, dedupe, preview screen, raw-file archive);
  the Poker Manager and Poker Bankroll Tracker column mappings need the user's sample files.

## Waiting on the user
- OK to create the GitHub repos `poker-sessions` (public) and `poker-sessions-data` (private), and turn on Pages.
- Sample exports from Poker Manager and Poker Bankroll Tracker, with the totals each app shows.
