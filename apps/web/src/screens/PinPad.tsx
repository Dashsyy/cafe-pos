import { useState } from 'react';
import type { RegisterState } from '@cafe-pos/shared';
import { api, ApiError } from '../api.js';
import { ErrorMessage, T, roleText } from '../i18n.js';
import { checkPinOffline, setStaffChangedOffline } from '../offline.js';
import { ConnectionStatus } from './Register.js';
import { useAction } from './forms.js';

type StaffOption = RegisterState['staff'][number];

/** FR-03: tap your name, then type your PIN. */
export function PinPad({ state, onSwitched }: { state: RegisterState; onSwitched: (s: RegisterState, fromServer?: boolean) => void }) {
  const [chosen, setChosen] = useState<StaffOption | null>(null);
  const [pin, setPin] = useState('');
  const { busy, error, setError, run } = useAction();

  function choose(person: StaffOption | null) {
    setChosen(person);
    setPin('');
    setError(null);
  }

  function submit() {
    if (!chosen || pin.length < 4) return;
    run(async () => {
      try {
        try {
          onSwitched(await api<RegisterState>('POST', '/api/register/switch', { staffId: chosen.id, pin }));
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 0)) throw e;
          // NFR-04: no internet. Check the PIN on this register instead, with the same 5-try lock.
          await checkPinOffline(state.shop.id, chosen.id, pin);
          setStaffChangedOffline(state.shop.id, true);
          onSwitched({ ...state, currentStaff: chosen }, false);
        }
      } finally {
        setPin('');
      }
    });
  }

  return (
    <main className="pin-page">
      <header className="bar">
        <span className="bar-title">{state.shop.name}</span>
        <ConnectionStatus />
      </header>

      {!chosen ? (
        <section className="pin-body">
          <h1>
            <T k="whoIsUsing" />
          </h1>
          <ul className="staff-pick">
            {state.staff.map((person) => (
              <li key={person.id}>
                <button className="btn btn-person" onClick={() => choose(person)}>
                  <span className="person-name">{person.name}</span>
                  <T k={roleText(person.role)} inline />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="pin-body">
          <h1>
            <span className="person-name">{chosen.name}</span>
            <T k="enterPin" />
          </h1>
          <form
            className="pin-form"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <input
              className="pin-input"
              aria-label="PIN"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
            <div className="keypad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button type="button" key={d} className="btn key" onClick={() => setPin((p) => (p + d).slice(0, 6))}>
                  {d}
                </button>
              ))}
              <button type="button" className="btn key key-word" onClick={() => setPin('')}>
                <T k="clear" />
              </button>
              <button type="button" className="btn key" onClick={() => setPin((p) => (p + '0').slice(0, 6))}>
                0
              </button>
              <button type="submit" className="btn key key-ok" disabled={busy || pin.length < 4}>
                <T k="ok" />
              </button>
            </div>
            <ErrorMessage error={error} />
          </form>
          <button className="btn btn-plain" onClick={() => choose(null)}>
            <T k="back" />
          </button>
        </section>
      )}
    </main>
  );
}
