// Imports session exports into a data folder (the contents of the private backup repo) from the computer, with the
// same code the app uses: sessions.json gets the new sessions, imports/ gets a copy of each raw file.
// Files the app recognises only (Poker Manager, Poker Bankroll Tracker, this app's CSV); others need the app's
// column matching. Usage:
//   node scripts/import-files.mjs <data-dir> <export.csv> [more.csv ...]
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [dataDirArg, ...inputs] = process.argv.slice(2);
if (!dataDirArg || !inputs.length) {
  console.error('usage: node scripts/import-files.mjs <data-dir> <export.csv> [more.csv ...]');
  process.exit(2);
}
const dataDir = resolve(dataDirArg);
const lib = (await runnerImport(join(root, 'scripts/import-lib.ts'), { root, configFile: false, logLevel: 'error' })).module;

const sessionsPath = join(dataDir, 'sessions.json');
let { settings, sessions } = existsSync(sessionsPath)
  ? lib.parseBackup(readFileSync(sessionsPath, 'utf8'))
  : { settings: lib.DEFAULT_SETTINGS, sessions: [] };

for (const input of inputs) {
  const text = readFileSync(input, 'utf8');
  const p = lib.prepare(text);
  if (p.kind !== 'table') {
    console.error(`${input}: not a recognised export (${p.kind}). Import it in the app, which can match columns.`);
    process.exit(1);
  }
  if (p.dateOrder === 'ambiguous') {
    console.error(`${input}: dates could be day-first or month-first. Import it in the app, which asks.`);
    process.exit(1);
  }
  const pv = lib.previewImport(p, { dateOrder: p.dateOrder, currency: settings.defaultCurrency }, sessions, settings);
  sessions = [...sessions, ...pv.fresh];
  for (const g of pv.newGames) settings = lib.withGame(settings, g);
  for (const c of pv.newCurrencies) settings = lib.withCurrency(settings, c);
  const archived = join(dataDir, lib.archivePath(p.importer.id, basename(input)));
  mkdirSync(dirname(archived), { recursive: true });
  copyFileSync(input, archived);

  console.log(`\n${p.importer.label}: ${basename(input)}`);
  console.log(`  imported ${pv.fresh.length}, already there ${pv.duplicates}, skipped ${pv.result.skipped.length}`);
  console.log(`  ${pv.summary.from?.slice(0, 10)} to ${pv.summary.to?.slice(0, 10)}, ${(pv.summary.minutes / 60).toFixed(1)} hours`);
  console.log(`  profit: ${Object.entries(pv.summary.profit).map(([c, v]) => `${c} ${(v / 100).toFixed(2)}`).join(', ')}`);
  for (const s of pv.result.skipped) console.log(`  skipped line ${s.row}: ${s.reason}`);
  for (const w of pv.result.warnings) console.log(`  note: ${w}`);
  if (pv.newGames.length) console.log(`  games added: ${pv.newGames.join(', ')}`);
  console.log(`  raw file kept as ${archived.slice(dataDir.length + 1)}`);
}

// The same session logged in two apps? Look for different sources starting within an hour of each other.
const live = sessions.filter((s) => !s.deleted).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
const overlaps = live.filter((s, i) => i && s.source.app !== live[i - 1].source.app && Date.parse(s.start) - Date.parse(live[i - 1].start) < 3600e3);
console.log(`\nPossible duplicates across apps: ${overlaps.length}${overlaps.map((s) => ` ${s.start.slice(0, 16)} ${s.location}`).join(',')}`);

mkdirSync(dataDir, { recursive: true });
writeFileSync(sessionsPath, lib.serializeBackup(settings, sessions));
const byCur = {};
for (const s of live) byCur[s.currency] = (byCur[s.currency] ?? 0) + (lib.profit(s) ?? 0);
console.log(`sessions.json: ${live.length} sessions; profit ${Object.entries(byCur).map(([c, v]) => `${c} ${(v / 100).toFixed(2)}`).join(', ')}`);
