import { formatMoney } from '../model/money';
import { monthsAgo } from '../model/time';
import { combine } from '../stats/combine';
import { bbPerHour, calendarMonths, cumulative, finished, perHour, totals } from '../stats/stats';
import type { AppState } from '../state';
import { ConversionNotes, MissingRates } from './ConversionNotes';
import { ProfitChart } from './ProfitChart';
import { Tile } from './Tile';
import { profitClass, roundUnits, sessionCount, signedRate } from './util';

const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' });

/**
 * The 3 months up to today (profit, hourly, line by date), then last and current calendar month. All currencies
 * together, in the default currency, each session at the exchange rate of its own day. Filters never apply here.
 */
export function ThreeMonths({ st }: { st: AppState }) {
  const now = new Date();
  const from = monthsAgo(3, now).getTime();
  const to = st.settings.defaultCurrency;
  const recent = finished(st.sessions, { from });

  if (!st.sessions.some((s) => !s.deleted && s.cashOut !== undefined)) return null;

  const c = combine(recent, to, st.rates);
  const { list, rateOf } = c;
  // Converted amounts are close, not exact to the cent, so they show whole units.
  const money = (cents: number) => formatMoney(c.foreign.length ? roundUnits(cents) : cents, to, { signed: true });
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
            {sessionCount(t.sessions)} · {Math.round(t.minutes / 60)} h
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
      <ConversionNotes c={c} />
      <MissingRates st={st} c={c} />
    </section>
  );
}
