import { formatMoney } from '../model/money';
import type { Session } from '../model/session';
import { monthKey, monthLabel, yearKey } from '../model/time';
import { combineForDisplay } from '../stats/combine';
import { applyFilter } from '../stats/filter';
import { bbPerHour, byLocation, byStakes, cumulative, groupBy, perHour, totals, winRate, type Group } from '../stats/stats';
import type { AppState } from '../state';
import { ConversionNotes, MissingRates } from './ConversionNotes';
import { DatedChart } from './DatedChart';
import { FilterBar } from './FilterBar';
import { GraphView } from './GraphView';
import { StakesTable } from './StakesTable';
import { Tile } from './Tile';
import { coloredMoney, coloredRate, profitClass, roundUnits, wholeResult } from './util';

const VIEWS = [['', 'Overview'], ['graph', 'Graph'], ['stakes', 'By stakes']];

export function StatsPage({ st, view }: { st: AppState; view?: string }) {
  const matching = applyFilter(st.sessions, st.filter);
  const c = combineForDisplay(matching, st.settings.defaultCurrency, st.rates);
  const { list, currency, rateOf } = c;
  const places = byLocation(matching); // needs no exchange rates, so it has every session
  const t = totals(list, rateOf);
  const ph = perHour(t);
  const bbh = bbPerHour(t);
  const wr = winRate(t);
  // Converted amounts are close, not exact to the cent, so they show whole units.
  const shown = (cents: number) => (c.foreign.length ? roundUnits(cents) : cents);
  /** A tile for a result, colored by the amount as it is shown. */
  const result = (label: string, cents: number | undefined) => (
    <Tile label={label} value={cents === undefined ? '–' : coloredMoney(shown(cents), currency)} cls={profitClass(cents === undefined ? cents : shown(cents))} />
  );
  const by = (keyOf: (s: Session) => string) => groupBy(list, keyOf, rateOf);
  const mostPlayed = (a: Group, b: Group) => b.totals.sessions - a.totals.sessions;
  const newest = (a: Group, b: Group) => b.key.localeCompare(a.key);
  const years = (open?: boolean) => <Breakdown title="By year" currency={currency} groups={by((s) => yearKey(s.start)).sort(newest)} open={open} />;

  return (
    <div class="stack">
      <nav class="seg">
        {VIEWS.map(([v, label]) => <a class={v === (view ?? '') ? 'on' : ''} href={v ? `#/stats/${v}` : '#/stats'}>{label}</a>)}
      </nav>
      <FilterBar st={st} matching={matching.length} ranges />

      {!matching.length ? (
        <p class="empty">No finished sessions match.</p>
      ) : view === 'stakes' ? (
        <StakesTable list={matching} handsPerHour={st.settings.handsPerHour} />
      ) : !list.length ? (
        <MissingRates st={st} c={c} />
      ) : view === 'graph' ? (
        <>
          <MissingRates st={st} c={c} />
          <GraphView c={c} />
          <ConversionNotes c={c} />
          {years(true)}
        </>
      ) : (
        <>
          <MissingRates st={st} c={c} />
          <div class="tiles">
            {result('Profit', t.profit)}
            {result('Per hour', ph === undefined ? ph : roundUnits(ph))}
            <Tile label="bb / hour" value={bbh === undefined ? '–' : coloredRate(bbh)} cls={profitClass(bbh)} />
            <Tile label="Hours" value={(t.minutes / 60).toFixed(t.minutes < 600 ? 1 : 0)} />
            <Tile label="Sessions" value={String(t.sessions)} />
            <Tile label="Winning" value={wr === undefined ? '–' : `${Math.round(wr * 100)}%`} />
            {t.expenses > 0 && result('Before expenses', t.profit + t.expenses)}
            {t.expenses > 0 && <Tile label="Expenses" value={formatMoney(shown(t.expenses), currency)} />}
          </div>

          <ConversionNotes c={c} />
          <DatedChart points={cumulative(list, rateOf)} currency={currency} />

          <Breakdown title="By stakes" currency={currency} groups={byStakes(matching)} open />
          <Breakdown title={`By location (${places.count})`} currency={currency} groups={places.groups.sort(mostPlayed)} />
          <Breakdown title="By game" currency={currency} groups={by((s) => s.game).sort(mostPlayed)} />
          {years()}
          <Breakdown title="By month" currency={currency} label={monthLabel} groups={by((s) => monthKey(s.start)).sort(newest)} />
        </>
      )}
    </div>
  );
}

/** Amounts are in `currency`, except for groups that bring their own. */
function Breakdown(props: { title: string; currency: string; groups: (Group & { currency?: string })[]; open?: boolean; label?: (k: string) => string }) {
  return (
    <details class="card" open={props.open}>
      <summary>{props.title}</summary>
      <table class="table">
        <thead><tr><th /><th>#</th><th>Hours</th><th>Profit</th><th>/ hour</th></tr></thead>
        <tbody>
          {props.groups.map(({ key, totals: t, currency = props.currency }) => {
            const ph = perHour(t);
            const total = wholeResult(t.profit, currency);
            const hourly = ph === undefined ? undefined : wholeResult(ph, currency);
            return (
              <tr>
                <td>{props.label ? props.label(key) : key}</td>
                <td>{t.sessions}</td>
                <td>{Math.round(t.minutes / 60)}</td>
                <td class={total.cls}>{total.text}</td>
                <td class={hourly?.cls}>{hourly?.text ?? '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}
