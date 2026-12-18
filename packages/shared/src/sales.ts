import type { ChangeMode } from './cash.js';
import type { Discount } from './cart.js';
import type { Category } from './products.js';
import type { Currency } from './money.js';

/** What the register sends to complete a cash sale. */
export interface NewSale {
  /** Made on the device. Sending the same sale twice saves it once. */
  id: string;
  /** This register's next receipt number. */
  number: number;
  lines: {
    productId: string;
    optionIds: string[];
    quantity: number;
    note: string;
    discount: Discount | null;
  }[];
  saleDiscount: Discount | null;
  /** The total the cashier saw. If prices changed meanwhile, the sale is refused. */
  expectedTotal: number;
  payment: {
    method: 'cash';
    receivedUsd: number;
    receivedKhr: number;
    changeMode: ChangeMode;
  };
}

export interface SaleLineRecord {
  id: string;
  nameKm: string;
  nameEn: string;
  category: Category;
  options: { nameKm: string; nameEn: string; priceDelta: number }[];
  quantity: number;
  unitPrice: number;
  gross: number;
  discount: number;
  discountReason: string | null;
  net: number;
  /** Share of the total after the whole-sale discount. */
  final: number;
  note: string;
  refundedQuantity: number;
}

export interface SaleRecord {
  id: string;
  receiptNo: string;
  createdAt: string;
  staffName: string;
  shopName: string;
  currency: Currency;
  khrPerUsd: number;
  vat: 'off' | 'included10';
  tin: string;
  receiptEnglish: boolean;
  subtotal: number;
  lineDiscounts: number;
  saleDiscount: number;
  saleDiscountReason: string | null;
  total: number;
  tax: number;
  lines: SaleLineRecord[];
  payment: {
    method: 'cash';
    receivedUsd: number;
    receivedKhr: number;
    changeMode: ChangeMode;
    changeUsd: number;
    changeKhr: number;
  };
  void: { reason: string; staffName: string; at: string } | null;
  refunds: { id: string; reason: string; staffName: string; at: string; amount: number }[];
  refundedAmount: number;
}

export interface SaleSummary {
  id: string;
  receiptNo: string;
  createdAt: string;
  staffName: string;
  total: number;
  currency: Currency;
  voided: boolean;
  refundedAmount: number;
}

/**
 * Splits the whole-sale discount over the lines, in proportion to each line's amount,
 * so the shares add up exactly (largest remainder). Used to know how much each item cost for refunds.
 */
export function allocateSaleDiscount(nets: number[], saleDiscount: number): number[] {
  const sum = nets.reduce((a, b) => a + b, 0);
  if (sum === 0 || saleDiscount === 0) return nets.map(() => 0);
  const raw = nets.map((n) => n * saleDiscount);
  const shares = raw.map((r) => Math.floor(r / sum));
  let left = saleDiscount - shares.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, rem: r % sum })).sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of order) {
    if (left === 0) break;
    shares[i]! += 1;
    left -= 1;
  }
  return shares;
}

/**
 * How much to give back for `quantity` of a line, when `alreadyRefunded` of its `quantityTotal` were refunded before.
 * The last items take whatever is left, so refunds never add up to more or less than was paid.
 */
export function refundAmount(final: number, quantityTotal: number, alreadyRefunded: number, quantity: number): number {
  const before = alreadyRefunded === 0 ? 0 : Math.floor((final * alreadyRefunded) / quantityTotal);
  const after = alreadyRefunded + quantity === quantityTotal ? final : Math.floor((final * (alreadyRefunded + quantity)) / quantityTotal);
  return after - before;
}

/** Receipt number such as A-000123. */
export function receiptNumber(registerCode: string, number: number): string {
  return `${registerCode}-${String(number).padStart(6, '0')}`;
}
