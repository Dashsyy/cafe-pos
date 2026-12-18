import { useState } from 'react';
import type { RegisterState } from '@cafe-pos/shared';
import { api } from '../api.js';
import { ErrorMessage, T, roleText } from '../i18n.js';
import { useAction } from './forms.js';
import { StaffScreen } from './Staff.js';

type CurrentStaff = NonNullable<RegisterState['currentStaff']>;

interface Props {
  state: RegisterState & { currentStaff: CurrentStaff };
  onState: (s: RegisterState) => void;
  onLoggedOut: () => void;
}

/** The register once someone has typed their PIN. The selling screen will live here (step 4). */
export function Register({ state, onState, onLoggedOut }: Props) {
  const [page, setPage] = useState<'home' | 'staff'>('home');
  const { busy, error, run } = useAction();
  const me = state.currentStaff;
  const isOwner = me.role === 'owner';

  return (
    <main className="register">
      <header className="bar">
        <span className="bar-title">{state.shop.name}</span>
        <span className="bar-who" data-testid="current-staff">
          <T k="signedInAs" inline /> <strong>{me.name}</strong> · <T k={roleText(me.role)} inline />
        </span>
        <nav className="bar-actions">
          {isOwner && (
            <button className="btn btn-quiet" aria-pressed={page === 'staff'} onClick={() => setPage(page === 'staff' ? 'home' : 'staff')}>
              <T k={page === 'staff' ? 'back' : 'staff'} />
            </button>
          )}
          <button
            className="btn btn-quiet"
            disabled={busy}
            onClick={() => run(async () => onState(await api<RegisterState>('POST', '/api/register/lock')))}
          >
            <T k="switchStaff" />
          </button>
          {isOwner && (
            <button
              className="btn btn-quiet"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api('POST', '/api/logout');
                  onLoggedOut();
                })
              }
            >
              <T k="logout" />
            </button>
          )}
        </nav>
      </header>
      <ErrorMessage error={error} />

      {page === 'staff' && isOwner ? (
        <StaffScreen currentStaffId={me.id} onChanged={async () => onState(await api<RegisterState>('GET', '/api/register'))} />
      ) : (
        <section className="placeholder">
          <T k="sellingNext" />
        </section>
      )}
    </main>
  );
}
