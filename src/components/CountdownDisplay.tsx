import React, { useCallback, useEffect, useRef, useState } from 'react';
import { QUESTION_TIME_LIMIT_SECONDS } from '../game/scoring';
import {
  computeServerRemainingSeconds,
  URGENT_THRESHOLD_SECONDS,
  useLocalFloorCountdown,
} from '../hooks/useFloorCountdown';
import { PixelIcon } from '../pixel/PixelIcons';
import { soundEngine } from '../game/sound';

const TIMER_SEGMENTS = Array.from(
  { length: QUESTION_TIME_LIMIT_SECONDS },
  (_, index) => index + 1
);

export type CountdownBarTheme =
  | 'classic'
  | 'extreme'
  | 'versus-red'
  | 'versus-blue'
  | 'custom';

interface LocalCountdownDisplayProps {
  resetKey: number;
  isRunning: boolean;
  isWaiting?: boolean;
  suppressUrgent?: boolean;
  remainingMsRef: React.MutableRefObject<number>;
  onTimeout: () => void;
  onUrgentChange?: (isUrgent: boolean) => void;
  headerLeft: React.ReactNode;
  timerTextClass: string;
  barTheme: CountdownBarTheme;
  customBarBgClass?: string;
  urgentMessage?: string;
  testId?: string;
}

/**
 * Self-contained local countdown HUD (header badge + 30-segment pixel bar +
 * urgency alert). Owns its own 1 Hz `secondsDisplay` state so ticking never
 * re-renders the parent gameplay screen, TowerVisual, or input form.
 */
export const LocalCountdownDisplay: React.FC<LocalCountdownDisplayProps> =
  React.memo(
    ({
      resetKey,
      isRunning,
      isWaiting = false,
      suppressUrgent = false,
      remainingMsRef,
      onTimeout,
      onUrgentChange,
      headerLeft,
      timerTextClass,
      barTheme,
      customBarBgClass = 'bg-[#39B9D0]',
      urgentMessage = '¡ÚLTIMOS SEGUNDOS!',
      testId = 'countdown-timer',
    }) => {
      const handleTensionTick = useCallback((sec: number) => {
        soundEngine.playCountdownTension(sec);
      }, []);

      const { secondsDisplay, isUrgent } = useLocalFloorCountdown({
        resetKey,
        isRunning,
        suppressUrgent,
        remainingMsRef,
        onTimeout,
        onTensionTick: handleTensionTick,
        onUrgentChange,
      });

      return (
        <>
          <div className="flex items-center justify-between gap-3 sm:gap-4">
            {headerLeft}

            <div
              data-testid={testId}
              role="timer"
              aria-live="off"
              className={`rpg-inset flex items-center gap-2 px-3 py-1 font-pixel-hud text-3xl sm:text-4xl leading-none shrink-0 ${
                isWaiting
                  ? 'text-[#8993A8]'
                  : isUrgent
                    ? 'animate-px-urgent border-[#D87872]'
                    : timerTextClass
              }`}
            >
              <PixelIcon
                name="clock"
                size={20}
                className={isUrgent ? 'animate-px-float' : ''}
              />
              <span>{secondsDisplay}s</span>
            </div>
          </div>

          <div
            aria-hidden="true"
            className="mt-3 grid gap-[2px] border-2 border-[#080B16] bg-[#101426] p-[3px]"
            style={{
              gridTemplateColumns: `repeat(${QUESTION_TIME_LIMIT_SECONDS}, minmax(0, 1fr))`,
            }}
          >
            {TIMER_SEGMENTS.map((seg) => {
              const isFilled = seg <= secondsDisplay && !isWaiting;
              let segColor = 'bg-[#151B32]';
              if (isFilled) {
                if (isUrgent) {
                  segColor = 'bg-[#D87872]';
                } else if (barTheme === 'extreme') {
                  segColor = seg > 18 ? 'bg-[#F0C66A]' : 'bg-[#D87872]';
                } else if (seg <= URGENT_THRESHOLD_SECONDS) {
                  segColor = 'bg-[#F0C66A]';
                } else if (barTheme === 'versus-red') {
                  segColor = 'bg-[#D87872]';
                } else if (barTheme === 'versus-blue') {
                  segColor = 'bg-[#39B9D0]';
                } else if (barTheme === 'custom') {
                  segColor = customBarBgClass;
                } else {
                  segColor = 'bg-[#39B9D0]';
                }
              }
              return <span key={seg} className={`block h-2.5 ${segColor}`} />;
            })}
          </div>

          {isUrgent && (
            <p
              role="status"
              aria-live="polite"
              className="mt-2 text-right font-pixel-body text-xs sm:text-sm font-bold tracking-[0.12em] uppercase text-[#F2ACA6] animate-px-urgent"
            >
              {urgentMessage}
            </p>
          )}
        </>
      );
    }
  );

LocalCountdownDisplay.displayName = 'LocalCountdownDisplay';

interface OnlineCountdownDisplayProps {
  phase: string;
  turnEndsAt: number | null;
  pausedRemainingMs: number | null;
  isValidating: boolean;
  ascendingLevel: number | null;
  activeFloorNumber: number;
  activePlayerId: string | null;
  clockOffsetMs: number;
  headerLeft: React.ReactNode;
  activeTextAccent: string;
  activeBarBg: string;
  onUrgentChange?: (isUrgent: boolean) => void;
}

/**
 * Self-contained server-synchronized countdown HUD for OnlineRoomScreen.
 * Polls server-adjusted time every 100ms ONLY while an active turn is ticking
 * (never during roulette, lobby, validation, or finished phases) and updates
 * React state ONLY when the integer second changes (~1 Hz instead of 10 Hz).
 */
export const OnlineCountdownDisplay: React.FC<OnlineCountdownDisplayProps> =
  React.memo(
    ({
      phase,
      turnEndsAt,
      pausedRemainingMs,
      isValidating,
      ascendingLevel,
      activeFloorNumber,
      activePlayerId,
      clockOffsetMs,
      headerLeft,
      activeTextAccent,
      activeBarBg,
      onUrgentChange,
    }) => {
      const computeCurrentSeconds = useCallback(
        () =>
          computeServerRemainingSeconds({
            phase,
            turnEndsAt,
            pausedRemainingMs,
            isValidating,
            clockOffsetMs,
            nowMs: Date.now(),
          }),
        [phase, turnEndsAt, pausedRemainingMs, isValidating, clockOffsetMs]
      );

      const [secondsDisplay, setSecondsDisplay] = useState<number>(() =>
        computeCurrentSeconds()
      );

      const lastTickSecRef = useRef<number>(QUESTION_TIME_LIMIT_SECONDS);
      const lastTurnKeyRef = useRef<string>('');
      const lastReportedUrgentRef = useRef<boolean>(false);
      const onUrgentChangeRef = useRef(onUrgentChange);
      onUrgentChangeRef.current = onUrgentChange;

      // Sync immediately whenever server room state changes (new turn, pause/validate, clock offset)
      useEffect(() => {
        const turnKey = `${activeFloorNumber}-${activePlayerId ?? 'none'}-${turnEndsAt ?? 'paused'}`;
        if (turnKey !== lastTurnKeyRef.current) {
          lastTurnKeyRef.current = turnKey;
          lastTickSecRef.current = QUESTION_TIME_LIMIT_SECONDS;
        }
        const nextSec = computeCurrentSeconds();
        setSecondsDisplay((prev) => (prev === nextSec ? prev : nextSec));
      }, [
        activeFloorNumber,
        activePlayerId,
        turnEndsAt,
        computeCurrentSeconds,
      ]);

      // Poll every 100ms ONLY while actively playing with a live turnEndsAt deadline,
      // and commit React state ONLY when the displayed integer second changes.
      const shouldPoll =
        phase === 'playing' &&
        !isValidating &&
        turnEndsAt !== null &&
        ascendingLevel === null;

      useEffect(() => {
        if (!shouldPoll) return;

        const id = window.setInterval(() => {
          const nextSec = computeCurrentSeconds();
          setSecondsDisplay((prev) => (prev === nextSec ? prev : nextSec));
        }, 100);

        return () => window.clearInterval(id);
      }, [shouldPoll, computeCurrentSeconds]);

      const isUrgent = Boolean(
        phase === 'playing' &&
          turnEndsAt !== null &&
          !isValidating &&
          ascendingLevel === null &&
          secondsDisplay <= URGENT_THRESHOLD_SECONDS &&
          secondsDisplay > 0
      );

      // Notify parent ONLY when urgency flips so TowerVisual stays in sync
      useEffect(() => {
        if (lastReportedUrgentRef.current !== isUrgent) {
          lastReportedUrgentRef.current = isUrgent;
          onUrgentChangeRef.current?.(isUrgent);
        }
      }, [isUrgent]);

      // Countdown tension SFX in final 7 seconds
      useEffect(() => {
        if (!isUrgent) return;
        if (secondsDisplay < lastTickSecRef.current && secondsDisplay > 0) {
          lastTickSecRef.current = secondsDisplay;
          soundEngine.playCountdownTension(secondsDisplay);
        }
      }, [isUrgent, secondsDisplay]);

      const hasClockState =
        turnEndsAt !== null || pausedRemainingMs !== null;

      return (
        <>
          <div className="flex items-center justify-between gap-3">
            {headerLeft}

            <div
              data-testid="online-countdown-timer"
              role="timer"
              aria-live="off"
              className={`rpg-inset flex items-center gap-2 px-3 py-1 font-pixel-hud text-3xl sm:text-4xl leading-none shrink-0 tabular-nums ${
                isValidating
                  ? 'border-[#F0C66A] text-[#F0C66A]'
                  : isUrgent
                    ? 'animate-px-urgent border-[#D87872]'
                    : activeTextAccent
              }`}
            >
              <PixelIcon
                name={isValidating ? 'hourglass' : 'clock'}
                size={20}
                className={
                  isValidating || isUrgent ? 'animate-px-float' : ''
                }
              />
              <span>{secondsDisplay}s</span>
            </div>
          </div>

          <div
            aria-hidden="true"
            className="mt-3 grid gap-[2px] border-2 border-[#080B16] bg-[#101426] p-[3px]"
            style={{
              gridTemplateColumns: `repeat(${QUESTION_TIME_LIMIT_SECONDS}, minmax(0, 1fr))`,
            }}
          >
            {TIMER_SEGMENTS.map((seg) => {
              const isFilled = seg <= secondsDisplay && hasClockState;
              let segColor = 'bg-[#151B32]';
              if (isFilled) {
                if (isValidating) {
                  segColor = 'bg-[#F0C66A]';
                } else if (isUrgent) {
                  segColor = 'bg-[#D87872]';
                } else if (seg <= URGENT_THRESHOLD_SECONDS) {
                  segColor = 'bg-[#F0C66A]';
                } else {
                  segColor = activeBarBg;
                }
              }
              return <span key={seg} className={`block h-2.5 ${segColor}`} />;
            })}
          </div>

          {isValidating ? (
            <p
              role="status"
              aria-live="polite"
              className="mt-2 text-right font-pixel-body text-xs sm:text-sm font-bold tracking-[0.08em] uppercase text-[#F0C66A]"
            >
              Tiempo en pausa · Validando respuesta
            </p>
          ) : (
            isUrgent && (
              <p
                role="status"
                aria-live="polite"
                className="mt-2 text-right font-pixel-body text-xs sm:text-sm font-bold tracking-[0.12em] uppercase text-[#F2ACA6] animate-px-urgent"
              >
                ¡ÚLTIMOS SEGUNDOS!
              </p>
            )
          )}
        </>
      );
    }
  );

OnlineCountdownDisplay.displayName = 'OnlineCountdownDisplay';
