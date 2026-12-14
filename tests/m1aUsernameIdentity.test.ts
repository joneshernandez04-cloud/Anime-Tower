import { PGlite } from '@electric-sql/pglite';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { AuthRepository } from '../src/server/db/authRepository.ts';
import { runMigrations } from '../src/server/db/migrator.ts';
import type {
  DbHealthStatus,
  DbQueryExecutor,
  DbQueryResult,
  DbTransactionClient,
} from '../src/server/db/types.ts';

class PGliteDbAdapter implements DbQueryExecutor {
  public readonly driverName = 'pg' as const;
  private readonly pglite: PGlite;

  constructor(pglite: PGlite) {
    this.pglite = pglite;
  }

  public isConfigured(): boolean {
    return true;
  }

  public async query<T = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = []
  ): Promise<DbQueryResult<T>> {
    const res = await this.pglite.query<T>(sql, params as unknown[]);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  }

  public async withTransaction<T>(
    fn: (tx: DbTransactionClient) => Promise<T>
  ): Promise<T> {
    return this.pglite.transaction(async (tx) => {
      const client: DbTransactionClient = {
        query: async <R = Record<string, unknown>>(
          sql: string,
          params: readonly unknown[] = []
        ) => {
          const res = await tx.query<R>(sql, params as unknown[]);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
      };
      return fn(client);
    });
  }

  public async ping(): Promise<DbHealthStatus> {
    await this.pglite.query('SELECT 1');
    return { configured: true, status: 'ok', driver: 'pg', latencyMs: 1 };
  }

  public async close(): Promise<void> {
    await this.pglite.close();
  }
}

async function createMigratedDb(): Promise<PGliteDbAdapter> {
  const pglite = new PGlite();
  const db = new PGliteDbAdapter(pglite);
  await runMigrations(db);
  return db;
}

function extractCookieHeader(setCookie: string | null): string {
  if (!setCookie) return '';
  return setCookie.split(';')[0] ?? '';
}

async function openWsAndSend(
  wsUrl: string,
  cookie: string | null,
  payload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      wsUrl,
      cookie ? { headers: { Cookie: cookie, Origin: wsUrl.replace('ws://', 'http://') } } : undefined
    );
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error('WS timeout'));
    }, 5000);
    ws.on('open', () => {
      ws.send(JSON.stringify(payload));
    });
    ws.on('message', (data) => {
      clearTimeout(timer);
      const parsed = JSON.parse(String(data)) as Record<string, unknown>;
      ws.close();
      resolve(parsed);
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe('M1-A — Identidad permanente, cambio gratuito y autoridad WebSocket', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('1, 2, 3, 5, 6, 7, 8 y 13: Google onboarding, registro tradicional, cambio gratuito atómico, concurrencia y unicidad 409', async () => {
    const db = await createMigratedDb();
    cleanups.push(() => db.close());

    const app = await createAnimeTowerServer({
      database: db,
      googleClientId: 'test-google-client-id',
      verifyGoogleIdToken: async (token: string) => ({
        sub: `sub_${token}`,
        email: `${token}@gmail.com`,
        emailNormalized: `${token.toLowerCase()}@gmail.com`,
        emailVerified: true,
        name: token,
        jti: `jti_${token}_${Date.now()}`,
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    });
    cleanups.push(() => app.close());

    await new Promise<void>((resolve) => {
      app.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const port = (app.httpServer.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 3. Cuenta tradicional con nombre establecido conserva needsUsernameSetup = false
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        username: 'OtakuHero24CharsLongName',
        password: 'Password123!',
      }),
    });
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as {
      player: {
        username: string;
        needsUsernameSetup: boolean;
        freeUsernameChangesUsed: number;
        canChangeUsernameFree: boolean;
      };
    };
    expect(regJson.player.username).toBe('OtakuHero24CharsLongName');
    expect(regJson.player.needsUsernameSetup).toBe(false);
    expect(regJson.player.freeUsernameChangesUsed).toBe(0);
    expect(regJson.player.canChangeUsernameFree).toBe(true);

    // 1. Nueva cuenta Google queda pendiente de elegir nombre
    const googleRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ credential: 'header.payload.sig_newgoogleuser_0001' }),
    });
    expect(googleRes.status).toBe(201);
    const googleCookie = extractCookieHeader(googleRes.headers.get('set-cookie'));
    const googleJson = (await googleRes.json()) as {
      player: {
        needsUsernameSetup: boolean;
        freeUsernameChangesUsed: number;
        canChangeUsernameFree: boolean;
      };
    };
    expect(googleJson.player.needsUsernameSetup).toBe(true);
    expect(googleJson.player.freeUsernameChangesUsed).toBe(0);
    expect(googleJson.player.canChangeUsernameFree).toBe(false);

    // 13. /api/auth/me expone el estado de sesión y username
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: googleCookie },
    });
    const meJson = (await meRes.json()) as {
      authenticated: boolean;
      player: { needsUsernameSetup: boolean; canChangeUsernameFree: boolean };
    };
    expect(meJson.authenticated).toBe(true);
    expect(meJson.player.needsUsernameSetup).toBe(true);

    // 7 y 8. Duplicado case-insensitive devuelve 409 USERNAME_TAKEN
    const dupRes = await fetch(`${baseUrl}/api/profile/username`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: googleCookie,
      },
      body: JSON.stringify({ username: 'otakuhero24charslongname' }),
    });
    expect(dupRes.status).toBe(409);
    const dupJson = (await dupRes.json()) as { code: string };
    expect(dupJson.code).toBe('USERNAME_TAKEN');

    // 2. Configuración inicial de cuenta Google NO consume el cambio gratuito
    const setupRes = await fetch(`${baseUrl}/api/profile/username`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: googleCookie,
      },
      body: JSON.stringify({ username: 'ShinobiPro_24CharsName01' }),
    });
    expect(setupRes.status).toBe(200);
    const setupJson = (await setupRes.json()) as {
      changed: boolean;
      player: {
        username: string;
        needsUsernameSetup: boolean;
        freeUsernameChangesUsed: number;
        canChangeUsernameFree: boolean;
      };
    };
    expect(setupJson.changed).toBe(true);
    expect(setupJson.player.username).toBe('ShinobiPro_24CharsName01');
    expect(setupJson.player.needsUsernameSetup).toBe(false);
    expect(setupJson.player.freeUsernameChangesUsed).toBe(0);
    expect(setupJson.player.canChangeUsernameFree).toBe(true);

    // Enviar el mismo nombre no consume el cambio gratuito
    const sameRes = await fetch(`${baseUrl}/api/profile/username`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: googleCookie,
      },
      body: JSON.stringify({ username: 'ShinobiPro_24CharsName01' }),
    });
    const sameJson = (await sameRes.json()) as {
      changed: boolean;
      player: { freeUsernameChangesUsed: number; canChangeUsernameFree: boolean };
    };
    expect(sameJson.changed).toBe(false);
    expect(sameJson.player.freeUsernameChangesUsed).toBe(0);

    // 5 y 6. Dos solicitudes simultáneas solo pueden consumir 1 cambio gratuito
    const [c1, c2] = await Promise.all([
      fetch(`${baseUrl}/api/profile/username`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: googleCookie,
        },
        body: JSON.stringify({ username: 'ConcurrentNameOne' }),
      }),
      fetch(`${baseUrl}/api/profile/username`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: googleCookie,
        },
        body: JSON.stringify({ username: 'ConcurrentNameTwo' }),
      }),
    ]);
    const statuses = [c1.status, c2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 403]);
  });

  it('4. Backfill seguro de migración 009 conserva cuentas existentes y detecta únicamente nombres autogenerados por Google', async () => {
    const pglite = new PGlite();
    const db = new PGliteDbAdapter(pglite);
    cleanups.push(() => db.close());

    // Aplicar 001..008 antes de insertar datos preexistentes
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { splitSqlStatements } = await import('../src/server/db/migrator.ts');
    const migDir = path.resolve(process.cwd(), 'src/server/db/migrations');
    const files = fs
      .readdirSync(migDir)
      .filter((f) => /^00[1-8]_.*\.sql$/.test(f))
      .sort();

    await db.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    for (const file of files) {
      const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
      for (const stmt of splitSqlStatements(sql)) {
        await db.query(stmt);
      }
      const normSql = sql.replace(/\r\n/g, '\n');
      const checksum = crypto.createHash('sha256').update(normSql, 'utf8').digest('hex');
      await db.query(
        'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
        [file.split('_')[0], file, checksum]
      );
    }

    const pGoogleAuto = crypto.randomUUID();
    const pGoogleCustom = crypto.randomUUID();
    const pTraditionalLinked = crypto.randomUUID();
    const now = new Date().toISOString();

    await db.query(
      `INSERT INTO players (id, username, username_normalized, display_name, email, email_normalized, password_hash, password_salt, created_at, updated_at)
       VALUES
       ($1, 'alice_dev_a1b2', 'alice_dev_a1b2', 'Alice', 'alice.dev@gmail.com', 'alice.dev@gmail.com', NULL, NULL, $4, $4),
       ($2, 'ChosenHeroName', 'chosenheroname', 'Bob', 'bob@gmail.com', 'bob@gmail.com', NULL, NULL, $4, $4),
       ($3, 'charlie', 'charlie', 'Charlie', 'charlie@gmail.com', 'charlie@gmail.com', 'hash', 'salt', $4, $4)`,
      [pGoogleAuto, pGoogleCustom, pTraditionalLinked, now]
    );
    await db.query(
      `INSERT INTO player_identities (id, player_id, provider, provider_subject, email, email_verified)
       VALUES
       ($1, $4, 'google', 'sub_1', 'alice.dev@gmail.com', TRUE),
       ($2, $5, 'google', 'sub_2', 'bob@gmail.com', TRUE),
       ($3, $6, 'google', 'sub_3', 'charlie@gmail.com', TRUE)`,
      [
        crypto.randomUUID(),
        crypto.randomUUID(),
        crypto.randomUUID(),
        pGoogleAuto,
        pGoogleCustom,
        pTraditionalLinked,
      ]
    );

    // Ejecutar migración 009 mediante migrador oficial
    await runMigrations(db);

    const check = await db.query<{
      id: string;
      username: string;
      needs_username_setup: boolean;
    }>('SELECT id, username, needs_username_setup FROM players');
    const byId = new Map(check.rows.map((r) => [r.id, r]));

    expect(byId.get(pGoogleAuto)?.needs_username_setup).toBe(true);
    expect(byId.get(pGoogleCustom)?.needs_username_setup).toBe(false);
    expect(byId.get(pGoogleCustom)?.username).toBe('ChosenHeroName');
    expect(byId.get(pTraditionalLinked)?.needs_username_setup).toBe(false);
    expect(byId.get(pTraditionalLinked)?.username).toBe('charlie');
  });

  it('9, 10, 11 y 12: salas online conservan 24 chars, impiden suplantación, bloquean USERNAME_SETUP_REQUIRED y permiten invitados', async () => {
    const db = await createMigratedDb();
    cleanups.push(() => db.close());

    const app = await createAnimeTowerServer({
      database: db,
      googleClientId: 'test-google-client-id',
      verifyGoogleIdToken: async (token: string) => ({
        sub: `sub_${token}`,
        email: `${token}@gmail.com`,
        emailNormalized: `${token.toLowerCase()}@gmail.com`,
        emailVerified: true,
        name: token,
        jti: `jti_${token}_${Date.now()}`,
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    });
    cleanups.push(() => app.close());

    await new Promise<void>((resolve) => {
      app.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const port = (app.httpServer.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const wsUrl = `ws://127.0.0.1:${port}/ws/rooms`;

    // 11. Usuario Google pendiente de configurar username NO puede crear ni entrar en salas
    const gRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ credential: 'header.payload.sig_pendingplayer_0001' }),
    });
    const pendingCookie = extractCookieHeader(gRes.headers.get('set-cookie'));
    const blockedCreate = await openWsAndSend(wsUrl, pendingCookie, {
      type: 'room:create',
      mode: 'versus',
      playerName: 'BypassAttempt',
    });
    expect(blockedCreate.type).toBe('room:error');
    expect(blockedCreate.code).toBe('USERNAME_SETUP_REQUIRED');

    // 9 y 10. Usuario autenticado con 24 chars conserva nombre completo e ignora msg.playerName
    const reg24 = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        username: 'Exact24CharUserName_0001',
        password: 'Password123!',
      }),
    });
    const cookie24 = extractCookieHeader(reg24.headers.get('set-cookie'));
    const createdMsg = await openWsAndSend(wsUrl, cookie24, {
      type: 'room:create',
      mode: 'versus',
      playerName: 'ImpostorName',
    });
    expect(createdMsg.type).toBe('room:joined');
    const createdState = createdMsg.state as {
      code: string;
      players: Array<{ name: string }>;
    };
    expect(createdState.players[0].name).toBe('Exact24CharUserName_0001');
    expect(createdState.players[0].name.length).toBe(24);

    // 12. Invitado conserva nombre temporal (sanitizado a 18 chars) al entrar a la sala
    const guestJoined = await openWsAndSend(wsUrl, null, {
      type: 'room:join',
      code: createdState.code,
      playerName: 'InvitadoTemporal',
    });
    expect(guestJoined.type).toBe('room:joined');
    const joinedState = guestJoined.state as {
      players: Array<{ name: string }>;
    };
    const guestPlayer = joinedState.players.find((p) => p.name === 'InvitadoTemporal');
    expect(guestPlayer?.name).toBe('InvitadoTemporal');

    // Keep AuthRepository import used
    expect(typeof AuthRepository).toBe('function');
  });
});
