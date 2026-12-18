import { randomInt } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { CATEGORIES, idleView, MAX_PRICE, MAX_QUANTITY, type CustomerView } from '@cafe-pos/shared';
import { requireRegister, requireStaff } from '../auth.js';
import { withShop, type Db } from '../db.js';
import { ApiError } from '../errors.js';
import { hashToken, newToken } from '../security.js';

/**
 * FR-29: a separate tablet or phone shows the customer screen.
 * The register shows a short code (and a QR code with it). The tablet types or scans it once,
 * then keeps its own cookie and reconnects by itself. A tablet can only receive the order; it can change nothing.
 */
export const DISPLAY_COOKIE = 'cafe_display';
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
const CODE_MS = 10 * 60 * 1000;
/** No 0/O or 1/I/L, so codes are easy to read and type. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
/** Wrong codes allowed from one address in 10 minutes, so codes cannot be guessed. */
const MAX_WRONG_CODES = 20;
const PING_MS = 15_000;

export function newPairingCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_LETTERS[randomInt(CODE_LETTERS.length)];
  return code;
}

const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

interface Stream {
  send(view: CustomerView): void;
  close(): void;
}

/** The latest view of each register, and the tablets listening to it. Kept in memory: the register sends it again every few seconds. */
export class DisplayHub {
  private views = new Map<string, CustomerView>();
  private streams = new Map<string, Set<Stream>>();

  setView(registerId: string, view: CustomerView) {
    this.views.set(registerId, view);
    for (const s of this.streams.get(registerId) ?? []) s.send(view);
  }
  view(registerId: string) {
    return this.views.get(registerId);
  }
  add(registerId: string, stream: Stream) {
    let set = this.streams.get(registerId);
    if (!set) this.streams.set(registerId, (set = new Set()));
    set.add(stream);
  }
  remove(registerId: string, stream: Stream) {
    this.streams.get(registerId)?.delete(stream);
  }
  connected(registerId: string) {
    return (this.streams.get(registerId)?.size ?? 0) > 0;
  }
  /** After unpairing, open tablets are cut off at once. */
  closeAll(registerId: string) {
    for (const s of this.streams.get(registerId) ?? []) s.close();
    this.streams.delete(registerId);
  }
}

const name = { type: 'string', maxLength: 200 } as const;
const amount = { type: 'integer', minimum: -MAX_PRICE * MAX_QUANTITY * 200, maximum: MAX_PRICE * MAX_QUANTITY * 200 } as const;

/**
 * FR-27: anything not listed here (such as a note or a staff name) is removed before it is passed on.
 * additionalProperties: false makes the server drop unknown fields.
 */
const viewSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['stage', 'shopName', 'currency', 'khrPerUsd', 'vat', 'lines', 'subtotal', 'discount', 'tax', 'total', 'payment', 'khqr'],
  properties: {
    stage: { type: 'string', enum: ['idle', 'order', 'paying', 'khqr', 'thanks'] },
    // FR-24: the code the customer scans. Only the code and its amount: no reference or staff.
    khqr: {
      type: ['object', 'null'],
      additionalProperties: false,
      required: ['qr', 'amount', 'currency'],
      properties: {
        qr: { type: 'string', minLength: 1, maxLength: 512 },
        amount,
        currency: { type: 'string', enum: ['USD', 'KHR'] },
      },
    },
    shopName: name,
    currency: { type: 'string', enum: ['USD', 'KHR'] },
    khrPerUsd: { type: 'integer', minimum: 1, maximum: 100000 },
    vat: { type: 'string', enum: ['off', 'included10'] },
    lines: {
      type: 'array',
      maxItems: 200,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['category', 'nameKm', 'nameEn', 'options', 'quantity', 'gross', 'discount', 'net'],
        properties: {
          category: { type: 'string', enum: CATEGORIES },
          nameKm: name,
          nameEn: name,
          options: {
            type: 'array',
            maxItems: 50,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['nameKm', 'nameEn'],
              properties: { nameKm: name, nameEn: name },
            },
          },
          quantity: { type: 'integer', minimum: 1, maximum: MAX_QUANTITY },
          gross: amount,
          discount: amount,
          net: amount,
        },
      },
    },
    subtotal: amount,
    discount: amount,
    tax: amount,
    total: amount,
    payment: {
      type: ['object', 'null'],
      additionalProperties: false,
      required: ['receivedUsd', 'receivedKhr', 'enough', 'short', 'changeUsd', 'changeKhr'],
      properties: {
        receivedUsd: amount,
        receivedKhr: amount,
        enough: { type: 'boolean' },
        short: amount,
        changeUsd: amount,
        changeKhr: amount,
      },
    },
  },
} as const;

interface DisplayContext {
  id: string;
  shopId: string;
  registerId: string;
}

async function loadDisplay(db: Db, request: FastifyRequest): Promise<DisplayContext | null> {
  const token = request.cookies[DISPLAY_COOKIE];
  if (!token) return null;
  const [row] = await db.query<{ id: string; shop_id: string; register_id: string }>(
    'select id, shop_id, register_id from customer_displays where token_hash = $1 and revoked_at is null',
    [hashToken(token)],
  );
  return row ? { id: row.id, shopId: row.shop_id, registerId: row.register_id } : null;
}

function registerOf(request: FastifyRequest, staff: boolean) {
  const reg = staff ? requireStaff(request) : requireRegister(request);
  if (!reg.registerId) throw new ApiError(409, { error: 'no_register' });
  return { ...reg, registerId: reg.registerId };
}

export function displayRoutes(app: FastifyInstance, { db, now, hub }: { db: Db; now: () => Date; hub: DisplayHub }) {
  const wrongCodes = new Map<string, { count: number; resetAt: number }>();

  async function status(registerId: string) {
    const [row] = await db.query('select 1 from customer_displays where register_id = $1 and revoked_at is null', [registerId]);
    return { paired: !!row, connected: hub.connected(registerId) };
  }

  // The register asks for a code to pair a tablet. A new code replaces the last unused one.
  app.post('/api/display/pairing', async (request) => {
    const reg = registerOf(request, true);
    const code = newPairingCode();
    const expiresAt = new Date(now().getTime() + CODE_MS);
    await db.transaction(async (tx) => {
      await tx.query('delete from display_pairings where register_id = $1 and used_at is null', [reg.registerId]);
      await tx.query('insert into display_pairings (code_hash, shop_id, register_id, expires_at) values ($1, $2, $3, $4)', [
        hashToken(code),
        reg.shopId,
        reg.registerId,
        expiresAt,
      ]);
    });
    return { code, expiresAt: expiresAt.toISOString() };
  });

  // The tablet types or scans the code. One tablet per register: pairing a new one ends the old one.
  app.post<{ Body: { code: string } }>(
    '/api/display/claim',
    { schema: { body: { type: 'object', required: ['code'], properties: { code: { type: 'string', maxLength: 20 } } } } },
    async (request, reply) => {
      const at = now().getTime();
      const tries = wrongCodes.get(request.ip);
      if (tries && tries.resetAt > at && tries.count >= MAX_WRONG_CODES) {
        throw new ApiError(429, { error: 'too_soon', retryAfterSeconds: Math.ceil((tries.resetAt - at) / 1000) });
      }
      const wrong = (error: 'wrong_code' | 'code_expired') => {
        const t = tries && tries.resetAt > at ? tries : { count: 0, resetAt: at + CODE_MS };
        wrongCodes.set(request.ip, { ...t, count: t.count + 1 });
        return new ApiError(400, { error });
      };

      const token = newToken();
      const found = await db.transaction(async (tx) => {
        const [pairing] = await tx.query<{ shop_id: string; register_id: string; expires_at: Date }>(
          'select shop_id, register_id, expires_at from display_pairings where code_hash = $1 and used_at is null for update',
          [hashToken(normalizeCode(request.body.code))],
        );
        if (!pairing) throw wrong('wrong_code');
        if (new Date(pairing.expires_at).getTime() <= at) throw wrong('code_expired');
        await tx.query('update display_pairings set used_at = $2 where code_hash = $1', [hashToken(normalizeCode(request.body.code)), new Date(at)]);
        await tx.query('update customer_displays set revoked_at = $2 where register_id = $1 and revoked_at is null', [
          pairing.register_id,
          new Date(at),
        ]);
        await tx.query('insert into customer_displays (shop_id, register_id, token_hash) values ($1, $2, $3)', [
          pairing.shop_id,
          pairing.register_id,
          hashToken(token),
        ]);
        return pairing;
      });
      hub.closeAll(found.register_id);
      reply.setCookie(DISPLAY_COOKIE, token, {
        path: '/',
        httpOnly: true,
        sameSite: 'strict',
        secure: process.env.NODE_ENV === 'production',
        maxAge: ONE_YEAR_SECONDS,
      });
      return { paired: true };
    },
  );

  // The tablet checks whether it is paired.
  app.get('/api/display/me', async (request) => {
    if (!(await loadDisplay(db, request))) throw new ApiError(401, { error: 'not_logged_in' });
    return { paired: true };
  });

  // The tablet listens here. It gets the current view at once, then every change (server-sent events).
  app.get('/api/display/events', async (request, reply) => {
    const display = await loadDisplay(db, request);
    if (!display) throw new ApiError(401, { error: 'not_logged_in' });
    let view = hub.view(display.registerId);
    if (!view) {
      const [shop] = await withShop(db, display.shopId, (tx) =>
        tx.query<{ name: string; currency: 'USD' | 'KHR'; khr_per_usd: number; vat: 'off' | 'included10' }>(
          'select name, currency, khr_per_usd, vat from shops where id = $1',
          [display.shopId],
        ),
      );
      view = idleView({ name: shop!.name, currency: shop!.currency, khrPerUsd: shop!.khr_per_usd, vat: shop!.vat });
    }

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const stream: Stream = {
      send: (v) => res.write(`data: ${JSON.stringify(v)}\n\n`),
      close: () => res.end(),
    };
    stream.send(view);
    hub.add(display.registerId, stream);
    const ping = setInterval(() => res.write(': ping\n\n'), PING_MS);
    request.raw.on('close', () => {
      clearInterval(ping);
      hub.remove(display.registerId, stream);
    });
  });

  // The register sends what the customer should see. Answers whether a tablet is listening (FR-28).
  app.put<{ Body: CustomerView }>('/api/display/view', { schema: { body: viewSchema } }, async (request) => {
    const reg = registerOf(request, false);
    hub.setView(reg.registerId, request.body);
    return status(reg.registerId);
  });

  app.get('/api/display/status', async (request) => status(registerOf(request, false).registerId));

  // Stop showing on the paired tablet.
  app.post('/api/display/unpair', async (request) => {
    const reg = registerOf(request, true);
    await db.query('update customer_displays set revoked_at = $2 where register_id = $1 and revoked_at is null', [reg.registerId, now()]);
    hub.closeAll(reg.registerId);
    return status(reg.registerId);
  });
}
