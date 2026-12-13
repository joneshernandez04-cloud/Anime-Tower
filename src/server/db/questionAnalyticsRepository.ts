import crypto from 'node:crypto';
import type { DbQueryExecutor, DbTransactionClient } from './types.ts';

export type QuestionOrigin = 'local' | 'gemini_live' | 'ai_bank';
export type AnalyticsTrustLevel = 'server_verified' | 'low_confidence';
export type QuestionOutcomeType = 'correct' | 'wrong' | 'no_response';

export interface QuestionAnalyticsEventInput {
  eventId: string;
  topicId: string;
  questionKey: string;
  promptHash: string;
  floor: number;
  questionOrigin: QuestionOrigin;
  trustLevel: AnalyticsTrustLevel;
  outcome: QuestionOutcomeType;
  canonicalId: string | null;
  responseTimeMs: number | null;
}

/** Final resolution of one player's exposure to one question inside one match. */
export type PlayerQuestionResolution = 'solved' | 'failed' | 'no_response';

export interface PlayerQuestionResolutionInput {
  eventId: string;
  topicId: string;
  questionKey: string;
  promptHash: string;
  floor: number;
  questionOrigin: QuestionOrigin;
  trustLevel: AnalyticsTrustLevel;
  resolution: PlayerQuestionResolution;
  attempts: number;
  solveTimeMs: number | null;
  canonicalId: string | null;
}

export type AnalyticsPersistable =
  | ({ kind?: 'attempt' } & QuestionAnalyticsEventInput)
  | ({ kind: 'player_question' } & PlayerQuestionResolutionInput);

export interface QuestionAnswerFrequency {
  canonicalId: string;
  usageCount: number;
  share: number;
  lastSeenAt: string;
}

export interface QuestionPerformanceSummary {
  topicId: string;
  questionKey: string;
  promptHash: string;
  floor: number;
  questionOrigin: QuestionOrigin;
  trustLevel: AnalyticsTrustLevel;
  attemptsCount: number;
  correctCount: number;
  wrongCount: number;
  noResponseCount: number;
  correctRate: number;
  wrongRate: number;
  noResponseRate: number;
  avgResponseTimeMs: number | null;
  exposuresCount: number;
  solvedPlayersCount: number;
  failedPlayersCount: number;
  noResponsePlayersCount: number;
  /** solved players / exposures (per-player resolution rate). null when no exposures. */
  playerSolveRate: number | null;
  playerFailRate: number | null;
  playerNoResponseRate: number | null;
  /** average attempts used by players that eventually solved. null when nobody solved. */
  avgAttemptsPerSolve: number | null;
  avgSolveTimeMs: number | null;
  observedDifficulty: 'facil' | 'medio' | 'dificil' | 'extremo';
  topAnswerShare: number;
  topAnswers: QuestionAnswerFrequency[];
  firstSeenAt: string;
  lastSeenAt: string;
}

function toIso(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function classifyObservedDifficulty(
  correctRate: number,
  noResponseRate: number
): 'facil' | 'medio' | 'dificil' | 'extremo' {
  if (correctRate >= 0.78 && noResponseRate < 0.15) return 'facil';
  if (correctRate >= 0.5) return 'medio';
  if (correctRate >= 0.25) return 'dificil';
  return 'extremo';
}

export class QuestionAnalyticsRepository {
  private readonly db: DbQueryExecutor;
  private persistBatchCounter = 0;

  constructor(db: DbQueryExecutor) {
    this.db = db;
  }

  public async persistBatch(
    events: readonly AnalyticsPersistable[]
  ): Promise<number> {
    if (events.length === 0 || !this.db.isConfigured()) {
      return 0;
    }

    const sorted = [...events].sort((a, b) => {
      if (a.topicId !== b.topicId) return a.topicId.localeCompare(b.topicId);
      if (a.questionKey !== b.questionKey) {
        return a.questionKey.localeCompare(b.questionKey);
      }
      if (a.floor !== b.floor) return a.floor - b.floor;
      return a.eventId.localeCompare(b.eventId);
    });

    let persistedCount = 0;

    await this.db.withTransaction(async (tx) => {
      for (const ev of sorted) {
        await tx.query('SAVEPOINT sp_qa_item');
        try {
          const dedup = await tx.query<{ event_id: string }>(
            `
            INSERT INTO question_analytics_dedup (event_id)
            VALUES ($1)
            ON CONFLICT (event_id) DO NOTHING
            RETURNING event_id
            `,
            [ev.eventId.slice(0, 180)]
          );

          if (dedup.rows.length === 0) {
            await tx.query('RELEASE SAVEPOINT sp_qa_item');
            continue;
          }

          if (ev.kind === 'player_question') {
            await this.applyPlayerQuestionInTx(tx, ev);
            await tx.query('RELEASE SAVEPOINT sp_qa_item');
            persistedCount += 1;
            continue;
          }

          const safeFloor = Math.max(1, Math.min(200, Math.floor(ev.floor)));
          const isCorrect = ev.outcome === 'correct' ? 1 : 0;
          const isWrong = ev.outcome === 'wrong' ? 1 : 0;
          const isNoResp = ev.outcome === 'no_response' ? 1 : 0;
          const hasValidTime =
            ev.responseTimeMs !== null &&
            Number.isFinite(ev.responseTimeMs) &&
            ev.responseTimeMs >= 0 &&
            ev.outcome !== 'no_response';
          const timeDelta = hasValidTime
            ? Math.min(60_000, Math.round(ev.responseTimeMs!))
            : 0;
          const timeCountDelta = hasValidTime ? 1 : 0;

          await tx.query(
            `
            INSERT INTO question_performance_stats (
              id, topic_id, question_key, prompt_hash, floor,
              question_origin, trust_level,
              attempts_count, correct_count, wrong_count, no_response_count,
              total_response_time_ms, timed_observations_count,
              first_seen_at, last_seen_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, $10, $11, $12, NOW(), NOW())
            ON CONFLICT (topic_id, question_key, floor, question_origin, trust_level) DO UPDATE SET
              attempts_count = question_performance_stats.attempts_count + 1,
              correct_count = question_performance_stats.correct_count + EXCLUDED.correct_count,
              wrong_count = question_performance_stats.wrong_count + EXCLUDED.wrong_count,
              no_response_count = question_performance_stats.no_response_count + EXCLUDED.no_response_count,
              total_response_time_ms = question_performance_stats.total_response_time_ms + EXCLUDED.total_response_time_ms,
              timed_observations_count = question_performance_stats.timed_observations_count + EXCLUDED.timed_observations_count,
              last_seen_at = NOW()
            `,
            [
              crypto.randomUUID(),
              ev.topicId.slice(0, 80),
              ev.questionKey.slice(0, 64),
              ev.promptHash.slice(0, 64),
              safeFloor,
              ev.questionOrigin,
              ev.trustLevel,
              isCorrect,
              isWrong,
              isNoResp,
              timeDelta,
              timeCountDelta,
            ]
          );

          await tx.query('RELEASE SAVEPOINT sp_qa_item');
          persistedCount += 1;
        } catch (err) {
          await tx.query('ROLLBACK TO SAVEPOINT sp_qa_item');
          await tx.query('RELEASE SAVEPOINT sp_qa_item');
          const pgCode = (err as { code?: string })?.code;
          if (pgCode === '23503' || pgCode === '23514' || pgCode === '22P02') {
            continue;
          }
          throw err;
        }
      }
    });

    this.persistBatchCounter += 1;
    if (this.persistBatchCounter % 50 === 0) {
      void this.db
        .query(
          `DELETE FROM question_analytics_dedup WHERE created_at < NOW() - INTERVAL '7 days'`
        )
        .catch(() => undefined);
    }

    return persistedCount;
  }

  private async applyPlayerQuestionInTx(
    tx: DbTransactionClient,
    ev: PlayerQuestionResolutionInput
  ): Promise<void> {
    const safeFloor = Math.max(1, Math.min(200, Math.floor(ev.floor)));
    const solved = ev.resolution === 'solved' ? 1 : 0;
    const failed = ev.resolution === 'failed' ? 1 : 0;
    const noResp = ev.resolution === 'no_response' ? 1 : 0;
    const safeAttempts = Math.max(0, Math.min(50, Math.floor(ev.attempts)));
    const attemptsToSolve = solved ? Math.max(1, safeAttempts) : 0;
    const hasSolveTime =
      solved === 1 &&
      ev.solveTimeMs !== null &&
      Number.isFinite(ev.solveTimeMs) &&
      ev.solveTimeMs >= 0;
    const solveTime = hasSolveTime ? Math.min(60_000, Math.round(ev.solveTimeMs!)) : 0;

    await tx.query(
      `
      INSERT INTO question_performance_stats (
        id, topic_id, question_key, prompt_hash, floor,
        question_origin, trust_level,
        exposures_count, solved_players_count, failed_players_count, no_response_players_count,
        attempts_to_solve_total, total_solve_time_ms, solve_time_observations,
        first_seen_at, last_seen_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, $10, $11, $12, $13, NOW(), NOW())
      ON CONFLICT (topic_id, question_key, floor, question_origin, trust_level) DO UPDATE SET
        exposures_count = question_performance_stats.exposures_count + 1,
        solved_players_count = question_performance_stats.solved_players_count + EXCLUDED.solved_players_count,
        failed_players_count = question_performance_stats.failed_players_count + EXCLUDED.failed_players_count,
        no_response_players_count = question_performance_stats.no_response_players_count + EXCLUDED.no_response_players_count,
        attempts_to_solve_total = question_performance_stats.attempts_to_solve_total + EXCLUDED.attempts_to_solve_total,
        total_solve_time_ms = question_performance_stats.total_solve_time_ms + EXCLUDED.total_solve_time_ms,
        solve_time_observations = question_performance_stats.solve_time_observations + EXCLUDED.solve_time_observations,
        last_seen_at = NOW()
      `,
      [
        crypto.randomUUID(),
        ev.topicId.slice(0, 80),
        ev.questionKey.slice(0, 64),
        ev.promptHash.slice(0, 64),
        safeFloor,
        ev.questionOrigin,
        ev.trustLevel,
        solved,
        failed,
        noResp,
        attemptsToSolve,
        solveTime,
        hasSolveTime ? 1 : 0,
      ]
    );

    if (solved === 1 && ev.canonicalId) {
      await tx.query(
        `
        INSERT INTO question_answer_patterns (
          id, topic_id, question_key, canonical_id, trust_level, usage_count, last_seen_at
        )
        VALUES ($1, $2, $3, $4, $5, 1, NOW())
        ON CONFLICT (topic_id, question_key, canonical_id, trust_level) DO UPDATE SET
          usage_count = question_answer_patterns.usage_count + 1,
          last_seen_at = NOW()
        `,
        [
          crypto.randomUUID(),
          ev.topicId.slice(0, 80),
          ev.questionKey.slice(0, 64),
          ev.canonicalId.slice(0, 120),
          ev.trustLevel,
        ]
      );
    }
  }

  public async getQuestionDifficultySummaries(
    options: {
      topicId?: string;
      trustLevel?: AnalyticsTrustLevel;
      minFloor?: number;
      maxFloor?: number;
      minAttempts?: number;
      limit?: number;
    } = {}
  ): Promise<QuestionPerformanceSummary[]> {
    if (!this.db.isConfigured()) return [];

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (options.topicId) {
      params.push(options.topicId);
      conditions.push(`topic_id = $${params.length}`);
    }
    if (options.trustLevel) {
      params.push(options.trustLevel);
      conditions.push(`trust_level = $${params.length}`);
    }
    if (options.minFloor !== undefined) {
      params.push(options.minFloor);
      conditions.push(`floor >= $${params.length}`);
    }
    if (options.maxFloor !== undefined) {
      params.push(options.maxFloor);
      conditions.push(`floor <= $${params.length}`);
    }
    if (options.minAttempts !== undefined && options.minAttempts > 0) {
      params.push(options.minAttempts);
      conditions.push(`GREATEST(exposures_count, attempts_count) >= $${params.length}`);
    }

    const safeLimit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 200)));
    params.push(safeLimit);

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const perfRes = await this.db.query<{
      topic_id: string;
      question_key: string;
      prompt_hash: string;
      floor: number;
      question_origin: QuestionOrigin;
      trust_level: AnalyticsTrustLevel;
      attempts_count: number;
      correct_count: number;
      wrong_count: number;
      no_response_count: number;
      total_response_time_ms: string | number;
      timed_observations_count: number;
      exposures_count: number;
      solved_players_count: number;
      failed_players_count: number;
      no_response_players_count: number;
      attempts_to_solve_total: number;
      total_solve_time_ms: string | number;
      solve_time_observations: number;
      first_seen_at: Date | string;
      last_seen_at: Date | string;
    }>(
      `
      SELECT *
      FROM question_performance_stats
      ${whereClause}
      ORDER BY GREATEST(exposures_count, attempts_count) DESC, floor ASC
      LIMIT $${params.length}
      `,
      params
    );

    if (perfRes.rows.length === 0) return [];

    const keys = Array.from(new Set(perfRes.rows.map((r) => r.question_key)));
    const patternRes = await this.db.query<{
      topic_id: string;
      question_key: string;
      canonical_id: string;
      trust_level: AnalyticsTrustLevel;
      usage_count: number;
      last_seen_at: Date | string;
    }>(
      `
      SELECT topic_id, question_key, canonical_id, trust_level, usage_count, last_seen_at
      FROM question_answer_patterns
      WHERE question_key = ANY($1::text[])
      ORDER BY usage_count DESC
      `,
      [keys]
    );

    const patternsByKey = new Map<
      string,
      Array<{
        canonicalId: string;
        usageCount: number;
        lastSeenAt: string;
      }>
    >();

    for (const pr of patternRes.rows) {
      const mapKey = `${pr.topic_id}|${pr.question_key}|${pr.trust_level}`;
      let list = patternsByKey.get(mapKey);
      if (!list) {
        list = [];
        patternsByKey.set(mapKey, list);
      }
      list.push({
        canonicalId: pr.canonical_id,
        usageCount: Number(pr.usage_count),
        lastSeenAt: toIso(pr.last_seen_at),
      });
    }

    return perfRes.rows.map((row) => {
      const attempts = Math.max(1, Number(row.attempts_count));
      const correct = Number(row.correct_count);
      const wrong = Number(row.wrong_count);
      const noResp = Number(row.no_response_count);
      const totalTime = Number(row.total_response_time_ms);
      const timedCount = Number(row.timed_observations_count);

      const correctRate = Number((correct / attempts).toFixed(4));
      const wrongRate = Number((wrong / attempts).toFixed(4));
      const noResponseRate = Number((noResp / attempts).toFixed(4));
      const avgResponseTimeMs =
        timedCount > 0 ? Math.round(totalTime / timedCount) : null;

      const exposures = Number(row.exposures_count);
      const solvedPlayers = Number(row.solved_players_count);
      const failedPlayers = Number(row.failed_players_count);
      const noRespPlayers = Number(row.no_response_players_count);
      const solveObs = Number(row.solve_time_observations);
      const playerSolveRate =
        exposures > 0 ? Number((solvedPlayers / exposures).toFixed(4)) : null;
      const playerFailRate =
        exposures > 0 ? Number((failedPlayers / exposures).toFixed(4)) : null;
      const playerNoResponseRate =
        exposures > 0 ? Number((noRespPlayers / exposures).toFixed(4)) : null;
      const avgAttemptsPerSolve =
        solvedPlayers > 0
          ? Number((Number(row.attempts_to_solve_total) / solvedPlayers).toFixed(2))
          : null;
      const avgSolveTimeMs =
        solveObs > 0 ? Math.round(Number(row.total_solve_time_ms) / solveObs) : null;

      const rawPatterns =
        patternsByKey.get(
          `${row.topic_id}|${row.question_key}|${row.trust_level}`
        ) ?? [];
      const totalPatternUses = rawPatterns.reduce(
        (sum, p) => sum + p.usageCount,
        0
      );
      const topAnswers: QuestionAnswerFrequency[] = rawPatterns
        .slice(0, 8)
        .map((p) => ({
          canonicalId: p.canonicalId,
          usageCount: p.usageCount,
          share:
            totalPatternUses > 0
              ? Number((p.usageCount / totalPatternUses).toFixed(4))
              : 0,
          lastSeenAt: p.lastSeenAt,
        }));

      return {
        topicId: row.topic_id,
        questionKey: row.question_key,
        promptHash: row.prompt_hash,
        floor: Number(row.floor),
        questionOrigin: row.question_origin,
        trustLevel: row.trust_level,
        attemptsCount: Number(row.attempts_count),
        correctCount: correct,
        wrongCount: wrong,
        noResponseCount: noResp,
        correctRate,
        wrongRate,
        noResponseRate,
        avgResponseTimeMs,
        exposuresCount: exposures,
        solvedPlayersCount: solvedPlayers,
        failedPlayersCount: failedPlayers,
        noResponsePlayersCount: noRespPlayers,
        playerSolveRate,
        playerFailRate,
        playerNoResponseRate,
        avgAttemptsPerSolve,
        avgSolveTimeMs,
        // Per-player resolution is the authoritative difficulty signal when exposures exist;
        // per-attempt rates are only a fallback for legacy rows without player-level data.
        observedDifficulty: classifyObservedDifficulty(
          playerSolveRate ?? correctRate,
          playerNoResponseRate ?? noResponseRate
        ),
        topAnswerShare: topAnswers[0]?.share ?? 0,
        topAnswers,
        firstSeenAt: toIso(row.first_seen_at),
        lastSeenAt: toIso(row.last_seen_at),
      };
    });
  }

  public async getInitialSevenFloorsReport(
    topicId: string,
    trustLevel: AnalyticsTrustLevel = 'server_verified'
  ): Promise<QuestionPerformanceSummary[]> {
    return this.getQuestionDifficultySummaries({
      topicId,
      trustLevel,
      minFloor: 1,
      maxFloor: 7,
      limit: 100,
    });
  }
}
