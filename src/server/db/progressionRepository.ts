import crypto from 'node:crypto';
import { ECONOMY_CURRENCY_NAME } from '../../game/economyRules.ts';
import {
  ACHIEVEMENT_CATALOG,
  createEmptyProgressionMetrics,
  evaluateAchievements,
  evaluateMissions,
  getMissionById,
  isValidMissionId,
  MISSION_CATALOG,
  summarizeProgression,
  type AchievementView,
  type MissionView,
  type ProgressionDelta,
  type ProgressionMetrics,
  type ProgressionSummary,
  type StoredAchievementRecord,
  type StoredMissionProgressRecord,
} from '../../game/progressionCatalog.ts';
import {
  EconomyRepository,
  type PersistedEconomyTransaction,
} from './economyRepository.ts';
import type { DbQueryExecutor, DbTransactionClient } from './types.ts';

/* ============================================================================
   ANIME TOWER — LOTE 2L
   Authoritative PostgreSQL repository for Player Missions & Achievements.

   Security & integrity guarantees:
   - Never trusts client-submitted progress counters. All metrics are derived
     inside PostgreSQL from persisted `matches`, `match_participants`, and
     `player_avatars` (`verification_source IN ('server_verified', 'unverified_client')`,
     excluding `local_import` and 0-correct matches).
   - Mission reward claims serialize via `SELECT ... FOR UPDATE` on
     `player_wallets` and `player_missions`, enforce `claimed_at IS NULL`, and
     write an immutable `economy_transactions` row with `kind = 'milestone_bonus'`
     and `UNIQUE idempotency_key = 'mission_reward:<playerId>:<missionId>'`.
   - Achievements are permanent and monotonic (`ON CONFLICT DO NOTHING`).
   - Strict player isolation (`WHERE player_id = $1`) on every query/mutation.
   ============================================================================ */

export interface PersistedProgressionState {
  playerId: string;
  missions: MissionView[];
  achievements: AchievementView[];
  metrics: ProgressionMetrics;
  summary: ProgressionSummary;
  updatedAt: string;
}

export type PersistedMissionClaimOutcome =
  | {
      ok: true;
      duplicate: false;
      missionId: string;
      rewardFragments: number;
      balanceAfter: number;
      lifetimeEarned: number;
      transaction: PersistedEconomyTransaction;
      progression: PersistedProgressionState;
    }
  | {
      ok: false;
      duplicate: boolean;
      code:
        | 'UNKNOWN_MISSION'
        | 'MISSION_NOT_COMPLETED'
        | 'ALREADY_CLAIMED';
      error: string;
      progress?: number;
      target?: number;
    };

interface MissionRow {
  mission_id: string;
  progress: number;
  target: number;
  completed_at: Date | string | null;
  claimed_at: Date | string | null;
  reward_transaction_id: string | null;
}

interface AchievementRow {
  achievement_id: string;
  unlocked_at: Date | string;
}

interface MetricsQueryRow {
  classic_valid_matches: string | number;
  classic_towers_completed: string | number;
  classic_max_floor: string | number;
  infinite_best_floor: string | number;
  total_valid_matches: string | number;
  total_correct_answers: string | number;
  best_streak: string | number;
  distinct_valid_topics: string | number;
  online_verified_matches: string | number;
  online_verified_wins: string | number;
}

function toIso(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toNullableIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toInt(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}

export class ProgressionRepository {
  private readonly db: DbQueryExecutor;
  private readonly economyRepo: EconomyRepository;

  constructor(db: DbQueryExecutor, economyRepo?: EconomyRepository) {
    this.db = db;
    this.economyRepo = economyRepo ?? new EconomyRepository(db);
  }

  /**
   * Derives authoritative progression metrics strictly from persisted database
   * tables for `playerId`. Excludes `local_import` rows and 0-correct matches
   * so players cannot farm missions via instant forfeits or localStorage edits.
   */
  public async computeAuthoritativeMetricsInTx(
    tx: DbTransactionClient,
    playerId: string
  ): Promise<ProgressionMetrics> {
    const matchRes = await tx.query<MetricsQueryRow>(
      `
      SELECT
        COUNT(*) FILTER (WHERE m.mode = 'classic' AND mp.correct_answers >= 1) AS classic_valid_matches,
        COUNT(*) FILTER (WHERE m.mode = 'classic' AND mp.completed_tower = TRUE AND mp.correct_answers >= 1) AS classic_towers_completed,
        COALESCE(MAX(mp.floor_reached) FILTER (WHERE m.mode = 'classic' AND mp.correct_answers >= 1), 0) AS classic_max_floor,
        COALESCE(MAX(mp.floor_reached) FILTER (WHERE m.mode = 'infinite' AND mp.correct_answers >= 1), 0) AS infinite_best_floor,
        COUNT(*) FILTER (WHERE mp.correct_answers >= 1) AS total_valid_matches,
        COALESCE(SUM(mp.correct_answers) FILTER (WHERE mp.correct_answers >= 1), 0) AS total_correct_answers,
        COALESCE(MAX(mp.max_streak) FILTER (WHERE mp.correct_answers >= 1), 0) AS best_streak,
        COUNT(DISTINCT m.topic_id) FILTER (WHERE mp.correct_answers >= 1) AS distinct_valid_topics,
        COUNT(*) FILTER (WHERE m.verification_source = 'server_verified' AND mp.correct_answers >= 1) AS online_verified_matches,
        COUNT(*) FILTER (WHERE m.verification_source = 'server_verified' AND mp.won = TRUE AND mp.correct_answers >= 1) AS online_verified_wins
      FROM match_participants mp
      INNER JOIN matches m ON m.id = mp.match_id
      WHERE mp.player_id = $1
        AND m.status = 'completed'
        AND (
          m.verification_source = 'server_verified'
          OR (m.verification_source = 'unverified_client' AND m.mode IN ('classic', 'infinite'))
        )
      `,
      [playerId]
    );

    const avatarRes = await tx.query<{ cnt: string | number }>(
      `
      SELECT COUNT(*) AS cnt
      FROM player_avatars
      WHERE player_id = $1
      `,
      [playerId]
    );

    const row = matchRes.rows[0];
    if (!row) {
      return {
        ...createEmptyProgressionMetrics(),
        unlockedAvatarsCount: Math.max(1, toInt(avatarRes.rows[0]?.cnt)),
      };
    }

    return {
      classicValidMatches: toInt(row.classic_valid_matches),
      classicTowersCompleted: toInt(row.classic_towers_completed),
      classicMaxFloor: toInt(row.classic_max_floor),
      infiniteBestFloor: toInt(row.infinite_best_floor),
      totalValidMatches: toInt(row.total_valid_matches),
      totalCorrectAnswers: toInt(row.total_correct_answers),
      bestStreak: toInt(row.best_streak),
      distinctValidTopics: toInt(row.distinct_valid_topics),
      onlineVerifiedMatches: toInt(row.online_verified_matches),
      onlineVerifiedWins: toInt(row.online_verified_wins),
      unlockedAvatarsCount: Math.max(1, toInt(avatarRes.rows[0]?.cnt)),
    };
  }

  private async loadStoredMissionsInTx(
    tx: DbTransactionClient,
    playerId: string
  ): Promise<Map<string, StoredMissionProgressRecord>> {
    const res = await tx.query<MissionRow>(
      `
      SELECT mission_id, progress, target, completed_at, claimed_at, reward_transaction_id
      FROM player_missions
      WHERE player_id = $1
      `,
      [playerId]
    );
    const map = new Map<string, StoredMissionProgressRecord>();
    for (const r of res.rows) {
      map.set(r.mission_id, {
        missionId: r.mission_id,
        progress: toInt(r.progress),
        completedAt: toNullableIso(r.completed_at),
        claimedAt: toNullableIso(r.claimed_at),
        rewardTransactionId: r.reward_transaction_id ?? null,
      });
    }
    return map;
  }

  private async loadStoredAchievementsInTx(
    tx: DbTransactionClient,
    playerId: string
  ): Promise<Map<string, StoredAchievementRecord>> {
    const res = await tx.query<AchievementRow>(
      `
      SELECT achievement_id, unlocked_at
      FROM player_achievements
      WHERE player_id = $1
      `,
      [playerId]
    );
    const map = new Map<string, StoredAchievementRecord>();
    for (const r of res.rows) {
      map.set(r.achievement_id, {
        achievementId: r.achievement_id,
        unlockedAt: toIso(r.unlocked_at),
      });
    }
    return map;
  }

  /**
   * Reconciles `player_missions` and `player_achievements` against authoritative
   * database tables inside an existing transaction. Strictly monotonic: never
   * revokes completed missions or unlocked achievements.
   */
  public async syncPlayerProgressionInTx(
    tx: DbTransactionClient,
    playerId: string,
    nowIso: string = new Date().toISOString()
  ): Promise<{
    state: PersistedProgressionState;
    delta: ProgressionDelta;
  }> {
    const metrics = await this.computeAuthoritativeMetricsInTx(tx, playerId);
    const storedMissions = await this.loadStoredMissionsInTx(tx, playerId);
    const storedAchievements = await this.loadStoredAchievementsInTx(tx, playerId);

    const newlyCompletedMissionIds: string[] = [];
    const newlyUnlockedAchievementIds: string[] = [];

    for (const def of MISSION_CATALOG) {
      const existing = storedMissions.get(def.id);
      const liveValue = Math.min(def.target, Math.max(0, Math.trunc(metrics[def.metric])));
      const nextProgress = Math.min(
        def.target,
        Math.max(existing?.progress ?? 0, liveValue)
      );
      const wasCompleted = Boolean(existing?.completedAt);
      const isNowCompleted = wasCompleted || nextProgress >= def.target;
      const nextCompletedAt = existing?.completedAt ?? (isNowCompleted ? nowIso : null);

      const shouldPersist =
        !existing ||
        nextProgress !== existing.progress ||
        (!wasCompleted && isNowCompleted);

      if (shouldPersist) {
        await tx.query(
          `
          INSERT INTO player_missions (
            player_id, mission_id, progress, target, completed_at, claimed_at, updated_at
          )
          VALUES ($1, $2, $3, $4, $5, NULL, $6)
          ON CONFLICT (player_id, mission_id) DO UPDATE SET
            progress = GREATEST(player_missions.progress, EXCLUDED.progress),
            target = EXCLUDED.target,
            completed_at = COALESCE(player_missions.completed_at, EXCLUDED.completed_at),
            updated_at = $6
          `,
          [playerId, def.id, nextProgress, def.target, nextCompletedAt, nowIso]
        );

        storedMissions.set(def.id, {
          missionId: def.id,
          progress: nextProgress,
          completedAt: nextCompletedAt,
          claimedAt: existing?.claimedAt ?? null,
          rewardTransactionId: existing?.rewardTransactionId ?? null,
        });
      }

      if (!wasCompleted && isNowCompleted) {
        newlyCompletedMissionIds.push(def.id);
      }
    }

    for (const def of ACHIEVEMENT_CATALOG) {
      const existing = storedAchievements.get(def.id);
      if (existing) continue;
      const liveValue = Math.max(0, Math.trunc(metrics[def.metric]));
      if (liveValue >= def.target) {
        const inserted = await tx.query<{ achievement_id: string; unlocked_at: Date | string }>(
          `
          INSERT INTO player_achievements (player_id, achievement_id, unlocked_at, metadata)
          VALUES ($1, $2, $3, $4::jsonb)
          ON CONFLICT (player_id, achievement_id) DO NOTHING
          RETURNING achievement_id, unlocked_at
          `,
          [
            playerId,
            def.id,
            nowIso,
            JSON.stringify({ metric: def.metric, valueAtUnlock: liveValue }),
          ]
        );

        if (inserted.rows.length > 0) {
          newlyUnlockedAchievementIds.push(def.id);
          storedAchievements.set(def.id, {
            achievementId: def.id,
            unlockedAt: toIso(inserted.rows[0].unlocked_at),
          });
        }
      }
    }

    const missions = evaluateMissions(metrics, storedMissions, { isGuest: false });
    const achievements = evaluateAchievements(metrics, storedAchievements);
    const summary = summarizeProgression(missions, achievements);

    return {
      state: {
        playerId,
        missions,
        achievements,
        metrics,
        summary,
        updatedAt: nowIso,
      },
      delta: {
        newlyCompletedMissionIds,
        newlyUnlockedAchievementIds,
      },
    };
  }

  /**
   * Synchronizes and returns the player's authoritative missions & achievements.
   */
  public async getPlayerProgressionState(
    playerId: string,
    options: { nowMs?: number } = {}
  ): Promise<PersistedProgressionState> {
    const nowIso = new Date(
      options.nowMs !== undefined && Number.isFinite(options.nowMs)
        ? options.nowMs
        : Date.now()
    ).toISOString();

    return this.db.withTransaction(async (tx) => {
      await this.economyRepo.ensurePlayerEconomyInitializedInTx(tx, playerId, nowIso);
      const { state } = await this.syncPlayerProgressionInTx(tx, playerId, nowIso);
      return state;
    });
  }

  /**
   * Atomically validates completion and claims a mission's Fragmentos de Torre
   * reward inside a single PostgreSQL transaction with row-level locking on
   * `player_wallets` and `player_missions`, preventing duplicate or concurrent claims.
   */
  public async claimMissionReward(
    playerId: string,
    missionId: string,
    options: { nowMs?: number } = {}
  ): Promise<PersistedMissionClaimOutcome> {
    if (!isValidMissionId(missionId)) {
      return {
        ok: false,
        duplicate: false,
        code: 'UNKNOWN_MISSION',
        error: 'La misión solicitada no existe en el catálogo oficial.',
      };
    }

    const def = getMissionById(missionId)!;
    const nowIso = new Date(
      options.nowMs !== undefined && Number.isFinite(options.nowMs)
        ? options.nowMs
        : Date.now()
    ).toISOString();

    return this.db.withTransaction(async (tx) => {
      await this.economyRepo.ensurePlayerEconomyInitializedInTx(tx, playerId, nowIso);

      // Serialize concurrent reward claims and purchases on the player's wallet
      await tx.query(
        `
        SELECT player_id
        FROM player_wallets
        WHERE player_id = $1
        FOR UPDATE
        `,
        [playerId]
      );

      // Recompute authoritative progress from DB before evaluating claim eligibility
      await this.syncPlayerProgressionInTx(tx, playerId, nowIso);

      const missionRes = await tx.query<MissionRow>(
        `
        SELECT mission_id, progress, target, completed_at, claimed_at, reward_transaction_id
        FROM player_missions
        WHERE player_id = $1 AND mission_id = $2
        FOR UPDATE
        `,
        [playerId, def.id]
      );

      const missionRow = missionRes.rows[0];
      const currentProgress = toInt(missionRow?.progress);

      if (!missionRow || !missionRow.completed_at || currentProgress < def.target) {
        return {
          ok: false,
          duplicate: false,
          code: 'MISSION_NOT_COMPLETED',
          error: `Todavía no has completado la misión "${def.title}" (${currentProgress}/${def.target}).`,
          progress: currentProgress,
          target: def.target,
        };
      }

      if (missionRow.claimed_at) {
        return {
          ok: false,
          duplicate: true,
          code: 'ALREADY_CLAIMED',
          error: `La recompensa de "${def.title}" ya fue reclamada anteriormente.`,
          progress: currentProgress,
          target: def.target,
        };
      }

      const idempotencyKey = `mission_reward:${playerId}:${def.id}`;
      const existingLedger = await tx.query<{ id: string }>(
        `
        SELECT id
        FROM economy_transactions
        WHERE player_id = $1 AND idempotency_key = $2
        LIMIT 1
        `,
        [playerId, idempotencyKey]
      );

      if (existingLedger.rows.length > 0) {
        await tx.query(
          `
          UPDATE player_missions
          SET claimed_at = COALESCE(claimed_at, $3),
              reward_transaction_id = COALESCE(reward_transaction_id, $4),
              updated_at = $3
          WHERE player_id = $1 AND mission_id = $2
          `,
          [playerId, def.id, nowIso, existingLedger.rows[0].id]
        );
        return {
          ok: false,
          duplicate: true,
          code: 'ALREADY_CLAIMED',
          error: `La recompensa de "${def.title}" ya fue reclamada anteriormente.`,
          progress: currentProgress,
          target: def.target,
        };
      }

      const walletUpdate = await tx.query<{
        balance: number;
        lifetime_earned: number;
      }>(
        `
        UPDATE player_wallets
        SET
          balance = balance + $2,
          lifetime_earned = lifetime_earned + $2,
          updated_at = $3
        WHERE player_id = $1
        RETURNING balance, lifetime_earned
        `,
        [playerId, def.rewardFragments, nowIso]
      );

      const balanceAfter = toInt(walletUpdate.rows[0]?.balance);
      const lifetimeEarned = toInt(walletUpdate.rows[0]?.lifetime_earned);
      const txId = crypto.randomUUID();
      const description = `Misión completada: ${def.title} (+${def.rewardFragments} ${ECONOMY_CURRENCY_NAME})`;
      const metadata = {
        missionId: def.id,
        missionTitle: def.title,
        rewardFragments: def.rewardFragments,
      };

      await tx.query(
        `
        INSERT INTO economy_transactions (
          id, player_id, idempotency_key, kind, trust_level, delta,
          balance_after, source_ref, description, metadata, created_at
        )
        VALUES ($1, $2, $3, 'milestone_bonus', 'system', $4, $5, $6, $7, $8::jsonb, $9)
        `,
        [
          txId,
          playerId,
          idempotencyKey,
          def.rewardFragments,
          balanceAfter,
          def.id,
          description,
          JSON.stringify(metadata),
          nowIso,
        ]
      );

      await tx.query(
        `
        UPDATE player_missions
        SET claimed_at = $3,
            reward_transaction_id = $4,
            updated_at = $3
        WHERE player_id = $1 AND mission_id = $2
        `,
        [playerId, def.id, nowIso, txId]
      );

      const { state: progression } = await this.syncPlayerProgressionInTx(
        tx,
        playerId,
        nowIso
      );

      const transaction: PersistedEconomyTransaction = {
        id: txId,
        playerId,
        idempotencyKey,
        kind: 'milestone_bonus',
        trustLevel: 'system',
        delta: def.rewardFragments,
        balanceAfter,
        sourceRef: def.id,
        description,
        metadata,
        createdAt: nowIso,
      };

      return {
        ok: true,
        duplicate: false,
        missionId: def.id,
        rewardFragments: def.rewardFragments,
        balanceAfter,
        lifetimeEarned,
        transaction,
        progression,
      };
    });
  }
}
