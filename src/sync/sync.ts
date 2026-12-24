import { parseBackup, serializeBackup } from '../model/backup';
import type { Session } from '../model/session';
import type { Settings } from '../model/settings';
import { nowIso } from '../model/time';
import { applyRemote, getState, onLocalChange, setSync, type GithubConfig } from '../state';
import * as db from '../store/db';
import { describeError, errorKind, GithubError, GithubRepo, PublicRepoError, type BackupRepo } from './github';
import { merge } from './merge';

export const BACKUP_PATH = 'sessions.json';

export interface SyncDeps {
  repo: BackupRepo;
  local(): { sessions: Session[]; settings: Settings };
  applyRemote(changed: Session[], settings?: Settings): Promise<void>;
  message: string;
}

/**
 * One round: read the backup, merge it with this device, save what came from the backup locally, and commit the
 * merged file if it changed. If the file changed on GitHub in between (409/422), start again, up to 3 times.
 */
export async function syncOnce(deps: SyncDeps): Promise<{ pushed: boolean; pulled: number }> {
  for (let attempt = 0; ; attempt++) {
    const file = await deps.repo.getFile(BACKUP_PATH);
    let remote = null;
    if (file) {
      try {
        remote = parseBackup(file.text);
      } catch (e) {
        throw new Error(`${BACKUP_PATH} in the data repo is not a Poker Sessions backup the app can read: ${(e as Error).message}. Nothing was changed. Fix or remove the file on GitHub.`);
      }
    }
    const m = merge(deps.local(), remote);
    if (m.toLocal.length || m.settingsToLocal) await deps.applyRemote(m.toLocal, m.settingsToLocal);
    const text = serializeBackup(m.settings, m.sessions);
    if (file && text === file.text) return { pushed: false, pulled: m.toLocal.length };
    try {
      await deps.repo.putFile(BACKUP_PATH, text, deps.message, file?.sha);
      return { pushed: true, pulled: m.toLocal.length };
    } catch (e) {
      if (e instanceof GithubError && (e.status === 409 || e.status === 422) && attempt < 2) continue;
      throw e;
    }
  }
}

// ---- Raw import files, kept in the data repo under imports/ (queued, so an offline import still gets archived)

interface Upload {
  path: string;
  content: string;
  message: string;
}

export async function queueUpload(up: Upload): Promise<void> {
  const list = (await db.getKv<Upload[]>('uploads')) ?? [];
  await db.setKv('uploads', [...list, up]);
}

async function flushUploads(repo: BackupRepo): Promise<void> {
  for (;;) {
    const list = (await db.getKv<Upload[]>('uploads')) ?? [];
    if (!list.length) return;
    try {
      await repo.putFile(list[0].path, list[0].content, list[0].message);
    } catch (e) {
      // 422 without a sha: the file is already there (an earlier attempt worked but its answer was lost).
      if (!(e instanceof GithubError && e.status === 422)) throw e;
    }
    await db.setKv('uploads', list.slice(1));
  }
}

// ---- Scheduler: one sync at a time; changes made during a sync trigger one more round.

let makeRepo = (cfg: GithubConfig): BackupRepo => new GithubRepo(cfg);
/** Tests swap in an in-memory repo. */
export function setRepoFactory(f: (cfg: GithubConfig) => BackupRepo) {
  makeRepo = f;
}

let running: Promise<void> | null = null;
let again = false;

export function requestSync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await runOnce();
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

async function runOnce(): Promise<void> {
  const start = getState();
  if (!start.github) return;
  const seq = start.sync.seq;
  await setSync({ ...start.sync, syncing: true });
  try {
    const repo = makeRepo(start.github);
    if (!(await repo.isPrivate())) throw new PublicRepoError();
    await flushUploads(repo);
    await syncOnce({
      repo,
      local: () => ({ sessions: getState().sessions, settings: getState().settings }),
      applyRemote,
      message: start.sync.message ?? 'Sync',
    });
    const now = getState().sync;
    const clean = now.seq === seq; // nothing changed on the device while syncing
    await setSync({
      ...now,
      syncing: false,
      dirty: clean ? false : now.dirty,
      pending: clean ? 0 : now.pending,
      message: clean ? undefined : now.message,
      lastSyncAt: nowIso(),
      error: undefined,
    });
    if (!clean) again = true;
  } catch (e) {
    await setSync({ ...getState().sync, syncing: false, error: { kind: errorKind(e), text: describeError(e), at: nowIso() } });
  }
}

/** Back up after every change, at start, when the connection returns, and when the app comes back to the front. */
export function startAutoSync() {
  onLocalChange(() => void requestSync());
  addEventListener('online', () => void requestSync());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void requestSync();
  });
  void requestSync();
}
