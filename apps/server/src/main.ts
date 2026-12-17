import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';
import { openDb } from './db.js';

const port = Number(process.env.PORT ?? 3000);
const webDir = fileURLToPath(new URL('../../web/dist', import.meta.url));

const db = await openDb({
  url: process.env.DATABASE_URL,
  // Local data is kept in .data/ so it survives a restart. It is not committed.
  dataDir: process.env.DATABASE_URL ? undefined : fileURLToPath(new URL('../../../.data/db', import.meta.url)),
});

const app = await buildApp({ db, webDir: existsSync(webDir) ? webDir : undefined });
await app.listen({ port, host: '0.0.0.0' });
