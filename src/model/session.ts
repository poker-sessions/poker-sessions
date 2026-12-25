import { currencySign } from './money';
import { minutesBetween, nowIso, toLocalIso, wallClock } from './time';

/** Blind amounts in cents. `third` is the optional third blind (e.g. 1/3/6). */
export interface Blinds {
  sb: number;
  bb: number;
  third?: number;
}

export interface BuyIn {
  amount: number; // cents
  at: string; // ISO time
}

export type SourceApp = 'manual' | 'pokermanager' | 'pbt' | 'backup' | 'csv';

export interface Session {
  id: string;
  start: string;
  end?: string;
  breakMinutes?: number;
  location: string;
  game: string;
  blinds?: Blinds; // missing only for imported rows whose stakes could not be read
  buyIns: BuyIn[]; // first = initial buy-in, the rest = rebuys
  cashOut?: number; // undefined while the session is running
  expenses?: number; // tips etc.
  currency: string;
  notes?: string;
  tags?: string[];
  source: { app: SourceApp; key?: string };
  createdAt: string;
  updatedAt: string;
  deleted?: boolean; // tombstone, so a delete reaches the backup and other devices
}

export const totalBuyIn = (s: Pick<Session, 'buyIns'>) => s.buyIns.reduce((sum, b) => sum + b.amount, 0);

/** Cash-out minus every buy-in and the expenses (tips etc.): what "profit" means everywhere. Undefined while running. */
export function profit(s: Session): number | undefined {
  return s.cashOut === undefined ? undefined : s.cashOut - totalBuyIn(s) - (s.expenses ?? 0);
}

export const isRunning = (s: Session) => !s.deleted && s.cashOut === undefined;
/** Played to the end: what the list, the stats and the CSV export hold. */
export const isFinished = (s: Session) => !s.deleted && s.cashOut !== undefined;

/** Minutes played (end − start − breaks). A running session counts up to `now`. */
export function durationMinutes(s: Session, now: Date = new Date()): number {
  const end = s.end ?? (isRunning(s) ? now : s.start);
  return Math.max(0, minutesBetween(s.start, end) - (s.breakMinutes ?? 0));
}

/** 300 → "3", 50 → "0.5", 25 → "0.25". */
export function formatBlind(cents: number): string {
  if (cents % 100 === 0) return String(cents / 100);
  return (cents / 100).toFixed(2).replace(/0$/, '');
}

/** "1/3" or "1/3/6". */
export function formatStakes(b?: Blinds): string {
  if (!b) return '?';
  const parts = [b.sb, b.bb];
  if (b.third) parts.push(b.third);
  return parts.map(formatBlind).join('/');
}

/** "1/3 NLHE", or "NLHE, stakes unknown" for imported rows without readable stakes. */
export const stakesLabel = (s: Pick<Session, 'blinds' | 'game'>) =>
  s.blinds ? `${formatStakes(s.blinds)} ${s.game}`.trim() : `${s.game}, stakes unknown`;

/** "€2/2": the same blinds in two currencies are two different stakes. */
export const blindsLabel = (s: Pick<Session, 'blinds' | 'currency'>) =>
  s.blinds ? currencySign(s.currency) + formatStakes(s.blinds) : 'Stakes unknown';

/** "€2/2 NLHE", or "NLHE, stakes unknown (€)" */
export const stakesWithCurrency = (s: Pick<Session, 'blinds' | 'currency' | 'game'>) =>
  s.blinds ? currencySign(s.currency) + stakesLabel(s) : `${stakesLabel(s)} (${currencySign(s.currency).trim()})`;

/** Sort order: the session started first comes first, by the clock at its table, which is the date the list shows. */
export const byStart = (a: Session, b: Session) => wallClock(a.start).getTime() - wallClock(b.start).getTime();

export const newestFirst = (sessions: Session[]) => sessions.filter((s) => !s.deleted).sort((a, b) => byStart(b, a));

/** The session being played, if any. Should there be two (started on two devices), the one started last. */
export const runningSession = (sessions: Session[]) => newestFirst(sessions).find(isRunning);

export function newId(): string {
  return crypto.randomUUID();
}

type NewSessionFields = Omit<Session, 'id' | 'createdAt' | 'updatedAt' | 'source'> &
  Partial<Pick<Session, 'id' | 'source'>>;

export function newSession(fields: NewSessionFields): Session {
  const now = nowIso();
  return { id: newId(), source: { app: 'manual' }, ...fields, createdAt: now, updatedAt: now };
}

/**
 * A copy marked as changed now (merge keeps the newest `updatedAt`), and always later than the version it replaces.
 * Stamps are whole seconds, so a second save within the same second would tie with the first, and so would a save
 * after another device with a faster clock: the merge could then keep the older of the two.
 */
export function touch(s: Session, now: Date = new Date()): Session {
  const later = Math.max(now.getTime(), (Date.parse(s.updatedAt) || 0) + 1000);
  return { ...s, updatedAt: toLocalIso(new Date(later)) };
}

/** "Problems that block saving", or [] when the session is valid. An end still to come would count hours not played. */
export function validate(s: Session, now: Date = new Date()): string[] {
  const errs: string[] = [];
  if (isNaN(Date.parse(s.start))) errs.push('Start time is missing.');
  if (s.end && Date.parse(s.end) < Date.parse(s.start)) errs.push('The end time is before the start time.');
  if (s.end && Date.parse(s.end) > now.getTime()) errs.push('The end time is in the future.');
  if (!s.buyIns.length) errs.push('Add at least one buy-in.');
  if (s.buyIns.some((b) => b.amount < 0)) errs.push('Buy-ins cannot be negative.');
  if (s.cashOut !== undefined && s.cashOut < 0) errs.push('Cash-out cannot be negative.');
  if ((s.expenses ?? 0) < 0) errs.push('Tips and expenses cannot be negative.');
  if (!s.currency) errs.push('Pick a currency.');
  if (!s.game) errs.push('Pick a game.');
  return errs;
}

/** The first buy-in is at the start and no rebuy is before it, so a start that is moved takes them along. */
export function alignBuyIns(s: Session): Session {
  const t = Date.parse(s.start);
  return { ...s, buyIns: s.buyIns.map((b, i) => (i === 0 || Date.parse(b.at) < t ? { ...b, at: s.start } : b)) };
}

/** A cash-out entered for a running session ends it: now, unless an end time was entered too. */
export function endIfCashedOut(s: Session, now: string = nowIso()): Session {
  return s.cashOut !== undefined && !s.end ? { ...s, end: now } : s;
}

/**
 * Problems with a session that stays running after an edit. A start still to come would leave the clock at zero
 * and the session impossible to end. An end time without a cash-out would be dropped when the session is ended.
 */
export function runningProblems(s: Session, now: Date = new Date()): string[] {
  const errs: string[] = [];
  if (Date.parse(s.start) > now.getTime()) errs.push('The start time is in the future.');
  if (s.end && s.cashOut === undefined) errs.push('Enter the cash-out to end the session, or clear the end time.');
  return errs;
}
