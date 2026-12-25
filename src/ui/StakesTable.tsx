import type { Session } from '../model/session';
import { bbPer100, bbPerHour, byStakes, currenciesUsed, perHour, totals, type Totals } from '../stats/stats';
import { coloredRate, profitClass, wholeResult } from './util';

/**
 * Results per stake and game, most played first. The same blinds in two currencies are two stakes, each in its own
 * currency, so nothing here is converted; the totals at the end are per currency too.
 */
export function StakesTable({ list, handsPerHour }: { list: Session[]; handsPerHour: number }) {
  const currencies = currenciesUsed(list);
  const groups = byStakes(list);

  const row = (name: string, currency: string, t: Totals, cls = '') => {
    const ph = perHour(t), bbh = bbPerHour(t), bb100 = bbPer100(t, handsPerHour);
    const total = wholeResult(t.profit, currency);
    const hourly = ph === undefined ? undefined : wholeResult(ph, currency);
    return (
      <tr key={currency + name} class={cls}>
        <td>
          {name}
          <div class="row-sub">{`${t.sessions} sess · ${Math.round(t.minutes / 60)} h`}</div>
        </td>
        <td class={total.cls}>{total.text}</td>
        <td class={hourly?.cls}>{hourly?.text ?? '–'}</td>
        <td class={profitClass(bbh)}>{bbh === undefined ? '–' : coloredRate(bbh)}</td>
        <td class={profitClass(bb100)}>{bb100 === undefined ? '–' : coloredRate(bb100)}</td>
      </tr>
    );
  };

  return (
    <section class="card stakes-card">
      <table class="table stakes">
        <thead><tr><th>Stakes</th><th>Profit</th><th>per hr</th><th>bb/hr</th><th>bb/100</th></tr></thead>
        <tbody>
          {groups.map((g) => row(g.key, g.currency, g.totals))}
          {groups.length > 1 && currencies.map((c) => row(`All ${c}`, c, totals(list.filter((s) => s.currency === c)), 'total'))}
        </tbody>
      </table>
      <p class="hint">bb/100 assumes {handsPerHour} hands per hour. <a href="#/settings">Change it in Settings</a>.</p>
    </section>
  );
}
