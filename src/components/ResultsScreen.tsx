import React from 'react';
import { slugifyCanonicalId } from '../game/matcher';
import type { GameSummary, TowerLevelStatus } from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import { TowerVisual, type TowerTierInfo } from './TowerVisual';

interface ResultsScreenProps {
  summary: GameSummary;
  infiniteBestFloor?: number;
  onPlayAgain: () => void;
  onChangeTopic: () => void;
  onBackToMenu: () => void;
}

export const ResultsScreen: React.FC<ResultsScreenProps> = ({
  summary,
  infiniteBestFloor = 0,
  onPlayAgain,
  onChangeTopic,
  onBackToMenu,
}) => {
  const isInfinite = summary.gameMode === 'infinite';
  const floorPrefix = isInfinite ? 'P' : 'N';
  const floorWord = isInfinite ? 'piso' : 'nivel';
  const isCelebration =
    summary.completedTower || Boolean(summary.isNewInfiniteRecord);

  const tiers: TowerTierInfo[] = (() => {
    const mapped = summary.outcomes.map((o) => {
      let status: TowerLevelStatus = 'locked';
      if (o.status === 'completed') status = 'completed';
      else if (o.status === 'failed') status = 'failed';
      return {
        level: o.level,
        status,
        answer: o.acceptedAnswer,
      };
    });

    if (!isInfinite) {
      return mapped;
    }

    const highest = mapped.reduce((m, t) => Math.max(m, t.level), 1);
    const windowStart = Math.max(1, highest - 6);
    const byLevel = new Map(mapped.map((t) => [t.level, t]));
    return Array.from({ length: 7 }, (_, idx) => {
      const level = windowStart + idx;
      return (
        byLevel.get(level) ?? {
          level,
          status: 'locked' as TowerLevelStatus,
        }
      );
    });
  })();

  return (
    <main className="relative min-h-screen w-full bg-[#101426] text-[#F2E8D5] px-4 py-8 sm:px-8 sm:py-10">
      <PixelSceneBackdrop variant="arena" dimLevel="medium" />

      <div className="relative z-10 mx-auto max-w-5xl">
        {/* Top Outcome JRPG Summary Box + Completed Pagoda Visual */}
        <section
          className={`grid grid-cols-1 gap-8 p-6 sm:p-8 lg:grid-cols-[1fr_230px] lg:items-center ${
            isCelebration ? 'rpg-panel-gold' : 'rpg-panel'
          }`}
        >
          <div>
            <div className="flex flex-wrap items-center gap-2.5 font-pixel-hud text-xl text-[#77D8D5]">
              <TopicPixelIcon topicId={summary.topicId} size={22} />
              <PixelIcon name={isInfinite ? 'infinity' : 'crown'} size={18} />
              <span>{isInfinite ? 'MODO INFINITO' : 'TORRE CLÁSICA'}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#F2E8D5]">{summary.topicName.toUpperCase()}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#F0C66A]">
                {isInfinite
                  ? `${summary.correctCount} ${summary.correctCount === 1 ? 'PISO SUPERADO' : 'PISOS SUPERADOS'}`
                  : summary.completedTower
                    ? 'TORRE CONQUISTADA'
                    : `HASTA NIVEL ${summary.maxLevelReached}`}
              </span>
            </div>

            <h1 className="mt-3 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg">
              {isInfinite
                ? summary.maxLevelReached > 0
                  ? `PISO ${summary.maxLevelReached} SUPERADO`
                  : 'FIN DEL ASCENSO INFINITO'
                : summary.completedTower
                  ? '¡ALCANZASTE LA CIMA!'
                  : 'FIN DEL ASCENSO'}
            </h1>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 font-pixel-body text-base text-[#D8CCB6]">
              <span className="inline-flex flex-wrap items-baseline gap-2">
                <span>Rango obtenido:</span>
                <strong
                  data-testid="results-rank"
                  className="font-pixel-title text-sm sm:text-base text-[#77D8D5] px-text-shadow"
                >
                  {summary.rank.toUpperCase()}
                </strong>
              </span>
              {isInfinite && summary.isNewInfiniteRecord && (
                <span className="inline-flex items-center gap-1.5 font-pixel-title text-xs text-[#F0C66A]">
                  <PixelIcon name="spark" size={16} />
                  ¡NUEVO RÉCORD PERSONAL!
                </span>
              )}
            </div>

            {/* Primary Score & Key KPIs in Retro Inset Tiles */}
            <div className="mt-6 grid grid-cols-2 gap-3.5 sm:grid-cols-4">
              <div className="rpg-inset p-3.5">
                <span className="flex items-center gap-1.5 font-pixel-body text-xs sm:text-sm font-semibold text-[#C4D0E5]">
                  <PixelIcon name="trophy" size={14} />
                  Puntuación
                </span>
                <p
                  data-testid="results-score"
                  className="mt-1 font-pixel-hud text-3xl leading-none text-[#F0C66A]"
                >
                  {summary.totalScore}
                </p>
              </div>

              <div className="rpg-inset p-3.5">
                <span className="flex items-center gap-1.5 font-pixel-body text-xs sm:text-sm font-semibold text-[#C4D0E5]">
                  <PixelIcon name="target" size={14} />
                  {isInfinite ? 'Piso máximo' : 'Éxito'}
                </span>
                <p
                  data-testid="results-primary-metric"
                  className="mt-1 font-pixel-hud text-3xl leading-none text-[#77D8D5]"
                >
                  {isInfinite
                    ? `P${summary.maxLevelReached}`
                    : `${summary.successRate}%`}
                </p>
              </div>

              <div className="rpg-inset p-3.5">
                <span className="flex items-center gap-1.5 font-pixel-body text-xs sm:text-sm font-semibold text-[#C4D0E5]">
                  <PixelIcon name="clock" size={14} />
                  Tiempo total
                </span>
                <p className="mt-1 font-pixel-hud text-3xl leading-none text-[#FFFDF7]">
                  {summary.totalTimeSeconds}s
                </p>
              </div>

              <div className="rpg-inset p-3.5">
                <span className="flex items-center gap-1.5 font-pixel-body text-xs sm:text-sm font-semibold text-[#C4D0E5]">
                  <PixelIcon name="flame" size={14} />
                  Mejor racha
                </span>
                <p className="mt-1 font-pixel-hud text-3xl leading-none text-[#C9ADF0]">
                  {summary.bestStreak}
                </p>
              </div>
            </div>

            {/* Inline Stat Summary */}
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 font-pixel-hud text-xl text-[#C4D0E5]">
              <span>
                CORRECTAS:{' '}
                <strong className="text-[#7FB5A4]">{summary.correctCount}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                FALLIDAS:{' '}
                <strong className="text-[#D87872]">{summary.failedCount}</strong>
              </span>
              {!isInfinite && summary.unreachedCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    OCULTOS:{' '}
                    <strong className="text-[#F2E8D5]">
                      {summary.unreachedCount}
                    </strong>
                  </span>
                </>
              )}
              {isInfinite && infiniteBestFloor > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    RÉCORD:{' '}
                    <strong className="text-[#F0C66A]">
                      PISO {infiniteBestFloor}
                    </strong>
                  </span>
                </>
              )}
            </div>

            {/* Primary Retro Action Buttons */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-start="true"
                onClick={onPlayAgain}
                className="rpg-btn rpg-btn-gold h-12 px-5 font-pixel-title text-xs tracking-wider"
              >
                <PixelIcon name="restart" size={16} tone="dark" />
                JUGAR OTRA VEZ
              </button>

              <button
                type="button"
                onClick={onChangeTopic}
                className="rpg-btn rpg-btn-slate h-12 px-5 font-pixel-body text-base font-bold"
              >
                <PixelIcon name="grid" size={16} />
                Otra temática
              </button>

              <button
                type="button"
                onClick={onBackToMenu}
                className="rpg-btn rpg-btn-slate h-12 px-5 font-pixel-body text-base font-bold"
              >
                <PixelIcon name="home" size={16} />
                VOLVER AL MENÚ
              </button>
            </div>
          </div>

          {/* Right Completed Pagoda Monument */}
          <div className="flex justify-center">
            <div className="hidden sm:block w-full">
              <TowerVisual
                tiers={tiers}
                variant="vertical"
                gameMode={summary.gameMode}
                topicId={summary.topicId}
                totalCompletedCount={summary.correctCount}
                bestInfiniteFloor={infiniteBestFloor}
                celebrateSummit={summary.completedTower}
              />
            </div>
            <div className="sm:hidden w-full">
              <TowerVisual
                tiers={tiers}
                variant="horizontal"
                gameMode={summary.gameMode}
                topicId={summary.topicId}
                totalCompletedCount={summary.correctCount}
                bestInfiniteFloor={infiniteBestFloor}
                celebrateSummit={summary.completedTower}
              />
            </div>
          </div>
        </section>

        {/* Hero Trap-Regret Dialogue Callout */}
        {summary.primaryTrapRegret && (
          <section
            data-testid="trap-regret-banner"
            aria-label="Análisis de trampa estratégica"
            className="rpg-panel-gold mt-6 flex items-start gap-3.5 px-5 py-4"
          >
            <span className="mt-0.5 shrink-0">
              <PixelIcon name="alert" size={24} />
            </span>
            <div className="min-w-0">
              <p className="font-pixel-title text-xs sm:text-sm text-[#F0C66A] px-text-shadow">
                TRAMPA DEL {floorWord.toUpperCase()} {summary.primaryTrapRegret.level}
              </p>
              <p className="mt-1.5 font-pixel-body text-base leading-relaxed text-[#F2E8D5]">
                {summary.primaryTrapRegret.message}
              </p>
            </div>
          </section>
        )}

        {/* Level-by-Level Strategic Recap */}
        <section className="mt-8" aria-label="Resumen estratégico por nivel">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-pixel-title text-sm sm:text-base text-[#F0C66A] px-text-shadow">
              {isInfinite
                ? 'RECORRIDO DEL ASCENSO INFINITO'
                : 'RECORRIDO DE LA PAGODA'}
            </h2>
            <p className="font-pixel-body text-sm text-[#D8CCB6]">
              Respuestas obvias y alternativas de los{' '}
              {isInfinite ? 'pisos alcanzados' : 'niveles alcanzados'}
            </p>
          </div>

          <div className="rpg-panel-dark mt-3 divide-y-2 divide-[#202B49]">
            {summary.outcomes.map((outcome) => {
              const isUnreached = outcome.status === 'unreached';
              const isCompleted = outcome.status === 'completed';
              const isFailed = outcome.status === 'failed';

              const usedTheObviousOnThisLevel =
                isCompleted &&
                outcome.acceptedAnswer &&
                outcome.mostObviousAnswer &&
                slugifyCanonicalId(outcome.acceptedAnswer) ===
                  slugifyCanonicalId(outcome.mostObviousAnswer);

              if (isUnreached) {
                return (
                  <div
                    key={outcome.level}
                    data-testid={`outcome-level-${outcome.level}`}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 text-[#C4D0E5]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-pixel-hud text-xl text-[#C4D0E5] shrink-0">
                        N{outcome.level}
                      </span>
                      <span className="font-pixel-body text-sm text-[#C4D0E5]">
                        Nivel no alcanzado · Oculto para futuras partidas
                      </span>
                    </div>
                    <PixelIcon name="lock" size={16} />
                  </div>
                );
              }

              return (
                <div
                  key={outcome.level}
                  data-testid={`outcome-level-${outcome.level}`}
                  className="px-5 py-4"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`font-pixel-hud text-2xl leading-none shrink-0 ${
                          isInfinite && outcome.level >= 10
                            ? 'text-[#F0C66A]'
                            : 'text-[#77D8D5]'
                        }`}
                      >
                        {floorPrefix}
                        {outcome.level}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-pixel-body text-base sm:text-lg font-bold leading-snug text-[#FFFDF7]">
                          {outcome.prompt}
                        </p>

                        {/* Player attempt metadata */}
                        <p className="mt-1 font-pixel-body text-sm text-[#C4D0E5]">
                          <span>{outcome.difficulty}</span>
                          <span aria-hidden="true"> · </span>
                          {outcome.acceptedAnswer ? (
                            <span>
                              Tu respuesta:{' '}
                              <strong className="font-bold text-[#FFFDF7]">
                                {outcome.acceptedAnswer}
                              </strong>
                            </span>
                          ) : (
                            <span className="font-bold text-[#F2ACA6]">
                              {outcome.timeRemainingSeconds > 0
                                ? `Partida finalizada en este ${floorWord}`
                                : 'Tiempo agotado sin acierto'}
                            </span>
                          )}
                        </p>

                        {/* Trap Regret inline message on failed level */}
                        {isFailed && outcome.trapRegretMessage && (
                          <p className="mt-2.5 flex items-start gap-2 font-pixel-body text-sm font-bold text-[#FCE6A6]">
                            <PixelIcon name="alert" size={16} />
                            <span>{outcome.trapRegretMessage}</span>
                          </p>
                        )}

                        {/* Trap Escape credit on completed level */}
                        {isCompleted &&
                          outcome.escapedTrap &&
                          outcome.mostObviousAnswer &&
                          outcome.mostObviousUsedAtLevel !== undefined && (
                            <p className="mt-2 flex items-center gap-2 font-pixel-body text-sm font-bold text-[#7FB5A4]">
                              <PixelIcon name="shield" size={16} />
                              <span>
                                ¡Escapaste de la trampa! Ya habías gastado a{' '}
                                {outcome.mostObviousAnswer} en {floorPrefix}
                                {outcome.mostObviousUsedAtLevel}.
                              </span>
                            </p>
                          )}

                        {/* Obvious answer & valid alternatives */}
                        {outcome.mostObviousAnswer && (
                          <div className="mt-2.5 space-y-1 font-pixel-body text-sm leading-relaxed text-[#C4D0E5]">
                            <p>
                              <span>Respuesta más obvia: </span>
                              <strong className="font-bold text-[#77D8D5]">
                                {outcome.mostObviousAnswer}
                              </strong>
                              {usedTheObviousOnThisLevel && (
                                <span> (la elegiste en este {floorWord})</span>
                              )}
                              {!usedTheObviousOnThisLevel &&
                                outcome.mostObviousUsedAtLevel !== undefined && (
                                  <span className="text-[#F0C66A]">
                                    {' '}
                                    (ya usada en {floorPrefix}
                                    {outcome.mostObviousUsedAtLevel})
                                  </span>
                                )}
                            </p>

                            {outcome.alternativeAnswers &&
                              outcome.alternativeAnswers.length > 0 && (
                                <p>
                                  <span>Otras respuestas válidas: </span>
                                  <span className="text-[#F2E8D5]">
                                    {outcome.alternativeAnswers.join(' · ')}
                                  </span>
                                </p>
                              )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 self-end sm:self-start shrink-0 pt-0.5">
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
                            FALLIDO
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
      </div>
    </main>
  );
};
