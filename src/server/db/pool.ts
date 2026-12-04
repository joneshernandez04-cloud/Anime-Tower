import { Pool, type PoolConfig } from 'pg';
import { logServerError } from '../security/safeLogger.ts';
import {
  DatabaseUnavailableError,
  type DbHealthStatus,
  type DbQueryExecutor,
  type DbQueryResult,
  type DbTransactionClient,
} from './types.ts';

function isLocalPostgresHost(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

export function resolveSslConfig(
  connectionString: string,
  envSsl?: string,
  envRejectUnauthorized?: string
): PoolConfig['ssl'] {
  const mode = (envSsl ?? '').trim().toLowerCase();
  if (mode === 'false' || mode === '0' || mode === 'disable') {
    return false;
  }
  const rejectUnauthorized =
    (envRejectUnauthorized ?? '').trim().toLowerCase() !== 'false';
  if (mode === 'true' || mode === '1' || mode === 'require') {
    return { rejectUnauthorized };
  }
  // Respect sslmode=disable in the URL explicitly
  try {
    const parsed = new URL(connectionString);
    const urlSslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (urlSslMode === 'disable') {
      return false;
    }
    if (urlSslMode === 'require' || urlSslMode === 'verify-full' || urlSslMode === 'verify-ca') {
      return { rejectUnauthorized };
    }
  } catch {
    // fallback below
  }
  // Default: SSL enabled for remote cloud Postgres (Neon, Supabase, Render), disabled for localhost
  return isLocalPostgresHost(connectionString) ? false : { rejectUnauthorized };
}

function isConnectionFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = String((error as { code?: unknown }).code ?? '');
  const message = String((error as { message?: unknown }).message ?? '').toLowerCase();
  return (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === '57P01' ||
    code === '57P02' ||
    code === '57P03' ||
    code === '08001' ||
    code === '08006' ||
    message.includes('timeout exceeded when trying to connect') ||
    message.includes('connection terminated unexpectedly')
  );
}

/**
 * Explicit disabled adapter used when DATABASE_URL is not configured.
 * Never fakes persistence in memory: every DB call fails honestly with
 * DatabaseUnavailableError (HTTP 503) so guest mode and local gameplay keep
 * working without misleading the user.
 */
export class DisabledDatabase implements DbQueryExecutor {
  public readonly driverName = 'none' as const;

  public isConfigured(): boolean {
    return false;
  }

  public async query<T = Record<string, unknown>>(): Promise<DbQueryResult<T>> {
    throw new DatabaseUnavailableError(
      'Base de datos PostgreSQL no configurada (DATABASE_URL ausente). El modo invitado sigue operativo.'
    );
  }

  public async withTransaction<T>(): Promise<T> {
    throw new DatabaseUnavailableError(
      'Base de datos PostgreSQL no configurada (DATABASE_URL ausente). El modo invitado sigue operativo.'
    );
  }

  public async ping(): Promise<DbHealthStatus> {
    return {
      configured: false,
      status: 'disabled',
      driver: 'none',
      latencyMs: null,
    };
  }

  public async close(): Promise<void> {
    // nothing to close
  }
}

export interface PostgresPoolOptions {
  connectionString: string;
  maxConnections?: number;
  connectionTimeoutMs?: number;
  idleTimeoutMs?: number;
  statementTimeoutMs?: number;
  ssl?: PoolConfig['ssl'];
}

/**
 * Standard portable PostgreSQL connection pool backed by `pg`.
 * Compatible with Neon, Supabase, Render PostgreSQL, and local PostgreSQL
 * solely via DATABASE_URL.
 */
export class PostgresDatabase implements DbQueryExecutor {
  public readonly driverName = 'pg' as const;
  private readonly pool: Pool;
  private closed = false;

  constructor(options: PostgresPoolOptions) {
    const statementTimeoutMs = Math.max(1000, options.statementTimeoutMs ?? 10_000);
    this.pool = new Pool({
      connectionString: options.connectionString,
      max: Math.max(1, Math.min(30, options.maxConnections ?? 10)),
      idleTimeoutMillis: Math.max(5_000, options.idleTimeoutMs ?? 30_000),
      connectionTimeoutMillis: Math.max(1_000, options.connectionTimeoutMs ?? 8_000),
      statement_timeout: statementTimeoutMs,
      query_timeout: statementTimeoutMs + 2_000,
      allowExitOnIdle: true,
      ssl: options.ssl,
    });

    this.pool.on('error', (error) => {
      logServerError('PostgreSQL idle pool client error', error);
    });
  }

  public isConfigured(): boolean {
    return !this.closed;
  }

  public async query<T = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = []
  ): Promise<DbQueryResult<T>> {
    if (this.closed) {
      throw new DatabaseUnavailableError('El pool de PostgreSQL está cerrado.');
    }
    try {
      const result = await this.pool.query(sql, [...params]);
      return {
        rows: result.rows as T[],
        rowCount: result.rowCount ?? result.rows.length,
      };
    } catch (error) {
      if (isConnectionFailure(error)) {
        logServerError('PostgreSQL connection failure', error);
        throw new DatabaseUnavailableError();
      }
      throw error;
    }
  }

  public async withTransaction<T>(
    fn: (client: DbTransactionClient) => Promise<T>
  ): Promise<T> {
    if (this.closed) {
      throw new DatabaseUnavailableError('El pool de PostgreSQL está cerrado.');
    }
    let client;
    try {
      client = await this.pool.connect();
    } catch (error) {
      logServerError('PostgreSQL failed to acquire transactional client', error);
      throw new DatabaseUnavailableError();
    }

    const txWrapper: DbTransactionClient = {
      query: async <R = Record<string, unknown>>(
        sql: string,
        params: readonly unknown[] = []
      ): Promise<DbQueryResult<R>> => {
        const result = await client.query(sql, [...params]);
        return {
          rows: result.rows as R[],
          rowCount: result.rowCount ?? result.rows.length,
        };
      },
    };

    try {
      await client.query('BEGIN');
      const value = await fn(txWrapper);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        logServerError('PostgreSQL ROLLBACK failed', rollbackErr);
      }
      if (isConnectionFailure(error)) {
        throw new DatabaseUnavailableError();
      }
      throw error;
    } finally {
      client.release();
    }
  }

  public async ping(): Promise<DbHealthStatus> {
    if (this.closed) {
      return {
        configured: false,
        status: 'disabled',
        driver: 'pg',
        latencyMs: null,
      };
    }
    const started = Date.now();
    try {
      await this.pool.query('SELECT 1 AS ok');
      return {
        configured: true,
        status: 'ok',
        driver: 'pg',
        latencyMs: Date.now() - started,
      };
    } catch (error) {
      logServerError('PostgreSQL health ping failed', error);
      return {
        configured: true,
        status: 'degraded',
        driver: 'pg',
        latencyMs: Date.now() - started,
      };
    }
  }

  public async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.pool.end();
  }
}

export function createDatabaseFromEnv(
  env: NodeJS.ProcessEnv = process.env
): DbQueryExecutor {
  const rawUrl = (env.DATABASE_URL ?? '')
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .trim();

  if (
    !rawUrl ||
    rawUrl === 'MY_DATABASE_URL' ||
    !/^postgres(?:ql)?:\/\//i.test(rawUrl)
  ) {
    return new DisabledDatabase();
  }

  const maxConnections = Number(env.DATABASE_POOL_MAX);
  const ssl = resolveSslConfig(
    rawUrl,
    env.DATABASE_SSL,
    env.DATABASE_SSL_REJECT_UNAUTHORIZED
  );

  return new PostgresDatabase({
    connectionString: rawUrl,
    maxConnections:
      Number.isInteger(maxConnections) && maxConnections > 0 ? maxConnections : 10,
    ssl,
  });
}
