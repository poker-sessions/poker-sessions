import { expect, test } from 'vitest';
import { bbPer100, bbPerHour, byLocation, byStakes, calendarMonths, cumulative, currenciesUsed, finished, groupBy, perHour, totals, winRate } from '../src/stats/stats';
import { newestFirst, stakesLabel } from '../src/model/session';
import { mk } from './helpers';

const a = mk(); // 1/3, 4h, +400
const b = mk({
  start: '2026-12-05T20:00:00+01:00',
  end: '2026-12-05T22:00:00+01:00',
  blinds: { sb: 100, bb: 200, third: 500 },
  buyIns: [{ amount: 50000, at: '2026-12-05T20:00:00+01:00' }],
  cashOut: 30000, // −200
  expenses: 1000,
});
const usd = mk({ currency: 'USD' });
const running = mk({ end: undefined, cashOut: undefined });
const deleted = mk({ deleted: true });

test('finished: currency, not running, not deleted, date range', () => {
  const all = [a, b, usd, running, deleted];
  expect(finished(all, { currency: 'EUR' })).toEqual([a, b]);
  expect(finished(all, { currency: 'EUR', from: '2026-12-03' })).toEqual([b]);
});

test('totals after expenses, per hour, bb/hr in the biggest blind (the third one when there is one)', () => {
  const t = totals([a, b]);
  expect(t).toMatchObject({ sessions: 2, wins: 1, minutes: 360, profit: 19000, expenses: 1000 });
  expect(perHour(t)).toBeCloseTo(19000 / 6);
  // a: +400 / 3 = +133.3 bb; b: −200 and 10 of tips / 5 = −42 bb (the third blind 5, not the big blind 2). 6 hours.
  expect(bbPerHour(t)).toBeCloseTo((400 / 3 - 42) / 6);
  expect(winRate(t)).toBe(0.5);
});

test('bb/100 is bb/hr at the assumed hands per hour', () => {
  const t = totals([mk()]); // +400 at 1/3 in 4 hours = 33.3 bb/hr
  expect(bbPer100(t, 25)).toBeCloseTo((400 / 3 / 4) * 4);
  expect(bbPer100(t, 50)).toBeCloseTo((400 / 3 / 4) * 2);
  expect(bbPer100(totals([mk({ blinds: undefined })]), 25)).toBeUndefined();
  expect(bbPer100(t, 0)).toBeUndefined();
});

test('calendarMonths: last month then this month, across a new year', () => {
  const on = (start: string, cashOut: number, over = {}) => mk({ start, end: undefined, cashOut, ...over }); // €300 in
  const list = [
    on('2026-11-30T23:59:00+01:00', 99900), // two months back
    on('2026-12-01T00:00:00+01:00', 40000), // +100
    on('2026-12-31T23:30:00+01:00', 50000), // +200, ends after midnight: counts in the month it started
    on('2027-01-01T00:00:00+01:00', 25000), // −50
    on('2027-01-02T20:00:00+01:00', 99900, { currency: 'USD' }),
  ];
  const [last, current] = calendarMonths(list, { currency: 'EUR', now: new Date(2027, 0, 5) });
  expect([last.start.getMonth(), last.totals.sessions, last.totals.profit]).toEqual([11, 2, 30000]);
  expect([current.start.getMonth(), current.totals.sessions, current.totals.profit]).toEqual([0, 1, -5000]);
});

test('the month of a session is the month at its table, and sessions are in the order of the dates shown', () => {
  // Played in Las Vegas on the evening of 31 December: on this clock (Paris) that moment is already 1 January.
  const eve = mk({ start: '2026-12-31T21:00:00-08:00', end: undefined, cashOut: 40000 }); // +100
  const [last, current] = calendarMonths([eve], { now: new Date(2027, 0, 5) });
  expect([last.totals.sessions, current.totals.sessions]).toEqual([1, 0]);
  // Entered at home afterwards with the time it had at the table, so with the offset of home: still after the evening before.
  const afterMidnight = mk({ start: '2027-01-01T01:00:00+01:00', end: undefined, cashOut: 20000 }); // -100
  expect(cumulative([afterMidnight, eve]).map((p) => p.total)).toEqual([10000, 0]);
  expect(newestFirst([eve, afterMidnight])).toEqual([afterMidnight, eve]);
});

test('totals and the running line convert each session at its own rate; big blinds stay the same', () => {
  const list = [mk(), mk({ currency: 'USD', start: '2026-12-02T20:00:00+01:00', end: '2026-12-03T00:00:00+01:00', expenses: 1000 })]; // +400 each, 4 h
  const rateOf = (s: { currency: string }) => (s.currency === 'USD' ? 0.9 : 1);
  const t = totals(list, rateOf);
  expect(t).toMatchObject({ profit: 40000 + 35100, expenses: 900, minutes: 480 }); // (400 − 10) × 0.9
  expect(bbPerHour(t)).toBeCloseTo(bbPerHour(totals(list))!);
  expect(cumulative(list, rateOf).map((p) => p.total)).toEqual([40000, 75100]);
  expect(finished(list, {})).toHaveLength(2); // no currency: all of them
});

test('tips can turn a small win into a loss', () => {
  expect(totals([mk({ cashOut: 30500, expenses: 1000 })])).toMatchObject({ wins: 0, profit: -500 }); // 300 in, 305 out, 10 of tips
});

test('groupBy stakes', () => {
  const g = groupBy([a, b], stakesLabel);
  expect(g.map((x) => x.key).sort()).toEqual(['1/2/5 NLHE', '1/3 NLHE']);
});

test('cumulative is in date order', () => {
  expect(cumulative([b, a]).map((p) => p.total)).toEqual([40000, 19000]);
});

test('currenciesUsed, most used first', () => {
  expect(currenciesUsed([a, b, usd, deleted])).toEqual(['EUR', 'USD']);
});

test('byLocation keeps the currency played there, and counts places, not lines', () => {
  const at = (location: string, currency: string, cashOut: number) => mk({ location, currency, cashOut }); // 300 in
  const { groups, count } = byLocation([at('North', 'GBP', 40000), at('North', 'GBP', 50000), at('Ship', 'USD', 20000), at('Ship', 'EUR', 30000), at('', 'EUR', 31000)]);
  expect(count).toBe(2);
  expect(groups.map((g) => [g.key, g.currency, g.totals.profit])).toEqual([
    ['North', 'GBP', 30000], ['Ship (USD)', 'USD', -10000], ['Ship (EUR)', 'EUR', 0], ['Unknown', 'EUR', 1000],
  ]);
});

test('byStakes: the same blinds in two currencies are two stakes, each in its own', () => {
  const blinds = { sb: 100, bb: 200 };
  const groups = byStakes([mk({ blinds, currency: 'GBP', cashOut: 40000 }), mk({ blinds, currency: 'EUR', cashOut: 20000 }), mk({ blinds, currency: 'GBP', cashOut: 40000 })]);
  expect(groups.map((g) => [g.key, g.currency, g.totals.profit])).toEqual([['£1/2 NLHE', 'GBP', 20000], ['€1/2 NLHE', 'EUR', -10000]]);
});
