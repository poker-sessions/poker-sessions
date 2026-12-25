import { isFinished } from '../model/session';
import { localDay, monthsAgo } from '../model/time';
import { combine } from '../stats/combine';
import { bbPerHour, calendarMonths, cumulative, finished, perHour, totals } from '../stats/stats';
import type { AppState } from '../state';
import { ConversionNotes, MissingRates } from './ConversionNotes';
import { ProfitChart } from './ProfitChart';
import { Tile } from './Tile';
import { coloredMoney, formatRate, profitClass, roundUnits, sessionCount, wholeResult } from './util';

const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' });

/**
 * The 3 months up to today (profit, hourly, line by date), then last and current calendar month. All currencies
 * together, in the default currency, each session at the exchange rate of its own day. Filters never apply here.
 */
export function ThreeMonths({ st }: { st: AppState }) {
  const now = new Date();
  const since = monthsAgo(3, now);
  const to = st.settings.defaultCurrency;
  const recent = finished(st.sessions, { from: localDay(since) });

  if (!st.sessions.some(isFinished)) return null;

  const c = combine(recent, to, st.rates);
  const { list, rateOf } = c;
  // Converted amounts are close, not exact to the cent, so they show whole units.
  const shown = (cents: number) => (c.foreign.length ? roundUnits(cents) : cents);
  const t = totals(list, rateOf);
  const ph = perHour(t);
  const hourly = ph === undefined ? undefined : wholeResult(ph, to);
  const bbh = bbPerHour(t);

  return (
    <section class="card trend">
      <h2>Last 3 months</h2>
      {!recent.length && <p class="hint">No finished sessions since {since.toLocaleDateString()}.</p>}
      {list.length > 0 && (
        <>
          <div class="trend-total">
            <span class={profitClass(shown(t.profit))}>{coloredMoney(shown(t.profit), to)}</span>
            {hourly && <span class={'trend-hourly ' + hourly.cls}>{hourly.text}/hr</span>}
          </div>
          <div class="row-sub">
            {sessionCount(t.sessions)} · {Math.round(t.minutes / 60)} h
            {bbh !== undefined && <> · {formatRate(bbh)} bb/hr</>}
          </div>
          <ProfitChart points={cumulative(list, rateOf)} dates={{ from: since.getTime(), to: now.getTime() }} />
          <div class="two trend-months">
            {calendarMonths(list, { now, rateOf }).map(({ start, totals: m }) => (
              <Tile label={monthName.format(start)} value={coloredMoney(shown(m.profit), to)} cls={profitClass(shown(m.profit))} />
            ))}
          </div>
        </>
      )}
      <ConversionNotes c={c} />
      <MissingRates st={st} c={c} />
    </section>
  );
}
