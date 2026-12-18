import { useEffect, useMemo, useState } from 'react';
import {
  amountDue,
  changeChoices,
  formatMoney,
  money,
  moneyInputText,
  parseMoneyInput,
  suggestedChangeMode,
  type ChangeMode,
  type RegisterState,
} from '@cafe-pos/shared';
import { ApiError } from '../api.js';
import { Bilingual, ErrorMessage, T, type TextKey } from '../i18n.js';

type Shop = RegisterState['shop'];

/**
 * FR-16, KH-02: the cashier types what the customer gave, in dollars, riel or both,
 * and sees the change three ways.
 */
export function CashDialog({
  total,
  shop,
  busy,
  error,
  onPay,
  onCancel,
  onReceived,
}: {
  total: number;
  shop: Shop;
  busy: boolean;
  error: unknown;
  onPay: (p: { receivedUsd: number; receivedKhr: number; changeMode: ChangeMode }) => void;
  onCancel: () => void;
  /** FR-24: what the customer screen shows while the cashier types. */
  onReceived?: (r: { usd: number; khr: number; changeMode: ChangeMode }) => void;
}) {
  const due = amountDue(total, shop.currency, shop.khrPerUsd);
  const [usdText, setUsdText] = useState('');
  const [khrText, setKhrText] = useState('');
  const [mode, setMode] = useState<ChangeMode | null>(null);

  const usd = usdText.trim() === '' ? 0 : parseMoneyInput(usdText, 'USD');
  const khr = khrText.trim() === '' ? 0 : parseMoneyInput(khrText, 'KHR');
  const valid = usd !== null && khr !== null && usd + khr > 0;
  const received = { usd: usd ?? 0, khr: khr ?? 0 };
  const c = useMemo(() => changeChoices(total, shop.currency, shop.khrPerUsd, received), [total, shop, received.usd, received.khr]);
  const chosen: ChangeMode = mode ?? suggestedChangeMode(c, received);
  const show = (cur: 'USD' | 'KHR', amount: number) => formatMoney(money(cur, amount));
  const shortText = show(shop.currency, c.short);
  useEffect(() => {
    onReceived?.({ usd: received.usd, khr: received.khr, changeMode: chosen });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [received.usd, received.khr, chosen]);

  const quick: { label: string; usd?: number; khr?: number }[] = [
    { label: `${show('USD', due.usd)}`, usd: due.usd },
    { label: `${show('KHR', due.khr)}`, khr: due.khr },
    { label: '$5', usd: 500 },
    { label: '$10', usd: 1000 },
    { label: '$20', usd: 2000 },
    { label: '20,000៛', khr: 20000 },
    { label: '50,000៛', khr: 50000 },
  ];

  const options: { mode: ChangeMode; label: TextKey; usd: number; khr: number }[] = [
    { mode: 'mixed', label: 'changeMixed', ...c.mixed },
    { mode: 'usd', label: 'changeUsd', ...c.usd },
    { mode: 'khr', label: 'changeKhr', ...c.khr },
  ];

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Cash payment">
      <div className="cash">
        <div className="cash-due">
          <T k="toPay" />
          <span className="cash-due-amounts" data-testid="due">
            <span className="cash-due-main">{show(shop.currency, total)}</span>
            <span>{shop.currency === 'USD' ? show('KHR', due.khr) : show('USD', due.usd)}</span>
          </span>
        </div>

        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && c.enough) onPay({ receivedUsd: received.usd, receivedKhr: received.khr, changeMode: chosen });
          }}
        >
          <div className="cash-inputs">
            <label className="field">
              <T k="dollarsReceived" />
              <input inputMode="decimal" autoFocus value={usdText} onChange={(e) => setUsdText(e.target.value)} />
            </label>
            <label className="field">
              <T k="rielReceived" />
              <input inputMode="numeric" value={khrText} onChange={(e) => setKhrText(e.target.value)} />
            </label>
          </div>
          <div className="quick">
            {quick.map((q) => (
              <button
                key={q.label}
                type="button"
                className="btn btn-quiet-light"
                onClick={() => {
                  setUsdText(q.usd ? moneyInputText(q.usd, 'USD') : '');
                  setKhrText(q.khr ? String(q.khr) : '');
                  setMode(null);
                }}
              >
                {q.label}
              </button>
            ))}
          </div>

          {!valid && (usdText || khrText) && <ErrorMessage error={new ApiError(400, { error: 'invalid_input' })} />}
          {valid && !c.enough && (
            <p className="message message-error" role="alert">
              <span className="icon" aria-hidden="true">
                !
              </span>
              <Bilingual km={`មិនទាន់គ្រប់ — ខ្វះ ${shortText}`} en={`Not enough: ${shortText} more`} />
            </p>
          )}

          {valid && c.enough && (
            <fieldset className="change-choices">
              <legend>
                <T k="change" />
              </legend>
              {options.map((o) => (
                <button
                  key={o.mode}
                  type="button"
                  role="radio"
                  aria-checked={chosen === o.mode}
                  className="btn change-option"
                  onClick={() => setMode(o.mode)}
                >
                  <span aria-hidden="true" className="mark">
                    {chosen === o.mode ? '●' : '○'}
                  </span>
                  <T k={o.label} />
                  <span className="change-amount" data-testid={`change-${o.mode}`}>
                    {[o.usd > 0 && show('USD', o.usd), o.khr > 0 && show('KHR', o.khr)].filter(Boolean).join(' + ') || show(shop.currency, 0)}
                  </span>
                </button>
              ))}
            </fieldset>
          )}

          <ErrorMessage error={error} />
          <div className="form-actions">
            <button className="btn btn-main btn-big" disabled={busy || !valid || !c.enough}>
              <T k="completeSale" />
            </button>
            <button type="button" className="btn btn-plain" onClick={onCancel}>
              <T k="cancel" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

