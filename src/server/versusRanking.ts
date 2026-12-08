/**
 * Pure, deterministic ranking & tie-breaking engine for Versus Online (2–4 players).
 *
 * Implements the definitive classification rules:
 * - Case A: 1 active survivor -> survivor wins (placement = 1, won = true);
 *   eliminated in this round get placement = 2, won = false.
 * - Case B: 2 active players and both fail simultaneously -> Sudden Death activates
 *   (no elimination; both stay active).
 * - Case C: 3 remaining active players and all 3 fail simultaneously -> all 3 eliminated,
 *   all 3 share 3rd place (placement = 3, won = false), no winner. Any previously
 *   eliminated player retains 4th place (or lower).
 * - Case D: 4 active players all fail simultaneously in round 1 -> all 4 eliminated,
 *   all 4 share 1st place (placement = 1, won = false), no individual winner (tie).
 * - Case E: Simultaneous eliminations while >= 2 active players remain -> all eliminated
 *   in this round share `placement = survivors.length + 1`, `won = false`.
 * - Sudden Death (2 active players):
 *   - 1 correct, 1 fails -> correct wins (placement = 1, won = true), other is 2nd.
 *   - Both correct OR both fail -> Sudden Death continues with no fixed limit.
 */

export interface RankingRoundInputPlayer {
  id: string;
  isCorrect: boolean;
}

export interface PreviouslyEliminatedPlayer {
  id: string;
  placement: number;
}

export interface EvaluateRoundEliminationsInput {
  activePlayers: readonly RankingRoundInputPlayer[];
  previouslyEliminated: readonly PreviouslyEliminatedPlayer[];
  isSuddenDeath: boolean;
}

export interface EvaluateRoundEliminationsResult {
  survivorIds: string[];
  newlyEliminatedIds: string[];
  activateSuddenDeath: boolean;
  continueSuddenDeath: boolean;
  matchFinished: boolean;
  hasWinner: boolean;
  isTie: boolean;
  winnerPlayerIds: string[];
  placementsByPlayerId: Record<string, number>;
  wonByPlayerId: Record<string, boolean>;
}

export function evaluateRoundEliminations(
  input: EvaluateRoundEliminationsInput
): EvaluateRoundEliminationsResult {
  const placementsByPlayerId: Record<string, number> = {};
  const wonByPlayerId: Record<string, boolean> = {};

  for (const prev of input.previouslyEliminated) {
    placementsByPlayerId[prev.id] = prev.placement;
    wonByPlayerId[prev.id] = false;
  }

  const survivors = input.activePlayers.filter((p) => p.isCorrect);
  const failed = input.activePlayers.filter((p) => !p.isCorrect);
  const survivorIds = survivors.map((p) => p.id);
  const failedIds = failed.map((p) => p.id);

  // SUDDEN DEATH (strictly 2 active players)
  if (input.isSuddenDeath) {
    if (survivors.length === 1 && failed.length === 1) {
      const winnerId = survivors[0].id;
      const loserId = failed[0].id;
      placementsByPlayerId[winnerId] = 1;
      wonByPlayerId[winnerId] = true;
      placementsByPlayerId[loserId] = 2;
      wonByPlayerId[loserId] = false;

      return {
        survivorIds,
        newlyEliminatedIds: failedIds,
        activateSuddenDeath: false,
        continueSuddenDeath: false,
        matchFinished: true,
        hasWinner: true,
        isTie: false,
        winnerPlayerIds: [winnerId],
        placementsByPlayerId,
        wonByPlayerId,
      };
    }

    // Both correct OR both failed/timed out -> Sudden Death continues indefinitely
    return {
      survivorIds: input.activePlayers.map((p) => p.id),
      newlyEliminatedIds: [],
      activateSuddenDeath: false,
      continueSuddenDeath: true,
      matchFinished: false,
      hasWinner: false,
      isTie: false,
      winnerPlayerIds: [],
      placementsByPlayerId,
      wonByPlayerId,
    };
  }

  // NORMAL ROUND
  // Nobody failed -> everyone advances
  if (failed.length === 0) {
    return {
      survivorIds,
      newlyEliminatedIds: [],
      activateSuddenDeath: false,
      continueSuddenDeath: false,
      matchFinished: false,
      hasWinner: false,
      isTie: false,
      winnerPlayerIds: [],
      placementsByPlayerId,
      wonByPlayerId,
    };
  }

  // Case A: Exactly 1 survivor remains -> survivor wins!
  if (survivors.length === 1) {
    const winnerId = survivors[0].id;
    placementsByPlayerId[winnerId] = 1;
    wonByPlayerId[winnerId] = true;

    for (const loserId of failedIds) {
      placementsByPlayerId[loserId] = 2;
      wonByPlayerId[loserId] = false;
    }

    return {
      survivorIds,
      newlyEliminatedIds: failedIds,
      activateSuddenDeath: false,
      continueSuddenDeath: false,
      matchFinished: true,
      hasWinner: true,
      isTie: false,
      winnerPlayerIds: [winnerId],
      placementsByPlayerId,
      wonByPlayerId,
    };
  }

  // Case E: >= 2 survivors remain -> eliminated players share `survivors.length + 1`
  if (survivors.length >= 2) {
    const sharedPlacement = survivors.length + 1;
    for (const loserId of failedIds) {
      placementsByPlayerId[loserId] = sharedPlacement;
      wonByPlayerId[loserId] = false;
    }

    return {
      survivorIds,
      newlyEliminatedIds: failedIds,
      activateSuddenDeath: false,
      continueSuddenDeath: false,
      matchFinished: false,
      hasWinner: false,
      isTie: false,
      winnerPlayerIds: [],
      placementsByPlayerId,
      wonByPlayerId,
    };
  }

  // survivors.length === 0 (all active players failed simultaneously)
  // Case B: Exactly 2 active players failed -> activate Sudden Death
  if (failed.length === 2) {
    return {
      survivorIds: input.activePlayers.map((p) => p.id),
      newlyEliminatedIds: [],
      activateSuddenDeath: true,
      continueSuddenDeath: false,
      matchFinished: false,
      hasWinner: false,
      isTie: false,
      winnerPlayerIds: [],
      placementsByPlayerId,
      wonByPlayerId,
    };
  }

  // Case C: 3 remaining active players all failed simultaneously -> all 3 share 3rd place, no winner
  if (failed.length === 3) {
    for (const loserId of failedIds) {
      placementsByPlayerId[loserId] = 3;
      wonByPlayerId[loserId] = false;
    }

    return {
      survivorIds: [],
      newlyEliminatedIds: failedIds,
      activateSuddenDeath: false,
      continueSuddenDeath: false,
      matchFinished: true,
      hasWinner: false,
      isTie: true,
      winnerPlayerIds: [],
      placementsByPlayerId,
      wonByPlayerId,
    };
  }

  // Case D: 4 active players all failed simultaneously -> all 4 share 1st place, won = false, no winner
  for (const loserId of failedIds) {
    placementsByPlayerId[loserId] = 1;
    wonByPlayerId[loserId] = false;
  }

  return {
    survivorIds: [],
    newlyEliminatedIds: failedIds,
    activateSuddenDeath: false,
    continueSuddenDeath: false,
    matchFinished: true,
    hasWinner: false,
    isTie: true,
    winnerPlayerIds: [],
    placementsByPlayerId,
    wonByPlayerId,
  };
}
