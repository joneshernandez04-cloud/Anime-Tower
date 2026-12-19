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
    const username = `tcr_${i}_${id.slice(0, 6)}`;
    await db.query(
      `INSERT INTO players (id, display_name, username, username_normalized)
       VALUES ($1, $2, $3, $4)`,
      [id, `Player ${i}`, username, username.toLowerCase()]
    );
    list.push({ playerId: id, displayName: `Player ${i}`, avatarId: 'classic_climber' });
  }
  return list;
}

function makeFakeRuntime(hasLive = false): TournamentMatchRuntime {
  let seq = 0;
  return {
    async reserveMatchRoom() {
      seq += 1;
      return { roomCode: `RC${String(seq).padStart(4, '0')}` };
    },
    async startMatchesSimultaneously() {
      return { failedMatchIds: [] };
    },
    async releaseMatchRoom() {},
    hasLiveMatch() {
      return hasLive;
    },
  };
}

describe('Lote 4 — TournamentCoordinator restart recovery', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('marks orphaned active matches suspended on restart without awarding automatic victory', async () => {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    const repo = new TournamentRepository(db);
    const players = await seedPlayers(db, 4);
    const t = await repo.createTournament({
      host: players[0],
      topicId: 'naruto',
      maxPlayers: 4,
    });
    for (let i = 1; i < 4; i += 1) {
      await repo.joinTournament({ code: t.code, player: players[i] });
    }

    const coordinator1 = new TournamentCoordinator({
      repo,
      runtime: makeFakeRuntime(true),
      questionPreparer: vi.fn(async () => ({
        questions: [
          {
            id: 'rq-1',
            level: 1,
            categoryId: 'naruto',
            difficulty: 'Fácil',
            prompt: 'Frozen Q1',
            canonicalAnswers: ['Naruto'],
          } as unknown as TowerQuestion,
        ],
        providerVersion: 'fake-v1',
        roundSeed: 'recovery-seed-001',
      })),
      scheduler: { schedule: () => () => {} },
    });

    const started = await coordinator1.startTournament({
      tournamentId: t.id,
      requesterPlayerId: players[0].playerId,
    });
    const r1Matches = started.matches.filter((x) => x.roundNumber === 1);
    const m = r1Matches[0];
    for (const rm of r1Matches) {
      await coordinator1.registerPresence({
        tournamentId: t.id,
        matchId: rm.id,
        playerId: rm.slotAPlayerId!,
      });
      await coordinator1.registerPresence({
        tournamentId: t.id,
        matchId: rm.id,
        playerId: rm.slotBPlayerId!,
      });
    }
    coordinator1.stop();

    // Simulate server restart: new coordinator with empty live engine runtime
    const coordinator2 = new TournamentCoordinator({
      repo,
      runtime: makeFakeRuntime(false),
      questionPreparer: vi.fn(),
      scheduler: { schedule: () => () => {} },
    });
    cleanups.push(async () => {
      coordinator2.stop();
      await db.close();
    });

    const report = await coordinator2.recoverInProgressTournaments();
    expect(report.recoveredTournamentIds).toContain(t.id);
    expect(report.suspendedMatchIds).toContain(m.id);

    const recovered = (await repo.getTournamentRecoveryData(t.id))!;
    expect(recovered.tournament.status).toBe('in_progress');
    expect(recovered.tournament.championPlayerId).toBeNull();
    expect(recovered.matches[0].status).toBe('suspended');
    expect(recovered.rounds[0].roundSeed).toBe('recovery-seed-001');
  });

  it('resolves expired check-in deadlines automatically on recovery', async () => {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    const repo = new TournamentRepository(db);
    const players = await seedPlayers(db, 4);
    const t0 = new Date('2026-12-19T20:00:00.000Z');
    const t = await repo.createTournament({
      host: players[0],
      topicId: 'naruto',
      maxPlayers: 4,
      noShowTimeoutMs: 60_000,
      now: t0,
    });
    for (let i = 1; i < 4; i += 1) {
      await repo.joinTournament({ code: t.code, player: players[i], now: t0 });
    }

    const c1 = new TournamentCoordinator({
      repo,
      runtime: makeFakeRuntime(false),
      questionPreparer: async () => ({
        questions: [
          {
            id: 'rq-2',
            level: 1,
            categoryId: 'naruto',
            difficulty: 'Fácil',
            prompt: 'Q',
            canonicalAnswers: ['Naruto'],
          } as unknown as TowerQuestion,
        ],
        providerVersion: 'fake-v1',
        roundSeed: 'recovery-seed-002',
      }),
      now: () => t0,
      scheduler: { schedule: () => () => {} },
    });
    await c1.startTournament({
      tournamentId: t.id,
      requesterPlayerId: players[0].playerId,
    });
    c1.stop();

    // Restart 90 seconds later (past 60s check-in deadline)
    const tLater = new Date(t0.getTime() + 90_000);
    const c2 = new TournamentCoordinator({
      repo,
      runtime: makeFakeRuntime(false),
      questionPreparer: vi.fn(),
      now: () => tLater,
      scheduler: { schedule: () => () => {} },
    });
    cleanups.push(async () => {
      c2.stop();
      await db.close();
    });

    const report = await c2.recoverInProgressTournaments();
    expect(report.resolvedDeadlineRounds).toEqual([
      { tournamentId: t.id, roundNumber: 1 },
    ]);
    const finalState = (await repo.getPublicTournamentState(t.id))!;
    expect(finalState.status).toBe('cancelled');
    expect(finalState.championPlayerId).toBeNull();
  });
});
