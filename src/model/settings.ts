import { nowIso } from './time';

/** Synced with the backup (everything except the GitHub token, which stays on the device). */
export interface Settings {
  games: string[];
  hiddenGames: string[];
  removedGames: string[]; // old names of renamed games: a copy of the list on another device must not bring them back
  currencies: string[];
  hiddenCurrencies: string[];
  defaultCurrency: string;
  handsPerHour: number; // turns bb/hr into bb/100
  updatedAt: string;
}

export const DEFAULT_SETTINGS: Settings = {
  games: ['NLHE', 'PLO'],
  hiddenGames: [],
  removedGames: [],
  currencies: ['EUR', 'USD', 'GBP'],
  hiddenCurrencies: [],
  defaultCurrency: 'EUR',
  handsPerHour: 25, // what Poker Bankroll Tracker uses
  updatedAt: '1970-01-01T00:00:00Z',
};

export const visibleGames = (s: Settings) => s.games.filter((g) => !s.hiddenGames.includes(g));
export const visibleCurrencies = (s: Settings) => s.currencies.filter((c) => !s.hiddenCurrencies.includes(c));

export function withGame(s: Settings, name: string): Settings {
  const g = name.trim();
  if (!g) return s;
  const existing = s.games.find((x) => x.toLowerCase() === g.toLowerCase());
  if (existing) return { ...s, hiddenGames: s.hiddenGames.filter((x) => x !== existing), updatedAt: nowIso() };
  return { ...s, games: [...s.games, g], removedGames: s.removedGames.filter((x) => x !== g), updatedAt: nowIso() };
}

/** The list with `from` renamed to `to`, or null when another game already has that name. */
export function withGameRenamed(s: Settings, from: string, to: string): Settings | null {
  if (s.games.some((g) => g !== from && g.toLowerCase() === to.toLowerCase())) return null;
  const swap = (g: string) => (g === from ? to : g);
  return {
    ...s,
    games: s.games.map(swap),
    hiddenGames: s.hiddenGames.map(swap),
    removedGames: [...s.removedGames.filter((g) => g !== from && g !== to), from],
    updatedAt: nowIso(),
  };
}

/** Hands per hour typed by the user, or null when it is not a sensible number (1 to 1000). */
export function parseHandsPerHour(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'));
  return n >= 1 && n <= 1000 ? n : null;
}

export const isCurrencyCode = (code: string) => /^[A-Z]{3}$/.test(code);

export function withCurrency(s: Settings, code: string): Settings {
  const c = code.trim().toUpperCase();
  if (!isCurrencyCode(c)) return s;
  if (s.currencies.includes(c)) {
    return { ...s, hiddenCurrencies: s.hiddenCurrencies.filter((x) => x !== c), updatedAt: nowIso() };
  }
  return { ...s, currencies: [...s.currencies, c], updatedAt: nowIso() };
}

let known: string[] | undefined;
/** Every ISO currency code the browser knows, for the "add currency" suggestions. Empty where it has no such list. */
export function knownCurrencyCodes(): string[] {
  if (known) return known;
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  try {
    return (known = intl.supportedValuesOf?.('currency') ?? []);
  } catch {
    return (known = []);
  }
}

/** A code that can be added as a currency: three letters, and one the browser knows where it has a list. */
export function isKnownCurrency(code: string): boolean {
  const all = knownCurrencyCodes();
  return isCurrencyCode(code) && (!all.length || all.includes(code));
}

/**
 * Newer settings win; the game and currency lists are unions, so nothing added on one device is lost. A game that was
 * renamed is in the older list under its old name: `removedGames` keeps that name out, unless the newer list has it.
 */
export function mergeSettings(a: Settings, b: Settings): Settings {
  const [newer, older] = Date.parse(a.updatedAt) >= Date.parse(b.updatedAt) ? [a, b] : [b, a];
  const union = (x: string[], y: string[]) => [...x, ...y.filter((v) => !x.includes(v))];
  const removedGames = union(newer.removedGames, older.removedGames).filter((g) => !newer.games.includes(g));
  return {
    ...newer,
    games: union(newer.games, older.games.filter((g) => !removedGames.includes(g))),
    removedGames,
    currencies: union(newer.currencies, older.currencies),
  };
}
