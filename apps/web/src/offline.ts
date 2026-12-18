import { scryptAsync } from '@noble/hashes/scrypt.js';
import type { NewSale, OfflinePin, Product, RegisterState, SaleRecord } from '@cafe-pos/shared';
import { api, ApiError } from './api.js';
import { sendShiftChanges } from './shift.js';
import { setWaiting } from './connection.js';

/**
 * NFR-04, NFR-05: what lets the register keep selling with no internet.
 * - A copy of the shop, staff list and menu, saved in this browser.
 * - Scrambled PINs, so staff can still switch with their PIN.
 * - An "outbox" of cash sales the server does not have yet. They are sent in order when the internet is back.
 *   Each sale keeps its own id, so sending one twice never makes two sales.
 */

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

// ---- Copies of server data ----

const STATE_KEY = 'cafe-pos:register-state';
const productsKey = (shopId: string) => `cafe-pos:products:${shopId}`;
const pinsKey = (shopId: string) => `cafe-pos:pins:${shopId}`;
const triesKey = (shopId: string) => `cafe-pos:pin-tries:${shopId}`;
/** Set when the person on the register changed while offline; the server does not know yet. */
const staffChangedKey = (shopId: string) => `cafe-pos:staff-changed-offline:${shopId}`;

export const savedState = () => read<RegisterState>(STATE_KEY);
export const saveState = (s: RegisterState) => write(STATE_KEY, s);

export const savedProducts = (shopId: string) => read<Product[]>(productsKey(shopId));
export const saveProducts = (shopId: string, list: Product[]) => write(productsKey(shopId), list);

export const staffChangedOffline = (shopId: string) => localStorage.getItem(staffChangedKey(shopId)) === '1';
export function setStaffChangedOffline(shopId: string, changed: boolean) {
  if (changed) localStorage.setItem(staffChangedKey(shopId), '1');
  else localStorage.removeItem(staffChangedKey(shopId));
}

/** Gets the latest scrambled PINs while online. Failing is fine: the last copy stays. */
export async function refreshPins(shopId: string): Promise<void> {
  try {
    write(pinsKey(shopId), await api<OfflinePin[]>('GET', '/api/register/offline-pins'));
  } catch {
    // Keep the copy we have.
  }
}

/** Removes this shop's saved copies when the register logs out. Waiting sales are never removed. */
export function forgetShop(shopId: string) {
  for (const key of [STATE_KEY, productsKey(shopId), pinsKey(shopId), triesKey(shopId), staffChangedKey(shopId)]) {
    localStorage.removeItem(key);
  }
}

// ---- PIN check with no internet ----

const PIN_MAX_TRIES = 5;
const PIN_LOCK_MS = 5 * 60 * 1000;

function fromBase64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

/** Checks a PIN against its scrambled copy (scrypt, the same as the server). */
export async function pinMatches(pin: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, key] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !key) return false;
  const expected = fromBase64(key);
  const actual = await scryptAsync(pin, fromBase64(salt), { N: Number(n), r: Number(r), p: Number(p), dkLen: expected.length });
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected[i]! ^ actual[i]!;
  return diff === 0;
}

/**
 * The same rule as the server (NFR-09): 5 wrong PINs lock that person on this register for 5 minutes.
 * Throws the same errors as the server, so the PIN pad shows the same messages.
 */
export async function checkPinOffline(shopId: string, staffId: string, pin: string, now = Date.now()): Promise<void> {
  const pins = read<OfflinePin[]>(pinsKey(shopId)) ?? [];
  const saved = pins.find((p) => p.staffId === staffId);
  if (!saved) throw new ApiError(0, { error: 'offline_pin_unknown' });

  const tries = read<Record<string, { fails: number; lockedUntil: number }>>(triesKey(shopId)) ?? {};
  const mine = tries[staffId] ?? { fails: 0, lockedUntil: 0 };
  if (mine.lockedUntil > now) {
    throw new ApiError(423, { error: 'pin_locked', retryAfterSeconds: Math.ceil((mine.lockedUntil - now) / 1000) });
  }
  if (await pinMatches(pin, saved.pinHash)) {
    delete tries[staffId];
    write(triesKey(shopId), tries);
    return;
  }
  const fails = mine.fails + 1;
  if (fails >= PIN_MAX_TRIES) {
    tries[staffId] = { fails: 0, lockedUntil: now + PIN_LOCK_MS };
    write(triesKey(shopId), tries);
    throw new ApiError(423, { error: 'pin_locked', retryAfterSeconds: PIN_LOCK_MS / 1000 });
  }
  tries[staffId] = { fails, lockedUntil: 0 };
  write(triesKey(shopId), tries);
  throw new ApiError(401, { error: 'wrong_pin', attemptsLeft: PIN_MAX_TRIES - fails });
}

// ---- Sales waiting to be sent ----

export interface WaitingSale {
  sale: NewSale;
  /** The receipt as printed, for reprints until the server has the sale. */
  record: SaleRecord;
  /** The server refused it (an error code). It stays here until someone tries again. */
  problem: string | null;
}

const outboxKey = (shopId: string) => `cafe-pos:outbox:${shopId}`;

export const waitingSales = (shopId: string) => read<WaitingSale[]>(outboxKey(shopId)) ?? [];

function saveOutbox(shopId: string, items: WaitingSale[]) {
  write(outboxKey(shopId), items);
  updateCounts(shopId);
}

export function updateCounts(shopId: string) {
  const items = waitingSales(shopId);
  setWaiting(items.length, items.filter((i) => i.problem).length);
}

/** Saves a sale on this register. It is written before the receipt shows, so it cannot be lost. */
export function queueSale(shopId: string, item: Omit<WaitingSale, 'problem'>) {
  const items = waitingSales(shopId).filter((i) => i.sale.id !== item.sale.id);
  saveOutbox(shopId, [...items, { ...item, problem: null }]);
}

/** Sends a refused sale again, for example after the owner fixed a setting. */
export function retrySale(shopId: string, saleId: string) {
  saveOutbox(
    shopId,
    waitingSales(shopId).map((i) => (i.sale.id === saleId ? { ...i, problem: null } : i)),
  );
}

let sending: Promise<void> | null = null;

/**
 * Sends waiting sales, oldest first. Stops at the first network problem and tries again later.
 * A sale the server refuses is kept and marked, and the rest still go.
 */
export function sendWaitingSales(shopId: string): Promise<void> {
  if (sending) return sending;
  const run = (async () => {
    // Wait one step, so `sending` is set before any work can finish.
    await Promise.resolve();
    try {
      // A shift opened offline goes first, so the sales after it have their shift (FR-30).
      if (!(await sendShiftChanges(shopId))) return;
      for (const item of waitingSales(shopId)) {
        if (item.problem) continue;
        try {
          await api<SaleRecord>('POST', '/api/sales', item.sale);
          saveOutbox(
            shopId,
            waitingSales(shopId).filter((i) => i.sale.id !== item.sale.id),
          );
        } catch (e) {
          if (!(e instanceof ApiError)) throw e;
          // No internet, logged out, or a server fault: try again later.
          if (e.status === 0 || e.status === 401 || e.status >= 500) return;
          saveOutbox(
            shopId,
            waitingSales(shopId).map((i) => (i.sale.id === item.sale.id ? { ...i, problem: e.body.error } : i)),
          );
        }
      }
    } finally {
      sending = null;
    }
  })();
  sending = run;
  return run;
}
