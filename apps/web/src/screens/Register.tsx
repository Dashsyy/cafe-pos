import { useState } from 'react';
import type { RegisterState } from '@cafe-pos/shared';
import { api } from '../api.js';
import { ErrorMessage, T, roleText, type TextKey } from '../i18n.js';
import { useAction } from './forms.js';
import { MenuScreen } from './Menu.js';
import { SettingsScreen } from './Settings.js';
import { SalesScreen } from './Sales.js';
import { Sell } from './Sell.js';
import { StaffScreen } from './Staff.js';

type CurrentStaff = NonNullable<RegisterState['currentStaff']>;
type Page = 'sell' | 'sales' | 'menu' | 'staff' | 'settings';

interface Props {
  state: RegisterState & { currentStaff: CurrentStaff };
  onState: (s: RegisterState) => void;
  onLoggedOut: () => void;
}

/** The register once someone has typed their PIN. */
export function Register({ state, onState, onLoggedOut }: Props) {
  const [page, setPage] = useState<Page>('sell');
  const { busy, error, run } = useAction();
  const me = state.currentStaff;
  const isOwner = me.role === 'owner';
  const pages: Page[] = isOwner ? ['sell', 'sales', 'menu', 'staff', 'settings'] : ['sell', 'sales'];
  const refresh = async () => onState(await api<RegisterState>('GET', '/api/register'));

  return (
    <main className="register">
      <header className="bar">
        <span className="bar-title">{state.shop.name}</span>
        <span className="bar-who" data-testid="current-staff">
          <T k="signedInAs" inline /> <strong>{me.name}</strong> · <T k={roleText(me.role)} inline />
        </span>
        <nav className="bar-actions">
          {pages.length > 1 &&
            pages.map((p) => (
              <button key={p} className="btn btn-quiet" aria-pressed={page === p} onClick={() => setPage(p)}>
                <T k={p as TextKey} />
              </button>
            ))}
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

      {isOwner && page === 'staff' && <StaffScreen currentStaffId={me.id} onChanged={refresh} />}
      {isOwner && page === 'menu' && <MenuScreen shop={state.shop} />}
      {isOwner && page === 'settings' && <SettingsScreen shop={state.shop} onSaved={refresh} />}
      {page === 'sales' && <SalesScreen role={me.role} />}
      {(page === 'sell' || (!isOwner && page !== 'sales')) && <Sell shop={state.shop} role={me.role} register={state.register} />}
    </main>
  );
}
