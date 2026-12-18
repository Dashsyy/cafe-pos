import { expect, test, type Page } from '@playwright/test';
import { addSampleMenu, openShiftWith, signUp, uniqueEmail } from './helpers.js';

const menu = (page: Page) => page.getByRole('region', { name: 'Menu' });
const nav = (page: Page, name: RegExp) => page.getByRole('navigation').getByRole('button', { name });

/** Sells one lime juice ($1.50), paid with exactly $1.50: nothing to give back. */
async function sellLimeExact(page: Page) {
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  await page.getByRole('button', { name: /^.*Cash$/ }).click();
  const cash = page.getByRole('dialog', { name: 'Cash payment' });
  await cash.getByRole('button', { name: '$1.50' }).click();
  await cash.getByRole('button', { name: /Complete sale/ }).click();
  await page.getByRole('dialog', { name: 'Receipt' }).getByRole('button', { name: /New sale/ }).click();
}

async function closeWith(page: Page, dollars: string, riel: string) {
  await page.getByLabel(/Dollars in the drawer/).fill(dollars);
  await page.getByLabel(/Riel in the drawer/).fill(riel);
  await page.getByRole('button', { name: /Close shift/ }).click();
}

test('open a shift with a count, sell, close with a blind count that shows the difference (FR-30)', async ({ page }) => {
  await signUp(page, uniqueEmail(), false);
  // Selling starts with counting the drawer.
  await openShiftWith(page, '20', '40000');
  await addSampleMenu(page);
  await sellLimeExact(page);
  await sellLimeExact(page);

  await nav(page, /Shift/).click();
  await expect(page.getByTestId('shift-start')).toHaveText('$20.00 + 40,000៛');
  // Wrong count: told it does not match, but not by how much.
  await closeWith(page, '22', '40000');
  await expect(page.getByTestId('count-mismatch')).toBeVisible();
  await expect(page.getByText('$23.00')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Close shift/ })).toBeDisabled();
  await page.getByLabel(/What happened/).fill('Gave $1 too much change');
  await page.getByRole('button', { name: /Close shift/ }).click();

  const report = page.getByTestId('shift-report');
  await expect(report.getByTestId('shift-expected')).toContainText('$23.00');
  await expect(report.getByTestId('shift-difference')).toContainText('−$1.00');
  await expect(report).toContainText('Gave $1 too much change');
  await page.getByRole('button', { name: /Done/ }).click();

  // The next shift must be opened before selling again.
  await nav(page, /Sell/).click();
  await expect(page.getByRole('button', { name: /Open shift/ })).toBeVisible();
  await openShiftWith(page, '23', '40000');
  await sellLimeExact(page);
  await nav(page, /Shift/).click();
  await closeWith(page, '24.50', '40000');
  await expect(page.getByTestId('shift-difference')).toContainText('Count matches');
});

test('a shift opened and closed with no internet is sent later (FR-30, NFR-04)', async ({ page, context }) => {
  await signUp(page, uniqueEmail(), false);
  await openShiftWith(page, '10', '');
  await addSampleMenu(page);
  await nav(page, /Shift/).click();
  await closeWith(page, '10', '');
  await page.getByRole('button', { name: /Done/ }).click();

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await nav(page, /Sell/).click();
  await openShiftWith(page, '5', '');
  await sellLimeExact(page);
  await nav(page, /Shift/).click();
  await closeWith(page, '6.50', '');
  await expect(page.getByText('Closed without internet')).toBeVisible();
  await expect(page.getByTestId('shift-difference')).toContainText('Count matches');
  await page.getByRole('button', { name: /Done/ }).click();

  await context.setOffline(false);
  await expect(page.getByTestId('waiting')).toHaveCount(0, { timeout: 60_000 });
  // The server has both shifts; the offline one was closed with its sale.
  const today = await page.evaluate(() => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10));
  const summary = await page.evaluate((d) => fetch(`/api/reports/daily?date=${d}`).then((r) => r.json()), today);
  expect(summary.shifts).toHaveLength(2);
  expect(summary.shifts[1].start).toEqual({ usd: 500, khr: 0 });
  expect(summary.shifts[1].closed.difference).toEqual({ usd: 0, khr: 0 });
  expect(summary.salesCount).toBe(1);
});

test('daily summary for the owner (FR-31)', async ({ page }) => {
  await signUp(page, uniqueEmail());
  await addSampleMenu(page);
  await sellLimeExact(page);
  await sellLimeExact(page);
  await nav(page, /Daily summary/).click();
  const s = page.getByTestId('daily-summary');
  await expect(s.getByTestId('summary-salesCount')).toContainText('2');
  await expect(s.getByTestId('summary-netSales')).toContainText('$3.00');
  await expect(s.getByTestId('summary-byCash')).toContainText('$3.00');
  await expect(page.getByTestId('shift-report')).toHaveCount(1);
  // Another day: nothing.
  await page.getByLabel(/Date/).fill('2020-01-01');
  await expect(s.getByTestId('summary-salesCount')).toContainText('0');
});
