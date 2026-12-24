import { useRef } from 'preact/hooks';
import { formatMoney } from '../model/money';
import { dateTicks } from '../stats/graph';
import { Axes, dateLabelsThatFit, scales, useWidth } from './Axes';
import type { ChartPoint } from './ProfitChart';
import { roundUnits } from './util';

const H = 210;
const month = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });

/** Cumulative profit by date for the Stats overview, with money and date scales. The Graph tab is the one to read sessions off. */
export function DatedChart({ points, currency }: { points: ChartPoint[]; currency: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const width = useWidth(svg);
  if (points.length < 2) return null;
  const totals = points.map((p) => p.total);
  const peak = Math.max(0, ...totals), low = Math.min(0, ...totals);
  const x0 = points[0].t, x1 = Math.max(points[points.length - 1].t, x0 + 1);
  const s = scales({ width, height: H, x0, x1, low, peak });
  const line = [{ t: x0, total: 0 }, ...points].map((p, i) => `${i ? 'L' : 'M'}${s.x(p.t).toFixed(1)},${s.y(p.total).toFixed(1)}`).join('');
  const from = month.format(x0), to = month.format(x1);
  return (
    <figure class="card chart dated">
      <svg ref={svg} width="100%" height={H} role="img" aria-label="Cumulative profit by date">
        <Axes s={s} currency={currency} xTicks={dateTicks(x0, x1, dateLabelsThatFit(width))} />
        <path class={totals[totals.length - 1] >= 0 ? 'up' : 'down'} d={line} />
      </svg>
      <figcaption>
        <span>Peak {formatMoney(roundUnits(peak), currency)}</span>
        <span>{from === to ? from : `${from} – ${to}`}</span>
        {low < 0 && <span>Low {formatMoney(roundUnits(low), currency)}</span>}
      </figcaption>
    </figure>
  );
}
