import { parseBackup, type BackupFile } from '../model/backup';
import { durationMinutes, profit, type Session } from '../model/session';
import { withCurrency, withGame, type Settings } from '../model/settings';
import { toLocalIso } from '../model/time';
import { saveSessions, updateSettings } from '../state';
import { merge } from '../sync/merge';
import { queueUpload } from '../sync/sync';
import { splitNew, type ImportOptions, type ImportResult, type Importer } from './importers';
import { detect } from './registry';
import { detectDateOrder, parseTable, sessionSection, type DateOrder, type Table } from './parse';

export type Prepared =
  | { kind: 'backup'; backup: BackupFile }
  | { kind: 'table'; table: Table; importer: Importer; dateOrder: DateOrder | 'ambiguous'; needsCurrency: boolean }
  | { kind: 'unmapped'; table: Table } // a CSV no importer knows: the user matches its columns
  | { kind: 'unknown'; headers: string[]; reason: string };

/** A table plus the importer to read it with. */
export function withImporter(table: Table, importer: Importer): Extract<Prepared, { kind: 'table' }> {
  return {
    kind: 'table',
    table,
    importer,
    dateOrder: detectDateOrder(importer.dateSamples(table)),
    needsCurrency: importer.needsCurrency(table),
  };
}

/** Works out what a file is. */
export function prepare(text: string): Prepared {
  if (text.trimStart().startsWith('{')) {
    try {
      return { kind: 'backup', backup: parseBackup(text) };
    } catch (e) {
      return { kind: 'unknown', headers: [], reason: `This JSON file is not a Poker Sessions backup the app can read: ${(e as Error).message}.` };
    }
  }
  const section = sessionSection(text);
  const table = parseTable(section.text, section.firstLine);
  if (!table.headers.length || !table.rows.length) return { kind: 'unknown', headers: table.headers, reason: 'The file has no data rows.' };
  if (table.headers.length < 2) return { kind: 'unknown', headers: table.headers, reason: 'This does not look like a table of sessions.' };
  const importer = detect(table);
  return importer ? withImporter(table, importer) : { kind: 'unmapped', table };
}

export interface Summary {
  count: number;
  from?: string;
  to?: string;
  minutes: number;
  profit: Record<string, number>; // per currency
}

/** The numbers to check against the source app before importing. */
export function summarize(list: Session[]): Summary {
  const sorted = [...list].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const out: Summary = { count: list.length, from: sorted[0]?.start, to: sorted.at(-1)?.start, minutes: 0, profit: {} };
  for (const s of list) {
    out.minutes += durationMinutes(s);
    out.profit[s.currency] = (out.profit[s.currency] ?? 0) + (profit(s) ?? 0);
  }
  return out;
}

export interface Preview {
  result: ImportResult;
  fresh: Session[];
  duplicates: number;
  summary: Summary;
  newGames: string[];
  newCurrencies: string[];
}

const unique = (xs: string[]) => [...new Set(xs)];

export function previewImport(p: Extract<Prepared, { kind: 'table' }>, o: ImportOptions, existing: Session[], settings: Settings): Preview {
  const result = p.importer.parse(p.table, o);
  const { fresh, duplicates } = splitNew(result.sessions, existing);
  return {
    result,
    fresh,
    duplicates,
    summary: summarize(fresh),
    newGames: unique(fresh.map((s) => s.game)).filter((g) => !settings.games.some((x) => x.toLowerCase() === g.toLowerCase())),
    newCurrencies: unique(fresh.map((s) => s.currency)).filter((c) => !settings.currencies.includes(c)),
  };
}

/** imports/2026-12-19-21-30-05-pbt-export.csv */
export function archivePath(app: string, fileName: string, now = new Date()): string {
  const stamp = toLocalIso(now).slice(0, 19).replace(/[:T]/g, '-');
  const safe = fileName.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80) || 'export';
  return `imports/${stamp}-${app}-${safe}`;
}

/** Saves the new sessions, adds new games/currencies, and queues the raw file for the data repo. */
export async function applyImport(preview: Preview, importer: Importer, file: { name: string; text: string }, settings: Settings) {
  let next = settings;
  for (const g of preview.newGames) next = withGame(next, g);
  for (const c of preview.newCurrencies) next = withCurrency(next, c);
  await queueUpload({ path: archivePath(importer.id, file.name), content: file.text, message: `Import: raw file ${file.name}` });
  if (next !== settings) await updateSettings(next, 'Settings: games and currencies from an import');
  await saveSessions(preview.fresh, `Import: ${preview.fresh.length} sessions from ${importer.label}`);
}

/** Merges a backup file (this app's JSON) into the device. Returns how many sessions came in or changed. */
export async function applyBackupFile(backup: BackupFile, local: { sessions: Session[]; settings: Settings }): Promise<number> {
  const m = merge(local, backup);
  if (m.settingsToLocal) await updateSettings(m.settingsToLocal, 'Settings from a backup file');
  if (m.toLocal.length) await saveSessions(m.toLocal, `Import: ${m.toLocal.length} sessions from a backup file`);
  return m.toLocal.length;
}
