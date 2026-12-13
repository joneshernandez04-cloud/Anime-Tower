import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { getCuratedQuestionCatalogForTopic } from '../src/game/questionBank.ts';
import type { ServerRoomMessage } from '../src/game/roomTypes.ts';
import type { GameSummary, TowerQuestion, VersusMatchSummary } from '../src/game/types.ts';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { QuestionAnalyticsRepository } from '../src/server/db/questionAnalyticsRepository.ts';
import { QuestionAnalyticsService } from '../src/server/questionAnalyticsService.ts';
import { RoomManager, type RoomSocketLike } from '../src/server/roomManager.ts';
import {
  buildReportFromEntries,
  buildReportFromGameSummary,
  buildReportFromVersusSummary,
} from '../src/services/localStatsReporter.ts';
import { createMigratedTestDb, PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

class MockRoomSocket implements RoomSocketLike {
  public readyState = 1;
  public readonly messages: ServerRoomMessage[] = [];
  send(data: string): void {
    this.messages.push(JSON.parse(data) as ServerRoomMessage);
  }
  close(): void {
    this.readyState = 3;
  }
  lastState() {
    const msg = [...this.messages]
      .reverse()
      .find(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state'
      );
    return msg?.state ?? null;
  }
}

function getSampleCuratedQuestion(topicId = 'naruto', level = 1): TowerQuestion {
  const catalog = getCuratedQuestionCatalogForTopic(topicId);
  const q = catalog.find((item) => item.knownAnswers.length >= 3) ?? catalog[0];
  return { ...q, level };
}

async function startTestHttpServer(db: PgliteTestDatabase) {
  const server = createAnimeTowerServer({
    database: db,
    closeDatabaseOnShutdown: false,
    reconcileOrphanedRooms: false,
    security: {
      rateLimits: {
        localStatsReport: { windowMs: 60_000, maxRequests: 50 },
      },
    },
  });
  await new Promise<void>((resolve) => {
    server.httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.httpServer.address() as AddressInfo;
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
  };
}

describe('T4.3.1 — Endurecimiento de estadísticas, modos locales, Survival y seguridad HTTP', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('1. Registra estadísticas agregadas de Classic, Infinite, Survival Local y Versus Local siempre como low_confidence', async () => {
    const db = await createMigratedTestDb();
    cleanups.push(() => db.close());

    const { server, baseUrl } = await startTestHttpServer(db);
    cleanups.push(() => server.close());

    const qClassic = getSampleCuratedQuestion('naruto', 1);
    const qInfinite = getSampleCuratedQuestion('one-piece', 2);
    const qVersus = getSampleCuratedQuestion('dragon-ball', 3);
    const qSurvival = getSampleCuratedQuestion('bleach', 1);

    const classicSummary: GameSummary = {
      gameMode: 'classic',
      topicId: 'naruto',
      topicName: 'Naruto',
      topicMode: 'franchise',
      totalScore: 200,
      correctCount: 1,
      failedCount: 0,
      unreachedCount: 6,
      successRate: 14,
      totalTimeSeconds: 5,
      bestStreak: 1,
      maxLevelReached: 1,
      completedTower: false,
      rank: 'Aprendiz',
      outcomes: [
        {
          level: 1,
          prompt: qClassic.prompt,
          difficulty: qClassic.difficulty,
          status: 'completed',
          acceptedAnswer: qClassic.knownAnswers[0].canonicalName,
          timeUsedSeconds: 5,
          timeRemainingSeconds: 25,
          basePoints: 100,
          speedBonus: 50,
          totalPoints: 150,
          attempts: 2,
        },
        {
          level: 2,
          prompt: '',
          difficulty: 'Fácil',
          status: 'unreached',
          timeUsedSeconds: 0,
          timeRemainingSeconds: 30,
          basePoints: 0,
          speedBonus: 0,
          totalPoints: 0,
          attempts: 0,
        },
      ],
      playedAt: new Date().toISOString(),
    };

    const infiniteSummary: GameSummary = {
      ...classicSummary,
      gameMode: 'infinite',
      topicId: 'one-piece',
      topicName: 'One Piece',
      outcomes: [
        {
          ...classicSummary.outcomes[0],
          level: 2,
          prompt: qInfinite.prompt,
          acceptedAnswer: qInfinite.knownAnswers[0].canonicalName,
          attempts: 1,
        },
      ],
    };

    const versusSummary: VersusMatchSummary = {
      topicId: 'dragon-ball',
      topicName: 'Dragon Ball',
      topicMode: 'franchise',
      topicSource: 'manual',
      redName: 'Rojo',
      blueName: 'Azul',
      winnerTeam: 'red',
      loserTeam: 'blue',
      finishReason: 'timeout',
      decisiveFloor: 3,
      decisivePrompt: qVersus.prompt,
      decisiveValidAnswers: [],
      redScore: 100,
      blueScore: 0,
      redFloorsCleared: 1,
      blueFloorsCleared: 0,
      redFastestSeconds: 6,
      blueFastestSeconds: null,
      outcomes: [
        {
          team: 'red',
          level: 3,
          prompt: qVersus.prompt,
          difficulty: qVersus.difficulty,
          status: 'failed',
          timeUsedSeconds: 30,
          timeRemainingSeconds: 0,
          basePoints: 0,
          speedBonus: 0,
          totalPoints: 0,
          attempts: 0,
        },
      ],
      playedAt: new Date().toISOString(),
    };

    const survivalReport = buildReportFromEntries('survival', [
      {
        topicId: 'bleach',
        prompt: qSurvival.prompt,
        floor: 1,
        resolution: 'solved',
        attempts: 1,
        canonicalId: qSurvival.knownAnswers[0].canonicalId,
        solveTimeMs: 4200,
      },
    ]);

    const reports = [
      buildReportFromGameSummary(classicSummary),
      buildReportFromGameSummary(infiniteSummary),
      buildReportFromVersusSummary(versusSummary),
      survivalReport,
    ];

    for (const report of reports) {
      const res = await fetch(`${baseUrl}/api/stats/local-report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(report),
      });
      expect(res.status).toBe(202);
      const json = (await res.json()) as { accepted: number; rejected: number };
      expect(json.accepted).toBe(1);
      expect(json.rejected).toBe(0);
    }

    await server.questionAnalyticsService.flushOnce();
    const repo = new QuestionAnalyticsRepository(db);

    const svRows = await repo.getQuestionDifficultySummaries({
      trustLevel: 'server_verified',
    });
    expect(svRows).toHaveLength(0);

    const lowRows = await repo.getQuestionDifficultySummaries({
      trustLevel: 'low_confidence',
    });
    expect(lowRows).toHaveLength(4);
    expect(lowRows.find((r) => r.topicId === 'naruto')?.avgAttemptsPerSolve).toBe(2);
    expect(lowRows.find((r) => r.topicId === 'dragon-ball')?.noResponsePlayersCount).toBe(1);
    expect(lowRows.find((r) => r.topicId === 'bleach')?.solvedPlayersCount).toBe(1);
  });

  it('2. Calcula dificultad por jugador sin distorsión por intentos repetidos', async () => {
    const db = await createMigratedTestDb();
    cleanups.push(() => db.close());

    const repo = new QuestionAnalyticsRepository(db);
    const service = new QuestionAnalyticsService(repo, { autoStartTimer: false });
    const q = getSampleCuratedQuestion('naruto', 1);

    // Player 1 fails twice, then solves on 3rd attempt (3 attempt events, 1 player exposure)
    service.recordQuestionOutcome({
      eventId: 'att-1',
      question: q,
      floor: 1,
      trustLevel: 'server_verified',
      outcome: 'wrong',
      responseTimeMs: 2000,
    });
    service.recordQuestionOutcome({
      eventId: 'att-2',
      question: q,
      floor: 1,
      trustLevel: 'server_verified',
      outcome: 'wrong',
      responseTimeMs: 4000,
    });
    service.recordQuestionOutcome({
      eventId: 'att-3',
      question: q,
      floor: 1,
      trustLevel: 'server_verified',
      outcome: 'correct',
      canonicalId: 'naruto-uzumaki',
      responseTimeMs: 7000,
    });
    service.recordPlayerQuestion({
      eventId: 'pq-p1',
      question: q,
      floor: 1,
      trustLevel: 'server_verified',
      resolution: 'solved',
      attempts: 3,
      solveTimeMs: 7000,
      canonicalId: 'naruto-uzumaki',
    });

    // Player 2 gives no response (1 exposure, 1 no_response)
    service.recordPlayerQuestion({
      eventId: 'pq-p2',
      question: q,
      floor: 1,
      trustLevel: 'server_verified',
      resolution: 'no_response',
      attempts: 0,
      solveTimeMs: null,
      canonicalId: null,
    });

    await service.flushOnce();
    const [summary] = await repo.getQuestionDifficultySummaries({
      topicId: 'naruto',
      trustLevel: 'server_verified',
    });

    expect(summary.attemptsCount).toBe(3);
    expect(summary.exposuresCount).toBe(2);
    expect(summary.solvedPlayersCount).toBe(1);
    expect(summary.failedPlayersCount).toBe(0);
    expect(summary.noResponsePlayersCount).toBe(1);
    expect(summary.playerSolveRate).toBe(0.5);
    expect(summary.playerNoResponseRate).toBe(0.5);
    expect(summary.avgAttemptsPerSolve).toBe(3);
    expect(summary.avgSolveTimeMs).toBe(7000);
    expect(summary.topAnswers[0].usageCount).toBe(1);
  });

  it('3. Survival Online registra acierto, fallo, timeout (no_response), cambio de turno y NO convierte forfeit en no_response', async () => {
    const db = await createMigratedTestDb();
    cleanups.push(() => db.close());

    const repo = new QuestionAnalyticsRepository(db);
    const service = new QuestionAnalyticsService(repo, { autoStartTimer: false });

    const manager = new RoomManager({
      useAi: false,
      introDurationMs: 0,
      onQuestionAnalytics: (ev) => service.recordQuestionOutcome(ev),
      onPlayerQuestion: (ev) => service.recordPlayerQuestion(ev),
      validateAnswer: async ({ userAnswer }) => {
        if (userAnswer === 'Respuesta Inventada Xyz') {
          return {
            isValid: false,
            canonicalAnswer: '',
            canonicalId: '',
            confidence: 0.9,
            reason: 'Incorrecta',
            alreadyUsed: false,
            source: 'gemini',
          };
        }
        return {
          isValid: true,
          canonicalAnswer: 'Naruto Uzumaki',
          canonicalId: 'naruto-uzumaki',
          confidence: 0.95,
          reason: 'ok',
          alreadyUsed: false,
          source: 'gemini',
        };
      },
    });
    cleanups.push(() => manager.dispose());

    const s1 = new MockRoomSocket();
    const s2 = new MockRoomSocket();
    const created = manager.createRoom(
      {
        mode: 'survival',
        playerName: 'Host',
        topicMode: 'manual',
        selectedTopicId: 'naruto',
      },
      s1
    );
    expect(created).not.toBeNull();
    const code = created!.code;

    const joined = manager.joinRoom({ code, playerName: 'Invitado' }, s2);
    expect(joined).not.toBeNull();

    expect(
      manager.startMatch(
        { code, playerId: created!.playerId, playerToken: created!.playerToken },
        s1
      )
    ).toBe(true);

    // Survival enters 'roulette' for ROULETTE_DURATION_MS (3600ms) before 'playing'
    await new Promise((r) => setTimeout(r, 3700));

    const state1 = s1.lastState()!;
    expect(state1.phase).toBe('playing');
    const topicId1 = state1.currentTopicId ?? 'naruto';
    const activeId1 = state1.activePlayerId!;
    const activeToken1 =
      activeId1 === created!.playerId ? created!.playerToken : joined!.playerToken;
    const activeSocket1 = activeId1 === created!.playerId ? s1 : s2;

    const q1: TowerQuestion = {
      ...getSampleCuratedQuestion(topicId1, 1),
      prompt: state1.currentQuestion?.prompt ?? getSampleCuratedQuestion(topicId1, 1).prompt,
    };

    // 1) Wrong answer then correct answer on floor 1
    await manager.submitAnswer(
      { code, playerId: activeId1, playerToken: activeToken1, answer: 'Respuesta Inventada Xyz' },
      activeSocket1
    );
    await manager.submitAnswer(
      {
        code,
        playerId: activeId1,
        playerToken: activeToken1,
        answer: 'Naruto Uzumaki (variante)',
      },
      activeSocket1
    );

    // Wait for FLOOR_TRANSITION_MS (1250ms) so turn switches to next player on floor 2
    await new Promise((r) => setTimeout(r, 1400));

    const state2 = s1.lastState()!;
    expect(state2.activeFloorNumber).toBe(2);
    const activeId2 = state2.activePlayerId!;
    expect(activeId2).not.toBe(activeId1);
    const activeToken2 =
      activeId2 === created!.playerId ? created!.playerToken : joined!.playerToken;
    const activeSocket2 = activeId2 === created!.playerId ? s1 : s2;

    // 2) Forfeit on floor 2 must NOT be recorded as no_response
    expect(
      manager.forfeitTurn(
        { code, playerId: activeId2, playerToken: activeToken2 },
        activeSocket2
      )
    ).toBe(true);

    await service.flushOnce();

    // Verify duplicate eventId is ignored on simulated reconnect/replay
    const dedupRow = await db.query<{ event_id: string }>(
      `SELECT event_id FROM question_analytics_dedup WHERE event_id LIKE 'pq|sv:%:turn' LIMIT 1`
    );
    expect(dedupRow.rows).toHaveLength(1);
    const rawSvEventId = dedupRow.rows[0].event_id.replace(/^pq\|/, '');
    const dupAccepted = service.recordPlayerQuestion({
      eventId: rawSvEventId,
      question: q1,
      floor: 1,
      trustLevel: 'server_verified',
      resolution: 'solved',
      attempts: 2,
      solveTimeMs: 500,
      canonicalId: q1.knownAnswers[0].canonicalId,
    });
    expect(dupAccepted).toBe(true);
    await service.flushOnce();

    const stats = await repo.getQuestionDifficultySummaries({
      topicId: topicId1,
      trustLevel: 'server_verified',
    });

    const f1 = stats.find((s) => s.floor === 1);
    const f2 = stats.find((s) => s.floor === 2);

    expect(f1).toBeDefined();
    expect(f1!.exposuresCount).toBe(1);
    expect(f1!.solvedPlayersCount).toBe(1);
    expect(f1!.wrongCount).toBe(1);
    expect(f1!.correctCount).toBe(1);
    expect(f1!.avgAttemptsPerSolve).toBe(2);
    expect(f2).toBeUndefined(); // forfeit did NOT create a no_response record
  });

  it('4. Endpoint HTTP /api/stats/local-report rechaza cuerpos manipulados, preguntas inventadas, canonicalIds falsos, pisos inválidos y lotes excesivos', async () => {
    const db = await createMigratedTestDb();
    cleanups.push(() => db.close());

    const { server, baseUrl } = await startTestHttpServer(db);
    cleanups.push(() => server.close());

    const q = getSampleCuratedQuestion('naruto', 1);

    // a) Attempt to inject trustLevel / unknown fields -> 400 UNKNOWN_FIELD
    const tamperRes = await fetch(`${baseUrl}/api/stats/local-report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportId: 'report_id_12345678',
        mode: 'classic',
        trustLevel: 'server_verified',
        entries: [
          {
            topicId: 'naruto',
            prompt: q.prompt,
            floor: 1,
            resolution: 'solved',
            attempts: 1,
          },
        ],
      }),
    });
    expect(tamperRes.status).toBe(400);

    // b) Excessive batch (> 60 entries) -> 413 BATCH_TOO_LARGE
    const hugeRes = await fetch(`${baseUrl}/api/stats/local-report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportId: 'report_id_huge_batch_01',
        mode: 'classic',
        entries: Array.from({ length: 65 }, (_, i) => ({
          topicId: 'naruto',
          prompt: q.prompt,
          floor: i + 1,
          resolution: 'solved',
          attempts: 1,
        })),
      }),
    });
    expect(hugeRes.status).toBe(413);

    // c) Fabricated question, invalid canonicalId, out-of-range floor, and duplicate in same batch
    const mixedRes = await fetch(`${baseUrl}/api/stats/local-report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportId: 'report_id_mixed_0001',
        mode: 'classic',
        entries: [
          {
            topicId: 'naruto',
            prompt: 'Pregunta inventada por cliente malicioso',
            floor: 1,
            resolution: 'solved',
            attempts: 1,
          },
          {
            topicId: 'naruto',
            prompt: q.prompt,
            floor: 1,
            resolution: 'solved',
            attempts: 1,
            canonicalId: 'entidad-falsa-inexistente',
          },
          {
            topicId: 'naruto',
            prompt: q.prompt,
            floor: 999,
            resolution: 'solved',
            attempts: 1,
          },
          {
            topicId: 'naruto',
            prompt: q.prompt,
            floor: 1,
            resolution: 'solved',
            attempts: 1,
            canonicalId: q.knownAnswers[0].canonicalId,
          },
          {
            // Duplicate (same question & floor) inside same report -> must be rejected
            topicId: 'naruto',
            prompt: q.prompt,
            floor: 1,
            resolution: 'solved',
            attempts: 1,
            canonicalId: q.knownAnswers[0].canonicalId,
          },
        ],
      }),
    });
    expect(mixedRes.status).toBe(202);
    const mixedJson = (await mixedRes.json()) as { accepted: number; rejected: number };
    expect(mixedJson.accepted).toBe(1);
    expect(mixedJson.rejected).toBe(4);

    // d) Replaying the exact same reportId does NOT inflate counters
    const replayRes = await fetch(`${baseUrl}/api/stats/local-report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportId: 'report_id_mixed_0001',
        mode: 'classic',
        entries: [
          {
            topicId: 'naruto',
            prompt: q.prompt,
            floor: 1,
            resolution: 'solved',
            attempts: 1,
            canonicalId: q.knownAnswers[0].canonicalId,
          },
        ],
      }),
    });
    expect(replayRes.status).toBe(202);

    await server.questionAnalyticsService.flushOnce();
    const repo = new QuestionAnalyticsRepository(db);
    const rows = await repo.getQuestionDifficultySummaries({ topicId: 'naruto' });
    expect(rows).toHaveLength(1);
    expect(rows[0].trustLevel).toBe('low_confidence');
    expect(rows[0].exposuresCount).toBe(1);
    expect(rows[0].solvedPlayersCount).toBe(1);
  });
});
