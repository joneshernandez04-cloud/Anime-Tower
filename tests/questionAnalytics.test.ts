import { afterEach, describe, expect, it } from 'vitest';
import { getThematicQuestionPool } from '../src/game/questionBank.ts';
import type { TowerQuestion } from '../src/game/types.ts';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { QuestionAnalyticsRepository } from '../src/server/db/questionAnalyticsRepository.ts';
import type { DbQueryExecutor } from '../src/server/db/types.ts';
import {
  isKnownCuratedQuestion,
  QuestionAnalyticsService,
} from '../src/server/questionAnalyticsService.ts';
import { VersusMatchEngine } from '../src/server/versusMatchEngine.ts';
import { createMigratedTestDb, PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

function getNarutoQuestion(level = 1): TowerQuestion {
  const pool = getThematicQuestionPool('naruto');
  const q = pool.find((item) => item.knownAnswers.length >= 4) ?? pool[0];
  return { ...q, level };
}

function getOnePieceQuestion(level = 1): TowerQuestion {
  const pool = getThematicQuestionPool('one-piece');
  const q = pool.find((item) => item.knownAnswers.length >= 4) ?? pool[0];
  return { ...q, level };
}

describe('T4.3 — Sistema de estadísticas y aprendizaje de preguntas', () => {
  const dbsToClose: PgliteTestDatabase[] = [];

  afterEach(async () => {
    while (dbsToClose.length > 0) {
      const db = dbsToClose.pop();
      if (db) await db.close();
    }
  });

  it('1, 2, 3 y 4. Registra aciertos, errores, sin respuesta y agrega tiempos correctamente', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new QuestionAnalyticsRepository(db);
    const service = new QuestionAnalyticsService(repo, { autoStartTimer: false });
    const q = getNarutoQuestion(2);

    service.recordQuestionOutcome({
      eventId: 'ev-1',
      question: q,
      floor: 2,
      trustLevel: 'server_verified',
      outcome: 'correct',
      canonicalId: 'naruto-uzumaki',
      responseTimeMs: 4000,
    });
    service.recordQuestionOutcome({
      eventId: 'ev-2',
      question: q,
      floor: 2,
      trustLevel: 'server_verified',
      outcome: 'wrong',
      responseTimeMs: 8000,
    });
    service.recordQuestionOutcome({
      eventId: 'ev-3',
      question: q,
      floor: 2,
      trustLevel: 'server_verified',
      outcome: 'no_response',
      responseTimeMs: null,
    });

    await service.flushOnce();
    const summaries = await repo.getQuestionDifficultySummaries({
      topicId: 'naruto',
      trustLevel: 'server_verified',
    });

    expect(summaries).toHaveLength(1);
    expect(summaries[0].attemptsCount).toBe(3);
    expect(summaries[0].correctCount).toBe(1);
    expect(summaries[0].wrongCount).toBe(1);
    expect(summaries[0].noResponseCount).toBe(1);
    expect(summaries[0].avgResponseTimeMs).toBe(6000); // (4000 + 8000) / 2
    expect(summaries[0].correctRate).toBeCloseTo(0.3333, 3);
  });

  it('5 y 6. Diferencia temáticas distintas y origen local vs gemini_live', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new QuestionAnalyticsRepository(db);
    const service = new QuestionAnalyticsService(repo, { autoStartTimer: false });

    const narutoLocal = getNarutoQuestion(3);
    const onePieceLocal = getOnePieceQuestion(3);
    const narutoGemini: TowerQuestion = {
      ...narutoLocal,
      id: 'naruto-inf-ai-8-1700000000',
      level: 8,
      prompt: 'Menciona un miembro de Taka formado por Sasuke.',
    };

    service.recordQuestionOutcome({
      eventId: 'sep-1',
      question: narutoLocal,
      floor: 3,
      trustLevel: 'server_verified',
      outcome: 'correct',
      canonicalId: 'naruto-uzumaki',
      responseTimeMs: 3000,
    });
    service.recordQuestionOutcome({
      eventId: 'sep-2',
      question: onePieceLocal,
      floor: 3,
      trustLevel: 'server_verified',
      outcome: 'correct',
      canonicalId: 'monkey-d-luffy',
      responseTimeMs: 3500,
    });
    service.recordQuestionOutcome({
      eventId: 'sep-3',
      question: narutoGemini,
      floor: 8,
      trustLevel: 'server_verified',
      outcome: 'wrong',
      responseTimeMs: 9000,
    });

    await service.flushOnce();

    const narutoStats = await repo.getQuestionDifficultySummaries({ topicId: 'naruto' });
    const opStats = await repo.getQuestionDifficultySummaries({ topicId: 'one-piece' });
    expect(narutoStats).toHaveLength(2);
    expect(opStats).toHaveLength(1);
    expect(narutoStats.find((s) => s.floor === 3)?.questionOrigin).toBe('local');
    expect(narutoStats.find((s) => s.floor === 8)?.questionOrigin).toBe('gemini_live');
  });

  it('7 y 8. Analiza individualmente los 7 pisos iniciales y acumula respuestas canónicas frecuentes', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new QuestionAnalyticsRepository(db);
    const service = new QuestionAnalyticsService(repo, { autoStartTimer: false });
    const pool = getThematicQuestionPool('naruto').slice(0, 7);

    for (let i = 0; i < pool.length; i += 1) {
      const floor = i + 1;
      const q = { ...pool[i], level: floor };
      service.recordQuestionOutcome({
        eventId: `f7-${floor}-a`,
        question: q,
        floor,
        trustLevel: 'server_verified',
        outcome: 'correct',
        canonicalId: q.knownAnswers[0]?.canonicalId ?? 'naruto-uzumaki',
        responseTimeMs: 2500 + floor * 200,
      });
      service.recordQuestionOutcome({
        eventId: `f7-${floor}-b`,
        question: q,
        floor,
        trustLevel: 'server_verified',
        outcome: 'correct',
        canonicalId: q.knownAnswers[0]?.canonicalId ?? 'naruto-uzumaki',
        responseTimeMs: 3000 + floor * 200,
      });
      service.recordPlayerQuestion({
        eventId: `f7-pq-${floor}-a`,
        question: q,
        floor,
        trustLevel: 'server_verified',
        resolution: 'solved',
        attempts: 1,
        solveTimeMs: 2500 + floor * 200,
        canonicalId: q.knownAnswers[0]?.canonicalId ?? 'naruto-uzumaki',
      });
      service.recordPlayerQuestion({
        eventId: `f7-pq-${floor}-b`,
        question: q,
        floor,
        trustLevel: 'server_verified',
        resolution: 'solved',
        attempts: 1,
        solveTimeMs: 3000 + floor * 200,
        canonicalId: q.knownAnswers[0]?.canonicalId ?? 'naruto-uzumaki',
      });
    }

    await service.flushOnce();
    const initial7 = await repo.getInitialSevenFloorsReport('naruto', 'server_verified');
    expect(initial7).toHaveLength(7);
    expect(initial7.map((s) => s.floor).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(initial7[0].topAnswers[0].usageCount).toBe(2);
    expect(initial7[0].topAnswerShare).toBe(1);
  });

  it('9 y 10. Eventos duplicados y reconexiones no incrementan dos veces los contadores', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new QuestionAnalyticsRepository(db);
    const service = new QuestionAnalyticsService(repo, { autoStartTimer: false });
    const q = getNarutoQuestion(1);

    // Same eventId in same queue batch AND in a subsequent flush
    service.recordQuestionOutcome({
      eventId: 'dup-event-1',
      question: q,
      floor: 1,
      trustLevel: 'server_verified',
      outcome: 'correct',
      canonicalId: 'naruto-uzumaki',
      responseTimeMs: 3000,
    });
    service.recordQuestionOutcome({
      eventId: 'dup-event-1',
      question: q,
      floor: 1,
      trustLevel: 'server_verified',
      outcome: 'correct',
      canonicalId: 'naruto-uzumaki',
      responseTimeMs: 3000,
    });
    await service.flushOnce();

    service.recordQuestionOutcome({
      eventId: 'dup-event-1',
      question: q,
      floor: 1,
      trustLevel: 'server_verified',
      outcome: 'correct',
      canonicalId: 'naruto-uzumaki',
      responseTimeMs: 3000,
    });
    await service.flushOnce();

    const stats = await repo.getQuestionDifficultySummaries({ topicId: 'naruto' });
    expect(stats).toHaveLength(1);
    expect(stats[0].attemptsCount).toBe(1);
    expect(stats[0].correctCount).toBe(1);
  });

  it('11 y 12. Separa baja confianza de verificados y bloquea preguntas fabricadas en HTTP', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new QuestionAnalyticsRepository(db);
    const service = new QuestionAnalyticsService(repo, { autoStartTimer: false });
    const q = getNarutoQuestion(1);

    service.recordQuestionOutcome({
      eventId: 'trust-sv',
      question: q,
      floor: 1,
      trustLevel: 'server_verified',
      outcome: 'correct',
      canonicalId: 'naruto-uzumaki',
      responseTimeMs: 2500,
    });
    service.recordQuestionOutcome({
      eventId: 'trust-low',
      question: q,
      floor: 1,
      trustLevel: 'low_confidence',
      outcome: 'wrong',
      responseTimeMs: null,
    });
    await service.flushOnce();

    const svStats = await repo.getQuestionDifficultySummaries({
      topicId: 'naruto',
      trustLevel: 'server_verified',
    });
    const lowStats = await repo.getQuestionDifficultySummaries({
      topicId: 'naruto',
      trustLevel: 'low_confidence',
    });

    expect(svStats).toHaveLength(1);
    expect(svStats[0].correctCount).toBe(1);
    expect(svStats[0].wrongCount).toBe(0);

    expect(lowStats).toHaveLength(1);
    expect(lowStats[0].wrongCount).toBe(1);
    expect(lowStats[0].correctCount).toBe(0);

    // Client-fabricated prompt is rejected by curated verification
    expect(isKnownCuratedQuestion('naruto', 'Pregunta inventada por cliente malicioso')).toBe(false);
    expect(isKnownCuratedQuestion('naruto', q.prompt)).toBe(true);
  });

  it('13, 14 y 15. Saturación de cola, caída de PostgreSQL y reintentos no rompen ni duplican', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    let failOnce = true;

    const flakyDb: DbQueryExecutor = {
      driverName: 'pglite',
      isConfigured: () => true,
      ping: () => db.ping(),
      close: () => db.close(),
      query: (sql, params) => db.query(sql, params),
      withTransaction: async (fn) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('ECONNREFUSED simulated DB outage');
        }
        return db.withTransaction(fn);
      },
    };

    const repo = new QuestionAnalyticsRepository(flakyDb);
    const service = new QuestionAnalyticsService(repo, {
      maxQueueSize: 10,
      maxRetries: 2,
      baseBackoffMs: 10,
      autoStartTimer: false,
    });
    const q = getNarutoQuestion(1);

    for (let i = 0; i < 15; i += 1) {
      service.recordQuestionOutcome({
        eventId: `sat-${i}`,
        question: q,
        floor: 1,
        trustLevel: 'server_verified',
        outcome: 'correct',
        canonicalId: 'naruto-uzumaki',
        responseTimeMs: 1000,
      });
    }

    expect(service.getStats().pendingCount).toBe(10);
    expect(service.getStats().droppedCount).toBe(5);

    // Retry recovers cleanly without duplicating
    await service.flushOnce();
    const stats = await repo.getQuestionDifficultySummaries({ topicId: 'naruto' });
    expect(stats[0].attemptsCount).toBe(10);
  });

  it('16 y 17. Apagado del servidor vacía la cola y no almacena información personal', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const q = getNarutoQuestion(1);

    const server = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: false,
      reconcileOrphanedRooms: false,
    });

    server.questionAnalyticsService.recordQuestionOutcome({
      eventId: 'shutdown-qa-1',
      question: q,
      floor: 1,
      trustLevel: 'server_verified',
      outcome: 'correct',
      canonicalId: 'naruto-uzumaki',
      responseTimeMs: 3200,
    });

    expect(server.questionAnalyticsService.getStats().pendingCount).toBe(1);
    await server.close();
    expect(server.questionAnalyticsService.getStats().pendingCount).toBe(0);

    const repo = new QuestionAnalyticsRepository(db);
    const summaries = await repo.getQuestionDifficultySummaries({ topicId: 'naruto' });
    expect(summaries).toHaveLength(1);
    expect(summaries[0].attemptsCount).toBe(1);

    // Verify no PII columns exist in analytics tables
    const cols = await db.query<{ column_name: string }>(
      `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name IN ('question_performance_stats', 'question_answer_patterns', 'question_analytics_dedup')
      `
    );
    const colNames = cols.rows.map((c) => c.column_name);
    expect(colNames).not.toContain('player_id');
    expect(colNames).not.toContain('ip_address');
    expect(colNames).not.toContain('email');
  });

  it('Integración multijugador en VersusMatchEngine registra acierto, fallo y no_response con tiempos del servidor', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new QuestionAnalyticsRepository(db);
    const service = new QuestionAnalyticsService(repo, { autoStartTimer: false });

    const engine = new VersusMatchEngine({
      topicId: 'naruto',
      topicName: 'Naruto',
      useAi: false,
      introDurationMs: 0,
      roundDurationMs: 350,
      revealDurationMs: 50,
      matchKey: 'test-room:s0',
      onQuestionAnalytics: (ev) => service.recordQuestionOutcome(ev),
      validateAnswer: async () => ({
        isValid: true,
        canonicalAnswer: 'Naruto Uzumaki',
        canonicalId: 'naruto-uzumaki',
        confidence: 0.95,
        reason: 'ok',
        alreadyUsed: false,
        source: 'gemini' as const,
      }),
      callbacks: {
        onPrivatePlayerMessage: () => undefined,
        onStateChanged: () => undefined,
        onMatchFinished: () => undefined,
        onKickNonRematchPlayers: () => undefined,
        onHostChanged: () => undefined,
        onReturnToLobby: () => undefined,
        onRoomClosed: () => undefined,
      },
    });

    const started = engine.startMatch(
      [
        {
          id: 'p1',
          slot: 0,
          name: 'P1',
          avatarId: 'classic_climber',
          isHost: true,
          connected: true,
          accountPlayerId: null,
          wins: 0,
        },
        {
          id: 'p2',
          slot: 1,
          name: 'P2',
          avatarId: 'classic_climber',
          isHost: false,
          connected: true,
          accountPlayerId: null,
          wins: 0,
        },
      ],
      'naruto',
      'Naruto'
    );
    expect(started).toBe(true);

    // p1 answers (accepted via server-side validator), p2 never responds until round expires
    await engine.submitAnswer('p1', engine.getRoundId(), 'Respuesta Zeta Desconocida');
    await new Promise((r) => setTimeout(r, 900));
    engine.dispose();

    await service.flushOnce();
    const summaries = await repo.getQuestionDifficultySummaries({
      topicId: 'naruto',
      trustLevel: 'server_verified',
    });
    expect(summaries).toHaveLength(1);
    expect(summaries[0].correctCount).toBe(1);
    expect(summaries[0].noResponseCount).toBe(1);
    expect(summaries[0].attemptsCount).toBe(2);
    expect(summaries[0].avgResponseTimeMs).not.toBeNull();
  });
});
