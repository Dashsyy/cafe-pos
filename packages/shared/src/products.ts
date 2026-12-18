import type { Currency } from './money.js';

/** The four menu categories. Each one has its own color in the design. */
export type Category = 'coffee' | 'tea' | 'fruit' | 'food';
export const CATEGORIES: readonly Category[] = ['coffee', 'tea', 'fruit', 'food'];

/** "one": the customer picks exactly one (like Size). "many": any number (like Extras). */
export type OptionGroupKind = 'one' | 'many';

export const MAX_OPTION_GROUPS = 10;
export const MAX_OPTIONS_PER_GROUP = 20;

export interface ProductOption {
  id: string;
  nameKm: string;
  nameEn: string;
  /** Added to the product price, in the shop's currency. Can be negative. */
  priceDelta: number;
}

export interface OptionGroup {
  id: string;
  nameKm: string;
  nameEn: string;
  kind: OptionGroupKind;
  options: ProductOption[];
}

export interface Product {
  id: string;
  nameKm: string;
  nameEn: string;
  category: Category;
  /** In the shop's currency: whole cents or whole riel. */
  price: number;
  photoUrl: string | null;
  archived: boolean;
  optionGroups: OptionGroup[];
}

/** What the owner sends to create or change a product. Leave out an id to add a new group or option. */
export interface ProductInput {
  nameKm: string;
  nameEn: string;
  category: Category;
  price: number;
  optionGroups: {
    id?: string;
    nameKm: string;
    nameEn: string;
    kind: OptionGroupKind;
    options: { id?: string; nameKm: string; nameEn: string; priceDelta: number }[];
  }[];
}

export interface ShopSettings {
  name: string;
  currency: Currency;
  /** How many riel make one US dollar, set by the owner (KH-01). */
  khrPerUsd: number;
  /** KH-05 */
  vat: 'off' | 'included10';
  /** FR-12: the biggest discount a cashier may give, in percent. */
  cashierMaxDiscountPercent: number;
  /** KH-06: tax number printed on receipts when VAT is on. */
  tin: string;
  /** KH-06: print English below the Khmer on receipts. */
  receiptEnglish: boolean;
}
