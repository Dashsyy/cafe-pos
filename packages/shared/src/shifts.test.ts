import { describe, expect, it } from 'vitest';
import { cambodiaDate, cashDifference, drawerEffect, expectedCash, refundCash } from './shifts.js';

describe('shift cash (FR-30)', () => {
  it('a cash payment leaves what was given less the change, per currency', () => {
    // $10 given for $8.50, change $1 and 2,100 riel.
    expect(drawerEffect({ receivedUsd: 1000, receivedKhr: 0, changeUsd: 100, changeKhr: 2100 })).toEqual({ usd: 900, khr: -2100 });
  });

  it('expected = start + cash sales - cash paid back; difference = counted - expected', () => {
    const expected = expectedCash({ usd: 2000, khr: 40000 }, { usd: 900, khr: -2100 }, refundCash(150, 'USD'));
    expect(expected).toEqual({ usd: 2750, khr: 37900 });
    expect(cashDifference({ usd: 2700, khr: 38000 }, expected)).toEqual({ usd: -50, khr: 100 });
    expect(refundCash(6000, 'KHR')).toEqual({ usd: 0, khr: 6000 });
  });

  it('the day is counted in Cambodia time (UTC+7)', () => {
    expect(cambodiaDate(new Date('2026-12-18T16:59:00Z'))).toBe('2026-12-18');
    expect(cambodiaDate(new Date('2026-12-18T17:00:00Z'))).toBe('2026-12-19');
  });
});
