import { describe, expect, it } from 'vitest';
import { cleanName, isValidEmail, isValidName, isValidPassword, isValidPin, normalizeEmail } from './accounts.js';

describe('PIN rules (FR-03)', () => {
  it('accepts 4 to 6 digits', () => {
    expect(isValidPin('1234')).toBe(true);
    expect(isValidPin('12345')).toBe(true);
    expect(isValidPin('123456')).toBe(true);
  });

  it('refuses too short, too long, or not digits', () => {
    expect(isValidPin('123')).toBe(false);
    expect(isValidPin('1234567')).toBe(false);
    expect(isValidPin('12a4')).toBe(false);
    expect(isValidPin(' 1234')).toBe(false);
    expect(isValidPin('')).toBe(false);
  });
});

describe('email', () => {
  it('ignores case and spaces', () => {
    expect(normalizeEmail('  Owner@Cafe.COM ')).toBe('owner@cafe.com');
  });

  it('checks the shape', () => {
    expect(isValidEmail('owner@cafe.com')).toBe(true);
    expect(isValidEmail('owner@cafe')).toBe(false);
    expect(isValidEmail('owner cafe.com')).toBe(false);
  });
});

describe('password and names', () => {
  it('needs at least 8 characters', () => {
    expect(isValidPassword('1234567')).toBe(false);
    expect(isValidPassword('12345678')).toBe(true);
  });

  it('cleans names and refuses empty ones', () => {
    expect(cleanName('  Sok   Dara ')).toBe('Sok Dara');
    expect(isValidName('   ')).toBe(false);
    expect(isValidName('សុខ')).toBe(true);
  });
});
