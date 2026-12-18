import { useState } from 'react';
import type { Currency, RegisterState, ShopSettings } from '@cafe-pos/shared';
import { api, ApiError } from '../api.js';
import { ErrorMessage, InfoMessage, T } from '../i18n.js';
import { Field, Form, useAction } from './forms.js';

/** Shop name, main currency and the riel rate (KH-01). Owner only. */
export function SettingsScreen({ shop, onSaved }: { shop: RegisterState['shop']; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(shop.name);
  const [currency, setCurrency] = useState<Currency>(shop.currency);
  const [rate, setRate] = useState(String(shop.khrPerUsd));
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();

  return (
    <section className="editor">
      <h1>
        <T k="settings" />
      </h1>
      <Form
        onSubmit={() =>
          void run(async () => {
            setDone(false);
            const khrPerUsd = Number(rate.replace(/[,\s]/g, ''));
            if (!/^\d+$/.test(rate.replace(/[,\s]/g, '')) || khrPerUsd < 1) throw new ApiError(400, { error: 'invalid_input' });
            await api<ShopSettings>('PATCH', '/api/settings', { name, currency, khrPerUsd });
            await onSaved();
            setDone(true);
          })
        }
      >
        <Field label="shopNameLabel" required value={name} onChange={(e) => setName(e.target.value)} />
        <fieldset className="choice">
          <legend>
            <T k="mainCurrency" />
          </legend>
          {(['USD', 'KHR'] as const).map((c) => (
            <button type="button" key={c} className="btn btn-choice" aria-pressed={currency === c} onClick={() => setCurrency(c)}>
              <span aria-hidden="true">{currency === c ? '●' : '○'}</span> <T k={c === 'USD' ? 'usd' : 'khr'} inline />
            </button>
          ))}
        </fieldset>
        <p className="note">
          <T k="currencyNote" />
        </p>
        <Field label="rate" inputMode="numeric" required value={rate} onChange={(e) => setRate(e.target.value)} />
        <ErrorMessage error={error} />
        {done && !error && <InfoMessage k="saved" />}
        <div className="form-actions">
          <button className="btn btn-main" disabled={busy}>
            <T k="save" />
          </button>
        </div>
      </Form>
    </section>
  );
}
