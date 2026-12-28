import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_AVATAR_ID } from '../src/game/avatarCatalog.ts';
import {
  ECONOMY_ANTI_ABUSE_LIMITS,
  getTheoreticalScoreBounds,
} from '../src/game/economyRules.ts';
import { AuthRepository } from '../src/server/db/authRepository.ts';
import { EconomyRepository } from '../src/server/db/economyRepository.ts';
import { MatchRepository } from '../src/server/db/matchRepository.ts';
import { runMigrations } from '../src/server/db/migrator.ts';
import { DisabledDatabase } from '../src/server/db/pool.ts';
import { RankingRepository } from '../src/server/db/rankingRepository.ts';
import {
  DatabaseUnavailableError,
  type DbQueryExecutor,
  type DbQueryResult,
  type DbTransactionClient,
} from '../src/server/db/types.ts';
import type { ValidatedClientMatchPayload } from '../src/server/security/authSecurity.ts';
import {
  createMigratedTestDb,
  PgliteTestDatabase,
} from './helpers/pgliteExecutor.ts';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'src/server/db/migrations');

function makeClassicMatch(
  overrides: Partial<ValidatedClientMatchPayload> = {}
): ValidatedClientMatchPayload {
  const correctCount = overrides.correctCount ?? 7;
  const failedCount = overrides.failedCount ?? 7 - correctCount;
  const maxLevelReached = overrides.maxLevelReached ?? correctCount;
  const completedTower =
    overrides.completedTower ?? (correctCount === 7 && failedCount === 0);
  const bounds = getTheoreticalScoreBounds('classic', correctCount);

  return {
    idempotencyKey: `classic-${crypto.randomUUID()}`,
    mode: 'classic',
    topicId: 'one-piece',
    topicName: 'One Piece',
    score: bounds.minScore,
    correctCount,
    failedCount,
    maxLevelReached,
    bestStreak: Math.min(correctCount, overrides.bestStreak ?? correctCount),
    completedTower,
    rank: 'Leyenda de la Torre',
    durationMs: 42_000,
    playedAt: '2026-06-15T10:00:00.000Z',
    ...overrides,
  };
}

function makeInfiniteMatch(
  overrides: Partial<ValidatedClientMatchPayload> = {}
): ValidatedClientMatchPayload {
  const correctCount = overrides.correctCount ?? 5;
  const bounds = getTheoreticalScoreBounds('infinite', correctCount);

  return {
    idempotencyKey: `infinite-${crypto.randomUUID()}`,
    mode: 'infinite',
    topicId: 'naruto',
    topicName: 'Naruto',
    score: bounds.minScore,
    correctCount,
    failedCount: 1,
    maxLevelReached: correctCount,
    bestStreak: correctCount,
    completedTower: false,
    rank: 'Maestro',
    durationMs: 55_000,
    playedAt: '2026-06-15T10:05:00.000Z',
    ...overrides,
  };
}

describe('PostgreSQL Economy & Avatars Persistence (ETAPA 5 · FASE 3 · LOTE 2)', () => {
  const openDbs: PgliteTestDatabase[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (openDbs.length > 0) {
      const db = openDbs.pop();
      if (db) await db.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  async function setupDb(): Promise<{
    db: PgliteTestDatabase;
    authRepo: AuthRepository;
    economyRepo: EconomyRepository;
    matchRepo: MatchRepository;
    rankingRepo: RankingRepository;
  }> {
    const db = await createMigratedTestDb();
    openDbs.push(db);
    const authRepo = new AuthRepository(db);
    const economyRepo = new EconomyRepository(db);
    const matchRepo = new MatchRepository(db, economyRepo);
    const rankingRepo = new RankingRepository(db);
    return { db, authRepo, economyRepo, matchRepo, rankingRepo };
  }

  it('applies migrations 001 and 002 idempotently and backfills pre-existing legacy accounts', async () => {
    // Stage 1: apply ONLY 001_initial_schema.sql in an isolated temp dir to simulate a pre-Lote-2 DB
    const stage1Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'at-mig-001-'));
    tempDirs.push(stage1Dir);
    fs.copyFileSync(
      path.join(MIGRATIONS_DIR, '001_initial_schema.sql'),
      path.join(stage1Dir, '001_initial_schema.sql')
    );

    const pg = new PGlite();
    const db = new PgliteTestDatabase(pg);
    openDbs.push(db);

    const firstPass = await runMigrations(db, stage1Dir);
    expect(firstPass.applied).toEqual(['001_initial_schema.sql']);

    // Insert a legacy player directly under schema 001 (before player_wallets / player_avatars exist)
    const legacyPlayerId = crypto.randomUUID();
    await db.query(
      `
      INSERT INTO players (
        id, username, username_normalized, display_name, password_hash, password_salt, role
      )
      VALUES ($1, 'LegacyPirate', 'legacypirate', 'Legacy Pirate', 'hash', 'salt', 'player')
      `,
      [legacyPlayerId]
    );
    await db.query(`INSERT INTO player_stats (player_id) VALUES ($1)`, [legacyPlayerId]);

    // Stage 2: run real migrations directory (001 skipped, 002+003 applied + backfill)
    const upgradePass = await runMigrations(db);
    expect(upgradePass.skipped).toEqual(['001_initial_schema.sql']);
    expect(upgradePass.applied).toEqual([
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

    // Re-running migrations must be 100% idempotent
    const thirdPass = await runMigrations(db);
    expect(thirdPass.applied).toEqual([]);
    expect(thirdPass.skipped).toEqual([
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

    // Verify legacy account received wallet (balance 0, classic_climber) and default avatar automatically
    const economyRepo = new EconomyRepository(db);
    const legacyState = await economyRepo.getPlayerEconomyState(legacyPlayerId);
    expect(legacyState.balance).toBe(0);
    expect(legacyState.lifetimeEarned).toBe(0);
    expect(legacyState.lifetimeSpent).toBe(0);
    expect(legacyState.activeAvatarId).toBe(DEFAULT_AVATAR_ID);
    expect(legacyState.unlockedAvatarIds).toEqual([DEFAULT_AVATAR_ID]);
    expect(legacyState.recentTransactions).toEqual([]);
  });

  it('initializes wallet and default avatar inventory atomically for newly registered players', async () => {
    const { db, authRepo, economyRepo } = await setupDb();

    const registered = await authRepo.registerPlayer({
      username: 'NewClimber',
      usernameNormalized: 'newclimber',
      displayName: 'New Climber',
      password: 'StrongPassword#2026',
    });

    // Directly inspect tables before calling getPlayerEconomyState (ensures AuthRepository initialized them)
    const walletRows = await db.query<{
      balance: number;
      lifetime_earned: number;
      lifetime_spent: number;
      active_avatar_id: string;
    }>(
      `SELECT balance, lifetime_earned, lifetime_spent, active_avatar_id FROM player_wallets WHERE player_id = $1`,
      [registered.player.id]
    );
    expect(walletRows.rows).toHaveLength(1);
    expect(walletRows.rows[0].balance).toBe(0);
    expect(walletRows.rows[0].lifetime_earned).toBe(0);
    expect(walletRows.rows[0].lifetime_spent).toBe(0);
    expect(walletRows.rows[0].active_avatar_id).toBe('classic_climber');

    const avatarRows = await db.query<{
      avatar_id: string;
      unlock_source: string;
      price_paid: number;
    }>(
      `SELECT avatar_id, unlock_source, price_paid FROM player_avatars WHERE player_id = $1`,
      [registered.player.id]
    );
    expect(avatarRows.rows).toEqual([
      {
        avatar_id: 'classic_climber',
        unlock_source: 'default',
        price_paid: 0,
      },
    ]);

    const state = await economyRepo.getPlayerEconomyState(registered.player.id);
    expect(state.unlockedAvatarIds).toEqual(['classic_climber']);
    expect(state.activeAvatarId).toBe('classic_climber');
    expect(state.balance).toBe(0);
  });

  it('prevents double spend and negative balances under concurrent avatar purchases', async () => {
    const { db, authRepo, economyRepo, matchRepo } = await setupDb();

    const { player } = await authRepo.registerPlayer({
      username: 'LuffyBuyer',
      usernameNormalized: 'luffybuyer',
      displayName: 'Luffy Buyer',
      password: 'StrongPassword#2026',
    });

    const baseTime = Date.UTC(2026, 5, 15, 12, 0, 0);

    // Earn exactly 300 Fragmentos via 3 first-time Classic conquests (100 each)
    const topics = [
      { id: 'one-piece', name: 'One Piece' },
      { id: 'naruto', name: 'Naruto' },
      { id: 'dragon-ball', name: 'Dragon Ball' },
    ];
    for (let i = 0; i < topics.length; i += 1) {
      const res = await matchRepo.recordClientMatch(
        player.id,
        player.displayName,
        makeClassicMatch({
          topicId: topics[i].id,
          topicName: topics[i].name,
          playedAt: new Date(baseTime + i * 60_000).toISOString(),
        }),
        { nowMs: baseTime + i * 60_000 }
      );
      expect(res.reward?.granted).toBe(true);
      expect(res.reward?.grantedFragments).toBe(100);
    }

    const beforePurchase = await economyRepo.getPlayerEconomyState(player.id);
    expect(beforePurchase.balance).toBe(300);

    // Fire 3 concurrent purchase requests for luffy_strawhat (price = 300)
    const outcomes = await Promise.all([
      economyRepo.purchaseAvatar(player.id, 'luffy_strawhat', {
        nowMs: baseTime + 300_000,
      }),
      economyRepo.purchaseAvatar(player.id, 'luffy_strawhat', {
        nowMs: baseTime + 300_001,
      }),
      economyRepo.purchaseAvatar(player.id, 'luffy_strawhat', {
        nowMs: baseTime + 300_002,
      }),
    ]);

    const successes = outcomes.filter((o) => o.ok);
    const duplicates = outcomes.filter(
      (o) => !o.ok && o.code === 'ALREADY_OWNED' && o.duplicate
    );

    expect(successes).toHaveLength(1);
    expect(duplicates).toHaveLength(2);
    if (successes[0]?.ok) {
      expect(successes[0].pricePaid).toBe(300);
      expect(successes[0].balanceAfter).toBe(0);
      expect(successes[0].transaction.delta).toBe(-300);
      expect(successes[0].transaction.trustLevel).toBe('system');
      expect(successes[0].transaction.kind).toBe('avatar_purchase');
    }

    const afterPurchase = await economyRepo.getPlayerEconomyState(player.id);
    expect(afterPurchase.balance).toBe(0);
    expect(afterPurchase.lifetimeEarned).toBe(300);
    expect(afterPurchase.lifetimeSpent).toBe(300);
    expect(afterPurchase.unlockedAvatarIds).toEqual([
      'classic_climber',
      'luffy_strawhat',
    ]);

    // Verify exact row counts in SQL
    const purchaseTxRows = await db.query<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM economy_transactions WHERE player_id = $1 AND kind = 'avatar_purchase'`,
      [player.id]
    );
    expect(Number(purchaseTxRows.rows[0].cnt)).toBe(1);

    // Now player can equip luffy_strawhat
    const equipRes = await economyRepo.setActiveAvatar(player.id, 'luffy_strawhat');
    expect(equipRes).toEqual({ ok: true, activeAvatarId: 'luffy_strawhat' });

    // Test concurrent insufficient-funds attempts with another player (200 < 300)
    const { player: poorPlayer } = await authRepo.registerPlayer({
      username: 'ShortFunds',
      usernameNormalized: 'shortfunds',
      displayName: 'Short Funds',
      password: 'StrongPassword#2026',
    });
    await matchRepo.recordClientMatch(
      poorPlayer.id,
      poorPlayer.displayName,
      makeClassicMatch({ topicId: 'one-piece', topicName: 'One Piece' }),
      { nowMs: baseTime }
    );
    await matchRepo.recordClientMatch(
      poorPlayer.id,
      poorPlayer.displayName,
      makeClassicMatch({ topicId: 'naruto', topicName: 'Naruto' }),
      { nowMs: baseTime + 10_000 }
    );

    const failedAttempts = await Promise.all([
      economyRepo.purchaseAvatar(poorPlayer.id, 'luffy_strawhat'),
      economyRepo.purchaseAvatar(poorPlayer.id, 'luffy_strawhat'),
    ]);
    expect(failedAttempts.every((r) => !r.ok && r.code === 'INSUFFICIENT_FUNDS')).toBe(
      true
    );
    const poorState = await economyRepo.getPlayerEconomyState(poorPlayer.id);
    expect(poorState.balance).toBe(200);
    expect(poorState.unlockedAvatarIds).toEqual(['classic_climber']);
  });

  it('enforces idempotent solo match rewards tagged unverified_client and excludes them from rankings', async () => {
    const { db, authRepo, economyRepo, matchRepo, rankingRepo } = await setupDb();

    const { player } = await authRepo.registerPlayer({
      username: 'IdempotentAce',
      usernameNormalized: 'idempotentace',
      displayName: 'Idempotent Ace',
      password: 'StrongPassword#2026',
    });

    const matchPayload = makeClassicMatch({
      idempotencyKey: 'solo-idem-001',
      topicId: 'one-piece',
      topicName: 'One Piece',
    });

    // Replay same idempotencyKey concurrently & sequentially
    const [first, second] = await Promise.all([
      matchRepo.recordClientMatch(player.id, player.displayName, matchPayload, {
        nowMs: Date.UTC(2026, 5, 15, 14, 0, 0),
      }),
      matchRepo.recordClientMatch(player.id, player.displayName, matchPayload, {
        nowMs: Date.UTC(2026, 5, 15, 14, 0, 1),
      }),
    ]);

    const third = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      matchPayload,
      { nowMs: Date.UTC(2026, 5, 15, 14, 0, 2) }
    );

    const freshRuns = [first, second, third].filter((r) => !r.duplicate);
    const dupRuns = [first, second, third].filter((r) => r.duplicate);

    expect(freshRuns).toHaveLength(1);
    expect(dupRuns).toHaveLength(2);
    expect(freshRuns[0].verificationSource).toBe('unverified_client');
    expect(freshRuns[0].reward?.granted).toBe(true);
    expect(freshRuns[0].reward?.grantedFragments).toBe(100);
    expect(freshRuns[0].reward?.trustLevel).toBe('unverified_client');

    for (const dup of dupRuns) {
      expect(dup.reward?.duplicate).toBe(true);
      expect(dup.reward?.granted).toBe(false);
      expect(dup.reward?.grantedFragments).toBe(0);
      expect(dup.reward?.trustLevel).toBe('unverified_client');
      expect(dup.reward?.nonGrantReason).toBe('DUPLICATE_MATCH');
    }

    // Balance was credited strictly once
    const state = await economyRepo.getPlayerEconomyState(player.id);
    expect(state.balance).toBe(100);
    expect(state.recentTransactions).toHaveLength(1);
    expect(state.recentTransactions[0].trustLevel).toBe('unverified_client');
    expect(state.recentTransactions[0].idempotencyKey).toBe(
      `match_reward:${freshRuns[0].matchId}`
    );

    // Direct SQL check: zero server_verified matches, zero entries in competitive rankings
    const matchRow = await db.query<{ verification_source: string }>(
      `SELECT verification_source FROM matches WHERE id = $1`,
      [freshRuns[0].matchId]
    );
    expect(matchRow.rows[0].verification_source).toBe('unverified_client');

    const globalRankings = await rankingRepo.getRankings({ scope: 'global' });
    expect(globalRankings.entries).toHaveLength(0);

    const classicRankings = await rankingRepo.getRankings({
      scope: 'mode',
      mode: 'classic',
    });
    expect(classicRankings.entries).toHaveLength(0);
  });

  it('strictly isolates wallets, avatar ownership, equipped avatar, and ledgers across players', async () => {
    const { authRepo, economyRepo, matchRepo } = await setupDb();

    const { player: playerA } = await authRepo.registerPlayer({
      username: 'PlayerAlpha',
      usernameNormalized: 'playeralpha',
      displayName: 'Player Alpha',
      password: 'StrongPassword#2026',
    });
    const { player: playerB } = await authRepo.registerPlayer({
      username: 'PlayerBeta',
      usernameNormalized: 'playerbeta',
      displayName: 'Player Beta',
      password: 'StrongPassword#2026',
    });

    const nowMs = Date.UTC(2026, 5, 16, 10, 0, 0);
    for (const topic of ['one-piece', 'naruto', 'bleach']) {
      await matchRepo.recordClientMatch(
        playerA.id,
        playerA.displayName,
        makeClassicMatch({ topicId: topic, topicName: topic }),
        { nowMs }
      );
    }

    const buyA = await economyRepo.purchaseAvatar(playerA.id, 'luffy_strawhat', {
      nowMs: nowMs + 5_000,
    });
    expect(buyA.ok).toBe(true);
    const equipA = await economyRepo.setActiveAvatar(playerA.id, 'luffy_strawhat');
    expect(equipA).toEqual({ ok: true, activeAvatarId: 'luffy_strawhat' });

    // Player B must remain completely unaffected
    const stateB = await economyRepo.getPlayerEconomyState(playerB.id);
    expect(stateB.balance).toBe(0);
    expect(stateB.lifetimeEarned).toBe(0);
    expect(stateB.unlockedAvatarIds).toEqual(['classic_climber']);
    expect(stateB.activeAvatarId).toBe('classic_climber');
    expect(stateB.recentTransactions).toHaveLength(0);

    const ledgerB = await economyRepo.listPlayerTransactions(playerB.id);
    expect(ledgerB.total).toBe(0);
    expect(ledgerB.items).toHaveLength(0);

    // Player B cannot equip an avatar owned only by Player A
    const equipB = await economyRepo.setActiveAvatar(playerB.id, 'luffy_strawhat');
    expect(equipB).toEqual({
      ok: false,
      code: 'AVATAR_NOT_OWNED',
      error: expect.any(String),
      activeAvatarId: 'classic_climber',
    });

    // Player A ledger strictly belongs to Player A
    const ledgerA = await economyRepo.listPlayerTransactions(playerA.id);
    expect(ledgerA.total).toBe(4); // 3 match rewards + 1 purchase
    expect(ledgerA.items.every((tx) => tx.playerId === playerA.id)).toBe(true);
  });

  it('calculates first topic conquests, infinite records, anti-abuse hourly/daily caps, and excludes Versus/Survival/local import', async () => {
    const { authRepo, economyRepo, matchRepo } = await setupDb();

    const { player } = await authRepo.registerPlayer({
      username: 'RecordTester',
      usernameNormalized: 'recordtester',
      displayName: 'Record Tester',
      password: 'StrongPassword#2026',
    });

    const day1 = Date.UTC(2026, 5, 17, 9, 0, 0);

    // 1. Classic first conquest of one-piece: 10 + 35 + 30 + 25 = 100
    const classic1 = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeClassicMatch({ topicId: 'one-piece', topicName: 'One Piece' }),
      { nowMs: day1 }
    );
    expect(classic1.reward?.grantedFragments).toBe(100);
    expect(classic1.reward?.isFirstTopicClear).toBe(true);

    // 2. Second conquest of same topic one-piece: 10 + 35 + 30 = 75 (no first-clear bonus)
    const classic2 = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeClassicMatch({ topicId: 'one-piece', topicName: 'One Piece' }),
      { nowMs: day1 + 60_000 }
    );
    expect(classic2.reward?.grantedFragments).toBe(75);
    expect(classic2.reward?.isFirstTopicClear).toBe(false);

    // 3. Infinite floor 5 (previous best = 0): 10 + (5*4=20) + 25 + (5*5=25) = 80
    const inf1 = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeInfiniteMatch({ correctCount: 5, maxLevelReached: 5 }),
      { nowMs: day1 + 120_000 }
    );
    expect(inf1.reward?.grantedFragments).toBe(80);
    expect(inf1.reward?.isNewInfiniteRecord).toBe(true);

    // 4. Infinite floor 5 again (ties record, not new record): 10 + 20 = 30
    const inf2 = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeInfiniteMatch({ correctCount: 5, maxLevelReached: 5 }),
      { nowMs: day1 + 180_000 }
    );
    expect(inf2.reward?.grantedFragments).toBe(30);
    expect(inf2.reward?.isNewInfiniteRecord).toBe(false);

    // 5. Infinite floor 8 (previous best = 5 -> +3 floors delta): 10 + (8*4=32) + 25 + (3*5=15) = 82
    const inf3 = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeInfiniteMatch({ correctCount: 8, maxLevelReached: 8 }),
      { nowMs: day1 + 240_000 }
    );
    expect(inf3.reward?.grantedFragments).toBe(82);
    expect(inf3.reward?.isNewInfiniteRecord).toBe(true);

    // 6. Impossible forged score (violates scoring bounds) yields 0 fragments
    const forged = await matchRepo.recordClientMatch(
      player.id,
      player.displayName,
      makeClassicMatch({
        topicId: 'bleach',
        topicName: 'Bleach',
        score: 99_999,
      }),
      { nowMs: day1 + 300_000 }
    );
    expect(forged.reward?.granted).toBe(false);
    expect(forged.reward?.grantedFragments).toBe(0);
    expect(forged.reward?.nonGrantReason).toBe('INVALID_MATCH_PAYLOAD');

    const balanceBeforeExcluded = (await economyRepo.getPlayerEconomyState(player.id))
      .balance;
    expect(balanceBeforeExcluded).toBe(100 + 75 + 80 + 30 + 82); // 367

    // 7. Server-verified Versus & Survival matches MUST NOT grant Fragmentos in Lote 2
    await matchRepo.recordServerVerifiedMatch({
      idempotencyKey: `versus-${crypto.randomUUID()}`,
      mode: 'versus',
      topicId: 'one-piece',
      topicName: 'One Piece',
      roomCode: 'ABCD',
      totalFloorsCleared: 7,
      durationMs: 30_000,
      participants: [
        {
          playerId: player.id,
          seatIndex: 0,
          displayLabel: player.displayName,
          score: 2100,
          correctAnswers: 7,
          totalAnswers: 7,
          maxStreak: 7,
          floorReached: 7,
          placement: 1,
          won: true,
        },
      ],
    });

    // 8. Local progress migration MUST NOT grant Fragmentos or welcome bonuses
    await matchRepo.migrateLocalProgress(player.id, player.displayName, {
      sourceVersion: '1',
      fingerprintSeed: 'seed-001',
      stats: {
        gamesPlayed: 3,
        gamesCompleted: 1,
        bestScore: 1200,
        totalScoreAccumulated: 2400,
        totalQuestionsAnswered: 21,
        totalQuestionsCorrect: 15,
        bestStreak: 5,
        maxLevelRecord: 7,
        infiniteGamesPlayed: 0,
        infiniteBestFloor: 0,
        infiniteBestScore: 0,
        infiniteTotalFloorsCleared: 0,
        topicStats: [],
        recentMatches: [],
      },
    });

    const balanceAfterExcluded = (await economyRepo.getPlayerEconomyState(player.id))
      .balance;
    expect(balanceAfterExcluded).toBe(balanceBeforeExcluded);

    // 9. Hourly cap (12 rewarded matches / rolling 60 min) with a fresh player
    const { player: capPlayer } = await authRepo.registerPlayer({
      username: 'CapTester',
      usernameNormalized: 'captester',
      displayName: 'Cap Tester',
      password: 'StrongPassword#2026',
    });
    const capStart = Date.UTC(2026, 5, 18, 1, 0, 0);

    // Run 12 small matches (1 correct = 15 fragments each -> 180 fragments total, well under 600 daily cap)
    for (let i = 0; i < ECONOMY_ANTI_ABUSE_LIMITS.maxRewardedMatchesPerHour; i += 1) {
      const r = await matchRepo.recordClientMatch(
        capPlayer.id,
        capPlayer.displayName,
        makeClassicMatch({
          correctCount: 1,
          failedCount: 6,
          maxLevelReached: 1,
          bestStreak: 1,
          completedTower: false,
        }),
        { nowMs: capStart + i * 60_000 }
      );
      expect(r.reward?.granted).toBe(true);
      expect(r.reward?.grantedFragments).toBe(15);
    }

    // 13th match within the same rolling hour must be rejected by HOURLY_MATCH_CAP_REACHED
    const thirteenth = await matchRepo.recordClientMatch(
      capPlayer.id,
      capPlayer.displayName,
      makeClassicMatch({
        correctCount: 1,
        failedCount: 6,
        maxLevelReached: 1,
        bestStreak: 1,
        completedTower: false,
      }),
      { nowMs: capStart + 20 * 60_000 }
    );
    expect(thirteenth.reward?.granted).toBe(false);
    expect(thirteenth.reward?.grantedFragments).toBe(0);
    expect(thirteenth.reward?.nonGrantReason).toBe('HOURLY_MATCH_CAP_REACHED');

    // 10. Daily cap (600 fragments / UTC day) with a fresh player
    const { player: dailyPlayer } = await authRepo.registerPlayer({
      username: 'DailyCapUser',
      usernameNormalized: 'dailycapuser',
      displayName: 'Daily Cap User',
      password: 'StrongPassword#2026',
    });
    const dailyStart = Date.UTC(2026, 5, 19, 2, 0, 0);
    // 6 distinct first-clear Classic matches = 6 * 100 = 600 fragments (exact daily cap)
    const sixTopics = [
      'one-piece',
      'naruto',
      'dragon-ball',
      'bleach',
      'hunter-x-hunter',
      'jujutsu-kaisen',
    ];
    for (let i = 0; i < sixTopics.length; i += 1) {
      const r = await matchRepo.recordClientMatch(
        dailyPlayer.id,
        dailyPlayer.displayName,
        makeClassicMatch({ topicId: sixTopics[i], topicName: sixTopics[i] }),
        { nowMs: dailyStart + i * 60_000 }
      );
      expect(r.reward?.grantedFragments).toBe(100);
    }

    const dailyState = await economyRepo.getPlayerEconomyState(dailyPlayer.id);
    expect(dailyState.balance).toBe(ECONOMY_ANTI_ABUSE_LIMITS.maxDailySoloFragments);

    // 7th match on same UTC day must yield 0 with DAILY_FRAGMENT_CAP_REACHED
    const seventhToday = await matchRepo.recordClientMatch(
      dailyPlayer.id,
      dailyPlayer.displayName,
      makeClassicMatch({ topicId: 'attack-on-titan', topicName: 'Attack on Titan' }),
      { nowMs: dailyStart + 10 * 60_000 }
    );
    expect(seventhToday.reward?.granted).toBe(false);
    expect(seventhToday.reward?.grantedFragments).toBe(0);
    expect(seventhToday.reward?.nonGrantReason).toBe('DAILY_FRAGMENT_CAP_REACHED');
  });

  it('enforces SQL CHECK/UNIQUE constraints, rejects unknown/unowned avatars, and never fabricates results on DB failure', async () => {
    const { db, authRepo, economyRepo } = await setupDb();

    const { player } = await authRepo.registerPlayer({
      username: 'ConstraintGuard',
      usernameNormalized: 'constraintguard',
      displayName: 'Constraint Guard',
      password: 'StrongPassword#2026',
    });

    // SQL CHECK: balance cannot be negative
    await expect(
      db.query(`UPDATE player_wallets SET balance = -1 WHERE player_id = $1`, [
        player.id,
      ])
    ).rejects.toThrow();

    // SQL CHECK: economy_transactions.delta cannot be 0
    await expect(
      db.query(
        `
        INSERT INTO economy_transactions (
          id, player_id, idempotency_key, kind, trust_level, delta, balance_after, source_ref, description
        )
        VALUES ($1, $2, 'zero-delta-key', 'match_reward', 'unverified_client', 0, 0, 'm1', 'Zero delta')
        `,
        [crypto.randomUUID(), player.id]
      )
    ).rejects.toThrow();

    // SQL CHECK: economy_transactions.balance_after cannot be negative
    await expect(
      db.query(
        `
        INSERT INTO economy_transactions (
          id, player_id, idempotency_key, kind, trust_level, delta, balance_after, source_ref, description
        )
        VALUES ($1, $2, 'neg-balance-key', 'avatar_purchase', 'system', -10, -10, 'a1', 'Negative balance')
        `,
        [crypto.randomUUID(), player.id]
      )
    ).rejects.toThrow();

    // SQL UNIQUE: duplicate idempotency_key on economy_transactions rejected
    await db.query(
      `
      INSERT INTO economy_transactions (
        id, player_id, idempotency_key, kind, trust_level, delta, balance_after, source_ref, description
      )
      VALUES ($1, $2, 'unique-ledger-key', 'match_reward', 'unverified_client', 10, 10, 'm1', 'First entry')
      `,
      [crypto.randomUUID(), player.id]
    );
    await expect(
      db.query(
        `
        INSERT INTO economy_transactions (
          id, player_id, idempotency_key, kind, trust_level, delta, balance_after, source_ref, description
        )
        VALUES ($1, $2, 'unique-ledger-key', 'match_reward', 'unverified_client', 10, 20, 'm2', 'Duplicate key')
        `,
        [crypto.randomUUID(), player.id]
      )
    ).rejects.toThrow();

    // Catalog & ownership validation
    const unknownBuy = await economyRepo.purchaseAvatar(player.id, 'ghost_avatar');
    expect(unknownBuy).toEqual({
      ok: false,
      duplicate: false,
      code: 'UNKNOWN_AVATAR',
      error: expect.any(String),
    });

    const unknownEquip = await economyRepo.setActiveAvatar(player.id, 'ghost_avatar');
    expect(unknownEquip.ok).toBe(false);
    if (!unknownEquip.ok) {
      expect(unknownEquip.code).toBe('UNKNOWN_AVATAR');
      expect(unknownEquip.activeAvatarId).toBe('classic_climber');
    }

    // DB outage: DisabledDatabase must reject with DatabaseUnavailableError (no fake purchase/reward)
    const disabledDb = new DisabledDatabase();
    const disabledEconomy = new EconomyRepository(disabledDb);
    const disabledMatches = new MatchRepository(disabledDb, disabledEconomy);

    await expect(
      disabledEconomy.purchaseAvatar(player.id, 'luffy_strawhat')
    ).rejects.toBeInstanceOf(DatabaseUnavailableError);

    await expect(
      disabledMatches.recordClientMatch(
        player.id,
        player.displayName,
        makeClassicMatch()
      )
    ).rejects.toBeInstanceOf(DatabaseUnavailableError);
  });

  it('rolls back the entire match + wallet + ledger + avatar transaction atomically on mid-transaction failure', async () => {
    const { db, authRepo, economyRepo, matchRepo } = await setupDb();

    const { player } = await authRepo.registerPlayer({
      username: 'AtomicRollback',
      usernameNormalized: 'atomicrollback',
      displayName: 'Atomic Rollback',
      password: 'StrongPassword#2026',
    });

    // Helper wrapper that injects a simulated SQL failure on a matching SQL fragment inside transactions
    function wrapWithFault(
      inner: DbQueryExecutor,
      failOnPattern: RegExp
    ): DbQueryExecutor {
      return {
        driverName: inner.driverName,
        isConfigured: () => inner.isConfigured(),
        ping: () => inner.ping(),
        close: () => inner.close(),
        query: (sql, params) => inner.query(sql, params),
        withTransaction: async <T>(
          fn: (client: DbTransactionClient) => Promise<T>
        ): Promise<T> =>
          inner.withTransaction(async (tx) => {
            const faultyTx: DbTransactionClient = {
              query: async <R = Record<string, unknown>>(
                sql: string,
                params: readonly unknown[] = []
              ): Promise<DbQueryResult<R>> => {
                if (failOnPattern.test(sql)) {
                  throw new Error('Injected mid-transaction DB fault');
                }
                return tx.query<R>(sql, params);
              },
            };
            return fn(faultyTx);
          }),
      };
    }

    // Case 1: Fault during economy_transactions insert inside MatchRepository.recordClientMatch
    const faultyMatchDb = wrapWithFault(db, /INSERT INTO economy_transactions/i);
    const faultyMatchEconomy = new EconomyRepository(faultyMatchDb);
    const faultyMatchRepo = new MatchRepository(faultyMatchDb, faultyMatchEconomy);

    await expect(
      faultyMatchRepo.recordClientMatch(
        player.id,
        player.displayName,
        makeClassicMatch({ idempotencyKey: 'rollback-match-1' })
      )
    ).rejects.toThrow('Injected mid-transaction DB fault');

    // Verify complete ACID rollback: zero matches, zero stats increment, balance still 0, zero ledger entries
    const matchCount = await db.query<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM matches WHERE idempotency_key = 'rollback-match-1'`
    );
    expect(Number(matchCount.rows[0].cnt)).toBe(0);

    const statsAfterFail = await matchRepo.getPlayerStatsAndTopics(player.id);
    expect(statsAfterFail.stats.gamesPlayed).toBe(0);

    const stateAfterMatchFail = await economyRepo.getPlayerEconomyState(player.id);
    expect(stateAfterMatchFail.balance).toBe(0);
    expect(stateAfterMatchFail.recentTransactions).toHaveLength(0);

    // Case 2: Credit 300 Fragmentos legitimately, then inject a fault during purchaseAvatar ledger insert
    for (const topic of ['one-piece', 'naruto', 'dragon-ball']) {
      await matchRepo.recordClientMatch(
        player.id,
        player.displayName,
        makeClassicMatch({ topicId: topic, topicName: topic })
      );
    }
    expect((await economyRepo.getPlayerEconomyState(player.id)).balance).toBe(300);

    const faultyBuyDb = wrapWithFault(db, /INSERT INTO economy_transactions/i);
    const faultyBuyEconomy = new EconomyRepository(faultyBuyDb);

    await expect(
      faultyBuyEconomy.purchaseAvatar(player.id, 'luffy_strawhat')
    ).rejects.toThrow('Injected mid-transaction DB fault');

    // Verify debit AND player_avatars insert were BOTH rolled back cleanly
    const stateAfterBuyFail = await economyRepo.getPlayerEconomyState(player.id);
    expect(stateAfterBuyFail.balance).toBe(300);
    expect(stateAfterBuyFail.lifetimeSpent).toBe(0);
    expect(stateAfterBuyFail.unlockedAvatarIds).toEqual(['classic_climber']);
  });
});
