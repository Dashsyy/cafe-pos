import { useEffect, useState } from 'react';
import type { RegisterState } from '@cafe-pos/shared';
import { api, ApiError } from './api.js';
import { ErrorMessage, T } from './i18n.js';
import { Auth, type AuthView } from './screens/Auth.js';
import { PinPad } from './screens/PinPad.js';
import { Register } from './screens/Register.js';

type View = { kind: 'loading' } | { kind: 'error'; error: unknown } | { kind: 'auth'; view: AuthView } | { kind: 'register'; state: RegisterState };

export function App() {
  const [view, setView] = useState<View>({ kind: 'loading' });

  async function load() {
    try {
      setView({ kind: 'register', state: await api<RegisterState>('GET', '/api/register') });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setView({ kind: 'auth', view: { kind: 'login' } });
      else setView({ kind: 'error', error: e });
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const showRegister = (state: RegisterState) => setView({ kind: 'register', state });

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
          onLoggedOut={() => setView({ kind: 'auth', view: { kind: 'login' } })}
        />
      );
    }
  }
}
