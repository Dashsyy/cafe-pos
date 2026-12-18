import { useState } from 'react';
import { createPortal } from 'react-dom';
import { formatMoney, inOtherCurrency, money, type SaleRecord } from '@cafe-pos/shared';
import { paperWidth, setPaperWidth, type Paper } from '../device.js';
import { T, text, type TextKey } from '../i18n.js';

const fmt = (amount: number, s: SaleRecord) => formatMoney(money(s.currency, amount));
const other = (amount: number, s: SaleRecord) => formatMoney(inOtherCurrency(money(s.currency, amount), s.khrPerUsd));

export function receiptDate(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Phnom_Penh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * FR-20, KH-06: the receipt. Khmer first, English below when the shop wants it.
 * Staff notes are never printed. Sized for 58 mm or 80 mm thermal paper.
 */
export function Receipt({ sale }: { sale: SaleRecord }) {
  const en = sale.receiptEnglish;
  const L = ({ k }: { k: TextKey }) => (
    <span className="r-label">
      <span lang="km">{text[k].km}</span>
      {en && <span className="r-en">{text[k].en}</span>}
    </span>
  );
  const p = sale.payment;
  return (
    <div className="receipt" data-testid="receipt">
      <div className="r-center r-shop">{sale.shopName}</div>
      {sale.vat === 'included10' && sale.tin && (
        <div className="r-center">
          {text.tinLabel.km}
          {en && ` (${text.tinLabel.en})`}: {sale.tin}
        </div>
      )}
      <div className="r-center r-title">
        <L k="receipt" />
      </div>
      {sale.void && (
        <div className="r-center r-stamp">
          ✕ <L k="voided" />
        </div>
      )}
      <div className="r-row">
        <L k="receiptNo" />
        <span>{sale.receiptNo}</span>
      </div>
      <div className="r-row">
        <L k="date" />
        <span>{receiptDate(sale.createdAt)}</span>
      </div>
      <div className="r-row">
        <L k="cashierLabel" />
        <span>{sale.staffName}</span>
      </div>
      <hr />
      {sale.lines.map((l) => (
        <div key={l.id} className="r-item">
          <div className="r-row">
            <span>
              <span lang="km" className="r-km">
                {l.nameKm || l.nameEn}
              </span>
              {en && l.nameKm && l.nameEn && <span className="r-en">{l.nameEn}</span>}
            </span>
            <span>{fmt(l.gross, sale)}</span>
          </div>
          {l.options.length > 0 && <div className="r-small">{l.options.map((o) => (en ? o.nameEn || o.nameKm : o.nameKm || o.nameEn)).join(', ')}</div>}
          <div className="r-small">
            {l.quantity} × {fmt(l.unitPrice, sale)}
          </div>
          {l.discount > 0 && (
            <div className="r-row r-small">
              <span>
                {text.discount.km}
                {en && ` / ${text.discount.en}`}
              </span>
              <span>-{fmt(l.discount, sale)}</span>
            </div>
          )}
        </div>
      ))}
      <hr />
      <div className="r-row">
        <L k="subtotal" />
        <span>{fmt(sale.subtotal, sale)}</span>
      </div>
      {sale.lineDiscounts + sale.saleDiscount > 0 && (
        <div className="r-row">
          <L k="discount" />
          <span>-{fmt(sale.lineDiscounts + sale.saleDiscount, sale)}</span>
        </div>
      )}
      <div className="r-row r-total">
        <L k="total" />
        <span>
          {fmt(sale.total, sale)}
          <span className="r-en">{other(sale.total, sale)}</span>
        </span>
      </div>
      {sale.vat === 'included10' && (
        <div className="r-row r-small">
          <L k="vatNote" />
          <span>{fmt(sale.tax, sale)}</span>
        </div>
      )}
      <hr />
      {p.method === 'khqr' ? (
        <>
          <div className="r-row">
            <L k="paidByKhqr" />
            <span>{fmt(sale.total, sale)}</span>
          </div>
          <div className="r-row r-small">
            <L k="reference" />
            <span data-testid="receipt-reference">{p.reference}</span>
          </div>
        </>
      ) : (
        <>
          <div className="r-row">
            <L k="cashReceived" />
            <span>
              {[p.receivedUsd > 0 && formatMoney(money('USD', p.receivedUsd)), p.receivedKhr > 0 && formatMoney(money('KHR', p.receivedKhr))]
                .filter(Boolean)
                .join(' + ')}
            </span>
          </div>
          <div className="r-row">
            <L k="change" />
            <span>
              {[p.changeUsd > 0 && formatMoney(money('USD', p.changeUsd)), p.changeKhr > 0 && formatMoney(money('KHR', p.changeKhr))]
                .filter(Boolean)
                .join(' + ') || formatMoney(money(sale.currency, 0))}
            </span>
          </div>
        </>
      )}
      {sale.refunds.map((r) => (
        <div key={r.id} className="r-row r-small">
          <span>
            {text.refunded.km}
            {en && ` / ${text.refunded.en}`} ({receiptDate(r.at)})
          </span>
          <span>-{fmt(r.amount, sale)}</span>
        </div>
      ))}
      <hr />
      <div className="r-center">
        <L k="thanks" />
      </div>
    </div>
  );
}

/** Prints the page's print area. The printer page is as wide as the paper, and as long as what is printed. */
export function printOnPaper(paper: Paper) {
  let style = document.getElementById('receipt-page-size');
  if (!style) {
    style = document.createElement('style');
    style.id = 'receipt-page-size';
    document.head.appendChild(style);
  }
  style.textContent = `@page { size: ${paper}mm auto; margin: 0; }`;
  window.print();
}

/** Shows a receipt with Print, and puts a copy where only the printer sees it. */
export function ReceiptDialog({
  sale,
  onClose,
  closeLabel = 'close',
  children,
}: {
  sale: SaleRecord;
  onClose: () => void;
  closeLabel?: TextKey;
  children?: React.ReactNode;
}) {
  const [paper, setPaper] = useState<Paper>(paperWidth());

  const print = () => printOnPaper(paper);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Receipt">
      <div className="receipt-dialog">
        <div className={`receipt-preview paper-${paper}`}>
          <Receipt sale={sale} />
        </div>
        <div className="receipt-actions">
          <fieldset className="choice">
            <legend>
              <T k="paper" />
            </legend>
            {(['58', '80'] as const).map((w) => (
              <button
                key={w}
                type="button"
                className="btn btn-choice"
                aria-pressed={paper === w}
                onClick={() => {
                  setPaper(w);
                  setPaperWidth(w);
                }}
              >
                <span aria-hidden="true">{paper === w ? '●' : '○'}</span> {w} mm
              </button>
            ))}
          </fieldset>
          <button className="btn btn-main" onClick={print}>
            <T k="print" />
          </button>
          {children}
          <button className="btn btn-quiet-light" onClick={onClose}>
            <T k={closeLabel} />
          </button>
        </div>
      </div>
      {createPortal(
        <div className={`print-area paper-${paper}`}>
          <Receipt sale={sale} />
        </div>,
        document.body,
      )}
    </div>
  );
}
