import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ALL_TOPICS,
  CATEGORY_TOPICS,
  FRANCHISE_TOPICS,
} from '../game/catalog';
import { SURVIVAL_SEAT_META } from '../game/survivalEngine';
import type {
  RoulettePoolFilter,
  SurvivalConfig,
  SurvivalOrderMode,
  SurvivalSeatSlot,
} from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { resolveDistinctOwnedAvatars } from './OwnedAvatarQuickPicker';
import { PixelUiIcon } from './ui/PixelUiIcon';
import {
  ARCADE_EASE,
  getStaggerItemDelay,
  MICRO_INTERACTION_TRANSITION,
} from './ui/ScreenTransition';

interface SurvivalSetupScreenProps {
  config: SurvivalConfig;
  activeAvatarId?: string;
  unlockedAvatarIds?: readonly string[];
  onOpenAvatars?: () => void;
  onUpdateConfig: (next: SurvivalConfig) => void;
  onStartMatch: () => void;
  onOpenOnlineSurvival?: () => void;
  onBack: () => void;
  onOpenSettings: () => void;
  onOpenTutorial?: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

const PLAYER_COUNT_OPTIONS: Array<2 | 3 | 4> = [2, 3, 4];
const LIVES_OPTIONS = [1, 2, 3, 4, 5] as const;

export const SurvivalSetupScreen: React.FC<SurvivalSetupScreenProps> = ({
  config,
  activeAvatarId,
  unlockedAvatarIds = ['classic_climber'],
  onOpenAvatars,
  onUpdateConfig,
  onStartMatch,
  onOpenOnlineSurvival,
  onBack,
  onOpenSettings,
  onOpenTutorial,
  soundEnabled,
  onToggleSound,
}) => {
  const activeSlots = ([0, 1, 2, 3] as SurvivalSeatSlot[]).slice(
    0,
    config.playerCount
  );
  const [rulesOpen, setRulesOpen] = useState(false);

  useEffect(() => {
    if (!rulesOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRulesOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rulesOpen]);

  const resolvedSlotAvatars = resolveDistinctOwnedAvatars(
    4,
    config.playerAvatars,
    unlockedAvatarIds,
    activeAvatarId
  ) as [string, string, string, string];

  const handleAvatarChange = (slot: SurvivalSeatSlot, avatarId: string) => {
    const nextAvatars: [string, string, string, string] = [
      ...resolvedSlotAvatars,
    ];
    nextAvatars[slot] = avatarId;
    onUpdateConfig({
      ...config,
      playerAvatars: nextAvatars,
    });
  };

  const handleNameChange = (slot: SurvivalSeatSlot, value: string) => {
    const nextNames: [string, string, string, string] = [...config.playerNames];
    nextNames[slot] = value;
    onUpdateConfig({
      ...config,
      playerNames: nextNames,
    });
  };

  const handlePlayerCountChange = (playerCount: 2 | 3 | 4) => {
    onUpdateConfig({
      ...config,
      playerCount,
    });
  };

  const handleLivesChange = (initialLives: number) => {
    onUpdateConfig({
      ...config,
      initialLives,
    });
  };

  const handleFilterChange = (poolFilter: RoulettePoolFilter) => {
    onUpdateConfig({
      ...config,
      poolFilter,
    });
  };

  const handleOrderChange = (orderMode: SurvivalOrderMode) => {
    onUpdateConfig({
      ...config,
      orderMode,
    });
  };

  return (
    <div
      className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col"
      onClick={() => {
        if (rulesOpen) setRulesOpen(false);
      }}
    >
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      {/* Top Retro HUD Strip */}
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

      {/* Main Setup Stage */}
      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-7 sm:px-8 sm:py-10">
        <div>
          <p className="inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.14em] text-[#7FB5A4] px-text-shadow uppercase">
            <PixelIcon name="heart" size={18} />
            SUPERVIVENCIA
          </p>
          <h1 className="mt-1.5 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg">
            PREPARA LA PARTIDA
          </h1>
          <div className="relative mt-2.5 flex flex-wrap items-center gap-2">
            {[
              'Hasta 4',
              'Local',
              '30s',
              `${config.initialLives} ${config.initialLives === 1 ? 'vida' : 'vidas'}`,
              'Ruleta',
            ].map(
              (badge) => (
                <span
                  key={badge}
                  className="border border-[#394D70] bg-[#151B32]/90 px-2.5 py-0.5 font-pixel-hud text-sm tracking-wider text-[#F0C66A]"
                >
                  {badge}
                </span>
              )
            )}
            <button
              type="button"
              aria-label="Ver tutorial de Supervivencia"
              aria-expanded={onOpenTutorial ? undefined : rulesOpen}
              onClick={(event) => {
                event.stopPropagation();
                if (onOpenTutorial) {
                  onOpenTutorial();
                  return;
                }
                setRulesOpen((prev) => !prev);
              }}
              className="rpg-btn rpg-btn-slate h-7 w-7 p-0"
            >
              <PixelUiIcon name="help" size={16} />
            </button>
            <AnimatePresence>
              {rulesOpen && (
                <motion.div
                  role="dialog"
                  aria-label="Reglas de Supervivencia"
                  initial={{ opacity: 0, y: -4, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.96 }}
                  transition={{ duration: 0.14, ease: ARCADE_EASE }}
                  onClick={(event) => event.stopPropagation()}
                  className="rpg-panel-gold absolute left-0 top-9 z-30 w-72 p-3 shadow-2xl"
                >
                  <p className="font-pixel-body text-xs leading-snug text-[#F2E8D5]">
                    30s por turno. Al fallar pierdes 1 vida, la ruleta sortea una torre nueva desde Piso 1 y gana el último sobreviviente.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Top Controls Row: Players Count + Lives + Order + Roulette Filter */}
        <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Players & Initial Lives */}
          <section className="rpg-panel-dark p-5 sm:p-6">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              {/* Player Count */}
              <div>
                <p className="font-pixel-hud text-xl tracking-[0.12em] text-[#7FB5A4] uppercase">
                  JUGADORES
                </p>
                <div
                  role="radiogroup"
                  aria-label="Cantidad de jugadores"
                  className="mt-2.5 grid grid-cols-3 gap-2"
                >
                  {PLAYER_COUNT_OPTIONS.map((count) => {
                    const active = config.playerCount === count;
                    return (
                      <motion.button
                        key={count}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`survival-count-${count}`}
                        onClick={() => handlePlayerCountChange(count)}
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.97 }}
                        transition={MICRO_INTERACTION_TRANSITION}
                        className={`rpg-btn min-h-[44px] py-2 font-pixel-hud text-2xl leading-none ${
                          active
                            ? 'rpg-btn-emerald'
                            : 'rpg-btn-slate text-[#C4D0E5]'
                        }`}
                      >
                        {count}
                      </motion.button>
                    );
                  })}
                </div>
              </div>

              {/* Lives Selector */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-pixel-hud text-xl tracking-[0.12em] text-[#F2ACA6] uppercase">
                    VIDAS
                  </p>
                  <div className="flex items-center gap-1" aria-hidden="true">
                    {LIVES_OPTIONS.map((n) => (
                      <PixelIcon
                        key={n}
                        name={n <= config.initialLives ? 'heart' : 'heartEmpty'}
                        size={14}
                      />
                    ))}
                  </div>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Cantidad de vidas iniciales"
                  className="mt-2.5 grid grid-cols-5 gap-1.5"
                >
                  {LIVES_OPTIONS.map((lives) => {
                    const active = config.initialLives === lives;
                    return (
                      <motion.button
                        key={lives}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`survival-lives-${lives}`}
                        onClick={() => handleLivesChange(lives)}
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.97 }}
                        transition={MICRO_INTERACTION_TRANSITION}
                        className={`rpg-btn min-h-[44px] py-2 font-pixel-hud text-2xl leading-none ${
                          active
                            ? 'rpg-btn-gold'
                            : 'rpg-btn-slate text-[#C4D0E5]'
                        }`}
                      >
                        {lives}
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Roulette Pool Filter & Turn Order */}
          <section className="rpg-panel-dark p-5 sm:p-6">
            <div className="flex flex-col gap-5">
              {/* Roulette Pool Filter (Predefined to ALL topics) */}
              <div>
                <p className="font-pixel-hud text-xl tracking-[0.12em] text-[#F0C66A] uppercase">
                  TEMÁTICAS
                </p>
                <div
                  role="radiogroup"
                  aria-label="Filtro de temáticas para la ruleta de Supervivencia"
                  className="mt-2.5 grid grid-cols-3 gap-2"
                >
                  {(
                    [
                      { id: 'all', label: `Todas (${ALL_TOPICS.length})` },
                      {
                        id: 'franchise',
                        label: `Animes (${FRANCHISE_TOPICS.length})`,
                      },
                      {
                        id: 'category',
                        label: `Categorías (${CATEGORY_TOPICS.length})`,
                      },
                    ] as const
                  ).map((opt) => {
                    const active = config.poolFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`survival-filter-${opt.id}`}
                        onClick={() => handleFilterChange(opt.id)}
                        className={`rpg-btn min-h-[44px] px-2 py-2 font-pixel-body text-xs sm:text-sm font-bold ${
                          active
                            ? 'rpg-btn-primary'
                            : 'rpg-btn-slate text-[#C4D0E5]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Turn Order */}
              <div>
                <p className="font-pixel-hud text-xl tracking-[0.12em] text-[#77D8D5] uppercase">
                  TURNOS
                </p>
                <div
                  role="radiogroup"
                  aria-label="Orden de turnos"
                  className="mt-2 grid grid-cols-2 gap-2"
                >
                  {(
                    [
                      {
                        id: 'ordered',
                        label: `Secuencial (J1 → J${config.playerCount})`,
                      },
                      { id: 'random', label: 'Aleatorio' },
                    ] as const
                  ).map((opt) => {
                    const active = config.orderMode === opt.id;
                    return (
                      <motion.button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`survival-order-${opt.id}`}
                        onClick={() => handleOrderChange(opt.id)}
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.97 }}
                        transition={MICRO_INTERACTION_TRANSITION}
                        className={`rpg-btn min-h-[44px] px-3 py-2 font-pixel-body text-sm font-bold ${
                          active
                            ? 'rpg-btn-primary'
                            : 'rpg-btn-slate text-[#C4D0E5]'
                        }`}
                      >
                        {opt.label}
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Editable Player Cards (2 to 4 seats) */}
        <section aria-label="Nombres de los jugadores" className="mt-5">
          <div
            className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${
              config.playerCount === 3
                ? 'lg:grid-cols-3'
                : config.playerCount === 4
                  ? 'lg:grid-cols-4'
                  : 'lg:grid-cols-2'
            }`}
          >
            {activeSlots.map((slot, index) => {
              const meta = SURVIVAL_SEAT_META[slot];
              return (
                <motion.div
                  key={slot}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.18,
                    delay: getStaggerItemDelay(index),
                    ease: ARCADE_EASE,
                  }}
                  className={`${meta.panelClass} flex flex-col justify-between p-4 sm:p-5`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.12em] uppercase ${meta.textAccentClass}`}
                    >
                      <PixelIcon name={meta.iconName} size={18} />
                      {meta.code} · {meta.colorName}
                    </span>

                    <div
                      className="flex items-center gap-0.5"
                      aria-label={`${config.initialLives} vidas`}
                    >
                      {Array.from({ length: config.initialLives }, (_, i) => (
                        <PixelIcon key={i} name="heart" size={14} />
                      ))}
                    </div>
                  </div>

                  <div className="mt-3">
                    <label
                      htmlFor={`survival-player-name-${slot}`}
                      className="sr-only"
                    >
                      Nombre de {meta.defaultName}
                    </label>
                    <input
                      id={`survival-player-name-${slot}`}
                      data-testid={`survival-player-input-${slot}`}
                      type="text"
                      maxLength={18}
                      value={config.playerNames[slot]}
                      onChange={(e) => handleNameChange(slot, e.target.value)}
                      placeholder={meta.defaultName}
                      className="rpg-input h-11 w-full px-3 font-pixel-body text-base font-bold"
                    />
                  </div>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* Bottom Launch Bar */}
        <div className="rpg-panel-emerald mt-6 flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
          <div className="flex items-center gap-2 font-pixel-hud text-sm tracking-wider text-[#9EF0D8]">
            <PixelIcon name="roulette" size={18} />
            <span>Ruleta automática · Piso 1</span>
          </div>

          <div className="flex w-full shrink-0 flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
            {onOpenOnlineSurvival && (
              <motion.button
                type="button"
                data-testid="survival-create-online-room-btn"
                onClick={onOpenOnlineSurvival}
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                transition={MICRO_INTERACTION_TRANSITION}
                className="rpg-btn rpg-btn-primary min-h-[56px] w-full px-5 py-2 font-pixel-title text-xs sm:w-auto tracking-wider"
              >
                <PixelUiIcon name="globe" size={16} />
                Sala online
              </motion.button>
            )}

            <motion.button
              type="button"
              data-testid="survival-start-btn"
              onClick={onStartMatch}
              whileHover={{ y: -1, scale: 1.01 }}
              whileTap={{ scale: 0.98 }}
              transition={MICRO_INTERACTION_TRANSITION}
              className="rpg-btn rpg-btn-gold min-h-[56px] w-full px-6 py-2 font-pixel-title text-xs sm:w-auto sm:text-sm tracking-wider"
            >
              <PixelUiIcon name="play" size={20} className="text-[#101426]" />
              Iniciar
            </motion.button>
          </div>
        </div>
      </main>
    </div>
  );
};
