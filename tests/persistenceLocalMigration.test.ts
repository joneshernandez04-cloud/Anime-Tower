import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearLocalMigrationMarker,
  getLocalMigrationMarker,
  inspectLocalStatsForMigration,
  saveLocalMigrationMarker,
} from '../src/game/storage.ts';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { createMigratedTestDb } from './helpers/pgliteExecutor.ts';

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function getCookie(res: Response): string {
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

describe('Safe localStorage migration (valid, legacy, corrupt, repeated & non-destructive)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('inspects valid v1, legacy v0, empty, and corrupt localStorage payloads safely', () => {
    // Empty
    const emptyStorage = createMemoryStorage();
    expect(inspectLocalStatsForMigration('p1', emptyStorage).status).toBe('empty');

    // Corrupt JSON
    const corruptJson = createMemoryStorage({
      anime_tower_stats_v1: '{broken json',
    });
    expect(inspectLocalStatsForMigration('p1', corruptJson).status).toBe('corrupt');

    // Negative / inconsistent stats
    const corruptCounts = createMemoryStorage({
      anime_tower_stats_v1: JSON.stringify({
        gamesPlayed: 2,
        gamesCompleted: 5,
        bestScore: 500,
      }),
    });
    expect(inspectLocalStatsForMigration('p1', corruptCounts).status).toBe('corrupt');

    // Legacy v0 format (without infiniteGamesPlayed or topicStats)
    const legacyStorage = createMemoryStorage({
      anime_tower_stats_v1: JSON.stringify({
        gamesPlayed: 3,
        gamesCompleted: 2,
        bestScore: 1450,
        totalScoreAccumulated: 3200,
        totalQuestionsAnswered: 21,
        totalQuestionsCorrect: 18,
        bestStreak: 7,
        maxLevelRecord: 7,
        recentMatches: [
          {
            gameMode: 'classic',
            topicName: 'Naruto',
            score: 1450,
            correctCount: 7,
            maxLevelReached: 7,
            rank: 'Leyenda del Anime',
            completedTower: true,
            playedAt: '2026-01-10T12:00:00.000Z',
          },
        ],
      }),
    });

    const legacyResult = inspectLocalStatsForMigration('p1', legacyStorage);
    expect(legacyResult.status).toBe('ready');
    expect(legacyResult.hasMigratableData).toBe(true);
    expect(legacyResult.payload?.sourceVersion).toBe('legacy_v0');
    expect(legacyResult.payload?.stats.gamesPlayed).toBe(3);

    // Marker prevents duplicate client-side trigger for the same snapshot
    saveLocalMigrationMarker(
      {
        version: 1,
        playerId: 'p1',
        fingerprintSeed: legacyResult.payload!.fingerprintSeed,
        serverFingerprint: 'srv_fp_1',
        migratedAt: new Date().toISOString(),
        importedGames: 3,
      },
      legacyStorage
    );
    expect(getLocalMigrationMarker(legacyStorage)?.serverFingerprint).toBe('srv_fp_1');
    expect(inspectLocalStatsForMigration('p1', legacyStorage).status).toBe(
      'already_migrated'
    );
    clearLocalMigrationMarker(legacyStorage);
    expect(getLocalMigrationMarker(legacyStorage)).toBeNull();
  });

  it('migrates valid localStorage into PostgreSQL idempotently, preserves local settings, and excludes local_import from rankings', async () => {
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

    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'migrator_01', password: 'Password123!' }),
    });
    const cookie = getCookie(reg);
    const player = (await reg.json()).player;

    const localStore = createMemoryStorage({
      anime_tower_settings_v1: JSON.stringify({ soundEnabled: false, musicVolume: 0.4 }),
      anime_tower_question_history_v1: JSON.stringify({ naruto: ['Prompt 1'] }),
      anime_tower_stats_v1: JSON.stringify({
        gamesPlayed: 4,
        gamesCompleted: 2,
        bestScore: 2400,
        totalScoreAccumulated: 6200,
        averageScore: 1550,
        totalQuestionsAnswered: 32,
        totalQuestionsCorrect: 26,
        successRate: 81,
        bestStreak: 9,
        maxLevelRecord: 7,
        infiniteGamesPlayed: 1,
        infiniteBestFloor: 11,
        infiniteBestScore: 2400,
        infiniteTotalFloorsCleared: 10,
        topicStats: {
          naruto: {
            topicId: 'naruto',
            topicName: 'Naruto',
            plays: 3,
            completions: 2,
            bestScore: 1800,
          },
          'one-piece': {
            topicId: 'one-piece',
            topicName: 'One Piece',
            plays: 1,
            completions: 0,
            bestScore: 2400,
          },
        },
        recentMatches: [
          {
            gameMode: 'infinite',
            topicId: 'one-piece',
            topicName: 'One Piece',
            score: 2400,
            correctCount: 10,
            maxLevelReached: 11,
            rank: 'Infinito',
            completedTower: false,
            playedAt: '2026-02-01T15:00:00.000Z',
          },
        ],
      }),
    });

    const inspection = inspectLocalStatsForMigration(player.id, localStore);
    expect(inspection.status).toBe('ready');

    // First migration succeeds (201)
    const mig1 = await fetch(`${baseUrl}/api/profile/migrate-local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(inspection.payload),
    });
    expect(mig1.status).toBe(201);
    const mig1Json = await mig1.json();
    expect(mig1Json.duplicate).toBe(false);
    expect(mig1Json.importedGames).toBe(4);
    expect(mig1Json.importedRecentMatches).toBe(1);
    expect(mig1Json.importedTopics).toBe(2);

    // Second migration with the same payload is strictly idempotent (200 duplicate:true)
    const mig2 = await fetch(`${baseUrl}/api/profile/migrate-local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(inspection.payload),
    });
    expect(mig2.status).toBe(200);
    const mig2Json = await mig2.json();
    expect(mig2Json.duplicate).toBe(true);

    // Stats were NOT doubled (gamesPlayed === 4, NOT 8; verifiedMatchesPlayed === 0)
    const statsJson = await (
      await fetch(`${baseUrl}/api/profile/stats`, { headers: { Cookie: cookie } })
    ).json();
    expect(statsJson.stats.gamesPlayed).toBe(4);
    expect(statsJson.stats.infiniteBestFloor).toBe(11);
    expect(statsJson.stats.verifiedMatchesPlayed).toBe(0);
    expect(statsJson.migrationsCount).toBe(1);

    // Imported match is clearly tagged `local_import` in personal history
    const histJson = await (
      await fetch(`${baseUrl}/api/profile/history`, { headers: { Cookie: cookie } })
    ).json();
    expect(histJson.total).toBe(1);
    expect(histJson.items[0].verificationSource).toBe('local_import');

    // Competitive ranking MUST exclude `local_import`
    const rankJson = await (await fetch(`${baseUrl}/api/rankings?scope=global`)).json();
    expect(rankJson.entries).toHaveLength(0);

    // Reject corrupt payload at API level cleanly with 400
    const badMig = await fetch(`${baseUrl}/api/profile/migrate-local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        sourceVersion: 'v1',
        stats: { gamesPlayed: -5, bestScore: 999999999 },
      }),
    });
    expect(badMig.status).toBe(400);

    // Local device settings & question history remain untouched
    expect(localStore.getItem('anime_tower_settings_v1')).toContain('0.4');
    expect(localStore.getItem('anime_tower_question_history_v1')).toContain('Prompt 1');
  });
});
