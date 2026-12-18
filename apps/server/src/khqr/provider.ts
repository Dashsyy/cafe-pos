import type { Currency } from '@cafe-pos/shared';

/**
 * The one place a KHQR provider plugs in (FR-17). The provider is not chosen yet (ABA PayWay or Bakong directly),
 * so a fake one is used until then. A real provider implements this same interface; nothing else changes.
 */
export interface ProviderPayment {
  /** The provider's id for this money transfer. Used so the same payment never counts twice. */
  transactionId: string;
  providerRef: string;
  /** Whole units: cents or riel. */
  amount: number;
  currency: Currency;
  paidAt: Date;
}

export interface KhqrProvider {
  readonly name: string;
  /** True for the fake provider: nobody can really pay, and the screen says so. */
  readonly test: boolean;
  /** Makes a QR code for one payment of the exact amount (KH-03). */
  createQr(input: {
    reference: string;
    amount: number;
    currency: Currency;
    merchantName: string;
    createdAt: Date;
    expiresAt: Date;
  }): Promise<{ providerRef: string; qr: string }>;
  /**
   * Asks the provider which payments it has received for this QR.
   * A sale is marked paid only from this answer, never from a message alone.
   */
  paymentsFor(providerRef: string): Promise<ProviderPayment[]>;
  /**
   * Checks that a payment message really came from the provider (for example by its signature).
   * Returns which QR it is about, or null if it is not genuine.
   */
  readMessage(headers: Record<string, string | string[] | undefined>, rawBody: string): { providerRef: string } | null;
}
