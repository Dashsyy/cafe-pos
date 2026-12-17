/**
 * Money is always a whole number of the smallest unit (NFR-19):
 * US dollars are counted in cents, Cambodian riel in whole riel.
 * Never store or add money as a decimal like 1.5.
 */
export type Currency = 'USD' | 'KHR';

export interface Money {
  readonly currency: Currency;
  /** Whole cents for USD, whole riel for KHR. */
  readonly amount: number;
}

export class MoneyError extends Error {}

function assertWhole(amount: number): void {
  if (!Number.isSafeInteger(amount)) {
    throw new MoneyError(`Money must be a whole number of cents or riel, got ${amount}`);
  }
}

export function money(currency: Currency, amount: number): Money {
  assertWhole(amount);
  return { currency, amount };
}

export const usd = (cents: number): Money => money('USD', cents);
export const khr = (riel: number): Money => money('KHR', riel);

export function addMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) {
    throw new MoneyError(`Cannot add ${a.currency} and ${b.currency}`);
  }
  return money(a.currency, a.amount + b.amount);
}

/** Display only. Example: usd(250) shows "$2.50", khr(10000) shows "10,000៛". */
export function formatMoney(m: Money): string {
  assertWhole(m.amount);
  const sign = m.amount < 0 ? '-' : '';
  const abs = Math.abs(m.amount);
  if (m.currency === 'USD') {
    const dollars = Math.floor(abs / 100).toLocaleString('en-US');
    const cents = String(abs % 100).padStart(2, '0');
    return `${sign}$${dollars}.${cents}`;
  }
  return `${sign}${abs.toLocaleString('en-US')}៛`;
}
