import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  getAvatarById,
  getAvatarDisplayMetrics,
  isChibiSpritesheetAvatar,
  type AvatarAnimationName,
  type AvatarAscentVfxSpec,
} from '../game/avatarCatalog';
import {
  isDocumentHidden,
  subscribePageVisibility,
} from '../hooks/pageVisibility';
import type { GameMode, TowerLevelStatus, VersusTeam } from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { PIXEL_PALETTE } from '../pixel/palette';
import { PixelSprite, type PixelMatrix } from '../pixel/PixelSprite';
import {
  getFinialFrames,
  getTowerTheme,
  type TowerArchitecture,
  type TowerPalette,
  type TowerWeatherKind,
} from '../pixel/towerThemes';
import { AvatarSprite } from './AvatarSprite';

export interface TowerTierInfo {
  level: number;
  status: TowerLevelStatus;
  answer?: string;
  team?: VersusTeam;
  playerCode?: string;
}

interface TowerVisualProps {
  tiers: TowerTierInfo[];
  variant: 'vertical' | 'horizontal';
  topicId?: string;
  gameMode?: GameMode;
  activeAvatarId?: string;
  activeTeam?: VersusTeam;
  activePlayerColor?: string;
  totalCompletedCount?: number;
  bestInfiniteFloor?: number;
  ascendingLevel?: number | null;
  isUrgent?: boolean;
  celebrateSummit?: boolean;
  celebrateVictory?: boolean;
  /** Optional showcase styling for the Title Screen monument */
  showcase?: boolean;
}

export type AscentPhase = 'idle' | 'anticipation' | 'travel' | 'land';

/* ============================================================================
   UNIFIED CENTRAL-AXIS TOWER GEOMETRY (50% SINGLE AXIS · ZERO STRETCHING)
   ============================================================================ */

/** Total desktop tower stack width (fits cleanly inside 230px–240px columns on all screens) */
export const TOWER_STACK_WIDTH_PX = 224;
/** Single unified central axis for finial, title, spine, all 7 floors, terraces, pedestal, counter */
export const TOWER_AXIS_X_PX = TOWER_STACK_WIDTH_PX / 2; // 112px (exact 50%)
/** Stepped centered floor widths from Floor 7 (index 0) down to Floor 1 (index 6) */
export const FLOOR_CHAMBER_WIDTHS_PX = [140, 148, 156, 164, 172, 180, 188] as const;
/** Centered architectural pedestal width — strictly wider than Floor 1 (188px) */
export const PEDESTAL_WIDTH_PX = 212;
/** Top clearance above Floor 7 cornice so Luffy's hat & stretched arm never overlap finial/title */
export const TOP_CLIMBER_HEADROOM_PX = 34;

export const FLOOR_ROOF_HEIGHT_PX = 10;
export const FLOOR_CHAMBER_HEIGHT_PX = 38;
export const FLOOR_TERRACE_HEIGHT_PX = 8;
export const FLOOR_ROW_GAP_PX = 3;
export const FLOOR_ROW_STRIDE_PX =
  FLOOR_ROOF_HEIGHT_PX +
  FLOOR_CHAMBER_HEIGHT_PX +
  FLOOR_TERRACE_HEIGHT_PX +
  FLOOR_ROW_GAP_PX; // 59px

export const VERTICAL_CHIBI_WIDTH_PX = 40;
export const VERTICAL_CLASSIC_WIDTH_PX = 22;
export const HORIZONTAL_CHIBI_WIDTH_PX = 34;
export const HORIZONTAL_CLASSIC_WIDTH_PX = 18;
export const HORIZONTAL_CHIBI_HEADROOM_PX = 62;
export const HORIZONTAL_CLASSIC_HEADROOM_PX = 34;
export const HORIZONTAL_GRID_GAP_PX = 6; // Tailwind gap-1.5

/**
 * Exact Y coordinate (px from top of the vertical stack container) where the character's
 * feet rest firmly on the walkable top deck of Option A's integrated front terrace.
 */
export function getVerticalFloorFeetY(slotIndex: number): number {
  const safeSlot = Math.max(0, Math.min(6, slotIndex));
  return (
    TOP_CLIMBER_HEADROOM_PX +
    safeSlot * FLOOR_ROW_STRIDE_PX +
    FLOOR_ROOF_HEIGHT_PX +
    FLOOR_CHAMBER_HEIGHT_PX +
    1
  );
}

/**
 * Exact X coordinate (px from left of the horizontal grid container) for a column center,
 * accurately accounting for CSS Grid gap-1.5 (6px).
 */
export function getHorizontalColumnCenterPx(
  colIndex: number,
  totalCols: number,
  trackWidthPx: number,
  gapPx: number = HORIZONTAL_GRID_GAP_PX
): number {
  const safeCols = Math.max(1, totalCols);
  const safeCol = Math.max(0, Math.min(safeCols - 1, colIndex));
  const totalGaps = Math.max(0, safeCols - 1) * gapPx;
  const colWidth = Math.max(1, (trackWidthPx - totalGaps) / safeCols);
  return safeCol * (colWidth + gapPx) + colWidth / 2;
}

/* ============================================================================
   CONTINUOUS rAF CLIMB TRAJECTORY ENGINE (PURE & DETERMINISTIC)
   ============================================================================ */

export const MAX_ASCENT_FRAME_DELTA_MS = 50;

/**
 * Measured native-pixel upward lift of Luffy's feet inside the 64x96 `climb[0..5]`
 * frames relative to the grounded baseline (`maxY = 94` in `idle`, `land`, `climb[0..1]`).
 * Compensating this internal offset keeps Luffy's rendered feet strictly monotonic
 * along the rAF trajectory with zero mid-air jump spike or 117% overshoot.
 */
export const LUFFY_CLIMB_FOOT_LIFT_NATIVE_PX = [0, 0, 7, 14, 17, 1] as const;

export interface AscentTetherSample {
  visible: boolean;
  /** 0..1 extension progress toward destination terrace lip */
  extension: number;
  /** Shoulder/hand origin coordinates in tower container space */
  fromX: number;
  fromY: number;
  /** Current tip coordinates in tower container space */
  toX: number;
  toY: number;
  /** True once the elastic arm reaches and latches onto the upper terrace */
  anchored: boolean;
  /** Opacity 0..1 for clean release on arrival */
  opacity: number;
}

const HIDDEN_TETHER: AscentTetherSample = {
  visible: false,
  extension: 0,
  fromX: 0,
  fromY: 0,
  toX: 0,
  toY: 0,
  anchored: false,
  opacity: 0,
};

export interface AscentTrajectoryInput {
  elapsedMs: number;
  originX: number;
  originY: number;
  destX: number;
  destY: number;
  anticipationMs: number;
  travelMs: number;
  landingMs: number;
  orientation: 'vertical' | 'horizontal';
  isChibi: boolean;
  /** When true, runs a calm straight-line glide (zero sway/hop/bursts) instead of teleporting */
  reducedMotion?: boolean;
  /** Enables the behind-sprite Gomu Gomu elastic arm anchored to the destination terrace */
  hasElasticTether?: boolean;
  /** Sprite display scale (displayWidth / 64) used to compensate internal climb frame lift */
  spriteScale?: number;
}

export interface AscentTrajectorySample {
  x: number;
  y: number;
  /** Downward CSS pixel compensation applied to sprite cell so rendered feet stay locked to y */
  spriteOffsetY: number;
  phase: AscentPhase;
  animation: AvatarAnimationName;
  frameIndex: number | undefined;
  /** 0 when grounded on origin/destination, >0..1 during airborne arc */
  airborneFactor: number;
  /** Behind-sprite Gomu Gomu elastic tether geometry */
  tether: AscentTetherSample;
  completed: boolean;
}

/**
 * Lazy rAF clock helper with strict frame-delta clamping.
 * Guarantees frame 1 ALWAYS begins at 0 ms (never skipping anticipation after a main-thread stall)
 * and prevents single-frame spikes from teleporting past travel phases.
 */
export function advanceAscentElapsedMs(
  currentElapsedMs: number,
  prevTimestamp: number | null,
  nowTimestamp: number,
  maxDeltaMs: number = MAX_ASCENT_FRAME_DELTA_MS
): { elapsedMs: number; lastTimestamp: number } {
  if (prevTimestamp === null || !Number.isFinite(prevTimestamp)) {
    return { elapsedMs: 0, lastTimestamp: nowTimestamp };
  }
  const rawDelta = Math.max(0, nowTimestamp - prevTimestamp);
  const clampedDelta = Math.min(Math.max(1, maxDeltaMs), rawDelta);
  return {
    elapsedMs: currentElapsedMs + clampedDelta,
    lastTimestamp: nowTimestamp,
  };
}

/**
 * Smooth, unhurried S-curve (80% sine ease-in-out + 20% linear floor):
 * keeps motion clearly legible from liftoff through mid-air pull into touchdown
 * without compressing travel into a blink-fast spike.
 */
function easeClimbTravel(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  const sineInOut = 0.5 - 0.5 * Math.cos(Math.PI * t);
  return 0.8 * sineInOut + 0.2 * t;
}

function getChibiClimbSpriteOffsetY(
  frameIndex: number,
  spriteScale: number
): number {
  const liftNative = LUFFY_CLIMB_FOOT_LIFT_NATIVE_PX[frameIndex] ?? 0;
  return Math.round(liftNative * spriteScale * 100) / 100;
}

function buildElasticTether(params: {
  enabled: boolean;
  orientation: 'vertical' | 'horizontal';
  x: number;
  y: number;
  destX: number;
  destY: number;
  extension: number;
  opacity: number;
  spriteScale: number;
}): AscentTetherSample {
  const {
    enabled,
    orientation,
    x,
    y,
    destX,
    destY,
    extension,
    opacity,
    spriteScale,
  } = params;
  if (!enabled || opacity <= 0.01 || extension <= 0.01) {
    return HIDDEN_TETHER;
  }

  const ext = Math.max(0, Math.min(1, extension));
  const scaleRatio = Math.max(0.5, spriteScale / (VERTICAL_CHIBI_WIDTH_PX / 64));
  const armOffsetX =
    orientation === 'vertical'
      ? Math.round(6 * scaleRatio * 100) / 100
      : Math.round(4 * scaleRatio * 100) / 100;
  const shoulderLiftY =
    orientation === 'vertical'
      ? Math.round(16 * scaleRatio * 100) / 100
      : Math.round(20 * scaleRatio * 100) / 100;

  const fromX = x + armOffsetX;
  const fromY = y - shoulderLiftY;
  const anchorX = orientation === 'vertical' ? destX + armOffsetX : destX;
  const anchorY = orientation === 'vertical' ? destY : destY - 2;

  // In vertical climb, release cleanly once Luffy's shoulder reaches the upper terrace lip (never invert downward)
  if (orientation === 'vertical' && fromY <= anchorY + 3) {
    return HIDDEN_TETHER;
  }

  const toX = fromX + (anchorX - fromX) * ext;
  const toY = fromY + (anchorY - fromY) * ext;

  // Hide once Luffy's shoulder essentially reaches the anchor point
  const dist = Math.hypot(toX - fromX, toY - fromY);
  if (dist < 4) {
    return HIDDEN_TETHER;
  }

  return {
    visible: true,
    extension: ext,
    fromX: Math.round(fromX * 100) / 100,
    fromY: Math.round(fromY * 100) / 100,
    toX: Math.round(toX * 100) / 100,
    toY: Math.round(toY * 100) / 100,
    anchored: ext >= 0.92,
    opacity: Math.round(Math.max(0, Math.min(1, opacity)) * 100) / 100,
  };
}

/**
 * Pure trajectory sampler executed on every requestAnimationFrame tick.
 * Guarantees:
 * - Zero teleportation (even under prefers-reduced-motion: runs calm straight glide)
 * - Strictly monotonic visual foot ascent via per-frame sprite foot-lift compensation
 * - Continuous legible ~1.14s progression with behind-sprite Gomu Gomu elastic tether
 * - Exact grounded arrival at (destX, destY) during landing & idle
 */
export function sampleAscentFrame(
  input: AscentTrajectoryInput
): AscentTrajectorySample {
  const elapsed = Math.max(0, input.elapsedMs);
  const anticipationMs = Math.max(80, input.anticipationMs);
  const travelMs = Math.max(200, input.travelMs);
  const landingMs = Math.max(120, input.landingMs);
  const travelEndMs = anticipationMs + travelMs;
  const totalMs = travelEndMs + landingMs;
  const reducedMotion = Boolean(input.reducedMotion);
  const hasElasticTether = Boolean(input.hasElasticTether && input.isChibi);
  const spriteScale =
    input.spriteScale ??
    (input.orientation === 'vertical'
      ? VERTICAL_CHIBI_WIDTH_PX / 64
      : HORIZONTAL_CHIBI_WIDTH_PX / 64);

  // Phase 1 & 2: Grounded anticipation + Gomu Gomu elastic arm stretch up to destination terrace
  if (elapsed < anticipationMs) {
    const antiProgress = elapsed / anticipationMs;
    const frameIndex = input.isChibi
      ? antiProgress < 0.42
        ? 0 // Beat 1 (0–110ms): grounded crouch / preparation
        : 1 // Beat 2 (110–260ms): elastic arm shoots up & latches onto upper terrace
      : 0;

    let tetherExt = 0;
    let tetherOpacity = 0;
    if (antiProgress >= 0.35) {
      const stretchU = (antiProgress - 0.35) / 0.65;
      tetherExt = 1 - (1 - stretchU) * (1 - stretchU); // crisp easeOutQuad arm shoot
      tetherOpacity = Math.min(1, stretchU * 3);
    }

    return {
      x: input.originX,
      y: input.originY,
      spriteOffsetY: 0,
      phase: 'anticipation',
      animation: 'climb',
      frameIndex,
      airborneFactor: 0,
      tether: buildElasticTether({
        enabled: hasElasticTether,
        orientation: input.orientation,
        x: input.originX,
        y: input.originY,
        destX: input.destX,
        destY: input.destY,
        extension: tetherExt,
        opacity: tetherOpacity,
        spriteScale,
      }),
      completed: false,
    };
  }

  // Phase 3, 4 & 5: Continuous legible travel from origin terrace to destination terrace
  if (elapsed < travelEndMs) {
    const u = (elapsed - anticipationMs) / travelMs;
    const p = easeClimbTravel(u);
    const arcSin = reducedMotion ? 0 : Math.sin(Math.PI * p);

    let x = input.originX + (input.destX - input.originX) * p;
    let y = input.originY + (input.destY - input.originY) * p;

    if (!reducedMotion) {
      if (input.orientation === 'vertical') {
        // Gentle outward clearance arc avoids cornice clipping, returning cleanly to 0 on touchdown
        const lateralArcPx = input.isChibi ? 10 : 8;
        x += arcSin * lateralArcPx;
      } else {
        // Crisp parabolic hop above the horizontal tiles
        const hopArcPx = input.isChibi ? 14 : 10;
        y -= arcSin * hopArcPx;
      }
    }

    let frameIndex: number;
    if (input.isChibi) {
      if (u < 0.18) {
        frameIndex = 2; // Beat 3: grip & smooth liftoff
      } else if (u < 0.54) {
        frameIndex = 3; // Beat 4a: mid-air elastic pull upward
      } else if (u < 0.84) {
        frameIndex = 4; // Beat 4b: upper ascent & knee tuck
      } else {
        frameIndex = 5; // Beat 5: feet extending down to meet upper terrace
      }
    } else {
      frameIndex = u < 0.5 ? 0 : 1;
    }

    const spriteOffsetY = input.isChibi
      ? getChibiClimbSpriteOffsetY(frameIndex, spriteScale)
      : 0;

    // Tether stays anchored to upper terrace lip and retracts smoothly as Luffy arrives
    const tetherOpacity =
      u < 0.72 ? 1 : u < 0.88 ? Math.max(0, 1 - (u - 0.72) / 0.16) : 0;

    return {
      x,
      y,
      spriteOffsetY,
      phase: 'travel',
      animation: 'climb',
      frameIndex,
      airborneFactor: arcSin,
      tether: buildElasticTether({
        enabled: hasElasticTether,
        orientation: input.orientation,
        x,
        y,
        destX: input.destX,
        destY: input.destY,
        extension: 1,
        opacity: tetherOpacity,
        spriteScale,
      }),
      completed: false,
    };
  }

  // Phase 6: Grounded touchdown & recovery animation (`land`) on destination terrace
  if (elapsed < totalMs) {
    const landU = (elapsed - travelEndMs) / landingMs;
    const frameIndex = input.isChibi
      ? landU < 0.34
        ? 0
        : landU < 0.68
          ? 1
          : 2
      : landU < 0.5
        ? 0
        : 1;

    return {
      x: input.destX,
      y: input.destY,
      spriteOffsetY: 0,
      phase: 'land',
      animation: 'land',
      frameIndex,
      airborneFactor: 0,
      tether: HIDDEN_TETHER,
      completed: false,
    };
  }

  // Complete: Grounded calmly in `idle` stance on destination terrace
  return {
    x: input.destX,
    y: input.destY,
    spriteOffsetY: 0,
    phase: 'idle',
    animation: 'idle',
    frameIndex: undefined,
    airborneFactor: 0,
    tether: HIDDEN_TETHER,
    completed: true,
  };
}

/**
 * Classifies floor 1..7 (or infinite floor) into 4 distinct architectural ornament tiers:
 * 1 = Floors 1–2 (sturdy base), 2 = Floors 3–5 (intermediate), 3 = Floor 6 (ornate), 4 = Floor 7 (summit).
 */
export function getFloorProgressionTier(
  level: number,
  slotIndexTopDown: number
): 1 | 2 | 3 | 4 {
  if (slotIndexTopDown === 0 || level === 7) return 4;
  if (slotIndexTopDown === 1 || level === 6) return 3;
  if (slotIndexTopDown >= 5 || level <= 2) return 1;
  return 2;
}

/* ============================================================================
   MULTI-STATE 12x14 PIXEL CLIMBER SPRITES (Classic / Versus / Survival)
   ============================================================================ */

const CLIMBER_IDLE_FRAMES: readonly PixelMatrix[] = [
  [
    '....kkkk....',
    '...kttttk...',
    '..ktwwwwtk..',
    '..ktwkkwtk..',
    '..ktwwwwtk..',
    '...kttcck...',
    '..kllvvllk..',
    '.kllvvvvllk.',
    '..kllvvllk..',
    '...kvVVvk...',
    '...kV..Vk...',
    '...kk..kk...',
    '............',
    '............',
  ],
  [
    '............',
    '....kkkk....',
    '...kttttk...',
    '..ktwwwwtk..',
    '..ktwkkwtk..',
    '..ktwwwwtk..',
    '...kttcck...',
    '.kllvvvvllk.',
    '..kllvvllk..',
    '...kvVVvk...',
    '...kV..Vk...',
    '...kk..kk...',
    '............',
    '............',
  ],
];

const CLIMBER_LEAP_FRAMES: readonly PixelMatrix[] = [
  [
    '...k.kkkk...',
    '..kwkttttk..',
    '...ktwwwwtk.',
    '...ktwkkwtk.',
    '...ktwwwwtk.',
    '..kllttcck..',
    '.kllvvvvllk.',
    'kllvvvvllk..',
    '.kk.kvVVvk..',
    '....kV..Vk..',
    '...kV....Vk.',
    '...kk....kk.',
    '....ky..yk..',
    '.....k..k...',
  ],
  [
    '....kkkk.k..',
    '...kttttkwk.',
    '..ktwwwwtk..',
    '..ktwkkwtk..',
    '..ktwwwwtk..',
    '..kllttcck..',
    '.kllvvvvllk.',
    '..kllvvllkk.',
    '...kvVVvk...',
    '..kV....Vk..',
    '..kk....kk..',
    '...ky..yk...',
    '..k......k..',
    '............',
  ],
];

const CLIMBER_URGENT_FRAMES: readonly PixelMatrix[] = [
  [
    '.k..kkkk....',
    'ktk.krrrk...',
    '.k.krwwwwrk.',
    '...krwkkwrk.',
    '...krwwwwrk.',
    '...krrcck...',
    '..kllvvllk..',
    '.kllvvvvllk.',
    '..kllvvllk..',
    '...kvVVvk...',
    '..kV....Vk..',
    '..kk....kk..',
    '............',
    '............',
  ],
  [
    '....kkkk..k.',
    '...kyyyykktk',
    '..kywwwwyk.k',
    '..kywkkwyk..',
    '..kywwwwyk..',
    '...kyycck...',
    '.kllvvvvllk.',
    '..kllvvllk..',
    '...kvVVvk...',
    '...kV..Vk...',
    '...kk..kk...',
    '............',
    '............',
    '............',
  ],
];

const CLIMBER_VICTORY_FRAMES: readonly PixelMatrix[] = [
  [
    '.kk.kkkk.kk.',
    'kyykttttkyyk',
    '.kkktwwwwtk.',
    '...ktwkkwtk.',
    '..kltwwwwtlk',
    '.kllkttcckll',
    '..kkvvvvvvkk',
    '...klvvvvlk.',
    '...kvVVvk...',
    '..kV....Vk..',
    '..kk....kk..',
    '............',
    '............',
    '............',
  ],
  [
    '..k.kkkk.k..',
    '.k.kttttk.k.',
    '..ktwwwwtk..',
    '..ktwkkwtk..',
    '.klltwwwwllk',
    'kll.kttcckll',
    '.k..kvvvvk.k',
    '...klvvvvlk.',
    '...kvVVvk...',
    '...kV..Vk...',
    '...kk..kk...',
    '............',
    '............',
    '............',
  ],
];

const CLIMBER_STUMBLE_FRAMES: readonly PixelMatrix[] = [
  [
    '............',
    '....kkkk....',
    '...krrrrk...',
    '..krwkkwrk..',
    '..krwwwwrk..',
    '...krrRRk...',
    '..kllvvllk..',
    '...kvvvvk...',
    '..kV.kk.Vk..',
    '.kV......Vk.',
    '.kk......kk.',
    '............',
    '............',
    '............',
  ],
];

/* ============================================================================
   DETERMINISTIC PIXEL VFX, FIREWORK & WEATHER PARTICLE LAYOUTS
   (Feet-origin behind-character bursts — NEVER overlapping face or torso)
   ============================================================================ */

const FEET_ASCENT_VFX = [
  { vx: '-16px', vy: '-6px', size: 4, delay: '0ms' },
  { vx: '15px', vy: '-8px', size: 4, delay: '15ms' },
  { vx: '-22px', vy: '2px', size: 3, delay: '35ms' },
  { vx: '20px', vy: '1px', size: 3, delay: '25ms' },
  { vx: '-10px', vy: '-16px', size: 3, delay: '45ms' },
  { vx: '10px', vy: '-14px', size: 3, delay: '55ms' },
] as const;

const FAIL_PUFFS = [
  { sx: '-22px', sy: '-16px', size: 6, delay: '0ms' },
  { sx: '20px', sy: '-18px', size: 5, delay: '40ms' },
  { sx: '-28px', sy: '6px', size: 5, delay: '70ms' },
  { sx: '26px', sy: '8px', size: 6, delay: '25ms' },
  { sx: '-8px', sy: '-24px', size: 4, delay: '90ms' },
  { sx: '10px', sy: '-22px', size: 5, delay: '55ms' },
] as const;

const SUMMIT_FIREWORKS = [
  { left: '14%', top: '8px', fx: '-22px', fy: '-26px', delay: '0ms', size: 5 },
  { left: '14%', top: '8px', fx: '16px', fy: '-30px', delay: '80ms', size: 4 },
  { left: '14%', top: '8px', fx: '-26px', fy: '10px', delay: '160ms', size: 4 },
  { left: '84%', top: '14px', fx: '24px', fy: '-26px', delay: '320ms', size: 5 },
  { left: '84%', top: '14px', fx: '-16px', fy: '-28px', delay: '400ms', size: 4 },
  { left: '84%', top: '14px', fx: '26px', fy: '12px', delay: '480ms', size: 4 },
  { left: '50%', top: '-4px', fx: '-20px', fy: '-32px', delay: '620ms', size: 5 },
  { left: '50%', top: '-4px', fx: '22px', fy: '-32px', delay: '700ms', size: 5 },
  { left: '50%', top: '-4px', fx: '0px', fy: '-38px', delay: '780ms', size: 4 },
] as const;

const WEATHER_SLOTS = [
  { left: '8%', top: '16%', wx: '14px', dur: '3.4s', delay: '-0.4s', size: 4 },
  { left: '90%', top: '26%', wx: '-16px', dur: '3.9s', delay: '-1.8s', size: 3 },
  { left: '12%', top: '44%', wx: '18px', dur: '3.2s', delay: '-2.6s', size: 3 },
  { left: '86%', top: '58%', wx: '-14px', dur: '4.1s', delay: '-1.1s', size: 4 },
  { left: '10%', top: '74%', wx: '12px', dur: '3.6s', delay: '-0.9s', size: 3 },
] as const;

const VERSUS_RED_CLIMBER_OVERRIDES: Record<string, string> = {
  t: '#D87872',
  c: '#B05B63',
  l: '#F2ACA6',
  v: '#4A2434',
};

const VERSUS_BLUE_CLIMBER_OVERRIDES: Record<string, string> = {
  t: '#39B9D0',
  c: '#237A91',
  l: '#77D8D5',
  v: '#1B3A57',
};

function getStatusLabel(status: TowerLevelStatus): string {
  switch (status) {
    case 'completed':
      return 'Completado';
    case 'active':
      return 'Nivel actual';
    case 'failed':
      return 'Fallado';
    default:
      return 'Bloqueado';
  }
}

function formatFloorNum(level: number): string {
  return level < 10 ? `0${level}` : `${level}`;
}

/* ============================================================================
   10 DISTINCT NON-STRETCHED PIXEL-ART ARCHITECTURAL ROOFS (2px PIXEL GRID)
   ============================================================================ */

const ArchitectureRoofBar: React.FC<{
  architecture: TowerArchitecture;
  widthPx: number;
  status: TowerLevelStatus;
  isExtreme: boolean;
  isUrgent: boolean;
  team?: VersusTeam;
  palette: TowerPalette;
}> = ({ architecture, widthPx, status, isExtreme, isUrgent, team, palette }) => {
  const isLit = status === 'completed' || status === 'active';
  const isFailed = status === 'failed';

  let fillMain = isLit ? palette.roofMain : palette.roofShadow;
  let fillTrim = isLit ? palette.roofHi : PIXEL_PALETTE.slate;
  let fillHighlight = isLit ? palette.accentHighlight : PIXEL_PALETTE.slate;

  if (isFailed) {
    fillMain = '#6E2B32';
    fillTrim = '#B05B63';
    fillHighlight = '#F2ACA6';
  } else if (status === 'active' && isUrgent) {
    fillMain = '#8E4340';
    fillTrim = '#F2ACA6';
    fillHighlight = '#FCE6A6';
  } else if (team === 'red' && isLit) {
    fillMain = '#8E4340';
    fillTrim = '#F2ACA6';
    fillHighlight = '#FCE6A6';
  } else if (team === 'blue' && isLit) {
    fillMain = '#237A91';
    fillTrim = '#77D8D5';
    fillHighlight = '#B4EDE8';
  } else if (isExtreme && isLit) {
    fillMain = '#7A2D4A';
    fillTrim = '#F0C66A';
    fillHighlight = '#FCE6A6';
  }

  const outline = '#080B16';
  // Exact 2px pixel grid: viewBox width = (widthPx + 8) / 2, height = 5 (= 10px)
  const renderWidthPx = widthPx + 8;
  const cols = Math.round(renderWidthPx / 2);
  const mid = Math.floor(cols / 2);

  // Evenly distributed decorative ticks along the cornice width
  const spanTicks = (step: number, margin: number): number[] => {
    const out: number[] = [];
    for (let x = margin; x <= cols - margin - 2; x += step) {
      out.push(x);
    }
    return out;
  };

  return (
    <svg
      width={renderWidthPx}
      height={FLOOR_ROOF_HEIGHT_PX}
      viewBox={`0 0 ${cols} 5`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="block shrink-0"
      data-roof-arch={architecture}
    >
      {architecture === 'pagoda' && (
        <>
          {/* Curved upturned pagoda eaves with ridge tiles */}
          <rect x="0" y="1" width="2" height="1" fill={fillHighlight} />
          <rect x={cols - 2} y="1" width="2" height="1" fill={fillHighlight} />
          <rect x="1" y="2" width={cols - 2} height="1" fill={fillTrim} />
          <rect x="4" y="1" width={cols - 8} height="1" fill={fillMain} />
          <rect x="8" y="0" width={cols - 16} height="1" fill={fillTrim} />
          <rect x="2" y="3" width={cols - 4} height="1" fill={fillMain} />
          {spanTicks(6, 6).map((x) => (
            <rect key={x} x={x} y="2" width="1" height="2" fill={outline} />
          ))}
          <rect x={mid - 2} y="0" width="4" height="1" fill={fillHighlight} />
          <rect x="3" y="4" width={cols - 6} height="1" fill={outline} />
        </>
      )}

      {architecture === 'pirate-mast' && (
        <>
          {/* Naval oak yardarm with rope lashings & brass studs */}
          <rect x="0" y="2" width={cols} height="2" fill={fillMain} />
          <rect x="0" y="1" width="3" height="1" fill={fillTrim} />
          <rect x={cols - 3} y="1" width="3" height="1" fill={fillTrim} />
          <rect x="3" y="1" width={cols - 6} height="1" fill={fillTrim} />
          <rect x={mid - 4} y="0" width="8" height="2" fill={fillMain} />
          <rect x={mid - 3} y="1" width="6" height="2" fill={fillHighlight} />
          {/* Rope lashings */}
          <rect x="7" y="1" width="2" height="3" fill={fillHighlight} />
          <rect x={cols - 9} y="1" width="2" height="3" fill={fillHighlight} />
          <rect x={mid - 1} y="1" width="2" height="3" fill={outline} />
          <rect x="2" y="4" width={cols - 4} height="1" fill={outline} />
        </>
      )}

      {architecture === 'fortress-wall' && (
        <>
          {/* Medieval stone battlements (merlons & embrasures) */}
          {spanTicks(6, 2).map((x) => (
            <g key={x}>
              <rect x={x} y="0" width="4" height="2" fill={fillMain} />
              <rect x={x} y="0" width="4" height="1" fill={fillTrim} />
            </g>
          ))}
          <rect x="1" y="2" width={cols - 2} height="2" fill={fillMain} />
          <rect x="2" y="2" width={cols - 4} height="1" fill={fillTrim} />
          <rect x="3" y="4" width={cols - 6} height="1" fill={outline} />
        </>
      )}

      {architecture === 'shinobi-tower' && (
        <>
          {/* Sloped slate watchtower roof with sharp kunai corner eaves */}
          <rect x="0" y="2" width="3" height="1" fill={fillHighlight} />
          <rect x={cols - 3} y="2" width="3" height="1" fill={fillHighlight} />
          <rect x="2" y="1" width={cols - 4} height="2" fill={fillMain} />
          <rect x="5" y="0" width={cols - 10} height="1" fill={fillTrim} />
          {spanTicks(5, 5).map((x) => (
            <rect key={x} x={x} y="1" width="1" height="2" fill={fillTrim} />
          ))}
          <rect x="3" y="3" width={cols - 6} height="1" fill={fillTrim} />
          <rect x="4" y="4" width={cols - 8} height="1" fill={outline} />
        </>
      )}

      {architecture === 'cyber-spire' && (
        <>
          {/* Beveled alloy cornice with twin antennae & neon telemetry strip */}
          <rect x="2" y="0" width="1" height="2" fill={fillHighlight} />
          <rect x={cols - 3} y="0" width="1" height="2" fill={fillHighlight} />
          <rect x="4" y="1" width={cols - 8} height="1" fill={fillMain} />
          <rect x="1" y="2" width={cols - 2} height="2" fill={fillMain} />
          <rect x="5" y="2" width={cols - 10} height="1" fill={fillHighlight} />
          <rect x={mid - 6} y="1" width="12" height="1" fill={fillTrim} />
          <rect x="3" y="4" width={cols - 6} height="1" fill={outline} />
        </>
      )}

      {architecture === 'cursed-shrine' && (
        <>
          {/* Double-lintel Torii cornice (kasagi + nuki) with central tablet */}
          <rect x="0" y="0" width="2" height="1" fill={fillTrim} />
          <rect x={cols - 2} y="0" width="2" height="1" fill={fillTrim} />
          <rect x="1" y="1" width={cols - 2} height="1" fill={fillMain} />
          <rect x="2" y="0" width={cols - 4} height="1" fill={fillTrim} />
          <rect x="5" y="2" width="2" height="2" fill={fillMain} />
          <rect x={cols - 7} y="2" width="2" height="2" fill={fillMain} />
          <rect x="3" y="3" width={cols - 6} height="1" fill={fillMain} />
          <rect x={mid - 2} y="1" width="4" height="3" fill={outline} />
          <rect x={mid - 1} y="2" width="2" height="1" fill={fillHighlight} />
          <rect x="4" y="4" width={cols - 8} height="1" fill={outline} />
        </>
      )}

      {architecture === 'arena-stadium' && (
        <>
          {/* Stadium visor canopy with twin overhead floodlight pods */}
          <rect x="4" y="0" width="5" height="2" fill={fillMain} />
          <rect x="5" y="0" width="3" height="1" fill={fillHighlight} />
          <rect x={cols - 9} y="0" width="5" height="2" fill={fillMain} />
          <rect x={cols - 8} y="0" width="3" height="1" fill={fillHighlight} />
          <rect x="1" y="2" width={cols - 2} height="2" fill={fillMain} />
          <rect x="2" y="2" width={cols - 4} height="1" fill={fillTrim} />
          <rect x={mid - 5} y="1" width="10" height="1" fill={fillTrim} />
          <rect x="3" y="4" width={cols - 6} height="1" fill={outline} />
        </>
      )}

      {architecture === 'alchemy-foundry' && (
        <>
          {/* Riveted iron gantry beam with steam valves */}
          <rect x="1" y="1" width={cols - 2} height="3" fill={fillMain} />
          <rect x="2" y="1" width={cols - 4} height="1" fill={fillTrim} />
          <rect x="6" y="0" width="3" height="1" fill={fillHighlight} />
          <rect x={cols - 9} y="0" width="3" height="1" fill={fillHighlight} />
          {spanTicks(7, 4).map((x) => (
            <rect key={x} x={x} y="2" width="2" height="1" fill={fillHighlight} />
          ))}
          <rect x="2" y="4" width={cols - 4} height="1" fill={outline} />
        </>
      )}

      {architecture === 'arcane-spire' && (
        <>
          {/* Gothic pointed stone gables with corner mana crystal spires */}
          <rect x="2" y="0" width="2" height="2" fill={fillHighlight} />
          <rect x={cols - 4} y="0" width="2" height="2" fill={fillHighlight} />
          <rect x={mid - 2} y="0" width="4" height="1" fill={fillHighlight} />
          <rect x={mid - 4} y="1" width="8" height="1" fill={fillTrim} />
          <rect x="1" y="2" width={cols - 2} height="2" fill={fillMain} />
          <rect x="4" y="2" width={cols - 8} height="1" fill={fillTrim} />
          <rect x="3" y="4" width={cols - 6} height="1" fill={outline} />
        </>
      )}

      {architecture === 'jojo-obelisk' && (
        <>
          {/* Art-Déco stepped golden entablature & chevron crown */}
          <rect x={mid - 5} y="0" width="10" height="1" fill={fillHighlight} />
          <rect x={mid - 9} y="1" width="18" height="1" fill={fillTrim} />
          <rect x="2" y="1" width="4" height="1" fill={fillHighlight} />
          <rect x={cols - 6} y="1" width="4" height="1" fill={fillHighlight} />
          <rect x="1" y="2" width={cols - 2} height="2" fill={fillMain} />
          <rect x="3" y="3" width={cols - 6} height="1" fill={fillTrim} />
          <rect x="2" y="4" width={cols - 4} height="1" fill={outline} />
        </>
      )}
    </svg>
  );
};

/* ============================================================================
   OPTION A: INTEGRATED CENTERED FRONT TERRACE PLATFORM (ALL 10 ARCHITECTURES)
   Walkable front ledge built structurally into the bottom of every floor.
   ============================================================================ */

const FloorTerracePlatform: React.FC<{
  architecture: TowerArchitecture;
  widthPx: number;
  level: number;
  status: TowerLevelStatus;
  isOccupied: boolean;
  isUrgent: boolean;
  palette: TowerPalette;
}> = ({
  architecture,
  widthPx,
  level,
  status,
  isOccupied,
  isUrgent,
  palette,
}) => {
  const isLit = status === 'completed' || status === 'active' || isOccupied;
  const deckTop =
    isOccupied && isUrgent
      ? '#F2ACA6'
      : isOccupied
        ? palette.accentHighlight
        : isLit
          ? palette.roofHi
          : PIXEL_PALETTE.slate;
  const deckBody = isLit ? palette.roofMain : palette.roofShadow;
  const trimAccent = isLit ? palette.accentHighlight : PIXEL_PALETTE.slate;
  const outline = '#080B16';

  // Slightly overhangs chamber left & right (+8px total) for authentic cantilevered JRPG ledge
  const renderWidthPx = widthPx + 8;
  const cols = Math.round(renderWidthPx / 2);
  const mid = Math.floor(cols / 2);

  const railPosts = (step: number): number[] => {
    const out: number[] = [];
    for (let x = 4; x <= cols - 5; x += step) {
      // Leave central landing pad clear of heavy balusters while framing left & right symmetrically
      if (Math.abs(x - mid) >= 7) {
        out.push(x);
      }
    }
    return out;
  };

  return (
    <div
      data-tower-platform="true"
      data-platform-level={level}
      data-platform-occupied={isOccupied ? 'true' : 'false'}
      data-platform-arch={architecture}
      className="relative z-10 flex w-full justify-center"
      style={{ height: `${FLOOR_TERRACE_HEIGHT_PX}px` }}
    >
      <svg
        width={renderWidthPx}
        height={FLOOR_TERRACE_HEIGHT_PX}
        viewBox={`0 0 ${cols} 4`}
        shapeRendering="crispEdges"
        aria-hidden="true"
        className="block shrink-0"
      >
        {/* Walkable top surface (y = 0) */}
        <rect x="0" y="0" width={cols} height="1" fill={deckTop} />
        {/* Structural apron (y = 1..2) */}
        <rect x="1" y="1" width={cols - 2} height="2" fill={deckBody} />
        {/* Underside corbel shadow (y = 3) */}
        <rect x="2" y="3" width={cols - 4} height="1" fill={outline} />

        {/* Architecture-specific parapet / railing / corbel detailing */}
        {architecture === 'pagoda' && (
          <>
            {railPosts(6).map((x) => (
              <rect key={x} x={x} y="1" width="1" height="2" fill={trimAccent} />
            ))}
            <rect x="2" y="2" width="3" height="2" fill={deckBody} />
            <rect x={cols - 5} y="2" width="3" height="2" fill={deckBody} />
          </>
        )}

        {architecture === 'pirate-mast' && (
          <>
            {railPosts(5).map((x) => (
              <rect key={x} x={x} y="1" width="1" height="1" fill={trimAccent} />
            ))}
            <rect x="3" y="2" width={cols - 6} height="1" fill={outline} />
            <rect x={mid - 6} y="1" width="12" height="1" fill={deckTop} />
          </>
        )}

        {architecture === 'fortress-wall' && (
          <>
            {/* Carved stone corbel brackets beneath ashlar slab */}
            {railPosts(5).map((x) => (
              <rect key={x} x={x} y="2" width="2" height="2" fill={deckBody} />
            ))}
            <rect x={mid - 4} y="2" width="2" height="2" fill={deckBody} />
            <rect x={mid + 2} y="2" width="2" height="2" fill={deckBody} />
          </>
        )}

        {architecture === 'shinobi-tower' && (
          <>
            <rect x="1" y="1" width={cols - 2} height="1" fill={outline} />
            {railPosts(6).map((x) => (
              <rect key={x} x={x} y="1" width="2" height="2" fill={trimAccent} />
            ))}
          </>
        )}

        {architecture === 'cyber-spire' && (
          <>
            {/* Glowing holographic deck trim & underside thruster vents */}
            <rect x="4" y="1" width={cols - 8} height="1" fill={trimAccent} />
            <rect x="6" y="2" width="4" height="1" fill={outline} />
            <rect x={cols - 10} y="2" width="4" height="1" fill={outline} />
            <rect x={mid - 4} y="2" width="8" height="1" fill={outline} />
          </>
        )}

        {architecture === 'cursed-shrine' && (
          <>
            {/* Red-lacquered veranda beam with hanging white shide paper seals */}
            <rect x="2" y="1" width={cols - 4} height="1" fill={trimAccent} />
            <rect x="6" y="2" width="2" height="2" fill="#FFFDF7" />
            <rect x={cols - 8} y="2" width="2" height="2" fill="#FFFDF7" />
            <rect x={mid - 8} y="2" width="1" height="2" fill="#FFFDF7" />
            <rect x={mid + 7} y="2" width="1" height="2" fill="#FFFDF7" />
          </>
        )}

        {architecture === 'arena-stadium' && (
          <>
            {/* Painted stadium track stripe & concrete ribs */}
            <rect x="2" y="1" width={cols - 4} height="1" fill={trimAccent} />
            {railPosts(7).map((x) => (
              <rect key={x} x={x} y="2" width="2" height="1" fill={outline} />
            ))}
          </>
        )}

        {architecture === 'alchemy-foundry' && (
          <>
            {/* Bolted iron catwalk rivets */}
            {railPosts(4).map((x) => (
              <rect key={x} x={x} y="1" width="1" height="1" fill={trimAccent} />
            ))}
            <rect x="4" y="2" width="3" height="2" fill={deckBody} />
            <rect x={cols - 7} y="2" width="3" height="2" fill={deckBody} />
          </>
        )}

        {architecture === 'arcane-spire' && (
          <>
            {/* Pointed gothic lancets & floating center rune crystal */}
            {railPosts(5).map((x) => (
              <rect key={x} x={x} y="1" width="1" height="2" fill={outline} />
            ))}
            <rect x={mid - 2} y="1" width="4" height="1" fill={trimAccent} />
            <rect x={mid - 1} y="2" width="2" height="2" fill={trimAccent} />
          </>
        )}

        {architecture === 'jojo-obelisk' && (
          <>
            {/* Gilded Art-Déco chevron fretwork */}
            <rect x="3" y="1" width={cols - 6} height="1" fill={trimAccent} />
            <rect x={mid - 3} y="2" width="6" height="1" fill={trimAccent} />
            <rect x="6" y="2" width="2" height="1" fill={outline} />
            <rect x={cols - 8} y="2" width="2" height="1" fill={outline} />
          </>
        )}

        {/* Active-occupation subtle edge highlights confirming grounded terrace */}
        {isOccupied && (
          <>
            <rect x={mid - 8} y="0" width="16" height="1" fill="#FFFDF7" opacity="0.85" />
          </>
        )}
      </svg>
    </div>
  );
};

/* ============================================================================
   10 DISTINCT CHAMBER WALL TEXTURES (NON-STRETCHED 2px PIXEL GRID)
   ============================================================================ */

const ChamberWallBackdrop: React.FC<{
  architecture: TowerArchitecture;
  widthPx: number;
  accentColor: string;
}> = ({ architecture, widthPx, accentColor }) => {
  const cols = Math.max(40, Math.round(widthPx / 2));
  const rows = Math.round(FLOOR_CHAMBER_HEIGHT_PX / 2); // 19
  const mid = Math.floor(cols / 2);

  return (
    <svg
      width={widthPx}
      height={FLOOR_CHAMBER_HEIGHT_PX}
      viewBox={`0 0 ${cols} ${rows}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 opacity-24"
    >
      {architecture === 'pagoda' && (
        <>
          {/* Timber bay struts & horizontal crossbeam */}
          <rect x="0" y="5" width={cols} height="1" fill={accentColor} />
          <rect x="0" y="13" width={cols} height="1" fill="#080B16" />
          <rect x="12" y="0" width="1" height={rows} fill={accentColor} />
          <rect x={cols - 13} y="0" width="1" height={rows} fill={accentColor} />
        </>
      )}

      {architecture === 'pirate-mast' && (
        <>
          {/* Horizontal timber hull planks & brass nail seams */}
          <rect x="0" y="4" width={cols} height="1" fill="#080B16" />
          <rect x="0" y="9" width={cols} height="1" fill="#080B16" />
          <rect x="0" y="14" width={cols} height="1" fill="#080B16" />
          <rect x="10" y="2" width="1" height="1" fill={accentColor} />
          <rect x={cols - 11} y="2" width="1" height="1" fill={accentColor} />
          <rect x="14" y="11" width="1" height="1" fill={accentColor} />
          <rect x={cols - 15} y="11" width="1" height="1" fill={accentColor} />
        </>
      )}

      {architecture === 'fortress-wall' && (
        <>
          {/* Staggered ashlar masonry courses */}
          <rect x="0" y="6" width={cols} height="1" fill="#080B16" />
          <rect x="0" y="12" width={cols} height="1" fill="#080B16" />
          <rect x="11" y="0" width="1" height="6" fill="#080B16" />
          <rect x={cols - 12} y="0" width="1" height="6" fill="#080B16" />
          <rect x="17" y="6" width="1" height="6" fill="#080B16" />
          <rect x={cols - 18} y="6" width="1" height="6" fill="#080B16" />
          <rect x="11" y="12" width="1" height="7" fill="#080B16" />
          <rect x={cols - 12} y="12" width="1" height="7" fill="#080B16" />
        </>
      )}

      {architecture === 'shinobi-tower' && (
        <>
          {/* Shoji wooden grid lattice bays */}
          <rect x="0" y="6" width={cols} height="1" fill={accentColor} />
          <rect x="0" y="12" width={cols} height="1" fill={accentColor} />
          <rect x="10" y="0" width="1" height={rows} fill={accentColor} />
          <rect x="16" y="0" width="1" height={rows} fill="#080B16" />
          <rect x={cols - 17} y="0" width="1" height={rows} fill="#080B16" />
          <rect x={cols - 11} y="0" width="1" height={rows} fill={accentColor} />
        </>
      )}

      {architecture === 'cyber-spire' && (
        <>
          {/* Armored plating & symmetric glowing data conduits */}
          <rect x="9" y="0" width="1" height={rows} fill={accentColor} />
          <rect x={cols - 10} y="0" width="1" height={rows} fill={accentColor} />
          <rect x="0" y="9" width="10" height="1" fill={accentColor} />
          <rect x={cols - 10} y="9" width="10" height="1" fill={accentColor} />
          <rect x="14" y="3" width="1" height="13" fill="#080B16" />
          <rect x={cols - 15} y="3" width="1" height="13" fill="#080B16" />
        </>
      )}

      {architecture === 'cursed-shrine' && (
        <>
          {/* Lacquered shrine columns & sacred shimenawa tension line */}
          <rect x="0" y="3" width={cols} height="1" fill={accentColor} />
          <rect x="12" y="0" width="2" height={rows} fill="#080B16" />
          <rect x={cols - 14} y="0" width="2" height={rows} fill="#080B16" />
          <rect x="16" y="4" width="1" height="3" fill={accentColor} />
          <rect x={cols - 17} y="4" width="1" height="3" fill={accentColor} />
        </>
      )}

      {architecture === 'arena-stadium' && (
        <>
          {/* Ribbed concrete colonnade */}
          <rect x="0" y="4" width={cols} height="1" fill={accentColor} />
          <rect x="0" y="14" width={cols} height="1" fill={accentColor} />
          <rect x="11" y="4" width="2" height="10" fill="#080B16" />
          <rect x={cols - 13} y="4" width="2" height="10" fill="#080B16" />
        </>
      )}

      {architecture === 'alchemy-foundry' && (
        <>
          {/* Foundry brick courses & twin brass conduit pipes */}
          <rect x="0" y="5" width={cols} height="1" fill={accentColor} />
          <rect x="0" y="13" width={cols} height="1" fill={accentColor} />
          <rect x="10" y="0" width="2" height={rows} fill="#080B16" />
          <rect x={cols - 12} y="0" width="2" height={rows} fill="#080B16" />
          <rect x="10" y="5" width="2" height="2" fill={accentColor} />
          <rect x={cols - 12} y="5" width="2" height="2" fill={accentColor} />
        </>
      )}

      {architecture === 'arcane-spire' && (
        <>
          {/* Gothic vaulted ribs & mystic inlays */}
          <rect x="11" y="2" width="1" height="15" fill={accentColor} />
          <rect x={cols - 12} y="2" width="1" height="15" fill={accentColor} />
          <rect x="12" y="2" width="4" height="1" fill={accentColor} />
          <rect x={cols - 16} y="2" width="4" height="1" fill={accentColor} />
          <rect x={mid - 1} y="0" width="2" height="2" fill={accentColor} />
        </>
      )}

      {architecture === 'jojo-obelisk' && (
        <>
          {/* Fluted classical marble pilasters */}
          <rect x="9" y="0" width="1" height={rows} fill={accentColor} />
          <rect x="12" y="0" width="1" height={rows} fill="#080B16" />
          <rect x={cols - 13} y="0" width="1" height={rows} fill="#080B16" />
          <rect x={cols - 10} y="0" width="1" height={rows} fill={accentColor} />
          <rect x="0" y="2" width={cols} height="1" fill={accentColor} />
          <rect x="0" y="16" width={cols} height="1" fill={accentColor} />
        </>
      )}
    </svg>
  );
};

/* ============================================================================
   10 DISTINCT SYMMETRIC WALL LIGHTS (RENDERED IN MIRRORED PAIRS LEFT & RIGHT)
   ============================================================================ */

const FloorWallLight: React.FC<{
  architecture: TowerArchitecture;
  status: TowerLevelStatus;
  isUrgent: boolean;
  palette: TowerPalette;
}> = ({ architecture, status, isUrgent, palette }) => {
  const isLit = status === 'active' || status === 'completed';
  const isActive = status === 'active';
  const flameColor = !isLit
    ? '#26304A'
    : isUrgent && isActive
      ? '#F2ACA6'
      : isActive
        ? '#FCE6A6'
        : palette.accentHighlight;
  const glowColor = !isLit
    ? '#182036'
    : isUrgent && isActive
      ? '#D87872'
      : palette.accentText;
  const sconceColor = isLit ? palette.roofHi : PIXEL_PALETTE.slate;

  return (
    <svg
      width="10"
      height="14"
      viewBox="0 0 5 7"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`shrink-0 ${isLit ? (isActive ? 'animate-px-torch' : 'opacity-90') : 'opacity-45'}`}
    >
      {architecture === 'pagoda' && (
        <>
          {/* Hanging paper chochin lantern */}
          <rect x="2" y="0" width="1" height="1" fill={sconceColor} />
          <rect x="1" y="1" width="3" height="1" fill="#080B16" />
          <rect x="0" y="2" width="5" height="3" fill={glowColor} />
          <rect x="1" y="2" width="3" height="2" fill={flameColor} />
          <rect x="1" y="5" width="3" height="1" fill="#080B16" />
          <rect x="2" y="6" width="1" height="1" fill={sconceColor} />
        </>
      )}

      {architecture === 'pirate-mast' && (
        <>
          {/* Brass maritime ship lantern */}
          <rect x="1" y="0" width="3" height="1" fill={sconceColor} />
          <rect x="1" y="1" width="1" height="4" fill="#080B16" />
          <rect x="3" y="1" width="1" height="4" fill="#080B16" />
          <rect x="2" y="2" width="1" height="2" fill={flameColor} />
          <rect x="0" y="5" width="5" height="1" fill={sconceColor} />
          <rect x="2" y="6" width="1" height="1" fill="#080B16" />
        </>
      )}

      {architecture === 'fortress-wall' && (
        <>
          {/* Medieval wrought-iron wall torch */}
          <rect x="2" y="0" width="1" height="1" fill={flameColor} />
          <rect x="1" y="1" width="3" height="2" fill={glowColor} />
          <rect x="2" y="1" width="1" height="2" fill={flameColor} />
          <rect x="1" y="3" width="3" height="1" fill={sconceColor} />
          <rect x="2" y="4" width="1" height="3" fill="#080B16" />
        </>
      )}

      {architecture === 'shinobi-tower' && (
        <>
          {/* Wooden andon paper lamp */}
          <rect x="1" y="0" width="3" height="1" fill="#080B16" />
          <rect x="0" y="1" width="5" height="5" fill="#080B16" />
          <rect x="1" y="2" width="3" height="3" fill={glowColor} />
          <rect x="2" y="3" width="1" height="1" fill={flameColor} />
          <rect x="1" y="6" width="3" height="1" fill={sconceColor} />
        </>
      )}

      {architecture === 'cyber-spire' && (
        <>
          {/* Neon telemetry beacon */}
          <rect x="1" y="0" width="3" height="1" fill={sconceColor} />
          <rect x="1" y="1" width="3" height="5" fill="#080B16" />
          <rect x="2" y="1" width="1" height="5" fill={glowColor} />
          <rect x="2" y="2" width="1" height="3" fill={flameColor} />
          <rect x="1" y="6" width="3" height="1" fill={sconceColor} />
        </>
      )}

      {architecture === 'cursed-shrine' && (
        <>
          {/* Floating spectral onibi spirit flame */}
          <rect x="2" y="0" width="1" height="1" fill={flameColor} />
          <rect x="1" y="1" width="3" height="2" fill={flameColor} />
          <rect x="0" y="2" width="5" height="2" fill={glowColor} />
          <rect x="1" y="2" width="3" height="2" fill={flameColor} />
          <rect x="2" y="4" width="1" height="2" fill={glowColor} />
        </>
      )}

      {architecture === 'arena-stadium' && (
        <>
          {/* High-intensity stadium floodlight pod */}
          <rect x="0" y="1" width="5" height="3" fill={sconceColor} />
          <rect x="1" y="2" width="3" height="1" fill={flameColor} />
          <rect x="2" y="4" width="1" height="2" fill="#080B16" />
          <rect x="1" y="6" width="3" height="1" fill={sconceColor} />
        </>
      )}

      {architecture === 'alchemy-foundry' && (
        <>
          {/* Caged brass forge lamp */}
          <rect x="1" y="0" width="3" height="1" fill={sconceColor} />
          <rect x="0" y="1" width="5" height="4" fill={sconceColor} />
          <rect x="1" y="2" width="3" height="2" fill={glowColor} />
          <rect x="2" y="2" width="1" height="2" fill={flameColor} />
          <rect x="1" y="5" width="3" height="1" fill="#080B16" />
          <rect x="2" y="6" width="1" height="1" fill={sconceColor} />
        </>
      )}

      {architecture === 'arcane-spire' && (
        <>
          {/* Levitating faceted arcane crystal */}
          <rect x="2" y="0" width="1" height="1" fill={flameColor} />
          <rect x="1" y="1" width="3" height="3" fill={glowColor} />
          <rect x="2" y="1" width="1" height="2" fill={flameColor} />
          <rect x="2" y="4" width="1" height="1" fill={glowColor} />
          <rect x="1" y="6" width="3" height="1" fill={sconceColor} />
        </>
      )}

      {architecture === 'jojo-obelisk' && (
        <>
          {/* Gilded Art-Déco brazier */}
          <rect x="2" y="0" width="1" height="1" fill={flameColor} />
          <rect x="1" y="1" width="3" height="2" fill={glowColor} />
          <rect x="0" y="3" width="5" height="1" fill={sconceColor} />
          <rect x="1" y="4" width="3" height="1" fill={sconceColor} />
          <rect x="2" y="5" width="1" height="1" fill={sconceColor} />
          <rect x="1" y="6" width="3" height="1" fill="#080B16" />
        </>
      )}
    </svg>
  );
};

/* ============================================================================
   7-FLOOR ARCHITECTURAL ORNAMENTAL PROGRESSION (REPLACES REPEATED ANSWER TEXT)
   Strictly symmetric on the 50% axis. Distinguishes:
   - 10 architectures
   - 4 states (locked / active / completed / failed)
   - 4 floor tiers (1–2 sturdy, 3–5 double/rich, 6 ornate, 7 summit sanctuary)
   ============================================================================ */

const FloorCentralOrnament: React.FC<{
  architecture: TowerArchitecture;
  status: TowerLevelStatus;
  progressionTier: 1 | 2 | 3 | 4;
  isUrgent: boolean;
  isExtreme: boolean;
  team?: VersusTeam;
  palette: TowerPalette;
}> = ({
  architecture,
  status,
  progressionTier,
  isUrgent,
  isExtreme,
  team,
  palette,
}) => {
  const isLocked = status === 'locked';
  const isActive = status === 'active';
  const isCompleted = status === 'completed';
  const isFailed = status === 'failed';

  const outline = '#080B16';
  let frameColor = isLocked ? PIXEL_PALETTE.slate : palette.roofHi;
  let glassOuter = isLocked
    ? '#10162A'
    : isActive
      ? palette.accentText
      : palette.accentHighlight;
  let glassCore = isLocked
    ? '#1A2442'
    : isActive
      ? '#FFFDF7'
      : '#FCE6A6';
  let crestColor = isLocked ? PIXEL_PALETTE.slate : palette.accentHighlight;

  if (isFailed) {
    frameColor = '#B05B63';
    glassOuter = '#3A1822';
    glassCore = '#6E2B32';
    crestColor = '#F2ACA6';
  } else if (isActive && isUrgent) {
    frameColor = '#F2ACA6';
    glassOuter = '#D87872';
    glassCore = '#FCE6A6';
    crestColor = '#FCE6A6';
  } else if (team === 'red' && !isLocked) {
    frameColor = '#F2ACA6';
    glassOuter = '#B05B63';
    glassCore = '#F2ACA6';
    crestColor = '#FCE6A6';
  } else if (team === 'blue' && !isLocked) {
    frameColor = '#77D8D5';
    glassOuter = '#237A91';
    glassCore = '#B4EDE8';
    crestColor = '#77D8D5';
  } else if (isExtreme && !isLocked) {
    frameColor = '#F0C66A';
    glassOuter = '#8E4340';
    glassCore = '#FCE6A6';
    crestColor = '#FCE6A6';
  } else if (isCompleted) {
    // Rich golden-stained completed seal distinguishes completed floors cleanly from active
    frameColor = '#F0C66A';
    glassOuter = palette.roofMain;
    glassCore = '#FCE6A6';
    crestColor = '#FFFDF7';
  }

  // Crisp 2px pixel grid: 56px × 24px -> viewBox 28 × 12 (center x = 14)
  return (
    <svg
      width="56"
      height="24"
      viewBox="0 0 28 12"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="block shrink-0"
      data-floor-ornament-tier={progressionTier}
      data-floor-ornament-state={status}
    >
      {/* Tier 4 (Floor 7 Summit): radiant royal arch surround behind architecture emblem */}
      {progressionTier === 4 && (
        <>
          <rect x="2" y="1" width="24" height="10" fill={outline} opacity="0.55" />
          <rect x="3" y="0" width="22" height="1" fill={crestColor} opacity={isLocked ? 0.4 : 0.9} />
          <rect x="1" y="4" width="2" height="4" fill={crestColor} opacity={isLocked ? 0.35 : 0.85} />
          <rect x="25" y="4" width="2" height="4" fill={crestColor} opacity={isLocked ? 0.35 : 0.85} />
        </>
      )}

      {/* Tier 3 (Floor 6 Pre-Summit): ornate side medallions */}
      {progressionTier === 3 && (
        <>
          <rect x="2" y="4" width="2" height="4" fill={frameColor} opacity={isLocked ? 0.45 : 0.85} />
          <rect x="24" y="4" width="2" height="4" fill={frameColor} opacity={isLocked ? 0.45 : 0.85} />
          <rect x="6" y="0" width="16" height="1" fill={frameColor} opacity={isLocked ? 0.4 : 0.8} />
        </>
      )}

      {/* Architecture-specific central chamber window / emblem (all 10 architectures distinct!) */}
      {architecture === 'pagoda' && (
        <>
          {/* Pagoda temple lattice bay + ceremonial mon crest */}
          {progressionTier === 1 ? (
            <>
              <rect x="9" y="2" width="10" height="8" fill={frameColor} />
              <rect x="10" y="3" width="8" height="6" fill={glassOuter} />
              <rect x="11" y="4" width="6" height="4" fill={glassCore} />
              <rect x="13" y="3" width="2" height="6" fill={outline} />
              <rect x="10" y="5" width="8" height="1" fill={outline} />
            </>
          ) : (
            <>
              <rect x="5" y="2" width="7" height="8" fill={frameColor} />
              <rect x="6" y="3" width="5" height="6" fill={glassOuter} />
              <rect x="7" y="4" width="3" height="4" fill={glassCore} />
              <rect x="8" y="3" width="1" height="6" fill={outline} />

              <rect x="16" y="2" width="7" height="8" fill={frameColor} />
              <rect x="17" y="3" width="5" height="6" fill={glassOuter} />
              <rect x="18" y="4" width="3" height="4" fill={glassCore} />
              <rect x="19" y="3" width="1" height="6" fill={outline} />

              <rect x="13" y="3" width="2" height="6" fill={crestColor} />
            </>
          )}
        </>
      )}

      {architecture === 'shinobi-tower' && (
        <>
          {/* Shinobi horizontal shoji transom + dark lacquered diamond clan seal */}
          <rect x="5" y="2" width="18" height="8" fill={outline} />
          <rect x="6" y="3" width="16" height="6" fill={frameColor} />
          <rect x="7" y="4" width="5" height="4" fill={glassOuter} />
          <rect x="8" y="5" width="3" height="2" fill={glassCore} />
          <rect x="16" y="4" width="5" height="4" fill={glassOuter} />
          <rect x="17" y="5" width="3" height="2" fill={glassCore} />
          {/* Central shinobi diamond scroll crest */}
          <rect x="13" y="2" width="2" height="8" fill={crestColor} />
          <rect x="12" y="4" width="4" height="4" fill={crestColor} />
          <rect x="13" y="5" width="2" height="2" fill={outline} />
          {progressionTier >= 3 && (
            <>
              <rect x="5" y="2" width="18" height="1" fill={crestColor} />
              <rect x="5" y="9" width="18" height="1" fill={crestColor} />
            </>
          )}
        </>
      )}

      {architecture === 'pirate-mast' && (
        <>
          {/* Brass naval portholes (1 on base floors, twin + helm emblem on upper floors) */}
          {progressionTier === 1 ? (
            <>
              <rect x="10" y="2" width="8" height="8" fill={frameColor} />
              <rect x="11" y="3" width="6" height="6" fill={glassOuter} />
              <rect x="12" y="4" width="4" height="4" fill={glassCore} />
              <rect x="11" y="3" width="1" height="1" fill={outline} />
              <rect x="16" y="3" width="1" height="1" fill={outline} />
              <rect x="11" y="8" width="1" height="1" fill={outline} />
              <rect x="16" y="8" width="1" height="1" fill={outline} />
            </>
          ) : (
            <>
              <rect x="5" y="3" width="6" height="6" fill={frameColor} />
              <rect x="6" y="4" width="4" height="4" fill={glassOuter} />
              <rect x="7" y="5" width="2" height="2" fill={glassCore} />

              <rect x="17" y="3" width="6" height="6" fill={frameColor} />
              <rect x="18" y="4" width="4" height="4" fill={glassOuter} />
              <rect x="19" y="5" width="2" height="2" fill={glassCore} />

              {/* Center ship-wheel / anchor motif */}
              <rect x="13" y="2" width="2" height="8" fill={crestColor} />
              <rect x="12" y="5" width="4" height="2" fill={crestColor} />
            </>
          )}
        </>
      )}

      {architecture === 'fortress-wall' && (
        <>
          {/* Medieval arched castle embrasures */}
          {progressionTier === 1 ? (
            <>
              <rect x="11" y="2" width="6" height="8" fill={frameColor} />
              <rect x="12" y="1" width="4" height="1" fill={frameColor} />
              <rect x="12" y="3" width="4" height="6" fill={glassOuter} />
              <rect x="13" y="4" width="2" height="4" fill={glassCore} />
            </>
          ) : (
            <>
              <rect x="6" y="2" width="5" height="8" fill={frameColor} />
              <rect x="7" y="1" width="3" height="1" fill={frameColor} />
              <rect x="7" y="3" width="3" height="6" fill={glassOuter} />
              <rect x="8" y="4" width="1" height="4" fill={glassCore} />

              <rect x="17" y="2" width="5" height="8" fill={frameColor} />
              <rect x="18" y="1" width="3" height="1" fill={frameColor} />
              <rect x="18" y="3" width="3" height="6" fill={glassOuter} />
              <rect x="19" y="4" width="1" height="4" fill={glassCore} />

              {/* Center heraldic shield */}
              <rect x="12" y="3" width="4" height="5" fill={crestColor} />
              <rect x="13" y="8" width="2" height="1" fill={crestColor} />
            </>
          )}
        </>
      )}

      {architecture === 'cyber-spire' && (
        <>
          {/* Tech holo-viewport & segmented energy bars */}
          <rect x="5" y="2" width="18" height="8" fill={outline} />
          <rect x="6" y="2" width="16" height="1" fill={frameColor} />
          <rect x="6" y="9" width="16" height="1" fill={frameColor} />
          <rect x="7" y="4" width="14" height="4" fill={glassOuter} />
          {progressionTier === 1 ? (
            <rect x="10" y="5" width="8" height="2" fill={glassCore} />
          ) : (
            <>
              <rect x="8" y="5" width="4" height="2" fill={glassCore} />
              <rect x="13" y="4" width="2" height="4" fill={crestColor} />
              <rect x="16" y="5" width="4" height="2" fill={glassCore} />
            </>
          )}
        </>
      )}

      {architecture === 'cursed-shrine' && (
        <>
          {/* Sacred shrine sanctuary doors & talisman seal */}
          <rect x="6" y="2" width="16" height="8" fill={frameColor} />
          <rect x="7" y="3" width="14" height="6" fill={glassOuter} />
          <rect x="8" y="4" width="4" height="4" fill={glassCore} />
          <rect x="16" y="4" width="4" height="4" fill={glassCore} />
          {/* Center mystic ward seal */}
          <rect x="12" y="2" width="4" height="8" fill={outline} />
          <rect x="13" y="3" width="2" height="6" fill={crestColor} />
          {progressionTier >= 3 && (
            <rect x="11" y="5" width="6" height="2" fill={crestColor} />
          )}
        </>
      )}

      {architecture === 'arena-stadium' && (
        <>
          {/* Stadium viewing gallery & champion scoreboard frame */}
          <rect x="5" y="2" width="18" height="8" fill={frameColor} />
          <rect x="6" y="3" width="16" height="6" fill={outline} />
          <rect x="7" y="4" width="14" height="4" fill={glassOuter} />
          {progressionTier === 1 ? (
            <rect x="9" y="5" width="10" height="2" fill={glassCore} />
          ) : (
            <>
              <rect x="8" y="4" width="3" height="4" fill={glassCore} />
              <rect x="12" y="4" width="4" height="4" fill={crestColor} />
              <rect x="17" y="4" width="3" height="4" fill={glassCore} />
            </>
          )}
        </>
      )}

      {architecture === 'alchemy-foundry' && (
        <>
          {/* Alchemical transmutation window & brass valve frame */}
          <rect x="6" y="2" width="16" height="8" fill={frameColor} />
          <rect x="7" y="3" width="14" height="6" fill={outline} />
          <rect x="8" y="4" width="12" height="4" fill={glassOuter} />
          <rect x="12" y="3" width="4" height="6" fill={crestColor} />
          <rect x="13" y="4" width="2" height="4" fill={glassCore} />
          {progressionTier >= 2 && (
            <>
              <rect x="9" y="5" width="2" height="2" fill={glassCore} />
              <rect x="17" y="5" width="2" height="2" fill={glassCore} />
            </>
          )}
        </>
      )}

      {architecture === 'arcane-spire' && (
        <>
          {/* Gothic stained-glass lancet & central rose crystal */}
          <rect x="7" y="2" width="4" height="8" fill={frameColor} />
          <rect x="8" y="3" width="2" height="6" fill={glassOuter} />
          <rect x="17" y="2" width="4" height="8" fill={frameColor} />
          <rect x="18" y="3" width="2" height="6" fill={glassOuter} />
          {/* Center diamond arcane rose */}
          <rect x="13" y="2" width="2" height="8" fill={crestColor} />
          <rect x="12" y="4" width="4" height="4" fill={glassCore} />
          {progressionTier >= 3 && (
            <rect x="13" y="5" width="2" height="2" fill={crestColor} />
          )}
        </>
      )}

      {architecture === 'jojo-obelisk' && (
        <>
          {/* Art-Déco gilded sunburst relief & marble colonnade */}
          <rect x="6" y="2" width="16" height="8" fill={frameColor} />
          <rect x="7" y="3" width="14" height="6" fill={glassOuter} />
          <rect x="9" y="4" width="2" height="4" fill={glassCore} />
          <rect x="17" y="4" width="2" height="4" fill={glassCore} />
          <rect x="12" y="3" width="4" height="6" fill={crestColor} />
          <rect x="13" y="4" width="2" height="4" fill={glassCore} />
        </>
      )}

      {/* Completed-floor royal seal shimmer dot on center */}
      {isCompleted && !isFailed && (
        <rect x="13" y="1" width="2" height="1" fill="#FFFDF7" />
      )}
    </svg>
  );
};

/* ============================================================================
   10 INDIVIDUAL NON-STRETCHED ARCHITECTURAL BASE PEDESTALS (212×44 · 2px GRID)
   ============================================================================ */

const ArchitecturePedestal: React.FC<{
  architecture: TowerArchitecture;
  palette: TowerPalette;
  showcase?: boolean;
}> = ({ architecture, palette, showcase = false }) => {
  const widthPx = showcase ? 220 : PEDESTAL_WIDTH_PX;
  const heightPx = 44;
  const cols = Math.round(widthPx / 2); // 106 (or 110 in showcase)
  const rows = Math.round(heightPx / 2); // 22
  const mid = Math.floor(cols / 2);

  const main = palette.pedestalMain;
  const trim = palette.pedestalHi;
  const hi = palette.pedestalAccent;
  const dark = palette.pedestalShadow;
  const outline = '#080B16';

  return (
    <svg
      width={widthPx}
      height={heightPx}
      viewBox={`0 0 ${cols} ${rows}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="block shrink-0"
      data-pedestal-arch={architecture}
    >
      {/* Unified ground shadow foundation */}
      <rect x="0" y="20" width={cols} height="2" fill={outline} />

      {architecture === 'pagoda' && (
        <>
          {/* Stepped temple stone foundation + vermilion entrance + twin stone lanterns */}
          <rect x="8" y="0" width={cols - 16} height="3" fill={main} />
          <rect x="6" y="3" width={cols - 12} height="2" fill={trim} />
          <rect x="4" y="5" width={cols - 8} height="9" fill={dark} />
          <rect x="4" y="5" width={cols - 8} height="1" fill={outline} />
          {/* Temple pillars */}
          <rect x="12" y="5" width="4" height="11" fill={main} />
          <rect x={cols - 16} y="5" width="4" height="11" fill={main} />
          <rect x="13" y="5" width="1" height="11" fill={hi} />
          <rect x={cols - 14} y="5" width="1" height="11" fill={hi} />
          {/* Twin stone lanterns */}
          <rect x="22" y="8" width="5" height="6" fill={trim} />
          <rect x="23" y="9" width="3" height="2" fill={hi} />
          <rect x={cols - 27} y="8" width="5" height="6" fill={trim} />
          <rect x={cols - 26} y="9" width="3" height="2" fill={hi} />
          {/* Central vermilion temple doorway & stepped stairs */}
          <rect x={mid - 12} y="6" width="24" height="10" fill={main} />
          <rect x={mid - 9} y="8" width="18" height="8" fill={outline} />
          <rect x={mid - 11} y="6" width="22" height="1" fill={hi} />
          <rect x="2" y="14" width={cols - 4} height="3" fill={trim} />
          <rect x="0" y="17" width={cols} height="3" fill={main} />
          <rect x={mid - 14} y="15" width="28" height="2" fill={hi} />
          <rect x={mid - 16} y="18" width="32" height="2" fill={trim} />
        </>
      )}

      {architecture === 'pirate-mast' && (
        <>
          {/* Curved galleon ship hull + brass portholes + anchor keel emblem */}
          <rect x="6" y="0" width={cols - 12} height="3" fill={trim} />
          <rect x="2" y="3" width={cols - 4} height="5" fill={main} />
          <rect x="4" y="8" width={cols - 8} height="5" fill={dark} />
          <rect x="8" y="13" width={cols - 16} height="4" fill={main} />
          <rect x="14" y="17" width={cols - 28} height="3" fill={dark} />
          {/* Plank trim lines */}
          <rect x="4" y="6" width={cols - 8} height="1" fill={outline} />
          <rect x="6" y="11" width={cols - 12} height="1" fill={outline} />
          {/* Symmetric brass portholes */}
          {[16, 30, cols - 34, cols - 20].map((px) => (
            <g key={px}>
              <rect x={px} y="8" width="4" height="4" fill={trim} />
              <rect x={px + 1} y="9" width="2" height="2" fill={hi} />
            </g>
          ))}
          {/* Central ship anchor emblem */}
          <rect x={mid - 6} y="5" width="12" height="11" fill={outline} />
          <rect x={mid - 1} y="6" width="2" height="8" fill={hi} />
          <rect x={mid - 4} y="8" width="8" height="1" fill={hi} />
          <rect x={mid - 4} y="13" width="8" height="2" fill={hi} />
        </>
      )}

      {architecture === 'fortress-wall' && (
        <>
          {/* Fortified stone gatehouse + iron portcullis archway + side buttresses */}
          <rect x="6" y="0" width={cols - 12} height="3" fill={trim} />
          <rect x="4" y="3" width={cols - 8} height="14" fill={main} />
          {/* Side buttresses */}
          <rect x="2" y="6" width="8" height="14" fill={trim} />
          <rect x={cols - 10} y="6" width="8" height="14" fill={trim} />
          <rect x="14" y="5" width="5" height="12" fill={dark} />
          <rect x={cols - 19} y="5" width="5" height="12" fill={dark} />
          {/* Arched castle gate & portcullis bars */}
          <rect x={mid - 11} y="5" width="22" height="15" fill={outline} />
          <rect x={mid - 9} y="4" width="18" height="2" fill={trim} />
          <rect x={mid - 7} y="6" width="2" height="12" fill={trim} />
          <rect x={mid - 1} y="6" width="2" height="12" fill={trim} />
          <rect x={mid + 5} y="6" width="2" height="12" fill={trim} />
          <rect x={mid - 10} y="10" width="20" height="1" fill={trim} />
          <rect x={mid - 10} y="14" width="20" height="1" fill={trim} />
          <rect x="0" y="17" width={cols} height="3" fill={dark} />
        </>
      )}

      {architecture === 'shinobi-tower' && (
        <>
          {/* Tiered shinobi stonework foundation + central clan scroll banner */}
          <rect x="8" y="0" width={cols - 16} height="3" fill={main} />
          <rect x="5" y="3" width={cols - 10} height="6" fill={dark} />
          <rect x="2" y="9" width={cols - 4} height="7" fill={main} />
          <rect x="0" y="16" width={cols} height="4" fill={dark} />
          {/* Diagonal stonework joints */}
          <rect x="12" y="9" width="2" height="7" fill={outline} />
          <rect x={cols - 14} y="9" width="2" height="7" fill={outline} />
          <rect x="24" y="4" width="2" height="12" fill={outline} />
          <rect x={cols - 26} y="4" width="2" height="12" fill={outline} />
          {/* Twin wooden lamps */}
          <rect x="17" y="5" width="4" height="4" fill={hi} />
          <rect x={cols - 21} y="5" width="4" height="4" fill={hi} />
          {/* Hanging clan scroll banner */}
          <rect x={mid - 8} y="2" width="16" height="2" fill={trim} />
          <rect x={mid - 6} y="4" width="12" height="13" fill={main} />
          <rect x={mid - 4} y="6" width="8" height="9" fill={outline} />
          <rect x={mid - 2} y="8" width="4" height="5" fill={hi} />
        </>
      )}

      {architecture === 'cyber-spire' && (
        <>
          {/* Armored sci-fi reactor plinth + glowing central energy core + angled struts */}
          <rect x="10" y="0" width={cols - 20} height="3" fill={main} />
          <rect x="4" y="3" width={cols - 8} height="4" fill={dark} />
          <rect x="2" y="7" width={cols - 4} height="9" fill={main} />
          <rect x="0" y="16" width={cols} height="4" fill={dark} />
          {/* Neon horizontal power rails */}
          <rect x="6" y="4" width={cols - 12} height="1" fill={hi} />
          <rect x="4" y="14" width={cols - 8} height="1" fill={trim} />
          {/* Cooling vents */}
          <rect x="12" y="9" width="10" height="4" fill={outline} />
          <rect x="14" y="10" width="6" height="2" fill={trim} />
          <rect x={cols - 22} y="9" width="10" height="4" fill={outline} />
          <rect x={cols - 20} y="10" width="6" height="2" fill={trim} />
          {/* Central pulsing energy core */}
          <rect x={mid - 10} y="6" width="20" height="10" fill={outline} />
          <rect x={mid - 7} y="8" width="14" height="6" fill={trim} />
          <rect x={mid - 4} y="9" width="8" height="4" fill={hi} />
          <rect x={mid - 2} y="10" width="4" height="2" fill="#FFFDF7" />
        </>
      )}

      {architecture === 'cursed-shrine' && (
        <>
          {/* Sealed shrine altar foundation + sacred shimenawa rope + ward seal */}
          <rect x="8" y="0" width={cols - 16} height="3" fill={main} />
          <rect x="4" y="3" width={cols - 8} height="11" fill={dark} />
          <rect x="10" y="3" width="5" height="13" fill={main} />
          <rect x={cols - 15} y="3" width="5" height="13" fill={main} />
          {/* Sacred shimenawa rope + hanging white shide */}
          <rect x="10" y="5" width={cols - 20} height="2" fill={trim} />
          <rect x="22" y="7" width="3" height="4" fill="#FFFDF7" />
          <rect x={cols - 25} y="7" width="3" height="4" fill="#FFFDF7" />
          {/* Central cursed ward altar */}
          <rect x={mid - 10} y="7" width="20" height="9" fill={outline} />
          <rect x={mid - 6} y="8" width="12" height="7" fill={main} />
          <rect x={mid - 2} y="9" width="4" height="5" fill={hi} />
          {/* Stone altar steps */}
          <rect x="2" y="14" width={cols - 4} height="3" fill={trim} />
          <rect x="0" y="17" width={cols} height="3" fill={main} />
        </>
      )}

      {architecture === 'arena-stadium' && (
        <>
          {/* Grand tournament tunnel + stepped champion podium + side light strips */}
          <rect x="6" y="0" width={cols - 12} height="3" fill={trim} />
          <rect x="2" y="3" width={cols - 4} height="13" fill={main} />
          <rect x="0" y="16" width={cols} height="4" fill={dark} />
          {/* Side scoreboard glow strips */}
          <rect x="8" y="6" width="16" height="4" fill={outline} />
          <rect x="10" y="7" width="12" height="2" fill={hi} />
          <rect x={cols - 24} y="6" width="16" height="4" fill={outline} />
          <rect x={cols - 22} y="7" width="12" height="2" fill={hi} />
          {/* Central stadium tunnel & stepped podium */}
          <rect x={mid - 12} y="5" width="24" height="12" fill={outline} />
          <rect x={mid - 14} y="15" width="28" height="2" fill={trim} />
          <rect x={mid - 8} y="12" width="16" height="5" fill={hi} />
          <rect x={mid - 16} y="17" width="32" height="3" fill={trim} />
        </>
      )}

      {architecture === 'alchemy-foundry' && (
        <>
          {/* Brick & riveted iron alchemical furnace + glowing molten grate + brass pipes */}
          <rect x="6" y="0" width={cols - 12} height="3" fill={trim} />
          <rect x="3" y="3" width={cols - 6} height="13" fill={dark} />
          <rect x="0" y="16" width={cols} height="4" fill={main} />
          {/* Twin vertical brass pipes */}
          <rect x="12" y="2" width="4" height="15" fill={trim} />
          <rect x="13" y="2" width="1" height="15" fill={hi} />
          <rect x={cols - 16} y="2" width="4" height="15" fill={trim} />
          <rect x={cols - 15} y="2" width="1" height="15" fill={hi} />
          {/* Glowing furnace grate */}
          <rect x={mid - 13} y="6" width="26" height="10" fill={main} />
          <rect x={mid - 10} y="8" width="20" height="7" fill={hi} />
          <rect x={mid - 6} y="8" width="2" height="7" fill={outline} />
          <rect x={mid - 1} y="8" width="2" height="7" fill={outline} />
          <rect x={mid + 4} y="8" width="2" height="7" fill={outline} />
        </>
      )}

      {architecture === 'arcane-spire' && (
        <>
          {/* Obsidian sanctum base + central hovering crystal spire + flanking runes */}
          <rect x="10" y="0" width={cols - 20} height="3" fill={trim} />
          <rect x="5" y="3" width={cols - 10} height="11" fill={dark} />
          <rect x="2" y="14" width={cols - 4} height="3" fill={main} />
          <rect x="0" y="17" width={cols} height="3" fill={dark} />
          {/* Flanking glowing arcane runes */}
          <rect x="16" y="6" width="3" height="6" fill={hi} />
          <rect x="22" y="8" width="2" height="4" fill={trim} />
          <rect x={cols - 19} y="6" width="3" height="6" fill={hi} />
          <rect x={cols - 24} y="8" width="2" height="4" fill={trim} />
          {/* Central gothic arch & hovering crystal */}
          <rect x={mid - 10} y="4" width="20" height="12" fill={outline} />
          <rect x={mid - 2} y="5" width="4" height="9" fill={trim} />
          <rect x={mid - 1} y="6" width="2" height="7" fill={hi} />
          <rect x={mid - 4} y="8" width="8" height="3" fill={hi} />
        </>
      )}

      {architecture === 'jojo-obelisk' && (
        <>
          {/* Monumental Art-Déco marble plinth + fluted columns + golden geometric relief */}
          <rect x="6" y="0" width={cols - 12} height="3" fill={hi} />
          <rect x="4" y="3" width={cols - 8} height="11" fill={main} />
          {/* Fluted classical columns */}
          {[10, 20, cols - 24, cols - 14].map((cx) => (
            <g key={cx}>
              <rect x={cx} y="3" width="4" height="12" fill={trim} />
              <rect x={cx + 1} y="3" width="1" height="12" fill={hi} />
            </g>
          ))}
          {/* Central golden geometric sunburst relief */}
          <rect x={mid - 11} y="4" width="22" height="10" fill={outline} />
          <rect x={mid - 9} y="5" width="18" height="8" fill={dark} />
          <rect x={mid - 6} y="6" width="12" height="6" fill={trim} />
          <rect x={mid - 3} y="7" width="6" height="4" fill={hi} />
          <rect x={mid - 1} y="8" width="2" height="2" fill="#FFFDF7" />
          {/* Wide marble monument steps */}
          <rect x="2" y="14" width={cols - 4} height="3" fill={trim} />
          <rect x="0" y="17" width={cols} height="3" fill={hi} />
        </>
      )}
    </svg>
  );
};

/* ============================================================================
   SUBTLE PIXEL WEATHER OVERLAY
   ============================================================================ */

const WeatherOverlay: React.FC<{
  weather: TowerWeatherKind;
  colors: readonly [string, string];
}> = ({ weather, colors }) => {
  const animClass =
    weather === 'embers' ||
    weather === 'ki-sparks' ||
    weather === 'spirit-wisps' ||
    weather === 'arena-sparks' ||
    weather === 'menacing-stars'
      ? 'animate-px-weather-rise'
      : 'animate-px-weather-fall';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden z-0 opacity-70"
    >
      {WEATHER_SLOTS.map((slot, idx) => (
        <span
          key={idx}
          className={`absolute block ${animClass}`}
          style={
            {
              left: slot.left,
              top: slot.top,
              width: `${slot.size}px`,
              height:
                weather === 'petals' || weather === 'neon-rain'
                  ? `${Math.max(2, slot.size - 1)}px`
                  : `${slot.size}px`,
              backgroundColor: idx % 2 === 0 ? colors[0] : colors[1],
              boxShadow: `0 0 0 1px rgba(8, 11, 22, 0.55)`,
              '--wx': slot.wx,
              '--dur': slot.dur,
              animationDelay: slot.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};

/* ============================================================================
   FEET-ORIGIN BEHIND-CHARACTER VFX (NEVER OVERLAPS FACE OR TORSO)
   ============================================================================ */

const CharacterFeetVfx: React.FC<{
  burstKey: number;
  vfx?: AvatarAscentVfxSpec;
  anchorX: number;
  anchorY: number;
}> = ({ burstKey, vfx, anchorX, anchorY }) => {
  if (burstKey <= 0 || !vfx) return null;

  return (
    <span
      key={burstKey}
      aria-hidden="true"
      className="pointer-events-none absolute z-0"
      style={{
        left: `${anchorX}px`,
        top: `${anchorY - 2}px`,
      }}
    >
      {FEET_ASCENT_VFX.map((p, idx) => (
        <span
          key={idx}
          className="absolute block animate-px-feet-vfx"
          style={
            {
              left: '0px',
              top: '0px',
              width: `${p.size}px`,
              height: `${p.size}px`,
              backgroundColor:
                idx % 2 === 0 ? vfx.primaryColor : vfx.secondaryColor,
              boxShadow: '0 0 0 1px #080B16',
              '--vx': p.vx,
              '--vy': p.vy,
              animationDelay: p.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </span>
  );
};

/* ============================================================================
   UNIFIED CONTINUOUS-CLIMB SESSION TYPES
   ============================================================================ */

interface ActiveAscentSession {
  rafId: number | null;
  lastTimestamp: number | null;
  elapsedMs: number;
  originLevel: number;
  destLevel: number;
  originSlot: number;
  destSlot: number;
  originCol: number;
  destCol: number;
  originCoords: { x: number; y: number };
  destCoords: { x: number; y: number };
  anticipationMs: number;
  travelMs: number;
  landingMs: number;
  isChibi: boolean;
  reducedMotion: boolean;
  hasElasticTether: boolean;
  spriteScale: number;
  landBurstFired: boolean;
}

interface ClimberVisualState {
  phase: AscentPhase;
  animation: AvatarAnimationName;
  frameIndex: number | undefined;
}

/* ============================================================================
   TOWER VISUAL COMPONENT
   ============================================================================ */

const TowerVisualInner: React.FC<TowerVisualProps> = ({
  tiers,
  variant,
  topicId,
  gameMode = 'classic',
  activeAvatarId,
  activeTeam,
  activePlayerColor,
  totalCompletedCount,
  bestInfiniteFloor = 0,
  ascendingLevel = null,
  isUrgent = false,
  celebrateSummit = false,
  celebrateVictory = false,
  showcase = false,
}) => {
  const theme = useMemo(() => getTowerTheme(topicId), [topicId]);
  const palette = theme.palette;
  const finialFrames = useMemo(
    () => getFinialFrames(theme.finial),
    [theme.finial]
  );

  const isInfinite = gameMode === 'infinite';
  const isVersus = gameMode === 'versus';
  const isSurvival = gameMode === 'survival';
  const isSoloMode = !isVersus && !isSurvival;

  const activeTier = tiers.find((t) => t.status === 'active');
  const failedTier = tiers.find((t) => t.status === 'failed');
  const completedCount =
    totalCompletedCount ?? tiers.filter((t) => t.status === 'completed').length;
  const highestVisibleLevel = tiers.reduce((max, t) => Math.max(max, t.level), 1);
  const lowestVisibleLevel = tiers.reduce(
    (min, t) => Math.min(min, t.level),
    highestVisibleLevel
  );

  // Pilot chibi spritesheet activates in Solo modes (Classic & Infinite) when equipped;
  // Versus, Survival, and Showcase remain untouched with classic climber/monument visuals.
  const useChibiAvatar =
    !showcase && isSoloMode && isChibiSpritesheetAvatar(activeAvatarId);
  const activeAvatarDef = useMemo(
    () => getAvatarById(useChibiAvatar ? activeAvatarId : undefined),
    [useChibiAvatar, activeAvatarId]
  );
  const ascentProfile = activeAvatarDef.ascentProfile;

  // Ordered tiers for vertical (top-down: slot 0 = Floor 7, slot 6 = Floor 1) & horizontal (left-to-right)
  const orderedTopDown = useMemo(
    () => [...tiers].sort((a, b) => b.level - a.level),
    [tiers]
  );
  const orderedAscending = useMemo(
    () => [...tiers].sort((a, b) => a.level - b.level),
    [tiers]
  );

  const activeSlotIndex = orderedTopDown.findIndex((t) => t.status === 'active');
  const failedSlotIndex = orderedTopDown.findIndex((t) => t.status === 'failed');
  const highestCompletedSlotIndex = orderedTopDown.findIndex(
    (t) => t.status === 'completed'
  );
  const ascendingOriginSlotIndex =
    ascendingLevel !== null
      ? orderedTopDown.findIndex((t) => t.level === ascendingLevel)
      : -1;
  const ascendingTargetSlotIndex =
    ascendingLevel !== null
      ? (() => {
          const nextIdx = orderedTopDown.findIndex(
            (t) => t.level === ascendingLevel + 1
          );
          if (nextIdx >= 0) return nextIdx;
          if (ascendingOriginSlotIndex >= 0) {
            return Math.max(0, ascendingOriginSlotIndex - 1);
          }
          return -1;
        })()
      : -1;

  const logicalTargetSlotIndex = celebrateSummit
    ? 0
    : ascendingTargetSlotIndex >= 0
      ? ascendingTargetSlotIndex
      : activeSlotIndex >= 0
        ? activeSlotIndex
        : failedSlotIndex >= 0
          ? failedSlotIndex
          : highestCompletedSlotIndex >= 0
            ? highestCompletedSlotIndex
            : Math.max(0, orderedTopDown.length - 1);

  const logicalTargetColIndex = useMemo(() => {
    const level = orderedTopDown[logicalTargetSlotIndex]?.level;
    const idx = orderedAscending.findIndex((t) => t.level === level);
    return idx >= 0 ? idx : 0;
  }, [orderedTopDown, orderedAscending, logicalTargetSlotIndex]);

  // Display metrics (anchorX, anchorY) for exact foot contact on the Option A front terrace
  const verticalMetrics = useMemo(
    () =>
      getAvatarDisplayMetrics(
        activeAvatarDef,
        useChibiAvatar ? VERTICAL_CHIBI_WIDTH_PX : VERTICAL_CLASSIC_WIDTH_PX,
        'idle'
      ),
    [activeAvatarDef, useChibiAvatar]
  );
  const horizontalMetrics = useMemo(
    () =>
      getAvatarDisplayMetrics(
        activeAvatarDef,
        useChibiAvatar ? HORIZONTAL_CHIBI_WIDTH_PX : HORIZONTAL_CLASSIC_WIDTH_PX,
        'idle'
      ),
    [activeAvatarDef, useChibiAvatar]
  );

  // Horizontal track measured width for exact gap-aware column centers
  const horizontalTrackRef = useRef<HTMLDivElement | null>(null);
  const [horizontalTrackWidth, setHorizontalTrackWidth] = useState<number>(340);
  const horizontalTrackWidthRef = useRef<number>(340);
  horizontalTrackWidthRef.current = horizontalTrackWidth;

  useEffect(() => {
    if (variant !== 'horizontal') return;
    const node = horizontalTrackRef.current;
    if (!node) return;

    const updateWidth = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0) {
        horizontalTrackWidthRef.current = rect.width;
        setHorizontalTrackWidth(rect.width);
      }
    };

    updateWidth();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateWidth);
      ro.observe(node);
    }
    window.addEventListener('resize', updateWidth);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateWidth);
    };
  }, [variant]);

  // Single unified climber controller state (ZERO conflicting positioning effects!)
  const [climberVisual, setClimberVisual] = useState<ClimberVisualState>({
    phase: 'idle',
    animation: 'idle',
    frameIndex: undefined,
  });
  const [groundedSlotIndex, setGroundedSlotIndex] = useState<number>(
    logicalTargetSlotIndex
  );
  const [climbBurstKey, setClimbBurstKey] = useState(0);
  const [landBurstKey, setLandBurstKey] = useState(0);
  const [stampedLevel, setStampedLevel] = useState<number | null>(null);
  const [failBurstKey, setFailBurstKey] = useState(0);
  const [isTowerCrashing, setIsTowerCrashing] = useState(false);

  const verticalStackRef = useRef<HTMLDivElement | null>(null);
  const climberNodeRef = useRef<HTMLDivElement | null>(null);
  const climberShadowRef = useRef<HTMLSpanElement | null>(null);
  const tetherSvgRef = useRef<SVGSVGElement | null>(null);
  const tetherOutlineRef = useRef<SVGLineElement | null>(null);
  const tetherFillRef = useRef<SVGLineElement | null>(null);
  const tetherShadeRef = useRef<SVGLineElement | null>(null);
  const tetherGripRef = useRef<SVGRectElement | null>(null);

  const ascentSessionRef = useRef<ActiveAscentSession | null>(null);
  const climberVisualRef = useRef<ClimberVisualState>(climberVisual);
  climberVisualRef.current = climberVisual;

  const prevCompletedRef = useRef<number>(completedCount);
  const prevAscendingRef = useRef<number | null>(ascendingLevel);
  const prevFailedLevelRef = useRef<number | null>(failedTier?.level ?? null);
  const prevWindowStartRef = useRef<number>(lowestVisibleLevel);

  // Latest geometry refs so the rAF loop always reads current dimensions cleanly
  const latestMetricsRef = useRef(
    variant === 'vertical' ? verticalMetrics : horizontalMetrics
  );
  latestMetricsRef.current =
    variant === 'vertical' ? verticalMetrics : horizontalMetrics;
  const totalColsRef = useRef(Math.max(1, orderedAscending.length));
  totalColsRef.current = Math.max(1, orderedAscending.length);

  const horizontalHeadroomPx = useChibiAvatar
    ? HORIZONTAL_CHIBI_HEADROOM_PX
    : HORIZONTAL_CLASSIC_HEADROOM_PX;
  const horizontalFeetY = horizontalHeadroomPx + 1;

  const updateElasticTetherDom = (tether: AscentTetherSample) => {
    const svg = tetherSvgRef.current;
    if (!svg) return;
    if (!tether.visible || tether.opacity <= 0.01) {
      svg.style.opacity = '0';
      return;
    }

    svg.style.opacity = tether.opacity.toFixed(2);
    const x1 = tether.fromX.toFixed(1);
    const y1 = tether.fromY.toFixed(1);
    const x2 = tether.toX.toFixed(1);
    const y2 = tether.toY.toFixed(1);

    const outline = tetherOutlineRef.current;
    if (outline) {
      outline.setAttribute('x1', x1);
      outline.setAttribute('y1', y1);
      outline.setAttribute('x2', x2);
      outline.setAttribute('y2', y2);
    }
    const fill = tetherFillRef.current;
    if (fill) {
      fill.setAttribute('x1', x1);
      fill.setAttribute('y1', y1);
      fill.setAttribute('x2', x2);
      fill.setAttribute('y2', y2);
    }
    const shade = tetherShadeRef.current;
    if (shade) {
      shade.setAttribute('x1', (tether.fromX + 1).toFixed(1));
      shade.setAttribute('y1', y1);
      shade.setAttribute('x2', (tether.toX + 1).toFixed(1));
      shade.setAttribute('y2', y2);
    }
    const grip = tetherGripRef.current;
    if (grip) {
      if (tether.anchored) {
        grip.setAttribute('x', (tether.toX - 3).toFixed(1));
        grip.setAttribute('y', (tether.toY - 2).toFixed(1));
        grip.style.opacity = '1';
      } else {
        grip.style.opacity = '0';
      }
    }
  };

  // Apply GPU-composited translate3d directly to dedicated imperative motion node (0 React re-renders!)
  const applyClimberTransform = (
    feetX: number,
    feetY: number,
    airborneFactor: number,
    spriteOffsetY: number = 0,
    tether: AscentTetherSample = HIDDEN_TETHER
  ) => {
    const m = latestMetricsRef.current;
    const leftPx = Math.round((feetX - m.anchorX) * 100) / 100;
    const topPx = Math.round((feetY - m.anchorY + spriteOffsetY) * 100) / 100;
    const nextTransform = `translate3d(${leftPx}px, ${topPx}px, 0)`;

    const node = climberNodeRef.current;
    if (node) {
      node.style.transform = nextTransform;
    }

    const shadow = climberShadowRef.current;
    if (shadow) {
      const scaleX = Math.max(0.45, 1 - airborneFactor * 0.45);
      const opacity = Math.max(0.16, 0.52 - airborneFactor * 0.34);
      const shadowCounterY = Math.round(-spriteOffsetY * 100) / 100;
      shadow.style.transform = `translate3d(-50%, ${shadowCounterY}px, 0) scaleX(${scaleX.toFixed(2)})`;
      shadow.style.opacity = opacity.toFixed(2);
    }

    updateElasticTetherDom(tether);
  };

  const stopActiveAscent = () => {
    const session = ascentSessionRef.current;
    if (session?.rafId !== null && session?.rafId !== undefined) {
      window.cancelAnimationFrame(session.rafId);
    }
    ascentSessionRef.current = null;
    updateElasticTetherDom(HIDDEN_TETHER);
  };

  // Measures actual rendered terrace coordinates from the DOM, falling back cleanly to deterministic geometry
  const getSlotFeetCoordinates = (
    slotIdx: number,
    colIdx: number,
    level?: number
  ): { x: number; y: number } => {
    if (variant === 'vertical') {
      const stack = verticalStackRef.current;
      if (stack && typeof level === 'number') {
        const plat = stack.querySelector<HTMLElement>(
          `[data-platform-level="${level}"]`
        );
        if (plat) {
          const stackRect = stack.getBoundingClientRect();
          const platRect = plat.getBoundingClientRect();
          if (stackRect.height > 0 && platRect.height > 0) {
            return {
              x: Math.round((platRect.left - stackRect.left + platRect.width / 2) * 100) / 100,
              y: Math.round((platRect.top - stackRect.top + 1) * 100) / 100,
            };
          }
        }
      }
      return {
        x: TOWER_AXIS_X_PX,
        y: getVerticalFloorFeetY(slotIdx),
      };
    }

    const track = horizontalTrackRef.current;
    if (track && typeof level === 'number') {
      const tile = track.querySelector<HTMLElement>(
        `[data-horizontal-level="${level}"]`
      );
      if (tile) {
        const trackRect = track.getBoundingClientRect();
        const tileRect = tile.getBoundingClientRect();
        if (trackRect.width > 0 && tileRect.width > 0) {
          return {
            x: Math.round((tileRect.left - trackRect.left + tileRect.width / 2) * 100) / 100,
            y: Math.round((tileRect.top - trackRect.top + 1) * 100) / 100,
          };
        }
      }
    }

    return {
      x: getHorizontalColumnCenterPx(
        colIdx,
        totalColsRef.current,
        horizontalTrackWidthRef.current
      ),
      y: horizontalFeetY,
    };
  };

  // Safe visibility & unmount cleanup: if the tab hides mid-flight, finish cleanly on destination terrace
  useEffect(() => {
    const unsubscribe = subscribePageVisibility((hidden) => {
      if (!hidden) return;
      const session = ascentSessionRef.current;
      if (!session) return;
      if (session.rafId !== null) {
        window.cancelAnimationFrame(session.rafId);
      }
      const destCoords = getSlotFeetCoordinates(
        session.destSlot,
        session.destCol,
        session.destLevel
      );
      applyClimberTransform(destCoords.x, destCoords.y, 0, 0, HIDDEN_TETHER);
      ascentSessionRef.current = null;
      setGroundedSlotIndex(session.destSlot);
      setClimberVisual({
        phase: 'idle',
        animation: 'idle',
        frameIndex: undefined,
      });
    });

    return () => {
      unsubscribe();
      stopActiveAscent();
    };
  }, [variant, horizontalFeetY]);

  // SINGLE COORDINATED LAYOUT EFFECT: starts continuous rAF climb OR keeps grounded position in sync.
  // Runs synchronously before paint with an isolated imperative motion node (ZERO teleport/flash!).
  useLayoutEffect(() => {
    const newlyAscending =
      ascendingLevel !== null && ascendingLevel !== prevAscendingRef.current;
    const climbed = newlyAscending || completedCount > prevCompletedRef.current;
    const windowShifted = lowestVisibleLevel !== prevWindowStartRef.current;

    prevAscendingRef.current = ascendingLevel;
    prevCompletedRef.current = completedCount;
    prevWindowStartRef.current = lowestVisibleLevel;

    // CASE 1: A new floor climb was triggered!
    if (climbed && !showcase) {
      stopActiveAscent();

      const sealedLevel =
        ascendingLevel !== null
          ? ascendingLevel
          : activeTier?.level !== undefined
            ? activeTier.level - 1
            : highestVisibleLevel;

      const originSlot =
        ascendingOriginSlotIndex >= 0
          ? ascendingOriginSlotIndex
          : Math.min(orderedTopDown.length - 1, logicalTargetSlotIndex + 1);
      const destSlot = logicalTargetSlotIndex;

      const originLevel = orderedTopDown[originSlot]?.level ?? sealedLevel;
      const destLevel = orderedTopDown[destSlot]?.level ?? sealedLevel + 1;

      const originColFound = orderedAscending.findIndex(
        (t) => t.level === originLevel
      );
      const destColFound = orderedAscending.findIndex(
        (t) => t.level === destLevel
      );
      const originCol =
        originColFound >= 0 ? originColFound : Math.max(0, logicalTargetColIndex - 1);
      const destCol = destColFound >= 0 ? destColFound : logicalTargetColIndex;

      const reducedMotion =
        typeof window !== 'undefined' &&
        Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

      setStampedLevel(sealedLevel);
      if (!reducedMotion) {
        setClimbBurstKey((k) => k + 1);
      }

      // Snap immediately ONLY if tab is hidden or origin === destination (e.g., Floor 7 summit)
      // Under prefers-reduced-motion we STILL animate a calm straight-line climb (never 0ms teleport!)
      if (isDocumentHidden() || originSlot === destSlot) {
        const destCoords = getSlotFeetCoordinates(destSlot, destCol, destLevel);
        applyClimberTransform(destCoords.x, destCoords.y, 0, 0, HIDDEN_TETHER);
        setGroundedSlotIndex(destSlot);
        setClimberVisual({
          phase: 'idle',
          animation: 'idle',
          frameIndex: undefined,
        });
        return;
      }

      // Snapshot real DOM coordinates once at climb launch so target never jitters mid-flight
      const originCoords = getSlotFeetCoordinates(originSlot, originCol, originLevel);
      const destCoords = getSlotFeetCoordinates(destSlot, destCol, destLevel);

      // Immediately lock visual position on ORIGIN terrace before first paint (ZERO teleport!)
      applyClimberTransform(originCoords.x, originCoords.y, 0, 0, HIDDEN_TETHER);
      setGroundedSlotIndex(originSlot);

      const initialVisual: ClimberVisualState = {
        phase: 'anticipation',
        animation: 'climb',
        frameIndex: 0,
      };
      climberVisualRef.current = initialVisual;
      setClimberVisual(initialVisual);

      const session: ActiveAscentSession = {
        rafId: null,
        lastTimestamp: null,
        elapsedMs: 0,
        originLevel,
        destLevel,
        originSlot,
        destSlot,
        originCol,
        destCol,
        originCoords,
        destCoords,
        anticipationMs: Math.max(80, ascentProfile.anticipationMs),
        travelMs: Math.max(200, ascentProfile.travelMs),
        landingMs: Math.max(120, ascentProfile.landingMs),
        isChibi: useChibiAvatar,
        reducedMotion,
        hasElasticTether:
          useChibiAvatar && ascentProfile.style === 'elastic-grapple',
        spriteScale: latestMetricsRef.current.scale,
        landBurstFired: false,
      };
      ascentSessionRef.current = session;

      const tick = (now: number) => {
        const currentSession = ascentSessionRef.current;
        if (!currentSession || currentSession !== session) return;

        // Lazy clock + clamped frame delta prevents frame-1 stalls from skipping climb phases
        const clock = advanceAscentElapsedMs(
          currentSession.elapsedMs,
          currentSession.lastTimestamp,
          now
        );
        currentSession.elapsedMs = clock.elapsedMs;
        currentSession.lastTimestamp = clock.lastTimestamp;

        const sample = sampleAscentFrame({
          elapsedMs: currentSession.elapsedMs,
          originX: currentSession.originCoords.x,
          originY: currentSession.originCoords.y,
          destX: currentSession.destCoords.x,
          destY: currentSession.destCoords.y,
          anticipationMs: currentSession.anticipationMs,
          travelMs: currentSession.travelMs,
          landingMs: currentSession.landingMs,
          orientation: variant,
          isChibi: currentSession.isChibi,
          reducedMotion: currentSession.reducedMotion,
          hasElasticTether: currentSession.hasElasticTether,
          spriteScale: currentSession.spriteScale,
        });

        applyClimberTransform(
          sample.x,
          sample.y,
          sample.airborneFactor,
          sample.spriteOffsetY,
          sample.tether
        );

        if (sample.phase === 'land' && !currentSession.landBurstFired) {
          currentSession.landBurstFired = true;
          if (!currentSession.reducedMotion) {
            setLandBurstKey((k) => k + 1);
          }
          setGroundedSlotIndex(currentSession.destSlot);
        }

        const prevVis = climberVisualRef.current;
        if (
          prevVis.phase !== sample.phase ||
          prevVis.animation !== sample.animation ||
          prevVis.frameIndex !== sample.frameIndex
        ) {
          const nextVis: ClimberVisualState = {
            phase: sample.phase,
            animation: sample.animation,
            frameIndex: sample.frameIndex,
          };
          climberVisualRef.current = nextVis;
          setClimberVisual(nextVis);
        }

        if (sample.completed) {
          ascentSessionRef.current = null;
          setGroundedSlotIndex(currentSession.destSlot);
          return;
        }

        currentSession.rafId = window.requestAnimationFrame(tick);
      };

      session.rafId = window.requestAnimationFrame(tick);
      return;
    }

    // CASE 2: An ascent is currently in progress!
    // NEVER overwrite its coordinates with logicalTargetSlotIndex!
    if (ascentSessionRef.current) {
      // Only re-index if Infinite Mode shifted its 7-floor window unexpectedly mid-ascent
      if (windowShifted) {
        const sess = ascentSessionRef.current;
        const newOriginSlot = orderedTopDown.findIndex(
          (t) => t.level === sess.originLevel
        );
        const newDestSlot = orderedTopDown.findIndex(
          (t) => t.level === sess.destLevel
        );
        if (newOriginSlot >= 0 && newDestSlot >= 0) {
          sess.originSlot = newOriginSlot;
          sess.destSlot = newDestSlot;
          const newOriginCol = orderedAscending.findIndex(
            (t) => t.level === sess.originLevel
          );
          const newDestCol = orderedAscending.findIndex(
            (t) => t.level === sess.destLevel
          );
          if (newOriginCol >= 0) sess.originCol = newOriginCol;
          if (newDestCol >= 0) sess.destCol = newDestCol;
          sess.originCoords = getSlotFeetCoordinates(
            sess.originSlot,
            sess.originCol,
            sess.originLevel
          );
          sess.destCoords = getSlotFeetCoordinates(
            sess.destSlot,
            sess.destCol,
            sess.destLevel
          );
        } else {
          // If origin scrolled out of view, finish cleanly on the logical destination terrace
          stopActiveAscent();
          const targetLevel = orderedTopDown[logicalTargetSlotIndex]?.level;
          const destCoords = getSlotFeetCoordinates(
            logicalTargetSlotIndex,
            logicalTargetColIndex,
            targetLevel
          );
          applyClimberTransform(destCoords.x, destCoords.y, 0, 0, HIDDEN_TETHER);
          setGroundedSlotIndex(logicalTargetSlotIndex);
          setClimberVisual({
            phase: 'idle',
            animation: 'idle',
            frameIndex: undefined,
          });
        }
      }
      return;
    }

    // CASE 3: Idle (initial mount, resize, Infinite Mode post-climb window scroll, summit/fail)
    const restingLevel = orderedTopDown[logicalTargetSlotIndex]?.level;
    const restingCoords = getSlotFeetCoordinates(
      logicalTargetSlotIndex,
      logicalTargetColIndex,
      restingLevel
    );
    applyClimberTransform(restingCoords.x, restingCoords.y, 0, 0, HIDDEN_TETHER);
    setGroundedSlotIndex(logicalTargetSlotIndex);
  }, [
    ascendingLevel,
    completedCount,
    lowestVisibleLevel,
    logicalTargetSlotIndex,
    logicalTargetColIndex,
    ascendingOriginSlotIndex,
    orderedTopDown,
    orderedAscending,
    activeTier?.level,
    highestVisibleLevel,
    ascentProfile.style,
    ascentProfile.anticipationMs,
    ascentProfile.travelMs,
    ascentProfile.landingMs,
    useChibiAvatar,
    showcase,
    variant,
    horizontalTrackWidth,
    horizontalFeetY,
  ]);

  // Failure stumble pulse
  useEffect(() => {
    const currentFailed = failedTier?.level ?? null;
    if (currentFailed !== null && currentFailed !== prevFailedLevelRef.current) {
      setFailBurstKey((k) => k + 1);
      setIsTowerCrashing(true);
      const t = window.setTimeout(() => setIsTowerCrashing(false), 520);
      prevFailedLevelRef.current = currentFailed;
      return () => window.clearTimeout(t);
    }
    if (currentFailed === null) {
      prevFailedLevelRef.current = null;
    }
  }, [failedTier?.level]);

  // Climber palette reflects active team in Versus, seat color in Survival, or theme accent in Solo
  const climberPaletteOverrides = useMemo<Record<string, string>>(() => {
    if (isVersus) {
      return activeTeam === 'red'
        ? VERSUS_RED_CLIMBER_OVERRIDES
        : VERSUS_BLUE_CLIMBER_OVERRIDES;
    }
    if (isSurvival && activePlayerColor) {
      return {
        t: activePlayerColor,
        c: activePlayerColor,
        l: '#FCE6A6',
        v: '#2A3759',
      };
    }
    return theme.climberOverrides;
  }, [isVersus, activeTeam, isSurvival, activePlayerColor, theme.climberOverrides]);

  const ascentPhase = climberVisual.phase;
  const isCelebratingWin = celebrateSummit || celebrateVictory;
  const isActivelyClimbing =
    ascentPhase === 'anticipation' || ascentPhase === 'travel';

  const climberFrames = isCelebratingWin
    ? CLIMBER_VICTORY_FRAMES
    : isTowerCrashing || Boolean(failedTier)
      ? CLIMBER_STUMBLE_FRAMES
      : isActivelyClimbing
        ? CLIMBER_LEAP_FRAMES
        : isUrgent
          ? CLIMBER_URGENT_FRAMES
          : CLIMBER_IDLE_FRAMES;

  const classicWrapperAnimClass = isCelebratingWin
    ? 'animate-px-climber-victory'
    : isTowerCrashing
      ? 'animate-px-climber-stumble'
      : isUrgent && ascentPhase === 'idle'
        ? 'animate-px-climber-urgent'
        : '';

  // Zero CSS scale/float distortion on chibi spritesheets during climb or idle
  const chibiWrapperAnimClass = isTowerCrashing
    ? 'animate-px-climber-stumble'
    : isUrgent && ascentPhase === 'idle' && !isCelebratingWin
      ? 'animate-px-climber-urgent'
      : '';

  const chibiAnimation: AvatarAnimationName = isCelebratingWin
    ? 'victory'
    : ascentPhase !== 'idle'
      ? climberVisual.animation
      : 'idle';

  const chibiFrameOverride =
    !isCelebratingWin && ascentPhase !== 'idle'
      ? climberVisual.frameIndex
      : undefined;

  const occupiedLevel = orderedTopDown[groundedSlotIndex]?.level ?? null;

  /* ---------------- COMPACT MOBILE HORIZONTAL THEMED TOWER BAR ---------------- */
  if (variant === 'horizontal') {
    const ordered = orderedAscending;
    const totalCols = Math.max(1, ordered.length);

    return (
      <div
        role="region"
        data-testid="tower-horizontal"
        data-tower-theme={theme.id}
        data-tower-arch={theme.architecture}
        data-ascent-phase={ascentPhase}
        aria-label={
          isVersus
            ? `Duelo compartido: ${completedCount} pisos superados`
            : isSurvival
              ? `Supervivencia: ${completedCount} pisos superados en la torre actual`
              : isInfinite
                ? `Progreso infinito: ${completedCount} pisos superados`
                : `Progreso de la torre: ${completedCount} de 7 niveles completados`
        }
        className={`rpg-panel-dark relative w-full px-3 py-2.5 overflow-hidden ${
          isTowerCrashing
            ? 'animate-px-tower-crash'
            : isUrgent
              ? 'animate-px-tower-tension border-[#D87872]'
              : ''
        }`}
      >
        <div className="mb-1 flex items-center justify-between text-xs">
          <span
            className="font-pixel-body text-xs font-bold tracking-[0.12em] uppercase px-text-shadow truncate"
            style={{
              color:
                celebrateSummit || celebrateVictory
                  ? '#FCE6A6'
                  : isUrgent
                    ? '#F2ACA6'
                    : palette.accentHighlight,
            }}
          >
            {celebrateSummit
              ? '¡CIMA!'
              : celebrateVictory
                ? '¡VICTORIA!'
                : theme.towerTitle}
          </span>
          <span className="font-pixel-hud text-base leading-none text-[#FFFDF7] shrink-0 ml-2">
            {isInfinite
              ? bestInfiniteFloor > 0
                ? `${completedCount}P · RÉC P${bestInfiniteFloor}`
                : `${completedCount} PISOS`
              : `${completedCount} / 7`}
          </span>
        </div>

        {/* Horizontal track with generous headroom so parabolic jump arc + elastic arm never clip */}
        <div
          ref={horizontalTrackRef}
          className="relative"
          style={{ paddingTop: `${horizontalHeadroomPx}px` }}
        >
          {/* Behind-sprite Gomu Gomu elastic tether (strictly z-10 < climber z-20) */}
          {!showcase && useChibiAvatar && ascentProfile.style === 'elastic-grapple' && (
            <svg
              ref={tetherSvgRef}
              aria-hidden="true"
              data-testid="tower-elastic-tether"
              shapeRendering="crispEdges"
              className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible"
              style={{ opacity: 0 }}
            >
              <line
                ref={tetherOutlineRef}
                x1="0"
                y1="0"
                x2="0"
                y2="0"
                stroke="#080B16"
                strokeWidth="6"
                strokeLinecap="square"
              />
              <line
                ref={tetherFillRef}
                x1="0"
                y1="0"
                x2="0"
                y2="0"
                stroke="#F6C89E"
                strokeWidth="3"
                strokeLinecap="square"
              />
              <line
                ref={tetherShadeRef}
                x1="0"
                y1="0"
                x2="0"
                y2="0"
                stroke="#C98C63"
                strokeWidth="1"
                strokeLinecap="square"
              />
              <rect
                ref={tetherGripRef}
                x="0"
                y="0"
                width="6"
                height="4"
                fill="#F6C89E"
                stroke="#080B16"
                strokeWidth="1"
                style={{ opacity: 0 }}
              />
            </svg>
          )}

          {/* Dedicated imperative motion layer (ZERO React style.transform interference!) */}
          {!showcase && (
            <div
              ref={climberNodeRef}
              data-testid="tower-climber-horizontal"
              data-grounded-level={occupiedLevel ?? undefined}
              data-ascent-phase={ascentPhase}
              data-avatar-id={activeAvatarDef.id}
              className="pointer-events-none absolute top-0 left-0 z-20 will-change-transform"
            >
              <span
                className={`relative block ${
                  useChibiAvatar ? chibiWrapperAnimClass : classicWrapperAnimClass
                }`}
                style={{
                  width: `${horizontalMetrics.width}px`,
                  height: `${horizontalMetrics.height}px`,
                }}
              >
                {/* Grounded contact shadow */}
                <span
                  ref={climberShadowRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute z-0 block"
                  style={{
                    left: `${horizontalMetrics.anchorX}px`,
                    top: `${horizontalMetrics.anchorY - 2}px`,
                    width: `${Math.round(horizontalMetrics.width * 0.56)}px`,
                    height: '4px',
                    backgroundColor: '#080B16',
                    opacity: 0.52,
                    transform: 'translateX(-50%)',
                  }}
                />
                <CharacterFeetVfx
                  burstKey={climbBurstKey}
                  vfx={ascentProfile.vfx}
                  anchorX={horizontalMetrics.anchorX}
                  anchorY={horizontalMetrics.anchorY}
                />
                <CharacterFeetVfx
                  burstKey={landBurstKey}
                  vfx={
                    ascentProfile.vfx
                      ? {
                          ...ascentProfile.vfx,
                          primaryColor: '#FFFDF7',
                          secondaryColor: palette.accentHighlight,
                        }
                      : undefined
                  }
                  anchorX={horizontalMetrics.anchorX}
                  anchorY={horizontalMetrics.anchorY}
                />
                {useChibiAvatar ? (
                  <span className="relative z-10 block">
                    <AvatarSprite
                      avatarId={activeAvatarDef.id}
                      animation={chibiAnimation}
                      size={HORIZONTAL_CHIBI_WIDTH_PX}
                      frameIndexOverride={chibiFrameOverride}
                      allowReducedMotionPlayback={isCelebratingWin}
                      loopOverride={
                        chibiAnimation === 'idle' || chibiAnimation === 'victory'
                      }
                    />
                  </span>
                ) : (
                  <span className="relative z-10 block">
                    <PixelSprite
                      frames={climberFrames}
                      size={HORIZONTAL_CLASSIC_WIDTH_PX}
                      fps={
                        isActivelyClimbing
                          ? 8
                          : isUrgent
                            ? 6
                            : isCelebratingWin
                              ? 5
                              : 3
                      }
                      paletteOverrides={climberPaletteOverrides}
                    />
                  </span>
                )}
              </span>
            </div>
          )}

          <div
            className="grid gap-1.5"
            style={{
              gridTemplateColumns: `repeat(${totalCols}, minmax(0, 1fr))`,
            }}
            role="list"
          >
            {ordered.map((tier) => {
              const isCompleted = tier.status === 'completed';
              const isActive = tier.status === 'active';
              const isFailed = tier.status === 'failed';
              const isJustStamped = stampedLevel === tier.level && isCompleted;
              const isExtremeFloor = isInfinite && tier.level >= 11;
              const tierTeam = isVersus
                ? tier.team ?? (isActive ? activeTeam : undefined)
                : undefined;

              let bg = palette.chamberLockedBg;
              let border: string = PIXEL_PALETTE.slate;
              let textColor = '#8B98B8';
              let roofColor = palette.roofShadow;

              if (isCompleted) {
                if (tierTeam === 'red') {
                  bg = '#4D2230';
                  border = '#D87872';
                  textColor = '#F2ACA6';
                  roofColor = '#8E4340';
                } else if (tierTeam === 'blue') {
                  bg = '#173A52';
                  border = '#39B9D0';
                  textColor = '#77D8D5';
                  roofColor = '#237A91';
                } else {
                  bg = palette.chamberCompletedBg;
                  border = palette.borderCompleted;
                  textColor = palette.accentText;
                  roofColor = palette.roofMain;
                }
              } else if (isActive) {
                if (isUrgent) {
                  bg = '#4B2230';
                  border = '#F2ACA6';
                  textColor = '#FCE6A6';
                  roofColor = '#8E4340';
                } else if (tierTeam === 'red') {
                  bg = '#421E2C';
                  border = '#D87872';
                  textColor = '#F2ACA6';
                  roofColor = '#8E4340';
                } else if (tierTeam === 'blue') {
                  bg = '#1A334D';
                  border = '#39B9D0';
                  textColor = '#77D8D5';
                  roofColor = '#237A91';
                } else if (isExtremeFloor) {
                  bg = '#362038';
                  border = '#F0C66A';
                  textColor = '#FCE6A6';
                  roofColor = '#8E4340';
                } else {
                  bg = palette.chamberActiveBg;
                  border = palette.borderActive;
                  textColor = palette.accentHighlight;
                  roofColor = palette.roofMain;
                }
              } else if (isFailed) {
                bg = '#331822';
                border = '#D87872';
                textColor = '#F2ACA6';
                roofColor = '#8E4340';
              }

              return (
                <div
                  key={tier.level}
                  role="listitem"
                  data-horizontal-level={tier.level}
                  aria-label={`${isInfinite ? 'Piso' : 'Nivel'} ${tier.level}: ${getStatusLabel(tier.status)}${tier.answer ? `, ${tier.answer}` : ''}`}
                  className={`relative flex flex-col items-center justify-center border-2 py-1.5 text-center transition-colors ${
                    isJustStamped ? 'animate-px-floor-stamp' : ''
                  }`}
                  style={{
                    backgroundColor: bg,
                    borderColor: border,
                    boxShadow: `inset 0 4px 0 ${roofColor}, inset 0 -2px 0 rgba(8,11,22,0.45)`,
                  }}
                >
                  <span
                    className="font-pixel-hud text-base leading-none"
                    style={{ color: textColor }}
                  >
                    {tier.level}
                  </span>
                  <span className="mt-0.5 flex h-3 items-center justify-center">
                    {isCompleted ? (
                      isVersus && tierTeam ? (
                        <span
                          className={`font-pixel-hud text-xs font-bold leading-none ${
                            tierTeam === 'red' ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                          }`}
                        >
                          {tierTeam === 'red' ? 'R' : 'A'}
                        </span>
                      ) : isSurvival && tier.playerCode ? (
                        <span className="font-pixel-hud text-[11px] font-bold leading-none text-[#7FB5A4]">
                          {tier.playerCode}
                        </span>
                      ) : (
                        <PixelIcon name="check" size={11} />
                      )
                    ) : isFailed ? (
                      <PixelIcon name="cross" size={11} />
                    ) : isActive ? (
                      <PixelIcon
                        name={isUrgent || isExtremeFloor ? 'flame' : 'spark'}
                        size={11}
                      />
                    ) : (
                      <PixelIcon name="lock" size={10} />
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  /* ---------------- DESKTOP VERTICAL THEMED PIXEL TOWER ---------------- */
  return (
    <aside
      data-testid="tower-vertical"
      data-tower-theme={theme.id}
      data-tower-arch={theme.architecture}
      data-tower-axis="50%"
      data-ascent-phase={ascentPhase}
      aria-label={
        isVersus
          ? `Torre compartida de Duelo: ${completedCount} pisos superados`
          : isSurvival
            ? `Torre de Supervivencia: ${completedCount} pisos superados`
            : isInfinite
              ? `Torre Infinita: ${completedCount} pisos superados`
              : `Progreso de la torre: ${completedCount} de 7 niveles completados`
      }
      className={`rpg-panel-dark relative flex h-full w-full flex-col items-center justify-between px-2.5 py-3 overflow-hidden ${
        isTowerCrashing
          ? 'animate-px-tower-crash'
          : isUrgent
            ? 'animate-px-tower-tension border-[#D87872]'
            : ''
      }`}
      style={{
        backgroundImage: `linear-gradient(180deg, ${PIXEL_PALETTE.night} 0%, ${palette.chamberLockedBg} 100%)`,
      }}
    >
      {/* Subtle Thematic Atmospheric Weather */}
      <WeatherOverlay weather={theme.weather} colors={theme.weatherColors} />

      {/* Summit Beam — strictly centered on 50% axis when Floor 7 summit is conquered */}
      {celebrateSummit && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 h-full w-24 animate-px-summit-beam opacity-35"
          style={{
            background: `linear-gradient(180deg, ${palette.accentHighlight} 0%, transparent 80%)`,
          }}
        />
      )}

      {/* Pixel Fireworks strictly on Floor 7 Summit conquest */}
      {celebrateSummit && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-1 h-28 overflow-visible z-30"
        >
          {SUMMIT_FIREWORKS.map((fw, idx) => (
            <span
              key={idx}
              className="absolute block animate-px-firework"
              style={
                {
                  left: fw.left,
                  top: fw.top,
                  width: `${fw.size}px`,
                  height: `${fw.size}px`,
                  backgroundColor:
                    idx % 3 === 0
                      ? '#FCE6A6'
                      : idx % 3 === 1
                        ? palette.accentHighlight
                        : '#77D8D5',
                  boxShadow: '0 0 0 1px #080B16',
                  '--fx': fw.fx,
                  '--fy': fw.fy,
                  animationDelay: fw.delay,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* Themed Pixel Finial + Tower Title — strictly centered on 50% axis */}
      <div
        className="relative z-10 mb-1 flex w-full flex-col items-center gap-0.5 text-center"
        style={{ maxWidth: `${TOWER_STACK_WIDTH_PX}px` }}
      >
        <div className="relative flex items-center justify-center">
          <PixelSprite
            frames={finialFrames}
            size={showcase ? 30 : 26}
            fps={isCelebratingWin ? 5 : 2.5}
            paletteOverrides={theme.finialOverrides}
          />
        </div>
        <span
          className="font-pixel-body text-[11px] font-bold tracking-[0.14em] uppercase px-text-shadow leading-tight text-center"
          style={{
            color: isCelebratingWin
              ? '#FCE6A6'
              : isUrgent
                ? '#F2ACA6'
                : palette.accentHighlight,
          }}
        >
          {celebrateSummit
            ? '¡CIMA!'
            : celebrateVictory
              ? '¡VICTORIA!'
              : theme.towerTitle}
        </span>
      </div>

      {/* 7 Architectural Floors + Option A Integrated Terraces + Continuous rAF Climber — ALL centered on 50% */}
      <div
        ref={verticalStackRef}
        role="list"
        className="relative z-10 flex w-full flex-1 flex-col items-center justify-start"
        style={{
          width: `${TOWER_STACK_WIDTH_PX}px`,
          paddingTop: `${TOP_CLIMBER_HEADROOM_PX}px`,
          gap: `${FLOOR_ROW_GAP_PX}px`,
        }}
      >
        {/* Central Structural Architectural Spine — strictly on 50% */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[38px] bottom-0 left-1/2 -translate-x-1/2 w-[10px] border-x-2 border-[#080B16]"
          style={{ backgroundColor: palette.pillarCore }}
        />

        {/* Behind-sprite Gomu Gomu Elastic Arm Tether (z-20: over floors z-10, strictly BEHIND Luffy z-30) */}
        {!showcase && useChibiAvatar && ascentProfile.style === 'elastic-grapple' && (
          <svg
            ref={tetherSvgRef}
            aria-hidden="true"
            data-testid="tower-elastic-tether"
            shapeRendering="crispEdges"
            className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible"
            style={{ opacity: 0 }}
          >
            <line
              ref={tetherOutlineRef}
              x1="0"
              y1="0"
              x2="0"
              y2="0"
              stroke="#080B16"
              strokeWidth="6"
              strokeLinecap="square"
            />
            <line
              ref={tetherFillRef}
              x1="0"
              y1="0"
              x2="0"
              y2="0"
              stroke="#F6C89E"
              strokeWidth="3"
              strokeLinecap="square"
            />
            <line
              ref={tetherShadeRef}
              x1="0"
              y1="0"
              x2="0"
              y2="0"
              stroke="#C98C63"
              strokeWidth="1"
              strokeLinecap="square"
            />
            <rect
              ref={tetherGripRef}
              x="0"
              y="0"
              width="6"
              height="4"
              fill="#F6C89E"
              stroke="#080B16"
              strokeWidth="1"
              style={{ opacity: 0 }}
            />
          </svg>
        )}

        {/* Dedicated Imperative rAF Climber Overlay — ZERO React style.transform interference! */}
        {!showcase && (
          <div
            ref={climberNodeRef}
            data-testid="tower-climber-vertical"
            data-grounded-level={occupiedLevel ?? undefined}
            data-ascent-phase={ascentPhase}
            data-avatar-id={activeAvatarDef.id}
            className="pointer-events-none absolute top-0 left-0 z-30 will-change-transform"
          >
            <div
              className={`relative ${
                useChibiAvatar ? chibiWrapperAnimClass : classicWrapperAnimClass
              }`}
              style={{
                width: `${verticalMetrics.width}px`,
                height: `${verticalMetrics.height}px`,
              }}
            >
              {/* Grounded pixel contact shadow on Option A terrace deck */}
              <span
                ref={climberShadowRef}
                aria-hidden="true"
                className="pointer-events-none absolute z-0 block"
                style={{
                  left: `${verticalMetrics.anchorX}px`,
                  top: `${verticalMetrics.anchorY - 2}px`,
                  width: `${Math.round(verticalMetrics.width * 0.56)}px`,
                  height: '4px',
                  backgroundColor: '#080B16',
                  opacity: 0.52,
                  transform: 'translateX(-50%)',
                }}
              />

              {/* Feet-origin launch & landing VFX behind sprite (never over face/torso) */}
              <CharacterFeetVfx
                burstKey={climbBurstKey}
                vfx={ascentProfile.vfx}
                anchorX={verticalMetrics.anchorX}
                anchorY={verticalMetrics.anchorY}
              />
              <CharacterFeetVfx
                burstKey={landBurstKey}
                vfx={
                  ascentProfile.vfx
                    ? {
                        ...ascentProfile.vfx,
                        primaryColor: '#FFFDF7',
                        secondaryColor: palette.accentHighlight,
                      }
                    : undefined
                }
                anchorX={verticalMetrics.anchorX}
                anchorY={verticalMetrics.anchorY}
              />

              {/* Pixel failure smoke puff */}
              {failBurstKey > 0 && isTowerCrashing && (
                <span
                  key={`fail-${failBurstKey}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute z-0"
                  style={{
                    left: `${verticalMetrics.anchorX}px`,
                    top: `${verticalMetrics.anchorY - 10}px`,
                  }}
                >
                  {FAIL_PUFFS.map((p, idx) => (
                    <span
                      key={idx}
                      className="absolute block animate-px-smoke"
                      style={
                        {
                          left: '0px',
                          top: '0px',
                          width: `${p.size}px`,
                          height: `${p.size}px`,
                          backgroundColor:
                            idx % 2 === 0
                              ? PIXEL_PALETTE.coral
                              : PIXEL_PALETTE.muted,
                          boxShadow: '0 0 0 1px #080B16',
                          '--sx': p.sx,
                          '--sy': p.sy,
                          animationDelay: p.delay,
                        } as React.CSSProperties
                      }
                    />
                  ))}
                </span>
              )}

              {/* Active Character Renderer */}
              {useChibiAvatar ? (
                <span className="relative z-10 block">
                  <AvatarSprite
                    avatarId={activeAvatarDef.id}
                    animation={chibiAnimation}
                    size={VERTICAL_CHIBI_WIDTH_PX}
                    frameIndexOverride={chibiFrameOverride}
                    allowReducedMotionPlayback={isCelebratingWin}
                    loopOverride={
                      chibiAnimation === 'idle' || chibiAnimation === 'victory'
                    }
                  />
                </span>
              ) : (
                <span className="relative z-10 block">
                  <PixelSprite
                    frames={climberFrames}
                    size={VERTICAL_CLASSIC_WIDTH_PX}
                    fps={
                      isActivelyClimbing
                        ? 8
                        : isUrgent
                          ? 6
                          : isCelebratingWin
                            ? 5
                            : 3
                    }
                    paletteOverrides={climberPaletteOverrides}
                  />
                </span>
              )}
            </div>
          </div>
        )}

        {orderedTopDown.map((tier, slotIdx) => {
          const isCompleted = tier.status === 'completed';
          const isActive = tier.status === 'active';
          const isFailed = tier.status === 'failed';
          const isOccupiedFloor = !showcase && tier.level === occupiedLevel;
          const isJustStamped = stampedLevel === tier.level && isCompleted;
          const isExtremeFloor = isInfinite && tier.level >= 11;
          const tierTeam = isVersus
            ? tier.team ?? (isActive ? activeTeam : undefined)
            : undefined;

          const chamberWidthPx =
            FLOOR_CHAMBER_WIDTHS_PX[slotIdx] ?? FLOOR_CHAMBER_WIDTHS_PX[6];
          const progressionTier = getFloorProgressionTier(tier.level, slotIdx);

          let chamberBg = palette.chamberLockedBg;
          let chamberBorder: string = PIXEL_PALETTE.slate;
          let pillarFill = palette.roofShadow;
          let pillarHighlight: string = PIXEL_PALETTE.slate;
          let floorTrimColor = palette.roofShadow;
          let numColor = '#8B98B8';

          if (isCompleted) {
            if (tierTeam === 'red') {
              chamberBg = '#4D2230';
              chamberBorder = '#D87872';
              pillarFill = '#8E4340';
              pillarHighlight = '#F2ACA6';
              floorTrimColor = '#D87872';
              numColor = '#F2ACA6';
            } else if (tierTeam === 'blue') {
              chamberBg = '#173A52';
              chamberBorder = '#39B9D0';
              pillarFill = '#237A91';
              pillarHighlight = '#77D8D5';
              floorTrimColor = '#39B9D0';
              numColor = '#77D8D5';
            } else {
              chamberBg = palette.chamberCompletedBg;
              chamberBorder = palette.borderCompleted;
              pillarFill = palette.roofMain;
              pillarHighlight = palette.roofHi;
              floorTrimColor = palette.borderCompleted;
              numColor = palette.accentText;
            }
          } else if (isActive) {
            if (isUrgent) {
              chamberBg = '#4B2230';
              chamberBorder = '#F2ACA6';
              pillarFill = '#8E4340';
              pillarHighlight = '#F2ACA6';
              floorTrimColor = '#F2ACA6';
              numColor = '#FCE6A6';
            } else if (tierTeam === 'red') {
              chamberBg = '#421E2C';
              chamberBorder = '#D87872';
              pillarFill = '#8E4340';
              pillarHighlight = '#F2ACA6';
              floorTrimColor = '#F2ACA6';
              numColor = '#F2ACA6';
            } else if (tierTeam === 'blue') {
              chamberBg = '#1A334D';
              chamberBorder = '#39B9D0';
              pillarFill = '#237A91';
              pillarHighlight = '#77D8D5';
              floorTrimColor = '#77D8D5';
              numColor = '#77D8D5';
            } else if (isExtremeFloor) {
              chamberBg = '#362038';
              chamberBorder = '#F0C66A';
              pillarFill = '#8E4340';
              pillarHighlight = '#F0C66A';
              floorTrimColor = '#F0C66A';
              numColor = '#FCE6A6';
            } else {
              chamberBg = palette.chamberActiveBg;
              chamberBorder = palette.borderActive;
              pillarFill = palette.roofMain;
              pillarHighlight = palette.accentHighlight;
              floorTrimColor = palette.accentHighlight;
              numColor = palette.accentHighlight;
            }
          } else if (isFailed) {
            chamberBg = '#331822';
            chamberBorder = '#D87872';
            pillarFill = '#61282D';
            pillarHighlight = '#8E4340';
            floorTrimColor = '#8E4340';
            numColor = '#F2ACA6';
          }

          return (
            <div
              key={tier.level}
              role="listitem"
              style={{
                width: `${chamberWidthPx}px`,
                animationDelay: celebrateSummit ? `${(6 - slotIdx) * 90}ms` : undefined,
              }}
              data-tier-level={tier.level}
              data-tier-status={tier.status}
              data-tier-width={chamberWidthPx}
              aria-label={`${isInfinite ? 'Piso' : 'Nivel'} ${tier.level}: ${getStatusLabel(tier.status)}${tier.answer ? `, ${tier.answer}` : ''}`}
              className={`relative z-10 mx-auto flex flex-col items-center ${
                isJustStamped
                  ? 'animate-px-floor-stamp'
                  : celebrateSummit && isCompleted
                    ? 'animate-px-cascade'
                    : ''
              }`}
            >
              {/* Themed Non-Stretched Pixel Architectural Cornice */}
              <ArchitectureRoofBar
                architecture={theme.architecture}
                widthPx={chamberWidthPx}
                status={tier.status}
                isExtreme={isExtremeFloor}
                isUrgent={isActive && isUrgent}
                team={tierTeam}
                palette={palette}
              />

              {/* Symmetrical Architectural Floor Chamber (ZERO repeated answer text!) */}
              <div
                className="relative flex w-full items-center justify-between border-x-2 border-t-2 overflow-hidden"
                style={{
                  height: `${FLOOR_CHAMBER_HEIGHT_PX}px`,
                  backgroundColor: chamberBg,
                  borderColor: chamberBorder,
                  boxShadow: `inset 0 2px 0 rgba(8,11,22,0.55), inset 0 -2px 0 ${floorTrimColor}`,
                }}
              >
                {/* Non-stretched masonry / timber / conduit wall backdrop */}
                <ChamberWallBackdrop
                  architecture={theme.architecture}
                  widthPx={chamberWidthPx}
                  accentColor={pillarHighlight}
                />

                {/* Left Carved Architectural Pillar */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none relative z-10 h-full w-[5px] shrink-0 border-r border-[#080B16]"
                  style={{
                    backgroundColor: pillarFill,
                    boxShadow: `inset 2px 0 0 ${pillarHighlight}`,
                  }}
                />

                {/* Pixel fracture overlay when a floor has failed */}
                {isFailed && (
                  <svg
                    width={chamberWidthPx}
                    height={FLOOR_CHAMBER_HEIGHT_PX}
                    viewBox={`0 0 ${Math.round(chamberWidthPx / 2)} 19`}
                    shapeRendering="crispEdges"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 opacity-50"
                  >
                    <rect x="14" y="0" width="1" height="5" fill="#080B16" />
                    <rect x="15" y="5" width="2" height="3" fill="#080B16" />
                    <rect x="17" y="8" width="1" height="6" fill="#080B16" />
                    <rect x={Math.round(chamberWidthPx / 2) - 18} y="3" width="1" height="4" fill="#080B16" />
                    <rect x={Math.round(chamberWidthPx / 2) - 19} y="7" width="2" height="5" fill="#080B16" />
                  </svg>
                )}

                {/* Strictly Symmetrical Interior: [Floor# + Left Light] — [Centered 7-Floor Ornament] — [Right Light + Seal/Team] */}
                <div className="relative z-10 flex flex-1 min-w-0 items-center justify-between px-0.5">
                  {/* Left Balanced Wing (fixed 31px mirrors right wing so 56px Tier 4 ornament never clips on 140px Floor 7) */}
                  <span className="flex w-[31px] shrink-0 items-center justify-between">
                    <span
                      className="font-pixel-hud text-sm leading-none shrink-0 px-text-shadow"
                      style={{ color: numColor }}
                    >
                      {formatFloorNum(tier.level)}
                    </span>
                    <FloorWallLight
                      architecture={theme.architecture}
                      status={tier.status}
                      isUrgent={isUrgent}
                      palette={palette}
                    />
                  </span>

                  {/* Center Architectural Ornament (distinguishes locked / active / completed / failed + 4 floor tiers) */}
                  <div className="flex flex-1 min-w-0 items-center justify-center overflow-hidden">
                    <FloorCentralOrnament
                      architecture={theme.architecture}
                      status={tier.status}
                      progressionTier={progressionTier}
                      isUrgent={isUrgent}
                      isExtreme={isExtremeFloor}
                      team={tierTeam}
                      palette={palette}
                    />
                  </div>

                  {/* Right Balanced Wing (exact 31px mirror width of Left Wing) */}
                  <span className="flex w-[31px] shrink-0 items-center justify-between">
                    <FloorWallLight
                      architecture={theme.architecture}
                      status={tier.status}
                      isUrgent={isUrgent}
                      palette={palette}
                    />
                    <span className="flex w-[15px] shrink-0 items-center justify-end">
                      {isCompleted ? (
                        isVersus && tierTeam ? (
                          <span
                            className={`font-pixel-hud text-base font-bold leading-none ${
                              tierTeam === 'red' ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                            }`}
                          >
                            {tierTeam === 'red' ? 'R' : 'A'}
                          </span>
                        ) : isSurvival && tier.playerCode ? (
                          <span className="font-pixel-hud text-xs font-bold leading-none text-[#7FB5A4]">
                            {tier.playerCode}
                          </span>
                        ) : (
                          <PixelIcon name="check" size={12} />
                        )
                      ) : isFailed ? (
                        <PixelIcon name="cross" size={12} />
                      ) : isActive ? (
                        isVersus && tierTeam ? (
                          <span
                            className={`font-pixel-hud text-sm font-bold leading-none ${
                              tierTeam === 'red' ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                            }`}
                          >
                            {tierTeam === 'red' ? 'R' : 'A'}
                          </span>
                        ) : (
                          <PixelIcon
                            name={isUrgent || isExtremeFloor ? 'flame' : 'spark'}
                            size={12}
                          />
                        )
                      ) : (
                        <PixelIcon name="lock" size={11} />
                      )}
                    </span>
                  </span>
                </div>

                {/* Right Carved Architectural Pillar */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none relative z-10 h-full w-[5px] shrink-0 border-l border-[#080B16]"
                  style={{
                    backgroundColor: pillarFill,
                    boxShadow: `inset -2px 0 0 rgba(8,11,22,0.55)`,
                  }}
                />
              </div>

              {/* Option A: Integrated Centered Front Terrace Platform (walkable landing deck) */}
              <FloorTerracePlatform
                architecture={theme.architecture}
                widthPx={chamberWidthPx}
                level={tier.level}
                status={tier.status}
                isOccupied={isOccupiedFloor}
                isUrgent={isActive && isUrgent}
                palette={palette}
              />
            </div>
          );
        })}
      </div>

      {/* Themed Architectural Base Pedestal & Footer Counter — strictly centered on 50% axis */}
      <div
        className="relative z-10 -mt-[1px] flex w-full flex-col items-center"
        style={{ maxWidth: `${TOWER_STACK_WIDTH_PX}px` }}
      >
        <ArchitecturePedestal
          architecture={theme.architecture}
          palette={palette}
          showcase={showcase}
        />

        {!showcase && (
          <div className="rpg-inset mt-2 w-full px-2.5 py-1 text-center">
            <p className="font-pixel-hud text-lg leading-tight text-[#FFFDF7]">
              {isInfinite
                ? bestInfiniteFloor > 0
                  ? `${completedCount} PISOS · RÉCORD P${bestInfiniteFloor}`
                  : `${completedCount} ${completedCount === 1 ? 'PISO' : 'PISOS'}`
                : `${completedCount} / 7 NIVELES`}
            </p>
          </div>
        )}
      </div>
    </aside>
  );
};

export const TowerVisual = React.memo(TowerVisualInner);
TowerVisual.displayName = 'TowerVisual';
