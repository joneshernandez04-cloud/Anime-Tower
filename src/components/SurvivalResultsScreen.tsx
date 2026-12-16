import React from 'react';
import { SURVIVAL_SEAT_META } from '../game/survivalEngine';
import type { SurvivalMatchSummary } from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AvatarPortrait } from './AvatarSprite';
import { TowerScene } from './tower/TowerScene';

interface SurvivalResultsScreenProps {
  summary: SurvivalMatchSummary;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  onOpenSettings?: () => void;
  onPlayAgain: () => void;
  onEditSetup: () => void;
  onBackToMenu: () => void;
}

const RANK_LABELS = ['1.º LUGAR', '2.º LUGAR', '3.º LUGAR', '4.º LUGAR'];

export const SurvivalResultsScreen: React.FC<SurvivalResultsScreenProps> = ({
  summary,
  soundEnabled = true,
  onToggleSound,
  onOpenSettings,
  onPlayAgain,
  onEditSetup,
  onBackToMenu,
}) => {
  const winnerSeat = SURVIVAL_SEAT_META[summary.winner.slot];
  const lastTower = summary.towerHistory[summary.towerHistory.length - 1];
  const finalTopicId = lastTower?.topicId ?? 'naruto';
  const finalFocusFloor = Math.max(1, (lastTower?.floorsCleared ?? 0) + 1);
  const survivalTowerParticipants = [...summary.podium]
    .sort((a, b) => a.slot - b.slot)
    .map((p) => {
      const seat = SURVIVAL_SEAT_META[p.slot];
      const isWinner = p.id === summary.winner.id;
      const resolvedAvatarId =
        p.avatarId ||
        summary.config.playerAvatars?.[p.slot] ||
        'classic_climber';
      return {
        id: p.id,
        name: p.name,
        avatarId: resolvedAvatarId,
        floor: isWinner
          ? finalFocusFloor
          : Math.max(1, finalFocusFloor > 1 ? finalFocusFloor - 1 : 1),
        eliminated: !isWinner,
        animationOverride: (isWinner ? 'victory' : 'defeat') as
          | 'victory'
          | 'defeat',
        isLocal: isWinner,
        accentHex: seat.borderHex,
      };
    });

  return (
    <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
      <PixelSceneBackdrop variant="arena" dimLevel="medium" />

      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
          <AnimeTowerEmblem compact />

          <div className="flex items-center gap-2.5">
            {onToggleSound && (
              <button
                type="button"
                onClick={onToggleSound}
                aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
                className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
              >
                <PixelIcon name={soundEnabled ? 'soundOn' : 'soundOff'} size={18} />
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Abrir configuración"
                className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
              >
                <PixelIcon name="gear" size={18} />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-6 sm:px-8 sm:py-8">
        {/* Winner Hero Banner + Final Shared TowerScene */}
        <section
          data-testid="survival-winner-hero"
          className={`${winnerSeat.panelClass} grid grid-cols-1 gap-6 p-6 sm:p-8 lg:grid-cols-[1fr_248px] lg:items-center`}
        >
          <div>
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="rpg-inset flex h-18 w-18 shrink-0 items-center justify-center border-[#F0C66A]">
                <PixelIcon name="crown" size={42} />
              </div>
              <div>
                <p className="inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.14em] text-[#F0C66A] uppercase">
                  <PixelIcon name={winnerSeat.iconName} size={18} />
                  ÚLTIMO SOBREVIVIENTE · {winnerSeat.code} ({winnerSeat.colorName})
                </p>
                <h1
                  data-testid="survival-winner-name"
                  className="mt-1.5 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.35] text-[#FFFDF7] px-text-shadow-lg"
                >
                  {summary.winner.name.toUpperCase()}
                </h1>
                <div className="mt-2.5 flex flex-wrap items-center gap-3">
                  <div
                    className="flex items-center gap-1"
                    aria-label={`${summary.winner.lives} de ${summary.winner.maxLives} vidas restantes`}
                  >
                    {Array.from({ length: summary.winner.maxLives }, (_, h) => (
                      <PixelIcon
                        key={h}
                        name={h < summary.winner.lives ? 'heart' : 'heartEmpty'}
                        size={18}
                      />
                    ))}
                  </div>
                  <span className="font-pixel-body text-sm text-[#D8CCB6]">
                    Sobrevivió a{' '}
                    <strong className="text-[#F0C66A]">
                      {summary.totalTowersPlayed}{' '}
                      {summary.totalTowersPlayed === 1 ? 'torre' : 'torres'}
                    </strong>{' '}
                    ({summary.totalFloorsCleared} pisos totales)
                  </span>
                </div>
              </div>
            </div>

            <div className="rpg-inset px-5 py-3 text-left sm:text-right shrink-0">
              <p className="font-pixel-hud text-lg leading-none text-[#C4D0E5] uppercase">
                PUNTUACIÓN GANADORA
              </p>
              <p className="mt-1 font-pixel-hud text-4xl leading-none text-[#F0C66A]">
                {summary.winner.score} PTS
              </p>
            </div>
          </div>

          {/* Primary Action Buttons positioned above the fold inside Hero */}
          <div className="mt-6 flex flex-wrap items-center gap-3 border-t-2 border-[#394D70]/60 pt-5">
            <button
              type="button"
              data-testid="survival-play-again-btn"
              onClick={onPlayAgain}
              className="rpg-btn rpg-btn-gold min-h-[48px] px-5 py-2 font-pixel-title text-xs sm:text-sm tracking-wider"
            >
              <PixelIcon name="restart" size={18} tone="dark" />
              JUGAR DE NUEVO
            </button>

            <button
              type="button"
              data-testid="survival-edit-setup-btn"
              onClick={onEditSetup}
              className="rpg-btn rpg-btn-emerald min-h-[48px] px-4 py-2 font-pixel-body text-base font-bold"
            >
              <PixelIcon name="heart" size={16} />
              Cambiar jugadores y vidas
            </button>

            <button
              type="button"
              onClick={onBackToMenu}
              className="rpg-btn rpg-btn-slate min-h-[48px] px-4 py-2 font-pixel-body text-base font-bold"
            >
              <PixelIcon name="home" size={16} />
              Menú principal
            </button>
          </div>
          </div>

          <div className="flex justify-center">
            <div className="w-full max-w-[264px]">
              <TowerScene
                topicId={finalTopicId}
                mode="infinite"
                participants={survivalTowerParticipants}
                focusFloor={finalFocusFloor}
                cameraMode="zoom"
                layout="embedded"
                showBackdrop
                testId="survival-results-tower-scene"
                className="min-h-[360px] border-2 border-[#080B16]"
              />
            </div>
          </div>
        </section>

        {/* Final Podium (1st - 4th) */}
        <section
          aria-label="Podio final de Supervivencia"
          data-testid="survival-podium"
          className="rpg-panel-dark mt-6 p-5 sm:p-6"
        >
          <div className="flex items-center justify-between gap-3 border-b-2 border-[#394D70] pb-3">
            <h2 className="inline-flex items-center gap-2 font-pixel-title text-sm sm:text-base text-[#F0C66A] px-text-shadow">
              <PixelIcon name="trophy" size={18} />
              PODIO FINAL
            </h2>
            <span className="font-pixel-hud text-xl text-[#7FB5A4]">
              {summary.podium.length} PARTICIPANTES
            </span>
          </div>

          <div className="mt-4 space-y-3">
            {summary.podium.map((player, index) => {
              const seat = SURVIVAL_SEAT_META[player.slot];
              const isFirst = index === 0;

              return (
                <div
                  key={player.id}
                  data-testid={`survival-podium-rank-${index + 1}`}
                  className={`flex flex-col gap-3 border-2 p-4 sm:flex-row sm:items-center sm:justify-between ${
                    isFirst
                      ? 'border-[#F0C66A] bg-[#242F52]'
                      : 'border-[#394D70] bg-[#151B32]'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`rpg-inset flex h-11 w-11 shrink-0 items-center justify-center font-pixel-hud text-2xl leading-none ${
                        isFirst ? 'border-[#F0C66A] text-[#F0C66A]' : 'text-[#C4D0E5]'
                      }`}
                    >
                      {index + 1}.º
                    </div>

                    <AvatarPortrait
                      avatarId={
                        player.avatarId ||
                        summary.config.playerAvatars?.[player.slot] ||
                        'classic_climber'
                      }
                      size={34}
                      alt=""
                    />

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <PixelIcon
                          name={player.eliminated ? 'skull' : seat.iconName}
                          size={16}
                        />
                        <span
                          className={`font-pixel-hud text-lg leading-none ${seat.textAccentClass}`}
                        >
                          {RANK_LABELS[index] ?? `${index + 1}.º`} · {seat.code}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate font-pixel-body text-lg font-bold text-[#FFFDF7]">
                        {player.name}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 sm:justify-end">
                    {/* Remaining Lives or Eliminated */}
                    <div
                      className="flex items-center gap-1"
                      aria-label={
                        player.eliminated
                          ? 'Eliminado'
                          : `${player.lives} de ${player.maxLives} vidas restantes`
                      }
                    >
                      {player.eliminated ? (
                        <span className="rpg-inset px-2.5 py-1 font-pixel-hud text-base leading-none text-[#F2ACA6]">
                          ELIMINADO
                        </span>
                      ) : (
                        Array.from({ length: player.maxLives }, (_, h) => (
                          <PixelIcon
                            key={h}
                            name={h < player.lives ? 'heart' : 'heartEmpty'}
                            size={15}
                          />
                        ))
                      )}
                    </div>

                    <div className="rpg-inset flex items-center gap-3.5 px-3 py-1.5 font-pixel-hud text-lg leading-none">
                      <span className="text-[#77D8D5]">
                        {player.floorsCleared}{' '}
                        {player.floorsCleared === 1 ? 'PISO' : 'PISOS'}
                      </span>
                      <span className="text-[#F0C66A]">{player.score} PTS</span>
                      {player.fastestSeconds !== null && (
                        <span className="inline-flex items-center gap-1 text-[#7FB5A4]">
                          <PixelIcon name="spark" size={14} />
                          <span className="sr-only">Respuesta más rápida: </span>
                          {player.fastestSeconds}s
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Played Towers History */}
        <section
          aria-label="Torres recorridas durante la partida"
          className="rpg-panel-dark mt-6 p-5 sm:p-6"
        >
          <div className="flex items-center justify-between gap-3 border-b-2 border-[#394D70] pb-3">
            <h2 className="inline-flex items-center gap-2 font-pixel-title text-sm sm:text-base text-[#7FB5A4] px-text-shadow">
              <PixelIcon name="roulette" size={18} />
              TORRES RECORRIDAS
            </h2>
            <span className="font-pixel-hud text-xl text-[#C4D0E5]">
              {summary.towerHistory.length}{' '}
              {summary.towerHistory.length === 1 ? 'RONDA' : 'RONDAS'}
            </span>
          </div>

          <div className="mt-4 space-y-3">
            {summary.towerHistory.map((tower) => {
              const fallenSeat = SURVIVAL_SEAT_META[tower.fallenPlayerSlot];
              return (
                <div
                  key={`${tower.roundNumber}-${tower.topicId}`}
                  className="rpg-inset p-4"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center border-2 border-[#394D70] bg-[#151B32]">
                        <TopicPixelIcon topicId={tower.topicId} size={24} />
                      </div>
                      <div className="min-w-0">
                        <p className="font-pixel-hud text-base leading-none text-[#7FB5A4]">
                          RONDA {tower.roundNumber} · {tower.floorsCleared}{' '}
                          {tower.floorsCleared === 1
                            ? 'PISO SUPERADO'
                            : 'PISOS SUPERADOS'}
                        </p>
                        <p className="mt-0.5 truncate font-pixel-body text-base font-bold text-[#FFFDF7]">
                          {tower.topicName}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 font-pixel-body text-sm font-bold shrink-0 ${
                        tower.fallenPlayerEliminated
                          ? 'text-[#F2ACA6]'
                          : 'text-[#F0C66A]'
                      }`}
                    >
                      <PixelIcon
                        name={tower.fallenPlayerEliminated ? 'skull' : 'heartEmpty'}
                        size={15}
                      />
                      {fallenSeat.code} {tower.fallenPlayerName}:{' '}
                      {tower.fallenPlayerEliminated
                        ? 'ELIMINADO'
                        : `-1 vida (${tower.fallenPlayerRemainingLives} rest.)`}
                    </span>
                  </div>

                  {tower.decisivePrompt && (
                    <div className="mt-2.5 border-t border-[#394D70]/60 pt-2 text-xs sm:text-sm">
                      <p className="font-pixel-body text-[#D8CCB6]">
                        <strong className="text-[#F0C66A]">
                          Piso {tower.decisiveFloor}:
                        </strong>{' '}
                        {tower.decisivePrompt}
                      </p>
                      {tower.decisiveValidAnswers.length > 0 && (
                        <p className="mt-1 font-pixel-body text-[#77D8D5]">
                          <strong>Salidas válidas:</strong>{' '}
                          {tower.decisiveValidAnswers.join(' · ')}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
};
