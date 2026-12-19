import crypto from 'node:crypto';

export const TOURNAMENT_GENERATOR_VERSION = 'bracket-v1';

export type TournamentCapacity = 4 | 8 | 16 | 32;
export type NextMatchSlot = 'a' | 'b';

export type TournamentMatchStatus =
  | 'pending'
  | 'check_in'
  | 'ready'
  | 'active'
  | 'suspended'
  | 'completed'
  | 'bye'
  | 'walkover'
  | 'double_no_show'
  | 'cancelled';

export interface TournamentBracketParticipantInput {
  readonly playerId: string;
  readonly displayName: string;
  readonly avatarId: string;
}

export interface GeneratedTournamentMatchNode {
  readonly id: string;
  readonly roundNumber: number;
  readonly matchIndex: number;
  readonly slotAPlayerId: string | null;
  readonly slotBPlayerId: string | null;
  readonly isBye: boolean;
  readonly status: TournamentMatchStatus;
  readonly winnerPlayerId: string | null;
  readonly finishReason: 'bye' | null;
  readonly nextMatchId: string | null;
  readonly nextMatchSlot: NextMatchSlot | null;
}

export interface GeneratedSeedAssignment {
  readonly playerId: string;
  readonly seedSlot: number;
  readonly hasBye: boolean;
}

export interface GeneratedTournamentBracket {
  readonly generatorVersion: string;
  readonly participantCount: number;
  readonly bracketSize: 2 | 4 | 8 | 16 | 32;
  readonly byeCount: number;
  readonly totalRounds: number;
  readonly round1PairCount: number;
  readonly round1RealMatchCount: number;
  readonly totalRealMatchesExpected: number;
  /**
   * Exact individual uniform probability that a given participant receives a BYE:
   *   P(BYE para un jugador) = B / N
   * Distinct from the fraction of Round 1 pairs containing a BYE, which is B / (S / 2).
   */
  readonly individualByeProbability: number;
  readonly round1PairByeProportion: number;
  readonly seeds: readonly GeneratedSeedAssignment[];
  readonly matches: readonly GeneratedTournamentMatchNode[];
}

export interface GenerateBracketOptions {
  /** Optional deterministic RNG for tests; defaults to crypto.randomInt (CSPRNG). */
  randomInt?: (maxExclusive: number) => number;
  /** Optional ID generator for tests; defaults to crypto.randomUUID. */
  createId?: () => string;
}

function defaultRandomInt(maxExclusive: number): number {
  return crypto.randomInt(maxExclusive);
}

function fisherYatesShuffle<T>(
  items: readonly T[],
  randomInt: (maxExclusive: number) => number
): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    if (j < 0 || j > i || !Number.isInteger(j)) {
      throw new Error(`Invalid randomInt result ${j} for upper bound ${i + 1}.`);
    }
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

export function nextPowerOfTwo(n: number): 2 | 4 | 8 | 16 | 32 {
  if (!Number.isInteger(n) || n < 2 || n > 32) {
    throw new Error(`Participant count must be an integer between 2 and 32 (got ${n}).`);
  }
  if (n <= 2) return 2;
  if (n <= 4) return 4;
  if (n <= 8) return 8;
  if (n <= 16) return 16;
  return 32;
}

/**
 * Pure single-elimination bracket generator.
 * - Zero database, WebSocket, or global state access.
 * - Never calls Math.random().
 * - Guarantees at most one BYE per Round 1 pair (no double-BYE pairs).
 * - Guarantees uniform individual BYE probability P(BYE) = B / N.
 * - Pre-materializes all rounds from Round 1 to Final with linked nextMatchId/nextMatchSlot.
 * - Pre-resolves Round 1 BYEs as terminal nodes and places their winners into Round 2 slots.
 */
export function generateTournamentBracket(
  participants: readonly TournamentBracketParticipantInput[],
  options: GenerateBracketOptions = {}
): GeneratedTournamentBracket {
  const n = participants.length;
  if (n < 2 || n > 32) {
    throw new Error(`Tournament requires between 2 and 32 participants (got ${n}).`);
  }

  const seenPlayerIds = new Set<string>();
  for (const p of participants) {
    if (!p.playerId || seenPlayerIds.has(p.playerId)) {
      throw new Error(`Duplicate or invalid participant playerId: "${p.playerId}".`);
    }
    seenPlayerIds.add(p.playerId);
  }

  const randomInt = options.randomInt ?? defaultRandomInt;
  const createId = options.createId ?? (() => crypto.randomUUID());

  const bracketSize = nextPowerOfTwo(n);
  const byeCount = bracketSize - n;
  const totalRounds = Math.log2(bracketSize);
  const round1PairCount = bracketSize / 2;
  const round1RealMatchCount = round1PairCount - byeCount;
  const totalRealMatchesExpected = n - 1;

  // 1. Pre-allocate node IDs for every round from 1 to totalRounds
  const matchIdsByRound: string[][] = [];
  for (let round = 1; round <= totalRounds; round += 1) {
    const matchCount = bracketSize / Math.pow(2, round);
    const ids: string[] = [];
    for (let idx = 0; idx < matchCount; idx += 1) {
      ids.push(createId());
    }
    matchIdsByRound.push(ids);
  }

  // 2. Shuffle players uniformly (Fisher-Yates with CSPRNG by default)
  const shuffledPlayers = fisherYatesShuffle(participants, randomInt);

  // 3. Choose uniformly which Round 1 pairs carry a BYE (at most 1 BYE per pair)
  const byePairFlags = fisherYatesShuffle(
    [
      ...Array<boolean>(byeCount).fill(true),
      ...Array<boolean>(round1RealMatchCount).fill(false),
    ],
    randomInt
  );

  // 4. Build Round 1 matches & track BYE auto-advances into Round 2
  const seeds: GeneratedSeedAssignment[] = [];
  const matches: Array<{
    id: string;
    roundNumber: number;
    matchIndex: number;
    slotAPlayerId: string | null;
    slotBPlayerId: string | null;
    isBye: boolean;
    status: TournamentMatchStatus;
    winnerPlayerId: string | null;
    finishReason: 'bye' | null;
    nextMatchId: string | null;
    nextMatchSlot: NextMatchSlot | null;
  }> = [];

  const round2SlotUpdates = new Map<string, { a?: string; b?: string }>();
  let playerCursor = 0;

  for (let matchIndex = 0; matchIndex < round1PairCount; matchIndex += 1) {
    const matchId = matchIdsByRound[0][matchIndex];
    const isFinalRound = totalRounds === 1;
    const nextMatchId = isFinalRound
      ? null
      : matchIdsByRound[1][Math.floor(matchIndex / 2)];
    const nextMatchSlot: NextMatchSlot | null = isFinalRound
      ? null
      : matchIndex % 2 === 0
        ? 'a'
        : 'b';

    const hasBye = byePairFlags[matchIndex];
    if (hasBye) {
      const player = shuffledPlayers[playerCursor];
      playerCursor += 1;
      const byeOnSlotB = randomInt(2) === 0;
      const slotAPlayerId = byeOnSlotB ? player.playerId : null;
      const slotBPlayerId = byeOnSlotB ? null : player.playerId;
      const seedSlot = matchIndex * 2 + (byeOnSlotB ? 1 : 2);

      seeds.push({
        playerId: player.playerId,
        seedSlot,
        hasBye: true,
      });

      matches.push({
        id: matchId,
        roundNumber: 1,
        matchIndex,
        slotAPlayerId,
        slotBPlayerId,
        isBye: true,
        status: 'bye',
        winnerPlayerId: player.playerId,
        finishReason: 'bye',
        nextMatchId,
        nextMatchSlot,
      });

      if (nextMatchId && nextMatchSlot) {
        const entry = round2SlotUpdates.get(nextMatchId) ?? {};
        entry[nextMatchSlot] = player.playerId;
        round2SlotUpdates.set(nextMatchId, entry);
      }
    } else {
      const playerA = shuffledPlayers[playerCursor];
      const playerB = shuffledPlayers[playerCursor + 1];
      playerCursor += 2;

      seeds.push({
        playerId: playerA.playerId,
        seedSlot: matchIndex * 2 + 1,
        hasBye: false,
      });
      seeds.push({
        playerId: playerB.playerId,
        seedSlot: matchIndex * 2 + 2,
        hasBye: false,
      });

      matches.push({
        id: matchId,
        roundNumber: 1,
        matchIndex,
        slotAPlayerId: playerA.playerId,
        slotBPlayerId: playerB.playerId,
        isBye: false,
        status: 'check_in',
        winnerPlayerId: null,
        finishReason: null,
        nextMatchId,
        nextMatchSlot,
      });
    }
  }

  if (playerCursor !== n) {
    throw new Error(`Bracket assignment mismatch: placed ${playerCursor} of ${n} players.`);
  }

  // 5. Build Rounds 2..totalRounds (pre-populating Round 2 slots from Round 1 BYEs)
  for (let round = 2; round <= totalRounds; round += 1) {
    const roundIds = matchIdsByRound[round - 1];
    const isFinalRound = round === totalRounds;

    for (let matchIndex = 0; matchIndex < roundIds.length; matchIndex += 1) {
      const matchId = roundIds[matchIndex];
      const nextMatchId = isFinalRound
        ? null
        : matchIdsByRound[round][Math.floor(matchIndex / 2)];
      const nextMatchSlot: NextMatchSlot | null = isFinalRound
        ? null
        : matchIndex % 2 === 0
          ? 'a'
          : 'b';

      const prefilled = round === 2 ? round2SlotUpdates.get(matchId) : undefined;
      matches.push({
        id: matchId,
        roundNumber: round,
        matchIndex,
        slotAPlayerId: prefilled?.a ?? null,
        slotBPlayerId: prefilled?.b ?? null,
        isBye: false,
        status: 'pending',
        winnerPlayerId: null,
        finishReason: null,
        nextMatchId,
        nextMatchSlot,
      });
    }
  }

  return {
    generatorVersion: TOURNAMENT_GENERATOR_VERSION,
    participantCount: n,
    bracketSize,
    byeCount,
    totalRounds,
    round1PairCount,
    round1RealMatchCount,
    totalRealMatchesExpected,
    individualByeProbability: byeCount / n,
    round1PairByeProportion: byeCount / round1PairCount,
    seeds,
    matches,
  };
}
