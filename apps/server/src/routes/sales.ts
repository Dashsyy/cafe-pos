import type { FastifyInstance } from 'fastify';
import {
  CartError,
  MAX_PRICE,
  MAX_QUANTITY,
  MAX_REASON_LENGTH,
  buildLine,
  CATEGORIES,
  cartFromSale,
  cartTotals,
  discountsOverLimit,
  emptyCart,
  receiptNumber,
  priceSale,
  refundAmount,
  setSaleDiscount,
  updateLine,
  type Cart,
  type ChangeMode,
  type Role,
  type NewSale,
  type Product,
  type ReviewFlag,
  type SaleRecord,
  type SaleSettings,
  type SaleSummary,
} from '@cafe-pos/shared';
import { audit } from '../audit.js';
import { requireOwner, requireRegister, requireStaff } from '../auth.js';
import { withShop, type Db, type Queryable } from '../db.js';
import { ApiError } from '../errors.js';
import { loadProducts } from './products.js';
import { uuidString } from './register.js';
import { openShiftId, requireOpenShift } from './shifts.js';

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

const nameSchema = { type: 'string', maxLength: 200 } as const;

const lineSchema = {
  type: 'object',
  required: ['productId', 'nameKm', 'nameEn', 'category', 'basePrice', 'options', 'quantity', 'note', 'discount'],
  properties: {
    productId: uuidString,
    nameKm: nameSchema,
    nameEn: nameSchema,
    category: { type: 'string', enum: CATEGORIES },
    basePrice: money,
    options: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        required: ['groupId', 'optionId', 'nameKm', 'nameEn', 'priceDelta'],
        properties: {
          groupId: uuidString,
          optionId: uuidString,
          nameKm: nameSchema,
          nameEn: nameSchema,
          priceDelta: { type: 'integer', minimum: -MAX_PRICE, maximum: MAX_PRICE },
        },
      },
    },
    quantity: { type: 'integer', minimum: 1, maximum: MAX_QUANTITY },
    note: { type: 'string', maxLength: 200 },
    discount: discountSchema,
  },
} as const;

export const newSaleSchema = {
  type: 'object',
  required: ['id', 'number', 'staffId', 'createdAt', 'offline', 'settings', 'lines', 'saleDiscount', 'expectedTotal', 'payment'],
  properties: {
    id: uuidString,
    number: { type: 'integer', minimum: 1, maximum: 999999 },
    staffId: uuidString,
    shiftId: { anyOf: [uuidString, { type: 'null' }] },
    createdAt: { type: 'string', format: 'date-time' },
    offline: { type: 'boolean' },
    settings: {
      type: 'object',
      required: ['currency', 'khrPerUsd', 'vat'],
      properties: {
        currency: { type: 'string', enum: ['USD', 'KHR'] },
        khrPerUsd: { type: 'integer', minimum: 1, maximum: 100000 },
        vat: { type: 'string', enum: ['off', 'included10'] },
      },
    },
    lines: { type: 'array', maxItems: 200, items: lineSchema },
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

/** The sale worked out again from the server's own menu, or null if an item or choice is no longer there. */
function cartFromMenu(products: Product[], body: NewSale): Cart | null {
  let cart: Cart = emptyCart();
  try {
    for (const [i, l] of body.lines.entries()) {
      const product = products.find((p) => p.id === l.productId);
      if (!product) return null;
      const key = String(i);
      cart = { ...cart, lines: [...cart.lines, buildLine(product, l.options.map((o) => o.optionId), key, l.quantity)] };
      cart = updateLine(cart, key, { note: l.note, discount: l.discount });
    }
    return setSaleDiscount(cart, body.saleDiscount);
  } catch (e) {
    if (e instanceof CartError) return null;
    throw e;
  }
}

/** The sale exactly as the register had it. Discounts are still checked. */
function cartFromDevice(body: NewSale): Cart {
  try {
    let cart = cartFromSale(body.lines, null);
    for (const line of cart.lines) cart = updateLine(cart, line.key, { discount: line.discount });
    return setSaleDiscount(cart, body.saleDiscount);
  } catch (e) {
    if (e instanceof CartError) throw new ApiError(400, { error: 'invalid_input' });
    throw e;
  }
}

const reasonSchema = { type: 'string', minLength: 1, maxLength: MAX_REASON_LENGTH } as const;

function cleanReason(reason: string): string {
  const r = reason.trim();
  if (!r) throw new ApiError(400, { error: 'invalid_input' });
  return r;
}

/** Only one void or refund at a time for the same sale. */
export async function lockSale(tx: Queryable, saleId: string) {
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
  offline: boolean;
  review_flags: ReviewFlag[];
}

/** The product id if it still exists, otherwise null. */
async function productStillThere(tx: Queryable, productId: string): Promise<string | null> {
  const [row] = await tx.query<{ id: string }>('select id from products where id = $1', [productId]);
  return row?.id ?? null;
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
    method: 'cash' | 'khqr';
    reference: string | null;
    manual_reason: string | null;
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
  const [checked] = await tx.query<{ staff_name: string; created_at: Date }>(
    'select staff_name, created_at from sale_reviews where sale_id = $1',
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
    offline: sale.offline,
    review: {
      flags: sale.review_flags,
      checkedBy: checked ? { staffName: checked.staff_name, at: new Date(checked.created_at).toISOString() } : null,
    },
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
      method: payment!.method,
      receivedUsd: payment!.received_usd,
      receivedKhr: payment!.received_khr,
      changeMode: payment!.change_mode,
      changeUsd: payment!.change_usd,
      changeKhr: payment!.change_khr,
      reference: payment!.reference,
      manualReason: payment!.manual_reason,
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
export interface InsertSaleOptions {
  shopId: string;
  registerId: string;
  at: Date;
  body: NewSale;
  /**
   * Keep the sale as the customer paid it, and flag anything odd for the owner, instead of refusing it.
   * For offline sales (NFR-04) and for KHQR payments that already arrived (FR-17).
   */
  lenient: boolean;
  /** The server picks the next receipt number (KHQR: the number is only known once the payment arrives). */
  assignNumber?: boolean;
  khqr?: { requestId: string; reference: string; transactionId: string | null; manualReason: string | null };
}

/** Saves a completed sale with its lines and payment. Call inside withShop. */
/** Works a sale out again from the server's own menu and settings, and lists what needs the owner's look. */
export async function checkSale(
  tx: Queryable,
  { shopId, body, lenient, khqr }: Pick<InsertSaleOptions, 'shopId' | 'body' | 'lenient' | 'khqr'>,
) {
  const [shop] = await tx.query<{
    currency: 'USD' | 'KHR';
    khr_per_usd: number;
    vat: 'off' | 'included10';
    tin: string;
    cashier_max_discount_percent: number;
  }>('select currency, khr_per_usd, vat, tin, cashier_max_discount_percent from shops where id = $1', [shopId]);
  // Staff who were turned off since an offline sale still made it.
  const [staff] = await tx.query<{ id: string; name: string; role: Role }>(
    'select id, name, role from staff where id = $1 and shop_id = $2',
    [body.staffId, shopId],
  );
  if (!staff) throw new ApiError(400, { error: 'invalid_input' });

  const flags: ReviewFlag[] = [];
  // FR-18: marked paid by hand, without the provider's confirmation. The owner should look.
  if (khqr?.manualReason) flags.push('khqr_marked_paid');
  const shopSettings: SaleSettings = { currency: shop!.currency, khrPerUsd: shop!.khr_per_usd, vat: shop!.vat };
  // The server works the sale out again from its own menu prices.
  const menuCart = cartFromMenu(await loadProducts(tx, shopId), body);
  const menuMatches = menuCart !== null && cartTotals(menuCart, shop!.currency, shop!.vat).total === body.expectedTotal;

  let cart: Cart;
  let settings: SaleSettings;
  if (!lenient) {
    if (!menuCart || !menuMatches) throw new ApiError(409, { error: 'menu_changed' });
    cart = menuCart;
    settings = shopSettings;
  } else {
    // Keep the sale as the customer paid it, and flag it if the menu or settings had changed.
    if (body.settings.currency !== shop!.currency) throw new ApiError(400, { error: 'invalid_input' });
    cart = cartFromDevice(body);
    settings = body.settings;
    if (cartTotals(cart, settings.currency, settings.vat).total !== body.expectedTotal) {
      throw new ApiError(400, { error: 'invalid_input' });
    }
    if (!menuMatches || settings.vat !== shopSettings.vat || settings.khrPerUsd !== shopSettings.khrPerUsd) {
      flags.push('prices_changed');
    }
  }

  const priced = priceSale(cart, settings, body.payment);
  const { totals } = priced;
  if (discountsOverLimit(cart, totals, staff.role, shop!.cashier_max_discount_percent).length > 0) {
    if (!lenient) throw new ApiError(403, { error: 'discount_over_limit' });
    flags.push('discount_over_limit');
  }
  if (!priced.enough) {
    if (!lenient) throw new ApiError(400, { error: 'not_enough_cash' });
    flags.push('not_enough_cash');
  }

  return { shop: shop!, staff, flags, menuCart, cart, settings, priced, totals };
}

export async function insertSale(
  tx: Queryable,
  { shopId, registerId, at, body, lenient, assignNumber = false, khqr }: InsertSaleOptions,
): Promise<{ sale: SaleRecord; created: boolean }> {
  const { shop, staff, flags, menuCart, cart, settings, priced, totals } = await checkSale(tx, { shopId, body, lenient, khqr });
  const [register] = await tx.query<{ code: string; next_number: number }>(
    'select code, next_number from registers where id = $1',
    [registerId],
  );
  let number = body.number;
  const [taken] = assignNumber ? [true] : await tx.query('select 1 from sales where register_id = $1 and number = $2', [registerId, number]);
  if (taken) {
    const [max] = await tx.query<{ n: number }>('select coalesce(max(number), 0)::int + 1 as n from sales where register_id = $1', [
      registerId,
    ]);
    const free = Math.max(max!.n, register!.next_number);
    if (!lenient) throw new ApiError(409, { error: 'number_taken', nextNumber: free });
    number = free;
    // An offline receipt already printed with the old number; the sale is kept under the next free one.
    if (!assignNumber) flags.push('renumbered');
  }
  const receiptNo = receiptNumber(register!.code, number);
  await tx.query('update registers set next_number = greatest(next_number, $2) where id = $1', [registerId, number + 1]);

  // An offline sale keeps the time it was made, but never a time in the future.
  const deviceTime = new Date(body.createdAt);
  const createdAt = body.offline && deviceTime.getTime() < at.getTime() ? deviceTime : at;

  const sd = cart.saleDiscount;
  await tx.query(
    `insert into sales (id, shop_id, register_id, number, receipt_no, staff_id, staff_name, currency, khr_per_usd, vat, tin,
       subtotal, line_discounts, sale_discount, sale_discount_kind, sale_discount_value, sale_discount_reason, total, tax,
       created_at, received_at, offline, review_flags, khqr_request_id, shift_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)`,
    [
      body.id,
      shopId,
      registerId,
      number,
      receiptNo,
      staff.id,
      staff.name,
      settings.currency,
      settings.khrPerUsd,
      settings.vat,
      settings.vat === 'included10' ? shop.tin : '',
      totals.subtotal,
      totals.lineDiscounts,
      totals.saleDiscount,
      sd?.kind ?? null,
      sd?.value ?? null,
      sd?.reason.trim() ?? null,
      totals.total,
      totals.tax,
      createdAt,
      at,
      body.offline,
      flags,
      khqr?.requestId ?? null,
      body.shiftId ?? null,
    ],
  );

  for (const [i, line] of cart.lines.entries()) {
    const lt = totals.lines[i]!;
    await tx.query(
      `insert into sale_lines (shop_id, sale_id, position, product_id, name_km, name_en, category, options, quantity,
         unit_price, gross, discount, discount_kind, discount_value, discount_reason, net, final, note)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
      [
        shopId,
        body.id,
        i,
        // An offline sale may name a product that is gone by now; the line keeps its own name and price.
        menuCart?.lines[i]?.productId ?? (await productStillThere(tx, line.productId)),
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
        priced.finals[i]!,
        line.note.trim(),
      ],
    );
    // NFR-13: every discount records who, when and why.
    if (line.discount && lt.discount > 0) {
      await audit(
        tx,
        shopId,
        staff,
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
      shopId,
      staff,
      'discount_given',
      body.id,
      { receiptNo, item: 'whole sale', kind: sd.kind, value: sd.value, amount: totals.saleDiscount },
      sd.reason.trim(),
    );
  }
  if (flags.length > 0) {
    await audit(tx, shopId, staff, 'offline_sale_flagged', body.id, { receiptNo, flags, sentNumber: body.number });
  }

  await tx.query(
    `insert into payments (shop_id, sale_id, method, received_usd, received_khr, change_mode, change_usd, change_khr,
       khqr_request_id, reference, transaction_id, manual_reason)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      shopId,
      body.id,
      khqr ? 'khqr' : 'cash',
      body.payment.receivedUsd,
      body.payment.receivedKhr,
      body.payment.changeMode,
      priced.change.usd,
      priced.change.khr,
      khqr?.requestId ?? null,
      khqr?.reference ?? null,
      khqr?.transactionId ?? null,
      khqr?.manualReason ?? null,
    ],
  );
  return { sale: (await loadSale(tx, shopId, body.id))!, created: true };
}

export function saleRoutes(app: FastifyInstance, { db, now }: { db: Db; now: () => Date }) {
  app.post<{ Body: NewSale }>('/api/sales', { schema: { body: newSaleSchema } }, async (request, reply) => {
    const reg = requireRegister(request);
    if (!reg.registerId) throw new ApiError(409, { error: 'no_register' });
    const registerId = reg.registerId;
    const body = request.body;
    // A sale made online is made by whoever typed their PIN on this register.
    // An offline sale was checked by PIN on the register itself (NFR-04), and is sent later.
    if (!body.offline) {
      if (!reg.currentStaff) throw new ApiError(403, { error: 'no_staff' });
      if (reg.currentStaff.id !== body.staffId) throw new ApiError(409, { error: 'staff_changed' });
    }
    if (body.lines.length === 0) throw new ApiError(400, { error: 'empty_sale' });
    const at = now();

    const result = await withShop(db, reg.shopId, async (tx) => {
      // Sent twice (for example after a lost connection): the first one counts, nothing is added.
      const existing = await loadSale(tx, reg.shopId, body.id);
      if (existing) return { sale: existing, created: false };
      // FR-30: an online sale goes into the register's open shift. An offline one keeps the shift it was made in.
      if (!body.offline) await requireOpenShift(tx, registerId, body.shiftId);
      return insertSale(tx, { shopId: reg.shopId, registerId, at, body, lenient: body.offline });
    }).catch(async (e: unknown) => {
      if ((e as { code?: string }).code !== '23505') throw e;
      // Two copies arrived at the same moment and the other one was saved first: return that one.
      const saved = await withShop(db, reg.shopId, (tx) => loadSale(tx, reg.shopId, body.id));
      // The id belongs to a sale this shop cannot see. Say nothing about it.
      if (!saved) throw new ApiError(409, { error: 'invalid_input' });
      return { sale: saved, created: false };
    });
    return reply.code(result.created ? 201 : 200).send(result.sale);
  });

  // NFR-04: an owner marks a flagged offline sale as checked. The sale itself stays as it was.
  app.post<{ Params: { id: string } }>(
    '/api/sales/:id/review',
    { schema: { params: { type: 'object', required: ['id'], properties: { id: uuidString } } } },
    async (request) => {
      const reg = requireOwner(request);
      return withShop(db, reg.shopId, async (tx) => {
        await lockSale(tx, request.params.id);
        const sale = await loadSale(tx, reg.shopId, request.params.id);
        if (!sale) throw new ApiError(404, { error: 'not_found' });
        if (sale.review.flags.length === 0 || sale.review.checkedBy) return sale;
        await tx.query('insert into sale_reviews (sale_id, shop_id, staff_id, staff_name) values ($1, $2, $3, $4)', [
          sale.id,
          reg.shopId,
          reg.currentStaff.id,
          reg.currentStaff.name,
        ]);
        await audit(tx, reg.shopId, reg.currentStaff, 'sale_checked', sale.id, { receiptNo: sale.receiptNo, flags: sale.review.flags });
        return loadSale(tx, reg.shopId, sale.id);
      });
    },
  );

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
          offline: boolean;
          needs_review: boolean;
        }>(
          `select s.id, s.receipt_no, s.created_at, s.staff_name, s.total, s.currency, s.offline,
                  cardinality(s.review_flags) > 0 and not exists (select 1 from sale_reviews sr where sr.sale_id = s.id) as needs_review,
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
        offline: r.offline,
        needsReview: r.needs_review,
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
        await tx.query(
          'insert into sale_voids (shop_id, sale_id, staff_id, staff_name, reason, shift_id) values ($1, $2, $3, $4, $5, $6)',
          [reg.shopId, sale.id, reg.currentStaff.id, reg.currentStaff.name, reason, await openShiftId(tx, reg.registerId)],
        );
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
          `insert into refunds (shop_id, sale_id, staff_id, staff_name, reason, amount, shift_id) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
          [reg.shopId, sale.id, reg.currentStaff.id, reg.currentStaff.name, reason, amount, await openShiftId(tx, reg.registerId)],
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
