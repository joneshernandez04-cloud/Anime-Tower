import React, { useMemo, useState } from 'react';
import type { TowerRushPublicState } from '../../game/roomTypes';
import { SURVIVAL_SEAT_META } from '../../game/survivalEngine';
import type { TowerId } from '../../game/towerIds';
import { PixelSceneBackdrop } from '../../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../../pixel/TopicPixelIcons';
import { AnimeTowerEmblem } from '../AnimeTowerEmblem';
import { AvatarSprite } from '../AvatarSprite';
import { TowerScene, type TowerSceneParticipant } from '../tower/TowerScene';
import { PixelUiIcon } from '../ui/PixelUiIcon';

export interface TowerRushPodiumViewProps {
  topicId: string;
  towerId?: TowerId | null;
  topicName: string;
  roomCode: string;
  towerRush: TowerRushPublicState;
  localPlayerId: string | null;
  errorBanner?: string | null;
  isReconnecting?: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenSettings: () => void;
  onReturnToLobby: () => void;
  onLeaveRoom: () => void;
  headerChatSlot?: React.ReactNode;
}

function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

export function formatElapsedClock(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
    return '00:00';
  }
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export const TowerRushPodiumView: React.FC<TowerRushPodiumViewProps> = ({
  topicId,
  towerId = null,
  topicName,
  roomCode,
  towerRush,
  localPlayerId,
  errorBanner = null,
  isReconnecting = false,
  soundEnabled,
  onToggleSound,
  onOpenSettings,
  onReturnToLobby,
  onLeaveRoom,
  headerChatSlot,
}) => {
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);

  const orderedPlayers = useMemo(() => {
    return [...towerRush.players].sort((a, b) => {
      const pa = a.placement ?? Number.MAX_SAFE_INTEGER;
      const pb = b.placement ?? Number.MAX_SAFE_INTEGER;
      if (pa !== pb) return pa - pb;
      return a.slot - b.slot;
    });
  }, [towerRush.players]);

  const winner = useMemo(() => {
    if (!towerRush.hasWinner || !towerRush.winnerPlayerId) return null;
    return orderedPlayers.find((p) => p.id === towerRush.winnerPlayerId) ?? null;
  }, [towerRush.hasWinner, towerRush.winnerPlayerId, orderedPlayers]);

  const podiumTowerParticipants: TowerSceneParticipant[] = useMemo(
    () =>
      [...towerRush.players]
        .sort((a, b) => a.slot - b.slot)
        .map((p) => {
          const seatMeta = SURVIVAL_SEAT_META[p.slot] ?? SURVIVAL_SEAT_META[0];
          const isWinner = winner?.id === p.id;
          return {
            id: p.id,
            name: p.name,
            avatarId: p.avatarId,
            floor: p.currentFloor,
            eliminated: p.status === 'locked_timeout' || p.status === 'left',
            animationOverride: isWinner
              ? 'victory'
              : p.status === 'locked_timeout' || p.status === 'left'
                ? 'defeat'
                : 'idle',
            isLocal: p.id === localPlayerId,
            accentHex: seatMeta.borderHex,
          };
        }),
    [towerRush.players, winner?.id, localPlayerId]
  );

  const questionRecap = towerRush.questionRecap ?? [];

  return (
    <div
      data-testid="tower-rush-podium-view"
      data-has-winner={winner ? 'true' : 'false'}
      className="app-screen-shell relative flex min-h-[100dvh] w-full flex-col bg-[#101426] text-[#F2E8D5]"
    >
      <PixelSceneBackdrop variant="arena" dimLevel="medium" />

      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <AnimeTowerEmblem compact />
            <span className="hidden sm:inline font-pixel-hud text-base text-[#77D8D5]">
              TOWER RUSH ({towerRush.totalFloors} PISOS) · SALA {roomCode}
            </span>
          </div>
          <div className="flex items-center gap-2">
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
          </div>
        </div>
      </header>

      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-5 px-4 py-6 sm:px-8">
        {isReconnecting && (
          <div
            role="status"
            className="border-2 border-[#D99B26] bg-[#302412] px-4 py-2 text-center font-pixel-body text-sm text-[#F0C66A]"
          >
            Reconectando con la sala...
          </div>
        )}
        {errorBanner && (
          <div
            role="alert"
            className="border-2 border-[#E15759] bg-[#2E141C] px-4 py-2 text-center font-pixel-body text-sm text-[#F2ACA6]"
          >
            {errorBanner}
          </div>
        )}

        {/* Headline Banner */}
        <section
          className={`rpg-panel p-5 sm:p-6 text-center ${
            winner ? 'border-[#F0C66A]' : 'border-[#E15759]'
          }`}
        >
          <div className="inline-flex items-center gap-2 font-pixel-hud text-lg text-[#77D8D5]">
            <TopicPixelIcon topicId={topicId} size={20} />
            <span>TOWER RUSH · {topicName.toUpperCase()}</span>
          </div>
          <h1
            data-testid="tower-rush-podium-headline"
            className={`mt-2 font-pixel-title text-lg sm:text-2xl px-text-shadow-lg ${
              winner ? 'text-[#F0C66A]' : 'text-[#F2ACA6]'
            }`}
          >
            {winner ? '¡TORRE COMPLETADA!' : 'Sin ganador — Torre sin completar'}
          </h1>
          {winner ? (
            <div className="mt-2 flex flex-col items-center gap-1">
              <p
                data-testid="tower-rush-podium-winner-name"
                className="font-pixel-body text-base font-bold text-[#FFFDF7]"
              >
                Ganador: {winner.name}
              </p>
              {towerRush.winnerElapsedMs !== null && (
                <p
                  data-testid="tower-rush-podium-winner-time"
                  className="inline-flex items-center gap-1.5 border border-[#F0C66A]/60 bg-[#2B2210] px-3 py-1 font-pixel-hud text-sm tracking-wider text-[#F0C66A]"
                >
                  <PixelUiIcon name="clock" size={16} />
                  <span>
                    Tiempo de finalización: {formatElapsedClock(towerRush.winnerElapsedMs)}
                  </span>
                </p>
              )}
            </div>
          ) : (
            <p className="mt-1.5 font-pixel-body text-sm text-[#D8CCB6]">
              Ningún competidor logró completar el piso {towerRush.totalFloors}.
            </p>
          )}
        </section>

        {/* Podium Cards + Shared Tower Preview */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_256px] lg:items-center">
          <section
            aria-label="Clasificación final Tower Rush"
            className={`grid grid-cols-1 gap-4 ${
              orderedPlayers.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
            }`}
          >
            {orderedPlayers.map((player) => {
              const isWinner = winner?.id === player.id;
              const seatMeta = SURVIVAL_SEAT_META[player.slot] ?? SURVIVAL_SEAT_META[0];
              const anim = isWinner
                ? 'victory'
                : player.status === 'locked_timeout' || player.status === 'left'
                  ? 'defeat'
                  : 'idle';

              return (
                <article
                  key={player.id}
                  data-testid={`tower-rush-podium-card-${player.id}`}
                  data-placement={player.placement ?? ''}
                  data-winner={isWinner ? 'true' : 'false'}
                  className={`rpg-panel flex flex-col items-center p-4 text-center ${
                    isWinner ? 'ring-2 ring-[#F0C66A] bg-[#1E2542]/95' : ''
                  }`}
                  style={{
                    borderColor: isWinner ? '#F0C66A' : seatMeta.borderHex,
                  }}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span
                      className={`border border-[#080B16] px-2 py-0.5 font-pixel-title text-xs ${
                        isWinner
                          ? 'bg-[#F0C66A] text-[#101426]'
                          : 'bg-[#101426] text-[#F2E8D5]'
                      }`}
                    >
                      {player.placement ?? '—'}º
                    </span>
                    <span
                      className={`font-pixel-hud text-xs uppercase ${
                        isWinner
                          ? 'text-[#F0C66A]'
                          : player.status === 'locked_timeout'
                            ? 'text-[#F2ACA6]'
                            : 'text-[#A6B4CC]'
                      }`}
                    >
                      {isWinner
                        ? 'GANADOR'
                        : player.status === 'locked_timeout'
                          ? 'BLOQUEADO'
                          : player.status === 'left'
                            ? 'ABANDONÓ'
                            : 'FINALIZADO'}
                    </span>
                  </div>

                  <div className="my-3 flex h-24 items-end justify-center">
                    <AvatarSprite
                      avatarId={player.avatarId}
                      animation={anim}
                      size={isWinner ? 78 : 66}
                      trimHeadroom
                      allowReducedMotionPlayback={isWinner}
                      title={`Avatar de ${player.name}`}
                    />
                  </div>

                  <p className="max-w-full truncate font-pixel-title text-xs sm:text-sm text-[#FFFDF7] px-text-shadow">
                    {player.name}
                    {player.id === localPlayerId ? ' (Tú)' : ''}
                  </p>

                  <dl className="mt-3 grid w-full grid-cols-2 gap-1.5 text-left font-pixel-hud text-xs">
                    <div className="rpg-inset px-2 py-1">
                      <dt className="text-[#8E9DB8]">PISO MÁX</dt>
                      <dd className="text-[#F0C66A]">
                        {player.highestFloorReached}/{towerRush.totalFloors}
                      </dd>
                    </div>
                    <div className="rpg-inset px-2 py-1">
                      <dt className="text-[#8E9DB8]">COMPLETADOS</dt>
                      <dd className="text-[#77D8D5]">
                        {player.floorsCompletedByAnswer}/{towerRush.totalFloors}
                      </dd>
                    </div>
                    <div className="rpg-inset px-2 py-1">
                      <dt className="text-[#8E9DB8]">ACIERTOS</dt>
                      <dd className="text-[#86EFAC]">{player.correctAnswers}</dd>
                    </div>
                    <div className="rpg-inset px-2 py-1">
                      <dt className="text-[#8E9DB8]">FALLOS</dt>
                      <dd className="text-[#F2ACA6]">{player.wrongAttempts}</dd>
                    </div>
                    <div className="rpg-inset col-span-2 flex items-center justify-between px-2 py-1">
                      <dt className="text-[#8E9DB8]">TIEMPO ACIERTOS</dt>
                      <dd className="text-[#FFFDF7]">
                        {formatSeconds(player.totalCorrectTimeMs)}
                      </dd>
                    </div>
                  </dl>
                </article>
              );
            })}
          </section>

          <div className="flex justify-center">
            <div className="w-full max-w-[264px]">
              <TowerScene
                topicId={topicId}
                towerId={towerId}
                mode="infinite"
                maxFloors={towerRush.totalFloors}
                participants={podiumTowerParticipants}
                focusFloor={towerRush.totalFloors}
                cameraMode="zoom"
                layout="embedded"
                showBackdrop
                testId="tower-rush-podium-tower-scene"
                className="min-h-[360px] sm:min-h-[410px] border-2 border-[#080B16]"
              />
            </div>
          </div>
        </div>

        {/* Question Recap Section (mirrors VersusPodiumView design) */}
        {questionRecap.length > 0 && (
          <section
            data-testid="tower-rush-podium-question-recap"
            aria-label="Resumen de preguntas de la torre"
            className="rpg-panel-dark p-4 sm:p-5"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#2D385C] pb-2.5">
              <p className="font-pixel-title text-xs sm:text-sm text-[#77D8D5]">
                RECORRIDO DE LA TORRE
              </p>
              <span className="font-pixel-hud text-xs uppercase text-[#A6B4CC]">
                {questionRecap.length} PISOS
              </span>
            </div>

            <div className="flex flex-col gap-3">
              {questionRecap.map((item) => {
                const obviousLower = (item.mostObviousAnswer ?? '')
                  .trim()
                  .toLowerCase();
                const otherPossibleAnswers = item.possibleAnswers.filter(
                  (ans) => ans.trim().toLowerCase() !== obviousLower
                );

                return (
                  <article
                    key={`recap-floor-${item.floor}`}
                    data-testid={`tower-rush-recap-floor-${item.floor}`}
                    className="border-2 border-[#2D385C] bg-[#101426]/90 p-3.5 text-left"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="border border-[#080B16] bg-[#1D2542] px-2 py-0.5 font-pixel-title text-[11px] text-[#F0C66A]">
                        PISO {item.floor}
                      </span>
                    </div>

                    <p className="mt-2 font-pixel-body text-sm font-bold text-[#FFFDF7]">
                      {item.question}
                    </p>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {item.mostObviousAnswer && (
                        <span
                          data-testid={`tower-rush-recap-obvious-${item.floor}`}
                          className="border border-[#F0C66A] bg-[#2B2210] px-2 py-0.5 font-pixel-body text-xs font-bold text-[#F0C66A]"
                        >
                          Más obvia: {item.mostObviousAnswer}
                        </span>
                      )}
                      {otherPossibleAnswers.map((ans) => (
                        <span
                          key={`${item.floor}-${ans}`}
                          className="border border-[#2D385C] bg-[#151B32] px-2 py-0.5 font-pixel-body text-xs text-[#D8CCB6]"
                        >
                          {ans}
                        </span>
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Action Controls (no countdown text, immediate return to lobby) */}
        <section className="rpg-panel flex flex-col items-center gap-3 p-4 sm:p-5">
          <div className="grid w-full max-w-xl grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              data-testid="tower-rush-podium-return-lobby-btn"
              onClick={onReturnToLobby}
              className="rpg-btn rpg-btn-gold min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs"
            >
              VOLVER A LA SALA
            </button>
            <button
              type="button"
              data-testid="tower-rush-podium-exit-btn"
              onClick={() => setConfirmExitOpen(true)}
              className="rpg-btn rpg-btn-slate min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs"
            >
              SALIR
            </button>
          </div>
        </section>
      </main>

      {confirmExitOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar salida"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/80 px-4"
        >
          <div className="rpg-panel max-w-md border-[#E15759] bg-[#151B32] p-5 text-center">
            <h2 className="font-pixel-title text-sm text-[#F2ACA6]">
              ¿SALIR AL MENÚ?
            </h2>
            <p className="mt-2.5 font-pixel-body text-sm text-[#D8CCB6]">
              Si sales ahora abandonarás la sala actual.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setConfirmExitOpen(false)}
                className="rpg-btn rpg-btn-slate min-h-[44px] px-4 py-2 font-pixel-title text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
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
