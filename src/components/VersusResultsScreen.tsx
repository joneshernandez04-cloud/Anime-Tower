import React from 'react';
import type {
  VersusMatchSummary,
  VersusSessionState,
} from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AvatarPortrait } from './AvatarSprite';
import { TowerScene } from './tower/TowerScene';

interface VersusResultsScreenProps {
  summary: VersusMatchSummary;
  session: VersusSessionState;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  onOpenSettings?: () => void;
  onRematch: () => void;
  onSpinRoulette: () => void;
  onChangeTopic: () => void;
  onEditTeams: () => void;
  onBackToMenu: () => void;
}

export const VersusResultsScreen: React.FC<VersusResultsScreenProps> = ({
  summary,
  session,
  soundEnabled = true,
  onToggleSound,
  onOpenSettings,
  onRematch,
  onSpinRoulette,
  onChangeTopic,
  onEditTeams,
  onBackToMenu,
}) => {
  const redWon = summary.winnerTeam === 'red';
  const winnerName = redWon ? summary.redName : summary.blueName;
  const loserName = redWon ? summary.blueName : summary.redName;
  const redAvatarId =
    summary.redAvatarId || session.redAvatarId || 'classic_climber';
  const blueAvatarId =
    summary.blueAvatarId || session.blueAvatarId || 'classic_climber';
  const winnerFloor = Math.max(1, summary.decisiveFloor);
  const loserFloor = Math.max(
    1,
    summary.decisiveFloor > 1 ? summary.decisiveFloor - 1 : 1
  );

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

      <main className="safe-bottom-bar relative z-10 mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
        {/* Top Winner Hero + Shared Pagoda Monument */}
        <section
          className={`grid grid-cols-1 gap-8 p-6 sm:p-8 lg:grid-cols-[1fr_230px] lg:items-center ${
            redWon ? 'rpg-panel-red' : 'rpg-panel-blue'
          }`}
        >
          <div>
            <div className="flex flex-wrap items-center gap-2.5 font-pixel-hud text-xl">
              <TopicPixelIcon topicId={summary.topicId} size={22} />
              <PixelIcon name="swords" size={18} />
              <span className={redWon ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'}>
                MODO VERSUS
              </span>
              <span aria-hidden="true" className="text-[#A6B4CC]">
                ·
              </span>
              <span className="text-[#FFFDF7]">
                {summary.topicName.toUpperCase()}
              </span>
              <span aria-hidden="true" className="text-[#A6B4CC]">
                ·
              </span>
              <span className="text-[#F0C66A]">
                {summary.topicSource === 'roulette' ? 'RULETA' : 'MANUAL'}
              </span>
            </div>

            <p
              className={`mt-4 inline-flex items-center gap-2 font-pixel-hud text-2xl tracking-[0.14em] uppercase ${
                redWon ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
              }`}
            >
              <PixelIcon name="crown" size={20} />
              VICTORIA DEL EQUIPO {redWon ? 'ROJO' : 'AZUL'}
            </p>

            <h1
              data-testid="versus-winner-heading"
              className="mt-1.5 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg"
            >
              ¡{winnerName.toUpperCase()} GANA!
            </h1>

            <p className="mt-2.5 font-pixel-body text-base text-[#D8CCB6]">
              {summary.finishReason === 'forfeit'
                ? `${loserName} se rindió en el piso ${summary.decisiveFloor}.`
                : `${loserName} se quedó sin tiempo en el piso ${summary.decisiveFloor}.`}
            </p>

            {/* Updated Persistent Local Series Scoreboard */}
            <div
              data-testid="versus-results-scoreboard"
              className="rpg-inset mt-5 flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <span className="inline-flex items-center gap-2 font-pixel-title text-xs text-[#F0C66A]">
                <PixelIcon name="trophy" size={16} />
                SERIE LOCAL
              </span>

              <div className="flex items-center gap-3 font-pixel-hud text-2xl sm:text-3xl leading-none">
                <span className="text-[#F2ACA6]">{summary.redName}</span>
                <strong
                  data-testid="versus-results-red-wins"
                  className="text-[#FFFDF7]"
                >
                  {session.redWins}
                </strong>
                <span className="text-[#A6B4CC]">—</span>
                <strong
                  data-testid="versus-results-blue-wins"
                  className="text-[#FFFDF7]"
                >
                  {session.blueWins}
                </strong>
                <span className="text-[#77D8D5]">{summary.blueName}</span>
              </div>

              <span className="font-pixel-body text-xs sm:text-sm font-semibold text-[#C4D0E5]">
                {session.matchesPlayed}{' '}
                {session.matchesPlayed === 1 ? 'duelo' : 'duelos'}
              </span>
            </div>

            {/* Head-to-Head Match Stats */}
            <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="rpg-inset border-[#D87872] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-pixel-hud text-xl text-[#F2ACA6] truncate">
                    <AvatarPortrait avatarId={redAvatarId} size={24} alt="" />
                    ROJO · {summary.redName}
                  </span>
                  {redWon && <PixelIcon name="crown" size={16} />}
                </div>
                <div className="mt-2 flex items-baseline justify-between font-pixel-hud text-2xl leading-none text-[#FFFDF7]">
                  <span>{summary.redFloorsCleared} PISOS</span>
                  <span className="text-[#F0C66A]">{summary.redScore} PTS</span>
                </div>
                <p className="mt-1.5 font-pixel-body text-xs sm:text-sm text-[#C4D0E5]">
                  Más rápida:{' '}
                  {summary.redFastestSeconds !== null
                    ? `${summary.redFastestSeconds}s`
                    : '—'}
                </p>
              </div>

              <div className="rpg-inset border-[#39B9D0] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 font-pixel-hud text-xl text-[#77D8D5] truncate">
                    <AvatarPortrait avatarId={blueAvatarId} size={24} alt="" />
                    AZUL · {summary.blueName}
                  </span>
                  {!redWon && <PixelIcon name="crown" size={16} />}
                </div>
                <div className="mt-2 flex items-baseline justify-between font-pixel-hud text-2xl leading-none text-[#FFFDF7]">
                  <span>{summary.blueFloorsCleared} PISOS</span>
                  <span className="text-[#F0C66A]">{summary.blueScore} PTS</span>
                </div>
                <p className="mt-1.5 font-pixel-body text-xs sm:text-sm text-[#C4D0E5]">
                  Más rápida:{' '}
                  {summary.blueFastestSeconds !== null
                    ? `${summary.blueFastestSeconds}s`
                    : '—'}
                </p>
              </div>
            </div>

            {/* Primary Instant Rematch & Navigation Actions */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="versus-rematch-btn"
                onClick={onRematch}
                className="rpg-btn rpg-btn-gold min-h-[48px] px-5 py-2 font-pixel-title text-xs tracking-wider"
              >
                <PixelIcon name="restart" size={16} tone="dark" />
                REVANCHA
              </button>

              <button
                type="button"
                data-testid="versus-results-roulette-btn"
                onClick={onSpinRoulette}
                className="rpg-btn rpg-btn-primary min-h-[48px] px-4 py-2 font-pixel-body text-base font-bold"
              >
                <PixelIcon name="roulette" size={16} />
                Girar ruleta
              </button>

              <button
                type="button"
                onClick={onChangeTopic}
                className="rpg-btn rpg-btn-slate min-h-[48px] px-4 py-2 font-pixel-body text-base font-bold"
              >
                <PixelIcon name="grid" size={16} />
                Cambiar tema
              </button>

              <button
                type="button"
                onClick={onEditTeams}
                className="rpg-btn rpg-btn-slate min-h-[48px] px-4 py-2 font-pixel-body text-base font-bold"
              >
                <PixelIcon name="swords" size={16} />
                Equipos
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

          {/* Right Shared Monumental TowerScene (Red vs Blue final floors & animations) */}
          <div className="flex justify-center">
            <div className="w-full max-w-[264px]">
              <TowerScene
                topicId={summary.topicId}
                mode="infinite"
                participants={[
                  {
                    id: 'red',
                    name: summary.redName,
                    avatarId: redAvatarId,
                    floor: redWon ? winnerFloor : loserFloor,
                    eliminated: !redWon,
                    animationOverride: redWon ? 'victory' : 'defeat',
                    isLocal: redWon,
                    accentHex: '#E15759',
                  },
                  {
                    id: 'blue',
                    name: summary.blueName,
                    avatarId: blueAvatarId,
                    floor: !redWon ? winnerFloor : loserFloor,
                    eliminated: redWon,
                    animationOverride: !redWon ? 'victory' : 'defeat',
                    isLocal: !redWon,
                    accentHex: '#39B9D0',
                  },
                ]}
                focusFloor={winnerFloor}
                cameraMode="zoom"
                layout="embedded"
                showBackdrop
                testId="versus-results-tower-scene"
                className="min-h-[380px] sm:min-h-[430px] border-2 border-[#080B16]"
              />
            </div>
          </div>
        </section>

        {/* Fatal Floor Reveal with Valid Escape Answers */}
        {summary.decisivePrompt && (
          <section
            aria-label="Piso decisivo del duelo"
            className="rpg-panel-gold mt-6 flex items-start gap-3.5 px-5 py-4"
          >
            <span className="mt-0.5 shrink-0">
              <PixelIcon name="alert" size={24} />
            </span>
            <div className="min-w-0">
              <p className="font-pixel-title text-xs sm:text-sm text-[#F0C66A] px-text-shadow">
                PISO DECISIVO (P{summary.decisiveFloor})
              </p>
              <p className="mt-1.5 font-pixel-body text-base font-bold text-[#F2E8D5]">
                {summary.decisivePrompt}
              </p>
              {summary.decisiveValidAnswers.length > 0 && (
                <p className="mt-2 font-pixel-body text-sm text-[#D8CCB6]">
                  Salidas válidas disponibles:{' '}
                  <strong className="text-[#77D8D5]">
                    {summary.decisiveValidAnswers.join(' · ')}
                  </strong>
                </p>
              )}
            </div>
          </section>
        )}

        {/* Shared Pagoda Duel Log */}
        <section className="mt-8" aria-label="Recorrido del duelo por pisos">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-pixel-title text-sm sm:text-base text-[#F0C66A] px-text-shadow">
              RECORRIDO DEL DUELO
            </h2>
            <p className="font-pixel-body text-sm text-[#D8CCB6]">
              {summary.outcomes.length}{' '}
              {summary.outcomes.length === 1
                ? 'piso disputado'
                : 'pisos disputados'}
            </p>
          </div>

          <div className="rpg-panel-dark mt-3 divide-y-2 divide-[#202B49]">
            {summary.outcomes.map((outcome) => {
              const isCompleted = outcome.status === 'completed';
              const isRed = outcome.team === 'red';
              const teamLabel = isRed ? summary.redName : summary.blueName;
              const teamTag = isRed ? 'ROJO' : 'AZUL';

              return (
                <div
                  key={`${outcome.level}-${outcome.team}`}
                  className="px-5 py-4"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex flex-col items-center shrink-0">
                        <span className="font-pixel-hud text-2xl leading-none text-[#F0C66A]">
                          P{outcome.level}
                        </span>
                        <span
                          className={`mt-1 font-pixel-hud text-base leading-none ${
                            isRed ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                          }`}
                        >
                          {teamTag}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="font-pixel-body text-base sm:text-lg font-bold leading-snug text-[#FFFDF7]">
                          {outcome.prompt}
                        </p>
                        <p className="mt-1 font-pixel-body text-sm text-[#C4D0E5]">
                          <strong
                            className={
                              isRed ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                            }
                          >
                            {teamLabel}
                          </strong>
                          <span aria-hidden="true"> · </span>
                          {outcome.acceptedAnswer ? (
                            <span>
                              Selló:{' '}
                              <strong className="text-[#FFFDF7]">
                                {outcome.acceptedAnswer}
                              </strong>{' '}
                              ({outcome.timeUsedSeconds}s)
                            </span>
                          ) : (
                            <span className="font-bold text-[#F2ACA6]">
                              {summary.finishReason === 'forfeit'
                                ? 'Rendición en este piso'
                                : 'Tiempo agotado sin acierto'}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-start shrink-0 pt-0.5">
                      {isCompleted ? (
                        <>
                          <span className="font-pixel-hud text-2xl leading-none text-[#7FB5A4]">
                            +{outcome.totalPoints} PTS
                          </span>
                          <PixelIcon name="check" size={18} />
                        </>
                      ) : (
                        <>
                          <span className="font-pixel-hud text-2xl leading-none text-[#D87872]">
                            CAÍDA
                          </span>
                          <PixelIcon name="cross" size={18} />
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
};
