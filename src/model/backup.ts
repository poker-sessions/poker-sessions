import { byStart, type Session } from './session';
import { DEFAULT_SETTINGS, type Settings } from './settings';

/** The backup file (sessions.json in the data repo, and the JSON export). */
export interface BackupFile {
  app: 'poker-sessions';
  version: 1;
  settings: Settings;
  sessions: Session[];
}

const SESSION_KEYS: (keyof Session)[] = [
  'id', 'start', 'end', 'breakMinutes', 'location', 'game', 'blinds', 'buyIns', 'cashOut', 'expenses',
  'currency', 'notes', 'tags', 'source', 'createdAt', 'updatedAt', 'deleted',
];

/** Same fields in the same order every time, so the backup's git diffs show only real changes. */
export function canonicalSession(s: Session): Session {
  const out: Record<string, unknown> = {};
  for (const k of SESSION_KEYS) {
    const v = s[k];
    if (v === undefined || (k === 'deleted' && !v)) continue;
    if (k === 'blinds' && v) {
      const b = v as NonNullable<Session['blinds']>;
      out.blinds = b.third ? { sb: b.sb, bb: b.bb, third: b.third } : { sb: b.sb, bb: b.bb };
    } else if (k === 'buyIns') {
      out.buyIns = (v as Session['buyIns']).map((b) => ({ amount: b.amount, at: b.at }));
    } else if (k === 'source') {
      const src = v as Session['source'];
      out.source = src.key ? { app: src.app, key: src.key } : { app: src.app };
    } else {
      out[k] = v;
    }
  }
  return out as unknown as Session;
}

/** Valid JSON with one session per line: small, and each changed session is one line in the diff. */
export function serializeBackup(settings: Settings, sessions: Session[]): string {
  // By start, then by id: two sessions started at the same moment keep their order from one backup to the next.
  const lines = [...sessions].sort((a, b) => byStart(a, b) || a.id.localeCompare(b.id)).map((s) => '    ' + JSON.stringify(canonicalSession(s)));
  return (
    '{\n' +
    '  "app": "poker-sessions",\n' +
    '  "version": 1,\n' +
    `  "settings": ${JSON.stringify(settings)},\n` +
    '  "sessions": [\n' +
    lines.join(',\n') +
    (lines.length ? '\n' : '') +
    '  ]\n' +
    '}\n'
  );
}

// ---- Reading a backup. The file may have been edited by hand, damaged, or written by someone else, and what is
// read here is saved on the device and drawn on every screen. So every entry is checked first, and one bad entry
// rejects the whole file with the reason: nothing is saved, and nothing in the backup is overwritten.

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
// Times as the app writes them: "2026-12-19T21:30:00+01:00", or with Z. Other spellings a browser can read
// ("Dec 19, 2026") are refused, because the day of a session is taken from the text itself.
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const isTime = (v: unknown) => isText(v) && ISO_TIME.test(v) && !isNaN(Date.parse(v));
const isTextList = (v: unknown) => Array.isArray(v) && v.every(isText);
const missingOr = (v: unknown, ok: (v: unknown) => boolean) => v === undefined || ok(v);

/** What is wrong with a session read from a file, or null. Fields this version does not know are ignored. */
export function sessionProblem(s: unknown): string | null {
  if (!isObject(s)) return 'it is not a session';
  if (!isText(s.id) || !s.id) return 'the id is missing';
  if (!isTime(s.start)) return 'the start time is missing or unreadable';
  if (!missingOr(s.end, isTime)) return 'the end time is unreadable';
  if (!missingOr(s.breakMinutes, isNumber)) return 'the break is not a number';
  if (!isText(s.location)) return 'the location is not text';
  if (!isText(s.game)) return 'the game is not text';
  const b = s.blinds;
  if (b !== undefined && !(isObject(b) && isNumber(b.sb) && isNumber(b.bb) && missingOr(b.third, isNumber))) return 'the blinds are not amounts';
  if (!Array.isArray(s.buyIns) || !s.buyIns.every((x) => isObject(x) && isNumber(x.amount))) return 'the buy-ins are missing or not amounts';
  if (!s.buyIns.every((x) => isTime(x.at))) return 'a buy-in has no readable time'; // it is shown on the Live screen
  if (!missingOr(s.cashOut, isNumber)) return 'the cash-out is not an amount';
  if (!missingOr(s.expenses, isNumber)) return 'the expenses are not an amount';
  if (!isText(s.currency) || !s.currency) return 'the currency is missing';
  if (!missingOr(s.notes, isText)) return 'the notes are not text';
  if (!missingOr(s.tags, isTextList)) return 'the tags are not a list of words';
  if (!isObject(s.source) || !isText(s.source.app) || !missingOr(s.source.key, isText)) return 'the source is missing';
  if (!isTime(s.createdAt) || !isTime(s.updatedAt)) return 'the saved-at times are missing or unreadable';
  if (!missingOr(s.deleted, (d) => typeof d === 'boolean')) return 'the deleted mark is not yes or no';
  return null;
}

function settingsProblem(st: Record<string, unknown>): string | null {
  for (const k of ['games', 'hiddenGames', 'removedGames', 'currencies', 'hiddenCurrencies']) if (!isTextList(st[k])) return `${k} is not a list of names`;
  if (!isText(st.defaultCurrency) || !st.defaultCurrency) return 'the default currency is missing';
  if (!isNumber(st.handsPerHour) || st.handsPerHour <= 0) return 'hands per hour is not a number above 0';
  if (!isTime(st.updatedAt)) return 'the saved-at time is unreadable';
  return null;
}

/** Throws an Error whose message says what is wrong ("session 3 (id ...): the buy-ins are missing or not amounts"). */
export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('it is not valid JSON');
  }
  if (!isObject(data) || data.app !== 'poker-sessions' || data.version !== 1 || !Array.isArray(data.sessions)) {
    throw new Error('it was not written by Poker Sessions');
  }
  if (!missingOr(data.settings, isObject)) throw new Error('settings: not a list of settings');
  const settings = { ...DEFAULT_SETTINGS, ...(data.settings as Partial<Settings> | undefined) };
  const wrong = settingsProblem(settings);
  if (wrong) throw new Error(`settings: ${wrong}`);
  data.sessions.forEach((s, i) => {
    const problem = sessionProblem(s);
    if (problem) throw new Error(`session ${i + 1}${isObject(s) && isText(s.id) ? ` (id ${s.id.slice(0, 40)})` : ''}: ${problem}`);
  });
  return { app: 'poker-sessions', version: 1, settings, sessions: data.sessions as Session[] };
}
