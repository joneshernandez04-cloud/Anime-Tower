import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ServerRoomMessage,
  VersusPlayerPublicState,
  VersusPublicState,
} from '../../game/roomTypes';
import { SURVIVAL_SEAT_META } from '../../game/survivalEngine';
import type { TowerId } from '../../game/towerIds';
import { useIsDesktopLg } from '../../hooks/useIsDesktopLg';
import { useMobileKeyboardViewport } from '../../hooks/useMobileKeyboardViewport';
import { useShakeAnimation } from '../../hooks/useShakeAnimation';
import { PixelIcon } from '../../pixel/PixelIcons';
import { TopicPixelIcon } from '../../pixel/TopicPixelIcons';
import { OnlineCountdownDisplay } from '../CountdownDisplay';
import {
  TowerSealedAnswersWidget,
  type SealedAnswerItem,
} from '../tower/TowerSealedAnswersWidget';
import { VersusMultiTowerVisual } from './VersusMultiTowerVisual';
import { VersusSealedAnswersPanel } from './VersusSealedAnswersPanel';
import {
  computeRevealTimelineSnapshot,
  orderSealedGroupsDeterministically,
  type RevealTimelineSnapshot,
} from './versusRevealTimeline';

export type VersusPrivateFeedback = Extract<
  ServerRoomMessage,
  { type: 'versus:answer-feedback' }
>;

export interface VersusArenaViewProps {
  topicId: string;
  /** Shared tower selected in the Versus Online lobby */
  towerId?: TowerId | null;
  topicName: string;
  roomCode: string;
  versus: VersusPublicState;
  localPlayerId: string | null;
  clockOffsetMs: number;
  privateFeedback: VersusPrivateFeedback | null;
  errorBanner: string | null;
  isReconnecting: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenSettings: () => void;
  onSubmitAnswer: (roundId: number, answer: string) => void;
  onForfeit?: () => void;
  onSpectateLeave: () => void;
  onLeaveRoom: () => void;
  headerChatSlot?: React.ReactNode;
}

function getPlayerStatusBadge(player: VersusPlayerPublicState): {
  label: string;
  badgeClass: string;
} {
  if (player.participationState === 'eliminated') {
    return {
      label: 'Eliminado',
      badgeClass: 'bg-[#B43D45] text-[#FFFDF7]',
    };
  }
  if (player.participationState === 'spectator') {
    return {
      label: 'Espectador',
      badgeClass: 'bg-[#3A435E] text-[#D8CCB6]',
    };
  }
  if (player.hasAnsweredCurrentRound) {
    return {
      label: 'Respuesta aceptada',
      badgeClass: 'bg-[#2E8B57] text-[#FFFDF7]',
    };
  }
  if (player.isValidatingCurrentRound) {
    return {
      label: 'Validando...',
      badgeClass: 'bg-[#D99B26] text-[#101426]',
    };
  }
  return {
    label: 'Respondiendo',
    badgeClass: 'bg-[#2563EB] text-[#FFFDF7]',
  };
}

export const VersusArenaView: React.FC<VersusArenaViewProps> = ({
  topicId,
  towerId = null,
  topicName,
  roomCode,
  versus,
  localPlayerId,
  clockOffsetMs,
  privateFeedback,
  errorBanner,
  isReconnecting,
  soundEnabled,
  onToggleSound,
  onOpenSettings,
  onSubmitAnswer,
  onForfeit,
  onSpectateLeave,
  onLeaveRoom,
  headerChatSlot,
}) => {
  const [answerInput, setAnswerInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmSurrenderOpen, setConfirmSurrenderOpen] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [shakeTrigger, setShakeTrigger] = useState(0);
  const [spectatorNoticeMinimized, setSpectatorNoticeMinimized] = useState(false);
  const [suddenDeathBannerVisible, setSuddenDeathBannerVisible] = useState(false);
  const isFormShaking = useShakeAnimation(shakeTrigger);
  const isDesktopLg = useIsDesktopLg();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const desktopSealedRef = useRef<HTMLDivElement | null>(null);
  const mobileSealedRef = useRef<HTMLDivElement | null>(null);
  const { isKeyboardOpen, keyboardInset, ensureFormVisible } =
    useMobileKeyboardViewport(formRef);
  const prevSuddenDeathRef = useRef<boolean>(false);
  const pendingRefocusRef = useRef<boolean>(false);

  const orderedRevealGroups = useMemo(() => {
    if (versus.matchPhase !== 'round_reveal' || !versus.reveal) return [];
    return orderSealedGroupsDeterministically(
      versus.reveal.sealedGroups,
      versus.players
    );
  }, [versus.matchPhase, versus.reveal, versus.players]);

  const revealPlayerAnswerCount = useMemo(
    () => orderedRevealGroups.reduce((sum, g) => sum + g.playerIds.length, 0),
    [orderedRevealGroups]
  );

  const revealNoAnswerCount = versus.reveal?.noAnswerPlayerIds.length ?? 0;

  // Monotonic per-round watermark so neither elapsedMs nor completedSealedCount EVER regress on clockOffset jitter
  const monotonicRevealRef = useRef<{
    roundId: number;
    maxElapsedMs: number;
    maxCompleted: number;
  }>({
    roundId: 0,
    maxElapsedMs: 0,
    maxCompleted: 0,
  });

  const [revealNowMs, setRevealNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (versus.matchPhase !== 'round_reveal' || !versus.reveal?.revealEndsAt) {
      return;
    }
    setRevealNowMs(Date.now());
    const id = window.setInterval(() => {
      setRevealNowMs(Date.now());
    }, 32);
    return () => window.clearInterval(id);
  }, [versus.matchPhase, versus.roundId, versus.reveal?.revealEndsAt]);

  const revealTimeline: RevealTimelineSnapshot | null = useMemo(() => {
    if (versus.matchPhase !== 'round_reveal' || !versus.reveal) return null;
    if (monotonicRevealRef.current.roundId !== versus.reveal.roundId) {
      monotonicRevealRef.current = {
        roundId: versus.reveal.roundId,
        maxElapsedMs: 0,
        maxCompleted: 0,
      };
    }
    const raw = computeRevealTimelineSnapshot({
      playerAnswerCount: revealPlayerAnswerCount,
      noAnswerCount: revealNoAnswerCount,
      groupCount: orderedRevealGroups.length,
      revealStartedAt: versus.reveal.revealStartedAt,
      revealEndsAt: versus.reveal.revealEndsAt,
      clockOffsetMs,
      nowMs: revealNowMs,
    });
    if (raw.elapsedMs < monotonicRevealRef.current.maxElapsedMs) {
      const clampedSnap = computeRevealTimelineSnapshot({
        playerAnswerCount: revealPlayerAnswerCount,
        noAnswerCount: revealNoAnswerCount,
        groupCount: orderedRevealGroups.length,
        revealStartedAt: 0,
        revealEndsAt: raw.totalDurationMs,
        clockOffsetMs: 0,
        nowMs: monotonicRevealRef.current.maxElapsedMs,
      });
      return clampedSnap.completedSealedCount >= monotonicRevealRef.current.maxCompleted
        ? clampedSnap
        : {
            ...clampedSnap,
            completedSealedCount: monotonicRevealRef.current.maxCompleted,
          };
    }
    monotonicRevealRef.current.maxElapsedMs = raw.elapsedMs;
    if (raw.completedSealedCount > monotonicRevealRef.current.maxCompleted) {
      monotonicRevealRef.current.maxCompleted = raw.completedSealedCount;
    }
    const safeCompleted = Math.max(
      raw.completedSealedCount,
      monotonicRevealRef.current.maxCompleted
    );
    return safeCompleted === raw.completedSealedCount
      ? raw
      : { ...raw, completedSealedCount: safeCompleted };
  }, [
    versus.matchPhase,
    versus.reveal,
    revealPlayerAnswerCount,
    revealNoAnswerCount,
    orderedRevealGroups.length,
    clockOffsetMs,
    revealNowMs,
  ]);

  const getSealedTargetRect = () => {
    const el = isDesktopLg ? desktopSealedRef.current : mobileSealedRef.current;
    return el ? el.getBoundingClientRect() : null;
  };

  const localPlayer = useMemo(
    () => versus.players.find((p) => p.id === localPlayerId) ?? null,
    [versus.players, localPlayerId]
  );

  // Clear input & local submit lock when advancing to a new round
  useEffect(() => {
    setAnswerInput('');
    setIsSubmitting(false);
    pendingRefocusRef.current = false;
  }, [versus.roundId]);

  // Release local anti-double-submit guard as soon as server responds via feedback, state, or error
  useEffect(() => {
    setIsSubmitting(false);
  }, [
    privateFeedback,
    errorBanner,
    localPlayer?.isValidatingCurrentRound,
    localPlayer?.hasAnsweredCurrentRound,
    versus.matchPhase,
  ]);

  // Populate canonical full name directly inside the light-green <input> on accepted private feedback
  useEffect(() => {
    if (
      privateFeedback &&
      privateFeedback.roundId === versus.roundId &&
      privateFeedback.status === 'accepted' &&
      privateFeedback.canonicalAnswer
    ) {
      setAnswerInput(privateFeedback.canonicalAnswer);
    }
  }, [privateFeedback, versus.roundId]);

  // Shake form on private invalid/duplicate/error feedback and schedule refocus once input is enabled
  useEffect(() => {
    if (
      privateFeedback &&
      privateFeedback.roundId === versus.roundId &&
      (privateFeedback.status === 'invalid' ||
        privateFeedback.status === 'duplicate' ||
        privateFeedback.status === 'error')
    ) {
      setShakeTrigger((n) => n + 1);
      pendingRefocusRef.current = true;
    }
  }, [privateFeedback, versus.roundId]);

  // Brief recognizable banner when server activates Sudden Death
  useEffect(() => {
    if (versus.isSuddenDeath && !prevSuddenDeathRef.current) {
      prevSuddenDeathRef.current = true;
      setSuddenDeathBannerVisible(true);
      const timer = window.setTimeout(() => {
        setSuddenDeathBannerVisible(false);
      }, 2600);
      return () => window.clearTimeout(timer);
    }
    if (!versus.isSuddenDeath) {
      prevSuddenDeathRef.current = false;
      setSuddenDeathBannerVisible(false);
    }
  }, [versus.isSuddenDeath]);

  const isLocalEliminatedOrSpectator =
    localPlayer?.participationState === 'eliminated' ||
    localPlayer?.participationState === 'spectator';

  const isRoundAcceptingAnswers =
    versus.matchPhase === 'round_open' || versus.matchPhase === 'sudden_death';

  const canSubmit =
    Boolean(localPlayer) &&
    localPlayer?.participationState === 'active' &&
    isRoundAcceptingAnswers &&
    !localPlayer.hasAnsweredCurrentRound &&
    !localPlayer.isValidatingCurrentRound &&
    !isSubmitting &&
    !isReconnecting;

  // Restore focus & select text automatically after rejected AI validation once input re-enables
  useEffect(() => {
    if (canSubmit && pendingRefocusRef.current) {
      pendingRefocusRef.current = false;
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [canSubmit]);

  const activeFeedback =
    privateFeedback && privateFeedback.roundId === versus.roundId
      ? privateFeedback
      : null;

  const effectiveTimerDeadline =
    isRoundAcceptingAnswers
      ? localPlayer?.participationState === 'active' &&
        localPlayer.effectiveDeadlineAt
        ? localPlayer.effectiveDeadlineAt
        : versus.roundEndsAt
      : null;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const trimmed = answerInput.trim();
    if (!trimmed) {
      setShakeTrigger((n) => n + 1);
      inputRef.current?.focus();
      return;
    }
    setIsSubmitting(true);
    onSubmitAnswer(versus.roundId, trimmed);
  };

  const sealedItems: SealedAnswerItem[] = useMemo(() => {
    const pendingCurrentRoundNorms = new Set<string>();
    if (versus.matchPhase === 'round_reveal' && revealTimeline) {
      for (
        let i = revealTimeline.completedSealedCount;
        i < orderedRevealGroups.length;
        i += 1
      ) {
        pendingCurrentRoundNorms.add(
          orderedRevealGroups[i].canonicalName
            .trim()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
        );
      }
    }

    return versus.globalUsedAnswers
      .filter((item) => {
        if (pendingCurrentRoundNorms.size === 0) return true;
        const norm = item.canonicalName
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return !pendingCurrentRoundNorms.has(norm);
      })
      .map((item, idx) => ({
        key: `${item.level}-${item.canonicalName}-${idx}`,
        canonicalName: item.canonicalName,
        floor: item.level,
      }));
  }, [
    versus.globalUsedAnswers,
    versus.matchPhase,
    revealTimeline,
    orderedRevealGroups,
  ]);

  const sealedPulseToken =
    revealTimeline && revealTimeline.justSealedIndex !== null
      ? `${versus.roundId}-${revealTimeline.justSealedIndex}`
      : null;

  const isSuddenDeathInstantWinReveal =
    versus.isSuddenDeath &&
    versus.matchPhase === 'round_reveal' &&
    Boolean(
      versus.reveal &&
        versus.reveal.advancedPlayerIds.length > 0 &&
        versus.reveal.eliminatedPlayerIds.length > 0
    );

  const isRevealAscending =
    versus.matchPhase === 'round_reveal' &&
    (isSuddenDeathInstantWinReveal || Boolean(revealTimeline?.canStartAscent));

  const sortedPlayers = useMemo(
    () => [...versus.players].sort((a, b) => a.slot - b.slot),
    [versus.players]
  );

  const countdownHeaderLeft = useMemo(
    () => (
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {versus.isSuddenDeath && <PixelIcon name="flame" size={18} />}
          <span
            className={`font-pixel-title text-xs sm:text-sm px-text-shadow ${
              versus.isSuddenDeath ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
            }`}
          >
            {versus.isSuddenDeath
              ? `MUERTE SÚBITA · RONDA ${Math.max(1, versus.suddenDeathRound)}`
              : `PISO ${versus.currentFloor} · RONDA ${versus.roundId}`}
          </span>
        </div>
        {versus.currentQuestion?.difficulty && (
          <p className="mt-0.5 font-pixel-hud text-base sm:text-lg leading-none uppercase text-[#F0C66A]">
            {versus.isSuddenDeath
              ? 'DIFICULTAD MÁXIMA'
              : versus.currentQuestion.difficulty}
          </p>
        )}
      </div>
    ),
    [
      versus.isSuddenDeath,
      versus.suddenDeathRound,
      versus.currentFloor,
      versus.roundId,
      versus.currentQuestion?.difficulty,
    ]
  );

  return (
    <div
      data-testid="versus-arena-view"
      data-match-phase={versus.matchPhase}
      data-sudden-death={versus.isSuddenDeath ? 'true' : 'false'}
      className="app-screen-shell relative flex h-[100dvh] w-full flex-col overflow-hidden bg-[#101426] text-[#F2E8D5]"
    >
      {/* Shared Full-Bleed Multi-Player TowerScene (never unmounted or shifted by mobile virtual keyboard) */}
      <div className="absolute inset-0 z-0">
        <VersusMultiTowerVisual
          variant="stage"
          dimmed={
            isRoundAcceptingAnswers ||
            (versus.matchPhase === 'round_reveal' && !isRevealAscending)
          }
          canStartAscent={isRevealAscending}
          topicId={topicId}
          towerId={towerId}
          currentFloor={versus.currentFloor}
          roundId={versus.roundId}
          matchPhase={versus.matchPhase}
          players={versus.players}
          localPlayerId={localPlayerId}
          advancedPlayerIds={versus.reveal?.advancedPlayerIds ?? []}
          isSuddenDeath={versus.isSuddenDeath}
        />
      </div>

      {/* Top HUD Bar (matches GamePlayScreen rhythm) */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-3.5 py-2 sm:px-8 sm:py-2.5">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="rpg-inset hidden sm:flex h-10 w-10 shrink-0 items-center justify-center">
              <TopicPixelIcon topicId={topicId} size={24} />
            </div>
            <span className="font-pixel-body text-base sm:text-lg font-bold text-[#F2E8D5] truncate px-text-shadow">
              {topicName}
            </span>
            <span aria-hidden="true" className="text-[#8993A8]">
              ·
            </span>
            <span
              className={`font-pixel-hud text-xl sm:text-2xl leading-none whitespace-nowrap ${
                versus.isSuddenDeath ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
              }`}
            >
              PISO {versus.currentFloor}
            </span>
            <span
              aria-hidden="true"
              className="hidden md:inline text-[#8993A8]"
            >
              ·
            </span>
            <span className="hidden md:inline font-pixel-hud text-base text-[#AEBAD0] whitespace-nowrap">
              SALA {roomCode}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {headerChatSlot}
            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
              className="rpg-btn rpg-btn-slate h-10 w-10 p-0"
            >
              <PixelIcon name={soundEnabled ? 'soundOn' : 'soundOff'} size={18} />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Abrir configuración"
              className="rpg-btn rpg-btn-slate h-10 w-10 p-0"
            >
              <PixelIcon name="gear" size={18} />
            </button>
            <button
              type="button"
              data-testid="versus-header-exit-btn"
              onClick={() => setConfirmExitOpen(true)}
              className="rpg-btn rpg-btn-slate min-h-[40px] px-3 py-1.5 font-pixel-hud text-sm"
            >
              Salir
            </button>
          </div>
        </div>
      </header>

      {/* Discrete Compact Participant Chips + Status Notices (Top Overlay, never obscures center tower) */}
      <div className="pointer-events-none relative z-10 mx-auto flex w-full max-w-[1180px] flex-col gap-1.5 px-3 pt-2 sm:px-6 lg:px-10">
        <section
          data-testid="versus-players-status"
          aria-label="Estado de participantes"
          className="pointer-events-auto flex flex-wrap items-center gap-1.5"
        >
          {sortedPlayers.map((player) => {
            const seatMeta =
              SURVIVAL_SEAT_META[player.slot] ?? SURVIVAL_SEAT_META[0];
            const statusBadge = getPlayerStatusBadge(player);
            const isLocal = player.id === localPlayerId;
            return (
              <div
                key={player.id}
                data-testid={`versus-player-status-${player.id}`}
                data-participation={player.participationState}
                data-solved={player.hasAnsweredCurrentRound ? 'true' : 'false'}
                className="flex items-center gap-2 border-2 border-[#080B16] bg-[#151B32]/90 px-2 py-1 backdrop-blur-[2px]"
                style={{
                  borderLeftWidth: '4px',
                  borderLeftColor: seatMeta.borderHex,
                }}
              >
                <span className="max-w-[96px] truncate font-pixel-body text-xs font-bold text-[#FFFDF7]">
                  {player.name}
                  {isLocal ? ' (Tú)' : ''}
                </span>
                <span className="font-pixel-hud text-xs text-[#F0C66A]">
                  P{player.currentFloor}
                </span>
                <span
                  className={`border border-[#080B16] px-1.5 py-0.5 font-pixel-hud text-[11px] leading-none uppercase ${statusBadge.badgeClass}`}
                >
                  {statusBadge.label}
                </span>
                {!player.connected && (
                  <span className="font-pixel-hud text-[11px] text-[#F2ACA6]">
                    OFF
                  </span>
                )}
              </div>
            );
          })}
        </section>

        {(isReconnecting || errorBanner) && (
          <div
            role="status"
            className="pointer-events-auto border-2 border-[#E15759] bg-[#2A1520]/95 px-3 py-1.5 font-pixel-body text-xs sm:text-sm text-[#F2ACA6]"
          >
            {isReconnecting
              ? 'Reconectando a la sala sincronizada...'
              : errorBanner}
          </div>
        )}

        {versus.isSuddenDeath && (
          <div
            data-testid="versus-sudden-death-banner"
            className={`pointer-events-auto flex items-center justify-between gap-2 border-2 border-[#E15759] bg-[#3A141E]/95 px-3 py-1.5 transition-all ${
              suddenDeathBannerVisible ? 'ring-2 ring-[#F0C66A]' : ''
            }`}
          >
            <div className="flex items-center gap-2">
              <PixelIcon name="flame" size={16} />
              <span className="font-pixel-title text-[11px] sm:text-xs text-[#F2ACA6] px-text-shadow">
                ¡MUERTE SÚBITA ACTIVA · DIFICULTAD MÁXIMA!
              </span>
            </div>
            <span className="font-pixel-hud text-sm text-[#F0C66A]">
              RONDA {Math.max(1, versus.suddenDeathRound)}
            </span>
          </div>
        )}

        {isLocalEliminatedOrSpectator && (
          <div
            data-testid="versus-spectator-bar"
            className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 border-2 border-[#3A435E] bg-[#151B32]/95 px-3 py-1.5"
          >
            {spectatorNoticeMinimized ? (
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-pixel-hud text-xs sm:text-sm text-[#A6B4CC]">
                  MODO ESPECTADOR · PISO {localPlayer?.currentFloor ?? 1}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSpectatorNoticeMinimized(false)}
                    className="rpg-btn rpg-btn-slate px-2.5 py-1 font-pixel-hud text-xs"
                  >
                    Mostrar opciones
                  </button>
                  <button
                    type="button"
                    data-testid="versus-spectate-leave-btn"
                    onClick={onSpectateLeave}
                    className="rpg-btn rpg-btn-red px-2.5 py-1 font-pixel-hud text-xs"
                  >
                    Salir de la partida
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-col">
                  <span className="font-pixel-title text-[11px] text-[#F2ACA6]">
                    ELIMINADO EN PISO {localPlayer?.currentFloor ?? 1} · OBSERVANDO
                  </span>
                  <span className="font-pixel-body text-xs text-[#A6B4CC]">
                    Puedes seguir viendo la partida o salir conservando tu posición final.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="versus-spectate-minimize-btn"
                    onClick={() => setSpectatorNoticeMinimized(true)}
                    className="rpg-btn rpg-btn-slate px-2.5 py-1 font-pixel-hud text-xs"
                  >
                    Minimizar
                  </button>
                  <button
                    type="button"
                    data-testid="versus-spectate-leave-btn"
                    onClick={onSpectateLeave}
                    className="rpg-btn rpg-btn-red px-2.5 py-1 font-pixel-hud text-xs"
                  >
                    Salir de la partida
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Main Arena Overlay (Same 1792x850 Composition as GamePlayScreen: Tower Upper-Center, Card Bottom-Left, Sealed Right) */}
      <main
        className="keyboard-safe-main landscape-compact-main pointer-events-none relative z-10 mx-auto flex w-full max-w-[1180px] flex-1 flex-col justify-end px-3 sm:px-6 lg:px-10 transition-[padding] duration-150"
        style={{
          paddingBottom:
            !isDesktopLg && isKeyboardOpen
              ? `${Math.max(12, keyboardInset + 8)}px`
              : '20px',
        }}
      >
        <div className="pointer-events-auto flex w-full flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          {/* BOTTOM-LEFT SHARED QUESTION CARD OR ROUND REVEAL (dismissed cleanly once climb starts) */}
          {versus.matchPhase === 'round_reveal' && versus.reveal ? (
            !isRevealAscending ? (
              <div className="flex w-full flex-col gap-2 lg:max-w-[600px]">
                <div className="rpg-panel bg-[#151B32]/95 px-3.5 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <OnlineCountdownDisplay
                      phase="playing"
                      turnEndsAt={0}
                      pausedRemainingMs={null}
                      clockOffsetMs={clockOffsetMs}
                      isValidating={false}
                      ascendingLevel={null}
                      activeFloorNumber={versus.currentFloor}
                      activePlayerId={`versus-round-${versus.roundId}`}
                      headerLeft={countdownHeaderLeft}
                      activeTextAccent={
                        versus.isSuddenDeath ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                      }
                      activeBarBg={
                        versus.isSuddenDeath ? 'bg-[#E15759]' : 'bg-[#F0C66A]'
                      }
                    />
                  </div>
                  {!isDesktopLg && (
                    <div ref={mobileSealedRef} className="shrink-0 self-start">
                      <TowerSealedAnswersWidget
                        items={sealedItems}
                        variant="mobile"
                        isKeyboardOpen={isKeyboardOpen}
                        pulseToken={sealedPulseToken}
                      />
                    </div>
                  )}
                </div>
                <VersusSealedAnswersPanel
                  reveal={versus.reveal}
                  players={versus.players}
                  localPlayerId={localPlayerId}
                  timeline={revealTimeline}
                  getSealedTargetRect={getSealedTargetRect}
                />
              </div>
            ) : (
              <div className="w-full lg:max-w-[600px]" aria-hidden="true" />
            )
          ) : (
            <section
              data-testid="versus-question-panel"
              aria-label="Pregunta compartida y respuesta"
              className={`flex w-full flex-col bg-[#151B32]/95 p-3.5 sm:p-5 lg:max-w-[580px] ${
                versus.isSuddenDeath ? 'rpg-panel-gold' : 'rpg-panel-cyan'
              } ${isFormShaking ? 'animate-shake' : ''}`}
              style={
                versus.isSuddenDeath ? { borderColor: '#E15759' } : undefined
              }
            >
              {/* Countdown Header + Mobile Selladas Drawer Toggle */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <OnlineCountdownDisplay
                    phase="playing"
                    turnEndsAt={isRoundAcceptingAnswers ? effectiveTimerDeadline : 0}
                    pausedRemainingMs={null}
                    clockOffsetMs={clockOffsetMs}
                    isValidating={Boolean(localPlayer?.isValidatingCurrentRound)}
                    ascendingLevel={null}
                    activeFloorNumber={versus.currentFloor}
                    activePlayerId={`versus-round-${versus.roundId}`}
                    headerLeft={countdownHeaderLeft}
                    activeTextAccent={
                      versus.isSuddenDeath ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                    }
                    activeBarBg={
                      versus.isSuddenDeath ? 'bg-[#E15759]' : 'bg-[#F0C66A]'
                    }
                  />
                </div>
                {!isDesktopLg && (
                  <div ref={mobileSealedRef} className="shrink-0 self-start">
                    <TowerSealedAnswersWidget
                      items={sealedItems}
                      variant="mobile"
                      isKeyboardOpen={isKeyboardOpen}
                      pulseToken={sealedPulseToken}
                    />
                  </div>
                )}
              </div>

              {/* Recessed Dialogue Question Box */}
              <div className="rpg-inset landscape-compact-question mt-2.5 mb-3 sm:mt-3.5 sm:mb-4 flex items-center px-3.5 py-2.5 sm:px-4 sm:py-3.5">
                <h1
                  data-testid="versus-shared-prompt"
                  className="font-pixel-body text-[15px] sm:text-[18px] font-bold leading-snug text-[#FFFDF7]"
                >
                  {versus.currentQuestion?.prompt ?? 'Preparando la siguiente ronda...'}
                </h1>
              </div>

              {/* Integrated Open-Text Answer Form (Hidden for eliminated/spectators) */}
              {!isLocalEliminatedOrSpectator && (
                <form
                  ref={formRef}
                  data-testid="versus-answer-area"
                  onSubmit={handleFormSubmit}
                  className="keyboard-scroll-target flex flex-col gap-2"
                >
                  <label
                    htmlFor="versus-open-answer-input"
                    className="sr-only"
                  >
                    {localPlayer?.hasAnsweredCurrentRound
                      ? 'Respuesta aceptada provisionalmente — esperando cierre de ronda'
                      : 'Tu respuesta (texto libre)'}
                  </label>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      ref={inputRef}
                      id="versus-open-answer-input"
                      data-testid="versus-answer-input"
                      data-correct={localPlayer?.hasAnsweredCurrentRound ? 'true' : 'false'}
                      type="text"
                      enterKeyHint="send"
                      maxLength={140}
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      disabled={!canSubmit}
                      value={answerInput}
                      onFocus={ensureFormVisible}
                      onChange={(e) => setAnswerInput(e.target.value)}
                      placeholder={
                        localPlayer?.hasAnsweredCurrentRound
                          ? '¡Sellada! Esperando a los demás...'
                          : localPlayer?.isValidatingCurrentRound
                            ? 'Validando tu respuesta...'
                            : 'Escribe tu respuesta...'
                      }
                      className={`min-h-[46px] sm:min-h-[50px] flex-1 px-3.5 py-2 text-base sm:text-lg font-semibold transition-colors duration-200 ${
                        localPlayer?.hasAnsweredCurrentRound
                          ? 'border-2 border-[#166534] bg-[#86EFAC] font-bold text-[#080B16] shadow-[inset_2px_2px_0_rgba(255,255,255,0.45)] disabled:opacity-100'
                          : 'rpg-input disabled:opacity-60'
                      }`}
                    />
                    <button
                      type="submit"
                      data-testid="versus-answer-submit-btn"
                      disabled={!canSubmit}
                      className="rpg-btn rpg-btn-gold min-h-[46px] sm:min-h-[50px] px-4 py-2 font-pixel-title text-xs tracking-wider shrink-0 disabled:opacity-50"
                    >
                      {localPlayer?.isValidatingCurrentRound ? (
                        'VALIDANDO'
                      ) : localPlayer?.hasAnsweredCurrentRound ? (
                        <span className="inline-flex items-center gap-1.5">
                          ACEPTADA
                          <PixelIcon name="check" size={14} />
                        </span>
                      ) : (
                        'CONFIRMAR'
                      )}
                    </button>
                  </div>

                  {onForfeit && isRoundAcceptingAnswers && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        data-testid="versus-surrender-btn"
                        onClick={() => setConfirmSurrenderOpen(true)}
                        className="cursor-pointer font-pixel-body text-xs font-bold text-[#E15759] underline hover:text-[#F2ACA6]"
                      >
                        Rendirse
                      </button>
                    </div>
                  )}

                  {/* Private Error/Duplicate Feedback Banner ONLY (accepted shows exclusively in green input!) */}
                  {activeFeedback && activeFeedback.status !== 'accepted' && (
                    <div
                      data-testid="versus-private-feedback"
                      data-feedback-status={activeFeedback.status}
                      role="status"
                      className={`mt-1 flex w-full items-center gap-2 px-3.5 py-2 font-pixel-body text-xs sm:text-sm font-medium ${
                        activeFeedback.status === 'duplicate'
                          ? 'rpg-panel-gold text-[#FCE6A6]'
                          : 'rpg-panel-coral text-[#F2ACA6]'
                      }`}
                    >
                      <PixelIcon
                        name={activeFeedback.status === 'duplicate' ? 'alert' : 'cross'}
                        size={16}
                      />
                      <span>{activeFeedback.message}</span>
                    </div>
                  )}
                </form>
              )}
            </section>
          )}

          {/* DESKTOP RIGHT PANEL: Shared TowerSealedAnswersWidget */}
          {isDesktopLg && (
            <div ref={desktopSealedRef} data-testid="versus-used-answers-list">
              <TowerSealedAnswersWidget
                items={sealedItems}
                variant="desktop"
                pulseToken={sealedPulseToken}
                emptyLabel="Aún no hay respuestas selladas. Todo lo que acierte un jugador quedará bloqueado aquí."
              />
            </div>
          )}
        </div>
      </main>

      {/* Surrender Confirmation Modal */}
      {confirmSurrenderOpen && onForfeit && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar rendición"
          data-testid="versus-surrender-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/80 px-4"
        >
          <div className="rpg-panel max-w-md border-[#E15759] bg-[#151B32] p-5 text-center">
            <h2 className="font-pixel-title text-sm text-[#F2ACA6]">
              ¿SEGURO QUE QUIERES RENDIRTE?
            </h2>
            <p className="mt-2.5 font-pixel-body text-sm text-[#D8CCB6]">
              Si confirmas la rendición, quedarás eliminado de esta partida de inmediato.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                data-testid="versus-surrender-cancel-btn"
                onClick={() => setConfirmSurrenderOpen(false)}
                className="rpg-btn rpg-btn-slate min-h-[44px] px-4 py-2 font-pixel-title text-xs"
              >
                CANCELAR
              </button>
              <button
                type="button"
                data-testid="versus-surrender-confirm-btn"
                onClick={() => {
                  setConfirmSurrenderOpen(false);
                  onForfeit();
                }}
                className="rpg-btn rpg-btn-red min-h-[44px] px-4 py-2 font-pixel-title text-xs"
              >
                SÍ, RENDIRSE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Exit Confirmation Modal -> redirects to main menu */}
      {confirmExitOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar salida al menú"
          data-testid="versus-exit-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/80 px-4"
        >
          <div className="rpg-panel max-w-md border-[#E15759] bg-[#151B32] p-5 text-center">
            <h2 className="font-pixel-title text-sm text-[#F2ACA6]">
              ¿SALIR AL MENÚ PRINCIPAL?
            </h2>
            <p className="mt-2.5 font-pixel-body text-sm text-[#D8CCB6]">
              Si sales ahora, te dirigiremos al menú principal y abandonarás la partida actual.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                data-testid="versus-exit-cancel-btn"
                onClick={() => setConfirmExitOpen(false)}
                className="rpg-btn rpg-btn-slate min-h-[44px] px-4 py-2 font-pixel-title text-xs"
              >
                CANCELAR
              </button>
              <button
                type="button"
                data-testid="versus-exit-confirm-btn"
                onClick={() => {
                  setConfirmExitOpen(false);
                  if (isLocalEliminatedOrSpectator) {
                    onSpectateLeave();
                  } else {
                    onLeaveRoom();
                  }
                }}
                className="rpg-btn rpg-btn-red min-h-[44px] px-4 py-2 font-pixel-title text-xs"
              >
                SÍ, IR AL MENÚ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
