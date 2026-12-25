import { formatStakes, newestFirst, stakesWithCurrency, type Blinds, type Session } from './session';

/**
 * What is played: a game at blinds in a currency. "€2/2 NLHE", "£2/2 NLHE" and "€2/2 PLO" are three stakes.
 * Nothing extra is stored for this: every session already holds its game, blinds and currency, and the stakes
 * on offer are the ones found in the sessions.
 */
export interface Stake {
  game: string;
  blinds: Blinds;
  currency: string;
}

/** A stake in a form: the blinds are missing until they are entered. */
export type StakeDraft = Omit<Stake, 'blinds'> & Partial<Pick<Stake, 'blinds'>>;

/** Identifies a stake, for comparing and as an option value. */
export const stakeKey = (s: Stake) => `${s.currency} ${formatStakes(s.blinds)} ${s.game}`;

/** "€2/2 NLHE" */
export const stakeLabel = (s: Stake) => stakesWithCurrency(s);

/** Undefined for imported sessions whose stakes could not be read. */
export const stakeOf = (s: Session): Stake | undefined =>
  s.blinds ? { game: s.game, blinds: s.blinds, currency: s.currency } : undefined;

/** Every stake played, the one played last first. */
export function playedStakes(sessions: Session[]): Stake[] {
  const seen = new Map<string, Stake>();
  for (const s of newestFirst(sessions)) {
    const stake = stakeOf(s);
    if (stake && !seen.has(stakeKey(stake))) seen.set(stakeKey(stake), stake);
  }
  return [...seen.values()];
}

/** The first buy-in (not the rebuys) of the last session at this stake. */
export function lastBuyIn(sessions: Session[], stake: Stake): number | undefined {
  const key = stakeKey(stake);
  const last = newestFirst(sessions).find((s) => s.blinds && stakeKey(stakeOf(s)!) === key);
  return last?.buyIns[0]?.amount || undefined;
}

/** What a new session starts from: where and what was played last, and the last first buy-in at that stake. */
export function lastPlayed(sessions: Session[]): { location: string; stake?: Stake; buyIn?: number } {
  const all = newestFirst(sessions);
  const stake = all.map(stakeOf).find((x) => x);
  return { location: all.find((s) => s.location)?.location ?? '', stake, buyIn: stake && lastBuyIn(sessions, stake) };
}
