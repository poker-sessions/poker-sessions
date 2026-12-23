import 'fake-indexeddb/auto';
import { expect, test } from 'vitest';
import { importedSession, splitNew } from '../src/import/importers';
import { locationCounts, mergeTarget } from '../src/model/locations';
import { deleteSession, getState, loadState, renameLocation, saveSessions, setLastUsed } from '../src/state';
import * as db from '../src/store/db';
import { mk } from './helpers';

test('locationCounts ignores deleted sessions and empty names, sorted A to Z', () => {
  const list = [mk({ location: 'zebra room' }), mk({ location: 'Club 52' }), mk({ location: 'zebra room' }), mk({ location: '' }), mk({ location: 'Old', deleted: true })];
  expect(locationCounts(list)).toEqual([{ name: 'Club 52', sessions: 1 }, { name: 'zebra room', sessions: 2 }]);
});

test('mergeTarget finds another location by name, never the one being renamed', () => {
  const all = [{ name: 'Club 52', sessions: 3 }, { name: 'Club 52 Nord', sessions: 10 }];
  expect(mergeTarget(all, 'Club 52', ' club 52 nord ')?.name).toBe('Club 52 Nord');
  expect(mergeTarget(all, 'Club 52', 'CLUB 52')).toBeUndefined(); // only fixes the capitals
  expect(mergeTarget(all, 'Club 52', 'Somewhere new')).toBeUndefined();
  expect(mergeTarget(all, 'Club 52', '')).toBeUndefined();
});

test('renameLocation merges two names, keeps import keys and is backed up as one change', async () => {
  await loadState();
  const { id: _i, source: _s, createdAt: _c, updatedAt: _u, ...fields } = mk({ location: 'Club 52' });
  const imported = importedSession('pbt', fields);
  const other = mk({ location: 'Club 52 Nord' });
  const gone = mk({ location: 'Club 52' });
  await saveSessions([imported, other, gone], 'setup');
  await deleteSession(gone);
  await setLastUsed({ location: 'Club 52', game: 'NLHE', currency: 'GBP' });
  const seq = getState().sync.seq;

  expect(await renameLocation('Club 52', 'Club 52 Nord')).toBe(1);
  expect(locationCounts(await db.allSessions())).toEqual([{ name: 'Club 52 Nord', sessions: 2 }]);
  expect(getState().sync.seq).toBe(seq + 1);
  expect(getState().sync.message).toMatch(/^Rename location Club 52 to Club 52 Nord in 1 session /);
  expect(getState().lastUsed?.location).toBe('Club 52 Nord');
  // The same export imported again still counts as a duplicate, although its rows say "Club 52".
  expect(splitNew([importedSession('pbt', fields)], getState().sessions)).toMatchObject({ fresh: [], duplicates: 1 });
  expect(await renameLocation('Nowhere', 'X')).toBe(0);
  expect(getState().sync.seq).toBe(seq + 1);
});
