import { PGlite } from '@electric-sql/pglite';
import { runMigrations } from '../../src/server/db/migrator.ts';
import type {
  DbHealthStatus,
  DbQueryExecutor,
  DbQueryResult,
  DbTransactionClient,
} from '../../src/server/db/types.ts';

/**
 * Embedded WebAssembly PostgreSQL executor backed by PGlite strictly for
 * automated Vitest integration suites in environments without a system
 * `postgres` daemon. Never used as runtime fallback in production.
 */
export class PgliteTestDatabase implements DbQueryExecutor {
  public readonly driverName = 'pglite' as const;
  private readonly pg: PGlite;
  private closed = false;

  constructor(pg: PGlite) {
    this.pg = pg;
  }

  public isConfigured(): boolean {
    return !this.closed;
  }

  public async query<T = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = []
  ): Promise<DbQueryResult<T>> {
    const res = await this.pg.query<T>(sql, [...params]);
    return {
      rows: res.rows,
      rowCount: res.affectedRows ?? res.rows.length,
    };
  }

  public async withTransaction<T>(
    fn: (client: DbTransactionClient) => Promise<T>
  ): Promise<T> {
    return this.pg.transaction(async (tx) => {
      const wrapper: DbTransactionClient = {
        query: async <R = Record<string, unknown>>(
          sql: string,
          params: readonly unknown[] = []
        ): Promise<DbQueryResult<R>> => {
          const res = await tx.query<R>(sql, [...params]);
          return {
            rows: res.rows,
            rowCount: res.affectedRows ?? res.rows.length,
          };
        },
      };
      return fn(wrapper);
    });
  }

  public async ping(): Promise<DbHealthStatus> {
    if (this.closed) {
      return {
        configured: false,
        status: 'disabled',
        driver: 'pglite',
        latencyMs: null,
      };
    }
    const start = Date.now();
    await this.pg.query('SELECT 1 AS ok');
    return {
      configured: true,
      status: 'ok',
      driver: 'pglite',
      latencyMs: Date.now() - start,
    };
  }

  public async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.pg.close();
  }
}

export async function createMigratedTestDb(): Promise<PgliteTestDatabase> {
  const pg = new PGlite();
  const db = new PgliteTestDatabase(pg);
  await runMigrations(db);
  return db;
}
