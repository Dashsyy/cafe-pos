import { useEffect, useRef, useState } from 'react';
import { formatMoney, money, type KhqrRequest, type SaleRecord } from '@cafe-pos/shared';
import { api } from '../api.js';
import { useConnection } from '../connection.js';
import { NotPaidIcon, OfflineIcon } from '../icons.js';
import { ErrorMessage, T } from '../i18n.js';
import { useAction } from './forms.js';
import { Qr } from './Qr.js';

/** The KHQR this register is waiting on, so it comes back after a reload. */
const pendingKey = (shopId: string) => `cafe-pos:khqr-pending:${shopId}`;

export function pendingKhqr(shopId: string): string | null {
  return localStorage.getItem(pendingKey(shopId));
}

export function setPendingKhqr(shopId: string, id: string | null): void {
  if (id) localStorage.setItem(pendingKey(shopId), id);
  else localStorage.removeItem(pendingKey(shopId));
}

/** How often to read the status, and how often to ask the provider directly as well. */
const READ_MS = 2000;
const ASK_PROVIDER_MS = 15000;

function timeLeft(expiresAt: string, now: number): string {
  const s = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * FR-17, FR-18: the KHQR code for this order. "Not paid" stays until the server has the
 * provider's confirmation. If none comes, the cashier can check again, cancel, or mark it paid with a reason.
 */
export function KhqrDialog({
  request,
  onPaid,
  onClosed,
}: {
  request: KhqrRequest;
  onPaid: (sale: SaleRecord) => void;
  /** Cancelled: back to the order, which is still there. */
  onClosed: () => void;
}) {
  const [k, setK] = useState(request);
  const [now, setNow] = useState(Date.now());
  const [marking, setMarking] = useState(false);
  const [reason, setReason] = useState('');
  const { online } = useConnection();
  const action = useAction();
  const lastAsk = useRef(Date.now());
  const done = useRef(false);

  function update(next: KhqrRequest) {
    setK(next);
    if (next.status === 'paid' && next.sale && !done.current) {
      done.current = true;
      onPaid(next.sale);
    }
    if (next.status === 'cancelled' && !done.current) {
      done.current = true;
      onClosed();
    }
  }

  // Keep reading the status until it is paid. Webhooks usually confirm within seconds.
  useEffect(() => {
    const timer = setInterval(async () => {
      setNow(Date.now());
      if (done.current) return;
      const ask = Date.now() - lastAsk.current > ASK_PROVIDER_MS;
      if (ask) lastAsk.current = Date.now();
      try {
        update(await api<KhqrRequest>(ask ? 'POST' : 'GET', `/api/khqr/${k.id}${ask ? '/check' : ''}`));
      } catch {
        // No internet for a moment: the connection badge says so. Try again next time.
      }
    }, READ_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.id]);

  const amount = formatMoney(money(k.currency, k.amount));
  const expired = k.status === 'expired';
  const post = (path: string, body?: object) => action.run(async () => update(await api<KhqrRequest>('POST', `/api/khqr/${k.id}${path}`, body)));

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="KHQR payment">
      <div className="khqr-dialog">
        <h2>
          <T k="khqrTitle" />
        </h2>
        <div className="khqr-body">
          <div className={expired ? 'khqr-code khqr-code-expired' : 'khqr-code'}>
            <Qr text={k.qr} label={`KHQR ${amount}`} className="qr khqr-qr" />
          </div>
          <div className="khqr-info">
            <p className="khqr-amount" data-testid="khqr-amount">
              {amount}
            </p>
            {/* Red only for "Not paid", always with its icon and word. */}
            <p className="badge badge-not-paid" data-testid="khqr-status">
              <NotPaidIcon />
              <T k="notPaid" />
            </p>
            {!online && (
              <p className="status status-offline">
                <OfflineIcon />
                <T k="offline" />
              </p>
            )}
            {expired ? (
              <p className="khqr-note">
                <T k="khqrExpired" />
              </p>
            ) : (
              <>
                <p className="khqr-note">
                  <T k="khqrScan" />
                </p>
                <p className="khqr-note">
                  <T k="khqrWaiting" />
                </p>
                <p className="khqr-note">
                  <T k="khqrExpiresIn" /> <strong data-testid="khqr-time">{timeLeft(k.expiresAt, now)}</strong>
                </p>
              </>
            )}
            <p className="khqr-note">
              <T k="reference" />: <strong data-testid="khqr-reference">{k.reference}</strong>
            </p>
            {k.test && (
              <p className="khqr-note khqr-test">
                <T k="khqrTestNote" />
              </p>
            )}
          </div>
        </div>

        <ErrorMessage error={action.error} />

        {marking ? (
          <form
            className="form khqr-mark"
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim()) void post('/mark-paid', { reason: reason.trim() });
            }}
          >
            <p>
              <T k="markPaidHelp" />
            </p>
            <label className="field">
              <T k="markPaidReason" />
              <input value={reason} maxLength={200} autoFocus onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="form-actions">
              <button className="btn btn-main" disabled={action.busy || !reason.trim()}>
                <T k="markPaid" />
              </button>
              <button type="button" className="btn btn-plain" onClick={() => setMarking(false)}>
                <T k="back" />
              </button>
            </div>
          </form>
        ) : (
          <div className="form-actions">
            <button className="btn btn-quiet-light" disabled={action.busy} onClick={() => void post('/check')}>
              <T k="checkAgain" />
            </button>
            <button className="btn btn-quiet-light" disabled={action.busy} onClick={() => setMarking(true)}>
              <T k="markPaid" />
            </button>
            <button className="btn btn-plain" disabled={action.busy} onClick={() => void post('/cancel')}>
              <T k="cancelKhqr" />
            </button>
          </div>
        )}

        {k.test && !expired && (
          <button
            className="btn btn-plain khqr-test-pay"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await api('POST', `/api/khqr/${k.id}/test-pay`, {});
                update(await api<KhqrRequest>('GET', `/api/khqr/${k.id}`));
              })
            }
          >
            <T k="testPay" />
          </button>
        )}
      </div>
    </div>
  );
}

/** Shown under the Show KHQR button when there is no internet. */
export function KhqrOfflineNote() {
  return (
    <p className="khqr-offline-note">
      <OfflineIcon />
      <T k="khqrOffline" />
    </p>
  );
}
