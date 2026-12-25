// Dedicated importers for the user's two previous apps. Written against real exports (Dec 2026).
import { amountToInput, parseMoney } from '../model/money';
import type { BuyIn } from '../model/session';
import { isCurrencyCode } from '../model/settings';
import { endAfter, minutesBetween, toLocalIso } from '../model/time';
import { importedSession, type ImportResult, type Importer } from './importers';
import { column, lineOf, normalizeGame, parseDateTime, parseStakes, type Table } from './parse';

const getter = (t: Table) => (r: string[], name: string) => {
  const i = column(t.headers, name);
  return i >= 0 ? (r[i] ?? '').trim() : '';
};
const has = (t: Table, names: string[]) => names.every((h) => column(t.headers, h) >= 0);
const money = (v: string) => parseMoney(v) ?? 0;

/** "€2/€2" → EUR. Garbled symbols ("�1/�2", "?2/?2") give null. */
export function symbolCurrency(text: string): string | null {
  if (text.includes('€')) return 'EUR';
  if (text.includes('£')) return 'GBP';
  if (text.includes('$')) return 'USD';
  return null;
}

// ---- Poker Manager (Android): sections "=== Games ===", "=== Notes ===", "=== Bankroll ===" ...

const PM_HEADERS = ['Name', 'Buyin', 'Rebuy', 'Cashed Out', 'Profit', 'Start Date', 'End Date', 'Type', 'Blinds'];

/** "1 days 3 hrs 32 min", "26 min 19 sec" → whole minutes. */
export function pausedMinutes(text: string): number {
  const n = (unit: string) => Number(new RegExp(`(\\d+)\\s*${unit}`, 'i').exec(text)?.[1] ?? 0);
  return Math.round(n('day') * 1440 + n('hr') * 60 + n('min') + n('sec') / 60);
}

export const pokerManager: Importer = {
  id: 'pokermanager',
  label: 'Poker Manager',
  sniff: (t) => (has(t, PM_HEADERS) ? 1 : 0),
  dateSamples: (t) => t.rows.map((r) => getter(t)(r, 'Start Date')),
  needsCurrency: () => false,
  parse(t, o): ImportResult {
    const get = getter(t);
    const out: ImportResult = { sessions: [], skipped: [], warnings: [] };

    // The Currency column can be one app-wide setting (the same code on every row, wherever the session was).
    // The blinds carry the real symbol (€2/€2, $1/$2), so they decide; rows with a garbled or no symbol take
    // the currency the same location has elsewhere; the Currency column is the last resort.
    const atLocation = new Map<string, Map<string, number>>();
    for (const r of t.rows) {
      const cur = symbolCurrency(get(r, 'Blinds'));
      if (!cur) continue;
      const m = atLocation.get(get(r, 'Location')) ?? new Map<string, number>();
      m.set(cur, (m.get(cur) ?? 0) + 1);
      atLocation.set(get(r, 'Location'), m);
    }
    const locationCurrency = (loc: string) => {
      const m = atLocation.get(loc);
      return m ? [...m].sort((a, b) => b[1] - a[1])[0][0] : null;
    };

    const mismatches: string[] = [];
    const columnCurrencies = new Set<string>();
    let fromBlinds = 0;
    const badPauses: number[] = [];
    t.rows.forEach((r, i) => {
      const line = lineOf(t, i);
      if (/tourn/i.test(get(r, 'Type'))) return out.skipped.push({ row: line, reason: 'tournament (cash games only)' });
      const start = parseDateTime(get(r, 'Start Date'), o.dateOrder);
      if (!start) return out.skipped.push({ row: line, reason: 'no start date' });
      const endClock = parseDateTime(get(r, 'End Date'), o.dateOrder);
      const end = endClock && endAfter(start, endClock, Number(get(r, 'Time Played (hours)')) * 60);
      const cashOut = parseMoney(get(r, 'Cashed Out'));
      if (cashOut === null) return out.skipped.push({ row: line, reason: 'no cash-out' });
      const buyIn = money(get(r, 'Buyin'));
      const rebuy = money(get(r, 'Rebuy'));

      const fileProfit = parseMoney(get(r, 'Profit'));
      if (fileProfit !== null && fileProfit !== cashOut - buyIn - rebuy) {
        mismatches.push(`line ${line} (${get(r, 'Start Date').slice(0, 10)} ${get(r, 'Location')}: Profit ${amountToInput(fileProfit)}, cash-out minus buy-in ${amountToInput(cashOut - buyIn - rebuy)})`);
      }
      // A pause can be longer than the whole session (never ended in the app): then it says nothing.
      const pause = pausedMinutes(get(r, 'Time Paused'));
      const pauseFits = !!end && pause < minutesBetween(start.toISOString(), end);
      if (pause && !pauseFits) badPauses.push(line);

      const blinds = get(r, 'Blinds');
      const colCurrency = get(r, 'Currency').toUpperCase();
      columnCurrencies.add(colCurrency);
      const currency = symbolCurrency(blinds) ?? locationCurrency(get(r, 'Location')) ?? (isCurrencyCode(colCurrency) ? colCurrency : o.currency);
      if (currency !== colCurrency) fromBlinds++;

      const at = toLocalIso(start);
      out.sessions.push(importedSession('pokermanager', {
        start: at,
        end: end ? toLocalIso(end) : undefined,
        breakMinutes: (pauseFits && pause) || undefined,
        location: get(r, 'Location'),
        game: normalizeGame(get(r, 'Name')) || 'NLHE',
        blinds: parseStakes(blinds) ?? undefined,
        buyIns: [{ amount: buyIn, at }, ...(rebuy ? [{ amount: rebuy, at }] : [])],
        cashOut,
        expenses: money(get(r, 'Expenses')) || undefined,
        currency,
        notes: get(r, 'Notes') || undefined,
        ...(/^yes$/i.test(get(r, 'Online')) ? { tags: ['online'] } : {}),
      }));
    });
    if (fromBlinds) {
      out.warnings.push(`The file's Currency column says ${[...columnCurrencies].join('/')} on every row, but the blinds show €, $ or £: ${fromBlinds} sessions take their currency from the blinds (or from other sessions at the same place).`);
    }
    if (mismatches.length) {
      out.warnings.push(`${mismatches.length} rows have a Profit that does not equal cash-out minus buy-in; they were imported as cash-out minus buy-in. Check them in Poker Manager: ${mismatches.join('; ')}.`);
    }
    if (badPauses.length) out.warnings.push(`${badPauses.length} rows have a pause longer than the session, which was ignored: line ${badPauses.join(', ')}.`);
    return out;
  },
};

// ---- Poker Bankroll Tracker: a "---PBT Bankroll Export---" line, then one row per session

const PBT_HEADERS = ['starttime', 'endtime', 'variant', 'buyin', 'cashout', 'totalprofit', 'rebuycosts', 'smallblind', 'bigblind'];

export const pokerBankrollTracker: Importer = {
  id: 'pbt',
  label: 'Poker Bankroll Tracker',
  sniff: (t) => (has(t, PBT_HEADERS) ? 1 : 0),
  dateSamples: (t) => t.rows.map((r) => getter(t)(r, 'starttime')),
  needsCurrency: (t) => column(t.headers, 'currency') < 0,
  parse(t, o): ImportResult {
    const get = getter(t);
    const out: ImportResult = { sessions: [], skipped: [], warnings: [] };
    const mismatches: string[] = [];
    let staked = 0;
    t.rows.forEach((r, i) => {
      const line = lineOf(t, i);
      const variant = get(r, 'variant');
      if (variant && !/cash/i.test(variant)) return out.skipped.push({ row: line, reason: `${variant.toLowerCase()} (cash games only)` });
      const start = parseDateTime(get(r, 'starttime'), o.dateOrder); // local wall-clock time in the export
      if (!start) return out.skipped.push({ row: line, reason: 'no start time' });
      const breakMinutes = Number(get(r, 'breakminutes')) || 0;
      const playing = Number(get(r, 'playingminutes')) || 0; // without the break
      const endClock = parseDateTime(get(r, 'endtime'), o.dateOrder);
      const end = endClock && endAfter(start, endClock, playing && playing + breakMinutes);
      const cashOut = parseMoney(get(r, 'cashout'));
      if (cashOut === null) return out.skipped.push({ row: line, reason: 'no cash-out' });

      const at = toLocalIso(start);
      const buyIns: BuyIn[] = [{ amount: money(get(r, 'buyin')), at }];
      const rebuys = Number(get(r, 'rebuys')) || 0;
      const rebuyCosts = money(get(r, 'rebuycosts'));
      if (rebuyCosts) {
        // Equal rebuys when the total divides evenly by the count; otherwise one entry with the total.
        const each = rebuys > 1 && rebuyCosts % rebuys === 0 ? rebuyCosts / rebuys : rebuyCosts;
        for (let k = 0; k < (each === rebuyCosts ? 1 : rebuys); k++) buyIns.push({ amount: each, at });
      }
      const addOn = money(get(r, 'addoncosts'));
      if (addOn) buyIns.push({ amount: addOn, at });
      const expenses = money(get(r, 'expenses'));

      const gross = cashOut - buyIns.reduce((a, b) => a + b.amount, 0);
      const fileTotal = parseMoney(get(r, 'totalprofit'));
      if (fileTotal !== null && fileTotal !== gross - expenses) {
        mismatches.push(`line ${line} (${get(r, 'starttime').slice(0, 10)}: totalprofit ${amountToInput(fileTotal)}, computed ${amountToInput(gross - expenses)})`);
      }
      if (/^yes$/i.test(get(r, 'staking'))) staked++;

      const sb = parseMoney(get(r, 'smallblind')), bb = parseMoney(get(r, 'bigblind')), third = parseMoney(get(r, '3rdblind'));
      const note = get(r, 'sessionnote') || (get(r, 'notes').startsWith('[') ? '' : get(r, 'notes')); // "notes" holds rebuy markers
      const tags = get(r, 'tags').split(',').map((x) => x.trim()).filter(Boolean);
      if (/online/i.test(get(r, 'type'))) tags.push('online');
      out.sessions.push(importedSession('pbt', {
        start: at,
        end: end ? toLocalIso(end) : undefined,
        breakMinutes: breakMinutes || undefined,
        location: get(r, 'location'),
        game: normalizeGame(`${get(r, 'limit')} ${get(r, 'game')}`.trim()) || 'NLHE',
        blinds: sb !== null && bb ? { sb, bb, ...(third ? { third } : {}) } : undefined,
        buyIns,
        cashOut,
        expenses: expenses || undefined,
        currency: get(r, 'currency').toUpperCase() || o.currency,
        notes: note || undefined,
        ...(tags.length ? { tags } : {}),
      }));
    });
    if (mismatches.length) out.warnings.push(`${mismatches.length} rows: totalprofit differs from cash-out minus buy-ins and expenses: ${mismatches.join('; ')}.`);
    if (staked) out.warnings.push(`${staked} sessions were staked; they are imported at your full result (staking shares are not tracked).`);
    return out;
  },
};
