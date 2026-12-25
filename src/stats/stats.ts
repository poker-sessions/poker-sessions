import { byStart, durationMinutes, isFinished, profit, stakesWithCurrency, type Blinds, type Session } from '../model/session';
import { localDay, onDeviceClock, wallDay } from '../model/time';

/** The blind that bb/hr is measured in: the biggest one, so the third blind when there is one (10 at 5/5/10). */
export const rateBlind = (b: Blinds) => Math.max(b.bb, b.third ?? 0);

export interface Totals {
  sessions: number;
  wins: number;
  minutes: number;
  profit: number; // cents, after expenses
  expenses: number;
  bbWon: number; // big blinds won, over sessions with known blinds
  bbMinutes: number; // minutes of those sessions
}

export interface Filter {
  currency?: string; // all currencies when missing
  from?: string; // day at the table ("2026-12-01"), inclusive
  to?: string; // day, exclusive
}

/** What a session's amounts are multiplied by, to add up different currencies. */
export type RateOf = (s: Session) => number;
const asIs: RateOf = () => 1;

/** Finished, not deleted, in the currency and date range. */
export function finished(sessions: Session[], f: Filter): Session[] {
  return sessions.filter((s) => {
    if (!isFinished(s) || (f.currency && s.currency !== f.currency)) return false;
    const day = wallDay(s.start);
    return (f.from === undefined || day >= f.from) && (f.to === undefined || day < f.to);
  });
}

/** Big blinds are never converted: they are a ratio within one session. */
export function totals(sessions: Session[], rateOf: RateOf = asIs): Totals {
  const t: Totals = { sessions: 0, wins: 0, minutes: 0, profit: 0, expenses: 0, bbWon: 0, bbMinutes: 0 };
  for (const s of sessions) {
    const p = profit(s);
    if (p === undefined) continue;
    const min = durationMinutes(s);
    t.sessions++;
    if (p > 0) t.wins++;
    t.minutes += min;
    t.profit += p * rateOf(s);
    t.expenses += (s.expenses ?? 0) * rateOf(s);
    const bb = s.blinds && rateBlind(s.blinds);
    if (bb) {
      t.bbWon += p / bb;
      t.bbMinutes += min;
    }
  }
  t.profit = Math.round(t.profit);
  t.expenses = Math.round(t.expenses);
  return t;
}

/** Cents per hour, or undefined with no time played. */
export const perHour = (t: Totals) => (t.minutes > 0 ? t.profit / (t.minutes / 60) : undefined);
export const bbPerHour = (t: Totals) => (t.bbMinutes > 0 ? t.bbWon / (t.bbMinutes / 60) : undefined);
/** Big blinds won per 100 hands. Hands are not recorded, so this is bb/hour at an assumed number of hands per hour. */
export function bbPer100(t: Totals, handsPerHour: number): number | undefined {
  const r = bbPerHour(t);
  return r === undefined || !(handsPerHour > 0) ? undefined : (r / handsPerHour) * 100;
}
export const winRate = (t: Totals) => (t.sessions ? t.wins / t.sessions : undefined);

/** Totals for the calendar month `now` is in, and for the one before it. */
export function calendarMonths(
  sessions: Session[],
  { currency, now = new Date(), rateOf }: { currency?: string; now?: Date; rateOf?: RateOf } = {},
): { start: Date; totals: Totals }[] {
  const first = (back: number) => new Date(now.getFullYear(), now.getMonth() - back, 1);
  return [1, 0].map((back) => ({
    start: first(back),
    totals: totals(finished(sessions, { currency, from: localDay(first(back)), to: localDay(first(back - 1)) }), rateOf),
  }));
}

export interface Group {
  key: string;
  totals: Totals;
}

/** The sessions under each key, in the order the keys first appear. */
function partition(sessions: Session[], keyOf: (s: Session) => string): Map<string, Session[]> {
  const map = new Map<string, Session[]>();
  for (const s of sessions) {
    const list = map.get(keyOf(s));
    if (list) list.push(s);
    else map.set(keyOf(s), [s]);
  }
  return map;
}

export function groupBy(sessions: Session[], keyOf: (s: Session) => string, rateOf?: RateOf): Group[] {
  return [...partition(sessions, keyOf)].map(([key, list]) => ({ key, totals: totals(list, rateOf) }));
}

/** Results per stake and game, most played first. The same blinds in two currencies are two stakes, nothing converted. */
export function byStakes(sessions: Session[]): (Group & { currency: string })[] {
  return currenciesUsed(sessions)
    .flatMap((currency) => groupBy(sessions.filter((s) => s.currency === currency), stakesWithCurrency).map((g) => ({ ...g, currency })))
    .sort((a, b) => b.totals.sessions - a.totals.sessions || b.totals.minutes - a.totals.minutes);
}

/**
 * Results per location in the currency played there, nothing converted. A location with sessions in several currencies
 * gets a line for each, named after it ("Casino (USD)"). `count` is the number of locations; no location is not one.
 */
export function byLocation(sessions: Session[]): { groups: (Group & { currency: string })[]; count: number } {
  const places = partition(sessions, (s) => s.location);
  const groups = [...places].flatMap(([name, here]) => {
    const currencies = currenciesUsed(here);
    return currencies.map((currency) => ({
      key: (name || 'Unknown') + (currencies.length > 1 ? ` (${currency})` : ''),
      currency,
      totals: totals(here.filter((s) => s.currency === currency)),
    }));
  });
  return { groups, count: [...places.keys()].filter(Boolean).length };
}

/** Running total after each session, in date order (for the chart). */
export function cumulative(sessions: Session[], rateOf: RateOf = asIs): { t: number; total: number }[] {
  let total = 0;
  return [...sessions].sort(byStart).map((s) => ({ t: onDeviceClock(s.start), total: (total += (profit(s) ?? 0) * rateOf(s)) }));
}

/** Currencies with sessions, most used first. */
export function currenciesUsed(sessions: Session[]): string[] {
  const n = new Map<string, number>();
  for (const s of sessions) if (!s.deleted) n.set(s.currency, (n.get(s.currency) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}
