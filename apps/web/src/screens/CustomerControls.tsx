import { useEffect, useState } from 'react';
import { encode } from 'uqr';
import {
  forgetLocalScreen,
  openCustomerWindow,
  refreshTabletStatus,
  startPairing,
  unpairTablet,
  useCustomerScreen,
} from '../customerScreen.js';
import { ErrorMessage, T } from '../i18n.js';
import { useAction } from './forms.js';

/** A QR code drawn as squares. Black on white, so phone cameras read it. */
function Qr({ text, label }: { text: string; label: string }) {
  const { data, size } = encode(text, { border: 2 });
  const cells: string[] = [];
  data.forEach((row, y) => row.forEach((on, x) => on && cells.push(`M${x} ${y}h1v1h-1z`)));
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#ffffff" />
      <path d={cells.join('')} fill="#000000" />
    </svg>
  );
}

/** FR-22 and FR-29: buttons in the register's top bar. */
export function CustomerButtons() {
  const [pairing, setPairing] = useState(false);
  return (
    <>
      <button className="btn btn-quiet" onClick={openCustomerWindow}>
        <T k="customerScreen" />
      </button>
      <button className="btn btn-quiet" onClick={() => setPairing(true)}>
        <T k="tablet" />
      </button>
      {pairing && <PairDialog onClose={() => setPairing(false)} />}
    </>
  );
}

/** FR-29: shows a code and a QR code for the tablet, and whether a tablet is connected. */
function PairDialog({ onClose }: { onClose: () => void }) {
  const { tablet } = useCustomerScreen();
  const [code, setCode] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  // While this is open, check often, so the cashier sees the tablet connect.
  useEffect(() => {
    void refreshTabletStatus();
    const timer = setInterval(() => void refreshTabletStatus(), 2000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (tablet === 'connected') setCode(null);
  }, [tablet]);

  const link = code ? `${location.origin}/customer?pair=${code}` : '';
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Tablet">
      <div className="pair-dialog">
        <h2>
          <T k="pairTitle" />
        </h2>
        <p className="pair-status" data-testid="tablet-status">
          <span aria-hidden="true">{tablet === 'connected' ? '✓' : tablet === 'lost' ? '!' : '–'}</span>{' '}
          <T k={tablet === 'connected' ? 'tabletConnected' : tablet === 'lost' ? 'tabletNotConnected' : 'noTablet'} inline />
        </p>
        {code && (
          <div className="pair-code-box">
            <Qr text={link} label={`QR code: ${code}`} />
            <div>
              <div className="pair-code" data-testid="pair-code">
                {code}
              </div>
              <p>
                <T k="pairHelpRegister" />
              </p>
            </div>
          </div>
        )}
        <ErrorMessage error={error} />
        <div className="form-actions">
          <button
            className="btn btn-main"
            disabled={busy}
            onClick={() => run(async () => setCode((await startPairing()).code))}
          >
            <T k="pairButton" />
          </button>
          {tablet !== 'none' && (
            <button className="btn btn-quiet-light" disabled={busy} onClick={() => run(unpairTablet)}>
              <T k="unpair" />
            </button>
          )}
          <button className="btn btn-plain" onClick={onClose}>
            <T k="close" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** FR-28: the cashier sees when the customer screen is closed or not connected. Selling goes on. */
export function CustomerWarnings() {
  const { local, tablet } = useCustomerScreen();
  return (
    <>
      {local === 'lost' && (
        <span className="status status-offline" role="status" data-testid="customer-screen-warning">
          <span aria-hidden="true">!</span> <T k="customerScreenClosed" inline />
          <button className="btn btn-small" onClick={openCustomerWindow}>
            <T k="reopen" inline />
          </button>
          <button className="btn btn-small" aria-label="Hide" onClick={forgetLocalScreen}>
            ✕
          </button>
        </span>
      )}
      {tablet === 'lost' && (
        <span className="status status-offline" role="status" data-testid="tablet-warning">
          <span aria-hidden="true">!</span> <T k="tabletNotConnected" inline />
        </span>
      )}
    </>
  );
}
