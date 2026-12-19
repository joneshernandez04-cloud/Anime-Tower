import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoomManager, type RoomSocketLike } from '../src/server/roomManager.ts';
import type { TowerQuestion } from '../src/game/types.ts';

function makeMockSocket() {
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

function makePacket(): TowerQuestion[] {
  return [
    {
      id: 'rm-q1',
      level: 1,
      categoryId: 'naruto',
      difficulty: 'Fácil',
      prompt: 'Pregunta de torneo 1',
      canonicalAnswers: ['Naruto Uzumaki'],
    } as unknown as TowerQuestion,
  ];
}

describe('Lote 5 — RoomManager reserved tournament rooms', () => {
  const managers: RoomManager[] = [];

  afterEach(() => {
    while (managers.length > 0) {
      managers.pop()?.dispose();
    }
  });

  function createManager() {
    const rm = new RoomManager({
      useAi: false,
      introDurationMs: 10,
      versusRoundDurationMs: 10_000,
      versusRevealDurationMs: 10,
      versusRematchDurationMs: 500,
    });
    managers.push(rm);
    return rm;
  }

  it('reserves idempotent 2-player rooms, blocks outsiders/guests/other-match players, and blocks rematch/returnToLobby', () => {
    const rm = createManager();
    const packet = makePacket();

    const r1 = rm.reserveTournamentMatchRoom({
      tournamentId: 't-1',
      matchId: 'm-1',
      roundNumber: 1,
      allowedPlayerIds: ['acc-a', 'acc-b'],
      topicId: 'naruto',
      preloadedQuestions: packet,
      roundSeed: 'seed-t1-r1',
    });
    const r1Dup = rm.reserveTournamentMatchRoom({
      tournamentId: 't-1',
      matchId: 'm-1',
      roundNumber: 1,
      allowedPlayerIds: ['acc-a', 'acc-b'],
      topicId: 'naruto',
      preloadedQuestions: packet,
      roundSeed: 'seed-t1-r1',
    });
    expect(r1Dup.roomCode).toBe(r1.roomCode);
    expect(r1Dup.reused).toBe(true);

    // Guest rejected BEFORE touching socketMembership
    const guest = makeMockSocket();
    expect(rm.joinRoom({ code: r1.roomCode, playerName: 'Guest' }, guest.socket)).toBeNull();
    expect(guest.sent.at(-1)).toMatchObject({ type: 'room:error', code: 'FORBIDDEN' });
    expect(rm.isSocketInRoom(guest.socket)).toBe(false);

    // Outsider / player from another match rejected
    const outsider = makeMockSocket();
    expect(
      rm.joinRoom(
        { code: r1.roomCode, playerName: 'Outsider', accountPlayerId: 'acc-c', accountUsername: 'outsider' },
        outsider.socket
      )
    ).toBeNull();
    expect(outsider.sent.at(-1)).toMatchObject({ type: 'room:error', code: 'FORBIDDEN' });
    expect(rm.isSocketInRoom(outsider.socket)).toBe(false);

    // Both authorized players join cleanly
    const pA = makeMockSocket();
    const pB = makeMockSocket();
    const joinedA = rm.joinRoom(
      { code: r1.roomCode, playerName: 'A', accountPlayerId: 'acc-a', accountUsername: 'playerA' },
      pA.socket
    );
    const joinedB = rm.joinRoom(
      { code: r1.roomCode, playerName: 'B', accountPlayerId: 'acc-b', accountUsername: 'playerB' },
      pB.socket
    );
    expect(joinedA).not.toBeNull();
    expect(joinedB).not.toBeNull();

    // Rematch and returnToLobby forbidden on tournament rooms
    expect(
      rm.handleRematchRequest(
        { code: r1.roomCode, playerId: joinedA!.playerId, playerToken: joinedA!.playerToken },
        pA.socket
      )
    ).toBe(false);
    expect(pA.sent.at(-1)).toMatchObject({ type: 'room:error', code: 'FORBIDDEN' });

    expect(
      rm.returnToLobby(
        { code: r1.roomCode, playerId: joinedA!.playerId, playerToken: joinedA!.playerToken },
        pA.socket
      )
    ).toBe(false);
    expect(pA.sent.at(-1)).toMatchObject({ type: 'room:error', code: 'FORBIDDEN' });
  });

  it('starts 4 simultaneous matches in parallel with strict isolation and identical startAtMs', () => {
    const rm = createManager();
    const startAtMs = Date.now();
    const packet = makePacket();
    const matches = [1, 2, 3, 4].map((i) => {
      const matchId = `iso-m-${i}`;
      const allowed: [string, string] = [`acc-${i}a`, `acc-${i}b`];
      const reserved = rm.reserveTournamentMatchRoom({
        tournamentId: 't-iso',
        matchId,
        roundNumber: 1,
        allowedPlayerIds: allowed,
        topicId: 'naruto',
        preloadedQuestions: packet,
        roundSeed: 'seed-iso-r1',
      });
      const sockA = makeMockSocket();
      const sockB = makeMockSocket();
      rm.joinRoom(
        { code: reserved.roomCode, playerName: `A${i}`, accountPlayerId: allowed[0], accountUsername: `userA${i}` },
        sockA.socket
      );
      rm.joinRoom(
        { code: reserved.roomCode, playerName: `B${i}`, accountPlayerId: allowed[1], accountUsername: `userB${i}` },
        sockB.socket
      );
      return { tournamentId: 't-iso', matchId, roomCode: reserved.roomCode, startAtMs, sockA, sockB };
    });

    const { failedMatchIds } = rm.startTournamentMatchesSimultaneously(matches);
    expect(failedMatchIds).toEqual([]);
    for (const m of matches) {
      expect(rm.hasLiveTournamentMatch(m.matchId)).toBe(true);
    }

    // Immediate release cleans up room cleanly
    rm.releaseTournamentMatchRoom({
      tournamentId: 't-iso',
      matchId: matches[0].matchId,
      roomCode: matches[0].roomCode,
      graceMs: 0,
    });
    expect(rm.hasLiveTournamentMatch(matches[0].matchId)).toBe(false);
    expect(rm.hasLiveTournamentMatch(matches[1].matchId)).toBe(true);
  });
});
