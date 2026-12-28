import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import {
  generateDailyChallengeDefinition,
  generateDailyClassicChallengeDefinition,
} from '../src/server/dailyChallengeQuestionProvider';
import {
  DailyChallengeRepository,
  toPublicChallengeMeta,
} from '../src/server/dailyChallengeRepository';
import { prepareDailyChallengeHorizon } from '../src/server/dailyChallengeScheduler';
import { loadMigrationFiles, runMigrations, splitSqlStatements } from '../src/server/db/migrator';
import type { DbQueryExecutor, DbTransactionClient } from '../src/server/db/types';
import { PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

function wrapPglite(pg: PGlite): DbQueryExecutor {
  const queryFn = async <T = Record<string, unknown>>(text: string, values?: unknown[]) => {
    const res = await pg.query<T>(text, values as never[]);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  };
  return {
    driverName: 'pglite',
    isConfigured: () => true,
    ping: async () => ({ configured: true, status: 'ok', driver: 'pglite', latencyMs: 1 }),
    close: async () => {},
    query: queryFn,
    withTransaction: async <T>(fn: (tx: DbTransactionClient) => Promise<T>) => {
      await pg.exec('BEGIN');
      try {
        const result = await fn({ query: queryFn });
        await pg.exec('COMMIT');
        return result;
      } catch (err) {
        await pg.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

describe('Lote 9 — Backend Reto Diario Clásico y Experto', () => {
  it('genera retos Clásico y Experto deterministas con temáticas distintas en la misma fecha UTC', () => {
    const date = '2026-12-26';
    const exp = generateDailyChallengeDefinition({ challengeDate: date });
    expect(exp.ok).toBe(true);
    if (!exp.ok) return;
    expect(exp.definition.mode).toBe('expert');

    const cls1 = generateDailyClassicChallengeDefinition({
      challengeDate: date,
      excludeTopicId: exp.definition.topicId,
    });
    const cls2 = generateDailyClassicChallengeDefinition({
      challengeDate: date,
      excludeTopicId: exp.definition.topicId,
    });
    expect(cls1.ok).toBe(true);
    expect(cls2.ok).toBe(true);
    if (!cls1.ok || !cls2.ok) return;

    expect(cls1.definition.mode).toBe('classic');
    expect(cls1.definition.topicId).not.toBe(exp.definition.topicId);
    expect(cls1.definition.seedHash).toBe(cls2.definition.seedHash);
    expect(cls1.definition.questions).toHaveLength(7);
    expect(cls1.definition.witnessRouteCanonicalIds).toHaveLength(7);
  });

  it('prepara ambos modos en el scheduler y mantiene intentos, abandonos y rankings completamente separados', async () => {
    const pg = new PGlite();
    try {
      for (const m of loadMigrationFiles()) {
        for (const stmt of splitSqlStatements(m.sql)) {
          await pg.exec(stmt);
        }
      }

      const db = wrapPglite(pg);
      const repo = new DailyChallengeRepository(db);
      const now = new Date('2026-12-26T12:00:00.000Z');
      const today = '2026-12-26';

      const report = await prepareDailyChallengeHorizon({ repo, now, horizonDays: 1 });
      expect(report.failedDates).toHaveLength(0);

      const expert = (await repo.getChallengeByDate(today, 'expert'))!;
      const classic = (await repo.getChallengeByDate(today, 'classic'))!;
      expect(expert).not.toBeNull();
      expect(classic).not.toBeNull();
      expect(expert.mode).toBe('expert');
      expect(classic.mode).toBe('classic');
      expect(classic.topicId).not.toBe(expert.topicId);

      // Meta pública conserva [4,4,3,3,2,2,1] para Experto y usa pool real para Clásico
      expect(toPublicChallengeMeta(expert).maxCanonicalAnswersByFloor).toEqual([4, 4, 3, 3, 2, 2, 1]);
      expect(toPublicChallengeMeta(classic).mode).toBe('classic');
      expect(toPublicChallengeMeta(classic).difficulty).toBe('classic');

      // Crear jugador y participar en AMBOS modos el mismo día UTC
      const playerId = crypto.randomUUID();
      await db.query(
        `INSERT INTO players (id, username, username_normalized, display_name) VALUES ($1, 'dual_player', 'dual_player', 'Dual Player')`,
        [playerId]
      );

      const expStart = await repo.startOrResumeAttempt({
        playerId,
        challenge: expert,
        nowMs: now.getTime(),
      });
      const clsStart = await repo.startOrResumeAttempt({
        playerId,
        challenge: classic,
        nowMs: now.getTime(),
      });
      expect(expStart.outcome).toBe('created');
      expect(clsStart.outcome).toBe('created');
      if (expStart.outcome !== 'created' || clsStart.outcome !== 'created') return;
      expect(expStart.attempt.mode).toBe('expert');
      expect(clsStart.attempt.mode).toBe('classic');

      // Responder piso 1 de Clásico NO afecta piso 1 de Experto
      const clsAnswer = clsStart.question.mostObviousAnswer;
      const clsRes = await repo.submitAttemptAnswer({
        playerId,
        attemptId: clsStart.attempt.id,
        floor: 1,
        answer: clsAnswer,
        nowMs: now.getTime() + 2_000,
      });
      expect(clsRes.verdict).toBe('correct');
      expect(clsRes.attempt?.mode).toBe('classic');
      expect(clsRes.attempt?.floorsCompleted).toBe(1);

      const expCheck = await repo.getPlayerAttemptForDate(playerId, today, now.getTime() + 2_500, 'expert');
      expect(expCheck?.floorsCompleted).toBe(0);
      expect(expCheck?.status).toBe('in_progress');

      // Abandonar Experto NO afecta Clásico
      const expAbandon = await repo.abandonAttempt({
        playerId,
        attemptId: expStart.attempt.id,
        nowMs: now.getTime() + 3_000,
      });
      expect(expAbandon.verdict).toBe('abandoned');
      expect(expAbandon.attempt?.mode).toBe('expert');

      const clsCheck = await repo.getPlayerAttemptForDate(playerId, today, now.getTime() + 3_500, 'classic');
      expect(clsCheck?.status).toBe('in_progress');
      expect(clsCheck?.floorsCompleted).toBe(1);

      // Terminar los pisos restantes de Clásico por timeout en piso 2 -> solo aparece en ranking Clásico
      await repo.getPlayerAttemptForDate(playerId, today, now.getTime() + 60_000, 'classic');
      const classicRanking = await repo.getDailyRanking({ challengeDate: today, mode: 'classic', playerId });
      const expertRanking = await repo.getDailyRanking({ challengeDate: today, mode: 'expert', playerId });
      expect(classicRanking.mode).toBe('classic');
      expect(classicRanking.totalParticipants).toBe(1);
      expect(classicRanking.entries[0].floorsCompleted).toBe(1);
      expect(expertRanking.mode).toBe('expert');
      expect(expertRanking.totalParticipants).toBe(0);
    } finally {
      await pg.close();
    }
  });

  it('expone compatibilidad HTTP dual en Express (/today, /start, /answer y /ranking)', async () => {
    let currentNow = new Date('2026-12-26T12:00:00.000Z');
    const db = new PgliteTestDatabase(new PGlite());
    const repo = new DailyChallengeRepository(db);
    await runMigrations(db);
    await prepareDailyChallengeHorizon({
      repo,
      now: currentNow,
      horizonDays: 1,
    });

    const server = createAnimeTowerServer({
      database: db,
      dailyChallengeGetNow: () => currentNow,
      enableDailyChallengeScheduler: false,
    });
    await new Promise<void>((resolve) =>
      server.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. GET /today sin mode → Experto por defecto
      const todayDefaultRes = await fetch(`${baseUrl}/api/daily-challenge/today`);
      expect(todayDefaultRes.status).toBe(200);
      const todayDefault = await todayDefaultRes.json();
      expect(todayDefault.challenge.mode).toBe('expert');
      expect(todayDefault.challenge.difficulty).toBe('expert');
      expect(todayDefault.challenge.maxCanonicalAnswersByFloor).toEqual([4, 4, 3, 3, 2, 2, 1]);

      // 2. GET /today?mode=expert → mismo reto Experto
      const todayExpertRes = await fetch(`${baseUrl}/api/daily-challenge/today?mode=expert`);
      expect(todayExpertRes.status).toBe(200);
      const todayExpert = await todayExpertRes.json();
      expect(todayExpert.challenge.mode).toBe('expert');
      expect(todayExpert.challenge.topicId).toBe(todayDefault.challenge.topicId);

      // 3. GET /today?mode=classic → reto Clásico con temática distinta
      const todayClassicRes = await fetch(`${baseUrl}/api/daily-challenge/today?mode=classic`);
      expect(todayClassicRes.status).toBe(200);
      const todayClassic = await todayClassicRes.json();
      expect(todayClassic.challenge.mode).toBe('classic');
      expect(todayClassic.challenge.difficulty).toBe('classic');
      expect(todayClassic.challenge.topicId).not.toBe(todayExpert.challenge.topicId);

      // 4. GET /today?mode=invalid → 400 INVALID_MODE
      const todayInvalidRes = await fetch(`${baseUrl}/api/daily-challenge/today?mode=invalid`);
      expect(todayInvalidRes.status).toBe(400);
      const todayInvalid = await todayInvalidRes.json();
      expect(todayInvalid.code).toBe('INVALID_MODE');

      // Registrar usuario de prueba
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'http_dual_player',
          password: 'StrongTestPassword123!',
          displayName: 'HTTP Dual Player',
        }),
      });
      expect(regRes.status).toBe(201);
      const cookie = regRes.headers.get('set-cookie')!.split(';')[0];

      // 5. POST /start sin mode → inicia intento Experto
      const startDefaultRes = await fetch(`${baseUrl}/api/daily-challenge/start`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: cookie, 'Content-Type': 'application/json' },
        body: '{}',
      });
      expect(startDefaultRes.status).toBe(201);
      const startDefault = await startDefaultRes.json();
      expect(startDefault.challenge.mode).toBe('expert');
      expect(startDefault.attempt.mode).toBe('expert');

      // 6. POST /start con mode inválido → 400 INVALID_MODE
      const startInvalidRes = await fetch(`${baseUrl}/api/daily-challenge/start`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'invalid' }),
      });
      expect(startInvalidRes.status).toBe(400);
      expect((await startInvalidRes.json()).code).toBe('INVALID_MODE');

      // 7. POST /start con mode: 'classic' → crea y luego reanuda intento Clásico
      const startClassicRes = await fetch(`${baseUrl}/api/daily-challenge/start`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'classic' }),
      });
      expect(startClassicRes.status).toBe(201);
      const startClassic = await startClassicRes.json();
      expect(startClassic.challenge.mode).toBe('classic');
      expect(startClassic.attempt.mode).toBe('classic');
      expect(startClassic.attempt.attemptId).not.toBe(startDefault.attempt.attemptId);

      const resumeClassicRes = await fetch(`${baseUrl}/api/daily-challenge/start`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'classic' }),
      });
      expect(resumeClassicRes.status).toBe(200);
      const resumeClassic = await resumeClassicRes.json();
      expect(resumeClassic.resumed).toBe(true);
      expect(resumeClassic.attempt.attemptId).toBe(startClassic.attempt.attemptId);
      expect(resumeClassic.attempt.mode).toBe('classic');

      // 8. POST /answer ignora mode manipulado del cliente y usa attempt.mode persistido ('classic')
      const persistedClassic = (await repo.getChallengeByDate('2026-12-26', 'classic'))!;
      const validClassicAnswer = persistedClassic.questions[0].mostObviousAnswer;
      currentNow = new Date(currentNow.getTime() + 2_000);
      const answerRes = await fetch(`${baseUrl}/api/daily-challenge/answer`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attemptId: startClassic.attempt.attemptId,
          floor: 1,
          answer: validClassicAnswer,
          mode: 'expert', // intento de spoofing del cliente
        }),
      });
      expect(answerRes.status).toBe(200);
      const answerBody = await answerRes.json();
      expect(answerBody.verdict).toBe('correct');
      expect(answerBody.attempt.mode).toBe('classic');
      expect(answerBody.attempt.floorsCompleted).toBe(1);

      // Verificar que Experto no avanzó
      const expertCheck = await (
        await fetch(`${baseUrl}/api/daily-challenge/today?mode=expert`, {
          headers: { Cookie: cookie },
        })
      ).json();
      expect(expertCheck.attempt.mode).toBe('expert');
      expect(expertCheck.attempt.floorsCompleted).toBe(0);
      expect(expertCheck.attempt.status).toBe('in_progress');

      // 9. Avanzar reloj para expirar piso 2 de Clásico y comprobar rankings separados
      currentNow = new Date(currentNow.getTime() + 35_000);
      const expireClassic = await (
        await fetch(`${baseUrl}/api/daily-challenge/today?mode=classic`, {
          headers: { Cookie: cookie },
        })
      ).json();
      expect(expireClassic.attempt.status).toBe('timeout');

      const rankingClassic = await (
        await fetch(`${baseUrl}/api/daily-challenge/ranking?mode=classic`, {
          headers: { Cookie: cookie },
        })
      ).json();
      expect(rankingClassic.mode).toBe('classic');
      expect(rankingClassic.totalParticipants).toBe(1);
      expect(rankingClassic.entries[0].floorsCompleted).toBe(1);

      const rankingExpert = await (
        await fetch(`${baseUrl}/api/daily-challenge/ranking?mode=expert`, {
          headers: { Cookie: cookie },
        })
      ).json();
      expect(rankingExpert.mode).toBe('expert');
      expect(rankingExpert.totalParticipants).toBe(0);

      const rankingDefault = await (
        await fetch(`${baseUrl}/api/daily-challenge/ranking`, {
          headers: { Cookie: cookie },
        })
      ).json();
      expect(rankingDefault.mode).toBe('expert');
      expect(rankingDefault.totalParticipants).toBe(0);

      const rankingInvalidRes = await fetch(`${baseUrl}/api/daily-challenge/ranking?mode=invalid`);
      expect(rankingInvalidRes.status).toBe(400);
      expect((await rankingInvalidRes.json()).code).toBe('INVALID_MODE');
    } finally {
      await server.close();
      await db.close();
    }
  });
});
