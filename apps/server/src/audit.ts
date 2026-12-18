import type { Queryable } from './db.js';

export interface Actor {
  id: string;
  name: string;
}

/**
 * NFR-13: records who did what, and when. Use it inside withShop, in the same
 * transaction as the change, so the change and its record are saved together.
 * The limited database role can add and read these rows, never change or delete them.
 */
export async function audit(
  tx: Queryable,
  shopId: string,
  actor: Actor,
  action: string,
  entityId: string | null,
  details: Record<string, unknown>,
  reason?: string,
): Promise<void> {
  await tx.query(
    `insert into audit_log (shop_id, staff_id, staff_name, action, entity_id, details, reason)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [shopId, actor.id, actor.name, action, entityId, JSON.stringify(details), reason ?? null],
  );
}
