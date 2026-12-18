import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildLine, type Product } from '@cafe-pos/shared';
import { withShop } from './db.js';
import { addStaff, createShop, startTestApp, switchTo, type TestApp } from './test-helpers.js';
import { latte, PNG } from './test-fixtures.js';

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

  it("a shop cannot see, change, archive or use the photos of another shop's products", async () => {
    const a = await createShop(t, 'Shop A');
    const b = await createShop(t, 'Shop B');
    const bProduct = (
      await t.app.inject({ method: 'POST', url: '/api/products', headers: { cookie: b.cookie }, payload: latte })
    ).json();
    const withPhoto = await t.app.inject({
      method: 'PUT',
      url: `/api/products/${bProduct.id}/photo`,
      headers: { cookie: b.cookie, 'content-type': 'image/png' },
      payload: PNG,
    });
    const photoUrl = withPhoto.json().photoUrl as string;

    const as = (method: 'GET' | 'PUT' | 'POST' | 'DELETE', url: string, payload?: object) =>
      t.app.inject({ method, url, payload, headers: { cookie: a.cookie } });

    expect((await as('GET', '/api/products')).json()).toEqual([]);
    expect((await as('GET', '/api/products?archived=true')).json()).toEqual([]);
    expect((await as('PUT', `/api/products/${bProduct.id}`, { ...latte, price: 1 })).statusCode).toBe(404);
    expect((await as('POST', `/api/products/${bProduct.id}/archive`, { archived: true })).statusCode).toBe(404);
    expect((await as('DELETE', `/api/products/${bProduct.id}/photo`)).statusCode).toBe(404);
    expect((await as('GET', photoUrl)).statusCode).toBe(404);

    // Shop B's product is unchanged.
    const bList = (await t.app.inject({ method: 'GET', url: '/api/products', headers: { cookie: b.cookie } })).json();
    expect(bList[0]).toMatchObject({ price: 250, archived: false, photoUrl });
  });

  it('the price log cannot be changed or deleted, even by server code (NFR-13)', async () => {
    const a = await createShop(t, 'Shop A');
    await t.app.inject({ method: 'POST', url: '/api/products', headers: { cookie: a.cookie }, payload: latte });
    await expect(withShop(t.db, a.shopId, (tx) => tx.query('delete from audit_log'))).rejects.toThrow(/permission denied/);
    await expect(withShop(t.db, a.shopId, (tx) => tx.query(`update audit_log set staff_name = 'x'`))).rejects.toThrow(
      /permission denied/,
    );
    await expect(withShop(t.db, a.shopId, (tx) => tx.query('delete from products'))).rejects.toThrow(/permission denied/);
  });

  it("a shop cannot see, void or refund another shop's sales", async () => {
    const a = await createShop(t, 'Shop A');
    const b = await createShop(t, 'Shop B');
    const product = (await t.app.inject({ method: 'POST', url: '/api/products', headers: { cookie: b.cookie }, payload: { ...latte, optionGroups: [] } })).json();
    const sale = (
      await t.app.inject({
        method: 'POST',
        url: '/api/sales',
        headers: { cookie: b.cookie },
        payload: {
          ...saleBase(b.ownerId, b.shiftId),
          id: '11111111-1111-4111-8111-111111111111',
          number: 1,
          lines: [lineOf(product, 'secret note')],
          saleDiscount: null,
          expectedTotal: 250,
          payment: { method: 'cash', receivedUsd: 250, receivedKhr: 0, changeMode: 'usd' },
        },
      })
    ).json();
    const as = (method: 'GET' | 'POST', url: string, payload?: object) =>
      t.app.inject({ method, url, payload, headers: { cookie: a.cookie } });

    expect((await as('GET', '/api/sales')).json()).toEqual([]);
    expect((await as('GET', `/api/sales/${sale.id}`)).statusCode).toBe(404);
    expect((await as('POST', `/api/sales/${sale.id}/void`, { reason: 'x' })).statusCode).toBe(404);
    expect((await as('POST', `/api/sales/${sale.id}/refunds`, { reason: 'x', lines: [{ saleLineId: sale.lines[0].id, quantity: 1 }] })).statusCode).toBe(404);
    // Shop A cannot sell shop B's product either.
    const steal = await as('POST', '/api/sales', {
      ...saleBase(a.ownerId, a.shiftId),
      id: '22222222-2222-4222-8222-222222222222',
      number: 1,
      lines: [lineOf(product)],
      saleDiscount: null,
      expectedTotal: 250,
      payment: { method: 'cash', receivedUsd: 250, receivedKhr: 0, changeMode: 'usd' },
    });
    expect(steal.json()).toEqual({ error: 'menu_changed' });
    // Re-sending shop B's sale id from shop A does not reveal it.
    const replay = await as('POST', '/api/sales', {
      ...saleBase(a.ownerId, a.shiftId),
      id: sale.id,
      number: 1,
      lines: [],
      saleDiscount: null,
      expectedTotal: 0,
      payment: { method: 'cash', receivedUsd: 0, receivedKhr: 0, changeMode: 'usd' },
    });
    expect(replay.json()).toEqual({ error: 'empty_sale' });
    // Nor does sending it as an offline sale, even with a real item of shop A's.
    const own = (await as('POST', '/api/products', { ...latte, nameEn: 'A latte', optionGroups: [] })).json();
    const offlineReplay = await as('POST', '/api/sales', {
      ...saleBase(a.ownerId, a.shiftId),
      id: sale.id,
      number: 1,
      offline: true,
      lines: [lineOf(own)],
      saleDiscount: null,
      expectedTotal: 250,
      payment: { method: 'cash', receivedUsd: 250, receivedKhr: 0, changeMode: 'usd' },
    });
    expect(offlineReplay.statusCode).toBe(409);
    expect(offlineReplay.json()).toEqual({ error: 'invalid_input' });
    // Shop A's offline sale naming shop B's product keeps no link to it.
    const offlineSteal = await as('POST', '/api/sales', {
      ...saleBase(a.ownerId, a.shiftId),
      id: '33333333-3333-4333-8333-333333333333',
      number: 2,
      offline: true,
      lines: [lineOf(product)],
      saleDiscount: null,
      expectedTotal: 250,
      payment: { method: 'cash', receivedUsd: 250, receivedKhr: 0, changeMode: 'usd' },
    });
    expect(offlineSteal.json().review.flags).toEqual(['prices_changed']);
    const [row] = await withShop(t.db, a.shopId, (tx) =>
      tx.query<{ product_id: string | null }>(`select product_id from sale_lines where sale_id = '33333333-3333-4333-8333-333333333333'`),
    );
    expect(row!.product_id).toBeNull();
  });
});

function saleBase(staffId: string, shiftId: string) {
  return {
    staffId,
    shiftId,
    createdAt: new Date().toISOString(),
    offline: false,
    settings: { currency: 'USD', khrPerUsd: 4100, vat: 'off' },
  };
}

function lineOf(product: Product, note = '') {
  const { key: _key, ...rest } = buildLine(product, [], 'x', 1);
  return { ...rest, note, discount: null };
}
