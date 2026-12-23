import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ModeTutorialDefinition } from '../game/modeTutorials';

export interface ModeTutorialOverlayProps {
  open: boolean;
  tutorial: ModeTutorialDefinition;
  onComplete: () => void;
  onSkip: () => void;
}

type ActiveVideoSource = 'mp4' | 'webm' | 'none';

const ARCADE_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * Shared video-guided step-by-step tutorial overlay reused across all 7 game modes.
 * - Lazy loads ONLY the current step's clip (MP4/AV1 primary, WebM/VP9 fallback).
 * - Respects `prefers-reduced-motion`: shows static poster with explicit "Ver video" trigger.
 * - Falls back cleanly to static poster on playback/decode errors without blocking navigation.
 * - Never mutates localStorage directly — delegates persistence to `onComplete`/`onSkip`.
 */
export const ModeTutorialOverlay: React.FC<ModeTutorialOverlayProps> = ({
  open,
  tutorial,
  onComplete,
  onSkip,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [activeSource, setActiveSource] = useState<ActiveVideoSource>('mp4');
  const [posterFailed, setPosterFailed] = useState(false);
  const [isEnded, setIsEnded] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [needsManualPlay, setNeedsManualPlay] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const totalSteps = tutorial.steps.length;
  const clampedIndex = Math.min(Math.max(0, stepIndex), Math.max(0, totalSteps - 1));
  const currentStep = tutorial.steps[clampedIndex];
  const isLastStep = clampedIndex >= totalSteps - 1;

  const stopCurrentVideo = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    try {
      el.pause();
      el.currentTime = 0;
    } catch {
      // ignore media reset errors in restricted environments
    }
  }, []);

  // Reset to step 0 when opened or mode changes
  useEffect(() => {
    if (open) {
      setStepIndex(0);
    } else {
      stopCurrentVideo();
    }
  }, [open, tutorial.modeId, stopCurrentVideo]);

  // Reset per-step video state whenever the visible step changes
  useEffect(() => {
    stopCurrentVideo();
    setActiveSource('mp4');
    setPosterFailed(false);
    setIsEnded(false);
    setIsPlaying(false);
    setNeedsManualPlay(false);
  }, [currentStep?.id, open, stopCurrentVideo]);

  const tryStartPlayback = useCallback((el: HTMLVideoElement | null) => {
    if (!el) return;
    el.muted = true;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          setIsPlaying(true);
          setNeedsManualPlay(false);
        })
        .catch(() => {
          setIsPlaying(false);
          setNeedsManualPlay(true);
        });
    }
  }, []);

  // Autoplay once (muted, playsInline) whenever a step video is mounted or source switches
  useEffect(() => {
    if (!open || !currentStep || activeSource === 'none') {
      return;
    }
    const el = videoRef.current;
    if (!el) return;
    tryStartPlayback(el);
    return () => {
      try {
        el.pause();
      } catch {
        // ignore
      }
    };
  }, [open, currentStep?.id, activeSource, tryStartPlayback]);

  const handleVideoError = useCallback(() => {
    setIsPlaying(false);
    setActiveSource((prev) => {
      if (prev === 'mp4') return 'webm';
      return 'none';
    });
  }, []);

  const handleManualPlay = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    setIsEnded(false);
    setNeedsManualPlay(false);
    if (el.ended) {
      el.currentTime = 0;
    }
    el.muted = true;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          setIsPlaying(true);
        })
        .catch(() => {
          setIsPlaying(false);
          setNeedsManualPlay(true);
        });
    }
  }, []);

  const handlePrimaryAction = useCallback(() => {
    stopCurrentVideo();
    if (isLastStep) {
      onComplete();
    } else {
      setStepIndex((prev) => Math.min(prev + 1, totalSteps - 1));
    }
  }, [isLastStep, onComplete, stopCurrentVideo, totalSteps]);

  const handleSkipAction = useCallback(() => {
    stopCurrentVideo();
    onSkip();
  }, [onSkip, stopCurrentVideo]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isInteractiveElement =
        tag === 'input' || tag === 'textarea' || tag === 'select';

      if (event.key === 'Escape') {
        event.preventDefault();
        handleSkipAction();
        return;
      }

      if (isInteractiveElement) return;

      if (event.key === 'ArrowRight' && !isLastStep) {
        event.preventDefault();
        stopCurrentVideo();
        setStepIndex((prev) => Math.min(prev + 1, totalSteps - 1));
        return;
      }

      if (event.key === 'Enter' && tag !== 'button') {
        event.preventDefault();
        handlePrimaryAction();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isLastStep, totalSteps, handlePrimaryAction, handleSkipAction, stopCurrentVideo]);

  if (!open || !currentStep) {
    return null;
  }

  const videoSrc =
    activeSource === 'mp4'
      ? currentStep.media.mp4Src
      : activeSource === 'webm'
        ? currentStep.media.webmSrc
        : null;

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
        className="fixed inset-0 z-50 flex items-center justify-center bg-[#070A12]/80 p-3 sm:p-4 backdrop-blur-[2px]"
      >
        <motion.div
          key={`tutorial-card-${tutorial.modeId}`}
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 12 }}
          animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
          transition={
            prefersReducedMotion ? { duration: 0.05 } : { duration: 0.22, ease: ARCADE_EASE }
          }
          className="rpg-panel flex max-h-[92vh] w-full max-w-xl flex-col gap-3 overflow-y-auto p-4 sm:p-5 text-[#F2E8D5] shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[#3A4256] pb-2">
            <div className="min-w-0">
              <div className="font-pixel-title text-[10px] uppercase tracking-widest text-[#77D8D5]">
                Cómo jugar · {tutorial.title}
              </div>
              {tutorial.subtitle && (
                <div className="truncate font-pixel-body text-xs text-[#AEBAD0]">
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

          {/* Step video & explanation */}
          <AnimatePresence mode="wait">
            <motion.div
              key={`${tutorial.modeId}-${currentStep.id}`}
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 14 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -12 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.05 }
                  : { duration: 0.18, ease: ARCADE_EASE }
              }
              className="space-y-3"
            >
              {/* 16:9 Media stage */}
              <div className="rpg-inset relative aspect-video w-full overflow-hidden bg-[#0E1320]">
                {activeSource !== 'none' && videoSrc ? (
                  <video
                    key={`${currentStep.id}-${activeSource}`}
                    ref={videoRef}
                    data-testid="mode-tutorial-video"
                    aria-label={currentStep.media.alt}
                    autoPlay
                    muted
                    playsInline
                    preload="metadata"
                    poster={currentStep.media.posterSrc}
                    onCanPlay={(e) => {
                      if (!isEnded && !isPlaying) {
                        tryStartPlayback(e.currentTarget);
                      }
                    }}
                    onError={handleVideoError}
                    onPlay={() => {
                      setIsPlaying(true);
                      setIsEnded(false);
                      setNeedsManualPlay(false);
                    }}
                    onPause={() => setIsPlaying(false)}
                    onEnded={() => {
                      setIsPlaying(false);
                      setIsEnded(true);
                    }}
                    className="h-full w-full object-contain"
                  >
                    {activeSource === 'mp4' ? (
                      <>
                        <source src={currentStep.media.mp4Src} type="video/mp4" />
                        <source src={currentStep.media.webmSrc} type="video/webm" />
                      </>
                    ) : (
                      <source src={currentStep.media.webmSrc} type="video/webm" />
                    )}
                  </video>
                ) : !posterFailed ? (
                  <img
                    src={currentStep.media.posterSrc}
                    alt={currentStep.media.alt}
                    data-testid="mode-tutorial-poster-fallback"
                    onError={() => setPosterFailed(true)}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div
                    data-testid="mode-tutorial-media-fallback"
                    className="flex h-full w-full items-center justify-center p-4 text-center font-pixel-body text-xs text-[#AEBAD0]"
                  >
                    Vista previa no disponible
                  </div>
                )}

                {/* Manual play / reduced motion / replay overlay control */}
                {activeSource !== 'none' && (needsManualPlay || isEnded) && !isPlaying && (
                  <div className="absolute right-2.5 bottom-2.5 z-10">
                    <button
                      type="button"
                      data-testid="mode-tutorial-play-btn"
                      onClick={handleManualPlay}
                      className="rpg-btn rpg-btn-gold px-3 py-1.5 font-pixel-title text-[10px] uppercase shadow-lg"
                    >
                      {isEnded ? 'Repetir' : 'Reproducir'}
                    </button>
                  </div>
                )}
              </div>

              <div className="min-w-0 space-y-1.5 text-center sm:text-left">
                {currentStep.badge && (
                  <span
                    data-testid="mode-tutorial-badge"
                    className="inline-block rounded bg-[#26334D] px-2 py-0.5 font-pixel-title text-[9px] uppercase tracking-wider text-[#F4D06F]"
                  >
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
                  idx === clampedIndex ? 'w-5 bg-[#F4D06F]' : 'w-2 bg-[#3A4256]'
                }`}
              />
            ))}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              data-testid="mode-tutorial-skip-btn"
              onClick={handleSkipAction}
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
