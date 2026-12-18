import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cookieOf, createShop, startTestApp, type TestApp } from '../test-helpers.js';

const signupBody = {
  email: 'Owner@Example.com',
  password: 'password123',
  shopName: 'Green Cup',
  ownerName: 'Dara',
  pin: '1234',
};

describe('sign-up and login (FR-01)', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await startTestApp();
  });
  afterEach(async () => {
    await t.app.close();
  });

  const post = (url: string, payload: object, cookie?: string) =>
    t.app.inject({ method: 'POST', url, payload, headers: cookie ? { cookie } : {} });

  it('signs up, verifies the email code, and logs the device in with the owner signed in', async () => {
    expect((await post('/api/signup', signupBody)).statusCode).toBe(201);
    const code = t.messages.lastCode('owner@example.com', 'verify_email');
    expect(code).toMatch(/^\d{6}$/);

    const verify = await post('/api/signup/verify', { email: 'owner@example.com', code });
    expect(verify.statusCode).toBe(200);
    expect(verify.json()).toMatchObject({
      shop: { name: 'Green Cup' },
      currentStaff: { name: 'Dara', role: 'owner' },
    });

    const state = await t.app.inject({ method: 'GET', url: '/api/register', headers: { cookie: cookieOf(verify) } });
    expect(state.json().currentStaff.name).toBe('Dara');
  });

  it('stores the password and PIN hashed, never as typed (NFR-09)', async () => {
    await post('/api/signup', signupBody);
    const [account] = await t.db.query<{ password_hash: string }>('select password_hash from accounts');
    const [staff] = await t.db.query<{ pin_hash: string }>('select pin_hash from staff');
    expect(account!.password_hash).toMatch(/^scrypt\$/);
    expect(account!.password_hash).not.toContain('password123');
    expect(staff!.pin_hash).toMatch(/^scrypt\$/);
    expect(staff!.pin_hash).not.toContain('1234');
  });

  it('refuses bad input', async () => {
    for (const change of [{ email: 'nope' }, { password: 'short' }, { pin: '12' }, { pin: '12ab' }, { shopName: '  ' }]) {
      const res = await post('/api/signup', { ...signupBody, ...change });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_input' });
    }
    expect((await post('/api/signup', { email: 'x@y.com' })).statusCode).toBe(400);
  });

  it('refuses an email that already has a verified account', async () => {
    await createShop(t);
    const first = t.messages.sent[0]!.email;
    const res = await post('/api/signup', { ...signupBody, email: first });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'email_taken' });
  });

  it('lets an unverified sign-up be done again', async () => {
    await post('/api/signup', signupBody);
    expect((await post('/api/signup', { ...signupBody, shopName: 'Second Try' })).statusCode).toBe(201);
    const shops = await t.db.query<{ name: string }>('select name from shops');
    expect(shops.map((s) => s.name)).toEqual(['Second Try']);
  });

  it('counts wrong codes and stops after 5', async () => {
    await post('/api/signup', signupBody);
    const code = t.messages.lastCode('owner@example.com', 'verify_email');
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      expect((await post('/api/signup/verify', { email: 'owner@example.com', code: wrong })).json()).toEqual({
        error: 'wrong_code',
      });
    }
    // Even the right code is refused now. A new code must be sent.
    expect((await post('/api/signup/verify', { email: 'owner@example.com', code })).json()).toEqual({
      error: 'code_expired',
    });
  });

  it('refuses a code after 15 minutes', async () => {
    await post('/api/signup', signupBody);
    const code = t.messages.lastCode('owner@example.com', 'verify_email');
    t.advance(16 * 60 * 1000);
    expect((await post('/api/signup/verify', { email: 'owner@example.com', code })).json()).toEqual({
      error: 'code_expired',
    });
  });

  it('a code works only once', async () => {
    await post('/api/signup', signupBody);
    const code = t.messages.lastCode('owner@example.com', 'verify_email');
    expect((await post('/api/signup/verify', { email: 'owner@example.com', code })).statusCode).toBe(200);
    expect((await post('/api/signup/verify', { email: 'owner@example.com', code })).statusCode).toBe(400);
  });

  it('resends a code, but not more than once a minute', async () => {
    await post('/api/signup', signupBody);
    const tooSoon = await post('/api/signup/resend', { email: 'owner@example.com' });
    expect(tooSoon.statusCode).toBe(429);
    expect(tooSoon.json().error).toBe('too_soon');

    t.advance(61 * 1000);
    expect((await post('/api/signup/resend', { email: 'owner@example.com' })).statusCode).toBe(200);
    expect(t.messages.sent.filter((m) => m.purpose === 'verify_email')).toHaveLength(2);
    // The new code works.
    const code = t.messages.lastCode('owner@example.com', 'verify_email');
    expect((await post('/api/signup/verify', { email: 'owner@example.com', code })).statusCode).toBe(200);
  });

  it('logs in with the password; nobody is signed in on the register until a PIN is typed', async () => {
    const shop = await createShop(t);
    const login = await post('/api/login', { email: shop.email, password: 'password123' });
    expect(login.statusCode).toBe(200);
    expect(login.json().currentStaff).toBeNull();
    expect(login.json().staff).toHaveLength(1);
  });

  it('refuses a wrong password or unknown email with the same answer', async () => {
    const shop = await createShop(t);
    const wrongPw = await post('/api/login', { email: shop.email, password: 'wrong-password' });
    const unknown = await post('/api/login', { email: 'nobody@example.com', password: 'password123' });
    expect(wrongPw.statusCode).toBe(401);
    expect(wrongPw.json()).toEqual({ error: 'wrong_login' });
    expect(unknown.json()).toEqual({ error: 'wrong_login' });
  });

  it('refuses login before the email is verified', async () => {
    await post('/api/signup', signupBody);
    const res = await post('/api/login', { email: 'owner@example.com', password: 'password123' });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'not_verified' });
  });

  it('only an owner can log a register out, and the cookie then stops working', async () => {
    const shop = await createShop(t);
    expect((await post('/api/logout', {}, shop.cookie)).statusCode).toBe(200);
    const after = await t.app.inject({ method: 'GET', url: '/api/register', headers: { cookie: shop.cookie } });
    expect(after.statusCode).toBe(401);
  });

  it('resets a forgotten password, and logs out every register of the shop', async () => {
    const shop = await createShop(t);
    expect((await post('/api/password/forgot', { email: shop.email })).statusCode).toBe(200);
    const code = t.messages.lastCode(shop.email, 'reset_password');

    const res = await post('/api/password/reset', { email: shop.email, code, newPassword: 'new-password-1' });
    expect(res.statusCode).toBe(200);

    expect((await t.app.inject({ method: 'GET', url: '/api/register', headers: { cookie: shop.cookie } })).statusCode).toBe(401);
    expect((await post('/api/login', { email: shop.email, password: 'password123' })).statusCode).toBe(401);
    expect((await post('/api/login', { email: shop.email, password: 'new-password-1' })).statusCode).toBe(200);
  });

  it('forgot password says OK for unknown emails too, without sending anything', async () => {
    const res = await post('/api/password/forgot', { email: 'nobody@example.com' });
    expect(res.statusCode).toBe(200);
    expect(t.messages.sent).toHaveLength(0);
  });
});
