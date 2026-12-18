import { describe, expect, it } from 'vitest';
import {
  addLine,
  buildLine,
  CartError,
  cartTotals,
  discountAmount,
  discountsOverLimit,
  emptyCart,
  isValidDiscount,
  refreshCart,
  removeLine,
  setSaleDiscount,
  updateLine,
  type Cart,
} from './cart.js';
import type { Product } from './products.js';

const latte: Product = {
  id: 'p-latte',
  nameKm: 'ឡាតេ',
  nameEn: 'Latte',
  category: 'coffee',
  price: 250,
  photoUrl: null,
  archived: false,
  optionGroups: [
    {
      id: 'g-size',
      nameKm: 'ទំហំ',
      nameEn: 'Size',
      kind: 'one',
      options: [
        { id: 'o-small', nameKm: 'តូច', nameEn: 'Small', priceDelta: -25 },
        { id: 'o-large', nameKm: 'ធំ', nameEn: 'Large', priceDelta: 50 },
      ],
    },
    {
      id: 'g-extra',
      nameKm: 'បន្ថែម',
      nameEn: 'Extras',
      kind: 'many',
      options: [
        { id: 'o-shot', nameKm: 'កាហ្វេបន្ថែម', nameEn: 'Extra shot', priceDelta: 50 },
        { id: 'o-sweet', nameKm: 'ស្ករតិច', nameEn: 'Less sweet', priceDelta: 0 },
      ],
    },
  ],
};

const tea: Product = { ...latte, id: 'p-tea', nameEn: 'Tea', category: 'tea', price: 199, optionGroups: [] };

const reason = 'Regular customer';

describe('building lines with options (FR-07)', () => {
  it('adds option prices to the item price', () => {
    const line = buildLine(latte, ['o-large', 'o-shot'], 'a');
    expect(line.options.map((o) => o.nameEn)).toEqual(['Large', 'Extra shot']);
    const t = cartTotals({ lines: [line], saleDiscount: null }, 'USD', 'off');
    expect(t.lines[0]!.unitPrice).toBe(350);
  });

  it('needs exactly one choice in a "pick one" group', () => {
    expect(() => buildLine(latte, [], 'a')).toThrow(CartError);
    expect(() => buildLine(latte, ['o-small', 'o-large'], 'a')).toThrow(CartError);
  });

  it('refuses options from another product', () => {
    expect(() => buildLine(latte, ['o-small', 'nope'], 'a')).toThrow(CartError);
  });

  it('never lets an item cost less than zero', () => {
    const cheap = { ...latte, price: 10 };
    const t = cartTotals({ lines: [buildLine(cheap, ['o-small'], 'a')], saleDiscount: null }, 'USD', 'off');
    expect(t.lines[0]!.unitPrice).toBe(0);
  });
});

describe('changing the cart (FR-11)', () => {
  it('adds the same item twice as quantity 2, but different options as a new line', () => {
    let cart = addLine(emptyCart(), buildLine(latte, ['o-large'], 'a'));
    cart = addLine(cart, buildLine(latte, ['o-large'], 'b'));
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]!.quantity).toBe(2);
    cart = addLine(cart, buildLine(latte, ['o-small'], 'c'));
    expect(cart.lines).toHaveLength(2);
  });

  it('keeps a line with a note separate', () => {
    let cart = addLine(emptyCart(), buildLine(tea, [], 'a'));
    cart = updateLine(cart, 'a', { note: 'no ice' });
    cart = addLine(cart, buildLine(tea, [], 'b'));
    expect(cart.lines.map((l) => [l.key, l.quantity, l.note])).toEqual([
      ['a', 1, 'no ice'],
      ['b', 1, ''],
    ]);
  });

  it('changes quantity, refuses bad quantities, and removes lines', () => {
    let cart = addLine(emptyCart(), buildLine(tea, [], 'a'));
    cart = updateLine(cart, 'a', { quantity: 3 });
    expect(cartTotals(cart, 'USD', 'off').total).toBe(597);
    expect(() => updateLine(cart, 'a', { quantity: 0 })).toThrow(CartError);
    expect(() => updateLine(cart, 'a', { quantity: 1.5 })).toThrow(CartError);
    expect(() => updateLine(cart, 'a', { quantity: 1000 })).toThrow(CartError);
    expect(removeLine(cart, 'a').lines).toHaveLength(0);
  });
});

describe('discounts (FR-12)', () => {
  it('checks discounts have a whole value and a reason', () => {
    expect(isValidDiscount({ kind: 'percent', value: 10, reason })).toBe(true);
    expect(isValidDiscount({ kind: 'percent', value: 0, reason })).toBe(false);
    expect(isValidDiscount({ kind: 'percent', value: 101, reason })).toBe(false);
    expect(isValidDiscount({ kind: 'percent', value: 12.5, reason })).toBe(false);
    expect(isValidDiscount({ kind: 'amount', value: 50, reason: '  ' })).toBe(false);
  });

  it('rounds percent discounts half up to the cent', () => {
    // 15% of $1.99 = 29.85 cents -> 30
    expect(discountAmount({ kind: 'percent', value: 15, reason }, 199, 'USD')).toBe(30);
    // 10% of $2.25 = 22.5 cents -> 23
    expect(discountAmount({ kind: 'percent', value: 10, reason }, 225, 'USD')).toBe(23);
  });

  it('rounds percent discounts to 100 riel in a riel shop', () => {
    // 15% of 9,000 riel = 1,350 -> 1,400
    expect(discountAmount({ kind: 'percent', value: 15, reason }, 9000, 'KHR')).toBe(1400);
  });

  it('never takes off more than the price', () => {
    expect(discountAmount({ kind: 'amount', value: 500, reason }, 199, 'USD')).toBe(199);
  });

  it('applies line discounts first, then the sale discount to what is left', () => {
    let cart: Cart = emptyCart();
    cart = addLine(cart, buildLine(latte, ['o-large'], 'a', 2)); // 2 x 3.00 = 6.00
    cart = addLine(cart, buildLine(tea, [], 'b')); // 1.99
    cart = updateLine(cart, 'a', { discount: { kind: 'amount', value: 100, reason } }); // -1.00
    cart = setSaleDiscount(cart, { kind: 'percent', value: 10, reason }); // 10% of 6.99 = 0.699 -> 0.70

    const t = cartTotals(cart, 'USD', 'off');
    expect(t).toMatchObject({ subtotal: 799, lineDiscounts: 100, saleDiscount: 70, discount: 170, total: 629, tax: 0, itemCount: 3 });
    expect(t.lines.map((l) => [l.gross, l.discount, l.net])).toEqual([
      [600, 100, 500],
      [199, 0, 199],
    ]);
  });

  it('a cashier may not go over the limit; an owner may', () => {
    let cart = addLine(emptyCart(), buildLine(tea, [], 'a', 5)); // 9.95
    cart = updateLine(cart, 'a', { discount: { kind: 'percent', value: 20, reason } });
    let t = cartTotals(cart, 'USD', 'off');
    expect(discountsOverLimit(cart, t, 'cashier', 20)).toEqual([]);

    cart = updateLine(cart, 'a', { discount: { kind: 'amount', value: 200, reason } }); // 2.00 of 9.95 = 20.1%
    t = cartTotals(cart, 'USD', 'off');
    expect(discountsOverLimit(cart, t, 'cashier', 20)).toEqual(['a']);
    expect(discountsOverLimit(cart, t, 'owner', 20)).toEqual([]);

    cart = updateLine(cart, 'a', { discount: null });
    cart = setSaleDiscount(cart, { kind: 'percent', value: 25, reason });
    t = cartTotals(cart, 'USD', 'off');
    expect(discountsOverLimit(cart, t, 'cashier', 20)).toEqual(['sale']);
  });
});

describe('totals and tax (FR-13, KH-05)', () => {
  it('shows no tax when VAT is off', () => {
    const cart = addLine(emptyCart(), buildLine(tea, [], 'a'));
    expect(cartTotals(cart, 'USD', 'off')).toMatchObject({ subtotal: 199, discount: 0, total: 199, tax: 0 });
  });

  it('shows the VAT already inside the price when VAT is 10% included', () => {
    // $11.00 includes $1.00 VAT.
    const cart = addLine(emptyCart(), buildLine({ ...tea, price: 1100 }, [], 'a'));
    expect(cartTotals(cart, 'USD', 'included10')).toMatchObject({ total: 1100, tax: 100 });
    // 10,000 riel includes 909.09 -> 909 riel VAT. The total does not change.
    const riel = addLine(emptyCart(), buildLine({ ...tea, price: 10000 }, [], 'a'));
    expect(cartTotals(riel, 'KHR', 'included10')).toMatchObject({ total: 10000, tax: 909 });
  });

  it('works out an empty cart', () => {
    expect(cartTotals(emptyCart(), 'USD', 'included10')).toMatchObject({ subtotal: 0, total: 0, tax: 0, itemCount: 0 });
  });

  it('gives whole numbers for every amount, whatever the inputs', () => {
    let cart = emptyCart();
    for (let i = 1; i <= 20; i++) {
      cart = addLine(cart, buildLine({ ...tea, id: `p${i}`, price: 37 * i + 3 }, [], `k${i}`, (i % 4) + 1));
      if (i % 3 === 0) cart = updateLine(cart, `k${i}`, { discount: { kind: 'percent', value: 7 * (i % 5) + 3, reason } });
    }
    cart = setSaleDiscount(cart, { kind: 'percent', value: 13, reason });
    const t = cartTotals(cart, 'USD', 'included10');
    for (const v of [t.subtotal, t.discount, t.total, t.tax, ...t.lines.flatMap((l) => [l.gross, l.discount, l.net])]) {
      expect(Number.isSafeInteger(v)).toBe(true);
    }
    expect(t.subtotal - t.discount).toBe(t.total);
  });
});

describe('keeping a saved cart up to date', () => {
  it('uses new prices, and drops archived products and removed options', () => {
    let cart = addLine(emptyCart(), buildLine(latte, ['o-large', 'o-shot'], 'a'));
    cart = addLine(cart, buildLine(tea, [], 'b'));
    cart = updateLine(cart, 'a', { note: 'hot' });

    const newLatte: Product = {
      ...latte,
      price: 275,
      optionGroups: [latte.optionGroups[0]!, { ...latte.optionGroups[1]!, options: [latte.optionGroups[1]!.options[1]!] }],
    };
    const fresh = refreshCart(cart, [newLatte, { ...tea, archived: true }]);
    expect(fresh.lines).toHaveLength(1);
    expect(fresh.lines[0]).toMatchObject({ key: 'a', basePrice: 275, note: 'hot' });
    expect(fresh.lines[0]!.options.map((o) => o.nameEn)).toEqual(['Large']);
  });
});
