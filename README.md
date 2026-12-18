# Café POS

A browser-based point of sale for cafés and small food and drink shops in Cambodia.
See `spec.md` for the requirements and `CLAUDE.md` for how we work.

## What you need

- Node.js 22 or newer (https://nodejs.org)

You do not need to install a database. On your computer the app uses PGlite,
a full PostgreSQL database that runs inside Node. Its data is kept in the `.data/` folder.
Production uses a normal PostgreSQL server, set with `DATABASE_URL`.

## First time only

```bash
npm install
```

```bash
npx playwright install chromium
```

## Run it

```bash
npm run dev
```

Then open http://localhost:5173. The server runs on port 3000, and the page sends its `/api` calls there.

### Email codes while there is no email service

No email is really sent yet. When the app "sends" a sign-up or password code,
look in the terminal running `npm run dev` for a line like:

```
[email not really sent] to you@example.com: verify_email code 123456
```

The same codes are also saved in `.data/outbox.jsonl`.

To start again with an empty database, stop the app and delete the `.data` folder.

## Test it

```bash
npm test
```

This runs three checks in order: the type check, the unit tests (Vitest), then the browser tests (Playwright).
The browser tests build the app and start their own copy on port 3001, with an empty database,
so they never touch your own data. They use the built app because only it works offline.

## Run it the way production does

```bash
npm run build
```

```bash
npm start
```

Then open http://localhost:3000. The server shows the built page and answers the API.
Use this to try offline selling: `npm run dev` does not keep an offline copy of the app.

## Folders

| Folder | What is in it |
| --- | --- |
| `apps/web` | The screens (React). Browser tests are in `apps/web/e2e`. |
| `apps/server` | The server (Fastify), the database tables (`migrations.ts`) and the API (`routes/`). |
| `packages/shared` | Code used by both, such as the money helper. |

## How shop data is kept apart (NFR-10)

Every piece of shop data (staff, products, options, photos, the change log; sales later) carries the shop's ID.
Server code reads it through `withShop()` in `apps/server/src/db.ts`. Inside it the database
uses row-level security: it shows only that shop's rows, even if a query forgets to filter.
`apps/server/src/isolation.test.ts` proves this.

## Sales (FR-15, FR-16, FR-20)

- Each device that logs in becomes a register with a code (A, B, ...). Receipt numbers count up
  per register, such as `A-000123`, so two registers never use the same number.
- The device makes each sale's id. Sending the same sale twice saves it once.
- The server works out every sale again from its own menu prices and refuses it if they changed.
- Saved sales, payments, voids and refunds can be added and read, never changed or deleted.
- Receipts print through the browser's print window, sized for 58 mm or 80 mm paper.
  Choose the paper size in the receipt window; each device remembers its choice.

## Selling with no internet (NFR-04, NFR-05)

- The built app keeps a copy of itself in the browser (`apps/web/public/sw.js`), so the register opens with no internet.
- The register keeps a copy of the shop, staff list, menu and the staff's scrambled PINs (`apps/web/src/offline.ts`).
  PINs are checked on the device with the same rule: 5 wrong tries lock that person for 5 minutes.
- A cash sale made offline is saved on the device first, then the receipt shows. The top bar shows "Offline"
  and how many sales are waiting to send. They are sent in order every 10 seconds and as soon as the internet is back.
- Each sale keeps its own id, so a sale sent twice is saved once.
- The server keeps an offline sale as the customer paid it. If prices, VAT or the riel rate had changed, a discount was over
  the cashier limit, or the receipt number was already used, the sale gets "Needs review" on the Sales page.
  An owner opens it and taps "Mark as checked". The sale itself never changes.
- An owner cannot log the register out while sales are still waiting to send.
- If someone switched staff while offline, the register asks for a PIN once more when the internet is back.

## Customer screen (FR-22 to FR-25, FR-27 to FR-29)

One page, `/customer`, used two ways. It only shows the order; it can never change the sale.

- **Second monitor:** the **Customer screen** button opens it in a new window. In Chrome or Edge it moves to the
  second monitor when the browser allows; otherwise drag it there. Tap "Tap to fill the screen" once.
  It gets the order straight from the register on the same computer, so it works without internet.
- **Tablet or phone:** press **Tablet**, then **Pair**. Scan the QR code with the tablet's camera, or open
  `/customer` on the tablet and type the 6-letter code. The code works once, for 10 minutes. After that the tablet
  stays paired and reconnects by itself. One tablet per register: pairing a new one ends the old one.
  This needs internet on both devices.
- It shows items, options, quantities, discounts and the total; cash received and change while paying;
  then "Thank you" for 5 seconds. Staff names, notes and discount reasons are never sent to it
  (`packages/shared/src/customer.ts`), and the server removes anything extra before passing the order on.
- If the screen closes or the tablet disconnects, the cashier sees a warning and keeps selling.

## KHQR payment (FR-17, FR-18, KH-03, KH-04)

The KHQR provider (ABA PayWay or Bakong) is not chosen yet. All provider code sits behind one interface,
`apps/server/src/khqr/provider.ts`. Until a real one is added:

- Outside production, a **fake provider** makes real-format KHQR codes for a test account nobody can pay.
  The dialog says "This is a test bank" and has a **Test: pretend the customer paid** button.
- In production KHQR is turned off, and the **Show KHQR** button does not appear.

How it works:

- **Show KHQR** (pink) checks the order on the server, then shows a code for the exact amount, in dollars or riel
  (riel without decimals). The customer screen shows the same code. It works for 15 minutes.
  It needs internet, so the button is off when offline.
- The sale stays **Not paid** (red, with an icon and the words) until the server asks the provider and the provider
  says the money arrived. A payment message only makes the server ask; it never marks anything paid by itself,
  and a message with a bad signature is refused.
- Each payment counts once, by the provider's transaction id. The same message twice has no extra effect.
- If no confirmation comes (FR-18): **Check again**, **Cancel** (the order stays), or **Mark paid**. Anyone can
  mark it paid, but must give a reason. That is logged, and the sale shows **Needs review** for the owner.
  The reason is not printed on the receipt.
- Money that belongs to no sale (paid twice, paid after cancel or expiry, or the wrong amount) is listed for the
  owner on the **Sales** page under **KHQR money to give back**. After returning it through the bank, the owner
  marks it given back and says how.
- Not built yet: splitting one sale between cash and KHQR (FR-19 is a "Should").

## Shifts and the daily summary (FR-30, FR-31)

- **Open a shift:** before the first sale, the cashier counts the cash in the drawer, dollars and riel apart.
  Selling needs an open shift on that register. Opening works with no internet too; it is sent later, before
  the sales made in it.
- **Close a shift** (the **Shift** page): count the drawer again. This is a *blind count*: the cashier is only
  told whether it matches. If not, they count again or write what happened. After closing, the page shows the
  starting cash, cash from sales, cash paid back (voids and refunds of cash sales), expected cash, the count and
  the difference, in dollars and riel. A closed shift is never changed. Closing offline uses this register's own
  figures and is sent later; the server works the shift out again from the saved sales, so late offline sales
  still count.
- KHQR money does not go into the drawer, and KHQR refunds go back through the bank.
- **Daily summary** (owners, **Daily summary** page): pick a day (midnight to midnight, Cambodia time). It shows
  the number of sales, sales before discount, discounts, VAT, total, refunds, net sales, cash and KHQR totals,
  KHQR sales marked paid by hand, voided sales (left out of the totals), and each shift's cash.
  **Print** sends it to the receipt printer.
- Not built yet: reports by product, category or staff (FR-32) and CSV export (FR-33), both "Should".

## Change log (NFR-13)

Price changes, option price changes, new and archived products, settings changes, discounts, voids, refunds,
flagged offline sales, KHQR payments marked paid by hand, KHQR money given back, shifts opened and closed, and owner checks are saved
in the `audit_log` table with the staff member's name and the time. The server can add rows and
read them, but the database refuses to change or delete them.
