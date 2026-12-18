import type { FastifyInstance } from 'fastify';
import {
  CartError,
  MAX_PRICE,
  MAX_QUANTITY,
  MAX_REASON_LENGTH,
  allocateSaleDiscount,
  buildLine,
  cartTotals,
  changeChoices,
  discountsOverLimit,
  emptyCart,
  receiptNumber,
  refundAmount,
  setSaleDiscount,
  updateLine,
  type Cart,
  type ChangeMode,
  type NewSale,
  type SaleRecord,
  type SaleSummary,
} from '@cafe-pos/shared';
import { audit } from '../audit.js';
import { requireOwner, requireStaff } from '../auth.js';
import { withShop, type Db, type Queryable } from '../db.js';
import { ApiError } from '../errors.js';
import { loadProducts } from './products.js';
import { uuidString } from './register.js';

const discountSchema = {
  type: ['object', 'null'],
  required: ['kind', 'value', 'reason'],
  properties: {
    kind: { type: 'string', enum: ['amount', 'percent'] },
    value: { type: 'integer' },
    reason: { type: 'string', maxLength: MAX_REASON_LENGTH },
  },
} as const;

const money = { type: 'integer', minimum: 0, maximum: MAX_PRICE } as const;

const newSaleSchema = {
  type: 'object',
  required: ['id', 'number', 'lines', 'saleDiscount', 'expectedTotal', 'payment'],
  properties: {
    id: uuidString,
    number: { type: 'integer', minimum: 1, maximum: 999999 },
    lines: {
      type: 'array',
      maxItems: 200,
      items: {
        type: 'object',
        required: ['productId', 'optionIds', 'quantity', 'note', 'discount'],
        properties: {
          productId: uuidString,
          optionIds: { type: 'array', maxItems: 50, items: uuidString },
          quantity: { type: 'integer', minimum: 1, maximum: MAX_QUANTITY },
          note: { type: 'string', maxLength: 200 },
          discount: discountSchema,
        },
      },
    },
    saleDiscount: discountSchema,
    expectedTotal: money,
    payment: {
      type: 'object',
      required: ['method', 'receivedUsd', 'receivedKhr', 'changeMode'],
      properties: {
        method: { type: 'string', enum: ['cash'] },
        receivedUsd: money,
        receivedKhr: money,
        changeMode: { type: 'string', enum: ['usd', 'khr', 'mixed'] },
      },
    },
  },
} as const;

const reasonSchema = { type: 'string', minLength: 1, maxLength: MAX_REASON_LENGTH } as const;

function cleanReason(reason: string): string {
  const r = reason.trim();
  if (!r) throw new ApiError(400, { error: 'invalid_input' });
  return r;
}

/** Only one void or refund at a time for the same sale. */
async function lockSale(tx: Queryable, saleId: string) {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [saleId]);
}

interface SaleRow {
  id: string;
  receipt_no: string;
  created_at: Date;
  staff_name: string;
  currency: 'USD' | 'KHR';
  khr_per_usd: number;
  vat: 'off' | 'included10';
  tin: string;
  subtotal: number;
  line_discounts: number;
  sale_discount: number;
  sale_discount_reason: string | null;
  total: number;
  tax: number;
}

export async function loadSale(tx: Queryable, shopId: string, saleId: string): Promise<SaleRecord | null> {
  const [sale] = await tx.query<SaleRow>('select * from sales where id = $1 and shop_id = $2', [saleId, shopId]);
  if (!sale) return null;
  const [shop] = await tx.query<{ name: string; receipt_english: boolean }>('select name, receipt_english from shops where id = $1', [
    shopId,
  ]);
  const lines = await tx.query<{
    id: string;
    name_km: string;
    name_en: string;
    category: SaleRecord['lines'][number]['category'];
    options: SaleRecord['lines'][number]['options'];
    quantity: number;
    unit_price: number;
    gross: number;
    discount: number;
    discount_reason: string | null;
    net: number;
    final: number;
    note: string;
    refunded: number;
  }>(
    `select l.*, coalesce((select sum(rl.quantity) from refund_lines rl where rl.sale_line_id = l.id), 0)::int as refunded
       from sale_lines l where l.sale_id = $1 order by l.position`,
    [saleId],
  );
  const [payment] = await tx.query<{
    received_usd: number;
    received_khr: number;
    change_mode: ChangeMode;
    change_usd: number;
    change_khr: number;
  }>('select * from payments where sale_id = $1', [saleId]);
  const [voided] = await tx.query<{ reason: string; staff_name: string; created_at: Date }>(
    'select reason, staff_name, created_at from sale_voids where sale_id = $1',
    [saleId],
  );
  const refunds = await tx.query<{ id: string; reason: string; staff_name: string; created_at: Date; amount: number }>(
    'select id, reason, staff_name, created_at, amount from refunds where sale_id = $1 order by created_at',
    [saleId],
  );
  return {
    id: sale.id,
    receiptNo: sale.receipt_no,
    createdAt: new Date(sale.created_at).toISOString(),
    staffName: sale.staff_name,
    shopName: shop!.name,
    currency: sale.currency,
    khrPerUsd: sale.khr_per_usd,
    vat: sale.vat,
    tin: sale.tin,
    receiptEnglish: shop!.receipt_english,
    subtotal: sale.subtotal,
    lineDiscounts: sale.line_discounts,
    saleDiscount: sale.sale_discount,
    saleDiscountReason: sale.sale_discount_reason,
    total: sale.total,
    tax: sale.tax,
    lines: lines.map((l) => ({
      id: l.id,
      nameKm: l.name_km,
      nameEn: l.name_en,
      category: l.category,
      options: l.options,
      quantity: l.quantity,
      unitPrice: l.unit_price,
      gross: l.gross,
      discount: l.discount,
      discountReason: l.discount_reason,
      net: l.net,
      final: l.final,
      note: l.note,
      refundedQuantity: l.refunded,
    })),
    payment: {
      method: 'cash',
      receivedUsd: payment!.received_usd,
      receivedKhr: payment!.received_khr,
      changeMode: payment!.change_mode,
      changeUsd: payment!.change_usd,
      changeKhr: payment!.change_khr,
    },
    void: voided ? { reason: voided.reason, staffName: voided.staff_name, at: new Date(voided.created_at).toISOString() } : null,
    refunds: refunds.map((r) => ({
      id: r.id,
      reason: r.reason,
      staffName: r.staff_name,
      at: new Date(r.created_at).toISOString(),
      amount: r.amount,
    })),
    refundedAmount: refunds.reduce((s, r) => s + r.amount, 0),
  };
}

/** FR-15, FR-16, FR-20: completing cash sales, looking them up, voids and refunds. */
export function saleRoutes(app: FastifyInstance, { db }: { db: Db }) {
  app.post<{ Body: NewSale }>('/api/sales', { schema: { body: newSaleSchema } }, async (request, reply) => {
    const reg = requireStaff(request);
    if (!reg.registerId) throw new ApiError(409, { error: 'no_register' });
    const registerId = reg.registerId;
    const body = request.body;
    if (body.lines.length === 0) throw new ApiError(400, { error: 'empty_sale' });

    const result = await withShop(db, reg.shopId, async (tx) => {
      // Sent twice (for example after a lost connection): the first one counts, nothing is added.
      const existing = await loadSale(tx, reg.shopId, body.id);
      if (existing) return { sale: existing, created: false };

      const [shop] = await tx.query<{
        currency: 'USD' | 'KHR';
        khr_per_usd: number;
        vat: 'off' | 'included10';
        tin: string;
        cashier_max_discount_percent: number;
      }>('select currency, khr_per_usd, vat, tin, cashier_max_discount_percent from shops where id = $1', [reg.shopId]);

      // The server works the sale out again from its own menu prices.
      const products = await loadProducts(tx, reg.shopId);
      let cart: Cart = emptyCart();
      try {
        for (const [i, l] of body.lines.entries()) {
          const product = products.find((p) => p.id === l.productId);
          if (!product) throw new ApiError(409, { error: 'menu_changed' });
          const key = String(i);
          cart = { ...cart, lines: [...cart.lines, buildLine(product, l.optionIds, key, l.quantity)] };
          cart = updateLine(cart, key, { note: l.note, discount: l.discount });
        }
        cart = setSaleDiscount(cart, body.saleDiscount);
      } catch (e) {
        if (e instanceof CartError) throw new ApiError(400, { error: 'invalid_input' });
        throw e;
      }

      const totals = cartTotals(cart, shop!.currency, shop!.vat);
      if (totals.total !== body.expectedTotal) throw new ApiError(409, { error: 'menu_changed' });
      if (discountsOverLimit(cart, totals, reg.currentStaff.role, shop!.cashier_max_discount_percent).length > 0) {
        throw new ApiError(403, { error: 'discount_over_limit' });
      }

      const p = body.payment;
      const change = changeChoices(totals.total, shop!.currency, shop!.khr_per_usd, { usd: p.receivedUsd, khr: p.receivedKhr });
      if (!change.enough) throw new ApiError(400, { error: 'not_enough_cash' });
      const given = change[p.changeMode];

      const [register] = await tx.query<{ code: string; next_number: number }>(
        'select code, next_number from registers where id = $1',
        [registerId],
      );
      const [taken] = await tx.query('select 1 from sales where register_id = $1 and number = $2', [registerId, body.number]);
      if (taken) {
        const [max] = await tx.query<{ n: number }>('select coalesce(max(number), 0)::int + 1 as n from sales where register_id = $1', [
          registerId,
        ]);
        throw new ApiError(409, { error: 'number_taken', nextNumber: Math.max(max!.n, register!.next_number) });
      }
      const receiptNo = receiptNumber(register!.code, body.number);
      await tx.query('update registers set next_number = greatest(next_number, $2) where id = $1', [registerId, body.number + 1]);

      const sd = cart.saleDiscount;
      await tx.query(
        `insert into sales (id, shop_id, register_id, number, receipt_no, staff_id, staff_name, currency, khr_per_usd, vat, tin,
           subtotal, line_discounts, sale_discount, sale_discount_kind, sale_discount_value, sale_discount_reason, total, tax)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
        [
          body.id,
          reg.shopId,
          registerId,
          body.number,
          receiptNo,
          reg.currentStaff.id,
          reg.currentStaff.name,
          shop!.currency,
          shop!.khr_per_usd,
          shop!.vat,
          shop!.vat === 'included10' ? shop!.tin : '',
          totals.subtotal,
          totals.lineDiscounts,
          totals.saleDiscount,
          sd?.kind ?? null,
          sd?.value ?? null,
          sd?.reason.trim() ?? null,
          totals.total,
          totals.tax,
        ],
      );

      const shares = allocateSaleDiscount(
        totals.lines.map((l) => l.net),
        totals.saleDiscount,
      );
      for (const [i, line] of cart.lines.entries()) {
        const lt = totals.lines[i]!;
        await tx.query(
          `insert into sale_lines (shop_id, sale_id, position, product_id, name_km, name_en, category, options, quantity,
             unit_price, gross, discount, discount_kind, discount_value, discount_reason, net, final, note)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
          [
            reg.shopId,
            body.id,
            i,
            line.productId,
            line.nameKm,
            line.nameEn,
            line.category,
            JSON.stringify(line.options.map((o) => ({ nameKm: o.nameKm, nameEn: o.nameEn, priceDelta: o.priceDelta }))),
            line.quantity,
            lt.unitPrice,
            lt.gross,
            lt.discount,
            line.discount?.kind ?? null,
            line.discount?.value ?? null,
            line.discount?.reason.trim() ?? null,
            lt.net,
            lt.net - shares[i]!,
            line.note.trim(),
          ],
        );
        // NFR-13: every discount records who, when and why.
        if (line.discount && lt.discount > 0) {
          await audit(
            tx,
            reg.shopId,
            reg.currentStaff,
            'discount_given',
            body.id,
            { receiptNo, item: line.nameKm || line.nameEn, kind: line.discount.kind, value: line.discount.value, amount: lt.discount },
            line.discount.reason.trim(),
          );
        }
      }
      if (sd && totals.saleDiscount > 0) {
        await audit(
          tx,
          reg.shopId,
          reg.currentStaff,
          'discount_given',
          body.id,
          { receiptNo, item: 'whole sale', kind: sd.kind, value: sd.value, amount: totals.saleDiscount },
          sd.reason.trim(),
        );
      }

      await tx.query(
        `insert into payments (shop_id, sale_id, method, received_usd, received_khr, change_mode, change_usd, change_khr)
         values ($1, $2, 'cash', $3, $4, $5, $6, $7)`,
        [reg.shopId, body.id, p.receivedUsd, p.receivedKhr, p.changeMode, given.usd, given.khr],
      );
      return { sale: (await loadSale(tx, reg.shopId, body.id))!, created: true };
    });
    return reply.code(result.created ? 201 : 200).send(result.sale);
  });

  // Recent sales, newest first, for reprinting receipts and corrections.
  app.get<{ Querystring: { before?: string; limit?: number } }>(
    '/api/sales',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: { before: { type: 'string', format: 'date-time' }, limit: { type: 'integer', minimum: 1, maximum: 100 } },
        },
      },
    },
    async (request) => {
      const reg = requireStaff(request);
      const rows = await withShop(db, reg.shopId, (tx) =>
        tx.query<{
          id: string;
          receipt_no: string;
          created_at: Date;
          staff_name: string;
          total: number;
          currency: 'USD' | 'KHR';
          voided: boolean;
          refunded: number;
        }>(
          `select s.id, s.receipt_no, s.created_at, s.staff_name, s.total, s.currency,
                  exists (select 1 from sale_voids v where v.sale_id = s.id) as voided,
                  coalesce((select sum(r.amount) from refunds r where r.sale_id = s.id), 0)::int as refunded
             from sales s
            where s.shop_id = $1 and ($2::timestamptz is null or s.created_at < $2)
            order by s.created_at desc limit $3`,
          [reg.shopId, request.query.before ?? null, request.query.limit ?? 50],
        ),
      );
      return rows.map<SaleSummary>((r) => ({
        id: r.id,
        receiptNo: r.receipt_no,
        createdAt: new Date(r.created_at).toISOString(),
        staffName: r.staff_name,
        total: r.total,
        currency: r.currency,
        voided: r.voided,
        refundedAmount: r.refunded,
      }));
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/sales/:id',
    { schema: { params: { type: 'object', required: ['id'], properties: { id: uuidString } } } },
    async (request) => {
      const reg = requireStaff(request);
      const sale = await withShop(db, reg.shopId, (tx) => loadSale(tx, reg.shopId, request.params.id));
      if (!sale) throw new ApiError(404, { error: 'not_found' });
      return sale;
    },
  );

  // FR-15: cancel a whole sale. Owner only, with a reason.
  app.post<{ Params: { id: string }; Body: { reason: string } }>(
    '/api/sales/:id/void',
    {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: uuidString } },
        body: { type: 'object', required: ['reason'], properties: { reason: reasonSchema } },
      },
    },
    async (request) => {
      const reg = requireOwner(request);
      const reason = cleanReason(request.body.reason);
      return withShop(db, reg.shopId, async (tx) => {
        await lockSale(tx, request.params.id);
        const sale = await loadSale(tx, reg.shopId, request.params.id);
        if (!sale) throw new ApiError(404, { error: 'not_found' });
        if (sale.void) throw new ApiError(409, { error: 'already_voided' });
        if (sale.refunds.length > 0) throw new ApiError(409, { error: 'has_refunds' });
        await tx.query('insert into sale_voids (shop_id, sale_id, staff_id, staff_name, reason) values ($1, $2, $3, $4, $5)', [
          reg.shopId,
          sale.id,
          reg.currentStaff.id,
          reg.currentStaff.name,
          reason,
        ]);
        await audit(tx, reg.shopId, reg.currentStaff, 'sale_voided', sale.id, { receiptNo: sale.receiptNo, total: sale.total }, reason);
        return loadSale(tx, reg.shopId, sale.id);
      });
    },
  );

  // FR-15: give money back for some or all items. Owner only, with a reason.
  app.post<{ Params: { id: string }; Body: { reason: string; lines: { saleLineId: string; quantity: number }[] } }>(
    '/api/sales/:id/refunds',
    {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: uuidString } },
        body: {
          type: 'object',
          required: ['reason', 'lines'],
          properties: {
            reason: reasonSchema,
            lines: {
              type: 'array',
              minItems: 1,
              maxItems: 200,
              items: {
                type: 'object',
                required: ['saleLineId', 'quantity'],
                properties: { saleLineId: uuidString, quantity: { type: 'integer', minimum: 1, maximum: MAX_QUANTITY } },
              },
            },
          },
        },
      },
    },
    async (request) => {
      const reg = requireOwner(request);
      const reason = cleanReason(request.body.reason);
      return withShop(db, reg.shopId, async (tx) => {
        await lockSale(tx, request.params.id);
        const sale = await loadSale(tx, reg.shopId, request.params.id);
        if (!sale) throw new ApiError(404, { error: 'not_found' });
        if (sale.void) throw new ApiError(409, { error: 'already_voided' });

        const seen = new Set<string>();
        const parts = request.body.lines.map((r) => {
          const line = sale.lines.find((l) => l.id === r.saleLineId);
          if (!line || seen.has(r.saleLineId)) throw new ApiError(400, { error: 'invalid_input' });
          seen.add(r.saleLineId);
          if (r.quantity > line.quantity - line.refundedQuantity) throw new ApiError(409, { error: 'too_much_refund' });
          return { line, quantity: r.quantity, amount: refundAmount(line.final, line.quantity, line.refundedQuantity, r.quantity) };
        });
        const amount = parts.reduce((s, p) => s + p.amount, 0);

        const [refund] = await tx.query<{ id: string }>(
          `insert into refunds (shop_id, sale_id, staff_id, staff_name, reason, amount) values ($1, $2, $3, $4, $5, $6) returning id`,
          [reg.shopId, sale.id, reg.currentStaff.id, reg.currentStaff.name, reason, amount],
        );
        for (const p of parts) {
          await tx.query('insert into refund_lines (shop_id, refund_id, sale_line_id, quantity, amount) values ($1, $2, $3, $4, $5)', [
            reg.shopId,
            refund!.id,
            p.line.id,
            p.quantity,
            p.amount,
          ]);
        }
        await audit(
          tx,
          reg.shopId,
          reg.currentStaff,
          'sale_refunded',
          sale.id,
          { receiptNo: sale.receiptNo, amount, items: parts.map((p) => ({ item: p.line.nameKm || p.line.nameEn, quantity: p.quantity })) },
          reason,
        );
        return loadSale(tx, reg.shopId, sale.id);
      });
    },
  );
}
