import type { Blinds } from './session';
import { nowIso } from './time';

/** Synced with the backup (everything except the GitHub token, which stays on the device). */
export interface Settings {
  games: string[];
  hiddenGames: string[];
  currencies: string[];
  hiddenCurrencies: string[];
  defaultCurrency: string;
  updatedAt: string;
}

export const DEFAULT_SETTINGS: Settings = {
  games: ['NLHE', 'PLO'],
  hiddenGames: [],
  currencies: ['EUR', 'USD', 'GBP'],
  hiddenCurrencies: [],
  defaultCurrency: 'EUR',
  updatedAt: '1970-01-01T00:00:00Z',
};

/** Pre-fills the next live session. Device only. */
export interface LastUsed {
  location: string;
  game: string;
  blinds?: Blinds;
  currency: string;
  buyIn?: number;
}

const has = (list: string[], v: string) => list.some((x) => x.toLowerCase() === v.toLowerCase());

export const visibleGames = (s: Settings) => s.games.filter((g) => !s.hiddenGames.includes(g));
export const visibleCurrencies = (s: Settings) => s.currencies.filter((c) => !s.hiddenCurrencies.includes(c));

export function withGame(s: Settings, name: string): Settings {
  const g = name.trim();
  if (!g) return s;
  if (has(s.games, g)) {
    const existing = s.games.find((x) => x.toLowerCase() === g.toLowerCase())!;
    return { ...s, hiddenGames: s.hiddenGames.filter((x) => x !== existing), updatedAt: nowIso() };
  }
  return { ...s, games: [...s.games, g], updatedAt: nowIso() };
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

/** Every ISO currency code the browser knows, for the "add currency" suggestions. */
export function knownCurrencyCodes(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  try {
    return intl.supportedValuesOf?.('currency') ?? [];
  } catch {
    return [];
  }
}

/** Newer settings win; the game and currency lists are unions, so nothing added on one device is lost. */
export function mergeSettings(a: Settings, b: Settings): Settings {
  const [newer, older] = Date.parse(a.updatedAt) >= Date.parse(b.updatedAt) ? [a, b] : [b, a];
  const union = (x: string[], y: string[]) => [...x, ...y.filter((v) => !x.includes(v))];
  return {
    ...newer,
    games: union(newer.games, older.games),
    currencies: union(newer.currencies, older.currencies),
  };
}
