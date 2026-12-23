import { formatMoney } from '../model/money';
import { stakesLabel, type Session } from '../model/session';
import { bbPer100, bbPerHour, groupBy, perHour, totals, type Totals } from '../stats/stats';
import { profitClass, roundUnits, signedRate } from './util';

/** Results per stake and game, most played first, with money and big-blind rates. */
export function StakesTable({ list, currency, handsPerHour }: { list: Session[]; currency: string; handsPerHour: number }) {
  const groups = groupBy(list, stakesLabel).sort((a, b) => b.totals.sessions - a.totals.sessions || b.totals.minutes - a.totals.minutes);
  const symbol = formatMoney(0, currency).replace(/[\d\s.,]/g, '') || currency;

  const row = (label: string, t: Totals, cls = '') => {
    const ph = perHour(t), bbh = bbPerHour(t), bb100 = bbPer100(t, handsPerHour);
    return (
      <tr key={label} class={cls}>
        <td>
          {label}
          <div class="row-sub">{`${t.sessions}\u00a0sess · ${Math.round(t.minutes / 60)}\u00a0h`}</div>
        </td>
        <td class={profitClass(t.profit)}>{formatMoney(roundUnits(t.profit), currency, { signed: true })}</td>
        <td class={profitClass(ph === undefined ? ph : roundUnits(ph))}>{ph === undefined ? '–' : formatMoney(roundUnits(ph), currency, { signed: true })}</td>
        <td class={profitClass(bbh)}>{bbh === undefined ? '–' : signedRate(bbh)}</td>
        <td class={profitClass(bb100)}>{bb100 === undefined ? '–' : signedRate(bb100)}</td>
      </tr>
    );
  };

  return (
    <section class="card stakes-card">
      <table class="table stakes">
        <thead><tr><th>Stakes</th><th>Profit</th><th>{symbol}/hr</th><th>bb/hr</th><th>bb/100</th></tr></thead>
        <tbody>
          {groups.map((g) => row(g.key, g.totals))}
          {groups.length > 1 && row('All stakes', totals(list), 'total')}
        </tbody>
      </table>
      <p class="hint">bb/100 assumes {handsPerHour} hands per hour. <a href="#/settings">Change it in Settings</a>.</p>
    </section>
  );
}
