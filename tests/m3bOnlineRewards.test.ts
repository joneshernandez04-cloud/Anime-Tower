import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  calculateOnlineParticipantReward,
  ONLINE_ANTI_ABUSE_LIMITS,
  ONLINE_REWARD_CONFIG,
  type OnlineMatchEligibilityInput,
  type OnlineParticipantRewardInput,
} from '../src/game/economyRules.ts';
import { AuthRepository } from '../src/server/db/authRepository.ts';
import { EconomyRepository } from '../src/server/db/economyRepository.ts';
import {
  MatchRepository,
  type ServerVerifiedMatchInput,
} from '../src/server/db/matchRepository.ts';
import { OnlineMatchSettlementService } from '../src/server/onlineMatchSettlementService.ts';
import {
  createMigratedTestDb,
  type PgliteTestDatabase,
} from './helpers/pgliteExecutor.ts';

async function createTestAccount(
  authRepo: AuthRepository,
  username: string
): Promise<string> {
  const created = await authRepo.registerPlayer({
    username,
    usernameNormalized: username.toLowerCase(),
    displayName: username,
    password: 'Password123!',
  });
  return created.player.id;
}

function makeOnlineMatchInput(
  overrides: Partial<ServerVerifiedMatchInput> = {}
): ServerVerifiedMatchInput {
  return {
    idempotencyKey: `online:${crypto.randomUUID()}:m1`,
    mode: 'versus',
    topicId: 'naruto',
    topicName: 'Naruto',
    roomCode: 'AB12CD',
    totalFloorsCleared: 6,
    durationMs: 45_000,
    validRounds: 4,
    isTie: false,
    participants: [],
    ...overrides,
  };
}

describe('M3-B · Recompensas Online (Versus Online y Survival Online)', () => {
  const openDbs: PgliteTestDatabase[] = [];

  afterEach(async () => {
    while (openDbs.length > 0) {
      const db = openDbs.pop();
      if (db) await db.close();
    }
  });

  it('1. Cálculo puro de Versus Online: participación, aciertos, victoria 2P/3-4P, 2.º lugar, empate y tope 65', () => {
    const match2p: OnlineMatchEligibilityInput = {
      mode: 'versus',
      participantCount: 2,
      authenticatedParticipantCount: 2,
      durationMs: 60_000,
      validRounds: 5,
      isTie: false,
    };
    const p1Win2p = calculateOnlineParticipantReward(match2p, {
      playerId: 'p1',
      correctAnswers: 5,
      totalAnswers: 5,
      floorsCleared: 5,
      placement: 1,
      won: true,
      outcomeStatus: 'completed',
    });
    // 10 + 10 (5*2) + 25 = 45
    expect(p1Win2p.eligible).toBe(true);
    expect(p1Win2p.cappedFragments).toBe(45);

    const match4p: OnlineMatchEligibilityInput = {
      mode: 'versus',
      participantCount: 4,
      authenticatedParticipantCount: 4,
      durationMs: 90_000,
      validRounds: 12,
      isTie: false,
    };
    // 1st place capped at 65: 10 + 20 (cap) + 35 = 65
    const p1Win4p = calculateOnlineParticipantReward(match4p, {
      playerId: 'p1',
      correctAnswers: 15,
      totalAnswers: 15,
      floorsCleared: 15,
      placement: 1,
      won: true,
      outcomeStatus: 'completed',
    });
    expect(p1Win4p.cappedFragments).toBe(ONLINE_REWARD_CONFIG.versus.maxPerPlayer);
    expect(p1Win4p.cappedFragments).toBe(65);

    // 2nd place in 4P: 10 + 8 (4*2) + 12 = 30 (never stacked with win)
    const p2Second = calculateOnlineParticipantReward(match4p, {
      playerId: 'p2',
      correctAnswers: 4,
      totalAnswers: 6,
      floorsCleared: 4,
      placement: 2,
      won: false,
      outcomeStatus: 'eliminated',
    });
    expect(p2Second.cappedFragments).toBe(30);

    // Tie for 1st place: +15 instead of win bonus -> 10 + 6 + 15 = 31
    const matchTie: OnlineMatchEligibilityInput = {
      ...match4p,
      isTie: true,
    };
    const p1Tie = calculateOnlineParticipantReward(matchTie, {
      playerId: 'p1',
      correctAnswers: 3,
      totalAnswers: 4,
      floorsCleared: 3,
      placement: 1,
      won: false,
      outcomeStatus: 'completed',
    });
    expect(p1Tie.cappedFragments).toBe(31);
    expect(p1Tie.breakdown.some((b) => b.code === 'online_tie_first')).toBe(true);
    expect(p1Tie.breakdown.some((b) => b.code === 'online_victory')).toBe(false);
  });

  it('2. Cálculo puro de Survival Online: participación, pisos (+3, tope 24), victoria, 2.º lugar, eliminación y tope 70', () => {
    const match3p: OnlineMatchEligibilityInput = {
      mode: 'survival',
      participantCount: 3,
      authenticatedParticipantCount: 3,
      durationMs: 120_000,
      validRounds: 10,
      isTie: false,
    };

    const winner = calculateOnlineParticipantReward(match3p, {
      playerId: 'p1',
      correctAnswers: 10,
      totalAnswers: 10,
      floorsCleared: 10,
      placement: 1,
      won: true,
      outcomeStatus: 'completed',
    });
    // 10 + 24 (cap) + 35 = 69 (<= 70)
    expect(winner.eligible).toBe(true);
    expect(winner.cappedFragments).toBe(69);
    expect(winner.maxModeFragments).toBe(70);

    const secondEliminated = calculateOnlineParticipantReward(match3p, {
      playerId: 'p2',
      correctAnswers: 3,
      totalAnswers: 5,
      floorsCleared: 3,
      placement: 2,
      won: false,
      outcomeStatus: 'eliminated',
    });
    // 10 + 9 (3*3) + 12 = 31
    expect(secondEliminated.eligible).toBe(true);
    expect(secondEliminated.cappedFragments).toBe(31);
  });

  it('3. Elegibilidad: duración <20s, <2 rondas, 0 aciertos, forfeit, disconnect, invitados y 1 cuenta + invitados', () => {
    const baseMatch: OnlineMatchEligibilityInput = {
      mode: 'versus',
      participantCount: 2,
      authenticatedParticipantCount: 1,
      durationMs: 30_000,
      validRounds: 3,
      isTie: false,
    };
    const validPlayer: OnlineParticipantRewardInput = {
      playerId: 'p1',
      correctAnswers: 2,
      totalAnswers: 2,
      floorsCleared: 2,
      placement: 1,
      won: true,
      outcomeStatus: 'completed',
    };

    // 1 authenticated account + 1 guest -> eligible!
    expect(
      calculateOnlineParticipantReward(baseMatch, validPlayer).cappedFragments
    ).toBe(10 + 4 + 25);

    // Guest -> 0
    expect(
      calculateOnlineParticipantReward(baseMatch, {
        ...validPlayer,
        playerId: null,
      }).nonGrantReason
    ).toBe('NOT_AUTHENTICATED_GUEST');

    // Duration < 20s -> ineligible
    expect(
      calculateOnlineParticipantReward(
        { ...baseMatch, durationMs: 19_999 },
        validPlayer
      ).nonGrantReason
    ).toBe('DURATION_TOO_SHORT');

    // Rounds < 2 -> ineligible
    expect(
      calculateOnlineParticipantReward(
        { ...baseMatch, validRounds: 1 },
        validPlayer
      ).nonGrantReason
    ).toBe('INSUFFICIENT_ROUNDS');

    // 0 authenticated -> ineligible
    expect(
      calculateOnlineParticipantReward(
        { ...baseMatch, authenticatedParticipantCount: 0 },
        validPlayer
      ).nonGrantReason
    ).toBe('NO_AUTHENTICATED_PARTICIPANTS');

    // 0 correct answers -> ineligible
    expect(
      calculateOnlineParticipantReward(baseMatch, {
        ...validPlayer,
        correctAnswers: 0,
      }).nonGrantReason
    ).toBe('ZERO_CORRECT_ANSWERS');

    // Forfeit -> 0 even with prior correct answers
    expect(
      calculateOnlineParticipantReward(baseMatch, {
        ...validPlayer,
        outcomeStatus: 'forfeited',
      }).nonGrantReason
    ).toBe('PLAYER_FORFEITED');

    // Disconnect -> 0
    expect(
      calculateOnlineParticipantReward(baseMatch, {
        ...validPlayer,
        outcomeStatus: 'disconnected',
      }).nonGrantReason
    ).toBe('PLAYER_DISCONNECTED');
  });

  it('4. Persistencia atómica, idempotencia global por (matchId, playerId), invitados y forfeit en PGlite', async () => {
    const db = await createMigratedTestDb();
    openDbs.push(db);
    const authRepo = new AuthRepository(db);
    const economyRepo = new EconomyRepository(db);
    const matchRepo = new MatchRepository(db);
    const settlement = new OnlineMatchSettlementService(db, matchRepo, economyRepo);

    const p1 = await createTestAccount(authRepo, 'online_p1');
    const p2 = await createTestAccount(authRepo, 'online_p2');

    const matchInput = makeOnlineMatchInput({
      mode: 'survival',
      validRounds: 5,
      durationMs: 65_000,
      participants: [
        {
          playerId: p1,
          seatIndex: 0,
          displayLabel: 'online_p1',
          score: 500,
          correctAnswers: 4,
          totalAnswers: 4,
          maxStreak: 4,
          floorReached: 4,
          placement: 1,
          won: true,
          outcomeStatus: 'completed',
        },
        {
          playerId: p2,
          seatIndex: 1,
          displayLabel: 'online_p2',
          score: 200,
          correctAnswers: 2,
          totalAnswers: 3,
          maxStreak: 2,
          floorReached: 2,
          placement: 2,
          won: false,
          outcomeStatus: 'forfeited',
        },
        {
          playerId: null, // Guest
          seatIndex: 2,
          displayLabel: 'Invitado',
          score: 100,
          correctAnswers: 1,
          totalAnswers: 2,
          maxStreak: 1,
          floorReached: 1,
          placement: 3,
          won: false,
          outcomeStatus: 'eliminated',
        },
      ],
    });

    const first = await settlement.settleMatch(matchInput, { nowMs: 1_700_000_000_000 });
    expect(first.match.duplicate).toBe(false);
    expect(first.rewards?.participants[0].grantedFragments).toBe(57); // 10 + 12 + 35
    expect(first.rewards?.participants[1].grantedFragments).toBe(0);
    expect(first.rewards?.participants[1].nonGrantReason).toBe('PLAYER_FORFEITED');
    expect(first.rewards?.participants[2].grantedFragments).toBe(0);
    expect(first.rewards?.participants[2].rewardStatus).toBe('guest');

    // Duplicate replay with same match idempotencyKey does NOT re-credit
    const replay = await settlement.settleMatch(matchInput, { nowMs: 1_700_000_060_000 });
    expect(replay.match.duplicate).toBe(true);
    expect(replay.rewards).toBeNull();

    const wallet1 = await economyRepo.getPlayerEconomyState(p1);
    expect(wallet1.balance).toBe(57);

    // Pair grant IS recorded for (p1, p2) because p1 received rewards in a match against p2
    // (prevents p2 from forfeiting repeatedly to bypass the 24h pair limit)
    const pairsRes = await db.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM online_reward_pair_grants`
    );
    expect(pairsRes.rows[0].cnt).toBe(1);
  });

  it('5. Antiabuso: cooldown 45s, tope 10/hora, tope 300/24h, tope 3/24h por pareja sin bloquear al 3.er jugador', async () => {
    const db = await createMigratedTestDb();
    openDbs.push(db);
    const authRepo = new AuthRepository(db);
    const economyRepo = new EconomyRepository(db);
    const matchRepo = new MatchRepository(db);
    const settlement = new OnlineMatchSettlementService(db, matchRepo, economyRepo);

    const pA = await createTestAccount(authRepo, 'pair_a');
    const pB = await createTestAccount(authRepo, 'pair_b');
    const pC = await createTestAccount(authRepo, 'third_c');

    const t0 = 1_700_000_000_000;

    // 1. Cooldown check: 2nd match at +20s (< 45s) is blocked
    await settlement.settleMatch(
      makeOnlineMatchInput({
        participants: [
          {
            playerId: pA,
            seatIndex: 0,
            displayLabel: 'pair_a',
            score: 300,
            correctAnswers: 2,
            totalAnswers: 2,
            maxStreak: 2,
            floorReached: 2,
            placement: 1,
            won: true,
            outcomeStatus: 'completed',
          },
          {
            playerId: pB,
            seatIndex: 1,
            displayLabel: 'pair_b',
            score: 100,
            correctAnswers: 1,
            totalAnswers: 2,
            maxStreak: 1,
            floorReached: 1,
            placement: 2,
            won: false,
            outcomeStatus: 'eliminated',
          },
        ],
      }),
      { nowMs: t0 }
    );

    const tooSoon = await settlement.settleMatch(
      makeOnlineMatchInput({
        participants: [
          {
            playerId: pA,
            seatIndex: 0,
            displayLabel: 'pair_a',
            score: 300,
            correctAnswers: 2,
            totalAnswers: 2,
            maxStreak: 2,
            floorReached: 2,
            placement: 1,
            won: true,
            outcomeStatus: 'completed',
          },
          {
            playerId: pB,
            seatIndex: 1,
            displayLabel: 'pair_b',
            score: 100,
            correctAnswers: 1,
            totalAnswers: 2,
            maxStreak: 1,
            floorReached: 1,
            placement: 2,
            won: false,
            outcomeStatus: 'eliminated',
          },
        ],
      }),
      { nowMs: t0 + 20_000 }
    );
    expect(tooSoon.rewards?.participants[0].nonGrantReason).toBe('COOLDOWN_ACTIVE');
    expect(tooSoon.rewards?.participants[1].nonGrantReason).toBe('COOLDOWN_ACTIVE');

    // 2. Complete 2 more rewarded matches between A & B (total = 3 in 24h)
    for (let k = 1; k <= 2; k += 1) {
      const okMatch = await settlement.settleMatch(
        makeOnlineMatchInput({
          mode: k === 2 ? 'survival' : 'versus',
          participants: [
            {
              playerId: pA,
              seatIndex: 0,
              displayLabel: 'pair_a',
              score: 300,
              correctAnswers: 2,
              totalAnswers: 2,
              maxStreak: 2,
              floorReached: 2,
              placement: 1,
              won: true,
              outcomeStatus: 'completed',
            },
            {
              playerId: pB,
              seatIndex: 1,
              displayLabel: 'pair_b',
              score: 100,
              correctAnswers: 1,
              totalAnswers: 2,
              maxStreak: 1,
              floorReached: 1,
              placement: 2,
              won: false,
              outcomeStatus: 'eliminated',
            },
          ],
        }),
        { nowMs: t0 + k * 60_000 }
      );
      expect(okMatch.rewards?.participants[0].granted).toBe(true);
      expect(okMatch.rewards?.participants[1].granted).toBe(true);
    }

    // 3. 4th match with A, B, and C: A & B are pair-capped, C MUST still be rewarded!
    const fourthMatch = await settlement.settleMatch(
      makeOnlineMatchInput({
        participants: [
          {
            playerId: pA,
            seatIndex: 0,
            displayLabel: 'pair_a',
            score: 400,
            correctAnswers: 3,
            totalAnswers: 3,
            maxStreak: 3,
            floorReached: 3,
            placement: 1,
            won: true,
            outcomeStatus: 'completed',
          },
          {
            playerId: pB,
            seatIndex: 1,
            displayLabel: 'pair_b',
            score: 200,
            correctAnswers: 2,
            totalAnswers: 3,
            maxStreak: 2,
            floorReached: 2,
            placement: 2,
            won: false,
            outcomeStatus: 'eliminated',
          },
          {
            playerId: pC,
            seatIndex: 2,
            displayLabel: 'third_c',
            score: 150,
            correctAnswers: 2,
            totalAnswers: 3,
            maxStreak: 1,
            floorReached: 2,
            placement: 3,
            won: false,
            outcomeStatus: 'eliminated',
          },
        ],
      }),
      { nowMs: t0 + 180_000 }
    );

    expect(fourthMatch.rewards?.participants[0].nonGrantReason).toBe(
      'PAIR_DAILY_CAP_REACHED'
    );
    expect(fourthMatch.rewards?.participants[1].nonGrantReason).toBe(
      'PAIR_DAILY_CAP_REACHED'
    );
    expect(fourthMatch.rewards?.participants[2].granted).toBe(true);
    expect(fourthMatch.rewards?.participants[2].grantedFragments).toBe(14); // 10 + 4

    // 4. Rolling 24h recovery for pair (A, B) at t0 + 24h + 5m
    const after24h = await settlement.settleMatch(
      makeOnlineMatchInput({
        participants: [
          {
            playerId: pA,
            seatIndex: 0,
            displayLabel: 'pair_a',
            score: 300,
            correctAnswers: 2,
            totalAnswers: 2,
            maxStreak: 2,
            floorReached: 2,
            placement: 1,
            won: true,
            outcomeStatus: 'completed',
          },
          {
            playerId: pB,
            seatIndex: 1,
            displayLabel: 'pair_b',
            score: 100,
            correctAnswers: 1,
            totalAnswers: 2,
            maxStreak: 1,
            floorReached: 1,
            placement: 2,
            won: false,
            outcomeStatus: 'eliminated',
          },
        ],
      }),
      { nowMs: t0 + 24 * 60 * 60 * 1000 + 300_000 }
    );
    expect(after24h.rewards?.participants[0].granted).toBe(true);
    expect(after24h.rewards?.participants[1].granted).toBe(true);

    // 5. Hourly cap (10/hour) and daily fragment cap (300/24h)
    const pFarm = await createTestAccount(authRepo, 'farm_player');
    const farmBase = t0 + 48 * 60 * 60 * 1000;
    // 10 matches earning 20 each (10 base + 10 for 5 correct, 2nd place) = 200 < 300
    for (let m = 0; m < ONLINE_ANTI_ABUSE_LIMITS.maxRewardedOnlineMatchesPerHour; m += 1) {
      const r = await settlement.settleMatch(
        makeOnlineMatchInput({
          participants: [
            {
              playerId: pFarm,
              seatIndex: 0,
              displayLabel: 'farm_player',
              score: 300,
              correctAnswers: 5,
              totalAnswers: 6,
              maxStreak: 5,
              floorReached: 5,
              placement: 2,
              won: false,
              outcomeStatus: 'eliminated',
            },
            {
              playerId: null, // Guest
              seatIndex: 1,
              displayLabel: 'Guest',
              score: 500,
              correctAnswers: 6,
              totalAnswers: 6,
              maxStreak: 6,
              floorReached: 6,
              placement: 1,
              won: true,
              outcomeStatus: 'completed',
            },
          ],
        }),
        { nowMs: farmBase + m * 60_000 }
      );
      expect(r.rewards?.participants[0].granted).toBe(true);
      expect(r.rewards?.participants[0].grantedFragments).toBe(20);
    }

    // 11th match within same rolling 60m -> HOURLY_MATCH_CAP_REACHED
    const eleventh = await settlement.settleMatch(
      makeOnlineMatchInput({
        participants: [
          {
            playerId: pFarm,
            seatIndex: 0,
            displayLabel: 'farm_player',
            score: 500,
            correctAnswers: 5,
            totalAnswers: 5,
            maxStreak: 5,
            floorReached: 5,
            placement: 1,
            won: true,
            outcomeStatus: 'completed',
          },
          {
            playerId: null,
            seatIndex: 1,
            displayLabel: 'Guest',
            score: 100,
            correctAnswers: 1,
            totalAnswers: 2,
            maxStreak: 1,
            floorReached: 1,
            placement: 2,
            won: false,
            outcomeStatus: 'eliminated',
          },
        ],
      }),
      { nowMs: farmBase + 10 * 60_000 }
    );
    expect(eleventh.rewards?.participants[0].nonGrantReason).toBe(
      'HOURLY_MATCH_CAP_REACHED'
    );

    // Next hour (+65m, +66m): 2 wins * 55 = 110 -> clamped at 300 daily cap (200 + 55 + 45 = 300)
    const winA = await settlement.settleMatch(
      makeOnlineMatchInput({
        participants: [
          {
            playerId: pFarm,
            seatIndex: 0,
            displayLabel: 'farm_player',
            score: 500,
            correctAnswers: 10,
            totalAnswers: 10,
            maxStreak: 10,
            floorReached: 10,
            placement: 1,
            won: true,
            outcomeStatus: 'completed',
          },
          {
            playerId: null,
            seatIndex: 1,
            displayLabel: 'Guest',
            score: 100,
            correctAnswers: 1,
            totalAnswers: 2,
            maxStreak: 1,
            floorReached: 1,
            placement: 2,
            won: false,
            outcomeStatus: 'eliminated',
          },
        ],
      }),
      { nowMs: farmBase + 65 * 60_000 }
    );
    expect(winA.rewards?.participants[0].grantedFragments).toBe(55);

    const winBClamped = await settlement.settleMatch(
      makeOnlineMatchInput({
        participants: [
          {
            playerId: pFarm,
            seatIndex: 0,
            displayLabel: 'farm_player',
            score: 500,
            correctAnswers: 10,
            totalAnswers: 10,
            maxStreak: 10,
            floorReached: 10,
            placement: 1,
            won: true,
            outcomeStatus: 'completed',
          },
          {
            playerId: null,
            seatIndex: 1,
            displayLabel: 'Guest',
            score: 100,
            correctAnswers: 1,
            totalAnswers: 2,
            maxStreak: 1,
            floorReached: 1,
            placement: 2,
            won: false,
            outcomeStatus: 'eliminated',
          },
        ],
      }),
      { nowMs: farmBase + 66 * 60_000 }
    );
    expect(winBClamped.rewards?.participants[0].grantedFragments).toBe(45);
    expect(winBClamped.rewards?.participants[0].rewardStatus).toBe('capped');

    const farmWallet = await economyRepo.getPlayerEconomyState(pFarm);
    expect(farmWallet.balance).toBe(300);

    // 13th match after hitting 300 daily cap -> DAILY_FRAGMENT_CAP_REACHED
    const afterDailyCap = await settlement.settleMatch(
      makeOnlineMatchInput({
        participants: [
          {
            playerId: pFarm,
            seatIndex: 0,
            displayLabel: 'farm_player',
            score: 500,
            correctAnswers: 5,
            totalAnswers: 5,
            maxStreak: 5,
            floorReached: 5,
            placement: 1,
            won: true,
            outcomeStatus: 'completed',
          },
          {
            playerId: null,
            seatIndex: 1,
            displayLabel: 'Guest',
            score: 100,
            correctAnswers: 1,
            totalAnswers: 2,
            maxStreak: 1,
            floorReached: 1,
            placement: 2,
            won: false,
            outcomeStatus: 'eliminated',
          },
        ],
      }),
      { nowMs: farmBase + 67 * 60_000 }
    );
    expect(afterDailyCap.rewards?.participants[0].nonGrantReason).toBe(
      'DAILY_FRAGMENT_CAP_REACHED'
    );
  });

  it('6. Integridad financiera: concurrencia con orden inverso de asientos sin deadlocks y rollback total ante fallo', async () => {
    const db = await createMigratedTestDb();
    openDbs.push(db);
    const authRepo = new AuthRepository(db);
    const economyRepo = new EconomyRepository(db);
    const matchRepo = new MatchRepository(db);
    const settlement = new OnlineMatchSettlementService(db, matchRepo, economyRepo);

    const p1 = await createTestAccount(authRepo, 'conc_1');
    const p2 = await createTestAccount(authRepo, 'conc_2');

    // Concurrent matches with reversed seats & distinct timestamps >= 45s
    const [r1, r2] = await Promise.all([
      settlement.settleMatch(
        makeOnlineMatchInput({
          participants: [
            {
              playerId: p1,
              seatIndex: 0,
              displayLabel: 'conc_1',
              score: 300,
              correctAnswers: 3,
              totalAnswers: 3,
              maxStreak: 3,
              floorReached: 3,
              placement: 1,
              won: true,
              outcomeStatus: 'completed',
            },
            {
              playerId: p2,
              seatIndex: 1,
              displayLabel: 'conc_2',
              score: 100,
              correctAnswers: 1,
              totalAnswers: 2,
              maxStreak: 1,
              floorReached: 1,
              placement: 2,
              won: false,
              outcomeStatus: 'eliminated',
            },
          ],
        }),
        { nowMs: 1_700_100_000_000 }
      ),
      settlement.settleMatch(
        makeOnlineMatchInput({
          participants: [
            {
              playerId: p2,
              seatIndex: 0,
              displayLabel: 'conc_2',
              score: 300,
              correctAnswers: 3,
              totalAnswers: 3,
              maxStreak: 3,
              floorReached: 3,
              placement: 1,
              won: true,
              outcomeStatus: 'completed',
            },
            {
              playerId: p1,
              seatIndex: 1,
              displayLabel: 'conc_1',
              score: 100,
              correctAnswers: 1,
              totalAnswers: 2,
              maxStreak: 1,
              floorReached: 1,
              placement: 2,
              won: false,
              outcomeStatus: 'eliminated',
            },
          ],
        }),
        { nowMs: 1_700_100_060_000 }
      ),
    ]);

    expect(r1.match.duplicate).toBe(false);
    expect(r2.match.duplicate).toBe(false);

    const w1 = await economyRepo.getPlayerEconomyState(p1);
    const w2 = await economyRepo.getPlayerEconomyState(p2);
    // Each player won 1 (10+6+25 = 41) and lost 1 (10+2 = 12) => 53 each
    expect(w1.balance).toBe(53);
    expect(w2.balance).toBe(53);

    // Simulated mid-transaction failure -> full atomic rollback!
    const failingMatchKey = `online:fail-${crypto.randomUUID()}:m1`;
    const origGrant = economyRepo.grantOnlineMatchRewardsInTx.bind(economyRepo);
    economyRepo.grantOnlineMatchRewardsInTx = async () => {
      throw new Error('SIMULATED_SETTLEMENT_FAILURE');
    };

    await expect(
      settlement.settleMatch(
        makeOnlineMatchInput({
          idempotencyKey: failingMatchKey,
          participants: [
            {
              playerId: p1,
              seatIndex: 0,
              displayLabel: 'conc_1',
              score: 300,
              correctAnswers: 3,
              totalAnswers: 3,
              maxStreak: 3,
              floorReached: 3,
              placement: 1,
              won: true,
              outcomeStatus: 'completed',
            },
            {
              playerId: p2,
              seatIndex: 1,
              displayLabel: 'conc_2',
              score: 100,
              correctAnswers: 1,
              totalAnswers: 2,
              maxStreak: 1,
              floorReached: 1,
              placement: 2,
              won: false,
              outcomeStatus: 'eliminated',
            },
          ],
        })
      )
    ).rejects.toThrow('SIMULATED_SETTLEMENT_FAILURE');

    economyRepo.grantOnlineMatchRewardsInTx = origGrant;

    // Neither match nor wallet changes persisted
    const failedMatchRes = await db.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM matches WHERE idempotency_key = $1`,
      [failingMatchKey]
    );
    expect(failedMatchRes.rows[0].cnt).toBe(0);
    expect((await economyRepo.getPlayerEconomyState(p1)).balance).toBe(53);
    expect((await economyRepo.getPlayerEconomyState(p2)).balance).toBe(53);
  });

  it('7. Seguridad y reintentos: bloqueo de pareja aunque el colaborador se rinda, e idempotencia antes de cuotas', async () => {
    const db = await createMigratedTestDb();
    openDbs.push(db);
    const authRepo = new AuthRepository(db);
    const economyRepo = new EconomyRepository(db);
    const matchRepo = new MatchRepository(db);
    const settlement = new OnlineMatchSettlementService(db, matchRepo, economyRepo);

    const pMain = await createTestAccount(authRepo, 'main_acc');
    const pAlt = await createTestAccount(authRepo, 'alt_forfeit');
    const t0 = 1_700_200_000_000;

    // 3 matches where pAlt intentionally forfeits after 20s / 2 rounds -> pMain gets rewarded
    for (let i = 0; i < 3; i += 1) {
      const res = await settlement.settleMatch(
        makeOnlineMatchInput({
          participants: [
            {
              playerId: pMain,
              seatIndex: 0,
              displayLabel: 'main_acc',
              score: 300,
              correctAnswers: 2,
              totalAnswers: 2,
              maxStreak: 2,
              floorReached: 2,
              placement: 1,
              won: true,
              outcomeStatus: 'completed',
            },
            {
              playerId: pAlt,
              seatIndex: 1,
              displayLabel: 'alt_forfeit',
              score: 0,
              correctAnswers: 0,
              totalAnswers: 0,
              maxStreak: 0,
              floorReached: 0,
              placement: 2,
              won: false,
              outcomeStatus: 'forfeited',
            },
          ],
        }),
        { nowMs: t0 + i * 60_000 }
      );
      expect(res.rewards?.participants[0].granted).toBe(true);
      expect(res.rewards?.participants[1].granted).toBe(false);
    }

    // 4th match where pAlt forfeits -> MUST STILL BE BLOCKED by PAIR_DAILY_CAP_REACHED!
    const fourth = await settlement.settleMatch(
      makeOnlineMatchInput({
        participants: [
          {
            playerId: pMain,
            seatIndex: 0,
            displayLabel: 'main_acc',
            score: 300,
            correctAnswers: 2,
            totalAnswers: 2,
            maxStreak: 2,
            floorReached: 2,
            placement: 1,
            won: true,
            outcomeStatus: 'completed',
          },
          {
            playerId: pAlt,
            seatIndex: 1,
            displayLabel: 'alt_forfeit',
            score: 0,
            correctAnswers: 0,
            totalAnswers: 0,
            maxStreak: 0,
            floorReached: 0,
            placement: 2,
            won: false,
            outcomeStatus: 'forfeited',
          },
        ],
      }),
      { nowMs: t0 + 3 * 60_000 }
    );
    expect(fourth.rewards?.participants[0].granted).toBe(false);
    expect(fourth.rewards?.participants[0].nonGrantReason).toBe(
      'PAIR_DAILY_CAP_REACHED'
    );

    // Direct grantOnlineMatchRewardsInTx replay within cooldown must return duplicate:true without overwriting match_participants
    const firstMatchRes = await db.query<{ id: string }>(
      `SELECT id FROM matches ORDER BY created_at ASC LIMIT 1`
    );
    const firstMatchId = firstMatchRes.rows[0].id;
    const replayOutcome = await db.withTransaction((tx) =>
      economyRepo.grantOnlineMatchRewardsInTx(tx, {
        matchId: firstMatchId,
        mode: 'versus',
        topicId: 'naruto',
        topicName: 'Naruto',
        roomCode: 'AB12CD',
        durationMs: 45_000,
        validRounds: 4,
        isTie: false,
        participants: [
          {
            playerId: pMain,
            seatIndex: 0,
            correctAnswers: 2,
            totalAnswers: 2,
            floorsCleared: 2,
            placement: 1,
            won: true,
            outcomeStatus: 'completed',
          },
          {
            playerId: pAlt,
            seatIndex: 1,
            correctAnswers: 0,
            totalAnswers: 0,
            floorsCleared: 0,
            placement: 2,
            won: false,
            outcomeStatus: 'forfeited',
          },
        ],
        nowMs: t0 + 5_000, // Inside 45s cooldown!
      })
    );
    expect(replayOutcome.participants[0].duplicate).toBe(true);
    expect(replayOutcome.participants[0].rewardStatus).toBe('granted');
  });
});
