import React, { useMemo, useRef, useState } from 'react';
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
  soundEnabled,
  onToggleSound,
}) => {
  const [activeMode, setActiveMode] = useState<TopicMode>('franchise');
  const [query, setQuery] = useState('');
  const tabRefs = useRef<Record<TopicMode, HTMLButtonElement | null>>({
    franchise: null,
    category: null,
  });

  const isInfinite = gameMode === 'infinite';
  const isVersus = gameMode === 'versus';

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
    <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      {/* Top Retro Shell Strip */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-sm sm:text-base font-bold"
            >
              <PixelIcon name="arrowLeft" size={18} />
              {isVersus ? 'Equipos' : 'Modos'}
            </button>
            <div className="hidden sm:block">
              <AnimeTowerEmblem compact />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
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
                ? `MODO VERSUS · ${versusNames?.redName ?? 'Equipo Rojo'} VS ${versusNames?.blueName ?? 'Equipo Azul'}`
                : isInfinite
                  ? 'MODO INFINITO'
                  : 'TORRE CLÁSICA'}
            </p>
            <h1 className="mt-1.5 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg">
              {isVersus ? 'ELIGE TEMA DEL DUELO' : 'ELIGE TU TEMÁTICA'}
            </h1>
            <p className="mt-2 font-pixel-body text-sm sm:text-base text-[#D8CCB6] px-text-shadow">
              {isVersus
                ? 'Duelo por turnos · Respuestas selladas compartidas · 30s fijos por turno · Pase de turno entre pisos'
                : isInfinite
                  ? 'Pisos 1–7 del banco local · IA adaptativa desde el piso 8 · 30s fijos · Trampas extremas desde el piso 11'
                  : '7 preguntas progresivas de Fácil a Muy difícil · 30s por nivel · Sin límite diario de partidas'}
            </p>
          </div>

          {isVersus && onOpenRoulette ? (
            <button
              type="button"
              onClick={onOpenRoulette}
              className="rpg-btn rpg-btn-gold min-h-[48px] px-5 py-2 font-pixel-title text-xs tracking-wider shrink-0 self-start lg:self-auto"
            >
              <PixelIcon name="roulette" size={18} tone="dark" />
              PREFERIR RULETA
            </button>
          ) : (
            <button
              type="button"
              data-testid="solo-random-roulette-btn"
              onClick={handleRandom}
              className="rpg-btn rpg-btn-gold min-h-[48px] px-5 py-2 font-pixel-title text-xs tracking-wider shrink-0 self-start lg:self-auto"
            >
              <PixelIcon name="roulette" size={18} tone="dark" />
              TEMÁTICA ALEATORIA
            </button>
          )}
        </div>

        {/* Retro Tab Switcher + Search Bar */}
        <div className="mt-7 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div
            role="tablist"
            aria-label="Modalidad de temáticas"
            className="inline-flex flex-wrap gap-2 self-start"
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
              className={`rpg-btn min-h-[44px] px-4 py-2 font-pixel-body text-sm sm:text-base font-bold ${
                activeMode === 'franchise'
                  ? 'rpg-btn-primary'
                  : 'rpg-btn-slate text-[#C4D0E5]'
              }`}
            >
              Animes específicos ({FRANCHISE_TOPICS.length})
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
              className={`rpg-btn min-h-[44px] px-4 py-2 font-pixel-body text-sm sm:text-base font-bold ${
                activeMode === 'category'
                  ? 'rpg-btn-primary'
                  : 'rpg-btn-slate text-[#C4D0E5]'
              }`}
            >
              Géneros y categorías ({CATEGORY_TOPICS.length})
            </button>
          </div>

          <div className="relative w-full md:max-w-sm">
            <label htmlFor="topic-search" className="sr-only">
              Buscar temática o anime
            </label>
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
              <PixelIcon name="search" size={18} />
            </span>
            <input
              id="topic-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                activeMode === 'franchise'
                  ? 'Buscar anime (Naruto, Goku...)'
                  : 'Buscar género o categoría...'
              }
              className="rpg-input min-h-[44px] w-full py-2 pl-10 pr-12 text-base"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center hover:opacity-80 cursor-pointer"
              >
                <PixelIcon name="cross" size={14} />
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
                  No encontramos ningún anime para «{query}».
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                  {trimmedQuery && otherTabCount > 0 && (
                    <button
                      type="button"
                      data-testid="topic-switch-other-tab-btn"
                      onClick={() => setActiveMode('category')}
                      className="rpg-btn rpg-btn-gold min-h-[44px] px-4 py-2 font-pixel-body text-sm font-bold"
                    >
                      Ver {otherTabCount}{' '}
                      {otherTabCount === 1 ? 'coincidencia' : 'coincidencias'} en
                      Géneros y categorías
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="rpg-btn rpg-btn-cyan min-h-[44px] px-4 py-2 font-pixel-body text-sm font-bold"
                  >
                    Ver todas las franquicias
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredFranchises.map((topic) => (
                  <TopicCard
                    key={topic.id}
                    topic={topic}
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
                  No encontramos géneros ni categorías para «{query}».
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                  {otherTabCount > 0 && (
                    <button
                      type="button"
                      data-testid="topic-switch-other-tab-btn"
                      onClick={() => setActiveMode('franchise')}
                      className="rpg-btn rpg-btn-gold min-h-[44px] px-4 py-2 font-pixel-body text-sm font-bold"
                    >
                      Ver {otherTabCount}{' '}
                      {otherTabCount === 1 ? 'coincidencia' : 'coincidencias'} en
                      Animes específicos
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="rpg-btn rpg-btn-cyan min-h-[44px] px-4 py-2 font-pixel-body text-sm font-bold"
                  >
                    Limpiar búsqueda
                  </button>
                </div>
              </div>
            )}
            <section aria-label="Géneros de anime">
              <div className="mb-4 flex items-baseline justify-between border-b-2 border-[#394D70] pb-2">
                <h2 className="font-pixel-title text-sm sm:text-base text-[#F0C66A] px-text-shadow">
                  GÉNEROS PRINCIPALES
                </h2>
                <span className="font-pixel-hud text-xl text-[#77D8D5]">
                  {filteredGenres.length} DISPONIBLES
                </span>
              </div>
              {filteredGenres.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredGenres.map((topic) => (
                    <TopicCard
                      key={topic.id}
                      topic={topic}
                      onSelect={onSelectTopic}
                    />
                  ))}
                </div>
              ) : (
                <p className="font-pixel-body text-base text-[#C4D0E5]">
                  Sin coincidencias en géneros principales.
                </p>
              )}
            </section>

            <section aria-label="Categorías adicionales">
              <div className="mb-4 flex items-baseline justify-between border-b-2 border-[#394D70] pb-2">
                <h2 className="font-pixel-title text-sm sm:text-base text-[#F0C66A] px-text-shadow">
                  CATEGORÍAS DE CONOCIMIENTO
                </h2>
                <span className="font-pixel-hud text-xl text-[#77D8D5]">
                  {filteredKnowledge.length} DISPONIBLES
                </span>
              </div>
              {filteredKnowledge.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredKnowledge.map((topic) => (
                    <TopicCard
                      key={topic.id}
                      topic={topic}
                      onSelect={onSelectTopic}
                    />
                  ))}
                </div>
              ) : (
                <p className="font-pixel-body text-base text-[#C4D0E5]">
                  Sin coincidencias en categorías de conocimiento.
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
  onSelect: (topic: TopicDefinition) => void;
}

const TopicCard: React.FC<TopicCardProps> = ({ topic, onSelect }) => {
  return (
    <button
      type="button"
      onClick={() => onSelect(topic)}
      className="rpg-panel group flex w-full items-center gap-3.5 p-3.5 text-left hover:bg-[#2A3759] active:translate-y-[2px] cursor-pointer"
    >
      {/* Original 16x16 Pixel Art Thematic Icon Socket */}
      <div className="rpg-inset flex h-12 w-12 shrink-0 items-center justify-center group-hover:border-[#39B9D0]">
        <TopicPixelIcon topicId={topic.id} size={32} />
      </div>

      <div className="min-w-0 flex-1">
        <p className="font-pixel-hud text-base leading-none tracking-[0.12em] text-[#77D8D5]">
          {topic.jpKicker}
        </p>
        <h3 className="mt-1 font-pixel-body text-lg font-bold leading-tight text-[#FFFDF7] group-hover:text-[#F0C66A] truncate">
          {topic.name}
        </h3>
        <p className="mt-0.5 font-pixel-body text-sm leading-snug text-[#C4D0E5] line-clamp-1">
          {topic.subtitle}
        </p>
      </div>

      <span className="shrink-0">
        <PixelIcon name="chevronRight" size={16} />
      </span>
    </button>
  );
};
