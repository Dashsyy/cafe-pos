import { randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Currency, KhqrProblem, KhqrProblemKind, KhqrRequest, NewKhqrSale, NewSale } from '@cafe-pos/shared';
import { audit } from '../audit.js';
import { requireOwner, requireStaff } from '../auth.js';
import { withShop, type Db, type Queryable } from '../db.js';
import { ApiError } from '../errors.js';
import type { KhqrProvider, ProviderPayment } from '../khqr/provider.js';
import { FakeKhqrProvider, FAKE_SIGNATURE_HEADER } from '../khqr/fake.js';
import { uuidString } from './register.js';
import { requireOpenShift } from './shifts.js';
import { checkSale, insertSale, loadSale, lockSale, newSaleSchema } from './sales.js';

/** A KHQR code can be paid for 15 minutes. */
export const KHQR_MINUTES = 15;

const REFERENCE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** A short code printed on the receipt and sent with the payment, so the payment finds its sale (KH-04). */
function newReference(): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += REFERENCE_LETTERS[randomInt(REFERENCE_LETTERS.length)];
  return s;
}

const { number: _n, payment: _p, offline: _o, createdAt: _c, ...khqrSaleProperties } = newSaleSchema.properties;
const khqrSaleSchema = {
  type: 'object',
  required: newSaleSchema.required.filter((k) => !['number', 'payment', 'offline', 'createdAt'].includes(k)),
  properties: khqrSaleProperties,
} as const;

const idParams = { type: 'object', required: ['id'], properties: { id: uuidString } } as const;
const reasonBody = {
  type: 'object',
  required: ['reason'],
  properties: { reason: { type: 'string', minLength: 1, maxLength: 200, pattern: '\\S' } },
} as const;

interface RequestRow {
  id: string;
  shop_id: string;
  register_id: string;
  staff_id: string;
  sale: NewSale;
  amount: number;
  currency: Currency;
  reference: string;
  provider_ref: string;
  qr: string;
  expires_at: Date;
}

async function loadRow(tx: Queryable, id: string): Promise<RequestRow | null> {
  const [row] = await tx.query<RequestRow>('select * from khqr_requests where id = $1', [id]);
  return row ?? null;
}

async function isCancelled(tx: Queryable, id: string): Promise<boolean> {
  const rows = await tx.query("select 1 from khqr_events where request_id = $1 and kind = 'cancelled'", [id]);
  return rows.length > 0;
}

/** The sale as it will be saved: paid in full by KHQR, so no change is given. */
function paidSale(row: RequestRow): NewSale {
  return {
    ...row.sale,
    payment: {
      method: 'cash',
      receivedUsd: row.currency === 'USD' ? row.amount : 0,
      receivedKhr: row.currency === 'KHR' ? row.amount : 0,
      changeMode: row.currency === 'USD' ? 'usd' : 'khr',
    },
  };
}

export interface KhqrOptions {
  db: Db;
  now: () => Date;
  provider: KhqrProvider | null;
}

export function khqrRoutes(app: FastifyInstance, { db, now, provider }: KhqrOptions) {
  function need(): KhqrProvider {
    if (!provider) throw new ApiError(409, { error: 'khqr_not_set_up' });
    return provider;
  }

  async function view(tx: Queryable, row: RequestRow): Promise<KhqrRequest> {
    const sale = await loadSale(tx, row.shop_id, row.id);
    const status = sale ? 'paid' : (await isCancelled(tx, row.id)) ? 'cancelled' : now() > row.expires_at ? 'expired' : 'pending';
    return {
      id: row.id,
      reference: row.reference,
      qr: row.qr,
      amount: row.amount,
      currency: row.currency,
      expiresAt: row.expires_at.toISOString(),
      status,
      sale,
      test: provider?.test ?? false,
    };
  }

  /**
   * Records what the provider says was paid for this QR (FR-17, KH-04).
   * Each payment counts once, by its transaction id, so a message received twice has no extra effect.
   */
  async function settle(tx: Queryable, row: RequestRow, payments: ProviderPayment[]) {
    await lockSale(tx, row.id);
    for (const p of payments) {
      if (p.providerRef !== row.provider_ref) continue;
      const seen = await tx.query('select 1 from khqr_events where transaction_id = $1', [p.transactionId]);
      if (seen.length > 0) continue;

      let kind: 'paid' | KhqrProblemKind;
      const [sale] = await tx.query<{ manual_reason: string | null; transaction_id: string | null }>(
        'select manual_reason, transaction_id from payments where sale_id = $1',
        [row.id],
      );
      if (p.amount !== row.amount || p.currency !== row.currency) kind = 'wrong_amount';
      // Marked paid by hand earlier, and now the provider confirms it: that is the same money.
      else if (sale) kind = sale.manual_reason && !sale.transaction_id && !(await confirmed(tx, row.id)) ? 'paid' : 'extra_payment';
      else if ((await isCancelled(tx, row.id)) || p.paidAt > row.expires_at) kind = 'late_payment';
      else {
        kind = 'paid';
        await insertSale(tx, {
          shopId: row.shop_id,
          registerId: row.register_id,
          at: now(),
          body: paidSale(row),
          lenient: true,
          assignNumber: true,
          khqr: { requestId: row.id, reference: row.reference, transactionId: p.transactionId, manualReason: null },
        });
      }
      await tx.query(
        'insert into khqr_events (shop_id, request_id, kind, transaction_id, amount) values ($1, $2, $3, $4, $5)',
        [row.shop_id, row.id, kind, p.transactionId, p.amount],
      );
    }
  }

  async function confirmed(tx: Queryable, id: string): Promise<boolean> {
    const rows = await tx.query("select 1 from khqr_events where request_id = $1 and kind = 'paid'", [id]);
    return rows.length > 0;
  }

  /** Asks the provider, then saves what it says. */
  async function check(shopId: string, id: string): Promise<KhqrRequest> {
    const p = need();
    const row = await withShop(db, shopId, (tx) => loadRow(tx, id));
    if (!row) throw new ApiError(404, { error: 'not_found' });
    const payments = await p.paymentsFor(row.provider_ref);
    return withShop(db, shopId, async (tx) => {
      await settle(tx, row, payments);
      return view(tx, row);
    });
  }

  app.get('/api/khqr/setup', async (request) => {
    requireStaff(request);
    return { available: provider !== null, test: provider?.test ?? false };
  });

  // FR-17, KH-03: a QR code for the exact amount of this order.
  app.post<{ Body: NewKhqrSale }>('/api/khqr', { schema: { body: khqrSaleSchema } }, async (request, reply) => {
    const p = need();
    const reg = requireStaff(request);
    if (!reg.registerId) throw new ApiError(409, { error: 'no_register' });
    const registerId = reg.registerId;
    const body = request.body;
    if (reg.currentStaff.id !== body.staffId) throw new ApiError(409, { error: 'staff_changed' });
    if (body.lines.length === 0) throw new ApiError(400, { error: 'empty_sale' });
    const at = now();

    const prepared = await withShop(db, reg.shopId, async (tx) => {
      const existing = await loadRow(tx, body.id);
      if (existing) return { existing: await view(tx, existing) };
      if (await loadSale(tx, reg.shopId, body.id)) throw new ApiError(409, { error: 'invalid_input' });
      await requireOpenShift(tx, registerId, body.shiftId);
      const cur = body.settings.currency;
      const sale: NewSale = {
        ...body,
        number: 0,
        offline: false,
        createdAt: at.toISOString(),
        // Checked as if the exact amount is paid: KHQR never gives change.
        payment: {
          method: 'cash',
          receivedUsd: cur === 'USD' ? body.expectedTotal : 0,
          receivedKhr: cur === 'KHR' ? body.expectedTotal : 0,
          changeMode: cur === 'USD' ? 'usd' : 'khr',
        },
      };
      const checked = await checkSale(tx, { shopId: reg.shopId, body: sale, lenient: false });
      const [shop] = await tx.query<{ name: string }>('select name from shops where id = $1', [reg.shopId]);
      return { sale: { ...sale, settings: checked.settings }, amount: checked.totals.total, currency: checked.settings.currency, shopName: shop!.name };
    });
    if ('existing' in prepared) return prepared.existing;
    // A free order has nothing to pay by KHQR.
    if (prepared.amount <= 0) throw new ApiError(400, { error: 'invalid_input' });

    const expiresAt = new Date(at.getTime() + KHQR_MINUTES * 60_000);
    const reference = newReference();
    const made = await p.createQr({
      reference,
      amount: prepared.amount,
      currency: prepared.currency,
      merchantName: prepared.shopName,
      createdAt: at,
      expiresAt,
    });
    const result = await withShop(db, reg.shopId, async (tx) => {
      await tx.query(
        `insert into khqr_requests (id, shop_id, register_id, staff_id, sale, amount, currency, reference, provider, provider_ref, qr, expires_at, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          body.id,
          reg.shopId,
          registerId,
          reg.currentStaff.id,
          JSON.stringify(prepared.sale),
          prepared.amount,
          prepared.currency,
          reference,
          p.name,
          made.providerRef,
          made.qr,
          expiresAt,
          at,
        ],
      );
      return view(tx, (await loadRow(tx, body.id))!);
    });
    return reply.code(201).send(result);
  });

  app.get<{ Params: { id: string } }>('/api/khqr/:id', { schema: { params: idParams } }, async (request) => {
    const reg = requireStaff(request);
    const result = await withShop(db, reg.shopId, async (tx) => {
      const row = await loadRow(tx, request.params.id);
      return row ? view(tx, row) : null;
    });
    if (!result) throw new ApiError(404, { error: 'not_found' });
    return result;
  });

  // FR-18: ask the provider again.
  app.post<{ Params: { id: string } }>('/api/khqr/:id/check', { schema: { params: idParams } }, async (request) => {
    const reg = requireStaff(request);
    return check(reg.shopId, request.params.id);
  });

  // FR-18: the customer will not pay this way. If money still arrives later, it is listed to give back.
  app.post<{ Params: { id: string } }>('/api/khqr/:id/cancel', { schema: { params: idParams } }, async (request) => {
    const reg = requireStaff(request);
    const current = await check(reg.shopId, request.params.id);
    if (current.status === 'paid') throw new ApiError(409, { error: 'already_paid' });
    if (current.status === 'cancelled') return current;
    return withShop(db, reg.shopId, async (tx) => {
      await lockSale(tx, request.params.id);
      const row = (await loadRow(tx, request.params.id))!;
      if (await loadSale(tx, reg.shopId, row.id)) throw new ApiError(409, { error: 'already_paid' });
      if (!(await isCancelled(tx, row.id))) {
        await tx.query('insert into khqr_events (shop_id, request_id, kind, staff_id, staff_name) values ($1, $2, $3, $4, $5)', [
          reg.shopId,
          row.id,
          'cancelled',
          reg.currentStaff.id,
          reg.currentStaff.name,
        ]);
      }
      return view(tx, row);
    });
  });

  // FR-18: the customer shows the bank's "paid" screen but no confirmation came. Logged, with a reason,
  // and the sale is marked "Needs review" for the owner.
  app.post<{ Params: { id: string }; Body: { reason: string } }>(
    '/api/khqr/:id/mark-paid',
    { schema: { params: idParams, body: reasonBody } },
    async (request) => {
      const reg = requireStaff(request);
      const reason = request.body.reason.trim();
      const current = await check(reg.shopId, request.params.id);
      if (current.status === 'paid') return current;
      if (current.status === 'cancelled') throw new ApiError(409, { error: 'khqr_closed' });
      return withShop(db, reg.shopId, async (tx) => {
        await lockSale(tx, request.params.id);
        const row = (await loadRow(tx, request.params.id))!;
        if (await isCancelled(tx, row.id)) throw new ApiError(409, { error: 'khqr_closed' });
        if (!(await loadSale(tx, reg.shopId, row.id))) {
          const { sale } = await insertSale(tx, {
            shopId: reg.shopId,
            registerId: row.register_id,
            at: now(),
            body: paidSale(row),
            lenient: true,
            assignNumber: true,
            khqr: { requestId: row.id, reference: row.reference, transactionId: null, manualReason: reason },
          });
          await audit(
            tx,
            reg.shopId,
            reg.currentStaff,
            'khqr_marked_paid',
            row.id,
            { receiptNo: sale.receiptNo, reference: row.reference, amount: row.amount, currency: row.currency },
            reason,
          );
        }
        return view(tx, row);
      });
    },
  );

  // KH-04: money that came in but belongs to no sale. The owner gives it back and marks it here.
  app.get('/api/khqr/problems', async (request) => {
    const reg = requireOwner(request);
    const rows = await withShop(db, reg.shopId, (tx) =>
      tx.query<{
        id: string;
        kind: KhqrProblemKind;
        reference: string;
        amount: number;
        currency: Currency;
        transaction_id: string;
        created_at: Date;
        refund_staff: string | null;
        refund_reason: string | null;
        refund_at: Date | null;
      }>(
        `select e.id, e.kind, r.reference, e.amount, r.currency, e.transaction_id, e.created_at,
                g.staff_name as refund_staff, g.reason as refund_reason, g.created_at as refund_at
         from khqr_events e
         join khqr_requests r on r.id = e.request_id
         left join khqr_events g on g.refund_of = e.id
         where e.kind in ('extra_payment', 'late_payment', 'wrong_amount')
         order by e.created_at desc
         limit 200`,
      ),
    );
    return rows.map(
      (r): KhqrProblem => ({
        id: r.id,
        kind: r.kind,
        reference: r.reference,
        amount: r.amount,
        currency: r.currency,
        transactionId: r.transaction_id,
        at: r.created_at.toISOString(),
        refunded: r.refund_at ? { staffName: r.refund_staff ?? '', reason: r.refund_reason ?? '', at: r.refund_at.toISOString() } : null,
      }),
    );
  });

  app.post<{ Params: { id: string }; Body: { reason: string } }>(
    '/api/khqr/problems/:id/refunded',
    { schema: { params: idParams, body: reasonBody } },
    async (request) => {
      const reg = requireOwner(request);
      const reason = request.body.reason.trim();
      await withShop(db, reg.shopId, async (tx) => {
        await lockSale(tx, request.params.id);
        const [problem] = await tx.query<{ request_id: string; amount: number; kind: string }>(
          "select request_id, amount, kind from khqr_events where id = $1 and kind in ('extra_payment', 'late_payment', 'wrong_amount')",
          [request.params.id],
        );
        if (!problem) throw new ApiError(404, { error: 'not_found' });
        const done = await tx.query('select 1 from khqr_events where refund_of = $1', [request.params.id]);
        if (done.length > 0) return;
        await tx.query(
          `insert into khqr_events (shop_id, request_id, kind, amount, refund_of, staff_id, staff_name, reason)
           values ($1, $2, 'refunded', $3, $4, $5, $6, $7)`,
          [reg.shopId, problem.request_id, problem.amount, request.params.id, reg.currentStaff.id, reg.currentStaff.name, reason],
        );
        await audit(tx, reg.shopId, reg.currentStaff, 'khqr_refunded', request.params.id, { kind: problem.kind, amount: problem.amount }, reason);
      });
      return { ok: true };
    },
  );

  // The provider's payment message. It only says "look at this QR": the server then asks the provider
  // itself what was paid, so a forged or repeated message cannot mark anything paid.
  app.register(async (scope) => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    scope.post<{ Body: string }>('/api/khqr/webhook', async (request, reply) => {
      const p = need();
      const message = p.readMessage(request.headers, typeof request.body === 'string' ? request.body : '');
      if (!message) return reply.code(401).send({ error: 'invalid_input' });
      // The QR is found before knowing its shop, so this one lookup does not use the shop's view of the data.
      const [found] = await db.query<{ id: string; shop_id: string }>('select id, shop_id from khqr_requests where provider_ref = $1', [
        message.providerRef,
      ]);
      if (found) await check(found.shop_id, found.id);
      return { ok: true };
    });
  });

  // Only with the fake provider: "pay" the code, the way a customer's bank app would.
  if (provider instanceof FakeKhqrProvider) {
    const fake = provider;
    app.post<{ Params: { id: string }; Body: { amount?: number } | undefined }>(
      '/api/khqr/:id/test-pay',
      {
        schema: {
          params: idParams,
          body: { type: ['object', 'null'], properties: { amount: { type: 'integer', minimum: 1, maximum: 100_000_000 } } },
        },
      },
      async (request) => {
        const reg = requireStaff(request);
        const row = await withShop(db, reg.shopId, (tx) => loadRow(tx, request.params.id));
        if (!row) throw new ApiError(404, { error: 'not_found' });
        const message = fake.simulatePayment(row.provider_ref, request.body?.amount, now());
        await app.inject({
          method: 'POST',
          url: '/api/khqr/webhook',
          headers: { 'content-type': 'application/json', [FAKE_SIGNATURE_HEADER]: message.signature },
          payload: message.body,
        });
        return { ok: true };
      },
    );
  }
}
