import { describe, expect, it } from 'vitest';
import { addLine, buildLine, emptyCart, setSaleDiscount, updateLine } from './cart.js';
import { customerView, idleView } from './customer.js';
import type { Product } from './products.js';

const shop = { name: 'Green Cup', currency: 'USD' as const, khrPerUsd: 4100, vat: 'off' as const };
const latte: Product = {
  id: 'p1',
  nameKm: 'ឡាតេ',
  nameEn: 'Latte',
  category: 'coffee',
  price: 250,
  archived: false,
  photoUrl: null,
  optionGroups: [
    {
      id: 'g1',
      nameKm: 'ស្ករ',
      nameEn: 'Sugar',
      kind: 'one',
      options: [{ id: 'o1', nameKm: 'ផ្អែមតិច', nameEn: 'Less sweet', priceDelta: 0 }],
    },
  ],
} as Product;

describe('customer screen (FR-23, FR-27)', () => {
  it('shows items, options and totals, but never notes or discount reasons', () => {
    let cart = addLine(emptyCart(), buildLine(latte, ['o1'], 'a', 2));
    cart = updateLine(cart, 'a', { note: 'SECRET NOTE for staff', discount: { kind: 'amount', value: 50, reason: 'SECRET REASON' } });
    cart = setSaleDiscount(cart, { kind: 'percent', value: 10, reason: 'Friend of SECRET staff' });
    const view = customerView(cart, shop);
    expect(view).toMatchObject({ stage: 'order', subtotal: 500, total: 405, discount: 95 });
    expect(view.lines[0]).toEqual({
      category: 'coffee',
      nameKm: 'ឡាតេ',
      nameEn: 'Latte',
      options: [{ nameKm: 'ផ្អែមតិច', nameEn: 'Less sweet' }],
      quantity: 2,
      gross: 500,
      discount: 50,
      net: 450,
    });
    expect(JSON.stringify(view)).not.toMatch(/SECRET/);
  });

  it('an empty cart is the idle screen', () => {
    expect(customerView(emptyCart(), shop)).toEqual(idleView(shop));
  });

  it('while paying, shows the cash received and the change (FR-24)', () => {
    const cart = addLine(emptyCart(), buildLine(latte, ['o1'], 'a', 1));
    const view = customerView(cart, shop, 'paying', { usd: 500, khr: 0, changeMode: 'usd' });
    expect(view.payment).toEqual({ receivedUsd: 500, receivedKhr: 0, enough: true, short: 0, changeUsd: 250, changeKhr: 0 });
  });
});
