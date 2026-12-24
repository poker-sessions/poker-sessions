# Poker Sessions: instructions for Claude

**At the start of every session, read `PROGRESS.md` first.** It is the checkpoint log and says what to do next.

- Goal: an iPhone web app (PWA on GitHub Pages) for live cash-game sessions. Data lives on the phone (IndexedDB) and is
  backed up on every save to a **private** GitHub repo. Imports from Poker Manager (Android) and Poker Bankroll Tracker.
- Plan: `docs/PLAN.md`.
- **Checkpoint often**: after every sub-task, update `PROGRESS.md`
  (done / next / open questions) and make a git commit. Keep checkpoints short.
- **Privacy**: this app repo is public. Never commit real session data or real exports. Real files go in
  `fixtures/private/` (gitignored); only anonymized snippets go in `fixtures/`.
- Money is integer cents everywhere. Sessions in one currency are shown in it, exact. A mix is added up in the
  default currency, each session at its own day's rate (`src/stats/combine.ts`). Rates (`src/rates/`) are fetched only when
  the app is opened or the user asks, with a saved limit of tries per day: no timers, no background tasks.
- No runtime dependencies from CDNs; the CSP in `vite.config.ts` allows network access to `api.github.com` (backup)
  and `api.frankfurter.dev` (exchange rates) only.
- Toolchain: Nix flake dev shell (`flake.nix`). Run commands as `nix develop -c npm test` (or `direnv exec . npm test`
  once the user has run `direnv allow`). Add new tools to `flake.nix`, not via global installs.
- Verify with `npm test` (Vitest) and `npm run build` (type check + production build).
