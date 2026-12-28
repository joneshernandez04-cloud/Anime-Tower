import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AvatarAnimationName } from '../../game/avatarCatalog';
import type {
  CapitanOtakuActionPayload,
  CapitanOtakuPlayerPublicView,
  CapitanOtakuPublicState,
  CapitanOtakuRoundOutcomePublic,
  CapitanOtakuRoundRolePublic,
} from '../../game/roomTypes';
import { PixelIcon } from '../../pixel/PixelIcons';
import { AvatarSprite } from '../AvatarSprite';
import { PixelUiIcon } from '../ui/PixelUiIcon';
import {
  PixelCaptainHatSvg,
  PixelHorizonLayer,
  PixelLifeBuoySprite,
  PixelOceanBackLayer,
  PixelOceanWavesLayer,
  PixelShipSprite,
  PixelSinkBubbles,
  PixelSkyLayer,
  PixelSplashSprite,
} from './CapitanOtakuPixelScene';

export interface CapitanOtakuFeedback {
  id: number;
  kind: 'accepted' | 'rejected';
  message: string;
}

export interface CapitanOtakuArenaViewProps {
  roomCode: string;
  state: CapitanOtakuPublicState;
  localPlayerId: string | null;
  clockOffsetMs: number;
  isReconnecting?: boolean;
  feedback?: CapitanOtakuFeedback | null;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onSendAction: (turnSeq: number, action: CapitanOtakuActionPayload) => void;
  onContinue?: (roundNumber: number) => void;
  onSync: () => void;
  onLeaveRoom: () => void;
  headerChatSlot?: React.ReactNode;
}

const ROLE_LABELS: Record<CapitanOtakuRoundRolePublic, string> = {
  pending: 'PEND.',
  captain: 'CAPITÁN',
  crew: 'TRIPUL.',
  desert: 'DESERTOR',
  timeout: 'TIMEOUT',
  left: 'FUERA',
};

const ROLE_STYLES: Record<CapitanOtakuRoundRolePublic, string> = {
  pending: 'border-[#5A6C8F] bg-[#101A2E]/95 text-[#D8CCB6]',
  captain: 'border-[#F0C66A] bg-[#3B2A0E]/95 text-[#F0C66A]',
  crew: 'border-[#2DD4BF] bg-[#0B2D33]/95 text-[#77D8D5]',
  desert: 'border-[#F0625D] bg-[#3B1218]/95 text-[#FCA5A5]',
  timeout: 'border-[#64748B] bg-[#1E293B]/95 text-[#CBD5E1]',
  left: 'border-[#475569] bg-[#0F172A]/90 text-[#94A8C0] opacity-75',
};

const STANDARD_TURN_MS = 15_000;
const REVEAL_DEFAULT_MS = 10_000;
const CAMERA_PAN_DURATION_MS = 640;

interface ShipStageSnapshot {
  readonly key: string;
  readonly roundNumber: number;
  readonly revealGeneration: number;
  readonly isReveal: boolean;
  readonly isSinking: boolean;
  readonly revealOutcome: CapitanOtakuRoundOutcomePublic | null;
  readonly currentCaptainId: string | null;
  readonly turnPlayerId: string | null;
  readonly players: readonly CapitanOtakuPlayerPublicView[];
  readonly settledDesertIds: readonly string[];
  readonly pointsDeltaByPlayerId: Readonly<Record<string, number>> | null;
  readonly rolesByPlayerId: Readonly<Record<string, CapitanOtakuRoundRolePublic>> | null;
}

function getDeckPositions(count: number): number[] {
  if (count <= 1) return [50];
  if (count === 2) return [34, 66];
  if (count === 3) return [30, 50, 70];
  return [28, 42, 58, 72];
}

/** Sombrero pixel-art sencillo e icónico del Capitán (SVG `crispEdges`) */
export const CaptainHatSprite: React.FC<{ className?: string }> = ({ className }) => (
  <PixelCaptainHatSvg className={className} />
);

export const CapitanOtakuArenaView: React.FC<CapitanOtakuArenaViewProps> = ({
  roomCode,
  state,
  localPlayerId,
  clockOffsetMs,
  isReconnecting = false,
  feedback = null,
  soundEnabled,
  onToggleSound,
  onSendAction,
  onContinue,
  onSync,
  onLeaveRoom,
  headerChatSlot,
}) => {
  const [bidInput, setBidInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [pendingActionKey, setPendingActionKey] = useState<string | null>(null);
  const [pendingContinueKey, setPendingContinueKey] = useState<string | null>(null);
  const [mobileScoreboardOpen, setMobileScoreboardOpen] = useState(false);
  const [remainingMs, setRemainingMs] = useState<number>(
    state.turnDurationMs > 0 ? state.turnDurationMs : STANDARD_TURN_MS
  );
  const [revealRemainingMs, setRevealRemainingMs] = useState<number>(() => {
    if (state.phase !== 'round_reveal' || state.revealEndsAtMs === null) return 0;
    return Math.max(0, state.revealEndsAtMs - (Date.now() + clockOffsetMs));
  });

  // Seguimiento de deserciones por ronda (solo anima transición REAL a `desert`, una vez por ronda y jugador)
  const seededDesertRef = useRef<boolean>(false);
  const prevRoundRef = useRef<number>(state.roundNumber);
  const prevPhaseRef = useRef<CapitanOtakuPublicState['phase']>(state.phase);
  const lastPannedRoundRef = useRef<number>(state.roundNumber);
  const prevSnapshotRef = useRef<ShipStageSnapshot | null>(null);
  const cameraPanTimerRef = useRef<number | null>(null);
  const prevRolesRef = useRef<Map<string, CapitanOtakuRoundRolePublic>>(new Map());
  const desertTimersRef = useRef<Map<string, number>>(new Map());
  const [animatingDeserts, setAnimatingDeserts] = useState<string[]>([]);
  const [driftingDeserts, setDriftingDeserts] = useState<string[]>([]);
  const [settledDeserts, setSettledDeserts] = useState<string[]>(() =>
    state.players
      .filter((p) => p.roundRole === 'desert')
      .map((p) => `${state.roundNumber}:${p.id}`)
  );
  const [outgoingPanStage, setOutgoingPanStage] = useState<ShipStageSnapshot | null>(null);

  // Limpiar timers de deserción y paneo al desmontar
  useEffect(() => {
    const timers = desertTimersRef.current;
    return () => {
      for (const id of timers.values()) {
        window.clearTimeout(id);
      }
      timers.clear();
      if (cameraPanTimerRef.current !== null) {
        window.clearTimeout(cameraPanTimerRef.current);
        cameraPanTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const timers = desertTimersRef.current;
    const prevRound = prevRoundRef.current;
    const prevPhase = prevPhaseRef.current;

    // Al iniciar nueva ronda, disparar paneo rápido hacia la derecha si veníamos de una ronda terminada
    if (prevRound !== state.roundNumber) {
      const canPanRight =
        state.roundNumber > prevRound &&
        prevRound >= 1 &&
        (prevPhase === 'round_reveal' || prevPhase === 'scoring' || prevPhase === 'next_round') &&
        state.phase === 'betting' &&
        lastPannedRoundRef.current < state.roundNumber;

      if (canPanRight && prevSnapshotRef.current) {
        lastPannedRoundRef.current = state.roundNumber;
        setOutgoingPanStage(prevSnapshotRef.current);
        if (cameraPanTimerRef.current !== null) {
          window.clearTimeout(cameraPanTimerRef.current);
        }
        cameraPanTimerRef.current = window.setTimeout(() => {
          cameraPanTimerRef.current = null;
          setOutgoingPanStage(null);
        }, CAMERA_PAN_DURATION_MS);
      } else {
        lastPannedRoundRef.current = Math.max(lastPannedRoundRef.current, state.roundNumber);
        setOutgoingPanStage(null);
      }

      for (const id of timers.values()) {
        window.clearTimeout(id);
      }
      timers.clear();
      prevRoundRef.current = state.roundNumber;
      prevPhaseRef.current = state.phase;
      prevRolesRef.current = new Map(state.players.map((p) => [p.id, p.roundRole]));
      setAnimatingDeserts([]);
      setDriftingDeserts([]);
      setSettledDeserts(
        state.players
          .filter((p) => p.roundRole === 'desert')
          .map((p) => `${state.roundNumber}:${p.id}`)
      );
      seededDesertRef.current = true;
      return;
    }

    prevPhaseRef.current = state.phase;

    // Primer montaje (p. ej. reconexión): sembrar roles existentes SIN reproducir animaciones antiguas
    if (!seededDesertRef.current) {
      prevRolesRef.current = new Map(state.players.map((p) => [p.id, p.roundRole]));
      setSettledDeserts(
        state.players
          .filter((p) => p.roundRole === 'desert')
          .map((p) => `${state.roundNumber}:${p.id}`)
      );
      seededDesertRef.current = true;
      return;
    }

    const newlyDeserted: string[] = [];
    for (const p of state.players) {
      const prevRole = prevRolesRef.current.get(p.id);
      if (prevRole !== 'desert' && p.roundRole === 'desert') {
        const key = `${state.roundNumber}:${p.id}`;
        if (!timers.has(key)) {
          newlyDeserted.push(key);
        }
      }
    }
    prevRolesRef.current = new Map(state.players.map((p) => [p.id, p.roundRole]));

    if (newlyDeserted.length === 0) return;

    setAnimatingDeserts((prev) => Array.from(new Set([...prev, ...newlyDeserted])));
    for (const key of newlyDeserted) {
      const tid = window.setTimeout(() => {
        timers.delete(key);
        setAnimatingDeserts((prev) => prev.filter((k) => k !== key));
        setDriftingDeserts((prev) => (prev.includes(key) ? prev : [...prev, key]));
        setSettledDeserts((prev) => (prev.includes(key) ? prev : [...prev, key]));
      }, 920);
      timers.set(key, tid);
    }
  }, [state.roundNumber, state.phase, state.players]);

  // Reiniciar bloqueo optimista y errores al avanzar de turno o recibir respuesta del servidor
  useEffect(() => {
    setPendingActionKey(null);
    setLocalError(null);
  }, [state.turnSeq, state.roundNumber, state.phase, feedback?.id]);

  // Reiniciar estado de envío de Continuar al cambiar de revelación o ante error recuperable
  useEffect(() => {
    setPendingContinueKey(null);
  }, [state.phase, state.roundNumber, state.revealGeneration, feedback?.id]);

  // Contador visual basado exclusivamente en tiempo autoritativo del servidor (turno de apuestas)
  useEffect(() => {
    if (state.phase !== 'betting' || state.turnEndsAtMs === null) {
      setRemainingMs(0);
      return;
    }
    const update = () => {
      const serverNowApprox = Date.now() + clockOffsetMs;
      const left = Math.max(0, state.turnEndsAtMs! - serverNowApprox);
      setRemainingMs(left);
    };
    update();
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [state.phase, state.turnEndsAtMs, state.turnSeq, clockOffsetMs]);

  // Cuenta atrás de revelación (10s autoritativo, NO se reinicia con updates de room:state ni reconexión)
  useEffect(() => {
    if (state.phase !== 'round_reveal' || state.revealEndsAtMs === null) {
      setRevealRemainingMs(0);
      return;
    }
    const deadlineMs = state.revealEndsAtMs;
    const update = () => {
      const serverNowApprox = Date.now() + clockOffsetMs;
      setRevealRemainingMs(Math.max(0, deadlineMs - serverNowApprox));
    };
    update();
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [state.phase, state.revealGeneration, state.revealEndsAtMs, clockOffsetMs]);

  const localPlayer = useMemo(
    () => state.players.find((p) => p.id === localPlayerId) ?? null,
    [state.players, localPlayerId]
  );

  const currentCaptain = useMemo(
    () => state.players.find((p) => p.id === state.currentCaptainId) ?? null,
    [state.players, state.currentCaptainId]
  );

  const activeTurnPlayer = useMemo(
    () => state.players.find((p) => p.id === state.turnPlayerId) ?? null,
    [state.players, state.turnPlayerId]
  );

  const isMyTurn =
    state.phase === 'betting' &&
    Boolean(localPlayer) &&
    state.turnPlayerId === localPlayer?.id &&
    localPlayer?.roundRole === 'pending' &&
    !localPlayer?.leftMatch;

  const turnDurationMs =
    state.turnDurationMs > 0 ? state.turnDurationMs : STANDARD_TURN_MS;
  const timerSegments = Math.max(1, Math.round(turnDurationMs / 1000));
  const isReveal = state.phase === 'round_reveal' || state.phase === 'scoring';
  const revealOutcome = state.reveal?.outcome ?? null;
  const remainingSec = Math.ceil(remainingMs / 1000);
  const activeSegments = Math.ceil((remainingMs / turnDurationMs) * timerSegments);
  const isUrgent = state.phase === 'betting' && remainingSec <= 4;

  const handleRaiseBid = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMyTurn || pendingActionKey) return;
    const normalized = bidInput.trim().replace(',', '.');
    if (!/^\d+(?:\.\d{1,6})?$/.test(normalized)) {
      setLocalError('Número positivo (máx. 6 decimales).');
      return;
    }
    setLocalError(null);
    setPendingActionKey(`bid:${state.turnSeq}`);
    onSendAction(state.turnSeq, { kind: 'raiseBid', bid: normalized });
    setBidInput('');
  };

  const handleRoleAction = (kind: 'joinCrew' | 'desert') => {
    if (!isMyTurn || pendingActionKey || !state.currentCaptainId) return;
    setLocalError(null);
    setPendingActionKey(`${kind}:${state.turnSeq}`);
    onSendAction(state.turnSeq, { kind });
  };

  const revealKey = `${state.roundNumber}:${state.revealGeneration}`;
  const isContinueRequired =
    state.phase === 'round_reveal' &&
    Boolean(localPlayerId) &&
    state.revealRequiredPlayerIds.includes(localPlayerId!);
  const hasConfirmedContinue =
    state.phase === 'round_reveal' &&
    Boolean(localPlayerId) &&
    state.revealContinuePlayerIds.includes(localPlayerId!);
  const isContinueSending =
    !hasConfirmedContinue && pendingContinueKey === revealKey;
  const continueReadyCount = state.revealContinuePlayerIds.length;
  const continueTotalCount = state.revealRequiredPlayerIds.length;
  const revealRemainingSec =
    state.phase === 'round_reveal' && state.revealEndsAtMs !== null
      ? Math.ceil((revealRemainingMs > 0 ? revealRemainingMs : Math.max(0, Math.min(REVEAL_DEFAULT_MS, state.revealEndsAtMs - (Date.now() + clockOffsetMs)))) / 1000)
      : 0;

  const handleContinueClick = () => {
    if (
      state.phase !== 'round_reveal' ||
      !isContinueRequired ||
      hasConfirmedContinue ||
      isContinueSending ||
      !onContinue
    ) {
      return;
    }
    setPendingContinueKey(revealKey);
    onContinue(state.roundNumber);
  };

  // Participantes activos en cubierta (excluye únicamente `leftMatch`; desconexión temporal permanece a bordo)
  const activeDeckPlayers = useMemo(
    () => state.players.filter((p) => !p.leftMatch),
    [state.players]
  );

  // Clasificación en vivo desde el estado autoritativo (sin duplicados por `id`, ordenada por puntos DESC -> asiento ASC)
  const scoreboardRows = useMemo(() => {
    const byId = new Map<string, (typeof state.players)[number]>();
    for (const p of state.players) {
      byId.set(p.id, p);
    }
    return Array.from(byId.values()).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.seatIndex - b.seatIndex;
    });
  }, [state.players]);

  const renderScoreboardTable = (options: { id?: string; compactClose?: boolean; testId: string }) => (
    <aside
      id={options.id}
      data-testid={options.testId}
      aria-label="Tabla de puntuaciones"
      className="border-2 border-[#394D70] bg-[#0B1222]/92 p-2 shadow-[0_0_0_2px_#080B16,4px_4px_0_rgba(0,0,0,0.68)]"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-[#243452] pb-1">
        <span className="font-pixel-title text-[10px] tracking-wider text-[#F0C66A]">
          PUNTOS
        </span>
        {options.compactClose && (
          <button
            type="button"
            data-testid="captain-scoreboard-close-btn"
            aria-label="Cerrar puntuaciones"
            onClick={() => setMobileScoreboardOpen(false)}
            className="border border-[#526A92] bg-[#151B32] px-1.5 py-0.5 font-pixel-body text-[10px] leading-none text-[#F7F2E7] hover:border-[#F0C66A]"
          >
            Cerrar
          </button>
        )}
      </div>

      <ul className="space-y-1">
        {scoreboardRows.map((p) => {
          const isMe = p.id === localPlayerId;
          const isCaptain = !p.leftMatch && p.id === state.currentCaptainId;
          const effectiveRole =
            isReveal && state.reveal?.rolesByPlayerId[p.id]
              ? state.reveal.rolesByPlayerId[p.id]
              : p.roundRole;
          const statusLabel = p.leftMatch
            ? 'Salió'
            : isCaptain
              ? 'Capitán'
              : effectiveRole === 'desert'
                ? 'Desertor'
                : effectiveRole === 'crew'
                  ? 'Trip.'
                  : 'Pend.';
          const statusColor = p.leftMatch
            ? 'text-[#94A8C0]'
            : isCaptain
              ? 'text-[#F0C66A]'
              : effectiveRole === 'desert'
                ? 'text-[#F2ACA6]'
                : effectiveRole === 'crew'
                  ? 'text-[#77D8D5]'
                  : 'text-[#C4D0E5]';

          return (
            <li
              key={p.id}
              data-testid={`${options.testId}-row-${p.id}`}
              className={`flex items-center justify-between gap-2 border px-1.5 py-1 ${
                isCaptain
                  ? 'border-[#F0C66A]/80 bg-[#23203A]/90'
                  : isMe
                    ? 'border-[#77D8D5]/70 bg-[#102236]/85'
                    : 'border-[#243452] bg-[#0F172A]/75'
              }`}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <div className="flex h-6 w-6 shrink-0 items-end justify-center overflow-hidden bg-[#101B33]">
                  <AvatarSprite
                    avatarId={p.avatarId}
                    animation="idle"
                    trimHeadroom
                    size={24}
                  />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-pixel-body text-[11px] font-bold leading-tight text-[#FFFDF7]">
                    {p.name}
                    {isMe ? ' (Tú)' : ''}
                  </p>
                  <p
                    data-testid={`${options.testId}-role-${p.id}`}
                    className={`font-pixel-body text-[9px] font-bold leading-none ${statusColor}`}
                  >
                    {statusLabel}
                  </p>
                </div>
              </div>
              <span
                data-testid={`${options.testId}-score-${p.id}`}
                className={`captain-num shrink-0 text-[10px] leading-none ${
                  p.score < 0 ? 'text-[#F2ACA6]' : 'text-[#F0C66A]'
                }`}
              >
                {p.score}
              </span>
            </li>
          );
        })}
      </ul>
    </aside>
  );

  // Instantánea local de presentación de la escena actual (para conservarla como escena saliente en el paneo de Lote 5)
  const currentStageSnapshot: ShipStageSnapshot = useMemo(
    () => ({
      key: `r${state.roundNumber}-g${state.revealGeneration}-${state.phase}`,
      roundNumber: state.roundNumber,
      revealGeneration: state.revealGeneration,
      isReveal,
      isSinking: isReveal && revealOutcome === 'sink',
      revealOutcome,
      currentCaptainId: state.currentCaptainId,
      turnPlayerId: state.phase === 'betting' ? state.turnPlayerId : null,
      players: activeDeckPlayers.map((p) => ({ ...p })),
      settledDesertIds: state.players
        .filter((p) => {
          const role =
            isReveal && state.reveal?.rolesByPlayerId[p.id]
              ? state.reveal.rolesByPlayerId[p.id]
              : p.roundRole;
          return role === 'desert';
        })
        .map((p) => p.id),
      pointsDeltaByPlayerId:
        isReveal && state.reveal ? { ...state.reveal.pointsDeltaByPlayerId } : null,
      rolesByPlayerId:
        isReveal && state.reveal ? { ...state.reveal.rolesByPlayerId } : null,
    }),
    [
      state.roundNumber,
      state.revealGeneration,
      state.phase,
      state.currentCaptainId,
      state.turnPlayerId,
      state.players,
      state.reveal,
      isReveal,
      revealOutcome,
      activeDeckPlayers,
    ]
  );

  useEffect(() => {
    prevSnapshotRef.current = currentStageSnapshot;
  }, [currentStageSnapshot]);

  // Render reutilizable del grupo barco + tripulación (sirve tanto para escena entrante como saliente en paneo)
  const renderShipStage = (
    stage: ShipStageSnapshot,
    options: { isOutgoing: boolean }
  ) => {
    const positions = getDeckPositions(stage.players.length);
    const shipMotionClass = options.isOutgoing
      ? stage.isSinking
        ? 'translate-y-[14%] rotate-[5deg]'
        : 'captain-pixel-bob'
      : stage.isSinking
        ? 'captain-ship-sink'
        : 'captain-pixel-bob';

    return (
      <div
        data-testid={options.isOutgoing ? 'captain-outgoing-stage' : 'captain-incoming-stage'}
        className="relative h-full w-full shrink-0"
      >
        <div
          data-testid={options.isOutgoing ? 'captain-outgoing-ship-group' : 'captain-ship-group'}
          data-ship-state={stage.isSinking ? 'sinking' : 'floating'}
          className={`absolute inset-0 z-[3] origin-[50%_82%] ${shipMotionClass}`}
        >
          <PixelShipSprite />

          {stage.players.map((player, index) => {
            const effectiveRole: CapitanOtakuRoundRolePublic =
              stage.isReveal && stage.rolesByPlayerId?.[player.id]
                ? stage.rolesByPlayerId[player.id]
                : player.roundRole;
            const desertKey = `${stage.roundNumber}:${player.id}`;
            const isDesertAnimating =
              !options.isOutgoing && animatingDeserts.includes(desertKey);
            const isDesertSettled = options.isOutgoing
              ? stage.settledDesertIds.includes(player.id)
              : effectiveRole === 'desert' &&
                !isDesertAnimating &&
                settledDeserts.includes(desertKey);

            if (isDesertSettled) {
              return null;
            }

            const isCaptain =
              stage.currentCaptainId === player.id && stage.revealOutcome !== 'void';
            const isActiveTurn =
              !options.isOutgoing &&
              !stage.isReveal &&
              stage.turnPlayerId === player.id;
            const delta = stage.isReveal
              ? stage.pointsDeltaByPlayerId?.[player.id] ?? 0
              : null;
            const leftPct = positions[index] ?? 50;
            const jumpSide: 'left' | 'right' = leftPct < 50 ? 'left' : 'right';
            const bidLabel = player.lastBidCanonical
              ? player.lastBidCanonical
              : ROLE_LABELS[effectiveRole];

            const isResolvedCrewOrCaptain =
              effectiveRole === 'captain' || effectiveRole === 'crew';
            const avatarAnimation: AvatarAnimationName =
              stage.isReveal && stage.revealOutcome === 'survive' && isResolvedCrewOrCaptain
                ? 'victory'
                : stage.isReveal && stage.revealOutcome === 'sink' && isResolvedCrewOrCaptain
                  ? 'defeat'
                  : 'idle';
            const avatarResetKey = stage.isReveal
              ? `rev-${stage.roundNumber}-${stage.revealGeneration}-${avatarAnimation}`
              : `r-${stage.roundNumber}-${avatarAnimation}`;

            return (
              <React.Fragment key={player.id}>
                <div
                  data-testid={
                    options.isOutgoing
                      ? `captain-outgoing-player-${player.id}`
                      : `captain-player-${player.id}`
                  }
                  data-desert-animating={isDesertAnimating ? 'true' : undefined}
                  data-avatar-state={avatarAnimation}
                  style={{ left: `${leftPct}%`, bottom: '32.2%' }}
                  className={`pointer-events-none absolute flex flex-col items-center ${
                    isDesertAnimating
                      ? jumpSide === 'left'
                        ? 'captain-desert-jump-left'
                        : 'captain-desert-jump-right'
                      : '-translate-x-1/2'
                  }`}
                >
                  {delta !== null && !isDesertAnimating && (
                    <span
                      data-testid={options.isOutgoing ? undefined : `captain-delta-${player.id}`}
                      className={`captain-num mb-0.5 border-2 px-1.5 py-0.5 text-[10px] leading-none sm:text-[11px] ${
                        delta > 0
                          ? 'border-[#77D8D5] bg-[#182C2D] text-[#77D8D5]'
                          : delta < 0
                            ? 'border-[#D87872] bg-[#2B1A28] text-[#F2ACA6]'
                            : 'border-[#526A92] bg-[#101426] text-[#C4D0E5]'
                      }`}
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </span>
                  )}

                  {isActiveTurn && !isDesertAnimating && (
                    <span
                      data-testid={`captain-turn-marker-${player.id}`}
                      aria-label="Turno activo"
                      className="mb-0.5 inline-flex items-center justify-center border border-[#080B16] bg-[#0B1222]/92 px-1.5 py-0.5 font-pixel-hud text-[11px] font-bold leading-none text-[#77D8D5] shadow-[0_2px_0_#080B16]"
                    >
                      ▼
                    </span>
                  )}

                  <div
                    className={`mb-0.5 flex flex-col items-center border-2 px-1 py-0.5 shadow-[0_2px_0_#080B16] sm:mb-1 sm:px-2 ${
                      isCaptain
                        ? 'border-[#F0C66A] bg-[#23203A]'
                        : isActiveTurn
                          ? 'border-[#77D8D5] bg-[#15263D]'
                          : 'border-[#526A92] bg-[#101426]'
                    }`}
                  >
                    <span className="max-w-[52px] truncate font-pixel-body text-[8px] font-bold leading-tight text-[#FFFDF7] sm:max-w-[108px] sm:text-xs">
                      {player.name}
                    </span>
                    <div className="mt-0.5 flex items-center gap-0.5 sm:gap-1.5">
                      <span
                        data-testid={options.isOutgoing ? undefined : `captain-bid-${player.id}`}
                        className={`border px-1 py-0.5 leading-none ${
                          player.lastBidCanonical !== null && effectiveRole !== 'desert'
                            ? 'captain-num text-[7px] sm:text-[9px]'
                            : 'font-pixel-body text-[7px] font-bold sm:text-[10px]'
                        } ${ROLE_STYLES[effectiveRole]}`}
                      >
                        {bidLabel}
                      </span>
                      <span
                        data-testid={options.isOutgoing ? undefined : `captain-score-${player.id}`}
                        className={`captain-num text-[7px] leading-none sm:text-[9px] ${
                          player.score < 0 ? 'text-[#F2ACA6]' : 'text-[#F0C66A]'
                        }`}
                      >
                        {player.score}p
                      </span>
                    </div>
                  </div>

                  <div className="relative flex flex-col items-center">
                    {isCaptain && (
                      <div
                        data-testid={options.isOutgoing ? undefined : `captain-hat-owner-${player.id}`}
                        className={`relative z-10 ${
                          avatarAnimation === 'victory'
                            ? '-mb-[2px] sm:-mb-[6px]'
                            : '-mb-[17px] sm:-mb-[32px]'
                        }`}
                      >
                        <CaptainHatSprite className="h-[16px] w-[32px] sm:h-[22px] sm:w-[44px]" />
                      </div>
                    )}

                    <div className="relative z-[2] hidden items-end justify-center leading-none sm:flex">
                      <AvatarSprite
                        avatarId={player.avatarId}
                        animation={avatarAnimation}
                        resetKey={avatarResetKey}
                        allowReducedMotionPlayback
                        paused={options.isOutgoing}
                        size={84}
                      />
                    </div>
                    <div className="relative z-[2] flex items-end justify-center leading-none sm:hidden">
                      <AvatarSprite
                        avatarId={player.avatarId}
                        animation={avatarAnimation}
                        resetKey={avatarResetKey}
                        allowReducedMotionPlayback
                        paused={options.isOutgoing}
                        size={44}
                      />
                    </div>

                    {!isDesertAnimating && (
                      <div className="-mt-1.5 h-1.5 w-8 bg-[#080B16]/55 sm:-mt-2 sm:h-1.5 sm:w-14" />
                    )}
                  </div>
                </div>

                {isDesertAnimating && (
                  <PixelSplashSprite leftPct={leftPct} side={jumpSide} />
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Olas frontales del escenario + Desertores flotando en salvavidas amarillos (fuera del grupo barco) + burbujas */}
        <div className="absolute inset-0 z-[4]">
          <PixelOceanWavesLayer isSinking={stage.isSinking} />
        </div>

        {/* Capa independiente de agua para Desertores en salvavidas amarillo (siguen visibles y se desplazan hacia la izquierda) */}
        <div
          data-testid={options.isOutgoing ? undefined : 'captain-desert-water-layer'}
          className="pointer-events-none absolute inset-0 z-[5]"
        >
          {(() => {
            const floatingDeserters = stage.players.filter((player) => {
              const effectiveRole: CapitanOtakuRoundRolePublic =
                stage.isReveal && stage.rolesByPlayerId?.[player.id]
                  ? stage.rolesByPlayerId[player.id]
                  : player.roundRole;
              const desertKey = `${stage.roundNumber}:${player.id}`;
              const isDesertAnimating =
                !options.isOutgoing && animatingDeserts.includes(desertKey);
              return options.isOutgoing
                ? stage.settledDesertIds.includes(player.id)
                : effectiveRole === 'desert' &&
                  !isDesertAnimating &&
                  settledDeserts.includes(desertKey);
            });

            return floatingDeserters.map((player, dIdx) => {
              const desertKey = `${stage.roundNumber}:${player.id}`;
              const shouldDrift =
                !options.isOutgoing && driftingDeserts.includes(desertKey);
              const seatIdx = stage.players.findIndex((p) => p.id === player.id);
              const originPct = positions[seatIdx >= 0 ? seatIdx : 0] ?? 50;
              // Posiciones deterministas en el agua frontal izquierda (sin solaparse entre 1..4 Desertores y despejadas de bordes)
              const targetLeftPct = 13 + dIdx * 10.5;
              const targetBottomPct = 7.8 + (dIdx % 2) * 4.2;
              const startShiftPx = Math.round(Math.max(40, (originPct - targetLeftPct) * 6));
              const delta = stage.isReveal
                ? stage.pointsDeltaByPlayerId?.[player.id] ?? 0
                : null;

              return (
                <div
                  key={`buoy-${player.id}`}
                  data-testid={
                    options.isOutgoing
                      ? `captain-outgoing-buoy-${player.id}`
                      : `captain-desert-buoy-${player.id}`
                  }
                  data-buoy-drift={shouldDrift ? 'true' : 'false'}
                  style={
                    {
                      left: `${targetLeftPct}%`,
                      bottom: `${targetBottomPct}%`,
                      '--buoy-start-dx': `${startShiftPx}px`,
                    } as React.CSSProperties
                  }
                  className={`absolute flex -translate-x-1/2 flex-col items-center ${
                    shouldDrift ? 'captain-buoy-drift' : ''
                  }`}
                >
                  <div
                    style={{ animationDelay: `${(dIdx % 4) * 0.35}s` }}
                    className="captain-buoy-bob flex flex-col items-center"
                  >
                    {delta !== null && (
                      <span
                        data-testid={options.isOutgoing ? undefined : `captain-delta-${player.id}`}
                        className={`captain-num mb-0.5 border-2 px-1 py-0.5 text-[8px] leading-none sm:text-[10px] ${
                          delta > 0
                            ? 'border-[#77D8D5] bg-[#182C2D] text-[#77D8D5]'
                            : delta < 0
                              ? 'border-[#D87872] bg-[#2B1A28] text-[#F2ACA6]'
                              : 'border-[#526A92] bg-[#101426] text-[#C4D0E5]'
                        }`}
                      >
                        {delta > 0 ? `+${delta}` : delta}
                      </span>
                    )}

                    <div className="mb-0.5 flex flex-col items-center border border-[#F0625D] bg-[#2B1218]/95 px-1 py-0.5 shadow-[0_2px_0_#080B16] sm:px-1.5">
                      <span className="max-w-[46px] truncate font-pixel-body text-[7px] font-bold leading-tight text-[#FFFDF7] sm:max-w-[82px] sm:text-[10px]">
                        {player.name}
                      </span>
                      <span className="font-pixel-body text-[6px] font-bold leading-none text-[#FCA5A5] sm:text-[9px]">
                        DESERTOR
                      </span>
                    </div>

                    {/* Composición avatar sentado DENTRO del salvavidas amarillo */}
                    <div className="relative flex h-[38px] w-[42px] items-end justify-center sm:h-[58px] sm:w-[66px]">
                      <div className="absolute inset-x-0 bottom-0 z-[1] flex justify-center">
                        <PixelLifeBuoySprite
                          half="back"
                          className="h-[19px] w-[38px] sm:h-[29px] sm:w-[58px]"
                        />
                      </div>
                      <div className="relative z-[2] mb-1 hidden items-end justify-center leading-none sm:flex">
                        <AvatarSprite
                          avatarId={player.avatarId}
                          animation="idle"
                          allowReducedMotionPlayback
                          paused={options.isOutgoing}
                          size={48}
                        />
                      </div>
                      <div className="relative z-[2] mb-0.5 flex items-end justify-center leading-none sm:hidden">
                        <AvatarSprite
                          avatarId={player.avatarId}
                          animation="idle"
                          allowReducedMotionPlayback
                          paused={options.isOutgoing}
                          size={30}
                        />
                      </div>
                      <div className="absolute inset-x-0 bottom-0 z-[3] flex justify-center">
                        <PixelLifeBuoySprite
                          half="front"
                          className="h-[19px] w-[38px] sm:h-[29px] sm:w-[58px]"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            });
          })()}
        </div>

        {stage.isSinking && <PixelSinkBubbles />}
      </div>
    );
  };

  return (
    <div
      data-testid="capitan-otaku-arena"
      className="fixed inset-0 h-dvh w-screen overflow-hidden bg-[#112242] text-[#F2E8D5]"
    >
      {/* Escenario modular 16-bit en capas independientes (paleta exacta de sunny_backdrop.png / sunny_tower.png):
          1. Cielo (estático)
          2. Horizonte / islas lejanas (estático)
          3. Agua de fondo (loop independiente)
          4. Track horizontal de cámara (Lote 5): escena saliente a la izquierda -> escena entrante intacta a la derecha
          5. Olas frontales + burbujas en cada escenario */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#102340]">
        <div className="absolute inset-x-0 top-0 h-1/2 bg-[#112242]" />
        <div className="absolute inset-x-0 bottom-0 h-1/3 bg-[#102340]" />

        <div className="absolute bottom-6 left-1/2 aspect-[16/9] w-[112vw] -translate-x-1/2 overflow-hidden md:bottom-0 md:h-[max(100dvh,calc(100vw*9/16))] md:w-[max(100vw,calc(100dvh*16/9))] md:aspect-auto">
          {/* Capa 1: Cielo estático */}
          <div className="absolute inset-0 z-0">
            <PixelSkyLayer />
          </div>

          {/* Capa 2: Horizonte e islas lejanas (estática) */}
          <div className="absolute inset-0 z-[1]">
            <PixelHorizonLayer />
          </div>

          {/* Capa 3: Agua de fondo independiente */}
          <div className="absolute inset-0 z-[2]">
            <PixelOceanBackLayer />
          </div>

          {/* Capa 4 + 5: Track de cámara horizontal (100% fijo salvo paneo rápido hacia la derecha al cambiar de ronda) */}
          {outgoingPanStage ? (
            <div
              key={`pan-r${state.roundNumber}`}
              data-testid="captain-camera-track"
              data-panning="true"
              className="captain-camera-pan absolute inset-y-0 left-0 z-[3] flex h-full w-[200%]"
            >
              <div className="h-full w-1/2 shrink-0">
                {renderShipStage(outgoingPanStage, { isOutgoing: true })}
              </div>
              <div className="h-full w-1/2 shrink-0">
                {renderShipStage(currentStageSnapshot, { isOutgoing: false })}
              </div>
            </div>
          ) : (
            <div
              data-testid="captain-camera-track"
              data-panning="false"
              className="absolute inset-0 z-[3]"
            >
              {renderShipStage(currentStageSnapshot, { isOutgoing: false })}
            </div>
          )}
        </div>
      </div>

      {/* Barra superior integrada pixel-art estilo ANIME TOWER */}
      <header className="relative z-20 flex flex-wrap items-center justify-between gap-1.5 border-b-2 border-[#394D70] bg-[#101426] px-2.5 py-1 sm:gap-2 sm:px-4 sm:py-1.5">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <PixelIcon name="flag" size={16} />
          <span className="font-pixel-title text-[10px] text-[#F0C66A] sm:text-xs">
            CAPITÁN OTAKU
          </span>
          <span className="inline-flex h-7 items-center justify-center border border-[#5A6C8F] bg-[#131F38] px-2 font-pixel-hud text-[11px] leading-none text-[#77D8D5] sm:text-xs">
            {roomCode}
          </span>
          <span
            data-testid="captain-round-indicator"
            className="inline-flex h-7 items-center justify-center gap-1 border border-[#F0C66A]/70 bg-[#2A200D] px-2 font-pixel-hud text-[11px] leading-none text-[#F0C66A] sm:text-xs"
          >
            {state.winMode === 'points' && state.targetScore ? (
              <>
                META {state.targetScore} PTS · R{state.roundNumber}
              </>
            ) : (
              <>
                RONDA {state.roundNumber}/{state.totalRounds}
              </>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="lg:hidden">
            <button
              type="button"
              data-testid="captain-scoreboard-toggle-btn"
              aria-expanded={mobileScoreboardOpen}
              aria-controls="captain-mobile-scoreboard-drawer"
              onClick={() => setMobileScoreboardOpen((prev) => !prev)}
              className={`rpg-btn min-h-[32px] px-2 py-0.5 font-pixel-body text-[11px] ${
                mobileScoreboardOpen ? 'rpg-btn-gold' : 'rpg-btn-slate'
              }`}
            >
              Puntos
            </button>
          </div>
          {headerChatSlot}
          <button
            type="button"
            onClick={onSync}
            aria-label="Sincronizar"
            title="Sincronizar"
            className="rpg-btn rpg-btn-slate h-8 w-8 shrink-0 p-0"
          >
            <PixelUiIcon name="reload" size={16} />
          </button>
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
            title={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
            className="rpg-btn rpg-btn-slate h-8 w-8 shrink-0 p-0"
          >
            <PixelUiIcon name={soundEnabled ? 'volume-on' : 'volume-off'} size={16} />
          </button>
          <button
            type="button"
            onClick={onLeaveRoom}
            className="rpg-btn rpg-btn-red min-h-[32px] px-2.5 py-0.5 font-pixel-body text-[11px]"
          >
            Salir
          </button>
        </div>
      </header>

      {isReconnecting && (
        <div className="relative z-20 bg-[#E0AB45]/25 px-3 py-1 text-center font-pixel-body text-xs text-[#F0C66A]">
          Reconectando con la sala...
        </div>
      )}

      {/* Tabla de puntuaciones lateral izquierda fija en PC/escritorio (no interfiere con HUD ni barco) */}
      <div className="pointer-events-auto fixed left-2.5 top-[228px] z-[15] hidden w-[190px] lg:block">
        {renderScoreboardTable({ testId: 'captain-scoreboard-desktop' })}
      </div>

      {/* ZONA SUPERIOR RESERVADA: HUD compacto (pregunta + controles en 2 columnas en escritorio; apilado compacto en móvil) */}
      <section
        data-testid="captain-hud-section"
        className="relative z-20 mx-auto mt-1.5 w-full max-w-[1240px] px-2.5 sm:mt-2 sm:px-4"
      >
        {isReveal && state.reveal ? (
          <div
            data-testid="captain-reveal-panel"
            className={`mx-auto max-w-3xl border-2 bg-[#080B16]/96 px-3.5 py-2.5 text-center shadow-[0_0_0_2px_#080B16,4px_4px_0_rgba(0,0,0,0.75)] sm:px-5 sm:py-3.5 ${
              state.reveal.outcome === 'survive'
                ? 'border-[#77D8D5]'
                : state.reveal.outcome === 'sink'
                  ? 'border-[#D87872]'
                  : 'border-[#526A92]'
            }`}
          >
            <p
              data-testid="captain-reveal-outcome"
              className={`font-pixel-title text-sm tracking-wider sm:text-xl ${
                state.reveal.outcome === 'survive'
                  ? 'text-[#77D8D5]'
                  : state.reveal.outcome === 'sink'
                    ? 'text-[#F2ACA6]'
                    : 'text-[#C4D0E5]'
              }`}
            >
              {state.reveal.outcome === 'survive'
                ? '¡EL BARCO SOBREVIVIÓ!'
                : state.reveal.outcome === 'sink'
                  ? '¡EL BARCO SE HUNDIÓ!'
                  : 'RONDA ANULADA'}
            </p>

            <div className="mt-1.5 sm:mt-2">
              <span
                data-testid="captain-reveal-exact-answer"
                className="captain-num inline-block break-all text-2xl leading-none text-[#F0C66A] sm:text-4xl"
              >
                {state.reveal.exactAnswerCanonical}
              </span>
            </div>

            {/* Desglose individual de puntos ganados/perdidos en esta ronda (todos los participantes, incl. Desertores) */}
            <div
              data-testid="captain-reveal-points-breakdown"
              className="mt-2 flex flex-wrap items-center justify-center gap-1.5 sm:mt-2.5 sm:gap-2"
            >
              {state.players.map((p) => {
                const delta = state.reveal?.pointsDeltaByPlayerId[p.id] ?? 0;
                const role = state.reveal?.rolesByPlayerId[p.id] ?? p.roundRole;
                const absDelta = Math.abs(delta);
                const label = `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${absDelta} ${absDelta === 1 ? 'punto' : 'puntos'}`;
                return (
                  <div
                    key={p.id}
                    data-testid={`captain-reveal-point-${p.id}`}
                    className={`flex items-center gap-1.5 border px-2 py-0.5 font-pixel-body text-[11px] font-bold leading-tight sm:text-xs ${
                      delta > 0
                        ? 'border-[#77D8D5] bg-[#142A2D] text-[#77D8D5]'
                        : delta < 0
                          ? 'border-[#D87872] bg-[#2B1A28] text-[#F2ACA6]'
                          : 'border-[#526A92] bg-[#101426] text-[#C4D0E5]'
                    }`}
                  >
                    <span className="max-w-[96px] truncate text-[#FFFDF7]">{p.name}</span>
                    {role === 'desert' && (
                      <span className="text-[9px] text-[#FCA5A5]">DESERTOR</span>
                    )}
                    <span className="captain-num text-[9px] sm:text-[10px]">{label}</span>
                  </div>
                );
              })}
            </div>

            {state.phase === 'round_reveal' && (
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 sm:mt-3 sm:gap-3">
                {isContinueRequired && (
                  <button
                    type="button"
                    data-testid="captain-continue-btn"
                    disabled={hasConfirmedContinue || isContinueSending}
                    onClick={handleContinueClick}
                    className={`rpg-btn min-h-[40px] min-w-[144px] px-5 font-pixel-title text-xs tracking-wider ${
                      hasConfirmedContinue
                        ? 'rpg-btn-emerald opacity-90'
                        : 'rpg-btn-gold'
                    } disabled:cursor-default disabled:opacity-75`}
                  >
                    {hasConfirmedContinue
                      ? 'LISTO'
                      : isContinueSending
                        ? 'ENVIANDO...'
                        : 'CONTINUAR'}
                  </button>
                )}

                <span
                  data-testid="captain-continue-progress"
                  className="border-2 border-[#394D70] bg-[#151B32] px-2.5 py-1 font-pixel-hud text-sm font-bold text-[#F7F2E7]"
                >
                  <span className="captain-num text-[10px] sm:text-[11px]">
                    {continueReadyCount}/{continueTotalCount}
                  </span>{' '}
                  LISTOS
                </span>
                {state.revealEndsAtMs !== null && (
                  <span
                    data-testid="captain-reveal-countdown"
                    className="border-2 border-[#526A92] bg-[#101426] px-2.5 py-1 font-pixel-hud text-sm font-bold text-[#FCE6A6]"
                  >
                    AVANCE AUTOMÁTICO EN{' '}
                    <span className="captain-num inline-block min-w-[2.4ch] text-right text-[10px] sm:text-[11px]">
                      {revealRemainingSec}s
                    </span>
                  </span>
                )}
              </div>
            )}

            {(localError || feedback?.kind === 'rejected') && (
              <div
                data-testid="captain-action-error"
                role="status"
                className="mt-2 border border-[#D87872] bg-[#2B1A28] px-2.5 py-1 font-pixel-body text-xs text-[#F2ACA6]"
              >
                {localError ?? feedback?.message}
              </div>
            )}
          </div>
        ) : (
          <div className="border-2 border-[#77D8D5] bg-[#0B1222]/96 px-2.5 py-2 shadow-[0_0_0_2px_#080B16,4px_4px_0_rgba(0,0,0,0.72)] sm:px-3.5 sm:py-2.5">
            <div
              className={
                isMyTurn
                  ? 'grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1.65fr)_minmax(290px,1fr)] md:items-center md:gap-3'
                  : 'flex flex-col gap-1.5'
              }
            >
              {/* Columna izquierda: metadatos, temporizador y pregunta */}
              <div data-testid="captain-question-panel" className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 font-pixel-hud text-xs leading-none sm:gap-2 sm:text-sm">
                    <span className="max-w-[180px] truncate text-[#77D8D5] sm:max-w-[260px]">
                      {state.currentQuestion?.anime ?? 'Capitán Otaku'}
                    </span>
                    <span className="inline-flex items-center gap-1 border border-[#F0C66A]/80 bg-[#23203A] px-2 py-1 text-[11px] leading-none text-[#FCE6A6] sm:text-xs">
                      Máx:{' '}
                      <strong
                        data-testid="captain-current-bid"
                        className="font-pixel-hud text-xs leading-none sm:text-sm"
                      >
                        {state.currentBidCanonical ?? 'Sin apuesta'}
                      </strong>
                      <span>·</span>
                      <span data-testid="captain-current-owner">
                        {currentCaptain?.name ?? 'Sin Capitán'}
                      </span>
                    </span>
                  </div>

                  {state.phase === 'betting' && (
                    <div className="flex items-center gap-1.5">
                      <span className="hidden font-pixel-body text-[11px] text-[#E6DEC9] sm:inline">
                        Turno:{' '}
                        <strong className="text-[#77D8D5]">
                          {activeTurnPlayer?.name ?? '—'}
                        </strong>
                      </span>
                      <span
                        data-testid="captain-turn-timer"
                        className={`captain-num flex min-w-[48px] items-center justify-center border-2 px-2 py-1 text-[10px] leading-none sm:min-w-[60px] sm:text-[12px] ${
                          isUrgent
                            ? 'border-[#D87872] bg-[#2B1A28] text-[#F2ACA6]'
                            : 'border-[#F0C66A] bg-[#202B49] text-[#FCE6A6]'
                        }`}
                      >
                        {remainingSec}s
                      </span>
                    </div>
                  )}
                </div>

                {/* Barra segmentada dinámica (20 bloques primer turno / 15 turnos normales) */}
                {state.phase === 'betting' && (
                  <div
                    data-testid="captain-timer-bar"
                    data-segments={timerSegments}
                    className="mt-1.5 grid gap-0.5 sm:gap-1"
                    aria-hidden="true"
                    style={{ gridTemplateColumns: `repeat(${timerSegments}, minmax(0, 1fr))` }}
                  >
                    {Array.from({ length: timerSegments }, (_, i) => {
                      const filled = i < activeSegments;
                      const colorClass = !filled
                        ? 'bg-[#202B49]'
                        : isUrgent
                          ? 'bg-[#D87872]'
                          : i < Math.ceil(timerSegments / 3)
                            ? 'bg-[#F0C66A]'
                            : 'bg-[#77D8D5]';
                      return <div key={i} className={`h-1.5 sm:h-2 ${colorClass}`} />;
                    })}
                  </div>
                )}

                {/* Pregunta — fondo sólido de alto contraste, tipografía legible, saltos naturales */}
                <div className="mt-1.5 border-2 border-[#394D70] bg-[#080B16] px-3 py-1.5 sm:px-4 sm:py-2">
                  <h1
                    data-testid="captain-question-prompt"
                    className="text-center font-pixel-body text-[15px] font-bold leading-[1.28] tracking-[0.01em] text-[#FFFDF7] sm:text-lg lg:text-[20px]"
                  >
                    {state.currentQuestion?.prompt ?? 'Preparando pregunta...'}
                  </h1>
                </div>
              </div>

              {/* Columna derecha (solo cuando es tu turno) o estado compacto inferior */}
              {state.phase === 'betting' && isMyTurn && (
                <div
                  data-testid="captain-controls-panel"
                  className="flex min-w-0 flex-col gap-1.5 md:border-l-2 md:border-[#243452] md:pl-3"
                >
                  <div className="flex items-center justify-between gap-2 font-pixel-hud text-[11px] leading-none text-[#77D8D5]">
                    <span>Tu turno</span>
                    {state.currentBidCanonical && (
                      <span className="text-[#FCE6A6]">
                        Supera{' '}
                        <span className="captain-num text-[9px]">
                          {state.currentBidCanonical}
                        </span>
                      </span>
                    )}
                  </div>

                  <form onSubmit={handleRaiseBid} className="flex gap-1.5">
                    <input
                      type="text"
                      inputMode="decimal"
                      data-testid="captain-bid-input"
                      value={bidInput}
                      onChange={(e) => setBidInput(e.target.value)}
                      placeholder={
                        state.currentBidCanonical
                          ? `> ${state.currentBidCanonical}`
                          : 'Tu apuesta...'
                      }
                      className="rpg-input captain-num min-h-[40px] min-w-0 flex-1 border-2 border-[#F0C66A] bg-[#080B16] px-2.5 text-[11px] text-[#FFFDF7] sm:text-xs"
                    />
                    <button
                      type="submit"
                      data-testid="captain-raise-bid-btn"
                      disabled={Boolean(pendingActionKey)}
                      className="rpg-btn rpg-btn-gold min-h-[40px] shrink-0 px-3 font-pixel-title text-[10px] tracking-wider disabled:opacity-50 sm:px-3.5 sm:text-[11px]"
                    >
                      APOSTAR
                    </button>
                  </form>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid="captain-crew-btn"
                      disabled={Boolean(pendingActionKey) || !state.currentCaptainId}
                      onClick={() => handleRoleAction('joinCrew')}
                      className="rpg-btn rpg-btn-emerald min-h-[40px] px-2 font-pixel-title text-[10px] disabled:opacity-45 sm:text-[11px]"
                    >
                      TRIPULANTE
                    </button>
                    <button
                      type="button"
                      data-testid="captain-desert-btn"
                      disabled={Boolean(pendingActionKey) || !state.currentCaptainId}
                      onClick={() => handleRoleAction('desert')}
                      className="rpg-btn rpg-btn-red min-h-[40px] px-2 font-pixel-title text-[10px] disabled:opacity-45 sm:text-[11px]"
                    >
                      DESERTAR
                    </button>
                  </div>

                  {(localError || feedback?.kind === 'rejected') && (
                    <div
                      data-testid="captain-action-error"
                      role="status"
                      className="border border-[#D87872] bg-[#2B1A28] px-2 py-1 font-pixel-body text-xs leading-tight text-[#F2ACA6]"
                    >
                      {localError ?? feedback?.message}
                    </div>
                  )}
                </div>
              )}

              {state.phase === 'round_suspense' && (
                <div
                  data-testid="captain-suspense-banner"
                  className="border-2 border-[#F0C66A] bg-[#23203A] px-3 py-1.5 text-center font-pixel-hud text-sm font-bold tracking-wide text-[#FCE6A6] sm:text-base"
                >
                  Todos los participantes hicieron sus apuestas, la respuesta es...
                </div>
              )}

              {state.phase === 'betting' && !isMyTurn && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <p
                    data-testid="captain-wait-status"
                    className="text-center font-pixel-body text-xs font-semibold text-[#E6DEC9] sm:text-sm"
                  >
                    {localPlayer?.roundRole === 'crew'
                      ? 'Rol registrado: Tripulante.'
                      : localPlayer?.roundRole === 'desert'
                        ? 'Rol registrado: Desertor.'
                        : localPlayer?.roundRole === 'timeout'
                          ? 'Tiempo agotado (0 pts).'
                          : `Esperando turno de ${activeTurnPlayer?.name ?? '...'}`}
                  </p>
                  {(localError || feedback?.kind === 'rejected') && (
                    <div
                      data-testid="captain-action-error"
                      role="status"
                      className="border border-[#D87872] bg-[#2B1A28] px-2 py-0.5 font-pixel-body text-xs text-[#F2ACA6]"
                    >
                      {localError ?? feedback?.message}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Panel desplegable móvil bajo el HUD (en el espacio libre sobre el barco: cero solapamiento con header, pregunta o controles) */}
      {mobileScoreboardOpen && (
        <div className="relative z-30 mx-auto mt-2 w-[min(280px,calc(100vw-20px))] lg:hidden">
          {renderScoreboardTable({
            id: 'captain-mobile-scoreboard-drawer',
            compactClose: true,
            testId: 'captain-scoreboard-mobile',
          })}
        </div>
      )}
    </div>
  );
};
