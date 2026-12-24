import { formatMoney } from '../model/money';
import { stakesLabel, stakesWithCurrency, type Session } from '../model/session';
import { monthKey, monthLabel, yearKey } from '../model/time';
import { combineForDisplay } from '../stats/combine';
import { applyFilter } from '../stats/filter';
import { bbPerHour, byLocation, cumulative, currenciesUsed, groupBy, perHour, totals, winRate, type Group } from '../stats/stats';
import type { AppState } from '../state';
import { ConversionNotes, MissingRates } from './ConversionNotes';
import { DatedChart } from './DatedChart';
import { FilterBar } from './FilterBar';
import { GraphView } from './GraphView';
import { StakesTable } from './StakesTable';
import { Tile } from './Tile';
import { coloredMoney, coloredRate, profitClass, roundUnits } from './util';

const VIEWS = [['', 'Overview'], ['graph', 'Graph'], ['stakes', 'By stakes']];

export function StatsPage({ st, view }: { st: AppState; view?: string }) {
  const matching = applyFilter(st.sessions, st.filter);
  const c = combineForDisplay(matching, st.settings.defaultCurrency, st.rates);
  const { list, currency, rateOf } = c;
  // From every session, not only the ones shown: the labels stay the same when a filter is on or rates are missing.
  const severalCurrencies = currenciesUsed(st.sessions).length > 1;
  const places = byLocation(matching); // needs no exchange rates, so it has every session
  const t = totals(list, rateOf);
  const ph = perHour(t);
  const bbh = bbPerHour(t);
  const wr = winRate(t);
  // Converted amounts are close, not exact to the cent, so they show whole units.
  const shown = (cents: number) => (c.foreign.length ? roundUnits(cents) : cents);
  const result = (cents: number) => coloredMoney(shown(cents), currency);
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
            <Tile label="Profit" value={result(t.profit)} cls={profitClass(t.profit)} />
            <Tile label="Per hour" value={ph === undefined ? '–' : result(roundUnits(ph))} cls={profitClass(ph)} />
            <Tile label="bb / hour" value={bbh === undefined ? '–' : coloredRate(bbh)} cls={profitClass(bbh)} />
            <Tile label="Hours" value={(t.minutes / 60).toFixed(t.minutes < 600 ? 1 : 0)} />
            <Tile label="Sessions" value={String(t.sessions)} />
            <Tile label="Winning" value={wr === undefined ? '–' : `${Math.round(wr * 100)}%`} />
            {t.expenses > 0 && <Tile label="After expenses" value={result(t.profit - t.expenses)} cls={profitClass(t.profit - t.expenses)} />}
            {t.expenses > 0 && <Tile label="Expenses" value={formatMoney(shown(t.expenses), currency)} />}
          </div>

          <ConversionNotes c={c} />
          <DatedChart points={cumulative(list, rateOf)} currency={currency} />

          <Breakdown title="By stakes" currency={currency} groups={by(severalCurrencies ? stakesWithCurrency : stakesLabel).sort(mostPlayed)} open />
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
            return (
              <tr>
                <td>{props.label ? props.label(key) : key}</td>
                <td>{t.sessions}</td>
                <td>{Math.round(t.minutes / 60)}</td>
                <td class={profitClass(t.profit)}>{coloredMoney(roundUnits(t.profit), currency)}</td>
                <td class={profitClass(ph)}>{ph === undefined ? '–' : coloredMoney(roundUnits(ph), currency)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}
