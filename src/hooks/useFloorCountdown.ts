import { useEffect, useRef, useState } from 'react';
import { QUESTION_TIME_LIMIT_SECONDS } from '../game/scoring';

export const DEFAULT_COUNTDOWN_TICK_MS = 80;
export const DEFAULT_MAX_DELTA_MS = 250;
export const URGENT_THRESHOLD_SECONDS = 7;

export interface FloorCountdownCallbacks {
  onSecondChange?: (seconds: number) => void;
  onUrgentChange?: (isUrgent: boolean) => void;
  onTensionTick?: (seconds: number) => void;
  onTimeout?: () => void;
}

export interface FloorCountdownEngineOptions {
  durationMs?: number;
  urgentThresholdSec?: number;
  maxDeltaMs?: number;
  now?: () => number;
  callbacks?: FloorCountdownCallbacks;
}

export interface FloorCountdownEngine {
  start: () => void;
  pause: () => void;
  step: () => number;
  reset: (nextDurationMs?: number) => void;
  getRemainingMs: () => number;
  getSecondsDisplay: () => number;
  isUrgent: () => boolean;
  isTimedOut: () => boolean;
}

/**
 * Pure, framework-agnostic floor countdown state machine.
 * Tracks exact millisecond precision against a monotonic clock while emitting
 * React UI updates ONLY when the displayed integer second or urgency flips,
 * and firing `onTimeout` immediately when remainingMs reaches 0.
 */
export function createFloorCountdownEngine(
  options: FloorCountdownEngineOptions = {}
): FloorCountdownEngine {
  const defaultDurationMs =
    options.durationMs ?? QUESTION_TIME_LIMIT_SECONDS * 1000;
  const urgentThresholdSec =
    options.urgentThresholdSec ?? URGENT_THRESHOLD_SECONDS;
  const maxDeltaMs = options.maxDeltaMs ?? DEFAULT_MAX_DELTA_MS;
  const getNow = options.now ?? (() => performance.now());
  const callbacks = options.callbacks ?? {};

  let remainingMs = defaultDurationMs;
  let lastDisplayedSec = Math.ceil(defaultDurationMs / 1000);
  let lastTensionSec = lastDisplayedSec;
  let lastUrgent = lastDisplayedSec <= urgentThresholdSec;
  let timedOut = remainingMs <= 0;
  let lastTickNow: number | null = null;
  let running = false;

  const emitUrgentIfChanged = (nextUrgent: boolean) => {
    if (nextUrgent !== lastUrgent) {
      lastUrgent = nextUrgent;
      callbacks.onUrgentChange?.(nextUrgent);
    }
  };

  const start = () => {
    if (timedOut || remainingMs <= 0) return;
    running = true;
    lastTickNow = getNow();
  };

  const pause = () => {
    running = false;
    lastTickNow = null;
  };

  const step = (): number => {
    if (!running || timedOut) {
      return remainingMs;
    }

    const now = getNow();
    const rawDelta = lastTickNow === null ? 0 : Math.max(0, now - lastTickNow);
    const delta = Math.min(rawDelta, maxDeltaMs);
    lastTickNow = now;

    remainingMs = Math.max(0, remainingMs - delta);
    const nextSec = Math.ceil(remainingMs / 1000);

    if (
      nextSec <= urgentThresholdSec &&
      nextSec > 0 &&
      nextSec < lastTensionSec
    ) {
      lastTensionSec = nextSec;
      callbacks.onTensionTick?.(nextSec);
    }

    if (nextSec !== lastDisplayedSec) {
      lastDisplayedSec = nextSec;
      callbacks.onSecondChange?.(nextSec);
    }

    emitUrgentIfChanged(nextSec <= urgentThresholdSec);

    if (remainingMs <= 0 && !timedOut) {
      timedOut = true;
      running = false;
      lastTickNow = null;
      callbacks.onTimeout?.();
    }

    return remainingMs;
  };

  const reset = (nextDurationMs = defaultDurationMs) => {
    remainingMs = Math.max(0, nextDurationMs);
    const nextSec = Math.ceil(remainingMs / 1000);
    timedOut = remainingMs <= 0;
    lastTensionSec = nextSec;
    lastTickNow = running ? getNow() : null;

    if (nextSec !== lastDisplayedSec) {
      lastDisplayedSec = nextSec;
      callbacks.onSecondChange?.(nextSec);
    }

    emitUrgentIfChanged(nextSec <= urgentThresholdSec);
  };

  return {
    start,
    pause,
    step,
    reset,
    getRemainingMs: () => remainingMs,
    getSecondsDisplay: () => lastDisplayedSec,
    isUrgent: () => lastUrgent,
    isTimedOut: () => timedOut,
  };
}

export interface ServerCountdownInput {
  phase: string;
  turnEndsAt: number | null;
  pausedRemainingMs: number | null;
  isValidating: boolean;
  clockOffsetMs: number;
  nowMs: number;
  maxSeconds?: number;
}

/**
 * Computes integer remaining seconds synchronized against server timestamps.
 * Used both by OnlineCountdownDisplay and automated Vitest tests.
 */
export function computeServerRemainingSeconds(
  input: ServerCountdownInput
): number {
  const maxSec = input.maxSeconds ?? QUESTION_TIME_LIMIT_SECONDS;
  if (input.phase !== 'playing') {
    return maxSec;
  }
  if (input.isValidating && typeof input.pausedRemainingMs === 'number') {
    return Math.min(maxSec, Math.max(1, Math.ceil(input.pausedRemainingMs / 1000)));
  }
  if (input.turnEndsAt === null) {
    if (typeof input.pausedRemainingMs === 'number') {
      return Math.min(maxSec, Math.max(1, Math.ceil(input.pausedRemainingMs / 1000)));
    }
    return maxSec;
  }
  const serverNowEstimate = input.nowMs + input.clockOffsetMs;
  const msLeft = Math.max(0, input.turnEndsAt - serverNowEstimate);
  return Math.min(maxSec, Math.ceil(msLeft / 1000));
}

export interface UseLocalFloorCountdownParams {
  resetKey: number;
  isRunning: boolean;
  suppressUrgent?: boolean;
  durationSeconds?: number;
  remainingMsRef: React.MutableRefObject<number>;
  onTimeout: () => void;
  onTensionTick?: (seconds: number) => void;
  onUrgentChange?: (isUrgent: boolean) => void;
}

/**
 * Isolated local countdown hook: keeps `secondsDisplay` strictly inside the
 * countdown component (~1 Hz updates instead of 12.5 Hz full-screen updates)
 * while maintaining exact 80ms ref precision for scoring and 0ms timeout.
 */
export function useLocalFloorCountdown({
  resetKey,
  isRunning,
  suppressUrgent = false,
  durationSeconds = QUESTION_TIME_LIMIT_SECONDS,
  remainingMsRef,
  onTimeout,
  onTensionTick,
  onUrgentChange,
}: UseLocalFloorCountdownParams): {
  secondsDisplay: number;
  isUrgent: boolean;
} {
  const durationMs = durationSeconds * 1000;
  const [secondsDisplay, setSecondsDisplay] = useState(durationSeconds);

  const onTimeoutRef = useRef(onTimeout);
  const onTensionTickRef = useRef(onTensionTick);
  const onUrgentChangeRef = useRef(onUrgentChange);
  const engineRef = useRef<FloorCountdownEngine | null>(null);
  const lastReportedUrgentRef = useRef<boolean>(false);
  const lastResetKeyRef = useRef<number>(resetKey);

  onTimeoutRef.current = onTimeout;
  onTensionTickRef.current = onTensionTick;
  onUrgentChangeRef.current = onUrgentChange;

  if (!engineRef.current) {
    remainingMsRef.current = durationMs;
    engineRef.current = createFloorCountdownEngine({
      durationMs,
      callbacks: {
        onSecondChange: (sec) => {
          setSecondsDisplay(sec);
        },
        onTensionTick: (sec) => {
          onTensionTickRef.current?.(sec);
        },
        onTimeout: () => {
          onTimeoutRef.current();
        },
      },
    });
  }

  // Reset engine whenever the parent increments resetKey (new floor / new run / new turn)
  useEffect(() => {
    if (lastResetKeyRef.current === resetKey) return;
    lastResetKeyRef.current = resetKey;
    const engine = engineRef.current;
    if (!engine) return;
    engine.reset(durationMs);
    remainingMsRef.current = durationMs;
    setSecondsDisplay(durationSeconds);
  }, [resetKey, durationMs, durationSeconds, remainingMsRef]);

  // Run 80ms precision ticker ONLY when active; pause preserves exact remainingMs
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    if (!isRunning) {
      engine.pause();
      return;
    }

    if (engine.isTimedOut()) {
      return;
    }

    engine.start();
    const intervalId = window.setInterval(() => {
      const nextMs = engine.step();
      remainingMsRef.current = nextMs;
      if (nextMs <= 0) {
        window.clearInterval(intervalId);
      }
    }, DEFAULT_COUNTDOWN_TICK_MS);

    return () => {
      window.clearInterval(intervalId);
      engine.pause();
    };
  }, [isRunning, resetKey, remainingMsRef]);

  const effectiveUrgent = secondsDisplay <= URGENT_THRESHOLD_SECONDS && !suppressUrgent;

  // Notify parent ONLY when effective urgency actually transitions (at most 1-2x per floor)
  useEffect(() => {
    if (lastReportedUrgentRef.current !== effectiveUrgent) {
      lastReportedUrgentRef.current = effectiveUrgent;
      onUrgentChangeRef.current?.(effectiveUrgent);
    }
  }, [effectiveUrgent]);

  return {
    secondsDisplay,
    isUrgent: effectiveUrgent,
  };
}
