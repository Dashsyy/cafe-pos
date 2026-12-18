import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { T, type TextKey } from '../i18n.js';

export function Field({ label, ...input }: { label: TextKey } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="field">
      <T k={label} />
      <input {...input} />
    </label>
  );
}

/** Runs an async action, remembering whether it is busy and what went wrong. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

export function Form({ onSubmit, children }: { onSubmit: () => void; children: ReactNode }) {
  return (
    <form
      className="form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {children}
    </form>
  );
}

export function AuthPage({ title, children }: { title: TextKey; children: ReactNode }) {
  return (
    <main className="auth">
      <header className="auth-header">
        <T k="appName" />
      </header>
      <section className="auth-body">
        <h1>
          <T k={title} />
        </h1>
        {children}
      </section>
    </main>
  );
}
