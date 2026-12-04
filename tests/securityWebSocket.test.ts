import { afterEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import type { ServerRoomMessage } from '../src/game/roomTypes';
import {
  createAnimeTowerServer,
  type AnimeTowerServerInstance,
} from '../src/server/createAppServer';

function attemptWsConnect(
  url: string,
  headers?: Record<string, string>
): Promise<
  | { ok: true; ws: WebSocket }
  | { ok: false; statusCode?: number; error: Error }
> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, headers ? { headers } : undefined);
    let settled = false;

    ws.once('open', () => {
      if (settled) return;
      settled = true;
      resolve({ ok: true, ws });
    });

    ws.once('unexpected-response', (_req, res) => {
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        statusCode: res.statusCode,
        error: new Error(`HTTP ${res.statusCode}`),
      });
    });

    ws.once('error', (error) => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, error });
    });
  });
}

function nextWsMessage(ws: WebSocket, timeoutMs = 3000): Promise<ServerRoomMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Timeout waiting for WS message')),
      timeoutMs
    );
    ws.once('message', (raw) => {
      clearTimeout(timer);
      resolve(JSON.parse(raw.toString('utf8')) as ServerRoomMessage);
    });
  });
}

function waitForClose(ws: WebSocket, timeoutMs = 3000): Promise<{ code: number; reason: string }> {
  return new Promise((resolve, reject) => {
    if (ws.readyState === WebSocket.CLOSED) {
      resolve({ code: 1000, reason: '' });
      return;
    }
    const timer = setTimeout(
      () => reject(new Error('Timeout waiting for WS close')),
      timeoutMs
    );
    ws.once('close', (code, reason) => {
      clearTimeout(timer);
      resolve({ code, reason: reason.toString('utf8') });
    });
  });
}

describe('Seguridad WebSocket (/ws/rooms) — Origin, Conexiones, Esquemas, Flood y Limpieza', () => {
  const servers: AnimeTowerServerInstance[] = [];

  async function startServer(
    options: Parameters<typeof createAnimeTowerServer>[0] = {}
  ): Promise<{ wsUrl: string; port: number; instance: AnimeTowerServerInstance }> {
    const instance = createAnimeTowerServer({
      roomManagerOptions: { useAi: false, introDurationMs: 0 },
      ...options,
    });
    servers.push(instance);
    await new Promise<void>((resolve) => {
      instance.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = instance.httpServer.address() as AddressInfo;
    return {
      wsUrl: `ws://127.0.0.1:${addr.port}/ws/rooms`,
      port: addr.port,
      instance,
    };
  }

  afterEach(async () => {
    while (servers.length > 0) {
      await servers.pop()!.close();
    }
  });

  it('aplica política estricta de Origin en producción: permite Render, mismo origen y ALLOWED_ORIGINS; bloquea orígenes externos y ausentes', async () => {
    const { wsUrl, port } = await startServer({
      security: {
        isProduction: true,
        allowedOrigins: ['https://preview.example.com'],
      },
    });

    // Origen malicioso externo -> 403
    const evil = await attemptWsConnect(wsUrl, { Origin: 'https://evil-attacker.example' });
    expect(evil.ok).toBe(false);
    if (!evil.ok) expect(evil.statusCode).toBe(403);

    // Origen "null" -> 403
    const nullOrigin = await attemptWsConnect(wsUrl, { Origin: 'null' });
    expect(nullOrigin.ok).toBe(false);
    if (!nullOrigin.ok) expect(nullOrigin.statusCode).toBe(403);

    // Sin cabecera Origin en producción -> 403
    const missingOrigin = await attemptWsConnect(wsUrl);
    expect(missingOrigin.ok).toBe(false);
    if (!missingOrigin.ok) expect(missingOrigin.statusCode).toBe(403);

    // Intento de degradación HTTP sobre dominio HTTPS de producción -> 403
    const httpDowngrade = await attemptWsConnect(wsUrl, {
      Origin: 'http://anime-tower.onrender.com',
      Host: 'anime-tower.onrender.com',
    });
    expect(httpDowngrade.ok).toBe(false);
    if (!httpDowngrade.ok) expect(httpDowngrade.statusCode).toBe(403);

    // Dominio de producción Render -> permitido
    const renderOk = await attemptWsConnect(wsUrl, {
      Origin: 'https://anime-tower.onrender.com',
    });
    expect(renderOk.ok).toBe(true);
    if (renderOk.ok) renderOk.ws.close();

    // Mismo origen que el Host actual -> permitido
    const sameHostOk = await attemptWsConnect(wsUrl, {
      Origin: `http://127.0.0.1:${port}`,
    });
    expect(sameHostOk.ok).toBe(true);
    if (sameHostOk.ok) sameHostOk.ws.close();

    // Origen extra en ALLOWED_ORIGINS -> permitido
    const customOk = await attemptWsConnect(wsUrl, {
      Origin: 'https://preview.example.com',
    });
    expect(customOk.ok).toBe(true);
    if (customOk.ok) customOk.ws.close();
  });

  it('limita conexiones simultáneas por IP y libera el cupo limpiamente al desconectar (permitiendo reconexión)', async () => {
    const { wsUrl } = await startServer({
      security: {
        isProduction: false,
        wsMaxConnectionsPerIp: 2,
      },
    });

    const c1 = await attemptWsConnect(wsUrl);
    const c2 = await attemptWsConnect(wsUrl);
    const c3 = await attemptWsConnect(wsUrl);

    expect(c1.ok).toBe(true);
    expect(c2.ok).toBe(true);
    expect(c3.ok).toBe(false);
    if (!c3.ok) expect(c3.statusCode).toBe(429);

    // Cerrar c1 libera el cupo y permite reconectar
    if (c1.ok) {
      const closed = waitForClose(c1.ws);
      c1.ws.close();
      await closed;
    }
    await new Promise((r) => setTimeout(r, 30));

    const c4 = await attemptWsConnect(wsUrl);
    expect(c4.ok).toBe(true);

    if (c2.ok) c2.ws.close();
    if (c4.ok) c4.ws.close();
  });

  it('rechaza mensajes malformados, tipos desconocidos, campos extra y cierra conexiones abusivas por flood', async () => {
    const { wsUrl } = await startServer({
      security: {
        isProduction: false,
        wsMaxViolationsBeforeClose: 3,
        rateLimits: {
          wsMessagesPerSocket: { windowMs: 10_000, maxRequests: 10 },
          wsRoomCreatePerIp: { windowMs: 60_000, maxRequests: 1 },
        },
      },
    });

    // 1. Violaciones repetidas de esquema cierran el socket con código 1008
    const badClient = await attemptWsConnect(wsUrl);
    expect(badClient.ok).toBe(true);
    if (!badClient.ok) return;

    const closePromise = waitForClose(badClient.ws);

    badClient.ws.send('{json-roto');
    const err1 = await nextWsMessage(badClient.ws);
    expect(err1.type).toBe('room:error');
    if (err1.type === 'room:error') expect(err1.code).toBe('INVALID_JSON');

    badClient.ws.send(JSON.stringify({ type: 'room:hack-score', points: 99999 }));
    const err2 = await nextWsMessage(badClient.ws);
    expect(err2.type).toBe('room:error');
    if (err2.type === 'room:error') expect(err2.code).toBe('UNKNOWN_MESSAGE_TYPE');

    badClient.ws.send(
      JSON.stringify({
        type: 'room:create',
        mode: 'versus',
        playerName: 'Jugador',
        injectedField: true,
      })
    );
    const err3 = await nextWsMessage(badClient.ws);
    expect(err3.type).toBe('room:error');
    if (err3.type === 'room:error') expect(err3.code).toBe('UNKNOWN_FIELD');

    const closeResult = await closePromise;
    expect(closeResult.code).toBe(1008);

    // 2. Límite por IP de room:create evita agotamiento de salas
    const spammer = await attemptWsConnect(wsUrl);
    expect(spammer.ok).toBe(true);
    if (!spammer.ok) return;

    spammer.ws.send(
      JSON.stringify({ type: 'room:create', mode: 'versus', playerName: 'Uno' })
    );
    const joined = await nextWsMessage(spammer.ws);
    expect(joined.type).toBe('room:joined');

    spammer.ws.send(
      JSON.stringify({ type: 'room:create', mode: 'versus', playerName: 'Dos' })
    );
    const createLimited = await nextWsMessage(spammer.ws);
    expect(createLimited.type).toBe('room:error');
    if (createLimited.type === 'room:error') {
      expect(createLimited.code).toBe('RATE_LIMITED');
    }
    spammer.ws.close();
  });

  it('cierra automáticamente sockets inactivos sin sala tras el tiempo de inactividad configurado', async () => {
    const { wsUrl } = await startServer({
      security: {
        isProduction: false,
        wsIdleUnattachedMs: 1000,
      },
    });

    const idle = await attemptWsConnect(wsUrl);
    expect(idle.ok).toBe(true);
    if (!idle.ok) return;

    const closed = await waitForClose(idle.ws, 2500);
    expect(closed.code).toBe(4008);
  });

  it('frena ataques de fuerza bruta en room:rejoin con rate limit por IP y cierre por violaciones repetidas', async () => {
    const { wsUrl } = await startServer({
      security: {
        isProduction: false,
        wsMaxViolationsBeforeClose: 3,
        rateLimits: {
          wsRoomRejoinPerIp: { windowMs: 60_000, maxRequests: 2 },
        },
      },
    });

    const host = await attemptWsConnect(wsUrl);
    expect(host.ok).toBe(true);
    if (!host.ok) return;

    host.ws.send(
      JSON.stringify({ type: 'room:create', mode: 'versus', playerName: 'Host' })
    );
    const joined = await nextWsMessage(host.ws);
    expect(joined.type).toBe('room:joined');
    if (joined.type !== 'room:joined') return;

    const attacker = await attemptWsConnect(wsUrl);
    expect(attacker.ok).toBe(true);
    if (!attacker.ok) return;

    // 2 intentos fallidos con token falso -> UNAUTHORIZED
    for (let i = 0; i < 2; i += 1) {
      attacker.ws.send(
        JSON.stringify({
          type: 'room:rejoin',
          code: joined.code,
          playerId: joined.playerId,
          playerToken: `fake-token-attempt-${i}`,
        })
      );
      const err = await nextWsMessage(attacker.ws);
      expect(err.type).toBe('room:error');
      if (err.type === 'room:error') expect(err.code).toBe('UNAUTHORIZED');
    }

    // 3er intento en la misma ventana -> RATE_LIMITED por IP
    attacker.ws.send(
      JSON.stringify({
        type: 'room:rejoin',
        code: joined.code,
        playerId: joined.playerId,
        playerToken: 'fake-token-attempt-2',
      })
    );
    const limited = await nextWsMessage(attacker.ws);
    expect(limited.type).toBe('room:error');
    if (limited.type === 'room:error') expect(limited.code).toBe('RATE_LIMITED');

    attacker.ws.close();
    host.ws.close();
  });
});
