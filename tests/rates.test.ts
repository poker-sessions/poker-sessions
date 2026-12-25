import 'fake-indexeddb/auto';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { addDays, missingRanges, rateOn, type RateCache } from '../src/rates/rates';
import { MAX_TRIES, refreshRates, refreshRatesAfterImport, triesToday } from '../src/rates/refresh';
import { getState, loadState, saveSessions } from '../src/state';
import { mk } from './helpers';

const reply = (rows: [string, string, number][]) =>
  new Response(JSON.stringify(rows.map(([date, quote, rate]) => ({ date, base: 'EUR', quote, rate }))));
afterEach(() => vi.unstubAllGlobals());

describe('rateOn', () => {
  const cache: RateCache = {
    USD: { '2026-12-01': 1.25, '2026-12-02': 1.6 },
    GBP: { '2026-12-01': 0.8 },
  };
  test('uses the rate of the day, in both directions and through the euro', () => {
    expect(rateOn(cache, 'USD', 'EUR', '2026-12-01')).toBeCloseTo(0.8);
    expect(rateOn(cache, 'USD', 'EUR', '2026-12-02')).toBeCloseTo(0.625);
    expect(rateOn(cache, 'EUR', 'USD', '2026-12-01')).toBeCloseTo(1.25);
    expect(rateOn(cache, 'USD', 'GBP', '2026-12-01')).toBeCloseTo(0.64);
    expect(rateOn({}, 'CHF', 'CHF', '2026-12-01')).toBe(1);
  });
  test('a day without a rate uses the last earlier one, up to a week back, never a later one', () => {
    expect(rateOn(cache, 'USD', 'EUR', '2026-12-03')).toBeCloseTo(0.625);
    expect(rateOn(cache, 'USD', 'EUR', '2026-12-09')).toBeCloseTo(0.625);
    expect(rateOn(cache, 'USD', 'EUR', '2026-12-10')).toBeUndefined();
    expect(rateOn(cache, 'USD', 'EUR', '2026-11-30')).toBeUndefined();
    expect(rateOn(cache, 'CHF', 'EUR', '2026-12-01')).toBeUndefined();
  });
});

test('addDays crosses months and clock changes', () => {
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
});

test('missingRanges: everything at first, then only the days before and after the cached ones', () => {
  const need = (days?: string[]) => missingRanges(days && Object.fromEntries(days.map((d) => [d, 1.1])), '2026-09-24', '2026-12-24');
  expect(need()).toEqual([{ from: '2026-09-17', to: '2026-12-24' }]);
  expect(need(['2026-09-20', '2026-12-22'])).toEqual([{ from: '2026-12-23', to: '2026-12-24' }]);
  expect(need(['2026-09-20', '2026-12-24'])).toEqual([]);
  expect(need(['2026-12-01', '2026-12-24'])).toEqual([{ from: '2026-09-17', to: '2026-11-30' }]); // older sessions were imported
});

describe('refreshRates', () => {
  const calls = () => vi.mocked(fetch).mock.calls.map(([u]) => String(u).split('?')[1]);
  const day = (n: number) => new Date(2026, 11, n, 12);

  test('offline: nothing is stored, and the next open tries again', async () => {
    await loadState();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    await refreshRates({ now: day(22) });
    expect(getState().rates).toEqual({});
    vi.stubGlobal('fetch', vi.fn(async (u: string) => reply(u.includes('USD') ? [['2025-12-29', 'USD', 1.25], ['2026-12-21', 'USD', 1.6]] : [['2025-12-29', 'GBP', 0.8], ['2026-12-22', 'GBP', 0.8]])));
    await refreshRates({ now: day(22) });
    // From a week before 1 January of the first session's year (here: of 3 months ago), not from the session's own day.
    expect(calls()).toEqual(['from=2025-12-25&to=2026-12-22&base=EUR&quotes=USD', 'from=2025-12-25&to=2026-12-22&base=EUR&quotes=GBP']);
  });

  test('cached days survive a restart and are never fetched again', async () => {
    const seq = getState().sync.seq;
    await loadState(); // as after closing the app
    expect(rateOn(getState().rates, 'USD', 'EUR', '2026-12-22')).toBeCloseTo(0.625); // the 21st: no rate yet on the 22nd
    vi.stubGlobal('fetch', vi.fn(async () => reply([])));
    await refreshRates({ now: day(23) });
    expect(calls()).toEqual(['from=2026-12-22&to=2026-12-23&base=EUR&quotes=USD', 'from=2026-12-23&to=2026-12-23&base=EUR&quotes=GBP']);
    expect(getState().sync.seq).toBe(seq); // not a change to back up
  });

  test('tries are counted per day and saved, so reopening the app stops asking', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply([])));
    for (let i = 0; i < MAX_TRIES + 3; i++) {
      await loadState(); // the app is closed and opened again
      await refreshRates({ now: day(23) });
    }
    expect(getState().rateTries).toEqual({ day: '2026-12-23', counts: { USD: MAX_TRIES, GBP: MAX_TRIES } });
    expect(triesToday(getState().rateTries, day(23))).toBe(MAX_TRIES);
    expect(triesToday(getState().rateTries, day(24))).toBe(0); // yesterday's tries are not today's
    expect(calls()).toHaveLength(2 * (MAX_TRIES - 1)); // one each was used in the test above
    await refreshRates({ now: day(23), force: true }); // "Fetch now"
    expect(calls()).toHaveLength(2 * MAX_TRIES);
  });

  test('without a connection nothing is asked or counted', async () => {
    const before = getState().rateTries;
    vi.stubGlobal('navigator', { onLine: false });
    vi.stubGlobal('fetch', vi.fn(async () => reply([])));
    await refreshRates({ now: day(24) });
    expect(calls()).toEqual([]);
    expect(getState().rateTries).toEqual(before);
  });

  test('a currency the source does not know leaves the others alone', async () => {
    await saveSessions([mk({ currency: 'XXX', start: '2026-12-20T20:00:00+01:00' })], 'setup');
    vi.stubGlobal('fetch', vi.fn(async (u: string) => (u.includes('XXX') ? new Response('{}', { status: 422 }) : reply([['2026-12-24', u.slice(-3), 2]]))));
    await refreshRates({ now: day(24) });
    expect(getState().rates.USD['2026-12-24']).toBe(2);
    expect(getState().rates.XXX).toBeUndefined();
    expect(getState().rateTries).toEqual({ day: '2026-12-24', counts: { USD: 1, GBP: 1, XXX: 1 } }); // a new day counts from 0
  });

  test('a failed request says why, until one works', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      if (u.includes('GBP')) throw new TypeError('NetworkError');
      return u.includes('XXX') ? new Response('{}', { status: 422 }) : reply([]);
    }));
    await refreshRates({ now: day(26), force: true });
    expect(Object.keys(getState().rateErrors).sort()).toEqual(['GBP', 'XXX']);
    expect(getState().rateErrors.GBP).toContain('api.frankfurter.dev');
    expect(getState().rateErrors.XXX).toContain('422');
    vi.stubGlobal('fetch', vi.fn(async () => reply([])));
    await refreshRates({ now: day(26), force: true });
    expect(getState().rateErrors).toEqual({});
  });

  test('an answer that is not a list of rates is reported, and entries that are no rate for a day are left out', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => (u.includes('GBP')
      ? new Response(JSON.stringify({ message: 'maintenance' }))
      : new Response(JSON.stringify([{ date: 'zzz', quote: 'USD', rate: 3 }, { date: '2026-12-27', quote: 'USD', rate: '3' }, null, { date: '2026-12-28', quote: 'USD', rate: 3 }])))));
    await refreshRates({ now: day(28), force: true });
    expect(getState().rateErrors.GBP).toContain('something other than rates');
    expect(Object.keys(getState().rates.USD).filter((d) => d > '2026-12-26' || d === 'zzz')).toEqual(['2026-12-28']);
    vi.stubGlobal('fetch', vi.fn(async () => reply([])));
    await refreshRates({ now: day(28), force: true });
    expect(getState().rateErrors).toEqual({});
  });

  test('after an import, the older days are asked for even when a request was already on its way', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { await new Promise((r) => setTimeout(r, 5)); return reply([]); }));
    const first = refreshRates({ force: true });
    await saveSessions([mk({ currency: 'CHF', start: '2025-05-17T20:00:00+02:00' })], 'import');
    await refreshRatesAfterImport();
    await first;
    expect(calls().some((c) => c.startsWith('from=2024-12-25&') && c.endsWith('CHF'))).toBe(true);
  });

  test('a request names the year of the first session, not its day; text that is not a currency code is never sent', async () => {
    await saveSessions([
      mk({ currency: 'USD', start: '2024-05-17T20:00:00+02:00' }),
      mk({ currency: 'tilt, again', start: '2026-12-21T20:00:00+01:00' }), // a note that landed in the currency column of an import
    ], 'setup');
    vi.stubGlobal('fetch', vi.fn(async () => reply([])));
    await refreshRates({ now: day(24), force: true });
    expect(calls().filter((c) => c.endsWith('USD'))).toEqual(['from=2023-12-25&to=2025-12-28&base=EUR&quotes=USD']);
    expect(calls().some((c) => /tilt|2024-05/.test(c))).toBe(false);
    expect(Object.keys(getState().rateTries.counts)).not.toContain('tilt, again');
  });
});
