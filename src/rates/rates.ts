// Daily exchange rates from Frankfurter (https://frankfurter.dev: free, no key, central bank reference rates), used
// only to add up sessions in different currencies. Pure functions plus one fetch; refresh.ts runs it on app open.
// A request holds a currency code and a date range that starts on 1 January, never sessions or amounts.
import type { Session } from '../model/session';
import { wallDay } from '../model/time';

const API = 'https://api.frankfurter.dev/v2/rates';
/** Rates are stored against this currency; every other pair is worked out through it. */
export const PIVOT = 'EUR';
/** A day without its own rate (today, before it is published) uses the nearest earlier one, at most this many days back. */
const LOOK_BACK = 7;

/** Currency → day ("2026-12-18") → units of it for 1 EUR. Kept on the device; a cached day is never fetched again. */
export type RateCache = Record<string, Record<string, number>>;

export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86400_000).toISOString().slice(0, 10);

/** The day a session started, at the table's wall clock. */
export const sessionDay = (s: Pick<Session, 'start'>) => wallDay(s.start);

function perPivot(cache: RateCache, currency: string, day: string): number | undefined {
  if (currency === PIVOT) return 1;
  const days = cache[currency];
  for (let i = 0; days && i <= LOOK_BACK; i++) {
    const rate = days[addDays(day, -i)];
    if (rate) return rate;
  }
  return undefined;
}

/** What 1 unit of `from` was worth in `to` that day, or undefined when the rate is not known (yet). */
export function rateOn(cache: RateCache, from: string, to: string, day: string): number | undefined {
  if (from === to) return 1;
  const a = perPivot(cache, from, day), b = perPivot(cache, to, day);
  return a && b ? b / a : undefined;
}

export interface DayRange {
  from: string;
  to: string;
}

/** What to fetch so that everything from `start` to `today` is cached: the days before and after the cached ones. */
export function missingRanges(days: Record<string, number> | undefined, start: string, today: string): DayRange[] {
  const have = Object.keys(days ?? {}).sort();
  const first = addDays(start, -LOOK_BACK);
  if (!have.length) return [{ from: first, to: today }];
  const last = have[have.length - 1];
  return [
    ...(have[0] > start ? [{ from: first, to: addDays(have[0], -1) }] : []),
    ...(last < today ? [{ from: addDays(last, 1), to: today }] : []),
  ];
}

/** The service answered, but not with rates. The message is shown to the user. */
export class RateError extends Error {}

/** Throws when offline or blocked, and a RateError when the currency is unknown or the service has a problem. */
export async function fetchRates(currency: string, range: DayRange): Promise<Record<string, number>> {
  const query = new URLSearchParams({ ...range, base: PIVOT, quotes: currency });
  const r = await fetch(`${API}?${query}`, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new RateError(`the exchange rate service has no answer for ${currency} (error ${r.status})`);
  const rows: unknown = await r.json();
  if (!Array.isArray(rows)) throw new RateError(`the exchange rate service sent something other than rates for ${currency}`);
  // Only a rate for a day goes into the cache: the days kept decide what is asked for the next time.
  const isRate = (x: Partial<{ date: unknown; quote: unknown; rate: unknown }> | null): x is { date: string; quote: string; rate: number } =>
    !!x && x.quote === currency && typeof x.rate === 'number' && x.rate > 0 && typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date);
  return Object.fromEntries(rows.filter(isRate).map((x) => [x.date, x.rate]));
}
