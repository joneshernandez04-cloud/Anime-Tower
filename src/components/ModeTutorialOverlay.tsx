import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ModeTutorialDefinition } from '../game/modeTutorials';
import { AvatarSprite } from './AvatarSprite';

export interface ModeTutorialOverlayProps {
  open: boolean;
  tutorial: ModeTutorialDefinition;
  onComplete: () => void;
  onSkip: () => void;
}

const ARCADE_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * Shared animated step-by-step tutorial overlay reused across all 7 game modes.
 * Uses existing pixel-art sprites via `AvatarSprite` and `motion/react` (GPU-only).
 * Never mutates localStorage directly — delegates persistence to `onComplete`/`onSkip`.
 */
export const ModeTutorialOverlay: React.FC<ModeTutorialOverlayProps> = ({
  open,
  tutorial,
  onComplete,
  onSkip,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open, tutorial.modeId]);

  const totalSteps = tutorial.steps.length;
  const clampedIndex = Math.min(Math.max(0, stepIndex), Math.max(0, totalSteps - 1));
  const currentStep = tutorial.steps[clampedIndex];
  const isLastStep = clampedIndex >= totalSteps - 1;

  const handlePrimaryAction = () => {
    if (isLastStep) {
      onComplete();
    } else {
      setStepIndex((prev) => Math.min(prev + 1, totalSteps - 1));
    }
  };

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isInteractiveElement =
        tag === 'input' || tag === 'textarea' || tag === 'select';

      if (event.key === 'Escape') {
        event.preventDefault();
        onSkip();
        return;
      }

      if (isInteractiveElement) return;

      if (event.key === 'ArrowRight' && !isLastStep) {
        event.preventDefault();
        setStepIndex((prev) => Math.min(prev + 1, totalSteps - 1));
        return;
      }

      if (event.key === 'Enter' && tag !== 'button') {
        event.preventDefault();
        if (isLastStep) {
          onComplete();
        } else {
          setStepIndex((prev) => Math.min(prev + 1, totalSteps - 1));
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isLastStep, totalSteps, onComplete, onSkip]);

  if (!open || !currentStep) {
    return null;
  }

  return (
    <AnimatePresence>
      <motion.div
        key={`tutorial-backdrop-${tutorial.modeId}`}
        data-testid="mode-tutorial-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mode-tutorial-title"
        aria-describedby="mode-tutorial-body"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={
          prefersReducedMotion ? { duration: 0.05 } : { duration: 0.18, ease: ARCADE_EASE }
        }
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#070A12]/80 p-4 backdrop-blur-[2px]"
      >
        <motion.div
          key={`tutorial-card-${tutorial.modeId}`}
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 12 }}
          animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
          transition={
            prefersReducedMotion ? { duration: 0.05 } : { duration: 0.22, ease: ARCADE_EASE }
          }
          className="rpg-panel w-full max-w-md space-y-4 p-5 text-[#F2E8D5] shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[#3A4256] pb-2.5">
            <div className="min-w-0">
              <div className="font-pixel-title text-[10px] uppercase tracking-widest text-[#77D8D5]">
                Cómo jugar · {tutorial.title}
              </div>
              {tutorial.subtitle && (
                <div className="font-pixel-body text-xs text-[#AEBAD0] truncate">
                  {tutorial.subtitle}
                </div>
              )}
            </div>
            <span
              data-testid="mode-tutorial-progress"
              className="shrink-0 rounded bg-[#1B2230] px-2 py-0.5 font-pixel-title text-[10px] text-[#F4D06F]"
            >
              {clampedIndex + 1}/{totalSteps}
            </span>
          </div>

          {/* Animated step body */}
          <AnimatePresence mode="wait">
            <motion.div
              key={`${tutorial.modeId}-${currentStep.id}`}
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 18 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -14 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.05 }
                  : { duration: 0.2, ease: ARCADE_EASE }
              }
              className="flex flex-col items-center gap-3 py-2 text-center sm:flex-row sm:text-left"
            >
              <div className="rpg-inset flex h-24 w-24 shrink-0 items-end justify-center overflow-hidden p-1.5">
                <AvatarSprite
                  avatarId={currentStep.avatarId}
                  animation={currentStep.animation}
                  size={64}
                  trimHeadroom
                  loopOverride
                  resetKey={`${tutorial.modeId}-${currentStep.id}`}
                />
              </div>

              <div className="min-w-0 space-y-1.5">
                {currentStep.badge && (
                  <span className="inline-block rounded bg-[#26334D] px-2 py-0.5 font-pixel-title text-[9px] uppercase tracking-wider text-[#F4D06F]">
                    {currentStep.badge}
                  </span>
                )}
                <h3
                  id="mode-tutorial-title"
                  className="font-pixel-title text-sm uppercase text-[#FFFDF7]"
                >
                  {currentStep.title}
                </h3>
                <p
                  id="mode-tutorial-body"
                  className="font-pixel-body text-sm leading-snug text-[#D8CCB6]"
                >
                  {currentStep.body}
                </p>
              </div>
            </motion.div>
          </AnimatePresence>

          {/* Dots */}
          <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
            {tutorial.steps.map((step, idx) => (
              <span
                key={step.id}
                className={`h-2 rounded-full transition-transform ${
                  idx === clampedIndex
                    ? 'w-5 bg-[#F4D06F]'
                    : 'w-2 bg-[#3A4256]'
                }`}
              />
            ))}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              data-testid="mode-tutorial-skip-btn"
              onClick={onSkip}
              className="rpg-inset px-3 py-2 font-pixel-title text-xs uppercase text-[#C9D3E6] hover:text-white"
            >
              Omitir
            </button>

            <button
              type="button"
              data-testid="mode-tutorial-next-btn"
              onClick={handlePrimaryAction}
              className="rpg-btn rpg-btn-gold px-4 py-2 font-pixel-title text-xs uppercase"
            >
              {isLastStep ? tutorial.finishLabel : 'Siguiente'}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
