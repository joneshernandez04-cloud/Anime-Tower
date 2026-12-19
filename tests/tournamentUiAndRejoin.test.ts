import fs from 'node:fs';
import path from 'node:path';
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

describe('Lote 6 — room:rejoin hardening & UI reuse contract', () => {
  const managers: RoomManager[] = [];

  afterEach(() => {
    while (managers.length > 0) {
      managers.pop()?.dispose();
    }
  });

  it('rejects room:rejoin on a tournament room when accountPlayerId does not match the authorized seat', () => {
    const rm = new RoomManager({ useAi: false, introDurationMs: 10 });
    managers.push(rm);

    const reserved = rm.reserveTournamentMatchRoom({
      tournamentId: 't-rj',
      matchId: 'm-rj',
      roundNumber: 1,
      allowedPlayerIds: ['acc-alpha', 'acc-beta'],
      topicId: 'naruto',
      preloadedQuestions: [
        {
          id: 'rj-q1',
          level: 1,
          categoryId: 'naruto',
          difficulty: 'Fácil',
          prompt: 'Q1',
          canonicalAnswers: ['Naruto'],
        } as unknown as TowerQuestion,
      ],
      roundSeed: 'rj-seed-01',
    });

    const alphaSock = makeMockSocket();
    const joinedAlpha = rm.joinRoom(
      {
        code: reserved.roomCode,
        playerName: 'Alpha',
        accountPlayerId: 'acc-alpha',
        accountUsername: 'alpha',
      },
      alphaSock.socket
    )!;
    expect(joinedAlpha).not.toBeNull();

    // Attacker tries to hijack Alpha's session using a different authenticated account
    const attackerSock = makeMockSocket();
    const hijacked = rm.rejoinRoom(
      {
        code: reserved.roomCode,
        playerId: joinedAlpha.playerId,
        playerToken: joinedAlpha.playerToken,
        accountPlayerId: 'acc-evil',
      },
      attackerSock.socket
    );
    expect(hijacked).toBe(false);
    expect(attackerSock.sent.at(-1)).toMatchObject({
      type: 'room:error',
      code: 'FORBIDDEN',
    });
    expect(rm.isSocketInRoom(attackerSock.socket)).toBe(false);

    // Legitimate Alpha reconnects cleanly with matching accountPlayerId
    const newAlphaSock = makeMockSocket();
    const rejoined = rm.rejoinRoom(
      {
        code: reserved.roomCode,
        playerId: joinedAlpha.playerId,
        playerToken: joinedAlpha.playerToken,
        accountPlayerId: 'acc-alpha',
      },
      newAlphaSock.socket
    );
    expect(rejoined).toBe(true);
    expect(rm.isSocketInRoom(newAlphaSock.socket)).toBe(true);
  });

  it('reuses existing Versus components inside OnlineRoomScreen without creating parallel arenas or exposing 32-player option', () => {
    const screenSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/OnlineRoomScreen.tsx'),
      'utf8'
    );
    const panelSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/TournamentBracketPanel.tsx'),
      'utf8'
    );

    expect(screenSrc).toContain('VersusIntroStage');
    expect(screenSrc).toContain('VersusArenaView');
    expect(screenSrc).toContain('VersusPodiumView');
    expect(screenSrc).toContain('TournamentBracketPanel');
    expect(screenSrc).toContain('([4, 8, 16] as const)');
    expect(screenSrc).not.toContain('([8, 16, 32] as const)');
    expect(screenSrc).not.toContain('([4, 8, 16, 32] as const)');
    expect(screenSrc).not.toContain('VERSUS (2–4)');
    expect(screenSrc).not.toContain('SUPERV. (2–4)');

    // Complementary panel must not duplicate game screens or expose private fields
    expect(panelSrc).not.toContain('questionsJson');
    expect(panelSrc).not.toContain('roundSeed');
    expect(panelSrc).not.toContain('canonicalAnswers');
    expect(panelSrc).not.toContain('TournamentArena');
  });
});
