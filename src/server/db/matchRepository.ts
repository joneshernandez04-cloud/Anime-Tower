import crypto from 'node:crypto';
import type {
  ValidatedClientMatchPayload,
  ValidatedLocalMigrationPayload,
} from '../security/authSecurity.ts';
import type { ProgressionDelta } from '../../game/progressionCatalog.ts';
import type { OnlineOutcomeStatus } from '../../game/economyRules.ts';
import type {
  EconomyRepository,
  PersistedMatchRewardOutcome,
} from './economyRepository.ts';
import type { ProgressionRepository } from './progressionRepository.ts';
import {
  DatabaseConflictError,
  type DbQueryExecutor,
  type DbTransactionClient,
  type MatchMode,
  type PersistedMatchHistoryItem,
  type PersistedPlayerStats,
  type PersistedTopicStat,
  type VerificationSource,
} from './types.ts';

function toIso(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toInt(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

export interface ServerVerifiedParticipantInput {
  playerId: string | null;
  seatIndex: number;
  displayLabel: string;
  score: number;
  correctAnswers: number;
  totalAnswers: number;
  maxStreak: number;
  floorReached: number;
  placement: number;
  won: boolean;
  completedTower?: boolean;
  rankLabel?: string;
  outcomeStatus?: OnlineOutcomeStatus;
}

export interface ServerVerifiedMatchInput {
  idempotencyKey: string;
  mode: 'versus' | 'survival';
  topicId: string;
  topicName: string;
  roomCode: string;
  totalFloorsCleared: number;
  durationMs: number;
  validRounds?: number;
  isTie?: boolean;
  startedAt?: string;
  finishedAt?: string;
  metadata?: Record<string, unknown>;
  participants: ServerVerifiedParticipantInput[];
}

export interface RecordMatchResult {
  matchId: string;
  idempotencyKey: string;
  duplicate: boolean;
  verificationSource: VerificationSource;
  reward?: PersistedMatchRewardOutcome;
  progressionDelta?: ProgressionDelta;
}

export interface LocalMigrationOutcome {
  migrationId: string;
  fingerprint: string;
  duplicate: boolean;
  importedGames: number;
  importedRecentMatches: number;
  importedTopics: number;
}

interface StatsRow {
  player_id: string;
  games_played: number;
  games_completed: number;
  best_score: number;
  total_score_accumulated: string | number;
  total_questions_answered: number;
  total_questions_correct: number;
  best_streak: number;
  max_level_record: number;
  infinite_games_played: number;
  infinite_best_floor: number;
  infinite_best_score: number;
  infinite_total_floors_cleared: number;
  verified_matches_played: number;
  verified_wins: number;
  verified_best_score: number;
  verified_total_score: string | number;
  verified_correct_answers: number;
  verified_total_answers: number;
  verified_best_streak: number;
  updated_at: Date | string;
}

interface TopicStatsRow {
  topic_id: string;
  topic_name: string;
  plays: number;
  completions: number;
  best_score: number;
  total_answered: number;
  total_correct: number;
  verified_plays: number;
  verified_wins: number;
  verified_best_score: number;
}

interface MatchHistoryRow {
  match_id: string;
  idempotency_key: string;
  mode: MatchMode;
  topic_id: string;
  topic_name: string;
  room_code: string | null;
  verification_source: VerificationSource;
  status: 'completed' | 'interrupted' | 'abandoned';
  score: number;
  correct_answers: number;
  total_answers: number;
  max_streak: number;
  floor_reached: number;
  placement: number;
  won: boolean;
  completed_tower: boolean;
  rank_label: string;
  finished_at: Date | string;
}

function mapStatsRow(row: StatsRow): PersistedPlayerStats {
  const gamesPlayed = toInt(row.games_played);
  const totalScoreAccumulated = toInt(row.total_score_accumulated);
  const totalQuestionsAnswered = toInt(row.total_questions_answered);
  const totalQuestionsCorrect = toInt(row.total_questions_correct);
  const verifiedCorrect = toInt(row.verified_correct_answers);
  const verifiedTotal = toInt(row.verified_total_answers);

  return {
    playerId: row.player_id,
    gamesPlayed,
    gamesCompleted: toInt(row.games_completed),
    bestScore: toInt(row.best_score),
    totalScoreAccumulated,
    averageScore: gamesPlayed > 0 ? Math.round(totalScoreAccumulated / gamesPlayed) : 0,
    totalQuestionsAnswered,
    totalQuestionsCorrect,
    successRate:
      totalQuestionsAnswered > 0
        ? Math.min(100, Math.round((totalQuestionsCorrect / totalQuestionsAnswered) * 100))
        : 0,
    bestStreak: toInt(row.best_streak),
    maxLevelRecord: toInt(row.max_level_record),
    infiniteGamesPlayed: toInt(row.infinite_games_played),
    infiniteBestFloor: toInt(row.infinite_best_floor),
    infiniteBestScore: toInt(row.infinite_best_score),
    infiniteTotalFloorsCleared: toInt(row.infinite_total_floors_cleared),
    verifiedMatchesPlayed: toInt(row.verified_matches_played),
    verifiedWins: toInt(row.verified_wins),
    verifiedBestScore: toInt(row.verified_best_score),
    verifiedTotalScore: toInt(row.verified_total_score),
    verifiedCorrectAnswers: verifiedCorrect,
    verifiedTotalAnswers: verifiedTotal,
    verifiedAccuracyPct:
      verifiedTotal > 0
        ? Math.min(100, Math.round((verifiedCorrect / verifiedTotal) * 100))
        : 0,
    verifiedBestStreak: toInt(row.verified_best_streak),
    updatedAt: toIso(row.updated_at),
  };
}

export class MatchRepository {
  private readonly db: DbQueryExecutor;
  private readonly economyRepo?: EconomyRepository;
  private readonly progressionRepo?: ProgressionRepository;

  constructor(
    db: DbQueryExecutor,
    economyRepo?: EconomyRepository,
    progressionRepo?: ProgressionRepository
  ) {
    this.db = db;
    this.economyRepo = economyRepo;
    this.progressionRepo = progressionRepo;
  }

  private async ensurePlayerStatsRow(
    tx: DbTransactionClient,
    playerId: string
  ): Promise<void> {
    await tx.query(
      `INSERT INTO player_stats (player_id) VALUES ($1) ON CONFLICT (player_id) DO NOTHING`,
      [playerId]
    );
  }

  /**
   * Records a client-submitted single-player / local match atomically.
   * Always tagged `unverified_client` so it is never eligible for official
   * competitive rankings. Enforces strict idempotency and user ownership.
   * When an `EconomyRepository` is attached, evaluates previous records/first
   * topic clears before updating stats and credits cosmetic Fragmentos de Torre
   * (`trust_level = 'unverified_client'`) inside the same ACID transaction.
   */
  public async recordClientMatch(
    playerId: string,
    displayLabel: string,
    input: ValidatedClientMatchPayload,
    options: {
      economyRepo?: EconomyRepository;
      nowMs?: number;
    } = {}
  ): Promise<RecordMatchResult> {
    const activeEconomyRepo = options.economyRepo ?? this.economyRepo;
    const matchId = crypto.randomUUID();
    const participantId = crypto.randomUUID();
    const isInfinite = input.mode === 'infinite';
    const totalAnswers = isInfinite
      ? Math.max(1, input.correctCount + input.failedCount)
      : Math.max(7, input.correctCount + input.failedCount);
    const completedClassic = !isInfinite && input.completedTower ? 1 : 0;

    return this.db.withTransaction(async (tx) => {
      const inserted = await tx.query<{ id: string }>(
        `
        INSERT INTO matches (
          id, idempotency_key, mode, topic_id, topic_name, room_code,
          verification_source, status, total_floors_cleared, duration_ms,
          started_at, finished_at, metadata
        )
        VALUES ($1, $2, $3, $4, $5, NULL, 'unverified_client', 'completed', $6, $7, $8, $8, $9::jsonb)
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id
        `,
        [
          matchId,
          input.idempotencyKey,
          input.mode,
          input.topicId,
          input.topicName,
          input.correctCount,
          input.durationMs,
          input.playedAt,
          JSON.stringify({ rank: input.rank, source: 'client_run' }),
        ]
      );

      if (inserted.rows.length === 0) {
        // Idempotent replay: verify that this authenticated player owns the original match
        const existing = await tx.query<{
          id: string;
          verification_source: VerificationSource;
        }>(
          `
          SELECT m.id, m.verification_source
          FROM matches m
          INNER JOIN match_participants mp ON mp.match_id = m.id
          WHERE m.idempotency_key = $1 AND mp.player_id = $2
          LIMIT 1
          `,
          [input.idempotencyKey, playerId]
        );

        if (existing.rows.length === 0) {
          throw new DatabaseConflictError(
            'La clave de partida ya existe para otra sesión.',
            'IDEMPOTENCY_KEY_CONFLICT'
          );
        }

        const existingMatchId = existing.rows[0].id;
        const reward = activeEconomyRepo
          ? await activeEconomyRepo.getExistingMatchRewardInTx(
              tx,
              playerId,
              existingMatchId
            )
          : undefined;

        return {
          matchId: existingMatchId,
          idempotencyKey: input.idempotencyKey,
          duplicate: true,
          verificationSource: existing.rows[0].verification_source,
          ...(reward ? { reward } : {}),
        };
      }

      await tx.query(
        `
        INSERT INTO match_participants (
          id, match_id, player_id, seat_index, display_label,
          score, correct_answers, total_answers, max_streak, floor_reached,
          placement, won, completed_tower, rank_label
        )
        VALUES ($1, $2, $3, 0, $4, $5, $6, $7, $8, $9, 1, $10, $11, $12)
        `,
        [
          participantId,
          matchId,
          playerId,
          displayLabel,
          input.score,
          input.correctCount,
          totalAnswers,
          input.bestStreak,
          input.maxLevelReached,
          input.completedTower,
          input.completedTower,
          input.rank,
        ]
      );

      await this.ensurePlayerStatsRow(tx, playerId);

      await tx.query(
        `
        UPDATE player_stats
        SET
          games_played = games_played + 1,
          games_completed = games_completed + $2,
          best_score = GREATEST(best_score, $3),
          total_score_accumulated = total_score_accumulated + $3,
          total_questions_answered = total_questions_answered + $4,
          total_questions_correct = total_questions_correct + $5,
          best_streak = GREATEST(best_streak, $6),
          max_level_record = CASE WHEN $7 THEN max_level_record ELSE GREATEST(max_level_record, $8) END,
          infinite_games_played = infinite_games_played + CASE WHEN $7 THEN 1 ELSE 0 END,
          infinite_best_floor = CASE WHEN $7 THEN GREATEST(infinite_best_floor, $8) ELSE infinite_best_floor END,
          infinite_best_score = CASE WHEN $7 THEN GREATEST(infinite_best_score, $3) ELSE infinite_best_score END,
          infinite_total_floors_cleared = infinite_total_floors_cleared + CASE WHEN $7 THEN $5 ELSE 0 END,
          updated_at = NOW()
        WHERE player_id = $1
        `,
        [
          playerId,
          completedClassic,
          input.score,
          totalAnswers,
          input.correctCount,
          input.bestStreak,
          isInfinite,
          input.maxLevelReached,
        ]
      );

      await tx.query(
        `
        INSERT INTO player_topic_stats (
          player_id, topic_id, topic_name, plays, completions,
          best_score, total_answered, total_correct, updated_at
        )
        VALUES ($1, $2, $3, 1, $4, $5, $6, $7, NOW())
        ON CONFLICT (player_id, topic_id) DO UPDATE SET
          topic_name = EXCLUDED.topic_name,
          plays = player_topic_stats.plays + 1,
          completions = player_topic_stats.completions + EXCLUDED.completions,
          best_score = GREATEST(player_topic_stats.best_score, EXCLUDED.best_score),
          total_answered = player_topic_stats.total_answered + EXCLUDED.total_answered,
          total_correct = player_topic_stats.total_correct + EXCLUDED.total_correct,
          updated_at = NOW()
        `,
        [
          playerId,
          input.topicId,
          input.topicName,
          completedClassic,
          input.score,
          totalAnswers,
          input.correctCount,
        ]
      );

      const reward = activeEconomyRepo
        ? await activeEconomyRepo.grantClientMatchRewardInTx(tx, {
            playerId,
            matchId,
            matchInput: {
              matchKey: input.idempotencyKey,
              mode: input.mode,
              topicId: input.topicId,
              score: input.score,
              correctCount: input.correctCount,
              failedCount: input.failedCount,
              maxLevelReached: input.maxLevelReached,
              bestStreak: input.bestStreak,
              completedTower: input.completedTower,
              playedAt: input.playedAt,
            },
            nowMs: options.nowMs,
          })
        : undefined;

      const safeNowMs =
        options.nowMs !== undefined && Number.isFinite(options.nowMs)
          ? options.nowMs
          : Date.now();
      const progressionSync = this.progressionRepo
        ? await this.progressionRepo.syncPlayerProgressionInTx(
            tx,
            playerId,
            new Date(safeNowMs).toISOString()
          )
        : undefined;

      return {
        matchId,
        idempotencyKey: input.idempotencyKey,
        duplicate: false,
        verificationSource: 'unverified_client',
        ...(reward ? { reward } : {}),
        ...(progressionSync ? { progressionDelta: progressionSync.delta } : {}),
      };
    });
  }

  /**
   * Records a server-authoritative online multiplayer match (Versus / Survival)
   * directly from RoomManager with `verification_source = 'server_verified'`.
   * Authenticated seated participants automatically earn verified competitive stats.
   */
  public async recordServerVerifiedMatch(
    input: ServerVerifiedMatchInput
  ): Promise<RecordMatchResult> {
    return this.db.withTransaction((tx) =>
      this.recordServerVerifiedMatchInTx(tx, input)
    );
  }

  public async recordServerVerifiedMatchInTx(
    tx: DbTransactionClient,
    input: ServerVerifiedMatchInput
  ): Promise<RecordMatchResult> {
    const matchId = crypto.randomUUID();
    const finishedAt = input.finishedAt ?? new Date().toISOString();
    const startedAt = input.startedAt ?? finishedAt;

    const inserted = await tx.query<{ id: string }>(
        `
        INSERT INTO matches (
          id, idempotency_key, mode, topic_id, topic_name, room_code,
          verification_source, status, total_floors_cleared, duration_ms,
          started_at, finished_at, metadata
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'server_verified', 'completed', $7, $8, $9, $10, $11::jsonb)
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id
        `,
        [
          matchId,
          input.idempotencyKey,
          input.mode,
          input.topicId,
          input.topicName,
          input.roomCode,
          Math.max(0, Math.floor(input.totalFloorsCleared)),
          Math.max(0, Math.floor(input.durationMs)),
          startedAt,
          finishedAt,
          JSON.stringify(input.metadata ?? {}),
        ]
      );

      if (inserted.rows.length === 0) {
        const existing = await tx.query<{ id: string }>(
          `SELECT id FROM matches WHERE idempotency_key = $1 LIMIT 1`,
          [input.idempotencyKey]
        );
        return {
          matchId: existing.rows[0]?.id ?? matchId,
          idempotencyKey: input.idempotencyKey,
          duplicate: true,
          verificationSource: 'server_verified',
        };
      }

      for (const participant of input.participants) {
        const participantId = crypto.randomUUID();
        const safeScore = Math.max(0, Math.floor(participant.score));
        const safeCorrect = Math.max(0, Math.floor(participant.correctAnswers));
        const safeTotal = Math.max(safeCorrect, Math.floor(participant.totalAnswers));
        const safeStreak = Math.max(0, Math.floor(participant.maxStreak));
        const safeFloor = Math.max(0, Math.floor(participant.floorReached));
        const winInt = participant.won ? 1 : 0;
        const outcomeStatus: OnlineOutcomeStatus =
          participant.outcomeStatus ?? 'completed';

        await tx.query(
          `
          INSERT INTO match_participants (
            id, match_id, player_id, seat_index, display_label,
            score, correct_answers, total_answers, max_streak, floor_reached,
            placement, won, completed_tower, rank_label, outcome_status
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
          `,
          [
            participantId,
            matchId,
            participant.playerId,
            participant.seatIndex,
            participant.displayLabel,
            safeScore,
            safeCorrect,
            safeTotal,
            safeStreak,
            safeFloor,
            participant.placement,
            participant.won,
            Boolean(participant.completedTower),
            participant.rankLabel ?? (participant.won ? 'Campeón Online' : 'Participante'),
            outcomeStatus,
          ]
        );

        if (participant.playerId) {
          await this.ensurePlayerStatsRow(tx, participant.playerId);

          await tx.query(
            `
            UPDATE player_stats
            SET
              games_played = games_played + 1,
              best_score = GREATEST(best_score, $2),
              total_score_accumulated = total_score_accumulated + $2,
              total_questions_answered = total_questions_answered + $3,
              total_questions_correct = total_questions_correct + $4,
              best_streak = GREATEST(best_streak, $5),
              verified_matches_played = verified_matches_played + 1,
              verified_wins = verified_wins + $6,
              verified_best_score = GREATEST(verified_best_score, $2),
              verified_total_score = verified_total_score + $2,
              verified_correct_answers = verified_correct_answers + $4,
              verified_total_answers = verified_total_answers + $3,
              verified_best_streak = GREATEST(verified_best_streak, $5),
              updated_at = NOW()
            WHERE player_id = $1
            `,
            [
              participant.playerId,
              safeScore,
              safeTotal,
              safeCorrect,
              safeStreak,
              winInt,
            ]
          );

          await tx.query(
            `
            INSERT INTO player_topic_stats (
              player_id, topic_id, topic_name, plays, completions, best_score,
              total_answered, total_correct, verified_plays, verified_wins, verified_best_score, updated_at
            )
            VALUES ($1, $2, $3, 1, 0, $4, $5, $6, 1, $7, $4, NOW())
            ON CONFLICT (player_id, topic_id) DO UPDATE SET
              topic_name = EXCLUDED.topic_name,
              plays = player_topic_stats.plays + 1,
              best_score = GREATEST(player_topic_stats.best_score, EXCLUDED.best_score),
              total_answered = player_topic_stats.total_answered + EXCLUDED.total_answered,
              total_correct = player_topic_stats.total_correct + EXCLUDED.total_correct,
              verified_plays = player_topic_stats.verified_plays + 1,
              verified_wins = player_topic_stats.verified_wins + EXCLUDED.verified_wins,
              verified_best_score = GREATEST(player_topic_stats.verified_best_score, EXCLUDED.verified_best_score),
              updated_at = NOW()
            `,
            [
              participant.playerId,
              input.topicId,
              input.topicName,
              safeScore,
              safeTotal,
              safeCorrect,
              winInt,
            ]
          );

          if (this.progressionRepo) {
            await this.progressionRepo.syncPlayerProgressionInTx(
              tx,
              participant.playerId,
              finishedAt
            );
          }
        }
      }

      return {
        matchId,
        idempotencyKey: input.idempotencyKey,
        duplicate: false,
        verificationSource: 'server_verified',
      };
  }

  /**
   * Safe, idempotent migration of localStorage progress into a player account.
   * Always tagged `local_import` — NEVER touches `verified_*` competitive columns.
   */
  public async migrateLocalProgress(
    playerId: string,
    displayLabel: string,
    payload: ValidatedLocalMigrationPayload
  ): Promise<LocalMigrationOutcome> {
    const canonicalSummary = JSON.stringify({
      v: payload.sourceVersion,
      seed: payload.fingerprintSeed,
      gp: payload.stats.gamesPlayed,
      gc: payload.stats.gamesCompleted,
      bs: payload.stats.bestScore,
      ts: payload.stats.totalScoreAccumulated,
      qa: payload.stats.totalQuestionsAnswered,
      qc: payload.stats.totalQuestionsCorrect,
      ig: payload.stats.infiniteGamesPlayed,
      if: payload.stats.infiniteBestFloor,
    });
    const fingerprint = crypto
      .createHash('sha256')
      .update(`${playerId}:${canonicalSummary}`, 'utf8')
      .digest('hex');

    const migrationId = crypto.randomUUID();
    const s = payload.stats;

    return this.db.withTransaction(async (tx) => {
      const inserted = await tx.query<{ id: string }>(
        `
        INSERT INTO local_migrations (
          id, player_id, fingerprint, source_version, imported_games, payload_summary
        )
        VALUES ($1, $2, $3, $4, $5, $6::jsonb)
        ON CONFLICT (fingerprint) DO NOTHING
        RETURNING id
        `,
        [
          migrationId,
          playerId,
          fingerprint,
          payload.sourceVersion,
          s.gamesPlayed,
          JSON.stringify({
            gamesPlayed: s.gamesPlayed,
            bestScore: s.bestScore,
            topicsCount: s.topicStats.length,
            recentMatchesCount: s.recentMatches.length,
          }),
        ]
      );

      if (inserted.rows.length === 0) {
        const existing = await tx.query<{ id: string; imported_games: number }>(
          `SELECT id, imported_games FROM local_migrations WHERE fingerprint = $1 LIMIT 1`,
          [fingerprint]
        );
        return {
          migrationId: existing.rows[0]?.id ?? migrationId,
          fingerprint,
          duplicate: true,
          importedGames: toInt(existing.rows[0]?.imported_games),
          importedRecentMatches: 0,
          importedTopics: 0,
        };
      }

      await this.ensurePlayerStatsRow(tx, playerId);

      // Merge local totals into general stats while preserving verified_* columns at 0 delta
      await tx.query(
        `
        UPDATE player_stats
        SET
          games_played = games_played + $2,
          games_completed = games_completed + $3,
          best_score = GREATEST(best_score, $4),
          total_score_accumulated = total_score_accumulated + $5,
          total_questions_answered = total_questions_answered + $6,
          total_questions_correct = total_questions_correct + $7,
          best_streak = GREATEST(best_streak, $8),
          max_level_record = GREATEST(max_level_record, $9),
          infinite_games_played = infinite_games_played + $10,
          infinite_best_floor = GREATEST(infinite_best_floor, $11),
          infinite_best_score = GREATEST(infinite_best_score, $12),
          infinite_total_floors_cleared = infinite_total_floors_cleared + $13,
          updated_at = NOW()
        WHERE player_id = $1
        `,
        [
          playerId,
          s.gamesPlayed,
          s.gamesCompleted,
          s.bestScore,
          s.totalScoreAccumulated,
          s.totalQuestionsAnswered,
          s.totalQuestionsCorrect,
          s.bestStreak,
          s.maxLevelRecord,
          s.infiniteGamesPlayed,
          s.infiniteBestFloor,
          s.infiniteBestScore,
          s.infiniteTotalFloorsCleared,
        ]
      );

      for (const topic of s.topicStats) {
        await tx.query(
          `
          INSERT INTO player_topic_stats (
            player_id, topic_id, topic_name, plays, completions, best_score, updated_at
          )
          VALUES ($1, $2, $3, $4, $5, $6, NOW())
          ON CONFLICT (player_id, topic_id) DO UPDATE SET
            topic_name = EXCLUDED.topic_name,
            plays = player_topic_stats.plays + EXCLUDED.plays,
            completions = player_topic_stats.completions + EXCLUDED.completions,
            best_score = GREATEST(player_topic_stats.best_score, EXCLUDED.best_score),
            updated_at = NOW()
          `,
          [
            playerId,
            topic.topicId,
            topic.topicName,
            topic.plays,
            topic.completions,
            topic.bestScore,
          ]
        );
      }

      let importedRecentMatches = 0;
      for (let i = 0; i < s.recentMatches.length; i += 1) {
        const rm = s.recentMatches[i];
        const matchId = crypto.randomUUID();
        const participantId = crypto.randomUUID();
        const key = `local_import:${fingerprint.slice(0, 24)}:${i}`;
        const totalAns =
          rm.gameMode === 'infinite'
            ? Math.max(1, rm.correctCount + (rm.completedTower ? 0 : 1))
            : 7;

        const mRes = await tx.query<{ id: string }>(
          `
          INSERT INTO matches (
            id, idempotency_key, mode, topic_id, topic_name, room_code,
            verification_source, status, total_floors_cleared, duration_ms,
            started_at, finished_at, metadata
          )
          VALUES ($1, $2, $3, $4, $5, NULL, 'local_import', 'completed', $6, 0, $7, $7, $8::jsonb)
          ON CONFLICT (idempotency_key) DO NOTHING
          RETURNING id
          `,
          [
            matchId,
            key,
            rm.gameMode,
            rm.topicId,
            rm.topicName,
            rm.correctCount,
            rm.playedAt,
            JSON.stringify({ migrationId, rank: rm.rank }),
          ]
        );

        if (mRes.rows.length > 0) {
          importedRecentMatches += 1;
          await tx.query(
            `
            INSERT INTO match_participants (
              id, match_id, player_id, seat_index, display_label,
              score, correct_answers, total_answers, max_streak, floor_reached,
              placement, won, completed_tower, rank_label
            )
            VALUES ($1, $2, $3, 0, $4, $5, $6, $7, $8, $9, 1, $10, $11, $12)
            `,
            [
              participantId,
              matchId,
              playerId,
              displayLabel,
              rm.score,
              rm.correctCount,
              totalAns,
              rm.correctCount,
              rm.maxLevelReached,
              rm.completedTower,
              rm.completedTower,
              rm.rank,
            ]
          );
        }
      }

      return {
        migrationId,
        fingerprint,
        duplicate: false,
        importedGames: s.gamesPlayed,
        importedRecentMatches,
        importedTopics: s.topicStats.length,
      };
    });
  }

  public async getPlayerStatsAndTopics(playerId: string): Promise<{
    stats: PersistedPlayerStats;
    topicStats: PersistedTopicStat[];
    migrationsCount: number;
  }> {
    const statsRes = await this.db.query<StatsRow>(
      `SELECT * FROM player_stats WHERE player_id = $1 LIMIT 1`,
      [playerId]
    );

    const topicsRes = await this.db.query<TopicStatsRow>(
      `
      SELECT topic_id, topic_name, plays, completions, best_score,
             total_answered, total_correct, verified_plays, verified_wins, verified_best_score
      FROM player_topic_stats
      WHERE player_id = $1
      ORDER BY plays DESC, best_score DESC
      LIMIT 50
      `,
      [playerId]
    );

    const migRes = await this.db.query<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM local_migrations WHERE player_id = $1`,
      [playerId]
    );

    const stats: PersistedPlayerStats =
      statsRes.rows.length > 0
        ? mapStatsRow(statsRes.rows[0])
        : {
            playerId,
            gamesPlayed: 0,
            gamesCompleted: 0,
            bestScore: 0,
            totalScoreAccumulated: 0,
            averageScore: 0,
            totalQuestionsAnswered: 0,
            totalQuestionsCorrect: 0,
            successRate: 0,
            bestStreak: 0,
            maxLevelRecord: 0,
            infiniteGamesPlayed: 0,
            infiniteBestFloor: 0,
            infiniteBestScore: 0,
            infiniteTotalFloorsCleared: 0,
            verifiedMatchesPlayed: 0,
            verifiedWins: 0,
            verifiedBestScore: 0,
            verifiedTotalScore: 0,
            verifiedCorrectAnswers: 0,
            verifiedTotalAnswers: 0,
            verifiedAccuracyPct: 0,
            verifiedBestStreak: 0,
            updatedAt: new Date().toISOString(),
          };

    const topicStats: PersistedTopicStat[] = topicsRes.rows.map((r) => ({
      topicId: r.topic_id,
      topicName: r.topic_name,
      plays: toInt(r.plays),
      completions: toInt(r.completions),
      bestScore: toInt(r.best_score),
      totalAnswered: toInt(r.total_answered),
      totalCorrect: toInt(r.total_correct),
      verifiedPlays: toInt(r.verified_plays),
      verifiedWins: toInt(r.verified_wins),
      verifiedBestScore: toInt(r.verified_best_score),
    }));

    return {
      stats,
      topicStats,
      migrationsCount: toInt(migRes.rows[0]?.cnt),
    };
  }

  public async getPlayerMatchHistory(
    playerId: string,
    options: {
      limit?: number;
      offset?: number;
      mode?: MatchMode;
      verificationSource?: VerificationSource;
    } = {}
  ): Promise<{ items: PersistedMatchHistoryItem[]; total: number }> {
    const limit = Math.max(1, Math.min(50, Math.floor(options.limit ?? 20)));
    const offset = Math.max(0, Math.floor(options.offset ?? 0));

    const whereClauses = ['mp.player_id = $1'];
    const params: unknown[] = [playerId];

    if (options.mode) {
      params.push(options.mode);
      whereClauses.push(`m.mode = $${params.length}`);
    }
    if (options.verificationSource) {
      params.push(options.verificationSource);
      whereClauses.push(`m.verification_source = $${params.length}`);
    }

    const whereSql = whereClauses.join(' AND ');

    const countRes = await this.db.query<{ cnt: string | number }>(
      `
      SELECT COUNT(*) AS cnt
      FROM match_participants mp
      INNER JOIN matches m ON m.id = mp.match_id
      WHERE ${whereSql}
      `,
      params
    );

    const queryParams = [...params, limit, offset];
    const rowsRes = await this.db.query<MatchHistoryRow>(
      `
      SELECT
        m.id AS match_id,
        m.idempotency_key,
        m.mode,
        m.topic_id,
        m.topic_name,
        m.room_code,
        m.verification_source,
        m.status,
        mp.score,
        mp.correct_answers,
        mp.total_answers,
        mp.max_streak,
        mp.floor_reached,
        mp.placement,
        mp.won,
        mp.completed_tower,
        mp.rank_label,
        m.finished_at
      FROM match_participants mp
      INNER JOIN matches m ON m.id = mp.match_id
      WHERE ${whereSql}
      ORDER BY m.finished_at DESC, m.created_at DESC
      LIMIT $${queryParams.length - 1}
      OFFSET $${queryParams.length}
      `,
      queryParams
    );

    const items: PersistedMatchHistoryItem[] = rowsRes.rows.map((r) => ({
      matchId: r.match_id,
      idempotencyKey: r.idempotency_key,
      mode: r.mode,
      topicId: r.topic_id,
      topicName: r.topic_name,
      roomCode: r.room_code,
      verificationSource: r.verification_source,
      status: r.status,
      score: toInt(r.score),
      correctAnswers: toInt(r.correct_answers),
      totalAnswers: toInt(r.total_answers),
      maxStreak: toInt(r.max_streak),
      floorReached: toInt(r.floor_reached),
      placement: toInt(r.placement),
      won: Boolean(r.won),
      completedTower: Boolean(r.completed_tower),
      rankLabel: r.rank_label ?? '',
      finishedAt: toIso(r.finished_at),
    }));

    return {
      items,
      total: toInt(countRes.rows[0]?.cnt),
    };
  }
}
