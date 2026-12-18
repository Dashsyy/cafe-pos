import { describe, expect, it } from 'vitest';
import { buildKhqr, crc16, khqrAmount, readKhqr } from './format.js';

describe('KHQR text (KH-03)', () => {
  it('uses the standard checksum', () => {
    expect(crc16('123456789')).toBe('29B1'); // the known check value of CRC-16/CCITT-FALSE
  });

  it('writes amounts from whole units, with no decimals for riel', () => {
    expect(khqrAmount(150, 'USD')).toBe('1.50');
    expect(khqrAmount(5, 'USD')).toBe('0.05');
    expect(khqrAmount(1000, 'USD')).toBe('10.00');
    expect(khqrAmount(6200, 'KHR')).toBe('6200');
    expect(() => khqrAmount(0, 'USD')).toThrow();
  });

  it('makes a dynamic code with the amount, currency and reference, and a valid checksum', () => {
    const text = buildKhqr({
      accountId: 'test@fakebank',
      merchantName: 'Green Cup កាហ្វេ',
      merchantCity: 'Phnom Penh',
      amount: 450,
      currency: 'USD',
      billNumber: 'K7QX2M9PDA',
      createdAt: new Date(1_000),
      expiresAt: new Date(901_000),
    });
    const f = readKhqr(text);
    expect(f['01']).toBe('12');
    expect(f['53']).toBe('840');
    expect(f['54']).toBe('4.50');
    expect(f['59']).toBe('Green Cup');
    expect(readKhqr(f['62']!)['01']).toBe('K7QX2M9PDA');
    expect(f['63']).toBe(crc16(text.slice(0, -4)));

    const riel = readKhqr(buildKhqr({ accountId: 'a@b', merchantName: 'X', merchantCity: 'PP', amount: 18500, currency: 'KHR', billNumber: 'R', createdAt: new Date(), expiresAt: new Date() }));
    expect(riel['53']).toBe('116');
    expect(riel['54']).toBe('18500');
  });
});
