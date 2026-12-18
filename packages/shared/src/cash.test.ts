import { describe, expect, it } from 'vitest';
import { amountDue, changeChoices, suggestedChangeMode } from './cash.js';
import { allocateSaleDiscount, receiptNumber, refundAmount } from './sales.js';

const RATE = 4100;

describe('amount due (KH-01, KH-02)', () => {
  it('asks for dollars, or riel rounded to 100', () => {
    expect(amountDue(830, 'USD', RATE)).toEqual({ usd: 830, khr: 34000 }); // 34,030 -> 34,000
    expect(amountDue(10050, 'KHR', RATE)).toEqual({ usd: 245, khr: 10100 });
  });
});

describe('change (FR-16, KH-02)', () => {
  it('gives change from dollars three ways', () => {
    // Due $8.30, paid $10.00: change $1.70.
    const c = changeChoices(830, 'USD', RATE, { usd: 1000, khr: 0 });
    expect(c.enough).toBe(true);
    expect(c.usd).toEqual({ usd: 170, khr: 0 });
    expect(c.khr).toEqual({ usd: 0, khr: 7000 }); // 6,970 -> 7,000
    expect(c.mixed).toEqual({ usd: 100, khr: 2900 }); // $1 + 2,870 -> 2,900
    expect(suggestedChangeMode(c, { usd: 1000, khr: 0 })).toBe('mixed');
  });

  it('suggests dollars when the change is whole dollars', () => {
    const c = changeChoices(800, 'USD', RATE, { usd: 1000, khr: 0 });
    expect(c.mixed).toEqual({ usd: 200, khr: 0 });
    expect(suggestedChangeMode(c, { usd: 1000, khr: 0 })).toBe('usd');
  });

  it('accepts riel only, up to 50 riel short because of rounding', () => {
    // Due $8.30 = 34,030 riel. 34,000 riel is enough (rounded), 33,900 is not.
    expect(changeChoices(830, 'USD', RATE, { usd: 0, khr: 34000 })).toMatchObject({ enough: true, khr: { khr: 0 } });
    const short = changeChoices(830, 'USD', RATE, { usd: 0, khr: 33900 });
    expect(short.enough).toBe(false);
    expect(short.short).toBe(4); // 4 cents (about 130 riel)
  });

  it('accepts a mix of dollars and riel', () => {
    // Due $8.30: $8 + 1,300 riel (=$0.317). Change 0.017 = 70 riel -> 100 riel.
    const c = changeChoices(830, 'USD', RATE, { usd: 800, khr: 1300 });
    expect(c.enough).toBe(true);
    expect(c.khr.khr).toBe(100);
  });

  it('works in a riel shop', () => {
    const c = changeChoices(9500, 'KHR', RATE, { usd: 0, khr: 10000 });
    expect(c.khr).toEqual({ usd: 0, khr: 500 });
    const usd = changeChoices(9500, 'KHR', RATE, { usd: 500, khr: 0 }); // $5 = 20,500 riel
    expect(usd.mixed).toEqual({ usd: 200, khr: 2800 }); // 11,000 riel = $2 + 2,800
    expect(changeChoices(9500, 'KHR', RATE, { usd: 0, khr: 9000 })).toMatchObject({ enough: false, short: 500 });
  });

  it('says how much is missing in dollars', () => {
    expect(changeChoices(830, 'USD', RATE, { usd: 500, khr: 0 })).toMatchObject({ enough: false, short: 330 });
  });

  it('gives no change for the exact amount', () => {
    const c = changeChoices(830, 'USD', RATE, { usd: 830, khr: 0 });
    expect(c).toMatchObject({ enough: true, usd: { usd: 0 }, khr: { khr: 0 }, mixed: { usd: 0, khr: 0 } });
  });
});

describe('sharing the whole-sale discount over lines', () => {
  it('adds up exactly', () => {
    const shares = allocateSaleDiscount([500, 199, 301], 100);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
    expect(shares).toEqual([50, 20, 30]);
    const odd = allocateSaleDiscount([1, 1, 1], 2);
    expect(odd).toEqual([1, 1, 0]);
    expect(allocateSaleDiscount([0, 0], 0)).toEqual([0, 0]);
  });
});

describe('refund amounts', () => {
  it('splits a line evenly and never gives back more than was paid', () => {
    // 3 items that cost 1.00 in all.
    const first = refundAmount(100, 3, 0, 1);
    const second = refundAmount(100, 3, 1, 1);
    const last = refundAmount(100, 3, 2, 1);
    expect([first, second, last]).toEqual([33, 33, 34]);
    expect(first + second + last).toBe(100);
    expect(refundAmount(100, 3, 0, 3)).toBe(100);
  });
});

describe('receipt numbers', () => {
  it('pads to six digits', () => {
    expect(receiptNumber('A', 123)).toBe('A-000123');
  });
});
