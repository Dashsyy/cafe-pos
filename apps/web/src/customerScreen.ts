import { useSyncExternalStore } from 'react';
import { idleView, type CustomerShop, type CustomerView } from '@cafe-pos/shared';
import { api } from './api.js';

/**
 * The register's side of the customer screen (FR-22 to FR-25, FR-28, FR-29).
 * - Second monitor: a window on this computer. It gets the order through a BroadcastChannel,
 *   which works without internet.
 * - Paired tablet or phone: the order goes through the server, so both need internet.
 * The customer screen only shows. Selling never waits for it.
 */
export const CHANNEL = 'cafe-pos:customer-screen';

export type CustomerMessage = { type: 'view'; view: CustomerView } | { type: 'hello' } | { type: 'alive' } | { type: 'bye' };

export interface CustomerScreenState {
  /** The second-monitor window: not used, open, or closed or stuck. */
  local: 'none' | 'open' | 'lost';
  /** The paired tablet: none paired, listening, or not listening. */
  tablet: 'none' | 'connected' | 'lost';
}

/** How long the window may be silent before the cashier is warned. It says "alive" every 2 seconds. */
const LOCAL_SILENCE_MS = 5000;
const HEARTBEAT_MS = 3000;
/** FR-25: the thank-you screen shows for 5 seconds. */
export const THANKS_MS = 5000;

let state: CustomerScreenState = { local: 'none', tablet: 'none' };
const listeners = new Set<() => void>();
function set(next: CustomerScreenState) {
  if (next.local === state.local && next.tablet === state.tablet) return;
  state = next;
  for (const l of listeners) l();
}

let shop: CustomerShop | null = null;
let current: CustomerView | null = null;
let channel: BroadcastChannel | null = null;
let localSeen = false;
let localAliveAt = 0;
let paired = false;
let tabletConnected = false;
let thanksTimer: ReturnType<typeof setTimeout> | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
/** While a pairing code is valid, check for the new tablet at every heartbeat. */
let pairingUntil = 0;

function updateState() {
  const local = !localSeen ? 'none' : Date.now() - localAliveAt < LOCAL_SILENCE_MS ? 'open' : 'lost';
  set({ local, tablet: !paired ? 'none' : tabletConnected ? 'connected' : 'lost' });
}

function broadcast() {
  if (current) channel?.postMessage({ type: 'view', view: current } satisfies CustomerMessage);
}

async function push() {
  if (!paired || !current) return;
  try {
    const s = await api<{ paired: boolean; connected: boolean }>('PUT', '/api/display/view', current);
    paired = s.paired;
    if (paired) pairingUntil = 0;
    tabletConnected = s.connected;
  } catch {
    // No internet: the tablet cannot get the order now. Selling goes on.
    tabletConnected = false;
  }
  updateState();
}

function schedulePush() {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void push(), 150);
}

function setView(view: CustomerView) {
  current = view;
  broadcast();
  schedulePush();
}

/** Asks the server whether a tablet is paired with this register. */
export async function refreshTabletStatus() {
  try {
    const s = await api<{ paired: boolean; connected: boolean }>('GET', '/api/display/status');
    paired = s.paired;
    tabletConnected = s.connected;
    if (paired) await push();
  } catch {
    tabletConnected = false;
  }
  updateState();
}

/** Starts when the register opens. Returns a function that stops it. */
export function startCustomerScreen(s: CustomerShop): () => void {
  shop = s;
  if (!current || current.shopName !== s.name) current = idleView(s);
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e: MessageEvent<CustomerMessage>) => {
    const msg = e.data;
    if (msg.type === 'hello' || msg.type === 'alive') {
      localSeen = true;
      localAliveAt = Date.now();
      if (msg.type === 'hello') broadcast();
    } else if (msg.type === 'bye') {
      localAliveAt = 0;
    }
    updateState();
  };
  broadcast();
  void refreshTabletStatus();
  let beat = 0;
  const heartbeat = setInterval(() => {
    updateState();
    // Send the order again now and then, so a tablet or a restarted server catches up (FR-28).
    if (paired) void push();
    else if (Date.now() < pairingUntil || ++beat % 5 === 0) void refreshTabletStatus();
  }, HEARTBEAT_MS);
  return () => {
    clearInterval(heartbeat);
    channel?.close();
    channel = null;
  };
}

/** Shows the order as it is now. While the thank-you screen is up, an empty order waits for it. */
export function showOnCustomerScreen(view: CustomerView) {
  if (thanksTimer) {
    if (view.stage === 'idle') return;
    clearTimeout(thanksTimer);
    thanksTimer = null;
  }
  setView(view);
}

/** FR-25: thank you, then the idle screen after 5 seconds. */
export function thankCustomer(view: CustomerView) {
  if (thanksTimer) clearTimeout(thanksTimer);
  setView({ ...view, stage: 'thanks' });
  thanksTimer = setTimeout(() => {
    thanksTimer = null;
    if (shop) setView(idleView(shop));
  }, THANKS_MS);
}

/** FR-22: one button opens the customer screen, on the second monitor when the browser allows. */
export function openCustomerWindow() {
  const w = window.open('/customer?screen=local', 'cafe-pos-customer', 'popup,width=1024,height=768');
  localSeen = true;
  localAliveAt = Date.now();
  updateState();
  if (w) void moveToOtherScreen(w);
}

/** Chrome and Edge can tell us about a second monitor (Window Management). Others: staff drag the window across. */
async function moveToOtherScreen(w: Window) {
  const getScreens = (window as unknown as { getScreenDetails?: () => Promise<ScreenDetailsLike> }).getScreenDetails;
  if (!getScreens) return;
  try {
    const details = await getScreens.call(window);
    const other = details.screens.find((s) => s !== details.currentScreen);
    if (!other) return;
    w.moveTo(other.availLeft, other.availTop);
    w.resizeTo(other.availWidth, other.availHeight);
  } catch {
    // Not allowed: the window stays where it opened.
  }
}

interface ScreenDetailsLike {
  screens: { availLeft: number; availTop: number; availWidth: number; availHeight: number }[];
  currentScreen: unknown;
}

/** The cashier closes the warning: the second monitor is not used for now. */
export function forgetLocalScreen() {
  localSeen = false;
  updateState();
}

export async function startPairing(): Promise<{ code: string; expiresAt: string }> {
  const result = await api<{ code: string; expiresAt: string }>('POST', '/api/display/pairing');
  pairingUntil = new Date(result.expiresAt).getTime();
  return result;
}

export async function unpairTablet() {
  const s = await api<{ paired: boolean; connected: boolean }>('POST', '/api/display/unpair');
  paired = s.paired;
  tabletConnected = s.connected;
  updateState();
}

export function useCustomerScreen(): CustomerScreenState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
