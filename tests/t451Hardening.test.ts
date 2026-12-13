import { PGlite } from '@electric-sql/pglite';
import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { validateAnswerLocally } from '../src/game/matcher.ts';
import { getThematicQuestionPool } from '../src/game/questionBank.ts';
import {
  AiQuestionBankIndex,
  AiQuestionBankService,
} from '../src/server/aiQuestionBankService.ts';
import {
  AnswerLearningService,
  buildStableQuestionKey,
} from '../src/server/answerLearningService.ts';
import { ApprovedAliasIndex } from '../src/server/approvedAliasIndex.ts';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { AiQuestionBankRepository } from '../src/server/db/aiQuestionBankRepository.ts';
import { AnswerLearningRepository } from '../src/server/db/answerLearningRepository.ts';
import { runMigrations } from '../src/server/db/migrator.ts';
import type {
  DbHealthStatus,
  DbQueryExecutor,
  DbQueryResult,
  DbTransactionClient,
} from '../src/server/db/types.ts';
import { QuestionAnalyticsRepository } from '../src/server/db/questionAnalyticsRepository.ts';
import { QuestionAnalyticsService } from '../src/server/questionAnalyticsService.ts';

class PGliteDbAdapter implements DbQueryExecutor {
  public readonly driverName = 'pg' as const;
  private readonly pglite: PGlite;

  constructor(pglite: PGlite) {
    this.pglite = pglite;
  }

  public isConfigured(): boolean {
    return true;
  }

  public async query<T = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = []
  ): Promise<DbQueryResult<T>> {
    const res = await this.pglite.query<T>(sql, params as unknown[]);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  }

  public async withTransaction<T>(
    fn: (tx: DbTransactionClient) => Promise<T>
  ): Promise<T> {
    return this.pglite.transaction(async (tx) => {
      const client: DbTransactionClient = {
        query: async <R = Record<string, unknown>>(
          sql: string,
          params: readonly unknown[] = []
        ) => {
          const res = await tx.query<R>(sql, params as unknown[]);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
      };
      return fn(client);
    });
  }

  public async ping(): Promise<DbHealthStatus> {
    await this.pglite.query('SELECT 1');
    return { configured: true, status: 'ok', driver: 'pg', latencyMs: 1 };
  }

  public async close(): Promise<void> {
    await this.pglite.close();
  }
}

async function createMigratedDb(): Promise<PGliteDbAdapter> {
  const pglite = new PGlite();
  const db = new PGliteDbAdapter(pglite);
  await runMigrations(db);
  return db;
}

async function seedPlayer(db: DbQueryExecutor, suffix: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.query(
    `
    INSERT INTO players (id, username, username_normalized, display_name, password_hash, password_salt)
    VALUES ($1, $2, $3, $4, 'hash', 'salt')
    `,
    [id, `user_${suffix}`, `user_${suffix}`, `User ${suffix}`]
  );
  return id;
}

function make42P01Error(): Error & { code: string } {
  const err = new Error('relation "alias_candidates" does not exist') as Error & {
    code: string;
  };
  err.code = '42P01';
  return err;
}

function makeTransientError(): Error & { code: string } {
  const err = new Error('connection terminated unexpectedly') as Error & {
    code: string;
  };
  err.code = '08006';
  return err;
}

describe('T4.5.1 — Correcciones finales y validación de aprendizaje', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('1. revokeAliasCandidate revoca idempotentemente, conserva evidencias y excluye del índice local', async () => {
    const db = await createMigratedDb();
    cleanups.push(() => db.close());

    const repo = new AnswerLearningRepository(db);
    const p1 = await seedPlayer(db, 'rev1');
    const p2 = await seedPlayer(db, 'rev2');
    const p3 = await seedPlayer(db, 'rev3');

    await repo.persistBatch([
      {
        kind: 'alias',
        topicId: 'one-piece',
        canonicalId: 'monkey-d-luffy',
        canonicalName: 'Monkey D. Luffy',
        aliasRaw: 'SombreroPajaX',
        aliasNormalized: 'sombreropajax',
        confidence: 0.95,
        modelName: 'gemini-2.5-flash',
        source: 'gemini',
        accountPlayerId: p1,
        verifiedMatchKey: 'm-1',
        hasCuratedCollision: false,
      },
      {
        kind: 'alias',
        topicId: 'one-piece',
        canonicalId: 'monkey-d-luffy',
        canonicalName: 'Monkey D. Luffy',
        aliasRaw: 'SombreroPajaX',
        aliasNormalized: 'sombreropajax',
        confidence: 0.94,
        modelName: 'gemini-2.5-flash',
        source: 'gemini',
        accountPlayerId: p2,
        verifiedMatchKey: 'm-2',
        hasCuratedCollision: false,
      },
      {
        kind: 'alias',
        topicId: 'one-piece',
        canonicalId: 'monkey-d-luffy',
        canonicalName: 'Monkey D. Luffy',
        aliasRaw: 'SombreroPajaX',
        aliasNormalized: 'sombreropajax',
        confidence: 0.96,
        modelName: 'gemini-2.5-flash',
        source: 'gemini',
        accountPlayerId: p3,
        verifiedMatchKey: 'm-3',
        hasCuratedCollision: false,
      },
      {
        kind: 'alias',
        topicId: 'one-piece',
        canonicalId: 'roronoa-zoro',
        canonicalName: 'Roronoa Zoro',
        aliasRaw: 'MarimoZ',
        aliasNormalized: 'marimoz',
        confidence: 0.9,
        modelName: 'gemini-2.5-flash',
        source: 'gemini',
        accountPlayerId: p1,
        verifiedMatchKey: 'm-4',
        hasCuratedCollision: false,
      },
    ]);

    const index = new ApprovedAliasIndex(repo, { autoStartTimer: false });
    await index.refreshNow();

    const onePieceQ = getThematicQuestionPool('one-piece')[0];
    const before = validateAnswerLocally('SombreroPajaX', onePieceQ, [], {
      dynamicAliasesByCanonicalId: index.getAliasesForTopic('one-piece'),
    });
    expect(before?.canonicalId).toBe('monkey-d-luffy');

    const candidates = await repo.listAliasCandidates('one-piece');
    const luffyCand = candidates.find((c) => c.aliasNormalized === 'sombreropajax')!;
    const zoroCand = candidates.find((c) => c.aliasNormalized === 'marimoz')!;
    expect(luffyCand.status).toBe('approved');

    // Revoke target candidate
    const rev1 = await repo.revokeAliasCandidate(luffyCand.id);
    expect(rev1.outcome).toBe('revoked');
    expect(rev1.previousStatus).toBe('approved');
    expect(rev1.status).toBe('revoked');

    // Repeat revocation is idempotent
    const rev2 = await repo.revokeAliasCandidate(luffyCand.id);
    expect(rev2.outcome).toBe('already_revoked');
    expect(rev2.status).toBe('revoked');

    // Non-existent & malformed candidate IDs
    const notFound = await repo.revokeAliasCandidate(crypto.randomUUID());
    expect(notFound.outcome).toBe('not_found');
    const badId = await repo.revokeAliasCandidate('not-a-uuid');
    expect(badId.outcome).toBe('not_found');

    // Historical evidence preserved & other candidate untouched
    const evCount = await db.query<{ c: number }>(
      'SELECT COUNT(*)::int AS c FROM alias_evidence_accounts WHERE candidate_id = $1',
      [luffyCand.id]
    );
    expect(Number(evCount.rows[0]?.c ?? 0)).toBe(3);

    const afterZoro = (await repo.listAliasCandidates('one-piece')).find(
      (c) => c.id === zoroCand.id
    )!;
    expect(afterZoro.status).toBe(zoroCand.status);

    // ApprovedAliasIndex excludes revoked alias after refresh
    await index.refreshNow();
    const after = validateAnswerLocally('SombreroPajaX', onePieceQ, [], {
      dynamicAliasesByCanonicalId: index.getAliasesForTopic('one-piece'),
    });
    expect(after).toBeNull();
  });

  it('2. Colas ante 42P01: pausan reintentos, preservan capacidad, recuperan al crear tablas y manejan caídas transitorias', async () => {
    // 2A. AnswerLearningService 42P01 -> cooldown -> recovery + saturation + graceful shutdown
    let mode: '42P01' | 'transient' | 'ok' = '42P01';
    let persistCalls = 0;
    const mockLearningRepo = {
      persistBatch: async (items: unknown[]) => {
        persistCalls += 1;
        if (mode === '42P01') throw make42P01Error();
        if (mode === 'transient') throw makeTransientError();
        return items.length;
      },
    } as unknown as AnswerLearningRepository;

    const learningSvc = new AnswerLearningService(mockLearningRepo, {
      autoStartTimer: false,
      maxQueueSize: 10,
      maxRetries: 2,
      baseBackoffMs: 10,
      missingTableCooldownMs: 60,
    });
    const onePieceQ = getThematicQuestionPool('one-piece')[0];

    for (let i = 0; i < 3; i += 1) {
      learningSvc.recordGeminiOutcome({
        userAnswer: `variante_${i}`,
        question: onePieceQ,
        isValid: true,
        alreadyUsed: false,
        canonicalAnswer: 'Monkey D. Luffy',
        confidence: 0.9,
        modelName: 'gemini-2.5-flash',
        source: 'gemini',
      });
    }

    // Flush 1: hits 42P01 once (no retries!), keeps items pending
    await learningSvc.flushOnce();
    expect(persistCalls).toBe(1);
    expect(learningSvc.getStats().storageStatus).toBe('missing_table');
    expect(learningSvc.getStats().pendingCount).toBe(3);

    // Flush 2 & 3 during cooldown: 0 DB calls!
    await learningSvc.flushOnce();
    await learningSvc.flushOnce();
    expect(persistCalls).toBe(1);

    // Queue saturation during degraded missing_table state
    for (let i = 3; i < 15; i += 1) {
      learningSvc.recordGeminiOutcome({
        userAnswer: `variante_${i}`,
        question: onePieceQ,
        isValid: true,
        alreadyUsed: false,
        canonicalAnswer: 'Monkey D. Luffy',
        confidence: 0.9,
        modelName: 'gemini-2.5-flash',
        source: 'gemini',
      });
    }
    expect(learningSvc.getStats().pendingCount).toBe(10);
    expect(learningSvc.getStats().droppedCount).toBe(5);

    // Wait cooldown, table appears -> recovery!
    await new Promise((r) => setTimeout(r, 75));
    mode = 'ok';
    await learningSvc.flushOnce();
    expect(learningSvc.getStats().storageStatus).toBe('available');
    expect(learningSvc.getStats().pendingCount).toBe(0);
    expect(learningSvc.getStats().savedCount).toBe(10);

    // Transient connection outage -> retries -> degraded_connection -> recovers
    mode = 'transient';
    learningSvc.recordGeminiOutcome({
      userAnswer: 'variante_retry',
      question: onePieceQ,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Monkey D. Luffy',
      confidence: 0.9,
      modelName: 'gemini-2.5-flash',
      source: 'gemini',
    });
    const callsBeforeTransient = persistCalls;
    await learningSvc.flushOnce();
    expect(persistCalls - callsBeforeTransient).toBe(3); // 1 + 2 retries
    expect(learningSvc.getStats().storageStatus).toBe('degraded_connection');
    expect(learningSvc.getStats().failedBatchesCount).toBe(1);

    mode = 'ok';
    learningSvc.recordGeminiOutcome({
      userAnswer: 'variante_recovered',
      question: onePieceQ,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Monkey D. Luffy',
      confidence: 0.9,
      modelName: 'gemini-2.5-flash',
      source: 'gemini',
    });
    await learningSvc.flushOnce();
    expect(learningSvc.getStats().storageStatus).toBe('available');

    // Graceful shutdown while 42P01 with pending events completes fast
    mode = '42P01';
    learningSvc.recordGeminiOutcome({
      userAnswer: 'variante_shutdown',
      question: onePieceQ,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Monkey D. Luffy',
      confidence: 0.9,
      modelName: 'gemini-2.5-flash',
      source: 'gemini',
    });
    const startMs = Date.now();
    await learningSvc.flushAndStop(500);
    expect(Date.now() - startMs).toBeLessThan(250);

    // 2B. QuestionAnalyticsService & AiQuestionBankService also honor 42P01 backoff and recovery
    let analyticsMode: '42P01' | 'ok' = '42P01';
    let analyticsCalls = 0;
    const analyticsSvc = new QuestionAnalyticsService(
      {
        persistBatch: async (items: unknown[]) => {
          analyticsCalls += 1;
          if (analyticsMode === '42P01') throw make42P01Error();
          return items.length;
        },
      } as unknown as QuestionAnalyticsRepository,
      { autoStartTimer: false, maxRetries: 2, baseBackoffMs: 10, missingTableCooldownMs: 60 }
    );
    analyticsSvc.recordPlayerQuestion({
      eventId: 'evt-42p01-1',
      question: onePieceQ,
      floor: 1,
      trustLevel: 'server_verified',
      resolution: 'solved',
      attempts: 1,
      solveTimeMs: 1000,
      canonicalId: 'monkey-d-luffy',
    });
    await analyticsSvc.flushOnce();
    await analyticsSvc.flushOnce();
    expect(analyticsCalls).toBe(1);
    expect(analyticsSvc.getStats().storageStatus).toBe('missing_table');
    await new Promise((r) => setTimeout(r, 75));
    analyticsMode = 'ok';
    await analyticsSvc.flushOnce();
    expect(analyticsSvc.getStats().storageStatus).toBe('available');
    expect(analyticsSvc.getStats().savedCount).toBe(1);

    let bankMode: '42P01' | 'ok' = '42P01';
    let bankCalls = 0;
    const bankSvc = new AiQuestionBankService(
      {
        recordUsageAndEvaluatePromotion: async () => {
          bankCalls += 1;
          if (bankMode === '42P01') throw make42P01Error();
          return { status: 'candidate', promoted: false };
        },
      } as unknown as AiQuestionBankRepository,
      { autoStartTimer: false, maxRetries: 2, baseBackoffMs: 10, missingTableCooldownMs: 60 }
    );
    bankSvc.enqueueUsage({
      topicId: 'naruto',
      questionKey: 'key-12345678',
      verifiedMatchObserved: true,
    });
    await bankSvc.flushOnce();
    await bankSvc.flushOnce();
    expect(bankCalls).toBe(1);
    expect(bankSvc.getStats().storageStatus).toBe('missing_table');
    await new Promise((r) => setTimeout(r, 75));
    bankMode = 'ok';
    await bankSvc.flushOnce();
    expect(bankSvc.getStats().storageStatus).toBe('available');
    expect(bankSvc.getStats().pendingCount).toBe(0);
  });

  it('3. Contabilización única de preguntas del banco IA en partidas verificadas', async () => {
    const db = await createMigratedDb();
    cleanups.push(() => db.close());

    const bankRepo = new AiQuestionBankRepository(db);
    const prompt = 'Nombra un miembro del trío original de Sannin entrenado por Hiruzen Sarutobi.';
    const saved = await bankRepo.saveCandidateQuestion({
      topicId: 'naruto',
      prompt,
      difficultyTag: 'dificil',
      minFloor: 8,
      mostObviousAnswer: 'Jiraiya',
      mostObviousCanonicalId: 'jiraiya',
      knownAnswers: [
        { canonicalId: 'jiraiya', canonicalName: 'Jiraiya', aliases: ['Ero-sennin'] },
        { canonicalId: 'tsunade', canonicalName: 'Tsunade', aliases: ['Lady Tsunade'] },
        { canonicalId: 'orochimaru', canonicalName: 'Orochimaru', aliases: ['Orochimaru'] },
      ],
      canonEvidence: { source: 'anime-canon', confidence: '0.95' },
      thematicTags: ['sannin'],
      referenceNotes: '',
      modelGenerator: 'gemini-2.5-flash',
      modelAuditor: 'gemini-2.5-flash',
      auditSummary: 'verified',
    });
    expect(saved.inserted).toBe(true);
    const questionKey = buildStableQuestionKey('naruto', prompt);

    const app = await createAnimeTowerServer({
      database: db,
      roomManagerOptions: { useAi: true },
    });
    cleanups.push(() => app.close());

    await app.aiQuestionBankIndex.refreshNow();

    // 1) Prefetch via roomManager's generateInfiniteNext does NOT count usage
    const prefetched = await (
      app.roomManager as unknown as {
        options: {
          generateInfiniteNext: (params: {
            topicId: string;
            startLevel: number;
            count: number;
            usedAnswers: unknown[];
          }) => Promise<{ questions: Array<{ id: string; topicId: string; prompt: string }> }>;
        };
      }
    ).options.generateInfiniteNext({
      topicId: 'naruto',
      startLevel: 8,
      count: 1,
      usedAnswers: [],
    });
    expect(prefetched.questions[0]?.id).toContain('-inf-bank-');
    await app.aiQuestionBankService.flushOnce();

    const rowAfterPrefetch = await db.query<{ usage_count: number; verified_matches_count: number }>(
      'SELECT usage_count, verified_matches_count FROM ai_generated_questions WHERE id = $1',
      [saved.id]
    );
    expect(Number(rowAfterPrefetch.rows[0].usage_count)).toBe(0);
    expect(Number(rowAfterPrefetch.rows[0].verified_matches_count)).toBe(0);

    // 2) Presentation in Match 1 (retransmission, reconnection, extra player attempt in same match) -> 1 usage
    const onPlayerQuestion = (
      app.roomManager as unknown as {
        options: { onPlayerQuestion: (e: unknown) => void };
      }
    ).options.onPlayerQuestion;

    const bankQ = prefetched.questions[0];
    onPlayerQuestion({
      eventId: 'vs:online:room1:s0:m1:r8:p1',
      question: bankQ,
      floor: 8,
      trustLevel: 'server_verified',
      resolution: 'solved',
      attempts: 2,
      solveTimeMs: 3200,
      canonicalId: 'sasuke-uchiha',
    });
    // Second player in same match + duplicate/reconnect retransmission
    onPlayerQuestion({
      eventId: 'vs:online:room1:s0:m1:r8:p2',
      question: bankQ,
      floor: 8,
      trustLevel: 'server_verified',
      resolution: 'failed',
      attempts: 1,
      solveTimeMs: null,
      canonicalId: null,
    });
    onPlayerQuestion({
      eventId: 'vs:online:room1:s0:m1:r8:p1',
      question: bankQ,
      floor: 8,
      trustLevel: 'server_verified',
      resolution: 'solved',
      attempts: 2,
      solveTimeMs: 3200,
      canonicalId: 'sasuke-uchiha',
    });

    await app.aiQuestionBankService.flushOnce();
    const rowAfterMatch1 = await db.query<{ usage_count: number; verified_matches_count: number }>(
      'SELECT usage_count, verified_matches_count FROM ai_generated_questions WHERE id = $1',
      [saved.id]
    );
    expect(Number(rowAfterMatch1.rows[0].usage_count)).toBe(1);
    expect(Number(rowAfterMatch1.rows[0].verified_matches_count)).toBe(1);

    // 3) Same question presented in Match 2 -> increments to 2 verified exposures/matches
    onPlayerQuestion({
      eventId: 'sv:room2:m2:r8:f8:p9:turn',
      question: bankQ,
      floor: 8,
      trustLevel: 'server_verified',
      resolution: 'solved',
      attempts: 1,
      solveTimeMs: 2100,
      canonicalId: 'suigetsu-hozuki',
    });
    await app.aiQuestionBankService.flushOnce();

    const rowAfterMatch2 = await db.query<{ usage_count: number; verified_matches_count: number }>(
      'SELECT usage_count, verified_matches_count FROM ai_generated_questions WHERE id = $1',
      [saved.id]
    );
    expect(Number(rowAfterMatch2.rows[0].usage_count)).toBe(2);
    expect(Number(rowAfterMatch2.rows[0].verified_matches_count)).toBe(2);
    expect(questionKey.length).toBeGreaterThanOrEqual(8);
  });
});
