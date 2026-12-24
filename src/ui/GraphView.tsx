import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { compactMoney, formatMoney } from '../model/money';
import { stakesLabel } from '../model/session';
import type { Combined } from '../stats/combine';
import { dateTicks, extremes, graphPoints, niceTicks, type XAxis } from '../stats/graph';
import { Tile } from './Tile';
import { profitClass, roundUnits, sessionCount } from './util';

const AXES: [XAxis, string][] = [['date', 'By date'], ['sessions', 'By sessions'], ['hours', 'By hours']];
const H = 280, TOP = 10, BOTTOM = 24, LEFT = 54, RIGHT = 10;
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** Cumulative profit over the whole filtered period. Drag (or use the arrow keys) to read off any session. */
export function GraphView({ c }: { c: Combined }) {
  const [axis, setAxis] = useState<XAxis>('date');
  const [picked, setPicked] = useState<number | null>(null);
  const [width, setWidth] = useState(340);
  const svg = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const measure = () => svg.current && setWidth(svg.current.clientWidth);
    measure();
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, []);

  const points = graphPoints(c.list, axis, c.rateOf);
  const { peak, low, downswing } = extremes(points);
  const money = (cents: number, signed = true) => formatMoney(roundUnits(cents), c.currency, { signed });

  const x0 = axis === 'date' ? points[0].x : 0;
  const x1 = Math.max(points[points.length - 1].x, x0 + 1);
  const yTicks = niceTicks(low / 100, Math.max(peak, low + 100) / 100).map((v) => v * 100);
  const yMin = yTicks[0], yMax = yTicks[yTicks.length - 1];
  const x = (v: number) => LEFT + ((v - x0) / (x1 - x0)) * (width - LEFT - RIGHT);
  const y = (v: number) => TOP + (1 - (v - yMin) / (yMax - yMin)) * (H - TOP - BOTTOM);
  const xTicks = axis === 'date'
    ? dateTicks(x0, x1)
    : niceTicks(0, x1, 5).filter((v) => v <= x1).map((v) => ({ t: v, label: v.toLocaleString() }));
  const line = [{ x: x0, total: 0 }, ...points].map((p, i) => `${i ? 'L' : 'M'}${x(p.x).toFixed(1)},${y(p.total).toFixed(1)}`).join('');

  const index = picked === null ? null : Math.min(picked, points.length - 1);
  const at = points[index ?? points.length - 1];
  const s = at.session;

  function pick(e: PointerEvent) {
    const left = svg.current!.getBoundingClientRect().left;
    const v = x0 + ((e.clientX - left - LEFT) / (width - LEFT - RIGHT)) * (x1 - x0);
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
        <div class="trend-total"><span class={profitClass(at.total)}>{money(at.total)}</span></div>
        <div class="row-sub graph-readout" aria-live="polite">
          {index === null
            ? `${sessionCount(points.length)}, ${day.format(new Date(points[0].session.start))} to ${day.format(new Date(s.start))}`
            : <>{day.format(new Date(s.start))} · {s.location || 'Unknown'} · {stakesLabel(s)} · <span class="nb">{money(at.change)}</span></>}
        </div>
        <svg ref={svg} width="100%" height={H} tabIndex={0} role="img" aria-label="Cumulative profit. Use the left and right arrow keys to read each session."
          onPointerDown={pick} onPointerMove={pick} onPointerLeave={() => setPicked(null)} onPointerCancel={() => setPicked(null)} onKeyDown={keys} onBlur={() => setPicked(null)}>
          {yTicks.map((v) => (
            <g key={v}>
              <line class={v === 0 ? 'axis' : 'grid'} x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} />
              <text x={LEFT - 6} y={y(v) + 4} text-anchor="end">{compactMoney(v, c.currency, Math.max(Math.abs(yMin), yMax))}</text>
            </g>
          ))}
          {xTicks.map(({ t, label }) => (
            <text key={t} x={x(t) > width - 24 ? width : x(t)} y={H - 6} text-anchor={x(t) > width - 24 ? 'end' : 'middle'}>{label}</text>
          ))}
          <path d={line} />
          {index !== null && <line class="cross" x1={x(at.x)} x2={x(at.x)} y1={TOP} y2={H - BOTTOM} />}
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
