import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { cambodiaDate, formatMoney, money, type DailySummary, type MethodTotals } from '@cafe-pos/shared';
import { api } from '../api.js';
import { paperWidth } from '../device.js';
import { ErrorMessage, T, text, type TextKey } from '../i18n.js';
import { useAction } from './forms.js';
import { printOnPaper } from './Receipt.js';
import { cashText, ShiftReportView, signedCash } from './Shift.js';

/** FR-31: one day's sales, refunds, discounts, tax and totals by payment method. Owners only. */
export function SummaryScreen({ shopName }: { shopName: string }) {
  const [date, setDate] = useState(cambodiaDate());
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const { error, run } = useAction();

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    void run(async () => setSummary(await api<DailySummary>('GET', `/api/reports/daily?date=${date}`)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  return (
    <section className="editor summary">
      <h1>
        <T k="summary" />
      </h1>
      <div className="summary-controls">
        <label className="field">
          <T k="date" />
          <input type="date" value={date} max={cambodiaDate()} onChange={(e) => setDate(e.target.value)} />
        </label>
        {summary && (
          <button className="btn btn-main" onClick={() => printOnPaper(paperWidth())}>
            <T k="print" />
          </button>
        )}
      </div>
      <ErrorMessage error={error} />
      {summary && summary.date === date && (
        <>
          <SummaryTable s={summary} />
          <h2>
            <T k="shifts" />
          </h2>
          {summary.shifts.length === 0 && (
            <p>
              <T k="noShifts" />
            </p>
          )}
          {summary.shifts.map((s) => (
            <ShiftReportView key={s.id} report={s} />
          ))}
          {createPortal(
            <div className={`print-area paper-${paperWidth()}`}>
              <PrintedSummary s={summary} shopName={shopName} />
            </div>,
            document.body,
          )}
        </>
      )}
    </section>
  );
}

function rows(s: DailySummary): [TextKey, number | string, string?][] {
  const m = (n: number) => formatMoney(money(s.currency, n));
  const method = (k: TextKey, t: MethodTotals): [TextKey, string, string] => [k, m(t.net), `${t.count} · ${m(t.total)} − ${m(t.refunds)}`];
  return [
    ['salesCount', String(s.salesCount)],
    ['salesBeforeDiscount', m(s.subtotal)],
    ['discount', m(-s.discounts)],
    ['taxVat', m(s.tax)],
    ['total', m(s.total)],
    ['refundsGiven', m(-s.refunds), String(s.refundsCount)],
    ['netSales', m(s.net)],
    method('byCash', s.byMethod.cash),
    method('byKhqr', s.byMethod.khqr),
    ['khqrByHand', String(s.khqrMarkedByHand)],
    ['voidedSales', m(s.voidedTotal), String(s.voidedCount)],
  ];
}

function SummaryTable({ s }: { s: DailySummary }) {
  return (
    <table className="summary-table" data-testid="daily-summary">
      <tbody>
        {rows(s).map(([k, value, extra]) => (
          <tr key={k} data-testid={`summary-${k}`} className={k === 'netSales' || k === 'total' ? 'summary-strong' : undefined}>
            <th scope="row">
              <T k={k} />
            </th>
            <td>{value}</td>
            <td className="summary-extra">{extra}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The same summary for the receipt printer, Khmer first. */
function PrintedSummary({ s, shopName }: { s: DailySummary; shopName: string }) {
  return (
    <div className="receipt">
      <div className="r-center r-shop">{shopName}</div>
      <div className="r-center r-title">
        {text.summary.km} / {text.summary.en}
      </div>
      <div className="r-center">{s.date}</div>
      <hr />
      {rows(s).map(([k, value]) => (
        <div key={k} className="r-row">
          <span className="r-label">
            <span lang="km">{text[k].km}</span>
            <span className="r-en">{text[k].en}</span>
          </span>
          <span>{value}</span>
        </div>
      ))}
      <hr />
      {s.shifts.map((sh) => (
        <div key={sh.id} className="r-small">
          <div className="r-row">
            <span>
              {sh.registerCode} {sh.openedBy}
            </span>
            <span>{sh.closed ? '' : text.shiftStillOpen.en}</span>
          </div>
          <div className="r-row">
            <span>{text.expectedCash.en}</span>
            <span>{cashText(sh.expected)}</span>
          </div>
          {sh.closed && (
            <div className="r-row">
              <span>{text.difference.en}</span>
              <span>{signedCash(sh.closed.difference)}</span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
