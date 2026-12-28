import React, { useState } from 'react';
import { motion } from 'motion/react';
import type { OnlineRoomMode, OnlineRoomState, RoomVisibility } from '../game/roomTypes';
import type {
  GameMode,
  PlayerStats,
  SurvivalConfig,
  VersusSessionState,
} from '../game/types';
import { getAvatarById } from '../game/avatarCatalog';
import { PixelIcon, type PixelIconName } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AvatarPortrait } from './AvatarSprite';
import {
  ONLINE_MODE_PRESENTATIONS,
  PublicOnlineDirectoryView,
} from './PublicOnlineDirectoryView';
import { PixelUiIcon } from './ui/PixelUiIcon';
import {
  ARCADE_EASE,
  MICRO_INTERACTION_TRANSITION,
  STAGGER_CONTAINER_VARIANTS,
  STAGGER_ITEM_VARIANTS,
} from './ui/ScreenTransition';

interface ModeCardDescriptor {
  id: GameMode;
  testId: string;
  title: string;
  tagline: string;
  badges: readonly string[];
  ruleHint: string;
  icon: PixelIconName;
  panelClass: string;
  iconBorderClass: string;
  chevronClass: string;
}

const MODE_CARDS: readonly ModeCardDescriptor[] = [
  {
    id: 'classic',
    testId: 'mode-classic-btn',
    title: 'TORRE CLÁSICA',
    tagline: 'Escala la torre piso a piso',
    badges: ['7 pisos', '30s'],
    ruleHint:
      'Cada respuesta válida queda sellada para el resto de la partida.',
    icon: 'crown',
    panelClass: 'rpg-panel-cyan hover:bg-[#2A3759]',
    iconBorderClass: '',
    chevronClass: 'text-[#77D8D5]',
  },
  {
    id: 'infinite',
    testId: 'mode-infinite-btn',
    title: 'MODO INFINITO',
    tagline: 'Escala sin límite',
    badges: ['∞', '1 vida'],
    ruleHint:
      'Un solo fallo termina la escalada; la dificultad sube cada piso.',
    icon: 'infinity',
    panelClass: 'rpg-panel-violet hover:bg-[#272752]',
    iconBorderClass: '',
    chevronClass: 'text-[#C9ADF0]',
  },
  {
    id: 'versus',
    testId: 'mode-versus-btn',
    title: 'MODO VERSUS',
    tagline: 'Duelo local por turnos',
    badges: ['1v1', 'Local'],
    ruleHint:
      'Ambos jugadores comparten tablero de respuestas selladas por turnos.',
    icon: 'swords',
    panelClass: 'rpg-panel-red hover:bg-[#361D2E]',
    iconBorderClass: 'border-[#D87872]',
    chevronClass: 'text-[#F2ACA6]',
  },
  {
    id: 'survival',
    testId: 'mode-survival-btn',
    title: 'MODO SUPERVIVENCIA',
    tagline: 'Último jugador en pie',
    badges: ['Hasta 4', '3 vidas'],
    ruleHint:
      'Pierdes 1 vida por fallo o tiempo agotado; gana quien sobreviva.',
    icon: 'heart',
    panelClass: 'rpg-panel-emerald hover:bg-[#1A3533]',
    iconBorderClass: 'border-[#557A70]',
    chevronClass: 'text-[#7FB5A4]',
  },
];

interface ModeSelectorProps {
  stats: PlayerStats;
  versusSession: VersusSessionState;
  survivalConfig?: SurvivalConfig;
  activeAvatarId?: string;
  accountUsername?: string | null;
  onSelectMode: (mode: GameMode) => void;
  onOpenAvatars?: () => void;
  onOpenOnlineRoom: (mode?: OnlineRoomMode, roomCode?: string, visibility?: RoomVisibility) => void;
  onQuickMatchJoined?: (seed: {
    code: string;
    playerId: string;
    playerToken: string;
    state: OnlineRoomState;
  }) => void;
  onBack: () => void;
  onOpenSettings: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

export const ModeSelector: React.FC<ModeSelectorProps> = ({
  stats: _stats,
  versusSession: _versusSession,
  survivalConfig: _survivalConfig,
  activeAvatarId,
  accountUsername = null,
  onSelectMode,
  onOpenAvatars,
  onOpenOnlineRoom,
  onQuickMatchJoined,
  onBack,
  onOpenSettings,
  soundEnabled,
  onToggleSound,
}) => {
  const [selectedPublicMode, setSelectedPublicMode] = useState<OnlineRoomMode | null>(null);

  if (selectedPublicMode) {
    return (
      <PublicOnlineDirectoryView
        mode={selectedPublicMode}
        accountUsername={accountUsername}
        activeAvatarId={activeAvatarId}
        soundEnabled={soundEnabled}
        onToggleSound={onToggleSound}
        onOpenSettings={onOpenSettings}
        onBack={() => setSelectedPublicMode(null)}
        onJoinRoomCode={(code, mode) => {
          setSelectedPublicMode(null);
          onOpenOnlineRoom(mode, code, 'private');
        }}
        onCreateRoom={(mode) => {
          setSelectedPublicMode(null);
          onOpenOnlineRoom(mode, '', 'public');
        }}
        onQuickMatchJoined={(seed) => {
          setSelectedPublicMode(null);
          onQuickMatchJoined?.(seed);
        }}
      />
    );
  }
  const activeAvatar = getAvatarById(activeAvatarId);

  return (
    <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      {/* Retro Game Shell Top HUD Strip */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <motion.button
              type="button"
              onClick={onBack}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              transition={MICRO_INTERACTION_TRANSITION}
              className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-sm sm:text-base font-bold"
            >
              <PixelUiIcon name="arrow-left" size={16} />
              Volver
            </motion.button>
            <div className="hidden sm:block">
              <AnimeTowerEmblem compact />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {onOpenAvatars && (
              <motion.button
                type="button"
                data-testid="mode-avatars-btn"
                onClick={onOpenAvatars}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                transition={MICRO_INTERACTION_TRANSITION}
                className="rpg-btn rpg-btn-cyan min-h-[44px] px-3 py-1.5 font-pixel-body text-xs sm:text-sm font-bold whitespace-nowrap"
              >
                <AvatarPortrait
                  avatarId={activeAvatar.id}
                  size={22}
                  alt=""
                />
                <span>Avatares</span>
              </motion.button>
            )}
            <motion.button
              type="button"
              onClick={onToggleSound}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.96 }}
              transition={MICRO_INTERACTION_TRANSITION}
              aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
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
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelUiIcon name="settings" size={20} />
            </motion.button>
          </div>
        </div>
      </header>

      {/* Mode Selection Stage */}
      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-8 sm:px-8 sm:py-12">
        <div className="max-w-2xl">
          <h1 className="font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg">
            MODOS DE JUEGO
          </h1>
        </div>

        <motion.div
          variants={STAGGER_CONTAINER_VARIANTS}
          initial="hidden"
          animate="visible"
          className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2"
        >
          {MODE_CARDS.map((card) => {
            return (
              <motion.div
                key={card.id}
                variants={STAGGER_ITEM_VARIANTS}
                className="h-full"
              >
                <motion.button
                  type="button"
                  data-testid={card.testId}
                  onClick={() => onSelectMode(card.id)}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.985 }}
                  transition={MICRO_INTERACTION_TRANSITION}
                  className={`${card.panelClass} group flex h-full w-full items-center justify-between gap-4 p-5 sm:p-6 text-left cursor-pointer`}
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <div
                      className={`rpg-inset flex h-13 w-13 shrink-0 items-center justify-center ${card.iconBorderClass}`}
                    >
                      <PixelIcon name={card.icon} size={30} />
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-pixel-title text-[13px] sm:text-sm lg:text-base xl:text-lg leading-snug whitespace-nowrap text-[#F2E8D5] group-hover:text-[#F0C66A] px-text-shadow">
                        {card.title}
                      </h2>
                      <p className="mt-1 truncate font-pixel-body text-xs sm:text-sm text-[#C4D0E5]">
                        {card.tagline}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {card.badges.map((badge) => (
                          <span
                            key={badge}
                            className="border border-[#394D70] bg-[#101426]/85 px-2 py-0.5 font-pixel-hud text-xs tracking-wider text-[#F0C66A]"
                          >
                            {badge}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`inline-flex shrink-0 items-center ${card.chevronClass} group-hover:text-[#F0C66A]`}
                  >
                    <PixelUiIcon name="chevron-right" size={20} />
                  </span>
                </motion.button>
              </motion.div>
            );
          })}
        </motion.div>

        {/* Public Online Modes (4 distinct cards matching the 4 local mode cards) */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.14, ease: ARCADE_EASE }}
          aria-label="Salas online públicas"
          data-testid="mode-online-public-section"
          className="mt-8"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="flex items-center gap-2 font-pixel-title text-lg sm:text-xl text-[#F0C66A] px-text-shadow-lg">
              <PixelUiIcon name="globe" size={20} className="text-[#F0C66A]" />
              SALAS ONLINE
            </h2>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
            {ONLINE_MODE_PRESENTATIONS.map((card) => (
              <motion.button
                key={card.mode}
                type="button"
                data-testid={`mode-online-${card.mode}-btn`}
                onClick={() => setSelectedPublicMode(card.mode)}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.985 }}
                transition={MICRO_INTERACTION_TRANSITION}
                className={`${card.panelClass} group flex h-full w-full items-center justify-between gap-4 p-5 sm:p-6 text-left cursor-pointer`}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div
                    className={`rpg-inset flex h-13 w-13 shrink-0 items-center justify-center ${card.iconBorderClass}`}
                  >
                    <PixelIcon name={card.icon} size={30} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-pixel-title text-[13px] sm:text-sm lg:text-base xl:text-lg leading-snug whitespace-nowrap text-[#F2E8D5] group-hover:text-[#F0C66A] px-text-shadow">
                      {card.title}
                    </h3>
                    <p className="mt-1 truncate font-pixel-body text-xs sm:text-sm text-[#C4D0E5]">
                      {card.tagline}
                    </p>
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className={`inline-flex shrink-0 items-center ${card.accentTextClass} group-hover:text-[#F0C66A]`}
                >
                  <PixelUiIcon name="chevron-right" size={20} />
                </span>
              </motion.button>
            ))}
          </div>
        </motion.section>
      </main>
    </div>
  );
};
