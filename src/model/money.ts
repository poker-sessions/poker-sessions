// Money is integer cents everywhere, so sums never drift.

/**
 * Parses an amount typed by the user or read from an export: "250", "1,234.50", "1.234,50", "€ 45", "-45",
 * "(45)", "1'234". Returns cents, or null when there is no number.
 * A single separator followed by exactly three digits is a thousands separator ("1,234" = 1234).
 */
export function parseMoney(input: string | number | null | undefined): number | null {
  if (input == null) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? Math.round(input * 100) : null;
  let s = input.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/[-−‒–]/.test(s)) negative = true;
  s = s.replace(/[^0-9.,]/g, '');
  if (!/\d/.test(s)) return null;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let int = s;
  let frac = '';
  if (lastDot >= 0 && lastComma >= 0) {
    const at = Math.max(lastDot, lastComma);
    int = s.slice(0, at).replace(/[.,]/g, '');
    frac = s.slice(at + 1);
  } else if (lastDot >= 0 || lastComma >= 0) {
    const parts = s.split(lastDot >= 0 ? '.' : ',');
    if (parts.length > 2 || (parts[1].length === 3 && parts[0] !== '' && parts[0] !== '0')) {
      int = parts.join('');
    } else {
      [int, frac] = parts;
    }
  }
  if (!/^\d*$/.test(int) || !/^\d*$/.test(frac)) return null;
  const cents = Number(int || '0') * 100 + Math.round(Number((frac + '000').slice(0, 3)) / 10);
  return negative && cents !== 0 ? -cents : cents;
}

/** Value for an <input>: "250" or "250.50". */
export function amountToInput(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

const formatters = new Map<string, Intl.NumberFormat | null>();
function formatter(currency: string, digits: number): Intl.NumberFormat | null {
  const key = `${currency}:${digits}`;
  if (!formatters.has(key)) {
    try {
      formatters.set(
        key,
        new Intl.NumberFormat(undefined, {
          style: 'currency',
          currency,
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        }),
      );
    } catch {
      formatters.set(key, null);
    }
  }
  return formatters.get(key)!;
}

/** "€250", "−€45.50", or with signed: "+€250". Whole amounts show no decimals. */
export function formatMoney(cents: number, currency: string, opts: { signed?: boolean } = {}): string {
  const whole = cents % 100 === 0;
  const abs = Math.abs(cents) / 100;
  const f = formatter(currency, whole ? 0 : 2);
  const body = f ? f.format(abs) : `${abs.toFixed(whole ? 0 : 2)} ${currency}`;
  const sign = cents < 0 ? '−' : opts.signed && cents > 0 ? '+' : '';
  return sign + body;
}

/** The sign in front of an amount: "€", "£", "CHF " */
export function currencySign(currency: string): string {
  const sign = formatMoney(0, currency).replace(/[\d.,\s]/g, '') || currency;
  return /[A-Za-z]$/.test(sign) ? sign + ' ' : sign;
}

/** Axis label: "€5,000", or "€15K" for every label once the axis reaches 10,000 (`largest`, in cents). */
export function compactMoney(cents: number, currency: string, largest: number): string {
  if (largest < 1_000_000 || cents === 0) return formatMoney(Math.round(cents), currency);
  return `${cents < 0 ? '−' : ''}${currencySign(currency)}${Math.abs(cents / 100_000).toLocaleString(undefined, { maximumFractionDigits: 1 })}K`;
}

/** Plain signed number for commit messages: "+245.00", "-30.00". */
export function plainSigned(cents: number): string {
  return (cents >= 0 ? '+' : '-') + (Math.abs(cents) / 100).toFixed(2);
}
