/**
 * Lote 1 — Continuación consensuada (botón Continuar) y temporizador autoritativo de 10s.
 * Cubre Pruebas A, B, C, D, E, F (deterministas) y G (WebSocket real con 10.000 ms reales de producción).
 */

import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { ServerRoomMessage } from '../src/game/roomTypes';
import {
  CAPITAN_OTAKU_OPENING_TURN_MS,
  CAPITAN_OTAKU_REVEAL_DURATION_MS,
  CapitanOtakuMatchEngine,
} from '../src/server/capitanOtakuMatchEngine';
import { CapitanOtakuQuestionProvider } from '../src/server/capitanOtakuQuestionProvider';
import { createAnimeTowerServer } from '../src/server/createAppServer';
import { runMigrations } from '../src/server/db/migrator';
import { parseAndValidateWsMessage } from '../src/server/security/validators';
import { PgliteTestDatabase } from './helpers/pgliteExecutor';

async function makeQuestions() {
  const provider = new CapitanOtakuQuestionProvider({ anilistClient: null });
  return provider.prepareMatchSequence({ count: 7 });
}

function enterRoundReveal(engine: CapitanOtakuMatchEngine, startNowMs: number) {
  engine.startNextRound(startNowMs);
  const s1 = engine.getPublicState();
  const firstId = s1.turnPlayerId!;
  const secondId = s1.players.find((p) => p.id !== firstId)!.id;

  const r1 = engine.submitAction({
    playerId: firstId,
    actionId: `r${s1.roundNumber}-bid-1`,
    turnSeq: s1.turnSeq,
    action: { kind: 'raiseBid', bid: '1' },
    nowMs: startNowMs + 500,
  });
  expect(r1.ok).toBe(true);

  const s2 = engine.getPublicState();
  const revealStartMs = startNowMs + 1_000;
  const r2 = engine.submitAction({
    playerId: secondId,
    actionId: `r${s1.roundNumber}-crew-2`,
    turnSeq: s2.turnSeq,
    action: { kind: 'joinCrew' },
    nowMs: revealStartMs,
  });
  expect(r2.ok).toBe(true);
  expect(engine.getPublicState().phase).toBe('round_reveal');

  return { firstId, secondId, revealStartMs, state: engine.getPublicState() };
}

function connectRealWs(port: number) {
  const messages: ServerRoomMessage[] = [];
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/rooms`);

  const ready = new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });

  ws.on('message', (data) => {
    messages.push(JSON.parse(String(data)) as ServerRoomMessage);
  });

  async function waitFor<T extends ServerRoomMessage>(
    predicate: (msg: ServerRoomMessage) => msg is T,
    timeoutMs: number
  ): Promise<T> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const found = messages.find(predicate);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 35));
    }
    throw new Error(
      `Timed out after ${timeoutMs}ms waiting for WS message. Received: ${messages.map((m) => m.type).join(', ')}`
    );
  }

  return {
    ws,
    messages,
    ready,
    waitFor,
    send(payload: unknown) {
      ws.send(JSON.stringify(payload));
    },
    close() {
      ws.close();
    },
  };
}

describe('Lote 1 — Motor de continuación consensuada (Pruebas A–F)', () => {
  it('Prueba A: consenso completo avanza inmediatamente y otorga 20s al nuevo primer turno', async () => {
    const questions = await makeQuestions();
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-continue-a',
      players: [
        { id: 'p1', seatIndex: 0, name: 'Akira', avatarId: 'classic_climber' },
        { id: 'p2', seatIndex: 1, name: 'Ren', avatarId: 'classic_climber' },
      ],
      questions,
    });

    const { firstId, secondId, revealStartMs, state } = enterRoundReveal(engine, 100_000);
    expect(state.revealStartedAtMs).toBe(revealStartMs);
    expect(state.revealEndsAtMs).toBe(revealStartMs + CAPITAN_OTAKU_REVEAL_DURATION_MS);
    expect(CAPITAN_OTAKU_REVEAL_DURATION_MS).toBe(10_000);
    expect(state.revealRequiredPlayerIds).toEqual(['p1', 'p2']);
    expect(state.revealContinuePlayerIds).toEqual([]);

    // Primer jugador confirma -> NO avanza
    const c1 = engine.confirmContinue({
      playerId: firstId,
      roundNumber: 1,
      nowMs: revealStartMs + 800,
    });
    expect(c1.ok).toBe(true);
    if (c1.ok) {
      expect(c1.deduplicated).toBe(false);
      expect(c1.consensusReached).toBe(false);
      expect(c1.advanced).toBe(false);
      expect(c1.phase).toBe('round_reveal');
    }
    expect(engine.getPublicState().revealContinuePlayerIds).toEqual([firstId]);

    // Segundo jugador confirma -> avanza inmediatamente sin esperar los 10s
    const c2 = engine.confirmContinue({
      playerId: secondId,
      roundNumber: 1,
      nowMs: revealStartMs + 1_200,
    });
    expect(c2.ok).toBe(true);
    if (c2.ok) {
      expect(c2.consensusReached).toBe(true);
      expect(c2.advanced).toBe(true);
      expect(c2.phase).toBe('next_round');
    }

    engine.startNextRound(revealStartMs + 1_200);
    const r2 = engine.getPublicState();
    expect(r2.roundNumber).toBe(2);
    expect(r2.phase).toBe('betting');
    expect(r2.turnDurationMs).toBe(CAPITAN_OTAKU_OPENING_TURN_MS);
    expect(r2.turnDurationMs).toBe(20_000);
  });

  it('Prueba B: timeout automático a 10s sin penalizar al jugador que no confirmó', async () => {
    const questions = await makeQuestions();
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-continue-b',
      players: [
        { id: 'p1', seatIndex: 0, name: 'Akira', avatarId: 'classic_climber' },
        { id: 'p2', seatIndex: 1, name: 'Ren', avatarId: 'classic_climber' },
      ],
      questions,
    });

    const { firstId, secondId, revealStartMs, state } = enterRoundReveal(engine, 200_000);
    const scoreBefore = Object.fromEntries(state.players.map((p) => [p.id, p.score]));

    const c1 = engine.confirmContinue({
      playerId: firstId,
      roundNumber: 1,
      nowMs: revealStartMs + 1_000,
    });
    expect(c1.ok).toBe(true);

    // Antes del deadline NO avanza
    expect(
      engine.handleRevealTimeout({
        expectedRoundNumber: 1,
        expectedRevealGeneration: state.revealGeneration,
        nowMs: revealStartMs + 9_999,
      })
    ).toBe(false);
    expect(engine.getPublicState().phase).toBe('round_reveal');

    // Al cumplirse exactamente 10s avanza automáticamente sin penalización
    expect(
      engine.handleRevealTimeout({
        expectedRoundNumber: 1,
        expectedRevealGeneration: state.revealGeneration,
        nowMs: revealStartMs + 10_000,
      })
    ).toBe(true);
    const after = engine.getPublicState();
    expect(after.phase).toBe('next_round');
    expect(after.players.find((p) => p.id === secondId)?.score).toBe(scoreBefore[secondId]);
  });

  it('Prueba C: nadie confirma -> avanza exactamente una vez al expirar el deadline', async () => {
    const questions = await makeQuestions();
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-continue-c',
      players: [
        { id: 'p1', seatIndex: 0, name: 'Akira', avatarId: 'classic_climber' },
        { id: 'p2', seatIndex: 1, name: 'Ren', avatarId: 'classic_climber' },
      ],
      questions,
    });

    const { revealStartMs, state } = enterRoundReveal(engine, 300_000);
    expect(
      engine.handleRevealTimeout({
        expectedRoundNumber: 1,
        expectedRevealGeneration: state.revealGeneration,
        nowMs: revealStartMs + 10_000,
      })
    ).toBe(true);
    expect(engine.getPublicState().phase).toBe('next_round');

    // Segundo intento idempotente -> false
    expect(
      engine.handleRevealTimeout({
        expectedRoundNumber: 1,
        expectedRevealGeneration: state.revealGeneration,
        nowMs: revealStartMs + 11_000,
      })
    ).toBe(false);
  });

  it('Prueba D: desconexión NO quita del grupo requerido; reconexión preserva deadline y votos previos', async () => {
    const questions = await makeQuestions();
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-continue-d',
      players: [
        { id: 'p1', seatIndex: 0, name: 'Akira', avatarId: 'classic_climber' },
        { id: 'p2', seatIndex: 1, name: 'Ren', avatarId: 'classic_climber' },
      ],
      questions,
    });

    const { firstId, secondId, revealStartMs, state } = enterRoundReveal(engine, 400_000);
    const originalDeadline = state.revealEndsAtMs;
    engine.confirmContinue({ playerId: firstId, roundNumber: 1, nowMs: revealStartMs + 500 });

    // Desconexión temporal de P2
    engine.setPlayerConnection(secondId, false);
    const duringDc = engine.getPublicState();
    expect(duringDc.phase).toBe('round_reveal');
    expect(duringDc.revealRequiredPlayerIds).toContain(secondId);
    expect(duringDc.revealContinuePlayerIds).toEqual([firstId]);
    expect(duringDc.revealEndsAtMs).toBe(originalDeadline);

    // Reconexión de P2 dentro de los 10s
    engine.setPlayerConnection(secondId, true);
    const afterReconnect = engine.getPublicState();
    expect(afterReconnect.revealEndsAtMs).toBe(originalDeadline);
    expect(afterReconnect.revealContinuePlayerIds).toEqual([firstId]);

    const c2 = engine.confirmContinue({
      playerId: secondId,
      roundNumber: 1,
      nowMs: revealStartMs + 4_000,
    });
    expect(c2.ok && c2.advanced).toBe(true);
    expect(engine.getPublicState().phase).toBe('next_round');
  });

  it('Prueba E: abandono explícito retira del grupo requerido y dispara avance inmediato si hay consenso', async () => {
    const questions = await makeQuestions();
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-continue-e',
      players: [
        { id: 'p1', seatIndex: 0, name: 'Akira', avatarId: 'classic_climber' },
        { id: 'p2', seatIndex: 1, name: 'Ren', avatarId: 'classic_climber' },
      ],
      questions,
    });

    const { firstId, secondId, revealStartMs } = enterRoundReveal(engine, 500_000);
    engine.confirmContinue({ playerId: firstId, roundNumber: 1, nowMs: revealStartMs + 500 });
    expect(engine.getPublicState().phase).toBe('round_reveal');

    // P2 abandona explícitamente -> consenso entre los que quedan (solo P1, ya confirmó)
    engine.markPlayerLeft(secondId, revealStartMs + 1_200);
    expect(engine.getPublicState().phase).toBe('next_round');

    // P2 ya no puede confirmar después de abandonar
    const rejected = engine.confirmContinue({
      playerId: secondId,
      roundNumber: 1,
      nowMs: revealStartMs + 1_300,
    });
    expect(rejected.ok).toBe(false);
  });

  it('Prueba F: idempotencia, callback antiguo, carrera en deadline, jugador ajeno y validación estricta', async () => {
    const questions = await makeQuestions();
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-continue-f',
      players: [
        { id: 'p1', seatIndex: 0, name: 'Akira', avatarId: 'classic_climber' },
        { id: 'p2', seatIndex: 1, name: 'Ren', avatarId: 'classic_climber' },
      ],
      questions,
    });

    const { firstId, secondId, revealStartMs, state } = enterRoundReveal(engine, 600_000);
    const gen1 = state.revealGeneration;

    // Doble confirmación del mismo jugador es idempotente
    const dup1 = engine.confirmContinue({ playerId: firstId, roundNumber: 1, nowMs: revealStartMs + 100 });
    const dup2 = engine.confirmContinue({ playerId: firstId, roundNumber: 1, nowMs: revealStartMs + 200 });
    expect(dup1.ok && !dup1.deduplicated).toBe(true);
    expect(dup2.ok && dup2.deduplicated).toBe(true);
    expect(engine.getPublicState().revealContinuePlayerIds).toEqual([firstId]);

    // Jugador ajeno rechazado
    const outsider = engine.confirmContinue({
      playerId: 'outsider',
      roundNumber: 1,
      nowMs: revealStartMs + 300,
    });
    expect(outsider.ok).toBe(false);
    if (!outsider.ok) expect(outsider.code).toBe('PLAYER_NOT_FOUND');

    // Confirmación exactamente al vencimiento del deadline es rechazada con REVEAL_EXPIRED
    const expired = engine.confirmContinue({
      playerId: secondId,
      roundNumber: 1,
      nowMs: revealStartMs + 10_000,
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.code).toBe('REVEAL_EXPIRED');

    // Avance a Ronda 2
    expect(
      engine.handleRevealTimeout({
        expectedRoundNumber: 1,
        expectedRevealGeneration: gen1,
        nowMs: revealStartMs + 10_000,
      })
    ).toBe(true);
    engine.startNextRound(revealStartMs + 10_000);

    // Acción tardía sobre Ronda 1 es rechazada
    const stale = engine.confirmContinue({
      playerId: secondId,
      roundNumber: 1,
      nowMs: revealStartMs + 10_500,
    });
    expect(stale.ok).toBe(false);

    // Cerrar Ronda 2 (ya está en betting) para probar callback antiguo con gen1 sobre gen2
    const r2s1 = engine.getPublicState();
    const r2First = r2s1.turnPlayerId!;
    const r2Second = r2s1.players.find((p) => p.id !== r2First)!.id;
    engine.submitAction({
      playerId: r2First,
      actionId: 'f-r2-1',
      turnSeq: r2s1.turnSeq,
      action: { kind: 'raiseBid', bid: '1' },
      nowMs: revealStartMs + 10_200,
    });
    const r2s2 = engine.getPublicState();
    engine.submitAction({
      playerId: r2Second,
      actionId: 'f-r2-2',
      turnSeq: r2s2.turnSeq,
      action: { kind: 'joinCrew' },
      nowMs: revealStartMs + 10_500,
    });
    expect(engine.getPublicState().phase).toBe('round_reveal');
    expect(engine.getPublicState().revealGeneration).toBeGreaterThan(gen1);
    expect(
      engine.handleRevealTimeout({
        expectedRoundNumber: 2,
        expectedRevealGeneration: gen1, // generación vieja
        nowMs: revealStartMs + 30_000,
      })
    ).toBe(false);
    expect(engine.getPublicState().phase).toBe('round_reveal');

    // Validador WebSocket rechaza campos extra o roundNumber inválido y acepta válido
    expect(
      parseAndValidateWsMessage(
        JSON.stringify({
          type: 'captain:continue',
          code: 'ABC123',
          playerId: 'p1',
          playerToken: 'tok',
          roundNumber: 1,
          extraField: true,
        })
      ).ok
    ).toBe(false);
    expect(
      parseAndValidateWsMessage(
        JSON.stringify({
          type: 'captain:continue',
          code: 'ABC123',
          playerId: 'p1',
          playerToken: 'tok',
          roundNumber: 0,
        })
      ).ok
    ).toBe(false);
    expect(
      parseAndValidateWsMessage(
        JSON.stringify({
          type: 'captain:continue',
          code: 'ABC123',
          playerId: 'p1',
          playerToken: 'tok',
          roundNumber: 1,
        })
      ).ok
    ).toBe(true);
  });
});

describe('Lote 1 — WebSocket real con timer autoritativo de 10.000 ms (Prueba G)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  async function startProductionRevealServer() {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    const server = createAnimeTowerServer({
      database: db,
      security: { isProduction: false, allowedOrigins: [] },
      roomManagerOptions: {
        useAi: false,
        captainQuestionProvider: new CapitanOtakuQuestionProvider({ anilistClient: null }),
        captainIntroDurationMs: 250,
        // SIN reducir captainRevealDurationMs: usa los 10.000 ms reales de producción
      },
    });
    await new Promise<void>((resolve) => {
      server.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    cleanups.push(async () => {
      await server.close();
      await db.close();
    });
    return { port };
  }

  it(
    'Prueba G: consenso inmediato + timeout real de 10s con desconexión/reconexión y token inválido',
    async () => {
      const { port } = await startProductionRevealServer();
      const c1 = connectRealWs(port);
      const c2 = connectRealWs(port);
      await Promise.all([c1.ready, c2.ready]);

      c1.send({ type: 'room:create', mode: 'capitan-otaku', playerName: 'Akira' });
      const j1 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> => m.type === 'room:joined',
        5_000
      );
      c2.send({ type: 'room:join', code: j1.code, playerName: 'Ren' });
      const j2 = await c2.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> => m.type === 'room:joined',
        5_000
      );

      c1.send({ type: 'room:start', code: j1.code, playerId: j1.playerId, playerToken: j1.playerToken });

      // Ronda 1 betting -> ambos cierran rápido
      const r1t1 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'betting' &&
          m.state.captainOtaku?.roundNumber === 1,
        5_000
      );
      const firstP = r1t1.state.captainOtaku!.turnPlayerId === j1.playerId ? { ws: c1, j: j1 } : { ws: c2, j: j2 };
      const secondP = firstP.j.playerId === j1.playerId ? { ws: c2, j: j2 } : { ws: c1, j: j1 };

      firstP.ws.send({
        type: 'captain:action',
        code: j1.code,
        playerId: firstP.j.playerId,
        playerToken: firstP.j.playerToken,
        actionId: 'g-r1-1',
        turnSeq: r1t1.state.captainOtaku!.turnSeq,
        action: { kind: 'raiseBid', bid: '1' },
      });
      const r1t2 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'betting' &&
          m.state.captainOtaku?.turnSeq === 2,
        4_000
      );
      secondP.ws.send({
        type: 'captain:action',
        code: j1.code,
        playerId: secondP.j.playerId,
        playerToken: secondP.j.playerToken,
        actionId: 'g-r1-2',
        turnSeq: r1t2.state.captainOtaku!.turnSeq,
        action: { kind: 'joinCrew' },
      });

      const r1Reveal = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'round_reveal' &&
          m.state.captainOtaku?.roundNumber === 1,
        4_000
      );
      const r1Cap = r1Reveal.state.captainOtaku!;
      expect(r1Cap.revealEndsAtMs! - r1Cap.revealStartedAtMs!).toBe(10_000);
      expect(r1Cap.revealRequiredPlayerIds).toHaveLength(2);

      // Token inválido rechazado sin avanzar
      c1.send({
        type: 'captain:continue',
        code: j1.code,
        playerId: j1.playerId,
        playerToken: 'TOKEN_INVALIDO',
        roundNumber: 1,
      });
      await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:error' }> => m.type === 'room:error',
        3_000
      );

      // G1: Consenso inmediato (P1 -> espera, P2 -> avanza en <2s, mucho antes de 10s!)
      const consensusStart = Date.now();
      c1.send({
        type: 'captain:continue',
        code: j1.code,
        playerId: j1.playerId,
        playerToken: j1.playerToken,
        roundNumber: 1,
      });
      const afterC1 = await c2.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'round_reveal' &&
          m.state.captainOtaku.revealContinuePlayerIds.includes(j1.playerId),
        3_000
      );
      expect(afterC1.state.captainOtaku!.phase).toBe('round_reveal');

      c2.send({
        type: 'captain:continue',
        code: j1.code,
        playerId: j2.playerId,
        playerToken: j2.playerToken,
        roundNumber: 1,
      });
      const r2t1 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'betting' &&
          m.state.captainOtaku?.roundNumber === 2,
        3_000
      );
      const consensusElapsed = Date.now() - consensusStart;
      expect(consensusElapsed).toBeLessThan(3_000);
      expect(r2t1.state.captainOtaku!.turnDurationMs).toBe(20_000);

      // G2: Ronda 2 -> revelar -> P1 confirma -> P2 se desconecta y reconecta (preserva deadline y voto P1) -> timeout real 10s
      const r2First = r2t1.state.captainOtaku!.turnPlayerId === j1.playerId ? { ws: c1, j: j1 } : { ws: c2, j: j2 };
      const r2Second = r2First.j.playerId === j1.playerId ? { ws: c2, j: j2 } : { ws: c1, j: j1 };
      r2First.ws.send({
        type: 'captain:action',
        code: j1.code,
        playerId: r2First.j.playerId,
        playerToken: r2First.j.playerToken,
        actionId: 'g-r2-1',
        turnSeq: r2t1.state.captainOtaku!.turnSeq,
        action: { kind: 'raiseBid', bid: '1' },
      });
      const r2t2 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'betting' &&
          m.state.captainOtaku?.roundNumber === 2 &&
          m.state.captainOtaku?.turnSeq === r2t1.state.captainOtaku!.turnSeq + 1,
        4_000
      );
      r2Second.ws.send({
        type: 'captain:action',
        code: j1.code,
        playerId: r2Second.j.playerId,
        playerToken: r2Second.j.playerToken,
        actionId: 'g-r2-2',
        turnSeq: r2t2.state.captainOtaku!.turnSeq,
        action: { kind: 'desert' },
      });

      const r2Reveal = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'round_reveal' &&
          m.state.captainOtaku?.roundNumber === 2,
        4_000
      );
      const originalR2Deadline = r2Reveal.state.captainOtaku!.revealEndsAtMs!;
      const r2RevealEnteredAt = Date.now();

      c1.send({
        type: 'captain:continue',
        code: j1.code,
        playerId: j1.playerId,
        playerToken: j1.playerToken,
        roundNumber: 2,
      });
      await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.roundNumber === 2 &&
          m.state.captainOtaku.revealContinuePlayerIds.includes(j1.playerId),
        3_000
      );

      // P2 se desconecta y reconecta
      c2.close();
      await new Promise((r) => setTimeout(r, 300));
      const c2Re = connectRealWs(port);
      await c2Re.ready;
      c2Re.send({
        type: 'room:rejoin',
        code: j1.code,
        playerId: j2.playerId,
        playerToken: j2.playerToken,
      });
      const rejoined = await c2Re.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> => m.type === 'room:joined',
        4_000
      );
      expect(rejoined.state.captainOtaku!.revealEndsAtMs).toBe(originalR2Deadline);
      expect(rejoined.state.captainOtaku!.revealContinuePlayerIds).toContain(j1.playerId);
      expect(rejoined.state.captainOtaku!.revealRequiredPlayerIds).toContain(j2.playerId);

      // Nadie más envía nada -> servidor avanza automáticamente a Ronda 3 al cumplirse 10s
      const r3t1 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'betting' &&
          m.state.captainOtaku?.roundNumber === 3,
        13_500
      );
      const r2Elapsed = Date.now() - r2RevealEnteredAt;
      expect(r2Elapsed).toBeGreaterThanOrEqual(9_500);
      expect(r3t1.state.captainOtaku!.turnDurationMs).toBe(20_000);

      c1.close();
      c2Re.close();
    },
    45_000
  );
});
