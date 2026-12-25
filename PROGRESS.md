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
  With a sessions.json as third argument it loads that into a fresh browser and prints the stats per currency.
- 2026-12-20, real exports: dedicated importers in `src/import/apps.ts` (registry in `registry.ts`).
  - Poker Manager: sectioned file (`=== Games ===`, Notes, Bankroll...). Its Currency column is one app-wide setting; the
    currency comes from the blinds' symbol, then the same location, then the column. Profit column ignored where it
    disagrees, with a warning. Paused time ignored (it can exceed the session's length).
  - Poker Bankroll Tracker: title line skipped; times are local (checked against chip-graph timestamps); rebuys split
    when even; expenses kept; the "notes" column holds rebuy markers, not notes.
  - `scripts/import-files.mjs` imports exports into a data folder with the app's code (Vite `runnerImport`).
  - **The user's data: `~/code/poker-sessions-data`** (local git repo, private): both exports imported, tournaments
    skipped, no overlap between the two apps. Totals: run `scripts/screenshots.mjs` with its sessions.json. Loaded
    into the app through Import → Merge: every session listed, stats match.
  - Tests: made-up rows in both layouts (`fixtures/*.csv`, `tests/apps.test.ts`); `tests/private.test.ts` checks
    the real files in `fixtures/private/` when present. 125 tests.
- 2026-12-24: Settings → Locations: rename a location in every session, or merge two names by renaming one to the
  other (`src/model/locations.ts`, `renameLocation` in `state.ts`; import keys stay, so re-imports still match).
  Unknown stakes read "NLHE, stakes unknown". Amounts in the stats tables no longer wrap after the sign. 128 tests.
- 2026-12-24: Stats → By stakes (`ui/StakesTable.tsx`: profit, €/hr, bb/hr, bb/100, total row) and a "Last 3 months"
  card on the Sessions screen (`ui/ThreeMonths.tsx`: the 3 months up to today, plus last and current calendar month).
  Hands are not recorded: bb/100 = bb/hr at Settings → Hands per hour (synced, default 25, as in Poker Bankroll
  Tracker). `screenshots.mjs` now also fails when something is wider than its card. 133 tests.
- 2026-12-24: the "Last 3 months" card adds up all currencies in the default one, each session at its own day's rate
  (`src/rates/`, Frankfurter v2, stored against EUR in IndexedDB under `rates`, not backed up). Fetched when the app is
  opened or brought back to the front, at most once a day while loaded; a cached day is never fetched again. **The user
  wants no timers or background tasks.** Stats → By stakes lists every currency together, with €2/2 and £2/2 as separate
  stakes and one total per currency. Checked on the production build (CSP) too. 141 tests.
- 2026-12-24: one filter for the session list and all of Stats (`stats/filter.ts`, `ui/FilterBar.tsx`; kept in memory
  only). **The last 3 months card ignores it, as the user asked.** Stats → Graph (`stats/graph.ts`, `ui/GraphView.tsx`): the
  whole history by date, sessions or hours, with a readout per session. Stats now adds up mixed currencies in the default
  one, so rates go back to the first session (fetched once). Tries are counted per currency and day and
  saved (`rateTries`, 5 a day; "Fetch now" ignores the limit). 156 tests.
- 2026-12-24, security pass before the first push (README → Security has the reasons):
  - Deploy workflow: actions pinned to commits, the build job can only read the repo, `npm ci --ignore-scripts`.
  - Backup: only fine-grained tokens connect (`tokenProblem` in `sync/github.ts`). Every sync first asks GitHub whether
    the data repo is still private (`isPrivate`, `runOnce` in `sync.ts`) and stops with a "Repo is public" badge if not.
  - A backup file is checked entry by entry before anything is used (`sessionProblem`, `parseBackup` in
    `model/backup.ts`): one malformed entry stops the sync or the import with the reason, and nothing is saved or
    overwritten. A time stamp more than a day ahead counts as "now" (`notAhead` in `sync/merge.ts`), so it cannot beat
    every later edit for good. A screen that fails to draw shows a message and keeps the tab bar (`Screen` in `app.tsx`).
  - The CSP no longer allows inline styles (nothing used them), and its comment says what it does not stop. Rate
    requests start on 1 January of the first session's year and go out only for 3-letter codes (`rates/refresh.ts`).
    The CSV export puts an apostrophe before text a spreadsheet would run as a formula (`csvSafe` in `export.ts`);
    the own-CSV importer takes it off again.
  - Real exports are no longer kept in this folder. `tests/private.test.ts` reads them from the data repo
    (`../poker-sessions-data/imports`, or `POKER_DATA_DIR`) and is skipped where they are absent. Before, `npm test`
    failed in a fresh clone ("No test suite found"), which would have stopped the first deploy.
  - The history was rewritten to take out facts about the real data. **Do not write such facts (counts, dates, places,
    amounts, stakes) here, in comments, in tests or in commit messages.** 166 tests (164 in a fresh clone).
- 2026-12-24: the Stats overview chart is placed by date and has money and date scales (`ui/DatedChart.tsx`; axes shared
  with the Graph tab in `ui/Axes.tsx`). Date labels go from years down to months, weeks or days with the period
  (`dateTicks`). `ProfitChart` is now only the small line in the last 3 months card. 168 tests.
- 2026-12-24: results shown in green or red have no plus or minus, as the user asked (`coloredMoney`, `coloredRate` in
  `ui/util.ts`). Amounts without a color keep the minus (`formatMoney`, `formatRate`); no plus anywhere in the app.
- 2026-12-24: exchange rates are also fetched after an import (`refreshRatesAfterImport`), and the "Not counted" note says
  why the last try failed (`rateErrors`, not saved), including that an add-on may block the request. Stats → By stakes
  shows the currency sign whenever there are sessions in several currencies, also with a filter on or rates missing. 170 tests.
- 2026-12-24: Stats → By location shows each location in the currency played there, not converted (a line per currency
  where there are several), with the number of locations in the title (`byLocation` in `stats/stats.ts`). 171 tests.
- 2026-12-24: each filter offers only what the other filters leave (`filterOptions`, `resultOptions` in `stats/filter.ts`); a
  field's own choices do not narrow it, and a chosen value stays on offer. The overview's By stakes list is per currency,
  not converted, like the By stakes tab (`byStakes`). 174 tests.
- 2026-12-25, live session checked in the browser (start, rebuys, reload, moving the start while running, ending): all
  worked. Fixed in the form of a running session ("Edit details"): a cash-out without an end time saved a finished
  session of 0 minutes, now it ends the session at that moment (`endIfCashedOut`); a start in the future and an end time
  without a cash-out are refused (`runningProblems`; the start form refuses a future start too); the first buy-in moves
  with the start (`alignBuyIns`); a rebuy added there is timed now. `screenshots.mjs` covers these. 177 tests.
- 2026-12-25, deployed. App: public repo `poker-sessions/poker-sessions` in an organization that holds only this repo, so the
  app has an address of its own: <https://poker-sessions.github.io/poker-sessions/>. Data: private repo
  `poker-sessions-data` under the user's personal account. On the app repo: only actions created by GitHub, pinned to a
  commit; read-only workflow permissions; a ruleset on `main` (no deletion, no force push); only `main` deploys to Pages.
  Checked after the first deploy: the served files are what a local build of the same commit gives. The phone is
  connected with its own fine-grained token and the backup has run against real GitHub in both directions.
- 2026-12-25, after the first look on the phone: the tab bar is lower (the labels sit 22px above the screen's edge
  instead of 42px: `--tab-inset` in `style.css`), and the page no longer bounces at its ends, which lifted the bar off
  the bottom edge (`overscroll-behavior` was on the body, where it does nothing for the page's own scrolling; now on
  the root). Checked only in a simulated safe area, not on the phone. Pushed and deployed at the user's request.
- 2026-12-25: the tab bar change is confirmed on the phone. The app now looks for a new version whenever it comes back
  to the front (`onRegisteredSW` in `main.tsx`): iOS brings a Home Screen app back without loading the page again, so
  "A new version is ready" showed only after the app was swiped away. Tested with two local builds and a preview server.
- 2026-12-25, start screen rebuilt as the user asked: filled in from the last session; one drop-down for the stakes (game,
  blinds and currency together, `model/stakes.ts`), one with every location; "+ New stake…" and "+ New location…" are
  their last items, no free text otherwise. Choosing a stake fills in its last buy-in. "Started at" is behind "Started
  earlier?". The add/edit form uses the same drop-downs. Sessions are stored as before (game, blinds and currency were
  already on each one), so the backup format is unchanged. `lastUsed` is gone: the sessions themselves say it. 182 tests.
- 2026-12-25: on the phone the "new version" banner still did not come. Reproduced: without a connection in the first
  seconds after the app comes back, the one look for a new version failed and was not repeated. Now it tries up to 4
  times within about 20 s, and also when the connection returns (`src/update.ts`). Confirmed on the
  phone with 0.2.1: the message comes by itself. 186 tests.
- 2026-12-25, 0.2.0: the rebuy form starts at 100 every time, as the user asked (it was the first buy-in). The time of
  each rebuy (always saved) is now also shown in the session's form. Version numbers from here on (CLAUDE.md).
- 2026-12-25, 0.2.1: "Add past session" removed, as the user asked: a past session is a live one with "Started earlier?"
  and "Ended at", with the total bought in as its one buy-in.
- 2026-12-25, 0.3.0, as the user asked, both as Poker Bankroll Tracker does it: profit is after tips and expenses everywhere
  (`profit` in `model/session.ts`; won or lost, the exports and commit messages too; Stats keeps "Before expenses" and
  "Expenses"), and bb/hr and bb/100 are in the biggest blind, so the third one when there is one (`rateBlind`). The saved
  sessions are unchanged. 187 tests.
- 2026-12-25, 0.3.1: pauses in a Poker Manager file are breaks now (one longer than its session is ignored and reported);
  they used to count as time played. The night the clocks change: a typed time in the hour that comes twice is the later
  one unless that is still to come (`fromInputValue`), imports use the length stated in the file (`endAfter`), and a
  matched CSV no longer loses an hour past midnight. Live sessions were right already. The sessions imported before
  were corrected in the data repo. 192 tests.
- 2026-12-25, 0.3.2: review of the whole app for bugs and code quality, as the user asked. Pushed at the user's request. Fixed:
  - Forms: Enter in "+ Add game…" or "+ Add currency…" also submitted the form around it, so the session was started
    or saved with the old game; now it only adds (`AddRow` in `ui/fields.tsx`). An end time still to come is refused
    (`validate`, which the Live screen now uses too). The rebuy form's message stayed after Cancel. Two taps on Start
    at the same moment made two sessions. A session imported without stakes can be saved without them. 194 tests.
  - A renamed game came back under its old name with the next backup, because the game lists of the device and the
    backup are joined. Settings now keep the old names (`removedGames`, `withGameRenamed` and `mergeSettings` in
    `model/settings.ts`); older backups read as before. Limit: a device whose settings are newer and that never saw
    the rename still brings the old name back. 196 tests.
  - The app's own CSV, imported on the device it was exported from, added every session a second time (only imported
    sessions have a dedupe key). The CSV importer now keeps the id from the file, and `splitNew` counts a session
    whose id is on the device as already there. 198 tests.
  - A second save of one session within the same second could lose against the first in the merge (stamps are whole
    seconds, a tie is decided by content), and a save after another device with a faster clock could lose too.
    `touch` now stamps every save later than the version it replaces. 200 tests.
  - `parseBackup` took any text a browser reads as a date ("Dec 19, 2026"), and a buy-in time that is no time: now only
    times written as the app writes them. `tests/private.test.ts` also reads the real backup, so a stricter check
    cannot lock it out unnoticed.
  - A save that failed in the device's storage showed nothing, and storage that could not be opened left "Loading…"
    for good. Both now say so (`reportProblem` in `state.ts`, the listeners in `main.tsx`, the banner in `app.tsx`),
    and a connection the browser ended is opened again (`store/db.ts`). Checked in the browser by making the
    storage fail; not seen failing on the phone. 202 tests.
  - Small: the badge says "Offline" instead of "Offline · 0 not backed up"; the "Not counted" note counted yesterday's
    tries as today's (`triesToday`); the export's file name has the day here, not in UTC; the build stops when the
    CSP line cannot be put into the page; only a rate for a day goes into the rate cache. 203 tests.
  - Cleanup, nothing the user sees changes except one thing: a result that rounds to 0 is no longer green or red
    (`wholeResult` in `ui/util.ts`). One picker for games and currencies (`PickerWithAdd`), `isFinished` and `byStart`
    in `model/session.ts` instead of the same test and sort written out in each file, `partition` behind `groupBy` and
    `byLocation`, the import preview uses `Tile`, Settings and the picker accept the same currency codes
    (`isKnownCurrency`). `screenshots.mjs` passes.
  - Import: a second file chosen under the same name kept the first one's column matches and date order (the screens
    were keyed by file name; now by a count of the files chosen, `ui/ImportPage.tsx`). Tips written as a negative
    amount in a matched CSV are a cost. 204 tests.
  - Looked at and found right: Poker Manager's "Time Played" includes its pauses, so `endAfter` moves no end wrongly;
    the garbled currency signs are in that app's file itself, not a decoding fault here.
- 2026-12-25, 0.3.3, as the user decided: times are those on the clock at the table, wherever the phone is later. A
  session played in another time zone was shown converted to the phone's zone, so a late one could be listed under the
  next day or month. Now the list, the form, the months and years, the period filters, the last 3 months and the
  charts all go by the clock time in the stored text (`wallClock`, `wallDay`, `onDeviceClock` in `model/time.ts`;
  `byStart` sorts by it). The data was right already: every time has had its UTC offset from the start, and nothing
  stored changes. In the form, a time typed for a session written in another zone keeps that offset (`fromInputValue`
  with `like`); one written in the phone's zone follows the phone, also across a clock change. Imported sessions and
  ones entered afterwards carry the offset of the device that wrote them, with the clock time as given. Checked in the
  browser with a made-up session nine hours away. Pushed at the user's request. 208 tests.
- 2026-12-25, 0.3.4, as the user decided: Enter in the "New location" box only closes the keyboard (`LocationPicker` in
  `ui/fields.tsx`); it used to start or save the session. Not pushed yet.

## Next
- UX fixes after the first real sessions on the phone.
- From the review, for the user to decide (see "Waiting on the user"), and possible later: tests for the forms inside
  `npm test` (today only `screenshots.mjs` drives them, by hand); a linter; `stats.finished` and `filter.applyFilter`
  are two ways to pick finished sessions in a period; full-page shots of `screenshots.mjs` have the tab bar drawn
  across the middle.
- Possible: a new export from the other app brings back a location's old name (no alias list); rename it again.
- Possible: show the start time on the live screen, with a tap to change it (today: "Edit details").

## Notes for later sessions
- Vite refuses to start a second dev server for this folder. When one is already running (usually port 5173), point
  `screenshots.mjs` at that one.
- A push to `main` deploys. The user has Claude push, but is asked each time.
- `gh` is signed in inside the dev shell (`nix develop -c gh ...`), but git has no credential helper, so a plain
  `git push` or `git fetch` fails. For one command: `nix develop -c git -c 'credential.helper=!gh auth git-credential' push origin main`.
  After backups from the phone, `~/code/poker-sessions-data` is behind until it is pulled the same way.
- The phone's token has an expiry: when the badge says "Backup failed", make a new one and connect again. One token per
  device. A lost device: delete its token on GitHub.
- Every item of the security list (README → Security) is done; two-factor on GitHub confirmed by the user.
- Both imports are checked against the apps' own screens (2026-12-25): sessions and profit match exactly. Poker Manager's
  screen counts tournaments (its "All" tab), adds up all currencies as one; the
  import does neither on purpose.

## Waiting on the user
- 0.3.4 is committed, not pushed: push to deploy?
