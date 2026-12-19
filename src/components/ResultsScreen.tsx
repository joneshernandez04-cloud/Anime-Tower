import React from 'react';
import {
  getAvatarById,
  isChibiSpritesheetAvatar,
} from '../game/avatarCatalog';
import {
  ECONOMY_CURRENCY_NAME,
  type EconomyNonGrantReason,
} from '../game/economyRules';
import { slugifyCanonicalId } from '../game/matcher';
import {
  getAchievementById,
  getMissionById,
  type ProgressionDelta,
} from '../game/progressionCatalog';
import type { GameSummary } from '../game/types';
import type { UnifiedMatchRewardResult } from '../hooks/usePlayerEconomy';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AvatarSprite } from './AvatarSprite';
import { TowerScene } from './tower/TowerScene';

interface ResultsScreenProps {
  summary: GameSummary;
  activeAvatarId?: string;
  infiniteBestFloor?: number;
  matchReward?: UnifiedMatchRewardResult | null;
  matchRewardPending?: boolean;
  economyMode?: 'guest' | 'account';
  currentBalance?: number | null;
  onOpenAvatars?: () => void;
  progressionDelta?: ProgressionDelta | null;
  onOpenProgression?: () => void;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  onOpenSettings?: () => void;
  onPlayAgain: () => void;
  onChangeTopic: () => void;
  onBackToMenu: () => void;
  /** Optional extra section (e.g. Daily Ranking) rendered inside the standard ResultsScreen layout */
  extraSection?: React.ReactNode;
  hidePlayAgain?: boolean;
  hideChangeTopic?: boolean;
  modeBadgeLabel?: string;
}

function getNonGrantReasonCopy(reason?: EconomyNonGrantReason): string {
  switch (reason) {
    case 'ZERO_CORRECT_ANSWERS':
      return 'Se requiere al menos 1 respuesta correcta para recibir Fragmentos de Torre.';
    case 'HOURLY_MATCH_CAP_REACHED':
      return 'Has alcanzado el límite horario de 12 partidas recompensadas. Puedes seguir jugando y volverás a ganar fragmentos en la siguiente ventana.';
    case 'DAILY_FRAGMENT_CAP_REACHED':
      return 'Has alcanzado el límite diario de 600 Fragmentos de Torre en partidas individuales.';
    case 'MODE_NOT_ELIGIBLE':
      return 'Este modo no otorga Fragmentos de Torre en la fase actual.';
    case 'INVALID_MATCH_PAYLOAD':
      return 'No se pudo validar el resumen de la partida para acreditar la recompensa.';
    default:
      return 'Esta partida no generó nuevos Fragmentos de Torre.';
  }
}

export const ResultsScreen: React.FC<ResultsScreenProps> = ({
  summary,
  activeAvatarId,
  infiniteBestFloor = 0,
  matchReward = null,
  matchRewardPending = false,
  economyMode = 'guest',
  currentBalance = null,
  onOpenAvatars,
  progressionDelta = null,
  onOpenProgression,
  soundEnabled = true,
  onToggleSound,
  onOpenSettings,
  onPlayAgain,
  onChangeTopic,
  onBackToMenu,
  extraSection = null,
  hidePlayAgain = false,
  hideChangeTopic = false,
  modeBadgeLabel,
}) => {
  const isInfinite = summary.gameMode === 'infinite';
  const floorPrefix = isInfinite ? 'P' : 'N';
  const floorWord = isInfinite ? 'piso' : 'nivel';
  const showEconomyRewardSection =
    matchRewardPending || matchReward !== null;
  const resolvedRewardMode = matchReward?.mode ?? economyMode;
  const hasAuthoritativeReward = Boolean(matchReward && matchReward.ok);
  const effectiveIsNewInfiniteRecord = isInfinite
    ? hasAuthoritativeReward
      ? Boolean(matchReward?.isNewInfiniteRecord)
      : !matchRewardPending && Boolean(summary.isNewInfiniteRecord)
    : false;
  const displayedInfiniteBestFloor = isInfinite
    ? effectiveIsNewInfiniteRecord
      ? summary.maxLevelReached
      : resolvedRewardMode === 'account' && hasAuthoritativeReward
        ? infiniteBestFloor >= summary.maxLevelReached
          ? infiniteBestFloor
          : 0
        : infiniteBestFloor
    : 0;
  const isCelebration =
    summary.completedTower || effectiveIsNewInfiniteRecord;
  const showChibiAvatar = isChibiSpritesheetAvatar(activeAvatarId);
  const activeAvatar = showChibiAvatar ? getAvatarById(activeAvatarId) : null;
  const resultsAvatarAnimation = isCelebration ? 'victory' : 'idle';
  const resolvedDisplayBalance =
    typeof matchReward?.newBalance === 'number'
      ? matchReward.newBalance
      : typeof currentBalance === 'number'
        ? currentBalance
        : null;

  const finalTowerFloor = isInfinite
    ? Math.max(1, summary.maxLevelReached || summary.correctCount || 1)
    : summary.completedTower
      ? 7
      : Math.max(
          1,
          Math.min(7, summary.maxLevelReached || summary.correctCount + 1)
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

            <div className="mt-3 flex flex-wrap items-center gap-4">
              {showChibiAvatar && activeAvatar && (
                <div
                  data-testid="results-avatar-stage"
                  className="rpg-inset flex h-20 w-20 shrink-0 items-center justify-center bg-[#0D1428]"
                >
                  <AvatarSprite
                    avatarId={activeAvatar.id}
                    animation={resultsAvatarAnimation}
                    size={64}
                    trimHeadroom
                    allowReducedMotionPlayback={resultsAvatarAnimation === 'victory'}
                    title={activeAvatar.name}
                  />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <h1 className="font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg">
                  {isInfinite
                    ? summary.maxLevelReached > 0
                      ? `PISO ${summary.maxLevelReached} SUPERADO`
                      : 'FIN DEL ASCENSO INFINITO'
                    : summary.completedTower
                      ? '¡ALCANZASTE LA CIMA!'
                      : 'FIN DEL ASCENSO'}
                </h1>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 font-pixel-body text-base text-[#D8CCB6]">
                  <span className="inline-flex flex-wrap items-baseline gap-2">
                    <span>Rango obtenido:</span>
                    <strong
                      data-testid="results-rank"
                      className="font-pixel-title text-sm sm:text-base text-[#77D8D5] px-text-shadow"
                    >
                      {summary.rank.toUpperCase()}
                    </strong>
                  </span>
                  {showChibiAvatar && activeAvatar && (
                    <span className="font-pixel-hud text-lg tracking-wider text-[#F2E8D5]">
                      AVATAR: <strong className="text-[#F0C66A]">{activeAvatar.name.toUpperCase()}</strong>
                    </span>
                  )}
                  {isInfinite && effectiveIsNewInfiniteRecord && (
                    <span
                      data-testid="results-new-record-badge"
                      className="inline-flex items-center gap-1.5 font-pixel-title text-xs text-[#F0C66A]"
                    >
                      <PixelIcon name="spark" size={16} />
                      ¡NUEVO RÉCORD PERSONAL!
                    </span>
                  )}
                </div>
              </div>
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
              {isInfinite && displayedInfiniteBestFloor > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span data-testid="results-infinite-record">
                    RÉCORD:{' '}
                    <strong className="text-[#F0C66A]">
                      PISO {displayedInfiniteBestFloor}
                    </strong>
                  </span>
                </>
              )}
            </div>

            {/* Primary Retro Action Buttons */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              {!hidePlayAgain && (
                <button
                  type="button"
                  data-start="true"
                  onClick={onPlayAgain}
                  className="rpg-btn rpg-btn-gold min-h-[48px] px-5 py-2 font-pixel-title text-xs tracking-wider"
                >
                  <PixelIcon name="restart" size={16} tone="dark" />
                  JUGAR OTRA VEZ
                </button>
              )}

              {!hideChangeTopic && (
                <button
                  type="button"
                  onClick={onChangeTopic}
                  className="rpg-btn rpg-btn-slate min-h-[48px] px-5 py-2 font-pixel-body text-base font-bold"
                >
                  <PixelIcon name="grid" size={16} />
                  Otra temática
                </button>
              )}

              <button
                type="button"
                onClick={onBackToMenu}
                className="rpg-btn rpg-btn-slate min-h-[48px] px-5 py-2 font-pixel-body text-base font-bold"
              >
                <PixelIcon name="home" size={16} />
                Menú principal
              </button>
            </div>
            {modeBadgeLabel && (
              <p className="mt-3 font-pixel-hud text-sm tracking-wider text-[#F0C66A]">
                {modeBadgeLabel}
              </p>
            )}
          </div>

          {/* Right Shared Monumental TowerScene (Classic 7-floor or Infinite sliding window) */}
          <div className="flex justify-center">
            <div className="w-full max-w-[264px]">
              <TowerScene
                topicId={summary.topicId}
                mode={isInfinite ? 'infinite' : 'classic'}
                participants={[
                  {
                    id: 'solo',
                    name: activeAvatar?.name ?? 'Jugador',
                    avatarId: activeAvatarId,
                    floor: finalTowerFloor,
                    animationOverride: resultsAvatarAnimation,
                    isLocal: true,
                  },
                ]}
                focusFloor={finalTowerFloor}
                cameraMode={isInfinite ? 'zoom' : 'full'}
                layout="embedded"
                showBackdrop
                testId="results-tower-scene"
                className="min-h-[380px] sm:min-h-[430px] border-2 border-[#080B16]"
              />
            </div>
          </div>
        </section>

        {extraSection}

        {/* Post-Match Internal Economy Reward Panel (strictly driven by usePlayerEconomy) */}
        {showEconomyRewardSection && (
          <section
            data-testid="results-economy-reward"
            aria-label={`Recompensa de ${ECONOMY_CURRENCY_NAME}`}
            className={`mt-6 p-5 sm:p-6 ${
              matchReward && !matchReward.ok
                ? 'rpg-panel border-[#B45353] bg-[#241524]/95'
                : matchReward?.ok && matchReward.granted && !matchReward.duplicate
                  ? 'rpg-panel-gold'
                  : 'rpg-panel-dark'
            }`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b-2 border-[#273454] pb-3">
              <div className="flex flex-wrap items-center gap-2 font-pixel-hud text-lg tracking-wider">
                <PixelIcon name="spark" size={16} />
                <span className="text-[#F0C66A]">
                  {ECONOMY_CURRENCY_NAME.toUpperCase()}
                </span>
                <span aria-hidden="true" className="text-[#56698D]">
                  ·
                </span>
                <span className="text-[#77D8D5]">
                  {isInfinite ? 'MODO INFINITO' : 'TORRE CLÁSICA'}
                </span>
                <span aria-hidden="true" className="text-[#56698D]">
                  ·
                </span>
                <span
                  data-testid="results-reward-source"
                  className="text-[#C4D0E5]"
                >
                  {resolvedRewardMode === 'guest'
                    ? 'MODO INVITADO · GUARDADO LOCAL'
                    : 'CUENTA SINCRONIZADA · PARTIDA INDIVIDUAL'}
                </span>
              </div>

              {resolvedDisplayBalance !== null && (
                <div
                  data-testid="results-reward-balance"
                  className="font-pixel-hud text-xl tracking-wider tabular-nums text-[#FFFDF7]"
                >
                  SALDO ACTUAL:{' '}
                  <strong className="text-[#F0C66A]">
                    {resolvedDisplayBalance}
                  </strong>
                </div>
              )}
            </div>

            {matchRewardPending && !matchReward && (
              <div
                data-testid="results-reward-pending"
                className="mt-4 flex items-center gap-3 font-pixel-hud text-lg tracking-wider text-[#77D8D5]"
              >
                <PixelIcon name="hourglass" size={18} />
                <span>
                  {resolvedRewardMode === 'account'
                    ? 'SINCRONIZANDO RECOMPENSA CON POSTGRESQL...'
                    : 'REGISTRANDO RECOMPENSA LOCAL...'}
                </span>
              </div>
            )}

            {matchReward && !matchReward.ok && (
              <div
                role="alert"
                data-testid="results-reward-error"
                className="mt-4 flex items-start gap-3"
              >
                <span className="mt-0.5 shrink-0">
                  <PixelIcon name="alert" size={20} />
                </span>
                <div className="min-w-0">
                  <p className="font-pixel-title text-xs sm:text-sm text-[#F2ACA6]">
                    RECOMPENSA NO SINCRONIZADA
                  </p>
                  <p className="mt-1.5 font-pixel-body text-sm leading-relaxed text-[#F2E8D5]">
                    {matchReward.error ??
                      'No se pudo registrar la partida ni confirmar los Fragmentos de Torre en el servidor.'}
                  </p>
                  <p className="mt-1 font-pixel-body text-xs text-[#C4D0E5]">
                    No se han acreditado fragmentos ficticios hasta que la base de datos confirme el registro.
                  </p>
                </div>
              </div>
            )}

            {matchReward && matchReward.ok && matchReward.duplicate && (
              <div
                data-testid="results-reward-duplicate"
                className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-pixel-title text-xs sm:text-sm text-[#77D8D5]">
                    RECOMPENSA YA ACREDITADA ANTERIORMENTE
                  </p>
                  <p className="mt-1 font-pixel-body text-sm text-[#D8CCB6]">
                    Esta partida ya fue registrada de forma idempotente; no se ha aplicado ningún abono duplicado.
                  </p>
                </div>
                {onOpenAvatars && (
                  <button
                    type="button"
                    data-testid="results-open-avatars-btn"
                    onClick={onOpenAvatars}
                    className="rpg-btn rpg-btn-cyan min-h-[44px] shrink-0 px-4 py-2 font-pixel-title text-xs tracking-wider"
                  >
                    VER TIENDA DE AVATARES
                  </button>
                )}
              </div>
            )}

            {matchReward &&
              matchReward.ok &&
              matchReward.granted &&
              !matchReward.duplicate && (
                <div data-testid="results-reward-granted" className="mt-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-pixel-hud text-3xl sm:text-4xl leading-none tabular-nums text-[#F0C66A] px-text-shadow">
                        +{matchReward.grantedFragments}{' '}
                        {ECONOMY_CURRENCY_NAME.toUpperCase()}
                      </p>
                      <p className="mt-1 font-pixel-body text-xs sm:text-sm text-[#D8CCB6]">
                        {matchReward.mode === 'guest'
                          ? 'Acreditados en tu navegador (Modo Invitado · no se transfieren a cuentas registradas).'
                          : 'Acreditados en tu cuenta (recompensa cosmética de partida individual).'}
                      </p>
                      {matchReward.cappedByDailyLimit && (
                        <p className="mt-1 font-pixel-body text-xs font-bold text-[#FCE6A6]">
                          Ajustado por el límite diario de 600 Fragmentos de Torre.
                        </p>
                      )}
                    </div>

                    {onOpenAvatars && (
                      <button
                        type="button"
                        data-testid="results-open-avatars-btn"
                        onClick={onOpenAvatars}
                        className="rpg-btn rpg-btn-cyan min-h-[44px] shrink-0 px-4 py-2 font-pixel-title text-xs tracking-wider"
                      >
                        <PixelIcon name="star" size={14} />
                        TIENDA DE AVATARES
                      </button>
                    )}
                  </div>

                  {matchReward.breakdown.length > 0 && (
                    <ul
                      data-testid="results-reward-breakdown"
                      className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2"
                    >
                      {matchReward.breakdown.map((line) => (
                        <li
                          key={`${line.code}-${line.label}`}
                          className="rpg-inset flex items-center justify-between gap-3 px-3.5 py-2.5"
                        >
                          <span className="font-pixel-body text-xs sm:text-sm text-[#F2E8D5]">
                            {line.label}
                          </span>
                          <span className="font-pixel-hud text-xl leading-none tabular-nums text-[#7FB5A4] shrink-0">
                            +{line.amount}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

            {matchReward &&
              matchReward.ok &&
              !matchReward.granted &&
              !matchReward.duplicate && (
                <div
                  data-testid="results-reward-zero"
                  className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-pixel-title text-xs sm:text-sm text-[#C4D0E5]">
                      0 {ECONOMY_CURRENCY_NAME.toUpperCase()} EN ESTA PARTIDA
                    </p>
                    <p className="mt-1 font-pixel-body text-sm text-[#D8CCB6]">
                      {getNonGrantReasonCopy(matchReward.nonGrantReason)}
                    </p>
                  </div>
                  {onOpenAvatars && (
                    <button
                      type="button"
                      data-testid="results-open-avatars-btn"
                      onClick={onOpenAvatars}
                      className="rpg-btn rpg-btn-slate min-h-[44px] shrink-0 px-4 py-2 font-pixel-title text-xs tracking-wider"
                    >
                      VER AVATARES
                    </button>
                  )}
                </div>
              )}
          </section>
        )}

        {/* Discrete Mission & Achievement Unlock Callout */}
        {progressionDelta &&
          (progressionDelta.newlyCompletedMissionIds.length > 0 ||
            progressionDelta.newlyUnlockedAchievementIds.length > 0) && (
            <section
              data-testid="results-progression-banner"
              aria-label="Nuevas misiones y logros"
              className="rpg-panel mt-5 border-[#4D8B7A] bg-[#112224]/95 px-5 py-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2 font-pixel-title text-xs sm:text-sm text-[#9EF0D8]">
                    <PixelIcon name="trophy" size={18} />
                    <span>¡PROGRESO DESBLOQUEADO!</span>
                  </div>

                  {progressionDelta.newlyCompletedMissionIds.length > 0 && (
                    <p className="font-pixel-body text-sm text-[#E5F7F0]">
                      Misión completada:{' '}
                      <strong className="text-[#F0C66A]">
                        {progressionDelta.newlyCompletedMissionIds
                          .map((id) => getMissionById(id)?.title ?? id)
                          .join(', ')}
                      </strong>
                    </p>
                  )}

                  {progressionDelta.newlyUnlockedAchievementIds.length > 0 && (
                    <p className="font-pixel-body text-sm text-[#E5F7F0]">
                      Logro desbloqueado:{' '}
                      <strong className="text-[#93C5FD]">
                        {progressionDelta.newlyUnlockedAchievementIds
                          .map((id) => getAchievementById(id)?.name ?? id)
                          .join(', ')}
                      </strong>
                    </p>
                  )}
                </div>

                {onOpenProgression && (
                  <button
                    type="button"
                    data-testid="results-open-progression-btn"
                    onClick={onOpenProgression}
                    className="rpg-btn rpg-btn-gold min-h-[42px] shrink-0 px-4 py-2 font-pixel-title text-xs tracking-wider"
                  >
                    VER MISIONES Y LOGROS
                  </button>
                )}
              </div>
            </section>
          )}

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
      </main>
    </div>
  );
};
