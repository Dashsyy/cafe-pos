import { expect, test } from '@playwright/test';
import { signUp, uniqueEmail } from './helpers.js';

/** A tiny valid PNG (1 x 1 pixel). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('owner adds a product with options and a photo, edits the price, and archives it (FR-05, FR-07, KH-01)', async ({ page }) => {
  await signUp(page, uniqueEmail());
  await page.getByRole('button', { name: /Menu/ }).click();
  await expect(page.getByText('No products yet')).toBeVisible();

  await page.getByRole('button', { name: /Add product/ }).click();
  await page.getByLabel('Khmer name').fill('តែបៃតង');
  await page.getByLabel('English name').fill('Green tea');
  await page.getByRole('button', { name: /Tea/ }).click();
  await page.getByLabel(/Price/).fill('2.50');
  await page.getByLabel('Photo file').setInputFiles({ name: 'tea.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('.photo-preview')).toHaveAttribute('src', /^blob:/);

  await page.getByRole('button', { name: /Add option group/ }).click();
  await page.getByLabel('Group 1 name (English)').fill('Size');
  await page.getByLabel('Group 1 choice 1 English name').fill('Small');
  await page.getByRole('button', { name: /Add choice/ }).click();
  await page.getByLabel('Group 1 choice 2 English name').fill('Large');
  await page.getByLabel('Group 1 choice 2 price change').fill('0.50');
  await page.getByRole('button', { name: /Save/ }).click();

  // The product sits in the Tea band, with both currencies at 4,100 riel per dollar.
  const row = page.getByTestId('band-tea').getByTestId('product-row');
  await expect(row).toContainText('តែបៃតង');
  await expect(row).toContainText('Green tea');
  await expect(row).toContainText('Size');
  await expect(row).toContainText('$2.50');
  await expect(row).toContainText('10,300៛');
  await expect(row.locator('img')).toHaveAttribute('src', /^\/api\/photos\//);

  // Change the price.
  await row.getByRole('button', { name: /Edit/ }).click();
  await expect(page.getByLabel('Group 1 choice 2 price change')).toHaveValue('0.50');
  await page.getByLabel(/Price/).fill('2.75');
  await page.getByRole('button', { name: /Save/ }).click();
  await expect(row).toContainText('$2.75');

  // A price that is not a price is refused before sending.
  await row.getByRole('button', { name: /Edit/ }).click();
  await page.getByLabel(/Price/).fill('2.755');
  await page.getByRole('button', { name: /Save/ }).click();
  await expect(page.getByRole('alert')).toContainText('Please check what you typed.');
  await page.getByRole('button', { name: /Cancel/ }).click();

  // Archive hides it; "Show archived" brings it back into view.
  await row.getByRole('button', { name: /Edit/ }).click();
  await page.getByRole('button', { name: /Archive/ }).click();
  await expect(page.getByText('No products yet')).toBeVisible();
  await page.getByRole('button', { name: /Show archived/ }).click();
  await expect(row).toContainText('Archived');

  // The main currency is now locked.
  await page.getByRole('button', { name: /Settings/ }).click();
  await page.getByRole('button', { name: /Riel/ }).click();
  await page.getByRole('button', { name: /Save/ }).click();
  await expect(page.getByRole('alert')).toContainText('cannot change after products are added');
});

test('owner sets a riel shop and its rate before adding products (KH-01)', async ({ page }) => {
  await signUp(page, uniqueEmail());
  await page.getByRole('button', { name: /Settings/ }).click();
  await page.getByRole('button', { name: /Riel/ }).click();
  await page.getByLabel(/Exchange rate/).fill('4000');
  await page.getByRole('button', { name: /Save/ }).click();
  await expect(page.getByRole('status')).toContainText('Saved');

  await page.getByRole('button', { name: /Menu/ }).click();
  await page.getByRole('button', { name: /Add product/ }).click();
  await page.getByLabel('Khmer name').fill('នំបុ័ង');
  await page.getByRole('button', { name: /Food/ }).click();
  await page.getByLabel(/Price/).fill('8000');
  await page.getByRole('button', { name: /Save/ }).click();

  const row = page.getByTestId('band-food').getByTestId('product-row');
  await expect(row).toContainText('8,000៛');
  await expect(row).toContainText('$2.00');
});
