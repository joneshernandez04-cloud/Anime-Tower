import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runMigrations } from '../src/server/db/migrator.ts';
import { RoomManager, type RoomSocketLike } from '../src/server/roomManager.ts';
import { parseAndValidateWsMessage } from '../src/server/security/validators.ts';
import { TournamentRepository } from '../src/server/tournamentRepository.ts';
import { TournamentWsHub } from '../src/server/tournamentWsHub.ts';
import { PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

function makeSocket() {
  const sent: Array<Record<string, unknown>> = [];
  const socket: RoomSocketLike = {
    readyState: 1,
    send(data: string) {
      sent.push(JSON.parse(data));
    },
    close: vi.fn(),
  };
  return { socket, sent };
}

async function seedAccount(db: PgliteTestDatabase, label: string) {
  const id = crypto.randomUUID();
  const username = `ws_${label}_${id.slice(0, 6)}`;
  await db.query(
    `INSERT INTO players (id, display_name, username, username_normalized)
     VALUES ($1, $2, $3, $4)`,
    [id, label, username, username.toLowerCase()]
  );
  return { playerId: id, displayName: label, avatarId: 'classic_climber' };
}

describe('Lote 5 — Tournament WS protocol, privacy & independent subscriptions', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('rejects tampered/forged WS payloads with UNKNOWN_FIELD before reaching handler', () => {
    expect(
      parseAndValidateWsMessage(
        JSON.stringify({
          type: 'tournament:create',
          topicId: 'naruto',
          maxPlayers: 8,
          hostPlayerId: 'forged-id',
        })
      ).ok
    ).toBe(false);

    expect(
      parseAndValidateWsMessage(
        JSON.stringify({
          type: 'tournament:start',
          tournamentId: '12345678-1234-4000-8000-000000000001',
          winnerPlayerId: 'forged-winner',
        })
      ).ok
    ).toBe(false);

    expect(
      parseAndValidateWsMessage(
        JSON.stringify({
          type: 'tournament:create',
          topicId: 'naruto',
          maxPlayers: 8,
        })
      ).ok
    ).toBe(true);
  });

  it('keeps tournament subscriptions separate from room membership, delivers private match assignments ONLY to assigned players, and strips secrets for spectators', async () => {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    const repo = new TournamentRepository(db);
    const roomManager = new RoomManager({
      useAi: false,
      introDurationMs: 10,
      versusRoundDurationMs: 10_000,
      versusRevealDurationMs: 10,
    });
    const hub = new TournamentWsHub({ repo, roomManager });
    cleanups.push(async () => {
      hub.dispose();
      roomManager.dispose();
      await db.close();
    });

    const host = await seedAccount(db, 'Host');
    const p2 = await seedAccount(db, 'P2');
    const p3 = await seedAccount(db, 'P3');
    const p4 = await seedAccount(db, 'P4');

    const hostSock = makeSocket();
    const p2Sock = makeSocket();
    const p3Sock = makeSocket();
    const p4Sock = makeSocket();
    const specSock = makeSocket();

    // Unauthenticated create rejected
    await hub.handleMessage(
      { type: 'tournament:create', topicId: 'naruto', maxPlayers: 4 },
      specSock.socket,
      null
    );
    expect(specSock.sent.at(-1)).toMatchObject({ type: 'tournament:error', code: 'UNAUTHORIZED' });

    // Host creates tournament
    await hub.handleMessage(
      { type: 'tournament:create', topicId: 'naruto', maxPlayers: 4 },
      hostSock.socket,
      host
    );
    const createdState = hostSock.sent.at(-1)!.state as { id: string; code: string };
    expect(createdState.code).toBeTruthy();

    // P2, P3, P4 join and Spectator subscribes (read-only)
    await hub.handleMessage(
      { type: 'tournament:join', code: createdState.code },
      p2Sock.socket,
      p2
    );
    await hub.handleMessage(
      { type: 'tournament:join', code: createdState.code },
      p3Sock.socket,
      p3
    );
    await hub.handleMessage(
      { type: 'tournament:join', code: createdState.code },
      p4Sock.socket,
      p4
    );
    await hub.handleMessage(
      { type: 'tournament:spectate', code: createdState.code },
      specSock.socket,
      null
    );
    expect(hub.getSubscriberCount(createdState.id)).toBe(5);

    // Non-host cannot start
    await hub.handleMessage(
      { type: 'tournament:start', tournamentId: createdState.id },
      p2Sock.socket,
      p2
    );
    expect(p2Sock.sent.at(-1)).toMatchObject({ type: 'tournament:error', code: 'NOT_HOST' });

    // Host starts -> match-assigned delivered ONLY to host & p2, NEVER to spectator
    await hub.handleMessage(
      { type: 'tournament:start', tournamentId: createdState.id },
      hostSock.socket,
      host
    );

    const hostAssigned = hostSock.sent.find((m) => m.type === 'tournament:match-assigned');
    const p2Assigned = p2Sock.sent.find((m) => m.type === 'tournament:match-assigned');
    const specAssigned = specSock.sent.find((m) => m.type === 'tournament:match-assigned');
    expect(hostAssigned).toBeDefined();
    expect(p2Assigned).toBeDefined();
    expect(specAssigned).toBeUndefined();

    // Spectator state MUST NOT contain private question data or seeds
    const specStateStr = JSON.stringify(
      specSock.sent.filter((m) => m.type === 'tournament:state').at(-1)
    );
    expect(specStateStr).not.toContain('questionsJson');
    expect(specStateStr).not.toContain('roundSeed');
    expect(specStateStr).not.toContain('canonicalAnswers');

    // Socket cleanup unsubscribes cleanly without affecting remaining subscribers
    hub.cleanupSocket(specSock.socket);
    expect(hub.getSubscriberCount(createdState.id)).toBe(4);
  });
});
