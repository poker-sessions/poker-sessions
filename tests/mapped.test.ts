import { describe, expect, test } from 'vitest';
import {
  currencyFrom, detectCurrency, durationUnit, guessMapping, guessSource, mappedImporter, mappingProblems, parseDuration,
  type Mapping,
} from '../src/import/mapped';
import type { ImportOptions } from '../src/import/importers';
import { parseTable } from '../src/import/parse';
import { formatStakes, profit } from '../src/model/session';
import { toLocalIso } from '../src/model/time';

// Made-up layouts in the styles session trackers use: these check that common shapes are matched and read
// correctly. (Poker Manager and Poker Bankroll Tracker have importers of their own, see apps.test.ts.)

describe('guessMapping', () => {
  test('separate date and time columns, money with a currency in the header', () => {
    const h = ['Date', 'Start Time', 'End Time', 'Location', 'Game', 'Stakes', 'Buy In (€)', 'Cash Out (€)', 'Notes'];
    expect(guessMapping(h)).toEqual({
      start: 0, startTime: 1, endTime: 2, location: 3, game: 4, stakes: 5, buyIn: 6, cashOut: 7, notes: 8,
    });
  });
  test('result only, duration in minutes, type column', () => {
    const h = ['Type', 'Started at', 'Casino', 'Blinds', 'Result', 'Duration (min)', 'Tips'];
    expect(guessMapping(h)).toEqual({ kind: 0, start: 1, location: 2, stakes: 3, profit: 4, duration: 5, expenses: 6 });
  });
  test('problems', () => {
    expect(mappingProblems({})).toHaveLength(2);
    expect(mappingProblems({ start: 0, profit: 1 })).toEqual([]);
  });
});

describe('helpers', () => {
  test.each([
    ['4:30', 'h', 270], ['4h 30m', 'h', 270], ['4.5h', 'h', 270], ['270 min', 'h', 270],
    ['4,5', 'h', 270], ['270', 'min', 270], ['', 'h', null], ['abc', 'h', null],
  ] as const)('parseDuration(%j, %s) = %j', (v, unit, min) => expect(parseDuration(v, unit)).toBe(min));
  test('durationUnit', () => {
    expect(durationUnit('Duration (min)', ['5'])).toBe('min');
    expect(durationUnit('Hours', ['300'])).toBe('h');
    expect(durationUnit('Duration', ['4', '6.5'])).toBe('h');
    expect(durationUnit('Duration', ['240', '390'])).toBe('min');
  });
  test('currencyFrom', () => {
    expect(currencyFrom('eur')).toBe('EUR');
    expect(currencyFrom('€')).toBe('EUR');
    expect(currencyFrom('$1,250')).toBe('USD');
    expect(currencyFrom('£')).toBe('GBP');
    expect(currencyFrom('NET')).toBeNull();
    expect(currencyFrom('Result')).toBeNull();
  });
  test('guessSource from the file name', () => {
    expect(guessSource('PokerManager_export.csv')).toBe('pokermanager');
    expect(guessSource('bankroll-2025.csv')).toBe('pbt');
    expect(guessSource('sessions.csv')).toBe('csv');
  });
});

function run(csv: string, mapping?: Mapping, opts: ImportOptions = { dateOrder: 'dmy', currency: 'EUR' }) {
  const t = parseTable(csv);
  const m = mapping ?? guessMapping(t.headers);
  const imp = mappedImporter(m, 'pbt', 'Poker Bankroll Tracker', t);
  return { imp, t, res: imp.parse(t, opts) };
}

describe('mapped import', () => {
  test('past midnight on the night the clocks go back: the end keeps its clock time, an hour more is played', () => {
    const { res } = run('Date;Start Time;End Time;Location;Stakes;Buy In (€);Cash Out (€)\n24/10/2026;22:00;04:00;Casino A;1/2;300;400\n25/12/2026;22:00;04:00;Casino A;1/2;300;400\n');
    expect(res.sessions[0]).toMatchObject({ start: '2026-10-24T22:00:00+02:00', end: '2026-10-25T04:00:00+01:00' });
    expect(res.sessions[1].end).toBe('2026-12-26T04:00:00+01:00');
  });
  test('European CSV: date + times, past midnight, currency from header, three blinds', () => {
    const { imp, t, res } = run(
      'Date;Start Time;End Time;Location;Game;Stakes;Buy In (€);Cash Out (€);Notes\n' +
      '13/02/2025;20:00;01:30;Casino A;No Limit Hold\'em;1/3/6;300;1.250,50;"good, deep"\n' +
      '14/02/2025;19:00;23:00;Casino A;Pot Limit Omaha;2/5;1000;0;\n',
    );
    expect(imp.needsCurrency(t)).toBe(false);
    expect(res.skipped).toEqual([]);
    const [a, b] = res.sessions;
    expect(a.start).toBe('2025-02-13T20:00:00+01:00');
    expect(a.end).toBe('2025-02-14T01:30:00+01:00');
    expect(a).toMatchObject({ location: 'Casino A', game: 'NLHE', currency: 'EUR', cashOut: 125050, notes: 'good, deep' });
    expect(formatStakes(a.blinds)).toBe('1/3/6');
    expect(profit(a)).toBe(95050);
    expect(b).toMatchObject({ game: 'PLO', blinds: { sb: 200, bb: 500 } });
    expect(profit(b)).toBe(-100000);
    expect(a.source.app).toBe('pbt');
    expect(a.source.key).toBeTruthy();
  });

  test('result only, duration, tournaments skipped, stakes inside the game column', () => {
    const { imp, t, res } = run(
      'Type,Started at,Casino,Game,Result,Duration (min),Tips\n' +
      'Cash,02/13/2025 8:00 PM,Club,NLH 1/2,"-120",240,10\n' +
      'Tournament,02/14/2025 6:00 PM,Club,NLH,500,300,\n' +
      'Cash,02/15/2025 8:00 PM,Club,,85,180,\n',
      undefined,
      { dateOrder: 'mdy', currency: 'GBP' },
    );
    expect(imp.needsCurrency(t)).toBe(true);
    expect(res.skipped).toEqual([{ row: 3, reason: 'tournament (cash games only)' }]);
    const [a, b] = res.sessions;
    expect(a).toMatchObject({ start: '2025-02-13T20:00:00+01:00', end: '2025-02-14T00:00:00+01:00', game: 'NLHE', blinds: { sb: 100, bb: 200 }, expenses: 1000, currency: 'GBP' });
    expect(profit(a)).toBe(-13000); // −120 and 10 of expenses
    expect(b.game).toBe('NLHE');
    expect(profit(b)).toBe(8500);
    expect(res.warnings.join(' ')).toMatch(/2 rows had only a result/);
    expect(res.warnings.join(' ')).toMatch(/1 rows had no game/);
  });

  test('buy-in plus result gives the cash-out; unreadable rows are reported', () => {
    const { res } = run(
      'When,Where,Buy-in,Profit\n' +
      '2025-03-01 20:00,Club,200+100,150\n' +
      'yesterday,Club,100,10\n' +
      '2025-03-02 20:00,Club,,\n',
      { start: 0, location: 1, buyIn: 2, profit: 3 },
    );
    expect(res.sessions).toHaveLength(1);
    expect(res.sessions[0]).toMatchObject({ cashOut: 45000, buyIns: [{ amount: 30000 }] });
    expect(res.skipped.map((s) => s.reason)).toEqual(['date not readable: "yesterday"', 'no amounts']);
  });

  test('tips written as a negative amount are still a cost', () => {
    const { res } = run('Date,Buy in,Cash out,Tips\n2025-03-01 20:00,100,250,-10\n2025-03-02 20:00,100,250,10\n');
    expect(res.sessions.map((s) => [s.expenses, profit(s)])).toEqual([[1000, 14000], [1000, 14000]]);
  });

  test('a full end date-time and a currency column', () => {
    const { res } = run(
      'Start,End,Buy in,Cash out,Currency\n2025-03-01 20:00,2025-03-02 02:15,100,250,usd\n',
    );
    expect(res.sessions[0]).toMatchObject({ currency: 'USD', end: toLocalIso(new Date(2025, 2, 2, 2, 15)) });
  });

  test('currency from cells', () => {
    const t = parseTable('Date,Result\n2025-01-01,£45\n');
    expect(detectCurrency(t, { start: 0, profit: 1 })).toBe('GBP');
  });
});
