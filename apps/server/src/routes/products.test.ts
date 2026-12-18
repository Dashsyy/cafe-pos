import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Product, ProductInput } from '@cafe-pos/shared';
import { latte, PNG } from '../test-fixtures.js';
import { withShop } from '../db.js';
import { addStaff, createShop, startTestApp, switchTo, type TestApp, type TestShop } from '../test-helpers.js';

function toInput(p: Product): ProductInput {
  return {
    nameKm: p.nameKm,
    nameEn: p.nameEn,
    category: p.category,
    price: p.price,
    optionGroups: p.optionGroups.map((g) => ({
      id: g.id,
      nameKm: g.nameKm,
      nameEn: g.nameEn,
      kind: g.kind,
      options: g.options.map((o) => ({ id: o.id, nameKm: o.nameKm, nameEn: o.nameEn, priceDelta: o.priceDelta })),
    })),
  };
}

describe('products and options (FR-05, FR-07, NFR-13)', () => {
  let t: TestApp;
  let shop: TestShop;
  beforeEach(async () => {
    t = await startTestApp();
    shop = await createShop(t, 'Shop A');
  });
  afterEach(async () => {
    await t.app.close();
  });

  const req = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object, s = shop) =>
    t.app.inject({ method, url, payload, headers: { cookie: s.cookie } });

  async function create(input = latte, s = shop): Promise<Product> {
    const res = await req('POST', '/api/products', input, s);
    expect(res.statusCode).toBe(201);
    return res.json();
  }

  async function auditRows(s = shop) {
    return withShop(t.db, s.shopId, (tx) =>
      tx.query<{ action: string; staff_name: string; details: Record<string, unknown> }>(
        'select action, staff_name, details from audit_log order by created_at, action',
      ),
    );
  }

  it('creates a product with option groups, in the order given', async () => {
    const p = await create();
    expect(p).toMatchObject({ nameKm: 'កាហ្វេឡាតេ', nameEn: 'Latte', category: 'coffee', price: 250, archived: false, photoUrl: null });
    expect(p.optionGroups.map((g) => [g.nameEn, g.kind])).toEqual([
      ['Size', 'one'],
      ['Extras', 'many'],
    ]);
    expect(p.optionGroups[0]!.options.map((o) => [o.nameEn, o.priceDelta])).toEqual([
      ['Small', 0],
      ['Large', 50],
    ]);
    const list = (await req('GET', '/api/products')).json();
    expect(list).toHaveLength(1);
  });

  it('refuses bad products', async () => {
    const bad: object[] = [
      { ...latte, nameKm: ' ', nameEn: '' },
      { ...latte, price: 2.5 },
      { ...latte, price: -1 },
      { ...latte, category: 'beer' },
      { ...latte, optionGroups: [{ nameKm: 'ទំហំ', nameEn: 'Size', kind: 'one', options: [] }] },
      { ...latte, optionGroups: [{ nameKm: 'x', nameEn: 'x', kind: 'some', options: [{ nameKm: 'a', nameEn: 'a', priceDelta: 0 }] }] },
      { ...latte, optionGroups: [{ nameKm: 'x', nameEn: 'x', kind: 'one', options: [{ nameKm: 'a', nameEn: 'a', priceDelta: 0.5 }] }] },
    ];
    for (const payload of bad) {
      const res = await req('POST', '/api/products', payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect((await req('GET', '/api/products')).json()).toHaveLength(0);
  });

  it('logs who created a product and who changed its price (NFR-13)', async () => {
    const p = await create();
    const res = await req('PUT', `/api/products/${p.id}`, { ...toInput(p), price: 275 });
    expect(res.json().price).toBe(275);

    const rows = await auditRows();
    expect(rows.find((r) => r.action === 'price_changed')).toMatchObject({
      staff_name: 'Shop A Owner',
      details: { product: 'កាហ្វេឡាតេ', from: 250, to: 275 },
    });
    expect(rows.filter((r) => r.action === 'product_created')).toHaveLength(1);
  });

  it('keeps option ids when editing, logs option price changes, and removes left-out options', async () => {
    const p = await create();
    const input = toInput(p);
    const size = input.optionGroups[0]!;
    size.options[1]!.priceDelta = 75; // Large: +0.50 -> +0.75
    size.options.push({ nameKm: 'មធ្យម', nameEn: 'Medium', priceDelta: 25 });
    input.optionGroups[1]!.options = input.optionGroups[1]!.options.slice(0, 1); // drop "Less sweet"

    const res = await req('PUT', `/api/products/${p.id}`, input);
    expect(res.statusCode).toBe(200);
    const updated: Product = res.json();
    expect(updated.optionGroups[0]!.options.map((o) => [o.nameEn, o.priceDelta])).toEqual([
      ['Small', 0],
      ['Large', 75],
      ['Medium', 25],
    ]);
    expect(updated.optionGroups[0]!.options[1]!.id).toBe(p.optionGroups[0]!.options[1]!.id);
    expect(updated.optionGroups[1]!.options.map((o) => o.nameEn)).toEqual(['Extra shot']);

    const actions = (await auditRows()).map((r) => [r.action, r.details.option]);
    expect(actions).toContainEqual(['option_price_changed', 'ធំ']);
    expect(actions).toContainEqual(['option_added', 'មធ្យម']);
    expect(actions).toContainEqual(['option_removed', 'ស្ករតិច']);
  });

  it("refuses an option id that belongs to another product", async () => {
    const a = await create();
    const b = await create({ ...latte, nameEn: 'Mocha', nameKm: '' });
    const input = toInput(b);
    input.optionGroups[0]!.options[0]!.id = a.optionGroups[0]!.options[0]!.id;
    expect((await req('PUT', `/api/products/${b.id}`, input)).statusCode).toBe(400);
  });

  it('archives and restores; archived products are hidden from selling but kept', async () => {
    const p = await create();
    expect((await req('POST', `/api/products/${p.id}/archive`, { archived: true })).json().archived).toBe(true);
    expect((await req('GET', '/api/products')).json()).toHaveLength(0);
    expect((await req('GET', '/api/products?archived=true')).json()).toHaveLength(1);
    expect((await req('POST', `/api/products/${p.id}/archive`, { archived: false })).json().archived).toBe(false);
    expect((await req('GET', '/api/products')).json()).toHaveLength(1);
    const actions = (await auditRows()).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['product_archived', 'product_restored']));
  });

  it('a cashier can read the menu but not change it (FR-04)', async () => {
    const p = await create();
    const cashier = await addStaff(t, shop, 'Cashier', 'cashier', '5678');
    await switchTo(t, shop, cashier.id, '5678');

    expect((await req('GET', '/api/products')).statusCode).toBe(200);
    expect((await req('GET', '/api/products?archived=true')).statusCode).toBe(403);
    expect((await req('POST', '/api/products', latte)).statusCode).toBe(403);
    expect((await req('PUT', `/api/products/${p.id}`, { ...toInput(p), price: 1 })).statusCode).toBe(403);
    expect((await req('POST', `/api/products/${p.id}/archive`, { archived: true })).statusCode).toBe(403);
    expect((await req('PATCH', '/api/settings', { khrPerUsd: 1 })).statusCode).toBe(403);
    const photo = await t.app.inject({
      method: 'PUT',
      url: `/api/products/${p.id}/photo`,
      headers: { cookie: shop.cookie, 'content-type': 'image/png' },
      payload: PNG,
    });
    expect(photo.statusCode).toBe(403);
  });

  it('uploads, shows, replaces and removes a photo', async () => {
    const p = await create();
    const put = await t.app.inject({
      method: 'PUT',
      url: `/api/products/${p.id}/photo`,
      headers: { cookie: shop.cookie, 'content-type': 'image/png' },
      payload: PNG,
    });
    expect(put.statusCode).toBe(200);
    const url = put.json().photoUrl as string;
    expect(url).toMatch(/^\/api\/photos\//);

    const img = await req('GET', url);
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.rawPayload.equals(PNG)).toBe(true);

    // Replacing removes the old photo.
    const again = await t.app.inject({
      method: 'PUT',
      url: `/api/products/${p.id}/photo`,
      headers: { cookie: shop.cookie, 'content-type': 'image/png' },
      payload: PNG,
    });
    expect(again.json().photoUrl).not.toBe(url);
    expect((await req('GET', url)).statusCode).toBe(404);

    const del = await req('DELETE', `/api/products/${p.id}/photo`);
    expect(del.json().photoUrl).toBeNull();
    expect(await t.db.query('select id from photos')).toHaveLength(0);
  });

  it('refuses a file that is not really an image, or is too big', async () => {
    const p = await create();
    const fake = await t.app.inject({
      method: 'PUT',
      url: `/api/products/${p.id}/photo`,
      headers: { cookie: shop.cookie, 'content-type': 'image/png' },
      payload: Buffer.from('<script>alert(1)</script>'),
    });
    expect(fake.json()).toEqual({ error: 'bad_photo' });

    const big = await t.app.inject({
      method: 'PUT',
      url: `/api/products/${p.id}/photo`,
      headers: { cookie: shop.cookie, 'content-type': 'image/jpeg' },
      payload: Buffer.alloc(1024 * 1024 + 1, 0xff),
    });
    expect(big.statusCode).toBe(413);
    expect(big.json()).toEqual({ error: 'photo_too_big' });

    const svg = await t.app.inject({
      method: 'PUT',
      url: `/api/products/${p.id}/photo`,
      headers: { cookie: shop.cookie, 'content-type': 'image/svg+xml' },
      payload: '<svg/>',
    });
    expect(svg.statusCode).toBe(400);
  });
});

describe('shop settings (KH-01)', () => {
  let t: TestApp;
  let shop: TestShop;
  beforeEach(async () => {
    t = await startTestApp();
    shop = await createShop(t, 'Shop A');
  });
  afterEach(async () => {
    await t.app.close();
  });

  it('starts in USD at 4,100 riel per dollar, and the owner can change both', async () => {
    const state = (await t.app.inject({ method: 'GET', url: '/api/register', headers: { cookie: shop.cookie } })).json();
    expect(state.shop).toMatchObject({ currency: 'USD', khrPerUsd: 4100, vat: 'off', cashierMaxDiscountPercent: 20 });

    const res = await t.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: { cookie: shop.cookie },
      payload: { currency: 'KHR', khrPerUsd: 4000, name: 'New Name' },
    });
    expect(res.json()).toEqual({
      name: 'New Name',
      currency: 'KHR',
      khrPerUsd: 4000,
      vat: 'off',
      cashierMaxDiscountPercent: 20,
      tin: '',
      receiptEnglish: true,
    });

    const [log] = await withShop(t.db, shop.shopId, (tx) =>
      tx.query<{ action: string; details: object }>(`select action, details from audit_log where action = 'settings_changed'`),
    );
    expect(log!.details).toEqual({
      name: { from: 'Shop A', to: 'New Name' },
      currency: { from: 'USD', to: 'KHR' },
      khrPerUsd: { from: 4100, to: 4000 },
    });
  });

  it('the main currency cannot change once products exist', async () => {
    await t.app.inject({ method: 'POST', url: '/api/products', headers: { cookie: shop.cookie }, payload: latte });
    const res = await t.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: { cookie: shop.cookie },
      payload: { currency: 'KHR' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'currency_locked' });
    // The rate can still change.
    const rate = await t.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: { cookie: shop.cookie },
      payload: { khrPerUsd: 4050 },
    });
    expect(rate.statusCode).toBe(200);
  });

  it('sets VAT and the cashier discount limit, and refuses bad values (KH-05, FR-12)', async () => {
    const patch = (payload: object) =>
      t.app.inject({ method: 'PATCH', url: '/api/settings', headers: { cookie: shop.cookie }, payload });
    expect((await patch({ vat: 'included10', cashierMaxDiscountPercent: 15 })).json()).toMatchObject({
      vat: 'included10',
      cashierMaxDiscountPercent: 15,
    });
    for (const bad of [{ vat: '5%' }, { cashierMaxDiscountPercent: 101 }, { cashierMaxDiscountPercent: 10.5 }]) {
      expect((await patch(bad)).statusCode).toBe(400);
    }
    const [log] = await withShop(t.db, shop.shopId, (tx) =>
      tx.query<{ details: object }>(`select details from audit_log where action = 'settings_changed'`),
    );
    expect(log!.details).toEqual({
      vat: { from: 'off', to: 'included10' },
      cashierMaxDiscountPercent: { from: 20, to: 15 },
    });
  });

  it('refuses a rate that is not a whole number', async () => {
    const res = await t.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: { cookie: shop.cookie },
      payload: { khrPerUsd: 4100.5 },
    });
    expect(res.statusCode).toBe(400);
  });
});

