import { useSyncExternalStore } from 'react';
import {
  addCash,
  expectedCash,
  noCash,
  subtractCash,
  type CashAmount,
  type CloseShift,
  type OpenShift,
  type ShiftReport,
} from '@cafe-pos/shared';
import { api, ApiError } from './api.js';

/**
 * FR-30: the shift open on this register, kept on the device so selling and closing work without internet.
 * `drawer` is this register's own running count of cash in and out since the shift opened. It is used only
 * when closing offline; online, the server works it out from the saved sales.
 */
export interface LocalShift {
  id: string;
  openedAt: string;
  openedBy: string;
  start: CashAmount;
  drawer: CashAmount;
}

/** A shift opened or closed without internet, to send later. Sent before waiting sales. */
export type ShiftChange = { kind: 'open'; body: OpenShift } | { kind: 'close'; id: string; body: CloseShift };

const shiftKey = (shopId: string) => `cafe-pos:shift:${shopId}`;
const changesKey = (shopId: string) => `cafe-pos:shift-outbox:${shopId}`;

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
const cache = new Map<string, LocalShift | null>();

function notify() {
  cache.clear();
  for (const l of listeners) l();
}

export function currentShift(shopId: string): LocalShift | null {
  if (!cache.has(shopId)) cache.set(shopId, read<LocalShift>(shiftKey(shopId)));
  return cache.get(shopId)!;
}

function setShift(shopId: string, shift: LocalShift | null) {
  if (shift) localStorage.setItem(shiftKey(shopId), JSON.stringify(shift));
  else localStorage.removeItem(shiftKey(shopId));
  notify();
}

export function useShift(shopId: string): LocalShift | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => currentShift(shopId),
  );
}

export const waitingShiftChanges = (shopId: string) => read<ShiftChange[]>(changesKey(shopId)) ?? [];

function saveChanges(shopId: string, items: ShiftChange[]) {
  localStorage.setItem(changesKey(shopId), JSON.stringify(items));
}

/** Cash that went into (positive) or out of (negative) this register's drawer during the open shift. */
export function addToDrawer(shopId: string, cash: CashAmount) {
  const shift = currentShift(shopId);
  if (shift) setShift(shopId, { ...shift, drawer: addCash(shift.drawer, cash) });
}

export function takeFromDrawer(shopId: string, cash: CashAmount) {
  addToDrawer(shopId, subtractCash(noCash, cash));
}

/** What this register expects in the drawer, from its own count. Used only offline. */
export function localExpected(shift: LocalShift): CashAmount {
  return expectedCash(shift.start, shift.drawer, noCash);
}

export async function openShift(shopId: string, staff: { id: string; name: string }, start: CashAmount, online: boolean) {
  const body: OpenShift = { id: crypto.randomUUID(), staffId: staff.id, openedAt: new Date().toISOString(), start, offline: false };
  // Something from before is still waiting: send this after it, in order.
  if (!online || waitingShiftChanges(shopId).length > 0) {
    queueOpen(shopId, body, staff.name);
    return;
  }
  try {
    const report = await api<ShiftReport>('POST', '/api/shifts', body);
    setShift(shopId, { id: report.id, openedAt: report.openedAt, openedBy: report.openedBy, start, drawer: noCash });
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 0)) throw e;
    queueOpen(shopId, body, staff.name);
  }
}

function queueOpen(shopId: string, body: OpenShift, name: string) {
  const offline = { ...body, offline: true };
  saveChanges(shopId, [...waitingShiftChanges(shopId), { kind: 'open', body: offline }]);
  setShift(shopId, { id: body.id, openedAt: body.openedAt, openedBy: name, start: body.start, drawer: noCash });
}

/** Closing offline: saved here, sent later. The shift is over on this register at once. */
export function closeShiftOffline(shopId: string, id: string, body: CloseShift) {
  saveChanges(shopId, [...waitingShiftChanges(shopId), { kind: 'close', id, body: { ...body, offline: true } }]);
  setShift(shopId, null);
}

export function shiftClosed(shopId: string) {
  setShift(shopId, null);
}

/**
 * The server's open shift, when online and nothing is waiting. The register follows it,
 * for example after its storage was cleared. The drawer count is then unknown, so it starts from zero.
 */
export async function syncShift(shopId: string) {
  if (waitingShiftChanges(shopId).length > 0) return;
  const { shift } = await api<{ shift: ShiftReport | null }>('GET', '/api/shifts/current');
  const local = currentShift(shopId);
  if (!shift) {
    if (local) setShift(shopId, null);
    return;
  }
  if (local?.id !== shift.id) {
    setShift(shopId, { id: shift.id, openedAt: shift.openedAt, openedBy: shift.openedBy, start: shift.start, drawer: shift.cashSales ?? noCash });
  }
}

/** Sends waiting shift changes, oldest first. Returns false if something is still waiting. */
export async function sendShiftChanges(shopId: string): Promise<boolean> {
  for (const item of waitingShiftChanges(shopId)) {
    try {
      if (item.kind === 'open') await api('POST', '/api/shifts', item.body);
      else await api('POST', `/api/shifts/${item.id}/close`, item.body);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      // No internet or a server fault: try later. Anything else cannot be fixed by trying again.
      if (e.status === 0 || e.status === 401 || e.status >= 500) return false;
    }
    saveChanges(
      shopId,
      waitingShiftChanges(shopId).filter((i) => i !== item && JSON.stringify(i) !== JSON.stringify(item)),
    );
  }
  return true;
}
