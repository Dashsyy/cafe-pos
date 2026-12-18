import { changeChoices, type ChangeMode } from './cash.js';
import { cartTotals, type Cart, type CartLine, type CartTotals, type Discount, type VatMode } from './cart.js';
import type { Category } from './products.js';
import type { Currency } from './money.js';

/** One item as the register saw it: product, options with their prices, quantity, note and discount. */
export type SaleLineInput = Omit<CartLine, 'key'>;

/** The shop settings the register used for the sale. */
export interface SaleSettings {
  currency: Currency;
  khrPerUsd: number;
  vat: VatMode;
}

/**
 * Why the owner should look at a sale that was made offline (NFR-04):
 * - prices_changed: the menu, VAT or riel rate on the server was different from the register's copy.
 * - discount_over_limit: a cashier gave more discount than the shop allows.
 * - not_enough_cash: the cash recorded does not cover the total.
 * - renumbered: the receipt number was already used, so the sale got a new one.
 * - khqr_marked_paid: a KHQR sale was marked paid by hand, without the provider's confirmation (FR-18).
 */
export type ReviewFlag = 'prices_changed' | 'discount_over_limit' | 'not_enough_cash' | 'renumbered' | 'khqr_marked_paid';
export const REVIEW_FLAGS: readonly ReviewFlag[] = ['prices_changed', 'discount_over_limit', 'not_enough_cash', 'renumbered', 'khqr_marked_paid'];

/** What the register sends to complete a cash sale. */
export interface NewSale {
  /** Made on the device. Sending the same sale twice saves it once. */
  id: string;
  /** This register's next receipt number. */
  number: number;
  /** Who made the sale. */
  staffId: string;
  /** The register's open shift (FR-30). Cash goes into that shift's drawer. */
  shiftId: string | null;
  /** When the sale was made, by the register's clock. Only used for offline sales. */
  createdAt: string;
  /**
   * True when the sale was made without internet and is sent later (NFR-04).
   * The server then keeps the sale as the customer paid it, and flags anything odd for the owner.
   * When false, the server refuses a sale whose prices are out of date.
   */
  offline: boolean;
  settings: SaleSettings;
  lines: SaleLineInput[];
  saleDiscount: Discount | null;
  /** The total the cashier saw. */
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
  /** Made without internet and sent later. */
  offline: boolean;
  /** Things for the owner to check, and who checked them. */
  review: { flags: ReviewFlag[]; checkedBy: { staffName: string; at: string } | null };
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
    method: 'cash' | 'khqr';
    /** Cash: what the customer gave. KHQR: the amount paid, in the sale's currency. */
    receivedUsd: number;
    receivedKhr: number;
    changeMode: ChangeMode;
    changeUsd: number;
    changeKhr: number;
    /** KHQR only: the payment reference, and the reason if it was marked paid by hand. */
    reference: string | null;
    manualReason: string | null;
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
  offline: boolean;
  /** Flagged and not yet checked by an owner. */
  needsReview: boolean;
}

/** Makes a cart from the lines of a sale, so its totals can be worked out. */
export function cartFromSale(lines: SaleLineInput[], saleDiscount: Discount | null): Cart {
  return { lines: lines.map((l, i) => ({ ...l, key: String(i) })), saleDiscount };
}

export interface PricedSale {
  totals: CartTotals;
  /** Each line's share of the total, after the whole-sale discount. */
  finals: number[];
  enough: boolean;
  change: { usd: number; khr: number };
}

/** Works out a sale's totals and change. The register and the server use the same code, so they always agree. */
export function priceSale(cart: Cart, settings: SaleSettings, payment: NewSale['payment']): PricedSale {
  const totals = cartTotals(cart, settings.currency, settings.vat);
  const shares = allocateSaleDiscount(
    totals.lines.map((l) => l.net),
    totals.saleDiscount,
  );
  const choices = changeChoices(totals.total, settings.currency, settings.khrPerUsd, {
    usd: payment.receivedUsd,
    khr: payment.receivedKhr,
  });
  return {
    totals,
    finals: totals.lines.map((l, i) => l.net - shares[i]!),
    enough: choices.enough,
    change: choices[payment.changeMode],
  };
}

/**
 * The receipt for a sale that is still waiting to be sent, made on the register (NFR-04).
 * It matches what the server will save, so a reprint later shows the same numbers.
 */
export function pendingSaleRecord(
  sale: NewSale,
  info: { registerCode: string; staffName: string; shopName: string; tin: string; receiptEnglish: boolean },
): SaleRecord {
  const cart = cartFromSale(sale.lines, sale.saleDiscount);
  const priced = priceSale(cart, sale.settings, sale.payment);
  const { totals } = priced;
  return {
    id: sale.id,
    receiptNo: receiptNumber(info.registerCode, sale.number),
    createdAt: sale.createdAt,
    offline: true,
    review: { flags: [], checkedBy: null },
    staffName: info.staffName,
    shopName: info.shopName,
    currency: sale.settings.currency,
    khrPerUsd: sale.settings.khrPerUsd,
    vat: sale.settings.vat,
    tin: sale.settings.vat === 'included10' ? info.tin : '',
    receiptEnglish: info.receiptEnglish,
    subtotal: totals.subtotal,
    lineDiscounts: totals.lineDiscounts,
    saleDiscount: totals.saleDiscount,
    saleDiscountReason: sale.saleDiscount?.reason.trim() ?? null,
    total: totals.total,
    tax: totals.tax,
    lines: cart.lines.map((l, i) => {
      const lt = totals.lines[i]!;
      return {
        id: `${sale.id}-${i}`,
        nameKm: l.nameKm,
        nameEn: l.nameEn,
        category: l.category,
        options: l.options.map((o) => ({ nameKm: o.nameKm, nameEn: o.nameEn, priceDelta: o.priceDelta })),
        quantity: l.quantity,
        unitPrice: lt.unitPrice,
        gross: lt.gross,
        discount: lt.discount,
        discountReason: l.discount?.reason.trim() ?? null,
        net: lt.net,
        final: priced.finals[i]!,
        note: l.note.trim(),
        refundedQuantity: 0,
      };
    }),
    payment: {
      method: 'cash',
      receivedUsd: sale.payment.receivedUsd,
      receivedKhr: sale.payment.receivedKhr,
      changeMode: sale.payment.changeMode,
      changeUsd: priced.change.usd,
      changeKhr: priced.change.khr,
      reference: null,
      manualReason: null,
    },
    void: null,
    refunds: [],
    refundedAmount: 0,
  };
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

/** "A-000123" -> 123 */
export function receiptNumberOf(receiptNo: string): number {
  return Number(receiptNo.split('-').at(-1));
}

// ---- KHQR (FR-17, FR-18, KH-03, KH-04) ----

/** A KHQR sale before payment: the order, checked by the server. The receipt number comes when it is paid. */
export type NewKhqrSale = Omit<NewSale, 'number' | 'payment' | 'offline' | 'createdAt'>;

export type KhqrStatus = 'pending' | 'paid' | 'cancelled' | 'expired';

export interface KhqrRequest {
  id: string;
  /** Matches the payment to its sale (KH-04). Printed on the receipt. */
  reference: string;
  /** The KHQR text the QR code is drawn from. The amount is inside it (KH-03). */
  qr: string;
  amount: number;
  currency: Currency;
  expiresAt: string;
  status: KhqrStatus;
  /** Set once paid. */
  sale: SaleRecord | null;
  /** True with the test provider: nobody can really pay. */
  test: boolean;
}

/**
 * Money that arrived but cannot go to a sale (KH-04), so it should be given back:
 * - extra_payment: the QR was paid a second time.
 * - late_payment: paid after the cashier cancelled it, or after it expired.
 * - wrong_amount: the amount paid is not the amount asked for.
 */
export type KhqrProblemKind = 'extra_payment' | 'late_payment' | 'wrong_amount';

export interface KhqrProblem {
  id: string;
  kind: KhqrProblemKind;
  reference: string;
  amount: number;
  currency: Currency;
  transactionId: string;
  at: string;
  refunded: { staffName: string; reason: string; at: string } | null;
}
