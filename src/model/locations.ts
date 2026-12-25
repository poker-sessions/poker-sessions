import { newestFirst, type Session } from './session';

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

/** Every location in use, the one played last first. */
export const playedLocations = (sessions: Session[]): string[] =>
  [...new Set(newestFirst(sessions).map((s) => s.location).filter(Boolean))];

/** The name as it is already spelled when only capitals or outer spaces differ, so there is no second "casino x". */
export function existingName(names: string[], typed: string): string {
  const t = typed.trim();
  return names.find((n) => n === t) ?? names.find((n) => n.toLowerCase() === t.toLowerCase()) ?? t;
}

/** The other location that `typed` names (ignoring case and outer spaces), so renaming `from` to it is a merge. */
export function mergeTarget(all: LocationCount[], from: string, typed: string): LocationCount | undefined {
  const t = typed.trim().toLowerCase();
  const others = all.filter((l) => l.name !== from);
  return others.find((l) => l.name === typed.trim()) ?? others.find((l) => l.name.toLowerCase() === t);
}
