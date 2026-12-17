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

## Test it

```bash
npm test
```

This runs three checks in order: the type check, the unit tests (Vitest), then the browser tests (Playwright).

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
| `apps/server` | The server (Fastify) and the database connection. |
| `packages/shared` | Code used by both, such as the money helper. |
