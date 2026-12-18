import { useState } from 'react';
import type { RegisterState } from '@cafe-pos/shared';
import { api, ApiError } from '../api.js';
import { deviceId } from '../device.js';
import { ErrorMessage, InfoMessage, T, type TextKey } from '../i18n.js';
import { AuthPage, Field, Form, useAction } from './forms.js';

export type AuthView =
  | { kind: 'login'; notice?: TextKey }
  | { kind: 'signup' }
  | { kind: 'verify'; email: string }
  | { kind: 'forgot' }
  | { kind: 'reset'; email: string };

interface Props {
  view: AuthView;
  go: (view: AuthView) => void;
  onLoggedIn: (state: RegisterState) => void;
}

export function Auth({ view, go, onLoggedIn }: Props) {
  switch (view.kind) {
    case 'login':
      return <Login go={go} onLoggedIn={onLoggedIn} notice={view.notice} />;
    case 'signup':
      return <SignUp go={go} />;
    case 'verify':
      return <Verify email={view.email} go={go} onLoggedIn={onLoggedIn} />;
    case 'forgot':
      return <Forgot go={go} />;
    case 'reset':
      return <Reset email={view.email} go={go} />;
  }
}

function Login({ go, onLoggedIn, notice }: Omit<Props, 'view'> & { notice?: TextKey }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();

  return (
    <AuthPage title="loginTitle">
      {notice && <InfoMessage k={notice} />}
      <Form
        onSubmit={() =>
          run(async () => {
            try {
              onLoggedIn(await api<RegisterState>('POST', '/api/login', { email, password, deviceId: deviceId() }));
            } catch (e) {
              if (e instanceof ApiError && e.body.error === 'not_verified') {
                await api('POST', '/api/signup/resend', { email }).catch(() => undefined);
                go({ kind: 'verify', email });
                return;
              }
              throw e;
            }
          })
        }
      >
        <Field label="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          label="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <ErrorMessage error={error} />
        <button className="btn btn-main" disabled={busy}>
          <T k="login" />
        </button>
      </Form>
      <div className="links">
        <button className="btn btn-plain" onClick={() => go({ kind: 'signup' })}>
          <T k="signup" />
        </button>
        <button className="btn btn-plain" onClick={() => go({ kind: 'forgot' })}>
          <T k="forgot" />
        </button>
      </div>
    </AuthPage>
  );
}

function SignUp({ go }: Pick<Props, 'go'>) {
  const [form, setForm] = useState({ email: '', password: '', shopName: '', ownerName: '', pin: '' });
  const { busy, error, run } = useAction();
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  return (
    <AuthPage title="signup">
      <Form
        onSubmit={() =>
          run(async () => {
            await api('POST', '/api/signup', form);
            go({ kind: 'verify', email: form.email });
          })
        }
      >
        <Field label="email" type="email" autoComplete="email" required value={form.email} onChange={set('email')} />
        <Field
          label="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={form.password}
          onChange={set('password')}
        />
        <Field label="shopName" required value={form.shopName} onChange={set('shopName')} />
        <Field label="yourName" required value={form.ownerName} onChange={set('ownerName')} />
        <Field
          label="pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          pattern="\d{4,6}"
          required
          value={form.pin}
          onChange={set('pin')}
        />
        <ErrorMessage error={error} />
        <button className="btn btn-main" disabled={busy}>
          <T k="signup" />
        </button>
      </Form>
      <div className="links">
        <button className="btn btn-plain" onClick={() => go({ kind: 'login' })}>
          <T k="haveAccount" />
        </button>
      </div>
    </AuthPage>
  );
}

function Verify({ email, go, onLoggedIn }: { email: string } & Omit<Props, 'view'>) {
  const [code, setCode] = useState('');
  const [resent, setResent] = useState(false);
  const { busy, error, run } = useAction();

  return (
    <AuthPage title="verify">
      <p>
        <T k="codeSent" /> <strong>{email}</strong>
      </p>
      <Form onSubmit={() => run(async () => onLoggedIn(await api<RegisterState>('POST', '/api/signup/verify', { email, code, deviceId: deviceId() })))}>
        <Field
          label="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <ErrorMessage error={error} />
        {resent && !error && <InfoMessage k="resent" />}
        <button className="btn btn-main" disabled={busy}>
          <T k="verify" />
        </button>
      </Form>
      <div className="links">
        <button
          className="btn btn-plain"
          disabled={busy}
          onClick={() =>
            run(async () => {
              setResent(false);
              await api('POST', '/api/signup/resend', { email });
              setResent(true);
            })
          }
        >
          <T k="resend" />
        </button>
        <button className="btn btn-plain" onClick={() => go({ kind: 'login' })}>
          <T k="back" />
        </button>
      </div>
    </AuthPage>
  );
}

function Forgot({ go }: Pick<Props, 'go'>) {
  const [email, setEmail] = useState('');
  const { busy, error, run } = useAction();
  return (
    <AuthPage title="forgot">
      <Form
        onSubmit={() =>
          run(async () => {
            await api('POST', '/api/password/forgot', { email });
            go({ kind: 'reset', email });
          })
        }
      >
        <Field label="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <ErrorMessage error={error} />
        <button className="btn btn-main" disabled={busy}>
          <T k="sendResetCode" />
        </button>
      </Form>
      <div className="links">
        <button className="btn btn-plain" onClick={() => go({ kind: 'login' })}>
          <T k="back" />
        </button>
      </div>
    </AuthPage>
  );
}

function Reset({ email, go }: { email: string } & Pick<Props, 'go'>) {
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const { busy, error, run } = useAction();
  return (
    <AuthPage title="resetPassword">
      <p>
        <T k="codeSent" /> <strong>{email}</strong>
      </p>
      <Form
        onSubmit={() =>
          run(async () => {
            await api('POST', '/api/password/reset', { email, code, newPassword });
            go({ kind: 'login', notice: 'passwordChanged' });
          })
        }
      >
        <Field label="code" inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
        <Field
          label="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
        <ErrorMessage error={error} />
        <button className="btn btn-main" disabled={busy}>
          <T k="resetPassword" />
        </button>
      </Form>
      <div className="links">
        <button className="btn btn-plain" onClick={() => go({ kind: 'login' })}>
          <T k="back" />
        </button>
      </div>
    </AuthPage>
  );
}
