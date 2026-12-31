import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { APP_VERSION } from '../src/game/version';
import type { ServerRoomMessage } from '../src/game/roomTypes';
import {
  createAnimeTowerServer,
  type AnimeTowerServerInstance,
} from '../src/server/createAppServer';

function openWs(url: string): Promise<{
  ws: WebSocket;
  waitForMessage: <T extends ServerRoomMessage['type']>(
    type: T,
    predicate?: (msg: Extract<ServerRoomMessage, { type: T }>) => boolean,
    timeoutMs?: number
  ) => Promise<Extract<ServerRoomMessage, { type: T }>>;
  close: () => Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const buffer: ServerRoomMessage[] = [];
    const waiters: Array<{
      check: (msg: ServerRoomMessage) => boolean;
      onMatch: (msg: ServerRoomMessage) => void;
    }> = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8')) as ServerRoomMessage;
      const idx = waiters.findIndex((w) => w.check(msg));
      if (idx >= 0) {
        const [waiter] = waiters.splice(idx, 1);
        waiter.onMatch(msg);
      } else {
        buffer.push(msg);
      }
    });

    ws.once('error', reject);
    ws.once('open', () => {
      const waitForMessage = <T extends ServerRoomMessage['type']>(
        type: T,
        predicate?: (msg: Extract<ServerRoomMessage, { type: T }>) => boolean,
        timeoutMs = 4000
      ): Promise<Extract<ServerRoomMessage, { type: T }>> => {
        const check = (msg: ServerRoomMessage): boolean =>
          msg.type === type &&
          (!predicate || predicate(msg as Extract<ServerRoomMessage, { type: T }>));

        const bufferedIdx = buffer.findIndex(check);
        if (bufferedIdx >= 0) {
          const [found] = buffer.splice(bufferedIdx, 1);
          return Promise.resolve(found as Extract<ServerRoomMessage, { type: T }>);
        }

        return new Promise((res, rej) => {
          const timer = setTimeout(() => {
            const wIdx = waiters.findIndex((w) => w.onMatch === onMatch);
            if (wIdx >= 0) waiters.splice(wIdx, 1);
            rej(new Error(`Timeout waiting for WS message "${type}"`));
          }, timeoutMs);

          const onMatch = (msg: ServerRoomMessage) => {
            clearTimeout(timer);
            res(msg as Extract<ServerRoomMessage, { type: T }>);
          };

          waiters.push({ check, onMatch });
        });
      };

      const close = (): Promise<void> =>
        new Promise((res) => {
          if (ws.readyState === WebSocket.CLOSED) {
            res();
            return;
          }
          ws.once('close', () => res());
          ws.close();
        });

      resolve({ ws, waitForMessage, close });
    });
  });
}

describe('Integración local — Servidor Express HTTP y WebSocket (/ws/rooms) con mocks', () => {
  const servers: AnimeTowerServerInstance[] = [];

  async function startTestServer(
    options: Parameters<typeof createAnimeTowerServer>[0] = {}
  ): Promise<{ baseUrl: string; wsUrl: string; instance: AnimeTowerServerInstance }> {
    const instance = createAnimeTowerServer({
      roomManagerOptions: {
        useAi: false,
        introDurationMs: 60,
        lobbyDisconnectGraceMs: 80,
      },
      ...options,
    });
    servers.push(instance);

    await new Promise<void>((resolve) => {
      instance.httpServer.listen(0, '127.0.0.1', () => resolve());
    });

    const address = instance.httpServer.address() as AddressInfo;
    return {
      baseUrl: `http://127.0.0.1:${address.port}`,
      wsUrl: `ws://127.0.0.1:${address.port}/ws/rooms`,
      instance,
    };
  }

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()!.close();
    }
  });

  it('expone /api/health, /api/health?probe=1, /api/rooms/:code y 404 JSON para rutas desconocidas', async () => {
    const probeMock = vi.fn().mockResolvedValue({
      ok: true,
      model: 'gemini-3.5-flash-lite',
      latencyMs: 120,
      summary: 'Sonda simulada OK',
    });

    const { baseUrl } = await startTestServer({ probeGemini: probeMock });

    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as {
      status: string;
      version: string;
      probe?: unknown;
      ai: { pinnedModel: string | null };
    };
    expect(healthJson.status).toBe('ok');
    expect(healthJson.version).toBe(APP_VERSION);
    expect(healthJson.probe).toBeUndefined();
    expect(probeMock).not.toHaveBeenCalled();

    const probeRes = await fetch(`${baseUrl}/api/health?probe=1`);
    expect(probeRes.status).toBe(200);
    const probeJson = (await probeRes.json()) as {
      probe: { ok: boolean; model: string };
    };
    expect(probeMock).toHaveBeenCalledTimes(1);
    expect(probeJson.probe.ok).toBe(true);
    expect(probeJson.probe.model).toBe('gemini-3.5-flash-lite');

    const badRoomRes = await fetch(`${baseUrl}/api/rooms/BAD`);
    expect(badRoomRes.status).toBe(400);

    const missingRoomRes = await fetch(`${baseUrl}/api/rooms/ABCDEF`);
    expect(missingRoomRes.status).toBe(200);
    expect(await missingRoomRes.json()).toEqual({ exists: false, code: 'ABCDEF' });

    const notFoundRes = await fetch(`${baseUrl}/api/no-existe`);
    expect(notFoundRes.status).toBe(404);
    expect(await notFoundRes.json()).toEqual({ error: 'Endpoint no encontrado.' });
  });

  it('expone GET /api/ping ligero sin consultar PostgreSQL ni Gemini y rechaza métodos no implementados', async () => {
    const queryMock = vi.fn().mockRejectedValue(new Error('DB query should not be called'));
    const withTransactionMock = vi
      .fn()
      .mockRejectedValue(new Error('DB transaction should not be called'));
    const pingMock = vi.fn().mockResolvedValue({
      configured: true,
      ok: true,
      driver: 'pg' as const,
      latencyMs: 5,
    });
    const probeMock = vi.fn().mockResolvedValue({
      ok: true,
      model: 'gemini-3.5-flash-lite',
      latencyMs: 120,
      summary: 'Sonda simulada OK',
    });
    const getHealthDiagnosticsMock = vi.fn().mockReturnValue({
      pinnedModel: null,
      fallbackModel: null,
      circuitOpen: false,
      consecutiveFailures: 0,
    });

    const { baseUrl } = await startTestServer({
      database: {
        driverName: 'pg',
        isConfigured: () => false,
        query: queryMock,
        withTransaction: withTransactionMock,
        ping: pingMock,
        close: vi.fn().mockResolvedValue(undefined),
      },
      enableDailyChallengeScheduler: false,
      closeDatabaseOnShutdown: false,
      probeGemini: probeMock,
      getHealthDiagnostics: getHealthDiagnosticsMock,
    });

    const pingRes = await fetch(`${baseUrl}/api/ping`);
    expect(pingRes.status).toBe(200);
    expect(pingRes.headers.get('content-type')).toContain('application/json');
    expect(await pingRes.json()).toEqual({ status: 'ok' });

    expect(queryMock).not.toHaveBeenCalled();
    expect(withTransactionMock).not.toHaveBeenCalled();
    expect(pingMock).not.toHaveBeenCalled();
    expect(probeMock).not.toHaveBeenCalled();
    expect(getHealthDiagnosticsMock).not.toHaveBeenCalled();

    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH'] as const) {
      const res = await fetch(`${baseUrl}/api/ping`, { method });
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'Endpoint no encontrado.' });
    }

    // Confirm /api/health keeps calling database health check and diagnostics
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    expect(pingMock).toHaveBeenCalledTimes(1);
    expect(getHealthDiagnosticsMock).toHaveBeenCalledTimes(1);
    expect(probeMock).not.toHaveBeenCalled();
  });

  it('valida payloads y conecta mocks en /api/questions/* y /api/answers/validate', async () => {
    const validateMock = vi.fn().mockResolvedValue({
      isValid: true,
      canonicalAnswer: 'YuYu Hakusho',
      canonicalId: 'yuyu-hakusho',
      confidence: 0.96,
      reason: 'Publicado originalmente en Weekly Shōnen Jump.',
      alreadyUsed: false,
      source: 'gemini',
    });
    const infiniteMock = vi.fn().mockResolvedValue({
      questions: [
        {
          id: 'mock-f8',
          level: 8,
          topicId: 'naruto',
          topicName: 'Naruto',
          difficulty: 'Muy difícil',
          prompt: 'Nombra un miembro de los Siete Espadachines de la Niebla.',
          mostObviousAnswer: 'Zabuza Momochi',
          mostObviousCanonicalId: 'zabuza-momochi',
          obviousAnswers: ['Zabuza Momochi'],
          knownAnswers: [{ canonicalId: 'zabuza-momochi', canonicalName: 'Zabuza Momochi', aliases: [] }],
        },
      ],
      source: 'gemini',
    });

    const { baseUrl } = await startTestServer({
      validateAnswer: validateMock,
      generateInfiniteNext: infiniteMock,
    });

    // Temática inexistente -> 404
    const badTopic = await fetch(`${baseUrl}/api/questions/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topicId: 'tema-inexistente' }),
    });
    expect(badTopic.status).toBe(404);

    // Petición válida de infinite-next -> 200 con mock
    const infRes = await fetch(`${baseUrl}/api/questions/infinite-next`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topicId: 'naruto', startLevel: 8, count: 1 }),
    });
    expect(infRes.status).toBe(200);
    const infData = (await infRes.json()) as { questions: Array<{ id: string }>; source: string };
    expect(infData.source).toBe('gemini');
    expect(infData.questions[0].id).toBe('mock-f8');

    // Payload incompleto en /api/answers/validate -> 400
    const badVal = await fetch(`${baseUrl}/api/answers/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userAnswer: 'Goku', question: { prompt: 'sin topicId' } }),
    });
    expect(badVal.status).toBe(400);

    // Payload válido -> 200 con veredicto mockeado
    const okVal = await fetch(`${baseUrl}/api/answers/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userAnswer: 'YuYu Hakusho',
        question: {
          id: 'q-wsj',
          topicId: 'shonen',
          level: 2,
          prompt: 'Menciona un anime de Weekly Shōnen Jump.',
          knownAnswers: [],
        },
        usedAnswers: [],
      }),
    });
    expect(okVal.status).toBe(200);
    const valJson = (await okVal.json()) as { isValid: boolean; canonicalId: string; source: string };
    expect(valJson.isValid).toBe(true);
    expect(valJson.canonicalId).toBe('yuyu-hakusho');
    expect(valJson.source).toBe('gemini');

    // Excepción interna del validador -> HTTP 500 con connectionError: true
    validateMock.mockRejectedValueOnce(new Error('Boom'));
    const errVal = await fetch(`${baseUrl}/api/answers/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userAnswer: 'Bleach',
        question: {
          id: 'q-wsj',
          topicId: 'shonen',
          level: 2,
          prompt: 'Menciona un anime de Weekly Shōnen Jump.',
          knownAnswers: [],
        },
        usedAnswers: [],
      }),
    });
    expect(errVal.status).toBe(500);
    const errJson = (await errVal.json()) as { connectionError: boolean };
    expect(errJson.connectionError).toBe(true);
  });

  it('sincroniza salas en tiempo real por WebSocket (/ws/rooms): crear, unir, portada, respuesta y reconexión', async () => {
    const validateMock = vi.fn().mockResolvedValue({
      isValid: true,
      canonicalAnswer: 'Naruto Uzumaki',
      canonicalId: 'naruto-uzumaki',
      confidence: 0.99,
      reason: 'Respuesta correcta: Naruto Uzumaki.',
      alreadyUsed: false,
      source: 'local',
    });

    const { baseUrl, wsUrl } = await startTestServer({
      validateAnswer: validateMock,
      roomManagerOptions: {
        useAi: false,
        introDurationMs: 60,
        lobbyDisconnectGraceMs: 120,
      },
    });

    const clientA = await openWs(wsUrl);
    const clientB = await openWs(wsUrl);

    try {
      // Ping / Pong
      clientA.ws.send(JSON.stringify({ type: 'ping' }));
      const pong = await clientA.waitForMessage('pong');
      expect(typeof pong.serverNow).toBe('number');

      // Crear sala
      clientA.ws.send(
        JSON.stringify({
          type: 'room:create',
          mode: 'versus',
          playerName: 'RojoWS',
          topicMode: 'manual',
          selectedTopicId: 'naruto',
        })
      );
      const joinedA = await clientA.waitForMessage('room:joined');
      expect(joinedA.code).toHaveLength(6);

      // Vista previa HTTP refleja la sala recién creada
      const previewRes = await fetch(`${baseUrl}/api/rooms/${joinedA.code}`);
      const preview = (await previewRes.json()) as {
        exists: boolean;
        canJoin: boolean;
        playerCount: number;
      };
      expect(preview.exists).toBe(true);
      expect(preview.canJoin).toBe(true);
      expect(preview.playerCount).toBe(1);

      // Unir rival
      clientB.ws.send(
        JSON.stringify({
          type: 'room:join',
          code: joinedA.code,
          playerName: 'AzulWS',
        })
      );
      const joinedB = await clientB.waitForMessage('room:joined');
      expect(joinedB.state.players).toHaveLength(2);

      // Iniciar partida -> portada intro -> fase playing
      clientA.ws.send(
        JSON.stringify({
          type: 'room:start',
          code: joinedA.code,
          playerId: joinedA.playerId,
          playerToken: joinedA.playerToken,
        })
      );
      const introState = await clientA.waitForMessage(
        'room:state',
        (m) => m.state.phase === 'intro'
      );
      expect(introState.state.introEndsAt).not.toBeNull();

      const playingState = await clientA.waitForMessage(
        'room:state',
        (m) => m.state.phase === 'playing'
      );
      expect(playingState.state.versus?.matchPhase).toBe('round_open');
      expect(playingState.state.versus?.roundEndsAt).not.toBeNull();

      // Enviar respuesta abierta simultánea en Versus -> marcada como sellada sin revelar a rival
      clientA.ws.send(
        JSON.stringify({
          type: 'versus:submit-answer',
          code: joinedA.code,
          playerId: joinedA.playerId,
          playerToken: joinedA.playerToken,
          roundId: 1,
          answer: 'Naruto Uzumaki',
        })
      );
      const acceptedState = await clientB.waitForMessage(
        'room:state',
        (m) =>
          Boolean(
            m.state.versus?.players.some(
              (p) => p.id === joinedA.playerId && p.hasAnsweredCurrentRound
            )
          )
      );
      expect(acceptedState.state.versus?.reveal).toBeNull();

      // Desconexión y reconexión con room:rejoin
      await clientB.close();
      const disconnectedState = await clientA.waitForMessage(
        'room:state',
        (m) => m.state.players.some((p) => p.id === joinedB.playerId && !p.connected)
      );
      expect(
        disconnectedState.state.players.find((p) => p.id === joinedB.playerId)?.connected
      ).toBe(false);

      const clientB2 = await openWs(wsUrl);
      try {
        clientB2.ws.send(
          JSON.stringify({
            type: 'room:rejoin',
            code: joinedB.code,
            playerId: joinedB.playerId,
            playerToken: joinedB.playerToken,
          })
        );
        const rejoined = await clientB2.waitForMessage('room:joined');
        expect(rejoined.state.players.find((p) => p.id === joinedB.playerId)?.connected).toBe(true);
      } finally {
        await clientB2.close();
      }
    } finally {
      await clientA.close();
      await clientB.close();
    }
  });
});
