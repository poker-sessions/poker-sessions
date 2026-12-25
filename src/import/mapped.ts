// Import from any CSV by matching its columns to session fields. The app guesses the match from the headers and
// the user adjusts it. For files no dedicated importer knows (those are in apps.ts and importers.ts).
import { parseMoney } from '../model/money';
import type { SourceApp } from '../model/session';
import { knownCurrencyCodes } from '../model/settings';
import { toLocalIso } from '../model/time';
import { importedSession, type ImportResult, type Importer } from './importers';
import { lineOf, normalizeGame, parseDateTime, parseStakes, type Table } from './parse';

export type Role =
  | 'start' | 'startTime' | 'end' | 'endTime' | 'duration' | 'breakMinutes'
  | 'location' | 'game' | 'kind' | 'stakes' | 'sb' | 'bb' | 'third'
  | 'buyIn' | 'cashOut' | 'profit' | 'expenses' | 'currency' | 'notes';

export type Mapping = Partial<Record<Role, number>>; // role → column index

export const ROLES: { role: Role; label: string; main?: boolean; synonyms: string[] }[] = [
  { role: 'start', label: 'Date / start', main: true, synonyms: ['start', 'startdate', 'starttime date', 'started', 'begin', 'date', 'datetime', 'sessionstart', 'sessiondate', 'day'] },
  { role: 'startTime', label: 'Start time (if separate)', synonyms: ['starttime', 'timein', 'from', 'starthour'] },
  { role: 'end', label: 'End date / time', main: true, synonyms: ['end', 'enddate', 'ended', 'finish', 'finished', 'sessionend', 'stop'] },
  { role: 'endTime', label: 'End time (if separate)', synonyms: ['endtime', 'timeout', 'to', 'endhour', 'finishtime'] },
  { role: 'duration', label: 'Duration', main: true, synonyms: ['duration', 'length', 'hours', 'hoursplayed', 'time', 'timeplayed', 'minutes', 'mins', 'playtime'] },
  { role: 'breakMinutes', label: 'Breaks', synonyms: ['break', 'breaks', 'breaktime', 'breakminutes', 'pause'] },
  { role: 'location', label: 'Location', main: true, synonyms: ['location', 'casino', 'venue', 'place', 'room', 'cardroom', 'club', 'site', 'where', 'locationname'] },
  { role: 'game', label: 'Game', main: true, synonyms: ['game', 'gametype', 'variant', 'gamename', 'limitgame', 'pokergame'] },
  { role: 'kind', label: 'Session type (cash / tournament)', synonyms: ['type', 'sessiontype', 'kind', 'format', 'category', 'cashortournament'] },
  { role: 'stakes', label: 'Stakes (e.g. 1/3)', main: true, synonyms: ['stakes', 'stake', 'blinds', 'level', 'limits', 'blindlevel'] },
  { role: 'sb', label: 'Small blind', synonyms: ['sb', 'smallblind'] },
  { role: 'bb', label: 'Big blind', synonyms: ['bb', 'bigblind'] },
  { role: 'third', label: 'Third blind / straddle', synonyms: ['thirdblind', '3rdblind', 'straddle'] },
  { role: 'buyIn', label: 'Buy-in (total)', main: true, synonyms: ['buyin', 'buyins', 'totalbuyin', 'buyintotal', 'invested', 'in', 'amountin', 'cost'] },
  { role: 'cashOut', label: 'Cash-out', main: true, synonyms: ['cashout', 'cashedout', 'out', 'amountout', 'stackout', 'endingstack', 'cashoutamount'] },
  { role: 'profit', label: 'Result / profit', main: true, synonyms: ['profit', 'result', 'net', 'netresult', 'winloss', 'winnings', 'won', 'pl', 'profitloss', 'netwon', 'gain'] },
  { role: 'expenses', label: 'Tips / expenses', synonyms: ['expenses', 'expense', 'tips', 'tip', 'dealertips', 'tokes', 'fees', 'costs'] },
  { role: 'currency', label: 'Currency', synonyms: ['currency', 'cur', 'ccy', 'devise', 'waehrung'] },
  { role: 'notes', label: 'Notes', synonyms: ['notes', 'note', 'comment', 'comments', 'memo', 'description'] },
];

const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/g, '');

/** First pass: exact header matches. Second pass: a header starting with a synonym ("Buy In (€)", "Cash Out Amount"). */
export function guessMapping(headers: string[]): Mapping {
  const hs = headers.map(norm);
  const used = new Set<number>();
  const m: Mapping = {};
  for (const exact of [true, false]) {
    for (const { role, synonyms } of ROLES) {
      if (m[role] !== undefined) continue;
      const i = hs.findIndex((h, i) => !used.has(i) && h && synonyms.some((s) => (exact ? h === s : s.length >= 4 && h.startsWith(s))));
      if (i >= 0) {
        m[role] = i;
        used.add(i);
      }
    }
  }
  return m;
}

/** What is missing before an import can run (empty when ready). */
export function mappingProblems(m: Mapping): string[] {
  const p: string[] = [];
  if (m.start === undefined) p.push('Pick the date column.');
  const amounts = [m.buyIn, m.cashOut, m.profit].filter((x) => x !== undefined).length;
  if (amounts < 1) p.push('Pick at least the result column, or buy-in and cash-out.');
  return p;
}

const SYMBOLS: Record<string, string> = { '€': 'EUR', '£': 'GBP', '$': 'USD', '¥': 'JPY', '₹': 'INR' };
const COMMON = ['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'AUD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'JPY'];

/** A currency code from a cell or header: "EUR", "eur", "€", "$250". Only real ISO codes count ("NET" does not). */
export function currencyFrom(text: string): string | null {
  const t = text.trim();
  const known = knownCurrencyCodes();
  if (/^[A-Za-z]{3}$/.test(t) && (known.length ? known : COMMON).includes(t.toUpperCase())) return t.toUpperCase();
  for (const [sym, code] of Object.entries(SYMBOLS)) if (t.includes(sym)) return code;
  const iso = new RegExp(`\\b(${COMMON.join('|')})\\b`).exec(t.toUpperCase());
  return iso ? iso[1] : null;
}

/** The currency the money columns show (header "Profit (€)" or "Result (EUR)", or cells "€250"), if any. */
export function detectCurrency(t: Table, m: Mapping): string | null {
  const cols = [m.buyIn, m.cashOut, m.profit].filter((x): x is number => x !== undefined);
  for (const c of cols) {
    const h = t.headers[c];
    const inParens = /\(([^)]*)\)/.exec(h)?.[1];
    const fromHeader = (inParens && currencyFrom(inParens)) || (/[€$£¥₹]/.test(h) ? currencyFrom(h) : null);
    if (fromHeader) return fromHeader;
    for (const r of t.rows.slice(0, 50)) {
      const v = r[c] ?? '';
      if (/[€$£¥₹]/.test(v)) return currencyFrom(v);
    }
  }
  return null;
}

/** Minutes from "4:30", "4h 30m", "270 min", "4.5". Bare numbers are hours unless the column is in minutes. */
export function parseDuration(value: string, unit: 'h' | 'min'): number | null {
  const s = value.trim().toLowerCase();
  if (!s) return null;
  let m = /^(\d+):(\d{2})(?::\d{2})?$/.exec(s);
  if (m) return +m[1] * 60 + +m[2];
  m = /^(?:(\d+(?:[.,]\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?|s)?)?)?$/.exec(s);
  if (m && (m[1] || m[2])) return Math.round(parseFloat((m[1] ?? '0').replace(',', '.')) * 60) + Number(m[2] ?? 0);
  const n = parseFloat(s.replace(',', '.'));
  if (isNaN(n)) return null;
  return Math.round(unit === 'min' ? n : n * 60);
}

/** Minutes or hours for a duration column: from its header, else from its values (a session over 24 means minutes). */
export function durationUnit(header: string, values: string[]): 'h' | 'min' {
  const h = header.toLowerCase();
  if (/min/.test(h)) return 'min';
  if (/hour|hrs|\(h\)|stunden|heures/.test(h)) return 'h';
  return values.some((v) => parseFloat(v.replace(',', '.')) > 24) ? 'min' : 'h';
}

const TOURNAMENT = /tourn|mtt|sng|sit\s*(?:&|and|n)?\s*go|freeroll|satellite|spin/i;
const HAS_TIME = /\d{1,2}[:.]\d{2}/;

/** The same day as `base`, at a time written alone ("23:30", "9:30 PM"); null when `s` is not just a time. */
export function withTime(base: Date, s: string): Date | null {
  const m = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([AaPp]\.?[Mm]\.?)?$/.exec(s.trim());
  if (!m) return null;
  let h = +m[1];
  const ampm = m[4]?.toLowerCase().replace(/\./g, '');
  if (ampm === 'pm' && h < 12) h += 12;
  if (ampm === 'am' && h === 12) h = 0;
  if (h > 23 || +m[2] > 59) return null;
  const d = new Date(base);
  d.setHours(h, +m[2], m[3] ? +m[3] : 0, 0);
  return d;
}

export const SOURCE_LABELS: Record<'pokermanager' | 'pbt' | 'csv', string> = {
  pokermanager: 'Poker Manager',
  pbt: 'Poker Bankroll Tracker',
  csv: 'Other CSV',
};

/** Guesses the source app from the file name. */
export function guessSource(fileName: string): 'pokermanager' | 'pbt' | 'csv' {
  const f = fileName.toLowerCase();
  if (/manager/.test(f)) return 'pokermanager';
  if (/bankroll|pbt/.test(f)) return 'pbt';
  return 'csv';
}

export function mappedImporter(m: Mapping, app: SourceApp, label: string, t: Table): Importer {
  const get = (r: string[], role: Role) => (m[role] !== undefined ? (r[m[role]!] ?? '').trim() : '');
  const unit = m.duration !== undefined ? durationUnit(t.headers[m.duration], t.rows.map((r) => r[m.duration!] ?? '')) : 'h';
  const fileCurrency = detectCurrency(t, m);
  return {
    id: app,
    label,
    sniff: () => 1,
    dateSamples: (tt) => tt.rows.map((r) => get(r, 'start')),
    needsCurrency: () => m.currency === undefined && !fileCurrency,
    parse(tt, o): ImportResult {
      const out: ImportResult = { sessions: [], skipped: [], warnings: [] };
      let rebuilt = 0, assumedNlhe = 0;
      tt.rows.forEach((r, i) => {
        const line = lineOf(tt, i);
        const kind = get(r, 'kind');
        const rawGame = get(r, 'game');
        if (TOURNAMENT.test(kind) || TOURNAMENT.test(rawGame)) return out.skipped.push({ row: line, reason: 'tournament (cash games only)' });

        const startRaw = get(r, 'start');
        let start = parseDateTime(startRaw, o.dateOrder);
        if (!start) return out.skipped.push({ row: line, reason: startRaw ? `date not readable: "${startRaw}"` : 'no date' });
        if (get(r, 'startTime')) start = withTime(start, get(r, 'startTime')) ?? start;

        // End: a full date-time, a time only (same day as the start), or a date column plus an end-time column.
        const endRaw = get(r, 'end');
        const endTimeRaw = get(r, 'endTime');
        let end: Date | null = null;
        if (endRaw) {
          end = withTime(start, endRaw);
          if (!end && (HAS_TIME.test(endRaw) || endTimeRaw)) end = parseDateTime(endRaw, o.dateOrder);
          if (end && endTimeRaw) end = withTime(end, endTimeRaw) ?? end;
        } else if (endTimeRaw) {
          end = withTime(start, endTimeRaw);
        }
        if (end && end.getTime() <= start.getTime() && end.getTime() > start.getTime() - 86400_000) {
          end = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1, end.getHours(), end.getMinutes(), end.getSeconds()); // ended after midnight
        }
        if (!end) {
          const minutes = parseDuration(get(r, 'duration'), unit);
          if (minutes) end = new Date(start.getTime() + minutes * 60000);
        }

        const buyInParts = get(r, 'buyIn').split('+').map((x) => parseMoney(x)).filter((x): x is number => x !== null);
        let buyIn: number | null = buyInParts.length ? buyInParts.reduce((a, b) => a + b, 0) : null;
        let cashOut = parseMoney(get(r, 'cashOut'));
        const result = parseMoney(get(r, 'profit'));
        if (buyIn === null && cashOut === null && result === null) return out.skipped.push({ row: line, reason: 'no amounts' });
        if (cashOut === null && buyIn !== null && result !== null) cashOut = buyIn + result;
        if (buyIn === null && cashOut !== null && result !== null) buyIn = cashOut - result;
        if (buyIn === null || cashOut === null) {
          if (result === null) return out.skipped.push({ row: line, reason: 'needs a result, or both buy-in and cash-out' });
          buyIn = Math.max(0, -result);
          cashOut = Math.max(0, result);
          rebuilt++;
        }
        if (buyIn < 0 || cashOut < 0) {
          // The result and the amounts disagree; keep the result.
          const p = cashOut - buyIn;
          [buyIn, cashOut] = [Math.max(0, -p), Math.max(0, p)];
          rebuilt++;
        }

        let blinds = parseStakes(get(r, 'stakes')) ?? undefined;
        if (!blinds) {
          const sb = parseMoney(get(r, 'sb')), bb = parseMoney(get(r, 'bb')), third = parseMoney(get(r, 'third'));
          if (sb && bb) blinds = { sb, bb, ...(third ? { third } : {}) };
        }
        if (!blinds && /\d/.test(rawGame)) blinds = parseStakes(rawGame) ?? undefined; // "NLH 1/2" in the game column
        let game = normalizeGame(rawGame.replace(/[$€£]?\d+(?:[.,]\d+)?(?:\s*[/-]\s*[$€£]?\d+(?:[.,]\d+)?)+/g, ' ').replace(/\s+/g, ' ').trim());
        if (!game) {
          game = 'NLHE';
          assumedNlhe++;
        }

        const at = toLocalIso(start);
        out.sessions.push(importedSession(app, {
          start: at,
          end: end ? toLocalIso(end) : undefined,
          breakMinutes: parseDuration(get(r, 'breakMinutes'), 'min') || undefined,
          location: get(r, 'location'),
          game,
          blinds,
          buyIns: [{ amount: buyIn, at }],
          cashOut,
          expenses: Math.abs(parseMoney(get(r, 'expenses')) ?? 0) || undefined, // a cost, also where the file writes it as "-10"
          currency: currencyFrom(get(r, 'currency')) ?? fileCurrency ?? o.currency,
          notes: get(r, 'notes') || undefined,
        }));
      });
      if (rebuilt) out.warnings.push(`${rebuilt} rows had only a result: buy-in and cash-out were set from it, before any expenses.`);
      if (assumedNlhe) out.warnings.push(`${assumedNlhe} rows had no game: set to NLHE.`);
      const noEnd = out.sessions.filter((s) => !s.end).length;
      if (noEnd) out.warnings.push(`${noEnd} sessions have no end time or duration, so they count 0 hours.`);
      return out;
    },
  };
}
