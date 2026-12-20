// Runs only when the user's real exports are in fixtures/private/ (gitignored). Checks the importers against totals
// computed independently from the raw CSV.
import Papa from 'papaparse';
import { expect, test } from 'vitest';
import { prepare, previewImport, type Prepared } from '../src/import/run';
import { DEFAULT_SETTINGS } from '../src/model/settings';

const files = import.meta.glob<string>('../fixtures/private/**/*.csv', { query: '?raw', import: 'default', eager: true });
const num = (v: string | undefined) => Math.round(Number(v || 0) * 100);

/** Rows of the first table after an optional title/section line, read with plain PapaParse. */
function rawRows(text: string): Record<string, string>[] {
  const body = text.includes('=== Games ===') ? text.split('=== Games ===')[1].split(/\n=== /)[0] : text.replace(/^"?---.*\n/, '');
  return Papa.parse<Record<string, string>>(body.trim(), { header: true, skipEmptyLines: 'greedy' }).data;
}

for (const [path, text] of Object.entries(files)) {
  test(`real export ${path.split('/').pop()}`, () => {
    const p = prepare(text) as Extract<Prepared, { kind: 'table' }>;
    expect(p.kind).toBe('table');
    const pv = previewImport(p, { dateOrder: 'ymd', currency: 'EUR' }, [], DEFAULT_SETTINGS);
    const rows = rawRows(text);
    const isPm = p.importer.id === 'pokermanager';
    const cash = rows.filter((r) => (isPm ? r.Type === 'Cashgame' : /cash/i.test(r.variant)));
    // Every cash row imported, every other row skipped.
    expect(pv.fresh.length).toBe(cash.length);
    expect(pv.result.skipped.length).toBe(rows.length - cash.length);
    // Total profit (all currencies together) equals cash-out minus everything put in, row by row.
    const expected = cash.reduce((a, r) => a + (isPm
      ? num(r['Cashed Out']) - num(r.Buyin) - num(r.Rebuy)
      : num(r.grossprofit)), 0);
    const got = Object.values(pv.summary.profit).reduce((a, b) => a + b, 0);
    expect(got).toBe(expected);
    console.log(p.importer.label, {
      sessions: pv.fresh.length, skipped: pv.result.skipped.length, from: pv.summary.from, to: pv.summary.to,
      hours: Math.round(pv.summary.minutes / 6) / 10, profitByCurrency: pv.summary.profit, warnings: pv.result.warnings.length,
    });
  });
}
