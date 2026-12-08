/**
 * Shared authoritative timing constants and dynamic duration calculator for
 * Versus Online `round_reveal` 3-phase choreography (T3.5b):
 *
 * - Phase 1 (Reveal): all participant cards (answered + SIN RESPUESTA) appear 1-by-1 and stay visible.
 * - Phase 2 (Simultaneous Strike): after ALL cards appeared, ALL answered cards strike at the exact same time.
 * - Phase 3 (Fast Sequential Fly): canonical groups fly 1-by-1 into the sealed panel
 *   (players sharing a canonicalId fly together), then immediately transition to tower climb/defeat.
 * - Possible valid answers are shown at the bottom of the Podium at match end (no post-flight results stage).
 *
 * Pure TypeScript (safe for both Node.js server and Vite client).
 */

export const VERSUS_REVEAL_SCHEDULE = {
  /** Phase 1: appearance duration for each participant card (answered or SIN RESPUESTA) */
  revealPerPlayerMs: 900,
  /** Phase 2: simultaneous strikethrough duration across ALL answered cards */
  strikeAllMs: 750,
  /** Phase 3: brisk 1-by-1 flight duration for each distinct canonical group */
  flyPerGroupMs: 420,
  /** Pause between consecutive Phase 1 appearances / phase transitions */
  stepGapMs: 300,
  /** Compact pause between consecutive Phase 3 flights */
  flyGapMs: 140,
  /** Brief beat after the last flight lands before dismissing card & starting climbs */
  postFlightPauseMs: 220,
  /** No separate post-flight results stage — climbs start right after flights settle */
  resultsWindowMs: 0,
  /** Final window reserved for tower ascents & elimination defeat animations */
  climbWindowMs: 1_100,
  /** Pulse highlight duration on TowerSealedAnswersWidget upon each group arrival */
  pulseDurationMs: 420,
} as const;

export interface VersusRevealPhaseBounds {
  /** Total participant cards revealed in Phase 1 (answered + no-answer) */
  totalRevealCount: number;
  playerAnswerCount: number;
  canonicalGroupCount: number;
  phase1StartMs: number;
  phase1EndMs: number;
  phase2StartMs: number;
  phase2EndMs: number;
  phase3StartMs: number;
  phase3EndMs: number;
  postFlightEndMs: number;
  resultsEndMs: number;
  totalDurationMs: number;
}

/**
 * Computes exact, deterministic phase boundaries (in ms from `revealStartedAt`)
 * adapted to total participant cards (answered + SIN RESPUESTA) and distinct canonical groups.
 */
export function computeVersusRevealBounds(params: {
  playerAnswerCount: number;
  noAnswerCount?: number;
  canonicalGroupCount: number;
}): VersusRevealPhaseBounds {
  const N = Math.max(0, Math.floor(params.playerAnswerCount));
  const U = Math.max(0, Math.floor(params.noAnswerCount ?? 0));
  const M = N + U;
  const G = Math.max(0, Math.floor(params.canonicalGroupCount));
  const S = VERSUS_REVEAL_SCHEDULE;

  if (M === 0) {
    const totalDurationMs = S.climbWindowMs;
    return {
      totalRevealCount: 0,
      playerAnswerCount: 0,
      canonicalGroupCount: 0,
      phase1StartMs: 0,
      phase1EndMs: 0,
      phase2StartMs: 0,
      phase2EndMs: 0,
      phase3StartMs: 0,
      phase3EndMs: 0,
      postFlightEndMs: 0,
      resultsEndMs: 0,
      totalDurationMs,
    };
  }

  const phase1StartMs = 0;
  const phase1EndMs = M * S.revealPerPlayerMs + Math.max(0, M - 1) * S.stepGapMs;

  if (N === 0 || G === 0) {
    // Nobody answered (all SIN RESPUESTA): Phase 1 reveals all cards -> Ascent/Defeat immediately
    const postFlightEndMs = phase1EndMs + S.postFlightPauseMs;
    const totalDurationMs = postFlightEndMs + S.climbWindowMs;
    return {
      totalRevealCount: M,
      playerAnswerCount: 0,
      canonicalGroupCount: 0,
      phase1StartMs,
      phase1EndMs,
      phase2StartMs: phase1EndMs,
      phase2EndMs: phase1EndMs,
      phase3StartMs: phase1EndMs,
      phase3EndMs: phase1EndMs,
      postFlightEndMs,
      resultsEndMs: postFlightEndMs,
      totalDurationMs,
    };
  }

  // Phase 2: ALL answered cards strike simultaneously
  const phase2StartMs = phase1EndMs + S.stepGapMs;
  const phase2EndMs = phase2StartMs + S.strikeAllMs;

  // Phase 3: Canonical groups fly 1-by-1 (brisk rhythm)
  const phase3StartMs = phase2EndMs + S.stepGapMs;
  const phase3EndMs =
    phase3StartMs + G * S.flyPerGroupMs + Math.max(0, G - 1) * S.flyGapMs;

  const postFlightEndMs = phase3EndMs + S.postFlightPauseMs;
  const resultsEndMs = postFlightEndMs;
  const totalDurationMs = resultsEndMs + S.climbWindowMs;

  return {
    totalRevealCount: M,
    playerAnswerCount: N,
    canonicalGroupCount: G,
    phase1StartMs,
    phase1EndMs,
    phase2StartMs,
    phase2EndMs,
    phase3StartMs,
    phase3EndMs,
    postFlightEndMs,
    resultsEndMs,
    totalDurationMs,
  };
}

export function computeVersusRevealDurationMs(params: {
  playerAnswerCount: number;
  noAnswerCount?: number;
  canonicalGroupCount: number;
}): number {
  return computeVersusRevealBounds(params).totalDurationMs;
}
