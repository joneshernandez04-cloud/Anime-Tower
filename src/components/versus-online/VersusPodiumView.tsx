import React, { useEffect, useMemo, useState } from 'react';
import type {
  VersusLostRoundRecord,
  VersusPlayerPublicState,
  VersusPublicState,
} from '../../game/roomTypes';
import { SURVIVAL_SEAT_META } from '../../game/survivalEngine';
import type { TowerId } from '../../game/towerIds';
import { PixelIcon } from '../../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../../pixel/TopicPixelIcons';
import { AnimeTowerEmblem } from '../AnimeTowerEmblem';
import { AvatarSprite } from '../AvatarSprite';
import { TowerScene, type TowerSceneParticipant } from '../tower/TowerScene';

export interface VersusPodiumViewProps {
  topicId: string;
  /** Shared tower used during the Versus Online match */
  towerId?: TowerId | null;
  topicName: string;
  roomCode: string;
  versus: VersusPublicState;
  localPlayerId: string | null;
  /** Possible valid answers from the decisive final round (fallback) */
  decisiveValidAnswers?: readonly string[];
  /** Rounds where at least one player was eliminated (shown below action buttons) */
  lostRounds?: readonly VersusLostRoundRecord[];
  clockOffsetMs?: number;
  errorBanner?: string | null;
  isReconnecting?: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenSettings: () => void;
  onVoteRematch: (accept: boolean) => void;
  onReturnToLobby?: () => void;
  onLeaveRoom: () => void;
  headerChatSlot?: React.ReactNode;
}

function getPlacementLabel(placement: number | null, isTied: boolean): string {
  if (placement === null) return '—';
  const base =
    placement === 1
      ? '1º'
      : placement === 2
        ? '2º'
        : placement === 3
          ? '3º'
          : `${placement}º`;
  return isTied ? `${base} (Empate)` : base;
}

export const VersusPodiumView: React.FC<VersusPodiumViewProps> = ({
  topicId,
  towerId = null,
  topicName,
  roomCode,
  versus,
  localPlayerId,
  decisiveValidAnswers = [],
  lostRounds = [],
  clockOffsetMs = 0,
  errorBanner = null,
  isReconnecting = false,
  soundEnabled,
  onToggleSound,
  onOpenSettings,
  onVoteRematch,
  onReturnToLobby,
  onLeaveRoom,
  headerChatSlot,
}) => {
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);

  const orderedPlayers = useMemo(() => {
    return [...versus.players].sort((a, b) => {
      const pa = a.placement ?? Number.MAX_SAFE_INTEGER;
      const pb = b.placement ?? Number.MAX_SAFE_INTEGER;
      if (pa !== pb) return pa - pb;
      if (b.score !== a.score) return b.score - a.score;
      return a.slot - b.slot;
    });
  }, [versus.players]);

  const placementCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const p of orderedPlayers) {
      if (p.placement !== null) {
        counts.set(p.placement, (counts.get(p.placement) ?? 0) + 1);
      }
    }
    return counts;
  }, [orderedPlayers]);

  const soleWinner: VersusPlayerPublicState | null =
    versus.hasWinner && !versus.isTie && versus.winnerPlayerIds.length === 1
      ? orderedPlayers.find((p) => p.id === versus.winnerPlayerIds[0]) ?? null
      : null;

  const localPlayer = orderedPlayers.find((p) => p.id === localPlayerId) ?? null;
  const rematchAcceptedPlayers = orderedPlayers.filter(
    (p) => p.connected && p.rematchVote === 'accepted'
  );
  const canReturnToLobby = Boolean(localPlayer?.isHost && onReturnToLobby);
  const referenceAnswersToShow =
    decisiveValidAnswers.length > 0
      ? decisiveValidAnswers
      : (versus.reveal?.validReferenceAnswers ?? []);

  const headline = soleWinner
    ? `¡${soleWinner.name.toUpperCase()} GANA!`
    : orderedPlayers.every((p) => p.placement === 1)
      ? '¡EMPATE MÚLTIPLE EN 1º PUESTO!'
      : 'EMPATE SIN GANADOR INDIVIDUAL';

  const podiumTowerParticipants: TowerSceneParticipant[] = useMemo(
    () =>
      [...versus.players]
        .sort((a, b) => a.slot - b.slot)
        .map((player) => {
          const seatMeta =
            SURVIVAL_SEAT_META[player.slot] ?? SURVIVAL_SEAT_META[0];
          const isWinner = soleWinner?.id === player.id;
          return {
            id: player.id,
            name: player.name,
            avatarId: player.avatarId,
            floor: Math.max(1, player.currentFloor),
            eliminated: !isWinner,
            animationOverride: isWinner ? 'victory' : 'defeat',
            isLocal: player.id === localPlayerId,
            accentHex: seatMeta.borderHex,
          };
        }),
    [versus.players, soleWinner, localPlayerId]
  );

  const highestFloor = useMemo(
    () =>
      versus.players.reduce(
        (max, p) => Math.max(max, Math.max(1, p.currentFloor)),
        Math.max(1, versus.currentFloor)
      ),
    [versus.players, versus.currentFloor]
  );

  return (
    <div
      data-testid="versus-podium-view"
      className="app-screen-shell relative flex w-full flex-col bg-[#101426] text-[#F2E8D5]"
    >
      <PixelSceneBackdrop variant="arena" dimLevel="medium" />

      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AnimeTowerEmblem compact />
            <span className="hidden sm:inline-flex items-center gap-1.5 border border-[#2A3555] bg-[#101426] px-2.5 py-1 font-pixel-hud text-sm text-[#A6B4CC]">
              SALA {roomCode}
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
          </div>
        </div>
      </header>

      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-6 px-4 py-6 sm:px-8">
        {isReconnecting && (
          <div
            role="status"
            data-testid="versus-podium-reconnecting"
            className="border-2 border-[#D99B26] bg-[#302412] px-4 py-2 text-center font-pixel-body text-sm text-[#F0C66A]"
          >
            Reconectando con la sala...
          </div>
        )}
        {errorBanner && (
          <div
            role="alert"
            data-testid="versus-podium-error"
            className="border-2 border-[#E15759] bg-[#2E141C] px-4 py-2 text-center font-pixel-body text-sm text-[#F2ACA6]"
          >
            {errorBanner}
          </div>
        )}
        {/* Headline Banner */}
        <section className="rpg-panel border-[#F0C66A] p-5 sm:p-6 text-center">
          <div className="inline-flex items-center gap-2 font-pixel-hud text-lg text-[#77D8D5]">
            <TopicPixelIcon topicId={topicId} size={20} />
            <span>VERSUS ONLINE · {topicName.toUpperCase()}</span>
          </div>
          <h1
            data-testid="versus-podium-headline"
            className="mt-2 font-pixel-title text-lg sm:text-2xl text-[#F0C66A] px-text-shadow-lg"
          >
            {headline}
          </h1>
          <p className="mt-1.5 font-pixel-body text-sm text-[#D8CCB6]">
            {soleWinner
              ? `${soleWinner.name} conquistó la torre tras ${Math.max(1, versus.roundId)} ${versus.roundId === 1 ? 'ronda' : 'rondas'}.`
              : 'Todos los participantes restantes cayeron simultáneamente; las posiciones empatadas se conservan en el registro.'}
          </p>
        </section>

        {/* Shared TowerScene + Podium Cards (2 to 4 Participants) */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_256px] lg:items-center">
          <section
            aria-label="Clasificación final"
            className={`grid grid-cols-1 gap-4 ${
              orderedPlayers.length >= 4
                ? 'sm:grid-cols-2'
                : orderedPlayers.length === 3
                  ? 'sm:grid-cols-3'
                  : 'sm:grid-cols-2'
            }`}
          >
          {orderedPlayers.map((player) => {
            const isSoleWinner = soleWinner?.id === player.id;
            const isTied =
              player.placement !== null &&
              (placementCounts.get(player.placement) ?? 0) > 1;
            const seatMeta = SURVIVAL_SEAT_META[player.slot] ?? SURVIVAL_SEAT_META[0];
            const floorsCleared = Math.max(0, player.currentFloor - 1);
            const anim = isSoleWinner ? 'victory' : 'defeat';

            return (
              <article
                key={player.id}
                data-testid={`versus-podium-card-${player.id}`}
                data-placement={player.placement ?? ''}
                data-winner={isSoleWinner ? 'true' : 'false'}
                className={`rpg-panel flex flex-col items-center p-4 text-center ${
                  isSoleWinner ? 'ring-2 ring-[#F0C66A] bg-[#1E2542]/95' : ''
                }`}
                style={{
                  borderColor: isSoleWinner ? '#F0C66A' : seatMeta.borderHex,
                }}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className={`border border-[#080B16] px-2 py-0.5 font-pixel-title text-xs ${
                      isSoleWinner
                        ? 'bg-[#F0C66A] text-[#101426]'
                        : 'bg-[#101426] text-[#F2E8D5]'
                    }`}
                  >
                    {getPlacementLabel(player.placement, isTied)}
                  </span>
                  <span
                    className={`font-pixel-hud text-xs uppercase ${
                      isSoleWinner ? 'text-[#F0C66A]' : 'text-[#F2ACA6]'
                    }`}
                  >
                    {isSoleWinner
                      ? 'VICTORIA'
                      : isTied && player.placement === 1
                        ? 'EMPATE'
                        : 'ELIMINADO'}
                  </span>
                </div>

                <div className="my-3 flex h-24 items-end justify-center">
                  <AvatarSprite
                    avatarId={player.avatarId}
                    animation={anim}
                    size={isSoleWinner ? 78 : 66}
                    trimHeadroom
                    allowReducedMotionPlayback={isSoleWinner}
                    title={`Avatar de ${player.name}`}
                  />
                </div>

                <p className="max-w-full truncate font-pixel-title text-xs sm:text-sm text-[#FFFDF7] px-text-shadow">
                  {player.name}
                  {player.id === localPlayerId ? ' (Tú)' : ''}
                </p>

                <div className="mt-2 flex flex-wrap items-center justify-center gap-2 font-pixel-hud text-sm text-[#A6B4CC]">
                  <span>
                    {floorsCleared} {floorsCleared === 1 ? 'piso' : 'pisos'}
                  </span>
                  <span>·</span>
                  <span className="text-[#77D8D5]">{player.score} pts</span>
                </div>

                {/* Rematch Vote Badge */}
                <div className="mt-2.5">
                  <span
                    className={`inline-block border border-[#080B16] px-2 py-0.5 font-pixel-hud text-xs uppercase ${
                      player.rematchVote === 'accepted'
                        ? 'bg-[#2E8B57] text-[#FFFDF7]'
                        : !player.connected || player.rematchVote === 'declined'
                          ? 'bg-[#3A435E] text-[#A6B4CC]'
                          : 'bg-[#101426] text-[#D8CCB6]'
                    }`}
                  >
                    {player.rematchVote === 'accepted'
                      ? 'REVANCHA LISTA'
                      : !player.connected
                        ? 'DESCONECTADO'
                        : player.rematchVote === 'declined'
                          ? 'NO PARTICIPA'
                          : 'ESPERANDO...'}
                  </span>
                </div>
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
                participants={podiumTowerParticipants}
                focusFloor={highestFloor}
                cameraMode="zoom"
                layout="embedded"
                showBackdrop
                testId="versus-podium-tower-scene"
                className="min-h-[360px] sm:min-h-[410px] border-2 border-[#080B16]"
              />
            </div>
          </div>
        </div>

        {/* Symmetrical Action Controls (no left text block) + Live Button Press Notification */}
        <section className="rpg-panel flex flex-col items-center gap-3 p-4 sm:p-5">
          <div
            data-testid="versus-podium-actions-grid"
            className={`grid w-full max-w-2xl grid-cols-1 gap-3 ${
              canReturnToLobby ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
            }`}
          >
            <button
              type="button"
              data-testid="versus-podium-rematch-btn"
              disabled={
                !localPlayer ||
                !localPlayer.connected ||
                localPlayer.rematchVote === 'accepted'
              }
              onClick={() => onVoteRematch(true)}
              className="rpg-btn rpg-btn-gold min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs disabled:opacity-60"
            >
              {localPlayer?.rematchVote === 'accepted' ? (
                <span className="inline-flex items-center justify-center gap-1.5">
                  REVANCHA
                  <PixelIcon name="check" size={14} />
                </span>
              ) : (
                'REVANCHA'
              )}
            </button>
            {canReturnToLobby && (
              <button
                type="button"
                data-testid="versus-podium-return-lobby-btn"
                onClick={onReturnToLobby}
                className="rpg-btn rpg-btn-cyan min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs"
              >
                VOLVER A LA SALA
              </button>
            )}
            <button
              type="button"
              data-testid="versus-podium-exit-btn"
              onClick={() => setConfirmExitOpen(true)}
              className="rpg-btn rpg-btn-slate min-h-[48px] w-full px-4 py-2.5 font-pixel-title text-xs"
            >
              SALIR
            </button>
          </div>

          {rematchAcceptedPlayers.length > 0 && (
            <p
              data-testid="versus-podium-button-status"
              role="status"
              aria-live="polite"
              className="text-center font-pixel-hud text-sm tracking-wide text-[#F0C66A]"
            >
              {`${rematchAcceptedPlayers.map((p) => p.name).join(', ')} ${
                rematchAcceptedPlayers.length === 1
                  ? 'ha pulsado REVANCHA'
                  : 'han pulsado REVANCHA'
              }`}
            </p>
          )}
        </section>

        {/* Lost-Round Pagoda Journey (Below Action Buttons) */}
        {lostRounds.length > 0 ? (
          <section
            data-testid="versus-podium-valid-answers"
            aria-label="Preguntas donde cayeron los jugadores"
            className="rpg-panel-dark p-4 sm:p-5"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#2D385C] pb-2.5">
              <p className="font-pixel-title text-xs sm:text-sm text-[#77D8D5]">
                RECORRIDO DE CAÍDAS
              </p>
              <span className="font-pixel-hud text-xs uppercase text-[#A6B4CC]">
                {lostRounds.length}{' '}
                {lostRounds.length === 1 ? 'RONDA DECISIVA' : 'RONDAS DECISIVAS'}
              </span>
            </div>

            <div className="flex flex-col gap-3">
              {lostRounds.map((round) => {
                const obviousLower = (round.mostObviousAnswer ?? '')
                  .trim()
                  .toLowerCase();
                const otherValidAnswers = round.validReferenceAnswers.filter(
                  (ans) => ans.trim().toLowerCase() !== obviousLower
                );
                const eliminatedNames = round.playerAnswers
                  .filter((pa) => pa.eliminatedThisRound)
                  .map((pa) => pa.playerName);

                return (
                  <article
                    key={`lost-round-${round.roundId}`}
                    data-testid={`versus-lost-round-${round.roundId}`}
                    className="border-2 border-[#2D385C] bg-[#101426]/90 p-3.5 text-left"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="border border-[#080B16] bg-[#1D2542] px-2 py-0.5 font-pixel-title text-[11px] text-[#F0C66A]">
                        {round.isSuddenDeath
                          ? `MUERTE SÚBITA · RONDA ${round.roundId}`
                          : `PISO ${round.floor} · RONDA ${round.roundId}`}
                      </span>
                      <span className="font-pixel-hud text-xs uppercase text-[#F2ACA6]">
                        {eliminatedNames.length > 0
                          ? `Cayó: ${eliminatedNames.join(', ')}`
                          : 'Empate'}
                      </span>
                    </div>

                    <p className="mt-2 font-pixel-body text-sm font-bold text-[#FFFDF7]">
                      {round.prompt}
                    </p>

                    <div className="mt-2.5 space-y-1 text-sm font-pixel-body">
                      {round.mostObviousAnswer && (
                        <p className="text-[#A6B4CC]">
                          Respuesta más obvia:{' '}
                          <strong className="font-bold text-[#77D8D5]">
                            {round.mostObviousAnswer}
                          </strong>
                        </p>
                      )}
                      {otherValidAnswers.length > 0 && (
                        <p className="text-[#A6B4CC]">
                          Otras respuestas válidas:{' '}
                          <span className="text-[#F2E8D5]">
                            {otherValidAnswers.slice(0, 8).join(' · ')}
                          </span>
                        </p>
                      )}
                    </div>

                    {round.playerAnswers.length > 0 && (
                      <div className="mt-3 border-t border-[#2D385C]/80 pt-2.5">
                        <p className="mb-1.5 font-pixel-hud text-xs uppercase tracking-wider text-[#A6B4CC]">
                          Respuestas de los jugadores
                        </p>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {round.playerAnswers.map((pa) => {
                            const seatMeta =
                              SURVIVAL_SEAT_META[pa.slot] ??
                              SURVIVAL_SEAT_META[0];
                            return (
                              <div
                                key={`${round.roundId}-${pa.playerId}`}
                                className="flex items-center justify-between gap-2 border border-[#252F52] bg-[#151B32]/90 px-2.5 py-1.5 text-xs"
                              >
                                <span
                                  className="truncate font-pixel-body font-bold"
                                  style={{ color: seatMeta.borderHex }}
                                >
                                  {pa.playerName}
                                  {pa.playerId === localPlayerId ? ' (Tú)' : ''}
                                </span>
                                <span
                                  className={`truncate font-pixel-body ${
                                    pa.canonicalName
                                      ? 'font-bold text-[#8FE3B4]'
                                      : 'text-[#F2ACA6]'
                                  }`}
                                >
                                  {pa.canonicalName ?? 'Sin respuesta'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        ) : (
          referenceAnswersToShow.length > 0 && (
            <section
              data-testid="versus-podium-valid-answers"
              aria-label="Posibles respuestas correctas de la ronda final"
              className="rpg-panel-dark p-4 text-center"
            >
              <p className="font-pixel-hud text-sm tracking-[0.12em] text-[#77D8D5] uppercase">
                POSIBLES RESPUESTAS CORRECTAS (RONDA DECISIVA)
              </p>
              <p className="mt-1.5 font-pixel-body text-sm font-bold text-[#FCE6A6]">
                {referenceAnswersToShow.slice(0, 6).join(' · ')}
              </p>
            </section>
          )
        )}

        {/* Exit Confirmation Modal -> redirects to main menu */}
        {confirmExitOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirmar salida al menú"
            data-testid="versus-podium-exit-confirm-modal"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B16]/80 px-4"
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
                  data-testid="versus-podium-exit-cancel-btn"
                  onClick={() => setConfirmExitOpen(false)}
                  className="rpg-btn rpg-btn-slate min-h-[44px] px-4 py-2 font-pixel-title text-xs"
                >
                  CANCELAR
                </button>
                <button
                  type="button"
                  data-testid="versus-podium-exit-confirm-btn"
                  onClick={() => {
                    setConfirmExitOpen(false);
                    onLeaveRoom();
                  }}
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
