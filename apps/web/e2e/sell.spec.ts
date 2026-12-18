import { expect, test, type Page } from '@playwright/test';
import { signUp, uniqueEmail } from './helpers.js';

async function addSampleMenu(page: Page) {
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

const menu = (page: Page) => page.getByRole('region', { name: 'Menu' });

const totals = (page: Page) => ({
  subtotal: page.getByTestId('subtotal'),
  discount: page.getByTestId('discount'),
  tax: page.getByTestId('tax'),
  total: page.getByTestId('total'),
});

test('cashier builds an order with options, quantity, notes and discounts (FR-10 to FR-13)', async ({ page }) => {
  await signUp(page, uniqueEmail());
  await addSampleMenu(page);
  const t = totals(page);
  const lines = page.getByTestId('order-line');

  // FR-13: totals are always shown, even for an empty order.
  await expect(page.getByText('Tap an item to add it')).toBeVisible();
  await expect(t.total).toContainText('$0.00');
  await expect(t.tax).toContainText('$0.00');

  // FR-10: one tap adds an item without options; a second tap adds to its quantity.
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  await expect(lines).toHaveCount(1);
  await expect(lines.first()).toContainText('2 ×');
  await expect(t.subtotal).toContainText('$3.00');

  // An item with options opens the picker. Size starts on the first choice.
  await menu(page).getByRole('button', { name: /Latte/ }).click();
  const picker = page.getByRole('dialog');
  await expect(picker.getByRole('radio', { name: /Small/ })).toHaveAttribute('aria-checked', 'true');
  await picker.getByRole('radio', { name: /Large/ }).click();
  await picker.getByRole('checkbox', { name: /Extra shot/ }).click();
  await expect(picker.getByRole('button', { name: /Add to order/ })).toContainText('$3.50');
  await picker.getByRole('button', { name: /Add to order/ }).click();
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(1)).toContainText('ធំ, កាហ្វេបន្ថែម');
  await expect(t.subtotal).toContainText('$6.50');

  // FR-10: search.
  await page.getByLabel(/Search/).fill('lime');
  await expect(menu(page).getByRole('button', { name: /Latte/ })).toHaveCount(0);
  await page.getByLabel(/Search/).fill('');

  // FR-11: quantity, note. FR-12: a line discount.
  await lines.nth(1).getByRole('button').first().click();
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByLabel(/Note/).fill('no ice');
  await page.getByRole('button', { name: /Discount this item/ }).click();
  await page.getByLabel(/Percent/).fill('10');
  await page.getByLabel(/Reason/).fill('Friend');
  await page.getByRole('button', { name: /Apply/ }).click();
  await page.getByRole('button', { name: /Done/ }).click();
  await expect(lines.nth(1)).toContainText('2 ×');
  await expect(lines.nth(1)).toContainText('no ice');
  await expect(lines.nth(1)).toContainText('$6.30');

  // FR-12: a whole-sale discount by amount.
  await page.getByRole('button', { name: /Discount whole sale/ }).click();
  await page.getByRole('button', { name: /Amount/ }).click();
  await page.getByLabel(/Amount/).fill('1.00');
  await page.getByLabel(/Reason/).fill('Opening week');
  await page.getByRole('button', { name: /Apply/ }).click();

  // 3.00 + 7.00 = 10.00; discounts 0.70 + 1.00 = 1.70; total 8.30; riel at 4,100 rounded to 100.
  await expect(t.subtotal).toContainText('$10.00');
  await expect(t.discount).toContainText('-$1.70');
  await expect(t.total).toContainText('$8.30');
  await expect(t.total).toContainText('34,000៛');
  await expect(page.getByTestId('totals')).toContainText('Tax: none');

  // The order survives a reload.
  await page.reload();
  await expect(lines).toHaveCount(2);
  await expect(t.total).toContainText('$8.30');

  // KH-05: with VAT 10% included, the total stays the same and the VAT inside it is shown.
  await page.getByRole('button', { name: /Settings/ }).click();
  await page.getByRole('button', { name: /VAT 10%/ }).click();
  await page.getByRole('button', { name: /Save/ }).click();
  await expect(page.getByRole('status')).toContainText('Saved');
  await page.getByRole('button', { name: /^.*Sell$/ }).click();
  await expect(t.total).toContainText('$8.30');
  await expect(t.tax).toContainText('$0.75');

  // FR-11: remove a line, then clear the order.
  await lines.first().getByRole('button').first().click();
  await page.getByRole('button', { name: /Remove/ }).click();
  await expect(lines).toHaveCount(1);
  await page.getByRole('button', { name: /Clear order/ }).click();
  await expect(lines).toHaveCount(0);
  await expect(t.total).toContainText('$0.00');
});

test('a cashier cannot give more than the shop discount limit (FR-12)', async ({ page }) => {
  await signUp(page, uniqueEmail());
  await addSampleMenu(page);
  await page.evaluate(() =>
    fetch('/api/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Sreyneang', role: 'cashier', pin: '5678' }),
    }),
  );
  await page.getByRole('button', { name: /Switch staff/ }).click();
  await page.getByRole('button', { name: /Sreyneang/ }).click();
  await page.getByLabel('PIN').fill('5678');
  await page.getByRole('button', { name: /OK/ }).click();

  await menu(page).getByRole('button', { name: /Lime juice/ }).click();
  await page.getByRole('button', { name: /Discount whole sale/ }).click();
  await page.getByLabel(/Percent/).fill('50');
  await page.getByLabel(/Reason/).fill('Friend');
  await page.getByRole('button', { name: /Apply/ }).click();
  await expect(page.getByRole('alert')).toContainText('A cashier can discount at most 20%');

  await page.getByLabel(/Percent/).fill('20');
  await page.getByRole('button', { name: /Apply/ }).click();
  await expect(page.getByTestId('total')).toContainText('$1.20');
});
