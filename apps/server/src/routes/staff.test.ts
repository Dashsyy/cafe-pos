import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addStaff, createShop, startTestApp, switchTo, type TestApp } from '../test-helpers.js';

describe('staff, roles and PIN (FR-02, FR-03, FR-04, NFR-09)', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await startTestApp();
  });
  afterEach(async () => {
    await t.app.close();
  });

  const get = (url: string, cookie: string) => t.app.inject({ method: 'GET', url, headers: { cookie } });

  it('the owner adds a cashier, who then appears on the PIN pad', async () => {
    const shop = await createShop(t);
    const cashier = await addStaff(t, shop, 'Sreyneang', 'cashier', '5678');
    expect(cashier).toMatchObject({ name: 'Sreyneang', role: 'cashier', active: true });
    expect(cashier).not.toHaveProperty('pin_hash');

    const state = (await get('/api/register', shop.cookie)).json();
    expect(state.staff.map((s: { name: string }) => s.name)).toContain('Sreyneang');
  });

  it('a cashier switches in with the right PIN', async () => {
    const shop = await createShop(t);
    const cashier = await addStaff(t, shop, 'Sreyneang', 'cashier', '5678');
    const res = await switchTo(t, shop, cashier.id, '5678');
    expect(res.statusCode).toBe(200);
    expect(res.json().currentStaff).toMatchObject({ name: 'Sreyneang', role: 'cashier' });
  });

  it('a wrong PIN shows tries left, and 5 wrong PINs lock that person for 5 minutes', async () => {
    const shop = await createShop(t);
    const cashier = await addStaff(t, shop, 'Sreyneang', 'cashier', '5678');

    for (const left of [4, 3, 2, 1]) {
      const res = await switchTo(t, shop, cashier.id, '0000');
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: 'wrong_pin', attemptsLeft: left });
    }
    const fifth = await switchTo(t, shop, cashier.id, '0000');
    expect(fifth.statusCode).toBe(423);
    expect(fifth.json()).toEqual({ error: 'pin_locked', retryAfterSeconds: 300 });

    // Even the right PIN is refused while locked.
    expect((await switchTo(t, shop, cashier.id, '5678')).statusCode).toBe(423);

    // Other staff are not locked.
    expect((await switchTo(t, shop, shop.ownerId, '1111')).statusCode).toBe(200);

    t.advance(5 * 60 * 1000 + 1000);
    expect((await switchTo(t, shop, cashier.id, '5678')).statusCode).toBe(200);
  });

  it('a right PIN resets the count of wrong tries', async () => {
    const shop = await createShop(t);
    const cashier = await addStaff(t, shop, 'Sreyneang', 'cashier', '5678');
    for (let i = 0; i < 4; i++) await switchTo(t, shop, cashier.id, '0000');
    await switchTo(t, shop, cashier.id, '5678');
    expect((await switchTo(t, shop, cashier.id, '0000')).json().attemptsLeft).toBe(4);
  });

  it('a cashier cannot see or change staff (FR-04)', async () => {
    const shop = await createShop(t);
    const cashier = await addStaff(t, shop, 'Sreyneang', 'cashier', '5678');
    await switchTo(t, shop, cashier.id, '5678');

    const list = await get('/api/staff', shop.cookie);
    expect(list.statusCode).toBe(403);
    expect(list.json()).toEqual({ error: 'owner_only' });

    const add = await t.app.inject({
      method: 'POST',
      url: '/api/staff',
      headers: { cookie: shop.cookie },
      payload: { name: 'Sneaky', role: 'owner', pin: '9999' },
    });
    expect(add.statusCode).toBe(403);

    const promote = await t.app.inject({
      method: 'PATCH',
      url: `/api/staff/${cashier.id}`,
      headers: { cookie: shop.cookie },
      payload: { role: 'owner' },
    });
    expect(promote.statusCode).toBe(403);
  });

  it('nobody can change staff when no one is signed in on the register, or with no login', async () => {
    const shop = await createShop(t);
    await t.app.inject({ method: 'POST', url: '/api/register/lock', headers: { cookie: shop.cookie } });
    expect((await get('/api/staff', shop.cookie)).json()).toEqual({ error: 'no_staff' });
    expect((await t.app.inject({ method: 'GET', url: '/api/staff' })).statusCode).toBe(401);
  });

  it('the owner renames, changes role and PIN, and a new PIN clears a lock', async () => {
    const shop = await createShop(t);
    const cashier = await addStaff(t, shop, 'Sreyneang', 'cashier', '5678');
    for (let i = 0; i < 5; i++) await switchTo(t, shop, cashier.id, '0000');
    await switchTo(t, shop, shop.ownerId, '1111');

    const res = await t.app.inject({
      method: 'PATCH',
      url: `/api/staff/${cashier.id}`,
      headers: { cookie: shop.cookie },
      payload: { name: 'Sreyneang K', role: 'owner', pin: '4321' },
    });
    expect(res.json()).toEqual({ id: cashier.id, name: 'Sreyneang K', role: 'owner', active: true });
    expect((await switchTo(t, shop, cashier.id, '4321')).statusCode).toBe(200);
  });

  it('turning someone off hides them from the PIN pad and signs them out, but keeps the record', async () => {
    const shop = await createShop(t);
    const cashier = await addStaff(t, shop, 'Sreyneang', 'cashier', '5678');

    // A second register where the cashier is signed in.
    const login = await t.app.inject({
      method: 'POST',
      url: '/api/login',
      payload: { email: shop.email, password: 'password123' },
    });
    const other = { ...shop, cookie: `cafe_register=${login.cookies[0]!.value}` };
    await switchTo(t, other, cashier.id, '5678');

    await t.app.inject({
      method: 'PATCH',
      url: `/api/staff/${cashier.id}`,
      headers: { cookie: shop.cookie },
      payload: { active: false },
    });

    const otherState = (await get('/api/register', other.cookie)).json();
    expect(otherState.currentStaff).toBeNull();
    expect(otherState.staff.map((s: { id: string }) => s.id)).not.toContain(cashier.id);
    expect((await switchTo(t, other, cashier.id, '5678')).statusCode).toBe(404);

    const all = (await get('/api/staff', shop.cookie)).json();
    expect(all).toContainEqual({ id: cashier.id, name: 'Sreyneang', role: 'cashier', active: false });
  });

  it('the last active owner cannot be turned off or made a cashier', async () => {
    const shop = await createShop(t);
    for (const payload of [{ active: false }, { role: 'cashier' }]) {
      const res = await t.app.inject({
        method: 'PATCH',
        url: `/api/staff/${shop.ownerId}`,
        headers: { cookie: shop.cookie },
        payload,
      });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: 'last_owner' });
    }

    // With a second owner, it is allowed.
    await addStaff(t, shop, 'Second Owner', 'owner', '2222');
    const res = await t.app.inject({
      method: 'PATCH',
      url: `/api/staff/${shop.ownerId}`,
      headers: { cookie: shop.cookie },
      payload: { role: 'cashier' },
    });
    expect(res.statusCode).toBe(200);
  });

  it('refuses bad staff input', async () => {
    const shop = await createShop(t);
    for (const payload of [
      { name: '', role: 'cashier', pin: '1234' },
      { name: 'A', role: 'manager', pin: '1234' },
      { name: 'A', role: 'cashier', pin: '123' },
    ]) {
      const res = await t.app.inject({ method: 'POST', url: '/api/staff', headers: { cookie: shop.cookie }, payload });
      expect(res.statusCode).toBe(400);
    }
  });
});
