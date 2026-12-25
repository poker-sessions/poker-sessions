// Importer interface, dedupe keys, and the importer for this app's own CSV export.
// Poker Manager and Poker Bankroll Tracker are in apps.ts; the list the app checks is in registry.ts.
import { CSV_FIELDS, csvPlain } from '../export';
import { parseMoney } from '../model/money';
import { newId, totalBuyIn, type Session, type SourceApp } from '../model/session';
import { nowIso, toLocalIso } from '../model/time';
import { column, lineOf, normalizeGame, parseDateTime, parseStakes, type DateOrder, type Table } from './parse';

export interface ImportOptions {
  dateOrder: DateOrder;
  currency: string; // used when the file has no currency column
}

export interface ImportResult {
  sessions: Session[];
  skipped: { row: number; reason: string }[]; // row = line number in the file
  warnings: string[];
}

export interface Importer {
  id: SourceApp;
  label: string;
  /** 0..1: how sure this importer is that the table is its format. */
  sniff(t: Table): number;
  /** Values that show whether dates are day-first or month-first. */
  dateSamples(t: Table): string[];
  /** True when the file says nothing about currency, so the user picks one. */
  needsCurrency(t: Table): boolean;
  parse(t: Table, o: ImportOptions): ImportResult;
}

// ---- Dedupe key: the same session imported twice gets the same key.

function fnv1a(str: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

export function importKey(app: SourceApp, s: Pick<Session, 'start' | 'location' | 'buyIns' | 'cashOut'>): string {
  const raw = [app, Math.floor(Date.parse(s.start) / 60000), s.location.trim().toLowerCase(), totalBuyIn(s), s.cashOut ?? ''].join('|');
  return fnv1a(raw, 0x811c9dc5) + fnv1a(raw, 0x2b8f3a1d);
}

/**
 * Drops sessions already on the device (deleted ones included, so a deleted session stays deleted) and repeats in the
 * file. Already there: the same dedupe key, or the same id (this app's own CSV carries the ids).
 */
export function splitNew(incoming: Session[], existing: Session[]): { fresh: Session[]; duplicates: number } {
  const keys = new Set(existing.map((s) => s.source.key).filter(Boolean));
  const ids = new Set(existing.map((s) => s.id));
  const fresh: Session[] = [];
  for (const s of incoming) {
    if (ids.has(s.id) || (s.source.key && keys.has(s.source.key))) continue;
    ids.add(s.id);
    if (s.source.key) keys.add(s.source.key);
    fresh.push(s);
  }
  return { fresh, duplicates: incoming.length - fresh.length };
}

/** A new imported session with its dedupe key. `id` only where the file carries the app's own ids. */
export function importedSession(app: SourceApp, fields: Omit<Session, 'id' | 'source' | 'createdAt' | 'updatedAt'>, id = newId()): Session {
  const now = nowIso();
  return { id, ...fields, source: { app, key: importKey(app, fields) }, createdAt: now, updatedAt: now };
}

/** An id as the app makes them, or close to it: it becomes part of the session's address ("#/session/<id>"). */
const OWN_ID = /^[\w-]{1,64}$/;

// ---- This app's own CSV export (round trip; also a template for the other importers)

export const ownCsv: Importer = {
  id: 'csv',
  label: 'Poker Sessions CSV',
  sniff: (t) => (['id', 'start', 'buy_ins', 'cash_out', 'currency'].every((h) => column(t.headers, h) >= 0) ? 1 : 0),
  dateSamples: (t) => t.rows.map((r) => r[column(t.headers, 'start')] ?? ''),
  needsCurrency: () => false,
  parse(t, o) {
    const c = Object.fromEntries(CSV_FIELDS.map((f) => [f, column(t.headers, f)]));
    const get = (r: string[], f: string) => (c[f] >= 0 ? csvPlain((r[c[f]] ?? '').trim()) : '');
    const out: ImportResult = { sessions: [], skipped: [], warnings: [] };
    t.rows.forEach((r, i) => {
      const line = lineOf(t, i);
      const start = parseDateTime(get(r, 'start'), o.dateOrder);
      const end = parseDateTime(get(r, 'end'), o.dateOrder);
      const cashOut = parseMoney(get(r, 'cash_out'));
      const buyIns = get(r, 'buy_ins').split('+').map((x) => parseMoney(x)).filter((x): x is number => x !== null);
      if (!start) return out.skipped.push({ row: line, reason: 'no start time' });
      if (cashOut === null) return out.skipped.push({ row: line, reason: 'no cash-out' });
      if (!buyIns.length) return out.skipped.push({ row: line, reason: 'no buy-in' });
      const at = toLocalIso(start);
      const sb = parseMoney(get(r, 'sb')), bb = parseMoney(get(r, 'bb')), third = parseMoney(get(r, 'third_blind'));
      // The session keeps the id it was exported with, so a file read back where it came from adds nothing.
      const id = get(r, 'id');
      out.sessions.push(importedSession('csv', {
        start: at,
        end: end ? toLocalIso(end) : undefined,
        breakMinutes: Number(get(r, 'break_minutes')) || undefined,
        location: get(r, 'location'),
        game: normalizeGame(get(r, 'game')) || 'NLHE',
        blinds: sb && bb ? { sb, bb, ...(third ? { third } : {}) } : parseStakes(get(r, 'stakes')) ?? undefined,
        buyIns: buyIns.map((amount) => ({ amount, at })),
        cashOut,
        expenses: parseMoney(get(r, 'expenses')) || undefined,
        currency: get(r, 'currency').toUpperCase() || o.currency,
        notes: get(r, 'notes') || undefined,
      }, OWN_ID.test(id) ? id : undefined));
    });
    return out;
  },
};
