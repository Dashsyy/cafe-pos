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
The browser tests start their own copy of the app on ports 3001 and 5174, with an empty database,
so they never touch your own data.

## Run it the way production does

```bash
npm run build
```

```bash
npm start
```

Then open http://localhost:3000. The server shows the built page and answers the API.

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

## Change log (NFR-13)

Price changes, option price changes, new and archived products, settings changes, discounts, voids and refunds are saved
in the `audit_log` table with the staff member's name and the time. The server can add rows and
read them, but the database refuses to change or delete them.
