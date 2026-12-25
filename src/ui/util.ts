import { useEffect, useState } from 'preact/hooks';
import { formatMoney } from '../model/money';

/** Current hash route split into parts: "#/session/abc" → ["session", "abc"]. */
export function useRoute(): string[] {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const f = () => setHash(location.hash);
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return hash.replace(/^#\/?/, '').split('/').filter(Boolean);
}

export const go = (path: string) => {
  location.hash = '#/' + path;
};

/** Re-renders every `ms` milliseconds; returns the current time. */
export function useNow(ms: number): Date {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Smaller text for long tile values, so "−€12,345.50" fits a third of a phone screen without cutting digits. */
export const sizeClass = (text: string) => (text.length > 9 ? ' xlong' : text.length > 6 ? ' long' : '');

/** "1 session", "18 USD sessions" */
export const sessionCount = (n: number, currency = '') => `${n} ${currency && currency + ' '}session${n === 1 ? '' : 's'}`;

/** Money rounded to whole units, for tables. */
export const roundUnits = (cents: number) => Math.round(cents / 100) * 100;

/** "5.0", "−1.5", "0.0"; from 100 up without decimals: "−140" */
export function formatRate(n: number): string {
  const text = Math.abs(n).toFixed(Math.abs(n) >= 100 ? 0 : 1);
  return (n < 0 && Number(text) !== 0 ? '−' : '') + text;
}

// Results in green (won) or red (lost). The color says which, so the amount has no sign: always use these two
// together with `profitClass`, and `formatMoney` or `formatRate` where there is no color.
export const profitClass = (cents?: number) => (cents === undefined ? '' : cents > 0 ? 'pos' : cents < 0 ? 'neg' : '');
export const coloredMoney = (cents: number, currency: string) => formatMoney(Math.abs(cents), currency);
export const coloredRate = (n: number) => formatRate(Math.abs(n));
