import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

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

export function uniqueEmail() {
  return `owner-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

export async function signUp(page: Page, email: string, openShift = true) {
  await page.goto('/');
  await page.getByRole('button', { name: /Sign up a new shop/ }).click();
  await page.getByLabel(/Email/).fill(email);
  await page.getByLabel(/Password/).fill('password123');
  await page.getByLabel(/Shop name/).fill('Green Cup');
  await page.getByLabel(/Your name/).fill('Dara');
  await page.getByLabel(/PIN/).fill('1234');
  await page.getByRole('button', { name: /Sign up a new shop/ }).click();

  await expect(page.getByText(/We sent a code to/)).toBeVisible();
  await page.getByLabel(/6-digit code/).fill(await lastCode(email, 'verify_email'));
  await page.getByRole('button', { name: /Verify/ }).click();
  // Wait until the register is logged in, so later requests carry the login cookie.
  await expect(page.getByTestId('current-staff')).toBeVisible();
  if (openShift) await openShiftWith(page);
}

/** FR-30: the first thing on a new register is counting the drawer. */
export async function openShiftWith(page: Page, dollars = '', riel = '') {
  await page.getByLabel(/Dollars in the drawer/).fill(dollars);
  await page.getByLabel(/Riel in the drawer/).fill(riel);
  await page.getByRole('button', { name: /Open shift/ }).click();
  await expect(page.getByRole('region', { name: 'Menu' })).toBeVisible();
}


/** Adds a Latte (with Size and Extras) and a Lime juice through the API, then reloads. */
export async function addSampleMenu(page: Page) {
  await page.evaluate(async () => {
    const post = (body: object) =>
      fetch('/api/products', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    await post({
      nameKm: 'កាហ្វេឡាតេ',
      nameEn: 'Latte',
      category: 'coffee',
      price: 250,
      optionGroups: [
        {
          nameKm: 'ទំហំ',
          nameEn: 'Size',
          kind: 'one',
          options: [
            { nameKm: 'តូច', nameEn: 'Small', priceDelta: 0 },
            { nameKm: 'ធំ', nameEn: 'Large', priceDelta: 50 },
          ],
        },
        { nameKm: 'បន្ថែម', nameEn: 'Extras', kind: 'many', options: [{ nameKm: 'កាហ្វេបន្ថែម', nameEn: 'Extra shot', priceDelta: 50 }] },
      ],
    });
    await post({ nameKm: 'ទឹកក្រូចឆ្មា', nameEn: 'Lime juice', category: 'fruit', price: 150, optionGroups: [] });
  });
  await page.reload();
}

