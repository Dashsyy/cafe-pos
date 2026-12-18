import { useEffect, useState } from 'react';
import type { RegisterState } from '@cafe-pos/shared';
import { api, ApiError } from '../api.js';
import { useConnection } from '../connection.js';
import { startCustomerScreen } from '../customerScreen.js';
import { CustomerButtons, CustomerWarnings } from './CustomerControls.js';
import { OfflineIcon, WaitingIcon } from '../icons.js';
import { Bilingual, ErrorMessage, T, khmerNumber, roleText, type TextKey } from '../i18n.js';
import { syncShift, useShift, waitingShiftChanges } from '../shift.js';
import { OpenShiftForm, ShiftScreen } from './Shift.js';
import { SummaryScreen } from './Summary.js';
import { sendWaitingSales, setStaffChangedOffline, updateCounts, waitingSales } from '../offline.js';
import { useAction } from './forms.js';
import { MenuScreen } from './Menu.js';
import { SettingsScreen } from './Settings.js';
import { SalesScreen } from './Sales.js';
import { Sell } from './Sell.js';
import { StaffScreen } from './Staff.js';

type CurrentStaff = NonNullable<RegisterState['currentStaff']>;
type Page = 'sell' | 'shift' | 'sales' | 'summary' | 'menu' | 'staff' | 'settings';

interface Props {
  state: RegisterState & { currentStaff: CurrentStaff };
  onState: (s: RegisterState, fromServer?: boolean) => void;
  onLoggedOut: () => void;
}

/** How often to try sending waiting sales, and to check whether the internet is back (NFR-05: within 1 minute). */
const SEND_EVERY_MS = 10_000;

/** NFR-04: sends waiting sales in the background while this register is open. */
function useSendWaitingSales(shopId: string) {
  const { online } = useConnection();
  useEffect(() => {
    updateCounts(shopId);
    const tick = () => {
      if (waitingSales(shopId).some((i) => !i.problem) || waitingShiftChanges(shopId).length > 0) void sendWaitingSales(shopId);
      // Nothing to send, but offline: a small request tells us when the internet is back.
      else if (!navigator.onLine || !online) void api('GET', '/api/health').catch(() => {});
    };
    tick();
    const timer = setInterval(tick, SEND_EVERY_MS);
    window.addEventListener('online', tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', tick);
    };
  }, [shopId, online]);
}

/** Offline, and sales waiting to be sent. Icon and words, never color alone. */
export function ConnectionStatus() {
  const { online, waiting, problems } = useConnection();
  return (
    <span className="status-list" role="status" aria-live="polite">
      {!online && (
        <span className="status status-offline" data-testid="offline">
          <OfflineIcon /> <T k="offline" inline />
        </span>
      )}
      {waiting - problems > 0 && (
        <span className="status status-waiting" data-testid="waiting">
          <WaitingIcon />{' '}
          <Bilingual
            inline
            km={`ការលក់ ${khmerNumber(waiting - problems)} កំពុងរង់ចាំផ្ញើ`}
            en={`${waiting - problems} ${waiting - problems === 1 ? 'sale' : 'sales'} waiting to send`}
          />
        </span>
      )}
      {problems > 0 && (
        <span className="status status-problem" data-testid="send-problems">
          <span aria-hidden="true">!</span>{' '}
          <Bilingual
            inline
            km={`ការលក់ ${khmerNumber(problems)} ផ្ញើមិនបាន`}
            en={`${problems} ${problems === 1 ? 'sale' : 'sales'} could not be sent`}
          />
        </span>
      )}
    </span>
  );
}

/** The register once someone has typed their PIN. */
export function Register({ state, onState, onLoggedOut }: Props) {
  const [page, setPage] = useState<Page>('sell');
  const { busy, error, run } = useAction();
  const me = state.currentStaff;
  const isOwner = me.role === 'owner';
  const pages: Page[] = isOwner ? ['sell', 'shift', 'sales', 'summary', 'menu', 'staff', 'settings'] : ['sell', 'shift', 'sales'];
  const shift = useShift(state.shop.id);
  const { online } = useConnection();
  // FR-30: follow the server's open shift when online, for example after this browser's storage was cleared.
  useEffect(() => {
    if (online) void syncShift(state.shop.id).catch(() => {});
  }, [online, state.shop.id]);
  const refresh = async () => onState(await api<RegisterState>('GET', '/api/register'));
  useSendWaitingSales(state.shop.id);
  // FR-22 to FR-29: keep the customer screen up to date while the register is open.
  const { name, currency, khrPerUsd, vat } = state.shop;
  useEffect(() => startCustomerScreen({ name, currency, khrPerUsd, vat }), [name, currency, khrPerUsd, vat]);

  async function lock() {
    try {
      onState(await api<RegisterState>('POST', '/api/register/lock'));
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 0)) throw e;
      // No internet: lock this register only. The server is told when the internet is back.
      setStaffChangedOffline(state.shop.id, true);
      onState({ ...state, currentStaff: null }, false);
    }
  }

  async function logOut() {
    // Logging out would stop waiting sales from being sent, so they must go first.
    if (waitingSales(state.shop.id).length > 0 || waitingShiftChanges(state.shop.id).length > 0) {
      throw new ApiError(409, { error: 'sales_waiting' });
    }
    await api('POST', '/api/logout');
    onLoggedOut();
  }

  return (
    <main className="register">
      <header className="bar">
        <span className="bar-title">{state.shop.name}</span>
        <ConnectionStatus />
        <CustomerWarnings />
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
          <CustomerButtons />
          <button
            className="btn btn-quiet"
            disabled={busy}
            onClick={() => run(lock)}
          >
            <T k="switchStaff" />
          </button>
          {isOwner && (
            <button
              className="btn btn-quiet"
              disabled={busy}
              onClick={() => run(logOut)}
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
      {isOwner && page === 'summary' && <SummaryScreen shopName={state.shop.name} />}
      {page === 'sales' && <SalesScreen role={me.role} shopId={state.shop.id} />}
      {page === 'shift' && <ShiftScreen shopId={state.shop.id} staff={me} />}
      {page === 'sell' &&
        (shift ? (
          <Sell shop={state.shop} staff={me} register={state.register} shiftId={shift.id} />
        ) : (
          <OpenShiftForm shopId={state.shop.id} staff={me} />
        ))}
    </main>
  );
}
