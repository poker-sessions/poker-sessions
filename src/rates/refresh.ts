import { monthsAgo, toLocalIso } from '../model/time';
import { getState, saveRates } from '../state';
import { fetchRates, missingRange, PIVOT } from './rates';

let doneFor = ''; // the day the rates were last brought up to date, while the app stays loaded

/**
 * Fetches the last 3 months of exchange rates that are not cached yet, for the currencies in Settings and in use.
 * Runs when the app is opened, and at most once a day while it stays open. No timers, nothing in the background.
 */
export async function refreshRates(now = new Date()): Promise<void> {
  const today = toLocalIso(now).slice(0, 10);
  if (doneFor === today) return;
  doneFor = today;
  const start = toLocalIso(monthsAgo(3, now)).slice(0, 10);
  const { settings, sessions } = getState();
  const recent = sessions.filter((s) => !s.deleted && s.start.slice(0, 10) >= start).map((s) => s.currency);
  for (const currency of new Set([...settings.currencies, settings.defaultCurrency, ...recent])) {
    const range = currency === PIVOT ? null : missingRange(getState().rates[currency], start, today);
    if (!range) continue;
    try {
      await saveRates(currency, await fetchRates(currency, range));
    } catch (e) {
      doneFor = ''; // offline, or a currency the source does not know: try again the next time the app is opened
      console.info(String(e));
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
