import type { Session } from './session';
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

const byStart = (a: Session, b: Session) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id);

/** Valid JSON with one session per line: small, and each changed session is one line in the diff. */
export function serializeBackup(settings: Settings, sessions: Session[]): string {
  const lines = [...sessions].sort(byStart).map((s) => '    ' + JSON.stringify(canonicalSession(s)));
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

export function parseBackup(text: string): BackupFile {
  const data = JSON.parse(text) as Partial<BackupFile>;
  if (data?.app !== 'poker-sessions' || data.version !== 1 || !Array.isArray(data.sessions)) {
    throw new Error('Not a Poker Sessions backup file.');
  }
  return { app: 'poker-sessions', version: 1, settings: { ...DEFAULT_SETTINGS, ...data.settings }, sessions: data.sessions };
}
