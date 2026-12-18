import { describe, expect, it } from 'vitest';
import { addMoney, formatMoney, inOtherCurrency, khr, moneyInputText, MoneyError, parseMoneyInput, roundRiel, usd } from './money.js';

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

describe('reading typed prices', () => {
  it('reads dollars into cents without decimal maths', () => {
    expect(parseMoneyInput('2.50', 'USD')).toBe(250);
    expect(parseMoneyInput('2.5', 'USD')).toBe(250);
    expect(parseMoneyInput('2', 'USD')).toBe(200);
    expect(parseMoneyInput('$1,234.05', 'USD')).toBe(123405);
    expect(parseMoneyInput('0.29', 'USD')).toBe(29);
  });

  it('reads riel', () => {
    expect(parseMoneyInput('10000', 'KHR')).toBe(10000);
    expect(parseMoneyInput('10,000៛', 'KHR')).toBe(10000);
  });

  it('refuses text that is not a price', () => {
    for (const bad of ['', 'abc', '2.505', '.5', '1.2.3', '-1']) expect(parseMoneyInput(bad, 'USD')).toBeNull();
    for (const bad of ['10.5', 'x', '-100']) expect(parseMoneyInput(bad, 'KHR')).toBeNull();
    expect(parseMoneyInput('99999999999', 'KHR')).toBeNull();
  });

  it('allows a minus only when asked', () => {
    expect(parseMoneyInput('-0.50', 'USD', true)).toBe(-50);
    expect(parseMoneyInput('-500', 'KHR', true)).toBe(-500);
    expect(parseMoneyInput('-0', 'USD', true)).toBe(0);
  });

  it('turns amounts back into input text', () => {
    expect(moneyInputText(250, 'USD')).toBe('2.50');
    expect(moneyInputText(-5, 'USD')).toBe('-0.05');
    expect(moneyInputText(10000, 'KHR')).toBe('10000');
  });
});

describe('the other currency (KH-01)', () => {
  it('turns dollars into riel at the owner rate, rounded to 100 riel', () => {
    expect(inOtherCurrency(usd(250), 4100)).toEqual(khr(10300)); // 10,250 -> 10,300
    expect(inOtherCurrency(usd(100), 4100)).toEqual(khr(4100));
    expect(inOtherCurrency(usd(1), 4100)).toEqual(khr(0)); // 41 riel -> 0
    expect(inOtherCurrency(usd(-250), 4100)).toEqual(khr(-10300));
  });

  it('turns riel into dollars, rounded to the cent', () => {
    expect(inOtherCurrency(khr(10000), 4100)).toEqual(usd(244)); // 2.439 -> 2.44
    expect(inOtherCurrency(khr(4100), 4100)).toEqual(usd(100));
  });

  it('rounds riel half up', () => {
    expect(roundRiel(10050)).toBe(10100);
    expect(roundRiel(10049)).toBe(10000);
  });
});
