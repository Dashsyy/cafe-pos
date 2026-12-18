import { changeChoices } from './cash.js';
import { cartTotals, type Cart, type VatMode } from './cart.js';
import type { Currency } from './money.js';
import type { Category } from './products.js';

/**
 * What the customer screen shows (FR-23 to FR-25, FR-27).
 * It is made only from this type, which has no place for staff names, notes, discount reasons,
 * cost prices or sales totals, so they can never reach the customer.
 */
export type CustomerStage = 'idle' | 'order' | 'paying' | 'khqr' | 'thanks';

export interface CustomerLine {
  category: Category;
  nameKm: string;
  nameEn: string;
  /** Choices such as size or "less sweet". */
  options: { nameKm: string; nameEn: string }[];
  quantity: number;
  /** Before discount. */
  gross: number;
  discount: number;
  /** What this line costs. */
  net: number;
}

export interface CustomerView {
  stage: CustomerStage;
  shopName: string;
  currency: Currency;
  khrPerUsd: number;
  vat: VatMode;
  lines: CustomerLine[];
  subtotal: number;
  /** All discounts together: line discounts and the whole-sale discount. */
  discount: number;
  tax: number;
  total: number;
  /** While paying in cash, and on the thank-you screen. */
  payment: { receivedUsd: number; receivedKhr: number; enough: boolean; short: number; changeUsd: number; changeKhr: number } | null;
  /** FR-24: the KHQR code to scan, for the exact amount. */
  khqr: { qr: string; amount: number; currency: Currency } | null;
}

export interface CustomerShop {
  name: string;
  currency: Currency;
  khrPerUsd: number;
  vat: VatMode;
}

export function idleView(shop: CustomerShop): CustomerView {
  return {
    stage: 'idle',
    shopName: shop.name,
    currency: shop.currency,
    khrPerUsd: shop.khrPerUsd,
    vat: shop.vat,
    lines: [],
    subtotal: 0,
    discount: 0,
    tax: 0,
    total: 0,
    payment: null,
    khqr: null,
  };
}

/** The cart as the customer sees it. Notes and discount reasons are left out on purpose. */
export function customerView(
  cart: Cart,
  shop: CustomerShop,
  stage: Exclude<CustomerStage, 'idle'> = 'order',
  cash: { usd: number; khr: number; changeMode: 'usd' | 'khr' | 'mixed' } | null = null,
): CustomerView {
  if (cart.lines.length === 0 && stage === 'order') return idleView(shop);
  const totals = cartTotals(cart, shop.currency, shop.vat);
  let payment: CustomerView['payment'] = null;
  if (cash) {
    const c = changeChoices(totals.total, shop.currency, shop.khrPerUsd, cash);
    const given = c[cash.changeMode];
    payment = { receivedUsd: cash.usd, receivedKhr: cash.khr, enough: c.enough, short: c.short, changeUsd: given.usd, changeKhr: given.khr };
  }
  return {
    ...idleView(shop),
    stage,
    lines: cart.lines.map((l, i) => {
      const lt = totals.lines[i]!;
      return {
        category: l.category,
        nameKm: l.nameKm,
        nameEn: l.nameEn,
        options: l.options.map((o) => ({ nameKm: o.nameKm, nameEn: o.nameEn })),
        quantity: l.quantity,
        gross: lt.gross,
        discount: lt.discount,
        net: lt.net,
      };
    }),
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total,
    payment,
  };
}
