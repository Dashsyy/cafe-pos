import type { Currency } from './money.js';

// ---- Shifts (FR-30) and the daily summary (FR-31) ----

/** Cash in the drawer, dollars and riel kept apart, because the drawer holds both. Whole cents and riel. */
export interface CashAmount {
  usd: number;
  khr: number;
}

export const noCash: CashAmount = { usd: 0, khr: 0 };

export const addCash = (a: CashAmount, b: CashAmount): CashAmount => ({ usd: a.usd + b.usd, khr: a.khr + b.khr });
export const subtractCash = (a: CashAmount, b: CashAmount): CashAmount => ({ usd: a.usd - b.usd, khr: a.khr - b.khr });
export const sameCash = (a: CashAmount, b: CashAmount) => a.usd === b.usd && a.khr === b.khr;

/** What one cash payment leaves in the drawer: what the customer gave, less the change. */
export function drawerEffect(p: { receivedUsd: number; receivedKhr: number; changeUsd: number; changeKhr: number }): CashAmount {
  return { usd: p.receivedUsd - p.changeUsd, khr: p.receivedKhr - p.changeKhr };
}

/** Cash taken out of the drawer for a refund, in the shop's main currency. */
export function refundCash(amount: number, currency: Currency): CashAmount {
  return currency === 'USD' ? { usd: amount, khr: 0 } : { usd: 0, khr: amount };
}

/** Starting a shift: the cashier counts the cash already in the drawer. Made on the register, so it works offline. */
export interface OpenShift {
  id: string;
  staffId: string;
  openedAt: string;
  start: CashAmount;
  offline: boolean;
}

/** Ending a shift: the cashier counts the drawer before seeing what was expected. */
export interface CloseShift {
  staffId: string;
  closedAt: string;
  count: CashAmount;
  /** Needed when the count does not match. */
  note: string;
  offline: boolean;
}

export interface ShiftReport {
  id: string;
  registerCode: string;
  openedBy: string;
  openedAt: string;
  start: CashAmount;
  /** Cash kept from cash sales (received less change). */
  cashSales: CashAmount;
  /** Cash paid back for voids and refunds of cash sales. */
  cashOut: CashAmount;
  /** start + cashSales - cashOut */
  expected: CashAmount;
  salesCount: number;
  /** Sales total in the shop's main currency, not counting voided sales. */
  salesTotal: number;
  khqrTotal: number;
  closed: { by: string; at: string; count: CashAmount; note: string; difference: CashAmount } | null;
}

export function expectedCash(start: CashAmount, cashSales: CashAmount, cashOut: CashAmount): CashAmount {
  return subtractCash(addCash(start, cashSales), cashOut);
}

/** Positive: more cash than expected. Negative: cash is missing. */
export function cashDifference(count: CashAmount, expected: CashAmount): CashAmount {
  return subtractCash(count, expected);
}

export interface MethodTotals {
  count: number;
  total: number;
  refunds: number;
  net: number;
}

/** FR-31: one day, midnight to midnight Cambodia time, all registers. Owners only. */
export interface DailySummary {
  /** YYYY-MM-DD */
  date: string;
  currency: Currency;
  khrPerUsd: number;
  salesCount: number;
  /** Before discounts. */
  subtotal: number;
  discounts: number;
  tax: number;
  total: number;
  /** Refunds given that day, whatever day the sale was. */
  refundsCount: number;
  refunds: number;
  /** total - refunds */
  net: number;
  /** Voided sales are left out of the totals above and shown here. */
  voidedCount: number;
  voidedTotal: number;
  byMethod: { cash: MethodTotals; khqr: MethodTotals };
  /** KHQR sales marked paid by hand, without the bank confirming (FR-18). */
  khqrMarkedByHand: number;
  /** Shifts opened that day. */
  shifts: ShiftReport[];
}

/** Cambodia has no daylight saving: always UTC+7. */
export const SHOP_TIME_OFFSET = '+07:00';

/** Today's date in Cambodia, as YYYY-MM-DD. */
export function cambodiaDate(at: Date = new Date()): string {
  return new Date(at.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}
