import { randomBytes, scryptSync } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewSale, SaleRecord } from '@cafe-pos/shared';

// A small stand-in for the browser's localStorage.
const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage;

const { checkPinOffline, pinMatches, queueSale, sendWaitingSales, waitingSales, retrySale } = await import('./offline.js');
const { connection } = await import('./connection.js');

/** Scrambles a PIN exactly like the server does (apps/server/src/security.ts). */
function serverHash(pin: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(pin, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${key.toString('base64')}`;
}

describe('PIN check with no internet (NFR-04, NFR-09)', () => {
  const hash = serverHash('2468');
  beforeEach(() => {
    store.clear();
    localStorage.setItem('cafe-pos:pins:shop', JSON.stringify([{ staffId: 'dara', pinHash: hash }]));
  });

  it('reads the server’s scrambled PINs', async () => {
    expect(await pinMatches('2468', hash)).toBe(true);
    expect(await pinMatches('1234', hash)).toBe(false);
    expect(await pinMatches('2468', 'nonsense')).toBe(false);
  });

  it('counts wrong PINs and locks for 5 minutes after 5, like the server', async () => {
    const now = 1_000_000;
    for (let left = 4; left >= 1; left--) {
      await expect(checkPinOffline('shop', 'dara', '0000', now)).rejects.toMatchObject({ body: { error: 'wrong_pin', attemptsLeft: left } });
    }
    await expect(checkPinOffline('shop', 'dara', '0000', now)).rejects.toMatchObject({ body: { error: 'pin_locked', retryAfterSeconds: 300 } });
    // Locked: even the right PIN waits.
    await expect(checkPinOffline('shop', 'dara', '2468', now + 60_000)).rejects.toMatchObject({ body: { error: 'pin_locked', retryAfterSeconds: 240 } });
    await expect(checkPinOffline('shop', 'dara', '2468', now + 5 * 60_000 + 1)).resolves.toBeUndefined();
  });

  it('a right PIN clears the wrong tries', async () => {
    await expect(checkPinOffline('shop', 'dara', '0000')).rejects.toMatchObject({ body: { attemptsLeft: 4 } });
    await checkPinOffline('shop', 'dara', '2468');
    await expect(checkPinOffline('shop', 'dara', '0000')).rejects.toMatchObject({ body: { attemptsLeft: 4 } });
  });

  it('says so when this register has no copy of that person’s PIN', async () => {
    await expect(checkPinOffline('shop', 'someone-new', '2468')).rejects.toMatchObject({ body: { error: 'offline_pin_unknown' } });
  });
});

describe('sales waiting to be sent (NFR-04, NFR-05)', () => {
  const item = (id: string) => ({ sale: { id } as NewSale, record: { id } as SaleRecord });
  const ok = () => new Response(JSON.stringify({}), { status: 201 });
  const refused = () => new Response(JSON.stringify({ error: 'invalid_input' }), { status: 400 });

  beforeEach(() => {
    store.clear();
    vi.unstubAllGlobals();
  });

  it('keeps sales in order and sends each once', async () => {
    queueSale('shop', item('a'));
    queueSale('shop', item('b'));
    queueSale('shop', item('a')); // saved again: still one
    expect(waitingSales('shop').map((i) => i.sale.id)).toEqual(['b', 'a']);
    expect(connection().waiting).toBe(2);

    const sent: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)).id);
      return ok();
    }));
    await sendWaitingSales('shop');
    expect(sent).toEqual(['b', 'a']);
    expect(waitingSales('shop')).toEqual([]);
    expect(connection()).toMatchObject({ waiting: 0, online: true });
  });

  it('stops at no internet and keeps everything for later', async () => {
    queueSale('shop', item('a'));
    queueSale('shop', item('b'));
    const fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetch);
    await sendWaitingSales('shop');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(waitingSales('shop')).toHaveLength(2);
    expect(connection().online).toBe(false);
  });

  it('keeps a refused sale, marks it, and still sends the rest', async () => {
    queueSale('shop', item('a'));
    queueSale('shop', item('b'));
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => (JSON.parse(String(init.body)).id === 'a' ? refused() : ok())));
    await sendWaitingSales('shop');
    expect(waitingSales('shop')).toEqual([{ ...item('a'), problem: 'invalid_input' }]);
    expect(connection()).toMatchObject({ waiting: 1, problems: 1 });

    // A refused sale is not sent again until someone says so.
    const fetch = vi.fn(async () => ok());
    vi.stubGlobal('fetch', fetch);
    await sendWaitingSales('shop');
    expect(fetch).not.toHaveBeenCalled();
    retrySale('shop', 'a');
    await sendWaitingSales('shop');
    expect(waitingSales('shop')).toEqual([]);
  });

  it('two sends at the same time do not send a sale twice', async () => {
    queueSale('shop', item('a'));
    const fetch = vi.fn(async () => ok());
    vi.stubGlobal('fetch', fetch);
    await Promise.all([sendWaitingSales('shop'), sendWaitingSales('shop')]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
