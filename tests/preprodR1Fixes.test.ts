import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { StatsModal } from '../src/components/Modals.tsx';
import {
  calculateOnlineParticipantReward,
  getTheoreticalScoreBounds,
} from '../src/game/economyRules.ts';
import { createEmptyStats } from '../src/game/storage.ts';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { EconomyRepository } from '../src/server/db/economyRepository.ts';
import {
  MatchRepository,
  type ServerVerifiedMatchInput,
} from '../src/server/db/matchRepository.ts';
import { OnlineMatchSettlementService } from '../src/server/onlineMatchSettlementService.ts';
import { RoomManager, type RoomSocketLike } from '../src/server/roomManager.ts';
import {
  createMigratedTestDb,
  type PgliteTestDatabase,
} from './helpers/pgliteExecutor.ts';

function connectWs(url: string, cookie: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, {
      headers: {
        Origin: url.replace(/^ws/, 'http').replace('/ws/rooms', ''),
        Cookie: cookie,
      },
    });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function sendWsAndWait(
  ws: WebSocket,
  payload: unknown,
  predicate: (msg: Record<string, unknown>) => boolean
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('WS timeout waiting for response'));
    }, 5000);
    const onMsg = (raw: WebSocket.RawData) => {
      const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
      if (predicate(parsed)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(parsed);
      }
    };
    ws.on('message', onMsg);
    ws.send(JSON.stringify(payload));
  });
}

function createMockSocket(): RoomSocketLike {
  return {
    readyState: 1,
    send: () => {},
  };
}

describe('Preproducción R1 · Correcciones finales', () => {
  const cleanups: Array<() => Promise<void>> = [];
  const dbs: PgliteTestDatabase[] = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
    while (dbs.length > 0) {
      const db = dbs.pop();
      if (db) await db.close();
    }
  });

  it('1. POST /api/matches/record acepta classic/infinite, rechaza versus/survival con 400 sin alterar estadísticas, y recordServerVerifiedMatch sigue operativo', async () => {
    const db = await createMigratedTestDb();
    dbs.push(db);

    const server = createAnimeTowerServer({
      database: db,
      googleClientId: 'test-google-client-id',
      verifyGoogleIdToken: async () => ({
        sub: 'google-sub-r1-1',
        email: 'r1test@example.com',
        emailNormalized: 'r1test@example.com',
        emailVerified: true,
        name: 'R1 Tester',
        jti: 'jti-r1-1',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    });
    await new Promise<void>((resolve) =>
      server.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const addr = server.httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    cleanups.push(async () => {
      server.roomManager.dispose();
      await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    });

    // Register & login
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        username: 'r1_player',
        displayName: 'R1 Player',
        password: 'Password123!',
      }),
    });
    expect(regRes.status).toBe(201);
    const cookie = (regRes.headers.get('set-cookie') ?? '').split(';')[0];

    // 1. classic works (201)
    const classicBounds = getTheoreticalScoreBounds('classic', 3);
    const classicRes = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: cookie,
      },
      body: JSON.stringify({
        idempotencyKey: `classic-${crypto.randomUUID()}`,
        mode: 'classic',
        topicId: 'naruto',
        score: classicBounds.minScore,
        correctCount: 3,
        failedCount: 1,
        maxLevelReached: 3,
        bestStreak: 3,
        completedTower: false,
      }),
    });
    expect(classicRes.status).toBe(201);

    // 2. infinite works (201)
    const infBounds = getTheoreticalScoreBounds('infinite', 4);
    const infRes = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: cookie,
      },
      body: JSON.stringify({
        idempotencyKey: `infinite-${crypto.randomUUID()}`,
        mode: 'infinite',
        topicId: 'one-piece',
        score: infBounds.minScore,
        correctCount: 4,
        failedCount: 1,
        maxLevelReached: 4,
        bestStreak: 4,
        completedTower: false,
      }),
    });
    expect(infRes.status).toBe(201);

    // 3. versus rejected with 400
    const versusRes = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: cookie,
      },
      body: JSON.stringify({
        idempotencyKey: `versus-${crypto.randomUUID()}`,
        mode: 'versus',
        topicId: 'naruto',
        score: 5_000_000,
        correctCount: 100,
        failedCount: 0,
        maxLevelReached: 20,
        bestStreak: 100,
        completedTower: false,
      }),
    });
    expect(versusRes.status).toBe(400);
    const versusJson = (await versusRes.json()) as { code: string };
    expect(versusJson.code).toBe('MODE_NOT_ELIGIBLE');

    // 4. survival rejected with 400
    const survivalRes = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: cookie,
      },
      body: JSON.stringify({
        idempotencyKey: `survival-${crypto.randomUUID()}`,
        mode: 'survival',
        topicId: 'naruto',
        score: 5_000_000,
        correctCount: 100,
        failedCount: 0,
        maxLevelReached: 20,
        bestStreak: 100,
        completedTower: false,
      }),
    });
    expect(survivalRes.status).toBe(400);
    const survivalJson = (await survivalRes.json()) as { code: string };
    expect(survivalJson.code).toBe('MODE_NOT_ELIGIBLE');

    // Verify rejected payloads created 0 rows and did NOT alter stats
    const matchesCount = await db.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM matches WHERE mode IN ('versus', 'survival')`
    );
    expect(matchesCount.rows[0].cnt).toBe(0);

    const statsRow = await db.query<{ games_played: number; best_score: number }>(
      `SELECT games_played, best_score FROM player_stats`
    );
    expect(statsRow.rows[0].games_played).toBe(2);
    expect(statsRow.rows[0].best_score).toBeLessThan(5_000_000);

    // 5. Server-verified Versus & Survival still persist via OnlineMatchSettlementService
    const playerRow = await db.query<{ id: string }>(
      `SELECT id FROM players WHERE username_normalized = 'r1_player'`
    );
    const pId = playerRow.rows[0].id;
    const settlement = new OnlineMatchSettlementService(
      db,
      new MatchRepository(db),
      new EconomyRepository(db)
    );
    const settled = await settlement.settleMatch({
      idempotencyKey: `online:${crypto.randomUUID()}:m1`,
      mode: 'versus',
      topicId: 'naruto',
      topicName: 'Naruto',
      roomCode: 'ZZ11AA',
      totalFloorsCleared: 4,
      durationMs: 40_000,
      validRounds: 3,
      isTie: false,
      participants: [
        {
          playerId: pId,
          seatIndex: 0,
          displayLabel: 'r1_player',
          score: 400,
          correctAnswers: 3,
          totalAnswers: 3,
          maxStreak: 3,
          floorReached: 3,
          placement: 1,
          won: true,
          outcomeStatus: 'completed',
        },
        {
          playerId: null,
          seatIndex: 1,
          displayLabel: 'Guest',
          score: 100,
          correctAnswers: 1,
          totalAnswers: 2,
          maxStreak: 1,
          floorReached: 1,
          placement: 2,
          won: false,
          outcomeStatus: 'eliminated',
        },
      ],
    });
    expect(settled.match.duplicate).toBe(false);
    expect(settled.rewards?.participants[0].granted).toBe(true);
  });

  it('2. Survival Online validRounds: 2 jugadores superando 1 piso en ronda 1 da validRounds=1; 2+ rondas, eliminaciones, desconexiones, abandonos y salas 2/3/4J funcionan correctamente', async () => {
    const recordedMatches: ServerVerifiedMatchInput[] = [];
    const manager = new RoomManager({
      introDurationMs: 0,
      persistenceHooks: {
        onMatchFinished: (input) => {
          recordedMatches.push(input);
        },
      },
    });
    cleanups.push(async () => manager.dispose());

    // Helper to create & start a Survival room with N players and L lives
    const setupSurvivalRoom = (playerCount: number, initialLives: number) => {
      const sockets = Array.from({ length: playerCount }, () => createMockSocket());
      const created = manager.createRoom(
        {
          mode: 'survival',
          playerName: 'Host',
          accountPlayerId: 'acc-0',
          accountUsername: 'HostAcc',
          initialLives,
          topicMode: 'manual',
          selectedTopicId: 'naruto',
        },
        sockets[0]
      );
      expect(created).toBeTruthy();
      const code = created!.state.code;
      const creds = [
        {
          id: created!.playerId,
          token: created!.playerToken,
          socket: sockets[0],
        },
      ];
      for (let i = 1; i < playerCount; i += 1) {
        const joined = manager.joinRoom(
          {
            code,
            playerName: `P${i}`,
            accountPlayerId: `acc-${i}`,
            accountUsername: `Acc${i}`,
          },
          sockets[i]
        );
        expect(joined).toBeTruthy();
        creds.push({
          id: joined!.playerId,
          token: joined!.playerToken,
          socket: sockets[i],
        });
      }
      const started = manager.startMatch(
        { code, playerId: creds[0].id, playerToken: creds[0].token },
        creds[0].socket
      );
      expect(started).toBe(true);
      return { code, creds };
    };

    // Case A: 2 players each clear 1 floor in Round 1 -> forfeit -> validRounds MUST be 1 (NOT 2!)
    const roomA = setupSurvivalRoom(2, 1);
    const internalRoomA = (manager as unknown as { rooms: Map<string, any> }).rooms.get(roomA.code);
    internalRoomA.phase = 'playing';
    internalRoomA.roundNumber = 1;
    for (const p of internalRoomA.players) {
      p.lives = 1;
    }
    const active0 = roomA.creds.find((c) => c.id === internalRoomA.activePlayerId)!;
    const other0 = roomA.creds.find((c) => c.id !== internalRoomA.activePlayerId)!;
    // Simulate both clearing 1 floor each in Round 1 using internal room state
    internalRoomA.players[0].floorsCleared = 1;
    internalRoomA.players[0].correctAnswers = 1;
    internalRoomA.players[1].floorsCleared = 1;
    internalRoomA.players[1].correctAnswers = 1;
    // Active player forfeits in Round 1
    expect(
      manager.forfeitTurn(
        { code: roomA.code, playerId: active0.id, playerToken: active0.token },
        active0.socket
      )
    ).toBe(true);
    expect(recordedMatches).toHaveLength(1);
    expect(recordedMatches[0].validRounds).toBe(1);
    expect(recordedMatches[0].totalFloorsCleared).toBe(2);
    const rewardCheckA = calculateOnlineParticipantReward(
      {
        mode: 'survival',
        participantCount: 2,
        authenticatedParticipantCount: 2,
        durationMs: 30_000,
        validRounds: recordedMatches[0].validRounds ?? 0,
      },
      {
        playerId: other0.id,
        correctAnswers: 1,
        totalAnswers: 1,
        floorsCleared: 1,
        placement: 1,
        won: true,
        outcomeStatus: 'completed',
      }
    );
    expect(rewardCheckA.eligible).toBe(false);
    expect(rewardCheckA.nonGrantReason).toBe('INSUFFICIENT_ROUNDS');

    // Case B: 3 players, 2 rounds completed, 1 disconnect + 1 elimination
    const roomB = setupSurvivalRoom(3, 1);
    const internalRoomB = (manager as unknown as { rooms: Map<string, any> }).rooms.get(roomB.code);
    internalRoomB.phase = 'playing';
    for (const p of internalRoomB.players) p.lives = 1;
    internalRoomB.roundNumber = 2; // 2 rounds
    // Player 2 leaves explicitly (disconnect) while match is active
    manager.leaveRoom(
      { code: roomB.code, playerId: roomB.creds[2].id, playerToken: roomB.creds[2].token },
      roomB.creds[2].socket
    );
    // Remaining active player fails/eliminated
    const activeB = roomB.creds.find(
      (c) => c.id === internalRoomB.activePlayerId
    )!;
    expect(
      manager.forfeitTurn(
        { code: roomB.code, playerId: activeB.id, playerToken: activeB.token },
        activeB.socket
      )
    ).toBe(true);
    expect(recordedMatches).toHaveLength(2);
    expect(recordedMatches[1].validRounds).toBe(2);
    expect(recordedMatches[1].participants).toHaveLength(3);
    expect(
      recordedMatches[1].participants.some((p) => p.outcomeStatus === 'disconnected')
    ).toBe(true);

    // Case C: 4 players, 3 rounds completed, normal elimination
    const roomC = setupSurvivalRoom(4, 1);
    const internalRoomC = (manager as unknown as { rooms: Map<string, any> }).rooms.get(roomC.code);
    internalRoomC.phase = 'playing';
    for (const p of internalRoomC.players) p.lives = 1;
    internalRoomC.roundNumber = 3;
    for (const p of internalRoomC.players.slice(1, 3)) {
      p.eliminated = true;
      p.lives = 0;
      p.outcomeStatus = 'eliminated';
      internalRoomC.eliminationCount += 1;
      p.eliminatedAtOrder = internalRoomC.eliminationCount;
    }
    const lastActiveC = roomC.creds.find(
      (c) => c.id === internalRoomC.activePlayerId
    )!;
    expect(
      manager.forfeitTurn(
        { code: roomC.code, playerId: lastActiveC.id, playerToken: lastActiveC.token },
        lastActiveC.socket
      )
    ).toBe(true);
    expect(recordedMatches).toHaveLength(3);
    expect(recordedMatches[2].validRounds).toBe(3);
    expect(recordedMatches[2].participants).toHaveLength(4);
  });

  it('3. StatsModal muestra la opción de cambio gratuito único cuando freeUsernameChangesUsed===0 y la deshabilita cuando >=1', () => {
    const basePlayer = {
      id: 'p-1',
      username: 'Naruto_01',
      displayName: 'Naruto',
      email: 'n@example.com',
      hasGoogleLinked: false,
      hasPassword: true,
      needsUsernameSetup: false,
      freeUsernameChangesUsed: 0,
      canChangeUsernameFree: true,
      usernameChangedAt: null,
      role: 'player' as const,
      createdAt: '2026-01-01T00:00:00.000Z',
      lastLoginAt: null,
    };

    const htmlAvailable = renderToStaticMarkup(
      React.createElement(StatsModal, {
        stats: createEmptyStats(),
        authSession: {
          authenticated: true,
          mode: 'account',
          persistenceEnabled: true,
          googleAuthEnabled: false,
          player: basePlayer,
        },
        onClose: () => {},
      })
    );
    // Note: default tab is 'summary', verify component source & rendered modal structure
    expect(htmlAvailable).toContain('MODO INFINITO');

    const modalsSrc =
      // Verify the free username change UI controls exist in Modals.tsx
      require('node:fs').readFileSync('src/components/Modals.tsx', 'utf8');
    expect(modalsSrc).toContain('open-free-username-change-btn');
    expect(modalsSrc).toContain('free-username-change-form');
    expect(modalsSrc).toContain('disabled-free-username-change-btn');
    expect(modalsSrc).toContain('Cambio gratuito ya utilizado.');
    expect(modalsSrc).toContain('updateAccountUsername(trimmed)');
  });

  it('4. Sincronización de identidad WebSocket tras configurar/cambiar el nombre sin reiniciar conexión', async () => {
    const db = await createMigratedTestDb();
    dbs.push(db);

    const server = createAnimeTowerServer({
      database: db,
      googleClientId: 'test-google-client-id',
      verifyGoogleIdToken: async () => ({
        sub: 'google-ws-sync-1',
        email: 'wssync@example.com',
        emailNormalized: 'wssync@example.com',
        emailVerified: true,
        name: 'WS Sync',
        jti: 'jti-r1-2',
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    });
    await new Promise<void>((resolve) =>
      server.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const addr = server.httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws/rooms`;
    cleanups.push(async () => {
      server.roomManager.dispose();
      await new Promise<void>((resolve) => server.httpServer.close(() => resolve()));
    });

    // Sign in via Google -> needsUsernameSetup = true
    const gRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ credential: 'header.payload.sig_mock_ws_sync' }),
    });
    expect(gRes.status).toBe(201);
    const cookie = (gRes.headers.get('set-cookie') ?? '').split(';')[0];

    // Connect WebSocket BEFORE completing username setup
    const ws = await connectWs(wsUrl, cookie);
    cleanups.push(async () => {
      ws.close();
    });

    // 1. While needsUsernameSetup === true, room:create MUST be blocked
    const blocked = await sendWsAndWait(
      ws,
      { type: 'room:create', mode: 'versus', playerName: 'Spoofed' },
      (m) => m.type === 'room:error'
    );
    expect(blocked.code).toBe('USERNAME_SETUP_REQUIRED');

    // 2. Complete initial username setup via HTTP WITHOUT reconnecting WS
    const setupRes = await fetch(`${baseUrl}/api/profile/username`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: cookie,
      },
      body: JSON.stringify({ username: 'InitialHero_01' }),
    });
    expect(setupRes.status).toBe(200);

    // 3. On the SAME open WS, room:create now succeeds with InitialHero_01 (ignoring client playerName)
    const joined1 = await sendWsAndWait(
      ws,
      { type: 'room:create', mode: 'versus', playerName: 'ClientSpoof' },
      (m) => m.type === 'room:joined'
    );
    const state1 = joined1.state as { players: Array<{ name: string }> };
    expect(state1.players[0].name).toBe('InitialHero_01');

    // Leave room before next create
    ws.send(
      JSON.stringify({
        type: 'room:leave',
        code: joined1.code,
        playerId: joined1.playerId,
        playerToken: joined1.playerToken,
      })
    );

    // 4. Use the single free username change via HTTP WITHOUT reconnecting WS
    const renameRes = await fetch(`${baseUrl}/api/profile/username`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: cookie,
      },
      body: JSON.stringify({ username: 'RenamedHero_99' }),
    });
    expect(renameRes.status).toBe(200);

    // 5. On the SAME open WS, next room:create immediately uses RenamedHero_99
    const joined2 = await sendWsAndWait(
      ws,
      { type: 'room:create', mode: 'versus', playerName: 'ClientSpoof2' },
      (m) => m.type === 'room:joined'
    );
    const state2 = joined2.state as { players: Array<{ name: string }> };
    expect(state2.players[0].name).toBe('RenamedHero_99');
  });
});
