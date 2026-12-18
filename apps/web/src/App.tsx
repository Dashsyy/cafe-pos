import { useEffect, useRef, useState } from 'react';
import type { RegisterState } from '@cafe-pos/shared';
import { api, ApiError } from './api.js';
import { useConnection } from './connection.js';
import { ErrorMessage, T } from './i18n.js';
import { forgetShop, refreshPins, savedState, saveState, setStaffChangedOffline, staffChangedOffline } from './offline.js';
import { Auth, type AuthView } from './screens/Auth.js';
import { PinPad } from './screens/PinPad.js';
import { Register } from './screens/Register.js';

type View = { kind: 'loading' } | { kind: 'error'; error: unknown } | { kind: 'auth'; view: AuthView } | { kind: 'register'; state: RegisterState };

export function App() {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const { online } = useConnection();
  const wasOnline = useRef(online);

  /** Shows the register and keeps a copy of it for when there is no internet (NFR-04). */
  function showRegister(state: RegisterState, fromServer = true) {
    saveState(state);
    if (fromServer) void refreshPins(state.shop.id);
    setView({ kind: 'register', state });
  }

  async function load() {
    try {
      const state = await api<RegisterState>('GET', '/api/register');
      const saved = savedState();
      // Someone switched in while offline: the server does not know them yet.
      if (saved && saved.shop.id === state.shop.id && staffChangedOffline(state.shop.id)) {
        await settleStaff(state, saved);
        return;
      }
      showRegister(state);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setView({ kind: 'auth', view: { kind: 'login' } });
      else if (e instanceof ApiError && e.status === 0 && savedState()) showRegister(savedState()!, false);
      else setView({ kind: 'error', error: e });
    }
  }

  /**
   * After a staff switch made offline: if the server has someone else signed in,
   * the register goes back to the PIN pad, so the person types their PIN once more with the server.
   */
  async function settleStaff(server: RegisterState, local: RegisterState) {
    setStaffChangedOffline(server.shop.id, false);
    if (server.currentStaff && server.currentStaff.id === local.currentStaff?.id) {
      showRegister(server);
      return;
    }
    showRegister(server.currentStaff ? await api<RegisterState>('POST', '/api/register/lock') : server);
  }

  useEffect(() => {
    void load();
  }, []);

  // When the internet comes back, get the latest shop, staff and settings.
  useEffect(() => {
    const cameBack = online && !wasOnline.current;
    wasOnline.current = online;
    if (cameBack && view.kind === 'register') void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  switch (view.kind) {
    case 'loading':
      return (
        <main className="auth">
          <header className="auth-header">
            <T k="appName" />
          </header>
        </main>
      );
    case 'error':
      return (
        <main className="auth">
          <header className="auth-header">
            <T k="appName" />
          </header>
          <section className="auth-body">
            <ErrorMessage error={view.error} />
            <button className="btn btn-main" onClick={() => void load()}>
              <T k="ok" />
            </button>
          </section>
        </main>
      );
    case 'auth':
      return <Auth view={view.view} go={(v) => setView({ kind: 'auth', view: v })} onLoggedIn={showRegister} />;
    case 'register': {
      const { state } = view;
      if (!state.currentStaff) return <PinPad state={state} onSwitched={showRegister} />;
      return (
        <Register
          state={{ ...state, currentStaff: state.currentStaff }}
          onState={showRegister}
          onLoggedOut={() => {
            forgetShop(state.shop.id);
            setView({ kind: 'auth', view: { kind: 'login' } });
          }}
        />
      );
    }
  }
}
