import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CapitanOtakuPublicState } from '../../game/roomTypes';
import { SURVIVAL_SEAT_META } from '../../game/survivalEngine';
import { PixelIcon } from '../../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../../pixel/PixelSceneBackdrop';
import { AnimeTowerEmblem } from '../AnimeTowerEmblem';
import { AvatarSprite } from '../AvatarSprite';
import { CaptainHatSprite } from './CapitanOtakuArenaView';
import {
  PixelHorizonLayer,
  PixelOceanBackLayer,
  PixelOceanWavesLayer,
  PixelShipSprite,
  PixelSkyLayer,
} from './CapitanOtakuPixelScene';

export interface CapitanOtakuPodiumViewProps {
  roomCode: string;
  state: CapitanOtakuPublicState;
  localPlayerId: string | null;
  isHost?: boolean;
  isReconnecting?: boolean;
  errorBanner?: string | null;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  onOpenSettings?: () => void;
  onReturnToLobby: () => void;
  onLeaveRoom: () => void;
  headerChatSlot?: React.ReactNode;
}

function formatSpanishList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  const last = names[names.length - 1];
  const conj = /^[ií]/i.test(last.trim()) ? ' e ' : ' y ';
  if (names.length === 2) return `${names[0]}${conj}${last}`;
  return `${names.slice(0, -1).join(', ')}${conj}${last}`;
}

function getShipDeckPositions(count: number): number[] {
  if (count <= 1) return [50];
  if (count === 2) return [35, 65];
  if (count === 3) return [30, 50, 70];
  return [27, 42, 58, 73];
}

export const CapitanOtakuPodiumView: React.FC<CapitanOtakuPodiumViewProps> = ({
  roomCode,
  state,
  localPlayerId,
  isHost = false,
  isReconnecting = false,
  errorBanner = null,
  soundEnabled = true,
  onToggleSound,
  onOpenSettings,
  onReturnToLobby,
  onLeaveRoom,
  headerChatSlot,
}) => {
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [actionLock, setActionLock] = useState<'lobby' | 'exit' | null>(null);
  const actionGuardRef = useRef(false);

  // Cerrar modal de salida con tecla Escape (accesibilidad coherente con VersusPodiumView)
  useEffect(() => {
    if (!confirmExitOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmExitOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmExitOpen]);

  const playerMetaById = useMemo(() => {
    const map = new Map<string, CapitanOtakuPublicState['players'][number]>();
    for (const p of state.players) {
      map.set(p.id, p);
    }
    return map;
  }, [state.players]);

  const orderedPodium = useMemo(() => {
    const byId = new Map<string, CapitanOtakuPublicState['podium'][number]>();
    for (const entry of state.podium) {
      byId.set(entry.id, entry);
    }
    return Array.from(byId.values()).sort((a, b) => {
      if (a.placement !== b.placement) return a.placement - b.placement;
      if (b.score !== a.score) return b.score - a.score;
      const seatA = playerMetaById.get(a.id)?.seatIndex ?? 99;
      const seatB = playerMetaById.get(b.id)?.seatIndex ?? 99;
      return seatA - seatB;
    });
  }, [state.podium, playerMetaById]);

  const placementCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const entry of orderedPodium) {
      counts.set(entry.placement, (counts.get(entry.placement) ?? 0) + 1);
    }
    return counts;
  }, [orderedPodium]);

  const winnerIdSet = useMemo(() => new Set(state.winnerIds), [state.winnerIds]);
  const winners = orderedPodium.filter((e) => winnerIdSet.has(e.id));

  const titleText =
    state.isTie && winners.length > 1
      ? `Empate: ${formatSpanishList(winners.map((w) => w.name))}`
      : winners.length === 1
        ? `¡${winners[0].name} es Capitán Otaku!`
        : 'Fin de la travesía';

  const isPointsMode = state.winMode === 'points' && Boolean(state.targetScore);
  const roundsLabel = `${state.roundNumber} ${state.roundNumber === 1 ? 'ronda' : 'rondas'}`;
  const summaryText = isPointsMode
    ? state.isTie && winners.length > 1
      ? `Empate en el primer puesto (meta ${state.targetScore} pts) tras ${roundsLabel}.`
      : winners.length === 1
        ? `${winners[0].name} alcanzó la meta de ${state.targetScore} pts en ${roundsLabel}.`
        : `Partida concluida (meta ${state.targetScore} pts) tras ${roundsLabel}.`
    : state.isTie && winners.length > 1
      ? `Empate en el primer puesto tras ${state.totalRounds} ${state.totalRounds === 1 ? 'ronda' : 'rondas'}; se conservan las posiciones empatadas.`
      : winners.length === 1
        ? `${winners[0].name} dominó la travesía tras ${state.totalRounds} ${state.totalRounds === 1 ? 'ronda' : 'rondas'}.`
        : `Partida concluida tras ${state.totalRounds} ${state.totalRounds === 1 ? 'ronda' : 'rondas'}.`;

  const shipParticipants = useMemo(() => {
    return [...orderedPodium].sort((a, b) => {
      const seatA = playerMetaById.get(a.id)?.seatIndex ?? 99;
      const seatB = playerMetaById.get(b.id)?.seatIndex ?? 99;
      return seatA - seatB;
    });
  }, [orderedPodium, playerMetaById]);

  const shipDeckPositions = getShipDeckPositions(shipParticipants.length);
  const canReturnToLobby = Boolean(isHost && onReturnToLobby);

  const handleReturnToLobbyClick = () => {
    if (actionGuardRef.current) return;
    actionGuardRef.current = true;
    setActionLock('lobby');
    onReturnToLobby();
    window.setTimeout(() => {
      actionGuardRef.current = false;
      setActionLock(null);
    }, 1200);
  };

  const handleConfirmExit = () => {
    if (actionGuardRef.current) return;
    actionGuardRef.current = true;
    setActionLock('exit');
    setConfirmExitOpen(false);
    onLeaveRoom();
  };

  return (
    <div
      data-testid="capitan-otaku-podium"
      className="app-screen-shell relative flex w-full flex-col bg-[#101426] text-[#F2E8D5]"
    >
      {/* Fondo compartido pixel-art (mismo que VersusPodiumView) */}
      <PixelSceneBackdrop variant="arena" dimLevel="medium" />

      {/* Encabezado fijo reutilizando estructura y controles de VersusPodiumView */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AnimeTowerEmblem compact />
            <span className="hidden items-center gap-1.5 border border-[#2A3555] bg-[#101426] px-2.5 py-1 font-pixel-hud text-sm text-[#A6B4CC] sm:inline-flex">
              SALA {roomCode}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {headerChatSlot}
            {onToggleSound && (
              <button
                type="button"
                onClick={onToggleSound}
                aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
                className="rpg-btn rpg-btn-slate h-10 w-10 p-0"
              >
                <PixelIcon name={soundEnabled ? 'soundOn' : 'soundOff'} size={18} />
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Abrir configuración"
                className="rpg-btn rpg-btn-slate h-10 w-10 p-0"
              >
                <PixelIcon name="gear" size={18} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-5 px-4 py-5 sm:gap-6 sm:px-8 sm:py-6">
        {isReconnecting && (
          <div
            role="status"
            data-testid="captain-podium-reconnecting"
            className="border-2 border-[#D99B26] bg-[#302412] px-4 py-2 text-center font-pixel-body text-sm text-[#F0C66A]"
          >
            Reconectando con la sala...
          </div>
        )}
        {errorBanner && (
          <div
            role="alert"
            data-testid="captain-podium-error"
            className="border-2 border-[#E15759] bg-[#2E141C] px-4 py-2 text-center font-pixel-body text-sm text-[#F2ACA6]"
          >
            {errorBanner}
          </div>
        )}

        {/* Banner titular (misma estructura rpg-panel border-[#F0C66A] que VersusPodiumView) */}
        <section className="rpg-panel border-[#F0C66A] p-4 text-center sm:p-6">
          <div className="flex flex-col items-center justify-center gap-1.5">
            <CaptainHatSprite className="h-[26px] w-[52px] sm:h-[34px] sm:w-[68px]" />
            <div className="inline-flex items-center gap-2 font-pixel-hud text-base text-[#77D8D5] sm:text-lg">
              <PixelIcon name="flag" size={18} />
              <span>
                CAPITÁN OTAKU ·{' '}
                {isPointsMode ? (
                  <>
                    META{' '}
                    <span className="captain-num text-[11px] sm:text-xs">
                      {state.targetScore}
                    </span>{' '}
                    PTS
                  </>
                ) : (
                  <>
                    <span className="captain-num text-[11px] sm:text-xs">
                      {state.totalRounds}
                    </span>{' '}
                    {state.totalRounds === 1 ? 'RONDA' : 'RONDAS'}
                  </>
                )}
              </span>
            </div>
          </div>
          <h1
            data-testid="captain-podium-title"
            className="px-text-shadow-lg mt-2 font-pixel-title text-lg text-[#F0C66A] sm:text-2xl"
          >
            {titleText}
          </h1>
          <p className="mt-1.5 font-pixel-body text-sm text-[#D8CCB6]">
            {summaryText}
          </p>
        </section>

        {/* Tarjetas 2 columnas + Escena lateral del barco pixel-art vivo (paridad con VersusPodiumView) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_296px] lg:items-stretch">
          <section
            aria-label="Clasificación final"
            className={`grid grid-cols-1 gap-4 ${
              orderedPodium.length >= 4
                ? 'sm:grid-cols-2'
                : orderedPodium.length === 3
                  ? 'sm:grid-cols-3'
                  : 'sm:grid-cols-2'
            }`}
          >
            {orderedPodium.map((entry) => {
              const playerMeta = playerMetaById.get(entry.id);
              const seatIdx = Math.max(0, Math.min(3, playerMeta?.seatIndex ?? 0)) as 0 | 1 | 2 | 3;
              const seatMeta = SURVIVAL_SEAT_META[seatIdx] ?? SURVIVAL_SEAT_META[0];
              const isWinner = winnerIdSet.has(entry.id);
              const isTied = (placementCounts.get(entry.placement) ?? 0) > 1;
              const isMe = entry.id === localPlayerId;
              const isLeft = Boolean(playerMeta?.leftMatch);
              const isDisconnected = playerMeta ? !playerMeta.connected : false;
              const anim = isWinner ? 'victory' : 'defeat';

              return (
                <article
                  key={entry.id}
                  data-testid={`captain-podium-row-${entry.id}`}
                  data-placement={entry.placement}
                  data-winner={isWinner ? 'true' : 'false'}
                  data-animation={anim}
                  className={`rpg-panel flex flex-col items-center p-4 text-center ${
                    isWinner ? 'bg-[#1E2542]/95 ring-2 ring-[#F0C66A]' : ''
                  }`}
                  style={{
                    borderColor: isWinner ? '#F0C66A' : seatMeta.borderHex,
                  }}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 border border-[#080B16] px-2 py-0.5 leading-none ${
                        isWinner
                          ? 'bg-[#F0C66A] text-[#101426]'
                          : 'bg-[#101426] text-[#F2E8D5]'
                      }`}
                    >
                      {isWinner && <PixelIcon name="crown" size={14} />}
                      <span className="captain-num text-[10px]">
                        {entry.placement}º
                      </span>
                      {isTied && (
                        <span className="font-pixel-body text-[10px] font-bold">
                          (Empate)
                        </span>
                      )}
                    </span>
                    <span
                      className={`font-pixel-hud text-xs uppercase ${
                        isWinner
                          ? 'text-[#F0C66A]'
                          : isTied && entry.placement === 1
                            ? 'text-[#77D8D5]'
                            : 'text-[#F2ACA6]'
                      }`}
                    >
                      {isWinner
                        ? isTied
                          ? 'EMPATE'
                          : 'VICTORIA'
                        : isLeft
                          ? 'ABANDONÓ'
                          : 'DERROTA'}
                    </span>
                  </div>

                  <div className="my-3 flex h-28 items-end justify-center">
                    <AvatarSprite
                      avatarId={entry.avatarId}
                      animation={anim}
                      size={isWinner ? 76 : 64}
                      allowReducedMotionPlayback
                      title={`Avatar de ${entry.name}`}
                    />
                  </div>

                  <p className="px-text-shadow max-w-full truncate font-pixel-title text-xs text-[#FFFDF7] sm:text-sm">
                    {entry.name}
                    {isMe ? ' (Tú)' : ''}
                  </p>

                  <div className="mt-2 flex flex-wrap items-center justify-center gap-2 font-pixel-hud text-sm text-[#A6B4CC]">
                    <span data-testid={`captain-podium-caps-${entry.id}`}>
                      Capitanías:{' '}
                      <span className="captain-num text-[10px] text-[#E6DEC9]">
                        {entry.captainRounds}
                      </span>
                    </span>
                    <span>·</span>
                    <span
                      data-testid={`captain-podium-score-${entry.id}`}
                      className={`captain-num text-xs ${
                        entry.score < 0 ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                      }`}
                    >
                      {entry.score}
                    </span>
                    <span className="text-[#A6B4CC]">pts</span>
                  </div>

                  <div className="mt-2.5">
                    <span
                      className={`inline-block border border-[#080B16] px-2 py-0.5 font-pixel-hud text-xs uppercase ${
                        isLeft
                          ? 'bg-[#2E141C] text-[#F2ACA6]'
                          : isDisconnected
                            ? 'bg-[#3A435E] text-[#A6B4CC]'
                            : isWinner
                              ? 'bg-[#2E8B57] text-[#FFFDF7]'
                              : 'bg-[#101426] text-[#D8CCB6]'
                      }`}
                    >
                      {isLeft
                        ? 'ABANDONÓ'
                        : isDisconnected
                          ? 'DESCONECTADO'
                          : isWinner
                            ? 'CAPITÁN OTAKU'
                            : 'EN SALA'}
                    </span>
                  </div>
                </article>
              );
            })}
          </section>

          {/* Escena lateral del barco pixel-art reutilizando capas reales de Capitán Otaku en proporción 16:9 nativa */}
          <div className="flex items-center justify-center">
            <div
              data-testid="captain-podium-ship-scene"
              aria-label="Escena final del barco"
              className="relative aspect-[16/9] w-full max-w-[360px] overflow-hidden border-2 border-[#080B16] bg-[#102340] shadow-[0_0_0_2px_#394D70,4px_4px_0_rgba(0,0,0,0.68)] lg:max-w-[320px]"
            >
              <div className="absolute inset-0 z-0">
                <PixelSkyLayer />
              </div>
              <div className="absolute inset-0 z-[1]">
                <PixelHorizonLayer />
              </div>
              <div className="absolute inset-0 z-[2]">
                <PixelOceanBackLayer />
              </div>
              <div className="captain-pixel-bob absolute inset-0 z-[3]">
                <PixelShipSprite />
                {shipParticipants.map((entry, idx) => {
                  const leftPct = shipDeckPositions[idx] ?? 50;
                  const isWinner = winnerIdSet.has(entry.id);
                  const anim = isWinner ? 'victory' : 'defeat';
                  return (
                    <div
                      key={`ship-${entry.id}`}
                      style={{ left: `${leftPct}%`, bottom: '32%' }}
                      className="pointer-events-none absolute flex -translate-x-1/2 flex-col items-center"
                    >
                      {isWinner && (
                        <div className="relative z-10 -mb-[2px]">
                          <CaptainHatSprite className="h-[13px] w-[26px]" />
                        </div>
                      )}
                      <AvatarSprite
                        avatarId={entry.avatarId}
                        animation={anim}
                        size={42}
                        allowReducedMotionPlayback
                      />
                    </div>
                  );
                })}
              </div>
              <div className="absolute inset-0 z-[4]">
                <PixelOceanWavesLayer isSinking={false} />
              </div>
            </div>
          </div>
        </div>

        {/* Controles simétricos (mismo panel rpg-panel que VersusPodiumView; sin inventar acciones no soportadas) */}
        <section className="rpg-panel flex flex-col items-center gap-3 p-4 sm:p-5">
          <div
            data-testid="captain-podium-actions-grid"
            className={`grid w-full max-w-xl grid-cols-1 gap-3 ${
              canReturnToLobby ? 'sm:grid-cols-2' : 'sm:grid-cols-1 sm:max-w-xs'
            }`}
          >
            {canReturnToLobby && (
              <button
                type="button"
                data-testid="captain-return-lobby-btn"
                disabled={actionLock !== null}
                onClick={handleReturnToLobbyClick}
                className="rpg-btn rpg-btn-gold min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs disabled:opacity-60"
              >
                {actionLock === 'lobby' ? 'VOLVIENDO...' : 'VOLVER AL LOBBY'}
              </button>
            )}
            <button
              type="button"
              data-testid="captain-podium-exit-btn"
              disabled={actionLock === 'exit'}
              onClick={() => setConfirmExitOpen(true)}
              className="rpg-btn rpg-btn-slate min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs disabled:opacity-60"
            >
              SALIR
            </button>
          </div>
        </section>

        {/* Modal de confirmación de salida (mismo diseño, capas, copy y accesibilidad que VersusPodiumView) */}
        {confirmExitOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirmar salida al menú"
            data-testid="captain-podium-exit-confirm-modal"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/80 px-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setConfirmExitOpen(false);
            }}
          >
            <div className="rpg-panel max-w-md border-[#E15759] bg-[#151B32] p-5 text-center">
              <h2 className="font-pixel-title text-sm text-[#F2ACA6]">
                ¿SALIR AL MENÚ PRINCIPAL?
              </h2>
              <p className="mt-2.5 font-pixel-body text-sm text-[#D8CCB6]">
                Si sales de la sala, te dirigiremos al menú principal y abandonarás la sesión actual.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  data-testid="captain-podium-exit-cancel-btn"
                  onClick={() => setConfirmExitOpen(false)}
                  className="rpg-btn rpg-btn-slate min-h-[44px] px-4 py-2 font-pixel-title text-xs"
                >
                  CANCELAR
                </button>
                <button
                  type="button"
                  data-testid="captain-podium-exit-confirm-btn"
                  onClick={handleConfirmExit}
                  className="rpg-btn rpg-btn-red min-h-[44px] px-4 py-2 font-pixel-title text-xs"
                >
                  SÍ, IR AL MENÚ
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
