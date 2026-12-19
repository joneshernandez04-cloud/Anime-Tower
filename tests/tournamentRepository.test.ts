import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/server/db/migrator.ts';
import {
  TournamentRepository,
  TournamentRepositoryError,
  type AuthenticatedParticipantIdentity,
} from '../src/server/tournamentRepository.ts';
import { PgliteTestDatabase } from './helpers/pgliteExecutor.ts';

async function seedPlayers(
  db: PgliteTestDatabase,
  count: number
): Promise<AuthenticatedParticipantIdentity[]> {
  const players: AuthenticatedParticipantIdentity[] = [];
  for (let i = 1; i <= count; i += 1) {
    const id = crypto.randomUUID();
    const displayName = `Player ${i}`;
    const username = `tuser_${i}_${id.slice(0, 6)}`;
    await db.query(
      `INSERT INTO players (id, display_name, username, username_normalized)
       VALUES ($1, $2, $3, $4)`,
      [id, displayName, username, username.toLowerCase()]
    );
    players.push({
      playerId: id,
      displayName,
      avatarId: 'classic_climber',
    });
  }
  return players;
}

describe('Lote 3 — TournamentRepository & migration 012_tournaments.sql', () => {
  const cleanup: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanup.length > 0) {
      const fn = cleanup.pop();
      if (fn) await fn();
    }
  });

  async function setup(options: { allow32Players?: boolean } = {}) {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    cleanup.push(async () => {
      await db.close();
    });
    const repo = new TournamentRepository(db, {
      allow32Players: options.allow32Players,
    });
    return { db, repo };
  }

  it('creates tournaments for capacities 8 and 16, rejects 32 unless enabled, and registers host', async () => {
    const { db, repo } = await setup({ allow32Players: false });
    const [host] = await seedPlayers(db, 1);

    const t4 = await repo.createTournament({ host, topicId: 'blue-lock', maxPlayers: 4 });
    expect(t4.maxPlayers).toBe(4);

    const t8 = await repo.createTournament({ host, topicId: 'naruto', maxPlayers: 8 });
    expect(t8.status).toBe('lobby');
    expect(t8.maxPlayers).toBe(8);
    expect(t8.hostPlayerId).toBe(host.playerId);
    expect(t8.participantCount).toBe(1);
    expect(t8.code.length).toBeGreaterThanOrEqual(6);

    const byCode = await repo.getTournamentByCode(t8.code.toLowerCase());
    expect(byCode?.id).toBe(t8.id);

    const t16 = await repo.createTournament({ host, topicId: 'one-piece', maxPlayers: 16 });
    expect(t16.maxPlayers).toBe(16);

    await expect(
      repo.createTournament({ host, topicId: 'bleach', maxPlayers: 32 })
    ).rejects.toMatchObject({ code: 'INVALID_CAPACITY' });

    await expect(
      repo.createTournament({ host, topicId: 'bleach', maxPlayers: 12 })
    ).rejects.toMatchObject({ code: 'INVALID_CAPACITY' });

    const repo32 = new TournamentRepository(db, { allow32Players: true });
    const t32 = await repo32.createTournament({ host, topicId: 'bleach', maxPlayers: 32 });
    expect(t32.maxPlayers).toBe(32);
  });

  it('handles normal join, duplicate join idempotency, capacity enforcement, and concurrent last seat', async () => {
    const { db, repo } = await setup();
    const players = await seedPlayers(db, 10);
    const [host, ...others] = players;

    const tournament = await repo.createTournament({
      host,
      topicId: 'dragon-ball',
      maxPlayers: 8,
    });

    // Duplicate join by host is idempotent
    const dup = await repo.joinTournament({ code: tournament.code, player: host });
    expect(dup.alreadyJoined).toBe(true);
    expect(dup.state.participantCount).toBe(1);

    // Fill 6 more seats (total 7/8)
    for (let i = 0; i < 6; i += 1) {
      const res = await repo.joinTournament({ code: tournament.code, player: others[i] });
      expect(res.alreadyJoined).toBe(false);
    }

    // Two players race for the 8th (last) seat
    const results = await Promise.allSettled([
      repo.joinTournament({ code: tournament.code, player: others[6] }),
      repo.joinTournament({ code: tournament.code, player: others[7] }),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
      TournamentRepositoryError
    );
    expect(((rejected[0] as PromiseRejectedResult).reason as TournamentRepositoryError).code).toBe(
      'TOURNAMENT_FULL'
    );

    const finalState = await repo.getPublicTournamentState(tournament.id);
    expect(finalState?.participantCount).toBe(8);
  });

  it('transfers host deterministically on leave and cancels tournament when last player leaves', async () => {
    const { db, repo } = await setup();
    const [p1, p2, p3] = await seedPlayers(db, 3);

    const base = Date.parse('2026-12-19T20:00:00.000Z');
    const t = await repo.createTournament({
      host: p1,
      topicId: 'haikyuu',
      maxPlayers: 8,
      now: new Date(base),
    });
    await repo.joinTournament({ code: t.code, player: p2, now: new Date(base + 1000) });
    await repo.joinTournament({ code: t.code, player: p3, now: new Date(base + 2000) });

    // Host leaves -> p2 becomes host
    const l1 = await repo.leaveTournament({
      tournamentId: t.id,
      playerId: p1.playerId,
      now: new Date(base + 3000),
    });
    expect(l1.cancelled).toBe(false);
    expect(l1.newHostPlayerId).toBe(p2.playerId);
    expect(l1.state.hostPlayerId).toBe(p2.playerId);
    expect(l1.state.participantCount).toBe(2);

    // Non-host p3 leaves -> host stays p2
    const l2 = await repo.leaveTournament({
      tournamentId: t.id,
      playerId: p3.playerId,
      now: new Date(base + 4000),
    });
    expect(l2.cancelled).toBe(false);
    expect(l2.newHostPlayerId).toBe(p2.playerId);

    // Last player leaves -> tournament cancelled
    const l3 = await repo.leaveTournament({
      tournamentId: t.id,
      playerId: p2.playerId,
      now: new Date(base + 5000),
    });
    expect(l3.cancelled).toBe(true);
    expect(l3.state.status).toBe('cancelled');
    expect(l3.state.participantCount).toBe(0);
  });

  it('enforces start rules, prevents double-start, freezes bracket with BYEs, strips private fields, and blocks post-start lobby mutations', async () => {
    const { db, repo } = await setup();
    const players = await seedPlayers(db, 6);
    const [host, p2, p3, p4, p5, outsider] = players;

    const t = await repo.createTournament({ host, topicId: 'blue-lock', maxPlayers: 8 });

    // Cannot start with < 2 players
    await expect(
      repo.startTournament({ tournamentId: t.id, requesterPlayerId: host.playerId })
    ).rejects.toMatchObject({ code: 'NOT_ENOUGH_PLAYERS' });

    for (const p of [p2, p3, p4, p5]) {
      await repo.joinTournament({ code: t.code, player: p });
    }

    // Non-host cannot start
    await expect(
      repo.startTournament({ tournamentId: t.id, requesterPlayerId: p2.playerId })
    ).rejects.toMatchObject({ code: 'NOT_HOST' });

    // Concurrent double-start -> exactly one succeeds
    const starts = await Promise.allSettled([
      repo.startTournament({ tournamentId: t.id, requesterPlayerId: host.playerId }),
      repo.startTournament({ tournamentId: t.id, requesterPlayerId: host.playerId }),
    ]);
    const okStarts = starts.filter((r) => r.status === 'fulfilled');
    const errStarts = starts.filter((r) => r.status === 'rejected');
    expect(okStarts).toHaveLength(1);
    expect(errStarts).toHaveLength(1);
    expect(((errStarts[0] as PromiseRejectedResult).reason as TournamentRepositoryError).code).toBe(
      'TOURNAMENT_ALREADY_STARTED'
    );

    const started = (okStarts[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof repo.startTournament>>>).value;
    expect(started.status).toBe('in_progress');
    expect(started.bracketSize).toBe(8);
    expect(started.currentRound).toBe(1);
    expect(started.totalRounds).toBe(3);
    expect(started.matches).toHaveLength(7);

    // 5 players -> 3 BYEs in Round 1
    const byeMatches = started.matches.filter((m) => m.isBye);
    expect(byeMatches).toHaveLength(3);
    expect(byeMatches.every((m) => m.status === 'bye' && m.winnerPlayerId !== null)).toBe(true);

    // Save private round questions + seed and verify public DTO NEVER exposes them
    await repo.saveRoundQuestions({
      tournamentId: t.id,
      roundNumber: 1,
      questionsJson: [{ prompt: 'Secret Q1', canonicalAnswers: ['Secret A1'] }],
      providerVersion: 'test-v1',
      roundSeed: 'secret-seed-123456',
    });

    const publicState = await repo.getPublicTournamentState(t.id);
    const serialized = JSON.stringify(publicState);
    expect(serialized).not.toContain('Secret Q1');
    expect(serialized).not.toContain('Secret A1');
    expect(serialized).not.toContain('secret-seed-123456');
    expect(serialized).not.toContain('questionsJson');
    expect(serialized).not.toContain('roundSeed');

    // Internal recovery data DOES contain the frozen round questions & seed
    const recovery = await repo.getTournamentRecoveryData(t.id);
    expect(recovery?.rounds[0].roundSeed).toBe('secret-seed-123456');
    expect(recovery?.rounds[0].questionsJson).toHaveLength(1);
    expect((await repo.listInProgressTournaments()).map((x) => x.id)).toContain(t.id);
    expect(await repo.listActiveOrCheckInMatches(t.id, 1)).toHaveLength(1);
    expect(await repo.listSuspendedMatches(t.id)).toEqual([]);

    // Post-start lobby join / leave blocked
    await expect(
      repo.joinTournament({ code: t.code, player: outsider })
    ).rejects.toMatchObject({ code: 'TOURNAMENT_NOT_IN_LOBBY' });
    await expect(
      repo.leaveTournament({ tournamentId: t.id, playerId: p2.playerId })
    ).rejects.toMatchObject({ code: 'TOURNAMENT_NOT_IN_LOBBY' });
  });
});
