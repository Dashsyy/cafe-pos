import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { openDb } from './db.js';

describe('server', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it('reports healthy when the database answers', async () => {
    app = await buildApp({ db: await openDb() });
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', database: 'ok' });
  });

  it('answers 404 for an unknown API path', async () => {
    app = await buildApp({ db: await openDb() });
    const response = await app.inject({ method: 'GET', url: '/api/nothing-here' });
    expect(response.statusCode).toBe(404);
  });
});
