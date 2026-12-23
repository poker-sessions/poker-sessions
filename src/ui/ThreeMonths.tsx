import { formatMoney } from '../model/money';
import { profit, type Session } from '../model/session';
import { monthsAgo } from '../model/time';
import { rateOn, sessionDay } from '../rates/rates';
import { bbPerHour, calendarMonths, cumulative, currenciesUsed, finished, perHour, totals } from '../stats/stats';
import type { AppState } from '../state';
import { ProfitChart } from './ProfitChart';
import { Tile } from './Tile';
import { profitClass, roundUnits, signedRate } from './util';

const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' });
const count = (n: number, currency = '') => `${n} ${currency && currency + ' '}session${n === 1 ? '' : 's'}`;

/**
 * The 3 months up to today (profit, hourly, line by date), then last and current calendar month. All currencies
 * together, in the default currency, each session at the exchange rate of its own day.
 */
export function ThreeMonths({ st }: { st: AppState }) {
  const now = new Date();
  const from = monthsAgo(3, now).getTime();
  const to = st.settings.defaultCurrency;
  const recent = finished(st.sessions, { from });

  if (!st.sessions.some((s) => !s.deleted && s.cashOut !== undefined)) return null;

  const rate = (s: Session) => rateOn(st.rates, s.currency, to, sessionDay(s));
  const rateOf = (s: Session) => rate(s) ?? 0; // only used on sessions that have one
  const list = recent.filter((s) => rate(s) !== undefined);
  const left = recent.filter((s) => rate(s) === undefined);
  const foreign = currenciesUsed(list).filter((c) => c !== to);
  // Converted amounts are close, not exact to the cent, so they show whole units.
  const money = (cents: number) => formatMoney(foreign.length ? roundUnits(cents) : cents, to, { signed: true });
  const t = totals(list, rateOf);
  const ph = perHour(t);
  const bbh = bbPerHour(t);

  return (
    <section class="card trend">
      <h2>Last 3 months</h2>
      {!recent.length && <p class="hint">No finished sessions since {monthsAgo(3, now).toLocaleDateString()}.</p>}
      {list.length > 0 && (
        <>
          <div class="trend-total">
            <span class={profitClass(t.profit)}>{money(t.profit)}</span>
            {ph !== undefined && (
              <span class={'trend-hourly ' + profitClass(roundUnits(ph))}>{formatMoney(roundUnits(ph), to, { signed: true })}/hr</span>
            )}
          </div>
          <div class="row-sub">
            {count(t.sessions)} · {Math.round(t.minutes / 60)} h
            {bbh !== undefined && <> · {signedRate(bbh)} bb/hr</>}
          </div>
          <ProfitChart points={cumulative(list, rateOf)} currency={to} dates={{ from, to: now.getTime() }} />
          <div class="two trend-months">
            {calendarMonths(list, { now, rateOf }).map(({ start, totals: m }) => (
              <Tile label={monthName.format(start)} value={money(m.profit)} cls={profitClass(m.profit)} />
            ))}
          </div>
        </>
      )}
      {foreign.map((c) => {
        const mine = list.filter((s) => s.currency === c);
        return (
          <p key={c} class="hint">
            Includes {formatMoney(mine.reduce((a, s) => a + profit(s)!, 0), c, { signed: true })} from {count(mine.length, c)},
            counted as {money(totals(mine, rateOf).profit)} at each day's exchange rate.
          </p>
        );
      })}
      {currenciesUsed(left).map((c) => (
        <p key={c} class="hint warn">
          Not counted: {count(left.filter((s) => s.currency === c).length, c)}. No {c} to {to} exchange rates yet; they are fetched when you open the app online.
        </p>
      ))}
    </section>
  );
}
