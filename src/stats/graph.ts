import { byStart, durationMinutes, profit, type Session } from '../model/session';
import { onDeviceClock } from '../model/time';
import type { RateOf } from './stats';

export type XAxis = 'date' | 'sessions' | 'hours';

export interface GraphPoint {
  x: number; // ms, number of sessions, or hours played
  total: number; // cents, after this session
  change: number; // cents, this session
  session: Session;
}

/** The running total after each session, in date order, placed along the chosen axis. */
export function graphPoints(sessions: Session[], axis: XAxis, rateOf: RateOf): GraphPoint[] {
  let total = 0, minutes = 0;
  return [...sessions]
    .sort(byStart)
    .map((session, i) => {
      const change = (profit(session) ?? 0) * rateOf(session);
      total += change;
      minutes += durationMinutes(session);
      return { x: axis === 'date' ? onDeviceClock(session.start) : axis === 'sessions' ? i + 1 : minutes / 60, total, change, session };
    });
}

/** Highest and lowest running total (the start counts as 0) and the biggest fall from a high. */
export function extremes(points: GraphPoint[]): { peak: number; low: number; downswing: number } {
  let peak = 0, low = 0, downswing = 0;
  for (const { total } of points) {
    peak = Math.max(peak, total);
    low = Math.min(low, total);
    downswing = Math.max(downswing, peak - total);
  }
  return { peak, low, downswing };
}

/** Round numbers covering min to max, about `n` of them. */
export function niceTicks(min: number, max: number, n = 5): number[] {
  const raw = (max - min || 1) / n;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * pow).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let i = Math.floor(min / step); i * step < max + step; i++) out.push(i * step + 0); // + 0: no "-0"
  return out;
}

/** Starts of years (long periods), months, or days (up to about two months) within the period, at most about `n`. */
export function dateTicks(from: number, to: number, n = 7): { t: number; label: string }[] {
  const a = new Date(from);
  const days = (to - from) / 86400_000;
  if (days <= 62) return dayTicks(from, to, [1, 2, 7, 14].find((s) => days / s <= n) ?? 14);
  const months = (to - from) / (30.44 * 86400_000);
  const step = [1, 2, 3, 6, 12, 24, 36, 60, 120].find((s) => months / s <= n) ?? 240;
  const fmt = new Intl.DateTimeFormat(undefined, step >= 12 ? { year: 'numeric' } : { month: 'short', ...(months > 11 ? { year: '2-digit' } : {}) });
  const out: { t: number; label: string }[] = [];
  const first = step >= 12 ? Math.ceil(a.getFullYear() / (step / 12)) * step : a.getFullYear() * 12 + Math.floor(a.getMonth() / step) * step;
  for (let m = first; ; m += step) {
    const d = new Date(Math.floor(m / 12), m % 12, 1);
    if (d.getTime() > to) return out;
    if (d.getTime() >= from) out.push({ t: d.getTime(), label: fmt.format(d) });
  }
}

function dayTicks(from: number, to: number, step: number): { t: number; label: string }[] {
  const fmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
  const a = new Date(from);
  const midnight = (i: number) => new Date(a.getFullYear(), a.getMonth(), a.getDate() + i).getTime(); // also across a clock change
  const out: { t: number; label: string }[] = [];
  for (let i = midnight(0) < from ? 1 : 0; midnight(i) <= to; i += step) out.push({ t: midnight(i), label: fmt.format(midnight(i)) });
  return out.length ? out : [{ t: from, label: fmt.format(from) }]; // all within one day
}
