import { useEffect, useState } from 'preact/hooks';
import * as db from './store/db';
import { plainSigned } from './model/money';
import { profit, stakesLabel, touch, type Session } from './model/session';
import { DEFAULT_SETTINGS, type Settings } from './model/settings';
import { nowIso, wallDay } from './model/time';
import type { RateCache } from './rates/rates';
import type { RateTries } from './rates/refresh';
import { NO_FILTER, type SessionFilter } from './stats/filter';
import type { SyncErrorKind } from './sync/github';

export interface GithubConfig {
  owner: string;
  repo: string;
  token: string;
}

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
  rates: RateCache; // exchange rates, device only
  rateTries: RateTries; // device only
  rateErrors: Record<string, string>; // currency → why its last request failed; not saved
  filter: SessionFilter; // not saved: opening the app starts without one
  problem?: string; // a failure nothing else reports, such as a save the storage refused; not saved
}

const NO_SYNC: SyncStatus = { dirty: false, seq: 0, pending: 0, syncing: false };

let state: AppState = {
  loaded: false,
  sessions: [],
  settings: DEFAULT_SETTINGS,
  github: null,
  sync: NO_SYNC,
  rates: {},
  rateTries: { day: '', counts: {} },
  rateErrors: {},
  filter: NO_FILTER,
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
  const [sessions, settings, github, sync, rates, rateTries] = await Promise.all([
    db.allSessions(),
    db.getKv<Settings>('settings'),
    db.getKv<GithubConfig>('github'),
    db.getKv<SyncStatus>('sync'),
    db.getKv<RateCache>('rates'),
    db.getKv<RateTries>('rateTries'),
  ]);
  set({
    loaded: true,
    sessions,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    github: github ?? null,
    sync: { ...NO_SYNC, ...sync, syncing: false },
    rates: rates ?? {},
    rateTries: rateTries ?? { day: '', counts: {} },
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
  const touched = list.map((s) => touch(s));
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

/** Renames a location in every session. Naming an existing location merges the two. Import keys stay, so re-imports still match. */
export async function renameLocation(from: string, to: string): Promise<number> {
  const affected = state.sessions.filter((s) => s.location === from && !s.deleted);
  if (!affected.length || !to || to === from) return 0;
  const n = affected.length;
  await saveSessions(affected.map((s) => ({ ...s, location: to })), `Rename location ${from} to ${to} in ${n} session${n > 1 ? 's' : ''}`);
  return n;
}

export async function updateSettings(next: Settings, message = 'Settings'): Promise<void> {
  const settings = { ...next, updatedAt: nowIso() };
  await db.setKv('settings', settings);
  set({ settings });
  await markChanged(message);
}

/** Adds fetched exchange rates to the cache. Not a change to back up: they can always be fetched again. */
export async function saveRates(currency: string, days: Record<string, number>): Promise<void> {
  const rates = { ...state.rates, [currency]: { ...state.rates[currency], ...days } };
  set({ rates });
  await db.setKv('rates', rates);
}

export async function saveRateTries(rateTries: RateTries): Promise<void> {
  set({ rateTries });
  await db.setKv('rateTries', rateTries);
}

/** Remembers why a currency's request failed, or with no reason that it worked. */
export function setRateError(currency: string, reason?: string) {
  const { [currency]: _old, ...others } = state.rateErrors;
  set({ rateErrors: reason ? { ...others, [currency]: reason } : others });
}

/**
 * Shows a failure that nothing else reports. Without it a save refused by the device's storage (full, or closed by
 * the system) would look like a button that does nothing.
 */
export function reportProblem(reason: unknown) {
  set({ problem: (reason instanceof Error ? reason.message : String(reason)) || 'unknown error' });
}
export const dismissProblem = () => set({ problem: undefined });

/** Takes a function, so quick taps build on each other instead of on what was last drawn. */
export const changeFilter = (change: (f: SessionFilter) => SessionFilter) => set({ filter: change(state.filter) });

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
export const describeSession = (s: Session) => `${wallDay(s.start)} ${s.location || 'Unknown'} ${stakesLabel(s)}`;

/** "Save: 2026-12-19 Casino X 1/3 NLHE +245.00 EUR" */
export function saveMessage(s: Session): string {
  const p = profit(s);
  return `Save: ${describeSession(s)}${p === undefined ? '' : ` ${plainSigned(p)} ${s.currency}`}`;
}
