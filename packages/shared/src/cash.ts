import { roundDiv, roundRiel, type Currency } from './money.js';

/**
 * Cash in dollars and riel (FR-16, KH-01, KH-02).
 *
 * To compare dollars with riel without decimals, amounts are turned into
 * "hundredths of a riel": 1 cent = khrPerUsd of them, 1 riel = 100 of them.
 * At 4,100 riel per dollar, $1.00 = 410,000 and 1,000 riel = 100,000.
 */

export type ChangeMode = 'usd' | 'khr' | 'mixed';

export interface CashReceived {
  /** Cents. */
  usd: number;
  /** Riel. */
  khr: number;
}

/** Half of the smallest riel note (100 riel): shops round riel to the nearest 100. */
const RIEL_ROUNDING_SLACK = 50 * 100;

function fine(amount: number, currency: Currency, khrPerUsd: number): number {
  return currency === 'USD' ? amount * khrPerUsd : amount * 100;
}

/** What to ask the customer for, in each currency. Riel is rounded to the nearest 100 (KH-02). */
export function amountDue(total: number, currency: Currency, khrPerUsd: number): { usd: number; khr: number } {
  if (currency === 'USD') return { usd: total, khr: roundRiel(roundDiv(total * khrPerUsd, 100)) };
  return { usd: roundDiv(total * 100, khrPerUsd), khr: roundRiel(total) };
}

export interface ChangeChoices {
  /** True when the cash covers the total. Paying in riel may be up to 50 riel short, because riel rounds to 100. */
  enough: boolean;
  /** How much more is needed, in the shop's currency, when not enough. */
  short: number;
  usd: { usd: number; khr: number };
  khr: { usd: number; khr: number };
  /** Whole dollars, and the rest in riel. */
  mixed: { usd: number; khr: number };
}

/** Works out the change three ways, so the cashier can give whichever suits. */
export function changeChoices(total: number, currency: Currency, khrPerUsd: number, received: CashReceived): ChangeChoices {
  const due = fine(total, currency, khrPerUsd);
  const got = received.usd * khrPerUsd + received.khr * 100;
  const slack = received.khr > 0 ? RIEL_ROUNDING_SLACK : 0;
  const enough = got + slack >= due;
  const change = Math.max(0, got - due);
  const short = enough
    ? 0
    : currency === 'USD'
      ? Math.ceil((due - got) / khrPerUsd)
      : roundRiel(Math.ceil((due - got) / 100));

  const dollarFine = 100 * khrPerUsd;
  const wholeDollars = Math.floor(change / dollarFine);
  return {
    enough,
    short,
    usd: { usd: roundDiv(change, khrPerUsd), khr: 0 },
    khr: { usd: 0, khr: roundRiel(roundDiv(change, 100)) },
    mixed: { usd: wholeDollars * 100, khr: roundRiel(roundDiv(change - wholeDollars * dollarFine, 100)) },
  };
}

/** The change mode to suggest: dollars when the change is whole dollars, otherwise dollars plus riel. */
export function suggestedChangeMode(c: ChangeChoices, received: CashReceived): ChangeMode {
  if (received.usd === 0) return 'khr';
  if (c.mixed.khr === 0) return 'usd';
  return 'mixed';
}
