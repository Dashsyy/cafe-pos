import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';

const OUTBOX = '.data/e2e-outbox.jsonl';

/** Reads the newest code the test server "emailed" to this address. */
export async function lastCode(email: string, purpose: 'verify_email' | 'reset_password'): Promise<string> {
  let code = '';
  await expect
    .poll(() => {
      let lines: string[] = [];
      try {
        lines = readFileSync(OUTBOX, 'utf8').trim().split('\n');
      } catch {
        return '';
      }
      const found = lines
        .filter(Boolean)
        .map((l) => JSON.parse(l) as { email: string; purpose: string; code: string })
        .filter((m) => m.email === email && m.purpose === purpose)
        .at(-1);
      code = found?.code ?? '';
      return code;
    })
    .toMatch(/^\d{6}$/);
  return code;
}
