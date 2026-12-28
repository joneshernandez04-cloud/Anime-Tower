/**
 * Pruebas REALES de integración WebSocket con temporizadores REALES de Node.js
 * (SIN fake timers, SIN avanzar el reloj, SIN invocar handleTimeout manualmente).
 * Demuestra que broadcastState ya NO cancela captainTurnTimer ni captainRevealTimer.
 */

import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { ServerRoomMessage } from '../src/game/roomTypes';
import { CapitanOtakuQuestionProvider } from '../src/server/capitanOtakuQuestionProvider';
import { createAnimeTowerServer } from '../src/server/createAppServer';
import { runMigrations } from '../src/server/db/migrator';
import { PgliteTestDatabase } from './helpers/pgliteExecutor';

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
      await new Promise((r) => setTimeout(r, 40));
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

describe('Capitán Otaku — Integración real WebSocket con timers reales de Node.js', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  async function startRealServer(revealMs = 1_500) {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    const server = createAnimeTowerServer({
      database: db,
      security: { isProduction: false, allowedOrigins: [] },
      roomManagerOptions: {
        useAi: false,
        captainQuestionProvider: new CapitanOtakuQuestionProvider({ anilistClient: null }),
        captainIntroDurationMs: 500,
        captainRevealSuspenseDurationMs: 0,
        captainRevealDurationMs: revealMs,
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
    'Prueba A: cadena 100% automática (20s timeout=0 captain -> 15s timeout=desert -> survive reveal -> avance automático a Ronda 2 con 20s)',
    async () => {
      const { port } = await startRealServer(1_200);
      const t0 = Date.now();
      const stamp = () => `${((Date.now() - t0) / 1000).toFixed(2)}s`;

      const c1 = connectRealWs(port);
      const c2 = connectRealWs(port);
      await Promise.all([c1.ready, c2.ready]);

      c1.send({ type: 'room:create', mode: 'capitan-otaku', playerName: 'P1' });
      const j1 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> => m.type === 'room:joined',
        5_000
      );
      c2.send({ type: 'room:join', code: j1.code, playerName: 'P2' });
      await c2.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> => m.type === 'room:joined',
        5_000
      );

      c1.send({ type: 'room:start', code: j1.code, playerId: j1.playerId, playerToken: j1.playerToken });

      // 1. Primer turno de Ronda 1: debe ser 20_000 ms
      const r1t1 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'betting' &&
          m.state.captainOtaku?.roundNumber === 1 &&
          m.state.captainOtaku?.turnSeq === 1,
        6_000
      );
      console.log(`[Prueba A ${stamp()}] R1 T1 duration=${r1t1.state.captainOtaku?.turnDurationMs} endsAt=${r1t1.state.captainOtaku?.turnEndsAtMs}`);
      expect(r1t1.state.captainOtaku?.turnDurationMs).toBe(20_000);

      // 2. Sin enviar NINGUNA acción -> timeout automático de P1 -> P2 recibe 15_000 ms
      const r1t2 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'betting' &&
          m.state.captainOtaku?.turnSeq === 2,
        24_000
      );
      console.log(`[Prueba A ${stamp()}] R1 T2 duration=${r1t2.state.captainOtaku?.turnDurationMs} roles=${r1t2.state.captainOtaku?.players.map((p) => `${p.name}:${p.roundRole}`).join(',')}`);
      expect(r1t2.state.captainOtaku?.turnDurationMs).toBe(15_000);
      expect(r1t2.state.captainOtaku?.currentBidCanonical).toBe('0');
      expect(r1t2.state.captainOtaku?.players.find((p) => p.name === 'P1')?.roundRole).toBe('captain');
      expect(r1t2.state.captainOtaku?.players.find((p) => p.name === 'P1')?.lastBidCanonical).toBe('0');

      // 3. Sin enviar NINGUNA acción -> timeout automático de P2 con Capitán -> desert -> survive (0 <= respuesta)
      const r1Reveal = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'round_reveal' &&
          m.state.captainOtaku?.roundNumber === 1,
        19_000
      );
      console.log(`[Prueba A ${stamp()}] R1 Reveal outcome=${r1Reveal.state.captainOtaku?.reveal?.outcome}`);
      expect(r1Reveal.state.captainOtaku?.reveal?.outcome).toBe('survive');
      expect(r1Reveal.state.captainOtaku?.reveal?.bidCanonical).toBe('0');
      expect(r1Reveal.state.captainOtaku?.reveal?.rolesByPlayerId[r1t2.state.captainOtaku!.players.find((p) => p.name === 'P2')!.id]).toBe('desert');

      // 4. Sin enviar NINGUNA acción -> captainRevealTimer avanza automáticamente a Ronda 2 con 20_000 ms
      const r2t1 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'betting' &&
          m.state.captainOtaku?.roundNumber === 2,
        6_000
      );
      console.log(`[Prueba A ${stamp()}] R2 T1 duration=${r2t1.state.captainOtaku?.turnDurationMs} turnSeq=${r2t1.state.captainOtaku?.turnSeq}`);
      expect(r2t1.state.captainOtaku?.turnDurationMs).toBe(20_000);

      c1.close();
      c2.close();
    },
    65_000
  );

  it(
    'Prueba B: los 20s iniciales son realmente utilizables (apuesta a los 17s aceptada + P2 vence a 15s como desert)',
    async () => {
      const { port } = await startRealServer(1_200);
      const t0 = Date.now();
      const stamp = () => `${((Date.now() - t0) / 1000).toFixed(2)}s`;

      const c1 = connectRealWs(port);
      const c2 = connectRealWs(port);
      await Promise.all([c1.ready, c2.ready]);

      c1.send({ type: 'room:create', mode: 'capitan-otaku', playerName: 'Cap' });
      const j1 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> => m.type === 'room:joined',
        5_000
      );
      c2.send({ type: 'room:join', code: j1.code, playerName: 'AFK' });
      await c2.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> => m.type === 'room:joined',
        5_000
      );

      c1.send({ type: 'room:start', code: j1.code, playerId: j1.playerId, playerToken: j1.playerToken });

      const r1t1 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'betting' &&
          m.state.captainOtaku?.turnSeq === 1,
        6_000
      );
      expect(r1t1.state.captainOtaku?.turnDurationMs).toBe(20_000);

      // Esperar 17 segundos reales dentro del primer turno de 20s
      await new Promise((r) => setTimeout(r, 17_000));

      c1.send({
        type: 'captain:action',
        code: j1.code,
        playerId: j1.playerId,
        playerToken: j1.playerToken,
        actionId: 'real-bid-17s',
        turnSeq: 1,
        action: { kind: 'raiseBid', bid: '999999999999' },
      });

      const ack = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'captain:action-accepted' }> =>
          m.type === 'captain:action-accepted' && m.actionId === 'real-bid-17s',
        4_000
      );
      console.log(`[Prueba B ${stamp()}] Apuesta aceptada a ~17s! cap=${ack.currentCaptainId}`);
      expect(ack.currentCaptainId).toBe(j1.playerId);

      // P2 recibe 15_000 ms
      const r1t2 = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' &&
          m.state.captainOtaku?.phase === 'betting' &&
          m.state.captainOtaku?.turnSeq === 2,
        4_000
      );
      expect(r1t2.state.captainOtaku?.turnDurationMs).toBe(15_000);

      // Dejar vencer el turno de P2 sin enviar nada -> automáticamente pasa a `desert` y cierra la ronda (sink: Cap -1, AFK +2)
      const reveal = await c1.waitFor(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' && m.state.captainOtaku?.phase === 'round_reveal',
        19_000
      );
      console.log(`[Prueba B ${stamp()}] P2 timeout -> outcome=${reveal.state.captainOtaku?.reveal?.outcome} roles=${JSON.stringify(reveal.state.captainOtaku?.reveal?.rolesByPlayerId)}`);
      expect(reveal.state.captainOtaku?.reveal?.outcome).toBe('sink');
      const roles = reveal.state.captainOtaku!.reveal!.rolesByPlayerId;
      const afkId = reveal.state.captainOtaku!.players.find((p) => p.name === 'AFK')!.id;
      expect(roles[afkId]).toBe('desert');
      expect(reveal.state.captainOtaku?.players.find((p) => p.id === j1.playerId)?.score).toBe(-1);
      expect(reveal.state.captainOtaku?.players.find((p) => p.id === afkId)?.score).toBe(2);

      c1.close();
      c2.close();
    },
    55_000
  );
});
