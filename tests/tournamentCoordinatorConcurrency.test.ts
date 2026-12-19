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
    const username = `tcc_${i}_${id.slice(0, 6)}`;
    await db.query(
      `INSERT INTO players (id, display_name, username, username_normalized)
       VALUES ($1, $2, $3, $4)`,
      [id, `Player ${i}`, username, username.toLowerCase()]
    );
    list.push({ playerId: id, displayName: `Player ${i}`, avatarId: 'classic_climber' });
  }
  return list;
}

function makeFakeRuntime(): TournamentMatchRuntime {
  let seq = 0;
  const live = new Set<string>();
  return {
    async reserveMatchRoom() {
      seq += 1;
      return { roomCode: `CC${String(seq).padStart(4, '0')}` };
    },
    async startMatchesSimultaneously(params) {
      for (const p of params) live.add(p.matchId);
      return { failedMatchIds: [] };
    },
    async releaseMatchRoom(params) {
      live.delete(params.matchId);
    },
    hasLiveMatch(matchId) {
      return live.has(matchId);
    },
  };
}

describe('Lote 4 — TournamentCoordinator concurrency & idempotency', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('advances round exactly once when two matches finish simultaneously and ignores duplicate/late callbacks', async () => {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    const repo = new TournamentRepository(db);
    const preparer = vi.fn(async ({ roundNumber }: { roundNumber: number }) => ({
      questions: [
        {
          id: `cq-r${roundNumber}`,
          level: 1,
          categoryId: 'naruto',
          difficulty: 'Fácil',
          prompt: `Q R${roundNumber}`,
          canonicalAnswers: ['Naruto'],
        } as unknown as TowerQuestion,
      ],
      providerVersion: 'fake-v1',
      roundSeed: `conc-seed-r${roundNumber}-1234`,
    }));
    const coordinator = new TournamentCoordinator({
      repo,
      runtime: makeFakeRuntime(),
      questionPreparer: preparer,
      scheduler: { schedule: () => () => {} },
    });
    cleanups.push(async () => {
      coordinator.stop();
      await db.close();
    });

    const players = await seedPlayers(db, 4);
    const t = await repo.createTournament({
      host: players[0],
      topicId: 'naruto',
      maxPlayers: 8,
    });
    for (let i = 1; i < 4; i += 1) {
      await repo.joinTournament({ code: t.code, player: players[i] });
    }

    const started = await coordinator.startTournament({
      tournamentId: t.id,
      requesterPlayerId: players[0].playerId,
    });
    const r1Matches = started.matches.filter((m) => m.roundNumber === 1);
    expect(r1Matches).toHaveLength(2);

    // Finish both R1 matches concurrently + duplicate callbacks for match 0
    const results = await Promise.all([
      coordinator.handleMatchFinished({
        tournamentId: t.id,
        matchId: r1Matches[0].id,
        isTie: false,
        winnerPlayerId: r1Matches[0].slotAPlayerId!,
        finishReason: 'versus_win',
      }),
      coordinator.handleMatchFinished({
        tournamentId: t.id,
        matchId: r1Matches[0].id,
        isTie: false,
        winnerPlayerId: r1Matches[0].slotBPlayerId!, // conflicting late callback
        finishReason: 'forfeit',
      }),
      coordinator.handleMatchFinished({
        tournamentId: t.id,
        matchId: r1Matches[1].id,
        isTie: false,
        winnerPlayerId: r1Matches[1].slotAPlayerId!,
        finishReason: 'versus_win',
      }),
    ]);

    const appliedCount = results.filter((r) => r.applied).length;
    expect(appliedCount).toBe(2);

    const state = (await repo.getPublicTournamentState(t.id))!;
    expect(state.currentRound).toBe(2);
    expect(state.rounds).toHaveLength(2);
    // Preparer called once for R1 and once for R2 (never duplicated!)
    expect(preparer).toHaveBeenCalledTimes(2);
  });

  it('rejects winner who does not belong to the match', async () => {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    const repo = new TournamentRepository(db);
    const players = await seedPlayers(db, 5);
    const t = await repo.createTournament({
      host: players[0],
      topicId: 'naruto',
      maxPlayers: 8,
    });
    await repo.joinTournament({ code: t.code, player: players[1] });
    await repo.joinTournament({ code: t.code, player: players[2] });
    await repo.joinTournament({ code: t.code, player: players[3] });
    const started = await repo.startTournament({
      tournamentId: t.id,
      requesterPlayerId: players[0].playerId,
    });
    cleanups.push(async () => {
      await db.close();
    });

    await expect(
      repo.recordMatchResolution({
        tournamentId: t.id,
        matchId: started.matches[0].id,
        outcome: 'completed',
        winnerPlayerId: players[4].playerId,
        finishReason: 'versus_win',
      })
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });
});
