import 'fake-indexeddb/auto';
import { beforeAll, expect, test, vi } from 'vitest';
import { parseBackup } from '../src/model/backup';
import { getState, loadState, saveMessage, saveSession, setGithub } from '../src/state';
import { BACKUP_PATH, queueUpload, requestSync, setRepoFactory } from '../src/sync/sync';
import { FakeRepo } from './fake-repo';
import { mk } from './helpers';

const repo = new FakeRepo();

beforeAll(async () => {
  await loadState();
  setRepoFactory(() => repo);
  await setGithub({ owner: 'me', repo: 'data', token: 't' });
});

test('a save is committed and the badge state goes back to clean', async () => {
  const s = mk({ id: 'x1' });
  await saveSession(s, saveMessage(s));
  expect(getState().sync.dirty).toBe(true);
  await requestSync();
  expect(getState().sync).toMatchObject({ dirty: false, pending: 0, syncing: false });
  expect(getState().sync.lastSyncAt).toBeTruthy();
  expect(parseBackup(repo.files.get(BACKUP_PATH)!.text).sessions.map((x) => x.id)).toEqual(['x1']);
  expect(repo.commits.at(-1)!.message).toBe('Save: 2026-12-01 Casino A 1/3 NLHE +400.00 EUR');
});

test('offline: the change stays waiting with an offline error, then goes through', async () => {
  repo.failGets = [0];
  await saveSession(mk({ id: 'x2' }), 'Save: x2');
  await requestSync();
  expect(getState().sync).toMatchObject({ dirty: true, pending: 1 });
  expect(getState().sync.error?.kind).toBe('offline');
  await requestSync();
  expect(getState().sync.dirty).toBe(false);
  expect(getState().sync.error).toBeUndefined();
  expect(repo.commits.at(-1)!.message).toBe('Save: x2');
});

test('a second save within the same second, while the first is on its way to the backup, is the one kept', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T20:00:00.100+01:00'));
  try {
    await saveSession(mk({ id: 'twice', cashOut: 90000 }), 'first');
    let second: Promise<unknown> | undefined;
    repo.beforePut = () => {
      second = saveSession({ ...getState().sessions.find((x) => x.id === 'twice')!, cashOut: 10000 }, 'second');
    };
    await requestSync();
    await second;
    await requestSync();
  } finally {
    vi.useRealTimers();
  }
  expect(getState().sessions.find((x) => x.id === 'twice')!.cashOut).toBe(10000);
  expect(parseBackup(repo.files.get(BACKUP_PATH)!.text).sessions.find((x) => x.id === 'twice')!.cashOut).toBe(10000);
});

test('queued import files are uploaded before the sessions', async () => {
  await queueUpload({ path: 'imports/2026-12-19-pbt-export.csv', content: 'a,b\n1,2\n', message: 'Import: raw file' });
  await requestSync();
  expect(repo.files.get('imports/2026-12-19-pbt-export.csv')?.text).toBe('a,b\n1,2\n');
});

test('a data repo that has become public gets nothing more, until it is private again', async () => {
  repo.private = false;
  const commits = repo.commits.length;
  await queueUpload({ path: 'imports/2026-12-20-csv-more.csv', content: 'a,b\n3,4\n', message: 'Import: raw file' });
  await saveSession(mk({ id: 'x3' }), 'Save: x3');
  await requestSync();
  expect(repo.commits).toHaveLength(commits);
  expect(repo.files.has('imports/2026-12-20-csv-more.csv')).toBe(false);
  expect(getState().sync).toMatchObject({ dirty: true, pending: 1 });
  expect(getState().sync.error).toMatchObject({ kind: 'public', text: expect.stringMatching(/public/) });

  repo.private = true;
  await requestSync();
  expect(getState().sync).toMatchObject({ dirty: false, pending: 0 });
  expect(getState().sync.error).toBeUndefined();
  expect(repo.files.has('imports/2026-12-20-csv-more.csv')).toBe(true);
  expect(repo.commits.at(-1)!.message).toBe('Save: x3');
});
