import React, { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../game/sound';
import { SURVIVAL_SEAT_META } from '../game/survivalEngine';
import type {
  SurvivalPlayerState,
  TopicDefinition,
} from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { TopicPixelIcon } from '../pixel/TopicPixelIcons';

export interface SurvivalCasualtyNotice {
  fallenPlayer: SurvivalPlayerState;
  wasEliminated: boolean;
  previousTopicName: string;
  decisiveFloor: number;
  decisivePrompt: string;
  decisiveValidAnswers: string[];
  finishReason: 'timeout' | 'forfeit';
}

interface SurvivalRouletteStageProps {
  roundNumber: number;
  availableTopics: TopicDefinition[];
  totalPoolSize: number;
  poolRecycled: boolean;
  nextPlayer: SurvivalPlayerState;
  casualtyNotice: SurvivalCasualtyNotice | null;
  onTopicConfirmed: (topic: TopicDefinition) => void;
}

const WEDGE_COUNT = 12;
const CANVAS_SIZE = 328;
const WEDGE_COLORS = [
  '#235C52', // Deep emerald
  '#1C2747', // Midnight slate
  '#8E4340', // Crimson red
  '#237A91', // Ocean cyan
  '#3A5C56', // Jade stone
  '#2B3A63', // Indigo night
  '#7A5C29', // Warm bronze
  '#1E657A', // Deep teal
  '#4A366B', // Pagoda violet
  '#243357', // Dark navy
  '#2D6F63', // Bright emerald
  '#7A3839', // Ruby shadow
];

function buildSurvivalWedges(
  pool: TopicDefinition[],
  forcedWinner?: { topic: TopicDefinition; slotIndex: number }
): TopicDefinition[] {
  if (pool.length === 0) return [];
  const others = pool.filter(
    (t) => !forcedWinner || t.id !== forcedWinner.topic.id
  );
  const fillerPool = others.length > 0 ? [...others] : [pool[0]];

  for (let i = fillerPool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = fillerPool[i];
    fillerPool[i] = fillerPool[j];
    fillerPool[j] = tmp;
  }

  const wedges: TopicDefinition[] = [];
  let cursor = 0;
  for (let i = 0; i < WEDGE_COUNT; i += 1) {
    if (forcedWinner && i === forcedWinner.slotIndex) {
      wedges.push(forcedWinner.topic);
    } else {
      wedges.push(fillerPool[cursor % fillerPool.length]);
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
  const pointerAngle = -Math.PI / 2;
  const rel =
    (((pointerAngle - rotationRad) % (Math.PI * 2)) + Math.PI * 2) %
    (Math.PI * 2);
  return Math.floor(rel / sliceAngle) % WEDGE_COUNT;
}

function drawSurvivalWheel(
  canvas: HTMLCanvasElement,
  wedges: TopicDefinition[],
  rotationRad: number,
  activeWedgeIndex: number,
  roundNumber: number,
  inTension = false
) {
  const ctx = canvas.getContext('2d');
  if (!ctx || wedges.length === 0) return;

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

  // Outer emerald-gold frame ring
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius + 3, 0, Math.PI * 2);
  ctx.fillStyle = '#7FB5A4';
  ctx.fill();

  // Inner dark border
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
        : '#F0C66A'
      : WEDGE_COLORS[i % WEDGE_COLORS.length];
    ctx.fill();

    ctx.strokeStyle = '#080B16';
    ctx.lineWidth = 2;
    ctx.stroke();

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

  // Rim studs
  for (let i = 0; i < wedges.length; i += 1) {
    const angle = rotationRad + i * sliceAngle;
    const sx = Math.round(cx + Math.cos(angle) * (outerRadius + 0.5));
    const sy = Math.round(cy + Math.sin(angle) * (outerRadius + 0.5));
    ctx.fillStyle = '#FCE6A6';
    ctx.fillRect(sx - 2, sy - 2, 4, 4);
    ctx.strokeStyle = '#080B16';
    ctx.strokeRect(sx - 2, sy - 2, 4, 4);
  }

  // Center Medallion
  ctx.beginPath();
  ctx.arc(cx, cy, 30, 0, Math.PI * 2);
  ctx.fillStyle = '#080B16';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.fillStyle = '#7FB5A4';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fillStyle = '#151B32';
  ctx.fill();

  ctx.fillStyle = '#F0C66A';
  ctx.font = 'bold 13px "Press Start 2P", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`R${roundNumber}`, cx, cy + 1);
  ctx.restore();
}

export const SurvivalRouletteStage: React.FC<SurvivalRouletteStageProps> = ({
  roundNumber,
  availableTopics,
  totalPoolSize,
  poolRecycled,
  nextPlayer,
  casualtyNotice,
  onTopicConfirmed,
}) => {
  const [wedges, setWedges] = useState<TopicDefinition[]>(() =>
    buildSurvivalWedges(availableTopics)
  );
  const [isSpinning, setIsSpinning] = useState(false);
  const [inTensionPhase, setInTensionPhase] = useState(false);
  const [pointerKick, setPointerKick] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState<TopicDefinition | null>(
    null
  );
  const [pointerTopic, setPointerTopic] = useState<TopicDefinition | null>(
    () => wedges[getWedgeIndexUnderPointer(0)] ?? availableTopics[0] ?? null
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotationRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const revealTimeoutRef = useRef<number | null>(null);
  const kickTimeoutRef = useRef<number | null>(null);

  const nextSeat = SURVIVAL_SEAT_META[nextPlayer.slot];
  const fallenSeat = casualtyNotice
    ? SURVIVAL_SEAT_META[casualtyNotice.fallenPlayer.slot]
    : null;

  // Reset display wedges whenever roundNumber changes
  useEffect(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (revealTimeoutRef.current !== null) {
      window.clearTimeout(revealTimeoutRef.current);
      revealTimeoutRef.current = null;
    }
    const nextWedges = buildSurvivalWedges(availableTopics);
    setWedges(nextWedges);
    setSelectedTopic(null);
    setIsSpinning(false);
    setInTensionPhase(false);
    rotationRef.current = 0;
    const idx = getWedgeIndexUnderPointer(0);
    setPointerTopic(nextWedges[idx] ?? availableTopics[0] ?? null);
  }, [roundNumber, availableTopics]);

  // Draw wheel when idle (and redraw once web fonts finish loading)
  useEffect(() => {
    const drawIdle = () => {
      const canvas = canvasRef.current;
      if (!canvas || isSpinning || wedges.length === 0) return;
      const activeIdx = getWedgeIndexUnderPointer(rotationRef.current);
      drawSurvivalWheel(
        canvas,
        wedges,
        rotationRef.current,
        activeIdx,
        roundNumber,
        false
      );
    };
    drawIdle();
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(drawIdle).catch(() => {});
    }
  }, [wedges, isSpinning, roundNumber]);

  // Cleanup RAF & timeouts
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
    if (isSpinning || availableTopics.length === 0 || selectedTopic) return;

    if (revealTimeoutRef.current !== null) {
      window.clearTimeout(revealTimeoutRef.current);
      revealTimeoutRef.current = null;
    }

    // Uniform pick strictly from remaining unplayed topics
    const winner =
      availableTopics[Math.floor(Math.random() * availableTopics.length)];
    const winSlot = Math.floor(Math.random() * WEDGE_COUNT);
    const spinWedges = buildSurvivalWedges(availableTopics, {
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
    // 50% halts inches before crossing out of winSlot (0.06..0.12).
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
        drawSurvivalWheel(
          canvas,
          spinWedges,
          finalRot,
          winSlot,
          roundNumber,
          false
        );
      }
      setPointerTopic(winner);
      setInTensionPhase(false);
      setSelectedTopic(winner);
      setIsSpinning(false);
      soundEngine.play('rouletteWin');
      return;
    }

    // Exact 4.0-second visible spin with 5+ rotations and 2.15-power deceleration
    // so the wheel visibly glides through ~4-5 wedges during the final 1.2s tension zone.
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
        drawSurvivalWheel(
          canvas,
          spinWedges,
          currentRot,
          currentIdx,
          roundNumber,
          isNowTension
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
  }, [availableTopics, isSpinning, roundNumber, selectedTopic, triggerPointerKick]);

  return (
    <div
      data-testid="survival-roulette-stage"
      className="flex flex-col gap-5"
    >
      <p role="status" aria-live="polite" className="sr-only">
        {selectedTopic && !isSpinning
          ? `Torre sorteada para la ronda ${roundNumber}: ${selectedTopic.name}.`
          : ''}
      </p>

      {/* Post-Life-Loss Casualty & Escape Reveal Banner */}
      {casualtyNotice && fallenSeat && (
        <section
          data-testid="survival-casualty-banner"
          className={`${
            casualtyNotice.wasEliminated ? 'rpg-panel-coral' : 'rpg-panel-gold'
          } p-4 sm:p-5`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5">
              <p
                className={`inline-flex items-center gap-2 font-pixel-title text-xs sm:text-sm px-text-shadow ${
                  casualtyNotice.wasEliminated
                    ? 'text-[#F2ACA6]'
                    : 'text-[#F0C66A]'
                }`}
              >
                <PixelIcon
                  name={casualtyNotice.wasEliminated ? 'skull' : 'heartEmpty'}
                  size={18}
                />
                {casualtyNotice.wasEliminated
                  ? `¡${casualtyNotice.fallenPlayer.name.toUpperCase()} (${fallenSeat.code}) HA SIDO ELIMINADO!`
                  : `${casualtyNotice.fallenPlayer.name.toUpperCase()} (${fallenSeat.code}) PERDIÓ 1 VIDA`}
              </p>

              <p className="font-pixel-body text-sm text-[#F2E8D5]">
                {casualtyNotice.wasEliminated ? (
                  <>
                    Se quedó sin vidas en el piso {casualtyNotice.decisiveFloor}{' '}
                    de <strong>{casualtyNotice.previousTopicName}</strong>.
                  </>
                ) : (
                  <>
                    Le{' '}
                    {casualtyNotice.fallenPlayer.lives === 1
                      ? 'queda 1 vida'
                      : `quedan ${casualtyNotice.fallenPlayer.lives} vidas`}{' '}
                    tras caer en el piso {casualtyNotice.decisiveFloor} de{' '}
                    <strong>{casualtyNotice.previousTopicName}</strong>.
                  </>
                )}{' '}
                Esa torre queda bloqueada y la nueva comenzará en{' '}
                <strong className="text-[#7FB5A4]">Piso 1 (Fácil)</strong>.
              </p>
            </div>

            <div className="rpg-inset shrink-0 px-3 py-2 text-left sm:text-right">
              <p className="font-pixel-hud text-base leading-none text-[#AEBAD0] uppercase">
                CONTINÚA EL TURNO
              </p>
              <p
                className={`mt-1 inline-flex items-center gap-1.5 font-pixel-body text-sm font-bold ${nextSeat.textAccentClass}`}
              >
                <PixelIcon name={nextSeat.iconName} size={14} />
                {nextSeat.code} · {nextPlayer.name}
              </p>
            </div>
          </div>

          {casualtyNotice.decisivePrompt && (
            <div className="rpg-inset mt-3 px-3.5 py-2.5 text-xs sm:text-sm">
              <p className="font-pixel-body text-[#D8CCB6]">
                <strong className="text-[#F0C66A]">
                  Piso {casualtyNotice.decisiveFloor}:
                </strong>{' '}
                {casualtyNotice.decisivePrompt}
              </p>
              {casualtyNotice.decisiveValidAnswers.length > 0 && (
                <p className="mt-1 font-pixel-body text-[#77D8D5]">
                  <strong>Salidas válidas:</strong>{' '}
                  {casualtyNotice.decisiveValidAnswers.join(' · ')}
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Wheel + Verdict Split */}
      <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(300px,390px)_1fr]">
        {/* Pixelated Wheel Panel */}
        <section
          aria-label="Ruleta de Supervivencia"
          className="rpg-panel-emerald flex flex-col items-center justify-center p-5"
        >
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
            className="h-[272px] w-[272px] sm:h-[328px] sm:w-[328px]"
          />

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
                    ? 'SORTEADA'
                    : 'PUNTERO'}
            </span>
            <span
              data-testid="survival-roulette-pointer"
              className={`truncate font-pixel-body text-base font-bold ${
                inTensionPhase ? 'text-[#FCE6A6]' : 'text-[#F0C66A]'
              }`}
            >
              {pointerTopic?.name ?? '—'}
            </span>
          </div>
        </section>

        {/* Right Controls / Result Card */}
        <section className="flex flex-col gap-4">
          {selectedTopic && !isSpinning ? (
            <div
              data-testid="survival-roulette-result"
              className="rpg-panel-gold p-6 sm:p-7"
            >
              <p className="inline-flex items-center gap-2 font-pixel-hud text-xl tracking-[0.14em] text-[#F0C66A] uppercase">
                <PixelIcon name="spark" size={18} />
                TORRE DE LA RONDA {roundNumber} DEFINIDA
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
                  <h1
                    data-testid="survival-selected-topic-name"
                    className="mt-1 font-pixel-title text-lg sm:text-xl leading-snug text-[#FFFDF7] px-text-shadow"
                  >
                    {selectedTopic.name.toUpperCase()}
                  </h1>
                  <p className="mt-1 font-pixel-body text-sm sm:text-base text-[#D8CCB6]">
                    {selectedTopic.subtitle}
                  </p>
                </div>
              </div>

              <div className="rpg-inset mt-5 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <span className="font-pixel-body text-[#D8CCB6]">
                  Arranca en <strong className="text-[#7FB5A4]">Piso 1 (Fácil)</strong>
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 font-pixel-body font-bold ${nextSeat.textAccentClass}`}
                >
                  <PixelIcon name={nextSeat.iconName} size={15} />
                  Inicia: {nextSeat.code} · {nextPlayer.name}
                </span>
              </div>

              <div className="mt-6">
                <button
                  type="button"
                  data-testid="survival-enter-tower-btn"
                  onClick={() => onTopicConfirmed(selectedTopic)}
                  className="rpg-btn rpg-btn-gold min-h-[56px] w-full sm:w-auto px-6 py-2 font-pixel-title text-xs sm:text-sm tracking-wider"
                >
                  <PixelIcon name="play" size={18} tone="dark" />
                  ENTRAR A LA TORRE (PISO 1)
                </button>
              </div>
            </div>
          ) : (
            <div className="rpg-panel-dark p-6 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-pixel-hud text-xl tracking-[0.14em] text-[#7FB5A4] uppercase">
                  RONDA {roundNumber} · RULETA DE SUPERVIVENCIA
                </p>
                <span className="rpg-inset px-3 py-1 font-pixel-hud text-lg leading-none text-[#F0C66A]">
                  {availableTopics.length}/{totalPoolSize} DISPONIBLES
                </span>
              </div>

              <h1 className="mt-2.5 font-pixel-title text-base sm:text-lg leading-relaxed text-[#F2E8D5] px-text-shadow">
                {inTensionPhase
                  ? '¡MOMENTO DECISIVO... CASI SE DETIENE!'
                  : isSpinning
                    ? 'SORTEANDO LA PRÓXIMA TORRE...'
                    : roundNumber === 1
                      ? 'GIRA LA RULETA PARA COMENZAR LA SUPERVIVENCIA'
                      : 'GIRA LA RULETA PARA LA NUEVA TORRE'}
              </h1>

              <p className="mt-3 font-pixel-body text-sm sm:text-base leading-relaxed text-[#D8CCB6]">
                {roundNumber === 1
                  ? 'La temática elegida abrirá la primera torre en dificultad Fácil. Las torres jugadas quedan descartadas para el resto de la partida.'
                  : `La torre anterior quedó bloqueada. La nueva temática empezará desde el Piso 1 (Fácil) con respuestas selladas en cero y el turno será de ${nextPlayer.name} (${nextSeat.code}).`}
              </p>

              {poolRecycled && (
                <p className="mt-2 font-pixel-body text-xs text-[#F0C66A]">
                  ¡Maratón histórico! Ya jugaron todas las torres del filtro; se reactivó la bolsa excluyendo la última torre jugada.
                </p>
              )}

              <div className="mt-6 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  data-testid="survival-spin-btn"
                  disabled={isSpinning}
                  onClick={handleSpin}
                  className="rpg-btn rpg-btn-gold min-h-[56px] px-6 py-2 font-pixel-title text-xs sm:text-sm tracking-wider disabled:opacity-60"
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

                <span
                  className={`inline-flex items-center gap-2 font-pixel-body text-sm font-bold ${nextSeat.textAccentClass}`}
                >
                  <PixelIcon name={nextSeat.iconName} size={16} />
                  Empieza {nextSeat.code}: {nextPlayer.name}
                </span>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
