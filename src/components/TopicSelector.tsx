import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CATEGORY_TOPICS,
  FRANCHISE_TOPICS,
  pickRandomTopic,
  searchTopics,
} from '../game/catalog';
import type { GameMode, TopicDefinition, TopicMode } from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';
import { PixelUiIcon } from './ui/PixelUiIcon';
import {
  ACTIVE_INDICATOR_SPRING,
  ARCADE_EASE,
  getStaggerItemDelay,
  MICRO_INTERACTION_TRANSITION,
} from './ui/ScreenTransition';

interface TopicSelectorProps {
  gameMode: GameMode;
  versusNames?: { redName: string; blueName: string };
  activeAvatarId?: string;
  unlockedAvatarIds?: readonly string[];
  onSelectAvatar?: (avatarId: string) => void;
  onOpenAvatars?: () => void;
  onOpenRoulette?: () => void;
  onSelectTopic: (topic: TopicDefinition) => void;
  onBack: () => void;
  onOpenSettings: () => void;
  onOpenTutorial?: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

const TOPIC_TABS: readonly TopicMode[] = ['franchise', 'category'];

export const TopicSelector: React.FC<TopicSelectorProps> = ({
  gameMode,
  versusNames,
  activeAvatarId,
  unlockedAvatarIds,
  onSelectAvatar,
  onOpenAvatars,
  onOpenRoulette,
  onSelectTopic,
  onBack,
  onOpenSettings,
  onOpenTutorial,
  soundEnabled,
  onToggleSound,
}) => {
  const [activeMode, setActiveMode] = useState<TopicMode>('franchise');
  const [query, setQuery] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  const tabRefs = useRef<Record<TopicMode, HTMLButtonElement | null>>({
    franchise: null,
    category: null,
  });

  useEffect(() => {
    if (!rulesOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRulesOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [rulesOpen]);

  const isInfinite = gameMode === 'infinite';
  const isVersus = gameMode === 'versus';

  const modeRuleText = isVersus
    ? 'Duelo por turnos · Respuestas selladas compartidas · 30s por turno.'
    : isInfinite
      ? 'Pisos 1–7 del banco local · IA desde el piso 8 · Trampas extremas desde el piso 11.'
      : '7 preguntas progresivas · 30s por nivel · Respuestas selladas.';

  const modeBadges = isVersus
    ? ['1v1', '30s', 'Selladas']
    : isInfinite
      ? ['∞', '30s', 'IA Piso 8+']
      : ['7 pisos', '30s', 'Selladas'];

  const filteredFranchises = useMemo(
    () => searchTopics(FRANCHISE_TOPICS, query),
    [query]
  );

  const filteredGenres = useMemo(
    () =>
      searchTopics(
        CATEGORY_TOPICS.filter((c) => c.group === 'genre'),
        query
      ),
    [query]
  );

  const filteredKnowledge = useMemo(
    () =>
      searchTopics(
        CATEGORY_TOPICS.filter((c) => c.group === 'knowledge'),
        query
      ),
    [query]
  );

  const handleRandom = () => {
    if (onOpenRoulette) {
      onOpenRoulette();
      return;
    }
    const chosen = pickRandomTopic(activeMode);
    onSelectTopic(chosen);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, current: TopicMode) => {
    const idx = TOPIC_TABS.indexOf(current);
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TOPIC_TABS.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + TOPIC_TABS.length) % TOPIC_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TOPIC_TABS.length - 1;
    else return;

    e.preventDefault();
    const nextTab = TOPIC_TABS[nextIdx];
    setActiveMode(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  const trimmedQuery = query.trim();
  const franchiseResultCount = filteredFranchises.length;
  const categoryResultCount = filteredGenres.length + filteredKnowledge.length;
  const visibleResultCount =
    activeMode === 'franchise' ? franchiseResultCount : categoryResultCount;
  const otherTabCount =
    activeMode === 'franchise' ? categoryResultCount : franchiseResultCount;

  return (
    <div
      className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col"
      onClick={() => {
        if (rulesOpen) setRulesOpen(false);
      }}
    >
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      {/* Top Retro Shell Strip */}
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

      {/* Main Selection Arena */}
      <main className="safe-bottom-bar relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 py-7 sm:px-8 sm:py-9">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p
              className={`inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.14em] px-text-shadow uppercase ${
                isVersus ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
              }`}
            >
              <PixelIcon
                name={isVersus ? 'swords' : isInfinite ? 'infinity' : 'crown'}
                size={18}
              />
              {isVersus
                ? `VERSUS · ${versusNames?.redName ?? 'Rojo'} vs ${versusNames?.blueName ?? 'Azul'}`
                : isInfinite
                  ? 'MODO INFINITO'
                  : 'TORRE CLÁSICA'}
            </p>
            <h1 className="mt-1.5 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg">
              {isVersus ? 'TEMÁTICA DEL DUELO' : 'TEMÁTICAS'}
            </h1>
            <div className="relative mt-2.5 flex flex-wrap items-center gap-2">
              {modeBadges.map((badge) => (
                <span
                  key={badge}
                  className="border border-[#394D70] bg-[#151B32]/90 px-2.5 py-0.5 font-pixel-hud text-sm tracking-wider text-[#F0C66A]"
                >
                  {badge}
                </span>
              ))}
              <button
                type="button"
                aria-label="Ver tutorial del modo"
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
                    aria-label="Reglas del modo"
                    initial={{ opacity: 0, y: -4, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.96 }}
                    transition={{ duration: 0.14, ease: ARCADE_EASE }}
                    onClick={(event) => event.stopPropagation()}
                    className="rpg-panel-gold absolute left-0 top-9 z-30 w-72 p-3 shadow-2xl"
                  >
                    <p className="font-pixel-body text-xs leading-snug text-[#F2E8D5]">
                      {modeRuleText}
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {isVersus && onOpenRoulette ? (
            <motion.button
              type="button"
              onClick={onOpenRoulette}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              transition={MICRO_INTERACTION_TRANSITION}
              className="rpg-btn rpg-btn-gold min-h-[48px] px-5 py-2 font-pixel-title text-xs tracking-wider shrink-0 self-start lg:self-auto"
            >
              <PixelIcon name="roulette" size={18} tone="dark" />
              RULETA
            </motion.button>
          ) : (
            <motion.button
              type="button"
              data-testid="solo-random-roulette-btn"
              onClick={handleRandom}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              transition={MICRO_INTERACTION_TRANSITION}
              className="rpg-btn rpg-btn-gold min-h-[48px] px-5 py-2 font-pixel-title text-xs tracking-wider shrink-0 self-start lg:self-auto"
            >
              <PixelIcon name="roulette" size={18} tone="dark" />
              ALEATORIA
            </motion.button>
          )}
        </div>

        {/* Retro Tab Switcher + Search Bar */}
        <div className="mt-7 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div
            role="tablist"
            aria-label="Modalidad de temáticas"
            className="inline-flex flex-wrap gap-2 self-start border-2 border-[#394D70] bg-[#151B32]/85 p-1"
          >
            <button
              ref={(el) => {
                tabRefs.current.franchise = el;
              }}
              type="button"
              role="tab"
              id="topic-tab-franchise"
              aria-selected={activeMode === 'franchise'}
              aria-controls="topic-panel-franchise"
              tabIndex={activeMode === 'franchise' ? 0 : -1}
              onClick={() => {
                setActiveMode('franchise');
              }}
              onKeyDown={(e) => handleTabKeyDown(e, 'franchise')}
              className={`relative min-h-[40px] px-4 py-1.5 font-pixel-body text-sm sm:text-base font-bold cursor-pointer transition-colors ${
                activeMode === 'franchise'
                  ? 'text-[#FFFDF7]'
                  : 'text-[#C4D0E5] hover:text-[#FFFDF7]'
              }`}
            >
              {activeMode === 'franchise' && (
                <motion.span
                  layoutId="topic-selector-active-tab"
                  transition={ACTIVE_INDICATOR_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 bg-[#2C4F8D] border-2 border-[#77D8D5]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <span>Franquicias</span>
                <span className="border border-[#394D70] bg-[#101426]/80 px-1.5 py-0.5 font-pixel-hud text-xs text-[#F0C66A]">
                  {FRANCHISE_TOPICS.length}
                </span>
              </span>
            </button>
            <button
              ref={(el) => {
                tabRefs.current.category = el;
              }}
              type="button"
              role="tab"
              id="topic-tab-category"
              aria-selected={activeMode === 'category'}
              aria-controls="topic-panel-category"
              tabIndex={activeMode === 'category' ? 0 : -1}
              onClick={() => {
                setActiveMode('category');
              }}
              onKeyDown={(e) => handleTabKeyDown(e, 'category')}
              className={`relative min-h-[40px] px-4 py-1.5 font-pixel-body text-sm sm:text-base font-bold cursor-pointer transition-colors ${
                activeMode === 'category'
                  ? 'text-[#FFFDF7]'
                  : 'text-[#C4D0E5] hover:text-[#FFFDF7]'
              }`}
            >
              {activeMode === 'category' && (
                <motion.span
                  layoutId="topic-selector-active-tab"
                  transition={ACTIVE_INDICATOR_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 bg-[#2C4F8D] border-2 border-[#77D8D5]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <span>Categorías</span>
                <span className="border border-[#394D70] bg-[#101426]/80 px-1.5 py-0.5 font-pixel-hud text-xs text-[#F0C66A]">
                  {CATEGORY_TOPICS.length}
                </span>
              </span>
            </button>
          </div>

          <div className="relative w-full md:max-w-sm">
            <label htmlFor="topic-search" className="sr-only">
              Buscar temática o anime
            </label>
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#77D8D5]">
              <PixelUiIcon name="search" size={16} />
            </span>
            <input
              id="topic-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                activeMode === 'franchise'
                  ? 'Buscar anime...'
                  : 'Buscar categoría...'
              }
              className="rpg-input min-h-[44px] w-full py-2 pl-10 pr-12 text-base"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center text-[#C4D0E5] hover:text-[#FFFDF7] cursor-pointer"
              >
                <PixelUiIcon name="close" size={16} />
              </button>
            )}
          </div>
        </div>

        <p role="status" aria-live="polite" className="sr-only">
          {trimmedQuery
            ? `${visibleResultCount} ${
                visibleResultCount === 1 ? 'resultado encontrado' : 'resultados encontrados'
              } para ${trimmedQuery}.`
            : ''}
        </p>

        {/* Topic Tiles Grid with Original 16x16 Pixel Icons */}
        {activeMode === 'franchise' ? (
          <section
            role="tabpanel"
            id="topic-panel-franchise"
            aria-labelledby="topic-tab-franchise"
            className="mt-7"
          >
            <h2 className="sr-only">Animes específicos</h2>
            {filteredFranchises.length === 0 ? (
              <div className="rpg-panel p-10 text-center">
                <p className="font-pixel-body text-lg font-bold text-[#F2E8D5]">
                  Sin resultados para «{query}».
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                  {trimmedQuery && otherTabCount > 0 && (
                    <button
                      type="button"
                      data-testid="topic-switch-other-tab-btn"
                      onClick={() => setActiveMode('category')}
                      className="rpg-btn rpg-btn-gold min-h-[44px] px-4 py-2 font-pixel-body text-sm font-bold"
                    >
                      Categorías ({otherTabCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="rpg-btn rpg-btn-cyan min-h-[44px] px-4 py-2 font-pixel-body text-sm font-bold"
                  >
                    Limpiar
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredFranchises.map((topic, index) => (
                  <TopicCard
                    key={topic.id}
                    topic={topic}
                    index={index}
                    onSelect={onSelectTopic}
                  />
                ))}
              </div>
            )}
          </section>
        ) : (
          <div
            role="tabpanel"
            id="topic-panel-category"
            aria-labelledby="topic-tab-category"
            className="mt-7 space-y-9"
          >
            {categoryResultCount === 0 && trimmedQuery && (
              <div className="rpg-panel p-8 text-center">
                <p className="font-pixel-body text-lg font-bold text-[#F2E8D5]">
                  Sin resultados para «{query}».
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                  {otherTabCount > 0 && (
                    <button
                      type="button"
                      data-testid="topic-switch-other-tab-btn"
                      onClick={() => setActiveMode('franchise')}
                      className="rpg-btn rpg-btn-gold min-h-[44px] px-4 py-2 font-pixel-body text-sm font-bold"
                    >
                      Franquicias ({otherTabCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="rpg-btn rpg-btn-cyan min-h-[44px] px-4 py-2 font-pixel-body text-sm font-bold"
                  >
                    Limpiar
                  </button>
                </div>
              </div>
            )}
            <section aria-label="Géneros de anime">
              <div className="mb-4 flex items-baseline justify-between border-b-2 border-[#394D70] pb-2">
                <h2 className="font-pixel-title text-sm sm:text-base text-[#F0C66A] px-text-shadow">
                  GÉNEROS
                </h2>
                <span className="font-pixel-hud text-xl text-[#77D8D5]">
                  {filteredGenres.length}
                </span>
              </div>
              {filteredGenres.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredGenres.map((topic, index) => (
                    <TopicCard
                      key={topic.id}
                      topic={topic}
                      index={index}
                      onSelect={onSelectTopic}
                    />
                  ))}
                </div>
              ) : (
                <p className="font-pixel-body text-base text-[#C4D0E5]">
                  Sin coincidencias.
                </p>
              )}
            </section>

            <section aria-label="Categorías adicionales">
              <div className="mb-4 flex items-baseline justify-between border-b-2 border-[#394D70] pb-2">
                <h2 className="font-pixel-title text-sm sm:text-base text-[#F0C66A] px-text-shadow">
                  CONOCIMIENTO
                </h2>
                <span className="font-pixel-hud text-xl text-[#77D8D5]">
                  {filteredKnowledge.length}
                </span>
              </div>
              {filteredKnowledge.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredKnowledge.map((topic, index) => (
                    <TopicCard
                      key={topic.id}
                      topic={topic}
                      index={index}
                      onSelect={onSelectTopic}
                    />
                  ))}
                </div>
              ) : (
                <p className="font-pixel-body text-base text-[#C4D0E5]">
                  Sin coincidencias.
                </p>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
};

interface TopicCardProps {
  topic: TopicDefinition;
  index: number;
  onSelect: (topic: TopicDefinition) => void;
}

const TopicCard: React.FC<TopicCardProps> = ({ topic, index, onSelect }) => {
  return (
    <motion.button
      type="button"
      onClick={() => onSelect(topic)}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.18,
        delay: getStaggerItemDelay(index),
        ease: ARCADE_EASE,
      }}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.985 }}
      className="rpg-panel group flex w-full items-center gap-3.5 p-3.5 text-left hover:bg-[#2A3759] cursor-pointer"
    >
      {/* Original 16x16 Pixel Art Thematic Icon Socket */}
      <div className="rpg-inset flex h-12 w-12 shrink-0 items-center justify-center group-hover:border-[#39B9D0]">
        <TopicPixelIcon topicId={topic.id} size={32} />
      </div>

      <div className="min-w-0 flex-1">
        <p className="font-pixel-hud text-sm leading-none tracking-[0.12em] text-[#77D8D5] truncate">
          {topic.jpKicker}
        </p>
        <h3 className="mt-1.5 font-pixel-body text-lg font-bold leading-tight text-[#FFFDF7] group-hover:text-[#F0C66A] truncate">
          {topic.name}
        </h3>
      </div>

      <span className="shrink-0 text-[#77D8D5] group-hover:text-[#F0C66A]">
        <PixelUiIcon name="chevron-right" size={16} />
      </span>
    </motion.button>
  );
};
