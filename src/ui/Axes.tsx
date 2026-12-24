import { useLayoutEffect, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import { compactMoney } from '../model/money';
import { niceTicks } from '../stats/graph';

const TOP = 10, BOTTOM = 24, LEFT = 54, RIGHT = 10;

/** The width an SVG is drawn at, so its text is never stretched. */
export function useWidth(svg: RefObject<SVGSVGElement | null>): number {
  const [width, setWidth] = useState(340);
  const measure = () => svg.current && setWidth(svg.current.clientWidth);
  useLayoutEffect(() => void measure()); // after every draw: a chart can come and go with the filter
  useLayoutEffect(() => {
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, []);
  return width;
}

export interface Scales {
  width: number;
  height: number;
  x: (v: number) => number;
  y: (cents: number) => number;
  xAt: (px: number) => number; // back from pixels to the value on the x axis
  yTicks: number[]; // cents
  top: number;
  bottom: number;
}

/** Places x0..x1 and the money from `low` to `peak` (cents) inside the margins that hold the labels. */
export function scales(o: { width: number; height: number; x0: number; x1: number; low: number; peak: number }): Scales {
  const { width, height, x0, x1 } = o;
  const yTicks = niceTicks(o.low / 100, Math.max(o.peak, o.low + 100) / 100).map((v) => v * 100);
  const yMin = yTicks[0], yMax = yTicks[yTicks.length - 1];
  const inner = width - LEFT - RIGHT, bottom = height - BOTTOM;
  return {
    width, height, yTicks, top: TOP, bottom,
    x: (v) => LEFT + ((v - x0) / (x1 - x0)) * inner,
    y: (v) => TOP + (1 - (v - yMin) / (yMax - yMin)) * (bottom - TOP),
    xAt: (px) => x0 + ((px - LEFT) / inner) * (x1 - x0),
  };
}

/** How many date labels fit: 7 on a phone, more on a wider screen. */
export const dateLabelsThatFit = (width: number) => Math.max(7, Math.floor((width - LEFT - RIGHT) / 60));

/** Money up the side with a line across for each step, and labels along the bottom. */
export function Axes({ s, currency, xTicks }: { s: Scales; currency: string; xTicks: { t: number; label: string }[] }) {
  const { width, height, x, y, yTicks, bottom } = s;
  const largest = Math.max(Math.abs(yTicks[0]), yTicks[yTicks.length - 1]);
  return (
    <>
      {yTicks.map((v) => (
        <g key={v}>
          <line class={v === 0 ? 'axis' : 'grid'} x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} />
          <text x={LEFT - 6} y={y(v) + 4} text-anchor="end">{compactMoney(v, currency, largest)}</text>
        </g>
      ))}
      {xTicks.map(({ t, label }) => (
        <g key={t}>
          <line class="axis" x1={x(t)} x2={x(t)} y1={bottom} y2={bottom + 4} />
          <text x={x(t) > width - 24 ? width : x(t)} y={height - 6} text-anchor={x(t) > width - 24 ? 'end' : 'middle'}>{label}</text>
        </g>
      ))}
    </>
  );
}
