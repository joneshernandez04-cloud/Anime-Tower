import crypto from 'node:crypto';
import {
  resolveEquivalentCanonicalId,
  validateAnswerLocally,
} from '../game/matcher.ts';
import type { TowerQuestion, UsedAnswerRecord } from '../game/types.ts';
import {
  DAILY_CHALLENGE_FLOOR_DURATION_MS,
  DAILY_CHALLENGE_TOTAL_FLOORS,
  EXPERT_MAX_CANONICAL_ANSWERS_BY_FLOOR,
  isValidUtcDateString,
  verifyExpertSequenceSolvability,
  type DailyChallengeDefinition,
  type DailyChallengeMode,
  type DailyChallengePreparedQuestion,
} from './dailyChallengeQuestionProvider.ts';
import type { DbQueryExecutor, DbTransactionClient } from './db/types.ts';

export type DailyChallengeAttemptStatus =
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'abandoned';

export interface DailyChallengeUsedAnswerDisplay {
  readonly floor: number;
  readonly canonicalName: string;
}

export interface DailyChallengeFloorResultEntry {
  readonly floor: number;
  readonly status: 'completed' | 'timeout';
  readonly timeMs: number;
}

export interface PersistedDailyChallengeAttempt {
  readonly id: string;
  readonly dailyChallengeId: string;
  readonly playerId: string;
  readonly challengeDate: string;
  readonly mode: DailyChallengeMode;
  readonly status: DailyChallengeAttemptStatus;
  readonly currentFloor: number;
  readonly floorsCompleted: number;
  readonly totalTimeMs: number;
  readonly usedCanonicalIds: readonly string[];
  readonly usedAnswersDisplay: readonly DailyChallengeUsedAnswerDisplay[];
  readonly floorResults: readonly DailyChallengeFloorResultEntry[];
  readonly floorStartedAt: string;
  readonly floorEndsAt: string;
  readonly startedAt: string;
  readonly finishedAt: string | null;
}

export interface DailyChallengePublicMetaDTO {
  readonly challengeDate: string;
  readonly mode: DailyChallengeMode;
  readonly topicId: string;
  readonly topicName: string;
  readonly totalFloors: number;
  readonly floorDurationSeconds: number;
  readonly difficulty: DailyChallengeMode;
  readonly maxCanonicalAnswersByFloor: readonly number[];
  readonly availability: 'available';
  readonly contractVersion: string;
}

export interface DailyChallengePublicQuestionDTO {
  readonly floor: number;
  readonly opaqueQuestionId: string;
  readonly prompt: string;
  readonly difficultyLabel: string;
  readonly maxAnswersAllowed: number;
  readonly floorStartedAt: string;
  readonly floorEndsAt: string;
  readonly serverNow: string;
}

export interface DailyChallengeRankingEntryDTO {
  readonly rank: number;
  readonly displayName: string;
  readonly avatarId: string;
  readonly floorsCompleted: number;
  readonly totalTimeMs: number;
  readonly status: 'completed' | 'failed' | 'timeout';
  readonly isCurrentPlayer: boolean;
}

export type DailyChallengeMyRankingStatus =
  | 'guest'
  | 'unranked'
  | 'in_progress'
  | 'abandoned'
  | 'ranked';

export interface DailyChallengeRankingResult {
  readonly challengeDate: string;
  readonly exists: boolean;
  readonly topicId: string | null;
  readonly topicName: string | null;
  readonly totalParticipants: number;
  readonly entries: readonly DailyChallengeRankingEntryDTO[];
  readonly myRank: number | null;
  readonly myStatus: DailyChallengeMyRankingStatus;
  readonly myEntry: DailyChallengeRankingEntryDTO | null; // populated ONLY when myRank > limit
}

export interface DailyChallengeAttemptPublicDTO {
  readonly attemptId: string;
  readonly challengeDate: string;
  readonly mode: DailyChallengeMode;
  readonly status: DailyChallengeAttemptStatus;
  readonly currentFloor: number;
  readonly floorsCompleted: number;
  readonly totalTimeMs: number;
  readonly remainingMs: number;
  readonly serverNow: string;
  readonly floorStartedAt: string;
  readonly floorEndsAt: string;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly usedAnswersDisplay: readonly DailyChallengeUsedAnswerDisplay[];
  readonly floorResults: readonly DailyChallengeFloorResultEntry[];
}

export type StartAttemptResult =
  | {
      readonly outcome: 'created' | 'resumed';
      readonly attempt: PersistedDailyChallengeAttempt;
      readonly question: DailyChallengePreparedQuestion;
    }
  | {
      readonly outcome: 'already_finished';
      readonly attempt: PersistedDailyChallengeAttempt;
    };

export type AbandonAttemptVerdict =
  | 'abandoned'
  | 'already_abandoned'
  | 'expired'
  | 'attempt_finished'
  | 'invalid_attempt';

export interface AbandonAttemptOutcome {
  readonly verdict: AbandonAttemptVerdict;
  readonly message: string;
  readonly attempt?: PersistedDailyChallengeAttempt;
  readonly finished: boolean;
}

export type SubmitAnswerVerdict =
  | 'correct'
  | 'incorrect'
  | 'duplicate'
  | 'expired'
  | 'attempt_finished'
  | 'invalid_attempt'
  | 'invalid_floor';

export interface SubmitAnswerOutcome {
  readonly verdict: SubmitAnswerVerdict;
  readonly message: string;
  readonly attempt?: PersistedDailyChallengeAttempt;
  readonly nextQuestion?: DailyChallengePreparedQuestion | null;
  readonly finished: boolean;
  readonly acceptedAnswerName?: string;
}

export interface PersistedDailyChallengeRecord extends DailyChallengeDefinition {
  readonly id: string;
  readonly auditMetadata: Record<string, unknown>;
}

interface DailyChallengeRow {
  id: string;
  challenge_date: Date | string;
  mode?: DailyChallengeMode;
  generator_version: string;
  topic_id: string;
  topic_name: string;
  seed_hash: string;
  questions_payload: DailyChallengePreparedQuestion[] | string;
  witness_route: string[] | string;
  audit_metadata: Record<string, unknown> | string;
  created_at: Date | string;
}

function normalizeDateColumn(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

function toIsoString(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return new Date(value).toISOString();
}

function parseJsonColumn<T>(value: T | string): T {
  if (typeof value === 'string') {
    return JSON.parse(value) as T;
  }
  return value;
}

function mapChallengeRow(row: DailyChallengeRow): PersistedDailyChallengeRecord {
  const questions = parseJsonColumn<DailyChallengePreparedQuestion[]>(
    row.questions_payload
  );
  const witnessRoute = parseJsonColumn<string[]>(row.witness_route);
  const auditMetadata = parseJsonColumn<Record<string, unknown>>(
    row.audit_metadata
  );

  return {
    id: row.id,
    challengeDate: normalizeDateColumn(row.challenge_date),
    mode: row.mode === 'classic' ? 'classic' : 'expert',
    topicId: row.topic_id,
    topicName: row.topic_name,
    generatorVersion: row.generator_version,
    seedHash: row.seed_hash,
    questions: Object.freeze(questions),
    witnessRouteCanonicalIds: Object.freeze(witnessRoute),
    auditMetadata: auditMetadata ?? {},
    createdAt: toIsoString(row.created_at),
  };
}

function assertValidDefinition(definition: DailyChallengeDefinition): void {
  if (!isValidUtcDateString(definition.challengeDate)) {
    throw new Error(
      `Fecha UTC inválida en DailyChallengeDefinition: "${definition.challengeDate}"`
    );
  }
  if (definition.questions.length !== 7) {
    throw new Error(
      `DailyChallengeDefinition debe contener exactamente 7 preguntas (recibidas: ${definition.questions.length}).`
    );
  }
  const mode: DailyChallengeMode = definition.mode === 'classic' ? 'classic' : 'expert';
  if (mode === 'classic') {
    if (definition.witnessRouteCanonicalIds.length !== 7) {
      throw new Error(
        `DailyChallengeDefinition clásico debe incluir witnessRouteCanonicalIds de 7 elementos.`
      );
    }
    for (const q of definition.questions) {
      if (!q.allowedCanonicalIds || q.allowedCanonicalIds.length === 0) {
        throw new Error(
          `Pregunta clásica del piso ${q.floor} sin respuestas válidas.`
        );
      }
    }
    return;
  }
  const sets = definition.questions.map((q) => new Set(q.allowedCanonicalIds));
  const check = verifyExpertSequenceSolvability(sets);
  if (!check.solvable) {
    throw new Error(
      `DailyChallengeDefinition no supera la verificación de solvencia: ${check.reason ?? 'desconocido'}`
    );
  }
}

/**
 * PostgreSQL persistence repository for frozen Daily Challenge definitions.
 *
 * Uses standard DbQueryExecutor (compatible with pg/Neon and PGlite).
 * When DATABASE_URL is missing (DisabledDatabase), every call honestly throws
 * DatabaseUnavailableError rather than simulating persistence in memory.
 */
export class DailyChallengeRepository {
  private readonly db: DbQueryExecutor;

  constructor(db: DbQueryExecutor) {
    this.db = db;
  }

  public async hasChallengeForDate(
    challengeDate: string,
    mode: DailyChallengeMode = 'expert'
  ): Promise<boolean> {
    if (!isValidUtcDateString(challengeDate)) {
      throw new Error(`Fecha UTC inválida: "${challengeDate}"`);
    }
    const res = await this.db.query<{ exists: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM daily_challenges WHERE challenge_date = $1::date AND mode = $2) AS exists`,
      [challengeDate, mode]
    );
    return Boolean(res.rows[0]?.exists);
  }

  public async getChallengeByDate(
    challengeDate: string,
    mode: DailyChallengeMode = 'expert'
  ): Promise<PersistedDailyChallengeRecord | null> {
    if (!isValidUtcDateString(challengeDate)) {
      throw new Error(`Fecha UTC inválida: "${challengeDate}"`);
    }
    const res = await this.db.query<DailyChallengeRow>(
      `
      SELECT
        id,
        challenge_date,
        mode,
        generator_version,
        topic_id,
        topic_name,
        seed_hash,
        questions_payload,
        witness_route,
        audit_metadata,
        created_at
      FROM daily_challenges
      WHERE challenge_date = $1::date
        AND mode = $2
      LIMIT 1
      `,
      [challengeDate, mode]
    );
    if (res.rows.length === 0) return null;
    return mapChallengeRow(res.rows[0]);
  }

  /**
   * Atomically freezes a Daily Challenge definition if none exists for that UTC date.
   * Existing frozen rows are NEVER overwritten even if a newer generator version or
   * updated question bank produces a different definition.
   */
  public async createChallengeIfNotExists(
    definition: DailyChallengeDefinition,
    auditMetadata: Record<string, unknown> = {}
  ): Promise<{
    challenge: PersistedDailyChallengeRecord;
    created: boolean;
  }> {
    assertValidDefinition(definition);
    const id = crypto.randomUUID();
    const mode: DailyChallengeMode = definition.mode === 'classic' ? 'classic' : 'expert';

    const insertRes = await this.db.query<DailyChallengeRow>(
      `
      INSERT INTO daily_challenges (
        id,
        challenge_date,
        mode,
        generator_version,
        topic_id,
        topic_name,
        seed_hash,
        questions_payload,
        witness_route,
        audit_metadata,
        created_at
      )
      VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11::timestamptz)
      ON CONFLICT (challenge_date, mode) DO NOTHING
      RETURNING
        id,
        challenge_date,
        mode,
        generator_version,
        topic_id,
        topic_name,
        seed_hash,
        questions_payload,
        witness_route,
        audit_metadata,
        created_at
      `,
      [
        id,
        definition.challengeDate,
        mode,
        definition.generatorVersion,
        definition.topicId,
        definition.topicName,
        definition.seedHash,
        JSON.stringify(definition.questions),
        JSON.stringify(definition.witnessRouteCanonicalIds),
        JSON.stringify({
          ...auditMetadata,
          mode,
          generatorVersion: definition.generatorVersion,
          floorCanonicalCounts: definition.questions.map(
            (q) => q.allowedCanonicalIds.length
          ),
        }),
        definition.createdAt,
      ]
    );

    if (insertRes.rows.length > 0) {
      return {
        challenge: mapChallengeRow(insertRes.rows[0]),
        created: true,
      };
    }

    const existing = await this.getChallengeByDate(definition.challengeDate, mode);
    if (!existing) {
      throw new Error(
        `No se pudo recuperar el reto diario tras conflicto de unicidad para ${definition.challengeDate}.`
      );
    }

    return {
      challenge: existing,
      created: false,
    };
  }

  /**
   * Idempotently returns the frozen challenge for a UTC date, invoking `buildDefinition`
   * only if no row currently exists in PostgreSQL. Safe under concurrent callers.
   */
  public async getOrCreateChallenge(
    challengeDate: string,
    buildDefinition: () => DailyChallengeDefinition,
    auditMetadata: Record<string, unknown> = {}
  ): Promise<{
    challenge: PersistedDailyChallengeRecord;
    created: boolean;
  }> {
    const existing = await this.getChallengeByDate(challengeDate);
    if (existing) {
      return { challenge: existing, created: false };
    }
    const definition = buildDefinition();
    if (definition.challengeDate !== challengeDate) {
      throw new Error(
        `La definición generada (${definition.challengeDate}) no coincide con la fecha solicitada (${challengeDate}).`
      );
    }
    return this.createChallengeIfNotExists(definition, auditMetadata);
  }

  public async getPlayerAttemptForDate(
    playerId: string,
    challengeDate: string,
    nowMs: number = Date.now(),
    mode: DailyChallengeMode = 'expert'
  ): Promise<PersistedDailyChallengeAttempt | null> {
    if (!isValidUtcDateString(challengeDate)) {
      throw new Error(`Fecha UTC inválida: "${challengeDate}"`);
    }
    return this.db.withTransaction(async (tx) => {
      const res = await tx.query<DailyChallengeAttemptRow>(
        `
        SELECT
          id,
          daily_challenge_id,
          player_id,
          challenge_date,
          mode,
          status,
          current_floor,
          floors_completed,
          total_time_ms,
          used_canonical_ids,
          used_answers_display,
          floor_results,
          floor_started_at,
          floor_ends_at,
          started_at,
          finished_at
        FROM daily_challenge_attempts
        WHERE player_id = $1 AND challenge_date = $2::date AND mode = $3
        FOR UPDATE
        `,
        [playerId, challengeDate, mode]
      );
      if (res.rows.length === 0) return null;
      const attempt = mapAttemptRow(res.rows[0]);
      if (attempt.status === 'in_progress') {
        const floorEndsAtMs = Date.parse(attempt.floorEndsAt);
        if (nowMs >= floorEndsAtMs) {
          return this.expireAttemptInTx(tx, attempt, nowMs);
        }
      }
      return attempt;
    });
  }

  /**
   * Atomically creates or resumes a player's sole official attempt for a UTC date.
   * Uses row-level locking (FOR UPDATE) and UNIQUE (player_id, challenge_date)
   * to prevent duplicate attempts under concurrent /start calls.
   */
  public async startOrResumeAttempt(params: {
    playerId: string;
    challenge: PersistedDailyChallengeRecord;
    nowMs?: number;
  }): Promise<StartAttemptResult> {
    const { playerId, challenge } = params;
    const mode: DailyChallengeMode = challenge.mode === 'classic' ? 'classic' : 'expert';
    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const floorEndsAtIso = new Date(
      nowMs + DAILY_CHALLENGE_FLOOR_DURATION_MS
    ).toISOString();

    return this.db.withTransaction(async (tx) => {
      const existingRes = await tx.query<DailyChallengeAttemptRow>(
        `
        SELECT
          id,
          daily_challenge_id,
          player_id,
          challenge_date,
          mode,
          status,
          current_floor,
          floors_completed,
          total_time_ms,
          used_canonical_ids,
          used_answers_display,
          floor_results,
          floor_started_at,
          floor_ends_at,
          started_at,
          finished_at
        FROM daily_challenge_attempts
        WHERE player_id = $1 AND challenge_date = $2::date AND mode = $3
        FOR UPDATE
        `,
        [playerId, challenge.challengeDate, mode]
      );

      if (existingRes.rows.length > 0) {
        let attempt = mapAttemptRow(existingRes.rows[0]);
        if (attempt.status === 'in_progress') {
          const floorEndsAtMs = Date.parse(attempt.floorEndsAt);
          if (nowMs >= floorEndsAtMs) {
            attempt = await this.expireAttemptInTx(tx, attempt, nowMs);
            return { outcome: 'already_finished', attempt };
          }
          const q = challenge.questions[attempt.currentFloor - 1];
          return { outcome: 'resumed', attempt, question: q };
        }
        return { outcome: 'already_finished', attempt };
      }

      const newAttemptId = crypto.randomUUID();
      const insertedRes = await tx.query<DailyChallengeAttemptRow>(
        `
        INSERT INTO daily_challenge_attempts (
          id,
          daily_challenge_id,
          player_id,
          challenge_date,
          mode,
          status,
          current_floor,
          floors_completed,
          total_time_ms,
          used_canonical_ids,
          used_answers_display,
          floor_results,
          floor_started_at,
          floor_ends_at,
          started_at,
          finished_at
        )
        VALUES (
          $1, $2, $3, $4::date, $5, 'in_progress', 1, 0, 0,
          '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
          $6::timestamptz, $7::timestamptz, $6::timestamptz, NULL
        )
        ON CONFLICT (player_id, challenge_date, mode) DO NOTHING
        RETURNING
          id,
          daily_challenge_id,
          player_id,
          challenge_date,
          mode,
          status,
          current_floor,
          floors_completed,
          total_time_ms,
          used_canonical_ids,
          used_answers_display,
          floor_results,
          floor_started_at,
          floor_ends_at,
          started_at,
          finished_at
        `,
        [
          newAttemptId,
          challenge.id,
          playerId,
          challenge.challengeDate,
          mode,
          nowIso,
          floorEndsAtIso,
        ]
      );

      if (insertedRes.rows.length > 0) {
        const attempt = mapAttemptRow(insertedRes.rows[0]);
        return {
          outcome: 'created',
          attempt,
          question: challenge.questions[0],
        };
      }

      // Concurrent insert won the race — re-read and return idempotently
      const winnerRes = await tx.query<DailyChallengeAttemptRow>(
        `
        SELECT
          id,
          daily_challenge_id,
          player_id,
          challenge_date,
          mode,
          status,
          current_floor,
          floors_completed,
          total_time_ms,
          used_canonical_ids,
          used_answers_display,
          floor_results,
          floor_started_at,
          floor_ends_at,
          started_at,
          finished_at
        FROM daily_challenge_attempts
        WHERE player_id = $1 AND challenge_date = $2::date AND mode = $3
        FOR UPDATE
        `,
        [playerId, challenge.challengeDate, mode]
      );
      if (winnerRes.rows.length === 0) {
        throw new Error('No se pudo recuperar el intento diario tras conflicto de unicidad.');
      }
      let attempt = mapAttemptRow(winnerRes.rows[0]);
      if (attempt.status === 'in_progress') {
        if (nowMs >= Date.parse(attempt.floorEndsAt)) {
          attempt = await this.expireAttemptInTx(tx, attempt, nowMs);
          return { outcome: 'already_finished', attempt };
        }
        return {
          outcome: 'resumed',
          attempt,
          question: challenge.questions[attempt.currentFloor - 1],
        };
      }
      return { outcome: 'already_finished', attempt };
    });
  }

  /**
   * Authoritatively validates a player's answer inside a row-locked transaction.
   * Server owns clock, correctness, duplicate detection, and floor advancement.
   */
  public async submitAttemptAnswer(params: {
    playerId: string;
    attemptId: string;
    floor: number;
    answer: string;
    nowMs?: number;
  }): Promise<SubmitAnswerOutcome> {
    const { playerId, attemptId, floor, answer } = params;
    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();

    return this.db.withTransaction(async (tx) => {
      const attemptRes = await tx.query<DailyChallengeAttemptRow>(
        `
        SELECT
          id,
          daily_challenge_id,
          player_id,
          challenge_date,
          mode,
          status,
          current_floor,
          floors_completed,
          total_time_ms,
          used_canonical_ids,
          used_answers_display,
          floor_results,
          floor_started_at,
          floor_ends_at,
          started_at,
          finished_at
        FROM daily_challenge_attempts
        WHERE id = $1
        FOR UPDATE
        `,
        [attemptId]
      );

      if (attemptRes.rows.length === 0) {
        return {
          verdict: 'invalid_attempt',
          message: 'Intento no encontrado.',
          finished: false,
        };
      }

      const attempt = mapAttemptRow(attemptRes.rows[0]);
      if (attempt.playerId !== playerId) {
        return {
          verdict: 'invalid_attempt',
          message: 'No tienes permiso para acceder a este intento.',
          finished: false,
        };
      }

      if (attempt.status !== 'in_progress') {
        return {
          verdict: 'attempt_finished',
          message: 'Este intento ya ha finalizado.',
          attempt,
          finished: true,
        };
      }

      const floorEndsAtMs = Date.parse(attempt.floorEndsAt);
      if (nowMs >= floorEndsAtMs) {
        const expiredAttempt = await this.expireAttemptInTx(tx, attempt, nowMs);
        return {
          verdict: 'expired',
          message: 'Se agotó el tiempo del piso.',
          attempt: expiredAttempt,
          nextQuestion: null,
          finished: true,
        };
      }

      if (floor !== attempt.currentFloor) {
        return {
          verdict: 'invalid_floor',
          message: 'El piso enviado no coincide con el piso actual del intento.',
          attempt,
          finished: false,
        };
      }

      const challengeRes = await tx.query<DailyChallengeRow>(
        `
        SELECT
          id,
          challenge_date,
          mode,
          generator_version,
          topic_id,
          topic_name,
          seed_hash,
          questions_payload,
          witness_route,
          audit_metadata,
          created_at
        FROM daily_challenges
        WHERE id = $1 AND mode = $2
        LIMIT 1
        `,
        [attempt.dailyChallengeId, attempt.mode]
      );
      if (challengeRes.rows.length === 0) {
        return {
          verdict: 'invalid_attempt',
          message: 'No se encontró la definición del reto diario.',
          finished: false,
        };
      }

      const challenge = mapChallengeRow(challengeRes.rows[0]);
      const currentQuestion = challenge.questions[attempt.currentFloor - 1];
      if (!currentQuestion) {
        return {
          verdict: 'invalid_floor',
          message: 'No existe pregunta válida para el piso actual.',
          attempt,
          finished: false,
        };
      }

      const allowedSet = new Set(
        currentQuestion.allowedCanonicalIds.map(resolveEquivalentCanonicalId)
      );

      // Build used-answer ledger from persisted canonical IDs + names across earlier floors
      const usedAnswers: UsedAnswerRecord[] = attempt.usedCanonicalIds.map(
        (cid, idx) => {
          const display = attempt.usedAnswersDisplay[idx];
          const prevFloor = display?.floor ?? idx + 1;
          const prevQ = challenge.questions[prevFloor - 1];
          const prevEntity = prevQ?.knownAnswers.find(
            (ka) => resolveEquivalentCanonicalId(ka.canonicalId) === resolveEquivalentCanonicalId(cid)
          );
          return {
            level: prevFloor,
            canonicalId: cid,
            canonicalName: prevEntity?.canonicalName ?? display?.canonicalName ?? cid,
            rawInput: display?.canonicalName ?? cid,
            aliases: prevEntity?.aliases ?? [],
          };
        }
      );

      const towerQuestionAdapter: TowerQuestion = {
        id: currentQuestion.opaqueQuestionId,
        level: currentQuestion.floor,
        topicId: challenge.topicId,
        topicName: challenge.topicName,
        difficulty: currentQuestion.difficultyLabel as TowerQuestion['difficulty'],
        prompt: currentQuestion.prompt,
        mostObviousAnswer: currentQuestion.mostObviousAnswer,
        mostObviousCanonicalId: currentQuestion.mostObviousCanonicalId,
        obviousAnswers: [currentQuestion.mostObviousAnswer],
        knownAnswers: currentQuestion.knownAnswers.map((ka) => ({
          canonicalId: ka.canonicalId,
          canonicalName: ka.canonicalName,
          aliases: [...ka.aliases],
        })),
        closedCanonicalPool: true,
        referenceNotes: currentQuestion.referenceNotes,
      };

      const verdict = validateAnswerLocally(
        answer,
        towerQuestionAdapter,
        usedAnswers
      );

      if (!verdict) {
        return {
          verdict: 'incorrect',
          message: 'Respuesta incorrecta. Sigue intentándolo mientras quede tiempo.',
          attempt,
          finished: false,
        };
      }

      if (verdict.alreadyUsed) {
        return {
          verdict: 'duplicate',
          message: 'Ya utilizaste esa respuesta en un piso anterior. Prueba con otra.',
          attempt,
          finished: false,
        };
      }

      const normalizedAcceptedId = resolveEquivalentCanonicalId(verdict.canonicalId);
      if (!verdict.isValid || !normalizedAcceptedId || !allowedSet.has(normalizedAcceptedId)) {
        return {
          verdict: 'incorrect',
          message: 'Respuesta incorrecta. Sigue intentándolo mientras quede tiempo.',
          attempt,
          finished: false,
        };
      }

      // Correct answer! Advance atomically and compute elapsed time strictly on server.
      const floorStartedAtMs = Date.parse(attempt.floorStartedAt);
      const elapsedMs = Math.max(
        0,
        Math.min(DAILY_CHALLENGE_FLOOR_DURATION_MS, nowMs - floorStartedAtMs)
      );
      const nextUsedCanonicalIds = [...attempt.usedCanonicalIds, normalizedAcceptedId];
      const nextUsedAnswersDisplay: DailyChallengeUsedAnswerDisplay[] = [
        ...attempt.usedAnswersDisplay,
        { floor: attempt.currentFloor, canonicalName: verdict.canonicalAnswer },
      ];
      const nextFloorResults: DailyChallengeFloorResultEntry[] = [
        ...attempt.floorResults,
        { floor: attempt.currentFloor, status: 'completed', timeMs: elapsedMs },
      ];
      const nextFloorsCompleted = attempt.floorsCompleted + 1;
      const nextTotalTimeMs = attempt.totalTimeMs + elapsedMs;
      const isFinalFloor = attempt.currentFloor >= DAILY_CHALLENGE_TOTAL_FLOORS;

      const updateRes = isFinalFloor
        ? await tx.query<DailyChallengeAttemptRow>(
            `
            UPDATE daily_challenge_attempts
            SET
              status = 'completed',
              floors_completed = $2,
              total_time_ms = $3,
              used_canonical_ids = $4::jsonb,
              used_answers_display = $5::jsonb,
              floor_results = $6::jsonb,
              finished_at = $7::timestamptz
            WHERE id = $1
            RETURNING
              id, daily_challenge_id, player_id, challenge_date, mode, status,
              current_floor, floors_completed, total_time_ms,
              used_canonical_ids, used_answers_display, floor_results,
              floor_started_at, floor_ends_at, started_at, finished_at
            `,
            [
              attempt.id,
              nextFloorsCompleted,
              nextTotalTimeMs,
              JSON.stringify(nextUsedCanonicalIds),
              JSON.stringify(nextUsedAnswersDisplay),
              JSON.stringify(nextFloorResults),
              nowIso,
            ]
          )
        : await tx.query<DailyChallengeAttemptRow>(
            `
            UPDATE daily_challenge_attempts
            SET
              current_floor = $2,
              floors_completed = $3,
              total_time_ms = $4,
              used_canonical_ids = $5::jsonb,
              used_answers_display = $6::jsonb,
              floor_results = $7::jsonb,
              floor_started_at = $8::timestamptz,
              floor_ends_at = $9::timestamptz
            WHERE id = $1
            RETURNING
              id, daily_challenge_id, player_id, challenge_date, mode, status,
              current_floor, floors_completed, total_time_ms,
              used_canonical_ids, used_answers_display, floor_results,
              floor_started_at, floor_ends_at, started_at, finished_at
            `,
            [
              attempt.id,
              attempt.currentFloor + 1,
              nextFloorsCompleted,
              nextTotalTimeMs,
              JSON.stringify(nextUsedCanonicalIds),
              JSON.stringify(nextUsedAnswersDisplay),
              JSON.stringify(nextFloorResults),
              nowIso,
              new Date(nowMs + DAILY_CHALLENGE_FLOOR_DURATION_MS).toISOString(),
            ]
          );

      const updatedAttempt = mapAttemptRow(updateRes.rows[0]);
      const nextQuestion = isFinalFloor
        ? null
        : challenge.questions[updatedAttempt.currentFloor - 1] ?? null;

      return {
        verdict: 'correct',
        message: isFinalFloor
          ? `¡Torre completada! Respuesta correcta: ${verdict.canonicalAnswer}.`
          : `¡Correcto! ${verdict.canonicalAnswer}.`,
        attempt: updatedAttempt,
        nextQuestion,
        finished: isFinalFloor,
        acceptedAnswerName: verdict.canonicalAnswer,
      };
    });
  }

  /**
   * Authoritatively marks an active attempt as `abandoned` inside a row-locked transaction.
   * - Idempotent if already `abandoned`.
   * - Expires as `timeout` if `nowMs >= floorEndsAtMs`.
   * - Never overwrites `completed`, `failed`, or `timeout`.
   */
  public async abandonAttempt(params: {
    playerId: string;
    attemptId: string;
    nowMs?: number;
  }): Promise<AbandonAttemptOutcome> {
    const { playerId, attemptId } = params;
    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();

    return this.db.withTransaction(async (tx) => {
      const attemptRes = await tx.query<DailyChallengeAttemptRow>(
        `
        SELECT
          id, daily_challenge_id, player_id, challenge_date, mode, status,
          current_floor, floors_completed, total_time_ms,
          used_canonical_ids, used_answers_display, floor_results,
          floor_started_at, floor_ends_at, started_at, finished_at
        FROM daily_challenge_attempts
        WHERE id = $1
        FOR UPDATE
        `,
        [attemptId]
      );

      if (attemptRes.rows.length === 0) {
        return {
          verdict: 'invalid_attempt',
          message: 'Intento no encontrado.',
          finished: false,
        };
      }

      const attempt = mapAttemptRow(attemptRes.rows[0]);
      if (attempt.playerId !== playerId) {
        return {
          verdict: 'invalid_attempt',
          message: 'No tienes permiso para acceder a este intento.',
          finished: false,
        };
      }

      if (attempt.status === 'abandoned') {
        return {
          verdict: 'already_abandoned',
          message: 'El intento ya estaba abandonado.',
          attempt,
          finished: true,
        };
      }

      if (attempt.status !== 'in_progress') {
        return {
          verdict: 'attempt_finished',
          message: 'Este intento ya ha finalizado.',
          attempt,
          finished: true,
        };
      }

      if (nowMs >= Date.parse(attempt.floorEndsAt)) {
        const expiredAttempt = await this.expireAttemptInTx(tx, attempt, nowMs);
        return {
          verdict: 'expired',
          message: 'El tiempo del piso ya se había agotado.',
          attempt: expiredAttempt,
          finished: true,
        };
      }

      const updatedRes = await tx.query<DailyChallengeAttemptRow>(
        `
        UPDATE daily_challenge_attempts
        SET
          status = 'abandoned',
          finished_at = $2::timestamptz
        WHERE id = $1
        RETURNING
          id, daily_challenge_id, player_id, challenge_date, mode, status,
          current_floor, floors_completed, total_time_ms,
          used_canonical_ids, used_answers_display, floor_results,
          floor_started_at, floor_ends_at, started_at, finished_at
        `,
        [attempt.id, nowIso]
      );

      return {
        verdict: 'abandoned',
        message: 'Te rendiste en el Reto Diario. Tu intento quedó cerrado y no entra en el ranking.',
        attempt: mapAttemptRow(updatedRes.rows[0]),
        finished: true,
      };
    });
  }

  public async getDailyRanking(params: {
    challengeDate: string;
    mode?: DailyChallengeMode;
    playerId?: string | null;
    limit?: number;
  }): Promise<DailyChallengeRankingResult & { mode: DailyChallengeMode }> {
    const { challengeDate, playerId = null, mode = 'expert' } = params;
    const limit = Math.max(1, Math.min(50, Math.floor(params.limit ?? 50)));

    if (!isValidUtcDateString(challengeDate)) {
      throw new Error(`Fecha UTC inválida: "${challengeDate}"`);
    }

    const challengeMetaRes = await this.db.query<{
      topic_id: string;
      topic_name: string;
    }>(
      `
      SELECT topic_id, topic_name
      FROM daily_challenges
      WHERE challenge_date = $1::date AND mode = $2
      LIMIT 1
      `,
      [challengeDate, mode]
    );

    if (challengeMetaRes.rows.length === 0) {
      return {
        challengeDate,
        mode,
        exists: false,
        topicId: null,
        topicName: null,
        totalParticipants: 0,
        entries: [],
        myRank: null,
        myStatus: playerId ? 'unranked' : 'guest',
        myEntry: null,
      };
    }

    const { topic_id: topicId, topic_name: topicName } = challengeMetaRes.rows[0];

    const rankingRes = await this.db.query<{
      rank: number | string;
      display_name: string;
      avatar_id: string;
      floors_completed: number | string;
      total_time_ms: number | string;
      status: 'completed' | 'failed' | 'timeout';
      is_current_player: boolean;
      total_participants: number | string;
    }>(
      `
      WITH ranked AS (
        SELECT
          ROW_NUMBER() OVER (
            ORDER BY
              a.floors_completed DESC,
              a.total_time_ms ASC,
              a.finished_at ASC,
              a.id ASC
          )::int AS rank,
          a.player_id,
          COALESCE(NULLIF(BTRIM(p.display_name), ''), NULLIF(BTRIM(p.username), ''), 'Jugador') AS display_name,
          COALESCE(NULLIF(BTRIM(w.active_avatar_id), ''), 'classic_climber') AS avatar_id,
          a.floors_completed,
          a.total_time_ms,
          a.status
        FROM daily_challenge_attempts a
        INNER JOIN players p ON p.id = a.player_id
        LEFT JOIN player_wallets w ON w.player_id = a.player_id
        WHERE a.challenge_date = $1::date
          AND a.mode = $4
          AND a.status IN ('completed', 'failed', 'timeout')
      )
      SELECT
        r.rank,
        r.display_name,
        r.avatar_id,
        r.floors_completed,
        r.total_time_ms,
        r.status,
        ($2::uuid IS NOT NULL AND r.player_id = $2::uuid) AS is_current_player,
        (SELECT COUNT(*)::int FROM ranked) AS total_participants
      FROM ranked r
      WHERE r.rank <= $3
         OR ($2::uuid IS NOT NULL AND r.player_id = $2::uuid)
      ORDER BY r.rank ASC
      `,
      [challengeDate, playerId, limit, mode]
    );

    const entries: DailyChallengeRankingEntryDTO[] = [];
    let totalParticipants = 0;
    let myRank: number | null = null;
    let myEntryOutsideTop: DailyChallengeRankingEntryDTO | null = null;

    for (const row of rankingRes.rows) {
      totalParticipants = Number(row.total_participants);
      const entry: DailyChallengeRankingEntryDTO = {
        rank: Number(row.rank),
        displayName: row.display_name,
        avatarId: row.avatar_id,
        floorsCompleted: Number(row.floors_completed),
        totalTimeMs: Number(row.total_time_ms),
        status: row.status,
        isCurrentPlayer: Boolean(row.is_current_player),
      };
      if (entry.isCurrentPlayer) {
        myRank = entry.rank;
      }
      if (entry.rank <= limit) {
        entries.push(entry);
      } else if (entry.isCurrentPlayer) {
        myEntryOutsideTop = entry;
      }
    }

    let myStatus: DailyChallengeMyRankingStatus = playerId ? 'unranked' : 'guest';
    if (playerId) {
      if (myRank !== null) {
        myStatus = 'ranked';
      } else {
        const ownAttemptRes = await this.db.query<{ status: DailyChallengeAttemptStatus }>(
          `
          SELECT status
          FROM daily_challenge_attempts
          WHERE player_id = $1 AND challenge_date = $2::date AND mode = $3
          LIMIT 1
          `,
          [playerId, challengeDate, mode]
        );
        const ownStatus = ownAttemptRes.rows[0]?.status;
        if (ownStatus === 'in_progress') {
          myStatus = 'in_progress';
        } else if (ownStatus === 'abandoned') {
          myStatus = 'abandoned';
        } else {
          myStatus = 'unranked';
        }
      }
    }

    return {
      challengeDate,
      mode,
      exists: true,
      topicId,
      topicName,
      totalParticipants,
      entries,
      myRank,
      myStatus,
      myEntry: myEntryOutsideTop,
    };
  }

  private async expireAttemptInTx(
    tx: DbTransactionClient,
    attempt: PersistedDailyChallengeAttempt,
    nowMs: number
  ): Promise<PersistedDailyChallengeAttempt> {
    const floorEndsAtMs = Date.parse(attempt.floorEndsAt);
    const finishedAtIso = new Date(
      Math.min(nowMs, floorEndsAtMs)
    ).toISOString();
    const nextFloorResults: DailyChallengeFloorResultEntry[] = [
      ...attempt.floorResults,
      {
        floor: attempt.currentFloor,
        status: 'timeout',
        timeMs: DAILY_CHALLENGE_FLOOR_DURATION_MS,
      },
    ];
    const res = await tx.query<DailyChallengeAttemptRow>(
      `
      UPDATE daily_challenge_attempts
      SET
        status = 'timeout',
        floor_results = $2::jsonb,
        finished_at = $3::timestamptz
      WHERE id = $1
      RETURNING
        id, daily_challenge_id, player_id, challenge_date, mode, status,
        current_floor, floors_completed, total_time_ms,
        used_canonical_ids, used_answers_display, floor_results,
        floor_started_at, floor_ends_at, started_at, finished_at
      `,
      [attempt.id, JSON.stringify(nextFloorResults), finishedAtIso]
    );
    return mapAttemptRow(res.rows[0]);
  }
}

interface DailyChallengeAttemptRow {
  id: string;
  daily_challenge_id: string;
  player_id: string;
  challenge_date: Date | string;
  mode?: DailyChallengeMode;
  status: DailyChallengeAttemptStatus;
  current_floor: number | string;
  floors_completed: number | string;
  total_time_ms: number | string;
  used_canonical_ids: string[] | string;
  used_answers_display: DailyChallengeUsedAnswerDisplay[] | string;
  floor_results: DailyChallengeFloorResultEntry[] | string;
  floor_started_at: Date | string;
  floor_ends_at: Date | string;
  started_at: Date | string;
  finished_at: Date | string | null;
}

function mapAttemptRow(
  row: DailyChallengeAttemptRow
): PersistedDailyChallengeAttempt {
  return {
    id: row.id,
    dailyChallengeId: row.daily_challenge_id,
    playerId: row.player_id,
    challengeDate: normalizeDateColumn(row.challenge_date),
    mode: row.mode === 'classic' ? 'classic' : 'expert',
    status: row.status,
    currentFloor: Number(row.current_floor),
    floorsCompleted: Number(row.floors_completed),
    totalTimeMs: Number(row.total_time_ms),
    usedCanonicalIds: Object.freeze(
      parseJsonColumn<string[]>(row.used_canonical_ids) ?? []
    ),
    usedAnswersDisplay: Object.freeze(
      parseJsonColumn<DailyChallengeUsedAnswerDisplay[]>(
        row.used_answers_display
      ) ?? []
    ),
    floorResults: Object.freeze(
      parseJsonColumn<DailyChallengeFloorResultEntry[]>(row.floor_results) ?? []
    ),
    floorStartedAt: toIsoString(row.floor_started_at),
    floorEndsAt: toIsoString(row.floor_ends_at),
    startedAt: toIsoString(row.started_at),
    finishedAt: row.finished_at ? toIsoString(row.finished_at) : null,
  };
}

export function toPublicChallengeMeta(
  challenge: PersistedDailyChallengeRecord
): DailyChallengePublicMetaDTO {
  const mode: DailyChallengeMode = challenge.mode === 'classic' ? 'classic' : 'expert';
  return {
    challengeDate: challenge.challengeDate,
    mode,
    topicId: challenge.topicId,
    topicName: challenge.topicName,
    totalFloors: DAILY_CHALLENGE_TOTAL_FLOORS,
    floorDurationSeconds: DAILY_CHALLENGE_FLOOR_DURATION_MS / 1000,
    difficulty: mode,
    maxCanonicalAnswersByFloor:
      mode === 'classic'
        ? challenge.questions.map((q) => q.allowedCanonicalIds.length)
        : [1, 2, 3, 4, 5, 6, 7].map(
            (floor) => EXPERT_MAX_CANONICAL_ANSWERS_BY_FLOOR[floor]
          ),
    availability: 'available',
    contractVersion: challenge.generatorVersion,
  };
}

export function toPublicFloorQuestion(
  question: DailyChallengePreparedQuestion,
  floorStartedAt: string,
  floorEndsAt: string,
  nowMs: number = Date.now(),
  mode: DailyChallengeMode = 'expert'
): DailyChallengePublicQuestionDTO {
  return {
    floor: question.floor,
    opaqueQuestionId: question.opaqueQuestionId,
    prompt: question.prompt,
    difficultyLabel: question.difficultyLabel,
    maxAnswersAllowed:
      mode === 'classic'
        ? question.allowedCanonicalIds.length
        : (EXPERT_MAX_CANONICAL_ANSWERS_BY_FLOOR[question.floor] ?? 1),
    floorStartedAt,
    floorEndsAt,
    serverNow: new Date(nowMs).toISOString(),
  };
}

export function toPublicAttemptDTO(
  attempt: PersistedDailyChallengeAttempt,
  nowMs: number = Date.now()
): DailyChallengeAttemptPublicDTO {
  const remainingMs =
    attempt.status === 'in_progress'
      ? Math.max(0, Date.parse(attempt.floorEndsAt) - nowMs)
      : 0;
  return {
    attemptId: attempt.id,
    challengeDate: attempt.challengeDate,
    mode: attempt.mode === 'classic' ? 'classic' : 'expert',
    status: attempt.status,
    currentFloor: attempt.currentFloor,
    floorsCompleted: attempt.floorsCompleted,
    totalTimeMs: attempt.totalTimeMs,
    remainingMs,
    serverNow: new Date(nowMs).toISOString(),
    floorStartedAt: attempt.floorStartedAt,
    floorEndsAt: attempt.floorEndsAt,
    startedAt: attempt.startedAt,
    finishedAt: attempt.finishedAt,
    usedAnswersDisplay: [...attempt.usedAnswersDisplay],
    floorResults: [...attempt.floorResults],
  };
}
