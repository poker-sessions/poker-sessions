import { describe, expect, test } from 'vitest';
import { amountToInput, formatMoney, parseMoney, plainSigned } from '../src/model/money';
import {
  alignBuyIns, durationMinutes, endIfCashedOut, formatStakes, profit, runningProblems, runningSession, stakesLabel, touch, validate,
} from '../src/model/session';
import { DEFAULT_SETTINGS, mergeSettings, parseHandsPerHour, withCurrency, withGame, withGameRenamed } from '../src/model/settings';
import {
  formatDate, formatDay, formatTime, fromInputValue, formatDuration, monthKey, monthsAgo, onDeviceClock, toInputValue, toLocalIso, wallDay, yearKey,
} from '../src/model/time';
import { parseBackup, serializeBackup } from '../src/model/backup';
import { mk } from './helpers';
import { coloredMoney, coloredRate, formatRate } from '../src/ui/util';

describe('parseMoney', () => {
  test.each([
    ['250', 25000],
    ['250.5', 25050],
    ['250,50', 25050],
    ['1,234.50', 123450],
    ['1.234,50', 123450],
    ['1,234', 123400],
    ['1.234.567', 123456700],
    ["1'234.50", 123450],
    ['€ 45', 4500],
    ['$1,000', 100000],
    ['-45', -4500],
    ['€-45', -4500],
    ['(45)', -4500],
    ['0.5', 50],
    ['0,25', 25],
    ['12.345,6', 1234560],
    ['0', 0],
  ])('%s → %i cents', (input, cents) => expect(parseMoney(input)).toBe(cents));

  test.each(['', '   ', 'abc', '€'])('%j → null', (input) => expect(parseMoney(input)).toBeNull());

  test('numbers', () => {
    expect(parseMoney(12.5)).toBe(1250);
    expect(parseMoney(NaN)).toBeNull();
  });
});

describe('money formatting', () => {
  test('amountToInput', () => {
    expect(amountToInput(25000)).toBe('250');
    expect(amountToInput(25050)).toBe('250.50');
  });
  test('formatMoney', () => {
    expect(formatMoney(25000, 'EUR')).toMatch(/€/);
    expect(formatMoney(25000, 'EUR')).toMatch(/250/);
    expect(formatMoney(25000, 'EUR')).not.toMatch(/\.00|,00/);
    expect(formatMoney(-4550, 'GBP')).toMatch(/^−.*45[.,]50/);
    expect(coloredMoney(-4550, 'GBP')).toBe(formatMoney(4550, 'GBP')); // red already says it is a loss
    expect([formatRate(5), formatRate(-1.52), formatRate(-0.01), coloredRate(-140.4)]).toEqual(['5.0', '−1.5', '0.0', '140']);
    expect(formatMoney(100, 'CHF')).toMatch(/CHF/);
  });
  test('plainSigned', () => {
    expect(plainSigned(24500)).toBe('+245.00');
    expect(plainSigned(-3000)).toBe('-30.00');
  });
});

describe('session', () => {
  test('formatStakes', () => {
    expect(formatStakes({ sb: 100, bb: 300 })).toBe('1/3');
    expect(formatStakes({ sb: 100, bb: 300, third: 600 })).toBe('1/3/6');
    expect(formatStakes({ sb: 50, bb: 100 })).toBe('0.5/1');
    expect(formatStakes({ sb: 25, bb: 50 })).toBe('0.25/0.5');
    expect(formatStakes(undefined)).toBe('?');
    expect(stakesLabel({ blinds: { sb: 100, bb: 300 }, game: 'PLO' })).toBe('1/3 PLO');
    expect(stakesLabel({ game: 'NLHE' })).toBe('NLHE, stakes unknown');
  });
  test('profit counts every rebuy, and the expenses', () => {
    const s = mk({
      buyIns: [
        { amount: 30000, at: '2026-12-01T20:00:00+01:00' },
        { amount: 30000, at: '2026-12-01T22:00:00+01:00' },
      ],
      cashOut: 100000,
      expenses: 1500,
    });
    expect(profit(s)).toBe(38500);
    expect(profit(mk({ cashOut: undefined }))).toBeUndefined();
  });
  test('duration minus breaks; running sessions count to now', () => {
    expect(durationMinutes(mk({ breakMinutes: 30 }))).toBe(210);
    const running = mk({ end: undefined, cashOut: undefined });
    expect(durationMinutes(running, new Date('2026-12-01T21:30:00+01:00'))).toBe(90);
  });
  test('validate', () => {
    expect(validate(mk())).toEqual([]);
    expect(validate(mk({ buyIns: [] }))).toHaveLength(1);
    expect(validate(mk({ end: '2026-12-01T19:00:00+01:00' }))).toHaveLength(1);
    expect(validate(mk({ expenses: -500 }))).toEqual(['Tips and expenses cannot be negative.']);
  });
  test('an end time still to come is refused: it would count hours that were not played', () => {
    const s = mk(); // ends at midnight
    expect(validate(s, new Date('2026-12-02T00:00:00+01:00'))).toEqual([]);
    expect(validate(s, new Date('2026-12-01T23:59:00+01:00'))).toEqual(['The end time is in the future.']);
    expect(validate(mk({ end: undefined, cashOut: undefined }), new Date('2026-12-01T21:00:00+01:00'))).toEqual([]);
  });
  test('a saved change is stamped now, and always later than the version before it', () => {
    const now = new Date('2026-12-20T20:00:00.400+01:00');
    const stamp = (updatedAt: string) => touch(mk({ updatedAt }), now).updatedAt;
    expect(stamp('2026-12-19T08:00:00+01:00')).toBe('2026-12-20T20:00:00+01:00');
    expect(stamp('2026-12-20T20:00:00+01:00')).toBe('2026-12-20T20:00:01+01:00'); // saved twice within one second
    expect(stamp('2026-12-20T20:05:00+01:00')).toBe('2026-12-20T20:05:01+01:00'); // the other device's clock is ahead
  });
  test('the running session is the one started last, should there be two', () => {
    const early = mk({ end: undefined, cashOut: undefined });
    const late = mk({ start: '2026-12-03T20:00:00+01:00', end: undefined, cashOut: undefined });
    expect(runningSession([early, late, mk()])).toBe(late);
    expect(runningSession([mk(), { ...late, deleted: true }])).toBeUndefined();
  });
  test('a moved start takes the first buy-in along, and rebuys that would be before it', () => {
    const rebuys = [
      { amount: 30000, at: '2026-12-01T20:00:00+01:00' },
      { amount: 20000, at: '2026-12-01T20:40:00+01:00' },
      { amount: 10000, at: '2026-12-01T22:00:00+01:00' },
    ];
    const earlier = alignBuyIns(mk({ start: '2026-12-01T19:15:00+01:00', buyIns: rebuys }));
    expect(earlier.buyIns.map((b) => b.at)).toEqual(['2026-12-01T19:15:00+01:00', rebuys[1].at, rebuys[2].at]);
    const later = alignBuyIns(mk({ start: '2026-12-01T21:00:00+01:00', buyIns: rebuys }));
    expect(later.buyIns.map((b) => b.at)).toEqual(['2026-12-01T21:00:00+01:00', '2026-12-01T21:00:00+01:00', rebuys[2].at]);
    expect(later.buyIns.map((b) => b.amount)).toEqual([30000, 20000, 10000]);
  });
  test('editing a running session: a cash-out ends it now, or at the end time entered', () => {
    const running = mk({ end: undefined, cashOut: undefined });
    const now = '2026-12-01T23:10:00+01:00';
    expect(endIfCashedOut(running, now)).toBe(running);
    const ended = endIfCashedOut({ ...running, cashOut: 50000 }, now);
    expect(ended.end).toBe(now);
    expect(durationMinutes(ended)).toBe(190);
    expect(endIfCashedOut({ ...running, cashOut: 50000, end: '2026-12-01T22:00:00+01:00' }, now).end).toBe('2026-12-01T22:00:00+01:00');
  });
  test('editing a running session: no start in the future, no end time without a cash-out', () => {
    const running = mk({ end: undefined, cashOut: undefined });
    const now = new Date('2026-12-01T21:00:00+01:00');
    expect(runningProblems(running, now)).toEqual([]);
    expect(runningProblems({ ...running, start: '2026-12-01T18:00:00+01:00' }, now)).toEqual([]);
    expect(runningProblems({ ...running, start: '2026-12-01T21:01:00+01:00' }, now)).toEqual(['The start time is in the future.']);
    expect(runningProblems({ ...running, end: '2026-12-01T20:30:00+01:00' }, now)).toHaveLength(1);
    expect(runningProblems({ ...running, end: '2026-12-01T20:30:00+01:00', cashOut: 0 }, now)).toEqual([]);
  });
});

describe('time', () => {
  test('local ISO keeps the offset', () => {
    expect(toLocalIso(new Date('2026-12-19T20:30:00Z'))).toBe('2026-12-19T21:30:00+01:00');
    expect(toLocalIso(new Date('2026-07-01T20:30:00Z'))).toBe('2026-07-01T22:30:00+02:00');
  });
  test('datetime-local round trip', () => {
    expect(toInputValue('2026-12-19T21:30:00+01:00')).toBe('2026-12-19T21:30');
    expect(fromInputValue('2026-12-19T21:30')).toBe('2026-12-19T21:30:00+01:00');
    expect(fromInputValue('')).toBeUndefined();
  });
  test('the hour played twice when the clocks go back counts', () => {
    const night = (start: string, end: string) => durationMinutes(mk({ start, end }));
    expect(night('2026-10-24T22:00:00+02:00', '2026-10-25T04:00:00+01:00')).toBe(420); // 22:00 to 04:00 is 7 hours
    expect(night('2026-03-28T22:00:00+01:00', '2026-03-29T04:00:00+02:00')).toBe(300); // and 5 in spring
  });
  test('a typed time in the hour that comes twice is the later one, unless that is still to come', () => {
    expect(fromInputValue('2026-10-25T02:30', { now: new Date('2026-10-25T02:50:00+02:00') })).toBe('2026-10-25T02:30:00+02:00');
    expect(fromInputValue('2026-10-25T02:30', { now: new Date('2026-10-25T02:50:00+01:00') })).toBe('2026-10-25T02:30:00+01:00');
    expect(fromInputValue('2026-10-25T01:59', { now: new Date('2026-11-01T12:00:00Z') })).toBe('2026-10-25T01:59:00+02:00');
    expect(fromInputValue('2026-10-25T03:00', { now: new Date('2026-11-01T12:00:00Z') })).toBe('2026-10-25T03:00:00+01:00');
  });
  // The tests run on a Paris clock. Las Vegas is 9 hours behind: 21:00 on 31 July there is 06:00 on 1 August here.
  const vegas = '2026-07-31T21:00:00-07:00';
  test('a session played in another time zone is shown at the clock of its table, not converted to the device', () => {
    expect(toInputValue(vegas)).toBe('2026-07-31T21:00');
    expect([wallDay(vegas), monthKey(vegas), yearKey(vegas)]).toEqual(['2026-07-31', '2026-07', '2026']);
    expect(formatDay(vegas)).toMatch(/31/);
    expect(formatDate(vegas)).not.toMatch(/Aug|^Sat/); // 31 July was a Friday
    expect(formatTime(vegas)).toMatch(/^(0?9|21):00/);
    expect(new Date(onDeviceClock(vegas)).getHours()).toBe(21); // on a chart: where 21:00 on 31 July is on this clock
    expect(formatTime('2026-12-19T21:30:00Z')).toMatch(/^(0?9|21):30/);
    // What was written here reads the same as before.
    expect(toInputValue('2026-12-19T21:30:00+01:00')).toBe('2026-12-19T21:30');
    expect(onDeviceClock('2026-12-19T21:30:00+01:00')).toBe(Date.parse('2026-12-19T21:30:00+01:00'));
  });
  test('a time typed for a session played elsewhere stays on that table\'s clock; one played here follows the clock here', () => {
    expect(fromInputValue('2026-07-31T21:30', { like: vegas })).toBe('2026-07-31T21:30:00-07:00');
    expect(fromInputValue('2026-08-01T03:10', { like: vegas })).toBe('2026-08-01T03:10:00-07:00'); // the end, past midnight there
    expect(fromInputValue('2026-12-19T23:00', { like: '2026-12-19T20:00:00+00:00' })).toBe('2026-12-19T23:00:00+00:00'); // London
    // Played here: the device knows the offset, also when the time moves across a clock change.
    expect(fromInputValue('2026-12-19T23:00', { like: '2026-12-19T20:00:00+01:00' })).toBe('2026-12-19T23:00:00+01:00');
    expect(fromInputValue('2026-07-19T23:00', { like: '2026-12-19T20:00:00+01:00' })).toBe('2026-07-19T23:00:00+02:00');
    expect(fromInputValue('2026-10-25T04:00', { like: '2026-10-24T22:00:00+02:00' })).toBe('2026-10-25T04:00:00+01:00');
  });
  test('formatDuration', () => {
    expect(formatDuration(245)).toBe('4h 05m');
    expect(formatDuration(40)).toBe('40m');
    expect(formatDuration(119.7)).toBe('2h 00m');
  });
});

test('monthsAgo: midnight, clamped to the end of a shorter month', () => {
  expect(toLocalIso(monthsAgo(3, new Date(2026, 11, 24, 15, 30)))).toBe('2026-09-24T00:00:00+02:00');
  expect(toLocalIso(monthsAgo(3, new Date(2026, 1, 10)))).toBe('2025-11-10T00:00:00+01:00');
  expect(toLocalIso(monthsAgo(3, new Date(2026, 4, 31)))).toBe('2026-02-28T00:00:00+01:00');
});

describe('settings', () => {
  test('defaults', () => {
    expect(DEFAULT_SETTINGS.games).toEqual(['NLHE', 'PLO']);
    expect(DEFAULT_SETTINGS.currencies).toEqual(['EUR', 'USD', 'GBP']);
    expect(DEFAULT_SETTINGS.defaultCurrency).toBe('EUR');
    expect(DEFAULT_SETTINGS.handsPerHour).toBe(25);
  });
  test('adding games and currencies', () => {
    const s = withGame(DEFAULT_SETTINGS, 'Short Deck');
    expect(s.games).toEqual(['NLHE', 'PLO', 'Short Deck']);
    expect(withGame(s, 'short deck').games).toHaveLength(3); // case-insensitive duplicate
    const hidden = { ...s, hiddenGames: ['PLO'] };
    expect(withGame(hidden, 'plo').hiddenGames).toEqual([]); // adding again un-hides
    expect(withCurrency(DEFAULT_SETTINGS, 'chf').currencies).toEqual(['EUR', 'USD', 'GBP', 'CHF']);
    expect(withCurrency(DEFAULT_SETTINGS, 'euro')).toBe(DEFAULT_SETTINGS); // not an ISO code
  });
  test('hands per hour', () => {
    expect(parseHandsPerHour(' 30 ')).toBe(30);
    expect(parseHandsPerHour('27,5')).toBe(27.5);
    for (const bad of ['', '0', '-5', 'abc', '5000']) expect(parseHandsPerHour(bad)).toBeNull();
  });
  test('merge: newer wins, lists are unions', () => {
    const a = { ...withGame(DEFAULT_SETTINGS, 'Stud'), defaultCurrency: 'GBP', updatedAt: '2026-12-02T00:00:00Z' };
    const b = { ...withCurrency(DEFAULT_SETTINGS, 'CHF'), updatedAt: '2026-12-01T00:00:00Z' };
    const m = mergeSettings(b, a);
    expect(m.defaultCurrency).toBe('GBP');
    expect(m.games).toContain('Stud');
    expect(m.currencies).toContain('CHF');
  });
  test('a renamed game does not come back under its old name from the other copy of the list', () => {
    const before = { ...withGame(DEFAULT_SETTINGS, 'ShortDeck'), hiddenGames: ['ShortDeck'], updatedAt: '2026-12-01T00:00:00Z' };
    const renamed = { ...withGameRenamed(before, 'ShortDeck', 'Short Deck')!, updatedAt: '2026-12-02T00:00:00Z' };
    expect(renamed).toMatchObject({ games: ['NLHE', 'PLO', 'Short Deck'], hiddenGames: ['Short Deck'], removedGames: ['ShortDeck'] });
    expect(withGameRenamed(before, 'ShortDeck', 'plo')).toBeNull(); // another game has that name
    // This device against the backup written before the rename, and the other device against the backup after it.
    for (const m of [mergeSettings(renamed, before), mergeSettings(before, renamed)]) {
      expect(m.games).toEqual(['NLHE', 'PLO', 'Short Deck']);
      expect(m.removedGames).toEqual(['ShortDeck']);
    }
    // A game the other device added in the meantime is still kept.
    const added = { ...withGame(before, 'Stud'), updatedAt: '2026-12-01T12:00:00Z' };
    expect(mergeSettings(renamed, added).games).toEqual(['NLHE', 'PLO', 'Short Deck', 'Stud']);
    // Adding the old name again is a new decision: it stays, here and after the next merge.
    const again = { ...withGame(renamed, 'ShortDeck'), updatedAt: '2026-12-03T00:00:00Z' };
    expect(again.removedGames).toEqual([]);
    expect(mergeSettings(again, renamed)).toMatchObject({ games: ['NLHE', 'PLO', 'Short Deck', 'ShortDeck'], removedGames: [] });
  });
});

describe('backup file', () => {
  test('round trip, one session per line, stable key order', () => {
    const s1 = mk({ start: '2026-12-03T20:00:00+01:00' });
    const s2 = mk({ start: '2026-12-01T20:00:00+01:00', deleted: false });
    const text = serializeBackup(DEFAULT_SETTINGS, [s1, s2]);
    const back = parseBackup(text);
    expect(back.sessions.map((s) => s.id)).toEqual([s2.id, s1.id]); // sorted by start
    expect(back.sessions[0]).not.toHaveProperty('deleted');
    expect(text.split('\n').filter((l) => l.startsWith('    {'))).toHaveLength(2);
    // Same data with keys in another order serializes identically.
    const shuffled = Object.fromEntries(Object.entries(s1).reverse()) as typeof s1;
    expect(serializeBackup(DEFAULT_SETTINGS, [shuffled, s2])).toBe(text);
  });
  test('a backup from before a setting existed gets its default', () => {
    const { handsPerHour: _h, removedGames: _r, ...old } = DEFAULT_SETTINGS;
    expect(parseBackup(serializeBackup(old as typeof DEFAULT_SETTINGS, [])).settings).toMatchObject({ handsPerHour: 25, removedGames: [] });
  });
  test('rejects other JSON', () => {
    expect(() => parseBackup('{"sessions": []}')).toThrow(/not written by Poker Sessions/);
    expect(() => parseBackup('not json')).toThrow(/not valid JSON/);
  });
  test('one malformed entry rejects the whole file, with the reason', () => {
    const file = (sessions: unknown[], settings: unknown = DEFAULT_SETTINGS) => JSON.stringify({ app: 'poker-sessions', version: 1, settings, sessions });
    const { buyIns: _b, ...noBuyIns } = mk({ id: 'broken' });
    expect(() => parseBackup(file([mk(), noBuyIns]))).toThrow('session 2 (id broken): the buy-ins are missing or not amounts');
    expect(() => parseBackup(file([{ ...mk(), location: { type: 'img', props: { src: 'x' } } }]))).toThrow(/the location is not text/);
    expect(() => parseBackup(file([{ ...mk(), cashOut: '700' }]))).toThrow(/the cash-out is not an amount/);
    expect(() => parseBackup(file([{ ...mk(), updatedAt: 'soon' }]))).toThrow(/saved-at times/);
    expect(() => parseBackup(file([{ ...mk(), start: 'Dec 19, 2026 21:30' }]))).toThrow(/the start time is missing or unreadable/);
    expect(() => parseBackup(file([{ ...mk(), buyIns: [{ amount: 30000, at: 'in the evening' }] }]))).toThrow(/a buy-in has no readable time/);
    expect(() => parseBackup(file([{ ...mk(), tags: ['a', 1] }]))).toThrow(/tags/);
    expect(() => parseBackup(file([null]))).toThrow('session 1: it is not a session');
    expect(() => parseBackup(file([], { ...DEFAULT_SETTINGS, games: 'NLHE' }))).toThrow(/settings: games is not a list/);
    expect(() => parseBackup(file([], ['EUR']))).toThrow(/settings/);
  });
  test('fields from a newer version, and missing optional ones, are fine', () => {
    const { end: _e, cashOut: _c, blinds: _bl, ...running } = mk();
    const text = JSON.stringify({ app: 'poker-sessions', version: 1, settings: { ...DEFAULT_SETTINGS, alsoNew: true }, sessions: [{ ...mk(), somethingNew: 1 }, running] });
    expect(parseBackup(text).sessions).toHaveLength(2);
  });
});
