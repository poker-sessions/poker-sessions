import { formatDate, toLocalIso } from '../model/time';

export interface ChartPoint {
  t: number; // ms
  total: number; // cents
}

/** Cumulative profit by date over a fixed period, starting from zero and running flat to the end. A small line without scales. */
export function ProfitChart({ points, dates }: { points: ChartPoint[]; dates: { from: number; to: number } }) {
  if (!points.length) return null;
  const all = [{ t: dates.from, total: 0 }, ...points, { t: dates.to, total: points[points.length - 1].total }];
  const ys = all.map((p) => p.total);
  const W = 340, H = 170, P = 8;
  const min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1;
  const x = (t: number) => P + ((t - dates.from) / (dates.to - dates.from || 1)) * (W - 2 * P);
  const y = (v: number) => P + (1 - (v - min) / span) * (H - 2 * P);
  const d = all.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.total).toFixed(1)}`).join('');
  return (
    <figure class="chart plain">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Cumulative profit by date">
        <line class="zero" x1={0} x2={W} y1={y(0)} y2={y(0)} />
        <path class={ys[ys.length - 1] >= 0 ? 'up' : 'down'} d={d} />
      </svg>
      <figcaption>
        <span>{formatDate(toLocalIso(new Date(dates.from)))}</span>
        <span>Today</span>
      </figcaption>
    </figure>
  );
}
