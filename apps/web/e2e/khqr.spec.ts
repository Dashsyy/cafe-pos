import { expect, test, type Page } from '@playwright/test';
import { addSampleMenu, signUp, uniqueEmail } from './helpers.js';

const menu = (page: Page) => page.getByRole('region', { name: 'Menu' });
const khqrDialog = (page: Page) => page.getByRole('dialog', { name: 'KHQR payment' });
const receipt = (page: Page) => page.getByRole('dialog', { name: 'Receipt' });

async function addLime(page: Page) {
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
}

test('KHQR: code for the exact amount, "Not paid" until the bank confirms, then the receipt (FR-17, FR-24, KH-03)', async ({ page }) => {
  await signUp(page, uniqueEmail());
  await addSampleMenu(page);
  const opening = page.waitForEvent('popup');
  await page.getByRole('button', { name: /Customer screen/ }).click();
  const cs = await opening;

  await addLime(page);
  await addLime(page);
  await page.getByRole('button', { name: /Show KHQR/ }).click();

  const dialog = khqrDialog(page);
  await expect(dialog.getByTestId('khqr-amount')).toHaveText('$3.00');
  await expect(dialog.getByTestId('khqr-status')).toContainText('Not paid');
  await expect(dialog).toContainText('test bank');
  // The customer sees the same code, and "Not paid".
  await expect(cs.getByTestId('customer-khqr')).toBeVisible();
  await expect(cs.getByTestId('customer-khqr')).toContainText('Not paid');
  await expect(cs.getByTestId('customer-total')).toContainText('$3.00');

  // The fake bank pays; the server confirms with the provider; the sale is done.
  await dialog.getByRole('button', { name: /pretend the customer paid/ }).click();
  await expect(receipt(page).getByTestId('receipt')).toContainText('Paid by KHQR');
  await expect(receipt(page).getByTestId('receipt')).toContainText('A-000001');
  await expect(receipt(page).getByTestId('receipt-reference')).not.toBeEmpty();
  await expect(cs.getByTestId('customer-thanks')).toContainText('Paid');
  await receipt(page).getByRole('button', { name: /New sale/ }).click();
  await expect(page.getByTestId('total')).toContainText('$0.00');

  // The next cash sale continues the numbering.
  await addLime(page);
  await page.getByRole('button', { name: /^.*Cash$/ }).click();
  await page.getByRole('dialog', { name: 'Cash payment' }).getByLabel(/Dollars received/).fill('5');
  await page.getByRole('dialog', { name: 'Cash payment' }).getByRole('button', { name: /Complete sale/ }).click();
  await expect(receipt(page).getByTestId('receipt')).toContainText('A-000002');
});

test('KHQR with no confirmation: comes back after reload, cancel keeps the order, mark paid needs a reason (FR-18)', async ({ page }) => {
  await signUp(page, uniqueEmail());
  await addSampleMenu(page);
  await addLime(page);

  // Cancel: back to the order, nothing sold.
  await page.getByRole('button', { name: /Show KHQR/ }).click();
  await khqrDialog(page).getByRole('button', { name: /^.*Cancel$/ }).click();
  await expect(khqrDialog(page)).toHaveCount(0);
  await expect(page.getByTestId('total')).toContainText('$1.50');

  // A new code; the page is reloaded while waiting. The code comes back.
  await page.getByRole('button', { name: /Show KHQR/ }).click();
  const reference = await khqrDialog(page).getByTestId('khqr-reference').textContent();
  await page.reload();
  await expect(khqrDialog(page).getByTestId('khqr-reference')).toHaveText(reference!);

  // Mark paid by hand: a reason is required.
  await khqrDialog(page).getByRole('button', { name: /Mark paid/ }).click();
  const confirm = khqrDialog(page).getByRole('button', { name: /Mark paid/ });
  await expect(confirm).toBeDisabled();
  await khqrDialog(page).getByLabel(/Reason/).fill('Saw the payment in the ABA app');
  await confirm.click();
  await expect(receipt(page).getByTestId('receipt')).toContainText('Paid by KHQR');
  // The reason is for the owner, not printed for the customer.
  await expect(receipt(page).getByTestId('receipt')).not.toContainText('ABA app');
  await receipt(page).getByRole('button', { name: /New sale/ }).click();

  // The owner sees it needs review, with the reason.
  await page.getByRole('button', { name: /^.*Sales$/ }).click();
  await page.getByRole('button', { name: /A-000001/ }).click();
  await expect(receipt(page).getByTestId('review')).toContainText('marked paid by hand');
  await expect(receipt(page).getByTestId('review')).toContainText('Saw the payment in the ABA app');
});

test('KHQR needs the internet: the button is off when offline', async ({ page, context }) => {
  await signUp(page, uniqueEmail());
  await addSampleMenu(page);
  await addLime(page);
  await expect(page.getByRole('button', { name: /Show KHQR/ })).toBeEnabled();
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.getByRole('button', { name: /Show KHQR/ })).toBeDisabled();
  await expect(page.getByText('KHQR needs the internet')).toBeVisible();
});
