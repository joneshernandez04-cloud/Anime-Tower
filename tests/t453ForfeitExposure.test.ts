import { PGlite } from '@electric-sql/pglite';
import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { AiQuestionBankRepository } from '../src/server/db/aiQuestionBankRepository.ts';
import { runMigrations } from '../src/server/db/migrator.ts';
import type {
  DbHealthStatus,
  DbQueryExecutor,
  DbQueryResult,
  DbTransactionClient,
} from '../src/server/db/types.ts';
import { buildStableQuestionKey } from '../src/server/answerLearningService.ts';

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

describe('T4.5.3 — Exposiciones del banco IA al rendirse (forfeit) en Survival Online', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('registra exactamente 1 exposición al rendirse con pregunta presentada, sin distorsionar question_performance_stats ni duplicar ante timeout/reconexión', async () => {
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

    const bankQuestion = app.aiQuestionBankIndex.selectCompatibleQuestion({
      topicId: 'naruto',
      targetLevel: 8,
      usedAnswers: [],
      askedQuestions: [],
    })!.question;
    expect(bankQuestion.id).toContain('-inf-bank-');

    const rm = app.roomManager as unknown as {
      rooms: Map<string, Record<string, unknown>>;
      forfeitTurn: (
        params: { code: string; playerId: string; playerToken: string },
        socket: unknown
      ) => boolean;
      resolvePlayerFall: (room: unknown, player: unknown, reason: 'timeout' | 'forfeit') => void;
      options: { onPlayerQuestion: (e: unknown) => void };
    };

    const dummySocket = { send: () => {}, close: () => {}, readyState: 1 } as never;
    const hostPlayer = {
      id: crypto.randomUUID(),
      slot: 1,
      name: 'Player1',
      token: 'tok1',
      socket: dummySocket,
      connected: true,
      alive: true,
      eliminated: false,
      lives: 3,
      score: 0,
      floorsCleared: 0,
      wins: 0,
      towersSurvived: 0,
    };

    // 1) Pregunta NO presentada aún (phase: 'intro', turnStartedAtMs: null) + forfeit -> 0 exposiciones
    const notPresentedRoom = {
      code: 'ROOM0',
      roomId: crypto.randomUUID(),
      mode: 'survival',
      phase: 'intro',
      matchStartedAt: Date.now() - 5000,
      seriesMatchesPlayed: 0,
      roundNumber: 8,
      activeFloorNumber: 8,
      activePlayerId: hostPlayer.id,
      currentTopicId: 'naruto',
      currentTopicName: 'Naruto',
      currentQuestion: bankQuestion,
      turnStartedAtMs: null,
      turnWrongAttempts: 0,
      usedAnswers: [],
      publicUsedAnswers: [],
      floors: [],
      towerHistory: [],
      recentPromptsByTopic: new Map(),
      players: [hostPlayer],
      questionQueue: [bankQuestion],
      spectatorIds: [],
      eliminationCount: 0,
      isValidating: false,
      isTransitioning: false,
      turnTimer: null,
      turnEndsAt: null,
      remainingMsWhileValidating: null,
      introEndsAt: null,
      ascendingLevel: null,
    };
    rm.rooms.set('ROOM0', notPresentedRoom);
    rm.resolvePlayerFall(notPresentedRoom, hostPlayer, 'forfeit');
    await app.aiQuestionBankService.flushOnce();
    await app.questionAnalyticsService.flushOnce();

    const rowAfterUnpresented = await db.query<{ usage_count: number; verified_matches_count: number }>(
      'SELECT usage_count, verified_matches_count FROM ai_generated_questions WHERE id = $1',
      [saved.id]
    );
    expect(Number(rowAfterUnpresented.rows[0].usage_count)).toBe(0);
    expect(Number(rowAfterUnpresented.rows[0].verified_matches_count)).toBe(0);

    // 2) Pregunta SÍ presentada (phase: 'playing', turnStartedAtMs != null) + forfeitTurn -> 1 exposición
    const room1Id = crypto.randomUUID();
    const hostPlayer1 = { ...hostPlayer, lives: 3, eliminated: false, floorsCleared: 0, wins: 0 };
    const presentedRoom = {
      ...notPresentedRoom,
      code: 'ROOM1',
      roomId: room1Id,
      phase: 'playing',
      seriesMatchesPlayed: 1,
      turnStartedAtMs: Date.now() - 1500,
      players: [hostPlayer1],
      floors: [],
      towerHistory: [],
      usedAnswers: [],
      publicUsedAnswers: [],
    };
    rm.rooms.set('ROOM1', presentedRoom);
    const forfeited = rm.forfeitTurn(
      { code: 'ROOM1', playerId: hostPlayer1.id, playerToken: 'tok1' },
      dummySocket
    );
    expect(forfeited).toBe(true);
    await app.aiQuestionBankService.flushOnce();
    await app.questionAnalyticsService.flushOnce();

    // No debe contaminar question_performance_stats con failed ni no_response
    const perfRows = await db.query<{ failed_players_count: number; no_response_players_count: number }>(
      'SELECT failed_players_count, no_response_players_count FROM question_performance_stats WHERE topic_id = $1 AND question_key = $2',
      ['naruto', questionKey]
    );
    expect(perfRows.rows).toHaveLength(0);

    const rowAfterForfeit = await db.query<{ usage_count: number; verified_matches_count: number }>(
      'SELECT usage_count, verified_matches_count FROM ai_generated_questions WHERE id = $1',
      [saved.id]
    );
    expect(Number(rowAfterForfeit.rows[0].usage_count)).toBe(1);
    expect(Number(rowAfterForfeit.rows[0].verified_matches_count)).toBe(1);

    // 3 y 4 y 5) Timeout posterior / resolución ya contabilizada / reconexión en la misma partida -> 0 exposiciones extra
    rm.options.onPlayerQuestion({
      eventId: `sv:${room1Id}:m1:r8:f8:p${hostPlayer1.id}:turn`,
      question: bankQuestion,
      floor: 8,
      trustLevel: 'server_verified',
      resolution: 'no_response',
      attempts: 0,
      solveTimeMs: null,
      canonicalId: null,
    });
    await app.aiQuestionBankService.flushOnce();
    await app.questionAnalyticsService.flushOnce();
    const rowAfterDupes = await db.query<{ usage_count: number; verified_matches_count: number }>(
      'SELECT usage_count, verified_matches_count FROM ai_generated_questions WHERE id = $1',
      [saved.id]
    );
    expect(Number(rowAfterDupes.rows[0].usage_count)).toBe(1);
    expect(Number(rowAfterDupes.rows[0].verified_matches_count)).toBe(1);

    // 6) Misma pregunta presentada en otra partida y abandonada por forfeit -> 2 exposiciones
    const hostPlayer2 = {
      ...hostPlayer,
      id: crypto.randomUUID(),
      slot: 1 as const,
      lives: 3,
      eliminated: false,
      floorsCleared: 0,
      wins: 0,
    };
    const match2Room = {
      ...notPresentedRoom,
      code: 'ROOM2',
      roomId: crypto.randomUUID(),
      phase: 'playing',
      seriesMatchesPlayed: 2,
      activePlayerId: hostPlayer2.id,
      turnStartedAtMs: Date.now() - 1000,
      players: [hostPlayer2],
      floors: [],
      towerHistory: [],
      usedAnswers: [],
      publicUsedAnswers: [],
    };
    rm.rooms.set('ROOM2', match2Room);
    const forfeited2 = rm.forfeitTurn(
      { code: 'ROOM2', playerId: hostPlayer2.id, playerToken: 'tok1' },
      dummySocket
    );
    expect(forfeited2).toBe(true);
    await app.aiQuestionBankService.flushOnce();
    await app.questionAnalyticsService.flushOnce();

    const rowAfterMatch2 = await db.query<{ usage_count: number; verified_matches_count: number }>(
      'SELECT usage_count, verified_matches_count FROM ai_generated_questions WHERE id = $1',
      [saved.id]
    );
    expect(Number(rowAfterMatch2.rows[0].usage_count)).toBe(2);
    expect(Number(rowAfterMatch2.rows[0].verified_matches_count)).toBe(2);
  });
});
