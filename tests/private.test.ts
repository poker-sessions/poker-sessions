// Checks the importers against the real exports, with totals computed independently from the raw CSV.
// Real exports never live inside this (public) repo. They are read from the private data repo next to it:
// ../poker-sessions-data/imports, or <POKER_DATA_DIR>/imports. Where that folder is absent (a fresh clone, the
// deploy workflow), the check is skipped.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Papa from 'papaparse';
import { expect, test } from 'vitest';
import { prepare, previewImport } from '../src/import/run';
import { parseBackup } from '../src/model/backup';
import { DEFAULT_SETTINGS } from '../src/model/settings';

const data = resolve(process.env.POKER_DATA_DIR ?? '../poker-sessions-data');
const dir = join(data, 'imports');
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.csv')).sort() : [];
const num = (v: string | undefined) => Math.round(Number(v || 0) * 100);

/** Rows of the first table after an optional title/section line, read with plain PapaParse. */
function rawRows(text: string): Record<string, string>[] {
  const body = text.includes('=== Games ===') ? text.split('=== Games ===')[1].split(/\n=== /)[0] : text.replace(/^"?---.*\n/, '');
  return Papa.parse<Record<string, string>>(body.trim(), { header: true, skipEmptyLines: 'greedy' }).data;
}

if (!files.length) test.skip('real exports (none on this machine)', () => {});

// A stricter check in parseBackup must never lock the real backup out: the sync would stop on every device.
const backup = join(data, 'sessions.json');
test.skipIf(!existsSync(backup))('the real backup is read without a problem', () => {
  expect(() => parseBackup(readFileSync(backup, 'utf8'))).not.toThrow();
});

for (const name of files) {
  const text = readFileSync(join(dir, name), 'utf8');
  const p = prepare(text);
  // Only the two apps with a dedicated importer have independent totals to compare with.
  const app = p.kind === 'table' ? p.importer.id : '';
  if (p.kind !== 'table' || (app !== 'pokermanager' && app !== 'pbt')) {
    test.skip(`real export ${name} (not a Poker Manager or Poker Bankroll Tracker file)`, () => {});
    continue;
  }
  test(`real export ${name}`, () => {
    const pv = previewImport(p, { dateOrder: 'ymd', currency: 'EUR' }, [], DEFAULT_SETTINGS);
    const rows = rawRows(text);
    const isPm = app === 'pokermanager';
    const cash = rows.filter((r) => (isPm ? r.Type === 'Cashgame' : /cash/i.test(r.variant)));
    // Every cash row imported, every other row skipped.
    expect(pv.fresh.length).toBe(cash.length);
    expect(pv.result.skipped.length).toBe(rows.length - cash.length);
    // Total profit (all currencies together) equals cash-out minus everything put in and the expenses, row by row.
    const expected = cash.reduce((a, r) => a + (isPm
      ? num(r['Cashed Out']) - num(r.Buyin) - num(r.Rebuy) - num(r.Expenses)
      : num(r.totalprofit)), 0);
    const got = Object.values(pv.summary.profit).reduce((a, b) => a + b, 0);
    expect(got).toBe(expected);
    // Shown on this machine only, to compare with what the source app says. Do not paste it anywhere public.
    console.log(p.importer.label, {
      sessions: pv.fresh.length, skipped: pv.result.skipped.length, from: pv.summary.from, to: pv.summary.to,
      hours: Math.round(pv.summary.minutes / 6) / 10, profitByCurrency: pv.summary.profit, warnings: pv.result.warnings.length,
    });
  });
}
