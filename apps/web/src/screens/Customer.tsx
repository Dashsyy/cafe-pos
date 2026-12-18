import { useEffect, useState } from 'react';
import { formatMoney, inOtherCurrency, money, type CustomerView } from '@cafe-pos/shared';
import { api, ApiError } from '../api.js';
import { CHANNEL, type CustomerMessage } from '../customerScreen.js';
import { Bilingual, ErrorMessage, T } from '../i18n.js';
import { useAction } from './forms.js';
import { NotPaidIcon, PaidIcon } from '../icons.js';
import { Qr } from './Qr.js';

/**
 * FR-22 to FR-25, FR-29: the customer screen. One page, used two ways:
 * - /customer?screen=local: a window on the cashier's second monitor. Works without internet.
 * - /customer: a paired tablet or phone. Gets the order from the server.
 * It only shows. Nothing here can change the sale.
 */
export function CustomerScreen() {
  const local = new URLSearchParams(location.search).get('screen') === 'local';
  return local ? <LocalScreen /> : <TabletScreen />;
}

function LocalScreen() {
  const [view, setView] = useState<CustomerView | null>(null);
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    const say = (m: CustomerMessage) => channel.postMessage(m);
    channel.onmessage = (e: MessageEvent<CustomerMessage>) => {
      if (e.data.type === 'view') setView(e.data.view);
    };
    say({ type: 'hello' });
    const alive = setInterval(() => say({ type: 'alive' }), 2000);
    const bye = () => say({ type: 'bye' });
    window.addEventListener('pagehide', bye);
    return () => {
      clearInterval(alive);
      window.removeEventListener('pagehide', bye);
      channel.close();
    };
  }, []);
  return <Display view={view} connected />;
}

type TabletState = { kind: 'checking' } | { kind: 'pair' } | { kind: 'paired' };

function TabletScreen() {
  const [state, setState] = useState<TabletState>({ kind: 'checking' });
  const [view, setView] = useState<CustomerView | null>(null);
  const [connected, setConnected] = useState(false);

  async function check() {
    const code = new URLSearchParams(location.search).get('pair');
    try {
      // Opened from the QR code on the register: pair at once.
      if (code) {
        history.replaceState(null, '', '/customer');
        await api('POST', '/api/display/claim', { code });
      }
      await api('GET', '/api/display/me');
      setState({ kind: 'paired' });
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) {
        // No internet yet: try again shortly.
        setTimeout(() => void check(), 5000);
        return;
      }
      setState({ kind: 'pair' });
    }
  }

  useEffect(() => {
    void check();
  }, []);

  // FR-29: reconnects by itself. The browser retries a dropped connection; if the server
  // refuses (for example after unpairing), check again from the start.
  useEffect(() => {
    if (state.kind !== 'paired') return;
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const connect = () => {
      source = new EventSource('/api/display/events');
      source.onopen = () => setConnected(true);
      source.onmessage = (e) => {
        setConnected(true);
        setView(JSON.parse(e.data as string) as CustomerView);
      };
      source.onerror = () => {
        setConnected(false);
        if (source?.readyState === EventSource.CLOSED) {
          retry = setTimeout(() => {
            void api('GET', '/api/display/me')
              .then(connect)
              .catch((e) => {
                if (e instanceof ApiError && e.status === 401) setState({ kind: 'pair' });
                else connect();
              });
          }, 5000);
        }
      };
    };
    connect();
    return () => {
      source?.close();
      if (retry) clearTimeout(retry);
    };
  }, [state.kind]);

  if (state.kind === 'checking') return <main className="cs" />;
  if (state.kind === 'pair') return <PairForm onPaired={() => setState({ kind: 'paired' })} />;
  return <Display view={view} connected={connected} />;
}

/** FR-29: type the code shown on the register. */
function PairForm({ onPaired }: { onPaired: () => void }) {
  const [code, setCode] = useState('');
  const { busy, error, run } = useAction();
  return (
    <main className="cs cs-pair">
      <form
        className="cs-pair-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api('POST', '/api/display/claim', { code });
            onPaired();
          });
        }}
      >
        <h1>
          <T k="pairTitle" />
        </h1>
        <p>
          <T k="pairHelpTablet" />
        </p>
        <label className="field">
          <T k="pairCode" />
          <input
            className="cs-code-input"
            value={code}
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={8}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </label>
        <ErrorMessage error={error} />
        <button className="btn btn-main" disabled={busy || code.trim().length < 6}>
          <T k="pairButton" />
        </button>
      </form>
    </main>
  );
}

function amounts(v: CustomerView, amount: number) {
  const main = formatMoney(money(v.currency, amount));
  const other = formatMoney(inOtherCurrency(money(v.currency, amount), v.khrPerUsd));
  return { main, other };
}

function Money({ v, amount, big = false }: { v: CustomerView; amount: number; big?: boolean }) {
  const a = amounts(v, amount);
  return (
    <span className={`cs-money${big ? ' cs-money-big' : ''}`}>
      <span className="cs-money-main">{a.main}</span>
      <span className="cs-money-other">{a.other}</span>
    </span>
  );
}

/** The screen itself. Every layer is one item, in its category's color, taller when it costs more. */
export function Display({ view, connected }: { view: CustomerView | null; connected: boolean }) {
  const [full, setFull] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const onChange = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  return (
    <main className={`cs cs-stage-${view?.stage ?? 'idle'}`} data-testid="customer-screen" data-stage={view?.stage ?? 'idle'}>
      {!connected && (
        <p className="cs-connecting" role="status">
          <span aria-hidden="true">…</span> <T k="connecting" inline />
        </p>
      )}
      {!full && document.fullscreenEnabled && (
        <button className="btn cs-fullscreen" onClick={() => void document.documentElement.requestFullscreen().catch(() => {})}>
          <T k="fillScreen" />
        </button>
      )}
      {!view || view.stage === 'idle' ? (
        <section className="cs-idle">
          <div className="cs-shop">{view?.shopName}</div>
          <Bilingual km="សូមស្វាគមន៍" en="Welcome" />
        </section>
      ) : view.stage === 'thanks' ? (
        <section className="cs-thanks" data-testid="customer-thanks">
          <p className="badge badge-paid">
            <PaidIcon />
            <T k="paid" inline />
          </p>
          <Bilingual km="សូមអរគុណ!" en="Thank you!" />
          {view.payment && (view.payment.changeUsd > 0 || view.payment.changeKhr > 0) && (
            <p className="cs-change">
              <T k="change" inline /> {changeText(view)}
            </p>
          )}
        </section>
      ) : (
        <Order view={view} />
      )}
    </main>
  );
}

function changeText(v: CustomerView): string {
  const p = v.payment!;
  return [p.changeUsd > 0 ? formatMoney(money('USD', p.changeUsd)) : '', p.changeKhr > 0 ? formatMoney(money('KHR', p.changeKhr)) : '']
    .filter(Boolean)
    .join(' + ');
}

function Order({ view }: { view: CustomerView }) {
  const p = view.payment;
  return (
    <div className="cs-order">
      <ol className="cs-layers" aria-label="Order">
        {view.lines.map((l, i) => (
          // FR-23: a higher line total gets a taller layer. Every layer keeps a readable minimum, and the list scrolls.
          <li key={i} className={`cs-layer band-${l.category}`} style={{ flexGrow: Math.max(l.net, 0) }} data-testid="customer-line">
            <span className="cs-qty">{l.quantity} ×</span>
            <span className="cs-name">
              <Bilingual km={l.nameKm || l.nameEn} en={l.nameKm ? l.nameEn : ''} />
              {l.options.length > 0 && <span className="cs-options">{l.options.map((o) => o.nameKm || o.nameEn).join(', ')}</span>}
              {l.options.length > 0 && <span className="cs-options-en">{l.options.map((o) => o.nameEn || o.nameKm).join(', ')}</span>}
            </span>
            <span className="cs-price">
              {l.discount > 0 && <s className="cs-gross">{amounts(view, l.gross).main}</s>}
              <Money v={view} amount={l.net} />
            </span>
          </li>
        ))}
      </ol>
      <aside className="cs-summary">
        {view.discount > 0 && (
          <div className="cs-row">
            <T k="discount" />
            <Money v={view} amount={-view.discount} />
          </div>
        )}
        {view.vat === 'included10' && (
          <div className="cs-row">
            <T k="vatIncluded" />
            <Money v={view} amount={view.tax} />
          </div>
        )}
        <div className="cs-row cs-total" data-testid="customer-total">
          <T k="total" />
          <Money v={view} amount={view.total} big />
        </div>
        {view.stage === 'khqr' && view.khqr && (
          // FR-24: the customer scans this in their bank app. It stays "Not paid" until the bank confirms.
          <div className="cs-khqr" data-testid="customer-khqr">
            <Qr text={view.khqr.qr} label={`KHQR ${formatMoney(money(view.khqr.currency, view.khqr.amount))}`} className="qr cs-khqr-qr" />
            <p className="cs-khqr-scan">
              <Bilingual km="ស្កេនដើម្បីបង់ប្រាក់" en="Scan to pay" />
            </p>
            <p className="badge badge-not-paid">
              <NotPaidIcon />
              <T k="notPaid" inline />
            </p>
          </div>
        )}
        {view.stage === 'paying' && p && (
          <div className="cs-paying" data-testid="customer-paying">
            <div className="cs-row">
              <T k="cashReceived" />
              <span className="cs-money-main">
                {[p.receivedUsd > 0 ? formatMoney(money('USD', p.receivedUsd)) : '', p.receivedKhr > 0 ? formatMoney(money('KHR', p.receivedKhr)) : '']
                  .filter(Boolean)
                  .join(' + ') || '—'}
              </span>
            </div>
            <div className="cs-row">
              <T k={p.enough ? 'change' : 'stillNeeded'} />
              <span className="cs-money-main">{p.enough ? changeText(view) || formatMoney(money(view.currency, 0)) : formatMoney(money(view.currency, p.short))}</span>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
