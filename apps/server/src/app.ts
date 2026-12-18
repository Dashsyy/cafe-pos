import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { loadRegister } from './auth.js';
import type { Db } from './db.js';
import type { KhqrProvider } from './khqr/provider.js';
import { ApiError } from './errors.js';
import type { MessageSender } from './messages.js';
import { migrate } from './migrations.js';
import { accountRoutes } from './routes/accounts.js';
import { DisplayHub, displayRoutes } from './routes/display.js';
import { khqrRoutes } from './routes/khqr.js';
import { productRoutes } from './routes/products.js';
import { registerRoutes } from './routes/register.js';
import { saleRoutes } from './routes/sales.js';
import { shiftRoutes } from './routes/shifts.js';
import { settingsRoutes } from './routes/settings.js';
import { staffRoutes } from './routes/staff.js';

export interface AppOptions {
  db: Db;
  messages: MessageSender;
  /** Folder with the built web app. When given, the server also serves the screens. */
  webDir?: string;
  /** The clock. Tests pass their own to move time forward. */
  now?: () => Date;
  logger?: boolean;
  /** Who makes KHQR codes and confirms payments. Null turns KHQR off. */
  khqr?: KhqrProvider | null;
}

export async function buildApp({ db, messages, webDir, now = () => new Date(), logger = false, khqr = null }: AppOptions): Promise<FastifyInstance> {
  await migrate(db);

  const app = Fastify({ logger });
  await app.register(cookie);

  app.decorateRequest('register', null);
  app.addHook('preHandler', async (request) => {
    if (request.url.startsWith('/api/')) request.register = await loadRegister(db, request);
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) return reply.code(error.status).send(error.body);
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 413) return reply.code(413).send({ error: 'photo_too_big' });
    if ((error as { validation?: unknown }).validation || status === 400 || status === 415) {
      return reply.code(400).send({ error: 'invalid_input' });
    }
    request.log.error(error);
    return reply.code(500).send({ error: 'server_error' });
  });

  app.get('/api/health', async () => {
    const rows = await db.query<{ ok: number }>('select 1 as ok');
    return { status: 'ok', database: rows[0]?.ok === 1 ? 'ok' : 'error' };
  });

  accountRoutes(app, { db, messages, now });
  registerRoutes(app, { db, now });
  staffRoutes(app, { db, now });
  settingsRoutes(app, { db });
  productRoutes(app, { db });
  saleRoutes(app, { db, now });
  displayRoutes(app, { db, now, hub: new DisplayHub() });
  khqrRoutes(app, { db, now, provider: khqr });
  shiftRoutes(app, { db, now });

  if (webDir) {
    const { default: fastifyStatic } = await import('@fastify/static');
    await app.register(fastifyStatic, { root: webDir });
    // Any page that is not an API call gets the web app, which shows the right screen.
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) return reply.code(404).send({ error: 'not_found' });
      return reply.sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found' }));
  }

  app.addHook('onClose', () => db.close());
  return app;
}
