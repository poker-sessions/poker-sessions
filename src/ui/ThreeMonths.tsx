import { useState } from 'preact/hooks';
import { formatMoney } from '../model/money';
import { monthsAgo } from '../model/time';
import { bbPerHour, calendarMonths, cumulative, currenciesUsed, finished, perHour, totals } from '../stats/stats';
import type { AppState } from '../state';
import { ProfitChart } from './ProfitChart';
import { Tile } from './Tile';
import { profitClass, roundUnits, signedRate } from './util';

const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' });

/** The 3 months up to today (profit, hourly, line by date), then last and current calendar month. */
export function ThreeMonths({ st }: { st: AppState }) {
  const [picked, setPicked] = useState('');
  const now = new Date();
  const from = monthsAgo(3, now).getTime();
  const recent = st.sessions.filter((s) => s.cashOut !== undefined && Date.parse(s.start) >= from);
  const used = currenciesUsed(recent);
  const currency = [picked, st.settings.defaultCurrency].find((c) => used.includes(c)) ?? used[0];
  if (!st.sessions.some((s) => !s.deleted && s.cashOut !== undefined)) return null;

  const list = currency ? finished(st.sessions, { currency, from }) : [];
  const t = totals(list);
  const ph = perHour(t);
  const bbh = bbPerHour(t);

  return (
    <section class="card trend">
      <div class="trend-head">
        <h2>Last 3 months</h2>
        {used.length > 1 && (
          <div class="seg">
            {used.map((c) => <button class={c === currency ? 'on' : ''} onClick={() => setPicked(c)}>{c}</button>)}
          </div>
        )}
      </div>
      {!list.length ? (
        <p class="hint">No finished sessions since {monthsAgo(3, now).toLocaleDateString()}.</p>
      ) : (
        <>
          <div class="trend-total">
            <span class={profitClass(t.profit)}>{formatMoney(t.profit, currency, { signed: true })}</span>
            {ph !== undefined && (
              <span class={'trend-hourly ' + profitClass(roundUnits(ph))}>{formatMoney(roundUnits(ph), currency, { signed: true })}/hr</span>
            )}
          </div>
          <div class="row-sub">
            {t.sessions} session{t.sessions === 1 ? '' : 's'} · {Math.round(t.minutes / 60)} h
            {bbh !== undefined && <> · {signedRate(bbh)} bb/hr</>}
          </div>
          <ProfitChart points={cumulative(list)} currency={currency} dates={{ from, to: now.getTime() }} />
          <div class="two trend-months">
            {calendarMonths(st.sessions, currency, now).map(({ start, totals: m }) => (
              <Tile label={monthName.format(start)} value={formatMoney(m.profit, currency, { signed: true })} cls={profitClass(m.profit)} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
