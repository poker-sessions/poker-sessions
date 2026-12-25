import { describe, expect, test } from 'vitest';
import { pausedMinutes } from '../src/import/apps';
import { prepare, previewImport, type Prepared } from '../src/import/run';
import { parseTable, sessionSection } from '../src/import/parse';
import { durationMinutes, formatStakes, profit, totalBuyIn } from '../src/model/session';
import { DEFAULT_SETTINGS } from '../src/model/settings';

// Made-up rows in the exact layouts of the two apps' exports (fixtures/*.csv).
const files = import.meta.glob<string>('../fixtures/*.csv', { query: '?raw', import: 'default', eager: true });
const pm = files['../fixtures/poker-manager-sample.csv'];
const pbt = files['../fixtures/pbt-sample.csv'];

function load(text: string) {
  const p = prepare(text) as Extract<Prepared, { kind: 'table' }>;
  expect(p.kind).toBe('table');
  return { p, pv: previewImport(p, { dateOrder: p.dateOrder === 'ambiguous' ? 'ymd' : p.dateOrder, currency: 'EUR' }, [], DEFAULT_SETTINGS) };
}

describe('sections and title lines', () => {
  test('the Games section is picked out of a sectioned export', () => {
    const s = sessionSection(pm);
    expect(s.firstLine).toBe(2);
    expect(s.text.split('\n')[0]).toMatch(/^Name,Currency,Buyin/);
    expect(s.text).not.toMatch(/Bankroll/);
  });
  test('a title line above the header is skipped', () => {
    const t = parseTable(pbt);
    expect(t.headers[0]).toBe('id');
    expect(t.firstLine).toBe(2);
    expect(t.rows).toHaveLength(5);
  });
});

describe('Poker Manager', () => {
  test('recognised, tournaments skipped by file line', () => {
    const { p, pv } = load(pm);
    expect(p.importer.id).toBe('pokermanager');
    expect(p.dateOrder).toBe('ymd');
    expect(pv.fresh).toHaveLength(7);
    expect(pv.result.skipped).toEqual([{ row: 9, reason: 'tournament (cash games only)' }]);
  });

  test('currency comes from the blinds, then from the same location, not from the Currency column', () => {
    const { pv } = load(pm);
    expect(pv.fresh.map((s) => s.currency)).toEqual(['GBP', 'GBP', 'EUR', 'EUR', 'EUR', 'USD', 'EUR']);
    expect(pv.summary.profit).toEqual({ GBP: 10000, EUR: 10000, USD: 50000 });
    expect(pv.result.warnings[0]).toMatch(/Currency column says GBP on every row.*5 sessions/);
  });

  test('fields: games, blinds, rebuys, notes, times', () => {
    const [a, b, c, d, e, f] = load(pm).pv.fresh;
    expect(a).toMatchObject({ game: 'NLHE', location: 'Club North', notes: 'deep game, loose table', start: '2014-03-01T20:00:00+01:00', end: '2014-03-02T01:30:00+01:00' });
    expect(formatStakes(a.blinds)).toBe('1/2');
    expect(b.buyIns.map((x) => x.amount)).toEqual([30000, 10000]);
    expect(profit(b)).toBe(-15000);
    expect(c.game).toBe('6-Omaha');
    expect(formatStakes(d.blinds)).toBe('2/2');
    expect(e).toMatchObject({ game: 'PLO', blinds: undefined });
    expect(formatStakes(f.blinds)).toBe('1/3');
  });

  test('a pause becomes a break; one longer than the session is ignored and reported', () => {
    const { pv } = load(pm);
    expect(pv.fresh[1].breakMinutes).toBe(10); // 10 min 5 sec
    expect(durationMinutes(pv.fresh[1])).toBe(110);
    expect(pv.fresh.at(-1)!.breakMinutes).toBeUndefined();
    expect(pv.result.warnings.join(' ')).toMatch(/1 rows have a pause longer than the session, which was ignored: line 10\./);
    expect(['1 days 3 hrs 32 min', '26 min 19 sec', '01 min 8 sec', '34 sec', ''].map(pausedMinutes)).toEqual([1652, 26, 1, 1, 0]);
  });

  test('the night the clocks go back: the length the file states decides which hour the end was in', () => {
    const night = (end: string, hours: string) => {
      const head = pm.split('\n').slice(0, 2).join('\n');
      const { pv } = load(`${head}\nTexas Holdem,GBP,100.00,0.00,150.00,50.00,2026-10-25 01:30,${end},,${hours},Club North,Cashgame,£1/£2,,,No,,0.00\n`);
      return pv.fresh[0];
    };
    expect(night('2026-10-25 02:30', '2.00')).toMatchObject({ start: '2026-10-25T01:30:00+02:00', end: '2026-10-25T02:30:00+01:00' });
    expect(night('2026-10-25 02:30', '1.00').end).toBe('2026-10-25T02:30:00+02:00');
    expect(durationMinutes(night('2026-10-25 05:30', '5.00'))).toBe(300);
  });

  test('a Profit that disagrees is reported, and cash-out minus buy-in is used', () => {
    const { pv } = load(pm);
    const last = pv.fresh.at(-1)!;
    expect(profit(last)).toBe(-35000);
    expect(pv.result.warnings.join(' ')).toMatch(/1 rows have a Profit.*line 10 \(2023-06-06 Casino East: Profit 0, cash-out minus buy-in -350\)/);
    expect(pv.newGames).toEqual(['6-Omaha']);
  });
});

describe('Poker Bankroll Tracker', () => {
  test('recognised; rebuys split when even, one entry when not; expenses; third blind; breaks', () => {
    const { p, pv } = load(pbt);
    expect(p.importer.id).toBe('pbt');
    expect(pv.result.skipped).toEqual([{ row: 6, reason: 'tournament (cash games only)' }]);
    expect(pv.result.warnings).toEqual([]);
    const [eur, usd, eur2, gbp] = pv.fresh;
    expect(eur).toMatchObject({ start: '2026-11-02T20:00:00+01:00', breakMinutes: 30, game: 'NLHE', currency: 'EUR', location: 'Casino East' });
    expect(eur.buyIns.map((x) => x.amount)).toEqual([50000, 10000, 10000]);
    expect(eur.notes).toBeUndefined(); // the "notes" column only holds rebuy markers
    expect(usd.buyIns.map((x) => x.amount)).toEqual([100000, 50000]);
    expect(totalBuyIn(usd)).toBe(150000);
    expect(usd).toMatchObject({ expenses: 12000, currency: 'USD' });
    expect(formatStakes(eur2.blinds)).toBe('5/5/10');
    expect(gbp.currency).toBe('GBP');
    expect(pv.summary.profit).toEqual({ EUR: -20000, USD: 38000, GBP: 6000 }); // like that app's own total: after expenses
    expect(pv.summary.minutes).toBe(180 + 360 + 240 + 120);
  });
});
