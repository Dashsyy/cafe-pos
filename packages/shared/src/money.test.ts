import { describe, expect, it } from 'vitest';
import { addMoney, formatMoney, khr, MoneyError, usd } from './money.js';

describe('money (NFR-19)', () => {
  it('accepts whole cents and whole riel', () => {
    expect(usd(250)).toEqual({ currency: 'USD', amount: 250 });
    expect(khr(10000)).toEqual({ currency: 'KHR', amount: 10000 });
  });

  it('refuses decimals, so floating-point money can never be stored', () => {
    expect(() => usd(2.5)).toThrow(MoneyError);
    expect(() => khr(100.1)).toThrow(MoneyError);
    expect(() => usd(Number.NaN)).toThrow(MoneyError);
  });

  it('adds without rounding errors', () => {
    // 0.1 + 0.2 is not 0.3 with decimals; with cents it is exact.
    expect(addMoney(usd(10), usd(20))).toEqual(usd(30));
  });

  it('refuses to add USD and riel together', () => {
    expect(() => addMoney(usd(100), khr(4000))).toThrow(MoneyError);
  });

  it('formats for display', () => {
    expect(formatMoney(usd(250))).toBe('$2.50');
    expect(formatMoney(usd(5))).toBe('$0.05');
    expect(formatMoney(usd(123456))).toBe('$1,234.56');
    expect(formatMoney(usd(-150))).toBe('-$1.50');
    expect(formatMoney(khr(10000))).toBe('10,000៛');
  });
});
