# Plan: poker session tracker web app (iPhone, hosted on GitHub)

> This is the original plan, kept for the reasons behind the design. The app has moved on in places (exchange rates, the
> start screen, past sessions, file names). What it does today is in `README.md`, and what changed when in `PROGRESS.md`.

## Context

**In short:** a web app you add to your iPhone Home Screen. It opens like a normal app, works offline and keeps
your live cash sessions on the phone. Each time you save a session it commits a backup to a **private** GitHub
repo. It imports your history from **Poker Manager** (Android) and **Poker Bankroll Tracker**. Nothing goes through the App Store, there's no server and it costs nothing: free GitHub Pages hosts the app and a private repo holds the data.

Why: you want to track sessions on an iPhone without building a native app, keep your existing history from
the two apps, and never lose data. GitHub's version history doubles as a full record of every change.

Decisions you made: cash games only (no tournaments), mostly live play, a **public app repo plus a private data repo**,
and the "Poker Tracker" import means the **Poker Bankroll Tracker** phone app. From your plan review:
- **Games**: the defaults are **NLHE** and **PLO**, and you can add your own.
- **Stakes**: entered as **small blind / big blind / optional third blind** and shown as `1/3` or `1/3/6`.
- **Live sessions**: start with a buy-in amount, then **rebuy any time**.
- **Currency**: the default from Settings is **EUR**. **USD and GBP** are built in, and you can add or pick others.

This is a **new project**. Working name `poker-sessions`, in `~/code/poker-sessions` (rename freely).

## Architecture

- **App repo `poker-sessions` (public)**: static PWA built by GitHub Actions and served by GitHub Pages at
  `https://<you>.github.io/poker-sessions/`. It holds code only, never data.
- **Data repo `poker-sessions-data` (private)**: holds `sessions.json` (pretty-printed, so each commit's diff shows the changed
  session) and `imports/` (the raw files you imported, kept so they can be re-parsed if a parser had a bug).
- **On the phone**: IndexedDB holds sessions, settings and sync state. A fine-grained GitHub token is pasted once into
  Settings and stored only on the device. It is scoped to *only* the data repo, with *Contents: read & write*.
  The app calls `api.github.com` directly, which supports CORS, so no backend is needed.
- **Stack**: TypeScript + Vite + Preact (small and fast on a phone), `vite-plugin-pwa` (manifest + offline service
  worker), `idb` (IndexedDB wrapper), PapaParse (CSV), Vitest (tests). The chart is plain inline SVG, with no chart library.
  Node comes from a new `flake.nix` (`nodejs_22`).
- **Security**: every script is bundled into the app and none loads from a CDN. A strict CSP meta tag lets only the app's own
  scripts run and allows network access only to `api.github.com` (and `api.frankfurter.dev` for exchange rates). That keeps
  injected script out; it would not stop a script that did get in from sending a token away through the GitHub API itself.
  Real exports are never committed to the public repo.

## Data model (`src/model/session.ts`)

Money is stored as **integer cents** to avoid rounding drift. Times are ISO strings with the UTC offset.

```ts
Session {
  id: string                 // uuid
  start: string; end?: string; breakMinutes?: number
  location: string           // casino / card room
  game: string               // one of Settings.games: "NLHE", "PLO" by default, plus your own
  blinds: { sb: number; bb: number; third?: number }   // cents; shown as "1/3" or "1/3/6"
  buyIns: { amount: number; at: string }[]    // first = initial buy-in; the rest = rebuys, timestamped
  cashOut?: number           // undefined while a live session runs
  expenses?: number          // tips, etc. Stats show profit before and after expenses
  currency: string           // ISO code; new sessions default to Settings.defaultCurrency (EUR)
  notes?: string; tags?: string[]
  source: { app: "manual" | "pokermanager" | "pbt"; key?: string }   // key = import dedupe key
  createdAt: string; updatedAt: string; deleted?: boolean            // tombstone, so deletes sync
}

Settings {
  games: string[]            // ["NLHE", "PLO"] + any you add (rename and hide supported; history keeps the old name)
  currencies: string[]       // ["EUR", "USD", "GBP"] + any you add (any ISO code, e.g. CHF)
  defaultCurrency: string    // "EUR"
  github: { owner; repo; token }   // device only. Settings other than the token sync as settings.json
}
```

- `formatStakes(blinds)` returns `"1/3"` or `"1/3/6"`, dropping the decimals when the amounts are whole (`"0.5/1"` otherwise).
- **bb/hr** is measured in the **big blind** (the second blind), even when a third blind is present. This is a one-line
  choice in `stats.ts` and can be switched to the largest blind if you prefer.
- Money uses `Intl.NumberFormat` with the session's currency (€, $ or £ placed correctly). **Stats are per currency**, with no
  exchange-rate conversion. When sessions use more than one currency, a currency switcher sits above the stats (EUR by default).

## Features

1. **Live session (main flow, since you mostly play live)**: tap *Start*, pick the location, the game (NLHE / PLO / yours), the
   blinds (SB, BB and an optional third-blind field) and the currency (defaulting to EUR), then enter the **buy-in amount**. A large **Rebuy**
   button is available for the whole session: tap it, enter an amount and it's logged with a timestamp. The screen shows the
   running total invested and elapsed time. *End* asks for the cash-out. Elapsed time is worked out from the stored start time, so it
   survives the app being closed. The running session saves (and backs up) at start and at each rebuy.
   The last-used location, game, blinds, currency and buy-in are pre-filled the next time.
2. **Add or edit a past session** with the same fields. Buy-ins form an editable list (add, change or remove rebuys). The numeric keypad
   opens for amounts (`inputmode="decimal"`), and recent locations and blind levels are offered as one-tap suggestions.
   - **Game picker**: NLHE, PLO, your added games, then **"+ Add game…"** at the end of the list.
   - **Currency picker**: EUR, USD, GBP, your added currencies, then **"+ Add currency…"**, which takes an ISO code with a searchable
     list of common ones. A new currency is saved to Settings and appears in the list from then on.
3. **Session list**, newest first, with profit coloured green or red. Swipe or tap to edit or delete.
4. **Stats**: total profit, hours, $/hr, bb/hr, session count and winning-session %, broken down by location, stakes, game,
   month and year. A cumulative profit chart, and a date-range filter.
5. **Import** (see below), plus **export** of everything to JSON or CSV through the iOS share sheet.
6. **Backup status badge**: "Backed up 2 min ago", "1 change not backed up" or "Backup failed: tap for details".
7. **Settings**: default currency (EUR), manage games and currencies (add, rename, hide), GitHub owner/repo/token, *Test
   connection*, *Restore from GitHub*.

## GitHub backup (`src/sync/`)

- `github.ts`: thin REST calls. `GET /repos/{o}/{r}/contents/sessions.json` returns the sha; above 1 MB the content
  is read with the `application/vnd.github.raw+json` media type. `PUT` the same path with that sha and the new base64 content (UTF-8 safe,
  via TextEncoder). `PUT imports/<date>-<app>-<name>` uploads a raw import file.
- `merge.ts`: merges by session `id`, and the newer `updatedAt` wins. Tombstones keep deletes deleted. Pure functions, heavily tested.
- `sync.ts`: every change writes to IndexedDB first and sets `dirty`. Then: fetch remote → merge → PUT with sha.
  On a 409 or 422 (the file changed since the fetch), fetch again and retry, up to 3 times. On a network error or 401, the change stays dirty.
  Sync is retried at app open, on `online` and `visibilitychange` events, and on the next save. (iOS gives web apps no reliable background sync,
  so backups happen while the app is open. The badge makes this visible.)
- Commit messages are readable: `Save: 2026-12-19 Casino X 1/3 +245.00` and `Import: 312 sessions from Poker Manager`.
- **Restore**: on a new or reset phone, enter the token and the app pulls `sessions.json` and merges it in.

## Importers (`src/import/`)

The formats aren't publicly documented, so **each parser is built from your sample exports**. A web search found
CSV export in both apps (in Poker Bankroll Tracker it's a Pro feature), but no column specs.

- `csv.ts`: strips the BOM and auto-detects the delimiter (`,` or `;`, since European-locale exports often use `;`).
- `parse-money.ts`: handles `1,234.50`, `1.234,50`, `$`/`€` signs, negatives and empty cells, returning cents.
- `parse-date.ts`: handles several formats. Day-first versus month-first is decided by scanning the whole column; if the file is still ambiguous, the preview asks.
- `types.ts`: `Importer { id, label, sniff(headers): confidence, parse(rows): { sessions, skipped[], warnings[] } }`.
- `poker-manager.ts` and `poker-bankroll-tracker.ts` map columns to `Session`. Non-cash rows such as tournaments are
  skipped and counted. A shared `parse-stakes.ts` turns `"1/3"`, `"1-3"`, `"€1/€3"` and `"1/3/6"` into `blinds`. Game names map
  onto NLHE or PLO where they clearly match ("No Limit Hold'em", "Omaha PL" and so on); any other game is added to your games list,
  and the preview shows it. Currencies found in a file are added to your currency list. If a file has no currency, the preview asks
  for one (default EUR).
- `dedupe.ts`: key = hash(app, start time to the minute, location, buy-in, cash-out). Importing the same file again adds 0
  sessions.
- **Import screen**: pick a file (it opens the iOS Files app: iCloud Drive, Downloads and so on). The format is auto-detected, then a preview
  shows the **session count, date range, total profit and total hours**, which you check against the totals the source app shows,
  plus any skipped rows with reasons. *Import* then saves everything, archives the raw file to the data repo and makes one commit.
- Fallback: if a sample turns out not to be CSV (for example a SQLite `.db` backup or an Excel file), add a reader for it (sql.js or
  SheetJS). That is decided once the samples arrive.

## Project layout

```
poker-sessions/
  flake.nix  .envrc  package.json  vite.config.ts (base: "/poker-sessions/")  tsconfig.json  index.html
  public/icons/            apple-touch-icon 180px, 192px, 512px
  src/main.tsx  app.tsx    hash router: #/ list, #/live, #/session/:id, #/stats, #/import, #/settings
  src/model/  store/db.ts  sync/  import/  stats/stats.ts  ui/
  tests/                   Vitest unit tests
  fixtures/                anonymized snippets (real headers, fake rows), committed
  fixtures/private/        your full real exports, gitignored
  .github/workflows/deploy.yml   npm ci → test → build → actions/deploy-pages
  CLAUDE.md  PROGRESS.md  README.md (install on iPhone + create the token, step by step)
```

## Phases (checkpoint each one in `PROGRESS.md` and commit)

0. **Scaffold and deploy**: new folder, flake, Vite + Preact + PWA, deploy workflow, icons. I'll confirm with you before creating the two
   GitHub repos with `gh repo create` and turning Pages on. *Done when*: the empty app installs from Safari to the Home Screen and
   opens offline.
1. **Core**: model, IndexedDB store, live-session flow, session form, list, stats and chart, JSON/CSV export.
2. **GitHub backup and restore**: sync engine, badge, settings, restore.
3. **Importers**: Poker Manager and Poker Bankroll Tracker, with preview, dedupe and the raw-file archive. *If your samples arrive
   early, this phase moves up to right after phase 1.*
4. **Polish**: a generic "other CSV" column-mapping importer, an in-app "new version available, reload?" prompt,
   and small UX fixes from your first real sessions.

## What I need from you

1. **Sample exports from both apps.** Full real files are best: they stay local in `fixtures/private/` and are never
   committed. Also send the totals each app shows (session count, total profit, total hours) so the import can be checked.
2. Approval before I create the two GitHub repos (I'll ask at phase 0).
3. At phase 2, create the fine-grained token in GitHub settings (the README gives exact clicks: *only* `poker-sessions-data`,
   *Contents: Read and write*, longest expiry you're happy with) and paste it into the app on your phone.

## Verification

- `direnv exec . npm test` (Vitest): money, date and stakes parsing (`1/3`, `1/3/6`, `0.5/1`), `formatStakes`, stats
  (profit includes every rebuy, bb/hr uses the big blind, totals stay separate per currency), both importers against the anonymized fixtures, merge
  (concurrent edits, tombstones), and sync with mocked `fetch` (sha conflict → retry, offline → stays dirty, 401 →
  error badge).
- Private-fixture test (runs only when `fixtures/private/` has files): an import of each real export must produce
  **exactly the session count and total profit the source app shows**.
- `npm run build && npm run preview`: a smoke test in a desktop browser at iPhone viewport size.
- **On the iPhone** (end-to-end): install from Safari → add a session in airplane mode (badge says not backed up) → reconnect →
  a commit appears in `poker-sessions-data` → delete the app, reinstall, *Restore from GitHub*, and all sessions come back
  → import both real files, and the totals match the source apps; importing again adds 0.
