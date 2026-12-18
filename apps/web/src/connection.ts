import { useSyncExternalStore } from 'react';

/**
 * NFR-04: whether the server can be reached right now, and how many sales are waiting to be sent.
 * Every request to the server updates this, so the screen always shows the real state.
 */
export interface ConnectionState {
  online: boolean;
  /** Sales saved on this register that the server does not have yet. */
  waiting: number;
  /** Waiting sales the server refused, which need someone to look. */
  problems: number;
}

let state: ConnectionState = { online: globalThis.navigator?.onLine !== false, waiting: 0, problems: 0 };
const listeners = new Set<() => void>();

function set(change: Partial<ConnectionState>) {
  const next = { ...state, ...change };
  if (next.online === state.online && next.waiting === state.waiting && next.problems === state.problems) return;
  state = next;
  for (const l of listeners) l();
}

export const setOnline = (online: boolean) => set({ online });
export const setWaiting = (waiting: number, problems: number) => set({ waiting, problems });
export const connection = () => state;

export function onConnectionChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useConnection(): ConnectionState {
  return useSyncExternalStore(onConnectionChange, connection);
}

globalThis.window?.addEventListener('offline', () => setOnline(false));
