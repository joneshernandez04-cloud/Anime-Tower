import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  getAvatarById,
  getAvatarDisplayMetrics,
  isChibiSpritesheetAvatar,
  type AvatarAnimationName,
} from '../../game/avatarCatalog';
import {
  CLASSIC_TOWER_FLOOR_COUNT,
  CLASSIC_TOWER_HEIGHT,
  FLOOR_STEP,
  getClassicFloorFeetY,
  getInfiniteFloorFeetY,
  getInfiniteModuleIndexForFloor,
  getMultiLaneOffsetsPx,
  getTowerSceneConfig,
  INFINITE_BASE_HEIGHT,
  INFINITE_MODULE_HEIGHT,
  LUFFY_CLIMB_40F_META,
  LUFFY_CLIMB_40F_URL,
  TOWER_STAGE_AXIS_X,
  TOWER_STAGE_WIDTH,
  type TowerAmbientIntegration,
  type TowerId,
  type TowerSceneConfig,
} from '../../game/towerSceneRegistry';
import { PixelSceneBackdrop } from '../../pixel/PixelSceneBackdrop';
import { PixelSprite } from '../../pixel/PixelSprite';
import { getFinialFrames } from '../../pixel/towerThemes';
import { AvatarAscentVfx } from '../AvatarAscentVfx';
import { AvatarSprite } from '../AvatarSprite';
import {
  advanceAscentElapsedMs,
  sampleAscentFrame,
  type AscentTrajectorySample,
} from '../TowerVisual';

export interface TowerSceneParticipant {
  id: string;
  name: string;
  avatarId?: string | null;
  /** Current grounded/target floor (1-based) */
  floor: number;
  /** Optional origin floor when this participant is actively ascending to `floor` */
  ascendingFromFloor?: number | null;
  /** Incrementing key or roundId to trigger an authentic ascent session for this playerId */
  ascentTriggerKey?: number | string;
  /** True when eliminated or spectator (renders grounded `defeat` on the floor where they fell) */
  eliminated?: boolean;
  /** Optional explicit animation override for results/podium stages ('victory' | 'defeat' | 'idle') */
  animationOverride?: AvatarAnimationName;
  /** Highlights local player lane layering */
  isLocal?: boolean;
  /** Optional accent color for player indicator dot */
  accentHex?: string;
}

export interface TowerSceneProps {
  topicId: string;
  /** Optional explicit complete tower override (e.g. 'anime-tower' in menu/store or host-selected tower in Versus Online) */
  towerId?: TowerId | null;
  mode: 'classic' | 'infinite';
  participants: readonly TowerSceneParticipant[];
  /** Focal floor used for sliding infinite window and camera tracking */
  focusFloor: number;
  /** Camera framing: 'full' (complete centered tower) or 'zoom' (gameplay focus) */
  cameraMode?: 'full' | 'zoom';
  /** 'stage' = full-bleed viewport scene; 'embedded' = self-contained panel stage */
  layout?: 'stage' | 'embedded';
  /** Shows backdrop layer behind the tower (set false when parent already paints backdrop) */
  showBackdrop?: boolean;
  /** Shows floor marker badges (P1..Pn) in zoom mode (default true) */
  showFloorBadges?: boolean;
  /** Shows lighting scrim when question / start banner overlay is active */
  dimmed?: boolean;
  /** Sudden death visual accent for Versus Online */
  isSuddenDeath?: boolean;
  /** Urgent timer highlight */
  isUrgent?: boolean;
  /** Optional reduced-motion override */
  reducedMotion?: boolean;
  /** Optional bottom safe inset (px) in stage mode so tower base rests cleanly above controls */
  bottomInsetPx?: number;
  /** Optional override for nocturnal/grounding integration (used by Dev Stage Lab) */
  ambientIntegrationOverride?: TowerAmbientIntegration;
  /** Optional override for classic tower PNG URL (used by Dev Stage Lab warehouse) */
  classicTowerUrlOverride?: string | null;
  /** When true, locks backdrop + tower + platforms + characters into a single shared 2D world camera rig */
  unifiedWorldCamera?: boolean;
  /** Optional maximum floor cap when using modular infinite tower for fixed-length races (e.g. Tower Rush 7/10) */
  maxFloors?: number | null;
  /** Optional data-testid for automated verification */
  testId?: string;
  className?: string;
}

const KONOHA_FG_PARTICLES = [
  { id: 0, left: '16%', top: '76%', size: 3, color: '#F6B96D', delay: '0ms' },
  { id: 1, left: '84%', top: '68%', size: 4, color: '#F6B96D', delay: '400ms' },
  { id: 2, left: '24%', top: '52%', size: 3, color: '#8AD8FF', delay: '850ms' },
  { id: 3, left: '78%', top: '42%', size: 3, color: '#F6B96D', delay: '1200ms' },
  { id: 4, left: '34%', top: '86%', size: 4, color: '#F6B96D', delay: '1600ms' },
  { id: 5, left: '69%', top: '83%', size: 3, color: '#8AD8FF', delay: '1950ms' },
  { id: 6, left: '12%', top: '34%', size: 3, color: '#8AD8FF', delay: '600ms' },
  { id: 7, left: '89%', top: '28%', size: 3, color: '#F6B96D', delay: '1400ms' },
] as const;

interface AnchoredShadowState {
  originOpacity: number;
  originWidth: number;
  destOpacity: number;
  destWidth: number;
}

/**
 * Approved T1.3 architecturally anchored dual-shadow lifecycle:
 * - Origin shadow stays anchored on origin deck, shrinks & fades out during liftoff (0..0.38).
 * - Completely invisible mid-air (0.38..0.62) — NEVER floats with the character.
 * - Destination shadow fades in & grows on destination deck BEFORE `land` begins (0.62..1.00).
 */
export function computeAnchoredShadows(
  isClimbing: boolean,
  phase: 'idle' | 'anticipation' | 'travel' | 'land',
  uTravel: number
): AnchoredShadowState {
  if (!isClimbing || phase === 'idle' || phase === 'anticipation') {
    return { originOpacity: 0.74, originWidth: 22, destOpacity: 0, destWidth: 8 };
  }
  if (phase === 'land') {
    return { originOpacity: 0, originWidth: 8, destOpacity: 0.74, destWidth: 22 };
  }
  let originOpacity = 0;
  let originWidth = 8;
  if (uTravel < 0.38) {
    const k = 1 - uTravel / 0.38;
    originOpacity = Number((0.74 * k).toFixed(2));
    originWidth = Math.round(8 + 14 * k);
  }
  let destOpacity = 0;
  let destWidth = 8;
  if (uTravel > 0.62) {
    const k = Math.min(1, (uTravel - 0.62) / 0.38);
    destOpacity = Number((0.68 * k).toFixed(2));
    destWidth = Math.round(8 + 13 * k);
  }
  return { originOpacity, originWidth, destOpacity, destWidth };
}

interface ActiveClimbSession {
  playerId: string;
  triggerKey: string;
  fromFloor: number;
  toFloor: number;
  elapsedMs: number;
  lastTimestamp: number | null;
  totalMs: number;
  sample: AscentTrajectorySample;
  uTravel: number;
  vfxBurstKey: number;
}

function getAvatarWidthForCount(count: number): number {
  if (count <= 1) return 44;
  if (count === 2) return 40;
  if (count === 3) return 36;
  return 32;
}

/**
 * Computes one frame of a participant's climb trajectory (strictly vertical on their lane).
 * Luffy uses his approved 40-frame unclipped-hat continuous-grip 2-arm sheet;
 * all other characters preserve their individual V3.1 ascent profiles.
 */
function sampleParticipantAscent(params: {
  avatarId: string;
  elapsedMs: number;
  laneX: number;
  originY: number;
  destY: number;
  displayWidth: number;
}): { sample: AscentTrajectorySample; uTravel: number; totalMs: number } {
  const { avatarId, elapsedMs, laneX, originY, destY, displayWidth } = params;
  const avatarInfo = getAvatarById(avatarId);
  const isChibi = isChibiSpritesheetAvatar(avatarId);
  const isLuffy = avatarId === 'luffy_strawhat';
  const prof = avatarInfo.ascentProfile;
  const antiMs = Math.max(120, isLuffy ? 340 : prof.anticipationMs);
  const travelMs = Math.max(240, isLuffy ? 820 : prof.travelMs);
  const landingMs = Math.max(160, prof.landingMs);
  const totalMs = antiMs + travelMs + landingMs;
  const scale = displayWidth / 64;

  const sample = sampleAscentFrame({
    elapsedMs,
    originX: laneX,
    originY,
    destX: laneX,
    destY,
    anticipationMs: antiMs,
    travelMs,
    landingMs,
    orientation: 'vertical',
    isChibi,
    reducedMotion: true, // Strictly vertical on player lane (zero unwanted lateral drift)
    hasElasticTether: false, // Zero 3rd arm SVG
    climbFootLiftNativePx: isLuffy
      ? undefined
      : avatarInfo.spritesheet?.animations.climb.footLiftNativePx,
    climbFrameCount: isLuffy
      ? LUFFY_CLIMB_40F_META.frameCount
      : avatarInfo.spritesheet?.animations.climb.frameCount,
    landFrameCount: avatarInfo.spritesheet?.animations.land.frameCount,
    spriteScale: scale,
  });

  const uTravel =
    elapsedMs < antiMs
      ? 0
      : elapsedMs >= antiMs + travelMs
        ? 1
        : (elapsedMs - antiMs) / travelMs;

  if (isLuffy && sample.animation === 'climb') {
    if (elapsedMs < antiMs * 0.28) {
      sample.frameIndex = 0;
    } else if (elapsedMs < antiMs * 0.50) {
      sample.frameIndex = 1;
    } else if (elapsedMs < antiMs * 0.72) {
      sample.frameIndex = 2;
    } else if (elapsedMs < antiMs) {
      sample.frameIndex = 3;
    } else {
      const idealGripNativeY =
        LUFFY_CLIMB_40F_META.anchorY - (sample.y - destY) / scale;
      if (idealGripNativeY <= LUFFY_CLIMB_40F_META.maxGripNativeY) {
        sample.frameIndex = Math.max(
          3,
          Math.min(
            36,
            Math.round(
              (idealGripNativeY - LUFFY_CLIMB_40F_META.minGripNativeY) /
                LUFFY_CLIMB_40F_META.gripStepNativeY
            ) + 3
          )
        );
      } else if (uTravel < 0.90) {
        sample.frameIndex = 37;
      } else if (uTravel < 0.95) {
        sample.frameIndex = 38;
      } else {
        sample.frameIndex = 39;
      }
    }
  }

  return { sample, uTravel, totalMs };
}

/**
 * Compatibility architectural facade for the 34 themes not yet illustrated as Diorama V2.
 * Uses the exact same `FLOOR_STEP = 76` metric and `TOWER_STAGE_WIDTH = 264` geometry
 * while preserving each theme's authentic palette, finial, and silhouette identity.
 */
const CompatTowerFacade: React.FC<{
  config: TowerSceneConfig;
  mode: 'classic' | 'infinite';
  stageHeight: number;
  visibleFloors: readonly number[];
  getFloorY: (floor: number) => number;
  isSuddenDeath?: boolean;
}> = ({ config, mode, stageHeight, visibleFloors, getFloorY, isSuddenDeath }) => {
  const { palette, finial, towerTitle } = config.legacyTheme;
  const finialFrames = useMemo(() => getFinialFrames(finial), [finial]);
  const baseTopY = stageHeight - INFINITE_BASE_HEIGHT;

  return (
    <div
      data-testid="tower-compat-adapter"
      data-archetype={config.archetype}
      className="relative z-[1] h-full w-full"
    >
      {/* Classic Summit Finial / Crown (only in finite Classic mode, above P7) */}
      {mode === 'classic' && (
        <div
          className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center"
          style={{ top: `${getFloorY(CLASSIC_TOWER_FLOOR_COUNT) - 96}px`, zIndex: 4 }}
        >
          <PixelSprite frames={finialFrames} size={42} fps={2.5} title={towerTitle} />
          <div
            className="mt-1 h-4 w-[166px] border-2 border-[#080B16]"
            style={{
              background: `linear-gradient(180deg, ${palette.roofHi} 0%, ${palette.roofMain} 55%, ${palette.roofShadow} 100%)`,
            }}
          />
        </div>
      )}

      {/* Grounded Architectural Pedestal Base (below P1, does NOT count as a climb floor) */}
      <div
        className="absolute left-1/2 -translate-x-1/2 border-2 border-[#080B16]"
        style={{
          top: `${baseTopY + 8}px`,
          width: '214px',
          height: `${INFINITE_BASE_HEIGHT - 12}px`,
          background: `linear-gradient(180deg, ${palette.pedestalHi} 0%, ${palette.pedestalMain} 48%, ${palette.pedestalShadow} 100%)`,
          boxShadow: 'inset 0 3px 0 rgba(255,255,255,0.16), 0 4px 0 #080B16',
          zIndex: 2,
        }}
      >
        {/* Central monument doorway */}
        <div
          className="mx-auto mt-4 h-12 w-10 border-2 border-[#080B16]"
          style={{ backgroundColor: palette.chamberLockedBg }}
        />
      </div>

      {/* Floor Modules spaced strictly by FLOOR_STEP = 76 */}
      {visibleFloors.map((lvl) => {
        const feetY = getFloorY(lvl);
        const bodyWidth = mode === 'classic' ? 186 - (lvl - 1) * 4 : 182;
        const deckWidth = bodyWidth + 16;
        const isTopmost = mode === 'classic' && lvl === CLASSIC_TOWER_FLOOR_COUNT;

        return (
          <div
            key={lvl}
            data-floor-module={lvl}
            className="absolute left-1/2 -translate-x-1/2"
            style={{
              top: `${feetY - FLOOR_STEP}px`,
              width: `${deckWidth}px`,
              height: `${FLOOR_STEP + 6}px`,
              zIndex: 3,
            }}
          >
            {/* Upper Eave / Beam */}
            <div
              className="mx-auto h-[10px] w-full border-2 border-[#080B16]"
              style={{
                background: isSuddenDeath
                  ? 'linear-gradient(180deg, #F2ACA6 0%, #B43D45 60%, #5A1A22 100%)'
                  : `linear-gradient(180deg, ${palette.roofHi} 0%, ${palette.roofMain} 65%, ${palette.roofShadow} 100%)`,
              }}
            />
            {/* Chamber Body (exact headroom for 64x96 Chibi V3.1 sprites) */}
            <div
              className="relative mx-auto flex items-center justify-between border-x-2 border-[#080B16] px-3"
              style={{
                width: `${bodyWidth}px`,
                height: `${FLOOR_STEP - 14}px`,
                backgroundColor: isTopmost
                  ? palette.chamberActiveBg
                  : lvl % 2 === 0
                    ? palette.chamberCompletedBg
                    : palette.chamberLockedBg,
              }}
            >
              {/* Side architectural pillars */}
              <span
                className="h-full w-2 border-r border-[#080B16]"
                style={{ backgroundColor: palette.pillarCore }}
              />
              {/* Warm recessed window lanterns */}
              <div className="flex w-full items-center justify-between px-3 opacity-85">
                <span
                  className="h-6 w-5 border border-[#080B16]"
                  style={{ backgroundColor: palette.beaconColor }}
                />
                <span
                  className="h-6 w-5 border border-[#080B16]"
                  style={{ backgroundColor: palette.beaconColor }}
                />
              </div>
              <span
                className="h-full w-2 border-l border-[#080B16]"
                style={{ backgroundColor: palette.pillarCore }}
              />
            </div>
            {/* Walkable Landing Deck Platform at exact feetY */}
            <div
              className="mx-auto h-[8px] w-full border-2 border-[#080B16]"
              style={{
                backgroundColor: palette.pedestalAccent,
                boxShadow: `inset 0 2px 0 ${palette.accentHighlight}`,
              }}
            />
          </div>
        );
      })}
    </div>
  );
};

export const TowerScene: React.FC<TowerSceneProps> = ({
  topicId,
  towerId = null,
  mode,
  participants,
  focusFloor,
  cameraMode = 'zoom',
  layout = 'stage',
  showBackdrop = true,
  showFloorBadges = true,
  dimmed = false,
  isSuddenDeath = false,
  isUrgent = false,
  reducedMotion: reducedMotionProp,
  bottomInsetPx = 0,
  ambientIntegrationOverride,
  classicTowerUrlOverride = null,
  unifiedWorldCamera = false,
  maxFloors = null,
  testId = 'tower-scene',
  className = '',
}) => {
  const config = useMemo(
    () => getTowerSceneConfig(topicId, towerId),
    [topicId, towerId]
  );
  const ambient = ambientIntegrationOverride ?? config.assets?.ambientIntegration;
  const resolvedClassicTowerUrl =
    classicTowerUrlOverride || config.assets?.classicTowerUrl || '';
  const useWorldLockedBackdrop =
    unifiedWorldCamera && showBackdrop && Boolean(config.assets?.backdropUrl);
  const isInfinite = mode === 'infinite';

  const [systemReducedMotion, setSystemReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const reducedMotion = reducedMotionProp ?? systemReducedMotion;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setSystemReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  // Measure container independently of mobile virtual keyboard (uses layout box, never shrinks camera!)
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>(() => ({
    w: layout === 'embedded' ? 320 : typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: layout === 'embedded' ? 520 : typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (layout === 'stage') {
      const onResize = () => {
        // Ignore pure height shrinks caused by mobile virtual keyboard (width stays equal)
        setBoxSize((prev) => {
          const nextW = window.innerWidth;
          const nextH = window.innerHeight;
          const isMobileWidth = nextW < 1024;
          if (isMobileWidth && Math.abs(nextW - prev.w) < 40 && nextH < prev.h) {
            return prev; // Keep camera rock-solid when virtual keyboard opens!
          }
          return { w: nextW, h: nextH };
        });
      };
      onResize();
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }

    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setBoxSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [layout]);

  const highestFloor = useMemo(() => {
    let maxF = Math.max(1, Math.floor(focusFloor));
    for (const p of participants) {
      if (p.floor > maxF) maxF = Math.floor(p.floor);
      if (p.ascendingFromFloor && p.ascendingFromFloor > maxF) {
        maxF = Math.floor(p.ascendingFromFloor);
      }
    }
    return isInfinite ? maxF : Math.min(CLASSIC_TOWER_FLOOR_COUNT, maxF);
  }, [focusFloor, participants, isInfinite]);

  const normalizedMaxFloors =
    isInfinite && typeof maxFloors === 'number' && maxFloors > 0
      ? Math.floor(maxFloors)
      : null;

  // Infinite stage scales dynamically with zero upper ceiling (supports 30, 50, 100+ floors)
  const stageTotalFloors = normalizedMaxFloors
    ? Math.max(normalizedMaxFloors + 1, highestFloor + 1)
    : isInfinite
      ? Math.max(12, highestFloor + 6)
      : CLASSIC_TOWER_FLOOR_COUNT;
  const stageHeight = isInfinite
    ? INFINITE_BASE_HEIGHT + stageTotalFloors * FLOOR_STEP + 96
    : CLASSIC_TOWER_HEIGHT;

  const getFloorY = useMemo(
    () => (lvl: number) =>
      isInfinite
        ? getInfiniteFloorFeetY(lvl, stageHeight, INFINITE_BASE_HEIGHT)
        : getClassicFloorFeetY(lvl),
    [isInfinite, stageHeight]
  );

  // Sliding visible floor window for infinite modes (continuity above & below camera!)
  const visibleFloors = useMemo(() => {
    if (!isInfinite) {
      return [1, 2, 3, 4, 5, 6, 7];
    }
    if (normalizedMaxFloors) {
      const hi = Math.min(
        normalizedMaxFloors,
        Math.max(7, Math.floor(focusFloor) + 5)
      );
      const lo = Math.max(1, Math.min(Math.floor(focusFloor) - 4, hi - 6));
      const out: number[] = [];
      for (let f = lo; f <= hi; f += 1) out.push(f);
      return out;
    }
    const lo = Math.max(1, Math.floor(focusFloor) - 4);
    const hi = Math.max(lo + 8, Math.floor(focusFloor) + 6);
    const out: number[] = [];
    for (let f = lo; f <= hi; f += 1) out.push(f);
    return out;
  }, [isInfinite, focusFloor, normalizedMaxFloors]);

  // Multi-character lane assignment (1–4 concurrent players without overlap)
  const displayWidth = getAvatarWidthForCount(participants.length);
  const laneOffsets = useMemo(
    () => getMultiLaneOffsetsPx(participants.length, config.metrics.usableLaneWidth),
    [participants.length, config.metrics.usableLaneWidth]
  );

  // Concurrent per-playerId rAF climb sessions (uses refs to avoid per-frame effect teardown!)
  const [sessions, setSessions] = useState<Record<string, ActiveClimbSession>>({});
  const sessionsRef = useRef<Record<string, ActiveClimbSession>>({});
  const seenTriggersRef = useRef<Record<string, Set<string>>>({});
  const rafIdRef = useRef<number | null>(null);
  const burstCounterRef = useRef<number>(1);
  const latestParticipantsRef = useRef(participants);
  const latestLaneOffsetsRef = useRef(laneOffsets);
  const latestGetFloorYRef = useRef(getFloorY);
  const latestDisplayWidthRef = useRef(displayWidth);
  latestParticipantsRef.current = participants;
  latestLaneOffsetsRef.current = laneOffsets;
  latestGetFloorYRef.current = getFloorY;
  latestDisplayWidthRef.current = displayWidth;

  useEffect(() => {
    let changed = false;
    const nextMap = { ...sessionsRef.current };

    participants.forEach((p, idx) => {
      if (p.eliminated) {
        if (nextMap[p.id]) {
          delete nextMap[p.id];
          changed = true;
        }
        return;
      }
      const fromF = p.ascendingFromFloor;
      const toF = p.floor;
      if (fromF == null || fromF >= toF) return;

      const trigKey = `${p.ascentTriggerKey ?? ''}:${fromF}->${toF}`;
      let seenForPlayer = seenTriggersRef.current[p.id];
      if (!seenForPlayer) {
        seenForPlayer = new Set<string>();
        seenTriggersRef.current[p.id] = seenForPlayer;
      }
      if (seenForPlayer.has(trigKey)) return;
      seenForPlayer.add(trigKey);

      const laneX = TOWER_STAGE_AXIS_X + (laneOffsets[idx] ?? 0);
      const originY = getFloorY(fromF);
      const destY = getFloorY(toF);
      const { sample, uTravel, totalMs } = sampleParticipantAscent({
        avatarId: p.avatarId || 'classic_climber',
        elapsedMs: 0,
        laneX,
        originY,
        destY,
        displayWidth,
      });

      burstCounterRef.current += 1;
      nextMap[p.id] = {
        playerId: p.id,
        triggerKey: trigKey,
        fromFloor: fromF,
        toFloor: toF,
        elapsedMs: 0,
        lastTimestamp: null,
        totalMs,
        sample,
        uTravel,
        vfxBurstKey: burstCounterRef.current,
      };
      changed = true;
    });

    if (changed) {
      sessionsRef.current = nextMap;
      setSessions(nextMap);
    }
  }, [participants, laneOffsets, getFloorY, displayWidth]);

  const hasActiveClimb = Object.keys(sessions).length > 0;

  useEffect(() => {
    if (!hasActiveClimb || typeof window === 'undefined') return;
    if (rafIdRef.current !== null) return;

    const tick = (now: number) => {
      const current = sessionsRef.current;
      const ids = Object.keys(current);
      if (ids.length === 0) {
        rafIdRef.current = null;
        return;
      }

      const liveParticipants = latestParticipantsRef.current;
      const liveOffsets = latestLaneOffsetsRef.current;
      const liveGetFloorY = latestGetFloorYRef.current;
      const liveDisplayWidth = latestDisplayWidthRef.current;

      const updated: Record<string, ActiveClimbSession> = {};
      for (const pid of ids) {
        const s = current[pid];
        const pIdx = liveParticipants.findIndex((x) => x.id === pid);
        const p = pIdx >= 0 ? liveParticipants[pIdx] : null;
        if (!p || p.eliminated) continue;

        const adv = advanceAscentElapsedMs(s.elapsedMs, s.lastTimestamp, now);
        const laneX = TOWER_STAGE_AXIS_X + (liveOffsets[pIdx] ?? 0);
        const originY = liveGetFloorY(s.fromFloor);
        const destY = liveGetFloorY(s.toFloor);
        const res = sampleParticipantAscent({
          avatarId: p.avatarId || 'classic_climber',
          elapsedMs: adv.elapsedMs,
          laneX,
          originY,
          destY,
          displayWidth: liveDisplayWidth,
        });

        if (!res.sample.completed && adv.elapsedMs < res.totalMs + 16) {
          updated[pid] = {
            ...s,
            elapsedMs: adv.elapsedMs,
            lastTimestamp: adv.lastTimestamp,
            sample: res.sample,
            uTravel: res.uTravel,
          };
        }
      }

      sessionsRef.current = updated;
      setSessions(updated);

      if (Object.keys(updated).length > 0) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        rafIdRef.current = null;
      }
    };

    rafIdRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [hasActiveClimb]);

  // Camera framing (Fase 7: stable base anchor on P1..P3, smooth upward follow on P4+ / Infinite)
  const isMobile = boxSize.w < 768;
  const isZoomed = cameraMode === 'zoom';
  const fullScale = useMemo(() => {
    const chromeH = layout === 'embedded' ? 20 : isMobile ? 92 : 76;
    const usableH = Math.max(220, boxSize.h - chromeH);
    const usableW = Math.max(200, boxSize.w - 24);
    const refH = CLASSIC_TOWER_HEIGHT;
    const raw = Math.min(usableH / refH, usableW / TOWER_STAGE_WIDTH);
    return Math.max(0.65, Math.min(1.5, Number(raw.toFixed(2))));
  }, [boxSize.w, boxSize.h, isMobile, layout]);

  const zoomScale =
    layout === 'embedded'
      ? Math.max(0.85, Math.min(1.35, Number((boxSize.w / TOWER_STAGE_WIDTH).toFixed(2))))
      : isMobile
        ? 1.45
        : 1.75;
  const targetScale = isZoomed ? zoomScale : fullScale;

  const towerCenterNativeY = stageHeight / 2;
  const stageCenterY = boxSize.h / 2 - (layout === 'stage' ? (isMobile ? 16 : 12) : 0);
  const fullGroundOffsetY = layout === 'embedded' ? 8 : isMobile ? 18 : 22;

  const safeBottomPx = layout === 'embedded' ? 12 : Math.max(12, bottomInsetPx);
  const baseAnchoredTranslateY =
    boxSize.h -
    safeBottomPx -
    stageCenterY -
    (stageHeight - towerCenterNativeY) * targetScale;

  const focalFeetY = getFloorY(Math.max(1, focusFloor));
  const comfortTopScreenY =
    layout === 'embedded' ? boxSize.h * 0.42 : isMobile ? boxSize.h * 0.34 : boxSize.h * 0.36;
  const followUpTranslateY =
    comfortTopScreenY - stageCenterY - (focalFeetY - 26 - towerCenterNativeY) * targetScale;

  // Never push camera downward below baseAnchoredTranslateY (no empty ocean/plaza drop!)
  const translateY = isZoomed
    ? Math.max(baseAnchoredTranslateY, followUpTranslateY)
    : fullGroundOffsetY;

  const cameraTransition = reducedMotion
    ? { duration: 0.16 }
    : hasActiveClimb
      ? { duration: 0.08, ease: 'linear' as const }
      : { duration: 0.85, ease: [0.22, 1, 0.36, 1] as const };

  const altitudeRatio = Math.min(1, Math.max(0, (focusFloor - 1) / 16));
  const luffyScale = displayWidth / 64;
  const luffyDisplayH = Math.round(LUFFY_CLIMB_40F_META.frameHeight * luffyScale);
  const luffyAnchorX = Math.round(LUFFY_CLIMB_40F_META.anchorX * luffyScale);
  const luffyAnchorY = LUFFY_CLIMB_40F_META.anchorY * luffyScale;

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      data-topic-id={config.topicId}
      data-tower-id={config.towerId}
      data-asset-tier={config.assetTier}
      data-archetype={config.archetype}
      data-mode={mode}
      data-floor-step={FLOOR_STEP}
      data-focus-floor={focusFloor}
      data-camera-mode={cameraMode}
      data-sudden-death={isSuddenDeath ? 'true' : 'false'}
      className={`relative overflow-hidden select-none ${
        layout === 'stage'
          ? 'h-full w-full'
          : className.includes('min-h-0')
            ? 'w-full'
            : 'w-full min-h-[380px] sm:min-h-[460px]'
      } ${className}`}
    >
      {/* LAYER 0: Environmental Backdrop (strictly separated unless unifiedWorldCamera locks it to the world rig) */}
      {showBackdrop && !useWorldLockedBackdrop && (
        <motion.div
          aria-hidden="true"
          animate={{ scale: isZoomed ? (isMobile ? 1.06 : 1.1) : 1 }}
          transition={cameraTransition}
          className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center"
        >
          {config.assets?.backdropUrl ? (
            <img
              src={config.assets.backdropUrl}
              alt=""
              className="pixel-art h-full w-full object-cover object-bottom"
            />
          ) : (
            <PixelSceneBackdrop
              variant={config.assets?.backdropComponentVariant ?? 'arena'}
              positioning="absolute"
              dimLevel={
                dimmed
                  ? 'deep'
                  : config.assets?.backdropComponentVariant === 'title'
                    ? 'light'
                    : 'medium'
              }
            />
          )}
          {isInfinite && altitudeRatio > 0.1 && (
            <div
              className="absolute inset-0 bg-[#0B1024] transition-opacity duration-500"
              style={{ opacity: altitudeRatio * 0.38 }}
            />
          )}
          {ambient?.bottomMist && (
            <div
              aria-hidden="true"
              data-testid="tower-bottom-mist"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[18%]"
              style={{
                background: `linear-gradient(to top, rgba(11, 15, 30, ${ambient.bottomMistOpacity ?? 0.28}) 0%, rgba(11, 15, 30, 0) 100%)`,
              }}
            />
          )}
        </motion.div>
      )}

      {/* LAYER 1–4: Stable 2D Camera Rig (Ground Apron + Architecture + Anchored Shadows + Characters) */}
      <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
        <motion.div
          animate={{ scale: targetScale, y: translateY }}
          transition={cameraTransition}
          className="relative"
          style={{
            width: `${TOWER_STAGE_WIDTH}px`,
            height: `${stageHeight}px`,
            transformOrigin: '50% 50%',
          }}
        >
          {/* LAYER 0 (Unified World Camera): Backdrop locked to exact world coordinates with the tower */}
          {useWorldLockedBackdrop && config.assets?.backdropUrl && (
            <div
              aria-hidden="true"
              data-testid="tower-world-locked-backdrop"
              className="pointer-events-none absolute left-1/2 -translate-x-1/2"
              style={{
                bottom: '-62px',
                width: '1440px',
                height: '810px',
                zIndex: -1,
              }}
            >
              <img
                src={config.assets.backdropUrl}
                alt=""
                className="pixel-art h-full w-full object-cover object-bottom"
              />
              {ambient?.bottomMist && (
                <div
                  aria-hidden="true"
                  data-testid="tower-bottom-mist"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[18%]"
                  style={{
                    background: `linear-gradient(to top, rgba(11, 15, 30, ${ambient.bottomMistOpacity ?? 0.28}) 0%, rgba(11, 15, 30, 0) 100%)`,
                  }}
                />
              )}
            </div>
          )}

          {/* LAYER 1: Ground Apron (for stages that use a solid apron) OR Pixel-Art Stepped Contact Shadow */}
          {showBackdrop && !useWorldLockedBackdrop && config.assets?.groundApron && (
            <div
              aria-hidden="true"
              data-testid="tower-ground-apron"
              className="pointer-events-none absolute left-1/2 -translate-x-1/2"
              style={{
                top: `${stageHeight - 16}px`,
                width: '1400px',
                height: '128px',
                backgroundColor: config.assets.groundApron.backgroundColor,
                borderTop: `2px solid ${config.assets.groundApron.borderTopColor}`,
                boxShadow: `inset 0 2px 0 ${config.assets.groundApron.highlightColor}`,
                backgroundImage: `repeating-linear-gradient(to bottom, transparent 0px, transparent 6px, ${config.assets.groundApron.stripeColor} 6px, ${config.assets.groundApron.stripeColor} 7px)`,
                zIndex: 0,
              }}
            />
          )}

          {ambient?.contactShadow && (
            <div
              aria-hidden="true"
              data-testid="tower-contact-shadow"
              className="pointer-events-none absolute left-1/2 -translate-x-1/2"
              style={{
                top: `${stageHeight - 14}px`,
                width: '308px',
                height: '28px',
                zIndex: 0,
              }}
            >
              {/* Crisp 16-bit stepped pixel contact shadow (no blurry ovals) */}
              <div
                className="mx-auto h-[8px] w-[308px]"
                style={{
                  backgroundColor: `rgba(7, 10, 22, ${(ambient.contactShadowOpacity ?? 0.62) * 0.42})`,
                }}
              />
              <div
                className="mx-auto -mt-[4px] h-[12px] w-[288px]"
                style={{
                  backgroundColor: `rgba(7, 10, 22, ${(ambient.contactShadowOpacity ?? 0.62) * 0.72})`,
                }}
              />
              <div
                className="mx-auto -mt-[4px] h-[8px] w-[272px]"
                style={{
                  backgroundColor: `rgba(6, 9, 20, ${ambient.contactShadowOpacity ?? 0.62})`,
                }}
              />
            </div>
          )}

          {/* LAYER 2: Tower Architecture (Diorama V2 for Konoha & Sunny, Compat Adapter for other 34) */}
          {config.assets ? (
            !isInfinite ? (
              <div className="relative z-[1] h-full w-full">
                <img
                  src={resolvedClassicTowerUrl}
                  alt={config.presentation.locationTitle}
                  width={TOWER_STAGE_WIDTH}
                  height={CLASSIC_TOWER_HEIGHT}
                  className="pixel-art block h-full w-full"
                  style={
                    ambient?.nightTone
                      ? { filter: 'brightness(0.94) contrast(0.98) saturate(0.95)' }
                      : undefined
                  }
                />
                {ambient?.nightTone && (
                  <div
                    aria-hidden="true"
                    data-testid="tower-night-tone"
                    className="pointer-events-none absolute inset-0 mix-blend-multiply"
                    style={{
                      backgroundColor: `rgba(28, 42, 88, ${ambient.nightTintOpacity ?? 0.2})`,
                      WebkitMaskImage: `url(${resolvedClassicTowerUrl})`,
                      maskImage: `url(${resolvedClassicTowerUrl})`,
                      WebkitMaskSize: '100% 100%',
                      maskSize: '100% 100%',
                      WebkitMaskRepeat: 'no-repeat',
                      maskRepeat: 'no-repeat',
                    }}
                  />
                )}
                {ambient?.baseTransition && (
                  <div
                    aria-hidden="true"
                    data-testid="tower-base-transition"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[28px]"
                    style={{
                      WebkitMaskImage: `url(${resolvedClassicTowerUrl})`,
                      maskImage: `url(${resolvedClassicTowerUrl})`,
                      WebkitMaskSize: `${TOWER_STAGE_WIDTH}px ${CLASSIC_TOWER_HEIGHT}px`,
                      maskSize: `${TOWER_STAGE_WIDTH}px ${CLASSIC_TOWER_HEIGHT}px`,
                      WebkitMaskPosition: 'bottom',
                      maskPosition: 'bottom',
                      WebkitMaskRepeat: 'no-repeat',
                      maskRepeat: 'no-repeat',
                      backgroundImage: `linear-gradient(to top, rgba(8, 12, 26, ${ambient.baseOcclusionOpacity ?? 0.45}) 0px, rgba(8, 12, 26, ${ambient.baseOcclusionOpacity ?? 0.45}) 6px, rgba(10, 15, 32, ${(ambient.baseOcclusionOpacity ?? 0.45) * 0.65}) 6px, rgba(10, 15, 32, ${(ambient.baseOcclusionOpacity ?? 0.45) * 0.65}) 14px, rgba(12, 18, 36, ${(ambient.baseOcclusionOpacity ?? 0.45) * 0.3}) 14px, rgba(12, 18, 36, ${(ambient.baseOcclusionOpacity ?? 0.45) * 0.3}) 22px, transparent 22px)`,
                    }}
                  />
                )}
              </div>
            ) : config.towerId === 'konoha' ? (
              <div
                data-testid="konoha-v6-infinite-tower"
                data-tower-asset="konoha_tower_v6.png"
                className="relative z-[1] h-full w-full"
              >
                {/* Konoha V6 Stone Foundation (PNG y=576..668 = 92px) aligned so P1 feet sit at stageHeight - 100 */}
                <div
                  aria-hidden="true"
                  className="pixel-art absolute left-0"
                  style={{
                    top: `${stageHeight - INFINITE_BASE_HEIGHT}px`,
                    width: `${TOWER_STAGE_WIDTH}px`,
                    height: '92px',
                    backgroundImage: `url(${resolvedClassicTowerUrl})`,
                    backgroundSize: `${TOWER_STAGE_WIDTH}px ${CLASSIC_TOWER_HEIGHT}px`,
                    backgroundPosition: '0px -576px',
                    backgroundRepeat: 'no-repeat',
                  }}
                />
                {/* 8px stone plinth bridging 92px V6 base to stageHeight */}
                <div
                  aria-hidden="true"
                  className="absolute left-0 border-b-2 border-[#080B16]"
                  style={{
                    top: `${stageHeight - 8}px`,
                    width: `${TOWER_STAGE_WIDTH}px`,
                    height: '8px',
                    backgroundColor: '#2A3147',
                  }}
                />
                {visibleFloors.map((lvl) => {
                  const feetY = getFloorY(lvl);
                  const isSummit =
                    normalizedMaxFloors !== null && lvl === normalizedMaxFloors;
                  if (isSummit) {
                    // V6 Summit wall + pagoda roof (PNG y=0..120) directly above P(N) feet
                    return (
                      <div
                        key={lvl}
                        data-floor-module={lvl}
                        aria-hidden="true"
                        className="pixel-art absolute left-0"
                        style={{
                          top: `${feetY - 120}px`,
                          width: `${TOWER_STAGE_WIDTH}px`,
                          height: '120px',
                          zIndex: 2,
                          backgroundImage: `url(${resolvedClassicTowerUrl})`,
                          backgroundSize: `${TOWER_STAGE_WIDTH}px ${CLASSIC_TOWER_HEIGHT}px`,
                          backgroundPosition: '0px 0px',
                          backgroundRepeat: 'no-repeat',
                        }}
                      />
                    );
                  }
                  const v6SliceYOffsets = [500, 424, 348, 272, 196] as const;
                  const sliceY =
                    lvl === 1
                      ? 500
                      : v6SliceYOffsets[1 + ((lvl - 2) % (v6SliceYOffsets.length - 1))];
                  return (
                    <div
                      key={lvl}
                      data-floor-module={lvl}
                      aria-hidden="true"
                      className="pixel-art absolute left-0"
                      style={{
                        top: `${feetY - FLOOR_STEP}px`,
                        width: `${TOWER_STAGE_WIDTH}px`,
                        height: `${FLOOR_STEP}px`,
                        zIndex: 2,
                        backgroundImage: `url(${resolvedClassicTowerUrl})`,
                        backgroundSize: `${TOWER_STAGE_WIDTH}px ${CLASSIC_TOWER_HEIGHT}px`,
                        backgroundPosition: `0px -${sliceY}px`,
                        backgroundRepeat: 'no-repeat',
                      }}
                    />
                  );
                })}
              </div>
            ) : (
              <div className="relative z-[1] h-full w-full">
                <img
                  src={config.assets.infiniteBaseUrl}
                  alt=""
                  width={TOWER_STAGE_WIDTH}
                  height={INFINITE_BASE_HEIGHT}
                  className="pixel-art absolute left-0"
                  style={{
                    top: `${stageHeight - INFINITE_BASE_HEIGHT}px`,
                    ...(ambient?.nightTone
                      ? { filter: 'brightness(0.94) contrast(0.98) saturate(0.95)' }
                      : {}),
                  }}
                />
                {visibleFloors.map((lvl) => {
                  const modIdx = getInfiniteModuleIndexForFloor(lvl);
                  const feetY = getFloorY(lvl);
                  return (
                    <img
                      key={lvl}
                      data-floor-module={lvl}
                      src={config.assets!.infiniteModuleUrls[modIdx]}
                      alt=""
                      width={TOWER_STAGE_WIDTH}
                      height={INFINITE_MODULE_HEIGHT}
                      className="pixel-art absolute left-0"
                      style={{
                        top: `${feetY - FLOOR_STEP}px`,
                        zIndex: 2,
                        ...(ambient?.nightTone
                          ? { filter: 'brightness(0.94) contrast(0.98) saturate(0.95)' }
                          : {}),
                      }}
                    />
                  );
                })}
                {ambient?.baseTransition && (
                  <div
                    aria-hidden="true"
                    data-testid="tower-base-transition"
                    className="pointer-events-none absolute inset-x-0 bottom-0 z-[3] h-[24px]"
                    style={{
                      backgroundImage: `linear-gradient(to top, rgba(8, 12, 26, ${ambient.baseOcclusionOpacity ?? 0.45}) 0px, rgba(8, 12, 26, ${ambient.baseOcclusionOpacity ?? 0.45}) 6px, rgba(10, 15, 32, ${(ambient.baseOcclusionOpacity ?? 0.45) * 0.6}) 6px, rgba(10, 15, 32, ${(ambient.baseOcclusionOpacity ?? 0.45) * 0.6}) 14px, transparent 14px)`,
                    }}
                  />
                )}
              </div>
            )
          ) : (
            <CompatTowerFacade
              config={config}
              mode={mode}
              stageHeight={stageHeight}
              visibleFloors={visibleFloors}
              getFloorY={getFloorY}
              isSuddenDeath={isSuddenDeath}
            />
          )}

          {/* Floor Marker Badges for visible floors (accessible inspection & Versus floor tracking) */}
          {showFloorBadges &&
            isZoomed &&
            visibleFloors
              .filter(
                (lvl) =>
                  Math.abs(lvl - focusFloor) <= 3 ||
                  (normalizedMaxFloors !== null && lvl === normalizedMaxFloors)
              )
              .map((lvl) => {
                const isActive = lvl === focusFloor;
                const isGoal = normalizedMaxFloors !== null && lvl === normalizedMaxFloors;
                return (
                  <div
                    key={`marker-${lvl}`}
                    data-testid={`versus-tower-floor-${lvl}`}
                    data-floor-active={isActive ? 'true' : 'false'}
                    aria-hidden="true"
                    className={`absolute border border-[#080B16] px-1.5 py-0.5 font-pixel-hud text-[9px] leading-none ${
                      isGoal
                        ? 'bg-[#F0C66A] text-[#101426]'
                        : isActive
                          ? isSuddenDeath
                            ? 'bg-[#B43D45] text-[#FFFDF7]'
                            : isUrgent
                              ? 'bg-[#D99B26] text-[#101426]'
                              : 'bg-[#151B32]/92 text-[#FCE6A6]'
                          : 'bg-[#101426]/75 text-[#8993A8]'
                    }`}
                    style={{
                      left: `${TOWER_STAGE_AXIS_X - 82}px`,
                      top: `${getFloorY(lvl) - 18}px`,
                      zIndex: 15,
                    }}
                  >
                    {isGoal ? `META P${lvl}` : `P${lvl}`}
                  </div>
                );
              })}

          {/* LAYER 3 & 4: Anchored Shadows, Ascent VFX, and Characters (1–4 concurrent lanes) */}
          {participants.map((player, idx) => {
            const laneOffsetPx = laneOffsets[idx] ?? 0;
            const laneX = TOWER_STAGE_AXIS_X + laneOffsetPx;
            const lanePct = Math.round(((laneX - 42) / 180) * 100);
            const session = sessions[player.id] ?? null;
            const avatarId = player.avatarId || 'classic_climber';
            const avatarInfo = getAvatarById(avatarId);
            const isLuffy = avatarId === 'luffy_strawhat';

            const groundedFloor = Math.max(1, Math.floor(player.floor));
            const charY = session ? session.sample.y : getFloorY(groundedFloor);
            const charAnim: AvatarAnimationName = player.animationOverride
              ? player.animationOverride
              : player.eliminated
                ? 'defeat'
                : session
                  ? session.sample.animation
                  : 'idle';
            const spriteOffsetY = session ? session.sample.spriteOffsetY : 0;

            const shadow = computeAnchoredShadows(
              Boolean(session),
              session ? session.sample.phase : 'idle',
              session ? session.uTravel : 0
            );
            const originShadowFloor = session ? session.fromFloor : groundedFloor;
            const destShadowFloor = session ? session.toFloor : groundedFloor;

            const metrics = getAvatarDisplayMetrics(avatarInfo, displayWidth, charAnim);
            const useLuffy40f =
              isLuffy && session !== null && charAnim === 'climb';
            const luffyFrameIdx = Math.max(
              0,
              Math.min(LUFFY_CLIMB_40F_META.frameCount - 1, session?.sample.frameIndex ?? 0)
            );

            return (
              <React.Fragment key={player.id}>
                {/* Profile-driven Ascent VFX */}
                {session && (
                  <AvatarAscentVfx
                    burstKey={session.vfxBurstKey}
                    vfx={avatarInfo.ascentProfile.vfx}
                    anchorX={laneX}
                    anchorY={charY}
                    reducedMotion={reducedMotion}
                  />
                )}

                {/* Origin Floor Shadow (stays anchored on origin platform; disappears mid-air!) */}
                {shadow.originOpacity > 0 && (
                  <span
                    aria-hidden="true"
                    data-testid={`tower-origin-shadow-${player.id}`}
                    style={{
                      position: 'absolute',
                      left: `${laneX - shadow.originWidth / 2}px`,
                      top: `${getFloorY(originShadowFloor) - 1}px`,
                      width: `${shadow.originWidth}px`,
                      height: '3px',
                      backgroundColor: '#080B16',
                      opacity: shadow.originOpacity,
                      zIndex: 18,
                    }}
                  />
                )}

                {/* Destination Floor Shadow (fades in on destination platform BEFORE land!) */}
                {session && shadow.destOpacity > 0 && (
                  <span
                    aria-hidden="true"
                    data-testid={`tower-dest-shadow-${player.id}`}
                    style={{
                      position: 'absolute',
                      left: `${laneX - shadow.destWidth / 2}px`,
                      top: `${getFloorY(destShadowFloor) - 1}px`,
                      width: `${shadow.destWidth}px`,
                      height: '3px',
                      backgroundColor: '#080B16',
                      opacity: shadow.destOpacity,
                      zIndex: 18,
                    }}
                  />
                )}

                {/* Character Sprite */}
                {useLuffy40f ? (
                  <div
                    data-testid={`versus-tower-avatar-${player.id}`}
                    data-player-id={player.id}
                    data-floor={groundedFloor}
                    data-lane-pct={lanePct}
                    data-climbing="true"
                    data-eliminated="false"
                    data-luffy-40f="true"
                    data-frame-index={luffyFrameIdx}
                    className="pixel-art absolute"
                    style={{
                      left: `${laneX - luffyAnchorX}px`,
                      top: `${charY - luffyAnchorY + spriteOffsetY}px`,
                      width: `${displayWidth}px`,
                      height: `${luffyDisplayH}px`,
                      backgroundImage: `url(${LUFFY_CLIMB_40F_URL})`,
                      backgroundSize: `${displayWidth * LUFFY_CLIMB_40F_META.frameCount}px ${luffyDisplayH}px`,
                      backgroundPosition: `${-luffyFrameIdx * displayWidth}px 0px`,
                      backgroundRepeat: 'no-repeat',
                      zIndex: player.isLocal ? 26 : 20 + idx,
                    }}
                  >
                    {participants.length > 1 && (
                      <span
                        aria-hidden="true"
                        className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap border border-[#080B16] bg-[#101426]/90 px-1 font-pixel-hud text-[8px] leading-tight text-[#FFFDF7]"
                        style={
                          player.accentHex
                            ? { borderColor: player.accentHex }
                            : undefined
                        }
                      >
                        {player.name.slice(0, 6)}
                      </span>
                    )}
                  </div>
                ) : (
                  <div
                    data-testid={`versus-tower-avatar-${player.id}`}
                    data-player-id={player.id}
                    data-floor={groundedFloor}
                    data-lane-pct={lanePct}
                    data-climbing={session ? 'true' : 'false'}
                    data-eliminated={player.eliminated ? 'true' : 'false'}
                    className="absolute"
                    style={{
                      left: `${laneX - metrics.anchorX}px`,
                      top: `${charY - metrics.anchorY + spriteOffsetY}px`,
                      zIndex: player.isLocal ? 26 : 20 + idx,
                    }}
                  >
                    <AvatarSprite
                      avatarId={avatarId}
                      animation={charAnim}
                      size={displayWidth}
                      trimHeadroom={false}
                      frameIndexOverride={session?.sample.frameIndex}
                      allowReducedMotionPlayback={
                        charAnim === 'idle' || charAnim === 'victory'
                      }
                      title={player.name}
                    />
                    {participants.length > 1 && (
                      <span
                        aria-hidden="true"
                        className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap border border-[#080B16] bg-[#101426]/90 px-1 font-pixel-hud text-[8px] leading-tight text-[#FFFDF7]"
                        style={
                          player.accentHex
                            ? { borderColor: player.accentHex }
                            : undefined
                        }
                      >
                        {player.name.slice(0, 6)}
                      </span>
                    )}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </motion.div>
      </div>

      {/* Optional foreground ambient pixel particles */}
      {ambient?.ambientParticles && !reducedMotion && (
        <div
          aria-hidden="true"
          data-testid="tower-ambient-particles"
          className="pointer-events-none absolute inset-0 z-[15] overflow-hidden"
        >
          {KONOHA_FG_PARTICLES.map((p) => (
            <span
              key={p.id}
              className="animate-px-float absolute block opacity-75"
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                backgroundColor: p.color,
                animationDelay: p.delay,
              }}
            />
          ))}
        </div>
      )}

      {/* LAYER 5: Optional Compositor-Only Lighting Scrim */}
      {dimmed && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 transition-opacity duration-300"
          style={{
            background:
              'radial-gradient(ellipse 64% 48% at 50% 34%, rgba(8,11,22,0.18) 0%, rgba(8,11,22,0.52) 62%, rgba(8,11,22,0.70) 100%)',
          }}
        />
      )}
    </div>
  );
};
