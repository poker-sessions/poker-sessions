import { describe, expect, test } from 'vitest';
import { combineForDisplay } from '../src/stats/combine';
import { activeParts, applyFilter, filterOptions, isFiltered, NO_FILTER, resultOptions, type SessionFilter } from '../src/stats/filter';
import { dateTicks, extremes, graphPoints, niceTicks } from '../src/stats/graph';
import { totals } from '../src/stats/stats';
import { mk } from './helpers';

const NOW = new Date(2026, 11, 24, 12);
const two = { sb: 200, bb: 200 };
const a = mk({ blinds: two, location: 'North' }); // 1 Dec 2026, +400 EUR
const b = mk({ blinds: two, currency: 'GBP', location: 'South', start: '2026-10-01T20:00:00+02:00', end: '2026-10-01T22:00:00+02:00', cashOut: 10000 }); // −200
const c = mk({ game: 'PLO', location: 'North', start: '2025-06-01T20:00:00+02:00', end: '2025-06-01T23:00:00+02:00', cashOut: 30000 }); // even
const all = [a, b, c, mk({ deleted: true }), mk({ cashOut: undefined, end: undefined })];
const ids = (f: Partial<SessionFilter>) => applyFilter(all, { ...NO_FILTER, ...f }, NOW).map((s) => s.id);

describe('filter', () => {
  test('no filter: every finished session', () => expect(ids({})).toEqual([a.id, b.id, c.id]));
  test('the same blinds in two currencies are different stakes', () => {
    expect(ids({ stakes: ['€2/2'] })).toEqual([a.id]);
    expect(ids({ stakes: ['€2/2', '£2/2'] })).toEqual([a.id, b.id]);
  });
  test('any value within a field, all fields together', () => {
    expect(ids({ locations: ['North'] })).toEqual([a.id, c.id]);
    expect(ids({ locations: ['North'], games: ['PLO'] })).toEqual([c.id]);
    expect(ids({ locations: ['North'], currencies: ['GBP'] })).toEqual([]);
  });
  test('result: a break-even session is neither won nor lost', () => {
    expect(ids({ result: 'won' })).toEqual([a.id]);
    expect(ids({ result: 'lost' })).toEqual([b.id]);
  });
  test('periods; the custom range includes both days', () => {
    expect(ids({ range: 'year' })).toEqual([a.id, b.id]);
    expect(ids({ range: '30d' })).toEqual([a.id]);
    expect(ids({ range: '3m' })).toEqual([a.id, b.id]);
    expect(ids({ range: 'custom', from: '2026-10-01', to: '2026-12-01' })).toEqual([a.id, b.id]);
    expect(ids({ range: 'custom', to: '2026-09-30' })).toEqual([c.id]);
    expect(ids({ range: 'custom' })).toHaveLength(3);
  });
  test('a period goes by the day at the table: a late session abroad on 31 December belongs to the old year', () => {
    // 21:00 in Las Vegas on New Year's Eve is 06:00 on 1 January on the clock these tests run on (Paris).
    const eve = mk({ start: '2026-12-31T21:00:00-08:00', end: '2027-01-01T02:00:00-08:00' });
    const on = (now: Date, f: Partial<SessionFilter>) => applyFilter([eve], { ...NO_FILTER, ...f }, now).length;
    expect(on(new Date(2026, 11, 31, 23), { range: 'year' })).toBe(1);
    expect(on(new Date(2027, 0, 2), { range: 'year' })).toBe(0);
    expect(on(new Date(2027, 0, 2), { range: 'custom', from: '2026-12-31', to: '2026-12-31' })).toBe(1);
    expect(on(new Date(2027, 0, 2), { range: 'custom', from: '2027-01-01' })).toBe(0);
  });
  test('options are counted, most played first, without deleted or running sessions', () => {
    expect(filterOptions(all, 'locations')).toEqual([{ value: 'North', count: 2 }, { value: 'South', count: 1 }]);
  });
  test('options are narrowed by the other filters, not by their own field', () => {
    const f: SessionFilter = { ...NO_FILTER, stakes: ['£2/2'] };
    expect(filterOptions(all, 'locations', f, NOW)).toEqual([{ value: 'South', count: 1 }]);
    expect(filterOptions(all, 'currencies', f, NOW)).toEqual([{ value: 'GBP', count: 1 }]);
    expect(filterOptions(all, 'stakes', f, NOW).map((o) => o.value)).toEqual(filterOptions(all, 'stakes').map((o) => o.value));
    expect(filterOptions(all, 'games', { ...NO_FILTER, range: 'year' }, NOW)).toEqual([{ value: 'NLHE', count: 2 }]);
    expect(resultOptions(all, f, NOW)).toEqual([{ value: 'lost', count: 1 }]);
  });
  test('a chosen value stays on offer when the other filters leave nothing of it', () => {
    const f: SessionFilter = { ...NO_FILTER, stakes: ['£2/2'], locations: ['North'], result: 'won' };
    expect(filterOptions(all, 'locations', f, NOW)).toEqual([{ value: 'North', count: 0 }]);
    expect(resultOptions(all, f, NOW)).toEqual([{ value: 'won', count: 0 }]);
  });
  test('each active part can be removed on its own', () => {
    const f: SessionFilter = { ...NO_FILTER, range: '12m', stakes: ['€2/2', '£2/2'], result: 'won' };
    expect(activeParts(f).map((p) => p.label)).toEqual(['12 mo', '€2/2', '£2/2', 'Won']);
    expect(activeParts(f)[1].remove(f)).toEqual({ ...f, stakes: ['£2/2'] });
    expect(isFiltered(f)).toBe(true);
    expect(isFiltered({ ...NO_FILTER, range: 'custom' })).toBe(false);
  });
});

describe('combineForDisplay', () => {
  const rates = { GBP: { '2026-10-01': 0.8 } };
  test('one currency stays as it is; a mix is converted to the default', () => {
    expect(combineForDisplay([b], 'EUR', {})).toMatchObject({ currency: 'GBP', foreign: [], left: [] });
    const mix = combineForDisplay([a, b], 'EUR', rates);
    expect(mix).toMatchObject({ currency: 'EUR', foreign: ['GBP'], left: [] });
    expect(totals(mix.list, mix.rateOf).profit).toBe(40000 - 25000);
  });
  test('sessions without a rate are left out and reported', () => {
    expect(combineForDisplay([a, b], 'EUR', {})).toMatchObject({ list: [a], left: [b] });
  });
});

describe('graph', () => {
  const pts = (axis: 'date' | 'sessions' | 'hours') => graphPoints([a, b, c], axis, () => 1); // c (0), b (−200), a (+400)
  test('running total along each axis', () => {
    expect(pts('sessions').map((p) => [p.x, p.total])).toEqual([[1, 0], [2, -20000], [3, 20000]]);
    expect(pts('hours').map((p) => p.x)).toEqual([3, 5, 9]);
    expect(pts('date')[0].x).toBe(Date.parse(c.start));
  });
  test('highest, lowest and biggest fall', () => {
    expect(extremes(pts('date'))).toEqual({ peak: 20000, low: -20000, downswing: 20000 });
    const p = [500, 100, 900, 300].map((total) => ({ total }) as never);
    expect(extremes(p)).toEqual({ peak: 900, low: 0, downswing: 600 });
  });
  test('ticks are round and cover the data', () => {
    expect(niceTicks(-300, 1700)).toEqual([-500, 0, 500, 1000, 1500, 2000]);
    expect(niceTicks(0, 640, 5)).toEqual([0, 200, 400, 600, 800]);
  });
  test('date ticks: years for a long period, months for a short one', () => {
    const labels = (from: number[], to: number[]) => dateTicks(new Date(from[0], from[1], 5).getTime(), new Date(to[0], to[1], 5).getTime()).map((t) => t.label);
    expect(labels([2013, 5], [2026, 11])).toEqual(['2014', '2016', '2018', '2020', '2022', '2024', '2026']);
    expect(labels([2024, 0], [2026, 11])).toEqual(['Jul 24', 'Jan 25', 'Jul 25', 'Jan 26', 'Jul 26']);
    expect(labels([2026, 8], [2026, 11])).toEqual(['Oct', 'Nov', 'Dec']);
  });
  test('date ticks: weeks or days for a few weeks, and always at least one', () => {
    const days = (from: Date, to: Date) => dateTicks(from.getTime(), to.getTime()).map((t) => [new Date(t.t).getMonth() + 1, new Date(t.t).getDate()]);
    expect(days(new Date(2026, 2, 3, 20), new Date(2026, 3, 8, 20))).toEqual([[3, 4], [3, 11], [3, 18], [3, 25], [4, 1], [4, 8]]);
    expect(days(new Date(2026, 2, 3, 20), new Date(2026, 2, 6, 20))).toEqual([[3, 4], [3, 5], [3, 6]]);
    expect(days(new Date(2026, 2, 3, 20), new Date(2026, 2, 3, 23))).toEqual([[3, 3]]);
  });
});
