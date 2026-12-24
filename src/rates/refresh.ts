import { isCurrencyCode } from '../model/settings';
import { monthsAgo, toLocalIso } from '../model/time';
import { getState, saveRates, saveRateTries } from '../state';
import { fetchRates, missingRanges, PIVOT, sessionDay } from './rates';

/** Tries per currency per day, saved on the device, so reopening the app does not ask over and over. */
export const MAX_TRIES = 5;

/** How often each currency was asked for on `day`. A new day starts again at 0. */
export interface RateTries {
  day: string;
  counts: Record<string, number>;
}

let running: Promise<void> | null = null;

/**
 * Fetches the exchange rates that are not cached yet, from the start of the first session's year to today, for the
 * currencies in Settings and in use. Runs when the app is opened, or when the user asks (`force`, no limit).
 * No timers, nothing in the background.
 */
export function refreshRates(o: { now?: Date; force?: boolean } = {}): Promise<void> {
  return (running ??= run(o.now ?? new Date(), !!o.force).finally(() => (running = null)));
}

async function run(now: Date, force: boolean) {
  if (navigator.onLine === false) return; // no request, so not a try
  const today = toLocalIso(now).slice(0, 10);
  const { settings, sessions } = getState();
  const live = sessions.filter((s) => !s.deleted);
  const first = live.map(sessionDay).reduce((a, b) => (b < a ? b : a), toLocalIso(monthsAgo(3, now)).slice(0, 10));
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
    } catch (e) {
      console.info(String(e)); // offline, or a currency the source does not know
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
