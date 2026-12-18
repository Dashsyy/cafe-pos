import type { Currency } from '@cafe-pos/shared';

/**
 * KH-03: builds dynamic KHQR text (the EMVCo QR payment format used by Bakong and Cambodian banks).
 * The amount is inside the code. USD has 2 decimals; riel has none.
 * Each field is: 2-digit tag, 2-digit length, value. The last field is a CRC checksum.
 */
export interface KhqrInput {
  /** The Bakong account that receives the money, such as "shop@bank". */
  accountId: string;
  merchantName: string;
  merchantCity: string;
  /** Whole units: cents or riel. */
  amount: number;
  currency: Currency;
  /** Our reference, so the payment can be matched to its sale (KH-04). */
  billNumber: string;
  createdAt: Date;
  expiresAt: Date;
}

function field(tag: string, value: string): string {
  if (value.length > 99) throw new Error(`KHQR field ${tag} is too long`);
  return `${tag}${String(value.length).padStart(2, '0')}${value}`;
}

/** KHQR text allows plain letters only. Khmer names are left out; the bank shows its own name for the account. */
export function asciiOnly(text: string, max: number, fallback: string): string {
  const clean = text.replace(/[^\x20-\x7E]/g, '').trim().slice(0, max);
  return clean || fallback;
}

/** Formats whole cents or riel without floating point: 150 cents -> "1.50", 6200 riel -> "6200". */
export function khqrAmount(amount: number, currency: Currency): string {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Bad amount');
  if (currency === 'KHR') return String(amount);
  return `${Math.floor(amount / 100)}.${String(amount % 100).padStart(2, '0')}`;
}

/** CRC-16/CCITT-FALSE, as the EMV QR format asks. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function buildKhqr(input: KhqrInput): string {
  const body = [
    field('00', '01'), // format version
    field('01', '12'), // 12 = dynamic: made for one payment, with the amount
    field('29', field('00', input.accountId)),
    field('52', '5999'),
    field('53', input.currency === 'USD' ? '840' : '116'),
    field('54', khqrAmount(input.amount, input.currency)),
    field('58', 'KH'),
    field('59', asciiOnly(input.merchantName, 25, 'Cafe')),
    field('60', asciiOnly(input.merchantCity, 15, 'Phnom Penh')),
    field('62', field('01', input.billNumber)),
    field('99', field('00', String(input.createdAt.getTime())) + field('01', String(input.expiresAt.getTime()))),
  ].join('');
  const withCrcTag = `${body}6304`;
  return withCrcTag + crc16(withCrcTag);
}

/** Reads the fields back. Used by tests to check what a code contains. */
export function readKhqr(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < text.length; ) {
    const tag = text.slice(i, i + 2);
    const len = Number(text.slice(i + 2, i + 4));
    out[tag] = text.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}
