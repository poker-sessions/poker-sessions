import type { Session } from '../model/session';
import { rateOn, sessionDay, type RateCache } from '../rates/rates';
import { currenciesUsed, type RateOf } from './stats';

export interface Combined {
  currency: string; // what the amounts are in
  list: Session[]; // the sessions that can be counted
  left: Session[]; // those without an exchange rate (yet)
  foreign: string[]; // currencies in `list` that are converted
  rateOf: RateOf; // for the sessions in `list`
}

/** Prepares sessions in several currencies to be added up in `currency`, each at the rate of its own day. */
export function combine(sessions: Session[], currency: string, rates: RateCache): Combined {
  const rate = new Map(sessions.map((s) => [s, rateOn(rates, s.currency, currency, sessionDay(s))]));
  const list = sessions.filter((s) => rate.get(s) !== undefined);
  return {
    currency,
    list,
    left: sessions.filter((s) => rate.get(s) === undefined),
    foreign: currenciesUsed(list).filter((c) => c !== currency),
    rateOf: (s) => rate.get(s) ?? 0,
  };
}

/** Sessions in one currency stay in it, exact to the cent. A mix is added up in the default currency. */
export function combineForDisplay(sessions: Session[], defaultCurrency: string, rates: RateCache): Combined {
  const used = currenciesUsed(sessions);
  return combine(sessions, used.length === 1 ? used[0] : defaultCurrency, rates);
}
