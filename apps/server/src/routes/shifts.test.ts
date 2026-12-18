import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildLine, cambodiaDate, type DailySummary, type NewSale, type Product, type SaleRecord, type ShiftReport } from '@cafe-pos/shared';
import { latte } from '../test-fixtures.js';
import { addStaff, createShop, openShift, startTestApp, switchTo, type TestApp, type TestShop } from '../test-helpers.js';

describe('shifts and the daily summary (FR-30, FR-31)', () => {
  let t: TestApp;
  let shop: TestShop;
  let lime: Product;
  let coffee: Product;
  let staffId: string;
  let number = 1;

  beforeEach(async () => {
    number = 1;
    t = await startTestApp();
    shop = await createShop(t, 'Shop A');
    staffId = shop.ownerId;
    coffee = (await req('POST', '/api/products', latte)).json();
    lime = (await req('POST', '/api/products', { nameKm: 'ទឹកក្រូចឆ្មា', nameEn: 'Lime juice', category: 'fruit', price: 150, optionGroups: [] })).json();
  });
  afterEach(async () => {
    await t.app.close();
  });

  function req(method: 'GET' | 'POST', url: string, payload?: object, s: TestShop = shop) {
    return t.app.inject({ method, url, payload, headers: { cookie: s.cookie } });
  }

  /** $1.50 of lime juice, paid with $5: $3.50 change in dollars. Leaves $1.50 in the drawer. */
  function sale(change: Partial<NewSale> = {}): NewSale {
    const { key: _key, ...rest } = buildLine(lime, [], 'x', 1);
    return {
      id: randomUUID(),
      number: number++,
      staffId,
      shiftId: shop.shiftId,
      createdAt: new Date().toISOString(),
      offline: false,
      settings: { currency: 'USD', khrPerUsd: 4100, vat: 'off' },
      lines: [{ ...rest, note: '', discount: null }],
      saleDiscount: null,
      expectedTotal: 150,
      payment: { method: 'cash', receivedUsd: 500, receivedKhr: 0, changeMode: 'usd' },
      ...change,
    };
  }

  async function sell(change: Partial<NewSale> = {}): Promise<SaleRecord> {
    const res = await req('POST', '/api/sales', sale(change));
    expect(res.statusCode, res.body).toBe(201);
    return res.json();
  }

  async function report(id = shop.shiftId): Promise<ShiftReport> {
    return (await req('GET', `/api/shifts/${id}`)).json();
  }

  function close(count: { usd: number; khr: number }, note = '', id = shop.shiftId, offline = false) {
    return req('POST', `/api/shifts/${id}/close`, { staffId, closedAt: new Date().toISOString(), count, note, offline });
  }

  it('selling needs the open shift of this register, and only one is open at a time', async () => {
    const none = await req('POST', '/api/sales', sale({ shiftId: null }));
    expect(none.statusCode).toBe(409);
    expect(none.json().error).toBe('no_shift');
    expect((await req('POST', '/api/sales', sale({ shiftId: randomUUID() }))).json().error).toBe('no_shift');
    await expect(openShift(t, shop, staffId)).rejects.toThrow(/shift_open/);
    expect((await req('GET', '/api/shifts/current')).json().shift).toMatchObject({ id: shop.shiftId, openedBy: 'Shop A Owner' });
  });

  it('works out the cash expected in the drawer, dollars and riel apart', async () => {
    await sell();
    // Paid in riel, change in riel: 10,000៛ given for $1.50 (6,150៛, rounded to 6,100៛), 3,900៛ back.
    await sell({ payment: { method: 'cash', receivedUsd: 0, receivedKhr: 10000, changeMode: 'khr' } });
    const voided = await sell();
    expect((await req('POST', `/api/sales/${voided.id}/void`, { reason: 'Wrong order' })).statusCode).toBe(200);
    const refunded = await sell();
    await req('POST', `/api/sales/${refunded.id}/refunds`, { reason: 'Spilled', lines: [{ saleLineId: refunded.lines[0]!.id, quantity: 1 }] });

    const r = await report();
    expect(r.start).toEqual({ usd: 2000, khr: 40000 });
    expect(r.cashSales).toEqual({ usd: 450, khr: 6100 });
    expect(r.cashOut).toEqual({ usd: 300, khr: 0 }); // the void and the refund
    expect(r.expected).toEqual({ usd: 2150, khr: 46100 });
    expect(r.salesCount).toBe(3); // the voided one is not counted
    expect(r.closed).toBeNull();
  });

  it('blind count: a cashier does not see the expected cash before closing', async () => {
    await sell();
    const cashier = await addStaff(t, shop, 'Dara', 'cashier', '2222');
    await switchTo(t, shop, cashier.id, '2222');
    staffId = cashier.id;
    const r = await report();
    expect(r.expected).toBeNull();
    expect((await req('GET', '/api/shifts/current')).json().shift.expected).toBeNull();
    // The register only learns whether the count matches.
    const check = (count: object) => req('POST', `/api/shifts/${shop.shiftId}/check`, { count });
    expect((await check({ usd: 2150, khr: 40000 })).json()).toEqual({ matches: true });
    expect((await check({ usd: 2100, khr: 40000 })).json()).toEqual({ matches: false });
  });

  it('closes with the count, shows the difference, and needs a note when it does not match', async () => {
    await sell();
    expect((await close({ usd: 2100, khr: 40000 })).json().error).toBe('note_needed');
    const res = await close({ usd: 2100, khr: 40500 }, 'Gave a customer 50 cents too much');
    expect(res.statusCode).toBe(200);
    const closed: ShiftReport = res.json();
    expect(closed.closed).toMatchObject({
      by: 'Shop A Owner',
      count: { usd: 2100, khr: 40500 },
      difference: { usd: -50, khr: 500 },
      note: 'Gave a customer 50 cents too much',
    });
    // Closing again changes nothing.
    expect((await close({ usd: 0, khr: 0 }, 'again')).json().closed.count).toEqual({ usd: 2100, khr: 40500 });
    // No more online sales in a closed shift; a new shift can be opened.
    expect((await req('POST', '/api/sales', sale())).json().error).toBe('no_shift');
    expect((await req('GET', '/api/shifts/current')).json().shift).toBeNull();
    const next = await openShift(t, shop, staffId);
    expect((await req('POST', '/api/sales', sale({ shiftId: next }))).statusCode).toBe(201);
    const log = await t.db.query<{ action: string; reason: string | null }>(
      "select action, reason from audit_log where action like 'shift_%' order by created_at",
    );
    expect(log.map((l) => l.action)).toEqual(['shift_opened', 'shift_closed', 'shift_opened']);
    expect(log[1]!.reason).toBe('Gave a customer 50 cents too much');
  });

  it('a matching count needs no note', async () => {
    await sell();
    const res = await close({ usd: 2150, khr: 40000 });
    expect(res.json().closed.difference).toEqual({ usd: 0, khr: 0 });
  });

  it('offline: a shift opened and closed without internet is saved once, and late sales still count', async () => {
    await close({ usd: 2000, khr: 40000 });
    const id = randomUUID();
    const body = { id, staffId, openedAt: new Date(Date.now() - 3600_000).toISOString(), start: { usd: 1000, khr: 0 }, offline: true };
    expect((await req('POST', '/api/shifts', body)).statusCode).toBe(201);
    expect((await req('POST', '/api/shifts', body)).statusCode).toBe(200);
    expect(await t.db.query('select 1 from shifts where id = $1', [id])).toHaveLength(1);

    // Closed offline before its sale arrives: no note check, the count is kept as made.
    expect((await close({ usd: 1150, khr: 0 }, '', id, true)).statusCode).toBe(200);
    // Before the sale arrives the count looks $1.50 too high.
    expect((await report(id)).closed!.difference).toEqual({ usd: 150, khr: 0 });
    const late = await req('POST', '/api/sales', sale({ shiftId: id, offline: true }));
    expect(late.statusCode).toBe(201);
    expect((await report(id)).closed!.difference).toEqual({ usd: 0, khr: 0 });
  });

  it('daily summary: totals, payment methods, refunds and voids, for owners only (FR-31)', async () => {
    await sell();
    await sell();
    const voided = await sell();
    await req('POST', `/api/sales/${voided.id}/void`, { reason: 'Wrong order' });
    const refunded = await sell();
    await req('POST', `/api/sales/${refunded.id}/refunds`, { reason: 'Spilled', lines: [{ saleLineId: refunded.lines[0]!.id, quantity: 1 }] });
    // A large latte with a 50-cent discount: 3.00 - 0.50 = 2.50.
    const { key: _key, ...large } = buildLine(coffee, [coffee.optionGroups[0]!.options[1]!.id], 'x', 1);
    await sell({ lines: [{ ...large, note: '', discount: { kind: 'amount', value: 50, reason: 'Regular' } }], expectedTotal: 250 });
    // KHQR, confirmed by the bank, and one marked paid by hand.
    for (const manual of [false, true]) {
      const { key: _k, ...rest } = buildLine(lime, [], 'x', 1);
      const k = (
        await req('POST', '/api/khqr', {
          id: randomUUID(),
          staffId,
          shiftId: shop.shiftId,
          settings: { currency: 'USD', khrPerUsd: 4100, vat: 'off' },
          lines: [{ ...rest, note: '', discount: null }],
          saleDiscount: null,
          expectedTotal: 150,
        })
      ).json();
      if (manual) await req('POST', `/api/khqr/${k.id}/mark-paid`, { reason: 'Saw it in the app' });
      else await req('POST', `/api/khqr/${k.id}/test-pay`, {});
    }

    const today = cambodiaDate();
    const res = await req('GET', `/api/reports/daily?date=${today}`);
    expect(res.statusCode).toBe(200);
    const d: DailySummary = res.json();
    expect(d).toMatchObject({
      date: today,
      currency: 'USD',
      salesCount: 6,
      subtotal: 150 * 3 + 300 + 150 * 2,
      discounts: 50,
      tax: 0,
      total: 150 * 3 + 250 + 150 * 2,
      refundsCount: 1,
      refunds: 150,
      net: 1000 - 150,
      voidedCount: 1,
      voidedTotal: 150,
      byMethod: {
        cash: { count: 4, total: 700, refunds: 150, net: 550 },
        khqr: { count: 2, total: 300, refunds: 0, net: 300 },
      },
      khqrMarkedByHand: 1,
    });
    expect(d.shifts.map((s) => s.id)).toEqual([shop.shiftId]);
    expect(d.shifts[0]!.khqrTotal).toBe(300);

    // Another day is empty.
    const other: DailySummary = (await req('GET', '/api/reports/daily?date=2020-01-01')).json();
    expect(other).toMatchObject({ salesCount: 0, total: 0, shifts: [] });
    expect((await req('GET', '/api/reports/daily?date=yesterday')).statusCode).toBe(400);

    const cashier = await addStaff(t, shop, 'Dara', 'cashier', '2222');
    await switchTo(t, shop, cashier.id, '2222');
    expect((await req('GET', `/api/reports/daily?date=${today}`)).statusCode).toBe(403);
  });

  it("a shop can never read or close another shop's shift, or see its sales in its summary", async () => {
    await sell();
    const other = await createShop(t, 'Shop B');
    expect((await req('GET', `/api/shifts/${shop.shiftId}`, undefined, other)).statusCode).toBe(404);
    expect((await req('POST', `/api/shifts/${shop.shiftId}/check`, { count: { usd: 0, khr: 0 } }, other)).statusCode).toBe(404);
    const closing = await req(
      'POST',
      `/api/shifts/${shop.shiftId}/close`,
      { staffId: other.ownerId, closedAt: new Date().toISOString(), count: { usd: 0, khr: 0 }, note: 'x', offline: false },
      other,
    );
    expect(closing.statusCode).toBe(404);
    // Reusing the id does not reveal or change it.
    const reuse = await req(
      'POST',
      '/api/shifts',
      { id: shop.shiftId, staffId: other.ownerId, openedAt: new Date().toISOString(), start: { usd: 0, khr: 0 }, offline: true },
      other,
    );
    expect(reuse.statusCode).toBe(409);
    expect((await report()).closed).toBeNull();
    const summary: DailySummary = (await req('GET', `/api/reports/daily?date=${cambodiaDate()}`, undefined, other)).json();
    expect(summary.salesCount).toBe(0);
    expect(summary.shifts.map((s) => s.id)).toEqual([other.shiftId]);
  });
});
