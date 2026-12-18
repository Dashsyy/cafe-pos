import type { FastifyInstance } from 'fastify';
import type { OfflinePin, RegisterState, Role } from '@cafe-pos/shared';
import { requireRegister } from '../auth.js';
import { withShop, type Db } from '../db.js';
import { ApiError } from '../errors.js';
import { verifySecret } from '../security.js';

/** NFR-09: 5 wrong PINs lock that person for 5 minutes. */
export const PIN_MAX_TRIES = 5;
export const PIN_LOCK_MS = 5 * 60 * 1000;

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
export const uuidString = { type: 'string', pattern: UUID } as const;

interface Deps {
  db: Db;
  now: () => Date;
}

export async function loadRegisterState(
  db: Db,
  shopId: string,
  currentStaffId: string | null,
  registerId: string | null,
): Promise<RegisterState> {
  return withShop(db, shopId, async (tx) => {
    const [register] = await tx.query<{ code: string; next_number: number }>(
      'select code, next_number from registers where id = $1',
      [registerId],
    );
    const [shop] = await tx.query<{
      id: string;
      name: string;
      currency: 'USD' | 'KHR';
      khr_per_usd: number;
      vat: 'off' | 'included10';
      cashier_max_discount_percent: number;
      tin: string;
      receipt_english: boolean;
    }>(
      'select id, name, currency, khr_per_usd, vat, cashier_max_discount_percent, tin, receipt_english from shops where id = $1',
      [shopId],
    );
    const staff = await tx.query<{ id: string; name: string; role: Role }>(
      'select id, name, role from staff where shop_id = $1 and active order by name',
      [shopId],
    );
    return {
      shop: {
        id: shop!.id,
        name: shop!.name,
        currency: shop!.currency,
        khrPerUsd: shop!.khr_per_usd,
        vat: shop!.vat,
        cashierMaxDiscountPercent: shop!.cashier_max_discount_percent,
        tin: shop!.tin,
        receiptEnglish: shop!.receipt_english,
      },
      register: { code: register?.code ?? '?', nextNumber: register?.next_number ?? 1 },
      staff,
      currentStaff: staff.find((s) => s.id === currentStaffId) ?? null,
    };
  });
}

type PinResult =
  | { kind: 'ok'; staffId: string }
  | { kind: 'not_found' }
  | { kind: 'locked'; until: Date }
  | { kind: 'wrong'; attemptsLeft: number };

export function registerRoutes(app: FastifyInstance, { db, now }: Deps) {
  // What the register shows: the shop, the staff to pick from, and who is using it.
  app.get('/api/register', async (request) => {
    const reg = requireRegister(request);
    return loadRegisterState(db, reg.shopId, reg.currentStaff?.id ?? null, reg.registerId);
  });

  /**
   * NFR-04: the scrambled PINs of active staff, so this register can check PINs when the internet is down.
   * Only a logged-in register gets them. They are scrambled with scrypt, like on the server; the PINs themselves are never sent.
   */
  app.get('/api/register/offline-pins', async (request, reply) => {
    const reg = requireRegister(request);
    const rows = await withShop(db, reg.shopId, (tx) =>
      tx.query<{ id: string; pin_hash: string }>('select id, pin_hash from staff where shop_id = $1 and active', [reg.shopId]),
    );
    reply.header('Cache-Control', 'no-store');
    return rows.map<OfflinePin>((r) => ({ staffId: r.id, pinHash: r.pin_hash }));
  });

  // FR-03: a staff member taps their name and types their PIN.
  app.post<{ Body: { staffId: string; pin: string } }>(
    '/api/register/switch',
    {
      schema: {
        body: {
          type: 'object',
          required: ['staffId', 'pin'],
          properties: { staffId: uuidString, pin: { type: 'string', maxLength: 20 } },
        },
      },
    },
    async (request) => {
      const reg = requireRegister(request);
      const { staffId, pin } = request.body;
      const at = now();

      // Wrong tries are saved even though an error is sent afterwards.
      const result = await withShop(db, reg.shopId, async (tx): Promise<PinResult> => {
        const [staff] = await tx.query<{ id: string; pin_hash: string; locked_until: Date | null }>(
          'select id, pin_hash, locked_until from staff where id = $1 and shop_id = $2 and active for update',
          [staffId, reg.shopId],
        );
        if (!staff) return { kind: 'not_found' };
        if (staff.locked_until && new Date(staff.locked_until) > at) {
          return { kind: 'locked', until: new Date(staff.locked_until) };
        }
        if (await verifySecret(pin, staff.pin_hash)) {
          await tx.query('update staff set failed_pin_attempts = 0, locked_until = null where id = $1', [staff.id]);
          return { kind: 'ok', staffId: staff.id };
        }
        const [row] = await tx.query<{ failed_pin_attempts: number }>(
          'update staff set failed_pin_attempts = failed_pin_attempts + 1 where id = $1 returning failed_pin_attempts',
          [staff.id],
        );
        if (row!.failed_pin_attempts >= PIN_MAX_TRIES) {
          const until = new Date(at.getTime() + PIN_LOCK_MS);
          await tx.query('update staff set failed_pin_attempts = 0, locked_until = $2 where id = $1', [staff.id, until]);
          return { kind: 'locked', until };
        }
        return { kind: 'wrong', attemptsLeft: PIN_MAX_TRIES - row!.failed_pin_attempts };
      });

      switch (result.kind) {
        case 'not_found':
          throw new ApiError(404, { error: 'not_found' });
        case 'locked':
          throw new ApiError(423, {
            error: 'pin_locked',
            retryAfterSeconds: Math.ceil((result.until.getTime() - at.getTime()) / 1000),
          });
        case 'wrong':
          throw new ApiError(401, { error: 'wrong_pin', attemptsLeft: result.attemptsLeft });
        case 'ok':
          await db.query('update register_sessions set current_staff_id = $2 where id = $1', [
            reg.sessionId,
            result.staffId,
          ]);
          return loadRegisterState(db, reg.shopId, result.staffId, reg.registerId);
      }
    },
  );

  // The person steps away: the register goes back to the PIN pad.
  app.post('/api/register/lock', async (request) => {
    const reg = requireRegister(request);
    await db.query('update register_sessions set current_staff_id = null where id = $1', [reg.sessionId]);
    return loadRegisterState(db, reg.shopId, null, reg.registerId);
  });
}
