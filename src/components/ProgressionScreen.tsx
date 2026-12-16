import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ECONOMY_CURRENCY_NAME } from '../game/economyRules';
import {
  PROGRESSION_LOCAL_LIMITATIONS_NOTICE,
  type AchievementView,
  type MissionStatus,
  type MissionView,
  type ProgressionSummary,
} from '../game/progressionCatalog';
import { soundEngine } from '../game/sound';
import type {
  ProgressionSyncStatus,
  UnifiedMissionClaimResult,
} from '../hooks/usePlayerProgression';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { PixelUiIcon } from './ui/PixelUiIcon';
import {
  ACTIVE_INDICATOR_SPRING,
  ARCADE_EASE,
  getStaggerItemDelay,
  MICRO_INTERACTION_TRANSITION,
} from './ui/ScreenTransition';

export interface ProgressionScreenProps {
  mode: 'guest' | 'account';
  syncStatus: ProgressionSyncStatus;
  syncError: string | null;
  balance: number | null;
  missions: MissionView[];
  achievements: AchievementView[];
  summary: ProgressionSummary;
  onClaimMission: (missionId: string) => Promise<UnifiedMissionClaimResult>;
  onRefresh: () => void;
  onOpenAvatars: () => void;
  onBack: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenSettings: () => void;
}

type ActiveTab = 'missions' | 'achievements';
type MissionFilter = 'all' | 'available' | 'completed';
type AchievementFilter = 'all' | 'unlocked' | 'locked';

function formatUnlockDate(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  try {
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(parsed));
  } catch {
    return iso.slice(0, 10);
  }
}

function getMissionStatusMeta(status: MissionStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'claimed':
      return {
        label: 'COMPLETADA',
        badgeClass: 'border-[#3E8E7E] bg-[#102624] text-[#9EF0D8]',
      };
    case 'completed':
      return {
        label: 'LISTA',
        badgeClass: 'border-[#F0C66A] bg-[#2B2210] text-[#FCE6A6]',
      };
    case 'in_progress':
      return {
        label: 'EN PROGRESO',
        badgeClass: 'border-[#4A80C4] bg-[#13223A] text-[#A8D1FF]',
      };
    default:
      return {
        label: 'PENDIENTE',
        badgeClass: 'border-[#4A5568] bg-[#161B2E] text-[#A0AEC0]',
      };
  }
}

export const ProgressionScreen: React.FC<ProgressionScreenProps> = ({
  mode,
  syncStatus,
  syncError,
  balance,
  missions,
  achievements,
  summary,
  onClaimMission,
  onRefresh,
  onOpenAvatars,
  onBack,
  soundEnabled,
  onToggleSound,
  onOpenSettings,
}) => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('missions');
  const [missionFilter, setMissionFilter] = useState<MissionFilter>('all');
  const [achievementFilter, setAchievementFilter] =
    useState<AchievementFilter>('all');
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [recentlyClaimedId, setRecentlyClaimedId] = useState<string | null>(
    null
  );
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const filteredMissions = useMemo(() => {
    return missions.filter((m) => {
      if (missionFilter === 'available') {
        return m.status !== 'claimed';
      }
      if (missionFilter === 'completed') {
        return m.status === 'completed' || m.status === 'claimed';
      }
      return true;
    });
  }, [missions, missionFilter]);

  const filteredAchievements = useMemo(() => {
    return achievements.filter((a) => {
      if (achievementFilter === 'unlocked') return a.unlocked;
      if (achievementFilter === 'locked') return !a.unlocked;
      return true;
    });
  }, [achievements, achievementFilter]);

  const handleClaim = async (mission: MissionView) => {
    if (claimingId || !mission.canClaim) return;
    setClaimingId(mission.id);
    setFeedback(null);

    try {
      const result = await onClaimMission(mission.id);
      if (result.ok) {
        soundEngine.play('victory');
        setRecentlyClaimedId(mission.id);
        setFeedback({
          tone: 'success',
          message: `¡Recompensa reclamada! +${result.rewardFragments ?? mission.rewardFragments} ${ECONOMY_CURRENCY_NAME} por "${mission.title}".`,
        });
      } else {
        soundEngine.play('incorrect');
        setFeedback({
          tone: 'error',
          message: result.error ?? 'No se pudo reclamar la recompensa.',
        });
      }
    } finally {
      setClaimingId(null);
    }
  };

  const syncLabel =
    mode === 'account'
      ? syncStatus === 'synced'
        ? 'Sincronizada'
        : syncStatus === 'loading'
          ? 'Sincronizando...'
          : 'Error'
      : 'Invitado';

  return (
    <div
      data-testid="progression-screen"
      className="app-screen-shell relative flex w-full flex-col overflow-x-clip bg-[#101426] text-[#F2E8D5]"
    >
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      {/* Header */}
      <header className="safe-top-bar relative z-10 flex items-center justify-between gap-3 border-b-2 border-[#2B3A5C] bg-[#0D1324]/92 px-4 py-3 sm:px-8 sm:py-4">
        <div className="flex items-center gap-3 min-w-0">
          <motion.button
            type="button"
            data-testid="progression-back-btn"
            aria-label="Volver"
            onClick={() => {
              soundEngine.play('select');
              onBack();
            }}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            transition={MICRO_INTERACTION_TRANSITION}
            className="rpg-btn rpg-btn-slate h-10 px-3 font-pixel-body text-sm font-bold shrink-0"
          >
            <PixelUiIcon name="arrow-left" size={16} />
            <span className="hidden sm:inline">Volver</span>
          </motion.button>

          <h1 className="truncate font-pixel-title text-[11px] sm:text-lg tracking-[0.04em] sm:tracking-[0.08em] text-[#F0C66A] px-text-shadow">
            MISIONES Y LOGROS
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <motion.button
            type="button"
            onClick={() => {
              soundEngine.play('select');
              onOpenAvatars();
            }}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            transition={MICRO_INTERACTION_TRANSITION}
            className="rpg-btn rpg-btn-cyan hidden sm:inline-flex h-10 px-3 font-pixel-body text-xs font-bold"
          >
            <PixelIcon name="star" size={16} />
            Avatares
          </motion.button>

          <motion.button
            type="button"
            onClick={onToggleSound}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.96 }}
            transition={MICRO_INTERACTION_TRANSITION}
            aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
            className="rpg-btn rpg-btn-slate h-10 w-10 p-0"
          >
            <PixelUiIcon name={soundEnabled ? 'volume-on' : 'volume-off'} size={20} />
          </motion.button>

          <motion.button
            type="button"
            onClick={onOpenSettings}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.96 }}
            transition={MICRO_INTERACTION_TRANSITION}
            aria-label="Abrir configuración"
            className="rpg-btn rpg-btn-slate h-10 w-10 p-0"
          >
            <PixelUiIcon name="settings" size={20} />
          </motion.button>
        </div>
      </header>

      {/* Main Content */}
      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 pt-5 pb-14 sm:px-8 sm:pt-7 sm:pb-14">
        {/* Top Summary Strip */}
        <section
          aria-label="Resumen de progreso"
          className="rpg-panel grid grid-cols-1 gap-3 p-4 sm:grid-cols-3 sm:gap-4 sm:p-5"
        >
          <div className="flex items-center justify-between gap-3 border-2 border-[#2B3D60] bg-[#121B32] px-3.5 py-2.5">
            <div>
              <p className="font-pixel-body text-xs uppercase tracking-wider text-[#9BB0D4]">
                {ECONOMY_CURRENCY_NAME}
              </p>
              <p
                data-testid="progression-balance-value"
                className="font-pixel-hud text-xl sm:text-2xl text-[#F0C66A]"
              >
                {balance === null ? '—' : balance}
              </p>
            </div>
            <span
              className={`border px-2 py-0.5 font-pixel-body text-[11px] font-bold uppercase ${
                mode === 'account'
                  ? 'border-[#3E8E7E] bg-[#102624] text-[#9EF0D8]'
                  : 'border-[#5C6B8A] bg-[#18223A] text-[#C8D4EA]'
              }`}
            >
              {syncLabel}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 border-2 border-[#2B3D60] bg-[#121B32] px-3.5 py-2.5">
            <div>
              <p className="font-pixel-body text-xs uppercase tracking-wider text-[#9BB0D4]">
                MISIONES
              </p>
              <p
                data-testid="progression-missions-count"
                className="font-pixel-hud text-xl sm:text-2xl text-[#6EE7B7]"
              >
                {summary.completedMissions}/{summary.totalMissions}
              </p>
            </div>
            {summary.claimableMissions > 0 && (
              <span
                data-testid="progression-claimable-badge"
                className="border-2 border-[#F0C66A] bg-[#2B2210] px-2.5 py-1 font-pixel-body text-xs font-bold text-[#FCE6A6] animate-pulse"
              >
                +{summary.claimableMissions}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-2 border-[#2B3D60] bg-[#121B32] px-3.5 py-2.5">
            <div>
              <p className="font-pixel-body text-xs uppercase tracking-wider text-[#9BB0D4]">
                LOGROS
              </p>
              <p
                data-testid="progression-achievements-count"
                className="font-pixel-hud text-xl sm:text-2xl text-[#93C5FD]"
              >
                {summary.unlockedAchievements}/{summary.totalAchievements}
              </p>
            </div>
            <PixelIcon name="trophy" size={24} />
          </div>
        </section>

        {/* Sync Error Banner */}
        {syncStatus === 'error' && syncError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border-2 border-[#B45353] bg-[#261422] px-4 py-3 font-pixel-body text-sm text-[#FADAD7]"
          >
            <span>{syncError}</span>
            <button
              type="button"
              onClick={onRefresh}
              className="rpg-btn rpg-btn-slate h-9 px-3 text-xs font-bold"
            >
              REINTENTAR
            </button>
          </div>
        )}

        {/* Action Feedback Banner */}
        {feedback && (
          <div
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            data-testid="progression-feedback"
            className={`border-2 px-4 py-3 font-pixel-body text-sm transition-opacity ${
              feedback.tone === 'success'
                ? 'border-[#4D8B7A] bg-[#122624] text-[#D7F5EA]'
                : 'border-[#B45353] bg-[#261422] text-[#FADAD7]'
            }`}
          >
            {feedback.message}
          </div>
        )}

        {/* Primary Tabs */}
        <div
          role="tablist"
          aria-label="Secciones de progresión"
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <div className="inline-flex items-center gap-2 border-2 border-[#394D70] bg-[#151B32]/85 p-1">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'missions'}
              data-testid="tab-missions"
              onClick={() => {
                soundEngine.play('select');
                setActiveTab('missions');
              }}
              className={`relative min-h-[40px] px-4 py-1.5 font-pixel-title text-xs sm:text-sm tracking-[0.08em] cursor-pointer transition-colors ${
                activeTab === 'missions'
                  ? 'text-[#101426]'
                  : 'text-[#C4D0E5] hover:text-[#FFFDF7]'
              }`}
            >
              {activeTab === 'missions' && (
                <motion.span
                  layoutId="progression-active-tab"
                  transition={ACTIVE_INDICATOR_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 bg-[#F0C66A] border-2 border-[#FFFDF7]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <PixelIcon
                  name="scroll"
                  size={16}
                  tone={activeTab === 'missions' ? 'dark' : 'default'}
                />
                MISIONES ({summary.completedMissions}/{summary.totalMissions})
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'achievements'}
              data-testid="tab-achievements"
              onClick={() => {
                soundEngine.play('select');
                setActiveTab('achievements');
              }}
              className={`relative min-h-[40px] px-4 py-1.5 font-pixel-title text-xs sm:text-sm tracking-[0.08em] cursor-pointer transition-colors ${
                activeTab === 'achievements'
                  ? 'text-[#101426]'
                  : 'text-[#C4D0E5] hover:text-[#FFFDF7]'
              }`}
            >
              {activeTab === 'achievements' && (
                <motion.span
                  layoutId="progression-active-tab"
                  transition={ACTIVE_INDICATOR_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 bg-[#F0C66A] border-2 border-[#FFFDF7]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <PixelIcon
                  name="trophy"
                  size={16}
                  tone={activeTab === 'achievements' ? 'dark' : 'default'}
                />
                LOGROS ({summary.unlockedAchievements}/{summary.totalAchievements})
              </span>
            </button>
          </div>

          {/* Sub-filters */}
          {activeTab === 'missions' ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'TODAS' },
                  { id: 'available', label: 'ACTIVAS' },
                  { id: 'completed', label: 'COMPLETADAS' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMissionFilter(f.id)}
                  className={`border-2 px-2.5 py-1 font-pixel-body text-xs font-bold transition-colors ${
                    missionFilter === f.id
                      ? 'border-[#F0C66A] bg-[#282214] text-[#FCE6A6]'
                      : 'border-[#33466B] bg-[#131C33] text-[#A8B8D8] hover:border-[#556FA0]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'TODOS' },
                  { id: 'unlocked', label: 'DESBLOQUEADOS' },
                  { id: 'locked', label: 'BLOQUEADOS' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAchievementFilter(f.id)}
                  className={`border-2 px-2.5 py-1 font-pixel-body text-xs font-bold transition-colors ${
                    achievementFilter === f.id
                      ? 'border-[#F0C66A] bg-[#282214] text-[#FCE6A6]'
                      : 'border-[#33466B] bg-[#131C33] text-[#A8B8D8] hover:border-[#556FA0]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Loading State */}
        {syncStatus === 'loading' && missions.length === 0 ? (
          <div className="rpg-panel flex items-center justify-center py-12 font-pixel-body text-base text-[#D8CCB6]">
            Cargando progreso de misiones y logros...
          </div>
        ) : activeTab === 'missions' ? (
          /* -------------------- MISSIONS GRID -------------------- */
          <section
            aria-label="Lista de misiones"
            className="grid grid-cols-1 gap-3.5 md:grid-cols-2"
          >
            {filteredMissions.length === 0 ? (
              <div className="rpg-panel col-span-full py-10 text-center font-pixel-body text-sm text-[#B8C4DC]">
                No hay misiones en este filtro todavía.
              </div>
            ) : (
              filteredMissions.map((mission, index) => {
                const statusMeta = getMissionStatusMeta(mission.status);
                const isClaiming = claimingId === mission.id;
                const justClaimed = recentlyClaimedId === mission.id;

                return (
                  <motion.article
                    key={mission.id}
                    data-testid={`mission-card-${mission.id}`}
                    data-mission-status={mission.status}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.18,
                      delay: getStaggerItemDelay(index),
                      ease: ARCADE_EASE,
                    }}
                    className={`rpg-panel flex flex-col justify-between gap-3.5 p-4 ${
                      mission.canClaim
                        ? 'border-[#F0C66A] shadow-[0_0_18px_rgba(240,198,106,0.18)]'
                        : justClaimed
                          ? 'border-[#4D8B7A]'
                          : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center border-2 border-[#394D70] bg-[#141E36]">
                          <PixelIcon name={mission.icon} size={20} />
                        </div>
                        <div className="min-w-0">
                          <h2 className="font-pixel-title text-xs sm:text-sm leading-snug text-[#F2E8D5]">
                            {mission.title}
                          </h2>
                          <p className="mt-1 font-pixel-body text-xs leading-snug text-[#C7D2E6] line-clamp-1">
                            {mission.description}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`shrink-0 border px-2 py-0.5 font-pixel-body text-[11px] font-bold uppercase ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                    </div>

                    {/* Progress Bar */}
                    <div>
                      <div className="mb-1 flex items-center justify-between font-pixel-hud text-sm text-[#C7D2E6]">
                        <strong className="text-[#F0C66A]">
                          {mission.progress}/{mission.target}
                        </strong>
                        <span>{mission.progressPct}%</span>
                      </div>
                      <div
                        className="h-3 w-full overflow-hidden border-2 border-[#2D3F64] bg-[#0B1020]"
                        role="progressbar"
                        aria-valuenow={mission.progress}
                        aria-valuemin={0}
                        aria-valuemax={mission.target}
                        aria-label={`Progreso de ${mission.title}`}
                      >
                        <div
                          className={`h-full transition-all duration-300 ${
                            mission.status === 'claimed'
                              ? 'bg-[#34D399]'
                              : mission.status === 'completed'
                                ? 'bg-[#F0C66A]'
                                : 'bg-[#38BDF8]'
                          }`}
                          style={{ width: `${mission.progressPct}%` }}
                        />
                      </div>
                    </div>

                    {/* Footer: Reward + Claim CTA */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#263554] pt-3">
                      <div className="flex items-center gap-1.5 font-pixel-hud text-base text-[#F0C66A]">
                        <PixelIcon name="star" size={16} />
                        <span>+{mission.rewardFragments}</span>
                      </div>

                      {mission.status === 'claimed' ? (
                        <span className="inline-flex items-center gap-1.5 font-pixel-body text-xs font-bold text-[#6EE7B7]">
                          <PixelUiIcon name="check" size={16} />
                          Reclamada
                        </span>
                      ) : mission.canClaim ? (
                        <motion.button
                          type="button"
                          disabled={isClaiming}
                          data-testid={`claim-mission-${mission.id}`}
                          onClick={() => void handleClaim(mission)}
                          whileHover={{ y: -1 }}
                          whileTap={{ scale: 0.97 }}
                          transition={MICRO_INTERACTION_TRANSITION}
                          className="rpg-btn rpg-btn-gold h-9 px-3.5 font-pixel-title text-[11px] tracking-[0.06em]"
                        >
                          {isClaiming
                            ? 'Reclamando...'
                            : `Reclamar +${mission.rewardFragments}`}
                        </motion.button>
                      ) : mission.requiresAccount && mode === 'guest' ? (
                        <span className="font-pixel-body text-xs text-[#9BB0D4]">
                          Solo cuenta
                        </span>
                      ) : (
                        <span className="font-pixel-hud text-sm text-[#9BB0D4]">
                          -{Math.max(0, mission.target - mission.progress)}
                        </span>
                      )}
                    </div>
                  </motion.article>
                );
              })
            )}
          </section>
        ) : (
          /* -------------------- ACHIEVEMENTS GRID -------------------- */
          <section
            aria-label="Colección de logros"
            className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3"
          >
            {filteredAchievements.length === 0 ? (
              <div className="rpg-panel col-span-full py-10 text-center font-pixel-body text-sm text-[#B8C4DC]">
                No hay logros en este filtro todavía.
              </div>
            ) : (
              filteredAchievements.map((ach, index) => {
                const unlockDate = formatUnlockDate(ach.unlockedAt);
                return (
                  <motion.article
                    key={ach.id}
                    data-testid={`achievement-card-${ach.id}`}
                    data-unlocked={ach.unlocked ? 'true' : 'false'}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.18,
                      delay: getStaggerItemDelay(index),
                      ease: ARCADE_EASE,
                    }}
                    className={`rpg-panel flex flex-col justify-between gap-3 p-4 ${
                      ach.unlocked
                        ? 'border-[#C9A24B] bg-[#161D35]'
                        : 'opacity-80 bg-[#101629]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`flex h-12 w-12 shrink-0 items-center justify-center border-2 ${
                          ach.unlocked
                            ? 'border-[#F0C66A] bg-[#241E12]'
                            : 'border-[#2E3C5C] bg-[#0D1324] grayscale opacity-60'
                        }`}
                      >
                        {ach.unlocked ? (
                          <PixelIcon name={ach.icon} size={22} />
                        ) : (
                          <PixelUiIcon name="lock" size={20} className="text-[#94A3B8]" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h2
                            className={`font-pixel-title text-xs sm:text-sm leading-snug truncate ${
                              ach.unlocked ? 'text-[#F0C66A]' : 'text-[#A0AEC0]'
                            }`}
                          >
                            {ach.name}
                          </h2>
                          <span
                            className={`shrink-0 border px-1.5 py-0.5 font-pixel-body text-[10px] font-bold uppercase ${
                              ach.unlocked
                                ? 'border-[#3E8E7E] bg-[#102624] text-[#9EF0D8]'
                                : 'border-[#4A5568] bg-[#161B2E] text-[#94A3B8]'
                            }`}
                          >
                            {ach.unlocked ? 'DESBLOQUEADO' : 'BLOQUEADO'}
                          </span>
                        </div>
                        <p className="mt-1 font-pixel-body text-xs leading-snug text-[#C7D2E6] line-clamp-1">
                          {ach.conditionLabel}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#263554] pt-2.5 font-pixel-hud text-sm">
                      <span className="text-[#B8C4DC]">
                        {ach.progress}/{ach.target}
                      </span>
                      {ach.unlocked && unlockDate ? (
                        <span className="font-bold text-[#6EE7B7]">
                          {unlockDate}
                        </span>
                      ) : ach.requiresAccount && mode === 'guest' ? (
                        <span className="font-pixel-body text-xs text-[#9BB0D4]">Solo cuenta</span>
                      ) : (
                        <span className="font-pixel-body text-xs text-[#7B8BA8]">En curso</span>
                      )}
                    </div>
                  </motion.article>
                );
              })
            )}
          </section>
        )}

        {/* Transparent Limitations Note */}
        <footer
          data-testid="progression-limitations-notice"
          className="border border-[#263554] bg-[#0D1324]/85 px-4 py-3 font-pixel-body text-xs leading-relaxed text-[#9BB0D4]"
        >
          {PROGRESSION_LOCAL_LIMITATIONS_NOTICE}
        </footer>
      </main>
    </div>
  );
};
