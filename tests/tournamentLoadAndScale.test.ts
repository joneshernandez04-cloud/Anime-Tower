import crypto from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runMigrations } from '../src/server/db/migrator.ts';
import { RoomManager, type RoomSocketLike } from '../src/server/roomManager.ts';
import { TournamentRepository } from '../src/server/tournamentRepository.ts';
import { TournamentWsHub } from '../src/server/tournamentWsHub.ts';
import type { TowerQuestion } from '../src/game/types.ts';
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

function makePacket(): TowerQuestion[] {
  return [
    {
      id: 'load-q1',
      level: 1,
      categoryId: 'naruto',
      difficulty: 'Fácil',
      prompt: 'Pregunta de carga #1',
      canonicalAnswers: ['Naruto Uzumaki'],
    } as unknown as TowerQuestion,
  ];
}

async function seedAccounts(db: PgliteTestDatabase, count: number) {
  const accounts: Array<{ playerId: string; displayName: string; avatarId: string }> = [];
  for (let i = 1; i <= count; i += 1) {
    const id = crypto.randomUUID();
    const username = `ld_${i}_${id.slice(0, 6)}`;
    await db.query(
      `INSERT INTO players (id, display_name, username, username_normalized)
       VALUES ($1, $2, $3, $4)`,
      [id, `Load P${i}`, username, username.toLowerCase()]
    );
    accounts.push({ playerId: id, displayName: `Load P${i}`, avatarId: 'classic_climber' });
  }
  return accounts;
}

describe('Lote 8 — Full tournaments, BYE counts, and multi-room stress tests', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it.each([4, 5, 7, 8, 10, 13, 16, 17, 24, 32])(
    'completes full tournament end-to-end with PGlite + RoomManager for N=%i',
    async (n) => {
      const db = new PgliteTestDatabase(new PGlite());
      await runMigrations(db);
      const repo = new TournamentRepository(db, { allow32Players: true });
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

      const maxPlayers = n <= 4 ? 4 : n <= 8 ? 8 : n <= 16 ? 16 : 32;
      const accounts = await seedAccounts(db, n);
      const sockets = accounts.map(() => makeSocket());

      await hub.handleMessage(
        { type: 'tournament:create', topicId: 'naruto', maxPlayers },
        sockets[0].socket,
        accounts[0]
      );
      const created = sockets[0].sent.at(-1)!.state as { id: string; code: string };

      for (let i = 1; i < n; i += 1) {
        await hub.handleMessage(
          { type: 'tournament:join', code: created.code },
          sockets[i].socket,
          accounts[i]
        );
      }

      const startT0 = performance.now();
      await hub.handleMessage(
        { type: 'tournament:start', tournamentId: created.id },
        sockets[0].socket,
        accounts[0]
      );
      const startDurationMs = performance.now() - startT0;

      let state = (await repo.getPublicTournamentState(created.id))!;
      while (state.status === 'in_progress') {
        const roundMatches = await repo.listActiveOrCheckInMatches(
          created.id,
          state.currentRound
        );
        const startAtCheck = roundMatches.filter((m) => m.roomCode);
        for (const m of startAtCheck) {
          await hub.coordinator.registerPresence({
            tournamentId: created.id,
            matchId: m.id,
            playerId: m.slotAPlayerId!,
          });
          await hub.coordinator.registerPresence({
            tournamentId: created.id,
            matchId: m.id,
            playerId: m.slotBPlayerId!,
          });
        }
        // Complete all matches in parallel to stress round barrier
        await Promise.all(
          startAtCheck.map((m) =>
            hub.coordinator.handleMatchFinished({
              tournamentId: created.id,
              matchId: m.id,
              isTie: false,
              winnerPlayerId: m.slotAPlayerId!,
              loserPlayerId: m.slotBPlayerId!,
              finishReason: 'versus_win',
            })
          )
        );
        state = (await repo.getPublicTournamentState(created.id))!;
      }

      expect(state.status).toBe('completed');
      expect(state.championPlayerId).not.toBeNull();
      expect(state.participants.filter((p) => p.status === 'winner')).toHaveLength(1);
      expect(startDurationMs).toBeLessThan(15_000);
    }
  );

  it.each([8, 16, 32])(
    'stress-tests %i simultaneous Versus match rooms (%i active engines, %i players)',
    (matchCount) => {
      const eld = monitorEventLoopDelay({ resolution: 10 });
      eld.enable();

      const rm = new RoomManager({
        useAi: false,
        introDurationMs: 10,
        versusRoundDurationMs: 10_000,
        versusRevealDurationMs: 10,
      });

      const memBefore = process.memoryUsage();
      const packet = makePacket();
      const startAtMs = Date.now();
      const batch: Array<{
        tournamentId: string;
        matchId: string;
        roomCode: string;
        startAtMs: number;
      }> = [];

      const tReserve0 = performance.now();
      for (let i = 0; i < matchCount; i += 1) {
        const matchId = `stress-${matchCount}-m${i}`;
        const accA = `acc-${matchCount}-${i}-a`;
        const accB = `acc-${matchCount}-${i}-b`;
        const reserved = rm.reserveTournamentMatchRoom({
          tournamentId: `t-stress-${matchCount}`,
          matchId,
          roundNumber: 1,
          allowedPlayerIds: [accA, accB],
          topicId: 'naruto',
          preloadedQuestions: packet,
          roundSeed: `stress-seed-${matchCount}`,
        });
        const sA = makeSocket();
        const sB = makeSocket();
        rm.joinRoom(
          { code: reserved.roomCode, playerName: `A${i}`, accountPlayerId: accA, accountUsername: `a${i}` },
          sA.socket
        );
        rm.joinRoom(
          { code: reserved.roomCode, playerName: `B${i}`, accountPlayerId: accB, accountUsername: `b${i}` },
          sB.socket
        );
        batch.push({
          tournamentId: `t-stress-${matchCount}`,
          matchId,
          roomCode: reserved.roomCode,
          startAtMs,
        });
      }
      const reserveMs = performance.now() - tReserve0;

      const tStart0 = performance.now();
      const { failedMatchIds } = rm.startTournamentMatchesSimultaneously(batch);
      const startBatchMs = performance.now() - tStart0;

      const memDuring = process.memoryUsage();
      expect(failedMatchIds).toEqual([]);
      expect(rm.getActiveRoomCount()).toBe(matchCount);
      for (const item of batch) {
        expect(rm.hasLiveTournamentMatch(item.matchId)).toBe(true);
      }

      // Clean release of all rooms
      for (const item of batch) {
        rm.releaseTournamentMatchRoom({
          tournamentId: item.tournamentId,
          matchId: item.matchId,
          roomCode: item.roomCode,
          graceMs: 0,
        });
      }
      expect(rm.getActiveRoomCount()).toBe(0);
      rm.dispose();
      eld.disable();

      const rssDeltaMb = ((memDuring.rss - memBefore.rss) / (1024 * 1024)).toFixed(2);
      const heapDeltaMb = ((memDuring.heapUsed - memBefore.heapUsed) / (1024 * 1024)).toFixed(2);
      const p95DelayMs = (eld.percentile(95) / 1e6).toFixed(2);

      console.info(
        `[STRESS ${matchCount} ROOMS / ${matchCount * 2} PLAYERS] reserveMs=${reserveMs.toFixed(1)} startBatchMs=${startBatchMs.toFixed(1)} rssDeltaMB=${rssDeltaMb} heapDeltaMB=${heapDeltaMb} eldP95Ms=${p95DelayMs}`
      );
    }
  );
});
