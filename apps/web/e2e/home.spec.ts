import { expect, test } from '@playwright/test';

test('the page opens and reaches the server', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'ប្រព័ន្ធលក់ហាងកាហ្វេ' })).toBeVisible();
  await expect(page.getByTestId('server-status')).toContainText('Online');
  await expect(page.getByTestId('sample-price')).toHaveText('$2.50 / 10,000៛');
});

test('the page uses the Kantumruy Pro font', async ({ page }) => {
  await page.goto('/');
  const font = await page.locator('body').evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font).toContain('Kantumruy Pro');
});
