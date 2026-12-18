/**
 * This device's identity and receipt counter, kept in the browser.
 * The same device always logs in as the same register, so its receipt numbers never clash with another's.
 */
const DEVICE_KEY = 'cafe-pos:device';

export function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

const counterKey = (shopId: string, code: string) => `cafe-pos:next-number:${shopId}:${code}`;

/** The next receipt number: whichever is higher, this device's count or the server's. */
export function nextReceiptNumber(shopId: string, code: string, serverNext: number): number {
  const local = Number(localStorage.getItem(counterKey(shopId, code)) ?? '0');
  return Math.max(local, serverNext, 1);
}

export function setNextReceiptNumber(shopId: string, code: string, next: number): void {
  localStorage.setItem(counterKey(shopId, code), String(next));
}

export type Paper = '58' | '80';
const PAPER_KEY = 'cafe-pos:paper';

export function paperWidth(): Paper {
  return localStorage.getItem(PAPER_KEY) === '58' ? '58' : '80';
}

export function setPaperWidth(p: Paper): void {
  localStorage.setItem(PAPER_KEY, p);
}
