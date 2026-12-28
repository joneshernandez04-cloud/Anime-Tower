import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ServerRoomMessage,
  TowerRushPlayerPublicState,
  TowerRushPublicState,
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
import { TowerScene, type TowerSceneParticipant } from '../tower/TowerScene';
import { PixelUiIcon } from '../ui/PixelUiIcon';

export type TowerRushPrivateFeedback = Extract<
  ServerRoomMessage,
  { type: 'rush:answer-feedback' }
>;

export interface TowerRushArenaViewProps {
  topicId: string;
  towerId?: TowerId | null;
  topicName: string;
  roomCode: string;
  towerRush: TowerRushPublicState;
  localPlayerId: string | null;
  clockOffsetMs: number;
  privateFeedback: TowerRushPrivateFeedback | null;
  errorBanner: string | null;
  isReconnecting: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenSettings: () => void;
  onSubmitAnswer: (floor: number, answer: string) => void;
  onLeaveRoom: () => void;
  headerChatSlot?: React.ReactNode;
}

function getRushStatusBadge(player: TowerRushPlayerPublicState): {
  label: string;
  badgeClass: string;
} {
  if (player.status === 'won') {
    return { label: 'META', badgeClass: 'bg-[#F0C66A] text-[#101426]' };
  }
  if (player.status === 'locked_timeout') {
    return { label: 'BLOQUEADO', badgeClass: 'bg-[#B43D45] text-[#FFFDF7]' };
  }
  if (player.status === 'left') {
    return { label: 'SALIÓ', badgeClass: 'bg-[#3A435E] text-[#A6B4CC]' };
  }
  if (player.isValidatingCurrentFloor) {
    return { label: 'VALIDANDO', badgeClass: 'bg-[#D99B26] text-[#101426]' };
  }
  return { label: 'EN CARRERA', badgeClass: 'bg-[#1D6B52] text-[#FFFDF7]' };
}

export const TowerRushArenaView: React.FC<TowerRushArenaViewProps> = ({
  topicId,
  towerId = null,
  topicName,
  roomCode,
  towerRush,
  localPlayerId,
  clockOffsetMs,
  privateFeedback,
  errorBanner,
  isReconnecting,
  soundEnabled,
  onToggleSound,
  onOpenSettings,
  onSubmitAnswer,
  onLeaveRoom,
  headerChatSlot,
}) => {
  const [answerInput, setAnswerInput] = useState('');
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [shakeTrigger, setShakeTrigger] = useState(0);
  const [isUrgent, setIsUrgent] = useState(false);
  const isFormShaking = useShakeAnimation(shakeTrigger);
  const isDesktopLg = useIsDesktopLg();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const { isKeyboardOpen, keyboardInset, ensureFormVisible } =
    useMobileKeyboardViewport(formRef);

  // Track individual per-player floor ascents cleanly for concurrent TowerScene animations
  const prevFloorsRef = useRef<Map<string, number>>(new Map());
  const ascentCounterRef = useRef<number>(1);
  const [ascentsByPlayer, setAscentsByPlayer] = useState<
    Record<string, { from: number; to: number; key: number }>
  >({});

  useEffect(() => {
    const prevMap = prevFloorsRef.current;
    const nextAscents: Record<string, { from: number; to: number; key: number }> = {};
    let changed = false;

    for (const p of towerRush.players) {
      const prevFloor = prevMap.get(p.id);
      if (prevFloor !== undefined && p.currentFloor > prevFloor) {
        ascentCounterRef.current += 1;
        nextAscents[p.id] = {
          from: prevFloor,
          to: p.currentFloor,
          key: ascentCounterRef.current,
        };
        changed = true;
      }
      prevMap.set(p.id, p.currentFloor);
    }

    if (changed) {
      setAscentsByPlayer((curr) => ({ ...curr, ...nextAscents }));
    }
  }, [towerRush.players]);

  const sortedPlayers = useMemo(
    () => [...towerRush.players].sort((a, b) => a.slot - b.slot),
    [towerRush.players]
  );

  const localPlayer = useMemo(
    () => towerRush.players.find((p) => p.id === localPlayerId) ?? null,
    [towerRush.players, localPlayerId]
  );

  const localFloor = localPlayer?.currentFloor ?? 1;
  const isRacing =
    towerRush.matchPhase === 'playing' && localPlayer?.status === 'racing';

  // Clear input & refocus whenever local player advances to a new floor
  const prevLocalFloorRef = useRef<number>(localFloor);
  useEffect(() => {
    if (localFloor !== prevLocalFloorRef.current) {
      prevLocalFloorRef.current = localFloor;
      setAnswerInput('');
      if (isRacing) {
        window.setTimeout(() => inputRef.current?.focus(), 20);
      }
    }
  }, [localFloor, isRacing]);

  // Shake & refocus on wrong/duplicate feedback for the current floor
  useEffect(() => {
    if (!privateFeedback) return;
    if (
      privateFeedback.status === 'invalid' ||
      privateFeedback.status === 'duplicate_self' ||
      privateFeedback.status === 'error'
    ) {
      setShakeTrigger((n) => n + 1);
      window.setTimeout(() => inputRef.current?.select(), 15);
    }
  }, [privateFeedback]);

  const participants: TowerSceneParticipant[] = useMemo(
    () =>
      sortedPlayers.map((p) => {
        const seatMeta = SURVIVAL_SEAT_META[p.slot] ?? SURVIVAL_SEAT_META[0];
        const ascent = ascentsByPlayer[p.id];
        const isActiveAscent = ascent && ascent.to === p.currentFloor;
        return {
          id: p.id,
          name: p.name,
          avatarId: p.avatarId,
          floor: p.currentFloor,
          ascendingFromFloor: isActiveAscent ? ascent.from : null,
          ascentTriggerKey: isActiveAscent ? ascent.key : 0,
          eliminated: p.status === 'locked_timeout' || p.status === 'left',
          animationOverride: p.status === 'won' ? 'victory' : undefined,
          isLocal: p.id === localPlayerId,
          accentHex: seatMeta.borderHex,
        };
      }),
    [sortedPlayers, ascentsByPlayer, localPlayerId]
  );

  const personalUsedItems: SealedAnswerItem[] = useMemo(() => {
    const seat = localPlayer
      ? SURVIVAL_SEAT_META[localPlayer.slot] ?? SURVIVAL_SEAT_META[0]
      : SURVIVAL_SEAT_META[0];
    return towerRush.myUsedAnswers.map((canonicalName, idx) => ({
      key: `rush-used-${idx}-${canonicalName}`,
      canonicalName,
      tagLabel: localPlayer?.name ?? 'Tú',
      tagColorHex: seat.borderHex,
    }));
  }, [towerRush.myUsedAnswers, localPlayer]);

  const activeFeedback =
    privateFeedback && privateFeedback.floor === localFloor ? privateFeedback : null;

  const canSubmit =
    isRacing &&
    !localPlayer?.isValidatingCurrentFloor &&
    answerInput.trim().length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRacing || localPlayer?.isValidatingCurrentFloor) return;
    const trimmed = answerInput.trim();
    if (!trimmed) {
      setShakeTrigger((n) => n + 1);
      return;
    }
    onSubmitAnswer(localFloor, trimmed);
  };

  const countdownHeaderLeft = useMemo(
    () => (
      <div className="min-w-0">
        <p className="font-pixel-title text-[11px] sm:text-xs text-[#F0C66A] px-text-shadow">
          PISO {localFloor} / {towerRush.totalFloors}
        </p>
        {towerRush.myQuestion && (
          <p className="mt-0.5 font-pixel-hud text-xs tracking-wider text-[#A6B4CC] uppercase">
            {towerRush.myQuestion.difficulty}
          </p>
        )}
      </div>
    ),
    [localFloor, towerRush.totalFloors, towerRush.myQuestion]
  );

  return (
    <div
      data-testid="tower-rush-arena-view"
      data-match-phase={towerRush.matchPhase}
      className="app-screen-shell relative flex h-[100dvh] w-full flex-col overflow-hidden bg-[#101426] text-[#F2E8D5]"
    >
      {/* Shared Full-Bleed Multi-Player TowerScene focused on local player's floor */}
      <div className="absolute inset-0 z-0">
        <TowerScene
          topicId={topicId}
          towerId={towerId}
          mode="infinite"
          maxFloors={towerRush.totalFloors}
          participants={participants}
          focusFloor={localFloor}
          cameraMode="zoom"
          layout="stage"
          unifiedWorldCamera
          showBackdrop
          dimmed={isRacing}
          isUrgent={isUrgent}
          testId="tower-rush-tower-scene"
        />
      </div>

      {/* Top HUD Bar */}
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
              data-testid="tower-rush-floor-indicator"
              className="font-pixel-hud text-xl sm:text-2xl leading-none text-[#F0C66A] whitespace-nowrap"
            >
              P{localFloor}/{towerRush.totalFloors}
            </span>
            <span aria-hidden="true" className="hidden md:inline text-[#8993A8]">
              ·
            </span>
            <span className="hidden md:inline font-pixel-hud text-base text-[#77D8D5] whitespace-nowrap">
              TOWER RUSH · {roomCode}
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
              <PixelUiIcon name={soundEnabled ? 'volume-on' : 'volume-off'} size={20} />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Abrir configuración"
              className="rpg-btn rpg-btn-slate h-10 w-10 p-0"
            >
              <PixelUiIcon name="settings" size={20} />
            </button>
            <button
              type="button"
              data-testid="tower-rush-exit-btn"
              onClick={() => setConfirmExitOpen(true)}
              className="rpg-btn rpg-btn-slate min-h-[40px] px-3 py-1.5 font-pixel-hud text-sm"
            >
              Salir
            </button>
          </div>
        </div>
      </header>

      {/* Compact Race Progress HUD for all 2-4 participants */}
      <div className="pointer-events-none relative z-10 mx-auto flex w-full max-w-[1180px] flex-col gap-1.5 px-3 pt-2 sm:px-6 lg:px-10">
        <section
          data-testid="tower-rush-race-hud"
          aria-label="Progreso de competidores"
          className="pointer-events-auto flex flex-wrap items-center gap-1.5"
        >
          {sortedPlayers.map((player) => {
            const seatMeta =
              SURVIVAL_SEAT_META[player.slot] ?? SURVIVAL_SEAT_META[0];
            const statusBadge = getRushStatusBadge(player);
            const isLocal = player.id === localPlayerId;
            const progressPct = Math.min(
              100,
              Math.round((player.currentFloor / towerRush.totalFloors) * 100)
            );
            return (
              <div
                key={player.id}
                data-testid={`tower-rush-player-hud-${player.id}`}
                data-status={player.status}
                data-floor={player.currentFloor}
                className="flex flex-col gap-1 border-2 border-[#080B16] bg-[#151B32]/92 px-2.5 py-1.5 backdrop-blur-[2px]"
                style={{
                  borderLeftWidth: '4px',
                  borderLeftColor: seatMeta.borderHex,
                }}
              >
                <div className="flex items-center gap-2">
                  <span className="max-w-[96px] truncate font-pixel-body text-xs font-bold text-[#FFFDF7]">
                    {player.name}
                    {isLocal ? ' (Tú)' : ''}
                  </span>
                  <span className="font-pixel-hud text-xs text-[#F0C66A]">
                    P{player.currentFloor}/{towerRush.totalFloors}
                  </span>
                  <span
                    className={`border border-[#080B16] px-1.5 py-0.5 font-pixel-hud text-[10px] leading-none uppercase ${statusBadge.badgeClass}`}
                  >
                    {statusBadge.label}
                  </span>
                  {!player.connected && player.status !== 'left' && (
                    <span className="font-pixel-hud text-[10px] text-[#F2ACA6]">
                      OFF
                    </span>
                  )}
                </div>
                <div className="h-1 w-full bg-[#0B1022]">
                  <div
                    className="h-full transition-all duration-200"
                    style={{
                      width: `${progressPct}%`,
                      backgroundColor:
                        player.status === 'locked_timeout'
                          ? '#B43D45'
                          : seatMeta.borderHex,
                    }}
                  />
                </div>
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
              ? 'Reconectando a la carrera en curso...'
              : errorBanner}
          </div>
        )}
      </div>

      {/* Bottom Question Panel & Personal Used Answers */}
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
          <section
            data-testid="tower-rush-question-panel"
            aria-label="Pregunta de tu piso actual"
            className={`rpg-panel-gold flex w-full flex-col bg-[#151B32]/95 p-3.5 sm:p-5 lg:max-w-[580px] ${
              isFormShaking ? 'animate-shake' : ''
            }`}
          >
            {localPlayer?.status === 'locked_timeout' ? (
              <div
                data-testid="tower-rush-locked-banner"
                className="flex flex-col gap-2 py-2 text-center"
              >
                <p className="font-pixel-title text-xs sm:text-sm text-[#F2ACA6]">
                  TIEMPO AGOTADO EN EL ÚLTIMO PISO
                </p>
                <p className="font-pixel-body text-xs sm:text-sm text-[#D8CCB6]">
                  Quedaste bloqueado en el piso {towerRush.totalFloors}. Observando a los rivales hasta el cierre.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <OnlineCountdownDisplay
                      phase="playing"
                      turnEndsAt={localPlayer?.effectiveDeadlineAt ?? 0}
                      pausedRemainingMs={null}
                      clockOffsetMs={clockOffsetMs}
                      isValidating={Boolean(localPlayer?.isValidatingCurrentFloor)}
                      ascendingLevel={null}
                      activeFloorNumber={localFloor}
                      activePlayerId={`rush-${localPlayer?.id ?? 'local'}-f${localFloor}`}
                      headerLeft={countdownHeaderLeft}
                      activeTextAccent="text-[#77D8D5]"
                      activeBarBg="bg-[#F0C66A]"
                      onUrgentChange={setIsUrgent}
                    />
                  </div>
                  {!isDesktopLg && (
                    <div className="shrink-0 self-start">
                      <TowerSealedAnswersWidget
                        items={personalUsedItems}
                        variant="mobile"
                        isKeyboardOpen={isKeyboardOpen}
                        emptyLabel="Tus respuestas correctas aparecerán aquí."
                      />
                    </div>
                  )}
                </div>

                <div className="rpg-inset landscape-compact-question mt-2.5 mb-3 sm:mt-3.5 sm:mb-4 flex items-center px-3.5 py-2.5 sm:px-4 sm:py-3.5">
                  <h1
                    data-testid="tower-rush-question-prompt"
                    className="font-pixel-body text-[15px] sm:text-[18px] font-bold leading-snug text-[#FFFDF7]"
                  >
                    {towerRush.myQuestion?.prompt ?? 'Cargando pregunta...'}
                  </h1>
                </div>

                <form
                  ref={formRef}
                  data-testid="tower-rush-answer-form"
                  onSubmit={handleSubmit}
                  className="keyboard-scroll-target flex flex-col gap-2"
                >
                  <label htmlFor="tower-rush-answer-input" className="sr-only">
                    Tu respuesta para el piso {localFloor}
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      ref={inputRef}
                      id="tower-rush-answer-input"
                      data-testid="tower-rush-answer-input"
                      type="text"
                      enterKeyHint="send"
                      maxLength={140}
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      disabled={!isRacing || Boolean(localPlayer?.isValidatingCurrentFloor)}
                      value={answerInput}
                      onFocus={ensureFormVisible}
                      onChange={(e) => setAnswerInput(e.target.value)}
                      placeholder={
                        localPlayer?.isValidatingCurrentFloor
                          ? 'Validando...'
                          : 'Escribe tu respuesta...'
                      }
                      className="rpg-input min-h-[46px] sm:min-h-[50px] flex-1 px-3.5 py-2 text-base sm:text-lg font-semibold disabled:opacity-60"
                    />
                    <button
                      type="submit"
                      data-testid="tower-rush-submit-btn"
                      disabled={!canSubmit}
                      className="rpg-btn rpg-btn-gold min-h-[46px] sm:min-h-[50px] px-4 py-2 font-pixel-title text-xs tracking-wider shrink-0 disabled:opacity-50"
                    >
                      {localPlayer?.isValidatingCurrentFloor ? 'Validando' : 'Enviar'}
                    </button>
                  </div>

                  {activeFeedback && (
                    <div
                      data-testid="tower-rush-feedback"
                      data-feedback-status={activeFeedback.status}
                      role="status"
                      className={`mt-1 flex w-full items-center gap-2 px-3.5 py-2 font-pixel-body text-xs sm:text-sm font-medium ${
                        activeFeedback.status === 'accepted'
                          ? 'rpg-panel-emerald text-[#86EFAC]'
                          : activeFeedback.status === 'duplicate_self'
                            ? 'rpg-panel-gold text-[#FCE6A6]'
                            : 'rpg-panel-coral text-[#F2ACA6]'
                      }`}
                    >
                      <PixelIcon
                        name={
                          activeFeedback.status === 'accepted'
                            ? 'check'
                            : activeFeedback.status === 'duplicate_self'
                              ? 'alert'
                              : 'cross'
                        }
                        size={16}
                      />
                      <span>{activeFeedback.message}</span>
                    </div>
                  )}
                </form>
              </>
            )}
          </section>

          {isDesktopLg && (
            <div data-testid="tower-rush-personal-used-list">
              <TowerSealedAnswersWidget
                items={personalUsedItems}
                variant="desktop"
                emptyLabel="Tus respuestas correctas son individuales y no bloquean a los rivales."
              />
            </div>
          )}
        </div>
      </main>

      {/* Exit Confirmation Modal */}
      {confirmExitOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar salida"
          data-testid="tower-rush-exit-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/80 px-4"
        >
          <div className="rpg-panel max-w-md border-[#E15759] bg-[#151B32] p-5 text-center">
            <h2 className="font-pixel-title text-sm text-[#F2ACA6]">
              ¿ABANDONAR LA CARRERA?
            </h2>
            <p className="mt-2.5 font-pixel-body text-sm text-[#D8CCB6]">
              Si sales ahora abandonarás la sala y la carrera actual.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setConfirmExitOpen(false)}
                className="rpg-btn rpg-btn-slate min-h-[44px] px-4 py-2 font-pixel-title text-xs"
              >
                Volver
              </button>
              <button
                type="button"
                data-testid="tower-rush-exit-confirm-btn"
                onClick={() => {
                  setConfirmExitOpen(false);
                  onLeaveRoom();
                }}
                className="rpg-btn rpg-btn-red min-h-[44px] px-4 py-2 font-pixel-title text-xs"
              >
                Salir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
