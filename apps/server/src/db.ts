/**
 * The database connection.
 *
 * - With DATABASE_URL set (production), it connects to a real PostgreSQL server.
 * - Without it (local work and tests), it uses PGlite: real PostgreSQL that runs
 *   inside Node, so nobody needs to install a database or Docker.
 *   Pass a folder to keep the data between restarts, or nothing for memory only.
 */
export interface Db {
  query<Row = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<Row[]>;
  close(): Promise<void>;
}

export async function openDb(options: { url?: string; dataDir?: string } = {}): Promise<Db> {
  if (options.url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: options.url });
    return {
      async query(sql, params) {
        const result = await pool.query(sql, params);
        return result.rows;
      },
      close: () => pool.end(),
    };
  }

  const { PGlite } = await import('@electric-sql/pglite');
  if (options.dataDir) {
    const { mkdirSync } = await import('node:fs');
    mkdirSync(options.dataDir, { recursive: true });
  }
  const lite = new PGlite(options.dataDir);
  // Fail now, not on the first request, if the database cannot start.
  await lite.waitReady;
  return {
    async query<Row>(sql: string, params?: unknown[]) {
      const result = await lite.query<Row>(sql, params);
      return result.rows;
    },
    close: () => lite.close(),
  };
}
