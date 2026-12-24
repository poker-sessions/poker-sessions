import { canonicalSession, type BackupFile } from '../model/backup';
import type { Session } from '../model/session';
import { mergeSettings, type Settings } from '../model/settings';
import { toLocalIso } from '../model/time';

const same = (a: Session, b: Session) => JSON.stringify(canonicalSession(a)) === JSON.stringify(canonicalSession(b));

/** The newer edit wins. On a tie, a delete wins, then a fixed order, so every device picks the same one. */
export function newer(a: Session, b: Session): Session {
  const d = Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
  if (d) return d > 0 ? a : b;
  if (!!a.deleted !== !!b.deleted) return a.deleted ? a : b;
  return JSON.stringify(canonicalSession(a)) >= JSON.stringify(canonicalSession(b)) ? a : b;
}

/** Clocks on two devices can differ a little. Further ahead than this is a wrong clock or a damaged file. */
export const CLOCK_SLACK_MS = 24 * 3600_000;

/**
 * "The newer edit wins" trusts the time stamps. One dated years ahead would beat every later edit on every device
 * for good, and could never be corrected. So a stamp from the future counts as an edit made now: it may win this
 * once, like any change from another device, and the next real edit wins again.
 */
function notAhead<T extends { updatedAt: string }>(x: T, now: Date): T {
  return Date.parse(x.updatedAt) > now.getTime() + CLOCK_SLACK_MS ? { ...x, updatedAt: toLocalIso(now) } : x;
}

export interface MergeResult {
  sessions: Session[]; // the merged set, to write to the backup
  settings: Settings;
  toLocal: Session[]; // sessions the device must take from the backup (or store with a corrected time stamp)
  settingsToLocal?: Settings; // set when the device's settings must change
}

/** Merges this device's data with the backup (null when there is no backup file yet). */
export function merge(local: { sessions: Session[]; settings: Settings }, remote: BackupFile | null, now = new Date()): MergeResult {
  const byId = new Map<string, Session>();
  const toLocal = new Map<string, Session>();
  for (const l0 of local.sessions) {
    const l = notAhead(l0, now);
    byId.set(l.id, l);
    if (l !== l0) toLocal.set(l.id, l);
  }
  for (const r0 of remote?.sessions ?? []) {
    const r = notAhead(r0, now);
    const l = byId.get(r.id);
    const w = l ? newer(l, r) : r;
    if (!l || (w === r && !same(l, r))) {
      byId.set(r.id, r);
      toLocal.set(r.id, r);
    }
  }
  const mine = notAhead(local.settings, now);
  const settings = remote ? mergeSettings(mine, notAhead(remote.settings, now)) : mine;
  const settingsChanged = JSON.stringify(settings) !== JSON.stringify(local.settings);
  return {
    sessions: [...byId.values()],
    settings,
    toLocal: [...toLocal.values()],
    ...(settingsChanged ? { settingsToLocal: settings } : {}),
  };
}
