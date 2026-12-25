import { isCurrencyCode } from '../model/settings';
import { monthsAgo, toLocalIso } from '../model/time';
import { getState, saveRates, saveRateTries, setRateError } from '../state';
import { fetchRates, missingRanges, PIVOT, RateError, sessionDay } from './rates';

/** Tries per currency per day, saved on the device, so reopening the app does not ask over and over. */
export const MAX_TRIES = 5;

/** How often each currency was asked for on `day`. A new day starts again at 0. */
export interface RateTries {
  day: string;
  counts: Record<string, number>;
}

const dayOf = (now: Date) => toLocalIso(now).slice(0, 10);

/** The most any currency was asked for today. Tries saved on an earlier day do not count. */
export const triesToday = (t: RateTries, now = new Date()) => (t.day === dayOf(now) ? Math.max(0, ...Object.values(t.counts)) : 0);

let running: Promise<void> | null = null;

/**
 * Fetches the exchange rates that are not cached yet, from the start of the first session's year to today, for the
 * currencies in Settings and in use. Runs when the app is opened, after an import, or when the user asks (`force`, no
 * limit).
 * No timers, nothing in the background.
 */
export function refreshRates(o: { now?: Date; force?: boolean } = {}): Promise<void> {
  return (running ??= run(o.now ?? new Date(), !!o.force).finally(() => (running = null)));
}

/** An import can bring older sessions or new currencies. A run that already started may not have seen them, so it goes first. */
export async function refreshRatesAfterImport(): Promise<void> {
  await running;
  await refreshRates();
}

/** What to tell the user. A browser does not say whether a request was blocked or the connection failed. */
function reason(e: unknown): string {
  if (e instanceof RateError) return e.message;
  if ((e as Error)?.name === 'TimeoutError') return 'the exchange rate service did not answer in time';
  return 'the exchange rate service could not be reached. Check the connection, and whether a browser add-on (an ad or script blocker) blocks api.frankfurter.dev';
}

async function run(now: Date, force: boolean) {
  if (navigator.onLine === false) return; // no request, so not a try
  const today = dayOf(now);
  const { settings, sessions } = getState();
  const live = sessions.filter((s) => !s.deleted);
  const first = live.map(sessionDay).reduce((a, b) => (b < a ? b : a), dayOf(monthsAgo(3, now)));
  // Asked from 1 January: the request then tells the rate source the year of the first session, not the day.
  const start = `${first.slice(0, 4)}-01-01`;

  for (const currency of new Set([...settings.currencies, settings.defaultCurrency, ...live.map((s) => s.currency)])) {
    // Only real codes go out. Anything else is text from an imported file, and none of the rate source's business.
    if (!isCurrencyCode(currency)) continue;
    const ranges = currency === PIVOT ? [] : missingRanges(getState().rates[currency], start, today);
    const saved = getState().rateTries;
    const counts = saved.day === today ? saved.counts : {};
    const tries = counts[currency] ?? 0;
    if (!ranges.length || (tries >= MAX_TRIES && !force)) continue;
    await saveRateTries({ day: today, counts: { ...counts, [currency]: tries + 1 } });
    try {
      for (const range of ranges) await saveRates(currency, await fetchRates(currency, range));
      setRateError(currency);
    } catch (e) {
      console.info(String(e)); // offline, blocked, or a currency the source does not know
      setRateError(currency, reason(e));
    }
  }
}

/** On iOS, tapping the icon often brings the app back instead of loading it again, so that counts as opening it too. */
export function fetchRatesOnOpen() {
  void refreshRates();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshRates();
  });
}
