import { expect, test, type Page } from '@playwright/test';
import { addSampleMenu, signUp, uniqueEmail } from './helpers.js';

const menu = (page: Page) => page.getByRole('region', { name: 'Menu' });

async function addLargeLatte(page: Page) {
  await menu(page).getByRole('button', { name: /Latte/ }).click();
  await page.getByRole('dialog').getByRole('radio', { name: /Large/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Add to order/ }).click();
}

test('second monitor: live order, payment, thank you, and a warning when closed (FR-22 to FR-25, FR-27, FR-28)', async ({ page, context }) => {
  await signUp(page, uniqueEmail());
  await addSampleMenu(page);

  // FR-22: one button opens it.
  const opening = page.waitForEvent('popup');
  await page.getByRole('button', { name: /Customer screen/ }).click();
  const cs = await opening;
  await expect(cs.getByTestId('customer-screen')).toHaveAttribute('data-stage', 'idle');
  await expect(cs.getByTestId('customer-screen')).toContainText('Green Cup');

  // FR-23: items, options and totals appear as the cashier works.
  await addLargeLatte(page);
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  // A staff note and a discount reason are added; the customer must not see them (FR-27).
  await page.getByTestId('order-line').first().getByRole('button').first().click();
  await page.getByLabel(/Note/).fill('SECRET note for the barista');
  await page.getByRole('button', { name: /^.*Done$/ }).click();
  await page.getByRole('button', { name: /Discount whole sale/ }).click();
  await page.getByLabel(/Percent/).fill('10');
  await page.getByLabel(/Reason/).fill('SECRET reason');
  await page.getByRole('button', { name: /^.*Apply$/ }).click();

  const lines = cs.getByTestId('customer-line');
  await expect(lines).toHaveCount(2);
  await expect(lines.first()).toContainText('Latte');
  await expect(lines.first()).toContainText('Large');
  await expect(cs.getByTestId('customer-total')).toContainText('$4.05'); // 4.50 - 10%
  await expect(cs.getByTestId('customer-screen')).not.toContainText('SECRET');
  await expect(cs.getByTestId('customer-screen')).not.toContainText('Dara');
  // A higher line total gets a taller layer.
  const latteBox = await lines.nth(0).boundingBox();
  const limeBox = await lines.nth(1).boundingBox();
  expect(latteBox!.height).toBeGreaterThan(limeBox!.height);

  // FR-24: cash received and change while paying.
  await page.getByRole('button', { name: /^.*Cash$/ }).click();
  await page.getByRole('dialog', { name: 'Cash payment' }).getByLabel(/Dollars received/).fill('5');
  await expect(cs.getByTestId('customer-paying')).toContainText('$5.00');
  await expect(cs.getByTestId('customer-paying')).toContainText('Change');
  await page.getByRole('dialog', { name: 'Cash payment' }).getByRole('button', { name: /Complete sale/ }).click();

  // FR-25: thank you, then back to idle after 5 seconds.
  await expect(cs.getByTestId('customer-thanks')).toBeVisible();
  await expect(cs.getByTestId('customer-screen')).toHaveAttribute('data-stage', 'idle', { timeout: 8000 });
  await page.getByRole('button', { name: /New sale/ }).click();

  // FR-28: closing it warns the cashier, selling goes on, and reopening brings back the order.
  await cs.close();
  await expect(page.getByTestId('customer-screen-warning')).toContainText('Customer screen closed', { timeout: 10_000 });
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  const reopening = page.waitForEvent('popup');
  await page.getByTestId('customer-screen-warning').getByRole('button', { name: /Open again/ }).click();
  const cs2 = await reopening;
  await expect(cs2.getByTestId('customer-line')).toHaveCount(1);
  await expect(page.getByTestId('customer-screen-warning')).toHaveCount(0);

  // It keeps working with no internet.
  await context.setOffline(true);
  await addLargeLatte(page);
  await expect(cs2.getByTestId('customer-line')).toHaveCount(2);
});

test('paired tablet: pair once by code, live order, reconnects, one tablet per register (FR-28, FR-29)', async ({ page, browser }) => {
  const baseURL = test.info().project.use.baseURL;
  await signUp(page, uniqueEmail());
  await addSampleMenu(page);

  const tabletContext = await browser.newContext({ baseURL });
  const tablet = await tabletContext.newPage();
  await tablet.goto('/customer');
  await expect(tablet.getByText('Type the code shown on the register')).toBeVisible();

  // The register shows a code and a QR code.
  await page.getByRole('button', { name: /^.*Tablet$/ }).click();
  await page.getByRole('dialog', { name: 'Tablet' }).getByRole('button', { name: /^.*Pair$/ }).click();
  const code = (await page.getByTestId('pair-code').textContent())!.trim();
  await expect(page.getByRole('img', { name: `QR code: ${code}` })).toBeVisible();

  // The cashier may close this window before the tablet pairs; the register still finds the tablet.
  await page.getByRole('dialog', { name: 'Tablet' }).getByRole('button', { name: /Close/ }).click();
  await tablet.getByLabel(/Code/).fill(code);
  await tablet.getByRole('button', { name: /^.*Pair$/ }).click();
  await expect(tablet.getByTestId('customer-screen')).toContainText('Green Cup');

  await addLargeLatte(page);
  await expect(tablet.getByTestId('customer-line')).toHaveCount(1);
  await page.getByRole('button', { name: /^.*Tablet$/ }).click();
  await expect(page.getByTestId('tablet-status')).toContainText('Tablet connected');
  await page.getByRole('dialog', { name: 'Tablet' }).getByRole('button', { name: /Close/ }).click();
  await expect(tablet.getByTestId('customer-line')).toContainText('Large');

  // Reconnects by itself, and gets the current order back.
  await tablet.reload();
  await expect(tablet.getByTestId('customer-line')).toHaveCount(1);

  // A second tablet pairs through the QR link. The first one stops and asks for a code again.
  await page.getByRole('button', { name: /^.*Tablet$/ }).click();
  await page.getByRole('dialog', { name: 'Tablet' }).getByRole('button', { name: /^.*Pair$/ }).click();
  const code2 = (await page.getByTestId('pair-code').textContent())!.trim();
  await page.getByRole('dialog', { name: 'Tablet' }).getByRole('button', { name: /Close/ }).click();
  const phoneContext = await browser.newContext({ baseURL });
  const phone = await phoneContext.newPage();
  await phone.goto(`/customer?pair=${code2}`);
  await expect(phone.getByTestId('customer-line')).toHaveCount(1);
  await expect(tablet.getByText('Type the code shown on the register')).toBeVisible({ timeout: 15_000 });

  // FR-28: when the tablet goes away, the cashier is warned and keeps selling.
  await phoneContext.close();
  await expect(page.getByTestId('tablet-warning')).toContainText('Tablet not connected', { timeout: 10_000 });
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  await expect(page.getByTestId('order-line')).toHaveCount(2);
  await tabletContext.close();
});
