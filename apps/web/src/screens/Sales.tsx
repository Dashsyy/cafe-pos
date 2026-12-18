import { useEffect, useState } from 'react';
import { formatMoney, money, type Role, type SaleRecord, type SaleSummary } from '@cafe-pos/shared';
import { api } from '../api.js';
import { ErrorMessage, T } from '../i18n.js';
import { useAction } from './forms.js';
import { ReceiptDialog, receiptDate } from './Receipt.js';

/** Recent sales: reprint receipts (FR-20). Owners can void or refund (FR-15). */
export function SalesScreen({ role }: { role: Role }) {
  const [sales, setSales] = useState<SaleSummary[] | null>(null);
  const [open, setOpen] = useState<SaleRecord | null>(null);
  const { error, run } = useAction();

  async function reload() {
    setSales(await api<SaleSummary[]>('GET', '/api/sales'));
  }
  useEffect(() => {
    void run(reload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="editor">
      <h1>
        <T k="sales" />
      </h1>
      <ErrorMessage error={error} />
      {sales?.length === 0 && (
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
              </span>
            </button>
          </li>
        ))}
      </ul>

      {open && (
        <ReceiptDialog sale={open} onClose={() => setOpen(null)}>
          {role === 'owner' && (
            <Corrections
              sale={open}
              onDone={async (updated) => {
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
