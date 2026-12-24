import { useRef, useState } from 'preact/hooks';
import { formatMoney } from '../model/money';
import { stakesLabel } from '../model/session';
import type { Combined } from '../stats/combine';
import { dateTicks, extremes, graphPoints, niceTicks, type XAxis } from '../stats/graph';
import { Axes, dateLabelsThatFit, scales, useWidth } from './Axes';
import { Tile } from './Tile';
import { coloredMoney, profitClass, roundUnits, sessionCount } from './util';

const AXES: [XAxis, string][] = [['date', 'By date'], ['sessions', 'By sessions'], ['hours', 'By hours']];
const H = 280;
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** Cumulative profit over the whole filtered period. Drag (or use the arrow keys) to read off any session. */
export function GraphView({ c }: { c: Combined }) {
  const [axis, setAxis] = useState<XAxis>('date');
  const [picked, setPicked] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const width = useWidth(svg);

  const points = graphPoints(c.list, axis, c.rateOf);
  const { peak, low, downswing } = extremes(points);
  const money = (cents: number) => formatMoney(roundUnits(cents), c.currency);
  const result = (cents: number) => <span class={'nb ' + profitClass(roundUnits(cents))}>{coloredMoney(roundUnits(cents), c.currency)}</span>;

  const x0 = axis === 'date' ? points[0].x : 0;
  const x1 = Math.max(points[points.length - 1].x, x0 + 1);
  const sc = scales({ width, height: H, x0, x1, low, peak });
  const { x, y } = sc;
  const xTicks = axis === 'date'
    ? dateTicks(x0, x1, dateLabelsThatFit(width))
    : niceTicks(0, x1, 5).filter((v) => v <= x1).map((v) => ({ t: v, label: v.toLocaleString() }));
  const line = [{ x: x0, total: 0 }, ...points].map((p, i) => `${i ? 'L' : 'M'}${x(p.x).toFixed(1)},${y(p.total).toFixed(1)}`).join('');

  const index = picked === null ? null : Math.min(picked, points.length - 1);
  const at = points[index ?? points.length - 1];
  const s = at.session;

  function pick(e: PointerEvent) {
    const left = svg.current!.getBoundingClientRect().left;
    const v = sc.xAt(e.clientX - left);
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(p.x - v) < Math.abs(points[best].x - v)) best = i; });
    setPicked(best);
  }
  function keys(e: KeyboardEvent) {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (e.key === 'Escape') setPicked(null);
    if (!step) return;
    e.preventDefault();
    setPicked(Math.max(0, Math.min(points.length - 1, (index ?? points.length - 1) + step)));
  }

  return (
    <>
      <section class="card graph">
        <div class="trend-total">{result(at.total)}</div>
        <div class="row-sub graph-readout" aria-live="polite">
          {index === null
            ? `${sessionCount(points.length)}, ${day.format(new Date(points[0].session.start))} to ${day.format(new Date(s.start))}`
            : <>{day.format(new Date(s.start))} · {s.location || 'Unknown'} · {stakesLabel(s)} · {result(at.change)}</>}
        </div>
        <svg ref={svg} width="100%" height={H} tabIndex={0} role="img" aria-label="Cumulative profit. Use the left and right arrow keys to read each session."
          onPointerDown={pick} onPointerMove={pick} onPointerLeave={() => setPicked(null)} onPointerCancel={() => setPicked(null)} onKeyDown={keys} onBlur={() => setPicked(null)}>
          <Axes s={sc} currency={c.currency} xTicks={xTicks} />
          <path d={line} />
          {index !== null && <line class="cross" x1={x(at.x)} x2={x(at.x)} y1={sc.top} y2={sc.bottom} />}
          <circle cx={x(at.x)} cy={y(at.total)} r={index === null ? 4 : 5} />
        </svg>
        <div class="seg">
          {AXES.map(([a, label]) => <button type="button" class={a === axis ? 'on' : ''} onClick={() => { setAxis(a); setPicked(null); }}>{label}</button>)}
        </div>
      </section>
      <div class="tiles">
        <Tile label="Highest" value={money(peak)} />
        <Tile label="Lowest" value={money(low)} />
        <Tile label="Worst drop" value={money(-downswing)} />
      </div>
    </>
  );
}
