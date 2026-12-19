import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { generateDailyChallengeDefinition } from '../src/server/dailyChallengeQuestionProvider.ts';
import { DailyChallengeRepository } from '../src/server/dailyChallengeRepository.ts';
import { runMigrations } from '../src/server/db/migrator.ts';
import { DisabledDatabase } from '../src/server/db/pool.ts';
import { PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

async function insertPlayer(
  db: PgliteTestDatabase,
  username: string,
  displayName: string,
  avatarId = 'goku_saiyan',
  email?: string
): Promise<string> {
  const id = crypto.randomUUID();
  await db.query(
    `
    INSERT INTO players (id, username, username_normalized, display_name, email, email_normalized)
    VALUES ($1, $2, $3, $4, $5, $6)
    `,
    [
      id,
      username,
      username.toLowerCase(),
      displayName,
      email ?? null,
      email ? email.toLowerCase() : null,
    ]
  );
  await db.query(
    `
    INSERT INTO player_wallets (player_id, balance, lifetime_earned, lifetime_spent, active_avatar_id)
    VALUES ($1, 0, 0, 0, $2)
    `,
    [id, avatarId]
  );
  return id;
}

async function insertAttempt(params: {
  db: PgliteTestDatabase;
  id?: string;
  challengeId: string;
  challengeDate: string;
  playerId: string;
  status: 'in_progress' | 'completed' | 'failed' | 'timeout' | 'abandoned';
  floorsCompleted: number;
  totalTimeMs: number;
  finishedAt: string | null;
}): Promise<string> {
  const id = params.id ?? crypto.randomUUID();
  await params.db.query(
    `
    INSERT INTO daily_challenge_attempts (
      id, daily_challenge_id, player_id, challenge_date, status,
      current_floor, floors_completed, total_time_ms,
      floor_started_at, floor_ends_at, started_at, finished_at
    )
    VALUES (
      $1, $2, $3, $4::date, $5,
      7, $6, $7,
      '2026-12-19T12:00:00.000Z'::timestamptz,
      '2026-12-19T12:00:30.000Z'::timestamptz,
      '2026-12-19T12:00:00.000Z'::timestamptz,
      $8::timestamptz
    )
    `,
    [
      id,
      params.challengeId,
      params.playerId,
      params.challengeDate,
      params.status,
      params.floorsCompleted,
      params.totalTimeMs,
      params.finishedAt,
    ]
  );
  return id;
}

async function registerAndGetSession(
  baseUrl: string,
  username: string,
  displayName: string
): Promise<{ cookie: string; playerId: string }> {
  const res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: baseUrl },
    body: JSON.stringify({
      username,
      password: 'StrongTestPassword123!',
      displayName,
    }),
  });
  expect(res.status).toBe(201);
  const body = await res.json();
  const setCookie = res.headers.get('set-cookie');
  expect(setCookie).toBeTruthy();
  return {
    cookie: setCookie!.split(';')[0],
    playerId: body.player.id as string,
  };
}

describe('Expert Daily Challenge Ranking (Lote 5)', () => {
  const cleanupFns: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanupFns.length > 0) {
      const fn = cleanupFns.pop();
      if (fn) await fn();
    }
  });

  async function setup(nowIso = '2026-12-19T18:00:00.000Z') {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    const repo = new DailyChallengeRepository(db);
    const def = generateDailyChallengeDefinition({
      challengeDate: '2026-12-19',
      createdAt: '2026-12-19T00:00:00.000Z',
    });
    if (!def.ok) throw new Error(def.message);
    const { challenge } = await repo.createChallengeIfNotExists(def.definition);

    const server = createAnimeTowerServer({
      database: db,
      dailyChallengeGetNow: () => new Date(nowIso),
    });
    await new Promise<void>((resolve) =>
      server.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    cleanupFns.push(async () => {
      await server.close();
      await db.close();
    });
    return { db, repo, challenge, baseUrl };
  }

  it('orders strictly by floors_completed DESC, total_time_ms ASC, finished_at ASC, id ASC and filters invalid statuses', async () => {
    const { db, repo, challenge } = await setup();

    const p1 = await insertPlayer(db, 'p_seven_fast', 'Siete Rápido');
    const p2 = await insertPlayer(db, 'p_seven_slow_early', 'Siete Lento Early');
    const p3 = await insertPlayer(db, 'p_seven_tie_low_id', 'Empate ID Menor');
    const p4 = await insertPlayer(db, 'p_seven_tie_high_id', 'Empate ID Mayor');
    const p5 = await insertPlayer(db, 'p_five_timeout', 'Cinco Timeout');
    const p6 = await insertPlayer(db, 'p_four_failed', 'Cuatro Failed');
    const pInProg = await insertPlayer(db, 'p_in_prog', 'En Progreso');
    const pAband = await insertPlayer(db, 'p_aband', 'Abandonado');

    await insertAttempt({
      db, challengeId: challenge.id, challengeDate: '2026-12-19',
      playerId: p1, status: 'completed', floorsCompleted: 7, totalTimeMs: 25_000,
      finishedAt: '2026-12-19T12:10:00.000Z',
    });
    await insertAttempt({
      db, challengeId: challenge.id, challengeDate: '2026-12-19',
      playerId: p2, status: 'completed', floorsCompleted: 7, totalTimeMs: 40_000,
      finishedAt: '2026-12-19T12:05:00.000Z',
    });
    // Exact tie on floors, time, AND finished_at -> id ASC decides!
    await insertAttempt({
      db, id: '00000000-0000-0000-0000-000000000002',
      challengeId: challenge.id, challengeDate: '2026-12-19',
      playerId: p4, status: 'completed', floorsCompleted: 7, totalTimeMs: 40_000,
      finishedAt: '2026-12-19T12:06:00.000Z',
    });
    await insertAttempt({
      db, id: '00000000-0000-0000-0000-000000000001',
      challengeId: challenge.id, challengeDate: '2026-12-19',
      playerId: p3, status: 'completed', floorsCompleted: 7, totalTimeMs: 40_000,
      finishedAt: '2026-12-19T12:06:00.000Z',
    });
    await insertAttempt({
      db, challengeId: challenge.id, challengeDate: '2026-12-19',
      playerId: p5, status: 'timeout', floorsCompleted: 5, totalTimeMs: 12_000,
      finishedAt: '2026-12-19T12:01:00.000Z',
    });
    await insertAttempt({
      db, challengeId: challenge.id, challengeDate: '2026-12-19',
      playerId: p6, status: 'failed', floorsCompleted: 4, totalTimeMs: 9_000,
      finishedAt: '2026-12-19T12:01:00.000Z',
    });
    // Must be EXCLUDED:
    await insertAttempt({
      db, challengeId: challenge.id, challengeDate: '2026-12-19',
      playerId: pInProg, status: 'in_progress', floorsCompleted: 6, totalTimeMs: 1_000,
      finishedAt: null,
    });
    await insertAttempt({
      db, challengeId: challenge.id, challengeDate: '2026-12-19',
      playerId: pAband, status: 'abandoned', floorsCompleted: 6, totalTimeMs: 1_000,
      finishedAt: '2026-12-19T12:00:00.000Z',
    });

    const result = await repo.getDailyRanking({ challengeDate: '2026-12-19' });
    expect(result.exists).toBe(true);
    expect(result.totalParticipants).toBe(6);
    expect(result.entries.map((e) => e.displayName)).toEqual([
      'Siete Rápido',
      'Siete Lento Early',
      'Empate ID Menor',
      'Empate ID Mayor',
      'Cinco Timeout',
      'Cuatro Failed',
    ]);
    expect(result.entries.map((e) => e.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(result.myStatus).toBe('guest');
    expect(result.myRank).toBeNull();
    expect(result.myEntry).toBeNull();

    // Verify in_progress & abandoned statuses reported accurately for self
    const inProgView = await repo.getDailyRanking({
      challengeDate: '2026-12-19',
      playerId: pInProg,
    });
    expect(inProgView.myStatus).toBe('in_progress');
    expect(inProgView.myRank).toBeNull();

    const abandView = await repo.getDailyRanking({
      challengeDate: '2026-12-19',
      playerId: pAband,
    });
    expect(abandView.myStatus).toBe('abandoned');
    expect(abandView.myRank).toBeNull();
  });

  it('caps public entries at 50 while returning exact myRank and myEntry for a player outside the top 50', async () => {
    const { db, challenge, baseUrl } = await setup();

    // Insert 54 faster players
    for (let i = 1; i <= 54; i += 1) {
      const pid = await insertPlayer(db, `top_player_${i}`, `Top ${i}`);
      await insertAttempt({
        db,
        challengeId: challenge.id,
        challengeDate: '2026-12-19',
        playerId: pid,
        status: 'completed',
        floorsCompleted: 7,
        totalTimeMs: 10_000 + i * 100,
        finishedAt: '2026-12-19T12:00:00.000Z',
      });
    }

    // Register player #55 via real HTTP auth
    const { cookie, playerId } = await registerAndGetSession(
      baseUrl,
      'late_player_55',
      'Jugador 55'
    );
    await insertAttempt({
      db,
      challengeId: challenge.id,
      challengeDate: '2026-12-19',
      playerId,
      status: 'timeout',
      floorsCompleted: 2,
      totalTimeMs: 8_500,
      finishedAt: '2026-12-19T14:00:00.000Z',
    });

    const res = await fetch(`${baseUrl}/api/daily-challenge/ranking`, {
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    const raw = await res.text();
    // Privacy assertions: no internal IDs, emails, finishedAt or challenge answers
    expect(raw).not.toContain(playerId);
    expect(raw).not.toContain('playerId');
    expect(raw).not.toContain('attemptId');
    expect(raw).not.toContain('finishedAt');
    expect(raw).not.toContain('email');
    expect(raw).not.toContain('allowedCanonicalIds');
    expect(raw).not.toContain('witnessRoute');

    const body = JSON.parse(raw);
    expect(body.exists).toBe(true);
    expect(body.totalParticipants).toBe(55);
    expect(body.entries).toHaveLength(50);
    expect(body.myStatus).toBe('ranked');
    expect(body.myRank).toBe(55);
    expect(body.myEntry).toMatchObject({
      rank: 55,
      displayName: 'Jugador 55',
      floorsCompleted: 2,
      totalTimeMs: 8_500,
      status: 'timeout',
      isCurrentPlayer: true,
    });

    // Unranked player (no attempt)
    const fresh = await registerAndGetSession(baseUrl, 'no_attempt_u', 'Sin Intento');
    const unrankedRes = await fetch(`${baseUrl}/api/daily-challenge/ranking`, {
      headers: { Cookie: fresh.cookie },
    });
    const unrankedBody = await unrankedRes.json();
    expect(unrankedBody.myStatus).toBe('unranked');
    expect(unrankedBody.myRank).toBeNull();
    expect(unrankedBody.myEntry).toBeNull();
  });

  it('validates date parameters, rejects future/invalid dates, and handles missing past challenges honestly', async () => {
    const { baseUrl } = await setup();

    // Invalid date
    const invalidRes = await fetch(
      `${baseUrl}/api/daily-challenge/ranking?date=2026-02-30`
    );
    expect(invalidRes.status).toBe(400);
    expect((await invalidRes.json()).code).toBe('INVALID_DATE');

    // Future date
    const futureRes = await fetch(
      `${baseUrl}/api/daily-challenge/ranking?date=2026-12-20`
    );
    expect(futureRes.status).toBe(400);
    expect((await futureRes.json()).code).toBe('FUTURE_DATE_NOT_ALLOWED');

    // Past date with no persisted challenge
    const pastRes = await fetch(
      `${baseUrl}/api/daily-challenge/ranking?date=2026-12-01`
    );
    expect(pastRes.status).toBe(200);
    const pastBody = await pastRes.json();
    expect(pastBody).toMatchObject({
      challengeDate: '2026-12-01',
      exists: false,
      totalParticipants: 0,
      entries: [],
      myRank: null,
      myStatus: 'guest',
      myEntry: null,
    });
  });

  it('returns HTTP 503 when database is disabled', async () => {
    const server = createAnimeTowerServer({ database: new DisabledDatabase() });
    await new Promise<void>((resolve) =>
      server.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    cleanupFns.push(() => server.close());

    const res = await fetch(`${baseUrl}/api/daily-challenge/ranking`);
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('DATABASE_UNAVAILABLE');
  });
});
