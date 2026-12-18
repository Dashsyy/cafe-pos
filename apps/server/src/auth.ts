import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '@cafe-pos/shared';
import type { Db } from './db.js';
import { ApiError } from './errors.js';
import { hashToken, newToken } from './security.js';

export const REGISTER_COOKIE = 'cafe_register';
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/** The register (logged-in device) a request comes from, and who is using it now. */
export interface RegisterContext {
  sessionId: string;
  shopId: string;
  registerId: string | null;
  currentStaff: { id: string; name: string; role: Role } | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    register: RegisterContext | null;
  }
}

/** Logs this device in as a register of the shop, and sets its cookie. */
/** Register codes: A to Z, then AA, AB and so on. */
export function registerCode(index: number): string {
  let n = index + 1;
  let code = '';
  while (n > 0) {
    n -= 1;
    code = String.fromCharCode(65 + (n % 26)) + code;
    n = Math.floor(n / 26);
  }
  return code;
}

/** Finds this device's register in the shop, or makes a new one with the next code. */
export async function ensureRegister(db: Db, shopId: string, deviceId: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const [found] = await db.query<{ id: string }>('select id from registers where shop_id = $1 and device_id = $2', [
      shopId,
      deviceId,
    ]);
    if (found) return found.id;
    const [count] = await db.query<{ n: number }>('select count(*)::int as n from registers where shop_id = $1', [shopId]);
    const rows = await db.query<{ id: string }>(
      `insert into registers (shop_id, device_id, code) values ($1, $2, $3)
       on conflict do nothing returning id`,
      [shopId, deviceId, registerCode(count!.n + attempt)],
    );
    if (rows[0]) return rows[0].id;
  }
  throw new Error('Could not make a register code');
}

export async function startRegisterSession(
  db: Db,
  reply: FastifyReply,
  shopId: string,
  currentStaffId: string | null,
  deviceId: string,
): Promise<string> {
  const registerId = await ensureRegister(db, shopId, deviceId);
  const token = newToken();
  await db.query(
    'insert into register_sessions (shop_id, token_hash, current_staff_id, register_id) values ($1, $2, $3, $4)',
    [shopId, hashToken(token), currentStaffId, registerId],
  );
  reply.setCookie(REGISTER_COOKIE, token, {
    path: '/',
    httpOnly: true, // page scripts cannot read it
    sameSite: 'strict', // other websites cannot send it
    secure: process.env.NODE_ENV === 'production',
    maxAge: ONE_YEAR_SECONDS,
  });
  return registerId;
}

export function clearRegisterCookie(reply: FastifyReply): void {
  reply.clearCookie(REGISTER_COOKIE, { path: '/' });
}

/** Finds the register from the cookie. Staff who were turned off are not "current". */
export async function loadRegister(db: Db, request: FastifyRequest): Promise<RegisterContext | null> {
  const token = request.cookies[REGISTER_COOKIE];
  if (!token) return null;
  const rows = await db.query<{
    id: string;
    shop_id: string;
    register_id: string | null;
    staff_id: string | null;
    staff_name: string | null;
    staff_role: Role | null;
  }>(
    `select s.id, s.shop_id, s.register_id, st.id as staff_id, st.name as staff_name, st.role as staff_role
       from register_sessions s
       join shops sh on sh.id = s.shop_id
       join accounts a on a.id = sh.owner_account_id
       left join staff st on st.id = s.current_staff_id and st.active and st.shop_id = s.shop_id
      where s.token_hash = $1 and s.revoked_at is null and a.verified_at is not null`,
    [hashToken(token)],
  );
  const row = rows[0];
  if (!row) return null;
  await db.query('update register_sessions set last_seen_at = now() where id = $1', [row.id]);
  return {
    sessionId: row.id,
    shopId: row.shop_id,
    registerId: row.register_id,
    currentStaff:
      row.staff_id && row.staff_name && row.staff_role
        ? { id: row.staff_id, name: row.staff_name, role: row.staff_role }
        : null,
  };
}

export function requireRegister(request: FastifyRequest): RegisterContext {
  if (!request.register) throw new ApiError(401, { error: 'not_logged_in' });
  return request.register;
}

export function requireStaff(request: FastifyRequest): RegisterContext & { currentStaff: NonNullable<RegisterContext['currentStaff']> } {
  const reg = requireRegister(request);
  if (!reg.currentStaff) throw new ApiError(403, { error: 'no_staff' });
  return reg as RegisterContext & { currentStaff: NonNullable<RegisterContext['currentStaff']> };
}

/** FR-04: only an owner may change prices, settings and staff. Checked on the server. */
export function requireOwner(request: FastifyRequest) {
  const reg = requireStaff(request);
  if (reg.currentStaff.role !== 'owner') throw new ApiError(403, { error: 'owner_only' });
  return reg;
}
