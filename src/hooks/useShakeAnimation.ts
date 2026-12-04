import { useEffect, useRef, useState } from 'react';

export const DEFAULT_SHAKE_DURATION_MS = 260;

export interface ShakeController {
  trigger: () => void;
  isShaking: () => boolean;
  dispose: () => void;
}

/**
 * Pure controller that toggles shake animation state without unmounting any
 * DOM element. Consecutive rapid triggers briefly toggle off for 1 frame so
 * the CSS keyframe reliably replays, and all timers/RAFs are cleaned up.
 */
export function createShakeController(
  onChange: (shaking: boolean) => void,
  durationMs = DEFAULT_SHAKE_DURATION_MS
): ShakeController {
  let shaking = false;
  let endTimer: ReturnType<typeof setTimeout> | null = null;
  let rafId: number | null = null;
  let fallbackFrameTimer: ReturnType<typeof setTimeout> | null = null;

  const setShaking = (next: boolean) => {
    if (shaking === next) return;
    shaking = next;
    onChange(next);
  };

  const clearPending = () => {
    if (endTimer !== null) {
      clearTimeout(endTimer);
      endTimer = null;
    }
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (fallbackFrameTimer !== null) {
      clearTimeout(fallbackFrameTimer);
      fallbackFrameTimer = null;
    }
  };

  const startActivePhase = () => {
    setShaking(true);
    endTimer = setTimeout(() => {
      endTimer = null;
      setShaking(false);
    }, durationMs);
  };

  const trigger = () => {
    clearPending();
    if (!shaking) {
      startActivePhase();
      return;
    }
    // Toggle off for 1 frame so consecutive wrong answers replay the CSS animation
    setShaking(false);
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(() => {
        rafId = null;
        startActivePhase();
      });
    } else {
      fallbackFrameTimer = setTimeout(() => {
        fallbackFrameTimer = null;
        startActivePhase();
      }, 16);
    }
  };

  const dispose = () => {
    clearPending();
    setShaking(false);
  };

  return {
    trigger,
    isShaking: () => shaking,
    dispose,
  };
}

/**
 * Triggers the CSS `.animate-shake` class when `triggerCount` increments,
 * without changing React `key` on `<form>` or unmounting the `<input>` element.
 */
export function useShakeAnimation(
  triggerCount: number,
  durationMs = DEFAULT_SHAKE_DURATION_MS
): boolean {
  const [isShaking, setIsShaking] = useState(false);
  const lastHandledRef = useRef(0);
  const controllerRef = useRef<ShakeController | null>(null);

  if (!controllerRef.current) {
    controllerRef.current = createShakeController(setIsShaking, durationMs);
  }

  useEffect(() => {
    return () => {
      controllerRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (triggerCount <= 0 || triggerCount === lastHandledRef.current) {
      return;
    }
    lastHandledRef.current = triggerCount;
    controllerRef.current?.trigger();
  }, [triggerCount]);

  return isShaking;
}
