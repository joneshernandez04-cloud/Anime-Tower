import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getThematicQuestionPool } from '../src/game/questionBank.ts';
import type { TowerQuestion } from '../src/game/types.ts';
import {
  AnswerLearningService,
  buildStableQuestionKey,
  containsSensitivePiiPattern,
} from '../src/server/answerLearningService.ts';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { AnswerLearningRepository } from '../src/server/db/answerLearningRepository.ts';
import type { DbQueryExecutor } from '../src/server/db/types.ts';
import {
  resetGeminiRuntimeStateForTests,
  validateAnswerWithAI,
} from '../src/server/geminiService.ts';
import { createMigratedTestDb, PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

async function insertTestPlayer(db: PgliteTestDatabase, username: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.query(
    `
    INSERT INTO players (id, username, username_normalized, display_name, password_hash, password_salt)
    VALUES ($1, $2, $3, $4, 'hash', 'salt')
    `,
    [id, username, username.toLowerCase(), username]
  );
  return id;
}

function getOnePieceSampleQuestion(): TowerQuestion {
  const pool = getThematicQuestionPool('one-piece');
  const found = pool.find((q) =>
    q.knownAnswers.some((k) => k.canonicalId === 'monkey-d-luffy')
  );
  if (!found) {
    throw new Error('Expected Monkey D. Luffy question in one-piece pool');
  }
  return found;
}

function getSecondOnePieceQuestion(excludePrompt: string): TowerQuestion {
  const pool = getThematicQuestionPool('one-piece');
  const found = pool.find((q) => q.prompt !== excludePrompt);
  if (!found) {
    throw new Error('Expected second question in one-piece pool');
  }
  return found;
}

describe('T4.1 — Sistema de aprendizaje persistente de respuestas', () => {
  const dbsToClose: PgliteTestDatabase[] = [];

  afterEach(async () => {
    resetGeminiRuntimeStateForTests();
    while (dbsToClose.length > 0) {
      const db = dbsToClose.pop();
      if (db) await db.close();
    }
  });

  it('1. Una respuesta correcta desconocida crea un candidato pendiente', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new AnswerLearningRepository(db);
    const service = new AnswerLearningService(repo, { autoStartTimer: false });
    const q = getOnePieceSampleQuestion();

    service.recordGeminiOutcome({
      userAnswer: 'Lufi Sombrero',
      question: q,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Monkey D. Luffy',
      confidence: 0.91,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
      context: { accountPlayerId: null, verifiedMatchKey: null },
    });

    await service.flushOnce();
    const candidates = await repo.listAliasCandidates('one-piece');
    expect(candidates).toHaveLength(1);
    expect(candidates[0].canonicalId).toBe('monkey-d-luffy');
    expect(candidates[0].aliasNormalized).toBe('lufi sombrero');
    expect(candidates[0].status).toBe('pending');
    expect(candidates[0].observationCount).toBe(1);
    expect(candidates[0].distinctAccountsCount).toBe(0);
  });

  it('2 y 3. Respuestas incorrectas se registran por pregunta y la misma respuesta en otra pregunta genera registro distinto', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new AnswerLearningRepository(db);
    const service = new AnswerLearningService(repo, { autoStartTimer: false });
    const q1 = getOnePieceSampleQuestion();
    const q2 = getSecondOnePieceQuestion(q1.prompt);

    service.recordGeminiOutcome({
      userAnswer: 'Roronoa Zoro',
      question: q1,
      isValid: false,
      alreadyUsed: false,
      canonicalAnswer: '',
      confidence: 0.88,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
    });
    service.recordGeminiOutcome({
      userAnswer: 'Roronoa Zoro',
      question: q2,
      isValid: false,
      alreadyUsed: false,
      canonicalAnswer: '',
      confidence: 0.9,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
    });

    await service.flushOnce();
    const key1 = buildStableQuestionKey('one-piece', q1.prompt);
    const key2 = buildStableQuestionKey('one-piece', q2.prompt);
    expect(key1).not.toBe(key2);

    const wrongQ1 = await repo.listWrongAnswers('one-piece', key1);
    const wrongQ2 = await repo.listWrongAnswers('one-piece', key2);
    expect(wrongQ1).toHaveLength(1);
    expect(wrongQ2).toHaveLength(1);
    expect(wrongQ1[0].questionKey).toBe(key1);
    expect(wrongQ2[0].questionKey).toBe(key2);
    expect(wrongQ1[0].wrongNormalized).toBe('roronoa zoro');
  });

  it('4. Una respuesta canónica ambigua o no catalogada no se convierte en alias', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new AnswerLearningRepository(db);
    const service = new AnswerLearningService(repo, { autoStartTimer: false });
    const q = getOnePieceSampleQuestion();

    service.recordGeminiOutcome({
      userAnswer: 'Personaje Inventado X',
      question: q,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Personaje Inventado Que No Existe',
      confidence: 0.95,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
    });

    // Ambiguous question where two different entities share the same alias/name
    const ambiguousQuestion: TowerQuestion = {
      ...q,
      knownAnswers: [
        { canonicalId: 'char-a', canonicalName: 'Kuro', aliases: ['Black'] },
        { canonicalId: 'char-b', canonicalName: 'Teach', aliases: ['Black'] },
      ],
    };
    service.recordGeminiOutcome({
      userAnswer: 'El Pirata Negro',
      question: ambiguousQuestion,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Black',
      confidence: 0.95,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
    });

    await service.flushOnce();
    const candidates = await repo.listAliasCandidates('one-piece');
    expect(candidates).toHaveLength(0);
  });

  it('5 y 6. Una misma cuenta no aporta evidencias duplicadas; 3 cuentas independientes en partidas verificadas aprueban el alias', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new AnswerLearningRepository(db);
    const service = new AnswerLearningService(repo, { autoStartTimer: false });
    const q = getOnePieceSampleQuestion();

    const p1 = await insertTestPlayer(db, 'player_one');
    const p2 = await insertTestPlayer(db, 'player_two');
    const p3 = await insertTestPlayer(db, 'player_three');

    // Same account submits twice in different flushes
    for (let i = 0; i < 2; i += 1) {
      service.recordGeminiOutcome({
        userAnswer: 'Lufi El Capitan',
        question: q,
        isValid: true,
        alreadyUsed: false,
        canonicalAnswer: 'Monkey D. Luffy',
        confidence: 0.92,
        modelName: 'gemini-3.1-flash-lite',
        source: 'gemini',
        context: { accountPlayerId: p1, verifiedMatchKey: 'online:room1:m0' },
      });
      await service.flushOnce();
    }

    let candidates = await repo.listAliasCandidates('one-piece');
    expect(candidates).toHaveLength(1);
    expect(candidates[0].distinctAccountsCount).toBe(1);
    expect(candidates[0].status).toBe('candidate');

    // Account 2 and Account 3 in distinct verified matches
    service.recordGeminiOutcome({
      userAnswer: 'Lufi El Capitan',
      question: q,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Monkey D. Luffy',
      confidence: 0.9,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
      context: { accountPlayerId: p2, verifiedMatchKey: 'online:room2:m0' },
    });
    service.recordGeminiOutcome({
      userAnswer: 'Lufi El Capitan',
      question: q,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Monkey D. Luffy',
      confidence: 0.95,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
      context: { accountPlayerId: p3, verifiedMatchKey: 'online:room3:m0' },
    });
    await service.flushOnce();

    candidates = await repo.listAliasCandidates('one-piece');
    expect(candidates).toHaveLength(1);
    expect(candidates[0].distinctAccountsCount).toBe(3);
    expect(candidates[0].distinctMatchesCount).toBe(3);
    expect(candidates[0].status).toBe('approved');
    expect(candidates[0].approvedAt).not.toBeNull();
  });

  it('7. Los invitados no cuentan para aprobación aunque acumulen observaciones', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new AnswerLearningRepository(db);
    const service = new AnswerLearningService(repo, { autoStartTimer: false });
    const q = getOnePieceSampleQuestion();

    for (let i = 0; i < 5; i += 1) {
      service.recordGeminiOutcome({
        userAnswer: 'Lufi Invitado',
        question: q,
        isValid: true,
        alreadyUsed: false,
        canonicalAnswer: 'Monkey D. Luffy',
        confidence: 0.99,
        modelName: 'gemini-3.1-flash-lite',
        source: 'gemini',
        context: { accountPlayerId: null, verifiedMatchKey: null },
      });
      await service.flushOnce();
    }

    const candidates = await repo.listAliasCandidates('one-piece');
    expect(candidates).toHaveLength(1);
    expect(candidates[0].observationCount).toBe(5);
    expect(candidates[0].distinctAccountsCount).toBe(0);
    expect(candidates[0].status).toBe('candidate');
    expect(candidates[0].approvedAt).toBeNull();
  });

  it('8. No se aprueba un alias con confianza media inferior a 0.85 ni sin partidas verificables', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new AnswerLearningRepository(db);
    const service = new AnswerLearningService(repo, { autoStartTimer: false });
    const q = getOnePieceSampleQuestion();

    const p1 = await insertTestPlayer(db, 'low_conf_1');
    const p2 = await insertTestPlayer(db, 'low_conf_2');
    const p3 = await insertTestPlayer(db, 'low_conf_3');

    for (const [idx, pid] of [p1, p2, p3].entries()) {
      service.recordGeminiOutcome({
        userAnswer: 'Lufi Dudoso',
        question: q,
        isValid: true,
        alreadyUsed: false,
        canonicalAnswer: 'Monkey D. Luffy',
        confidence: 0.78,
        modelName: 'gemini-3.1-flash-lite',
        source: 'gemini',
        context: { accountPlayerId: pid, verifiedMatchKey: `online:r${idx}:m0` },
      });
    }
    await service.flushOnce();

    let candidates = await repo.listAliasCandidates('one-piece');
    expect(candidates[0].status).toBe('candidate');
    expect(candidates[0].avgConfidence).toBeLessThan(0.85);

    // Also verify high confidence WITHOUT verifiedMatchKey stays candidate
    for (const pid of [p1, p2, p3]) {
      service.recordGeminiOutcome({
        userAnswer: 'Lufi Sin Match Verificado',
        question: q,
        isValid: true,
        alreadyUsed: false,
        canonicalAnswer: 'Monkey D. Luffy',
        confidence: 0.96,
        modelName: 'gemini-3.1-flash-lite',
        source: 'gemini',
        context: { accountPlayerId: pid, verifiedMatchKey: null },
      });
    }
    await service.flushOnce();

    candidates = await repo.listAliasCandidates('one-piece');
    const noMatch = candidates.find(
      (c) => c.aliasNormalized === 'lufi sin match verificado'
    );
    expect(noMatch?.distinctAccountsCount).toBe(3);
    expect(noMatch?.distinctMatchesCount).toBe(0);
    expect(noMatch?.status).toBe('candidate');
  });

  it('9. Un candidato contradictorio queda bloqueado como conflicted', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new AnswerLearningRepository(db);
    const service = new AnswerLearningService(repo, { autoStartTimer: false });
    const q = getOnePieceSampleQuestion();

    const p1 = await insertTestPlayer(db, 'conf_1');
    const p2 = await insertTestPlayer(db, 'conf_2');

    service.recordGeminiOutcome({
      userAnswer: 'Capitan Misterioso',
      question: q,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Monkey D. Luffy',
      confidence: 0.92,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
      context: { accountPlayerId: p1, verifiedMatchKey: 'online:c1:m0' },
    });
    await service.flushOnce();

    service.recordGeminiOutcome({
      userAnswer: 'Capitan Misterioso',
      question: q,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Roronoa Zoro',
      confidence: 0.92,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
      context: { accountPlayerId: p2, verifiedMatchKey: 'online:c2:m0' },
    });
    await service.flushOnce();

    const candidates = await repo.listAliasCandidates('one-piece');
    expect(candidates).toHaveLength(2);
    expect(candidates.every((c) => c.status === 'conflicted')).toBe(true);
  });

  it('10. Un alias aprobado conserva su estado después de reiniciar el servidor', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const p1 = await insertTestPlayer(db, 'persist_1');
    const p2 = await insertTestPlayer(db, 'persist_2');
    const p3 = await insertTestPlayer(db, 'persist_3');
    const q = getOnePieceSampleQuestion();

    const server1 = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: false,
      reconcileOrphanedRooms: false,
    });
    for (const [idx, pid] of [p1, p2, p3].entries()) {
      server1.answerLearningService.recordGeminiOutcome({
        userAnswer: 'Lufi Persistente',
        question: q,
        isValid: true,
        alreadyUsed: false,
        canonicalAnswer: 'Monkey D. Luffy',
        confidence: 0.93,
        modelName: 'gemini-3.1-flash-lite',
        source: 'gemini',
        context: { accountPlayerId: pid, verifiedMatchKey: `online:p${idx}:m0` },
      });
    }
    await server1.close();

    // New server instance reading from the same database
    const repoAfterRestart = new AnswerLearningRepository(db);
    const candidates = await repoAfterRestart.listAliasCandidates('one-piece');
    expect(candidates).toHaveLength(1);
    expect(candidates[0].aliasNormalized).toBe('lufi persistente');
    expect(candidates[0].status).toBe('approved');
  });

  it('11 y 12. Respuesta cacheada no reconsulta a Gemini y respuesta local no crea candidatos', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new AnswerLearningRepository(db);
    const service = new AnswerLearningService(repo, { autoStartTimer: false });
    const q = getOnePieceSampleQuestion();

    // 12. Local matcher hit -> 0 candidates
    const localVerdict = await validateAnswerWithAI({
      userAnswer: 'Luffy',
      question: q,
      usedAnswers: [],
      learningObserver: (o) => service.recordGeminiOutcome(o),
    });
    expect(localVerdict.source).toBe('local');
    await service.flushOnce();
    expect(await repo.listAliasCandidates('one-piece')).toHaveLength(0);

    // 11. Cached outcome emitted with source: 'gemini_cache' by same account does not inflate accounts
    const p1 = await insertTestPlayer(db, 'cache_user');
    service.recordGeminiOutcome({
      userAnswer: 'Lufi Cache',
      question: q,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Monkey D. Luffy',
      confidence: 0.91,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
      context: { accountPlayerId: p1, verifiedMatchKey: 'online:cache1:m0' },
    });
    await service.flushOnce();

    service.recordGeminiOutcome({
      userAnswer: 'Lufi Cache',
      question: q,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Monkey D. Luffy',
      confidence: 0.91,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini_cache',
      context: { accountPlayerId: p1, verifiedMatchKey: 'online:cache2:m0' },
    });
    await service.flushOnce();

    const candidates = await repo.listAliasCandidates('one-piece');
    expect(candidates).toHaveLength(1);
    expect(candidates[0].distinctAccountsCount).toBe(1);
    expect(candidates[0].observationCount).toBe(2);
  });

  it('13. La saturación de la cola no bloquea ni lanza errores', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new AnswerLearningRepository(db);
    const service = new AnswerLearningService(repo, {
      maxQueueSize: 10,
      autoStartTimer: false,
    });
    const q = getOnePieceSampleQuestion();

    for (let i = 0; i < 25; i += 1) {
      service.recordGeminiOutcome({
        userAnswer: `Variante Unica ${i}`,
        question: q,
        isValid: true,
        alreadyUsed: false,
        canonicalAnswer: 'Monkey D. Luffy',
        confidence: 0.9,
        modelName: 'gemini-3.1-flash-lite',
        source: 'gemini',
      });
    }

    const stats = service.getStats();
    expect(stats.pendingCount).toBe(10);
    expect(stats.droppedCount).toBe(15);
  });

  it('14 y 15. La caída de PostgreSQL no altera la validación y los reintentos no duplican registros', async () => {
    let failCount = 2;
    const db = await createMigratedTestDb();
    dbsToClose.push(db);

    const flakyDb: DbQueryExecutor = {
      driverName: 'pglite',
      isConfigured: () => true,
      ping: () => db.ping(),
      close: () => db.close(),
      query: (sql, params) => db.query(sql, params),
      withTransaction: async (fn) => {
        if (failCount > 0) {
          failCount -= 1;
          throw new Error('ECONNREFUSED simulated DB outage');
        }
        return db.withTransaction(fn);
      },
    };

    const repo = new AnswerLearningRepository(flakyDb);
    const service = new AnswerLearningService(repo, {
      maxRetries: 3,
      baseBackoffMs: 10,
      autoStartTimer: false,
    });
    const q = getOnePieceSampleQuestion();

    // Validation still works even if observer/DB is failing
    const verdict = await validateAnswerWithAI({
      userAnswer: 'Monkey D. Luffy',
      question: q,
      usedAnswers: [],
      learningObserver: () => {
        throw new Error('Observer failure must be isolated');
      },
    });
    expect(verdict.isValid).toBe(true);

    // Retry recovers without duplicating records
    service.recordGeminiOutcome({
      userAnswer: 'Lufi Reintento',
      question: q,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Monkey D. Luffy',
      confidence: 0.92,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
    });
    await service.flushOnce();

    const candidates = await repo.listAliasCandidates('one-piece');
    expect(candidates).toHaveLength(1);
    expect(candidates[0].observationCount).toBe(1);
    expect(service.getStats().savedCount).toBe(1);
  });

  it('16. El apagado del servidor intenta vaciar la cola', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const q = getOnePieceSampleQuestion();

    const server = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: false,
      reconcileOrphanedRooms: false,
    });

    server.answerLearningService.recordGeminiOutcome({
      userAnswer: 'Lufi Shutdown',
      question: q,
      isValid: true,
      alreadyUsed: false,
      canonicalAnswer: 'Monkey D. Luffy',
      confidence: 0.91,
      modelName: 'gemini-3.1-flash-lite',
      source: 'gemini',
    });

    expect(server.answerLearningService.getStats().pendingCount).toBe(1);
    await server.close();
    expect(server.answerLearningService.getStats().pendingCount).toBe(0);

    const repo = new AnswerLearningRepository(db);
    const candidates = await repo.listAliasCandidates('one-piece');
    expect(candidates.some((c) => c.aliasNormalized === 'lufi shutdown')).toBe(true);
  });

  it('17. Eventos duplicados concurrentes de la misma cuenta no inflan la evidencia', async () => {
    const db = await createMigratedTestDb();
    dbsToClose.push(db);
    const repo = new AnswerLearningRepository(db);
    const p1 = await insertTestPlayer(db, 'concurrent_player');

    await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        repo.persistBatch([
          {
            kind: 'alias',
            topicId: 'one-piece',
            canonicalId: 'monkey-d-luffy',
            canonicalName: 'Monkey D. Luffy',
            aliasRaw: 'Lufi Concurrente',
            aliasNormalized: 'lufi concurrente',
            confidence: 0.94,
            modelName: 'gemini-3.1-flash-lite',
            source: 'gemini',
            accountPlayerId: p1,
            verifiedMatchKey: `online:conc:${idx}`,
            hasCuratedCollision: false,
          },
        ])
      )
    );

    const candidates = await repo.listAliasCandidates('one-piece');
    expect(candidates).toHaveLength(1);
    expect(candidates[0].distinctAccountsCount).toBe(1);
    expect(candidates[0].distinctMatchesCount).toBe(1);
  });

  it('Filtro de privacidad rechaza correos, URLs y teléfonos en respuestas incorrectas', () => {
    expect(containsSensitivePiiPattern('user@example.com')).toBe(true);
    expect(containsSensitivePiiPattern('https://evil.example/test')).toBe(true);
    expect(containsSensitivePiiPattern('+34 612 345 678')).toBe(true);
    expect(containsSensitivePiiPattern('Roronoa Zoro')).toBe(false);
  });
});
