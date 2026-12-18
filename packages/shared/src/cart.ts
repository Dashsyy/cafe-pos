import { MAX_PRICE, roundDiv, roundRiel, type Currency } from './money.js';
import type { Category, Product } from './products.js';
import type { Role } from './accounts.js';

/**
 * The cart and its totals (FR-11 to FR-13).
 * Shared by the cashier screen and the server, so both always get the same numbers.
 * Every amount is a whole number of cents or riel (NFR-19).
 */

/** KH-05: VAT is off, or 10% already included in the prices. */
export type VatMode = 'off' | 'included10';

export const MAX_QUANTITY = 999;
export const MAX_NOTE_LENGTH = 200;
export const MAX_REASON_LENGTH = 200;

export interface Discount {
  kind: 'amount' | 'percent';
  /** For 'amount': cents or riel. For 'percent': a whole number from 1 to 100. */
  value: number;
  /** Why the discount was given (NFR-13). */
  reason: string;
}

export interface CartOption {
  groupId: string;
  optionId: string;
  nameKm: string;
  nameEn: string;
  priceDelta: number;
}

export interface CartLine {
  /** Tells lines apart on this device. */
  key: string;
  productId: string;
  nameKm: string;
  nameEn: string;
  category: Category;
  basePrice: number;
  options: CartOption[];
  quantity: number;
  /** For staff only. Never shown on the customer screen. */
  note: string;
  discount: Discount | null;
}

export interface Cart {
  lines: CartLine[];
  saleDiscount: Discount | null;
}

export const emptyCart = (): Cart => ({ lines: [], saleDiscount: null });

export class CartError extends Error {}

/** One item's price with its options. Never below zero. */
export function unitPrice(line: Pick<CartLine, 'basePrice' | 'options'>): number {
  return Math.max(0, line.options.reduce((sum, o) => sum + o.priceDelta, line.basePrice));
}

export function isValidDiscount(d: Discount): boolean {
  if (d.kind !== 'amount' && d.kind !== 'percent') return false;
  if (!Number.isSafeInteger(d.value)) return false;
  if (d.kind === 'percent' && (d.value < 1 || d.value > 100)) return false;
  if (d.kind === 'amount' && (d.value < 1 || d.value > MAX_PRICE)) return false;
  const reason = d.reason.trim();
  return reason.length > 0 && reason.length <= MAX_REASON_LENGTH;
}

/**
 * How much a discount takes off `base`. Percent discounts round half up to the cent,
 * or to the nearest 100 riel in a riel shop. Never more than the base.
 */
export function discountAmount(d: Discount | null, base: number, currency: Currency): number {
  if (!d || base <= 0) return 0;
  let amount = d.kind === 'amount' ? d.value : roundDiv(base * d.value, 100);
  if (d.kind === 'percent' && currency === 'KHR') amount = roundRiel(amount);
  return Math.min(Math.max(amount, 0), base);
}

export interface LineTotals {
  key: string;
  unitPrice: number;
  /** Before discount. */
  gross: number;
  discount: number;
  net: number;
}

export interface CartTotals {
  lines: LineTotals[];
  /** All items before any discount. */
  subtotal: number;
  lineDiscounts: number;
  saleDiscount: number;
  /** lineDiscounts + saleDiscount */
  discount: number;
  /** What the customer pays. */
  total: number;
  /** The VAT inside the total (KH-05: prices include VAT). 0 when VAT is off. */
  tax: number;
  itemCount: number;
}

/**
 * Works out the totals. Line discounts come first; the sale discount applies to what is left.
 */
export function cartTotals(cart: Cart, currency: Currency, vat: VatMode): CartTotals {
  const lines = cart.lines.map((line) => {
    const price = unitPrice(line);
    const gross = price * line.quantity;
    const discount = discountAmount(line.discount, gross, currency);
    return { key: line.key, unitPrice: price, gross, discount, net: gross - discount };
  });
  const subtotal = lines.reduce((s, l) => s + l.gross, 0);
  const lineDiscounts = lines.reduce((s, l) => s + l.discount, 0);
  const afterLines = subtotal - lineDiscounts;
  const saleDiscount = discountAmount(cart.saleDiscount, afterLines, currency);
  const total = afterLines - saleDiscount;
  // Included VAT: the tax part of a price that includes 10% is 10/110 of it.
  const tax = vat === 'included10' ? roundDiv(total * 10, 110) : 0;
  return {
    lines,
    subtotal,
    lineDiscounts,
    saleDiscount,
    discount: lineDiscounts + saleDiscount,
    total,
    tax,
    itemCount: cart.lines.reduce((s, l) => s + l.quantity, 0),
  };
}

/**
 * FR-12: a cashier may discount at most `maxPercent` of what each discount applies to.
 * Owners have no limit. Returns the keys of the discounts that are too big ('sale' for the whole sale).
 */
export function discountsOverLimit(cart: Cart, totals: CartTotals, role: Role, maxPercent: number): string[] {
  if (role === 'owner') return [];
  const over: string[] = [];
  for (const l of totals.lines) {
    if (l.discount * 100 > maxPercent * l.gross) over.push(l.key);
  }
  const afterLines = totals.subtotal - totals.lineDiscounts;
  if (cart.saleDiscount && totals.saleDiscount * 100 > maxPercent * afterLines) over.push('sale');
  return over;
}

/**
 * Makes a cart line from a product and the chosen option ids (FR-07).
 * "Pick one" groups need exactly one choice; "pick any" groups take any number.
 */
export function buildLine(product: Product, chosenOptionIds: string[], key: string, quantity = 1): CartLine {
  const chosen = new Set(chosenOptionIds);
  const options: CartOption[] = [];
  for (const g of product.optionGroups) {
    const picked = g.options.filter((o) => chosen.has(o.id));
    if (g.kind === 'one' && picked.length !== 1) throw new CartError(`Pick one choice for ${g.nameEn || g.nameKm}`);
    for (const o of picked) {
      options.push({ groupId: g.id, optionId: o.id, nameKm: o.nameKm, nameEn: o.nameEn, priceDelta: o.priceDelta });
      chosen.delete(o.id);
    }
  }
  if (chosen.size > 0) throw new CartError('Unknown option');
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) throw new CartError('Bad quantity');
  return {
    key,
    productId: product.id,
    nameKm: product.nameKm,
    nameEn: product.nameEn,
    category: product.category,
    basePrice: product.price,
    options,
    quantity,
    note: '',
    discount: null,
  };
}

const sameOptions = (a: CartOption[], b: CartOption[]) =>
  a.length === b.length && a.every((o) => b.some((x) => x.optionId === o.optionId));

/** Adds a line. The same item with the same options (and no note or discount) adds to its quantity instead. */
export function addLine(cart: Cart, line: CartLine): Cart {
  const same = cart.lines.find(
    (l) => l.productId === line.productId && !l.note && !l.discount && sameOptions(l.options, line.options),
  );
  if (same) {
    return {
      ...cart,
      lines: cart.lines.map((l) =>
        l === same ? { ...l, quantity: Math.min(MAX_QUANTITY, l.quantity + line.quantity) } : l,
      ),
    };
  }
  return { ...cart, lines: [...cart.lines, line] };
}

export function updateLine(cart: Cart, key: string, change: Partial<Pick<CartLine, 'quantity' | 'note' | 'discount'>>): Cart {
  if (change.quantity !== undefined) {
    if (!Number.isSafeInteger(change.quantity) || change.quantity < 1 || change.quantity > MAX_QUANTITY) {
      throw new CartError('Bad quantity');
    }
  }
  if (change.note !== undefined && change.note.length > MAX_NOTE_LENGTH) throw new CartError('Note too long');
  if (change.discount && !isValidDiscount(change.discount)) throw new CartError('Bad discount');
  return { ...cart, lines: cart.lines.map((l) => (l.key === key ? { ...l, ...change } : l)) };
}

export function removeLine(cart: Cart, key: string): Cart {
  return { ...cart, lines: cart.lines.filter((l) => l.key !== key) };
}

export function setSaleDiscount(cart: Cart, discount: Discount | null): Cart {
  if (discount && !isValidDiscount(discount)) throw new CartError('Bad discount');
  return { ...cart, saleDiscount: discount };
}

/**
 * Brings a saved cart up to date with the current menu: new prices and names are used,
 * and lines whose product or options are gone or archived are dropped.
 */
export function refreshCart(cart: Cart, products: Product[]): Cart {
  const lines: CartLine[] = [];
  for (const line of cart.lines) {
    const product = products.find((p) => p.id === line.productId && !p.archived);
    if (!product) continue;
    const stillThere = new Set(product.optionGroups.flatMap((g) => g.options.map((o) => o.id)));
    const chosen = line.options.map((o) => o.optionId).filter((id) => stillThere.has(id));
    try {
      const fresh = buildLine(product, chosen, line.key, line.quantity);
      lines.push({ ...fresh, note: line.note, discount: line.discount });
    } catch {
      // A "pick one" choice is gone, so this line no longer makes sense.
    }
  }
  return { ...cart, lines };
}
