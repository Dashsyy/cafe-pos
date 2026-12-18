import { expect, test, type Page } from '@playwright/test';
import { lastCode } from './outbox.js';

function uniqueEmail() {
  return `owner-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

async function signUp(page: Page, email: string) {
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
}

async function typePin(page: Page, name: string, pin: string) {
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.getByLabel('PIN').fill(pin);
  await page.getByRole('button', { name: /OK/ }).click();
}

test('owner signs up, adds a cashier, and the cashier switches in with a PIN (FR-01 to FR-04)', async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);

  // After verifying, the owner is signed in on this register.
  await expect(page.getByTestId('current-staff')).toContainText('Dara');
  await expect(page.getByTestId('current-staff')).toContainText('Owner');

  // FR-02: add a cashier.
  await page.getByRole('button', { name: /Staff/ }).first().click();
  await page.getByRole('button', { name: /Add staff/ }).click();
  await page.getByLabel(/Name/).fill('Sreyneang');
  await page.getByLabel(/PIN/).fill('5678');
  await page.getByRole('button', { name: /Save/ }).click();
  await expect(page.getByTestId('staff-row').filter({ hasText: 'Sreyneang' })).toContainText('Cashier');

  // FR-03: switch staff. A wrong PIN says how many tries are left.
  await page.getByRole('button', { name: /Switch staff/ }).click();
  await expect(page.getByText('Who is using this register?')).toBeVisible();
  await typePin(page, 'Sreyneang', '0000');
  await expect(page.getByRole('alert')).toContainText('Wrong PIN. 4 tries left.');
  await page.getByLabel('PIN').fill('5678');
  await page.getByRole('button', { name: /OK/ }).click();
  await expect(page.getByTestId('current-staff')).toContainText('Sreyneang');

  // FR-04: a cashier has no Staff or Log out buttons.
  await expect(page.getByRole('button', { name: /^.*Staff$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Log out/ })).toHaveCount(0);

  // The register is remembered after a reload.
  await page.reload();
  await expect(page.getByTestId('current-staff')).toContainText('Sreyneang');

  // The owner logs the register out; logging in again shows the PIN pad.
  await page.getByRole('button', { name: /Switch staff/ }).click();
  await typePin(page, 'Dara', '1234');
  await page.getByRole('button', { name: /Log out/ }).click();
  await expect(page.getByText('Log in this register')).toBeVisible();
  await page.getByLabel(/Email/).fill(email);
  await page.getByLabel(/Password/).fill('password123');
  await page.getByRole('button', { name: /Log in/ }).click();
  await expect(page.getByText('Who is using this register?')).toBeVisible();
});

test('owner resets a forgotten password', async ({ page }) => {
  const email = uniqueEmail();
  await signUp(page, email);
  await page.getByRole('button', { name: /Log out/ }).click();

  await page.getByRole('button', { name: /Forgot password/ }).click();
  await page.getByLabel(/Email/).fill(email);
  await page.getByRole('button', { name: /Send code/ }).click();
  await page.getByLabel(/6-digit code/).fill(await lastCode(email, 'reset_password'));
  await page.getByLabel(/New password/).fill('a-new-password');
  await page.getByRole('button', { name: /Set new password/ }).click();
  await expect(page.getByRole('status')).toContainText('Password changed');

  await page.getByLabel(/Email/).fill(email);
  await page.getByLabel(/Password/).fill('a-new-password');
  await page.getByRole('button', { name: /Log in/ }).click();
  await expect(page.getByText('Who is using this register?')).toBeVisible();
});

test('the page uses the Kantumruy Pro font', async ({ page }) => {
  await page.goto('/');
  const font = await page.locator('body').evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font).toContain('Kantumruy Pro');
});
