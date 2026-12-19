import { useEffect, useState } from 'preact/hooks';
import * as db from './store/db';
import { plainSigned } from './model/money';
import { profit, stakesLabel, touch, type Session } from './model/session';
import { DEFAULT_SETTINGS, type LastUsed, type Settings } from './model/settings';
import { nowIso } from './model/time';

export interface GithubConfig {
  owner: string;
  repo: string;
  token: string;
}

export type SyncErrorKind = 'offline' | 'auth' | 'notfound' | 'other';

export interface SyncStatus {
  dirty: boolean; // local changes not yet in the backup
  seq: number; // bumps on every local change
  pending: number; // how many changes are waiting
  message?: string; // commit message for the waiting changes
  lastSyncAt?: string;
  error?: { kind: SyncErrorKind; text: string; at: string };
  syncing: boolean; // not persisted
}

export interface AppState {
  loaded: boolean;
  sessions: Session[]; // includes deleted tombstones: filter with `!s.deleted`
  settings: Settings;
  github: GithubConfig | null;
  sync: SyncStatus;
  lastUsed: LastUsed | null;
}

const NO_SYNC: SyncStatus = { dirty: false, seq: 0, pending: 0, syncing: false };

let state: AppState = {
  loaded: false,
  sessions: [],
  settings: DEFAULT_SETTINGS,
  github: null,
  sync: NO_SYNC,
  lastUsed: null,
};
const listeners = new Set<(s: AppState) => void>();

function set(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l(state);
}

export const getState = () => state;

export function useAppState(): AppState {
  const [s, setS] = useState(state);
  useEffect(() => {
    listeners.add(setS);
    setS(state);
    return () => void listeners.delete(setS);
  }, []);
  return s;
}

export async function loadState(): Promise<void> {
  const [sessions, settings, github, sync, lastUsed] = await Promise.all([
    db.allSessions(),
    db.getKv<Settings>('settings'),
    db.getKv<GithubConfig>('github'),
    db.getKv<SyncStatus>('sync'),
    db.getKv<LastUsed>('lastUsed'),
  ]);
  set({
    loaded: true,
    sessions,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    github: github ?? null,
    sync: { ...NO_SYNC, ...sync, syncing: false },
    lastUsed: lastUsed ?? null,
  });
}

// ---- Local changes. Each one is saved on the device first, then marked for backup.

let changeHook: (() => void) | null = null;
/** The backup engine registers here to run after every local change. */
export function onLocalChange(fn: (() => void) | null) {
  changeHook = fn;
}

async function markChanged(message: string) {
  const s = state.sync;
  const sync: SyncStatus = {
    ...s,
    dirty: true,
    seq: s.seq + 1,
    pending: s.pending + 1,
    message: s.pending ? `${message} (+${s.pending} earlier change${s.pending > 1 ? 's' : ''})` : message,
  };
  await setSync(sync);
  changeHook?.();
}

export async function setSync(sync: SyncStatus) {
  set({ sync });
  const { syncing: _ignored, ...persisted } = sync;
  await db.setKv('sync', persisted);
}

function upsert(list: Session[], changed: Session[]): Session[] {
  const byId = new Map(list.map((s) => [s.id, s]));
  for (const s of changed) byId.set(s.id, s);
  return [...byId.values()];
}

export async function saveSessions(list: Session[], message: string): Promise<Session[]> {
  const touched = list.map(touch);
  await db.putSessions(touched);
  set({ sessions: upsert(state.sessions, touched) });
  await markChanged(message);
  return touched;
}

export async function saveSession(s: Session, message: string): Promise<Session> {
  return (await saveSessions([s], message))[0];
}

export async function deleteSession(s: Session): Promise<void> {
  await saveSession({ ...s, deleted: true }, `Delete: ${describeSession(s)}`);
}

export async function updateSettings(next: Settings, message = 'Settings'): Promise<void> {
  const settings = { ...next, updatedAt: nowIso() };
  await db.setKv('settings', settings);
  set({ settings });
  await markChanged(message);
}

export async function setLastUsed(lastUsed: LastUsed): Promise<void> {
  await db.setKv('lastUsed', lastUsed);
  set({ lastUsed });
}

export async function setGithub(github: GithubConfig | null): Promise<void> {
  await db.setKv('github', github);
  set({ github });
}

/** Writes what came from the backup, without marking it as a local change. */
export async function applyRemote(changed: Session[], settings?: Settings): Promise<void> {
  if (changed.length) await db.putSessions(changed);
  if (settings) await db.setKv('settings', settings);
  set({ sessions: upsert(state.sessions, changed), ...(settings ? { settings } : {}) });
}

// ---- Commit message text

/** "2026-12-19 Casino X 1/3 NLHE" */
export const describeSession = (s: Session) => `${s.start.slice(0, 10)} ${s.location || 'Unknown'} ${stakesLabel(s)}`;

/** "Save: 2026-12-19 Casino X 1/3 NLHE +245.00 EUR" */
export function saveMessage(s: Session): string {
  const p = profit(s);
  return `Save: ${describeSession(s)}${p === undefined ? '' : ` ${plainSigned(p)} ${s.currency}`}`;
}
