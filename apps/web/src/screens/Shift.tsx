import { useState } from 'react';
import {
  cashDifference,
  formatMoney,
  money,
  parseMoneyInput,
  sameCash,
  type CashAmount,
  type ShiftReport,
} from '@cafe-pos/shared';
import { api, ApiError } from '../api.js';
import { useConnection } from '../connection.js';
import { waitingSales } from '../offline.js';
import { closeShiftOffline, localExpected, openShift, shiftClosed, useShift, waitingShiftChanges, type LocalShift } from '../shift.js';
import { ErrorMessage, T, type TextKey } from '../i18n.js';
import { useAction } from './forms.js';
import { receiptDate } from './Receipt.js';

interface Staff {
  id: string;
  name: string;
}

const usd = (cents: number) => formatMoney(money('USD', cents));
const khr = (riel: number) => formatMoney(money('KHR', riel));

/** Dollars and riel side by side, as they sit in the drawer. */
export function cashText(c: CashAmount): string {
  return `${usd(c.usd)} + ${khr(c.khr)}`;
}

/** +$0.50 / −2,000៛: more or less than expected. */
export function signedCash(c: CashAmount): string {
  const part = (n: number, f: (n: number) => string) => (n === 0 ? f(0) : `${n > 0 ? '+' : '−'}${f(Math.abs(n))}`);
  return `${part(c.usd, usd)}  ${part(c.khr, khr)}`;
}

/** Two boxes for counting the drawer: dollars and riel. */
function CashCount({ onChange, autoFocus }: { onChange: (c: CashAmount | null) => void; autoFocus?: boolean }) {
  const [u, setU] = useState('');
  const [k, setK] = useState('');
  function update(nextU: string, nextK: string) {
    setU(nextU);
    setK(nextK);
    const a = nextU.trim() === '' ? 0 : parseMoneyInput(nextU, 'USD');
    const b = nextK.trim() === '' ? 0 : parseMoneyInput(nextK, 'KHR');
    onChange(a === null || b === null || a < 0 || b < 0 ? null : { usd: a, khr: b });
  }
  return (
    <div className="cash-inputs">
      <label className="field">
        <T k="drawerDollars" />
        <input inputMode="decimal" autoFocus={autoFocus} value={u} onChange={(e) => update(e.target.value, k)} />
      </label>
      <label className="field">
        <T k="drawerRiel" />
        <input inputMode="numeric" value={k} onChange={(e) => update(u, e.target.value)} />
      </label>
    </div>
  );
}

/** FR-30: before the first sale, the cashier counts the cash already in the drawer. Works offline. */
export function OpenShiftForm({ shopId, staff }: { shopId: string; staff: Staff }) {
  const [start, setStart] = useState<CashAmount | null>({ usd: 0, khr: 0 });
  const { online } = useConnection();
  const { busy, error, run } = useAction();
  return (
    <section className="editor shift">
      <h1>
        <T k="openShift" />
      </h1>
      <p>
        <T k="openShiftHelp" />
      </p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (start) void run(() => openShift(shopId, staff, start, online));
        }}
      >
        <CashCount onChange={setStart} autoFocus />
        {!start && <ErrorMessage error={new ApiError(400, { error: 'invalid_input' })} />}
        <ErrorMessage error={error} />
        <div className="form-actions">
          <button className="btn btn-main btn-big" disabled={busy || !start}>
            <T k="openShift" />
          </button>
        </div>
      </form>
    </section>
  );
}

/** The shift page: who opened it and when, and closing it with a blind count. */
export function ShiftScreen({ shopId, staff }: { shopId: string; staff: Staff }) {
  const shift = useShift(shopId);
  const [result, setResult] = useState<{ report: ShiftReport | null; local: LocalCloseResult | null } | null>(null);

  if (result) {
    return (
      <section className="editor shift">
        <h1>
          <T k="shiftClosedTitle" />
        </h1>
        {result.report ? <ShiftReportView report={result.report} /> : <LocalResult r={result.local!} />}
        <div className="form-actions">
          <button className="btn btn-main btn-big" onClick={() => setResult(null)}>
            <T k="done" />
          </button>
        </div>
      </section>
    );
  }
  if (!shift) return <OpenShiftForm shopId={shopId} staff={staff} />;
  return (
    <section className="editor shift">
      <h1>
        <T k="shift" />
      </h1>
      <dl className="shift-facts">
        <div>
          <dt>
            <T k="openedBy" />
          </dt>
          <dd>
            {shift.openedBy}, {receiptDate(shift.openedAt)}
          </dd>
        </div>
        <div>
          <dt>
            <T k="startingCash" />
          </dt>
          <dd data-testid="shift-start">{cashText(shift.start)}</dd>
        </div>
      </dl>
      <CloseShiftForm shopId={shopId} shift={shift} staff={staff} onClosed={setResult} />
    </section>
  );
}

interface LocalCloseResult {
  start: CashAmount;
  expected: CashAmount;
  count: CashAmount;
  note: string;
}

/**
 * FR-30: close with a count. The cashier counts first and is only told whether it matches;
 * the expected amount and the difference show once the shift is closed.
 */
function CloseShiftForm({
  shopId,
  shift,
  staff,
  onClosed,
}: {
  shopId: string;
  shift: LocalShift;
  staff: Staff;
  onClosed: (r: { report: ShiftReport | null; local: LocalCloseResult | null }) => void;
}) {
  const [count, setCount] = useState<CashAmount | null>({ usd: 0, khr: 0 });
  const [mismatch, setMismatch] = useState(false);
  const [note, setNote] = useState('');
  const { online } = useConnection();
  const { busy, error, run } = useAction();

  async function close() {
    if (!count) return;
    const body = { staffId: staff.id, closedAt: new Date().toISOString(), count, note: note.trim(), offline: false };
    // Offline, or the server does not have everything yet: check against this register's own figures.
    const local = !online || waitingSales(shopId).length > 0 || waitingShiftChanges(shopId).length > 0;
    if (local) {
      const expected = localExpected(shift);
      if (!sameCash(count, expected) && !note.trim()) {
        setMismatch(true);
        return;
      }
      closeShiftOffline(shopId, shift.id, body);
      onClosed({ report: null, local: { start: shift.start, expected, count, note: note.trim() } });
      return;
    }
    if (!note.trim()) {
      const { matches } = await api<{ matches: boolean }>('POST', `/api/shifts/${shift.id}/check`, { count });
      if (!matches) {
        setMismatch(true);
        return;
      }
    }
    try {
      const report = await api<ShiftReport>('POST', `/api/shifts/${shift.id}/close`, body);
      shiftClosed(shopId);
      onClosed({ report, local: null });
    } catch (e) {
      if (e instanceof ApiError && e.body.error === 'note_needed') {
        setMismatch(true);
        return;
      }
      throw e;
    }
  }

  return (
    <form
      className="form shift-close"
      onSubmit={(e) => {
        e.preventDefault();
        void run(close);
      }}
    >
      <h2>
        <T k="closeShift" />
      </h2>
      <p>
        <T k="closeShiftHelp" />
      </p>
      <CashCount
        onChange={(c) => {
          setCount(c);
          setMismatch(false);
        }}
      />
      {mismatch && (
        <>
          {/* Not red: red is only for "Not paid". */}
          <p className="message message-error" role="alert" data-testid="count-mismatch">
            <span className="icon" aria-hidden="true">
              !
            </span>
            <T k="countMismatch" />
          </p>
          <label className="field">
            <T k="countNote" />
            <input value={note} maxLength={300} autoFocus onChange={(e) => setNote(e.target.value)} />
          </label>
        </>
      )}
      <ErrorMessage error={error} />
      <div className="form-actions">
        <button className="btn btn-main btn-big" disabled={busy || !count || (mismatch && !note.trim())}>
          <T k="closeShift" />
        </button>
      </div>
    </form>
  );
}

function LocalResult({ r }: { r: LocalCloseResult }) {
  return (
    <>
      <p className="message message-waiting" role="status">
        <T k="closedOffline" />
      </p>
      <table className="shift-table">
        <tbody>
          <CashRow k="startingCash" c={r.start} />
          <CashRow k="expectedCash" c={r.expected} />
          <CashRow k="countedCash" c={r.count} />
          <DifferenceRow c={cashDifference(r.count, r.expected)} />
        </tbody>
      </table>
      {r.note && <p>{r.note}</p>}
    </>
  );
}

function CashRow({ k, c, testId }: { k: TextKey; c: CashAmount; testId?: string }) {
  return (
    <tr data-testid={testId}>
      <th scope="row">
        <T k={k} />
      </th>
      <td>{usd(c.usd)}</td>
      <td>{khr(c.khr)}</td>
    </tr>
  );
}

function DifferenceRow({ c }: { c: CashAmount }) {
  const ok = c.usd === 0 && c.khr === 0;
  return (
    <tr className="shift-difference" data-testid="shift-difference">
      <th scope="row">
        <span aria-hidden="true">{ok ? '✓ ' : '! '}</span>
        <T k={ok ? 'countMatches' : 'difference'} />
      </th>
      <td colSpan={2}>{signedCash(c)}</td>
    </tr>
  );
}

/** A shift's cash: start, cash in, cash paid back, expected, counted and the difference. */
export function ShiftReportView({ report }: { report: ShiftReport }) {
  const c = report.closed;
  return (
    <div className="shift-report" data-testid="shift-report">
      <p>
        {report.registerCode} · <T k="openedBy" inline /> {report.openedBy}, {receiptDate(report.openedAt)}
        {c && (
          <>
            {' · '}
            <T k="closedBy" inline /> {c.by}, {receiptDate(c.at)}
          </>
        )}
      </p>
      <table className="shift-table">
        <thead>
          <tr>
            <th />
            <th scope="col">USD</th>
            <th scope="col">KHR</th>
          </tr>
        </thead>
        <tbody>
          <CashRow k="startingCash" c={report.start} />
          <CashRow k="cashSalesIn" c={report.cashSales} />
          <CashRow k="cashPaidBack" c={report.cashOut} />
          <CashRow k="expectedCash" c={report.expected} testId="shift-expected" />
          {c && <CashRow k="countedCash" c={c.count} />}
          {c && <DifferenceRow c={c.difference} />}
        </tbody>
      </table>
      {c?.note && (
        <p>
          <T k="countNote" inline />: {c.note}
        </p>
      )}
      {!c && (
        <p>
          <T k="shiftStillOpen" />
        </p>
      )}
    </div>
  );
}
