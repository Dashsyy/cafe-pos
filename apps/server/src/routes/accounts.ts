import type { FastifyInstance } from 'fastify';
import {
  cleanName,
  isValidEmail,
  isValidName,
  isValidPassword,
  isValidPin,
  normalizeEmail,
} from '@cafe-pos/shared';
import { clearRegisterCookie, requireOwner, startRegisterSession } from '../auth.js';
import type { Db, Queryable } from '../db.js';
import { ApiError } from '../errors.js';
import type { CodePurpose, MessageSender } from '../messages.js';
import { randomUUID } from 'node:crypto';
import { hashSecret, hashToken, newCode, verifySecret } from '../security.js';
import { loadRegisterState } from './register.js';

const CODE_LIFETIME_MS = 15 * 60 * 1000;
const CODE_MAX_TRIES = 5;
const RESEND_WAIT_MS = 60 * 1000;

interface Deps {
  db: Db;
  messages: MessageSender;
  now: () => Date;
}

const str = { type: 'string', maxLength: 300 } as const;
/** A random id the device keeps, so the same device stays the same register. */
const deviceIdSchema = { type: 'string', pattern: '^[A-Za-z0-9-]{8,64}$' } as const;

function invalid(): never {
  throw new ApiError(400, { error: 'invalid_input' });
}

/** Creates a code, stores only its hash, and sends it. */
async function issueCode(deps: Deps, q: Queryable, accountId: string, email: string, purpose: CodePurpose) {
  const code = newCode();
  await q.query(
    `insert into verification_codes (account_id, purpose, code_hash, expires_at, created_at)
     values ($1, $2, $3, $4, $5)`,
    [accountId, purpose, hashToken(code), new Date(deps.now().getTime() + CODE_LIFETIME_MS), deps.now()],
  );
  return () => deps.messages.sendCode(email, purpose, code);
}

/** Seconds until another code may be sent, or 0. */
async function resendWait(deps: Deps, accountId: string, purpose: CodePurpose): Promise<number> {
  const rows = await deps.db.query<{ created_at: Date }>(
    `select created_at from verification_codes where account_id = $1 and purpose = $2
     order by created_at desc limit 1`,
    [accountId, purpose],
  );
  const last = rows[0]?.created_at;
  if (!last) return 0;
  const waitMs = new Date(last).getTime() + RESEND_WAIT_MS - deps.now().getTime();
  return waitMs > 0 ? Math.ceil(waitMs / 1000) : 0;
}

/**
 * Checks a code. A wrong try is counted, and is saved even though an error follows.
 * Returns the code's id; the caller marks it used in its own transaction.
 */
async function checkCode(deps: Deps, accountId: string, purpose: CodePurpose, code: string): Promise<string> {
  const rows = await deps.db.query<{ id: string; code_hash: string; attempts: number; expires_at: Date }>(
    `select id, code_hash, attempts, expires_at from verification_codes
      where account_id = $1 and purpose = $2 and used_at is null
      order by created_at desc limit 1`,
    [accountId, purpose],
  );
  const row = rows[0];
  if (!row || new Date(row.expires_at) < deps.now() || row.attempts >= CODE_MAX_TRIES) {
    throw new ApiError(400, { error: 'code_expired' });
  }
  if (hashToken(code) !== row.code_hash) {
    await deps.db.query('update verification_codes set attempts = attempts + 1 where id = $1', [row.id]);
    throw new ApiError(400, { error: 'wrong_code' });
  }
  return row.id;
}

/** Marks a code used. Returns false if it was already used (two requests at once). */
async function useCode(q: Queryable, codeId: string, now: Date): Promise<boolean> {
  const rows = await q.query('update verification_codes set used_at = $2 where id = $1 and used_at is null returning id', [
    codeId,
    now,
  ]);
  return rows.length === 1;
}

async function findAccount(db: Db, email: string) {
  const rows = await db.query<{ id: string; password_hash: string; verified_at: Date | null }>(
    'select id, password_hash, verified_at from accounts where email = $1',
    [email],
  );
  return rows[0] ?? null;
}

async function findShopAndOwnerStaff(db: Db, accountId: string) {
  const rows = await db.query<{ shop_id: string; staff_id: string | null }>(
    `select sh.id as shop_id,
            (select st.id from staff st where st.shop_id = sh.id and st.role = 'owner' and st.active
              order by st.created_at limit 1) as staff_id
       from shops sh where sh.owner_account_id = $1`,
    [accountId],
  );
  return rows[0] ?? null;
}

export function accountRoutes(app: FastifyInstance, deps: Deps) {
  const { db } = deps;

  // FR-01: sign up with email and password, name the shop, and set the owner's own PIN.
  app.post<{ Body: { email: string; password: string; shopName: string; ownerName: string; pin: string } }>(
    '/api/signup',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password', 'shopName', 'ownerName', 'pin'],
          properties: { email: str, password: str, shopName: str, ownerName: str, pin: str },
        },
      },
    },
    async (request, reply) => {
      const { password, pin } = request.body;
      const email = normalizeEmail(request.body.email);
      const shopName = cleanName(request.body.shopName);
      const ownerName = cleanName(request.body.ownerName);
      if (!isValidEmail(email) || !isValidPassword(password) || !isValidName(shopName) || !isValidName(ownerName) || !isValidPin(pin)) {
        invalid();
      }

      const existing = await findAccount(db, email);
      if (existing?.verified_at) throw new ApiError(409, { error: 'email_taken' });

      const passwordHash = await hashSecret(password);
      const pinHash = await hashSecret(pin);
      const send = await db.transaction(async (tx) => {
        // An earlier sign-up that was never verified is replaced.
        if (existing) await tx.query('delete from accounts where id = $1', [existing.id]);
        const [account] = await tx.query<{ id: string }>(
          'insert into accounts (email, password_hash) values ($1, $2) returning id',
          [email, passwordHash],
        );
        const [shop] = await tx.query<{ id: string }>(
          'insert into shops (owner_account_id, name) values ($1, $2) returning id',
          [account!.id, shopName],
        );
        await tx.query(`insert into staff (shop_id, name, role, pin_hash) values ($1, $2, 'owner', $3)`, [
          shop!.id,
          ownerName,
          pinHash,
        ]);
        return issueCode(deps, tx, account!.id, email, 'verify_email');
      });
      await send();
      return reply.code(201).send({ ok: true });
    },
  );

  // FR-01: the owner types the emailed code. The device is then logged in as a register.
  app.post<{ Body: { email: string; code: string; deviceId?: string } }>(
    '/api/signup/verify',
    {
      schema: {
        body: { type: 'object', required: ['email', 'code'], properties: { email: str, code: str, deviceId: deviceIdSchema } },
      },
    },
    async (request, reply) => {
      const account = await findAccount(db, normalizeEmail(request.body.email));
      if (!account || account.verified_at) throw new ApiError(400, { error: 'code_expired' });
      const codeId = await checkCode(deps, account.id, 'verify_email', request.body.code.trim());
      const ok = await db.transaction(async (tx) => {
        if (!(await useCode(tx, codeId, deps.now()))) return false;
        await tx.query('update accounts set verified_at = $2 where id = $1', [account.id, deps.now()]);
        return true;
      });
      if (!ok) throw new ApiError(400, { error: 'code_expired' });
      const shop = await findShopAndOwnerStaff(db, account.id);
      const registerId = await startRegisterSession(
        db,
        reply,
        shop!.shop_id,
        shop!.staff_id,
        request.body.deviceId ?? randomUUID(),
      );
      return loadRegisterState(db, shop!.shop_id, shop!.staff_id, registerId);
    },
  );

  app.post<{ Body: { email: string } }>(
    '/api/signup/resend',
    { schema: { body: { type: 'object', required: ['email'], properties: { email: str } } } },
    async (request) => {
      const email = normalizeEmail(request.body.email);
      const account = await findAccount(db, email);
      if (account && !account.verified_at) {
        const wait = await resendWait(deps, account.id, 'verify_email');
        if (wait > 0) throw new ApiError(429, { error: 'too_soon', retryAfterSeconds: wait });
        const send = await issueCode(deps, db, account.id, email, 'verify_email');
        await send();
      }
      return { ok: true };
    },
  );

  // The owner logs a device in as a register. Staff then switch in with their PIN.
  app.post<{ Body: { email: string; password: string; deviceId?: string } }>(
    '/api/login',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: { email: str, password: str, deviceId: deviceIdSchema },
        },
      },
    },
    async (request, reply) => {
      const account = await findAccount(db, normalizeEmail(request.body.email));
      if (!account || !(await verifySecret(request.body.password, account.password_hash))) {
        throw new ApiError(401, { error: 'wrong_login' });
      }
      if (!account.verified_at) throw new ApiError(403, { error: 'not_verified' });
      const shop = await findShopAndOwnerStaff(db, account.id);
      const registerId = await startRegisterSession(db, reply, shop!.shop_id, null, request.body.deviceId ?? randomUUID());
      return loadRegisterState(db, shop!.shop_id, null, registerId);
    },
  );

  // Only an owner can log a register out (FR-04).
  app.post('/api/logout', async (request, reply) => {
    const reg = requireOwner(request);
    await db.query('update register_sessions set revoked_at = $2 where id = $1', [reg.sessionId, deps.now()]);
    clearRegisterCookie(reply);
    return { ok: true };
  });

  // Forgot password: always answers OK, so it does not reveal which emails have accounts.
  app.post<{ Body: { email: string } }>(
    '/api/password/forgot',
    { schema: { body: { type: 'object', required: ['email'], properties: { email: str } } } },
    async (request) => {
      const email = normalizeEmail(request.body.email);
      const account = await findAccount(db, email);
      if (account?.verified_at && (await resendWait(deps, account.id, 'reset_password')) === 0) {
        const send = await issueCode(deps, db, account.id, email, 'reset_password');
        await send();
      }
      return { ok: true };
    },
  );

  // Sets a new password with the emailed code. Every register of the shop is logged out.
  app.post<{ Body: { email: string; code: string; newPassword: string } }>(
    '/api/password/reset',
    {
      schema: {
        body: {
          type: 'object',
          required: ['email', 'code', 'newPassword'],
          properties: { email: str, code: str, newPassword: str },
        },
      },
    },
    async (request) => {
      if (!isValidPassword(request.body.newPassword)) invalid();
      const account = await findAccount(db, normalizeEmail(request.body.email));
      if (!account?.verified_at) throw new ApiError(400, { error: 'code_expired' });
      const codeId = await checkCode(deps, account.id, 'reset_password', request.body.code.trim());
      const passwordHash = await hashSecret(request.body.newPassword);
      const ok = await db.transaction(async (tx) => {
        if (!(await useCode(tx, codeId, deps.now()))) return false;
        await tx.query('update accounts set password_hash = $2 where id = $1', [account.id, passwordHash]);
        await tx.query(
          `update register_sessions set revoked_at = $2
            where revoked_at is null and shop_id = (select id from shops where owner_account_id = $1)`,
          [account.id, deps.now()],
        );
        return true;
      });
      if (!ok) throw new ApiError(400, { error: 'code_expired' });
      return { ok: true };
    },
  );
}
