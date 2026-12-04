import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResultsScreen } from '../src/components/ResultsScreen';
import { AVATAR_CATALOG } from '../src/game/avatarCatalog';
import {
  ECONOMY_ANTI_ABUSE_LIMITS,
  getTheoreticalScoreBounds,
} from '../src/game/economyRules';
import {
  loadGuestEconomyState,
  recordGuestMatchReward,
} from '../src/game/guestEconomyStorage';
import type { GameSummary } from '../src/game/types';
import {
  PlayerEconomyController,
  type UnifiedMatchRewardResult,
} from '../src/hooks/usePlayerEconomy';
import { createAnimeTowerServer } from '../src/server/createAppServer';
import { AuthRepository } from '../src/server/db/authRepository';
import { EconomyRepository } from '../src/server/db/economyRepository';
import { MatchRepository } from '../src/server/db/matchRepository';
import type {
  ApiResult,
  AuthSessionState,
  CloudEconomyState,
  CloudEconomyTransaction,
} from '../src/services/persistenceApi';
import {
  createMigratedTestDb,
  type PgliteTestDatabase,
} from './helpers/pgliteExecutor';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

const serversToClose: Array<{ close: () => Promise<void> }> = [];
const dbsToClose: PgliteTestDatabase[] = [];

afterEach(async () => {
  while (serversToClose.length > 0) {
    const srv = serversToClose.pop();
    if (srv) await srv.close();
  }
  while (dbsToClose.length > 0) {
    const db = dbsToClose.pop();
    if (db) await db.close();
  }
});

async function setupDb() {
  const db = await createMigratedTestDb();
  dbsToClose.push(db);
  const authRepo = new AuthRepository(db);
  const economyRepo = new EconomyRepository(db);
  const matchRepo = new MatchRepository(db, economyRepo);
  return { db, authRepo, economyRepo, matchRepo };
}

function makeClassicMatchPayload(
  overrides: Partial<{
    idempotencyKey: string;
    topicId: string;
    topicName: string;
    correctCount: number;
    failedCount: number;
    maxLevelReached: number;
    bestStreak: number;
    completedTower: boolean;
    score: number;
  }> = {}
) {
  const correctCount = overrides.correctCount ?? 7;
  const failedCount = overrides.failedCount ?? 0;
  const maxLevelReached = overrides.maxLevelReached ?? correctCount;
  const completedTower =
    overrides.completedTower ?? (correctCount === 7 && failedCount === 0);
  const bounds = getTheoreticalScoreBounds('classic', correctCount);
  return {
    idempotencyKey:
      overrides.idempotencyKey ?? `l5b_classic_${crypto.randomUUID()}`,
    mode: 'classic' as const,
    topicId: overrides.topicId ?? 'naruto',
    topicName: overrides.topicName ?? 'Naruto',
    score: overrides.score ?? bounds.minScore,
    correctCount,
    failedCount,
    maxLevelReached,
    bestStreak: overrides.bestStreak ?? correctCount,
    completedTower,
    rank: completedTower ? 'Leyenda Otaku' : 'Aprendiz',
    playedAt: '2026-06-25T10:00:00.000Z',
    durationMs: 25_000,
  };
}

function makeInfiniteMatchPayload(
  overrides: Partial<{
    idempotencyKey: string;
    topicId: string;
    topicName: string;
    correctCount: number;
    failedCount: number;
    maxLevelReached: number;
    bestStreak: number;
    score: number;
  }> = {}
) {
  const correctCount = overrides.correctCount ?? 5;
  const bounds = getTheoreticalScoreBounds('infinite', correctCount);
  return {
    idempotencyKey:
      overrides.idempotencyKey ?? `l5b_inf_${crypto.randomUUID()}`,
    mode: 'infinite' as const,
    topicId: overrides.topicId ?? 'one-piece',
    topicName: overrides.topicName ?? 'One Piece',
    score: overrides.score ?? bounds.minScore,
    correctCount,
    failedCount: overrides.failedCount ?? 1,
    maxLevelReached: overrides.maxLevelReached ?? correctCount,
    bestStreak: overrides.bestStreak ?? correctCount,
    completedTower: false,
    rank: 'Especialista',
    playedAt: '2026-06-25T10:05:00.000Z',
    durationMs: 40_000,
  };
}

function makeGameSummary(overrides: Partial<GameSummary> = {}): GameSummary {
  const mode = overrides.gameMode ?? 'infinite';
  const correctCount = overrides.correctCount ?? 5;
  const bounds = getTheoreticalScoreBounds(
    mode === 'infinite' ? 'infinite' : 'classic',
    correctCount
  );
  return {
    gameMode: mode,
    topicId: overrides.topicId ?? 'one-piece',
    topicName: overrides.topicName ?? 'One Piece',
    topicMode: 'franchise',
    totalScore: overrides.totalScore ?? bounds.minScore,
    correctCount,
    failedCount: overrides.failedCount ?? (mode === 'infinite' ? 1 : 0),
    unreachedCount: 0,
    successRate: 83,
    totalTimeSeconds: 45,
    bestStreak: overrides.bestStreak ?? correctCount,
    maxLevelReached: overrides.maxLevelReached ?? correctCount,
    completedTower: overrides.completedTower ?? false,
    rank: 'Especialista',
    outcomes: [],
    playedAt: '2026-06-25T12:00:00.000Z',
    isNewInfiniteRecord: overrides.isNewInfiniteRecord ?? false,
  };
}

function extractCookie(setCookie: string | null): string {
  if (!setCookie) return '';
  return setCookie.split(';')[0] ?? '';
}

describe('ANIME TOWER — Lote 5B: Regresión de hallazgos P2-1..P2-5 y P3-1..P3-3', () => {
  /* ==========================================================================
     P2-1: Bonos de primera conquista y récord Infinito bajo cuotas agotadas
     ========================================================================== */
  it('P2-1: preserves first-topic-clear (+25) and Infinite record bonus in PostgreSQL when blocked by hourly/daily quota caps', async () => {
    const { authRepo, matchRepo, economyRepo } = await setupDb();
    const { player } = await authRepo.registerPlayer({
      username: 'quota_hero',
      usernameNormalized: 'quota_hero',
      displayName: 'Quota Hero',
      password: 'StrongPassword#2026',
    });

    const hourStart = Date.UTC(2026, 5, 25, 1, 0, 0);

    // Fill the rolling hourly quota (12 rewarded small Classic matches -> 12 * 15 = 180 fragments)
    for (let i = 0; i < ECONOMY_ANTI_ABUSE_LIMITS.maxRewardedMatchesPerHour; i += 1) {
      const r = await matchRepo.recordClientMatch(
        player.id,
        player.displayName,
        makeClassicMatchPayload({
          topicId: 'naruto',
          topicName: 'Naruto',
          correctCount: 1,
          failedCount: 6,
          maxLevelReached: 1,
          bestStreak: 1,
          completedTower: false,
        }),
        { nowMs: hourStart + i * 60_000 }
      );
      expect(r.reward?.granted).toBe(true);
      expect(r.reward?.grantedFragments).toBe(15);
    }

    // 13th match in same hour: first-ever conquest of 'bleach' -> 0 fragments (HOURLY_MATCH_CAP_REACHED)
    const cappedClassic = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeClassicMatchPayload({ topicId: 'bleach', topicName: 'Bleach' }),
      { nowMs: hourStart + 20 * 60_000 }
    );
    expect(cappedClassic.reward?.granted).toBe(false);
    expect(cappedClassic.reward?.grantedFragments).toBe(0);
    expect(cappedClassic.reward?.nonGrantReason).toBe('HOURLY_MATCH_CAP_REACHED');

    // 14th match in same hour: Infinite floor 8 while capped -> 0 fragments
    const cappedInfinite = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeInfiniteMatchPayload({ correctCount: 8, maxLevelReached: 8 }),
      { nowMs: hourStart + 21 * 60_000 }
    );
    expect(cappedInfinite.reward?.granted).toBe(false);
    expect(cappedInfinite.reward?.grantedFragments).toBe(0);
    expect(cappedInfinite.reward?.nonGrantReason).toBe('HOURLY_MATCH_CAP_REACHED');

    // Personal statistics STILL recorded the real statistical achievements
    const midStats = await matchRepo.getPlayerStatsAndTopics(player.id);
    expect(midStats.stats.infiniteBestFloor).toBe(8);
    expect(midStats.stats.gamesCompleted).toBe(1);

    // After the rolling 60-minute window passes, conquering 'bleach' MUST STILL grant +100 (+25 first clear)
    const afterHour = hourStart + 75 * 60_000;
    const rewardedClassic = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeClassicMatchPayload({ topicId: 'bleach', topicName: 'Bleach' }),
      { nowMs: afterHour }
    );
    expect(rewardedClassic.reward?.granted).toBe(true);
    expect(rewardedClassic.reward?.isFirstTopicClear).toBe(true);
    expect(rewardedClassic.reward?.grantedFragments).toBe(100);

    // Repeating 'bleach' once credited MUST NOT grant +25 a second time (only +75)
    const repeatClassic = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeClassicMatchPayload({ topicId: 'bleach', topicName: 'Bleach' }),
      { nowMs: afterHour + 60_000 }
    );
    expect(repeatClassic.reward?.granted).toBe(true);
    expect(repeatClassic.reward?.isFirstTopicClear).toBe(false);
    expect(repeatClassic.reward?.grantedFragments).toBe(75);

    // Infinite floor 8 after cap passes MUST STILL grant the full new-record bonus (10 + 32 + 25 + 40 = 107)
    const rewardedInfinite = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeInfiniteMatchPayload({ correctCount: 8, maxLevelReached: 8 }),
      { nowMs: afterHour + 120_000 }
    );
    expect(rewardedInfinite.reward?.granted).toBe(true);
    expect(rewardedInfinite.reward?.isNewInfiniteRecord).toBe(true);
    expect(rewardedInfinite.reward?.grantedFragments).toBe(107);

    // Repeating Infinite floor 8 after it WAS credited MUST NOT grant record bonus again (10 + 32 = 42)
    const repeatInfinite = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeInfiniteMatchPayload({ correctCount: 8, maxLevelReached: 8 }),
      { nowMs: afterHour + 180_000 }
    );
    expect(repeatInfinite.reward?.granted).toBe(true);
    expect(repeatInfinite.reward?.isNewInfiniteRecord).toBe(false);
    expect(repeatInfinite.reward?.grantedFragments).toBe(42);

    // Daily cap check: fill 600 fragments on day 2, verify capped topic clear is preserved on day 3
    const day2 = Date.UTC(2026, 5, 26, 1, 0, 0);
    const { player: dailyUser } = await authRepo.registerPlayer({
      username: 'daily_quota_hero',
      usernameNormalized: 'daily_quota_hero',
      displayName: 'Daily Hero',
      password: 'StrongPassword#2026',
    });
    const sixTopics = [
      'one-piece',
      'naruto',
      'dragon-ball',
      'bleach',
      'hunter-x-hunter',
      'jujutsu-kaisen',
    ];
    for (let i = 0; i < sixTopics.length; i += 1) {
      await matchRepo.recordClientMatch(
        dailyUser.id,
        dailyUser.displayName,
        makeClassicMatchPayload({ topicId: sixTopics[i], topicName: sixTopics[i] }),
        { nowMs: day2 + i * 60_000 }
      );
    }
    const cappedDay2 = await matchRepo.recordClientMatch(
      dailyUser.id,
      dailyUser.displayName,
      makeClassicMatchPayload({
        topicId: 'attack-on-titan',
        topicName: 'Attack on Titan',
      }),
      { nowMs: day2 + 10 * 60_000 }
    );
    expect(cappedDay2.reward?.granted).toBe(false);
    expect(cappedDay2.reward?.nonGrantReason).toBe('DAILY_FRAGMENT_CAP_REACHED');

    const day3 = Date.UTC(2026, 5, 27, 1, 0, 0);
    const rewardedDay3 = await matchRepo.recordClientMatch(
      dailyUser.id,
      dailyUser.displayName,
      makeClassicMatchPayload({
        topicId: 'attack-on-titan',
        topicName: 'Attack on Titan',
      }),
      { nowMs: day3 }
    );
    expect(rewardedDay3.reward?.granted).toBe(true);
    expect(rewardedDay3.reward?.isFirstTopicClear).toBe(true);
    expect(rewardedDay3.reward?.grantedFragments).toBe(100);
    expect((await economyRepo.getPlayerEconomyState(dailyUser.id)).balance).toBe(700);
  });

  it('P2-1 (Guest parity): guest economy preserves both Classic first-clear and Infinite record bonus when capped at 0 fragments', () => {
    const storage = new MemoryStorage();
    const hourStart = Date.UTC(2026, 5, 25, 4, 0, 0);

    for (let i = 0; i < ECONOMY_ANTI_ABUSE_LIMITS.maxRewardedMatchesPerHour; i += 1) {
      const r = recordGuestMatchReward(
        {
          matchKey: `guest_cap_${i}`,
          mode: 'classic',
          topicId: 'naruto',
          score: getTheoreticalScoreBounds('classic', 1).minScore,
          correctCount: 1,
          failedCount: 6,
          maxLevelReached: 1,
          bestStreak: 1,
          completedTower: false,
        },
        { storage, nowMs: hourStart + i * 60_000 }
      );
      expect(r.grantedFragments).toBe(15);
    }

    // Capped Infinite floor 9 yields 0 and MUST NOT advance guest economic infiniteBestFloor
    const cappedGuestInf = recordGuestMatchReward(
      {
        matchKey: 'guest_inf_capped_9',
        mode: 'infinite',
        topicId: 'one-piece',
        score: getTheoreticalScoreBounds('infinite', 9).minScore,
        correctCount: 9,
        failedCount: 1,
        maxLevelReached: 9,
        bestStreak: 9,
        completedTower: false,
      },
      { storage, nowMs: hourStart + 20 * 60_000 }
    );
    expect(cappedGuestInf.grantedFragments).toBe(0);
    expect(cappedGuestInf.nonGrantReason).toBe('HOURLY_MATCH_CAP_REACHED');
    expect(loadGuestEconomyState(storage).infiniteBestFloor).toBe(0);

    // Next hour: Infinite floor 9 receives full new-record reward (10 + 36 + 25 + 45 = 116)
    const afterHour = hourStart + 75 * 60_000;
    const rewardedGuestInf = recordGuestMatchReward(
      {
        matchKey: 'guest_inf_rewarded_9',
        mode: 'infinite',
        topicId: 'one-piece',
        score: getTheoreticalScoreBounds('infinite', 9).minScore,
        correctCount: 9,
        failedCount: 1,
        maxLevelReached: 9,
        bestStreak: 9,
        completedTower: false,
      },
      { storage, nowMs: afterHour }
    );
    expect(rewardedGuestInf.grantedFragments).toBe(116);
    expect(rewardedGuestInf.calculation.isNewInfiniteRecord).toBe(true);
    expect(loadGuestEconomyState(storage).infiniteBestFloor).toBe(9);
  });

  /* ==========================================================================
     P2-2: Migración de estadísticas locales sin consumir bonos económicos
     ========================================================================== */
  it('P2-2: migrateLocalProgress never transfers balance/avatars and never consumes account first-clear or Infinite record bonuses', async () => {
    const { authRepo, matchRepo, economyRepo } = await setupDb();
    const { player } = await authRepo.registerPlayer({
      username: 'migrator_acc',
      usernameNormalized: 'migrator_acc',
      displayName: 'Migrator',
      password: 'StrongPassword#2026',
    });

    const migration = await matchRepo.migrateLocalProgress(
      player.id,
      player.displayName,
      {
        sourceVersion: '1',
        fingerprintSeed: 'seed-lote5b-001',
        stats: {
          gamesPlayed: 10,
          gamesCompleted: 3,
          bestScore: 2200,
          totalScoreAccumulated: 15_000,
          totalQuestionsAnswered: 70,
          totalQuestionsCorrect: 60,
          bestStreak: 15,
          maxLevelRecord: 7,
          infiniteGamesPlayed: 4,
          infiniteBestFloor: 15,
          infiniteBestScore: 11_000,
          infiniteTotalFloorsCleared: 35,
          topicStats: [
            {
              topicId: 'naruto',
              topicName: 'Naruto',
              plays: 4,
              completions: 2,
              bestScore: 2200,
            },
          ],
          recentMatches: [],
        },
      }
    );
    expect(migration.duplicate).toBe(false);

    // Zero fragments & only default avatar after local stats migration
    const afterMigration = await economyRepo.getPlayerEconomyState(player.id);
    expect(afterMigration.balance).toBe(0);
    expect(afterMigration.unlockedAvatarIds).toEqual(['classic_climber']);

    // Personal stats reflect the migrated infiniteBestFloor (15)
    const statsAfterMigration = await matchRepo.getPlayerStatsAndTopics(player.id);
    expect(statsAfterMigration.stats.infiniteBestFloor).toBe(15);

    const nowMs = Date.UTC(2026, 5, 25, 14, 0, 0);
    // First real Classic conquest of 'naruto' on this account MUST STILL grant +100 (+25 first clear)
    const accountClassic = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeClassicMatchPayload({ topicId: 'naruto', topicName: 'Naruto' }),
      { nowMs }
    );
    expect(accountClassic.reward?.granted).toBe(true);
    expect(accountClassic.reward?.isFirstTopicClear).toBe(true);
    expect(accountClassic.reward?.grantedFragments).toBe(100);

    // First real Infinite floor 5 on this account MUST STILL grant +80 (10 + 20 + 25 + 25) despite migrated floor 15
    const accountInfinite = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeInfiniteMatchPayload({ correctCount: 5, maxLevelReached: 5 }),
      { nowMs: nowMs + 60_000 }
    );
    expect(accountInfinite.reward?.granted).toBe(true);
    expect(accountInfinite.reward?.isNewInfiniteRecord).toBe(true);
    expect(accountInfinite.reward?.grantedFragments).toBe(80);
  });

  /* ==========================================================================
     P2-3: Recuperación completa tras errores 503 en usePlayerEconomy
     ========================================================================== */
  it('P2-3: recovers complete authoritative economy state after 503 via recordSoloMatch(0 fragments) and selectActiveAvatar, and never marks incomplete state as synced', async () => {
    const accountSession: AuthSessionState = {
      authenticated: true,
      mode: 'account',
      persistenceEnabled: true,
      player: {
        id: 'player-503-recovery',
        username: 'recovery_user',
        displayName: 'Recovery User',
        role: 'player',
        createdAt: '2026-06-25T00:00:00.000Z',
        lastLoginAt: '2026-06-25T00:00:00.000Z',
      },
    };

    const authoritativeCloudState: CloudEconomyState = {
      playerId: 'player-503-recovery',
      currencyName: 'Fragmentos de Torre',
      balance: 450,
      lifetimeEarned: 750,
      lifetimeSpent: 300,
      unlockedAvatarIds: ['classic_climber', 'luffy_strawhat'],
      activeAvatarId: 'luffy_strawhat',
      recentTransactions: [
        {
          id: 'tx-luffy-buy',
          playerId: 'player-503-recovery',
          idempotencyKey: 'avatar_purchase:player-503-recovery:luffy_strawhat',
          kind: 'avatar_purchase',
          trustLevel: 'system',
          delta: -300,
          balanceAfter: 450,
          sourceRef: 'luffy_strawhat',
          description: 'Desbloqueo de avatar: Monkey D. Luffy',
          metadata: {},
          createdAt: '2026-06-25T09:00:00.000Z',
        },
      ],
      updatedAt: '2026-06-25T09:00:00.000Z',
    };

    let dbAvailable = false;
    const fetchStateMock = vi.fn(async (): Promise<ApiResult<CloudEconomyState>> => {
      if (!dbAvailable) {
        return {
          ok: false,
          status: 503,
          code: 'DATABASE_UNAVAILABLE',
          error: 'PostgreSQL no disponible temporalmente.',
        };
      }
      return { ok: true, status: 200, data: authoritativeCloudState };
    });

    const controller = new PlayerEconomyController({
      storage: new MemoryStorage(),
      mirrorGuestAvatarSelection: false,
      api: {
        fetchCloudEconomyState: fetchStateMock,
        recordSinglePlayerMatchToCloud: vi.fn(async (_summary, key) => ({
          ok: true,
          status: 201,
          data: {
            matchId: 'match-zero-1',
            idempotencyKey: key,
            duplicate: false,
            verificationSource: 'unverified_client' as const,
            reward: {
              granted: false,
              duplicate: false,
              grantedFragments: 0,
              rawFragments: 0,
              newBalance: 450,
              breakdown: [],
              isNewInfiniteRecord: false,
              isFirstTopicClear: false,
              cappedByDailyLimit: false,
              trustLevel: 'unverified_client' as const,
              nonGrantReason: 'ZERO_CORRECT_ANSWERS' as const,
              transactionId: null,
            },
          },
        })),
        setCloudActiveAvatar: vi.fn(async (avatarId) => ({
          ok: true,
          status: 200,
          data: { ok: true as const, activeAvatarId: avatarId },
        })),
      },
    });

    // Step 1: Initial login hits 503 -> incomplete error state
    const errSnap = await controller.syncWithSession(accountSession);
    expect(errSnap.syncStatus).toBe('error');
    expect(errSnap.balance).toBeNull();
    expect(errSnap.unlockedAvatarIds).toEqual(['classic_climber']);

    // Step 2: If state fetch STILL fails when match completes, DO NOT mark as 'synced'
    await controller.recordSoloMatch(
      makeGameSummary({
        gameMode: 'classic',
        correctCount: 0,
        failedCount: 1,
        maxLevelReached: 0,
        totalScore: 0,
      }),
      'solo_still_down_001'
    );
    expect(controller.getSnapshot().syncStatus).toBe('error');

    // Step 3: PostgreSQL recovers; a 0-fragment match triggers full hydration (inventory + activeAvatar + history!)
    dbAvailable = true;
    await controller.recordSoloMatch(
      makeGameSummary({
        gameMode: 'classic',
        correctCount: 0,
        failedCount: 1,
        maxLevelReached: 0,
        totalScore: 0,
      }),
      'solo_recovered_002'
    );
    const recoveredAfterMatch = controller.getSnapshot();
    expect(recoveredAfterMatch.syncStatus).toBe('synced');
    expect(recoveredAfterMatch.balance).toBe(450);
    expect(recoveredAfterMatch.lifetimeEarned).toBe(750);
    expect(recoveredAfterMatch.lifetimeSpent).toBe(300);
    expect(recoveredAfterMatch.unlockedAvatarIds).toEqual([
      'classic_climber',
      'luffy_strawhat',
    ]);
    expect(recoveredAfterMatch.activeAvatarId).toBe('luffy_strawhat');
    expect(recoveredAfterMatch.transactions).toHaveLength(1);

    // Step 4: Verify same complete recovery via selectActiveAvatar after a 503
    dbAvailable = false;
    await controller.syncWithSession(accountSession);
    expect(controller.getSnapshot().syncStatus).toBe('error');
    expect(controller.getSnapshot().balance).toBeNull();

    dbAvailable = true;
    const equipOutcome = await controller.selectActiveAvatar('luffy_strawhat');
    expect(equipOutcome.ok).toBe(true);
    expect(equipOutcome.activeAvatarId).toBe('luffy_strawhat');
    const recoveredAfterEquip = controller.getSnapshot();
    expect(recoveredAfterEquip.syncStatus).toBe('synced');
    expect(recoveredAfterEquip.balance).toBe(450);
    expect(recoveredAfterEquip.unlockedAvatarIds).toContain('luffy_strawhat');
    expect(recoveredAfterEquip.transactions).toHaveLength(1);
  });

  /* ==========================================================================
     P2-4: Carrera en loadTransactions + limpieza en cambio de jugador en UI
     ========================================================================== */
  it('P2-4: discards stale loadTransactions responses across rapid account switches and guards AvatarStoreScreen session transitions', async () => {
    type TxPageResponse = ApiResult<{
      playerId: string;
      limit: number;
      offset: number;
      items: CloudEconomyTransaction[];
      total: number;
    }>;

    let resolveTxA!: (val: TxPageResponse) => void;

    const txAItem: CloudEconomyTransaction = {
      id: 'tx-account-A-secret',
      playerId: 'acc-A',
      idempotencyKey: 'match_reward:acc-A-1',
      kind: 'match_reward',
      trustLevel: 'unverified_client',
      delta: 100,
      balanceAfter: 100,
      sourceRef: 'm-A-1',
      description: 'Movimiento exclusivo de Cuenta A',
      metadata: {},
      createdAt: '2026-06-25T10:00:00.000Z',
    };

    const controller = new PlayerEconomyController({
      storage: new MemoryStorage(),
      mirrorGuestAvatarSelection: false,
      api: {
        fetchCloudEconomyState: vi.fn(async () => ({
          ok: true,
          status: 200,
          data: {
            playerId: 'acc-A',
            currencyName: 'Fragmentos de Torre',
            balance: 100,
            lifetimeEarned: 100,
            lifetimeSpent: 0,
            unlockedAvatarIds: ['classic_climber'],
            activeAvatarId: 'classic_climber',
            recentTransactions: [],
            updatedAt: '2026-06-25T10:00:00.000Z',
          },
        })),
        fetchCloudEconomyTransactions: vi.fn(
          (): Promise<TxPageResponse> =>
            new Promise((resolve) => {
              resolveTxA = resolve;
            })
        ),
      },
    });

    await controller.syncWithSession({
      authenticated: true,
      mode: 'account',
      persistenceEnabled: true,
      player: {
        id: 'acc-A',
        username: 'user_a',
        displayName: 'User A',
        role: 'player',
        createdAt: '2026-06-25T00:00:00.000Z',
        lastLoginAt: null,
      },
    });

    const pendingHistoryA = controller.loadTransactions({ limit: 20, offset: 0 });

    // Switch session to Account B (or logout) while Account A's history request is still in-flight
    await controller.syncWithSession({
      authenticated: false,
      mode: 'guest',
      persistenceEnabled: true,
      player: null,
    });

    // Resolve Account A's stale response AFTER session switched
    resolveTxA({
      ok: true,
      status: 200,
      data: {
        playerId: 'acc-A',
        limit: 20,
        offset: 0,
        items: [txAItem],
        total: 1,
      },
    });

    const staleOutcome = await pendingHistoryA;
    expect(staleOutcome.ok).toBe(false);
    expect(staleOutcome.code).toBe('SESSION_CHANGED');
    expect(staleOutcome.items).toEqual([]);

    // Verify AvatarStoreScreen wires economySessionKey (economyMode + economyPlayerId)
    // to invalidate in-flight history requests, reset history state, ignore SESSION_CHANGED, and clear actionFeedback.
    const storeSource = readFileSync(
      resolve(process.cwd(), 'src/components/AvatarStoreScreen.tsx'),
      'utf8'
    );
    expect(storeSource).toContain('economyPlayerId?: string | null;');
    expect(storeSource).toContain('const economySessionKey =');
    expect(storeSource).toContain('historyRequestSeqRef.current += 1;');
    expect(storeSource).toContain("if (res.code === 'SESSION_CHANGED')");
    expect(storeSource).toContain('[inspectedAvatar.id, economySessionKey]');

    const appSource = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSource).toContain('economyPlayerId={economy.playerId}');
  });

  /* ==========================================================================
     P2-5: Coherencia entre récord Infinito y recompensa en ResultsScreen
     ========================================================================== */
  it('P2-5: ResultsScreen uses authoritative matchReward.isNewInfiniteRecord over stale local records and App isolates registered Infinite record from guest localStorage', () => {
    const authoritativeNewRecordReward: UnifiedMatchRewardResult = {
      ok: true,
      mode: 'account',
      granted: true,
      duplicate: false,
      grantedFragments: 80,
      rawFragments: 80,
      newBalance: 80,
      breakdown: [
        { code: 'match_completion', label: 'Finalizar partida', amount: 10 },
        { code: 'infinite_floors', label: '5 pisos superados', amount: 20 },
        { code: 'infinite_new_record', label: 'Nuevo récord personal', amount: 50 },
      ],
      isNewInfiniteRecord: true,
      isFirstTopicClear: false,
      cappedByDailyLimit: false,
      trustLevel: 'unverified_client',
      transactionId: 'tx-rec-1',
    };

    // Case A: Stale local record is 15 (so summary.isNewInfiniteRecord = false),
    // but PostgreSQL confirms Floor 5 IS a new record for this registered account!
    const htmlCaseA = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: makeGameSummary({
          gameMode: 'infinite',
          correctCount: 5,
          maxLevelReached: 5,
          isNewInfiniteRecord: false,
        }),
        economyMode: 'account',
        infiniteBestFloor: 15,
        matchReward: authoritativeNewRecordReward,
        matchRewardPending: false,
        currentBalance: 80,
        onPlayAgain: vi.fn(),
        onChangeTopic: vi.fn(),
        onBackToMenu: vi.fn(),
      })
    );

    expect(htmlCaseA).toContain('data-testid="results-new-record-badge"');
    expect(htmlCaseA).toContain('PISO 5');
    expect(htmlCaseA).not.toContain('PISO 15');

    // Case B: Local stats were cleared (summary.isNewInfiniteRecord = true),
    // but authoritative reward says isNewInfiniteRecord = false -> MUST NOT show fake badge
    const htmlCaseB = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: makeGameSummary({
          gameMode: 'infinite',
          correctCount: 5,
          maxLevelReached: 5,
          isNewInfiniteRecord: true,
        }),
        economyMode: 'account',
        infiniteBestFloor: 12,
        matchReward: {
          ...authoritativeNewRecordReward,
          grantedFragments: 30,
          rawFragments: 30,
          isNewInfiniteRecord: false,
          breakdown: [
            { code: 'match_completion', label: 'Finalizar partida', amount: 10 },
            { code: 'infinite_floors', label: '5 pisos superados', amount: 20 },
          ],
        },
        matchRewardPending: false,
        currentBalance: 110,
        onPlayAgain: vi.fn(),
        onChangeTopic: vi.fn(),
        onBackToMenu: vi.fn(),
      })
    );

    expect(htmlCaseB).not.toContain('data-testid="results-new-record-badge"');
    expect(htmlCaseB).toContain('PISO 12');

    // Verify App.tsx tracks accountInfiniteBestFloor from cloud stats and skips guest saveGameSummary when authenticated
    const appSource = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSource).toContain('accountInfiniteBestFloor');
    expect(appSource).toContain('fetchCloudProfileStats');
    expect(appSource.replace(/\s+/g, ' ')).toContain(
      "economy.mode === 'account' ? accountInfiniteBestFloor : stats.infiniteBestFloor"
    );
  });

  /* ==========================================================================
     P3-1, P3-2, P3-3: Validación matemática HTTP, invariante catálogo y lifetimeSpent
     ========================================================================== */
  it('P3-1 & P3-3: rejects mathematically incoherent /api/matches/record payloads with 400 without polluting stats, and returns authoritative lifetimeSpent on purchase', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);

    const server = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: false,
      reconcileOrphanedRooms: false,
    });
    serversToClose.push(server);

    await new Promise<void>((resolveListen) => {
      server.httpServer.listen(0, '127.0.0.1', () => resolveListen());
    });
    const addr = server.httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        username: 'math_guard_user',
        displayName: 'Math Guard',
        password: 'StrongPassword#2026',
      }),
    });
    expect(reg.status).toBe(201);
    const cookie = extractCookie(reg.headers.get('set-cookie'));

    // Forged impossible Classic score (5_000_000 for 1 correct) MUST be rejected with 400
    const forgedScoreRes = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        idempotencyKey: 'forged_math_score_001',
        mode: 'classic',
        topicId: 'naruto',
        score: 5_000_000,
        correctCount: 1,
        failedCount: 1,
        maxLevelReached: 1,
        bestStreak: 1,
        completedTower: false,
      }),
    });
    expect(forgedScoreRes.status).toBe(400);
    expect((await forgedScoreRes.json()).code).toBe('INVALID_MATCH_PAYLOAD');

    // Incoherent Infinite maxLevelReached !== correctCount MUST be rejected with 400
    const forgedInfRes = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        idempotencyKey: 'forged_math_inf_002',
        mode: 'infinite',
        topicId: 'one-piece',
        score: getTheoreticalScoreBounds('infinite', 5).minScore,
        correctCount: 5,
        failedCount: 1,
        maxLevelReached: 10,
        bestStreak: 5,
        completedTower: false,
      }),
    });
    expect(forgedInfRes.status).toBe(400);
    expect((await forgedInfRes.json()).code).toBe('INVALID_MATCH_PAYLOAD');

    // Verify personal stats were NOT polluted by rejected forged payloads
    const statsRes = await fetch(`${baseUrl}/api/profile/stats`, {
      headers: { Cookie: cookie },
    });
    const statsJson = await statsRes.json();
    expect(statsJson.stats.gamesPlayed).toBe(0);
    expect(statsJson.stats.bestScore).toBe(0);

    // Legitimate 0-correct match is STILL accepted (201) with ZERO_CORRECT_ANSWERS
    const zeroCorrectRes = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        idempotencyKey: 'legit_zero_correct_001',
        mode: 'classic',
        topicId: 'naruto',
        score: 0,
        correctCount: 0,
        failedCount: 1,
        maxLevelReached: 0,
        bestStreak: 0,
        completedTower: false,
      }),
    });
    expect(zeroCorrectRes.status).toBe(201);
    const zeroJson = await zeroCorrectRes.json();
    expect(zeroJson.reward.granted).toBe(false);
    expect(zeroJson.reward.nonGrantReason).toBe('ZERO_CORRECT_ANSWERS');

    // Earn 300 fragments across 3 distinct Classic conquests, then buy Luffy and verify authoritative lifetimeSpent
    for (const topicId of ['naruto', 'one-piece', 'bleach']) {
      const r = await fetch(`${baseUrl}/api/matches/record`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          Origin: baseUrl,
        },
        body: JSON.stringify({
          idempotencyKey: `valid_clear_${topicId}_001`,
          mode: 'classic',
          topicId,
          score: getTheoreticalScoreBounds('classic', 7).minScore,
          correctCount: 7,
          failedCount: 0,
          maxLevelReached: 7,
          bestStreak: 7,
          completedTower: true,
        }),
      });
      expect(r.status).toBe(201);
    }

    const buyRes = await fetch(`${baseUrl}/api/avatars/purchase`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({ avatarId: 'luffy_strawhat' }),
    });
    expect(buyRes.status).toBe(201);
    const buyJson = await buyRes.json();
    expect(buyJson.ok).toBe(true);
    expect(buyJson.balanceAfter).toBe(0);
    expect(buyJson.lifetimeSpent).toBe(300);
  });

  it('P3-2: enforces AVATAR_CATALOG pricing invariant (locked avatars MUST have positive integer price, default avatars have price 0)', () => {
    expect(AVATAR_CATALOG.length).toBeGreaterThan(0);
    for (const avatar of AVATAR_CATALOG) {
      expect(Number.isInteger(avatar.price)).toBe(true);
      expect(avatar.price).toBeGreaterThanOrEqual(0);
      if (avatar.unlockedByDefault) {
        expect(avatar.price).toBe(0);
      } else {
        // Ensures SQL CHECK (delta <> 0) and non-zero purchase ledger semantics are never violated
        expect(avatar.price).toBeGreaterThan(0);
      }
    }
  });
});
