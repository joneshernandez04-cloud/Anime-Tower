import React, { useEffect, useMemo } from 'react';
import { motion } from 'motion/react';
import { getAvatarById } from '../game/avatarCatalog';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AvatarPortrait } from './AvatarSprite';
import { TowerScene, type TowerSceneParticipant } from './tower/TowerScene';
import { PixelUiIcon } from './ui/PixelUiIcon';
import {
  MICRO_INTERACTION_TRANSITION,
  STAGGER_CONTAINER_VARIANTS,
  STAGGER_ITEM_VARIANTS,
} from './ui/ScreenTransition';

interface TitleScreenProps {
  activeAvatarId?: string;
  onPlay: () => void;
  onOpenDailyChallenge?: () => void;
  onOpenAvatars?: () => void;
  onOpenProgression?: () => void;
  claimableMissionsCount?: number;
  onOpenOnlineRoom: () => void;
  onOpenStats: () => void;
  onOpenHowToPlay: () => void;
  onOpenSettings: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  hasModalOpen: boolean;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  activeAvatarId,
  onPlay,
  onOpenDailyChallenge,
  onOpenAvatars,
  onOpenProgression,
  claimableMissionsCount = 0,
  onOpenOnlineRoom,
  onOpenStats,
  onOpenHowToPlay,
  onOpenSettings,
  soundEnabled,
  onToggleSound,
  hasModalOpen,
}) => {
  const activeAvatar = getAvatarById(activeAvatarId);

  const showcaseParticipants = useMemo<readonly TowerSceneParticipant[]>(
    () => [
      {
        id: 'title-showcase-avatar',
        name: activeAvatar.name,
        avatarId: activeAvatar.id,
        floor: 1,
        isLocal: true,
        accentHex: activeAvatar.accentHex,
      },
    ],
    [activeAvatar.accentHex, activeAvatar.id, activeAvatar.name]
  );

  useEffect(() => {
    if (hasModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        const activeTag = document.activeElement?.tagName;
        if (activeTag === 'BUTTON' || activeTag === 'INPUT') return;
        event.preventDefault();
        onPlay();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [hasModalOpen, onPlay]);

  return (
    <div className="app-screen-shell relative w-full overflow-x-clip bg-[#101426] flex flex-col justify-between">
      {/* 16-Bit Nocturnal Japanese Sanctuary Backdrop + Animated Pixel Sky Canvas */}
      <PixelSceneBackdrop variant="title" dimLevel="light" />

      {/* Top-Right Compact Pixel Utility Buttons */}
      <header className="safe-top-bar relative z-10 flex items-center justify-end gap-3 px-4 pt-4 sm:px-10 sm:pt-7">
        <motion.button
          type="button"
          onClick={onToggleSound}
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.96 }}
          transition={MICRO_INTERACTION_TRANSITION}
          aria-label={soundEnabled ? 'Silenciar efectos de sonido' : 'Activar efectos de sonido'}
          title={soundEnabled ? 'Sonido activado' : 'Sonido desactivado'}
          className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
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
          title="Configuración"
          className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
        >
          <PixelUiIcon name="settings" size={20} />
        </motion.button>
      </header>

      {/* Hero Stage: Title Lockup + Retro RPG Menu (Left) & Living 7-Floor Pixel Pagoda (Right) */}
      <main className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 items-center gap-8 px-5 py-6 sm:px-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)]">
        {/* Left: Emblem, Dialogue Blurb, Dominant Play CTA & Classic Menu */}
        <div className="max-w-xl">
          <AnimeTowerEmblem />

          <motion.div
            variants={STAGGER_CONTAINER_VARIANTS}
            initial="hidden"
            animate="visible"
            className="mt-6 flex flex-col gap-3.5 sm:max-w-md"
          >
            <motion.button
              variants={STAGGER_ITEM_VARIANTS}
              whileHover={{ y: -1, scale: 1.01 }}
              whileTap={{ scale: 0.98 }}
              transition={MICRO_INTERACTION_TRANSITION}
              type="button"
              data-start="true"
              onClick={onPlay}
              className="rpg-btn rpg-btn-gold min-h-[56px] w-full px-6 py-2 font-pixel-title text-base sm:text-lg tracking-[0.12em]"
            >
              <PixelUiIcon name="play" size={20} className="text-[#101426]" />
              JUGAR
            </motion.button>

            {onOpenDailyChallenge && (
              <motion.button
                variants={STAGGER_ITEM_VARIANTS}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                transition={MICRO_INTERACTION_TRANSITION}
                type="button"
                data-testid="title-daily-challenge-btn"
                onClick={onOpenDailyChallenge}
                className="rpg-btn rpg-btn-red min-h-[48px] w-full justify-between px-5 py-2 font-pixel-title text-xs sm:text-sm tracking-[0.08em]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <PixelIcon name="crown" size={20} />
                  RETO DIARIO
                </span>
                <span className="border border-[#F0C66A]/80 bg-[#2B2210] px-2 py-0.5 font-pixel-hud text-[11px] tracking-wider text-[#FCE6A6]">
                  Experto
                </span>
              </motion.button>
            )}

            <motion.button
              variants={STAGGER_ITEM_VARIANTS}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              transition={MICRO_INTERACTION_TRANSITION}
              type="button"
              data-testid="title-online-room-btn"
              onClick={onOpenOnlineRoom}
              className="rpg-btn rpg-btn-primary min-h-[48px] w-full px-5 py-2 font-pixel-title text-xs sm:text-sm tracking-[0.1em]"
            >
              <PixelUiIcon name="globe" size={20} />
              SALA ONLINE
            </motion.button>

            {onOpenAvatars && (
              <motion.button
                variants={STAGGER_ITEM_VARIANTS}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                transition={MICRO_INTERACTION_TRANSITION}
                type="button"
                data-testid="title-avatars-btn"
                onClick={onOpenAvatars}
                className="rpg-btn rpg-btn-cyan min-h-[48px] w-full justify-between px-5 py-2 font-pixel-title text-xs sm:text-sm tracking-[0.08em]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <AvatarPortrait
                    avatarId={activeAvatar.id}
                    size={24}
                    alt=""
                  />
                  AVATARES
                </span>
                <span className="font-pixel-body text-xs font-bold text-[#FCE6A6]">
                  {activeAvatar.name}
                </span>
              </motion.button>
            )}

            {onOpenProgression && (
              <motion.button
                variants={STAGGER_ITEM_VARIANTS}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                transition={MICRO_INTERACTION_TRANSITION}
                type="button"
                data-testid="title-progression-btn"
                onClick={onOpenProgression}
                className="rpg-btn rpg-btn-slate min-h-[48px] w-full justify-between px-5 py-2 font-pixel-title text-xs sm:text-sm tracking-[0.08em]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <PixelUiIcon name="trophy" size={20} />
                  MISIONES
                </span>
                {claimableMissionsCount > 0 && (
                  <span
                    data-testid="title-progression-badge"
                    className="border border-[#F0C66A] bg-[#2B2210] px-2 py-0.5 font-pixel-body text-[11px] font-bold text-[#FCE6A6]"
                  >
                    {claimableMissionsCount}
                  </span>
                )}
              </motion.button>
            )}

            <motion.div
              variants={STAGGER_ITEM_VARIANTS}
              className="grid grid-cols-2 gap-3"
            >
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                transition={MICRO_INTERACTION_TRANSITION}
                type="button"
                onClick={onOpenStats}
                className="rpg-btn rpg-btn-slate min-h-[48px] px-3 py-2 font-pixel-body text-sm sm:text-base font-bold tracking-wide"
              >
                <PixelUiIcon name="chart" size={16} />
                ESTADÍSTICAS
              </motion.button>

              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                transition={MICRO_INTERACTION_TRANSITION}
                type="button"
                onClick={onOpenHowToPlay}
                className="rpg-btn rpg-btn-slate min-h-[48px] px-3 py-2 font-pixel-body text-sm sm:text-base font-bold tracking-wide"
              >
                <PixelUiIcon name="help" size={16} />
                CÓMO JUGAR
              </motion.button>
            </motion.div>
          </motion.div>
        </div>

        {/* Right: Official Representative Anime Tower Monument Standing Directly in the Nocturnal Sky */}
        <div className="hidden lg:flex flex-col items-center justify-center">
          <TowerScene
            topicId="default"
            towerId="anime-tower"
            mode="classic"
            participants={showcaseParticipants}
            focusFloor={1}
            cameraMode="full"
            layout="embedded"
            showBackdrop={false}
            showFloorBadges={false}
            testId="title-anime-tower-scene"
            className="h-[520px] xl:h-[580px] w-[300px] xl:w-[340px]"
          />
        </div>
      </main>

      {/* Crisp Retro Control Hint Bar */}
      <footer className="safe-bottom-bar relative z-10 border-t-2 border-[#394D70] bg-[#101426]/92 px-5 py-2.5 sm:px-10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center sm:justify-start gap-x-5 gap-y-1 font-pixel-hud text-lg sm:text-xl tracking-wider text-[#D8CCB6] px-text-shadow">
          <span className="hidden sm:inline text-[#F0C66A]">[ENTER] JUGAR</span>
          <span aria-hidden="true" className="hidden sm:inline text-[#8993A8]">·</span>
          <span>7 PISOS</span>
          <span aria-hidden="true" className="hidden sm:inline text-[#8993A8]">·</span>
          <span>30S</span>
          <span aria-hidden="true" className="hidden sm:inline text-[#8993A8]">·</span>
          <span>MODO INFINITO</span>
        </div>
      </footer>
    </div>
  );
};
