import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';
import { openDb } from './db.js';
import { LogMessageSender } from './messages.js';

const port = Number(process.env.PORT ?? 3000);
const webDir = fileURLToPath(new URL('../../web/dist', import.meta.url));
const dataRoot = fileURLToPath(new URL('../../../.data/', import.meta.url));

// Local database folder. PGLITE_DIR=memory keeps nothing (used by the browser tests).
const pgliteDir = process.env.PGLITE_DIR ?? `${dataRoot}db`;

const db = await openDb({
  url: process.env.DATABASE_URL,
  dataDir: process.env.DATABASE_URL || pgliteDir === 'memory' ? undefined : pgliteDir,
});

// Codes are printed in this terminal until a real email service is added.
// Outside production they are also written to a file, so browser tests can read them.
const outboxFile = process.env.NODE_ENV === 'production' ? undefined : (process.env.OUTBOX_FILE ?? `${dataRoot}outbox.jsonl`);
const messages = new LogMessageSender((msg) => console.log(msg), outboxFile);

const app = await buildApp({
  db,
  messages,
  webDir: existsSync(webDir) ? webDir : undefined,
  logger: process.env.NODE_ENV !== 'test',
});
await app.listen({ port, host: '0.0.0.0' });
