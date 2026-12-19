import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runMigrations } from '../src/server/db/migrator.ts';
import {
  TournamentCoordinator,
  type TournamentMatchRuntime,
} from '../src/server/tournamentCoordinator.ts';
import {
  TournamentRepository,
  type AuthenticatedParticipantIdentity,
} from '../src/server/tournamentRepository.ts';
import type { TowerQuestion } from '../src/game/types.ts';
import { PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

async function seedPlayers(
  db: PgliteTestDatabase,
  count: number
): Promise<AuthenticatedParticipantIdentity[]> {
  const list: AuthenticatedParticipantIdentity[] = [];
  for (let i = 1; i <= count; i += 1) {
    const id = crypto.randomUUID();
    const username = `tc_${i}_${id.slice(0, 6)}`;
    await db.query(
      `INSERT INTO players (id, display_name, username, username_normalized)
       VALUES ($1, $2, $3, $4)`,
      [id, `Player ${i}`, username, username.toLowerCase()]
    );
    list.push({ playerId: id, displayName: `Player ${i}`, avatarId: 'classic_climber' });
  }
  return list;
}

function createFakeRuntime() {
  let seq = 0;
  const liveMatches = new Set<string>();
  const startedBatches: Array<Array<{ matchId: string; startAtMs: number }>> = [];
  const runtime: TournamentMatchRuntime = {
    async reserveMatchRoom() {
      seq += 1;
      return { roomCode: `TM${String(seq).padStart(4, '0')}` };
    },
    async startMatchesSimultaneously(params) {
      for (const p of params) liveMatches.add(p.matchId);
      startedBatches.push(params.map((p) => ({ matchId: p.matchId, startAtMs: p.startAtMs })));
      return { failedMatchIds: [] };
    },
    async releaseMatchRoom(params) {
      liveMatches.delete(params.matchId);
    },
    hasLiveMatch(matchId) {
      return liveMatches.has(matchId);
    },
  };
  return { runtime, liveMatches, startedBatches };
}

function makeQuestionPreparer() {
  return vi.fn(async ({ roundNumber }: { roundNumber: number }) => ({
    questions: [
      {
        id: `q-r${roundNumber}-1`,
        level: 1,
        categoryId: 'naruto',
        difficulty: 'Fácil',
        prompt: `Round ${roundNumber} Q1`,
        canonicalAnswers: ['Naruto'],
      } as unknown as TowerQuestion,
    ],
    providerVersion: 'fake-v1',
    roundSeed: `seed-round-${roundNumber}-abcdef`,
  }));
}

describe('Lote 4 — TournamentCoordinator full lifecycle & simulations', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  async function setup(playerCount: number, maxPlayers: 8 | 16 = 16) {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    const repo = new TournamentRepository(db);
    const fake = createFakeRuntime();
    const preparer = makeQuestionPreparer();
    const nowRef = { value: new Date('2026-12-19T20:00:00.000Z') };

    const coordinator = new TournamentCoordinator({
      repo,
      runtime: fake.runtime,
      questionPreparer: preparer,
      now: () => nowRef.value,
      scheduler: { schedule: () => () => {} },
    });

    cleanups.push(async () => {
      coordinator.stop();
      await db.close();
    });

    const players = await seedPlayers(db, playerCount);
    const t = await repo.createTournament({
      host: players[0],
      topicId: 'naruto',
      maxPlayers,
      now: nowRef.value,
    });
    for (let i = 1; i < players.length; i += 1) {
      await repo.joinTournament({ code: t.code, player: players[i], now: nowRef.value });
    }

    return { db, repo, coordinator, fake, preparer, players, tournament: t, nowRef };
  }

  it.each([4, 5, 8, 10, 16])(
    'runs complete tournament to a single champion for N=%i with one shared packet per round',
    async (n) => {
      const { repo, coordinator, fake, preparer, players, tournament } = await setup(
        n,
        n <= 8 ? 8 : 16
      );

      let state = await coordinator.startTournament({
        tournamentId: tournament.id,
        requesterPlayerId: players[0].playerId,
      });

      while (state.status === 'in_progress') {
        const roundMatches = state.matches.filter(
          (m) => m.roundNumber === state.currentRound && (m.status === 'check_in' || m.status === 'ready')
        );
        // Check in all players -> triggers simultaneous early start with identical startAtMs
        for (const m of roundMatches) {
          await coordinator.registerPresence({
            tournamentId: tournament.id,
            matchId: m.id,
            playerId: m.slotAPlayerId!,
          });
          await coordinator.registerPresence({
            tournamentId: tournament.id,
            matchId: m.id,
            playerId: m.slotBPlayerId!,
          });
        }

        const latestBatch = fake.startedBatches[fake.startedBatches.length - 1];
        const timestamps = new Set(latestBatch.map((x) => x.startAtMs));
        expect(timestamps.size).toBe(1);

        // Resolve all active matches in this round
        for (const m of roundMatches) {
          await coordinator.handleMatchFinished({
            tournamentId: tournament.id,
            matchId: m.id,
            isTie: false,
            winnerPlayerId: m.slotAPlayerId!,
            loserPlayerId: m.slotBPlayerId!,
            finishReason: 'versus_win',
          });
        }
        state = (await repo.getPublicTournamentState(tournament.id))!;
      }

      expect(state.status).toBe('completed');
      expect(state.championPlayerId).not.toBeNull();
      // Question preparer called exactly once per real round (never once per match!)
      expect(preparer).toHaveBeenCalledTimes(state.totalRounds);
      const winners = state.participants.filter((p) => p.status === 'winner');
      expect(winners).toHaveLength(1);
    }
  );

  it('resolves no-shows, double no-shows, and cancels tournament when 0 survivors remain', async () => {
    const { repo, coordinator, players, tournament } = await setup(4, 8);
    await coordinator.startTournament({
      tournamentId: tournament.id,
      requesterPlayerId: players[0].playerId,
    });

    // Neither player in either match checks in before deadline -> double_no_show -> cancelled without champion
    await coordinator.resolveCheckInDeadline(tournament.id, 1);
    const finalState = (await repo.getPublicTournamentState(tournament.id))!;
    expect(finalState.status).toBe('cancelled');
    expect(finalState.championPlayerId).toBeNull();
  });

  it('never fabricates a winner on unexpected tie in tournament mode (marks match suspended)', async () => {
    const { repo, coordinator, players, tournament } = await setup(4, 8);
    const state = await coordinator.startTournament({
      tournamentId: tournament.id,
      requesterPlayerId: players[0].playerId,
    });
    const match = state.matches.find((m) => m.roundNumber === 1)!;

    const res = await coordinator.handleMatchFinished({
      tournamentId: tournament.id,
      matchId: match.id,
      isTie: true,
      winnerPlayerId: null,
      finishReason: 'versus_win',
    });

    expect(res.applied).toBe(false);
    expect(res.suspendedDueToTie).toBe(true);
    const updated = (await repo.getPublicTournamentState(tournament.id))!;
    expect(updated.status).toBe('in_progress');
    expect(updated.championPlayerId).toBeNull();
    expect(updated.matches.find((m) => m.id === match.id)?.status).toBe('suspended');
  });

  it('rejects starting an official tournament with fewer than 4 participants', async () => {
    const { coordinator, players, tournament } = await setup(3, 8);
    await expect(
      coordinator.startTournament({
        tournamentId: tournament.id,
        requesterPlayerId: players[0].playerId,
      })
    ).rejects.toMatchObject({ code: 'NOT_ENOUGH_PLAYERS' });
  });
});
