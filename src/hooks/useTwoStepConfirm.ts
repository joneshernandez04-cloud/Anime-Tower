import { useCallback, useEffect, useRef, useState } from 'react';

export const DEFAULT_CONFIRM_TIMEOUT_MS = 3000;

export interface TwoStepConfirmController {
  isConfirming: () => boolean;
  press: (onConfirmed: () => void) => 'armed' | 'confirmed';
  cancel: () => void;
  dispose: () => void;
}

/**
 * Pure two-step confirmation controller (arm on 1st press, execute on 2nd press
 * within `timeoutMs`, auto-reset after `timeoutMs`). Cleanly testable without DOM.
 */
export function createTwoStepConfirmController(
  timeoutMs = DEFAULT_CONFIRM_TIMEOUT_MS,
  onStateChange?: (confirming: boolean) => void
): TwoStepConfirmController {
  let confirming = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const setConfirming = (next: boolean) => {
    if (confirming === next) return;
    confirming = next;
    onStateChange?.(next);
  };

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const cancel = () => {
    clearTimer();
    setConfirming(false);
  };

  const press = (onConfirmed: () => void): 'armed' | 'confirmed' => {
    if (!confirming) {
      clearTimer();
      setConfirming(true);
      timer = setTimeout(() => {
        timer = null;
        setConfirming(false);
      }, timeoutMs);
      return 'armed';
    }

    clearTimer();
    setConfirming(false);
    onConfirmed();
    return 'confirmed';
  };

  return {
    isConfirming: () => confirming,
    press,
    cancel,
    dispose: cancel,
  };
}

export function useTwoStepConfirm(timeoutMs = DEFAULT_CONFIRM_TIMEOUT_MS) {
  const [isConfirming, setIsConfirming] = useState(false);
  const controllerRef = useRef<TwoStepConfirmController | null>(null);

  if (!controllerRef.current) {
    controllerRef.current = createTwoStepConfirmController(
      timeoutMs,
      setIsConfirming
    );
  }

  useEffect(() => {
    return () => {
      controllerRef.current?.dispose();
    };
  }, []);

  const handlePress = useCallback((onConfirmed: () => void) => {
    return controllerRef.current?.press(onConfirmed) ?? 'armed';
  }, []);

  const cancel = useCallback(() => {
    controllerRef.current?.cancel();
  }, []);

  return {
    isConfirming,
    handlePress,
    cancel,
  };
}
