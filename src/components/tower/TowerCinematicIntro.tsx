import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ALL_TOPICS, getTopicById } from '../../game/catalog';
import { soundEngine } from '../../game/sound';
import {
  CINEMATIC_INTRO_TIMINGS,
  getTowerSceneConfig,
  type TowerId,
} from '../../game/towerSceneRegistry';
import type { TopicDefinition } from '../../game/types';
import {
  TopicIntroCover,
  type TopicIntroCustomIdentity,
} from '../TopicIntroCover';
import { TowerScene, type TowerSceneParticipant } from './TowerScene';

export type IntroPhase = 'cover' | 'opening' | 'full' | 'zoom' | 'start';

export interface TowerCinematicIntroProps {
  topicId: string;
  /** Optional explicit complete tower override (e.g. shared tower selected in Versus Online lobby) */
  towerId?: TowerId | null;
  topic?: TopicDefinition;
  mode: 'classic' | 'infinite';
  modeLabel: string;
  source?: 'manual' | 'roulette';
  participants: readonly TowerSceneParticipant[];
  /** Optional subtitle notice (e.g. starter team in Versus Local) */
  starterNote?: string;
  /** Optional override for timings in tests */
  timingsOverride?: Partial<typeof CINEMATIC_INTRO_TIMINGS>;
  /** Optional server-authoritative end timestamp (ms) for multiplayer sync */
  syncEndsAtMs?: number | null;
  /** Clock offset relative to server (ms) when syncEndsAtMs is used */
  clockOffsetMs?: number;
  /** DEV-only: experimental classic tower PNG URL override */
  classicTowerUrlOverride?: string | null;
  /** DEV-only: lock backdrop + tower into a single shared 2D world camera rig */
  unifiedWorldCamera?: boolean;
  /** Optional mode-owned visual identity forwarded to TopicIntroCover (replaces franchise labels/theme) */
  customIdentity?: TopicIntroCustomIdentity;
  /** Optional custom floating title replacing presentation.locationTitle (e.g. "CAPITÁN OTAKU") */
  customDisplayTitle?: string;
  /** Optional custom footer label forwarded to TopicIntroCover */
  customFooterLabel?: string;
  /** Optional exit animation variant for custom display title */
  customExitVariant?: 'sea-breeze' | 'wind-mist';
  /** Optional diamond ornament accent hex for custom display title */
  customAccentHex?: string;
  /** Optional custom stage element unveiled behind split doors instead of TowerScene */
  customStage?: React.ReactNode;
  onComplete: () => void;
}

/**
 * Unified Lote T2.4 cinematic presentation sequence for all ANIME TOWER modes:
 * 1. `cover`   (0.00–3.00s): Restored 3-second thematic `TopicIntroCover` (0.5s delay + 1.0s fade-in + 1–4 selected avatars)
 * 2. `opening` (3.00–3.75s): Center-split doors slide left & right, directly unveiling the full `TowerScene` underneath (zero black screen, zero duplicate title!)
 * 3. `full`    (3.75–4.25s): Full centered tower cleanly visible on stage
 * 4. `zoom`    (4.25–5.17s): Smooth zoom toward Floor 1 starting point
 * 5. `start`   (5.17–6.22s): "¡COMIENCEN!" centered on screen -> Question 1
 */
export const TowerCinematicIntro: React.FC<TowerCinematicIntroProps> = ({
  topicId,
  towerId = null,
  topic,
  mode,
  modeLabel,
  source = 'manual',
  participants,
  starterNote,
  timingsOverride,
  syncEndsAtMs,
  clockOffsetMs = 0,
  classicTowerUrlOverride = null,
  unifiedWorldCamera = false,
  customIdentity,
  customDisplayTitle,
  customFooterLabel,
  customExitVariant,
  customAccentHex,
  customStage,
  onComplete,
}) => {
  const config = useMemo(
    () => getTowerSceneConfig(topicId, towerId),
    [topicId, towerId]
  );
  const resolvedTopic = useMemo(
    () => topic ?? getTopicById(topicId) ?? ALL_TOPICS[0],
    [topic, topicId]
  );
  const timings = useMemo(
    () => ({ ...CINEMATIC_INTRO_TIMINGS, ...timingsOverride }),
    [timingsOverride]
  );

  const totalSequenceMs =
    timings.coverMs +
    timings.coverSplitOpenMs +
    timings.fullTowerMs +
    timings.zoomMs +
    timings.startBannerMs;

  const computeElapsedMs = () => {
    if (!syncEndsAtMs) return 0;
    const remainingMs = Math.max(0, syncEndsAtMs - (Date.now() + clockOffsetMs));
    return Math.max(0, totalSequenceMs - remainingMs);
  };

  const computePhaseForElapsed = (elapsedMs: number): IntroPhase => {
    const tOpen = timings.coverMs;
    const tFull = tOpen + timings.coverSplitOpenMs;
    const tZoom = tFull + timings.fullTowerMs;
    const tStart = tZoom + timings.zoomMs;

    if (elapsedMs < tOpen) return 'cover';
    if (elapsedMs < tFull) return 'opening';
    if (elapsedMs < tZoom) return 'full';
    if (elapsedMs < tStart) return 'zoom';
    return 'start';
  };

  const [initialElapsedMs] = useState<number>(() => computeElapsedMs());
  const [phase, setPhase] = useState<IntroPhase>(() =>
    computePhaseForElapsed(initialElapsedMs)
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const elapsedMs = computeElapsedMs();
    const initialPhase = computePhaseForElapsed(elapsedMs);
    setPhase(initialPhase);

    const tOpenAt = timings.coverMs - elapsedMs;
    const tFullAt = timings.coverMs + timings.coverSplitOpenMs - elapsedMs;
    const tZoomAt =
      timings.coverMs +
      timings.coverSplitOpenMs +
      timings.fullTowerMs -
      elapsedMs;
    const tStartAt =
      timings.coverMs +
      timings.coverSplitOpenMs +
      timings.fullTowerMs +
      timings.zoomMs -
      elapsedMs;
    const tDoneAt = totalSequenceMs - elapsedMs;

    const timers: number[] = [];

    if (tOpenAt > 0) {
      timers.push(
        window.setTimeout(() => {
          setPhase('opening');
        }, tOpenAt)
      );
    }

    if (tFullAt > 0) {
      timers.push(
        window.setTimeout(() => {
          setPhase('full');
        }, tFullAt)
      );
    }

    if (tZoomAt > 0) {
      timers.push(
        window.setTimeout(() => {
          setPhase('zoom');
        }, tZoomAt)
      );
    }

    if (tStartAt > 0) {
      timers.push(
        window.setTimeout(() => {
          setPhase('start');
          try {
            soundEngine.play('levelUp');
          } catch {
            // safe in headless/SSR
          }
        }, tStartAt)
      );
    } else if (initialPhase === 'start') {
      try {
        soundEngine.play('levelUp');
      } catch {
        // safe in headless/SSR
      }
    }

    if (!syncEndsAtMs) {
      timers.push(
        window.setTimeout(() => {
          onCompleteRef.current();
        }, Math.max(0, tDoneAt))
      );
    }

    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
    };
  }, [topicId, timings, totalSequenceMs, syncEndsAtMs, clockOffsetMs]);

  const isZoomed = phase === 'zoom' || phase === 'start';
  const showCoverDoors = phase === 'cover' || phase === 'opening';
  const presentation = config.presentation;
  const displayTitle = customDisplayTitle ?? presentation.locationTitle;
  const exitVariant = customExitVariant ?? presentation.exitVariant;
  const ornamentAccentHex = customAccentHex ?? presentation.ornamentAccentHex;
  const titleKey = customDisplayTitle ? `custom-${customDisplayTitle}` : config.towerId;

  // Server-synced cover deadline when in online multiplayer
  const coverEndsAtMs = useMemo(() => {
    if (!syncEndsAtMs) return undefined;
    const afterCoverMs =
      timings.coverSplitOpenMs +
      timings.fullTowerMs +
      timings.zoomMs +
      timings.startBannerMs;
    return syncEndsAtMs - afterCoverMs;
  }, [syncEndsAtMs, timings]);

  return (
    <div
      data-testid="tower-cinematic-intro"
      data-intro-phase={phase}
      data-topic-id={topicId}
      data-tower-id={config.towerId}
      className="app-screen-shell relative h-[100dvh] w-full overflow-hidden bg-[#101426] text-[#F2E8D5] select-none"
    >
      <p role="status" aria-live="polite" className="sr-only">
        {modeLabel}: {displayTitle}.{' '}
        {phase === 'start' ? '¡Comiencen!' : 'Preparando la partida...'}
      </p>

      {/* LAYER 0: Shared TowerScene (or custom mode stage) ALWAYS mounted underneath so center-split doors reveal it with ZERO black frame */}
      {customStage ? (
        <div
          data-testid="tower-intro-scene"
          className={`absolute inset-0 transition-opacity duration-300 ${
            phase === 'start' ? 'opacity-60' : 'opacity-100'
          }`}
        >
          {customStage}
        </div>
      ) : (
        <TowerScene
          topicId={topicId}
          towerId={towerId}
          mode={mode}
          participants={participants}
          focusFloor={1}
          cameraMode={isZoomed ? 'zoom' : 'full'}
          layout="stage"
          showBackdrop
          dimmed={phase === 'start'}
          reducedMotion={reducedMotion}
          classicTowerUrlOverride={classicTowerUrlOverride}
          unifiedWorldCamera={unifiedWorldCamera}
          testId="tower-intro-scene"
        />
      )}

      {/* LAYER 1: Restored 3-Second Thematic Cover with Center-Split Doors */}
      {showCoverDoors && (
        <TopicIntroCover
          topic={customIdentity ? undefined : resolvedTopic}
          customIdentity={customIdentity}
          footerLabel={customFooterLabel}
          modeLabel={modeLabel}
          source={source}
          starterNote={starterNote}
          participants={participants}
          durationMs={timings.coverMs}
          endsAtMs={coverEndsAtMs}
          clockOffsetMs={clockOffsetMs}
          initialElapsedMs={initialElapsedMs}
          embeddedOverlay
          splitState={phase === 'opening' ? 'opening' : 'closed'}
          splitDurationMs={timings.coverSplitOpenMs}
        />
      )}

      {/* LAYER 1.5: Approved T1.3/T2 Title Floating Above Stage After Cover Panels Open */}
      <AnimatePresence>
        {(phase === 'opening' || phase === 'full') && (
          <motion.div
            key={`tower-summit-title-${titleKey}`}
            data-testid="tower-intro-tower-title"
            data-tower-id={config.towerId}
            data-tower-title={displayTitle}
            initial={{
              opacity: 0,
              filter: reducedMotion ? 'blur(0px)' : 'blur(10px)',
              y: reducedMotion ? 0 : 8,
              scale: reducedMotion ? 1 : 0.97,
            }}
            animate={{
              opacity: 1,
              filter: 'blur(0px)',
              y: 0,
              scale: 1,
              transition: {
                duration: 1,
                ease: [...CINEMATIC_INTRO_TIMINGS.titleFadeEasing],
              },
            }}
            exit={{
              opacity: 0,
              filter: reducedMotion ? 'blur(0px)' : 'blur(8px)',
              y: reducedMotion
                ? 0
                : exitVariant === 'wind-mist'
                  ? -14
                  : -10,
              x: reducedMotion
                ? 0
                : exitVariant === 'wind-mist'
                  ? 18
                  : -16,
              letterSpacing: reducedMotion ? undefined : '0.28em',
              transition: {
                duration: reducedMotion ? 0.35 : 0.65,
                ease: [0.4, 0, 0.2, 1],
              },
            }}
            className="pointer-events-none absolute inset-x-0 z-20 flex flex-col items-center justify-center px-4 text-center"
            style={{ top: '6.8%' }}
          >
            <div className="flex items-center gap-3 sm:gap-4">
              {/* Discrete 16-bit pixel diamond accent (no box/card!) */}
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 rotate-45 border border-[#080B16]"
                style={{
                  backgroundColor: ornamentAccentHex,
                  boxShadow: '0 2px 0 rgba(8,11,22,0.85)',
                }}
              />
              <h2
                className="font-pixel-title uppercase tracking-[0.16em] text-[#FFF7DF]"
                style={{
                  fontSize: 'clamp(24px, 3.6vw, 44px)',
                  lineHeight: 1.15,
                  textShadow:
                    '-3px 0 0 #080B16, 3px 0 0 #080B16, 0 -3px 0 #080B16, 0 3px 0 #080B16, -2px -2px 0 #080B16, 2px -2px 0 #080B16, -2px 2px 0 #080B16, 2px 2px 0 #080B16, 0 6px 0 rgba(8,11,22,0.92), 0 10px 22px rgba(8,11,22,0.65)',
                }}
              >
                {displayTitle}
              </h2>
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 rotate-45 border border-[#080B16]"
                style={{
                  backgroundColor: ornamentAccentHex,
                  boxShadow: '0 2px 0 rgba(8,11,22,0.85)',
                }}
              />
            </div>
            {/* Tapered ornamental hairline rule (pure flourish, zero panel/rectangle) */}
            <div
              aria-hidden="true"
              className="mt-2 h-[2px] w-36 sm:w-52"
              style={{
                background:
                  exitVariant === 'sea-breeze'
                    ? 'linear-gradient(90deg, transparent 0%, #77D8D5 30%, #FCE6A6 50%, #77D8D5 70%, transparent 100%)'
                    : 'linear-gradient(90deg, transparent 0%, #F0C66A 28%, #FFF7DF 50%, #F0C66A 72%, transparent 100%)',
                boxShadow: '0 2px 0 rgba(8,11,22,0.85)',
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* LAYER 2: ¡COMIENCEN! (replaces "RONDA 1" strictly on initial start) */}
      <AnimatePresence>
        {phase === 'start' && (
          <motion.div
            key="intro-start-banner"
            data-testid="tower-intro-start-banner"
            initial={{ opacity: 0, scale: reducedMotion ? 1 : 0.86 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: reducedMotion ? 1 : 1.08 }}
            transition={{
              duration: reducedMotion ? 0.16 : 0.34,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center px-4"
            style={{ paddingTop: '6vh' }}
          >
            <p
              className="font-pixel-title tracking-[0.12em] text-[#FCE6A6] text-center"
              style={{
                fontSize: 'clamp(28px, 4.5vw, 54px)',
                lineHeight: 1.1,
                textShadow:
                  '-3px 0 0 #080B16, 3px 0 0 #080B16, 0 -3px 0 #080B16, 0 3px 0 #080B16, -2px -2px 0 #080B16, 2px -2px 0 #080B16, -2px 2px 0 #080B16, 2px 2px 0 #080B16, 0 7px 0 #8E5219, 0 12px 26px rgba(8,11,22,0.82)',
              }}
            >
              ¡COMIENCEN!
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
