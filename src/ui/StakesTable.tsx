import { formatMoney } from '../model/money';
import { stakesLabel, type Session } from '../model/session';
import { bbPer100, bbPerHour, currenciesUsed, groupBy, perHour, totals, type Totals } from '../stats/stats';
import { profitClass, roundUnits, signedRate } from './util';

/** "€", "£", "CHF " */
function currencySign(currency: string): string {
  const sign = formatMoney(0, currency).replace(/[\d.,\s]/g, '') || currency;
  return /[A-Za-z]$/.test(sign) ? sign + ' ' : sign;
}

/** "€2/2 NLHE", or "NLHE, stakes unknown (€)" */
const label = (s: Session) =>
  s.blinds ? currencySign(s.currency) + stakesLabel(s) : `${stakesLabel(s)} (${currencySign(s.currency).trim()})`;

/**
 * Results per stake and game, most played first. The same blinds in two currencies are two stakes, each in its own
 * currency, so nothing here is converted; the totals at the end are per currency too.
 */
export function StakesTable({ list, handsPerHour }: { list: Session[]; handsPerHour: number }) {
  const currencies = currenciesUsed(list);
  const groups = currencies
    .flatMap((currency) => groupBy(list.filter((s) => s.currency === currency), label).map((g) => ({ ...g, currency })))
    .sort((a, b) => b.totals.sessions - a.totals.sessions || b.totals.minutes - a.totals.minutes);

  const row = (name: string, currency: string, t: Totals, cls = '') => {
    const ph = perHour(t), bbh = bbPerHour(t), bb100 = bbPer100(t, handsPerHour);
    return (
      <tr key={currency + name} class={cls}>
        <td>
          {name}
          <div class="row-sub">{`${t.sessions} sess · ${Math.round(t.minutes / 60)} h`}</div>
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
