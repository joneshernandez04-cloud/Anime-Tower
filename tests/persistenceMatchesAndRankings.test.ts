import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { MatchRepository } from '../src/server/db/matchRepository.ts';
import { createMigratedTestDb } from './helpers/pgliteExecutor.ts';

function getCookie(res: Response): string {
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

describe('Match persistence, idempotency, stats & verified competitive rankings', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('persists solo matches atomically, enforces idempotency, and excludes unverified runs from competitive rankings', async () => {
    const db = await createMigratedTestDb();
    const server = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: true,
    });
    cleanups.push(() => server.close());

    await new Promise<void>((resolve) =>
      server.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Register two players
    const r1 = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'goku_rank', displayName: 'Goku', password: 'Password123!' }),
    });
    const cookie1 = getCookie(r1);
    const player1 = (await r1.json()).player;

    const r2 = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'vegeta_rank', displayName: 'Vegeta', password: 'Password123!' }),
    });
    const cookie2 = getCookie(r2);
    const player2 = (await r2.json()).player;

    // Player 1 sends a high unverified single-player client score + retries with the exact same idempotencyKey
    const soloPayload = {
      idempotencyKey: 'solo_run_unique_0001',
      mode: 'infinite',
      topicId: 'dragon-ball',
      score: 25_000,
      correctCount: 25,
      failedCount: 1,
      maxLevelReached: 25,
      bestStreak: 25,
      completedTower: false,
      rank: 'Infinito',
    };

    const firstPost = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify(soloPayload),
    });
    expect(firstPost.status).toBe(201);
    const firstJson = await firstPost.json();
    expect(firstJson.duplicate).toBe(false);
    expect(firstJson.verificationSource).toBe('unverified_client');

    // Duplicate retry must return 200 duplicate:true and NEVER double-count stats
    const retryPost = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify(soloPayload),
    });
    expect(retryPost.status).toBe(200);
    const retryJson = await retryPost.json();
    expect(retryJson.duplicate).toBe(true);
    expect(retryJson.matchId).toBe(firstJson.matchId);

    // Check Player 1 stats: gamesPlayed === 1 (not 2!), verifiedMatchesPlayed === 0
    const statsRes = await fetch(`${baseUrl}/api/profile/stats`, {
      headers: { Cookie: cookie1 },
    });
    const statsJson = await statsRes.json();
    expect(statsJson.stats.gamesPlayed).toBe(1);
    expect(statsJson.stats.infiniteGamesPlayed).toBe(1);
    expect(statsJson.stats.infiniteBestFloor).toBe(25);
    expect(statsJson.stats.verifiedMatchesPlayed).toBe(0);

    // Official competitive ranking MUST remain empty (unverified_client excluded!)
    const emptyRankRes = await fetch(`${baseUrl}/api/rankings?scope=global`);
    expect(emptyRankRes.status).toBe(200);
    const emptyRank = await emptyRankRes.json();
    expect(emptyRank.verificationPolicy).toBe('server_verified_only');
    expect(emptyRank.entries).toHaveLength(0);

    // Now record server-verified competitive matches directly via MatchRepository
    const matchRepo = new MatchRepository(db);
    await matchRepo.recordServerVerifiedMatch({
      idempotencyKey: 'online:room-uuid-1:m1',
      mode: 'versus',
      topicId: 'naruto',
      topicName: 'Naruto',
      roomCode: 'ABC234',
      totalFloorsCleared: 8,
      durationMs: 42_000,
      participants: [
        {
          playerId: player2.id,
          seatIndex: 0,
          displayLabel: 'Vegeta',
          score: 1850,
          correctAnswers: 5,
          totalAnswers: 5,
          maxStreak: 5,
          floorReached: 5,
          placement: 1,
          won: true,
        },
        {
          playerId: player1.id,
          seatIndex: 1,
          displayLabel: 'Goku',
          score: 1400,
          correctAnswers: 3,
          totalAnswers: 4,
          maxStreak: 3,
          floorReached: 3,
          placement: 2,
          won: false,
        },
      ],
    });

    // Global ranking reflects ONLY verified scores (Vegeta #1 with 1850, Goku #2 with 1400 — NOT 999,000!)
    const globalRankRes = await fetch(`${baseUrl}/api/rankings?scope=global`);
    const globalRank = await globalRankRes.json();
    expect(globalRank.entries).toHaveLength(2);
    expect(globalRank.entries[0]).toMatchObject({
      rank: 1,
      username: 'vegeta_rank',
      bestScore: 1850,
      wins: 1,
      accuracyPct: 100,
      verificationSource: 'server_verified',
    });
    expect(globalRank.entries[1]).toMatchObject({
      rank: 2,
      username: 'goku_rank',
      bestScore: 1400,
      wins: 0,
      accuracyPct: 75,
      verificationSource: 'server_verified',
    });

    // Mode & Topic rankings filter accurately
    const modeVersus = await (
      await fetch(`${baseUrl}/api/rankings?scope=mode&mode=versus`)
    ).json();
    expect(modeVersus.entries).toHaveLength(2);

    const modeSurvival = await (
      await fetch(`${baseUrl}/api/rankings?scope=mode&mode=survival`)
    ).json();
    expect(modeSurvival.entries).toHaveLength(0);

    const topicNaruto = await (
      await fetch(`${baseUrl}/api/rankings?scope=topic&topicId=naruto`)
    ).json();
    expect(topicNaruto.entries).toHaveLength(2);

    const topicDragonBall = await (
      await fetch(`${baseUrl}/api/rankings?scope=topic&topicId=dragon-ball`)
    ).json();
    // Goku's 999,000 Dragon Ball unverified_client run MUST NOT appear in Dragon Ball ranking
    expect(topicDragonBall.entries).toHaveLength(0);

    // Concurrent duplicate submission race test (Promise.all) must never double-count or 500
    const concurrentPayload = {
      idempotencyKey: 'solo_concurrent_race_001',
      mode: 'classic',
      topicId: 'one-piece',
      score: 2100,
      correctCount: 7,
      failedCount: 0,
      maxLevelReached: 7,
      bestStreak: 7,
      completedTower: true,
      rank: 'Leyenda del Anime',
    };
    const [raceA, raceB] = await Promise.all([
      fetch(`${baseUrl}/api/matches/record`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
        body: JSON.stringify(concurrentPayload),
      }),
      fetch(`${baseUrl}/api/matches/record`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
        body: JSON.stringify(concurrentPayload),
      }),
    ]);
    expect([200, 201]).toContain(raceA.status);
    expect([200, 201]).toContain(raceB.status);
    const raceStats = await (
      await fetch(`${baseUrl}/api/profile/stats`, { headers: { Cookie: cookie1 } })
    ).json();
    // 1 infinite + 1 verified versus + 1 concurrent classic = 3 total (never 4!)
    expect(raceStats.stats.gamesPlayed).toBe(3);

    // Player 1 history shows all 3 distinct matches with distinct verification sources and filter support
    const histAll = await (
      await fetch(`${baseUrl}/api/profile/history`, { headers: { Cookie: cookie1 } })
    ).json();
    expect(histAll.total).toBe(3);

    const histVerifiedOnly = await (
      await fetch(`${baseUrl}/api/profile/history?source=server_verified`, {
        headers: { Cookie: cookie1 },
      })
    ).json();
    expect(histVerifiedOnly.total).toBe(1);
    expect(histVerifiedOnly.items[0].mode).toBe('versus');
    expect(histVerifiedOnly.items[0].verificationSource).toBe('server_verified');

    // Player 2 stats reflect verified win
    const stats2 = await (
      await fetch(`${baseUrl}/api/profile/stats`, { headers: { Cookie: cookie2 } })
    ).json();
    expect(stats2.stats.verifiedWins).toBe(1);
    expect(stats2.stats.verifiedBestScore).toBe(1850);
  });
});
