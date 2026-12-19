import { useCallback, useRef, useState } from 'react';
import { getModeTutorial, type ModeTutorialDefinition } from '../game/modeTutorials';
import {
  markModeTutorialSeen,
  shouldShowModeTutorial,
  type TutorialModeId,
} from '../utils/modeTutorialStorage';

export interface UseModeTutorialResult {
  readonly open: boolean;
  readonly tutorial: ModeTutorialDefinition;
  readonly activeModeId: TutorialModeId | null;
  readonly triggerIfUnseen: (modeId: TutorialModeId, onContinue?: () => void) => void;
  readonly openManual: (modeId: TutorialModeId) => void;
  readonly handleComplete: () => void;
  readonly handleSkip: () => void;
  readonly closeWithoutMarking: () => void;
}

/**
 * Shared controller hook integrating `ModeTutorialOverlay` + `modeTutorialStorage`.
 * - Never marks a tutorial as seen on open, step change, or unmount.
 * - Executes `onContinue` at most once after `onComplete` or `onSkip`.
 * - Manual replay (`openManual`) never sets `onContinue` or disturbs active games.
 */
export function useModeTutorial(
  defaultModeId: TutorialModeId = 'classic'
): UseModeTutorialResult {
  const [open, setOpen] = useState(false);
  const [modeId, setModeId] = useState<TutorialModeId>(defaultModeId);
  const pendingActionRef = useRef<(() => void) | null>(null);
  const isManualRef = useRef(false);

  const tutorial = getModeTutorial(modeId);

  const triggerIfUnseen = useCallback(
    (targetModeId: TutorialModeId, onContinue?: () => void) => {
      const def = getModeTutorial(targetModeId);
      if (!shouldShowModeTutorial(targetModeId, def.version)) {
        onContinue?.();
        return;
      }
      isManualRef.current = false;
      pendingActionRef.current = onContinue ?? null;
      setModeId(targetModeId);
      setOpen(true);
    },
    []
  );

  const openManual = useCallback((targetModeId: TutorialModeId) => {
    isManualRef.current = true;
    pendingActionRef.current = null;
    setModeId(targetModeId);
    setOpen(true);
  }, []);

  const finalize = useCallback(
    (outcome: 'completed' | 'skipped') => {
      const currentDef = getModeTutorial(modeId);
      const shouldPersist = !isManualRef.current;
      const pending = pendingActionRef.current;
      pendingActionRef.current = null;
      isManualRef.current = false;
      setOpen(false);

      if (shouldPersist) {
        markModeTutorialSeen(currentDef.modeId, currentDef.version, outcome);
      }
      pending?.();
    },
    [modeId]
  );

  const handleComplete = useCallback(() => {
    finalize('completed');
  }, [finalize]);

  const handleSkip = useCallback(() => {
    finalize('skipped');
  }, [finalize]);

  const closeWithoutMarking = useCallback(() => {
    pendingActionRef.current = null;
    isManualRef.current = false;
    setOpen(false);
  }, []);

  return {
    open,
    tutorial,
    activeModeId: open ? modeId : null,
    triggerIfUnseen,
    openManual,
    handleComplete,
    handleSkip,
    closeWithoutMarking,
  };
}
