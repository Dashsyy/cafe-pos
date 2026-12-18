import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NewSale, Product, SaleRecord } from '@cafe-pos/shared';
import { withShop } from '../db.js';
import { latte } from '../test-fixtures.js';
import { addStaff, createShop, startTestApp, switchTo, type TestApp, type TestShop } from '../test-helpers.js';

describe('cash sales, receipts, voids and refunds (FR-15, FR-16, KH-02, NFR-13)', () => {
  let t: TestApp;
  let shop: TestShop;
  let coffee: Product;
  let lime: Product;

  beforeEach(async () => {
    nextNumber = 1;
    t = await startTestApp();
    shop = await createShop(t, 'Shop A');
    coffee = (await req('POST', '/api/products', latte)).json();
    lime = (await req('POST', '/api/products', { nameKm: 'ទឹកក្រូចឆ្មា', nameEn: 'Lime juice', category: 'fruit', price: 150, optionGroups: [] })).json();
  });
  afterEach(async () => {
    await t.app.close();
  });

  function req(method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object, s: TestShop = shop) {
    return t.app.inject({ method, url, payload, headers: { cookie: s.cookie } });
  }

  const large = () => coffee.optionGroups[0]!.options[1]!.id; // +0.50
  const shot = () => coffee.optionGroups[1]!.options[0]!.id; // +0.50

  let nextNumber = 1;
  function sale(change: Partial<NewSale> = {}): NewSale {
    return {
      id: randomUUID(),
      number: nextNumber++,
      lines: [
        { productId: coffee.id, optionIds: [large(), shot()], quantity: 2, note: 'no ice', discount: null }, // 2 x 3.50 = 7.00
        { productId: lime.id, optionIds: [], quantity: 1, note: '', discount: null }, // 1.50
      ],
      saleDiscount: null,
      expectedTotal: 850,
      payment: { method: 'cash', receivedUsd: 1000, receivedKhr: 0, changeMode: 'mixed' },
      ...change,
    };
  }

  it('completes a cash sale, works out the change, and numbers the receipt per register', async () => {
    const res = await req('POST', '/api/sales', sale());
    expect(res.statusCode).toBe(201);
    const s: SaleRecord = res.json();
    expect(s).toMatchObject({
      receiptNo: 'A-000001',
      staffName: 'Shop A Owner',
      shopName: 'Shop A',
      currency: 'USD',
      subtotal: 850,
      total: 850,
      tax: 0,
      void: null,
      refunds: [],
      // $10.00 - $8.50 = $1.50: $1 and 0.50 x 4,100 = 2,050 -> 2,100 riel
      payment: { receivedUsd: 1000, receivedKhr: 0, changeMode: 'mixed', changeUsd: 100, changeKhr: 2100 },
    });
    expect(s.lines.map((l) => [l.nameEn, l.quantity, l.unitPrice, l.net, l.note])).toEqual([
      ['Latte', 2, 350, 700, 'no ice'],
      ['Lime juice', 1, 150, 150, ''],
    ]);
    expect(s.lines[0]!.options.map((o) => o.nameEn)).toEqual(['Large', 'Extra shot']);

    const state = (await req('GET', '/api/register')).json();
    expect(state.register).toEqual({ code: 'A', nextNumber: 2 });
  });

  it('sending the same sale twice saves it once (NFR-05)', async () => {
    const body = sale();
    expect((await req('POST', '/api/sales', body)).statusCode).toBe(201);
    const again = await req('POST', '/api/sales', body);
    expect(again.statusCode).toBe(200);
    expect(again.json().receiptNo).toBe('A-000001');
    expect(await withShop(t.db, shop.shopId, (tx) => tx.query('select id from sales'))).toHaveLength(1);
    expect(await withShop(t.db, shop.shopId, (tx) => tx.query('select id from payments'))).toHaveLength(1);
  });

  it('refuses a receipt number already used, and says which to use', async () => {
    await req('POST', '/api/sales', sale({ number: 5 }));
    const res = await req('POST', '/api/sales', sale({ number: 5 }));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'number_taken', nextNumber: 6 });
  });

  it('gives each device its own register code', async () => {
    const login = await t.app.inject({
      method: 'POST',
      url: '/api/login',
      payload: { email: shop.email, password: 'password123', deviceId: 'second-device-1234' },
    });
    expect(login.json().register).toEqual({ code: 'B', nextNumber: 1 });
    const again = await t.app.inject({
      method: 'POST',
      url: '/api/login',
      payload: { email: shop.email, password: 'password123', deviceId: 'second-device-1234' },
    });
    expect(again.json().register.code).toBe('B');
  });

  it('works the total out again from the menu, and refuses if prices changed', async () => {
    await req('PUT', `/api/products/${lime.id}`, { ...lime, price: 175, optionGroups: [] });
    const res = await req('POST', '/api/sales', sale());
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'menu_changed' });
    // A wrong total from the device is refused the same way.
    expect((await req('POST', '/api/sales', sale({ expectedTotal: 1 }))).json()).toEqual({ error: 'menu_changed' });
  });

  it('refuses archived products, empty sales and bad options', async () => {
    await req('POST', `/api/products/${lime.id}/archive`, { archived: true });
    expect((await req('POST', '/api/sales', sale())).json()).toEqual({ error: 'menu_changed' });
    expect((await req('POST', '/api/sales', sale({ lines: [] }))).json()).toEqual({ error: 'empty_sale' });
    const noSize = sale({ lines: [{ productId: coffee.id, optionIds: [], quantity: 1, note: '', discount: null }], expectedTotal: 250 });
    expect((await req('POST', '/api/sales', noSize)).json()).toEqual({ error: 'invalid_input' });
  });

  it('refuses too little cash', async () => {
    const res = await req('POST', '/api/sales', sale({ payment: { method: 'cash', receivedUsd: 800, receivedKhr: 0, changeMode: 'usd' } }));
    expect(res.json()).toEqual({ error: 'not_enough_cash' });
  });

  it('accepts riel and dollars together (KH-02)', async () => {
    // Due $8.50. $8 + 2,000 riel: the last 0.50 is 2,050 riel, which rounds to 2,000. No change.
    const res = await req('POST', '/api/sales', sale({ payment: { method: 'cash', receivedUsd: 800, receivedKhr: 2000, changeMode: 'khr' } }));
    expect(res.statusCode).toBe(201);
    expect(res.json().payment).toMatchObject({ changeUsd: 0, changeKhr: 0 });
  });

  it('checks the cashier discount limit on the server, and logs every discount (FR-12, NFR-13)', async () => {
    const cashier = await addStaff(t, shop, 'Sreyneang', 'cashier', '5678');
    await switchTo(t, shop, cashier.id, '5678');
    const big = sale({ saleDiscount: { kind: 'percent', value: 50, reason: 'Friend' }, expectedTotal: 425 });
    const res = await req('POST', '/api/sales', big);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'discount_over_limit' });

    const ok = sale({
      lines: [
        { productId: coffee.id, optionIds: [large(), shot()], quantity: 2, note: '', discount: { kind: 'amount', value: 100, reason: 'Spilled' } },
        { productId: lime.id, optionIds: [], quantity: 1, note: '', discount: null },
      ],
      saleDiscount: { kind: 'percent', value: 10, reason: 'Opening week' },
      // 7.00 - 1.00 + 1.50 = 7.50; 10% = 0.75; total 6.75
      expectedTotal: 675,
    });
    const done = await req('POST', '/api/sales', ok);
    expect(done.statusCode).toBe(201);
    const s: SaleRecord = done.json();
    expect(s).toMatchObject({ subtotal: 850, lineDiscounts: 100, saleDiscount: 75, total: 675, saleDiscountReason: 'Opening week' });
    // The whole-sale discount is shared over the lines and adds up exactly.
    expect(s.lines.reduce((sum, l) => sum + l.final, 0)).toBe(675);

    const log = await withShop(t.db, shop.shopId, (tx) =>
      tx.query<{ staff_name: string; reason: string; details: { amount: number } }>(
        `select staff_name, reason, details from audit_log where action = 'discount_given' order by reason`,
      ),
    );
    expect(log.map((r) => [r.staff_name, r.reason, r.details.amount])).toEqual([
      ['Sreyneang', 'Opening week', 75],
      ['Sreyneang', 'Spilled', 100],
    ]);
  });

  it('works out VAT and prints the tax number on VAT sales (KH-05, KH-06)', async () => {
    await req('PATCH', '/api/settings', { vat: 'included10', tin: 'K001-123456789' });
    const s: SaleRecord = (await req('POST', '/api/sales', sale())).json();
    expect(s).toMatchObject({ total: 850, tax: 77, vat: 'included10', tin: 'K001-123456789' }); // 850 x 10/110 = 77.3
  });

  it('a completed sale cannot be changed or deleted, even by server code (FR-15)', async () => {
    const s: SaleRecord = (await req('POST', '/api/sales', sale())).json();
    for (const sql of [
      'update sales set total = 1',
      'delete from sales',
      'update sale_lines set quantity = 9',
      'update payments set received_usd = 0',
      'delete from sale_voids',
      'update refunds set amount = 0',
    ]) {
      await expect(withShop(t.db, shop.shopId, (tx) => tx.query(sql)), sql).rejects.toThrow(/permission denied/);
    }
    expect((await req('GET', `/api/sales/${s.id}`)).json().total).toBe(850);
  });

  it('an owner voids a sale with a reason; it cannot be voided twice or refunded after', async () => {
    const s: SaleRecord = (await req('POST', '/api/sales', sale())).json();
    expect((await req('POST', `/api/sales/${s.id}/void`, { reason: '  ' })).statusCode).toBe(400);
    const res = await req('POST', `/api/sales/${s.id}/void`, { reason: 'Wrong order' });
    expect(res.json().void).toMatchObject({ reason: 'Wrong order', staffName: 'Shop A Owner' });
    expect((await req('POST', `/api/sales/${s.id}/void`, { reason: 'again' })).json()).toEqual({ error: 'already_voided' });
    const refund = await req('POST', `/api/sales/${s.id}/refunds`, { reason: 'x', lines: [{ saleLineId: s.lines[0]!.id, quantity: 1 }] });
    expect(refund.json()).toEqual({ error: 'already_voided' });
    const log = await withShop(t.db, shop.shopId, (tx) => tx.query(`select reason from audit_log where action = 'sale_voided'`));
    expect(log).toEqual([{ reason: 'Wrong order' }]);
  });

  it('an owner refunds some items, then the rest, never more than was paid', async () => {
    const s: SaleRecord = (
      await req('POST', '/api/sales', sale({ saleDiscount: { kind: 'amount', value: 50, reason: 'Promo' }, expectedTotal: 800 }))
    ).json();
    const [latteLine, limeLine] = s.lines;
    const first = await req('POST', `/api/sales/${s.id}/refunds`, { reason: 'Too sweet', lines: [{ saleLineId: latteLine!.id, quantity: 1 }] });
    expect(first.statusCode).toBe(200);
    expect(first.json().lines[0].refundedQuantity).toBe(1);

    const tooMany = await req('POST', `/api/sales/${s.id}/refunds`, { reason: 'x', lines: [{ saleLineId: latteLine!.id, quantity: 2 }] });
    expect(tooMany.json()).toEqual({ error: 'too_much_refund' });

    const rest = await req('POST', `/api/sales/${s.id}/refunds`, {
      reason: 'Closing early',
      lines: [
        { saleLineId: latteLine!.id, quantity: 1 },
        { saleLineId: limeLine!.id, quantity: 1 },
      ],
    });
    const after: SaleRecord = rest.json();
    expect(after.refunds.map((r) => r.reason)).toEqual(['Too sweet', 'Closing early']);
    expect(after.refundedAmount).toBe(after.total);
    expect((await req('POST', `/api/sales/${s.id}/void`, { reason: 'x' })).json()).toEqual({ error: 'has_refunds' });
  });

  it('a cashier can complete and look up sales, but not void or refund (FR-04)', async () => {
    const cashier = await addStaff(t, shop, 'Sreyneang', 'cashier', '5678');
    await switchTo(t, shop, cashier.id, '5678');
    const s: SaleRecord = (await req('POST', '/api/sales', sale())).json();
    expect(s.staffName).toBe('Sreyneang');
    expect((await req('GET', '/api/sales')).json()).toHaveLength(1);
    expect((await req('GET', `/api/sales/${s.id}`)).statusCode).toBe(200);
    expect((await req('POST', `/api/sales/${s.id}/void`, { reason: 'x' })).statusCode).toBe(403);
    expect((await req('POST', `/api/sales/${s.id}/refunds`, { reason: 'x', lines: [{ saleLineId: s.lines[0]!.id, quantity: 1 }] })).statusCode).toBe(403);
  });

  it('lists recent sales with void and refund status', async () => {
    const a: SaleRecord = (await req('POST', '/api/sales', sale())).json();
    const b: SaleRecord = (await req('POST', '/api/sales', sale())).json();
    await req('POST', `/api/sales/${a.id}/void`, { reason: 'Mistake' });
    await req('POST', `/api/sales/${b.id}/refunds`, { reason: 'Cold', lines: [{ saleLineId: b.lines[1]!.id, quantity: 1 }] });
    const list = (await req('GET', '/api/sales')).json();
    expect(list.map((x: { receiptNo: string; voided: boolean; refundedAmount: number }) => [x.receiptNo, x.voided, x.refundedAmount])).toEqual([
      ['A-000002', false, 150],
      ['A-000001', true, 0],
    ]);
  });
});
