import { formatMoney } from '../model/money';
import { profit } from '../model/session';
import { MAX_TRIES, refreshRates } from '../rates/refresh';
import type { Combined } from '../stats/combine';
import { currenciesUsed, totals } from '../stats/stats';
import type { AppState } from '../state';
import { roundUnits, sessionCount } from './util';

/** Says which sessions are missing from the total. Goes above the numbers in Stats, so they never look complete. */
export function MissingRates({ st, c }: { st: AppState; c: Combined }) {
  if (!c.left.length) return null;
  const failed = [...new Set([...currenciesUsed(c.left), c.currency].map((cur) => st.rateErrors[cur]).filter(Boolean))];
  return (
    <p class="hint warn">
      Not counted: {currenciesUsed(c.left).map((cur) => sessionCount(c.left.filter((s) => s.currency === cur).length, cur)).join(', ')}. The
      exchange rates are missing. {failed.map((why) => `The last try failed: ${why}. `)}The app fetches them when you open it, up to {MAX_TRIES} tries a day
      ({Math.max(0, ...Object.values(st.rateTries.counts))} today). <button type="button" class="link inline" onClick={() => void refreshRates({ force: true })}>Fetch now</button>
    </p>
  );
}

/** Says what was converted. */
export function ConversionNotes({ c }: { c: Combined }) {
  const { currency, list, foreign, rateOf } = c;
  return (
    <>
      {foreign.map((cur) => {
        const mine = list.filter((s) => s.currency === cur);
        const raw = mine.reduce((a, s) => a + profit(s)!, 0);
        return (
          <p key={cur} class="hint">
            Includes <span class="nb">{formatMoney(raw, cur)}</span> from {sessionCount(mine.length, cur)}, counted
            as <span class="nb">{formatMoney(roundUnits(totals(mine, rateOf).profit), currency)}</span> at each day's exchange rate.
          </p>
        );
      })}
    </>
  );
}
