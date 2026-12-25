import 'fake-indexeddb/auto';
import { beforeAll, expect, test } from 'vitest';
import { deleteSession, dismissProblem, getState, loadState, reportProblem, saveSession, saveMessage, updateSettings } from '../src/state';
import { withGame } from '../src/model/settings';
import * as db from '../src/store/db';
import { mk } from './helpers';

beforeAll(loadState);

test('saving writes to IndexedDB and marks the change for backup', async () => {
  const s = mk();
  await saveSession(s, saveMessage(s));
  expect((await db.allSessions()).map((x) => x.id)).toEqual([s.id]);
  expect(getState().sync).toMatchObject({ dirty: true, pending: 1, seq: 1 });
  expect(getState().sync.message).toBe('Save: 2026-12-01 Casino A 1/3 NLHE +400.00 EUR');
  expect(Date.parse(getState().sessions[0].updatedAt)).toBeGreaterThan(Date.parse(s.updatedAt));
});

test('a delete is a tombstone; several waiting changes share one message', async () => {
  const s = getState().sessions[0];
  await deleteSession(s);
  expect((await db.allSessions())[0].deleted).toBe(true);
  expect(getState().sync.pending).toBe(2);
  expect(getState().sync.message).toMatch(/^Delete: .* \(\+1 earlier change\)$/);
});

test('a failure nothing else reports is kept to be shown, until it is dismissed', () => {
  reportProblem(new DOMException('Connection to Indexed Database server lost', 'UnknownError'));
  expect(getState().problem).toBe('Connection to Indexed Database server lost');
  reportProblem(undefined);
  expect(getState().problem).toBe('undefined');
  dismissProblem();
  expect(getState().problem).toBeUndefined();
});

test('settings persist and reload', async () => {
  await updateSettings(withGame(getState().settings, 'Stud'));
  await loadState();
  expect(getState().settings.games).toContain('Stud');
  expect(getState().sync.syncing).toBe(false);
  expect(getState().sync.pending).toBe(3);
});
