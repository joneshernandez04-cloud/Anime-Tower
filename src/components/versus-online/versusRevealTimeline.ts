import type {
  VersusPlayerPublicState,
  VersusRoundRevealState,
  VersusSealedGroup,
} from '../../game/roomTypes';
import {
  computeVersusRevealBounds,
  computeVersusRevealDurationMs,
  VERSUS_REVEAL_SCHEDULE,
  type VersusRevealPhaseBounds,
} from '../../game/versusRevealSchedule';

export {
  computeVersusRevealBounds,
  computeVersusRevealDurationMs,
  VERSUS_REVEAL_SCHEDULE,
};

/** Backwards-compatible alias for legacy test imports */
export const VERSUS_REVEAL_TIMINGS = VERSUS_REVEAL_SCHEDULE;

export type RevealStage = 'sealing' | 'results' | 'ascend';
export type RevealSealingSubPhase = 'reveal' | 'strike' | 'fly' | 'post_fly' | 'none';

export interface RevealPlayerEntry {
  playerId: string;
  slot: number;
  playerName: string;
  hasAnswer: boolean;
  canonicalId: string | null;
  canonicalName: string | null;
  groupIndex: number;
  groupSize: number;
}

export interface RevealTimelineSnapshot {
  stage: RevealStage;
  sealingSubPhase: RevealSealingSubPhase;
  elapsedMs: number;
  totalDurationMs: number;
  bounds: VersusRevealPhaseBounds;
  /** Phase 1: how many participant cards (0..M) have appeared so far (cumulative) */
  revealedPlayerCount: number;
  /** Phase 1: index of participant card currently appearing (0..M-1) or -1 */
  activeRevealPlayerIndex: number;
  /** Phase 2: 0..1 simultaneous strikethrough progress applied to ALL answered cards */
  simultaneousStrikeProgress: number;
  /** True once Phase 2 simultaneous strike has completed */
  allStruck: boolean;
  /** Phase 3: index of canonical group currently flying (0..G-1) or -1 */
  flyingGroupIndex: number;
  /** Phase 3: 0..1 progress of active canonical group flight */
  flyingGroupProgress: number;
  /** Cumulative count of canonical groups permanently sealed in the right panel (0..G) */
  completedSealedCount: number;
  /** Recently landed group index for panel pulse feedback */
  justSealedIndex: number | null;
  /** True strictly after all flights + post-flight pause + results window complete */
  canStartAscent: boolean;
}

/**
 * Deterministic ordering of canonical groups across all 2–4 clients:
 * ordered by the lowest player slot in each group, tie-broken by canonicalId.
 */
export function orderSealedGroupsDeterministically(
  sealedGroups: readonly VersusSealedGroup[],
  players: readonly VersusPlayerPublicState[]
): VersusSealedGroup[] {
  const slotById = new Map<string, number>();
  for (const p of players) {
    slotById.set(p.id, p.slot);
  }

  const minSlotOf = (group: VersusSealedGroup): number => {
    let min = 99;
    for (const pid of group.playerIds) {
      const s = slotById.get(pid);
      if (s !== undefined && s < min) min = s;
    }
    return min;
  };

  return [...sealedGroups].sort((a, b) => {
    const slotDiff = minSlotOf(a) - minSlotOf(b);
    if (slotDiff !== 0) return slotDiff;
    return a.canonicalId.localeCompare(b.canonicalId);
  });
}

/**
 * Builds the deterministic per-player list of ALL round reveal cards
 * (both answered players and SIN RESPUESTA players) ordered by player slot (J1..J4).
 */
export function buildOrderedRevealPlayerEntries(
  orderedGroups: readonly VersusSealedGroup[],
  players: readonly VersusPlayerPublicState[],
  noAnswerPlayerIds: readonly string[] = []
): RevealPlayerEntry[] {
  const playerById = new Map(players.map((p) => [p.id, p]));
  const entries: RevealPlayerEntry[] = [];
  const seenIds = new Set<string>();

  orderedGroups.forEach((group, groupIndex) => {
    for (const playerId of group.playerIds) {
      if (seenIds.has(playerId)) continue;
      seenIds.add(playerId);
      const p = playerById.get(playerId);
      entries.push({
        playerId,
        slot: p?.slot ?? 99,
        playerName: p?.name ?? 'Jugador',
        hasAnswer: true,
        canonicalId: group.canonicalId,
        canonicalName: group.canonicalName,
        groupIndex,
        groupSize: group.playerIds.length,
      });
    }
  });

  for (const playerId of noAnswerPlayerIds) {
    if (seenIds.has(playerId)) continue;
    seenIds.add(playerId);
    const p = playerById.get(playerId);
    entries.push({
      playerId,
      slot: p?.slot ?? 99,
      playerName: p?.name ?? 'Jugador',
      hasAnswer: false,
      canonicalId: null,
      canonicalName: null,
      groupIndex: -1,
      groupSize: 0,
    });
  }

  return entries.sort((a, b) => {
    if (a.slot !== b.slot) return a.slot - b.slot;
    return a.playerId.localeCompare(b.playerId);
  });
}

export function countRevealParticipants(reveal: VersusRoundRevealState): {
  playerAnswerCount: number;
  noAnswerCount: number;
  groupCount: number;
} {
  const playerAnswerCount = reveal.sealedGroups.reduce(
    (sum, g) => sum + g.playerIds.length,
    0
  );
  return {
    playerAnswerCount,
    noAnswerCount: reveal.noAnswerPlayerIds.length,
    groupCount: reveal.sealedGroups.length,
  };
}

/**
 * Computes the deterministic 3-phase `round_reveal` timeline snapshot anchored to
 * server-authoritative timestamps (`revealStartedAt` / `revealEndsAt` + `clockOffsetMs`).
 * Supports seamless mid-reveal reconnection without replaying finished steps.
 */
export function computeRevealTimelineSnapshot(params: {
  playerAnswerCount?: number;
  noAnswerCount?: number;
  groupCount: number;
  revealStartedAt?: number | null;
  revealEndsAt: number | null | undefined;
  clockOffsetMs?: number;
  nowMs?: number;
}): RevealTimelineSnapshot {
  const {
    groupCount,
    revealStartedAt,
    revealEndsAt,
    clockOffsetMs = 0,
    nowMs = Date.now(),
  } = params;

  const N = Math.max(0, Math.floor(params.playerAnswerCount ?? groupCount));
  const U = Math.max(0, Math.floor(params.noAnswerCount ?? 0));
  const M = N + U;
  const G = Math.max(0, Math.floor(groupCount));
  const bounds = computeVersusRevealBounds({
    playerAnswerCount: N,
    noAnswerCount: U,
    canonicalGroupCount: G,
  });
  const S = VERSUS_REVEAL_SCHEDULE;

  if (!revealEndsAt) {
    return {
      stage: M > 0 ? 'sealing' : 'results',
      sealingSubPhase: M > 0 ? 'reveal' : 'none',
      elapsedMs: 0,
      totalDurationMs: bounds.totalDurationMs,
      bounds,
      revealedPlayerCount: M > 0 ? 1 : 0,
      activeRevealPlayerIndex: M > 0 ? 0 : -1,
      simultaneousStrikeProgress: 0,
      allStruck: false,
      flyingGroupIndex: -1,
      flyingGroupProgress: 0,
      completedSealedCount: 0,
      justSealedIndex: null,
      canStartAscent: false,
    };
  }

  const serverNow = nowMs + clockOffsetMs;
  const elapsedMs =
    typeof revealStartedAt === 'number' && Number.isFinite(revealStartedAt)
      ? Math.max(0, serverNow - revealStartedAt)
      : Math.max(0, bounds.totalDurationMs - Math.max(0, revealEndsAt - serverNow));

  // Ascent / Defeat final stage
  if (elapsedMs >= bounds.resultsEndMs) {
    return {
      stage: 'ascend',
      sealingSubPhase: 'none',
      elapsedMs,
      totalDurationMs: bounds.totalDurationMs,
      bounds,
      revealedPlayerCount: M,
      activeRevealPlayerIndex: -1,
      simultaneousStrikeProgress: N > 0 ? 1 : 0,
      allStruck: N > 0,
      flyingGroupIndex: -1,
      flyingGroupProgress: 1,
      completedSealedCount: G,
      justSealedIndex: null,
      canStartAscent: true,
    };
  }

  if (M === 0) {
    return {
      stage: 'results',
      sealingSubPhase: 'none',
      elapsedMs,
      totalDurationMs: bounds.totalDurationMs,
      bounds,
      revealedPlayerCount: 0,
      activeRevealPlayerIndex: -1,
      simultaneousStrikeProgress: 0,
      allStruck: false,
      flyingGroupIndex: -1,
      flyingGroupProgress: 0,
      completedSealedCount: 0,
      justSealedIndex: null,
      canStartAscent: false,
    };
  }

  // PHASE 1: Reveal each participant card (answered + SIN RESPUESTA) one-by-one
  if (
    elapsedMs < bounds.phase1EndMs ||
    (N > 0 && elapsedMs < bounds.phase2StartMs)
  ) {
    const stride = S.revealPerPlayerMs + S.stepGapMs;
    const rawIdx = Math.floor(elapsedMs / stride);
    const localInStride = elapsedMs - rawIdx * stride;
    const revealedPlayerCount = Math.min(M, rawIdx + 1);
    const activeRevealPlayerIndex =
      rawIdx < M && localInStride < S.revealPerPlayerMs ? rawIdx : -1;

    return {
      stage: 'sealing',
      sealingSubPhase: 'reveal',
      elapsedMs,
      totalDurationMs: bounds.totalDurationMs,
      bounds,
      revealedPlayerCount,
      activeRevealPlayerIndex,
      simultaneousStrikeProgress: 0,
      allStruck: false,
      flyingGroupIndex: -1,
      flyingGroupProgress: 0,
      completedSealedCount: 0,
      justSealedIndex: null,
      canStartAscent: false,
    };
  }

  // If nobody answered (all SIN RESPUESTA), skip strike/fly straight to results
  if (N === 0 || G === 0) {
    return {
      stage: 'results',
      sealingSubPhase: 'none',
      elapsedMs,
      totalDurationMs: bounds.totalDurationMs,
      bounds,
      revealedPlayerCount: M,
      activeRevealPlayerIndex: -1,
      simultaneousStrikeProgress: 0,
      allStruck: false,
      flyingGroupIndex: -1,
      flyingGroupProgress: 0,
      completedSealedCount: 0,
      justSealedIndex: null,
      canStartAscent: false,
    };
  }

  // PHASE 2: Simultaneous strikethrough across ALL answered cards (NO flights begin until finished)
  if (elapsedMs < bounds.phase3StartMs) {
    const localElapsed = elapsedMs - bounds.phase2StartMs;
    const simultaneousStrikeProgress = Math.min(
      1,
      Math.max(0, localElapsed / Math.max(1, S.strikeAllMs))
    );
    const allStruck = localElapsed >= S.strikeAllMs;

    return {
      stage: 'sealing',
      sealingSubPhase: 'strike',
      elapsedMs,
      totalDurationMs: bounds.totalDurationMs,
      bounds,
      revealedPlayerCount: M,
      activeRevealPlayerIndex: -1,
      simultaneousStrikeProgress,
      allStruck,
      flyingGroupIndex: -1,
      flyingGroupProgress: 0,
      completedSealedCount: 0,
      justSealedIndex: null,
      canStartAscent: false,
    };
  }

  // PHASE 3: Fly canonical groups 1-by-1 into the right sealed panel (shared canonicalId flies together)
  if (elapsedMs < bounds.phase3EndMs) {
    const t = elapsedMs - bounds.phase3StartMs;
    const stride = S.flyPerGroupMs + S.flyGapMs;
    const rawIdx = Math.floor(t / stride);
    const localInStride = t - rawIdx * stride;

    let flyingGroupIndex: number;
    let flyingGroupProgress: number;
    let completedSealedCount: number;
    let justSealedIndex: number | null = null;

    if (rawIdx >= G) {
      flyingGroupIndex = -1;
      flyingGroupProgress = 1;
      completedSealedCount = G;
    } else if (localInStride < S.flyPerGroupMs) {
      flyingGroupIndex = rawIdx;
      flyingGroupProgress = Math.min(1, localInStride / S.flyPerGroupMs);
      completedSealedCount = rawIdx;
      if (rawIdx > 0 && localInStride <= S.pulseDurationMs - S.flyGapMs) {
        justSealedIndex = rawIdx - 1;
      }
    } else {
      flyingGroupIndex = -1;
      flyingGroupProgress = 1;
      completedSealedCount = Math.min(G, rawIdx + 1);
      if (localInStride - S.flyPerGroupMs <= S.pulseDurationMs) {
        justSealedIndex = rawIdx;
      }
    }

    return {
      stage: 'sealing',
      sealingSubPhase: 'fly',
      elapsedMs,
      totalDurationMs: bounds.totalDurationMs,
      bounds,
      revealedPlayerCount: M,
      activeRevealPlayerIndex: -1,
      simultaneousStrikeProgress: 1,
      allStruck: true,
      flyingGroupIndex,
      flyingGroupProgress,
      completedSealedCount,
      justSealedIndex,
      canStartAscent: false,
    };
  }

  // Brief post-flight settle before immediately starting tower climbs/defeats
  const sinceFlyEnd = elapsedMs - bounds.phase3EndMs;
  return {
    stage: 'sealing',
    sealingSubPhase: 'post_fly',
    elapsedMs,
    totalDurationMs: bounds.totalDurationMs,
    bounds,
    revealedPlayerCount: M,
    activeRevealPlayerIndex: -1,
    simultaneousStrikeProgress: 1,
    allStruck: true,
    flyingGroupIndex: -1,
    flyingGroupProgress: 1,
    completedSealedCount: G,
    justSealedIndex: sinceFlyEnd <= S.pulseDurationMs ? G - 1 : null,
    canStartAscent: false,
  };
}
