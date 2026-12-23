import { formatMoney } from '../model/money';
import { formatDate } from '../model/time';
import { roundUnits } from './util';

export interface ChartPoint {
  t: number; // ms
  total: number; // cents
}

/**
 * Cumulative profit, starting from zero. Plain SVG. Evenly spaced by session, or placed by date when `dates` gives
 * the period to show (the line then runs flat to the end of the period).
 */
export function ProfitChart({ points, currency, dates }: { points: ChartPoint[]; currency: string; dates?: { from: number; to: number } }) {
  if (points.length < (dates ? 1 : 2)) return null;
  const all = dates
    ? [{ t: dates.from, total: 0 }, ...points, { t: dates.to, total: points[points.length - 1].total }]
    : [{ t: 0, total: 0 }, ...points];
  const ys = all.map((p) => p.total);
  const W = 340, H = 170, P = 8;
  const min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1;
  const along = (i: number) => (dates ? (all[i].t - dates.from) / (dates.to - dates.from || 1) : i / (all.length - 1));
  const x = (i: number) => P + along(i) * (W - 2 * P);
  const y = (v: number) => P + (1 - (v - min) / span) * (H - 2 * P);
  const d = ys.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const last = ys[ys.length - 1];
  return (
    <figure class={dates ? 'chart plain' : 'card chart'}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Cumulative profit by ${dates ? 'date' : 'session'}`}>
        <line class="zero" x1={0} x2={W} y1={y(0)} y2={y(0)} />
        <path class={last >= 0 ? 'up' : 'down'} d={d} />
      </svg>
      {dates ? (
        <figcaption>
          <span>{formatDate(new Date(dates.from).toISOString())}</span>
          <span>Today</span>
        </figcaption>
      ) : (
        <figcaption>
          <span>Peak {formatMoney(roundUnits(max), currency)}</span>
          <span>{points.length} sessions</span>
          {min < 0 && <span>Low {formatMoney(roundUnits(min), currency)}</span>}
        </figcaption>
      )}
    </figure>
  );
}
