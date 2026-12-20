// Reading other apps' exports: tables, dates, stakes, game names.
import Papa from 'papaparse';
import { parseMoney } from '../model/money';
import type { Blinds } from '../model/session';

export interface Table {
  headers: string[];
  rows: string[][];
  delimiter: string;
  firstLine: number; // file line of the header row, so skipped rows can be reported by file line
}

/** CSV/TSV text → table. Strips the byte-order mark; guesses the delimiter (",", ";" in European locales, tab, "|"). */
export function parseTable(text: string, firstLine = 1): Table {
  const r = Papa.parse<string[]>(text.replace(/^﻿/, ''), {
    delimitersToGuess: [',', ';', '\t', '|'],
    skipEmptyLines: 'greedy',
  });
  // Skip title lines above the header, like Poker Bankroll Tracker's "---PBT Bankroll Export---".
  let skip = 0;
  while (skip < r.data.length - 1 && r.data[skip].filter((c) => c.trim()).length < 2) skip++;
  const [headers = [], ...rows] = r.data.slice(skip);
  return { headers: headers.map((h) => h.trim()), rows, delimiter: r.meta.delimiter, firstLine: firstLine + skip };
}

/** File line of a table row (approximate when earlier cells span several lines). */
export const lineOf = (t: Table, rowIndex: number) => t.firstLine + 1 + rowIndex;

/**
 * Some exports hold several tables, each after a line like "=== Games ===" (then Notes, Bankroll...).
 * Returns the sessions table (a section named Games or Sessions, else the first) and the file line it starts on.
 */
export function sessionSection(text: string): { text: string; firstLine: number } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const heads = lines.flatMap((l, i) => {
    const m = /^=== *(.+?) *===\s*$/.exec(l);
    return m ? [{ name: m[1], at: i }] : [];
  });
  if (!heads.length) return { text, firstLine: 1 };
  const pick = heads.find((h) => /game|session/i.test(h.name)) ?? heads[0];
  const next = heads.find((h) => h.at > pick.at);
  return { text: lines.slice(pick.at + 1, next?.at).join('\n'), firstLine: pick.at + 2 };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Index of the first header matching one of the names (case, spaces and punctuation ignored), or -1. */
export function column(headers: string[], ...names: string[]): number {
  const hs = headers.map(norm);
  for (const n of names) {
    const i = hs.indexOf(norm(n));
    if (i >= 0) return i;
  }
  return -1;
}

// ---- Dates

export type DateOrder = 'dmy' | 'mdy' | 'ymd';

const NUMERIC = /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})(?:[ T,]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([AaPp]\.?[Mm]\.?)?)?\s*$/;

/** Day-first or month-first? Decided from every value in the column; 'ambiguous' when no value tells. */
export function detectDateOrder(values: string[]): DateOrder | 'ambiguous' {
  let dmy = false, mdy = false, numeric = 0;
  for (const raw of values) {
    const v = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(v)) return 'ymd';
    const m = NUMERIC.exec(v);
    if (!m) continue;
    numeric++;
    if (m[1].length === 4) return 'ymd';
    if (+m[1] > 12) dmy = true;
    if (+m[2] > 12) mdy = true;
  }
  if (!numeric) return 'ymd'; // no day/month numbers to confuse (textual months): the order does not matter
  return dmy === mdy ? 'ambiguous' : dmy ? 'dmy' : 'mdy';
}

/** Parses "13/02/2024 21:30", "02/13/2024 9:30 PM", "13.02.24", "2024-02-13 21:30", ISO with offset, "Feb 13, 2024 9:30 PM". */
export function parseDateTime(value: string, order: DateOrder): Date | null {
  const v = value.trim();
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(v)) {
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  const m = NUMERIC.exec(v);
  if (m) {
    const [a, b, c] = [m[1], m[2], m[3]].map(Number);
    let [y, mo, d] = m[1].length === 4 || order === 'ymd' ? [a, b, c] : order === 'dmy' ? [c, b, a] : [c, a, b];
    if (y < 100) y += 2000;
    let h = m[4] ? +m[4] : 0;
    const min = m[5] ? +m[5] : 0;
    const s = m[6] ? +m[6] : 0;
    const ampm = m[7]?.toLowerCase().replace(/\./g, '');
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    const date = new Date(y, mo - 1, d, h, min, s);
    const valid = date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d && h < 24 && min < 60;
    return valid ? date : null;
  }
  const t = Date.parse(v); // textual months: "Feb 13, 2024 9:30 PM"
  return isNaN(t) ? null : new Date(t);
}

// ---- Stakes and games

/** "1/3", "1-3", "€1/€3", "1/3/6", "0.5/1", "0,5/1", "$1/$2 NLH", "NL 2-5" → blinds in cents. */
export function parseStakes(raw: string): Blinds | null {
  const s = raw.replace(/[^\d.,/\-\s]/g, ' ').trim();
  if (!s) return null;
  let parts = s.split('/').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) parts = s.split(/\s*-\s*|\s+/).filter(Boolean);
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map((p) => parseMoney(p));
  if (nums.some((n) => n === null || n <= 0)) return null;
  const [sb, bb, third] = nums as number[];
  return third ? { sb, bb, third } : { sb, bb };
}

const NLHE_NAMES = ['nlhe', 'nlh', 'nl', 'nolimit', 'nolimitholdem', 'nolimittexasholdem', 'texasholdemnolimit',
  'holdemnolimit', 'nlholdem', 'nltexasholdem', 'holdem', 'texasholdem', 'texasholdemnl'];
const PLO_NAMES = ['plo', 'plo4', 'potlimitomaha', 'potlimitomahahi', 'omahapotlimit', 'omaha', 'omahahi', 'plohi', 'pothomaha'];

/** Maps clear matches onto NLHE / PLO; anything else (Limit Hold'em, PLO5, Short Deck...) keeps its name. */
export function normalizeGame(raw: string): string {
  const k = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (NLHE_NAMES.includes(k)) return 'NLHE';
  if (PLO_NAMES.includes(k)) return 'PLO';
  return raw.trim();
}
