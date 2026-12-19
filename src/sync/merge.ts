import { canonicalSession, type BackupFile } from '../model/backup';
import type { Session } from '../model/session';
import { mergeSettings, type Settings } from '../model/settings';

const same = (a: Session, b: Session) => JSON.stringify(canonicalSession(a)) === JSON.stringify(canonicalSession(b));

/** The newer edit wins. On a tie, a delete wins, then a fixed order, so every device picks the same one. */
export function newer(a: Session, b: Session): Session {
  const d = Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
  if (d) return d > 0 ? a : b;
  if (!!a.deleted !== !!b.deleted) return a.deleted ? a : b;
  return JSON.stringify(canonicalSession(a)) >= JSON.stringify(canonicalSession(b)) ? a : b;
}

export interface MergeResult {
  sessions: Session[]; // the merged set, to write to the backup
  settings: Settings;
  toLocal: Session[]; // sessions the device must take from the backup
  settingsToLocal?: Settings; // set when the device's settings must change
}

/** Merges this device's data with the backup (null when there is no backup file yet). */
export function merge(local: { sessions: Session[]; settings: Settings }, remote: BackupFile | null): MergeResult {
  const byId = new Map(local.sessions.map((s) => [s.id, s]));
  const toLocal: Session[] = [];
  for (const r of remote?.sessions ?? []) {
    const l = byId.get(r.id);
    const w = l ? newer(l, r) : r;
    if (!l || (w === r && !same(l, r))) {
      byId.set(r.id, r);
      toLocal.push(r);
    }
  }
  const settings = remote ? mergeSettings(local.settings, remote.settings) : local.settings;
  const settingsChanged = JSON.stringify(settings) !== JSON.stringify(local.settings);
  return {
    sessions: [...byId.values()],
    settings,
    toLocal,
    ...(settingsChanged ? { settingsToLocal: settings } : {}),
  };
}
