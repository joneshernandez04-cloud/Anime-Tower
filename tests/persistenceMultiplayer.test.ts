import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import type { ServerRoomMessage } from '../src/game/roomTypes.ts';
import { createMigratedTestDb } from './helpers/pgliteExecutor.ts';

function getCookie(res: Response): string {
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

function connectWs(url: string, cookie?: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, {
      headers: cookie ? { Cookie: cookie } : undefined,
    });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function waitForMessage(
  ws: WebSocket,
  predicate: (msg: ServerRoomMessage) => boolean,
  timeoutMs = 5000
): Promise<ServerRoomMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);
    const onMsg = (raw: Buffer | string) => {
      try {
        const parsed = JSON.parse(String(raw)) as ServerRoomMessage;
        if (predicate(parsed)) {
          clearTimeout(timer);
          ws.off('message', onMsg);
          resolve(parsed);
        }
      } catch {
        // ignore non-json
      }
    };
    ws.on('message', onMsg);
  });
}

async function waitForCondition(
  check: () => Promise<boolean>,
  timeoutMs = 4000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error('Timed out waiting for async persistence condition');
}

describe('Multiplayer room snapshot persistence, verified match recording & restart recovery', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('persists snapshots and server_verified results for authenticated players and reports clean interruption after restart', async () => {
    const db = await createMigratedTestDb();
    cleanups.push(() => db.close());

    const server1 = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: false,
      roomManagerOptions: {
        useAi: false,
        introDurationMs: 0,
      },
    });
    await new Promise<void>((resolve) =>
      server1.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const port1 = (server1.httpServer.address() as AddressInfo).port;
    const base1 = `http://127.0.0.1:${port1}`;
    const wsUrl1 = `ws://127.0.0.1:${port1}/ws/rooms`;

    // Register two authenticated players
    const regHost = await fetch(`${base1}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'naruto_mp', displayName: 'Naruto MP', password: 'Password123!' }),
    });
    const hostCookie = getCookie(regHost);
    const hostAccount = (await regHost.json()).player;

    const regGuest = await fetch(`${base1}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sasuke_mp', displayName: 'Sasuke MP', password: 'Password123!' }),
    });
    const guestCookie = getCookie(regGuest);
    const guestAccount = (await regGuest.json()).player;

    const wsHost = await connectWs(wsUrl1, hostCookie);
    const wsGuest = await connectWs(wsUrl1, guestCookie);

    const hostJoinedPromise = waitForMessage(wsHost, (m) => m.type === 'room:joined');
    wsHost.send(
      JSON.stringify({
        type: 'room:create',
        mode: 'versus',
        playerName: 'Naruto MP',
        topicMode: 'manual',
        selectedTopicId: 'naruto',
      })
    );
    const hostJoined = (await hostJoinedPromise) as Extract<
      ServerRoomMessage,
      { type: 'room:joined' }
    >;
    const roomCode = hostJoined.code;

    const guestJoinedPromise = waitForMessage(wsGuest, (m) => m.type === 'room:joined');
    wsGuest.send(
      JSON.stringify({
        type: 'room:join',
        code: roomCode,
        playerName: 'Sasuke MP',
      })
    );
    const guestJoined = (await guestJoinedPromise) as Extract<
      ServerRoomMessage,
      { type: 'room:joined' }
    >;

    // Start match and wait for playing phase
    const playingPromise = waitForMessage(
      wsHost,
      (m) => m.type === 'room:state' && m.state.phase === 'playing'
    );
    wsHost.send(
      JSON.stringify({
        type: 'room:start',
        code: roomCode,
        playerId: hostJoined.playerId,
        playerToken: hostJoined.playerToken,
      })
    );
    const playingMsg = (await playingPromise) as Extract<
      ServerRoomMessage,
      { type: 'room:state' }
    >;

    // Verify room snapshot was persisted in PostgreSQL as active
    await waitForCondition(async () => {
      const snap = await db.query<{ status: string; player_count: number }>(
        `SELECT status, player_count FROM room_snapshots WHERE room_code = $1`,
        [roomCode]
      );
      return snap.rows.length === 1 && snap.rows[0].status === 'active';
    });

    // Active player forfeits so the other authenticated player wins cleanly
    const activeIsHost = playingMsg.state.activePlayerId === hostJoined.playerId;
    const finishedPromise = waitForMessage(
      wsHost,
      (m) => m.type === 'room:state' && m.state.phase === 'finished'
    );
    if (activeIsHost) {
      wsHost.send(
        JSON.stringify({
          type: 'room:forfeit',
          code: roomCode,
          playerId: hostJoined.playerId,
          playerToken: hostJoined.playerToken,
        })
      );
    } else {
      wsGuest.send(
        JSON.stringify({
          type: 'room:forfeit',
          code: roomCode,
          playerId: guestJoined.playerId,
          playerToken: guestJoined.playerToken,
        })
      );
    }
    await finishedPromise;

    // Wait for async server_verified match write to settle in PostgreSQL
    await waitForCondition(async () => {
      const res = await db.query<{ cnt: string | number }>(
        `SELECT COUNT(*) AS cnt FROM matches WHERE room_code = $1 AND verification_source = 'server_verified'`,
        [roomCode]
      );
      return Number(res.rows[0]?.cnt ?? 0) === 1;
    });

    // Verify competitive rankings immediately include the authenticated online players
    const rankRes = await fetch(`${base1}/api/rankings?scope=mode&mode=versus`);
    expect(rankRes.status).toBe(200);
    const rankJson = await rankRes.json();
    expect(rankJson.entries).toHaveLength(2);
    const expectedWinnerId = activeIsHost ? guestAccount.id : hostAccount.id;
    expect(rankJson.entries[0].playerId).toBe(expectedWinnerId);
    expect(rankJson.entries[0].wins).toBe(1);
    expect(rankJson.entries[0].verificationSource).toBe('server_verified');

    // Now create a second active room and simulate an abrupt server restart
    const wsHost2 = await connectWs(wsUrl1, hostCookie);
    const room2JoinedPromise = waitForMessage(wsHost2, (m) => m.type === 'room:joined');
    wsHost2.send(
      JSON.stringify({
        type: 'room:create',
        mode: 'survival',
        playerName: 'Naruto MP',
      })
    );
    const room2Joined = (await room2JoinedPromise) as Extract<
      ServerRoomMessage,
      { type: 'room:joined' }
    >;

    await waitForCondition(async () => {
      const snap = await db.query<{ status: string }>(
        `SELECT status FROM room_snapshots WHERE room_code = $1`,
        [room2Joined.code]
      );
      return snap.rows.length === 1 && snap.rows[0].status === 'lobby';
    });

    // Shut down server1 (simulating Render restart without cleaning DB)
    wsHost.close();
    wsGuest.close();
    wsHost2.close();
    await server1.close();

    // Boot server2 against the exact same PostgreSQL DB
    const server2 = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: false,
      reconcileOrphanedRooms: true,
    });
    cleanups.push(() => server2.close());
    await new Promise<void>((resolve) =>
      server2.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const port2 = (server2.httpServer.address() as AddressInfo).port;
    const base2 = `http://127.0.0.1:${port2}`;
    const wsUrl2 = `ws://127.0.0.1:${port2}/ws/rooms`;

    // Wait for startup reconciliation to mark orphaned lobby/active rooms
    await waitForCondition(async () => {
      const snap = await db.query<{ status: string }>(
        `SELECT status FROM room_snapshots WHERE room_code = $1`,
        [room2Joined.code]
      );
      return snap.rows[0]?.status === 'interrupted_by_restart';
    });

    // GET /api/rooms/:code returns an honest clean interruption notice
    const previewRes = await fetch(`${base2}/api/rooms/${room2Joined.code}`);
    expect(previewRes.status).toBe(200);
    const preview = await previewRes.json();
    expect(preview).toMatchObject({
      exists: false,
      code: room2Joined.code,
      interrupted: true,
      status: 'interrupted_by_restart',
    });
    expect(typeof preview.notice).toBe('string');

    // WebSocket room:rejoin returns clean ROOM_INTERRUPTED error (never corrupt state)
    const wsRejoin = await connectWs(wsUrl2);
    const errPromise = waitForMessage(wsRejoin, (m) => m.type === 'room:error');
    wsRejoin.send(
      JSON.stringify({
        type: 'room:rejoin',
        code: room2Joined.code,
        playerId: room2Joined.playerId,
        playerToken: room2Joined.playerToken,
      })
    );
    const errMsg = (await errPromise) as Extract<ServerRoomMessage, { type: 'room:error' }>;
    expect(errMsg.code).toBe('ROOM_INTERRUPTED');
    wsRejoin.close();
  });
});
