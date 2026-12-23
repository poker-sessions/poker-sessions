import type { Session } from './session';

export interface LocationCount {
  name: string;
  sessions: number;
}

/** Every location in use (deleted sessions ignored), A to Z. */
export function locationCounts(sessions: Session[]): LocationCount[] {
  const n = new Map<string, number>();
  for (const s of sessions) if (!s.deleted && s.location) n.set(s.location, (n.get(s.location) ?? 0) + 1);
  return [...n]
    .map(([name, count]) => ({ name, sessions: count }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** The other location that `typed` names (ignoring case and outer spaces), so renaming `from` to it is a merge. */
export function mergeTarget(all: LocationCount[], from: string, typed: string): LocationCount | undefined {
  const t = typed.trim().toLowerCase();
  const others = all.filter((l) => l.name !== from);
  return others.find((l) => l.name === typed.trim()) ?? others.find((l) => l.name.toLowerCase() === t);
}
