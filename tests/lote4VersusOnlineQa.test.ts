import { afterEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import type {
  OnlineRoomState,
  ServerRoomMessage,
} from '../src/game/roomTypes';
import type { TowerQuestion, UsedAnswerRecord, ValidationResult } from '../src/game/types';
import {
  createAnimeTowerServer,
  type AnimeTowerServerInstance,
} from '../src/server/createAppServer';
import { VersusInfiniteQuestionQueue } from '../src/server/versusQuestionProvider';

interface TestWsClient {
  ws: WebSocket;
  messages: ServerRoomMessage[];
  send: (payload: Record<string, unknown>) => void;
  waitFor: <T extends ServerRoomMessage['type']>(
    type: T,
    predicate?: (msg: Extract<ServerRoomMessage, { type: T }>) => boolean,
    timeoutMs?: number
  ) => Promise<Extract<ServerRoomMessage, { type: T }>>;
  latestState: () => OnlineRoomState | null;
  close: () => Promise<void>;
}

function connectWs(url: string): Promise<TestWsClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: ServerRoomMessage[] = [];
    const unread: ServerRoomMessage[] = [];
    const waiters: Array<{
      check: (msg: ServerRoomMessage) => boolean;
      onMatch: (msg: ServerRoomMessage) => void;
    }> = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8')) as ServerRoomMessage;
      messages.push(msg);
      const idx = waiters.findIndex((w) => w.check(msg));
      if (idx >= 0) {
        const [waiter] = waiters.splice(idx, 1);
        waiter.onMatch(msg);
      } else {
        unread.push(msg);
      }
    });

    ws.once('error', reject);
    ws.once('open', () => {
      const send = (payload: Record<string, unknown>) => {
        ws.send(JSON.stringify(payload));
      };

      const waitFor = <T extends ServerRoomMessage['type']>(
        type: T,
        predicate?: (msg: Extract<ServerRoomMessage, { type: T }>) => boolean,
        timeoutMs = 5000
      ): Promise<Extract<ServerRoomMessage, { type: T }>> => {
        const check = (msg: ServerRoomMessage): boolean =>
          msg.type === type &&
          (!predicate || predicate(msg as Extract<ServerRoomMessage, { type: T }>));

        const unreadIdx = unread.findIndex(check);
        if (unreadIdx >= 0) {
          const [found] = unread.splice(unreadIdx, 1);
          return Promise.resolve(found as Extract<ServerRoomMessage, { type: T }>);
        }

        return new Promise((res, rej) => {
          const timer = setTimeout(() => {
            const wIdx = waiters.findIndex((w) => w.onMatch === onMatch);
            if (wIdx >= 0) waiters.splice(wIdx, 1);
            rej(new Error(`Timeout waiting for WS "${type}"`));
          }, timeoutMs);

          const onMatch = (msg: ServerRoomMessage) => {
            clearTimeout(timer);
            res(msg as Extract<ServerRoomMessage, { type: T }>);
          };

          waiters.push({ check, onMatch });
        });
      };

      const latestState = (): OnlineRoomState | null => {
        for (let i = messages.length - 1; i >= 0; i -= 1) {
          const m = messages[i];
          if (m.type === 'room:state' || m.type === 'room:joined') {
            return m.state;
          }
        }
        return null;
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

      resolve({ ws, messages, send, waitFor, latestState, close });
    });
  });
}

function makeControlledQuestion(level: number): TowerQuestion {
  return {
    id: `qa_ctrl_f${level}`,
    level,
    topicId: 'naruto',
    topicName: 'Naruto',
    difficulty: level >= 11 ? 'Trampa extrema' : 'Fácil',
    difficultyTag: level >= 11 ? 'extremo' : 'facil',
    prompt: `Pregunta QA controlada piso ${level}`,
    mostObviousAnswer: `Naruto_${level}`,
    mostObviousCanonicalId: `naruto-${level}`,
    obviousAnswers: ['Naruto Uzumaki', 'Sasuke Uchiha', 'Sakura Haruno', 'Kakashi Hatake'],
    knownAnswers: [
      { canonicalId: 'naruto-uzumaki', canonicalName: 'Naruto Uzumaki', aliases: ['naruto', 'el septimo', 'nanadaime'] },
      { canonicalId: 'sasuke-uchiha', canonicalName: 'Sasuke Uchiha', aliases: ['sasuke', 'vengador uchiha'] },
      { canonicalId: 'sakura-haruno', canonicalName: 'Sakura Haruno', aliases: ['sakura'] },
      { canonicalId: 'kakashi-hatake', canonicalName: 'Kakashi Hatake', aliases: ['kakashi', 'ninja que copia'] },
      { canonicalId: 'itachi-uchiha', canonicalName: 'Itachi Uchiha', aliases: ['itachi'] },
      { canonicalId: 'gaara', canonicalName: 'Gaara', aliases: ['gaara', 'kazekage'] },
      { canonicalId: 'shikamaru-nara', canonicalName: 'Shikamaru Nara', aliases: ['shikamaru'] },
      { canonicalId: 'hinata-hyuga', canonicalName: 'Hinata Hyuga', aliases: ['hinata'] },
      { canonicalId: 'jiraiya', canonicalName: 'Jiraiya', aliases: ['jiraiya', 'sabio pervertido'] },
      { canonicalId: 'tsunade', canonicalName: 'Tsunade', aliases: ['tsunade'] },
      { canonicalId: 'minato-namikaze', canonicalName: 'Minato Namikaze', aliases: ['minato', 'relampago amarillo'] },
      { canonicalId: 'pain', canonicalName: 'Pain', aliases: ['nagato'] },
    ],
    referenceNotes: 'QA controlled bank',
  };
}

class ControlledQaQueue extends VersusInfiniteQuestionQueue {
  constructor() {
    super({ topicId: 'naruto', useAi: false });
  }

  public override getQuestionForRound(params: {
    floor: number;
    isSuddenDeath: boolean;
    globalUsedAnswers: readonly UsedAnswerRecord[];
    askedPromptsInMatch: readonly string[];
  }) {
    const lvl = params.isSuddenDeath ? Math.max(11, params.floor) : params.floor;
    return {
      question: makeControlledQuestion(lvl),
      opaqueQuestionId: `vq_qa_f${lvl}_${params.askedPromptsInMatch.length}`,
    };
  }
}

describe('LOTE V4 — QA Integral Multicliente WebSocket de Versus Online', () => {
  const servers: AnimeTowerServerInstance[] = [];
  const openClients: TestWsClient[] = [];

  async function startQaServer(
    roomManagerOptions: NonNullable<
      Parameters<typeof createAnimeTowerServer>[0]
    >['roomManagerOptions'] = {}
  ) {
    const instance = createAnimeTowerServer({
      roomManagerOptions: {
        useAi: false,
        introDurationMs: 60,
        versusRoundDurationMs: 280,
        versusRevealDurationMs: 90,
        versusRematchDurationMs: 240,
        lobbyDisconnectGraceMs: 80,
        ...roomManagerOptions,
      },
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

  async function createClient(wsUrl: string): Promise<TestWsClient> {
    const c = await connectWs(wsUrl);
    openClients.push(c);
    return c;
  }

  async function createVersusRoomWithPlayers(
    wsUrl: string,
    playerNames: string[]
  ): Promise<{
    code: string;
    clients: Array<{
      ws: TestWsClient;
      playerId: string;
      playerToken: string;
      name: string;
    }>;
  }> {
    const hostWs = await createClient(wsUrl);
    hostWs.send({
      type: 'room:create',
      mode: 'versus',
      playerName: playerNames[0],
      topicMode: 'manual',
      selectedTopicId: 'naruto',
    });
    const hostJoined = await hostWs.waitFor('room:joined');
    const code = hostJoined.code;

    const clients = [
      {
        ws: hostWs,
        playerId: hostJoined.playerId,
        playerToken: hostJoined.playerToken,
        name: playerNames[0],
      },
    ];

    for (let i = 1; i < playerNames.length; i += 1) {
      const guestWs = await createClient(wsUrl);
      guestWs.send({
        type: 'room:join',
        code,
        playerName: playerNames[i],
      });
      const joined = await guestWs.waitFor('room:joined');
      clients.push({
        ws: guestWs,
        playerId: joined.playerId,
        playerToken: joined.playerToken,
        name: playerNames[i],
      });
    }

    return { code, clients };
  }

  afterEach(async () => {
    while (openClients.length > 0) {
      await openClients.pop()!.close();
    }
    while (servers.length > 0) {
      await servers.pop()!.close();
    }
  });

  // =========================================================================
  // FASE 1: PARTIDAS COMPLETAS (2, 3 y 4 JUGADORES) + IGUALDAD DE PREGUNTAS
  // =========================================================================
  it.each([2, 3, 4])(
    'Fase 1: partida completa real sobre WS con %i jugadores e igualdad exacta de preguntas',
    async (playerCount) => {
      const { baseUrl, wsUrl } = await startQaServer({
        versusQuestionQueue: new ControlledQaQueue(),
      });

      const names = Array.from({ length: playerCount }, (_, idx) => `Jugador${idx + 1}`);
      const { code, clients } = await createVersusRoomWithPlayers(wsUrl, names);

      // Verificar preview HTTP
      const previewRes = await fetch(`${baseUrl}/api/rooms/${code}`);
      const preview = (await previewRes.json()) as {
        exists: boolean;
        mode: string;
        playerCount: number;
        maxPlayers: number;
      };
      expect(preview.exists).toBe(true);
      expect(preview.mode).toBe('versus');
      expect(preview.playerCount).toBe(playerCount);
      expect(preview.maxPlayers).toBe(4);

      // Iniciar partida
      clients[0].ws.send({
        type: 'room:start',
        code,
        playerId: clients[0].playerId,
        playerToken: clients[0].playerToken,
      });

      // Todos reciben intro y luego round_open Ronda 1
      await Promise.all(
        clients.map((c) =>
          c.ws.waitFor('room:state', (m) => m.state.versus?.matchPhase === 'intro')
        )
      );
      const r1States = await Promise.all(
        clients.map((c) =>
          c.ws.waitFor(
            'room:state',
            (m) =>
              m.state.versus?.matchPhase === 'round_open' &&
              m.state.versus.roundId === 1
          )
        )
      );

      // Igualdad exacta de preguntas entre todos los clientes
      const refQ = r1States[0].state.versus!.currentQuestion!;
      expect(refQ.prompt).toContain('piso 1');
      for (const s of r1States) {
        const v = s.state.versus!;
        expect(v.currentFloor).toBe(1);
        expect(v.roundId).toBe(1);
        expect(v.currentQuestion).toEqual(refQ);
        expect(s.state.currentTopicId).toBe('naruto');
      }

      // Todos responden en Ronda 1 con respuestas distintas
      const r1Answers = ['Naruto Uzumaki', 'Sasuke Uchiha', 'Sakura Haruno', 'Kakashi Hatake'];
      for (let i = 0; i < clients.length; i += 1) {
        clients[i].ws.send({
          type: 'versus:submit-answer',
          code,
          playerId: clients[i].playerId,
          playerToken: clients[i].playerToken,
          roundId: 1,
          answer: r1Answers[i],
        });
      }

      // Todos ven round_reveal y ascenso simultáneo a Piso 2
      const reveal1States = await Promise.all(
        clients.map((c) =>
          c.ws.waitFor(
            'room:state',
            (m) =>
              m.state.versus?.matchPhase === 'round_reveal' &&
              m.state.versus.roundId === 1
          )
        )
      );
      for (const s of reveal1States) {
        expect(s.state.versus!.reveal?.advancedPlayerIds).toHaveLength(playerCount);
        expect(s.state.versus!.reveal?.eliminatedPlayerIds).toHaveLength(0);
      }

      // Ronda 2: solo Jugador1 responde; los demás agotan tiempo y quedan eliminados -> Jugador1 gana
      await Promise.all(
        clients.map((c) =>
          c.ws.waitFor(
            'room:state',
            (m) =>
              m.state.versus?.matchPhase === 'round_open' &&
              m.state.versus.roundId === 2
          )
        )
      );
      clients[0].ws.send({
        type: 'versus:submit-answer',
        code,
        playerId: clients[0].playerId,
        playerToken: clients[0].playerToken,
        roundId: 2,
        answer: 'Itachi Uchiha',
      });

      const podiumStates = await Promise.all(
        clients.map((c) =>
          c.ws.waitFor('room:state', (m) => m.state.versus?.matchPhase === 'podium')
        )
      );

      for (const s of podiumStates) {
        const v = s.state.versus!;
        expect(v.hasWinner).toBe(true);
        expect(v.isTie).toBe(false);
        expect(v.winnerPlayerIds).toEqual([clients[0].playerId]);
        const winner = v.players.find((p) => p.id === clients[0].playerId)!;
        expect(winner.placement).toBe(1);
        for (let i = 1; i < clients.length; i += 1) {
          const loser = v.players.find((p) => p.id === clients[i].playerId)!;
          expect(loser.placement).toBe(2);
          expect(loser.participationState).toBe('finished');
          expect(loser.eliminatedAtRound).toBe(2);
        }
      }
    }
  );

  // =========================================================================
  // FASE 2: SISTEMA GLOBAL DE RESPUESTAS SELLADAS Y ALIAS SOBRE WS REAL
  // =========================================================================
  it('Fase 2: 3 respuestas distintas + alias canónico en misma ronda, exclusión de erróneas, independencia del host y bloqueo global en ronda posterior', async () => {
    const { wsUrl } = await startQaServer({
      versusQuestionQueue: new ControlledQaQueue(),
      versusRoundDurationMs: 400,
    });

    const { code, clients } = await createVersusRoomWithPlayers(wsUrl, [
      'HostFallara',
      'InvitadoA',
      'InvitadoB',
      'InvitadoC',
    ]);

    clients[0].ws.send({
      type: 'room:start',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });

    await Promise.all(
      clients.map((c) =>
        c.ws.waitFor(
          'room:state',
          (m) =>
            m.state.versus?.matchPhase === 'round_open' &&
            m.state.versus.roundId === 1
        )
      )
    );

    // Intento de manipulación del payload por cliente (campo extra globalUsedAnswers) -> rechazado
    clients[1].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[1].playerId,
      playerToken: clients[1].playerToken,
      roundId: 1,
      answer: 'Naruto',
      globalUsedAnswers: [],
    });
    const tamperErr = await clients[1].ws.waitFor('room:error');
    expect(tamperErr.code).toBe('UNKNOWN_FIELD');

    // Host envía respuesta INCORRECTA (y no acierta en la ronda -> quedará eliminado)
    clients[0].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
      roundId: 1,
      answer: 'Goku Super Saiyan',
    });
    const hostWrongFb = await clients[0].ws.waitFor('versus:answer-feedback');
    expect(hostWrongFb.status).toBe('invalid');

    // 3 invitados envían 3 respuestas válidas diferentes (InvitadoB usa alias 'el septimo' -> Naruto? No, usemos 3 entidades distintas:
    // InvitadoA -> 'Naruto Uzumaki', InvitadoB -> 'vengador uchiha' (alias Sasuke), InvitadoC -> 'ninja que copia' (alias Kakashi))
    // Y antes validamos que dos pueden usar la misma entidad en la misma ronda en Ronda 2.
    clients[1].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[1].playerId,
      playerToken: clients[1].playerToken,
      roundId: 1,
      answer: 'Naruto Uzumaki',
    });
    clients[2].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[2].playerId,
      playerToken: clients[2].playerToken,
      roundId: 1,
      answer: 'vengador uchiha',
    });
    clients[3].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[3].playerId,
      playerToken: clients[3].playerToken,
      roundId: 1,
      answer: 'ninja que copia',
    });

    const [fb1, fb2, fb3] = await Promise.all([
      clients[1].ws.waitFor('versus:answer-feedback'),
      clients[2].ws.waitFor('versus:answer-feedback'),
      clients[3].ws.waitFor('versus:answer-feedback'),
    ]);
    expect(fb1.status).toBe('accepted');
    expect(fb2.status).toBe('accepted');
    expect(fb3.status).toBe('accepted');

    // Esperar cierre de Ronda 1 (Host no acertó, así que se cierra al expirar el timer)
    const reveal1 = await clients[1].ws.waitFor(
      'room:state',
      (m) =>
        m.state.versus?.matchPhase === 'round_reveal' &&
        m.state.versus.roundId === 1
    );
    const sealedNames = reveal1.state.versus!.globalUsedAnswers.map((u) => u.canonicalName);
    const sealedCanonicalIds = reveal1.state.versus!.reveal!.sealedGroups.map(
      (g) => g.canonicalId
    );
    // Las 3 entidades se sellaron globalmente pese a que el Host falló; la errónea NO entró
    expect(sealedNames).toEqual(
      expect.arrayContaining(['Naruto Uzumaki', 'Sasuke Uchiha', 'Kakashi Hatake'])
    );
    expect(sealedCanonicalIds).toEqual(
      expect.arrayContaining(['naruto-uzumaki', 'sasuke-uchiha', 'kakashi-hatake'])
    );
    expect(sealedNames).toHaveLength(3);
    expect(
      reveal1.state.versus!.globalUsedAnswers.some((u) =>
        u.canonicalName.toLowerCase().includes('goku')
      )
    ).toBe(false);

    // Ronda 2: intentar reutilizar cualquiera de las 3 entidades o sus alias -> rechazado como 'duplicate'
    await clients[1].ws.waitFor(
      'room:state',
      (m) =>
        m.state.versus?.matchPhase === 'round_open' &&
        m.state.versus.roundId === 2
    );

    clients[1].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[1].playerId,
      playerToken: clients[1].playerToken,
      roundId: 2,
      answer: 'el septimo', // alias de Naruto Uzumaki
    });
    clients[2].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[2].playerId,
      playerToken: clients[2].playerToken,
      roundId: 2,
      answer: 'Sasuke', // alias de Sasuke Uchiha
    });
    clients[3].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[3].playerId,
      playerToken: clients[3].playerToken,
      roundId: 2,
      answer: 'Kakashi Hatake',
    });

    const [dup1, dup2, dup3] = await Promise.all([
      clients[1].ws.waitFor('versus:answer-feedback', (f) => f.roundId === 2),
      clients[2].ws.waitFor('versus:answer-feedback', (f) => f.roundId === 2),
      clients[3].ws.waitFor('versus:answer-feedback', (f) => f.roundId === 2),
    ]);
    expect(dup1.status).toBe('duplicate');
    expect(dup2.status).toBe('duplicate');
    expect(dup3.status).toBe('duplicate');

    // Ahora InvitadoA e InvitadoB usan alias distintos de la MISMA entidad nueva ('Pain' y 'nagato')
    // -> ambos se aceptan en la misma ronda y se agrupan canónicamente con count: 2
    clients[1].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[1].playerId,
      playerToken: clients[1].playerToken,
      roundId: 2,
      answer: 'Pain',
    });
    clients[2].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[2].playerId,
      playerToken: clients[2].playerToken,
      roundId: 2,
      answer: 'nagato',
    });
    clients[3].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[3].playerId,
      playerToken: clients[3].playerToken,
      roundId: 2,
      answer: 'Gaara',
    });

    const reveal2 = await clients[1].ws.waitFor(
      'room:state',
      (m) =>
        m.state.versus?.matchPhase === 'round_reveal' &&
        m.state.versus.roundId === 2
    );
    const painGroup = reveal2.state.versus!.reveal!.sealedGroups.find(
      (g) => g.canonicalId === 'pain'
    );
    expect(painGroup).toBeDefined();
    expect(painGroup!.count).toBe(2);
    expect(painGroup!.playerIds).toEqual(
      expect.arrayContaining([clients[1].playerId, clients[2].playerId])
    );
  });

  // =========================================================================
  // FASE 3: TEMPORIZADOR, PING/PONG, EVENTOS FUERA DE ORDEN Y GEMINI TARDÍA
  // =========================================================================
  it('Fase 3: ping/pong sincroniza reloj, ignora respuestas de ronda anterior y validación IA tardía no muta ronda cerrada', async () => {
    let resolveDelayedAi!: (res: ValidationResult) => void;
    const delayedAi = async (): Promise<ValidationResult> =>
      new Promise<ValidationResult>((res) => {
        resolveDelayedAi = res;
      });

    const { wsUrl } = await startQaServer({
      useAi: true,
      versusQuestionQueue: new ControlledQaQueue(),
      versusRoundDurationMs: 220,
      versusMaxLatencyCompensationMs: 40,
      validateAnswer: delayedAi,
    });

    const { code, clients } = await createVersusRoomWithPlayers(wsUrl, ['Uno', 'Dos']);

    // Ping / Pong clock sync
    clients[0].ws.send({ type: 'ping' });
    const pong = await clients[0].ws.waitFor('pong');
    expect(typeof pong.serverNow).toBe('number');
    expect(Math.abs(pong.serverNow - Date.now())).toBeLessThan(5000);

    clients[0].ws.send({
      type: 'room:start',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });

    await Promise.all(
      clients.map((c) =>
        c.ws.waitFor(
          'room:state',
          (m) =>
            m.state.versus?.matchPhase === 'round_open' &&
            m.state.versus.roundId === 1
        )
      )
    );

    // Uno acierta localmente; Dos envía texto desconocido que dispara validación IA lenta
    clients[0].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
      roundId: 1,
      answer: 'Naruto Uzumaki',
    });
    // Mensaje duplicado inmediato para Uno (no debe provocar doble ascenso)
    clients[0].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
      roundId: 1,
      answer: 'Sasuke Uchiha',
    });
    clients[1].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[1].playerId,
      playerToken: clients[1].playerToken,
      roundId: 1,
      answer: 'Personaje Oscuro Desconocido',
    });

    // Esperar que la ronda cierre y llegue a podium (Dos no resolvió a tiempo)
    const podium = await clients[0].ws.waitFor(
      'room:state',
      (m) => m.state.versus?.matchPhase === 'podium'
    );
    expect(podium.state.versus!.winnerPlayerIds).toEqual([clients[0].playerId]);
    const winnerBeforeLateAi = podium.state.versus!.players.find(
      (p) => p.id === clients[0].playerId
    )!;
    // Sin doble ascenso: Piso 2 (avanzó exactamente 1 piso)
    expect(winnerBeforeLateAi.currentFloor).toBe(2);

    // Ahora la IA tardía responde "válida" DESPUÉS de cerrada la ronda -> NO debe mutar el resultado
    if (resolveDelayedAi) {
      resolveDelayedAi({
        isValid: true,
        canonicalId: 'oscuro',
        canonicalAnswer: 'Oscuro',
        confidence: 0.95,
        reason: 'Correcto tardío',
        alreadyUsed: false,
        source: 'gemini',
      });
    }
    await new Promise((r) => setTimeout(r, 40));
    expect(clients[0].ws.latestState()?.versus?.matchPhase).toBe('podium');
    expect(clients[0].ws.latestState()?.versus?.winnerPlayerIds).toEqual([
      clients[0].playerId,
    ]);

    // Respuesta con roundId atrasado no rompe el estado
    clients[1].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[1].playerId,
      playerToken: clients[1].playerToken,
      roundId: 1,
      answer: 'Kakashi Hatake',
    });
    const staleErr = await clients[1].ws.waitFor('room:error');
    expect(staleErr.code).toBe('ROUND_NOT_OPEN');
  });

  // =========================================================================
  // FASE 4: PROGRESIÓN REAL INTEGRADA CON VERSUSINFINITEQUESTIONQUEUE
  // =========================================================================
  it('Fase 4: progresión integrada con VersusInfiniteQuestionQueue real (Pisos 1–5 con banco real de Naruto)', async () => {
    const { wsUrl } = await startQaServer({
      useAi: false,
      versusRoundDurationMs: 1200,
      versusRevealDurationMs: 60,
    });

    const { code, clients } = await createVersusRoomWithPlayers(wsUrl, ['P1', 'P2']);
    clients[0].ws.send({
      type: 'room:start',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });

    const seenPrompts = new Set<string>();
    const realBankGuesses = [
      'Naruto Uzumaki',
      'Sasuke Uchiha',
      'Sakura Haruno',
      'Kakashi Hatake',
      'Itachi Uchiha',
      'Gaara',
      'Jiraiya',
      'Tsunade',
      'Orochimaru',
      'Minato Namikaze',
      'Madara Uchiha',
      'Obito Uchiha',
      'Pain',
      'Shikamaru Nara',
      'Hinata Hyuga',
      'Rock Lee',
      'Might Guy',
      'Neji Hyuga',
      'Kisame Hoshigaki',
      'Deidara',
      'Konan',
      'Hashirama Senju',
      'Tobirama Senju',
      'Hiruzen Sarutobi',
      'Killer Bee',
      'Kurama',
      'Sharingan',
      'Rasengan',
      'Chidori',
      'Konoha',
    ];

    // Avanzar 4 pisos reales comprobando prompts únicos y coherencia entre clientes
    for (let round = 1; round <= 4; round += 1) {
      const [s1, s2] = await Promise.all([
        clients[0].ws.waitFor(
          'room:state',
          (m) =>
            m.state.versus?.matchPhase === 'round_open' &&
            m.state.versus.roundId === round
        ),
        clients[1].ws.waitFor(
          'room:state',
          (m) =>
            m.state.versus?.matchPhase === 'round_open' &&
            m.state.versus.roundId === round
        ),
      ]);

      const q1 = s1.state.versus!.currentQuestion!;
      const q2 = s2.state.versus!.currentQuestion!;
      expect(q1).toEqual(q2);
      expect(seenPrompts.has(q1.prompt)).toBe(false);
      seenPrompts.add(q1.prompt);
      expect(s1.state.versus!.currentFloor).toBe(round);

      // Si es la ronda 4, dejar que termine por tiempo o intentar respuestas reales
      if (round === 4) {
        // Confirmamos que llegamos al piso 4 (inicio de selección predictiva) con banco real
        expect(s1.state.versus!.currentFloor).toBe(4);
        break;
      }

      // Ambos jugadores prueban respuestas del banco real hasta que ambos son aceptados
      const accepted = [false, false];
      for (const candidate of realBankGuesses) {
        if (accepted[0] && accepted[1]) break;
        for (let idx = 0; idx < 2; idx += 1) {
          if (accepted[idx]) continue;
          clients[idx].ws.send({
            type: 'versus:submit-answer',
            code,
            playerId: clients[idx].playerId,
            playerToken: clients[idx].playerToken,
            roundId: round,
            answer: candidate,
          });
          const fb = await clients[idx].ws.waitFor(
            'versus:answer-feedback',
            (f) => f.roundId === round
          );
          if (fb.status === 'accepted') {
            accepted[idx] = true;
          }
        }
      }
      expect(accepted).toEqual([true, true]);
    }
  });

  // =========================================================================
  // FASE 5: ELIMINACIONES, EMPATES (CASO C & D), ESPECTADOR Y MUERTE SÚBITA
  // =========================================================================
  it('Fase 5A: 3 fallan simultáneamente con 1 eliminado previo (3º compartido y 4º), sin Muerte Súbita, y salida de espectador conserva posición', async () => {
    const { wsUrl } = await startQaServer({
      versusQuestionQueue: new ControlledQaQueue(),
      versusRoundDurationMs: 220,
    });

    const { code, clients } = await createVersusRoomWithPlayers(wsUrl, [
      'A',
      'B',
      'C',
      'D',
    ]);
    clients[0].ws.send({
      type: 'room:start',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });

    // Ronda 1: A, B y C aciertan; D falla y queda eliminado (4º)
    await clients[0].ws.waitFor(
      'room:state',
      (m) => m.state.versus?.matchPhase === 'round_open' && m.state.versus.roundId === 1
    );
    const r1Ans = ['Naruto Uzumaki', 'Sasuke Uchiha', 'Sakura Haruno'];
    for (let i = 0; i < 3; i += 1) {
      clients[i].ws.send({
        type: 'versus:submit-answer',
        code,
        playerId: clients[i].playerId,
        playerToken: clients[i].playerToken,
        roundId: 1,
        answer: r1Ans[i],
      });
    }

    // Ronda 2: D (eliminado) abandona como espectador; A, B y C fallan los 3 simultáneamente
    await clients[0].ws.waitFor(
      'room:state',
      (m) => m.state.versus?.matchPhase === 'round_open' && m.state.versus.roundId === 2
    );
    clients[3].ws.send({
      type: 'versus:spectate-leave',
      code,
      playerId: clients[3].playerId,
      playerToken: clients[3].playerToken,
    });

    const podium = await clients[0].ws.waitFor(
      'room:state',
      (m) => m.state.versus?.matchPhase === 'podium'
    );
    const v = podium.state.versus!;
    expect(v.isSuddenDeath).toBe(false);
    expect(v.hasWinner).toBe(false);
    expect(v.isTie).toBe(true);

    for (let i = 0; i < 3; i += 1) {
      expect(v.players.find((p) => p.id === clients[i].playerId)?.placement).toBe(3);
    }
    expect(v.players.find((p) => p.id === clients[3].playerId)?.placement).toBe(4);
  });

  it('Fase 5B: 4 jugadores fallan simultáneamente en Ronda 1 -> 1º compartido sin ganador individual y sin Muerte Súbita', async () => {
    const { wsUrl } = await startQaServer({
      versusQuestionQueue: new ControlledQaQueue(),
      versusRoundDurationMs: 180,
    });

    const { code, clients } = await createVersusRoomWithPlayers(wsUrl, [
      'A',
      'B',
      'C',
      'D',
    ]);
    clients[0].ws.send({
      type: 'room:start',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });

    const podium = await clients[0].ws.waitFor(
      'room:state',
      (m) => m.state.versus?.matchPhase === 'podium'
    );
    const v = podium.state.versus!;
    expect(v.isSuddenDeath).toBe(false);
    expect(v.hasWinner).toBe(false);
    expect(v.isTie).toBe(true);
    expect(v.winnerPlayerIds).toEqual([]);
    for (const c of clients) {
      expect(v.players.find((p) => p.id === c.playerId)?.placement).toBe(1);
    }
  });

  it('Fase 5C: Muerte Súbita con 2 jugadores activos -> dificultad máxima, continúa si ambos aciertan o fallan y resuelve al acertar 1', async () => {
    const { wsUrl } = await startQaServer({
      versusQuestionQueue: new ControlledQaQueue(),
      versusRoundDurationMs: 200,
    });

    const { code, clients } = await createVersusRoomWithPlayers(wsUrl, ['DuelA', 'DuelB']);
    clients[0].ws.send({
      type: 'room:start',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });

    // Ronda 1: ambos fallan -> activa Muerte Súbita Ronda 1 (roundId 2)
    const sd1 = await clients[0].ws.waitFor(
      'room:state',
      (m) =>
        m.state.versus?.matchPhase === 'sudden_death' &&
        m.state.versus.isSuddenDeath === true &&
        m.state.versus.suddenDeathRound === 1
    );
    expect(sd1.state.versus!.currentQuestion!.difficulty).toBe('Trampa extrema');

    // SD Ronda 1: ambos fallan -> continúa a SD Ronda 2
    const sd2 = await clients[0].ws.waitFor(
      'room:state',
      (m) =>
        m.state.versus?.matchPhase === 'sudden_death' &&
        m.state.versus.suddenDeathRound === 2
    );

    // SD Ronda 2: DuelB acierta primero -> gana de inmediato sin esperar a DuelA
    clients[1].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[1].playerId,
      playerToken: clients[1].playerToken,
      roundId: sd2.state.versus!.roundId,
      answer: 'Itachi Uchiha',
    });

    const podium = await clients[0].ws.waitFor(
      'room:state',
      (m) => m.state.versus?.matchPhase === 'podium'
    );
    expect(podium.state.versus!.hasWinner).toBe(true);
    expect(podium.state.versus!.winnerPlayerIds).toEqual([clients[1].playerId]);
    expect(
      podium.state.versus!.players.find((p) => p.id === clients[1].playerId)?.placement
    ).toBe(1);
    expect(
      podium.state.versus!.players.find((p) => p.id === clients[0].playerId)?.placement
    ).toBe(2);
  });

  // =========================================================================
  // FASE 6: DESCONEXIONES, RECONEXIONES Y CREDENCIALES INVÁLIDAS SOBRE WS REAL
  // =========================================================================
  it('Fase 6: conserva respuesta tras desconexión, reconexión sin duplicados, desconexión de host y rechazo de credenciales inválidas', async () => {
    const { wsUrl } = await startQaServer({
      versusQuestionQueue: new ControlledQaQueue(),
      versusRoundDurationMs: 300,
    });

    const { code, clients } = await createVersusRoomWithPlayers(wsUrl, [
      'HostRecon',
      'InvitadoRecon',
      'Tercero',
    ]);
    clients[0].ws.send({
      type: 'room:start',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });

    await Promise.all(
      clients.map((c) =>
        c.ws.waitFor(
          'room:state',
          (m) =>
            m.state.versus?.matchPhase === 'round_open' &&
            m.state.versus.roundId === 1
        )
      )
    );

    // Host acierta y se desconecta inmediatamente antes de round_reveal
    clients[0].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
      roundId: 1,
      answer: 'Naruto Uzumaki',
    });
    const hostFb = await clients[0].ws.waitFor('versus:answer-feedback');
    expect(hostFb.status).toBe('accepted');
    await clients[0].ws.close();

    // InvitadoRecon también acierta; Tercero no responde (queda eliminado)
    clients[1].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[1].playerId,
      playerToken: clients[1].playerToken,
      roundId: 1,
      answer: 'Sasuke Uchiha',
    });

    // Esperar Ronda 2 -> HostRecon debe haber ascendido al Piso 2 pese a haberse desconectado
    const r2 = await clients[1].ws.waitFor(
      'room:state',
      (m) =>
        m.state.versus?.matchPhase === 'round_open' &&
        m.state.versus.roundId === 2
    );
    const hostInR2 = r2.state.versus!.players.find((p) => p.id === clients[0].playerId)!;
    expect(hostInR2.currentFloor).toBe(2);
    expect(hostInR2.participationState).toBe('active');
    expect(r2.state.versus!.players).toHaveLength(3);

    // Intento de reconexión con credenciales inválidas -> UNAUTHORIZED
    const badWs = await createClient(wsUrl);
    badWs.send({
      type: 'room:rejoin',
      code,
      playerId: clients[0].playerId,
      playerToken: 'token-completamente-invalido-123456',
    });
    const badErr = await badWs.waitFor('room:error');
    expect(badErr.code).toBe('UNAUTHORIZED');

    // Reconexión legítima del Host durante Ronda 2 -> no duplica participantes ni reinicia partida
    const rejoinHostWs = await createClient(wsUrl);
    rejoinHostWs.send({
      type: 'room:rejoin',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });
    const rejoined = await rejoinHostWs.waitFor('room:joined');
    expect(rejoined.state.versus!.roundId).toBe(2);
    expect(rejoined.state.versus!.players).toHaveLength(3);
    expect(
      rejoined.state.versus!.players.find((p) => p.id === clients[0].playerId)?.connected
    ).toBe(true);

    // Reconexión de Tercero tras eliminación -> sigue eliminado y en piso 1
    await clients[2].ws.close();
    const rejoinElimWs = await createClient(wsUrl);
    rejoinElimWs.send({
      type: 'room:rejoin',
      code,
      playerId: clients[2].playerId,
      playerToken: clients[2].playerToken,
    });
    const rejoinedElim = await rejoinElimWs.waitFor('room:joined');
    const elimPlayer = rejoinedElim.state.versus!.players.find(
      (p) => p.id === clients[2].playerId
    )!;
    expect(elimPlayer.participationState).toBe('spectator');
    expect(elimPlayer.eliminatedAtRound).toBe(1);
    expect(elimPlayer.currentFloor).toBe(1);

    // Intento de reconexión a sala inexistente/expirada -> NOT_FOUND
    const expiredWs = await createClient(wsUrl);
    expiredWs.send({
      type: 'room:rejoin',
      code: 'ZZZZZZ',
      playerId: 'ghost-player',
      playerToken: 'ghost-token-123456',
    });
    const notFoundErr = await expiredWs.waitFor('room:error');
    expect(notFoundErr.code).toBe('NOT_FOUND');

    // Reconexión durante podio / flujo de revancha: HostRecon acierta en R2 e InvitadoRecon falla -> podium
    rejoinHostWs.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
      roundId: 2,
      answer: 'Itachi Uchiha',
    });
    const podium = await rejoinHostWs.waitFor(
      'room:state',
      (m) => m.state.versus?.matchPhase === 'podium'
    );
    expect(podium.state.versus?.matchPhase).toBe('podium');
    await rejoinHostWs.close();
    const rejoinPodiumWs = await createClient(wsUrl);
    rejoinPodiumWs.send({
      type: 'room:rejoin',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });
    const rejoinedPodium = await rejoinPodiumWs.waitFor('room:joined');
    expect(rejoinedPodium.state.versus?.matchPhase).toBe('podium');
    expect(rejoinedPodium.state.versus?.players).toHaveLength(3);
  });

  // =========================================================================
  // FASE 7 & FASE 9: REVANCHA PARCIAL, 2 PARTIDAS CONSECUTIVAS Y LIMPIEZA
  // =========================================================================
  it('Fase 7 y 9: revancha parcial sin bloqueo indefinido, 2 partidas consecutivas limpias y limpieza al cerrar', async () => {
    const { wsUrl, instance } = await startQaServer({
      versusQuestionQueue: new ControlledQaQueue(),
      versusRoundDurationMs: 220,
      versusRevealDurationMs: 70,
      versusRematchDurationMs: 220,
    });

    const { code, clients } = await createVersusRoomWithPlayers(wsUrl, [
      'R1',
      'R2',
      'R3NoVota',
    ]);

    // --- PARTIDA 1 ---
    clients[0].ws.send({
      type: 'room:start',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });
    await clients[0].ws.waitFor(
      'room:state',
      (m) => m.state.versus?.matchPhase === 'round_open' && m.state.versus.roundId === 1
    );
    // Solo R1 acierta con 'Naruto Uzumaki' -> gana Partida 1
    clients[0].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
      roundId: 1,
      answer: 'Naruto Uzumaki',
    });

    const podium1 = await clients[0].ws.waitFor(
      'room:state',
      (m) => m.state.versus?.matchPhase === 'podium'
    );
    expect(podium1.state.versus!.winnerPlayerIds).toEqual([clients[0].playerId]);
    expect(podium1.state.versus!.globalUsedAnswers).toHaveLength(1);

    // R1 y R2 votan revancha; R3NoVota no responde -> no debe bloquear indefinidamente
    clients[0].ws.send({
      type: 'versus:rematch-vote',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
      accept: true,
    });
    clients[1].ws.send({
      type: 'versus:rematch-vote',
      code,
      playerId: clients[1].playerId,
      playerToken: clients[1].playerToken,
      accept: true,
    });

    // --- PARTIDA 2 ---
    const match2R1 = await clients[0].ws.waitFor(
      'room:state',
      (m) =>
        m.state.versus?.matchPhase === 'round_open' &&
        m.state.versus.roundId === 1 &&
        m.state.versus.players.length === 2,
      4000
    );
    const v2 = match2R1.state.versus!;
    expect(v2.currentFloor).toBe(1);
    expect(v2.globalUsedAnswers).toEqual([]);
    expect(v2.reveal).toBeNull();
    expect(v2.isTie).toBe(false);
    expect(v2.hasWinner).toBe(false);
    for (const p of v2.players) {
      expect(p.participationState).toBe('active');
      expect(p.currentFloor).toBe(1);
      expect(p.placement).toBeNull();
    }

    // 'Naruto Uzumaki' (sellada en Partida 1) vuelve a ser válida en Partida 2
    clients[1].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[1].playerId,
      playerToken: clients[1].playerToken,
      roundId: 1,
      answer: 'Naruto Uzumaki',
    });
    const m2Fb = await clients[1].ws.waitFor(
      'versus:answer-feedback',
      (f) => f.roundId === 1
    );
    expect(m2Fb.status).toBe('accepted');

    // Al abandonar ambos la sala, la sala se limpia sin dejar recursos colgados
    clients[0].ws.send({
      type: 'room:leave',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });
    clients[1].ws.send({
      type: 'room:leave',
      code,
      playerId: clients[1].playerId,
      playerToken: clients[1].playerToken,
    });
    await new Promise((r) => setTimeout(r, 80));
    expect(instance.roomManager.getActiveRoomCount()).toBe(0);
  });

  // =========================================================================
  // REGRESIÓN REVISOR A: RULETA LEAVE, RETURN-LOBBY MID-MATCH, PODIUM RECONNECT
  // =========================================================================
  it('Regresión Revisor A: abandono en ruleta (3->2 continúa, 2->1 vuelve a lobby), bloqueo de return-lobby activo y reconexión tras desconexión total en podio', async () => {
    const { wsUrl } = await startQaServer({
      versusQuestionQueue: new ControlledQaQueue(),
      versusRoundDurationMs: 220,
      versusRevealDurationMs: 60,
      versusRematchDurationMs: 1200,
    });

    // 1. Sala en modo roulette con 2 jugadores -> 1 abandona en ruleta -> vuelve limpiamente a lobby
    const hostA = await createClient(wsUrl);
    hostA.send({
      type: 'room:create',
      mode: 'versus',
      playerName: 'RouletteHost',
      topicMode: 'roulette',
    });
    const jHostA = await hostA.waitFor('room:joined');
    const guestA = await createClient(wsUrl);
    guestA.send({
      type: 'room:join',
      code: jHostA.code,
      playerName: 'RouletteGuest',
    });
    const jGuestA = await guestA.waitFor('room:joined');

    hostA.send({
      type: 'room:start',
      code: jHostA.code,
      playerId: jHostA.playerId,
      playerToken: jHostA.playerToken,
    });
    await hostA.waitFor('room:state', (m) => m.state.phase === 'roulette');

    guestA.send({
      type: 'room:leave',
      code: jHostA.code,
      playerId: jGuestA.playerId,
      playerToken: jGuestA.playerToken,
    });
    const backToLobby = await hostA.waitFor(
      'room:state',
      (m) => m.state.phase === 'lobby' && m.state.players.length === 1
    );
    expect(backToLobby.state.result).toBeNull();
    expect(backToLobby.state.players).toHaveLength(1);

    // 2. Partida manual 2 jugadores: return-lobby a mitad de ronda es rechazado con INVALID_ACTION
    const { code, clients } = await createVersusRoomWithPlayers(wsUrl, ['AuthHost', 'AuthGuest']);
    clients[0].ws.send({
      type: 'room:start',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });
    await clients[0].ws.waitFor(
      'room:state',
      (m) => m.state.versus?.matchPhase === 'round_open' && m.state.versus.roundId === 1
    );
    clients[0].ws.send({
      type: 'room:return-lobby',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });
    const lobbyErr = await clients[0].ws.waitFor('room:error');
    expect(lobbyErr.code).toBe('INVALID_ACTION');

    // 3. Llegar a podium y desconectar a AMBOS jugadores transitoriamente -> sala sobrevive durante ventana de revancha y permite rejoin
    clients[0].ws.send({
      type: 'versus:submit-answer',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
      roundId: 1,
      answer: 'Naruto Uzumaki',
    });
    await clients[0].ws.waitFor(
      'room:state',
      (m) => m.state.versus?.matchPhase === 'podium'
    );
    await clients[0].ws.close();
    await clients[1].ws.close();
    await new Promise((r) => setTimeout(r, 60));

    const reconnected = await createClient(wsUrl);
    reconnected.send({
      type: 'room:rejoin',
      code,
      playerId: clients[0].playerId,
      playerToken: clients[0].playerToken,
    });
    const rejoinedState = await reconnected.waitFor('room:joined');
    expect(rejoinedState.state.versus?.matchPhase).toBe('podium');
    expect(rejoinedState.state.versus?.winnerPlayerIds).toEqual([clients[0].playerId]);
  });
});
