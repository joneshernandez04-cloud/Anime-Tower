import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  DEFAULT_AVATAR_ID,
  getAvatarById,
  isChibiSpritesheetAvatar,
} from '../game/avatarCatalog';
import { soundEngine } from '../game/sound';
import {
  CINEMATIC_INTRO_TIMINGS,
} from '../game/towerSceneRegistry';
import type { TopicDefinition } from '../game/types';
import {
  isDocumentHidden,
  subscribePageVisibility,
} from '../hooks/pageVisibility';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { PixelSprite } from '../pixel/PixelSprite';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import { getFinialFrames, getTowerTheme } from '../pixel/towerThemes';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AvatarSprite } from './AvatarSprite';
import type { TowerSceneParticipant } from './tower/TowerScene';

export interface TopicIntroCoverProps {
  topic: TopicDefinition;
  /** Short mode label, e.g. "Torre Clásica", "Modo Infinito", "Duelo Versus", "Supervivencia · Ronda 2" */
  modeLabel: string;
  /** How the topic was chosen */
  source: 'manual' | 'roulette';
  /** Optional subtitle detail such as active starter name */
  starterNote?: string;
  /** Optional active player avatar ID (legacy solo prop) */
  activeAvatarId?: string;
  /** Optional 1..4 participants with their selected avatars (T2.4 unified cover) */
  participants?: readonly TowerSceneParticipant[];
  /** Local duration in milliseconds (default 3000ms). Ignored when endsAtMs is provided. */
  durationMs?: number;
  /** Server-synchronized deadline timestamp (ms) for online rooms */
  endsAtMs?: number | null;
  /** Estimated server-minus-client clock offset (ms) for online rooms */
  clockOffsetMs?: number;
  /** Elapsed ms already spent in cover (for mid-intro online sync) */
  initialElapsedMs?: number;
  /** When true, renders as two symmetrical center-split doors over TowerScene */
  embeddedOverlay?: boolean;
  /** Door state when embeddedOverlay is true */
  splitState?: 'closed' | 'opening';
  /** Duration of the center-split opening animation in ms */
  splitDurationMs?: number;
  /** Callback invoked once the standalone 3-second countdown completes */
  onComplete?: () => void;
}

interface CoverParticle {
  id: number;
  xPct: number;
  yPct: number;
  size: number;
  color: string;
  phase: number;
  driftX: number;
  driftY: number;
}

function buildThemeParticles(
  topicId: string,
  colors: readonly [string, string],
  weather: string
): CoverParticle[] {
  let seed = 1337;
  for (let i = 0; i < topicId.length; i += 1) {
    seed = (seed * 31 + topicId.charCodeAt(i)) % 99991;
  }

  const rising =
    weather === 'embers' ||
    weather === 'ki-sparks' ||
    weather === 'spirit-wisps' ||
    weather === 'arena-sparks' ||
    weather === 'gold-dust';

  return Array.from({ length: 18 }, (_, idx) => {
    const h = (seed + (idx + 1) * 7919) % 10000;
    const xPct = 4 + ((h * 13) % 92);
    const yPct = 8 + ((h * 29) % 84);
    const size = idx % 4 === 0 ? 6 : idx % 2 === 0 ? 4 : 3;
    const driftX = ((idx % 5) - 2) * 3;
    const driftY = rising ? -14 - (idx % 3) * 5 : 14 + (idx % 3) * 5;
    return {
      id: idx,
      xPct,
      yPct,
      size,
      color: idx % 2 === 0 ? colors[0] : colors[1],
      phase: idx % 6,
      driftX,
      driftY,
    };
  });
}

export const TopicIntroCover: React.FC<TopicIntroCoverProps> = ({
  topic,
  modeLabel,
  source,
  starterNote,
  activeAvatarId,
  participants,
  durationMs = 3000,
  endsAtMs,
  clockOffsetMs = 0,
  initialElapsedMs = 0,
  embeddedOverlay = false,
  splitState = 'closed',
  splitDurationMs = CINEMATIC_INTRO_TIMINGS.coverSplitOpenMs,
  onComplete,
}) => {
  const showLegacyChibiAvatar =
    !participants && isChibiSpritesheetAvatar(activeAvatarId);
  const legacyActiveAvatar = showLegacyChibiAvatar
    ? getAvatarById(activeAvatarId)
    : null;

  const theme = useMemo(() => getTowerTheme(topic.id), [topic.id]);
  const finialFrames = useMemo(
    () => getFinialFrames(theme.finial),
    [theme.finial]
  );
  const particles = useMemo(
    () => buildThemeParticles(topic.id, theme.weatherColors, theme.weather),
    [topic.id, theme.weatherColors, theme.weather]
  );

  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const totalMs = Math.max(1000, durationMs);
  const [remainingMs, setRemainingMs] = useState<number>(() => {
    if (typeof endsAtMs === 'number') {
      return Math.max(0, endsAtMs - (Date.now() + clockOffsetMs));
    }
    return Math.max(0, totalMs - initialElapsedMs);
  });
  const [pulseFrame, setPulseFrame] = useState(0);

  const completedRef = useRef(false);
  const lastSecondRef = useRef<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    completedRef.current = false;
    lastSecondRef.current = null;

    const targetEnd =
      typeof endsAtMs === 'number'
        ? endsAtMs
        : Date.now() + Math.max(0, totalMs - initialElapsedMs);

    const tick = () => {
      const nowServer =
        typeof endsAtMs === 'number' ? Date.now() + clockOffsetMs : Date.now();
      const left = Math.max(0, targetEnd - nowServer);
      setRemainingMs(left);

      if (left <= 0 && !completedRef.current) {
        completedRef.current = true;
        if (!embeddedOverlay) {
          try {
            soundEngine.play('levelUp');
          } catch {
            // safe in SSR/headless
          }
        }
        if (typeof endsAtMs !== 'number' && !embeddedOverlay) {
          onCompleteRef.current?.();
        }
      }
    };

    tick();
    const intervalId = window.setInterval(tick, 50);
    return () => window.clearInterval(intervalId);
  }, [topic.id, totalMs, endsAtMs, clockOffsetMs, initialElapsedMs, embeddedOverlay]);

  useEffect(() => {
    if (reducedMotion) return;

    let id: number | null = null;
    const start = () => {
      if (id !== null || isDocumentHidden()) return;
      id = window.setInterval(() => {
        setPulseFrame((prev) => (prev + 1) % 6);
      }, 360);
    };

    const stop = () => {
      if (id !== null) {
        window.clearInterval(id);
        id = null;
      }
    };

    start();
    const unsubscribe = subscribePageVisibility((hidden) => {
      if (hidden) stop();
      else start();
    });

    return () => {
      unsubscribe();
      stop();
    };
  }, [reducedMotion]);

  const displaySecond = Math.max(1, Math.min(3, Math.ceil(remainingMs / 1000)));
  const progressPct = Math.max(
    0,
    Math.min(100, ((totalMs - Math.min(totalMs, remainingMs)) / totalMs) * 100)
  );

  useEffect(() => {
    if (remainingMs <= 0 || splitState === 'opening') return;
    if (lastSecondRef.current !== displaySecond) {
      lastSecondRef.current = displaySecond;
      try {
        soundEngine.play('tick');
      } catch {
        // safe in SSR/headless
      }
    }
  }, [displaySecond, remainingMs, splitState]);

  const sourceLabel = source === 'roulette' ? 'Ruleta' : 'Tema elegido';
  const categoryKindLabel =
    topic.mode === 'franchise' ? 'Franquicia' : 'Categoría';

  const titleDelaySec = Math.max(
    0,
    (CINEMATIC_INTRO_TIMINGS.coverTitleDelayMs - initialElapsedMs) / 1000
  );
  const titleAlreadyVisible =
    initialElapsedMs >=
    CINEMATIC_INTRO_TIMINGS.coverTitleDelayMs +
      CINEMATIC_INTRO_TIMINGS.titleFadeInMs;

  const renderCoverSurface = (interactiveA11y: boolean) => (
    <div
      className="app-screen-shell safe-top-bar safe-bottom-bar landscape-compact-intro relative h-full w-full overflow-x-clip overflow-y-auto flex items-center justify-center px-4 py-4 sm:py-6"
      style={{
        background: `radial-gradient(circle at 50% 24%, ${theme.palette.roofMain}55 0%, ${theme.palette.chamberCompletedBg}F0 52%, #0B0E1A 100%)`,
      }}
    >
      {interactiveA11y && (
        <p role="status" aria-live="polite" className="sr-only">
          Preparando {modeLabel}: {topic.name}. La partida comienza en 3 segundos.
        </p>
      )}
      <PixelSceneBackdrop variant="arena" dimLevel="deep" />

      {/* Topic-colored atmospheric scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background: `linear-gradient(180deg, ${theme.palette.roofShadow}B8 0%, #0C1020CC 48%, ${theme.palette.chamberCompletedBg}E6 100%)`,
        }}
      />

      {/* Pixel weather field */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[2] overflow-hidden"
      >
        {particles.map((p) => {
          const step = (pulseFrame + p.phase) % 6;
          const offsetX = Math.round((p.driftX * step) / 5);
          const offsetY = Math.round((p.driftY * step) / 5);
          const opacity = step === 0 || step === 5 ? 0.35 : 0.85;
          return (
            <span
              key={p.id}
              className="absolute block transition-transform duration-300"
              style={{
                left: `${p.xPct}%`,
                top: `${p.yPct}%`,
                width: `${p.size}px`,
                height: `${p.size}px`,
                backgroundColor: p.color,
                opacity,
                transform: `translate3d(${offsetX}px, ${offsetY}px, 0)`,
              }}
            />
          );
        })}
      </div>

      {/* Centered Thematic Cover Card */}
      <div className="relative z-10 w-full max-w-2xl">
        {/* ANIME TOWER Emblem + Bespoke Animated Pixel Finial */}
        <div className="landscape-compact-intro-finial mb-2.5 flex items-center justify-center gap-3">
          <AnimeTowerEmblem compact />
          <div
            className="px-3 py-1"
            style={{
              backgroundColor: `${theme.palette.roofShadow}DD`,
              border: `3px solid ${theme.palette.borderActive}`,
              boxShadow: `0 5px 0 #0A0D18`,
            }}
          >
            <PixelSprite
              frames={finialFrames}
              size={48}
              fps={3}
              title={theme.towerTitle}
            />
          </div>
        </div>

        {/* Main Pixel-RPG Framed Cover Panel */}
        <section
          className="landscape-compact-intro-card relative overflow-hidden px-5 py-5 sm:px-9 sm:py-7 text-center"
          style={{
            backgroundColor: '#12182AF2',
            border: `4px solid ${theme.palette.borderActive}`,
            boxShadow: `0 0 0 3px #0A0D18, 0 12px 0 #0A0D18`,
          }}
        >
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-2.5"
            style={{
              background: `linear-gradient(90deg, ${theme.palette.roofShadow}, ${theme.palette.roofHi}, ${theme.palette.roofMain}, ${theme.palette.roofHi}, ${theme.palette.roofShadow})`,
            }}
          />

          <div className="landscape-compact-intro-grid">
            <div>
              {/* Quiet unboxed metadata line */}
              <div className="landscape-compact-intro-meta mt-0.5 flex flex-wrap items-center justify-center gap-2 font-pixel-body text-xs sm:text-sm font-bold text-[#C4D0E5]">
                <span>{modeLabel}</span>
                <span aria-hidden="true">·</span>
                <span style={{ color: theme.palette.accentHighlight }}>
                  {sourceLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{categoryKindLabel}</span>
              </div>

              {/* Medallion + Selected Participant Avatars (1 to 4 players) */}
              <div className="landscape-compact-intro-medallion mt-4 flex flex-wrap items-center justify-center gap-3">
                <div
                  className="landscape-compact-intro-medallion-box flex h-20 w-20 sm:h-24 sm:w-24 shrink-0 items-center justify-center"
                  style={{
                    background: `radial-gradient(circle at 50% 35%, ${theme.palette.roofMain}99 0%, ${theme.palette.chamberActiveBg} 74%)`,
                    border: `4px solid ${theme.palette.borderCompleted}`,
                    boxShadow: `inset 0 0 0 3px ${theme.palette.roofShadow}, 0 5px 0 #0A0D18`,
                  }}
                >
                  <TopicPixelIcon topicId={topic.id} size={48} />
                </div>

                {participants && participants.length > 0 ? (
                  <div
                    data-testid="intro-cover-participants"
                    className="flex flex-wrap items-center justify-center gap-2.5"
                  >
                    {participants.slice(0, 4).map((participant) => {
                      const resolvedId =
                        participant.avatarId || DEFAULT_AVATAR_ID;
                      const avatarDef = getAvatarById(resolvedId);
                      const isSingleChibi =
                        participants.length === 1 &&
                        isChibiSpritesheetAvatar(resolvedId);
                      const boxSizeClass =
                        participants.length >= 3
                          ? 'h-20 w-[74px] sm:h-24 sm:w-[86px]'
                          : 'h-20 w-20 sm:h-24 sm:w-24';
                      const spriteSize = participants.length >= 3 ? 52 : 62;
                      return (
                        <div
                          key={participant.id}
                          data-testid={
                            isSingleChibi
                              ? 'intro-cover-avatar'
                              : `intro-cover-participant-${participant.id}`
                          }
                          data-participant-id={participant.id}
                          data-participant-avatar={avatarDef.id}
                          className={`landscape-compact-intro-avatar-box relative flex ${boxSizeClass} flex-col items-center justify-end overflow-hidden pb-1`}
                          style={{
                            background: `radial-gradient(circle at 50% 65%, ${theme.palette.roofMain}66 0%, #0D1428 76%)`,
                            border: `3px solid ${participant.accentHex ?? theme.palette.accentHighlight}`,
                            boxShadow: `inset 0 0 0 2px #0A0D18, 0 5px 0 #0A0D18`,
                          }}
                        >
                          <AvatarSprite
                            avatarId={avatarDef.id}
                            animation="idle"
                            size={spriteSize}
                            trimHeadroom
                            title={`${participant.name} (${avatarDef.name})`}
                          />
                          <span className="mt-0.5 max-w-[92%] truncate border border-[#080B16] bg-[#101426]/90 px-1 font-pixel-hud text-[10px] leading-tight text-[#FFFDF7]">
                            {participant.name}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  showLegacyChibiAvatar &&
                  legacyActiveAvatar && (
                    <div
                      data-testid="intro-cover-avatar"
                      className="landscape-compact-intro-avatar-box flex h-20 w-20 sm:h-24 sm:w-24 items-center justify-center overflow-hidden"
                      style={{
                        background: `radial-gradient(circle at 50% 65%, ${theme.palette.roofMain}66 0%, #0D1428 76%)`,
                        border: `4px solid ${theme.palette.accentHighlight}`,
                        boxShadow: `inset 0 0 0 3px #0A0D18, 0 5px 0 #0A0D18`,
                      }}
                    >
                      <AvatarSprite
                        avatarId={legacyActiveAvatar.id}
                        animation="idle"
                        size={68}
                        trimHeadroom
                        title={legacyActiveAvatar.name}
                      />
                    </div>
                  )
                )}
              </div>

              {/* Immediate Topic Title Block (NO entry animation, NEVER shows tower name) */}
              <div data-testid="intro-cover-title-block">
                <p
                  data-testid="intro-cover-location"
                  className="landscape-compact-intro-kicker mt-4 font-pixel-body text-xs sm:text-sm font-bold tracking-[0.18em] uppercase"
                  style={{ color: theme.palette.accentText }}
                >
                  {topic.jpKicker}
                </p>

                <h1
                  data-testid="intro-cover-topic-name"
                  className="landscape-compact-intro-title mt-1.5 font-pixel-title text-xl sm:text-3xl leading-tight text-[#FFFDF7]"
                  style={{
                    textWrap: 'balance',
                    textShadow: `0 4px 0 ${theme.palette.roofShadow}`,
                  }}
                >
                  {topic.name}
                </h1>
              </div>

              <p className="landscape-compact-intro-subtitle mx-auto mt-2 max-w-lg font-pixel-body text-xs sm:text-sm leading-relaxed text-[#D8CCB6]">
                {topic.subtitle}
              </p>

              {starterNote && (
                <p className="mt-1.5 font-pixel-body text-xs sm:text-sm font-bold text-[#F0C66A]">
                  {starterNote}
                </p>
              )}
            </div>

            {/* Focal 3-2-1 Countdown Stage */}
            <div
              aria-hidden="true"
              className="landscape-compact-intro-countdown mt-5 flex flex-col items-center"
            >
              <span className="font-pixel-body text-xs font-bold text-[#C4D0E5]">
                La partida comienza en
              </span>

              <div
                key={displaySecond}
                className="landscape-compact-intro-clock mt-1.5 flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center transition-transform duration-150 motion-reduce:transition-none"
                style={{
                  backgroundColor: theme.palette.chamberCompletedBg,
                  border: `4px solid ${theme.palette.accentHighlight}`,
                  boxShadow: `0 5px 0 #0A0D18`,
                }}
              >
                <span
                  className="landscape-compact-intro-digit font-pixel-hud text-5xl sm:text-6xl leading-none tabular-nums"
                  style={{
                    color: theme.palette.accentHighlight,
                    textShadow: `0 3px 0 #0A0D18`,
                  }}
                >
                  {displaySecond}
                </span>
              </div>

              {/* 3-Second Segmented Pixel Progress Bar */}
              <div className="landscape-compact-intro-bar mt-3.5 w-full max-w-sm">
                <div
                  className="h-2.5 w-full overflow-hidden"
                  style={{
                    backgroundColor: '#0A0D18',
                    border: `2px solid ${theme.palette.borderCompleted}`,
                  }}
                >
                  <div
                    className="h-full origin-left transition-transform duration-75 motion-reduce:transition-none"
                    style={{
                      transform: `scaleX(${Math.max(0.02, progressPct / 100)})`,
                      backgroundColor: theme.palette.accentHighlight,
                    }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between font-pixel-body text-xs text-[#AEBAD0] tabular-nums">
                  <span>Piso 1 · 30s por pregunta</span>
                  <span>{Math.max(0, Math.ceil(remainingMs / 1000))}s</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );

  if (!embeddedOverlay) {
    return (
      <div data-testid="topic-intro-cover" className="w-full">
        {renderCoverSurface(true)}
      </div>
    );
  }

  const isOpening = splitState === 'opening';
  const doorTransition = `transform ${splitDurationMs}ms cubic-bezier(0.65, 0, 0.35, 1)`;

  return (
    <div
      data-testid="topic-intro-cover"
      data-split-state={splitState}
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden"
    >
      {/* Left Door Panel (0% -> 50% width, slides left -102% when opening) */}
      <div
        data-testid="intro-cover-door-left"
        className="absolute inset-0 will-change-transform"
        style={{
          clipPath: 'inset(0 50% 0 0)',
          transform: isOpening ? 'translate3d(-52%, 0, 0)' : 'translate3d(0%, 0, 0)',
          transition: doorTransition,
        }}
      >
        {renderCoverSurface(true)}
        {/* Vertical center door bevel */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 top-0 w-[3px]"
          style={{
            left: 'calc(50% - 3px)',
            backgroundColor: theme.palette.borderActive,
            boxShadow: '-2px 0 8px rgba(8,11,22,0.85)',
            opacity: isOpening ? 1 : 0,
          }}
        />
      </div>

      {/* Right Door Panel (50% -> 100% width, slides right +102% when opening) */}
      <div
        aria-hidden="true"
        data-testid="intro-cover-door-right"
        className="absolute inset-0 will-change-transform"
        style={{
          clipPath: 'inset(0 0 0 50%)',
          transform: isOpening ? 'translate3d(52%, 0, 0)' : 'translate3d(0%, 0, 0)',
          transition: doorTransition,
        }}
      >
        {renderCoverSurface(false)}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 top-0 w-[3px]"
          style={{
            left: '50%',
            backgroundColor: theme.palette.borderActive,
            boxShadow: '2px 0 8px rgba(8,11,22,0.85)',
            opacity: isOpening ? 1 : 0,
          }}
        />
      </div>
    </div>
  );
};
