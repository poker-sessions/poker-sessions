# Poker Sessions: instructions for Claude

**At the start of every session, read `PROGRESS.md` first.** It is the checkpoint log and says what to do next.

- Goal: an iPhone web app (PWA on GitHub Pages) for live cash-game sessions. Data lives on the phone (IndexedDB) and is
  backed up on every save to a **private** GitHub repo. Imports from Poker Manager (Android) and Poker Bankroll Tracker.
- Plan: `docs/PLAN.md`.
- **Checkpoint often**: after every sub-task, update `PROGRESS.md`
  (done / next / open questions) and make a git commit. Keep checkpoints short.
- **Privacy**: this app repo is public. Never commit real session data or real exports, and do not keep them in this
  folder: they live in the private data repo (`../poker-sessions-data/imports`), where `tests/private.test.ts` reads
  them. Only made-up rows go in `fixtures/`. Never write facts about the real data (counts, dates, places, amounts,
  stakes) into code, comments, tests, docs or commit messages: say what the code does, not what the data showed.
- **Security** (README → Security): the backup token sits in the browser's storage. So: no HTML built from data, no
  new network targets (the CSP lists the two allowed), workflow actions pinned to commits, and everything read from
  a backup file goes through `parseBackup` before it is used.
- Money is integer cents everywhere. Sessions in one currency are shown in it, exact. A mix is added up in the
  default currency, each session at its own day's rate (`src/stats/combine.ts`). Rates (`src/rates/`) are fetched only when
  the app is opened, after an import, or when the user asks, with a saved limit of tries per day: no timers, no background tasks.
- No runtime dependencies from CDNs; the CSP in `vite.config.ts` allows network access to `api.github.com` (backup)
  and `api.frankfurter.dev` (exchange rates) only.
- Toolchain: Nix flake dev shell (`flake.nix`). Run commands as `nix develop -c npm test` (or `direnv exec . npm test`
  once the user has run `direnv allow`). Add new tools to `flake.nix`, not via global installs.
- **Version**: every deploy gets a new number (`npm version <x.y.z> --no-git-tag-version`): the last one for
  fixes and small changes (a default, a label, spacing), the middle one only for something big, like a rebuilt screen.
  Settings shows it with the commit hash.
- Verify with `npm test` (Vitest) and `npm run build` (type check + production build).
