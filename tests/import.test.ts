import { describe, expect, test } from 'vitest';
import { csvSafe, sessionsCsv } from '../src/export';
import { importKey, splitNew } from '../src/import/importers';
import { detectDateOrder, normalizeGame, parseDateTime, parseStakes, parseTable } from '../src/import/parse';
import { archivePath, prepare, previewImport } from '../src/import/run';
import { serializeBackup } from '../src/model/backup';
import { DEFAULT_SETTINGS } from '../src/model/settings';
import { toLocalIso } from '../src/model/time';
import { mk } from './helpers';

describe('parseTable', () => {
  test('BOM, semicolons, quoted commas and newlines', () => {
    const t = parseTable('﻿Date;Result;Notes\n13/02/2024;"1.234,50";"tilt, again\nsecond line"\n\n');
    expect(t.delimiter).toBe(';');
    expect(t.headers).toEqual(['Date', 'Result', 'Notes']);
    expect(t.rows).toEqual([['13/02/2024', '1.234,50', 'tilt, again\nsecond line']]);
  });
  test('tabs', () => {
    expect(parseTable('a\tb\n1\t2\n').rows).toEqual([['1', '2']]);
  });
});

describe('dates', () => {
  test('order detection uses the whole column', () => {
    expect(detectDateOrder(['01/02/2024', '13/02/2024'])).toBe('dmy');
    expect(detectDateOrder(['02/13/2024 9:30 PM'])).toBe('mdy');
    expect(detectDateOrder(['01/02/2024', '03/04/2024'])).toBe('ambiguous');
    expect(detectDateOrder(['2024-02-13 21:00'])).toBe('ymd');
    expect(detectDateOrder(['2025-03-01T20:00:00+01:00'])).toBe('ymd');
    expect(detectDateOrder(['Feb 13, 2024 9:30 PM'])).toBe('ymd');
  });
  test.each([
    ['13/02/2024 21:30', 'dmy', '2024-02-13T21:30:00+01:00'],
    ['02/13/2024 9:30 PM', 'mdy', '2024-02-13T21:30:00+01:00'],
    ['02/13/2024 12:15 AM', 'mdy', '2024-02-13T00:15:00+01:00'],
    ['13.02.24 21:30', 'dmy', '2024-02-13T21:30:00+01:00'],
    ['2024-07-13 21:30:15', 'dmy', '2024-07-13T21:30:15+02:00'],
    ['2024-02-13T21:30:00+01:00', 'mdy', '2024-02-13T21:30:00+01:00'],
    ['Feb 13, 2024 9:30 PM', 'dmy', '2024-02-13T21:30:00+01:00'],
  ] as const)('%s (%s)', (v, order, iso) => {
    expect(toLocalIso(parseDateTime(v, order)!)).toBe(iso);
  });
  test('impossible dates are rejected', () => {
    expect(parseDateTime('31/02/2024', 'dmy')).toBeNull();
    expect(parseDateTime('', 'dmy')).toBeNull();
    expect(parseDateTime('not a date', 'dmy')).toBeNull();
  });
});

describe('stakes and games', () => {
  test.each([
    ['1/3', { sb: 100, bb: 300 }],
    ['1-3', { sb: 100, bb: 300 }],
    ['€1/€3', { sb: 100, bb: 300 }],
    ['1/3/6', { sb: 100, bb: 300, third: 600 }],
    ['0.5/1', { sb: 50, bb: 100 }],
    ['0,5/1', { sb: 50, bb: 100 }],
    ['$1/$2 NLH', { sb: 100, bb: 200 }],
    ['NL 2-5', { sb: 200, bb: 500 }],
  ])('%s', (raw, blinds) => expect(parseStakes(raw)).toEqual(blinds));
  test.each(['', 'abc', '5', '1/2/3/4'])('%j → null', (raw) => expect(parseStakes(raw)).toBeNull());

  test.each([
    ["No Limit Hold'em", 'NLHE'], ['NLH', 'NLHE'], ["Texas Hold'em", 'NLHE'], ['nlhe', 'NLHE'],
    ['Pot Limit Omaha', 'PLO'], ['Omaha', 'PLO'], ['PLO', 'PLO'],
    ['PLO5', 'PLO5'], ["Limit Hold'em", "Limit Hold'em"], ['Short Deck', 'Short Deck'],
  ])('%s → %s', (raw, game) => expect(normalizeGame(raw)).toBe(game));
});

describe('dedupe', () => {
  test('same session, same key; existing and repeated rows are dropped', () => {
    const a = mk();
    const sameSessionOtherId = { ...a, id: 'other' };
    expect(importKey('pbt', a)).toBe(importKey('pbt', sameSessionOtherId));
    expect(importKey('pbt', a)).not.toBe(importKey('pbt', { ...a, cashOut: 1 }));
    const k = (s: ReturnType<typeof mk>) => ({ ...s, source: { app: 'pbt' as const, key: importKey('pbt', s) } });
    const s1 = k(mk({ start: '2026-01-01T20:00:00+01:00' }));
    const s2 = k(mk({ start: '2026-01-02T20:00:00+01:00' }));
    const deletedOnDevice = { ...s1, deleted: true };
    expect(splitNew([s1, s2, { ...s2, id: 'repeat' }], [deletedOnDevice])).toMatchObject({ fresh: [s2], duplicates: 2 });
  });
});

describe('pipeline', () => {
  const sessions = [
    mk({ notes: 'deep, "fun" game', expenses: 1500 }),
    mk({
      start: '2026-12-05T20:00:00+01:00', end: '2026-12-05T23:00:00+01:00', location: 'Club 52', game: 'PLO',
      blinds: { sb: 100, bb: 300, third: 600 },
      buyIns: [{ amount: 50000, at: '2026-12-05T20:00:00+01:00' }, { amount: 25000, at: '2026-12-05T21:00:00+01:00' }],
      cashOut: 0, currency: 'GBP',
    }),
    mk({ cashOut: undefined, end: undefined }), // running: not exported
  ];

  test('own CSV round trip, then re-import adds nothing', () => {
    const p = prepare(sessionsCsv(sessions));
    expect(p.kind).toBe('table');
    if (p.kind !== 'table') return;
    expect(p.importer.id).toBe('csv');
    const pv = previewImport(p, { dateOrder: 'ymd', currency: 'EUR' }, [], DEFAULT_SETTINGS);
    expect(pv.result.skipped).toEqual([]);
    expect(pv.fresh).toHaveLength(2);
    const [a, b] = pv.fresh;
    expect(a).toMatchObject({ start: sessions[0].start, location: 'Casino A', game: 'NLHE', blinds: { sb: 100, bb: 300 }, cashOut: 70000, expenses: 1500, currency: 'EUR', notes: 'deep, "fun" game' });
    expect(b).toMatchObject({ game: 'PLO', blinds: { sb: 100, bb: 300, third: 600 }, cashOut: 0, currency: 'GBP' });
    expect(b.buyIns.map((x) => x.amount)).toEqual([50000, 25000]);
    expect(pv.summary).toMatchObject({ count: 2, minutes: 420, profit: { EUR: 38500, GBP: -75000 } });
    expect(pv.newGames).toEqual([]);

    const again = previewImport(p, { dateOrder: 'ymd', currency: 'EUR' }, pv.fresh, DEFAULT_SETTINGS);
    expect(again).toMatchObject({ fresh: [], duplicates: 2 });
  });

  test('own CSV read back where it was exported adds nothing: the sessions keep their ids', () => {
    const p = prepare(sessionsCsv(sessions));
    if (p.kind !== 'table') throw new Error(p.kind);
    const o = { dateOrder: 'ymd', currency: 'EUR' } as const;
    expect(previewImport(p, o, sessions, DEFAULT_SETTINGS)).toMatchObject({ fresh: [], duplicates: 2 });
    expect(previewImport(p, o, [], DEFAULT_SETTINGS).fresh.map((s) => s.id)).toEqual([sessions[0].id, sessions[1].id]);
    // Also after the location was renamed on the device, and when the session was deleted there.
    const changed = [{ ...sessions[0], location: 'Renamed' }, { ...sessions[1], deleted: true }];
    expect(previewImport(p, o, changed, DEFAULT_SETTINGS).fresh).toEqual([]);
  });

  test('an id that is missing or not one of the app\'s gets a new one', () => {
    const csv = sessionsCsv([mk({ id: '' }), mk({ id: 'a/b', start: '2026-12-05T20:00:00+01:00' }), mk({ id: 'x'.repeat(65), start: '2026-12-06T20:00:00+01:00' })]);
    const p = prepare(csv);
    if (p.kind !== 'table') throw new Error(p.kind);
    const ids = previewImport(p, { dateOrder: 'ymd', currency: 'EUR' }, [], DEFAULT_SETTINGS).fresh.map((s) => s.id);
    expect(ids).toHaveLength(3);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('text a spreadsheet would run as a formula is exported with an apostrophe, and read back without it', () => {
    const tricky = mk({ location: '=HYPERLINK("http://x","club")', game: '@home', notes: '-EV spot, +1 rebuy', cashOut: 0 });
    const csv = sessionsCsv([tricky]);
    const cells = parseTable(csv).rows[0];
    expect(cells).toContain(`'=HYPERLINK("http://x","club")`);
    expect(cells).toContain(`'@home`);
    expect(cells).toContain(`'-EV spot, +1 rebuy`);
    expect(cells).toContain('-300'); // the loss stays a number
    expect([csvSafe('-45.50'), csvSafe('+12'), csvSafe(-45), csvSafe('300+300'), csvSafe('-45 or so')]).toEqual(['-45.50', '+12', -45, '300+300', `'-45 or so`]);

    const p = prepare(csv);
    expect(p.kind).toBe('table');
    if (p.kind !== 'table') return;
    const [back] = previewImport(p, { dateOrder: 'ymd', currency: 'EUR' }, [], DEFAULT_SETTINGS).fresh;
    expect(back).toMatchObject({ location: tricky.location, game: tricky.game, notes: tricky.notes, cashOut: 0 });
  });

  test('backup JSON and unknown files', () => {
    expect(prepare(serializeBackup(DEFAULT_SETTINGS, sessions)).kind).toBe('backup');
    expect(prepare('{"other": true}')).toMatchObject({ kind: 'unknown' });
    const damaged = JSON.stringify({ app: 'poker-sessions', version: 1, sessions: [{ ...sessions[0], buyIns: 'lots' }] });
    expect(prepare(damaged)).toMatchObject({ kind: 'unknown', reason: expect.stringMatching(/session 1 .*buy-ins/) });
    expect(prepare('Date,Buy In,Cash Out\n01/02/2024,100,200\n')).toMatchObject({ kind: 'unmapped' });
    expect(prepare('just one line of text\nand another\n')).toMatchObject({ kind: 'unknown' });
  });

  test('archive path is safe and dated', () => {
    expect(archivePath('pbt', 'My Export (1).csv', new Date('2026-12-19T20:30:05Z'))).toBe('imports/2026-12-19-21-30-05-pbt-My_Export_1_.csv');
  });
});
