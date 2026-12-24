import { blindsLabel, profit, type Session } from '../model/session';
import { monthsAgo } from '../model/time';

export type Range = 'all' | 'year' | '12m' | '3m' | '30d' | 'custom';
export const RANGES: [Range, string][] = [['all', 'All'], ['year', 'This year'], ['12m', '12 mo'], ['3m', '3 mo'], ['30d', '30 d'], ['custom', 'Custom']];

/** What the session list and Stats show. Within one list any value may match; an empty list means no restriction. */
export interface SessionFilter {
  range: Range;
  from: string; // "2026-12-01", for the custom range
  to: string; // inclusive
  currencies: string[];
  stakes: string[]; // "€2/2", see blindsLabel
  locations: string[];
  games: string[];
  result: '' | 'won' | 'lost';
}

export const NO_FILTER: SessionFilter = {
  range: 'all', from: '', to: '', currencies: [], stakes: [], locations: [], games: [], result: '',
};

/** The filter fields that hold a list of values, and what each is compared with. */
export const VALUE_OF = {
  currencies: (s: Session) => s.currency,
  stakes: blindsLabel,
  locations: (s: Session) => s.location || 'Unknown',
  games: (s: Session) => s.game,
};
export type ListField = keyof typeof VALUE_OF;
const FIELDS = Object.keys(VALUE_OF) as ListField[];

function bounds(f: SessionFilter, now: Date): { from?: number; to?: number } {
  const midnight = (day: string, plus = 0) => {
    const [y, m, d] = day.split('-').map(Number);
    return day ? new Date(y, m - 1, d + plus).getTime() : undefined;
  };
  switch (f.range) {
    case 'year': return { from: new Date(now.getFullYear(), 0, 1).getTime() };
    case '12m': return { from: monthsAgo(12, now).getTime() };
    case '3m': return { from: monthsAgo(3, now).getTime() };
    case '30d': return { from: now.getTime() - 30 * 86400_000 };
    case 'custom': return { from: midnight(f.from), to: midnight(f.to, 1) };
    default: return {};
  }
}

/** Finished sessions that match. Deleted and running ones never do. */
export function applyFilter(sessions: Session[], f: SessionFilter, now = new Date()): Session[] {
  const { from, to } = bounds(f, now);
  return sessions.filter((s) => {
    const p = profit(s);
    if (s.deleted || p === undefined) return false;
    const t = Date.parse(s.start);
    if ((from !== undefined && t < from) || (to !== undefined && t >= to)) return false;
    if ((f.result === 'won' && p <= 0) || (f.result === 'lost' && p >= 0)) return false;
    return FIELDS.every((k) => !f[k].length || f[k].includes(VALUE_OF[k](s)));
  });
}

/**
 * The values to choose from, most played first: those in the sessions that match everything else in the filter. The
 * field's own choices do not narrow it, so another value can be added. A chosen value stays, also when nothing matches
 * it any more, so it can be switched off.
 */
export function filterOptions(sessions: Session[], field: ListField, f: SessionFilter = NO_FILTER, now?: Date): { value: string; count: number }[] {
  const n = new Map<string, number>(f[field].map((v) => [v, 0]));
  for (const s of applyFilter(sessions, { ...f, [field]: [] }, now)) n.set(VALUE_OF[field](s), (n.get(VALUE_OF[field](s)) ?? 0) + 1);
  return [...n].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

/** Won and lost, with how many of each match everything else in the filter. */
export const resultOptions = (sessions: Session[], f: SessionFilter, now?: Date) =>
  (['won', 'lost'] as const)
    .map((value) => ({ value, count: applyFilter(sessions, { ...f, result: value }, now).length }))
    .filter((o) => o.count || f.result === o.value);

export const toggled = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

const rangeActive = (f: SessionFilter) => (f.range === 'custom' ? !!(f.from || f.to) : f.range !== 'all');
export const isFiltered = (f: SessionFilter) => rangeActive(f) || !!f.result || FIELDS.some((k) => f[k].length > 0);

/** Every active restriction and how to remove it. */
export function activeParts(f: SessionFilter): { field: ListField | 'range' | 'result'; label: string; remove: (f: SessionFilter) => SessionFilter }[] {
  const out: ReturnType<typeof activeParts> = [];
  if (rangeActive(f)) {
    const label = f.range === 'custom' ? `${f.from || '…'} to ${f.to || 'today'}` : RANGES.find(([r]) => r === f.range)![1];
    out.push({ field: 'range', label, remove: (x) => ({ ...x, range: 'all', from: '', to: '' }) });
  }
  for (const k of FIELDS) for (const v of f[k]) out.push({ field: k, label: v, remove: (x) => ({ ...x, [k]: x[k].filter((y) => y !== v) }) });
  if (f.result) out.push({ field: 'result', label: f.result === 'won' ? 'Won' : 'Lost', remove: (x) => ({ ...x, result: '' }) });
  return out;
}
