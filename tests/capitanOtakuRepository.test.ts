import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import { CapitanOtakuRepository } from '../src/server/capitanOtakuRepository';
import { runMigrations } from '../src/server/db/migrator';
import { PgliteTestDatabase } from './helpers/pgliteExecutor';

describe('Lote 5 — CapitanOtakuRepository & migration 014_capitan_otaku.sql (PGlite real PostgreSQL)', () => {
  const cleanup: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanup.length > 0) {
      const fn = cleanup.pop();
      if (fn) await fn();
    }
  });

  async function setup() {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    cleanup.push(async () => {
      await db.close();
    });
    const repo = new CapitanOtakuRepository(db);
    return { db, repo };
  }

  it('admite mode capitan-otaku sin romper modos existentes y permite total_score negativo', async () => {
    const { db, repo } = await setup();
    const matchId = crypto.randomUUID();

    const created = await repo.createMatchWithParticipants({
      matchId,
      idempotencyKey: `co:${matchId}`,
      roomCode: 'CAP123',
      participants: [
        { participantKey: 'p1', playerId: null, displayName: 'Akira', avatarId: 'classic_climber', seatIndex: 0 },
        { participantKey: 'p2', playerId: null, displayName: 'Ren', avatarId: 'classic_climber', seatIndex: 1 },
      ],
    });
    expect(created.created).toBe(true);

    // Ronda 1: sink -> p1 Capitán -1, p2 Desertor +2
    const res1 = await repo.persistResolvedRound({
      matchId,
      questionSource: 'wiki',
      round: {
        roundNumber: 1,
        questionId: 'wiki:q1',
        outcome: 'sink',
        exactAnswerCanonical: '5.4',
        bidCanonical: '5.5',
        captainId: 'p1',
        captainRoundAwardedToPlayerId: 'p1',
        pointsDeltaByPlayerId: { p1: -1, p2: 2 },
        rolesByPlayerId: { p1: 'captain', p2: 'desert' },
      },
    });
    expect(res1).toEqual({ applied: true, duplicate: false, roundNumber: 1 });

    const participants = await repo.getParticipants(matchId);
    const p1 = participants.find((p) => p.participantKey === 'p1');
    const p2 = participants.find((p) => p.participantKey === 'p2');
    expect(p1?.totalScore).toBe(-1);
    expect(p1?.captainRounds).toBe(1);
    expect(p2?.totalScore).toBe(2);
    expect(p2?.captainRounds).toBe(0);

    // Comprobar que captain_rounds >= 0 sigue protegido por CHECK
    await expect(
      db.query(
        `UPDATE capitan_otaku_match_participants SET captain_rounds = -1 WHERE match_id = $1 AND participant_key = 'p1'`,
        [matchId]
      )
    ).rejects.toThrow();

    // Comprobar que match_participants.score >= 0 de otros modos NO fue alterado
    const otherMatchId = crypto.randomUUID();
    await db.query(
      `INSERT INTO matches (id, idempotency_key, mode, topic_id, topic_name, verification_source)
       VALUES ($1, $2, 'versus', 'naruto', 'Naruto', 'server_verified')`,
      [otherMatchId, `v:${otherMatchId}`]
    );
    await expect(
      db.query(
        `INSERT INTO match_participants (id, match_id, seat_index, display_label, score)
         VALUES ($1, $2, 0, 'Test', -1)`,
        [crypto.randomUUID(), otherMatchId]
      )
    ).rejects.toThrow();
  });

  it('impide duplicar puntos en resoluciones repetidas o concurrentes y registra rondas void sin puntos', async () => {
    const { repo } = await setup();
    const matchId = crypto.randomUUID();
    await repo.createMatchWithParticipants({
      matchId,
      idempotencyKey: `co:${matchId}`,
      roomCode: 'CONC01',
      participants: [
        { participantKey: 'p1', playerId: null, displayName: 'A', avatarId: 'classic_climber', seatIndex: 0 },
        { participantKey: 'p2', playerId: null, displayName: 'B', avatarId: 'classic_climber', seatIndex: 1 },
      ],
    });

    const roundPayload = {
      matchId,
      questionSource: 'anilist' as const,
      round: {
        roundNumber: 1,
        questionId: 'anilist:20:episodes',
        outcome: 'survive' as const,
        exactAnswerCanonical: '220',
        bidCanonical: '200',
        captainId: 'p1',
        captainRoundAwardedToPlayerId: 'p1',
        pointsDeltaByPlayerId: { p1: 4, p2: 2 },
        rolesByPlayerId: { p1: 'captain' as const, p2: 'crew' as const },
      },
    };

    // Dos resoluciones concurrentes sobre la misma ronda
    const [rA, rB] = await Promise.all([
      repo.persistResolvedRound(roundPayload),
      repo.persistResolvedRound(roundPayload),
    ]);
    const appliedCount = [rA, rB].filter((r) => r.applied).length;
    const duplicateCount = [rA, rB].filter((r) => r.duplicate).length;
    expect(appliedCount).toBe(1);
    expect(duplicateCount).toBe(1);

    // Ronda 2: void -> se guarda, pero no altera puntajes ni capitanías
    const rVoid = await repo.persistResolvedRound({
      matchId,
      questionSource: 'wiki',
      round: {
        roundNumber: 2,
        questionId: 'wiki:q2',
        outcome: 'void',
        exactAnswerCanonical: '10',
        bidCanonical: null,
        captainId: null,
        captainRoundAwardedToPlayerId: null,
        pointsDeltaByPlayerId: { p1: 0, p2: 0 },
        rolesByPlayerId: { p1: 'timeout', p2: 'timeout' },
      },
    });
    expect(rVoid.applied).toBe(true);

    const standings = await repo.getStandings(matchId);
    expect(standings[0]).toMatchObject({ participantKey: 'p1', totalScore: 4, captainRounds: 1, placement: 1 });
    expect(standings[1]).toMatchObject({ participantKey: 'p2', totalScore: 2, captainRounds: 0, placement: 2 });

    const rounds = await repo.getRounds(matchId);
    expect(rounds).toHaveLength(2);
    expect(rounds[0].questionSource).toBe('anilist');
    expect(rounds[1].outcome).toBe('void');
  });

  it('persiste 7 rondas en orden y conserva empates compartidos en standings sin exponer respuesta exacta', async () => {
    const { repo } = await setup();
    const matchId = crypto.randomUUID();
    await repo.createMatchWithParticipants({
      matchId,
      idempotencyKey: `co:${matchId}`,
      roomCode: 'POD007',
      participants: [
        { participantKey: 'p1', playerId: null, displayName: 'Uno', avatarId: 'classic_climber', seatIndex: 0 },
        { participantKey: 'p2', playerId: null, displayName: 'Dos', avatarId: 'classic_climber', seatIndex: 1 },
        { participantKey: 'p3', playerId: null, displayName: 'Tres', avatarId: 'classic_climber', seatIndex: 2 },
      ],
    });

    for (let r = 1; r <= 7; r++) {
      await repo.persistResolvedRound({
        matchId,
        questionSource: 'wiki',
        round: {
          roundNumber: r,
          questionId: `wiki:q${r}`,
          outcome: 'survive',
          exactAnswerCanonical: '1.048596',
          bidCanonical: '1.048596',
          captainId: r === 7 ? 'p1' : r % 2 === 1 ? 'p2' : 'p3',
          captainRoundAwardedToPlayerId: r === 7 ? 'p1' : r % 2 === 1 ? 'p2' : 'p3',
          pointsDeltaByPlayerId:
            r === 7
              ? { p1: 4, p2: 2, p3: 2 }
              : r % 2 === 1
                ? { p1: 2, p2: 4, p3: 2 }
                : { p1: 2, p2: 2, p3: 4 },
          rolesByPlayerId:
            r === 7
              ? { p1: 'captain', p2: 'crew', p3: 'crew' }
              : r % 2 === 1
                ? { p1: 'crew', p2: 'captain', p3: 'crew' }
                : { p1: 'crew', p2: 'crew', p3: 'captain' },
        },
      });
    }

    const rounds = await repo.getRounds(matchId);
    expect(rounds.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(rounds[0].exactAnswerCanonical).toBe('1.048596');

    const standings = await repo.getStandings(matchId);
    // p2 y p3: 3*4 + 4*2 = 20 pts, 3 captainRounds -> empate compartido en 1º!
    expect(standings[0].placement).toBe(1);
    expect(standings[1].placement).toBe(1);
    expect(standings[0].totalScore).toBe(20);
    expect(standings[2]).toMatchObject({ participantKey: 'p1', placement: 3, totalScore: 16, captainRounds: 1 });
    expect((standings[0] as unknown as Record<string, unknown>).exactAnswerCanonical).toBeUndefined();
  });
});
