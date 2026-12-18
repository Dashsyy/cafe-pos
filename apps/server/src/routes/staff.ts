import type { FastifyInstance } from 'fastify';
import { cleanName, isValidName, isValidPin, ROLES, type Role, type StaffMember } from '@cafe-pos/shared';
import { requireOwner } from '../auth.js';
import { withShop, type Db } from '../db.js';
import { ApiError } from '../errors.js';
import { hashSecret } from '../security.js';
import { uuidString } from './register.js';

interface Deps {
  db: Db;
  now: () => Date;
}

const STAFF_COLUMNS = 'id, name, role, active';
const roleSchema = { type: 'string', enum: ROLES } as const;
const nameSchema = { type: 'string', maxLength: 300 } as const;
const pinSchema = { type: 'string', maxLength: 20 } as const;

function checkName(name: string): string {
  const n = cleanName(name);
  if (!isValidName(n)) throw new ApiError(400, { error: 'invalid_input' });
  return n;
}

function checkPin(pin: string): string {
  if (!isValidPin(pin)) throw new ApiError(400, { error: 'invalid_input' });
  return pin;
}

/** FR-02 and FR-04: the owner adds, changes and turns off staff. */
export function staffRoutes(app: FastifyInstance, { db, now }: Deps) {
  app.get('/api/staff', async (request) => {
    const reg = requireOwner(request);
    return withShop(db, reg.shopId, (tx) =>
      tx.query<StaffMember>(`select ${STAFF_COLUMNS} from staff where shop_id = $1 order by active desc, name`, [
        reg.shopId,
      ]),
    );
  });

  app.post<{ Body: { name: string; role: Role; pin: string } }>(
    '/api/staff',
    {
      schema: {
        body: {
          type: 'object',
          required: ['name', 'role', 'pin'],
          properties: { name: nameSchema, role: roleSchema, pin: pinSchema },
        },
      },
    },
    async (request, reply) => {
      const reg = requireOwner(request);
      const name = checkName(request.body.name);
      const pinHash = await hashSecret(checkPin(request.body.pin));
      const [member] = await withShop(db, reg.shopId, (tx) =>
        tx.query<StaffMember>(
          `insert into staff (shop_id, name, role, pin_hash) values ($1, $2, $3, $4) returning ${STAFF_COLUMNS}`,
          [reg.shopId, name, request.body.role, pinHash],
        ),
      );
      return reply.code(201).send(member);
    },
  );

  app.patch<{ Params: { id: string }; Body: { name?: string; role?: Role; pin?: string; active?: boolean } }>(
    '/api/staff/:id',
    {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: uuidString } },
        body: {
          type: 'object',
          properties: { name: nameSchema, role: roleSchema, pin: pinSchema, active: { type: 'boolean' } },
        },
      },
    },
    async (request) => {
      const reg = requireOwner(request);
      const { id } = request.params;
      const body = request.body;
      const name = body.name === undefined ? undefined : checkName(body.name);
      const pinHash = body.pin === undefined ? undefined : await hashSecret(checkPin(body.pin));

      const updated = await withShop(db, reg.shopId, async (tx) => {
        const [current] = await tx.query<{ role: Role; active: boolean }>(
          'select role, active from staff where id = $1 and shop_id = $2 for update',
          [id, reg.shopId],
        );
        if (!current) throw new ApiError(404, { error: 'not_found' });

        // A shop must always keep at least one active owner, or nobody could manage it.
        const stopsBeingOwner =
          current.active && current.role === 'owner' && (body.role === 'cashier' || body.active === false);
        if (stopsBeingOwner) {
          const [other] = await tx.query<{ n: number }>(
            `select count(*)::int as n from staff
              where shop_id = $1 and role = 'owner' and active and id <> $2`,
            [reg.shopId, id],
          );
          if (other!.n === 0) throw new ApiError(409, { error: 'last_owner' });
        }

        const [member] = await tx.query<StaffMember>(
          `update staff set
              name = coalesce($3, name),
              role = coalesce($4, role),
              active = coalesce($5, active),
              pin_hash = coalesce($6, pin_hash),
              -- A new PIN also clears any lock.
              failed_pin_attempts = case when $6::text is null then failed_pin_attempts else 0 end,
              locked_until = case when $6::text is null then locked_until else null end,
              updated_at = $7
            where id = $1 and shop_id = $2
            returning ${STAFF_COLUMNS}`,
          [id, reg.shopId, name ?? null, body.role ?? null, body.active ?? null, pinHash ?? null, now()],
        );
        return member!;
      });

      // Someone turned off is signed out of every register at once.
      if (!updated.active) {
        await db.query(
          'update register_sessions set current_staff_id = null where shop_id = $1 and current_staff_id = $2',
          [reg.shopId, id],
        );
      }
      return updated;
    },
  );
}
