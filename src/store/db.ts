import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Session } from '../model/session';

interface Schema extends DBSchema {
  sessions: { key: string; value: Session };
  kv: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;

/**
 * Opened once and kept. Should the browser end the connection (it can, with an app left in the background for long),
 * or the opening fail, the next use starts again instead of failing until the app is loaded anew.
 */
function db() {
  if (!dbp) {
    const forget = () => {
      dbp = null;
    };
    dbp = openDB<Schema>('poker-sessions', 1, {
      upgrade(d) {
        d.createObjectStore('sessions', { keyPath: 'id' });
        d.createObjectStore('kv');
      },
      terminated: forget,
    });
    dbp.catch(forget);
  }
  return dbp;
}

export async function allSessions(): Promise<Session[]> {
  return (await db()).getAll('sessions');
}

export async function putSessions(list: Session[]): Promise<void> {
  const tx = (await db()).transaction('sessions', 'readwrite');
  await Promise.all([...list.map((s) => tx.store.put(s)), tx.done]);
}

export async function getKv<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('kv', key)) as T | undefined;
}

export async function setKv(key: string, value: unknown): Promise<void> {
  await (await db()).put('kv', value, key);
}

/** Asks the browser not to evict the data (granted automatically to Home Screen apps on iOS). */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
