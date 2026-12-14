import React from 'react';
import type { OnlineRoomMode } from '../game/roomTypes';
import type {
  GameMode,
  PlayerStats,
  SurvivalConfig,
  VersusSessionState,
} from '../game/types';
import { getAvatarById } from '../game/avatarCatalog';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AvatarPortrait } from './AvatarSprite';

interface ModeSelectorProps {
  stats: PlayerStats;
  versusSession: VersusSessionState;
  survivalConfig?: SurvivalConfig;
  activeAvatarId?: string;
  onSelectMode: (mode: GameMode) => void;
  onOpenAvatars?: () => void;
  onOpenOnlineRoom: (mode?: OnlineRoomMode) => void;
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
  onSelectMode,
  onOpenAvatars,
  onOpenOnlineRoom,
  onBack,
  onOpenSettings,
  soundEnabled,
  onToggleSound,
}) => {
  const activeAvatar = getAvatarById(activeAvatarId);
  return (
    <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      {/* Retro Game Shell Top HUD Strip */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-sm sm:text-base font-bold"
            >
              <PixelIcon name="arrowLeft" size={18} />
              Menú
            </button>
            <div className="hidden sm:block">
              <AnimeTowerEmblem compact />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {onOpenAvatars && (
              <button
                type="button"
                data-testid="mode-avatars-btn"
                onClick={onOpenAvatars}
                className="rpg-btn rpg-btn-cyan min-h-[44px] px-3 py-1.5 font-pixel-body text-xs sm:text-sm font-bold whitespace-nowrap"
              >
                <AvatarPortrait
                  avatarId={activeAvatar.id}
                  size={22}
                  alt=""
                />
                <span>Avatares</span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? 'Silenciar sonido' : 'Activar sonido'}
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelIcon name={soundEnabled ? 'soundOn' : 'soundOff'} size={18} />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Abrir configuración"
              className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
            >
              <PixelIcon name="gear" size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Mode Selection Stage */}
      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-8 sm:px-8 sm:py-12">
        <div className="max-w-2xl">
          <p className="font-pixel-hud text-xl tracking-[0.16em] text-[#77D8D5] px-text-shadow uppercase">
            SELECCIÓN DE MODALIDAD
          </p>
          <h1 className="mt-1.5 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg">
            ELIGE TU ASCENSO
          </h1>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* Classic Mode Card */}
          <button
            type="button"
            data-testid="mode-classic-btn"
            onClick={() => onSelectMode('classic')}
            className="rpg-panel-cyan group flex items-center justify-between gap-4 p-5 sm:p-6 text-left hover:bg-[#2A3759] active:translate-y-[2px] cursor-pointer"
          >
            <div className="flex items-center gap-4">
              <div className="rpg-inset flex h-13 w-13 shrink-0 items-center justify-center">
                <PixelIcon name="crown" size={30} />
              </div>
              <h2 className="font-pixel-title text-base sm:text-lg leading-snug text-[#F2E8D5] group-hover:text-[#F0C66A] px-text-shadow">
                TORRE CLÁSICA
              </h2>
            </div>
            <span
              aria-hidden="true"
              className="inline-flex shrink-0 items-center text-[#77D8D5] group-hover:text-[#F0C66A]"
            >
              <PixelIcon name="chevronRight" size={18} />
            </span>
          </button>

          {/* Infinite Mode Card */}
          <button
            type="button"
            data-testid="mode-infinite-btn"
            onClick={() => onSelectMode('infinite')}
            className="rpg-panel-violet group flex items-center justify-between gap-4 p-5 sm:p-6 text-left hover:bg-[#272752] active:translate-y-[2px] cursor-pointer"
          >
            <div className="flex items-center gap-4">
              <div className="rpg-inset flex h-13 w-13 shrink-0 items-center justify-center">
                <PixelIcon name="infinity" size={30} />
              </div>
              <h2 className="font-pixel-title text-base sm:text-lg leading-snug text-[#F2E8D5] group-hover:text-[#F0C66A] px-text-shadow">
                MODO INFINITO
              </h2>
            </div>
            <span
              aria-hidden="true"
              className="inline-flex shrink-0 items-center text-[#C9ADF0] group-hover:text-[#F0C66A]"
            >
              <PixelIcon name="chevronRight" size={18} />
            </span>
          </button>

          {/* Local Versus Mode Card */}
          <button
            type="button"
            data-testid="mode-versus-btn"
            onClick={() => onSelectMode('versus')}
            className="rpg-panel-red group flex items-center justify-between gap-4 p-5 sm:p-6 text-left hover:bg-[#361D2E] active:translate-y-[2px] cursor-pointer"
          >
            <div className="flex items-center gap-4">
              <div className="rpg-inset flex h-13 w-13 shrink-0 items-center justify-center border-[#D87872]">
                <PixelIcon name="swords" size={30} />
              </div>
              <h2 className="font-pixel-title text-base sm:text-lg leading-snug text-[#F2E8D5] group-hover:text-[#F0C66A] px-text-shadow">
                MODO VERSUS
              </h2>
            </div>
            <span
              aria-hidden="true"
              className="inline-flex shrink-0 items-center text-[#F2ACA6] group-hover:text-[#F0C66A]"
            >
              <PixelIcon name="chevronRight" size={18} />
            </span>
          </button>

          {/* Local Survival Mode Card */}
          <button
            type="button"
            data-testid="mode-survival-btn"
            onClick={() => onSelectMode('survival')}
            className="rpg-panel-emerald group flex items-center justify-between gap-4 p-5 sm:p-6 text-left hover:bg-[#1A3533] active:translate-y-[2px] cursor-pointer"
          >
            <div className="flex items-center gap-4">
              <div className="rpg-inset flex h-13 w-13 shrink-0 items-center justify-center border-[#557A70]">
                <PixelIcon name="heart" size={30} />
              </div>
              <h2 className="font-pixel-title text-base sm:text-lg leading-snug text-[#F2E8D5] group-hover:text-[#F0C66A] px-text-shadow">
                MODO SUPERVIVENCIA
              </h2>
            </div>
            <span
              aria-hidden="true"
              className="inline-flex shrink-0 items-center text-[#7FB5A4] group-hover:text-[#F0C66A]"
            >
              <PixelIcon name="chevronRight" size={18} />
            </span>
          </button>
        </div>

        {/* Online Multiplayer Rooms Banner (Versus & Survival via Shareable Link) */}
        <section
          aria-label="Salas online a distancia"
          className="rpg-panel-gold mt-6 p-5 sm:p-6"
        >
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <h2 className="flex items-center gap-2 font-pixel-title text-base sm:text-lg text-[#FFFDF7] px-text-shadow">
                <PixelIcon name="spark" size={18} />
                SALAS ONLINE
              </h2>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap lg:justify-end shrink-0">
              <button
                type="button"
                data-testid="mode-online-versus-btn"
                onClick={() => onOpenOnlineRoom('versus')}
                className="rpg-btn rpg-btn-red min-h-[48px] px-4 py-2 font-pixel-title text-xs tracking-wider"
              >
                <PixelIcon name="swords" size={16} />
                SALA VERSUS
              </button>

              <button
                type="button"
                data-testid="mode-online-survival-btn"
                onClick={() => onOpenOnlineRoom('survival')}
                className="rpg-btn rpg-btn-emerald min-h-[48px] px-4 py-2 font-pixel-title text-xs tracking-wider"
              >
                <PixelIcon name="heart" size={16} />
                SALA SUPERVIVENCIA
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
