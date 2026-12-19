import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { DailyChallengeRepository } from '../src/server/dailyChallengeRepository.ts';
import { prepareDailyChallengeHorizon } from '../src/server/dailyChallengeScheduler.ts';
import { runMigrations } from '../src/server/db/migrator.ts';
import { DisabledDatabase } from '../src/server/db/pool.ts';
import { PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

async function registerAndGetCookie(
  baseUrl: string,
  username: string
): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: baseUrl,
    },
    body: JSON.stringify({
      username,
      password: 'StrongTestPassword123!',
      displayName: username,
    }),
  });
  expect(res.status).toBe(201);
  const setCookie = res.headers.get('set-cookie');
  expect(setCookie).toBeTruthy();
  return setCookie!.split(';')[0];
}

function assertNoPrivateLeak(rawJson: string): void {
  expect(rawJson).not.toContain('allowedCanonicalIds');
  expect(rawJson).not.toContain('knownAnswers');
  expect(rawJson).not.toContain('witnessRoute');
  expect(rawJson).not.toContain('mostObviousAnswer');
  expect(rawJson).not.toContain('mostObviousCanonicalId');
  expect(rawJson).not.toContain('referenceNotes');
  expect(rawJson).not.toContain('seedHash');
}

describe('Expert Daily Challenge HTTP API (Lote 4)', () => {
  const cleanupFns: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanupFns.length > 0) {
      const fn = cleanupFns.pop();
      if (fn) await fn();
    }
  });

  async function setupServer(initialNowIso = '2026-12-19T12:00:00.000Z') {
    let currentNow = new Date(initialNowIso);
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    await prepareDailyChallengeHorizon({
      repo: new DailyChallengeRepository(db),
      now: currentNow,
      horizonDays: 2,
    });
    const server = createAnimeTowerServer({
      database: db,
      dailyChallengeGetNow: () => currentNow,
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
      baseUrl,
      setNow: (ms: number) => {
        currentNow = new Date(ms);
      },
      getNowMs: () => currentNow.getTime(),
    };
  }

  it('serves HTTP 503 honestly when database is disabled', async () => {
    const server = createAnimeTowerServer({ database: new DisabledDatabase() });
    await new Promise<void>((resolve) =>
      server.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    cleanupFns.push(() => server.close());

    const res = await fetch(`${baseUrl}/api/daily-challenge/today`);
    expect(res.status).toBe(503);
    const data = await res.json();
    expect(data.code).toBe('DATABASE_UNAVAILABLE');
  });

  it('allows guests to view public metadata without leaking private fields, and blocks /start and /answer with 401', async () => {
    const { baseUrl } = await setupServer();

    const todayRes = await fetch(`${baseUrl}/api/daily-challenge/today`);
    expect(todayRes.status).toBe(200);
    const raw = await todayRes.text();
    assertNoPrivateLeak(raw);
    const body = JSON.parse(raw);
    expect(body.authenticated).toBe(false);
    expect(body.attempt).toBeNull();
    expect(body.question).toBeNull();
    expect(body.challenge).toMatchObject({
      challengeDate: '2026-12-19',
      totalFloors: 7,
      floorDurationSeconds: 30,
      difficulty: 'expert',
      maxCanonicalAnswersByFloor: [4, 4, 3, 3, 2, 2, 1],
    });

    const startRes = await fetch(`${baseUrl}/api/daily-challenge/start`, {
      method: 'POST',
      headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(startRes.status).toBe(401);

    const answerRes = await fetch(`${baseUrl}/api/daily-challenge/answer`, {
      method: 'POST',
      headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        attemptId: '00000000-0000-0000-0000-000000000001',
        floor: 1,
        answer: 'test',
      }),
    });
    expect(answerRes.status).toBe(401);
  });

  it('handles start, concurrent start, resume without resetting timer, wrong retry, duplicate, wrong owner, invalid floor, and full 7-floor win', async () => {
    const { db, baseUrl, setNow, getNowMs } = await setupServer();
    const cookieA = await registerAndGetCookie(baseUrl, 'player_alpha');
    const cookieB = await registerAndGetCookie(baseUrl, 'player_beta');

    // Concurrent /start calls from same player must produce exactly ONE attempt
    const [s1, s2] = await Promise.all([
      fetch(`${baseUrl}/api/daily-challenge/start`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: cookieA, 'Content-Type': 'application/json' },
        body: '{}',
      }),
      fetch(`${baseUrl}/api/daily-challenge/start`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: cookieA, 'Content-Type': 'application/json' },
        body: '{}',
      }),
    ]);
    expect([s1.status, s2.status].sort()).toEqual([200, 201]);
    const s1Text = await s1.text();
    const s2Text = await s2.text();
    assertNoPrivateLeak(s1Text);
    assertNoPrivateLeak(s2Text);
    const d1 = JSON.parse(s1Text);
    const d2 = JSON.parse(s2Text);
    expect(d1.attempt.attemptId).toBe(d2.attempt.attemptId);
    const attemptId = d1.attempt.attemptId as string;
    const originalFloorEndsAt = d1.attempt.floorEndsAt as string;

    // Advance 7s -> incorrect answer must NOT reset floorEndsAt
    setNow(getNowMs() + 7_000);
    const wrongRes = await fetch(`${baseUrl}/api/daily-challenge/answer`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        attemptId,
        floor: 1,
        answer: 'Respuesta Totalmente Falsa XYZ',
      }),
    });
    expect(wrongRes.status).toBe(200);
    const wrongBody = await wrongRes.json();
    expect(wrongBody.verdict).toBe('incorrect');
    expect(wrongBody.attempt.currentFloor).toBe(1);
    expect(wrongBody.attempt.floorsCompleted).toBe(0);
    expect(wrongBody.attempt.floorEndsAt).toBe(originalFloorEndsAt);

    // Resume via /start keeps exact same floorEndsAt
    const resumeRes = await fetch(`${baseUrl}/api/daily-challenge/start`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: cookieA, 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(resumeRes.status).toBe(200);
    const resumeBody = await resumeRes.json();
    expect(resumeBody.resumed).toBe(true);
    expect(resumeBody.attempt.floorEndsAt).toBe(originalFloorEndsAt);

    // Wrong owner cannot submit to player A's attempt
    const hijackRes = await fetch(`${baseUrl}/api/daily-challenge/answer`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: cookieB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId, floor: 1, answer: 'anything' }),
    });
    expect(hijackRes.status).toBe(404);

    // Wrong floor rejected
    const badFloorRes = await fetch(`${baseUrl}/api/daily-challenge/answer`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId, floor: 3, answer: 'anything' }),
    });
    expect(badFloorRes.status).toBe(409);
    const badFloorBody = await badFloorRes.json();
    expect(badFloorBody.verdict).toBe('invalid_floor');

    // Load persisted witness route directly from DB (test-only!) to complete all 7 floors
    const repo = new DailyChallengeRepository(db);
    const frozen = await repo.getChallengeByDate('2026-12-19');
    expect(frozen).not.toBeNull();

    for (let floor = 1; floor <= 7; floor += 1) {
      const targetId = frozen!.witnessRouteCanonicalIds[floor - 1];
      const entity = frozen!.questions[floor - 1].knownAnswers.find(
        (ka) => ka.canonicalId === targetId
      );
      expect(entity).toBeDefined();

      // Test duplicate rejection on Floor 2 using Floor 1's accepted answer
      if (floor === 2) {
        const prevId = frozen!.witnessRouteCanonicalIds[0];
        const prevEntity = frozen!.questions[0].knownAnswers.find(
          (ka) => ka.canonicalId === prevId
        );
        const dupRes = await fetch(`${baseUrl}/api/daily-challenge/answer`, {
          method: 'POST',
          headers: { Origin: baseUrl, Cookie: cookieA, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            attemptId,
            floor: 2,
            answer: prevEntity!.canonicalName,
          }),
        });
        expect(dupRes.status).toBe(200);
        const dupBody = await dupRes.json();
        expect(dupBody.verdict).toBe('duplicate');
        expect(dupBody.attempt.currentFloor).toBe(2);
      }

      setNow(getNowMs() + 2_000);
      const ansRes = await fetch(`${baseUrl}/api/daily-challenge/answer`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: cookieA, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attemptId,
          floor,
          answer: entity!.canonicalName,
        }),
      });
      expect(ansRes.status).toBe(200);
      const ansRaw = await ansRes.text();
      assertNoPrivateLeak(ansRaw);
      const ansBody = JSON.parse(ansRaw);
      expect(ansBody.verdict).toBe('correct');

      if (floor < 7) {
        expect(ansBody.finished).toBe(false);
        expect(ansBody.attempt.currentFloor).toBe(floor + 1);
        expect(ansBody.attempt.floorsCompleted).toBe(floor);
      } else {
        expect(ansBody.finished).toBe(true);
        expect(ansBody.attempt.status).toBe('completed');
        expect(ansBody.attempt.floorsCompleted).toBe(7);
        expect(ansBody.question).toBeNull();
      }
    }

    // Attempting to restart after completion returns 409
    const restartRes = await fetch(`${baseUrl}/api/daily-challenge/start`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: cookieA, 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(restartRes.status).toBe(409);
    const restartBody = await restartRes.json();
    expect(restartBody.code).toBe('DAILY_ATTEMPT_ALREADY_FINISHED');
  });

  it('expires an attempt as timeout without crediting the current floor when server time exceeds 30s', async () => {
    const { db, baseUrl, setNow, getNowMs } = await setupServer();
    const cookie = await registerAndGetCookie(baseUrl, 'player_timeout');

    const startRes = await fetch(`${baseUrl}/api/daily-challenge/start`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const startBody = await startRes.json();
    const attemptId = startBody.attempt.attemptId as string;

    // Fast-forward server clock 31 seconds
    setNow(getNowMs() + 31_000);

    const repo = new DailyChallengeRepository(db);
    const frozen = await repo.getChallengeByDate('2026-12-19');
    const correctFloor1 = frozen!.questions[0].knownAnswers[0].canonicalName;

    const lateRes = await fetch(`${baseUrl}/api/daily-challenge/answer`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptId, floor: 1, answer: correctFloor1 }),
    });
    expect(lateRes.status).toBe(200);
    const lateBody = await lateRes.json();
    expect(lateBody.verdict).toBe('expired');
    expect(lateBody.finished).toBe(true);
    expect(lateBody.attempt.status).toBe('timeout');
    expect(lateBody.attempt.floorsCompleted).toBe(0);
  });
});
