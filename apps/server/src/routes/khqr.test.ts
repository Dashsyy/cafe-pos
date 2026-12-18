import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildLine, type KhqrProblem, type KhqrRequest, type NewKhqrSale, type Product } from '@cafe-pos/shared';
import { readKhqr } from '../khqr/format.js';
import { FAKE_SIGNATURE_HEADER } from '../khqr/fake.js';
import { latte } from '../test-fixtures.js';
import { addStaff, createShop, startTestApp, switchTo, type TestApp, type TestShop } from '../test-helpers.js';
import { KHQR_MINUTES } from './khqr.js';

describe('KHQR payment (FR-17, FR-18, KH-03, KH-04)', () => {
  let t: TestApp;
  let shop: TestShop;
  let coffee: Product;
  let staffId: string;

  beforeEach(async () => {
    t = await startTestApp();
    shop = await createShop(t, 'Shop A');
    staffId = shop.ownerId;
    coffee = (await req('POST', '/api/products', latte)).json();
  });
  afterEach(async () => {
    await t.app.close();
  });

  function req(method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object, s: TestShop = shop) {
    return t.app.inject({ method, url, payload, headers: { cookie: s.cookie } });
  }

  function order(change: Partial<NewKhqrSale> = {}): NewKhqrSale {
    const { key: _key, ...rest } = buildLine(coffee, [coffee.optionGroups[0]!.options[0]!.id], 'x', 2);
    return {
      id: randomUUID(),
      staffId,
      shiftId: shop.shiftId,
      settings: { currency: 'USD', khrPerUsd: 4100, vat: 'off' },
      lines: [{ ...rest, note: 'no ice', discount: null }],
      saleDiscount: null,
      expectedTotal: 500,
      ...change,
    };
  }

  async function show(change: Partial<NewKhqrSale> = {}): Promise<KhqrRequest> {
    const res = await req('POST', '/api/khqr', order(change));
    expect(res.statusCode).toBe(201);
    return res.json();
  }

  /** What the fake bank would send when a customer pays. */
  async function pay(k: KhqrRequest, amount?: number) {
    const res = await req('POST', `/api/khqr/${k.id}/test-pay`, amount ? { amount } : {});
    expect(res.statusCode).toBe(200);
  }

  async function status(k: KhqrRequest): Promise<KhqrRequest> {
    return (await req('GET', `/api/khqr/${k.id}`)).json();
  }

  async function problems(): Promise<KhqrProblem[]> {
    return (await req('GET', '/api/khqr/problems')).json();
  }

  it('makes a dynamic KHQR code for the exact amount, not paid yet', async () => {
    const k = await show();
    expect(k).toMatchObject({ status: 'pending', amount: 500, currency: 'USD', sale: null, test: true });
    const fields = readKhqr(k.qr);
    expect(fields['01']).toBe('12'); // dynamic: one payment, amount included
    expect(fields['53']).toBe('840'); // USD
    expect(fields['54']).toBe('5.00');
    expect(new Date(k.expiresAt).getTime() - Date.now()).toBeGreaterThan((KHQR_MINUTES - 1) * 60_000);
    // Sending the same order again gives the same code.
    const again = await req('POST', '/api/khqr', { ...order(), id: k.id });
    expect(again.json().reference).toBe(k.reference);
  });

  it('checks the order against the menu, like a cash sale', async () => {
    const res = await req('POST', '/api/khqr', order({ expectedTotal: 100 }));
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('menu_changed');
  });

  it('uses riel without decimals in a riel shop (KH-03)', async () => {
    // A fresh shop that sells in riel.
    const other = await createShop(t, 'Riel Shop');
    const r = await req('PATCH', '/api/settings', { currency: 'KHR' }, other);
    expect(r.statusCode).toBe(200);
    const tea = (await req('POST', '/api/products', { nameKm: 'តែ', nameEn: 'Tea', category: 'tea', price: 8000, optionGroups: [] }, other)).json();
    const { key: _key, ...rest } = buildLine(tea, [], 'x', 1);
    const res = await req(
      'POST',
      '/api/khqr',
      {
        id: randomUUID(),
        staffId: other.ownerId,
        shiftId: other.shiftId,
        settings: { currency: 'KHR', khrPerUsd: 4100, vat: 'off' },
        lines: [{ ...rest, note: '', discount: null }],
        saleDiscount: null,
        expectedTotal: 8000,
      },
      other,
    );
    expect(res.statusCode).toBe(201);
    const fields = readKhqr(res.json().qr);
    expect(fields['53']).toBe('116');
    expect(fields['54']).toBe('8000');
  });

  it('marks the sale paid only when the provider confirms it', async () => {
    const k = await show();
    expect((await req('POST', `/api/khqr/${k.id}/check`)).json().status).toBe('pending');
    await pay(k);
    const paid = await status(k);
    expect(paid.status).toBe('paid');
    expect(paid.sale).toMatchObject({
      receiptNo: 'A-000001',
      total: 500,
      payment: { method: 'khqr', reference: k.reference, manualReason: null, changeUsd: 0, changeKhr: 0 },
      review: { flags: [] },
    });
  });

  it('a payment message received twice has no extra effect', async () => {
    const k = await show();
    const message = t.khqr.simulatePayment((await providerRef(k)) as string);
    for (let i = 0; i < 2; i++) {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/khqr/webhook',
        headers: { 'content-type': 'application/json', [FAKE_SIGNATURE_HEADER]: message.signature },
        payload: message.body,
      });
      expect(res.statusCode).toBe(200);
    }
    expect((await status(k)).status).toBe('paid');
    const sales = (await req('GET', '/api/sales')).json();
    expect(sales).toHaveLength(1);
    expect(await problems()).toEqual([]);
  });

  it('ignores a message without a valid signature', async () => {
    const k = await show();
    const ref = await providerRef(k);
    t.khqr.simulatePayment(ref); // the money is there, but nobody has said so yet
    const forged = JSON.stringify({ providerRef: ref });
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/khqr/webhook',
      headers: { 'content-type': 'application/json', [FAKE_SIGNATURE_HEADER]: '0'.repeat(64) },
      payload: forged,
    });
    expect(res.statusCode).toBe(401);
    // Still not paid until the provider is asked.
    const raw = await t.app.inject({ method: 'GET', url: `/api/khqr/${k.id}`, headers: { cookie: shop.cookie } });
    expect(raw.json().status).toBe('pending');
    // A cashier pressing "Check again" asks the provider, which confirms it.
    expect((await req('POST', `/api/khqr/${k.id}/check`)).json().status).toBe('paid');
  });

  it('a forged message for a QR that was never paid marks nothing paid', async () => {
    const k = await show();
    const body = JSON.stringify({ providerRef: await providerRef(k) });
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/khqr/webhook',
      headers: { 'content-type': 'application/json', [FAKE_SIGNATURE_HEADER]: t.khqr.sign(body) },
      payload: body,
    });
    expect(res.statusCode).toBe(200);
    expect((await status(k)).status).toBe('pending');
  });

  it('flags a second payment on the same QR for refund (KH-04)', async () => {
    const k = await show();
    await pay(k);
    await pay(k);
    expect((await req('GET', '/api/sales')).json()).toHaveLength(1);
    const list = await problems();
    expect(list).toMatchObject([{ kind: 'extra_payment', reference: k.reference, amount: 500, refunded: null }]);

    // The owner gives it back and says how.
    const done = await req('POST', `/api/khqr/problems/${list[0]!.id}/refunded`, { reason: 'ABA transfer' });
    expect(done.statusCode).toBe(200);
    expect((await problems())[0]!.refunded).toMatchObject({ staffName: 'Shop A Owner', reason: 'ABA transfer' });
  });

  it('does not count a payment of the wrong amount', async () => {
    const k = await show();
    await pay(k, 100);
    expect((await status(k)).status).toBe('pending');
    expect(await problems()).toMatchObject([{ kind: 'wrong_amount', amount: 100 }]);
  });

  it('cancel: a payment that arrives later is flagged to give back (FR-18)', async () => {
    const k = await show();
    const c = await req('POST', `/api/khqr/${k.id}/cancel`);
    expect(c.json().status).toBe('cancelled');
    await pay(k);
    expect((await status(k)).status).toBe('cancelled');
    expect(await problems()).toMatchObject([{ kind: 'late_payment' }]);
    expect((await req('POST', `/api/khqr/${k.id}/mark-paid`, { reason: 'saw it' })).json().error).toBe('khqr_closed');
  });

  it('a paid QR cannot be cancelled', async () => {
    const k = await show();
    await pay(k);
    const c = await req('POST', `/api/khqr/${k.id}/cancel`);
    expect(c.statusCode).toBe(409);
    expect(c.json().error).toBe('already_paid');
  });

  it('expires after 15 minutes', async () => {
    const k = await show();
    t.advance(KHQR_MINUTES * 60_000 + 1000);
    expect((await status(k)).status).toBe('expired');
    await pay(k);
    expect(await problems()).toMatchObject([{ kind: 'late_payment' }]);
  });

  it('any staff can mark it paid by hand with a reason; it is logged and needs review (FR-18)', async () => {
    const cashier = await addStaff(t, shop, 'Dara', 'cashier', '2222');
    await switchTo(t, shop, cashier.id, '2222');
    staffId = cashier.id;
    const k = await show();
    expect((await req('POST', `/api/khqr/${k.id}/mark-paid`, { reason: ' ' })).statusCode).toBe(400);
    const res = await req('POST', `/api/khqr/${k.id}/mark-paid`, { reason: 'Saw it in the ABA app' });
    expect(res.statusCode).toBe(200);
    const marked: KhqrRequest = res.json();
    expect(marked.status).toBe('paid');
    expect(marked.sale).toMatchObject({
      staffName: 'Dara',
      payment: { method: 'khqr', manualReason: 'Saw it in the ABA app' },
      review: { flags: ['khqr_marked_paid'] },
    });
    const log = await t.db.query<{ action: string; staff_name: string; reason: string }>(
      "select action, staff_name, reason from audit_log where action = 'khqr_marked_paid'",
    );
    expect(log).toEqual([{ action: 'khqr_marked_paid', staff_name: 'Dara', reason: 'Saw it in the ABA app' }]);

    // The bank's confirmation arrives later: it is the same money, nothing to give back.
    await pay(k);
    await switchTo(t, shop, shop.ownerId, '1111');
    expect(await problems()).toEqual([]);
    // A second real payment after that is extra.
    await pay(k);
    expect(await problems()).toMatchObject([{ kind: 'extra_payment' }]);
  });

  it('only owners see the money to give back', async () => {
    const cashier = await addStaff(t, shop, 'Dara', 'cashier', '2222');
    await switchTo(t, shop, cashier.id, '2222');
    expect((await req('GET', '/api/khqr/problems')).statusCode).toBe(403);
  });

  it('a shop can never read or act on another shop’s KHQR', async () => {
    const k = await show();
    const other = await createShop(t, 'Shop B');
    for (const [method, url] of [
      ['GET', `/api/khqr/${k.id}`],
      ['POST', `/api/khqr/${k.id}/check`],
      ['POST', `/api/khqr/${k.id}/cancel`],
      ['POST', `/api/khqr/${k.id}/test-pay`],
    ] as const) {
      const res = await req(method, url, method === 'POST' ? {} : undefined, other);
      expect(res.statusCode, url).toBe(404);
    }
    const mark = await req('POST', `/api/khqr/${k.id}/mark-paid`, { reason: 'x' }, other);
    expect(mark.statusCode).toBe(404);
    // Reusing the other shop's id does not reveal or change it.
    const reuse = await req('POST', '/api/khqr', { ...order({ staffId: other.ownerId }), id: k.id }, other);
    expect(reuse.statusCode).not.toBe(201);
    expect((await status(k)).status).toBe('pending');
    await pay(k);
    expect(await problems()).toEqual([]);
    expect((await req('GET', '/api/khqr/problems', undefined, other)).json()).toEqual([]);
  });

  async function providerRef(k: KhqrRequest): Promise<string> {
    const [row] = await t.db.query<{ provider_ref: string }>('select provider_ref from khqr_requests where id = $1', [k.id]);
    return row!.provider_ref;
  }
});
