import Fastify, { type FastifyInstance } from 'fastify';
import type { Db } from './db.js';

export interface AppOptions {
  db: Db;
  /** Folder with the built web app. When given, the server also serves the screens. */
  webDir?: string;
}

export async function buildApp({ db, webDir }: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' });

  app.get('/api/health', async () => {
    const rows = await db.query<{ ok: number }>('select 1 as ok');
    return { status: 'ok', database: rows[0]?.ok === 1 ? 'ok' : 'error' };
  });

  if (webDir) {
    const { default: fastifyStatic } = await import('@fastify/static');
    await app.register(fastifyStatic, { root: webDir });
    // Any page that is not an API call gets the web app, which shows the right screen.
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'Not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  app.addHook('onClose', () => db.close());
  return app;
}
