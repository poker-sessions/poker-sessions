import { useState } from 'preact/hooks';
import { formatMoney } from '../model/money';
import { stakesLabel } from '../model/session';
import { monthKey, monthLabel, monthsAgo, yearKey } from '../model/time';
import {
  bbPerHour, cumulative, currenciesUsed, finished, groupBy, perHour, totals, winRate, type Group,
} from '../stats/stats';
import type { AppState } from '../state';
import { ProfitChart } from './ProfitChart';
import { StakesTable } from './StakesTable';
import { Tile } from './Tile';
import { profitClass, roundUnits, signedRate } from './util';

type Range = 'all' | 'year' | '12m' | '3m' | '30d' | 'custom';
const RANGES: [Range, string][] = [['all', 'All'], ['year', 'This year'], ['12m', '12 mo'], ['3m', '3 mo'], ['30d', '30 d'], ['custom', 'Custom']];

function bounds(r: Range, from: string, to: string): { from?: number; to?: number } {
  const now = new Date();
  switch (r) {
    case 'year': return { from: new Date(now.getFullYear(), 0, 1).getTime() };
    case '12m': return { from: new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()).getTime() };
    case '3m': return { from: monthsAgo(3, now).getTime() };
    case '30d': return { from: Date.now() - 30 * 86400_000 };
    case 'custom': return {
      from: from ? new Date(from + 'T00:00').getTime() : undefined,
      to: to ? new Date(to + 'T00:00').getTime() + 86400_000 : undefined,
    };
    default: return {};
  }
}

export function StatsPage({ st, view }: { st: AppState; view?: string }) {
  const used = currenciesUsed(st.sessions);
  const [currency, setCurrency] = useState(used.includes(st.settings.defaultCurrency) || !used.length ? st.settings.defaultCurrency : used[0]);
  const [range, setRange] = useState<Range>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const byStakes = view === 'stakes'; // lists every currency
  const list = finished(st.sessions, { currency: byStakes ? undefined : currency, ...bounds(range, from, to) });
  const t = totals(list);
  const ph = perHour(t);
  const bbh = bbPerHour(t);
  const wr = winRate(t);
  const money = (c: number, signed = false) => formatMoney(c, currency, { signed });

  return (
    <div class="stack">
      <nav class="seg">
        <a class={byStakes ? '' : 'on'} href="#/stats">Overview</a>
        <a class={byStakes ? 'on' : ''} href="#/stats/stakes">By stakes</a>
      </nav>
      {!byStakes && used.length > 1 && (
        <div class="seg currencies">
          {used.map((c) => <button class={c === currency ? 'on' : ''} onClick={() => setCurrency(c)}>{c}</button>)}
        </div>
      )}
      <div class="seg">
        {RANGES.map(([r, label]) => <button class={r === range ? 'on' : ''} onClick={() => setRange(r)}>{label}</button>)}
      </div>
      {range === 'custom' && (
        <div class="two">
          <input class="input" type="date" value={from} onInput={(e) => setFrom(e.currentTarget.value)} aria-label="From" />
          <input class="input" type="date" value={to} onInput={(e) => setTo(e.currentTarget.value)} aria-label="To" />
        </div>
      )}

      {!list.length ? (
        <p class="empty">No finished {byStakes ? '' : currency} sessions in this range.</p>
      ) : byStakes ? (
        <StakesTable list={list} handsPerHour={st.settings.handsPerHour} />
      ) : (
        <>
          <div class="tiles">
            <Tile label="Profit" value={money(t.profit, true)} cls={profitClass(t.profit)} />
            <Tile label="Per hour" value={ph === undefined ? '–' : money(roundUnits(ph), true)} cls={profitClass(ph)} />
            <Tile label="bb / hour" value={bbh === undefined ? '–' : signedRate(bbh)} cls={profitClass(bbh)} />
            <Tile label="Hours" value={(t.minutes / 60).toFixed(t.minutes < 600 ? 1 : 0)} />
            <Tile label="Sessions" value={String(t.sessions)} />
            <Tile label="Winning" value={wr === undefined ? '–' : `${Math.round(wr * 100)}%`} />
            {t.expenses > 0 && <Tile label="After expenses" value={money(t.profit - t.expenses, true)} cls={profitClass(t.profit - t.expenses)} />}
            {t.expenses > 0 && <Tile label="Expenses" value={money(t.expenses)} />}
          </div>

          <ProfitChart points={cumulative(list)} currency={currency} />

          <Breakdown title="By stakes" currency={currency} groups={groupBy(list, stakesLabel).sort((a, b) => b.totals.sessions - a.totals.sessions)} open />
          <Breakdown title="By location" currency={currency} groups={groupBy(list, (s) => s.location || 'Unknown').sort((a, b) => b.totals.sessions - a.totals.sessions)} />
          <Breakdown title="By game" currency={currency} groups={groupBy(list, (s) => s.game).sort((a, b) => b.totals.sessions - a.totals.sessions)} />
          <Breakdown title="By year" currency={currency} groups={groupBy(list, (s) => yearKey(s.start)).sort((a, b) => b.key.localeCompare(a.key))} />
          <Breakdown title="By month" currency={currency} label={monthLabel} groups={groupBy(list, (s) => monthKey(s.start)).sort((a, b) => b.key.localeCompare(a.key))} />
        </>
      )}
    </div>
  );
}

function Breakdown(props: { title: string; currency: string; groups: Group[]; open?: boolean; label?: (k: string) => string }) {
  return (
    <details class="card" open={props.open}>
      <summary>{props.title}</summary>
      <table class="table">
        <thead><tr><th /><th>#</th><th>Hours</th><th>Profit</th><th>/ hour</th></tr></thead>
        <tbody>
          {props.groups.map(({ key, totals: t }) => {
            const ph = perHour(t);
            return (
              <tr>
                <td>{props.label ? props.label(key) : key}</td>
                <td>{t.sessions}</td>
                <td>{Math.round(t.minutes / 60)}</td>
                <td class={profitClass(t.profit)}>{formatMoney(roundUnits(t.profit), props.currency, { signed: true })}</td>
                <td class={profitClass(ph)}>{ph === undefined ? '–' : formatMoney(roundUnits(ph), props.currency, { signed: true })}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}
