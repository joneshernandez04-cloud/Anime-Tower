import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getAvatarById,
  isChibiSpritesheetAvatar,
} from '../game/avatarCatalog';
import { soundEngine } from '../game/sound';
import type { TopicDefinition } from '../game/types';
import {
  isDocumentHidden,
  subscribePageVisibility,
} from '../hooks/pageVisibility';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { PixelSprite } from '../pixel/PixelSprite';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import { getFinialFrames, getTowerTheme } from '../pixel/towerThemes';
import { AvatarSprite } from './AvatarSprite';

export interface TopicIntroCoverProps {
  topic: TopicDefinition;
  /** Short mode label, e.g. "Torre Clásica", "Modo Infinito", "Duelo Versus", "Supervivencia · Ronda 2" */
  modeLabel: string;
  /** How the topic was chosen */
  source: 'manual' | 'roulette';
  /** Optional subtitle detail such as active starter name */
  starterNote?: string;
  /** Optional active player avatar ID (used in Solo Classic & Infinite) */
  activeAvatarId?: string;
  /** Local duration in milliseconds (default 3000ms). Ignored when endsAtMs is provided. */
  durationMs?: number;
  /** Server-synchronized deadline timestamp (ms) for online rooms */
  endsAtMs?: number | null;
  /** Estimated server-minus-client clock offset (ms) for online rooms */
  clockOffsetMs?: number;
  /** Callback invoked once the local 3-second countdown completes */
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
  durationMs = 3000,
  endsAtMs,
  clockOffsetMs = 0,
  onComplete,
}) => {
  const showChibiAvatar = isChibiSpritesheetAvatar(activeAvatarId);
  const activeAvatar = showChibiAvatar ? getAvatarById(activeAvatarId) : null;
  const theme = useMemo(() => getTowerTheme(topic.id), [topic.id]);
  const finialFrames = useMemo(
    () => getFinialFrames(theme.finial),
    [theme.finial]
  );
  const particles = useMemo(
    () => buildThemeParticles(topic.id, theme.weatherColors, theme.weather),
    [topic.id, theme.weatherColors, theme.weather]
  );

  const totalMs = Math.max(1000, durationMs);
  const [remainingMs, setRemainingMs] = useState<number>(() => {
    if (typeof endsAtMs === 'number') {
      return Math.max(0, endsAtMs - (Date.now() + clockOffsetMs));
    }
    return totalMs;
  });
  const [pulseFrame, setPulseFrame] = useState(0);

  const completedRef = useRef(false);
  const lastSecondRef = useRef<number | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  // Drive smooth countdown either from server deadline (online) or local monotonic start
  useEffect(() => {
    completedRef.current = false;
    lastSecondRef.current = null;

    const targetEnd =
      typeof endsAtMs === 'number' ? endsAtMs : Date.now() + totalMs;

    const tick = () => {
      const nowServer =
        typeof endsAtMs === 'number' ? Date.now() + clockOffsetMs : Date.now();
      const left = Math.max(0, targetEnd - nowServer);
      setRemainingMs(left);

      if (left <= 0 && !completedRef.current) {
        completedRef.current = true;
        soundEngine.play('levelUp');
        if (typeof endsAtMs !== 'number') {
          onCompleteRef.current?.();
        }
      }
    };

    tick();
    const intervalId = window.setInterval(tick, 50);
    return () => window.clearInterval(intervalId);
  }, [topic.id, totalMs, endsAtMs, clockOffsetMs]);

  // Subtle discrete particle step animation (respects prefers-reduced-motion & pauses when tab is hidden)
  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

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
  }, []);

  const displaySecond = Math.max(1, Math.min(3, Math.ceil(remainingMs / 1000)));
  const progressPct = Math.max(
    0,
    Math.min(100, ((totalMs - Math.min(totalMs, remainingMs)) / totalMs) * 100)
  );

  // Play crisp 8-bit countdown tick on each visible second transition (3 -> 2 -> 1)
  useEffect(() => {
    if (remainingMs <= 0) return;
    if (lastSecondRef.current !== displaySecond) {
      lastSecondRef.current = displaySecond;
      soundEngine.play('tick');
    }
  }, [displaySecond, remainingMs]);

  const sourceLabel = source === 'roulette' ? 'Ruleta' : 'Tema elegido';
  const categoryKindLabel =
    topic.mode === 'franchise' ? 'Franquicia' : 'Categoría';

  return (
    <div
      className="app-screen-shell safe-top-bar safe-bottom-bar landscape-compact-intro relative w-full overflow-x-clip overflow-y-auto flex items-center justify-center px-4 py-6 sm:py-8"
      style={{
        background: `radial-gradient(circle at 50% 24%, ${theme.palette.roofMain}55 0%, ${theme.palette.chamberCompletedBg}E8 52%, #0B0E1A 100%)`,
      }}
    >
      <p role="status" aria-live="polite" className="sr-only">
        Preparando {modeLabel}: {topic.name}. La partida comienza en 3 segundos.
      </p>
      <PixelSceneBackdrop variant="arena" dimLevel="deep" />

      {/* Topic-colored atmospheric scrim & pixel weather field */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[1]"
        style={{
          background: `linear-gradient(180deg, ${theme.palette.roofShadow}B8 0%, #0C1020CC 48%, ${theme.palette.chamberCompletedBg}E6 100%)`,
        }}
      />

      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[2] overflow-hidden"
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
        {/* Bespoke Animated Pixel Finial crowning the topic cover */}
        <div className="landscape-compact-intro-finial mb-3 flex justify-center">
          <div
            className="px-4 py-1.5"
            style={{
              backgroundColor: `${theme.palette.roofShadow}DD`,
              border: `3px solid ${theme.palette.borderActive}`,
              boxShadow: `0 6px 0 #0A0D18`,
            }}
          >
            <PixelSprite
              frames={finialFrames}
              size={64}
              fps={3}
              title={theme.towerTitle}
            />
          </div>
        </div>

        {/* Main Pixel-RPG Framed Cover Panel */}
        <section
          className="landscape-compact-intro-card relative overflow-hidden px-6 py-7 sm:px-10 sm:py-9 text-center"
          style={{
            backgroundColor: '#12182AF0',
            border: `4px solid ${theme.palette.borderActive}`,
            boxShadow: `0 0 0 3px #0A0D18, 0 14px 0 #0A0D18`,
          }}
        >
          {/* Top roof eaves accent bar in the topic's signature color */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-2.5"
            style={{
              background: `linear-gradient(90deg, ${theme.palette.roofShadow}, ${theme.palette.roofHi}, ${theme.palette.roofMain}, ${theme.palette.roofHi}, ${theme.palette.roofShadow})`,
            }}
          />

          <div className="landscape-compact-intro-grid">
            <div>
              {/* Quiet unboxed metadata line (Zero-Pill Discipline) */}
              <div className="landscape-compact-intro-meta mt-1 flex flex-wrap items-center justify-center gap-2 font-pixel-body text-xs sm:text-sm font-bold text-[#C4D0E5]">
                <span>{modeLabel}</span>
                <span aria-hidden="true">·</span>
                <span style={{ color: theme.palette.accentHighlight }}>
                  {sourceLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{categoryKindLabel}</span>
              </div>

              {/* Enlarged Bespoke Topic Pixel Medallion (+ Active Chibi Avatar in Solo) */}
              <div className="landscape-compact-intro-medallion mt-5 flex items-center justify-center gap-4">
                <div
                  className="landscape-compact-intro-medallion-box flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center"
                  style={{
                    background: `radial-gradient(circle at 50% 35%, ${theme.palette.roofMain}99 0%, ${theme.palette.chamberActiveBg} 74%)`,
                    border: `4px solid ${theme.palette.borderCompleted}`,
                    boxShadow: `inset 0 0 0 3px ${theme.palette.roofShadow}, 0 6px 0 #0A0D18`,
                  }}
                >
                  <TopicPixelIcon topicId={topic.id} size={56} />
                </div>

                {showChibiAvatar && activeAvatar && (
                  <div
                    data-testid="intro-cover-avatar"
                    className="landscape-compact-intro-avatar-box flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center overflow-hidden"
                    style={{
                      background: `radial-gradient(circle at 50% 65%, ${theme.palette.roofMain}66 0%, #0D1428 76%)`,
                      border: `4px solid ${theme.palette.accentHighlight}`,
                      boxShadow: `inset 0 0 0 3px #0A0D18, 0 6px 0 #0A0D18`,
                    }}
                  >
                    <AvatarSprite
                      avatarId={activeAvatar.id}
                      animation="idle"
                      size={76}
                      trimHeadroom
                      title={activeAvatar.name}
                    />
                  </div>
                )}
              </div>

              {/* Japanese Kicker + Tower Name */}
              <p
                className="landscape-compact-intro-kicker mt-5 font-pixel-body text-xs sm:text-sm font-bold tracking-[0.18em]"
                style={{ color: theme.palette.accentText }}
              >
                {topic.jpKicker} · {theme.towerTitle}
              </p>

              {/* Primary Topic Headline */}
              <h1
                className="landscape-compact-intro-title mt-2 font-pixel-title text-2xl sm:text-3xl leading-tight text-[#FFFDF7]"
                style={{
                  textWrap: 'balance',
                  textShadow: `0 4px 0 ${theme.palette.roofShadow}`,
                }}
              >
                {topic.name}
              </h1>

              {/* Subtitle */}
              <p className="landscape-compact-intro-subtitle mx-auto mt-2.5 max-w-lg font-pixel-body text-sm sm:text-base leading-relaxed text-[#D8CCB6]">
                {topic.subtitle}
              </p>

              {starterNote && (
                <p className="mt-2 font-pixel-body text-sm font-bold text-[#F0C66A]">
                  {starterNote}
                </p>
              )}
            </div>

            {/* Focal 3-2-1 Countdown Stage */}
            <div
              aria-hidden="true"
              className="landscape-compact-intro-countdown mt-7 flex flex-col items-center"
            >
              <span className="font-pixel-body text-xs sm:text-sm font-bold text-[#C4D0E5]">
                La partida comienza en
              </span>

              <div
                key={displaySecond}
                className="landscape-compact-intro-clock mt-2 flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center transition-transform duration-150 motion-reduce:transition-none"
                style={{
                  backgroundColor: theme.palette.chamberCompletedBg,
                  border: `4px solid ${theme.palette.accentHighlight}`,
                  boxShadow: `0 6px 0 #0A0D18`,
                }}
              >
                <span
                  className="landscape-compact-intro-digit font-pixel-hud text-6xl sm:text-7xl leading-none tabular-nums"
                  style={{
                    color: theme.palette.accentHighlight,
                    textShadow: `0 4px 0 #0A0D18`,
                  }}
                >
                  {displaySecond}
                </span>
              </div>

              {/* 3-Second Segmented Pixel Progress Bar */}
              <div className="landscape-compact-intro-bar mt-5 w-full max-w-sm">
                <div
                  className="h-3 w-full overflow-hidden"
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
                <div className="mt-2 flex items-center justify-between font-pixel-body text-xs text-[#AEBAD0] tabular-nums">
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
};
