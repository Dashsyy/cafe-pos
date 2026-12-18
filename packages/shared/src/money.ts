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

export const MAX_PRICE = 1_000_000_000;

/**
 * Reads a price the owner typed, without ever using decimals in the maths.
 * USD: "2", "2.5" or "2.50" become 250 cents. KHR: "10000" or "10,000" become 10000 riel.
 * A leading "-" is allowed only when allowNegative is set (for example a smaller size).
 * Returns null when the text is not a valid price.
 */
export function parseMoneyInput(text: string, currency: Currency, allowNegative = false): number | null {
  let t = text.trim().replace(/[$៛,\s]/g, '');
  let sign = 1;
  if (t.startsWith('-')) {
    if (!allowNegative) return null;
    sign = -1;
    t = t.slice(1);
  }
  let amount: number;
  if (currency === 'USD') {
    const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(t);
    if (!m) return null;
    amount = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  } else {
    if (!/^\d+$/.test(t)) return null;
    amount = Number(t);
  }
  if (!Number.isSafeInteger(amount) || amount > MAX_PRICE) return null;
  return sign * amount || 0;
}

/** The opposite of parseMoneyInput: what to put back in an input box. */
export function moneyInputText(amount: number, currency: Currency): string {
  assertWhole(amount);
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  if (currency === 'KHR') return `${sign}${abs}`;
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Divides whole numbers and rounds half up, for positive and negative amounts. */
export function roundDiv(a: number, b: number): number {
  const sign = Math.sign(a) * Math.sign(b);
  const q = Math.floor((2 * Math.abs(a) + Math.abs(b)) / (2 * Math.abs(b)));
  return sign * q || 0;
}

/** Rounds riel to the nearest 100, as Cambodian shops do (KH-02). */
export function roundRiel(riel: number): number {
  assertWhole(riel);
  return roundDiv(riel, 100) * 100;
}

/**
 * KH-01: the same amount in the other currency, using the owner's rate.
 * Dollars become riel rounded to the nearest 100; riel become dollars rounded to the cent.
 */
export function inOtherCurrency(m: Money, khrPerUsd: number): Money {
  assertWhole(khrPerUsd);
  if (khrPerUsd <= 0) throw new MoneyError('The riel rate must be above zero');
  if (m.currency === 'USD') return khr(roundRiel(roundDiv(m.amount * khrPerUsd, 100)));
  return usd(roundDiv(m.amount * 100, khrPerUsd));
}
