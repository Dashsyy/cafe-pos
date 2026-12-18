import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type CodePurpose = 'verify_email' | 'reset_password';

/**
 * Sends one-time codes to owners. For now nothing is really sent.
 * A real email service will be added behind this same interface.
 * Its key will come from an environment setting, never from the code.
 */
export interface MessageSender {
  sendCode(email: string, purpose: CodePurpose, code: string): Promise<void>;
}

/** Prints the code in the server log, and can also write it to a file (used by browser tests). */
export class LogMessageSender implements MessageSender {
  constructor(
    private readonly log: (msg: string) => void,
    private readonly outboxFile?: string,
  ) {}

  async sendCode(email: string, purpose: CodePurpose, code: string): Promise<void> {
    this.log(`[email not really sent] to ${email}: ${purpose} code ${code}`);
    if (this.outboxFile) {
      mkdirSync(dirname(this.outboxFile), { recursive: true });
      appendFileSync(this.outboxFile, JSON.stringify({ email, purpose, code, at: new Date().toISOString() }) + '\n');
    }
  }
}

/** Keeps codes in memory, for tests. */
export class MemoryMessageSender implements MessageSender {
  readonly sent: { email: string; purpose: CodePurpose; code: string }[] = [];

  async sendCode(email: string, purpose: CodePurpose, code: string): Promise<void> {
    this.sent.push({ email, purpose, code });
  }

  lastCode(email: string, purpose: CodePurpose): string {
    const found = this.sent.filter((m) => m.email === email && m.purpose === purpose).at(-1);
    if (!found) throw new Error(`No ${purpose} code sent to ${email}`);
    return found.code;
  }
}
