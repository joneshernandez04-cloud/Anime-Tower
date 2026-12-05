import React, { useEffect, useState } from 'react';
import {
  isDocumentHidden,
  subscribePageVisibility,
} from '../hooks/pageVisibility';
import { getAvatarById } from '../game/avatarCatalog';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { AvatarPortrait } from './AvatarSprite';
import { TowerVisual, type TowerTierInfo } from './TowerVisual';

interface TitleScreenProps {
  activeAvatarId?: string;
  onPlay: () => void;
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

const SHOWCASE_TOPICS = [
  'default',
  'one-piece',
  'naruto',
  'attack-on-titan',
  'jojos-bizarre-adventure',
  'cyberpunk-sci-fi',
  'frieren',
] as const;

export const TitleScreen: React.FC<TitleScreenProps> = ({
  activeAvatarId,
  onPlay,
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
  // Subtle ambient ascent preview + rotating thematic tower showcase
  const [previewFloor, setPreviewFloor] = useState(4);
  const [showcaseIdx, setShowcaseIdx] = useState(0);

  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    let intervalId: number | null = null;

    const startLoop = () => {
      if (intervalId !== null || isDocumentHidden()) return;
      intervalId = window.setInterval(() => {
        setPreviewFloor((prev) => {
          if (prev >= 7) {
            setShowcaseIdx((i) => (i + 1) % SHOWCASE_TOPICS.length);
            return 2;
          }
          return prev + 1;
        });
      }, 1800);
    };

    const stopLoop = () => {
      if (intervalId === null) return;
      window.clearInterval(intervalId);
      intervalId = null;
    };

    startLoop();

    const unsubscribeVisibility = subscribePageVisibility((hidden) => {
      if (hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    });

    return () => {
      unsubscribeVisibility();
      stopLoop();
    };
  }, []);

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

  const showcaseTiers: TowerTierInfo[] = Array.from({ length: 7 }, (_, idx) => {
    const level = idx + 1;
    if (level < previewFloor) {
      return { level, status: 'completed' };
    }
    if (level === previewFloor) {
      return { level, status: 'active' };
    }
    return { level, status: 'locked' };
  });

  return (
    <div className="app-screen-shell relative w-full overflow-x-clip bg-[#101426] flex flex-col justify-between">
      {/* 16-Bit Nocturnal Japanese Sanctuary Backdrop + Animated Pixel Sky Canvas */}
      <PixelSceneBackdrop variant="title" dimLevel="light" />

      {/* Top-Right Compact Pixel Utility Buttons */}
      <header className="safe-top-bar relative z-10 flex items-center justify-end gap-3 px-4 pt-4 sm:px-10 sm:pt-7">
        <button
          type="button"
          onClick={onToggleSound}
          aria-label={soundEnabled ? 'Silenciar efectos de sonido' : 'Activar efectos de sonido'}
          title={soundEnabled ? 'Sonido activado' : 'Sonido desactivado'}
          className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
        >
          <PixelIcon name={soundEnabled ? 'soundOn' : 'soundOff'} size={20} />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Abrir configuración"
          title="Configuración"
          className="rpg-btn rpg-btn-slate h-11 w-11 p-0"
        >
          <PixelIcon name="gear" size={20} />
        </button>
      </header>

      {/* Hero Stage: Title Lockup + Retro RPG Menu (Left) & Living 7-Floor Pixel Pagoda (Right) */}
      <main className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 items-center gap-8 px-5 py-6 sm:px-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)]">
        {/* Left: Emblem, Dialogue Blurb, Dominant Play CTA & Classic Menu */}
        <div className="max-w-xl">
          <AnimeTowerEmblem />

          <div className="rpg-panel mt-6 max-w-lg px-5 py-4">
            <p className="font-pixel-body text-base sm:text-lg leading-relaxed text-[#F2E8D5]">
              Asciende siete pisos de trivia anime en{' '}
              <span className="font-pixel-hud text-2xl leading-none text-[#F0C66A]">30</span>{' '}
              <span className="font-bold text-[#F0C66A]">segundos</span> por nivel.
              Cada respuesta válida queda sellada: reserva tus cartas clave para sobrevivir a las trampas.
            </p>
          </div>

          <div className="mt-7 flex flex-col gap-3.5 sm:max-w-md">
            <button
              type="button"
              data-start="true"
              onClick={onPlay}
              className="rpg-btn rpg-btn-gold min-h-[56px] w-full px-6 py-2 font-pixel-title text-base sm:text-lg tracking-[0.12em]"
            >
              <PixelIcon
                name="play"
                size={20}
                paletteOverrides={{ y: '#101426', g: '#101426', O: '#080B16', d: '#101426' }}
              />
              JUGAR
            </button>

            <button
              type="button"
              data-testid="title-online-room-btn"
              onClick={onOpenOnlineRoom}
              className="rpg-btn rpg-btn-primary min-h-[48px] w-full px-5 py-2 font-pixel-title text-xs sm:text-sm tracking-[0.1em]"
            >
              <PixelIcon name="swords" size={18} />
              SALA ONLINE · CON AMIGOS
            </button>

            {onOpenAvatars && (
              <button
                type="button"
                data-testid="title-avatars-btn"
                onClick={onOpenAvatars}
                className="rpg-btn rpg-btn-cyan min-h-[48px] w-full px-5 py-2 font-pixel-title text-xs sm:text-sm tracking-[0.08em]"
              >
                <AvatarPortrait
                  avatarId={activeAvatar.id}
                  size={24}
                  alt=""
                />
                AVATARES · {activeAvatar.name.toUpperCase()}
              </button>
            )}

            {onOpenProgression && (
              <button
                type="button"
                data-testid="title-progression-btn"
                onClick={onOpenProgression}
                className="rpg-btn rpg-btn-slate min-h-[48px] w-full justify-between px-5 py-2 font-pixel-title text-xs sm:text-sm tracking-[0.08em]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <PixelIcon name="trophy" size={18} />
                  MISIONES Y LOGROS
                </span>
                {claimableMissionsCount > 0 && (
                  <span
                    data-testid="title-progression-badge"
                    className="border border-[#F0C66A] bg-[#2B2210] px-2 py-0.5 font-pixel-body text-[11px] font-bold text-[#FCE6A6]"
                  >
                    {claimableMissionsCount}{' '}
                    {claimableMissionsCount === 1 ? 'LISTA' : 'LISTAS'}
                  </span>
                )}
              </button>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={onOpenStats}
                className="rpg-btn rpg-btn-slate min-h-[48px] px-3 py-2 font-pixel-body text-sm sm:text-base font-bold tracking-wide"
              >
                <PixelIcon name="stats" size={18} />
                ESTADÍSTICAS
              </button>

              <button
                type="button"
                onClick={onOpenHowToPlay}
                className="rpg-btn rpg-btn-slate min-h-[48px] px-3 py-2 font-pixel-body text-sm sm:text-base font-bold tracking-wide"
              >
                <PixelIcon name="scroll" size={18} />
                CÓMO JUGAR
              </button>
            </div>
          </div>
        </div>

        {/* Right: Hero 7-Level Themed Tower Monument Standing Directly in the Nocturnal Sky */}
        <div className="hidden lg:flex flex-col items-center justify-center">
          <TowerVisual
            tiers={showcaseTiers}
            variant="vertical"
            topicId={SHOWCASE_TOPICS[showcaseIdx]}
            celebrateSummit={previewFloor === 7}
            showcase
          />
        </div>
      </main>

      {/* Crisp Retro Control Hint Bar */}
      <footer className="safe-bottom-bar relative z-10 border-t-2 border-[#394D70] bg-[#101426]/92 px-5 py-2.5 sm:px-10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center sm:justify-start gap-x-5 gap-y-1 font-pixel-hud text-lg sm:text-xl tracking-wider text-[#D8CCB6] px-text-shadow">
          <span className="hidden sm:inline text-[#F0C66A]">[ENTER] JUGAR</span>
          <span aria-hidden="true" className="hidden sm:inline text-[#8993A8]">·</span>
          <span>7 NIVELES + MODO INFINITO</span>
          <span aria-hidden="true" className="hidden sm:inline text-[#8993A8]">·</span>
          <span>30S POR PISO</span>
          <span aria-hidden="true" className="hidden sm:inline text-[#8993A8]">·</span>
          <span>PARTIDAS ILIMITADAS</span>
        </div>
      </footer>
    </div>
  );
};
