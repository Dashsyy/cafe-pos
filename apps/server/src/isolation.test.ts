import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { withShop } from './db.js';
import { addStaff, createShop, startTestApp, switchTo, type TestApp } from './test-helpers.js';

/** NFR-10: one shop can never read or change another shop's data. */
describe('shop separation', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await startTestApp();
  });
  afterEach(async () => {
    await t.app.close();
  });

  it('a shop sees only its own staff, on the PIN pad and in the staff list', async () => {
    const a = await createShop(t, 'Shop A');
    const b = await createShop(t, 'Shop B');
    await addStaff(t, b, 'B Cashier', 'cashier', '5555');

    const pad = (await t.app.inject({ method: 'GET', url: '/api/register', headers: { cookie: a.cookie } })).json();
    expect(pad.shop.name).toBe('Shop A');
    expect(pad.staff.map((s: { name: string }) => s.name)).toEqual(['Shop A Owner']);

    const list = (await t.app.inject({ method: 'GET', url: '/api/staff', headers: { cookie: a.cookie } })).json();
    expect(list.map((s: { name: string }) => s.name)).toEqual(['Shop A Owner']);
  });

  it("a shop cannot change another shop's staff", async () => {
    const a = await createShop(t, 'Shop A');
    const b = await createShop(t, 'Shop B');
    const res = await t.app.inject({
      method: 'PATCH',
      url: `/api/staff/${b.ownerId}`,
      headers: { cookie: a.cookie },
      payload: { name: 'Hacked', pin: '0000' },
    });
    expect(res.statusCode).toBe(404);
    const [row] = await t.db.query<{ name: string }>('select name from staff where id = $1', [b.ownerId]);
    expect(row!.name).toBe('Shop B Owner');
  });

  it("a register cannot sign in as another shop's staff, even with the right PIN", async () => {
    const a = await createShop(t, 'Shop A', '1111');
    const b = await createShop(t, 'Shop B', '2222');
    const res = await switchTo(t, a, b.ownerId, '2222');
    expect(res.statusCode).toBe(404);
  });

  it('the database itself hides other shops, even for a query that forgets to filter', async () => {
    const a = await createShop(t, 'Shop A');
    const b = await createShop(t, 'Shop B');

    const seenByA = await withShop(t.db, a.shopId, (tx) => tx.query<{ name: string }>('select name from staff'));
    expect(seenByA.map((r) => r.name)).toEqual(['Shop A Owner']);

    const shopsSeenByA = await withShop(t.db, a.shopId, (tx) => tx.query<{ name: string }>('select name from shops'));
    expect(shopsSeenByA.map((r) => r.name)).toEqual(['Shop A']);

    const changed = await withShop(t.db, a.shopId, (tx) =>
      tx.query(`update staff set name = 'Hacked' where id = $1 returning id`, [b.ownerId]),
    );
    expect(changed).toHaveLength(0);

    await expect(
      withShop(t.db, a.shopId, (tx) =>
        tx.query(`insert into staff (shop_id, name, role, pin_hash) values ($1, 'X', 'owner', 'x')`, [b.shopId]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('shop data cannot be deleted or read through the limited role outside staff and shops', async () => {
    const a = await createShop(t, 'Shop A');
    await expect(withShop(t.db, a.shopId, (tx) => tx.query('delete from staff'))).rejects.toThrow(/permission denied/);
    await expect(withShop(t.db, a.shopId, (tx) => tx.query('select * from accounts'))).rejects.toThrow(
      /permission denied/,
    );
  });
});
