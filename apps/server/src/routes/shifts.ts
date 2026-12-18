import type { FastifyInstance } from 'fastify';
import {
  addCash,
  cashDifference,
  drawerEffect,
  expectedCash,
  noCash,
  refundCash,
  sameCash,
  SHOP_TIME_OFFSET,
  type CashAmount,
  type CloseShift,
  type Currency,
  type DailySummary,
  type MethodTotals,
  type OpenShift,
  type ShiftReport,
} from '@cafe-pos/shared';
import { audit } from '../audit.js';
import { requireOwner, requireRegister, requireStaff, type RegisterContext } from '../auth.js';
import { withShop, type Db, type Queryable } from '../db.js';
import { ApiError } from '../errors.js';
import { uuidString } from './register.js';

const cash = { type: 'integer', minimum: 0, maximum: 1_000_000_000 } as const;
const cashSchema = { type: 'object', required: ['usd', 'khr'], properties: { usd: cash, khr: cash } } as const;
const idParams = { type: 'object', required: ['id'], properties: { id: uuidString } } as const;

const openSchema = {
  type: 'object',
  required: ['id', 'staffId', 'openedAt', 'start', 'offline'],
  properties: {
    id: uuidString,
    staffId: uuidString,
    openedAt: { type: 'string', format: 'date-time' },
    start: cashSchema,
    offline: { type: 'boolean' },
  },
} as const;

const closeSchema = {
  type: 'object',
  required: ['staffId', 'closedAt', 'count', 'note', 'offline'],
  properties: {
    staffId: uuidString,
    closedAt: { type: 'string', format: 'date-time' },
    count: cashSchema,
    note: { type: 'string', maxLength: 300 },
    offline: { type: 'boolean' },
  },
} as const;

/** The register's open shift: the newest one not closed yet. */
export async function openShiftId(tx: Queryable, registerId: string | null): Promise<string | null> {
  if (!registerId) return null;
  const [row] = await tx.query<{ id: string }>(
    `select s.id from shifts s where s.register_id = $1 and not exists (select 1 from shift_closes c where c.shift_id = s.id)
     order by s.opened_at desc limit 1`,
    [registerId],
  );
  return row?.id ?? null;
}

/** FR-30: selling needs an open shift on this register, so the cash has a drawer to go into. */
export async function requireOpenShift(tx: Queryable, registerId: string, shiftId: string | null | undefined) {
  const open = await openShiftId(tx, registerId);
  if (!open || open !== shiftId) throw new ApiError(409, { error: 'no_shift' });
}

interface ShiftRow {
  id: string;
  register_code: string;
  staff_name: string;
  start_usd: number;
  start_khr: number;
  opened_at: Date;
  close_staff: string | null;
  count_usd: number | null;
  count_khr: number | null;
  note: string | null;
  closed_at: Date | null;
}

/** Works out the shift's cash from the sales, voids and refunds saved so far. Never stored, so late offline sales still count. */
export async function shiftReport(tx: Queryable, id: string): Promise<ShiftReport | null> {
  const [s] = await tx.query<ShiftRow>(
    `select s.id, r.code as register_code, s.staff_name, s.start_usd, s.start_khr, s.opened_at,
            c.staff_name as close_staff, c.count_usd, c.count_khr, c.note, c.closed_at
     from shifts s join registers r on r.id = s.register_id
     left join shift_closes c on c.shift_id = s.id
     where s.id = $1`,
    [id],
  );
  if (!s) return null;

  const sales = await tx.query<{
    method: 'cash' | 'khqr';
    total: number;
    voided: boolean;
    received_usd: number;
    received_khr: number;
    change_usd: number;
    change_khr: number;
  }>(
    `select p.method, s.total, exists (select 1 from sale_voids v where v.sale_id = s.id) as voided,
            p.received_usd, p.received_khr, p.change_usd, p.change_khr
     from sales s join payments p on p.sale_id = s.id
     where s.shift_id = $1`,
    [id],
  );
  let cashSales: CashAmount = noCash;
  let salesCount = 0;
  let salesTotal = 0;
  let khqrTotal = 0;
  for (const sale of sales) {
    // A voided sale's cash came into this drawer; giving it back is counted where the void happened.
    if (sale.method === 'cash') cashSales = addCash(cashSales, drawerEffect(paymentOf(sale)));
    if (sale.voided) continue;
    salesCount++;
    salesTotal += sale.total;
    if (sale.method === 'khqr') khqrTotal += sale.total;
  }

  // Cash paid back from this drawer. KHQR money goes back through the bank, not the drawer.
  let cashOut: CashAmount = noCash;
  const voids = await tx.query<{ received_usd: number; received_khr: number; change_usd: number; change_khr: number }>(
    `select p.received_usd, p.received_khr, p.change_usd, p.change_khr
     from sale_voids v join payments p on p.sale_id = v.sale_id
     where v.shift_id = $1 and p.method = 'cash'`,
    [id],
  );
  for (const v of voids) cashOut = addCash(cashOut, drawerEffect(paymentOf(v)));
  const refunds = await tx.query<{ amount: number; currency: Currency }>(
    `select r.amount, s.currency from refunds r join sales s on s.id = r.sale_id join payments p on p.sale_id = r.sale_id
     where r.shift_id = $1 and p.method = 'cash'`,
    [id],
  );
  for (const r of refunds) cashOut = addCash(cashOut, refundCash(r.amount, r.currency));

  const start = { usd: s.start_usd, khr: s.start_khr };
  const expected = expectedCash(start, cashSales, cashOut);
  let closed: ShiftReport['closed'] = null;
  if (s.closed_at) {
    const count = { usd: s.count_usd!, khr: s.count_khr! };
    closed = { by: s.close_staff ?? '', at: s.closed_at.toISOString(), count, note: s.note ?? '', difference: cashDifference(count, expected) };
  }
  return {
    id: s.id,
    registerCode: s.register_code,
    openedBy: s.staff_name,
    openedAt: s.opened_at.toISOString(),
    start,
    cashSales,
    cashOut,
    expected,
    salesCount,
    salesTotal,
    khqrTotal,
    closed,
  };
}

function paymentOf(p: { received_usd: number; received_khr: number; change_usd: number; change_khr: number }) {
  return { receivedUsd: p.received_usd, receivedKhr: p.received_khr, changeUsd: p.change_usd, changeKhr: p.change_khr };
}

/** The person: the one signed in when online; when sent later, whoever typed their PIN on the register then. */
async function staffFor(tx: Queryable, reg: RegisterContext, staffId: string, offline: boolean) {
  if (!offline) {
    if (!reg.currentStaff) throw new ApiError(403, { error: 'no_staff' });
    if (reg.currentStaff.id !== staffId) throw new ApiError(409, { error: 'staff_changed' });
  }
  const [staff] = await tx.query<{ id: string; name: string }>('select id, name from staff where id = $1', [staffId]);
  if (!staff) throw new ApiError(400, { error: 'invalid_input' });
  return staff;
}

/** A time from the register, but never in the future. */
function deviceTime(sent: string, offline: boolean, at: Date): Date {
  const t = new Date(sent);
  return offline && t.getTime() < at.getTime() ? t : at;
}

/** The expected cash stays hidden from a cashier until the shift is closed (blind count). Owners see it. */
function forViewer(report: ShiftReport, role: string) {
  if (report.closed || role === 'owner') return report;
  return { ...report, expected: null, cashSales: null, cashOut: null };
}

const emptyMethod = (): MethodTotals => ({ count: 0, total: 0, refunds: 0, net: 0 });

export function shiftRoutes(app: FastifyInstance, { db, now }: { db: Db; now: () => Date }) {
  function registerOf(request: Parameters<typeof requireRegister>[0]) {
    const reg = requireRegister(request);
    if (!reg.registerId) throw new ApiError(409, { error: 'no_register' });
    return { ...reg, registerId: reg.registerId };
  }

  app.get('/api/shifts/current', async (request) => {
    const reg = registerOf(request);
    const role = requireStaff(request).currentStaff.role;
    return withShop(db, reg.shopId, async (tx) => {
      const id = await openShiftId(tx, reg.registerId);
      const report = id ? await shiftReport(tx, id) : null;
      return { shift: report && forViewer(report, role) };
    });
  });

  // FR-30: open a shift with the starting cash. Sending the same one twice saves it once.
  app.post<{ Body: OpenShift }>('/api/shifts', { schema: { body: openSchema } }, async (request, reply) => {
    const reg = registerOf(request);
    const body = request.body;
    const at = now();
    const result = await withShop(db, reg.shopId, async (tx) => {
      const [existing] = await tx.query('select 1 from shifts where id = $1', [body.id]);
      if (existing) return { report: (await shiftReport(tx, body.id))!, created: false };
      const staff = await staffFor(tx, reg, body.staffId, body.offline);
      if (!body.offline && (await openShiftId(tx, reg.registerId))) throw new ApiError(409, { error: 'shift_open' });
      await tx.query(
        `insert into shifts (id, shop_id, register_id, staff_id, staff_name, start_usd, start_khr, opened_at, received_at, offline)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [body.id, reg.shopId, reg.registerId, staff.id, staff.name, body.start.usd, body.start.khr, deviceTime(body.openedAt, body.offline, at), at, body.offline],
      );
      await audit(tx, reg.shopId, staff, 'shift_opened', body.id, { start: body.start, offline: body.offline });
      return { report: (await shiftReport(tx, body.id))!, created: true };
    }).catch((e: unknown) => {
      // The id is another shop's. Say nothing about it.
      if ((e as { code?: string }).code === '23505') throw new ApiError(409, { error: 'invalid_input' });
      throw e;
    });
    return reply.code(result.created ? 201 : 200).send(forViewer(result.report, reg.currentStaff?.role ?? 'cashier'));
  });

  // The blind count: says only whether the count matches, never the expected amount, until the shift is closed.
  app.post<{ Params: { id: string }; Body: { count: CashAmount } }>(
    '/api/shifts/:id/check',
    { schema: { params: idParams, body: { type: 'object', required: ['count'], properties: { count: cashSchema } } } },
    async (request) => {
      const reg = requireStaff(request);
      const report = await withShop(db, reg.shopId, (tx) => shiftReport(tx, request.params.id));
      if (!report) throw new ApiError(404, { error: 'not_found' });
      return { matches: sameCash(request.body.count, report.expected) };
    },
  );

  // FR-30: close with the counted cash. The difference is shown, and a note is needed when it is not zero.
  app.post<{ Params: { id: string }; Body: CloseShift }>(
    '/api/shifts/:id/close',
    { schema: { params: idParams, body: closeSchema } },
    async (request) => {
      const reg = registerOf(request);
      const body = request.body;
      const at = now();
      return withShop(db, reg.shopId, async (tx) => {
        await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [request.params.id]);
        const report = await shiftReport(tx, request.params.id);
        if (!report) throw new ApiError(404, { error: 'not_found' });
        if (report.closed) return report;
        const staff = await staffFor(tx, reg, body.staffId, body.offline);
        const note = body.note.trim();
        // Offline, the register checked against its own figures; the count is kept as it was made.
        if (!body.offline && !note && !sameCash(body.count, report.expected)) throw new ApiError(400, { error: 'note_needed' });
        await tx.query(
          `insert into shift_closes (shift_id, shop_id, staff_id, staff_name, count_usd, count_khr, note, closed_at, received_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [request.params.id, reg.shopId, staff.id, staff.name, body.count.usd, body.count.khr, note, deviceTime(body.closedAt, body.offline, at), at],
        );
        const closed = (await shiftReport(tx, request.params.id))!;
        await audit(
          tx,
          reg.shopId,
          staff,
          'shift_closed',
          request.params.id,
          { count: body.count, expected: closed.expected, difference: closed.closed!.difference, offline: body.offline },
          note || undefined,
        );
        return closed;
      });
    },
  );

  app.get<{ Params: { id: string } }>('/api/shifts/:id', { schema: { params: idParams } }, async (request) => {
    const reg = requireStaff(request);
    const report = await withShop(db, reg.shopId, (tx) => shiftReport(tx, request.params.id));
    if (!report) throw new ApiError(404, { error: 'not_found' });
    return forViewer(report, reg.currentStaff.role);
  });

  // FR-31: one day's summary, midnight to midnight Cambodia time. Owners only.
  app.get<{ Querystring: { date: string } }>(
    '/api/reports/daily',
    {
      schema: {
        querystring: { type: 'object', required: ['date'], properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } } },
      },
    },
    async (request) => {
      const reg = requireOwner(request);
      const date = request.query.date;
      const from = new Date(`${date}T00:00:00${SHOP_TIME_OFFSET}`);
      if (Number.isNaN(from.getTime())) throw new ApiError(400, { error: 'invalid_input' });
      const to = new Date(from.getTime() + 24 * 3600_000);

      return withShop(db, reg.shopId, async (tx): Promise<DailySummary> => {
        const [shop] = await tx.query<{ currency: Currency; khr_per_usd: number }>('select currency, khr_per_usd from shops where id = $1', [
          reg.shopId,
        ]);
        const sales = await tx.query<{
          method: 'cash' | 'khqr';
          manual_reason: string | null;
          subtotal: number;
          discounts: number;
          tax: number;
          total: number;
          voided: boolean;
        }>(
          `select p.method, p.manual_reason, s.subtotal, s.line_discounts + s.sale_discount as discounts, s.tax, s.total,
                  exists (select 1 from sale_voids v where v.sale_id = s.id) as voided
           from sales s join payments p on p.sale_id = s.id
           where s.created_at >= $1 and s.created_at < $2`,
          [from, to],
        );
        const refunds = await tx.query<{ amount: number; method: 'cash' | 'khqr' }>(
          `select r.amount, p.method from refunds r join payments p on p.sale_id = r.sale_id
           where r.created_at >= $1 and r.created_at < $2`,
          [from, to],
        );
        const shiftIds = await tx.query<{ id: string }>('select id from shifts where opened_at >= $1 and opened_at < $2 order by opened_at', [
          from,
          to,
        ]);

        const summary: DailySummary = {
          date,
          currency: shop!.currency,
          khrPerUsd: shop!.khr_per_usd,
          salesCount: 0,
          subtotal: 0,
          discounts: 0,
          tax: 0,
          total: 0,
          refundsCount: refunds.length,
          refunds: 0,
          net: 0,
          voidedCount: 0,
          voidedTotal: 0,
          byMethod: { cash: emptyMethod(), khqr: emptyMethod() },
          khqrMarkedByHand: 0,
          shifts: [],
        };
        for (const s of sales) {
          if (s.voided) {
            summary.voidedCount++;
            summary.voidedTotal += s.total;
            continue;
          }
          summary.salesCount++;
          summary.subtotal += s.subtotal;
          summary.discounts += s.discounts;
          summary.tax += s.tax;
          summary.total += s.total;
          summary.byMethod[s.method].count++;
          summary.byMethod[s.method].total += s.total;
          if (s.manual_reason) summary.khqrMarkedByHand++;
        }
        for (const r of refunds) {
          summary.refunds += r.amount;
          summary.byMethod[r.method].refunds += r.amount;
        }
        summary.net = summary.total - summary.refunds;
        for (const m of Object.values(summary.byMethod)) m.net = m.total - m.refunds;
        for (const { id } of shiftIds) summary.shifts.push((await shiftReport(tx, id))!);
        return summary;
      });
    },
  );
}
