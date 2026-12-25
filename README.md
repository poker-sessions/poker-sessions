# Poker Sessions

A web app for tracking live cash-game sessions on an iPhone, with no App Store. It's added to the Home Screen,
works offline and keeps its data on the phone. Every save is also committed to a **private** GitHub repo as a backup.

- Live sessions: start with a buy-in, rebuy any time, end with the cash-out. The start screen is filled in from the last
  session: location, stakes (game, blinds and currency in one drop-down, "€2/2 NLHE") and the last buy-in at that stake.
- A past session goes in the same way: "Started earlier?" when starting, "Ended at" when ending.
- Stakes as small blind / big blind / optional third blind (`1/3`, `1/3/6`). Games: NLHE, PLO, plus your own.
- Currencies: EUR (default), USD, GBP, plus any others you add. A mix of currencies is added up in your default one.
- Last 3 months at a glance on the first screen: profit, hourly, a line by date, and last and this calendar month.
  Sessions in other currencies are converted at the exchange rate of the day they were played.
- Results by stake (€2/2 and £2/2 are separate stakes): profit, hourly, bb/hr and bb/100. Hands per hour (for bb/100) is a setting, 25 by default.
  bb is the biggest blind, so 10 at 5/5/10. Profit is after tips and expenses, on every screen. Both as in Poker Bankroll Tracker.
- Graph: profit over your whole history by date, sessions or hours; drag to read off a session.
- Times are those on the clock at the table. A session played in another time zone keeps its date and time when you
  look at it at home; it is not converted to where the phone is. Every time is stored with its UTC offset.
- Filters (period, currency, stakes, location, game, won or lost) for the session list and all of Stats. The last 3 months
  always show everything. Opening the app starts without a filter.
- Stats: profit, per hour, bb/hour, winning %, breakdowns by stakes, location, game, month and year, profit chart.
- Import from other apps (preview first, duplicates skipped). Export to CSV or JSON.
- Rename or merge locations (Settings → Locations), for example when two apps used different names for one place.

## Install on the iPhone

1. Open <https://poker-sessions.github.io/poker-sessions/> in **Safari**.
2. Tap Share → **Add to Home Screen**. Open it from the Home Screen from then on. Home Screen apps keep their storage;
   Safari tabs may lose theirs after weeks unused.

After an update, the app shows "A new version is ready" with a Reload button. The version is at the bottom of Settings.
If the message does not come, swipe the app away and open it again.

## Set up the backup (once)

1. On GitHub, create a **private** repo named `poker-sessions-data` (tick "Add a README").
2. Create a fine-grained token at <https://github.com/settings/personal-access-tokens/new>, one for each device
   (name it after the device), so a lost phone means deleting one token:
   - Repository access: **Only select repositories** → `poker-sessions-data`
   - Permissions → Repository permissions → **Contents: Read and write**
   - Expiration: set one. When it expires, the badge says "Backup failed"; make a new token and connect again.
3. In the app: Settings → Backup to GitHub → enter your GitHub user, the repo name and the token → **Connect**.
   The app refuses a public repo, and any token that is not a fine-grained one (a classic token reaches every repo
   you own). Before every backup it checks that the repo is still private, and stops if it is not.

What the backup contains: `sessions.json` (every session, one per line, so each commit's diff shows the change)
and `imports/` (the original files you imported). The token stays on the phone. It is never in this repo.

A new or reset phone: install the app, connect with a token, and every session comes back.

## Security

- **Give the app an address of its own.** Browser storage belongs to a whole site address (origin), and every GitHub
  Pages site of one account shares `https://<user>.github.io`: any other Pages site there could read this app's token
  and sessions. Publish this repo from a GitHub organization that has no other Pages site
  (`https://<org>.github.io/poker-sessions/`), or give it a custom domain (then `BASE` in `vite.config.ts` is `/`).
  At the least, keep Pages off in every other repo of the account.
- **The token** is kept in the browser on that device and sent to `api.github.com` only. If a device is lost, delete
  its token at <https://github.com/settings/personal-access-tokens>.
- **Whatever is deployed can read the token.** The deploy workflow pins its actions to commits and runs no npm install
  scripts. Protect the account (two-factor or a passkey) and the `main` branch.
- **Other software on the device.** Browser extensions that can read every site can read the token too. On a computer,
  use a browser profile without them.

## Exchange rates

The last 3 months, and Stats when sessions in several currencies are shown, add up in your default currency. The daily rates come from
[Frankfurter](https://frankfurter.dev) (free, central bank reference rates). The app asks for them when you open it and after an import, for
the days it does not have yet, at most 5 times a day, and keeps them on the phone. Those requests hold a currency code and a date range
that starts on 1 January of the year of your first session, never your sessions. Filter on one currency to see exact amounts in it.

## Import

Export a CSV from the other app and get it onto the phone (Files, AirDrop, or email it to yourself), then
Import → Choose a file. The preview shows the session count, date range, profit and hours. Check them against the
other app before importing.

| Source | Status |
| --- | --- |
| Poker Manager (Android) | automatic. Currency comes from the blinds (€2/€2, $1/$2), because the file's Currency column is one app-wide setting |
| Poker Bankroll Tracker | automatic (the "PBT-Bankroll-Export-….csv" file) |
| Poker Sessions CSV / JSON backup | automatic |
| Any other CSV | column matching: the app guesses which column is what; you check and adjust |

From the computer, exports can also go straight into a copy of the data repo, with the same code the app uses:

```sh
nix develop -c node scripts/import-files.mjs ~/code/poker-sessions-data export.csv [more.csv ...]
```

## Development

```sh
nix develop -c npm install
nix develop -c npm run dev        # http://localhost:5173/poker-sessions/ (add ?demo for made-up data)
nix develop -c npm test           # Vitest
nix develop -c npm run build      # type check + production build in dist/
```

Visual check (headless Firefox at iPhone width, saves screenshots and fails on page errors):

```sh
nix develop -c npx vite --host 127.0.0.1 --port 5317 &
nix develop -c node scripts/screenshots.mjs http://127.0.0.1:5317/poker-sessions/ /some/out/dir
```

Versions follow [semantic versioning](https://semver.org). Pushing to `main` deploys to GitHub Pages (`.github/workflows/deploy.yml`; Settings → Pages → Source: GitHub Actions).
This repo is public, so real exports are never kept in this folder. `tests/private.test.ts` checks the importers
against the ones in the private data repo (`../poker-sessions-data/imports`, or `POKER_DATA_DIR/imports`) when that
folder exists, and is skipped otherwise.
