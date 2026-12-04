import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_TOPICS,
  CATEGORY_TOPICS,
  FRANCHISE_TOPICS,
} from '../game/catalog';
import { soundEngine } from '../game/sound';
import type { RoulettePoolFilter, TopicDefinition } from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSceneBackdrop } from '../pixel/PixelSceneBackdrop';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';
import { AnimeTowerEmblem } from './AnimeTowerEmblem';

interface TopicRouletteScreenProps {
  mode?: 'versus' | 'classic' | 'infinite';
  redName?: string;
  blueName?: string;
  autoSpinOnMount?: boolean;
  onStartDuel: (topic: TopicDefinition) => void;
  onOpenManualTopics: () => void;
  onBack: () => void;
  onOpenSettings: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

const WEDGE_COUNT = 12;
const CANVAS_SIZE = 340;
const WEDGE_COLORS = [
  '#8E4340', // Red Team crimson
  '#1C2747', // Midnight slate
  '#237A91', // Blue Team cyan
  '#2B3A63', // Indigo stone
  '#A64E4A', // Warm coral red
  '#1F2D52', // Deep navy
  '#1E657A', // Deep teal
  '#3A4A73', // Steel blue
  '#7A3839', // Ruby shadow
  '#243357', // Night tower
  '#2A8AA1', // Bright cyan-blue
  '#4A366B', // Violet pagoda
];

function getPoolByFilter(filter: RoulettePoolFilter): TopicDefinition[] {
  if (filter === 'franchise') return FRANCHISE_TOPICS;
  if (filter === 'category') return CATEGORY_TOPICS;
  return ALL_TOPICS;
}

function buildDisplayWedges(
  pool: TopicDefinition[],
  forcedWinner?: { topic: TopicDefinition; slotIndex: number }
): TopicDefinition[] {
  const others = pool.filter(
    (t) => !forcedWinner || t.id !== forcedWinner.topic.id
  );
  // Fisher-Yates shuffle copy
  const shuffled = [...others];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }

  const wedges: TopicDefinition[] = [];
  let cursor = 0;
  for (let i = 0; i < WEDGE_COUNT; i += 1) {
    if (forcedWinner && i === forcedWinner.slotIndex) {
      wedges.push(forcedWinner.topic);
    } else {
      wedges.push(shuffled[cursor % shuffled.length]);
      cursor += 1;
    }
  }
  return wedges;
}

function truncateLabel(name: string, maxLen = 14): string {
  if (name.length <= maxLen) return name;
  return `${name.slice(0, maxLen - 1).trimEnd()}…`;
}

function getWedgeIndexUnderPointer(rotationRad: number): number {
  const sliceAngle = (Math.PI * 2) / WEDGE_COUNT;
  // Pointer is fixed at top (-Math.PI / 2).
  // Wedge i spans [rotation + i*sliceAngle, rotation + (i+1)*sliceAngle].
  const pointerAngle = -Math.PI / 2;
  const rel =
    (((pointerAngle - rotationRad) % (Math.PI * 2)) + Math.PI * 2) %
    (Math.PI * 2);
  return Math.floor(rel / sliceAngle) % WEDGE_COUNT;
}

function drawWheelCanvas(
  canvas: HTMLCanvasElement,
  wedges: TopicDefinition[],
  rotationRad: number,
  activeWedgeIndex: number,
  inTension = false,
  centerBadge = 'VS'
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = 2;
  const size = CANVAS_SIZE;
  const cx = size / 2;
  const cy = size / 2;
  const outerRadius = size / 2 - 10;
  const sliceAngle = (Math.PI * 2) / wedges.length;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = false;

  // Outer pixel dark border ring
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius + 6, 0, Math.PI * 2);
  ctx.fillStyle = '#080B16';
  ctx.fill();

  // Outer gold frame ring
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius + 3, 0, Math.PI * 2);
  ctx.fillStyle = '#B8893A';
  ctx.fill();

  // Inner dark ring
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius - 2, 0, Math.PI * 2);
  ctx.fillStyle = '#080B16';
  ctx.fill();

  // Wedges
  for (let i = 0; i < wedges.length; i += 1) {
    const startAngle = rotationRad + i * sliceAngle;
    const endAngle = startAngle + sliceAngle;
    const isHighlighted = i === activeWedgeIndex;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, outerRadius - 4, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = isHighlighted
      ? inTension
        ? '#FCE6A6'
        : '#D4A548'
      : WEDGE_COLORS[i % WEDGE_COLORS.length];
    ctx.fill();

    ctx.strokeStyle = '#080B16';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Label along wedge radial center with crisp dark outline for instant readability
    const midAngle = startAngle + sliceAngle / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(midAngle);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = '700 13px "Pixelify Sans", monospace';
    ctx.lineJoin = 'round';
    const label = truncateLabel(wedges[i].name, 14);

    if (!isHighlighted) {
      ctx.strokeStyle = '#080B16';
      ctx.lineWidth = 3;
      ctx.strokeText(label, outerRadius - 14, 0);
      ctx.fillStyle = '#FFFDF7';
      ctx.fillText(label, outerRadius - 14, 0);
    } else {
      ctx.fillStyle = '#080B16';
      ctx.fillText(label, outerRadius - 14, 0);
    }
    ctx.restore();
  }

  // Decorative gold pixel studs on rim
  for (let i = 0; i < wedges.length; i += 1) {
    const angle = rotationRad + i * sliceAngle;
    const sx = Math.round(cx + Math.cos(angle) * (outerRadius + 0.5));
    const sy = Math.round(cy + Math.sin(angle) * (outerRadius + 0.5));
    ctx.fillStyle = '#FCE6A6';
    ctx.fillRect(sx - 2, sy - 2, 4, 4);
    ctx.fillStyle = '#080B16';
    ctx.strokeRect(sx - 2, sy - 2, 4, 4);
  }

  // Center VS Medallion
  ctx.beginPath();
  ctx.arc(cx, cy, 30, 0, Math.PI * 2);
  ctx.fillStyle = '#080B16';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.fillStyle = '#F0C66A';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fillStyle = '#151B32';
  ctx.fill();

  ctx.fillStyle = '#F0C66A';
  ctx.font = 'bold 14px "Press Start 2P", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(centerBadge, cx, cy + 1);
  ctx.restore();
}

export const TopicRouletteScreen: React.FC<TopicRouletteScreenProps> = ({
  mode = 'versus',
  redName = 'Equipo Rojo',
  blueName = 'Equipo Azul',
  autoSpinOnMount = false,
  onStartDuel,
  onOpenManualTopics,
  onBack,
  onOpenSettings,
  soundEnabled,
  onToggleSound,
}) => {
  const isVersus = mode === 'versus';
  const isInfinite = mode === 'infinite';
  const centerBadge = isVersus ? 'VS' : isInfinite ? '∞' : '7F';
  const [poolFilter, setPoolFilter] = useState<RoulettePoolFilter>('all');
  const filterTabRefs = useRef<Record<RoulettePoolFilter, HTMLButtonElement | null>>({
    all: null,
    franchise: null,
    category: null,
  });
  const pool = useMemo(() => getPoolByFilter(poolFilter), [poolFilter]);

  const [wedges, setWedges] = useState<TopicDefinition[]>(() =>
    buildDisplayWedges(ALL_TOPICS)
  );
  const [isSpinning, setIsSpinning] = useState(false);
  const [inTensionPhase, setInTensionPhase] = useState(false);
  const [pointerKick, setPointerKick] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState<TopicDefinition | null>(
    null
  );
  const [pointerTopic, setPointerTopic] = useState<TopicDefinition | null>(
    () => wedges[getWedgeIndexUnderPointer(0)] ?? null
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotationRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const revealTimeoutRef = useRef<number | null>(null);
  const kickTimeoutRef = useRef<number | null>(null);
  const autoSpinTimeoutRef = useRef<number | null>(null);
  const didAutoSpinRef = useRef(false);
  const lastWinnerIdRef = useRef<string | null>(null);

  // Rebuild idle display wedges when pool filter changes
  useEffect(() => {
    if (isSpinning) return;
    const nextWedges = buildDisplayWedges(pool);
    setWedges(nextWedges);
    setSelectedTopic(null);
    setInTensionPhase(false);
    rotationRef.current = 0;
    const idx = getWedgeIndexUnderPointer(0);
    setPointerTopic(nextWedges[idx] ?? null);
  }, [pool]); // eslint-disable-line react-hooks/exhaustive-deps

  // Draw wheel whenever wedges change while idle (and once web fonts finish loading)
  useEffect(() => {
    const drawIdle = () => {
      const canvas = canvasRef.current;
      if (!canvas || isSpinning) return;
      const activeIdx = getWedgeIndexUnderPointer(rotationRef.current);
      drawWheelCanvas(
        canvas,
        wedges,
        rotationRef.current,
        activeIdx,
        false,
        centerBadge
      );
    };
    drawIdle();
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(drawIdle).catch(() => {});
    }
  }, [wedges, isSpinning, centerBadge]);

  // Cleanup animation and timers on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      if (revealTimeoutRef.current !== null) {
        window.clearTimeout(revealTimeoutRef.current);
      }
      if (kickTimeoutRef.current !== null) {
        window.clearTimeout(kickTimeoutRef.current);
      }
      if (autoSpinTimeoutRef.current !== null) {
        window.clearTimeout(autoSpinTimeoutRef.current);
      }
    };
  }, []);

  const triggerPointerKick = useCallback((strong: boolean) => {
    setPointerKick(true);
    if (kickTimeoutRef.current !== null) {
      window.clearTimeout(kickTimeoutRef.current);
    }
    kickTimeoutRef.current = window.setTimeout(() => {
      setPointerKick(false);
      kickTimeoutRef.current = null;
    }, strong ? 130 : 75);
  }, []);

  const handleSpin = useCallback(() => {
    if (isSpinning || pool.length === 0) return;

    if (revealTimeoutRef.current !== null) {
      window.clearTimeout(revealTimeoutRef.current);
      revealTimeoutRef.current = null;
    }

    // Pick winner uniformly across the ENTIRE active pool (avoiding immediate repeat when pool > 1)
    const candidates =
      pool.length > 1 && lastWinnerIdRef.current
        ? pool.filter((t) => t.id !== lastWinnerIdRef.current)
        : pool;
    const winner = candidates[Math.floor(Math.random() * candidates.length)];
    lastWinnerIdRef.current = winner.id;

    // Place winner at a random wedge slot alongside 11 distinct topics from the pool
    const winSlot = Math.floor(Math.random() * WEDGE_COUNT);
    const spinWedges = buildDisplayWedges(pool, {
      topic: winner,
      slotIndex: winSlot,
    });
    setWedges(spinWedges);
    setSelectedTopic(null);
    setInTensionPhase(false);
    setIsSpinning(true);

    const sliceAngle = (Math.PI * 2) / WEDGE_COUNT;
    const startRotation = rotationRef.current;

    // Near-border landing for real end-of-spin suspense:
    // 50% barely tips across the peg into winSlot (0.88..0.94),
    // 50% crawls through winSlot and halts inches before the next peg (0.06..0.12).
    const barelyTippedOver = Math.random() < 0.5;
    const finalFrac = barelyTippedOver
      ? 0.88 + Math.random() * 0.06
      : 0.06 + Math.random() * 0.06;
    const finalRel = (winSlot + finalFrac) * sliceAngle;
    const desiredMod =
      (((-Math.PI / 2 - finalRel) % (Math.PI * 2)) + Math.PI * 2) %
      (Math.PI * 2);

    const currentMod =
      ((startRotation % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    let deltaToTarget = desiredMod - currentMod;
    if (deltaToTarget < 0) deltaToTarget += Math.PI * 2;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      const finalRot = startRotation + deltaToTarget;
      rotationRef.current = finalRot;
      const canvas = canvasRef.current;
      if (canvas) {
        drawWheelCanvas(
          canvas,
          spinWedges,
          finalRot,
          winSlot,
          false,
          centerBadge
        );
      }
      setPointerTopic(winner);
      setInTensionPhase(false);
      setSelectedTopic(winner);
      setIsSpinning(false);
      soundEngine.play('rouletteWin');
      return;
    }

    // Exact 4.0-second visible spin with 5+ rotations and a smooth 2.15-power
    // deceleration curve so the wheel keeps visibly crossing wedges all the way
    // through the final 1.2s tension crawl (~4-5 wedges left at 2.8s).
    const extraTurns = 5;
    const totalDelta = extraTurns * Math.PI * 2 + deltaToTarget;
    const durationMs = 4000;
    const startTime = performance.now();

    let lastTickWedge = getWedgeIndexUnderPointer(startRotation);
    let tensionEntered = false;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 2.15);
      const currentRot = startRotation + totalDelta * eased;
      rotationRef.current = currentRot;

      const isNowTension = t >= 0.7;
      if (isNowTension && !tensionEntered) {
        tensionEntered = true;
        setInTensionPhase(true);
      }

      const currentIdx = getWedgeIndexUnderPointer(currentRot);
      if (currentIdx !== lastTickWedge) {
        lastTickWedge = currentIdx;
        soundEngine.playRouletteTick(t);
        triggerPointerKick(isNowTension);
        setPointerTopic(spinWedges[currentIdx]);
      }

      const canvas = canvasRef.current;
      if (canvas) {
        drawWheelCanvas(
          canvas,
          spinWedges,
          currentRot,
          currentIdx,
          isNowTension,
          centerBadge
        );
      }

      if (t < 1) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        setPointerTopic(winner);
        revealTimeoutRef.current = window.setTimeout(() => {
          revealTimeoutRef.current = null;
          setInTensionPhase(false);
          setSelectedTopic(winner);
          setIsSpinning(false);
          soundEngine.play('rouletteWin');
        }, 200);
      }
    };

    soundEngine.play('select');
    rafRef.current = window.requestAnimationFrame(step);
  }, [isSpinning, pool, triggerPointerKick, centerBadge]);

  // Launch spin automatically when opened via "Temática aleatoria" in Classic/Infinite
  useEffect(() => {
    if (!autoSpinOnMount || didAutoSpinRef.current) return;
    autoSpinTimeoutRef.current = window.setTimeout(() => {
      autoSpinTimeoutRef.current = null;
      if (didAutoSpinRef.current) return;
      didAutoSpinRef.current = true;
      handleSpin();
    }, 120);
    return () => {
      if (autoSpinTimeoutRef.current !== null) {
        window.clearTimeout(autoSpinTimeoutRef.current);
        autoSpinTimeoutRef.current = null;
      }
    };
  }, [autoSpinOnMount, handleSpin]);

  const filterOptions: readonly RoulettePoolFilter[] = [
    'all',
    'franchise',
    'category',
  ];

  const handleFilterKeyDown = (
    e: React.KeyboardEvent,
    current: RoulettePoolFilter
  ) => {
    if (isSpinning) return;
    const idx = filterOptions.indexOf(current);
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % filterOptions.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + filterOptions.length) % filterOptions.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = filterOptions.length - 1;
    else return;

    e.preventDefault();
    const nextFilter = filterOptions[nextIdx];
    setPoolFilter(nextFilter);
    filterTabRefs.current[nextFilter]?.focus();
  };

  return (
    <div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">
      <PixelSceneBackdrop variant="select" dimLevel="medium" />

      {/* Top Retro HUD Strip */}
      <header className="safe-top-bar relative z-10 border-b-4 border-[#080B16] bg-[#151B32]/95 px-4 py-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={isSpinning}
              onClick={onBack}
              className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-sm sm:text-base font-bold disabled:opacity-50"
            >
              <PixelIcon name="arrowLeft" size={18} />
              {isVersus ? 'Equipos' : 'Temáticas'}
            </button>
            <div className="hidden sm:block">
              <AnimeTowerEmblem compact />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={isSpinning}
              onClick={onOpenManualTopics}
              className="rpg-btn rpg-btn-slate min-h-[44px] px-3.5 py-2 font-pixel-body text-sm font-bold hidden sm:inline-flex disabled:opacity-50"
            >
              <PixelIcon name="grid" size={16} />
              Elegir manual
            </button>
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

      {/* Main Roulette Stage */}
      <main className="safe-bottom-bar relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-7 sm:px-8 sm:py-9">
        <p role="status" aria-live="polite" className="sr-only">
          {selectedTopic && !isSpinning
            ? `Temática sorteada: ${selectedTopic.name}.`
            : ''}
        </p>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p
              className={`inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.14em] px-text-shadow uppercase ${
                isVersus ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
              }`}
            >
              <PixelIcon name="roulette" size={18} />
              {isVersus
                ? `RULETA DE TEMÁTICAS · ${redName} VS ${blueName}`
                : isInfinite
                  ? 'RULETA ALEATORIA · MODO INFINITO'
                  : 'RULETA ALEATORIA · TORRE CLÁSICA'}
            </p>
            <h1 className="mt-1.5 font-pixel-title text-xl sm:text-2xl lg:text-3xl leading-[1.4] text-[#F0C66A] px-text-shadow-lg">
              LA RULETA DECIDE
            </h1>
          </div>

          {/* Pool Filter Segmented Tabs */}
          <div
            role="tablist"
            aria-label="Filtro de temáticas en la ruleta"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                { id: 'all', label: `Todas (${ALL_TOPICS.length})` },
                { id: 'franchise', label: `Animes (${FRANCHISE_TOPICS.length})` },
                { id: 'category', label: `Categorías (${CATEGORY_TOPICS.length})` },
              ] as const
            ).map((tab) => {
              const active = poolFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    filterTabRefs.current[tab.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`roulette-filter-tab-${tab.id}`}
                  aria-selected={active}
                  aria-controls="roulette-stage-panel"
                  tabIndex={active ? 0 : -1}
                  disabled={isSpinning}
                  data-testid={`roulette-filter-${tab.id}`}
                  onClick={() => setPoolFilter(tab.id)}
                  onKeyDown={(e) => handleFilterKeyDown(e, tab.id)}
                  className={`rpg-btn min-h-[44px] px-3.5 py-2 font-pixel-body text-sm font-bold disabled:opacity-50 ${
                    active ? 'rpg-btn-primary' : 'rpg-btn-slate text-[#AEBAD0]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Wheel + Result Reveal Split */}
        <div
          id="roulette-stage-panel"
          role="tabpanel"
          aria-labelledby={`roulette-filter-tab-${poolFilter}`}
          className="mt-7 grid grid-cols-1 items-center gap-7 lg:grid-cols-[minmax(320px,420px)_1fr]"
        >
          {/* Pixelated Canvas Roulette Wheel */}
          <section
            aria-label="Ruleta de temáticas"
            className="rpg-panel flex flex-col items-center justify-center p-5 sm:p-6"
          >
            {/* Fixed 12 o'clock Gold Pixel Pointer with mechanical clapper kick */}
            <div
              aria-hidden="true"
              className={`relative z-10 -mb-3 flex flex-col items-center origin-top transition-transform duration-75 motion-reduce:transition-none ${
                pointerKick
                  ? inTensionPhase
                    ? '-rotate-[22deg] scale-110'
                    : '-rotate-[14deg]'
                  : 'rotate-0'
              }`}
            >
              <svg
                width="30"
                height="24"
                viewBox="0 0 15 12"
                className="pixel-art"
              >
                <rect x="2" y="0" width="11" height="2" fill="#080B16" />
                <rect x="3" y="2" width="9" height="2" fill="#080B16" />
                <rect x="4" y="4" width="7" height="2" fill="#080B16" />
                <rect x="5" y="6" width="5" height="2" fill="#080B16" />
                <rect x="6" y="8" width="3" height="2" fill="#080B16" />
                <rect x="7" y="10" width="1" height="2" fill="#080B16" />
                <rect x="4" y="1" width="7" height="2" fill={inTensionPhase ? '#FFF6D6' : '#FCE6A6'} />
                <rect x="5" y="3" width="5" height="2" fill={inTensionPhase ? '#F2ACA6' : '#F0C66A'} />
                <rect x="6" y="5" width="3" height="2" fill="#F0C66A" />
                <rect x="7" y="7" width="1" height="2" fill="#B8893A" />
              </svg>
            </div>

            <canvas
              ref={canvasRef}
              aria-hidden="true"
              width={CANVAS_SIZE * 2}
              height={CANVAS_SIZE * 2}
              className="h-[290px] w-[290px] sm:h-[340px] sm:w-[340px]"
            />

            {/* Live Pointer Readout */}
            <div
              className={`rpg-inset mt-4 flex w-full items-center justify-between gap-3 px-3.5 py-2 transition-colors ${
                inTensionPhase ? 'border-[#F0C66A] bg-[#241B29]' : ''
              }`}
            >
              <span
                className={`font-pixel-hud text-lg tracking-[0.12em] uppercase ${
                  inTensionPhase
                    ? 'text-[#F2ACA6] animate-pulse'
                    : 'text-[#AEBAD0]'
                }`}
              >
                {inTensionPhase
                  ? '¡TENSIÓN!'
                  : isSpinning
                    ? 'GIRANDO'
                    : selectedTopic
                      ? 'ELEGIDA'
                      : 'PUNTERO'}
              </span>
              <span
                data-testid="roulette-pointer-label"
                className={`truncate font-pixel-body text-base font-bold ${
                  inTensionPhase ? 'text-[#FCE6A6]' : 'text-[#F0C66A]'
                }`}
              >
                {pointerTopic?.name ?? '—'}
              </span>
            </div>
          </section>

          {/* Right Outcome / Controls Panel */}
          <section className="flex flex-col gap-5">
            {selectedTopic && !isSpinning ? (
              <div
                data-testid="roulette-result-card"
                className="rpg-panel-gold p-6 sm:p-7"
              >
                <p className="inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.14em] text-[#F0C66A] uppercase">
                  <PixelIcon name="spark" size={18} />
                  {isVersus
                    ? 'TEMÁTICA DEL DUELO SORTEADA'
                    : isInfinite
                      ? 'TORRE INFINITA SORTEADA'
                      : 'TORRE CLÁSICA SORTEADA'}
                </p>

                <div className="mt-5 flex items-center gap-4">
                  <div className="rpg-inset flex h-16 w-16 shrink-0 items-center justify-center border-[#F0C66A]">
                    <TopicPixelIcon topicId={selectedTopic.id} size={40} />
                  </div>
                  <div className="min-w-0">
                    <p className="font-pixel-hud text-lg tracking-[0.14em] text-[#77D8D5]">
                      {selectedTopic.jpKicker} ·{' '}
                      {selectedTopic.mode === 'franchise'
                        ? 'ANIME ESPECÍFICO'
                        : 'CATEGORÍA'}
                    </p>
                    <h2
                      data-testid="roulette-selected-name"
                      className="mt-1 font-pixel-title text-lg sm:text-xl leading-snug text-[#FFFDF7] px-text-shadow"
                    >
                      {selectedTopic.name.toUpperCase()}
                    </h2>
                    <p className="mt-1 font-pixel-body text-sm sm:text-base text-[#D8CCB6]">
                      {selectedTopic.subtitle}
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap gap-3">
                  <button
                    type="button"
                    data-testid="roulette-start-duel-btn"
                    onClick={() => onStartDuel(selectedTopic)}
                    className="rpg-btn rpg-btn-gold min-h-[52px] px-6 py-2 font-pixel-title text-xs sm:text-sm tracking-wider"
                  >
                    <PixelIcon
                      name={isVersus ? 'swords' : isInfinite ? 'infinity' : 'play'}
                      size={18}
                      tone="dark"
                    />
                    {isVersus
                      ? 'INICIAR DUELO'
                      : isInfinite
                        ? 'INICIAR MODO INFINITO'
                        : 'INICIAR TORRE'}
                  </button>

                  <button
                    type="button"
                    data-testid="roulette-respin-btn"
                    onClick={handleSpin}
                    className="rpg-btn rpg-btn-slate min-h-[52px] px-5 py-2 font-pixel-body text-base font-bold"
                  >
                    <PixelIcon name="restart" size={16} />
                    Volver a girar
                  </button>
                </div>
              </div>
            ) : (
              <div className="rpg-panel-dark p-6 sm:p-7">
                <p
                  className={`font-pixel-hud text-xl tracking-[0.14em] uppercase ${
                    inTensionPhase ? 'text-[#F2ACA6] animate-pulse' : 'text-[#77D8D5]'
                  }`}
                >
                  {inTensionPhase
                    ? '¡CASI SE DETIENE...!'
                    : isSpinning
                      ? 'SORTEO EN CURSO...'
                      : `BOLSA ACTIVA: ${pool.length} TEMÁTICAS`}
                </p>
                <h2 className="mt-2 font-pixel-title text-base sm:text-lg leading-relaxed text-[#F2E8D5] px-text-shadow">
                  {inTensionPhase
                    ? '¿CUÁL TEMÁTICA CAERÁ EN EL PUNTERO?'
                    : isSpinning
                      ? 'ESPERANDO EL VEREDICTO DE LA TORRE'
                      : isVersus
                        ? 'GIRA LA RULETA PARA DEFINIR EL CAMPO DE BATALLA'
                        : 'GIRA LA RULETA PARA ELEGIR TU TORRE AL AZAR'}
                </h2>
                <p className="mt-3 font-pixel-body text-sm sm:text-base leading-relaxed text-[#D8CCB6]">
                  {isVersus
                    ? 'Todas las temáticas de la bolsa seleccionada tienen exactamente la misma probabilidad. Cuando se detenga, ambos equipos podrán iniciar el duelo de inmediato o repetir el giro.'
                    : 'Todas las temáticas de la bolsa seleccionada tienen exactamente la misma probabilidad. Cuando se detenga, podrás entrar a la torre de inmediato o volver a girar.'}
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    data-testid="roulette-spin-btn"
                    disabled={isSpinning}
                    onClick={handleSpin}
                    className="rpg-btn rpg-btn-gold min-h-[52px] px-6 py-2 font-pixel-title text-xs sm:text-sm tracking-wider disabled:opacity-60"
                  >
                    <PixelIcon
                      name={isSpinning ? 'hourglass' : 'roulette'}
                      size={20}
                      tone="dark"
                      className={isSpinning ? 'animate-px-float' : ''}
                    />
                    {inTensionPhase
                      ? 'FRENANDO...'
                      : isSpinning
                        ? 'GIRANDO...'
                        : 'GIRAR RULETA'}
                  </button>

                  <button
                    type="button"
                    disabled={isSpinning}
                    onClick={onOpenManualTopics}
                    className="rpg-btn rpg-btn-slate min-h-[52px] px-5 py-2 font-pixel-body text-base font-bold disabled:opacity-50"
                  >
                    <PixelIcon name="grid" size={16} />
                    Elegir manualmente
                  </button>
                </div>
              </div>
            )}

            {/* Mode Rules Reminder */}
            <div className="rpg-inset px-5 py-4">
              {isVersus ? (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-pixel-body text-sm text-[#D8CCB6]">
                  <span className="inline-flex items-center gap-2">
                    <PixelIcon name="swords" size={16} />
                    <span>
                      <strong className="text-[#F2ACA6]">{redName}</strong> vs{' '}
                      <strong className="text-[#77D8D5]">{blueName}</strong>
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <PixelIcon name="lock" size={15} />
                    <span>Sellado compartido entre ambos</span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <PixelIcon name="clock" size={15} />
                    <span>30s fijos por turno</span>
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-pixel-body text-sm text-[#D8CCB6]">
                  <span className="inline-flex items-center gap-2">
                    <PixelIcon name={isInfinite ? 'infinity' : 'crown'} size={16} />
                    <span>
                      <strong className="text-[#F0C66A]">
                        {isInfinite ? 'Modo Infinito' : 'Torre Clásica (7 pisos)'}
                      </strong>
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <PixelIcon name="lock" size={15} />
                    <span>Sin repetir respuestas</span>
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <PixelIcon name="clock" size={15} />
                    <span>30s fijos por nivel</span>
                  </span>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
