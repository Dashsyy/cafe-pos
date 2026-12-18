import type { FastifyInstance } from 'fastify';
import { cleanName, isValidName, type ShopSettings } from '@cafe-pos/shared';
import { audit } from '../audit.js';
import { requireOwner } from '../auth.js';
import { withShop, type Db } from '../db.js';
import { ApiError } from '../errors.js';

interface Row {
  name: string;
  currency: 'USD' | 'KHR';
  khr_per_usd: number;
  vat: 'off' | 'included10';
  cashier_max_discount_percent: number;
  tin: string;
  receipt_english: boolean;
}

const COLUMNS = 'name, currency, khr_per_usd, vat, cashier_max_discount_percent, tin, receipt_english';

function toSettings(r: Row): ShopSettings {
  return {
    name: r.name,
    currency: r.currency,
    khrPerUsd: r.khr_per_usd,
    vat: r.vat,
    cashierMaxDiscountPercent: r.cashier_max_discount_percent,
    tin: r.tin,
    receiptEnglish: r.receipt_english,
  };
}

/**
 * Shop settings: name, main currency and riel rate (KH-01), VAT (KH-05)
 * and the cashier discount limit (FR-12). Owner only (FR-04). Every change is logged (NFR-13).
 */
export function settingsRoutes(app: FastifyInstance, { db }: { db: Db }) {
  app.patch<{ Body: Partial<ShopSettings> }>(
    '/api/settings',
    {
      schema: {
        body: {
          type: 'object',
          properties: {
            name: { type: 'string', maxLength: 300 },
            currency: { type: 'string', enum: ['USD', 'KHR'] },
            khrPerUsd: { type: 'integer', minimum: 1, maximum: 100000 },
            vat: { type: 'string', enum: ['off', 'included10'] },
            cashierMaxDiscountPercent: { type: 'integer', minimum: 0, maximum: 100 },
            tin: { type: 'string', maxLength: 40 },
            receiptEnglish: { type: 'boolean' },
          },
        },
      },
    },
    async (request) => {
      const reg = requireOwner(request);
      const body = request.body;
      const name = body.name === undefined ? undefined : cleanName(body.name);
      if (name !== undefined && !isValidName(name)) throw new ApiError(400, { error: 'invalid_input' });

      return withShop(db, reg.shopId, async (tx) => {
        const [beforeRow] = await tx.query<Row>(`select ${COLUMNS} from shops where id = $1 for update`, [reg.shopId]);
        const before = toSettings(beforeRow!);
        // Prices are stored in the main currency. Changing it would change what every price means,
        // so it is only allowed before the first product is added.
        if (body.currency && body.currency !== before.currency) {
          const [count] = await tx.query<{ n: number }>('select count(*)::int as n from products where shop_id = $1', [
            reg.shopId,
          ]);
          if (count!.n > 0) throw new ApiError(409, { error: 'currency_locked' });
        }
        const [afterRow] = await tx.query<Row>(
          `update shops set
              name = coalesce($2, name),
              currency = coalesce($3, currency),
              khr_per_usd = coalesce($4, khr_per_usd),
              vat = coalesce($5, vat),
              cashier_max_discount_percent = coalesce($6, cashier_max_discount_percent),
              tin = coalesce($7, tin),
              receipt_english = coalesce($8, receipt_english)
            where id = $1 returning ${COLUMNS}`,
          [
            reg.shopId,
            name ?? null,
            body.currency ?? null,
            body.khrPerUsd ?? null,
            body.vat ?? null,
            body.cashierMaxDiscountPercent ?? null,
            body.tin === undefined ? null : body.tin.trim(),
            body.receiptEnglish ?? null,
          ],
        );
        const after = toSettings(afterRow!);
        const changed: Record<string, { from: unknown; to: unknown }> = {};
        for (const k of Object.keys(after) as (keyof ShopSettings)[]) {
          if (after[k] !== before[k]) changed[k] = { from: before[k], to: after[k] };
        }
        if (Object.keys(changed).length > 0) {
          await audit(tx, reg.shopId, reg.currentStaff, 'settings_changed', reg.shopId, changed);
        }
        return after;
      });
    },
  );
}
