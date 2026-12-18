/**
 * The database connection.
 *
 * - With DATABASE_URL set (production), it connects to a real PostgreSQL server.
 * - Without it (local work and tests), it uses PGlite: real PostgreSQL that runs
 *   inside Node, so nobody needs to install a database or Docker.
 *   Pass a folder to keep the data between restarts, or nothing for memory only.
 */
export interface Queryable {
  query<Row = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<Row[]>;
  /** Runs a script of several statements, with no parameters (used for migrations). */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  /** Runs fn in one transaction: all of it is saved, or none of it. */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function openDb(options: { url?: string; dataDir?: string } = {}): Promise<Db> {
  if (options.url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: options.url });
    return {
      async query(sql, params) {
        return (await pool.query(sql, params)).rows;
      },
      async transaction(fn) {
        const client = await pool.connect();
        try {
          await client.query('begin');
          const result = await fn({
            query: async (sql, params) => (await client.query(sql, params)).rows,
            exec: async (sql) => {
              await client.query(sql);
            },
          });
          await client.query('commit');
          return result;
        } catch (error) {
          await client.query('rollback');
          throw error;
        } finally {
          client.release();
        }
      },
      async exec(sql) {
        await pool.query(sql);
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
      return (await lite.query<Row>(sql, params)).rows;
    },
    async exec(sql) {
      await lite.exec(sql);
    },
    transaction: (fn) =>
      lite.transaction((tx) =>
        fn({
          query: async <Row>(sql: string, params?: unknown[]) => (await tx.query<Row>(sql, params)).rows,
          exec: async (sql: string) => {
            await tx.exec(sql);
          },
        }),
      ),
    close: () => lite.close(),
  };
}

/**
 * Runs fn for one shop only (NFR-10).
 *
 * Inside, the database itself hides every other shop's rows (row-level security):
 * a query that forgets "where shop_id = ..." still cannot see or change another shop.
 * Always use this for shop data such as staff, products and sales.
 */
export function withShop<T>(db: Db, shopId: string, fn: (tx: Queryable) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('app.shop_id', $1, true)`, [shopId]);
    await tx.query('set local role cafe_app');
    return fn(tx);
  });
}
