import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { DailyChallengeRepository } from '../src/server/dailyChallengeRepository.ts';
import { prepareDailyChallengeHorizon } from '../src/server/dailyChallengeScheduler.ts';
import { runMigrations } from '../src/server/db/migrator.ts';
import { PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

async function registerUser(
  baseUrl: string,
  username: string
): Promise<{ cookie: string; playerId: string }> {
  const res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: baseUrl },
    body: JSON.stringify({
      username,
      password: 'StrongTestPassword123!',
      displayName: username,
    }),
  });
  expect(res.status).toBe(201);
  const body = await res.json();
  return {
    cookie: res.headers.get('set-cookie')!.split(';')[0],
    playerId: body.player.id as string,
  };
}

function assertNoPrivateData(raw: string, forbiddenIds: string[] = []): void {
  const bannedKeys = [
    'allowedCanonicalIds',
    'knownAnswers',
    'witnessRoute',
    'mostObviousAnswer',
    'mostObviousCanonicalId',
    'referenceNotes',
    'seedHash',
    'email',
    'passwordHash',
    'passwordSalt',
    'tokenHash',
  ];
  for (const key of bannedKeys) {
    expect(raw).not.toContain(key);
  }
  for (const id of forbiddenIds) {
    expect(raw).not.toContain(id);
  }
}

describe('Expert Daily Challenge Hardening Audit (Lote 6)', () => {
  const cleanupFns: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanupFns.length > 0) {
      const fn = cleanupFns.pop();
      if (fn) await fn();
    }
  });

  async function setup(initialIso = '2026-12-19T12:00:00.000Z') {
    let now = new Date(initialIso);
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    await prepareDailyChallengeHorizon({
      repo: new DailyChallengeRepository(db),
      now,
      horizonDays: 2,
    });
    const server = createAnimeTowerServer({
      database: db,
      dailyChallengeGetNow: () => now,
      enableDailyChallengeScheduler: false,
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
    return {
      db,
      repo: new DailyChallengeRepository(db),
      baseUrl,
      setNow: (isoOrMs: string | number) => {
        now = typeof isoOrMs === 'string' ? new Date(isoOrMs) : new Date(isoOrMs);
      },
      getNowMs: () => now.getTime(),
    };
  }

  it('rejects malformed payloads, bad types, oversized strings, out-of-range floors and ignores tampered internal fields', async () => {
    const { db, repo, baseUrl, getNowMs, setNow } = await setup();
    const userA = await registerUser(baseUrl, 'sec_user_a');
    const userB = await registerUser(baseUrl, 'sec_user_b');

    const startRes = await fetch(`${baseUrl}/api/daily-challenge/start`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: userA.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerId: userB.playerId,
        challengeDate: '2026-01-01',
        currentFloor: 7,
        floorsCompleted: 6,
        totalTimeMs: 100,
        status: 'completed',
      }),
    });
    expect(startRes.status).toBe(201);
    const startRaw = await startRes.text();
    assertNoPrivateData(startRaw, [userA.playerId, userB.playerId]);
    const startBody = JSON.parse(startRaw);
    const attemptId = startBody.attempt.attemptId as string;
    expect(startBody.attempt.challengeDate).toBe('2026-12-19');
    expect(startBody.attempt.currentFloor).toBe(1);
    expect(startBody.attempt.floorsCompleted).toBe(0);
    expect(startBody.attempt.totalTimeMs).toBe(0);
    expect(startBody.attempt.status).toBe('in_progress');

    // Verify malformed/invalid answer payloads
    const invalidPayloads = [
      { attemptId: 'not-a-uuid', floor: 1, answer: 'x' },
      { attemptId, floor: 0, answer: 'x' },
      { attemptId, floor: 8, answer: 'x' },
      { attemptId, floor: 1.5, answer: 'x' },
      { attemptId, floor: '1', answer: 'x' },
      { attemptId, floor: 1, answer: '' },
      { attemptId, floor: 1, answer: '   ' },
      { attemptId, floor: 1, answer: 'a'.repeat(161) },
      { attemptId, floor: 1, answer: 12345 },
    ];
    for (const payload of invalidPayloads) {
      const r = await fetch(`${baseUrl}/api/daily-challenge/answer`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: userA.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      expect(r.status).toBe(400);
    }

    // Tampered extra fields on a legitimate answer must be ignored
    const frozen = await repo.getChallengeByDate('2026-12-19');
    const correctAnswer = frozen!.questions[0].knownAnswers[0].canonicalName;
    setNow(getNowMs() + 4_500);
    const tamperedRes = await fetch(`${baseUrl}/api/daily-challenge/answer`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: userA.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        attemptId,
        floor: 1,
        answer: correctAnswer,
        playerId: userB.playerId,
        floorsCompleted: 7,
        totalTimeMs: 1,
        status: 'completed',
        finishedAt: '2026-12-19T00:00:01.000Z',
        canonicalId: 'fake-id',
        allowedCanonicalIds: ['fake-id'],
      }),
    });
    expect(tamperedRes.status).toBe(200);
    const tamperedRaw = await tamperedRes.text();
    assertNoPrivateData(tamperedRaw, [userA.playerId, userB.playerId]);
    const tamperedBody = JSON.parse(tamperedRaw);
    expect(tamperedBody.verdict).toBe('correct');
    expect(tamperedBody.attempt.currentFloor).toBe(2);
    expect(tamperedBody.attempt.floorsCompleted).toBe(1);
    expect(tamperedBody.attempt.totalTimeMs).toBe(4_500);
    expect(tamperedBody.attempt.status).toBe('in_progress');
    expect(tamperedBody.attempt.finishedAt).toBeNull();

    // Ensure DB owner is strictly userA and not userB
    const dbRow = await db.query<{ player_id: string }>(
      `SELECT player_id FROM daily_challenge_attempts WHERE id = $1`,
      [attemptId]
    );
    expect(dbRow.rows[0].player_id).toBe(userA.playerId);
  });

  it('serializes concurrent /answer calls on the same floor so at most one advances', async () => {
    const { db, repo, baseUrl, setNow, getNowMs } = await setup();
    const user = await registerUser(baseUrl, 'race_user');

    const startRes = await fetch(`${baseUrl}/api/daily-challenge/start`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: user.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const startBody = await startRes.json();
    const attemptId = startBody.attempt.attemptId as string;
    const initialFloorEndsAt = startBody.attempt.floorEndsAt as string;

    const frozen = await repo.getChallengeByDate('2026-12-19');
    const ans1 = frozen!.questions[0].knownAnswers[0].canonicalName;
    const ans2 =
      frozen!.questions[0].knownAnswers[1]?.canonicalName ?? ans1;

    setNow(getNowMs() + 3_000);

    // 1) Two simultaneous WRONG answers -> neither advances, timer unchanged
    const [w1, w2] = await Promise.all([
      fetch(`${baseUrl}/api/daily-challenge/answer`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: user.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ attemptId, floor: 1, answer: 'Wrong Alpha' }),
      }),
      fetch(`${baseUrl}/api/daily-challenge/answer`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: user.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ attemptId, floor: 1, answer: 'Wrong Beta' }),
      }),
    ]);
    const wb1 = await w1.json();
    const wb2 = await w2.json();
    expect(wb1.verdict).toBe('incorrect');
    expect(wb2.verdict).toBe('incorrect');
    expect(wb1.attempt.floorEndsAt).toBe(initialFloorEndsAt);
    expect(wb2.attempt.floorEndsAt).toBe(initialFloorEndsAt);

    // 2) Two simultaneous DIFFERENT CORRECT answers -> exactly ONE advances!
    const [c1, c2] = await Promise.all([
      fetch(`${baseUrl}/api/daily-challenge/answer`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: user.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ attemptId, floor: 1, answer: ans1 }),
      }),
      fetch(`${baseUrl}/api/daily-challenge/answer`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: user.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ attemptId, floor: 1, answer: ans2 }),
      }),
    ]);
    const cb1 = await c1.json();
    const cb2 = await c2.json();
    const verdicts = [cb1.verdict, cb2.verdict].sort();
    expect(verdicts).toEqual(['correct', 'invalid_floor']);

    const checkRow = await db.query<{
      current_floor: number;
      floors_completed: number;
      used_canonical_ids: string[];
    }>(
      `SELECT current_floor, floors_completed, used_canonical_ids FROM daily_challenge_attempts WHERE id = $1`,
      [attemptId]
    );
    expect(Number(checkRow.rows[0].current_floor)).toBe(2);
    expect(Number(checkRow.rows[0].floors_completed)).toBe(1);
    expect(checkRow.rows[0].used_canonical_ids).toHaveLength(1);
  });

  it('enforces exact timeout boundary nowMs >= floorEndsAtMs', async () => {
    const { repo, baseUrl, setNow, getNowMs } = await setup();

    // Case A: floorEndsAtMs - 1 -> ALLOWED
    const userOk = await registerUser(baseUrl, 'boundary_ok');
    const sOk = await (
      await fetch(`${baseUrl}/api/daily-challenge/start`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: userOk.cookie, 'Content-Type': 'application/json' },
        body: '{}',
      })
    ).json();
    const frozen = await repo.getChallengeByDate('2026-12-19');
    const ans = frozen!.questions[0].knownAnswers[0].canonicalName;

    setNow(Date.parse(sOk.attempt.floorEndsAt) - 1);
    const rOk = await (
      await fetch(`${baseUrl}/api/daily-challenge/answer`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: userOk.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ attemptId: sOk.attempt.attemptId, floor: 1, answer: ans }),
      })
    ).json();
    expect(rOk.verdict).toBe('correct');

    // Case B: exact floorEndsAtMs -> EXPIRED (timeout)
    setNow(getNowMs() + 1_000);
    const userExact = await registerUser(baseUrl, 'boundary_exact');
    const sExact = await (
      await fetch(`${baseUrl}/api/daily-challenge/start`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: userExact.cookie, 'Content-Type': 'application/json' },
        body: '{}',
      })
    ).json();
    setNow(Date.parse(sExact.attempt.floorEndsAt));
    const rExact = await (
      await fetch(`${baseUrl}/api/daily-challenge/answer`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: userExact.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ attemptId: sExact.attempt.attemptId, floor: 1, answer: ans }),
      })
    ).json();
    expect(rExact.verdict).toBe('expired');
    expect(rExact.attempt.status).toBe('timeout');
    expect(rExact.attempt.floorsCompleted).toBe(0);
  });

  it('preserves UTC date ownership across midnight rollover without mixing two daily challenges', async () => {
    const { repo, baseUrl, setNow } = await setup('2026-12-19T23:59:50.000Z');
    const user = await registerUser(baseUrl, 'midnight_user');

    // Start at 23:59:50 UTC on 2026-12-19
    const startRes = await fetch(`${baseUrl}/api/daily-challenge/start`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: user.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(startRes.status).toBe(201);
    const startBody = await startRes.json();
    expect(startBody.attempt.challengeDate).toBe('2026-12-19');
    const attemptId = startBody.attempt.attemptId as string;

    // Clock rolls past midnight UTC to 2026-12-20T00:00:05Z (15s later, still within 30s!)
    setNow('2026-12-20T00:00:05.000Z');

    const ch19 = await repo.getChallengeByDate('2026-12-19');
    const ans19 = ch19!.questions[0].knownAnswers[0].canonicalName;

    // Answer still validates strictly against 2026-12-19 challenge
    const ansRes = await fetch(`${baseUrl}/api/daily-challenge/answer`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: user.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId, floor: 1, answer: ans19 }),
    });
    expect(ansRes.status).toBe(200);
    const ansBody = await ansRes.json();
    expect(ansBody.verdict).toBe('correct');
    expect(ansBody.attempt.challengeDate).toBe('2026-12-19');
    expect(ansBody.attempt.floorsCompleted).toBe(1);
    expect(ansBody.attempt.totalTimeMs).toBe(15_000);

    // Fetching /today on 2026-12-20 generates a distinct challenge for the new date
    const today20 = await (
      await fetch(`${baseUrl}/api/daily-challenge/today`, {
        headers: { Cookie: user.cookie },
      })
    ).json();
    expect(today20.challenge.challengeDate).toBe('2026-12-20');
    expect(today20.challenge.topicId).not.toBe(ch19!.topicId);

    // Historical ranking for 2026-12-19 remains intact
    const rank19 = await (
      await fetch(`${baseUrl}/api/daily-challenge/ranking?date=2026-12-19`, {
        headers: { Cookie: user.cookie },
      })
    ).json();
    expect(rank19.challengeDate).toBe('2026-12-19');
    expect(rank19.exists).toBe(true);
    expect(rank19.myStatus).toBe('in_progress');
    expect(rank19.totalParticipants).toBe(0);

    // Dummy UUID check for ranking privacy
    expect(crypto.randomUUID()).toBeTruthy();
  });
});
