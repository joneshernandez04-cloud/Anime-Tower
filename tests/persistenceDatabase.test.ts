import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { runMigrations } from '../src/server/db/migrator.ts';
import {
  createDatabaseFromEnv,
  DisabledDatabase,
  resolveSslConfig,
} from '../src/server/db/pool.ts';
import { DatabaseUnavailableError } from '../src/server/db/types.ts';
import { redactSensitiveText } from '../src/server/security/safeLogger.ts';
import { PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

describe('PostgreSQL connection layer, migrations & degraded mode', () => {
  const cleanupFns: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanupFns.length > 0) {
      const fn = cleanupFns.pop();
      if (fn) await fn();
    }
  });

  it('uses DisabledDatabase honestly when DATABASE_URL is absent and keeps guest mode operational', async () => {
    const db = createDatabaseFromEnv({});
    expect(db).toBeInstanceOf(DisabledDatabase);
    expect(db.isConfigured()).toBe(false);
    expect(await db.ping()).toEqual({
      configured: false,
      status: 'disabled',
      driver: 'none',
      latencyMs: null,
    });
    await expect(db.query('SELECT 1')).rejects.toBeInstanceOf(
      DatabaseUnavailableError
    );

    const server = createAnimeTowerServer({ database: db });
    cleanupFns.push(() => server.close());
    await new Promise<void>((resolve) =>
      server.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Health works and reports persistence disabled cleanly
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = await healthRes.json();
    expect(health.status).toBe('ok');
    expect(health.persistence).toMatchObject({
      configured: false,
      status: 'disabled',
    });

    // /api/auth/me cleanly tells the client Guest mode is active
    const meRes = await fetch(`${baseUrl}/api/auth/me`);
    expect(meRes.status).toBe(200);
    const me = await meRes.json();
    expect(me).toMatchObject({
      authenticated: false,
      mode: 'guest',
      persistenceEnabled: false,
      player: null,
    });

    // DB-backed endpoints return honest 503 DATABASE_UNAVAILABLE (never fake memory persistence)
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'guest_user', password: 'Password123!' }),
    });
    expect(regRes.status).toBe(503);
    const regBody = await regRes.json();
    expect(regBody.code).toBe('DATABASE_UNAVAILABLE');

    const rankRes = await fetch(`${baseUrl}/api/rankings`);
    expect(rankRes.status).toBe(503);
  });

  it('resolves SSL policy safely across Neon, Supabase, Render, and localhost URLs', () => {
    expect(
      resolveSslConfig('postgresql://user:pass@localhost:5432/anime_tower')
    ).toBe(false);
    expect(
      resolveSslConfig(
        'postgresql://user:pass@ep-cool-fire.us-east-2.aws.neon.tech/neondb?sslmode=require'
      )
    ).toEqual({ rejectUnauthorized: true });
    expect(
      resolveSslConfig(
        'postgresql://user:pass@db.supabase.co:5432/postgres',
        'false'
      )
    ).toBe(false);
    expect(
      resolveSslConfig(
        'postgresql://user:pass@dpg-xxxx.oregon-postgres.render.com/animetower',
        undefined,
        'false'
      )
    ).toEqual({ rejectUnauthorized: false });
  });

  it('applies versioned SQL migrations idempotently and detects tampered checksums', async () => {
    const db = new PgliteTestDatabase(new PGlite());
    cleanupFns.push(() => db.close());

    const first = await runMigrations(db);
    expect(first.applied).toEqual([
      '001_initial_schema.sql',
      '002_economy_and_avatars.sql',
      '003_missions_and_achievements.sql',
      '004_google_identity_auth.sql',
      '005_answer_learning.sql',
      '006_question_analytics.sql',
      '007_question_analytics_players.sql',
      '008_ai_question_bank.sql',
      '009_username_identity.sql',
      '010_online_rewards.sql',
      '011_daily_challenge.sql',
      '012_tournaments.sql',
      '013_tournament_min_4.sql',
      '014_capitan_otaku.sql',
      '015_daily_challenge_modes.sql',
    ]);
    expect(first.skipped).toEqual([]);

    // Re-running migrations skips already-applied versions cleanly
    const second = await runMigrations(db);
    expect(second.applied).toEqual([]);
    expect(second.skipped).toEqual([
      '001_initial_schema.sql',
      '002_economy_and_avatars.sql',
      '003_missions_and_achievements.sql',
      '004_google_identity_auth.sql',
      '005_answer_learning.sql',
      '006_question_analytics.sql',
      '007_question_analytics_players.sql',
      '008_ai_question_bank.sql',
      '009_username_identity.sql',
      '010_online_rewards.sql',
      '011_daily_challenge.sql',
      '012_tournaments.sql',
      '013_tournament_min_4.sql',
      '014_capitan_otaku.sql',
      '015_daily_challenge_modes.sql',
    ]);

    // Verify all expected relational tables exist
    const tablesRes = await db.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
    );
    const names = tablesRes.rows.map((r) => r.tablename);
    expect(names).toEqual(
      expect.arrayContaining([
        'economy_transactions',
        'local_migrations',
        'match_participants',
        'matches',
        'player_achievements',
        'player_avatars',
        'player_identities',
        'player_missions',
        'player_sessions',
        'player_stats',
        'player_topic_stats',
        'player_wallets',
        'players',
        'room_snapshots',
        'schema_migrations',
      ])
    );

    // Checksum tampering detection
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anime-tower-mig-'));
    cleanupFns.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    fs.writeFileSync(
      path.join(tmpDir, '001_initial_schema.sql'),
      '-- tampered migration\nSELECT 1;\n',
      'utf8'
    );
    await expect(runMigrations(db, tmpDir)).rejects.toThrow(/checksum mismatch/i);
  });

  it('rolls back ACID transactions atomically on mid-transaction failure', async () => {
    const db = new PgliteTestDatabase(new PGlite());
    cleanupFns.push(() => db.close());
    await runMigrations(db);

    await expect(
      db.withTransaction(async (tx) => {
        await tx.query(
          `
          INSERT INTO players (id, username, username_normalized, display_name, password_hash, password_salt)
          VALUES ($1, 'rollback_user', 'rollback_user', 'Rollback', 'hash', 'salt')
          `,
          ['11111111-1111-4111-8111-111111111111']
        );
        throw new Error('Simulated failure after insert');
      })
    ).rejects.toThrow('Simulated failure after insert');

    const check = await db.query(
      `SELECT id FROM players WHERE username_normalized = 'rollback_user'`
    );
    expect(check.rows).toHaveLength(0);
  });

  it('redacts DATABASE_URL, postgres credentials, session cookies, and passwords in logs', () => {
    const raw =
      'Failed connecting DATABASE_URL=postgresql://admin:superSecret99@ep-test.neon.tech/db?sslmode=require cookie anime_tower_session=abc123secretToken {"password":"MyPassword123"}';
    const safe = redactSensitiveText(raw, 400);
    expect(safe).not.toContain('superSecret99');
    expect(safe).not.toContain('abc123secretToken');
    expect(safe).not.toContain('MyPassword123');
    expect(safe).toContain('[REDACTED]');
  });

  it('degrades gracefully during a runtime PostgreSQL outage without breaking /api/health or guest rooms', async () => {
    const failingDb = {
      driverName: 'pg' as const,
      isConfigured: () => true,
      query: async () => {
        throw new DatabaseUnavailableError(
          'PostgreSQL connection refused: postgresql://admin:leakSecret@host/db'
        );
      },
      withTransaction: async () => {
        throw new DatabaseUnavailableError('PostgreSQL connection refused');
      },
      ping: async () => ({
        configured: true,
        status: 'degraded' as const,
        driver: 'pg' as const,
        latencyMs: 12,
        error: 'ECONNREFUSED',
      }),
      close: async () => undefined,
    };

    const server = createAnimeTowerServer({ database: failingDb });
    cleanupFns.push(() => server.close());
    await new Promise<void>((resolve) =>
      server.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    // /api/health remains 200 so Render does not crash-loop the game server during transient DB hiccups
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = await healthRes.json();
    expect(health.status).toBe('ok');
    expect(health.persistence).toMatchObject({
      configured: true,
      status: 'degraded',
      driver: 'pg',
    });
    expect(JSON.stringify(health)).not.toContain('leakSecret');

    // Persistence routes fail cleanly with 503 DATABASE_UNAVAILABLE and zero secret leaks
    const rankRes = await fetch(`${baseUrl}/api/rankings`);
    expect(rankRes.status).toBe(503);
    const rankBody = await rankRes.json();
    expect(rankBody.code).toBe('DATABASE_UNAVAILABLE');
    expect(JSON.stringify(rankBody)).not.toContain('leakSecret');

    const validSessionCookie =
      'anime_tower_session=validOpaqueSessionToken1234567890abcdef1234';

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: validSessionCookie },
    });
    expect(meRes.status).toBe(503);
    const meBody = await meRes.json();
    expect(meBody.code).toBe('DATABASE_UNAVAILABLE');
    expect(JSON.stringify(meBody)).not.toContain('leakSecret');

    const statsRes = await fetch(`${baseUrl}/api/profile/stats`, {
      headers: { Cookie: validSessionCookie },
    });
    expect(statsRes.status).toBe(503);
    const statsBody = await statsRes.json();
    expect(statsBody.code).toBe('DATABASE_UNAVAILABLE');
    expect(JSON.stringify(statsBody)).not.toContain('leakSecret');

    // Non-DB room lookup still responds cleanly ({ exists: false }, never 500 crash)
    const roomRes = await fetch(`${baseUrl}/api/rooms/ABC234`);
    expect(roomRes.status).toBe(200);
    const roomBody = await roomRes.json();
    expect(roomBody.exists).toBe(false);
  });
});

