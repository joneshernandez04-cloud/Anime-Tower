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
  const close = vi.fn();
  const socket: RoomSocketLike = {
    readyState: 1,
    send(data: string) {
      sent.push(JSON.parse(data));
    },
    close,
  };
  return { socket, sent, close };
}

async function seedAccount(db: PgliteTestDatabase, label: string) {
  const id = crypto.randomUUID();
  const username = `sec_${label}_${id.slice(0, 6)}`;
  await db.query(
    `INSERT INTO players (id, display_name, username, username_normalized)
     VALUES ($1, $2, $3, $4)`,
    [id, label, username, username.toLowerCase()]
  );
  return { playerId: id, displayName: label, avatarId: 'classic_climber' };
}

describe('Lote 7 — Security, multi-tab, reload sync & privacy hardening', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('rejects all forged/tampered tournament payload fields with UNKNOWN_FIELD', () => {
    const forgedPayloads = [
      { type: 'tournament:create', topicId: 'naruto', maxPlayers: 8, playerId: 'x' },
      { type: 'tournament:create', topicId: 'naruto', maxPlayers: 8, accountPlayerId: 'x' },
      { type: 'tournament:create', topicId: 'naruto', maxPlayers: 8, hostPlayerId: 'x' },
      { type: 'tournament:join', code: 'ABCDEFGH', allowedPlayerIds: ['a', 'b'] },
      { type: 'tournament:start', tournamentId: '12345678-1234-4000-8000-000000000001', winnerPlayerId: 'x' },
      { type: 'tournament:sync', tournamentId: '12345678-1234-4000-8000-000000000001', roomCode: 'ABCDEF' },
      { type: 'tournament:leave', tournamentId: '12345678-1234-4000-8000-000000000001', matchId: 'm1' },
    ];
    for (const payload of forgedPayloads) {
      const res = parseAndValidateWsMessage(JSON.stringify(payload));
      expect(res.ok).toBe(false);
    }
  });

  it('handles multi-tab same account without duplicating seats or presence, and restores assignment ONLY to authorized player on tournament:sync', async () => {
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

    const p1 = await seedAccount(db, 'P1');
    const p2 = await seedAccount(db, 'P2');
    const p3 = await seedAccount(db, 'P3');
    const p4 = await seedAccount(db, 'P4');

    const tab1 = makeSocket();
    const tab2 = makeSocket();
    const sockP2 = makeSocket();
    const sockP3 = makeSocket();
    const sockP4 = makeSocket();
    const specSock = makeSocket();

    await hub.handleMessage({ type: 'tournament:create', topicId: 'naruto', maxPlayers: 8 }, tab1.socket, p1);
    const tState = tab1.sent.at(-1)!.state as { id: string; code: string };

    // Same account subscribes from a second tab
    await hub.handleMessage({ type: 'tournament:sync', tournamentId: tState.id }, tab2.socket, p1);
    await hub.handleMessage({ type: 'tournament:join', code: tState.code }, sockP2.socket, p2);
    await hub.handleMessage({ type: 'tournament:join', code: tState.code }, sockP3.socket, p3);
    await hub.handleMessage({ type: 'tournament:join', code: tState.code }, sockP4.socket, p4);
    await hub.handleMessage({ type: 'tournament:spectate', code: tState.code }, specSock.socket, null);

    // Duplicate join from P1's second tab is strictly idempotent (still 4 participants)
    await hub.handleMessage({ type: 'tournament:join', code: tState.code }, tab2.socket, p1);
    const check = await repo.getPublicTournamentState(tState.id);
    expect(check?.participantCount).toBe(4);

    // Start tournament -> 2 simultaneous matches
    await hub.handleMessage({ type: 'tournament:start', tournamentId: tState.id }, tab1.socket, p1);
    const p1Assigned = tab1.sent.find((m) => m.type === 'tournament:match-assigned') as {
      matchId: string;
      roomCode: string;
      roundNumber: number;
    };
    const p1Tab2Assigned = tab2.sent.find((m) => m.type === 'tournament:match-assigned');
    expect(p1Assigned).toBeDefined();
    expect(p1Tab2Assigned).toBeDefined();
    // Spectator NEVER receives assignment
    expect(specSock.sent.find((m) => m.type === 'tournament:match-assigned')).toBeUndefined();

    // P1 joins reserved room from tab1, then tries joining from tab2 -> single seat, tab1 closed with 4001
    const j1 = roomManager.joinRoom(
      { code: p1Assigned.roomCode, playerName: 'P1', accountPlayerId: p1.playerId, accountUsername: 'p1' },
      tab1.socket
    );
    expect(j1).not.toBeNull();

    const j2 = roomManager.joinRoom(
      { code: p1Assigned.roomCode, playerName: 'P1', accountPlayerId: p1.playerId, accountUsername: 'p1' },
      tab2.socket
    );
    expect(j2?.playerId).toBe(j1?.playerId);
    expect(tab1.close).toHaveBeenCalledWith(4001, 'Session resumed elsewhere');

    // Presence is tracked by persistent accountPlayerId (not socket count): closing tab1 leaves 1 unique player present
    await hub.coordinator.registerPresence({
      tournamentId: tState.id,
      matchId: p1Assigned.matchId,
      playerId: p1.playerId,
    });
    await hub.coordinator.registerPresence({
      tournamentId: tState.id,
      matchId: p1Assigned.matchId,
      playerId: p1.playerId,
    });
    expect(hub.coordinator.getPresentPlayerIds(p1Assigned.matchId)).toEqual([p1.playerId]);

    // P1 reloads page (fresh socket) and sends tournament:sync -> recovers active assignment!
    const reloadedP1 = makeSocket();
    await hub.handleMessage({ type: 'tournament:sync', tournamentId: tState.id }, reloadedP1.socket, p1);
    const recoveredAssign = reloadedP1.sent.find((m) => m.type === 'tournament:match-assigned') as {
      roomCode: string;
      matchId: string;
    };
    expect(recoveredAssign?.roomCode).toBe(p1Assigned.roomCode);
    expect(recoveredAssign?.matchId).toBe(p1Assigned.matchId);

    // Spectator reload sends tournament:sync -> NEVER receives roomCode or match-assigned
    const reloadedSpec = makeSocket();
    await hub.handleMessage({ type: 'tournament:sync', tournamentId: tState.id }, reloadedSpec.socket, null);
    expect(reloadedSpec.sent.find((m) => m.type === 'tournament:match-assigned')).toBeUndefined();
    const specDump = JSON.stringify(reloadedSpec.sent);
    expect(specDump).not.toContain(p1Assigned.roomCode);
    expect(specDump).not.toContain('questionsJson');
    expect(specDump).not.toContain('roundSeed');
    expect(specDump).not.toContain('canonicalAnswers');

    // Eliminated P1 cannot receive assignment or enter a different match after losing
    await hub.coordinator.handleMatchFinished({
      tournamentId: tState.id,
      matchId: p1Assigned.matchId,
      isTie: false,
      winnerPlayerId: p1.playerId === (await repo.getTournamentRecoveryData(tState.id))!.matches.find((m) => m.id === p1Assigned.matchId)!.slotAPlayerId
        ? (await repo.getTournamentRecoveryData(tState.id))!.matches.find((m) => m.id === p1Assigned.matchId)!.slotBPlayerId!
        : (await repo.getTournamentRecoveryData(tState.id))!.matches.find((m) => m.id === p1Assigned.matchId)!.slotAPlayerId!,
      finishReason: 'versus_win',
    });

    const elimReload = makeSocket();
    await hub.handleMessage({ type: 'tournament:sync', tournamentId: tState.id }, elimReload.socket, p1);
    expect(elimReload.sent.find((m) => m.type === 'tournament:match-assigned')).toBeUndefined();
  });
});
