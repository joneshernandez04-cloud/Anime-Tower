import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { ServerRoomMessage } from '../src/game/roomTypes';
import { CapitanOtakuQuestionProvider } from '../src/server/capitanOtakuQuestionProvider';
import { CapitanOtakuRepository } from '../src/server/capitanOtakuRepository';
import { createAnimeTowerServer } from '../src/server/createAppServer';
import { runMigrations } from '../src/server/db/migrator';
import { PgliteTestDatabase } from './helpers/pgliteExecutor';

function connectClient(port: number) {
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
    timeoutMs = 3_000
  ): Promise<T> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const found = messages.find(predicate);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 15));
    }
    throw new Error(`Timed out waiting for WS message. Got: ${messages.map((m) => m.type).join(', ')}`);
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

describe('Lote 8 — Wiring real createAppServer.ts + WebSocket + PGlite E2E', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('conecta proveedor y repositorio PostgreSQL (PGlite) en el servidor real y ejecuta una ronda completa por WS', async () => {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);

    const server = createAnimeTowerServer({
      database: db,
      security: {
        isProduction: false,
        allowedOrigins: [],
      },
      roomManagerOptions: {
        useAi: false,
        // Proveedor sin red externa para prueba determinista en CI/local
        captainQuestionProvider: new CapitanOtakuQuestionProvider({ anilistClient: null }),
        captainIntroDurationMs: 0,
        captainRevealSuspenseDurationMs: 0,
        captainRevealDurationMs: 200,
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

    const c1 = connectClient(port);
    const c2 = connectClient(port);
    await Promise.all([c1.ready, c2.ready]);

    // Crear sala Capitán Otaku
    c1.send({
      type: 'room:create',
      mode: 'capitan-otaku',
      playerName: 'CapUno',
    });
    const joined1 = await c1.waitFor(
      (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> => m.type === 'room:joined'
    );
    expect(joined1.state.mode).toBe('capitan-otaku');

    // Unirse segundo jugador
    c2.send({
      type: 'room:join',
      code: joined1.code,
      playerName: 'TripDos',
    });
    const joined2 = await c2.waitFor(
      (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> => m.type === 'room:joined'
    );

    // Host inicia la partida
    c1.send({
      type: 'room:start',
      code: joined1.code,
      playerId: joined1.playerId,
      playerToken: joined1.playerToken,
    });

    const bettingState = await c1.waitFor(
      (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
        m.type === 'room:state' && m.state.captainOtaku?.phase === 'betting'
    );
    const co = bettingState.state.captainOtaku!;
    expect(co.totalRounds).toBe(7);
    expect(co.reveal).toBeNull();
    expect((co.currentQuestion as unknown as Record<string, unknown>).exactAnswerCanonical).toBeUndefined();

    // Jugador 1 apuesta extremadamente alto -> barco se hunde (-1)
    c1.send({
      type: 'captain:action',
      code: joined1.code,
      playerId: joined1.playerId,
      playerToken: joined1.playerToken,
      actionId: 'e2e-bid-1',
      turnSeq: co.turnSeq,
      action: { kind: 'raiseBid', bid: '999999999999' },
    });
    await c1.waitFor(
      (m): m is Extract<ServerRoomMessage, { type: 'captain:action-accepted' }> =>
        m.type === 'captain:action-accepted' && m.actionId === 'e2e-bid-1'
    );

    // Jugador 2 deserta -> cierra ronda -> persistido automáticamente por el repositorio INYECTADO en createAppServer.ts
    c2.send({
      type: 'captain:action',
      code: joined1.code,
      playerId: joined2.playerId,
      playerToken: joined2.playerToken,
      actionId: 'e2e-desert-2',
      turnSeq: co.turnSeq + 1,
      action: { kind: 'desert' },
    });
    const revealMsg = await c1.waitFor(
      (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
        m.type === 'room:state' && m.state.captainOtaku?.phase === 'round_reveal'
    );
    expect(revealMsg.state.captainOtaku?.reveal?.outcome).toBe('sink');

    // Esperar brevemente a que termine la escritura transaccional y comprobar directamente en PGlite
    await new Promise((r) => setTimeout(r, 60));
    const repo = new CapitanOtakuRepository(db);
    const standings = await repo.getStandings(co.matchId);
    expect(standings.find((p) => p.participantKey === joined1.playerId)?.totalScore).toBe(-1);
    expect(standings.find((p) => p.participantKey === joined1.playerId)?.captainRounds).toBe(1);
    expect(standings.find((p) => p.participantKey === joined2.playerId)?.totalScore).toBe(2);

    c1.close();
    c2.close();
  });
});
