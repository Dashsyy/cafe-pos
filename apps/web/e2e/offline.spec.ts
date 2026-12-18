import { expect, test, type Page } from '@playwright/test';
import type { SaleSummary } from '@cafe-pos/shared';
import { addSampleMenu, signUp, uniqueEmail } from './helpers.js';

const menu = (page: Page) => page.getByRole('region', { name: 'Menu' });

async function payCash(page: Page, dollars: string) {
  await page.getByRole('button', { name: /^.*Cash$/ }).click();
  const cash = page.getByRole('dialog', { name: 'Cash payment' });
  await cash.getByLabel(/Dollars received/).fill(dollars);
  await cash.getByRole('button', { name: /Complete sale/ }).click();
}

test('sells with no internet, switches staff by PIN, and sends every sale once when back online (NFR-04, NFR-05)', async ({
  page,
  context,
}) => {
  await signUp(page, uniqueEmail());
  await page.evaluate(() =>
    fetch('/api/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Sreyneang', role: 'cashier', pin: '5678' }),
    }),
  );
  await addSampleMenu(page);
  await expect(menu(page).getByRole('button', { name: /Lime juice/ })).toBeVisible();

  // The app copy and the scrambled PINs are saved on this register.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('cafe-pos:pins:')).map((k) => JSON.parse(localStorage[k]).length)))
    .toEqual([2]);

  // The internet goes down. Even a reload still opens the register, with the menu.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('offline')).toContainText('Offline');
  await expect(page.getByTestId('current-staff')).toContainText('Dara');

  // Sale 1, by Dara.
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  await payCash(page, '2');
  const receipt = page.getByRole('dialog', { name: 'Receipt' });
  await expect(receipt.getByTestId('receipt')).toContainText('A-000001');
  await expect(receipt.getByTestId('receipt')).toContainText('2,100៛'); // $0.50 change, in riel
  await expect(receipt).toContainText('saved on this register');
  await receipt.getByRole('button', { name: /New sale/ }).click();

  // Switching staff works offline, with the same PIN rules.
  await page.getByRole('button', { name: /Switch staff/ }).click();
  await page.getByRole('button', { name: /Sreyneang/ }).click();
  await page.getByLabel('PIN').fill('0000');
  await page.getByRole('button', { name: /OK/ }).click();
  await expect(page.getByRole('alert')).toContainText('Wrong PIN. 4 tries left.');
  await page.getByLabel('PIN').fill('5678');
  await page.getByRole('button', { name: /OK/ }).click();
  await expect(page.getByTestId('current-staff')).toContainText('Sreyneang');

  // Sale 2, by Sreyneang: a large latte.
  await menu(page).getByRole('button', { name: /Latte/ }).click();
  await page.getByRole('dialog').getByRole('radio', { name: /Large/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Add to order/ }).click();
  await payCash(page, '5');
  await expect(receipt.getByTestId('receipt')).toContainText('A-000002');
  await receipt.getByRole('button', { name: /New sale/ }).click();
  await expect(page.getByTestId('waiting')).toContainText('2 sales waiting to send');

  // Both can be reprinted from the Sales page while offline.
  await page.getByRole('button', { name: /^.*Sales$/ }).click();
  await expect(page.getByTestId('waiting-row')).toHaveCount(2);
  await page.getByTestId('waiting-row').first().click();
  await expect(receipt.getByTestId('receipt')).toContainText('A-000002');
  await receipt.getByRole('button', { name: /Close/ }).click();

  // The internet is back: the sales are sent within a minute (NFR-05).
  await context.setOffline(false);
  await expect(page.getByTestId('waiting')).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('offline')).toHaveCount(0);

  // The server did not know about the offline staff switch, so the PIN is asked again.
  await expect(page.getByText('Who is using this register?')).toBeVisible();
  await page.getByRole('button', { name: /Sreyneang/ }).click();
  await page.getByLabel('PIN').fill('5678');
  await page.getByRole('button', { name: /OK/ }).click();
  await expect(page.getByTestId('current-staff')).toContainText('Sreyneang');

  // Each sale is on the server exactly once, with who made it.
  const sales = await page.evaluate(async () => (await fetch('/api/sales')).json() as Promise<SaleSummary[]>);
  expect(sales.map((s) => [s.receiptNo, s.staffName, s.total, s.offline])).toEqual([
    ['A-000002', 'Sreyneang', 300, true],
    ['A-000001', 'Dara', 150, true],
  ]);

  // The next sale online continues the numbers.
  await page.getByRole('button', { name: /^.*Sell$/ }).click();
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  await payCash(page, '2');
  await expect(receipt.getByTestId('receipt')).toContainText('A-000003');
  await expect(receipt).not.toContainText('saved on this register');
});

test('an owner cannot log out while sales are waiting to be sent', async ({ page, context }) => {
  await signUp(page, uniqueEmail());
  await addSampleMenu(page);
  await expect(menu(page).getByRole('button', { name: /Lime juice/ })).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  await payCash(page, '2');
  await page.getByRole('dialog', { name: 'Receipt' }).getByRole('button', { name: /New sale/ }).click();
  await page.getByRole('button', { name: /Log out/ }).click();
  await expect(page.getByRole('alert')).toContainText('waiting to be sent');
  await expect(page.getByTestId('current-staff')).toBeVisible();
});
