import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Currency } from '@cafe-pos/shared';
import { buildKhqr } from './format.js';
import type { KhqrProvider, ProviderPayment } from './provider.js';

export const FAKE_SIGNATURE_HEADER = 'x-fake-khqr-signature';

/**
 * A pretend KHQR provider for building and testing (FR-17). It makes real-format KHQR codes
 * for a test account nobody can pay. "Paying" is done with simulatePayment, which also signs a
 * payment message like a real provider would.
 */
export class FakeKhqrProvider implements KhqrProvider {
  readonly name = 'fake';
  readonly test = true;
  private qrs = new Map<string, { amount: number; currency: Currency; payments: ProviderPayment[] }>();

  /** The signing secret is made fresh each time the server starts. It is never stored in the code. */
  constructor(private readonly secret: Buffer = randomBytes(32)) {}

  async createQr(input: { reference: string; amount: number; currency: Currency; merchantName: string; createdAt: Date; expiresAt: Date }) {
    const providerRef = `fake-${randomUUID()}`;
    this.qrs.set(providerRef, { amount: input.amount, currency: input.currency, payments: [] });
    const qr = buildKhqr({
      accountId: 'test@fakebank',
      merchantName: input.merchantName,
      merchantCity: 'Phnom Penh',
      amount: input.amount,
      currency: input.currency,
      billNumber: input.reference,
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
    });
    return { providerRef, qr };
  }

  async paymentsFor(providerRef: string): Promise<ProviderPayment[]> {
    return [...(this.qrs.get(providerRef)?.payments ?? [])];
  }

  sign(body: string): string {
    return createHmac('sha256', this.secret).update(body).digest('hex');
  }

  readMessage(headers: Record<string, string | string[] | undefined>, rawBody: string) {
    const given = headers[FAKE_SIGNATURE_HEADER];
    if (typeof given !== 'string' || !/^[0-9a-f]{64}$/.test(given)) return null;
    if (!timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(this.sign(rawBody), 'hex'))) return null;
    try {
      const { providerRef } = JSON.parse(rawBody) as { providerRef?: unknown };
      return typeof providerRef === 'string' ? { providerRef } : null;
    } catch {
      return null;
    }
  }

  /** A customer pays (by default the exact amount). Returns the signed message the provider would send. */
  simulatePayment(providerRef: string, amount?: number, at = new Date()): { body: string; signature: string } {
    const qr = this.qrs.get(providerRef);
    if (!qr) throw new Error('Unknown QR');
    qr.payments.push({ transactionId: `fake-tx-${randomUUID()}`, providerRef, amount: amount ?? qr.amount, currency: qr.currency, paidAt: at });
    const body = JSON.stringify({ providerRef });
    return { body, signature: this.sign(body) };
  }
}
