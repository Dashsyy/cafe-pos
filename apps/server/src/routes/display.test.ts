import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { idleView, type CustomerView } from '@cafe-pos/shared';
import { createShop, startTestApp, type TestApp, type TestShop } from '../test-helpers.js';
import { DISPLAY_COOKIE } from './display.js';

const shopInfo = { name: 'Shop A', currency: 'USD' as const, khrPerUsd: 4100, vat: 'off' as const };

function orderView(name: string, total: number): CustomerView {
  return {
    ...idleView(shopInfo),
    stage: 'order',
    lines: [{ category: 'coffee', nameKm: name, nameEn: name, options: [{ nameKm: 'ផ្អែមតិច', nameEn: 'Less sweet' }], quantity: 1, gross: total, discount: 0, net: total }],
    subtotal: total,
    total,
  };
}

/** Reads server-sent events from a real connection. */
async function listen(base: string, cookie: string) {
  const controller = new AbortController();
  const res = await fetch(`${base}/api/display/events`, { headers: { cookie }, signal: controller.signal });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  return {
    status: res.status,
    async next(): Promise<CustomerView> {
      for (;;) {
        const event = buffer.split('\n\n').find((e) => e.startsWith('data: '));
        if (event) {
          buffer = buffer.slice(buffer.indexOf(event) + event.length + 2);
          return JSON.parse(event.slice(6)) as CustomerView;
        }
        const { value, done } = await reader.read();
        if (done) throw new Error('stream ended');
        buffer += decoder.decode(value);
      }
    },
    async ended(): Promise<boolean> {
      for (;;) {
        const { done } = await reader.read().catch(() => ({ done: true }));
        if (done) return true;
      }
    },
    close: () => controller.abort(),
  };
}

describe('paired customer screen (FR-23, FR-27, FR-28, FR-29)', () => {
  let t: TestApp;
  let shop: TestShop;
  let base: string;

  beforeEach(async () => {
    t = await startTestApp();
    shop = await createShop(t, 'Shop A');
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    base = `http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    await t.app.close();
  });

  const req = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object, cookie = shop.cookie) =>
    t.app.inject({ method, url, payload, headers: cookie ? { cookie } : {} });

  async function pair(s: TestShop = shop): Promise<string> {
    const { code } = (await req('POST', '/api/display/pairing', undefined, s.cookie)).json();
    const res = await req('POST', '/api/display/claim', { code: code.toLowerCase() }, '');
    expect(res.statusCode).toBe(200);
    const c = res.cookies.find((x) => x.name === DISPLAY_COOKIE)!;
    expect(c.httpOnly).toBe(true);
    return `${DISPLAY_COOKIE}=${c.value}`;
  }

  it('pairs a tablet with a short code, which works once', async () => {
    expect((await req('GET', '/api/display/status')).json()).toEqual({ paired: false, connected: false });
    const { code } = (await req('POST', '/api/display/pairing')).json();
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect((await req('POST', '/api/display/claim', { code }, '')).statusCode).toBe(200);
    expect((await req('POST', '/api/display/claim', { code }, '')).json()).toEqual({ error: 'wrong_code' });
    expect((await req('GET', '/api/display/status')).json()).toEqual({ paired: true, connected: false });
  });

  it('a code stops working after 10 minutes', async () => {
    const { code } = (await req('POST', '/api/display/pairing')).json();
    t.advance(10 * 60 * 1000 + 1);
    expect((await req('POST', '/api/display/claim', { code }, '')).json()).toEqual({ error: 'code_expired' });
  });

  it('stops someone guessing codes', async () => {
    for (let i = 0; i < 20; i++) await req('POST', '/api/display/claim', { code: 'AAAAAA' }, '');
    const { code } = (await req('POST', '/api/display/pairing')).json();
    const res = await req('POST', '/api/display/claim', { code }, '');
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toBe('too_soon');
  });

  it('the tablet sees the shop at once, then each change live', async () => {
    const tablet = await listen(base, await pair());
    expect(tablet.status).toBe(200);
    expect(await tablet.next()).toMatchObject({ stage: 'idle', shopName: 'Shop A' });
    expect((await req('GET', '/api/display/status')).json()).toEqual({ paired: true, connected: true });

    const put = await req('PUT', '/api/display/view', orderView('Latte', 250));
    expect(put.json()).toEqual({ paired: true, connected: true });
    expect(await tablet.next()).toMatchObject({ stage: 'order', total: 250, lines: [{ nameEn: 'Latte' }] });
    tablet.close();
  });

  it('a tablet that reconnects gets the current order back (FR-28)', async () => {
    const cookie = await pair();
    await req('PUT', '/api/display/view', orderView('Latte', 250));
    const tablet = await listen(base, cookie);
    expect(await tablet.next()).toMatchObject({ stage: 'order', total: 250 });
    tablet.close();
  });

  it('never passes on notes, staff names or other extra fields (FR-27)', async () => {
    const tablet = await listen(base, await pair());
    await tablet.next();
    const view = orderView('Latte', 250) as CustomerView & { staffName?: string };
    view.staffName = 'SECRET staff';
    (view.lines[0] as unknown as { note: string }).note = 'SECRET note';
    await req('PUT', '/api/display/view', view);
    expect(JSON.stringify(await tablet.next())).not.toMatch(/SECRET/);
    tablet.close();
  });

  it('pairing a new tablet, or unpairing, cuts off the old one', async () => {
    const first = await listen(base, await pair());
    await first.next();
    await pair();
    expect(await first.ended()).toBe(true);

    const second = await listen(base, await pair());
    await second.next();
    expect((await req('POST', '/api/display/unpair')).json()).toEqual({ paired: false, connected: false });
    expect(await second.ended()).toBe(true);
  });

  it('a tablet cookie cannot do anything a register can', async () => {
    const cookie = await pair();
    for (const [method, url] of [
      ['GET', '/api/register'],
      ['GET', '/api/sales'],
      ['GET', '/api/products'],
      ['POST', '/api/display/pairing'],
      ['GET', '/api/display/status'],
    ] as const) {
      expect((await req(method, url, undefined, cookie)).statusCode, url).toBe(401);
    }
    expect((await req('PUT', '/api/display/view', orderView('x', 1), cookie)).statusCode).toBe(401);
  });

  it("a shop's tablet never sees another shop's order (NFR-10)", async () => {
    const other = await createShop(t, 'Shop B');
    const tabletA = await listen(base, await pair());
    await tabletA.next();
    await req('PUT', '/api/display/view', orderView('B secret latte', 999), other.cookie);
    await req('PUT', '/api/display/view', orderView('A latte', 250));
    expect(await tabletA.next()).toMatchObject({ lines: [{ nameEn: 'A latte' }] });
    tabletA.close();
  });

  it('needs a paired tablet to listen', async () => {
    expect((await t.app.inject({ method: 'GET', url: '/api/display/events' })).statusCode).toBe(401);
    expect((await t.app.inject({ method: 'GET', url: '/api/display/me' })).statusCode).toBe(401);
  });
});
