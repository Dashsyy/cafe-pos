import { expect, test, type Page } from '@playwright/test';
import { addSampleMenu, signUp, uniqueEmail } from './helpers.js';

const menu = (page: Page) => page.getByRole('region', { name: 'Menu' });

test('cash sale with change, receipt, reprint, refund and void (FR-15, FR-16, FR-20, KH-02)', async ({ page }) => {
  await signUp(page, uniqueEmail());
  await addSampleMenu(page);

  // Sale 1: Lime juice $1.50 + Large latte $3.00 = $4.50, paid with a $10 note.
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  await menu(page).getByRole('button', { name: /Latte/ }).click();
  await page.getByRole('dialog').getByRole('radio', { name: /Large/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Add to order/ }).click();
  await page.getByRole('button', { name: /^.*Cash$/ }).click();

  const cash = page.getByRole('dialog', { name: 'Cash payment' });
  await expect(cash.getByTestId('due')).toContainText('$4.50');
  await expect(cash.getByTestId('due')).toContainText('18,500៛'); // 18,450 rounded to 100
  await cash.getByLabel(/Dollars received/).fill('2');
  await expect(cash.getByRole('alert')).toContainText('Not enough: $2.50 more');
  await cash.getByLabel(/Dollars received/).fill('10');
  // $5.50 change: $5 and 0.50 x 4,100 = 2,050 -> 2,100 riel.
  await expect(cash.getByTestId('change-mixed')).toHaveText('$5.00 + 2,100៛');
  await expect(cash.getByTestId('change-usd')).toHaveText('$5.50');
  await expect(cash.getByTestId('change-khr')).toHaveText('22,600៛');
  await expect(cash.getByRole('radio', { name: /Dollars and riel/ })).toHaveAttribute('aria-checked', 'true');
  await cash.getByRole('button', { name: /Complete sale/ }).click();

  // The receipt appears. Notes are never printed.
  const receipt = page.getByRole('dialog', { name: 'Receipt' }).getByTestId('receipt');
  await expect(receipt).toContainText('A-000001');
  await expect(receipt).toContainText('ទឹកក្រូចឆ្មា');
  await expect(receipt).toContainText('Lime juice');
  await expect(receipt).toContainText('$4.50');
  await expect(receipt).toContainText('$10.00');
  await expect(receipt).toContainText('$5.00 + 2,100៛');

  // Print opens the browser print window, with the page as wide as the paper.
  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => {
      (window as unknown as { printed: number }).printed++;
    };
  });
  await page.getByRole('button', { name: /58 mm/ }).click();
  await page.getByRole('button', { name: /Print/ }).click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  expect(await page.locator('#receipt-page-size').textContent()).toContain('58mm');

  await page.getByRole('button', { name: /New sale/ }).click();
  await expect(page.getByTestId('order-line')).toHaveCount(0);

  // Sale 2: paid in riel only.
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  await page.getByRole('button', { name: /^.*Cash$/ }).click();
  await cash.getByLabel(/Riel received/).fill('10000');
  await expect(cash.getByRole('radio', { name: /In riel/ })).toHaveAttribute('aria-checked', 'true');
  await expect(cash.getByTestId('change-khr')).toHaveText('3,900៛'); // 10,000 - 6,150 = 3,850 -> 3,900
  await cash.getByRole('button', { name: /Complete sale/ }).click();
  await expect(receipt).toContainText('A-000002');
  await page.getByRole('button', { name: /New sale/ }).click();

  // Sales list: refund the first sale's lime juice, void the second.
  await page.getByRole('button', { name: /^.*Sales$/ }).click();
  const rows = page.getByTestId('sale-row');
  await expect(rows).toHaveCount(2);

  await rows.filter({ hasText: 'A-000001' }).click();
  await page.getByRole('button', { name: /^.*Refund$/ }).click();
  await page.getByRole('group', { name: /Refund Lime juice/ }).getByRole('button', { name: 'More' }).click();
  await page.getByLabel(/Reason/).fill('Too sour');
  await page.getByRole('button', { name: /^.*Refund$/ }).click();
  await expect(receipt).toContainText('Refunded');
  await page.getByRole('button', { name: /Close/ }).click();
  await expect(rows.filter({ hasText: 'A-000001' })).toContainText('Refunded');

  await rows.filter({ hasText: 'A-000002' }).click();
  await page.getByRole('button', { name: /Void sale/ }).click();
  await page.getByLabel(/Reason/).fill('Rang up by mistake');
  await page.getByRole('button', { name: /Void sale/ }).click();
  await expect(receipt).toContainText('Voided');
  await page.getByRole('button', { name: /Close/ }).click();
  await expect(rows.filter({ hasText: 'A-000002' })).toContainText('Voided');
});
