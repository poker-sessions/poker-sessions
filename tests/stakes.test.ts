import { expect, test } from 'vitest';
import { playedLocations } from '../src/model/locations';
import { lastBuyIn, lastPlayed, playedStakes, stakeKey, stakeLabel } from '../src/model/stakes';
import { mk } from './helpers';

const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}T20:00:00+01:00`;
const at = (n: number, amounts: number[]) => ({ start: day(n), buyIns: amounts.map((amount) => ({ amount, at: day(n) })) });
const b22 = { sb: 200, bb: 200 };

const sessions = [
  mk({ ...at(3, [40000]), location: 'Club 52', blinds: b22 }),
  mk({ ...at(9, [25000]), location: 'Casino A', blinds: b22, currency: 'GBP' }),
  mk({ ...at(7, [50000, 30000]), location: 'Club 52', blinds: b22 }), // 300 is a rebuy
  mk({ ...at(5, [60000]), location: 'Casino A', blinds: b22, game: 'PLO' }),
  mk({ ...at(20, [99900]), location: 'Gone', deleted: true }),
];

test('a stake is game, blinds and currency together; the last one played comes first', () => {
  expect(playedStakes(sessions).map(stakeLabel)).toEqual(['£2/2 NLHE', '€2/2 NLHE', '€2/2 PLO']);
  expect(new Set(playedStakes(sessions).map(stakeKey)).size).toBe(3);
  expect(playedStakes([mk({ blinds: undefined })])).toEqual([]);
});

test('every location is offered once, the last one played first', () => {
  expect(playedLocations([...sessions, mk({ location: '' })])).toEqual(['Casino A', 'Club 52']);
});

test('the buy-in is the first one of the last session at that stake, without its rebuys', () => {
  expect(lastBuyIn(sessions, { game: 'NLHE', blinds: b22, currency: 'EUR' })).toBe(50000);
  expect(lastBuyIn(sessions, { game: 'PLO', blinds: b22, currency: 'EUR' })).toBe(60000);
  expect(lastBuyIn(sessions, { game: 'PLO', blinds: b22, currency: 'GBP' })).toBeUndefined();
});

test('a new session starts from the last one, by date and not by when it was entered', () => {
  expect(lastPlayed(sessions)).toEqual({ location: 'Casino A', stake: { game: 'NLHE', blinds: b22, currency: 'GBP' }, buyIn: 25000 });
  expect(lastPlayed([])).toEqual({ location: '', stake: undefined, buyIn: undefined });
});
