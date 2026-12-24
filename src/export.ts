import Papa from 'papaparse';
import { serializeBackup } from './model/backup';
import { amountToInput } from './model/money';
import { durationMinutes, formatStakes, profit, totalBuyIn, type Session } from './model/session';
import type { Settings } from './model/settings';

export const CSV_FIELDS = [
  'id', 'start', 'end', 'minutes', 'break_minutes', 'location', 'game', 'stakes', 'sb', 'bb', 'third_blind',
  'currency', 'buy_ins', 'total_buy_in', 'cash_out', 'profit', 'expenses', 'notes',
];

const amt = (c?: number) => (c === undefined ? '' : amountToInput(c));

/**
 * A spreadsheet runs a cell that starts with = + - or @ as a formula. Text that starts that way (a location or a
 * note, typed or imported from someone else's file) gets an apostrophe in front, which spreadsheets show as plain
 * text. Amounts like "-45.50" are left alone.
 */
export function csvSafe(v: string | number): string | number {
  return typeof v === 'string' && /^[=+\-@\t\r]/.test(v) && !/^[+-]?\d+(\.\d+)?$/.test(v) ? `'${v}` : v;
}
/** The reverse, for reading this app's own CSV back. */
export const csvPlain = (v: string) => (/^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v);

/** Finished sessions as CSV (amounts with "." decimals; buy-ins listed as "300+300"). */
export function sessionsCsv(sessions: Session[]): string {
  const rows = sessions
    .filter((s) => !s.deleted && s.cashOut !== undefined)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .map((s) => [
      s.id, s.start, s.end ?? '', Math.round(durationMinutes(s)), s.breakMinutes ?? '', s.location, s.game,
      formatStakes(s.blinds), amt(s.blinds?.sb), amt(s.blinds?.bb), amt(s.blinds?.third), s.currency,
      s.buyIns.map((b) => amountToInput(b.amount)).join('+'), amt(totalBuyIn(s)), amt(s.cashOut), amt(profit(s)),
      amt(s.expenses), s.notes ?? '',
    ].map(csvSafe));
  return Papa.unparse({ fields: CSV_FIELDS, data: rows });
}

export const backupJson = (settings: Settings, sessions: Session[]) => serializeBackup(settings, sessions);

/** Opens the iOS share sheet (Save to Files, Mail...), or downloads where sharing files isn't supported. */
export async function shareFile(name: string, text: string, type: string): Promise<void> {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
