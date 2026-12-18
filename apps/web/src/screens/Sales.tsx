import { useEffect, useState } from 'react';
import { drawerEffect, formatMoney, money, refundCash, type ApiErrorCode, type KhqrProblem, type ReviewFlag, type Role, type SaleRecord, type SaleSummary } from '@cafe-pos/shared';
import { api, ApiError } from '../api.js';
import { useConnection } from '../connection.js';
import { WaitingIcon } from '../icons.js';
import { Bilingual, ErrorMessage, T, text } from '../i18n.js';
import { retrySale, sendWaitingSales, waitingSales, type WaitingSale } from '../offline.js';
import { takeFromDrawer } from '../shift.js';
import { useAction } from './forms.js';
import { ReceiptDialog, receiptDate } from './Receipt.js';

/** On a receipt that is saved on this register and not sent yet. */
export function SavedOnRegister() {
  return (
    <p className="message message-waiting" role="status">
      <span className="icon" aria-hidden="true">
        <WaitingIcon />
      </span>
      <T k="savedOnRegister" />
    </p>
  );
}

/** Recent sales: reprint receipts (FR-20). Owners can void or refund (FR-15), and check flagged offline sales (NFR-04). */
export function SalesScreen({ role, shopId }: { role: Role; shopId: string }) {
  const [sales, setSales] = useState<SaleSummary[] | null>(null);
  const [open, setOpen] = useState<SaleRecord | null>(null);
  const [openWaiting, setOpenWaiting] = useState<WaitingSale | null>(null);
  const { error, run } = useAction();
  // Reload when the internet comes back or a waiting sale is sent.
  const { online, waiting, problems } = useConnection();
  const waitingList = waitingSales(shopId);

  async function reload() {
    setSales(await api<SaleSummary[]>('GET', '/api/sales'));
  }
  useEffect(() => {
    void run(reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, waiting, problems]);

  return (
    <section className="editor">
      <h1>
        <T k="sales" />
      </h1>
      {/* Offline is already shown at the top; waiting sales below can still be reprinted. */}
      <ErrorMessage error={error instanceof ApiError && error.status === 0 ? null : error} />
      {waitingList.length > 0 && (
        <ul className="staff-list" aria-label="Waiting to send">
          {[...waitingList].reverse().map((w) => (
            <li key={w.sale.id}>
              <button className="btn sale-row" data-testid="waiting-row" onClick={() => setOpenWaiting(w)}>
                <span className="sale-no">{w.record.receiptNo}</span>
                <span>{receiptDate(w.record.createdAt)}</span>
                <span>{w.record.staffName}</span>
                <span className="sale-total">{formatMoney(money(w.record.currency, w.record.total))}</span>
                <span className="sale-status">
                  {w.problem ? (
                    <>
                      <span aria-hidden="true">!</span> <T k="couldNotSend" inline />
                    </>
                  ) : (
                    <>
                      <WaitingIcon /> <T k="waitingToSend" inline />
                    </>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {role === 'owner' && online && <KhqrProblems />}
      {sales?.length === 0 && waitingList.length === 0 && (
        <p>
          <T k="noSales" />
        </p>
      )}
      <ul className="staff-list">
        {sales?.map((s) => (
          <li key={s.id}>
            <button
              className="btn sale-row"
              data-testid="sale-row"
              onClick={() => void run(async () => setOpen(await api<SaleRecord>('GET', `/api/sales/${s.id}`)))}
            >
              <span className="sale-no">{s.receiptNo}</span>
              <span>{receiptDate(s.createdAt)}</span>
              <span>{s.staffName}</span>
              <span className="sale-total">{formatMoney(money(s.currency, s.total))}</span>
              <span className="sale-status">
                {s.voided ? (
                  <>
                    <span aria-hidden="true">✕</span> <T k="voided" inline />
                  </>
                ) : s.refundedAmount > 0 ? (
                  <>
                    <span aria-hidden="true">↩</span> <T k="refunded" inline /> {formatMoney(money(s.currency, s.refundedAmount))}
                  </>
                ) : null}
                {s.needsReview && (
                  <span className="needs-review">
                    <span aria-hidden="true">!</span> <T k="needsReview" inline />
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {openWaiting && (
        <ReceiptDialog sale={openWaiting.record} onClose={() => setOpenWaiting(null)}>
          <SavedOnRegister />
          {openWaiting.problem && (
            <>
              <ErrorMessage error={new ApiError(400, { error: openWaiting.problem as ApiErrorCode })} />
              <button
                className="btn btn-quiet-light"
                onClick={() => {
                  retrySale(shopId, openWaiting.sale.id);
                  setOpenWaiting(null);
                  void sendWaitingSales(shopId);
                }}
              >
                <T k="tryAgain" />
              </button>
            </>
          )}
        </ReceiptDialog>
      )}

      {open && (
        <ReceiptDialog sale={open} onClose={() => setOpen(null)}>
          {open.review.flags.length > 0 && (
            <Review
              sale={open}
              role={role}
              onChecked={async (updated) => {
                setOpen(updated);
                await reload();
              }}
            />
          )}
          {role === 'owner' && (
            <Corrections
              sale={open}
              onDone={async (updated) => {
                drawerAfterCorrection(shopId, open, updated);
                setOpen(updated);
                await reload();
              }}
            />
          )}
        </ReceiptDialog>
      )}
    </section>
  );
}

/** NFR-04: why an offline sale was flagged. An owner marks it as checked; the sale itself never changes. */
function Review({ sale, role, onChecked }: { sale: SaleRecord; role: Role; onChecked: (s: SaleRecord) => Promise<void> }) {
  const { busy, error, run } = useAction();
  const checked = sale.review.checkedBy;
  return (
    <div className="review" data-testid="review">
      <h2>
        <span aria-hidden="true">{checked ? '✓' : '!'}</span> <T k={checked && sale.offline ? 'sentLater' : 'needsReview'} inline />
      </h2>
      <ul>
        {sale.review.flags.map((f: ReviewFlag) => (
          <li key={f}>
            <Bilingual km={text[`flag_${f}`].km} en={text[`flag_${f}`].en} />
          </li>
        ))}
        {sale.payment.manualReason && (
          <li>
            <T k="markedPaidByHand" inline />: {sale.payment.manualReason}
          </li>
        )}
      </ul>
      {checked ? (
        <p>
          <T k="checkedBy" inline /> {checked.staffName}, {receiptDate(checked.at)}
        </p>
      ) : (
        role === 'owner' && (
          <button
            className="btn btn-quiet-light"
            disabled={busy}
            onClick={() => run(async () => onChecked(await api<SaleRecord>('POST', `/api/sales/${sale.id}/review`)))}
          >
            <T k="markChecked" />
          </button>
        )
      )}
      <ErrorMessage error={error} />
    </div>
  );
}

/** FR-15: void the whole sale, or refund some items. Each needs a reason. */
function Corrections({ sale, onDone }: { sale: SaleRecord; onDone: (s: SaleRecord) => Promise<void> }) {
  const [mode, setMode] = useState<'void' | 'refund' | null>(null);
  const [reason, setReason] = useState('');
  const [qty, setQty] = useState<Record<string, number>>({});
  const { busy, error, run } = useAction();
  const fmt = (n: number) => formatMoney(money(sale.currency, n));

  if (sale.void) return null;
  const left = sale.lines.filter((l) => l.quantity > l.refundedQuantity);

  if (!mode) {
    return (
      <div className="form-actions">
        {sale.refunds.length === 0 && (
          <button className="btn btn-quiet-light" onClick={() => setMode('void')}>
            <T k="voidSale" />
          </button>
        )}
        {left.length > 0 && (
          <button className="btn btn-quiet-light" onClick={() => setMode('refund')}>
            <T k="refund" />
          </button>
        )}
      </div>
    );
  }

  const chosen = Object.entries(qty).filter(([, q]) => q > 0);
  return (
    <form
      className="corrections"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const updated =
            mode === 'void'
              ? await api<SaleRecord>('POST', `/api/sales/${sale.id}/void`, { reason })
              : await api<SaleRecord>('POST', `/api/sales/${sale.id}/refunds`, {
                  reason,
                  lines: chosen.map(([saleLineId, quantity]) => ({ saleLineId, quantity })),
                });
          setMode(null);
          setReason('');
          setQty({});
          await onDone(updated);
        });
      }}
    >
      <h2>
        <T k={mode === 'void' ? 'voidSale' : 'refund'} />
      </h2>
      {mode === 'refund' && (
        <div className="refund-lines">
          <T k="refundWhich" />
          {left.map((l) => {
            const max = l.quantity - l.refundedQuantity;
            const q = qty[l.id] ?? 0;
            return (
              <div key={l.id} className="refund-line">
                <span>
                  {l.nameKm || l.nameEn} ({fmt(l.final)})
                </span>
                <div className="stepper" role="group" aria-label={`Refund ${l.nameEn || l.nameKm}`}>
                  <button type="button" className="btn btn-quiet-light" aria-label="Less" disabled={q === 0} onClick={() => setQty({ ...qty, [l.id]: q - 1 })}>
                    −
                  </button>
                  <span className="stepper-value">
                    {q} / {max}
                  </span>
                  <button type="button" className="btn btn-quiet-light" aria-label="More" disabled={q >= max} onClick={() => setQty({ ...qty, [l.id]: q + 1 })}>
                    +
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <label className="field">
        <T k="reason" />
        <input required maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <ErrorMessage error={error} />
      <div className="form-actions">
        <button className="btn btn-main" disabled={busy || !reason.trim() || (mode === 'refund' && chosen.length === 0)}>
          <T k={mode === 'void' ? 'voidSale' : 'refund'} />
        </button>
        <button type="button" className="btn btn-plain" onClick={() => setMode(null)}>
          <T k="cancel" />
        </button>
      </div>
    </form>
  );
}

/**
 * KH-04: KHQR money that came in but belongs to no sale (paid twice, paid late, or the wrong amount).
 * The owner gives it back through the bank, then marks it here with how. Shown only when there is any.
 */
function KhqrProblems() {
  const [list, setList] = useState<KhqrProblem[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [how, setHow] = useState('');
  const { busy, error, run } = useAction();
  async function reload() {
    setList(await api<KhqrProblem[]>('GET', '/api/khqr/problems'));
  }
  useEffect(() => {
    void run(reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (list.length === 0) return <ErrorMessage error={error} />;
  return (
    <div className="review" data-testid="khqr-problems">
      <h2>
        <span aria-hidden="true">!</span> <T k="khqrProblems" inline />
      </h2>
      <ul className="khqr-problems">
        {list.map((p) => (
          <li key={p.id}>
            <div className="khqr-problem-row">
              <span className="sale-total">{formatMoney(money(p.currency, p.amount))}</span>
              <T k={`problem_${p.kind}`} inline />
              <span>
                <T k="reference" inline /> {p.reference}
              </span>
              <span>{receiptDate(p.at)}</span>
            </div>
            {p.refunded ? (
              <p>
                ✓ <T k="refundedBy" inline /> {p.refunded.staffName}, {receiptDate(p.refunded.at)}: {p.refunded.reason}
              </p>
            ) : open === p.id ? (
              <form
                className="form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!how.trim()) return;
                  void run(async () => {
                    await api('POST', `/api/khqr/problems/${p.id}/refunded`, { reason: how.trim() });
                    setOpen(null);
                    setHow('');
                    await reload();
                  });
                }}
              >
                <label className="field">
                  <T k="howGivenBack" />
                  <input value={how} maxLength={200} autoFocus onChange={(e) => setHow(e.target.value)} />
                </label>
                <div className="form-actions">
                  <button className="btn btn-main" disabled={busy || !how.trim()}>
                    <T k="markRefunded" />
                  </button>
                  <button type="button" className="btn btn-plain" onClick={() => setOpen(null)}>
                    <T k="cancel" />
                  </button>
                </div>
              </form>
            ) : (
              <button className="btn btn-quiet-light" onClick={() => setOpen(p.id)}>
                <T k="markRefunded" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <ErrorMessage error={error} />
    </div>
  );
}

/** FR-30: cash given back for a void or refund leaves this register's drawer. KHQR money goes back through the bank. */
function drawerAfterCorrection(shopId: string, before: SaleRecord, after: SaleRecord) {
  if (after.payment.method !== 'cash') return;
  if (after.void && !before.void) takeFromDrawer(shopId, drawerEffect(after.payment));
  for (const r of after.refunds.slice(before.refunds.length)) takeFromDrawer(shopId, refundCash(r.amount, after.currency));
}
