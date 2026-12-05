import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import luffyMeta from '../assets/avatars/_art_review/luffy_v3_1_pilot/metadata.json';
import luffySheetUrl from '../assets/avatars/_art_review/luffy_v3_1_pilot/spritesheet.png';
import zoroMeta from '../assets/avatars/_art_review/animation_pilots/zoro/metadata.json';
import zoroSheetUrl from '../assets/avatars/_art_review/animation_pilots/zoro/spritesheet.png';
import narutoMeta from '../assets/avatars/_art_review/animation_pilots/naruto/metadata.json';
import narutoSheetUrl from '../assets/avatars/_art_review/animation_pilots/naruto/spritesheet.png';
import sasukeMeta from '../assets/avatars/_art_review/animation_pilots/sasuke/metadata.json';
import sasukeSheetUrl from '../assets/avatars/_art_review/animation_pilots/sasuke/spritesheet.png';
import gokuMeta from '../assets/avatars/_art_review/animation_pilots/goku/metadata.json';
import gokuSheetUrl from '../assets/avatars/_art_review/animation_pilots/goku/spritesheet.png';
import vegetaMeta from '../assets/avatars/_art_review/animation_pilots/vegeta/metadata.json';
import vegetaSheetUrl from '../assets/avatars/_art_review/animation_pilots/vegeta/spritesheet.png';
import { PixelIcon } from '../pixel/PixelIcons';
import { PixelSprite } from '../pixel/PixelSprite';
import { getFinialFrames, getTowerTheme } from '../pixel/towerThemes';
import { AvatarAscentTetherSvg, AvatarAscentVfx } from './AvatarAscentVfx';
import {
  FLOOR_CHAMBER_HEIGHT_PX,
  FLOOR_CHAMBER_WIDTHS_PX,
  FLOOR_ROOF_HEIGHT_PX,
  FLOOR_ROW_GAP_PX,
  FLOOR_TERRACE_HEIGHT_PX,
  PEDESTAL_WIDTH_PX,
  TOP_CLIMBER_HEADROOM_PX,
  TOWER_AXIS_X_PX,
  TOWER_STACK_WIDTH_PX,
  VERTICAL_CHIBI_WIDTH_PX,
  getFloorProgressionTier,
  getVerticalFloorFeetY,
} from './TowerVisual';

type PilotCharacterId = 'luffy' | 'zoro' | 'naruto' | 'sasuke' | 'goku' | 'vegeta';
type PilotAnimState = 'idle' | 'climb' | 'land' | 'victory';
type RuntimePhase = 'idle' | 'climb' | 'descend' | 'land' | 'victory';
type PlaybackSpeed = 0.5 | 1 | 1.5;
type TowerScaleMode = 1 | 1.5;

interface PilotFrameSpec {
  index: number;
  file: string;
  durationMs: number;
  description: string;
}

interface PilotAnimSpec {
  row: number;
  frameCount: number;
  fps: number;
  durationMs: number;
  loop: boolean;
  footLiftNativePx?: readonly number[];
  frames: readonly PilotFrameSpec[];
}

interface PilotConfig {
  id: PilotCharacterId;
  shortName: string;
  displayName: string;
  franchiseId: 'one-piece' | 'naruto' | 'dragon-ball';
  version: string;
  spritesheetUrl: string;
  animations: Record<PilotAnimState, PilotAnimSpec>;
  footLiftNativePx: readonly number[];
  hasElasticTether: boolean;
  climbVfx: {
    kind: 'rubber-snap' | 'blade-slash' | 'chakra-smoke' | 'sparks' | 'ki-aura';
    layer: 'behind';
    origin: 'feet' | 'body-back';
    primaryColor: string;
    secondaryColor: string;
  };
  landVfx: {
    kind: 'rubber-snap' | 'dust-puff';
    layer: 'behind';
    origin: 'feet';
    primaryColor: string;
    secondaryColor: string;
  };
}

const PILOTS: Record<PilotCharacterId, PilotConfig> = {
  luffy: {
    id: 'luffy',
    shortName: 'Luffy',
    displayName: 'Monkey D. Luffy',
    franchiseId: 'one-piece',
    version: luffyMeta.version,
    spritesheetUrl: luffySheetUrl,
    animations: luffyMeta.animations as Record<PilotAnimState, PilotAnimSpec>,
    footLiftNativePx: [0, 0, 4, 9, 13, 5, 0, 0],
    hasElasticTether: true,
    climbVfx: { kind: 'rubber-snap', layer: 'behind', origin: 'feet', primaryColor: '#F2ACA6', secondaryColor: '#FCE6A6' },
    landVfx: { kind: 'rubber-snap', layer: 'behind', origin: 'feet', primaryColor: '#FFFDF7', secondaryColor: '#FCE6A6' },
  },
  zoro: {
    id: 'zoro',
    shortName: 'Zoro',
    displayName: 'Roronoa Zoro',
    franchiseId: 'one-piece',
    version: zoroMeta.version,
    spritesheetUrl: zoroSheetUrl,
    animations: zoroMeta.animations as Record<PilotAnimState, PilotAnimSpec>,
    footLiftNativePx: zoroMeta.animations.climb.footLiftNativePx,
    hasElasticTether: false,
    climbVfx: { kind: 'blade-slash', layer: 'behind', origin: 'body-back', primaryColor: '#6EE7B7', secondaryColor: '#ECFDF5' },
    landVfx: { kind: 'dust-puff', layer: 'behind', origin: 'feet', primaryColor: '#D1FAE5', secondaryColor: '#6EE7B7' },
  },
  naruto: {
    id: 'naruto',
    shortName: 'Naruto',
    displayName: 'Naruto Uzumaki',
    franchiseId: 'naruto',
    version: narutoMeta.version,
    spritesheetUrl: narutoSheetUrl,
    animations: narutoMeta.animations as Record<PilotAnimState, PilotAnimSpec>,
    footLiftNativePx: narutoMeta.animations.climb.footLiftNativePx,
    hasElasticTether: false,
    climbVfx: { kind: 'chakra-smoke', layer: 'behind', origin: 'feet', primaryColor: '#FDBA74', secondaryColor: '#38BDF8' },
    landVfx: { kind: 'dust-puff', layer: 'behind', origin: 'feet', primaryColor: '#FFEDD5', secondaryColor: '#FDBA74' },
  },
  sasuke: {
    id: 'sasuke',
    shortName: 'Sasuke',
    displayName: 'Sasuke Uchiha',
    franchiseId: 'naruto',
    version: sasukeMeta.version,
    spritesheetUrl: sasukeSheetUrl,
    animations: sasukeMeta.animations as Record<PilotAnimState, PilotAnimSpec>,
    footLiftNativePx: sasukeMeta.animations.climb.footLiftNativePx,
    hasElasticTether: false,
    climbVfx: { kind: 'sparks', layer: 'behind', origin: 'body-back', primaryColor: '#38BDF8', secondaryColor: '#E0F2FE' },
    landVfx: { kind: 'dust-puff', layer: 'behind', origin: 'feet', primaryColor: '#C4B5FD', secondaryColor: '#818CF8' },
  },
  goku: {
    id: 'goku',
    shortName: 'Goku',
    displayName: 'Son Goku',
    franchiseId: 'dragon-ball',
    version: gokuMeta.version,
    spritesheetUrl: gokuSheetUrl,
    animations: gokuMeta.animations as Record<PilotAnimState, PilotAnimSpec>,
    footLiftNativePx: gokuMeta.animations.climb.footLiftNativePx,
    hasElasticTether: false,
    climbVfx: { kind: 'ki-aura', layer: 'behind', origin: 'body-back', primaryColor: '#FACC15', secondaryColor: '#7DD3FC' },
    landVfx: { kind: 'dust-puff', layer: 'behind', origin: 'feet', primaryColor: '#FEF08A', secondaryColor: '#FDBA74' },
  },
  vegeta: {
    id: 'vegeta',
    shortName: 'Vegeta',
    displayName: 'Vegeta',
    franchiseId: 'dragon-ball',
    version: vegetaMeta.version,
    spritesheetUrl: vegetaSheetUrl,
    animations: vegetaMeta.animations as Record<PilotAnimState, PilotAnimSpec>,
    footLiftNativePx: vegetaMeta.animations.climb.footLiftNativePx,
    hasElasticTether: false,
    climbVfx: { kind: 'ki-aura', layer: 'behind', origin: 'body-back', primaryColor: '#38BDF8', secondaryColor: '#FDE047' },
    landVfx: { kind: 'dust-puff', layer: 'behind', origin: 'feet', primaryColor: '#BAE6FD', secondaryColor: '#60A5FA' },
  },
};

const PILOT_ORDER: readonly PilotCharacterId[] = [
  'luffy',
  'zoro',
  'naruto',
  'sasuke',
  'goku',
  'vegeta',
];

const TOTAL_FLOORS = 7;
const IDLE_BETWEEN_FLOORS_MS = 450;
const DESCEND_TRAVEL_MS = 280;

// Local demo vertical air so Luffy's straw hat stays cleanly below the upper cornice in idle
const DEMO_CHAMBER_HEIGHT_PX = Math.max(FLOOR_CHAMBER_HEIGHT_PX, 54);
const DEMO_ROW_GAP_PX = Math.max(FLOOR_ROW_GAP_PX, 6);
const DEMO_ROW_STRIDE_DELTA =
  DEMO_CHAMBER_HEIGHT_PX -
  FLOOR_CHAMBER_HEIGHT_PX +
  (DEMO_ROW_GAP_PX - FLOOR_ROW_GAP_PX);

function getDemoFloorFeetY(slotIndex: number): number {
  const safeSlot = Math.max(0, Math.min(6, slotIndex));
  return (
    getVerticalFloorFeetY(safeSlot) +
    safeSlot * DEMO_ROW_STRIDE_DELTA +
    (DEMO_CHAMBER_HEIGHT_PX - FLOOR_CHAMBER_HEIGHT_PX)
  );
}

const SPRITE_DISPLAY_WIDTH = VERTICAL_CHIBI_WIDTH_PX; // 40px
const SPRITE_SCALE = SPRITE_DISPLAY_WIDTH / luffyMeta.frameWidth; // 40/64 = 0.625
const SPRITE_DISPLAY_HEIGHT = Math.round(
  luffyMeta.frameHeight * SPRITE_SCALE
); // 60px
const SHEET_BG_WIDTH = Math.round(
  luffyMeta.frameWidth * luffyMeta.sheetColumns * SPRITE_SCALE
); // 320px
const SHEET_BG_HEIGHT = Math.round(
  luffyMeta.frameHeight * luffyMeta.sheetRows * SPRITE_SCALE
); // 240px
const ANCHOR_X = Math.round(luffyMeta.anchor.x * SPRITE_SCALE); // 20px
const ANCHOR_Y = Math.round(luffyMeta.anchor.y * SPRITE_SCALE); // 57px

function getTotalDurationMs(frames: readonly PilotFrameSpec[]): number {
  let sum = 0;
  for (let i = 0; i < frames.length; i += 1) {
    sum += frames[i].durationMs;
  }
  return Math.max(1, sum);
}

function resolveFrameIndex(
  frames: readonly PilotFrameSpec[],
  elapsedMs: number,
  loop: boolean
): number {
  if (frames.length === 0) return 0;
  const total = getTotalDurationMs(frames);
  const t = loop
    ? ((elapsedMs % total) + total) % total
    : Math.min(Math.max(0, elapsedMs), total - 0.001);

  let acc = 0;
  for (let i = 0; i < frames.length; i += 1) {
    acc += frames[i].durationMs;
    if (t < acc) return i;
  }
  return frames.length - 1;
}

function easeClimbTravel(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  const sineInOut = 0.5 - 0.5 * Math.cos(Math.PI * t);
  return 0.8 * sineInOut + 0.2 * t;
}

function easeDescendTravel(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
}

interface DemoRuntime {
  pilotId: PilotCharacterId;
  phase: RuntimePhase;
  animState: PilotAnimState;
  currentFloor: number;
  originFloor: number;
  destFloor: number;
  phaseElapsedMs: number;
  autoSequence: boolean;
  isPaused: boolean;
  speed: PlaybackSpeed;
  frameIndex: number;
  lastTimestamp: number | null;
}

export const LuffyPilotTowerDemo: React.FC = () => {
  const [pilotId, setPilotId] = useState<PilotCharacterId>('luffy');
  const activePilot = PILOTS[pilotId];
  const theme = useMemo(
    () => getTowerTheme(activePilot.franchiseId),
    [activePilot.franchiseId]
  );
  const palette = theme.palette;
  const finialFrames = useMemo(
    () => getFinialFrames(theme.finial),
    [theme.finial]
  );

  const [animState, setAnimState] = useState<PilotAnimState>('idle');
  const [currentFloor, setCurrentFloor] = useState<number>(1);
  const [frameIndex, setFrameIndex] = useState<number>(0);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [scaleMode, setScaleMode] = useState<TowerScaleMode>(1);
  const [climbBurstKey, setClimbBurstKey] = useState<number>(0);
  const [landBurstKey, setLandBurstKey] = useState<number>(0);

  const runtimeRef = useRef<DemoRuntime>({
    pilotId: 'luffy',
    phase: 'idle',
    animState: 'idle',
    currentFloor: 1,
    originFloor: 1,
    destFloor: 1,
    phaseElapsedMs: 0,
    autoSequence: false,
    isPaused: false,
    speed: 1,
    frameIndex: 0,
    lastTimestamp: null,
  });

  const floorRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const climberNodeRef = useRef<HTMLDivElement | null>(null);
  const climberShadowRef = useRef<HTMLSpanElement | null>(null);
  const tetherSvgRef = useRef<SVGSVGElement | null>(null);
  const tetherOutlineRef = useRef<SVGLineElement | null>(null);
  const tetherFillRef = useRef<SVGLineElement | null>(null);
  const tetherShadeRef = useRef<SVGLineElement | null>(null);
  const tetherGripRef = useRef<SVGRectElement | null>(null);

  const updateTetherDom = useCallback(
    (
      visible: boolean,
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      anchored: boolean,
      opacity: number
    ) => {
      const svg = tetherSvgRef.current;
      if (!svg) return;
      if (!visible || opacity <= 0.01) {
        svg.style.opacity = '0';
        return;
      }
      svg.style.opacity = opacity.toFixed(2);
      const lines = [
        tetherOutlineRef.current,
        tetherFillRef.current,
        tetherShadeRef.current,
      ];
      for (const line of lines) {
        if (!line) continue;
        line.setAttribute('x1', fromX.toFixed(2));
        line.setAttribute('y1', fromY.toFixed(2));
        line.setAttribute('x2', toX.toFixed(2));
        line.setAttribute('y2', toY.toFixed(2));
      }
      const grip = tetherGripRef.current;
      if (grip) {
        if (anchored) {
          grip.setAttribute('x', (toX - 3).toFixed(2));
          grip.setAttribute('y', (toY - 2).toFixed(2));
          grip.style.opacity = '1';
        } else {
          grip.style.opacity = '0';
        }
      }
    },
    []
  );

  const applyClimberPose = useCallback(
    (
      feetX: number,
      feetY: number,
      spriteOffsetY: number,
      airborneFactor: number
    ) => {
      const leftPx = Math.round((feetX - ANCHOR_X) * 100) / 100;
      const topPx = Math.round((feetY - ANCHOR_Y + spriteOffsetY) * 100) / 100;
      const node = climberNodeRef.current;
      if (node) {
        node.style.transform = `translate3d(${leftPx}px, ${topPx}px, 0)`;
      }
      const shadow = climberShadowRef.current;
      if (shadow) {
        const scaleX = Math.max(0.45, 1 - airborneFactor * 0.45);
        const opacity = Math.max(0.16, 0.52 - airborneFactor * 0.34);
        const shadowCounterY = Math.round(-spriteOffsetY * 100) / 100;
        shadow.style.transform = `translate3d(-50%, ${shadowCounterY}px, 0) scaleX(${scaleX.toFixed(2)})`;
        shadow.style.opacity = opacity.toFixed(2);
      }
    },
    []
  );

  const beginClimb = useCallback(
    (fromFloor: number, toFloor: number, autoSequence: boolean) => {
      const rt = runtimeRef.current;
      rt.phase = 'climb';
      rt.animState = 'climb';
      rt.currentFloor = fromFloor;
      rt.originFloor = fromFloor;
      rt.destFloor = toFloor;
      rt.phaseElapsedMs = 0;
      rt.autoSequence = autoSequence;
      rt.isPaused = false;
      rt.frameIndex = 0;

      setAnimState('climb');
      setCurrentFloor(fromFloor);
      setFrameIndex(0);
      setIsRunning(autoSequence);
      setIsPaused(false);
      setClimbBurstKey((k) => k + 1);

      const originY = getDemoFloorFeetY(TOTAL_FLOORS - fromFloor);
      applyClimberPose(TOWER_AXIS_X_PX, originY, 0, 0);
    },
    [applyClimberPose]
  );

  const beginDescend = useCallback(
    (fromFloor: number, toFloor: number) => {
      const rt = runtimeRef.current;
      rt.phase = 'descend';
      rt.animState = 'land';
      rt.currentFloor = fromFloor;
      rt.originFloor = fromFloor;
      rt.destFloor = toFloor;
      rt.phaseElapsedMs = 0;
      rt.autoSequence = false;
      rt.isPaused = false;
      rt.frameIndex = 0;

      setAnimState('land');
      setCurrentFloor(fromFloor);
      setFrameIndex(0);
      setIsRunning(false);
      setIsPaused(false);
      updateTetherDom(false, 0, 0, 0, 0, false, 0);

      const originY = getDemoFloorFeetY(TOTAL_FLOORS - fromFloor);
      applyClimberPose(TOWER_AXIS_X_PX, originY, 0, 0.25);
    },
    [applyClimberPose, updateTetherDom]
  );

  const jumpToGroundedFloor = useCallback(
    (
      floor: number,
      nextAnim: 'idle' | 'victory',
      keepPaused: boolean = false
    ) => {
      const clamped = Math.max(1, Math.min(TOTAL_FLOORS, floor));
      const rt = runtimeRef.current;
      rt.phase = nextAnim;
      rt.animState = nextAnim;
      rt.currentFloor = clamped;
      rt.originFloor = clamped;
      rt.destFloor = clamped;
      rt.phaseElapsedMs = 0;
      rt.autoSequence = false;
      rt.isPaused = keepPaused;
      rt.frameIndex = 0;

      setAnimState(nextAnim);
      setCurrentFloor(clamped);
      setFrameIndex(0);
      setIsRunning(false);
      setIsPaused(keepPaused);
      updateTetherDom(false, 0, 0, 0, 0, false, 0);

      const feetY = getDemoFloorFeetY(TOTAL_FLOORS - clamped);
      applyClimberPose(TOWER_AXIS_X_PX, feetY, 0, 0);
    },
    [applyClimberPose, updateTetherDom]
  );

  // Sync speed into runtime ref
  useEffect(() => {
    runtimeRef.current.speed = speed;
  }, [speed]);

  // Auto-scroll active floor into view when using 1.5x zoom
  useEffect(() => {
    if (scaleMode !== 1.5) return;
    const el = floorRefs.current[currentFloor];
    if (!el) return;
    const raf = window.requestAnimationFrame(() => {
      el.scrollIntoView({
        block: 'center',
        inline: 'nearest',
        behavior: 'smooth',
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [scaleMode, currentFloor]);

  // Initial grounded placement before first paint
  useLayoutEffect(() => {
    const feetY = getDemoFloorFeetY(TOTAL_FLOORS - 1);
    applyClimberPose(TOWER_AXIS_X_PX, feetY, 0, 0);
  }, [applyClimberPose]);

  // Master rAF loop
  useEffect(() => {
    let rafId: number | null = null;

    const tick = (now: number) => {
      const rt = runtimeRef.current;
      const pilot = PILOTS[rt.pilotId];
      const animations = pilot.animations;
      const climbFrames = animations.climb.frames;
      const anticipationEndMs =
        climbFrames[0].durationMs + climbFrames[1].durationMs;
      const travelEndMs =
        anticipationEndMs +
        climbFrames[2].durationMs +
        climbFrames[3].durationMs +
        climbFrames[4].durationMs +
        climbFrames[5].durationMs;
      const landTotalMs = getTotalDurationMs(animations.land.frames);

      const prevTs = rt.lastTimestamp;
      rt.lastTimestamp = now;

      const rawDelta =
        prevTs === null ? 0 : Math.min(50, Math.max(0, now - prevTs));
      const dt = rt.isPaused ? 0 : rawDelta * rt.speed;

      if (dt > 0) {
        rt.phaseElapsedMs += dt;
      }

      if (rt.phase === 'climb') {
        if (rt.phaseElapsedMs >= travelEndMs) {
          // Touchdown directly from airborne climb[5] into land[1..3] (squash -> rebound -> settled)
          // Avoids double-landing (climb[6..7]) and avoids popping back into airborne land[0]
          const squashStartMs = animations.land.frames[0]?.durationMs ?? 70;
          rt.phase = 'land';
          rt.animState = 'land';
          rt.currentFloor = rt.destFloor;
          rt.phaseElapsedMs = squashStartMs;
          rt.frameIndex = 1;

          setAnimState('land');
          setCurrentFloor(rt.destFloor);
          setFrameIndex(1);
          setLandBurstKey((k) => k + 1);

          const destY = getDemoFloorFeetY(TOTAL_FLOORS - rt.destFloor);
          applyClimberPose(TOWER_AXIS_X_PX, destY, 0, 0);
          updateTetherDom(false, 0, 0, 0, 0, false, 0);
        } else {
          const nextFrame = resolveFrameIndex(
            climbFrames,
            rt.phaseElapsedMs,
            false
          );
          if (nextFrame !== rt.frameIndex) {
            rt.frameIndex = nextFrame;
            setFrameIndex(nextFrame);
          }

          const originY = getDemoFloorFeetY(TOTAL_FLOORS - rt.originFloor);
          const destY = getDemoFloorFeetY(TOTAL_FLOORS - rt.destFloor);

          let feetY = originY;
          let airborne = 0;
          if (rt.phaseElapsedMs >= anticipationEndMs) {
            if (rt.phaseElapsedMs < travelEndMs) {
              const u =
                (rt.phaseElapsedMs - anticipationEndMs) /
                Math.max(1, travelEndMs - anticipationEndMs);
              const eased = easeClimbTravel(u);
              feetY = originY + (destY - originY) * eased;
              airborne = Math.sin(Math.PI * u);
            } else {
              feetY = destY;
              airborne = 0;
            }
          }

          const footLiftNative = pilot.footLiftNativePx[nextFrame] ?? 0;
          const spriteOffsetY =
            Math.round(footLiftNative * SPRITE_SCALE * 100) / 100;

          applyClimberPose(TOWER_AXIS_X_PX, feetY, spriteOffsetY, airborne);

          // Gomu Gomu behind-sprite tether (Luffy only) during anticipation & travel
          if (pilot.hasElasticTether) {
            const armOriginX = TOWER_AXIS_X_PX + 6;
            const armOriginY = feetY - 16;
            const anchorX = TOWER_AXIS_X_PX + 6;
            const anchorY = destY;

            if (rt.phaseElapsedMs < anticipationEndMs) {
              const antiU = rt.phaseElapsedMs / Math.max(1, anticipationEndMs);
              if (antiU >= 0.35 && armOriginY > anchorY + 3) {
                const ext = Math.min(1, (antiU - 0.35) / 0.55);
                const tipX = armOriginX + (anchorX - armOriginX) * ext;
                const tipY = armOriginY + (anchorY - armOriginY) * ext;
                updateTetherDom(
                  true,
                  armOriginX,
                  armOriginY,
                  tipX,
                  tipY,
                  ext >= 0.92,
                  1
                );
              } else {
                updateTetherDom(false, 0, 0, 0, 0, false, 0);
              }
            } else if (
              rt.phaseElapsedMs < travelEndMs &&
              armOriginY > anchorY + 3
            ) {
              const travelU =
                (rt.phaseElapsedMs - anticipationEndMs) /
                Math.max(1, travelEndMs - anticipationEndMs);
              const opacity =
                travelU > 0.8 ? Math.max(0, (1 - travelU) / 0.2) : 1;
              updateTetherDom(
                true,
                armOriginX,
                armOriginY,
                anchorX,
                anchorY,
                true,
                opacity
              );
            } else {
              updateTetherDom(false, 0, 0, 0, 0, false, 0);
            }
          } else {
            updateTetherDom(false, 0, 0, 0, 0, false, 0);
          }
        }
      } else if (rt.phase === 'descend') {
        const originY = getDemoFloorFeetY(TOTAL_FLOORS - rt.originFloor);
        const destY = getDemoFloorFeetY(TOTAL_FLOORS - rt.destFloor);

        if (rt.phaseElapsedMs >= DESCEND_TRAVEL_MS) {
          // Touchdown: enter land[1..3] (impact squash -> rebound -> settled)
          const squashStartMs = animations.land.frames[0]?.durationMs ?? 70;
          rt.phase = 'land';
          rt.animState = 'land';
          rt.currentFloor = rt.destFloor;
          rt.phaseElapsedMs = squashStartMs;
          rt.frameIndex = 1;

          setAnimState('land');
          setCurrentFloor(rt.destFloor);
          setFrameIndex(1);
          setLandBurstKey((k) => k + 1);

          applyClimberPose(TOWER_AXIS_X_PX, destY, 0, 0);
          updateTetherDom(false, 0, 0, 0, 0, false, 0);
        } else {
          const u = rt.phaseElapsedMs / DESCEND_TRAVEL_MS;
          const eased = easeDescendTravel(u);
          const feetY = originY + (destY - originY) * eased;
          const airborne = Math.sin(Math.PI * u);
          applyClimberPose(TOWER_AXIS_X_PX, feetY, 0, airborne);
        }
      } else if (rt.phase === 'land') {
        if (rt.phaseElapsedMs >= landTotalMs) {
          if (rt.currentFloor >= TOTAL_FLOORS) {
            rt.phase = 'victory';
            rt.animState = 'victory';
            rt.autoSequence = false;
            rt.phaseElapsedMs = 0;
            rt.frameIndex = 0;

            setAnimState('victory');
            setFrameIndex(0);
            setIsRunning(false);
          } else {
            rt.phase = 'idle';
            rt.animState = 'idle';
            rt.phaseElapsedMs = 0;
            rt.frameIndex = 0;

            setAnimState('idle');
            setFrameIndex(0);
            if (!rt.autoSequence) {
              setIsRunning(false);
            }
          }
        } else {
          const nextFrame = resolveFrameIndex(
            animations.land.frames,
            rt.phaseElapsedMs,
            false
          );
          if (nextFrame !== rt.frameIndex) {
            rt.frameIndex = nextFrame;
            setFrameIndex(nextFrame);
          }
          const feetY = getDemoFloorFeetY(TOTAL_FLOORS - rt.currentFloor);
          applyClimberPose(TOWER_AXIS_X_PX, feetY, 0, 0);
          updateTetherDom(false, 0, 0, 0, 0, false, 0);
        }
      } else if (rt.phase === 'idle') {
        const nextFrame = resolveFrameIndex(
          animations.idle.frames,
          rt.phaseElapsedMs,
          true
        );
        if (nextFrame !== rt.frameIndex) {
          rt.frameIndex = nextFrame;
          setFrameIndex(nextFrame);
        }
        if (
          rt.autoSequence &&
          !rt.isPaused &&
          rt.currentFloor < TOTAL_FLOORS &&
          rt.phaseElapsedMs >= IDLE_BETWEEN_FLOORS_MS
        ) {
          beginClimb(rt.currentFloor, rt.currentFloor + 1, true);
        }
      } else if (rt.phase === 'victory') {
        const nextFrame = resolveFrameIndex(
          animations.victory.frames,
          rt.phaseElapsedMs,
          true
        );
        if (nextFrame !== rt.frameIndex) {
          rt.frameIndex = nextFrame;
          setFrameIndex(nextFrame);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [applyClimberPose, beginClimb, updateTetherDom]);

  // Controls
  const handleStart = () => {
    const rt = runtimeRef.current;
    if (rt.currentFloor >= TOTAL_FLOORS && rt.phase === 'victory') {
      beginClimb(1, 2, true);
      return;
    }
    if (rt.phase === 'climb' || rt.phase === 'land') {
      rt.autoSequence = true;
      rt.isPaused = false;
      setIsRunning(true);
      setIsPaused(false);
      return;
    }
    if (rt.phase === 'descend') {
      beginClimb(rt.destFloor, Math.min(TOTAL_FLOORS, rt.destFloor + 1), true);
      return;
    }
    if (rt.currentFloor < TOTAL_FLOORS) {
      beginClimb(rt.currentFloor, rt.currentFloor + 1, true);
    }
  };

  const handleTogglePause = () => {
    const rt = runtimeRef.current;
    const nextPaused = !rt.isPaused;
    rt.isPaused = nextPaused;
    setIsPaused(nextPaused);
  };

  const handleReset = () => {
    jumpToGroundedFloor(1, 'idle', false);
  };

  const handleStepUp = () => {
    const rt = runtimeRef.current;
    if (rt.phase === 'climb' || rt.phase === 'land' || rt.phase === 'descend') {
      const next = Math.min(TOTAL_FLOORS, rt.destFloor + 1);
      if (rt.destFloor >= TOTAL_FLOORS) {
        jumpToGroundedFloor(TOTAL_FLOORS, 'victory', false);
      } else {
        beginClimb(rt.destFloor, next, rt.autoSequence);
      }
      return;
    }
    if (rt.currentFloor < TOTAL_FLOORS) {
      beginClimb(rt.currentFloor, rt.currentFloor + 1, false);
    } else {
      jumpToGroundedFloor(TOTAL_FLOORS, 'victory', false);
    }
  };

  const handleStepDown = () => {
    const rt = runtimeRef.current;
    const fromFloor =
      rt.phase === 'climb'
        ? rt.originFloor
        : rt.phase === 'descend'
          ? rt.destFloor
          : rt.currentFloor;
    const prevFloor = Math.max(1, fromFloor - 1);
    if (prevFloor === fromFloor) return;
    beginDescend(fromFloor, prevFloor);
  };

  const handleSelectPilot = (nextId: PilotCharacterId) => {
    runtimeRef.current.pilotId = nextId;
    setPilotId(nextId);
    jumpToGroundedFloor(1, 'idle', false);
  };

  // Current sprite frame CSS coordinates
  const activeAnimSpec = activePilot.animations[animState];
  const safeFrameIdx = Math.min(
    Math.max(0, frameIndex),
    activeAnimSpec.frames.length - 1
  );
  const currentFrameMeta = activeAnimSpec.frames[safeFrameIdx];
  const bgPosX = -(safeFrameIdx * SPRITE_DISPLAY_WIDTH);
  const bgPosY = -(activeAnimSpec.row * SPRITE_DISPLAY_HEIGHT);

  const floorsTopDown = [7, 6, 5, 4, 3, 2, 1];
  const isVictory = animState === 'victory';

  return (
    <div className="min-h-screen w-full bg-[#101426] text-[#F2E8D5] px-4 py-6 flex flex-col items-center">
      {/* Header */}
      <header className="w-full max-w-4xl mb-5 flex flex-wrap items-center justify-between gap-3 border-2 border-[#333C5E] bg-[#161B33] px-4 py-3">
        <div>
          <p className="font-pixel-body text-[11px] uppercase tracking-[0.16em] text-[#FCE6A6]">
            Lote 2H.1 / 2I · Demo Visual Aislada
          </p>
          <h1 className="font-pixel-hud text-lg sm:text-xl text-[#FFFDF7]">
            Piloto {activePilot.displayName} V3.1 — Torre de 7 Pisos
          </h1>
        </div>
        <div className="flex items-center gap-2 text-xs font-pixel-body">
          <span className="border border-[#475480] bg-[#101426] px-2.5 py-1 text-[#A7B2D1]">
            64×96 · Anchor {'{32,91}'}
          </span>
          <span className="border border-[#475480] bg-[#101426] px-2.5 py-1 text-[#77D8D5]">
            {activePilot.version}
          </span>
        </div>
      </header>

      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-[260px_1fr] gap-6 items-start">
        {/* Left Control & Telemetry Panel */}
        <section
          aria-label="Controles de demostración"
          className="border-2 border-[#333C5E] bg-[#161B33] p-4 flex flex-col gap-4"
        >
          {/* Character Selector */}
          <div>
            <div className="font-pixel-body text-[11px] uppercase tracking-wider text-[#8B98B8] mb-1.5">
              Personaje
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {PILOT_ORDER.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectPilot(id)}
                  className={`border-2 py-1.5 font-pixel-hud text-[10px] uppercase cursor-pointer transition-colors ${
                    pilotId === id
                      ? 'border-[#FCE6A6] bg-[#362E18] text-[#FCE6A6]'
                      : 'border-[#333C5E] bg-[#101426] text-[#A7B2D1] hover:border-[#475480]'
                  }`}
                >
                  {PILOTS[id].shortName}
                </button>
              ))}
            </div>
          </div>
          {/* Status Readout */}
          <div className="grid grid-cols-2 gap-2">
            <div className="border border-[#333C5E] bg-[#101426] p-2.5">
              <div className="font-pixel-body text-[10px] uppercase tracking-wider text-[#8B98B8]">
                Piso actual
              </div>
              <div
                data-testid="demo-current-floor"
                className="font-pixel-hud text-xl text-[#FCE6A6] mt-0.5"
              >
                {currentFloor} / {TOTAL_FLOORS}
              </div>
            </div>
            <div className="border border-[#333C5E] bg-[#101426] p-2.5">
              <div className="font-pixel-body text-[10px] uppercase tracking-wider text-[#8B98B8]">
                Animación
              </div>
              <div
                data-testid="demo-anim-state"
                className="font-pixel-hud text-base uppercase text-[#77D8D5] mt-1"
              >
                {animState}
              </div>
            </div>
          </div>

          {/* Frame Telemetry */}
          <div className="border border-[#333C5E] bg-[#101426] p-2.5 text-xs font-pixel-body">
            <div className="flex items-center justify-between text-[#A7B2D1]">
              <span>
                Frame {safeFrameIdx + 1}/{activeAnimSpec.frameCount}
              </span>
              <span className="text-[#FCE6A6]">
                {currentFrameMeta?.durationMs ?? 0}ms
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-[#8B98B8]">
              {currentFrameMeta?.description}
            </p>
          </div>

          {/* Primary Playback Controls */}
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={handleStart}
              className="w-full border-2 border-[#FCE6A6] bg-[#2B3763] hover:bg-[#38477D] px-3 py-2 font-pixel-hud text-xs uppercase tracking-wider text-[#FCE6A6] transition-colors cursor-pointer"
            >
              {isRunning ? 'Escalando…' : 'Iniciar'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleTogglePause}
                className="border-2 border-[#475480] bg-[#1C2442] hover:bg-[#263159] px-2.5 py-2 font-pixel-hud text-xs uppercase text-[#F2E8D5] transition-colors cursor-pointer"
              >
                {isPaused ? 'Continuar' : 'Pausar'}
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="border-2 border-[#475480] bg-[#1C2442] hover:bg-[#263159] px-2.5 py-2 font-pixel-hud text-xs uppercase text-[#F2ACA6] transition-colors cursor-pointer"
              >
                Reiniciar
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleStepDown}
                disabled={currentFloor <= 1 && animState !== 'climb'}
                className="border-2 border-[#475480] bg-[#1C2442] hover:bg-[#263159] disabled:opacity-40 disabled:cursor-not-allowed px-2.5 py-2 font-pixel-hud text-xs uppercase text-[#F2E8D5] transition-colors cursor-pointer"
              >
                -1 Piso
              </button>
              <button
                type="button"
                onClick={handleStepUp}
                disabled={currentFloor >= TOTAL_FLOORS && animState === 'victory'}
                className="border-2 border-[#475480] bg-[#1C2442] hover:bg-[#263159] disabled:opacity-40 disabled:cursor-not-allowed px-2.5 py-2 font-pixel-hud text-xs uppercase text-[#F2E8D5] transition-colors cursor-pointer"
              >
                +1 Piso
              </button>
            </div>
          </div>

          {/* Speed Selector */}
          <div>
            <div className="font-pixel-body text-[11px] uppercase tracking-wider text-[#8B98B8] mb-1.5">
              Velocidad
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([0.5, 1, 1.5] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSpeed(s)}
                  className={`border-2 py-1.5 font-pixel-hud text-xs cursor-pointer transition-colors ${
                    speed === s
                      ? 'border-[#77D8D5] bg-[#173A52] text-[#77D8D5]'
                      : 'border-[#333C5E] bg-[#101426] text-[#A7B2D1] hover:border-[#475480]'
                  }`}
                >
                  {s}×
                </button>
              ))}
            </div>
          </div>

          {/* Scale Toggle */}
          <div>
            <div className="font-pixel-body text-[11px] uppercase tracking-wider text-[#8B98B8] mb-1.5">
              Escala de Torre
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {([1, 1.5] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setScaleMode(sc)}
                  className={`border-2 py-1.5 font-pixel-hud text-xs cursor-pointer transition-colors ${
                    scaleMode === sc
                      ? 'border-[#FCE6A6] bg-[#362E18] text-[#FCE6A6]'
                      : 'border-[#333C5E] bg-[#101426] text-[#A7B2D1] hover:border-[#475480]'
                  }`}
                >
                  {sc === 1 ? '1× Real' : '1.5× Zoom'}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Right 7-Floor Tower Stage */}
        <section
          aria-label="Torre de 7 pisos"
          className="border-2 border-[#333C5E] bg-[#0B0E1C] p-6 flex justify-center overflow-auto"
          style={{
            minHeight: scaleMode === 1.5 ? '980px' : '660px',
          }}
        >
          <div
            className="flex flex-col items-center transition-transform duration-200"
            style={{
              width: `${TOWER_STACK_WIDTH_PX}px`,
              transform: `scale(${scaleMode})`,
              transformOrigin: 'top center',
              marginBottom: scaleMode === 1.5 ? '310px' : '0px',
            }}
          >
            {/* Finial + Tower Title */}
            <div
              className="relative z-10 mb-1 flex w-full flex-col items-center gap-0.5 text-center"
              style={{ maxWidth: `${TOWER_STACK_WIDTH_PX}px` }}
            >
              <PixelSprite
                frames={finialFrames}
                size={26}
                fps={isVictory ? 5 : 2.5}
                paletteOverrides={theme.finialOverrides}
              />
              <span
                className="font-pixel-body text-[11px] font-bold tracking-[0.14em] uppercase px-text-shadow leading-tight text-center"
                style={{
                  color: isVictory ? '#FCE6A6' : palette.accentHighlight,
                }}
              >
                {isVictory ? '¡VICTORIA!' : theme.towerTitle}
              </span>
            </div>

            {/* 7-Floor Stack + Continuous rAF Pilot Climber */}
            <div
              role="list"
              className="relative z-10 flex w-full flex-col items-center justify-start"
              style={{
                width: `${TOWER_STACK_WIDTH_PX}px`,
                paddingTop: `${TOP_CLIMBER_HEADROOM_PX}px`,
                gap: `${DEMO_ROW_GAP_PX}px`,
              }}
            >
              {/* Central Spine */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-[38px] bottom-0 left-1/2 -translate-x-1/2 w-[10px] border-x-2 border-[#080B16]"
                style={{ backgroundColor: palette.pillarCore }}
              />

              {/* Behind-sprite Gomu Gomu Elastic Tether */}
              <AvatarAscentTetherSvg
                svgRef={tetherSvgRef}
                outlineRef={tetherOutlineRef}
                fillRef={tetherFillRef}
                shadeRef={tetherShadeRef}
                gripRef={tetherGripRef}
                testId="pilot-elastic-tether"
                zIndexClass="z-20"
                variant="tower"
              />

              {/* Imperative rAF Climber Overlay */}
              <div
                ref={climberNodeRef}
                data-testid="pilot-climber-vertical"
                data-floor={currentFloor}
                data-anim-state={animState}
                className="pointer-events-none absolute top-0 left-0 z-30 will-change-transform"
              >
                <div
                  className="relative"
                  style={{
                    width: `${SPRITE_DISPLAY_WIDTH}px`,
                    height: `${SPRITE_DISPLAY_HEIGHT}px`,
                  }}
                >
                  {/* Grounded Pixel Contact Shadow */}
                  <span
                    ref={climberShadowRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute z-0 block"
                    style={{
                      left: `${ANCHOR_X}px`,
                      top: `${ANCHOR_Y - 2}px`,
                      width: `${Math.round(SPRITE_DISPLAY_WIDTH * 0.56)}px`,
                      height: '4px',
                      backgroundColor: '#080B16',
                      opacity: 0.52,
                      transform: 'translateX(-50%)',
                    }}
                  />

                  {/* Character-specific climb & land VFX */}
                  <AvatarAscentVfx
                    burstKey={climbBurstKey}
                    vfx={activePilot.climbVfx}
                    anchorX={ANCHOR_X}
                    anchorY={ANCHOR_Y}
                  />
                  <AvatarAscentVfx
                    burstKey={landBurstKey}
                    vfx={activePilot.landVfx}
                    anchorX={ANCHOR_X}
                    anchorY={ANCHOR_Y}
                  />

                  {/* Pilot Spritesheet Frame (64x96 -> 40x60, anchor {32,91}, pixelated) */}
                  <span
                    role="img"
                    aria-label={`${activePilot.displayName} V3.1 Piloto (${animState})`}
                    data-testid="pilot-sprite-cell"
                    className="pixel-art relative z-10 block select-none"
                    style={{
                      width: `${SPRITE_DISPLAY_WIDTH}px`,
                      height: `${SPRITE_DISPLAY_HEIGHT}px`,
                      backgroundImage: `url("${activePilot.spritesheetUrl}")`,
                      backgroundRepeat: 'no-repeat',
                      backgroundSize: `${SHEET_BG_WIDTH}px ${SHEET_BG_HEIGHT}px`,
                      backgroundPosition: `${bgPosX}px ${bgPosY}px`,
                      imageRendering: 'pixelated',
                    }}
                  />
                </div>
              </div>

              {/* 7 Architectural Floors (Top-Down 7 -> 1) */}
              {floorsTopDown.map((floor, slotIdx) => {
                const chamberWidthPx =
                  FLOOR_CHAMBER_WIDTHS_PX[slotIdx] ?? FLOOR_CHAMBER_WIDTHS_PX[6];
                const isCompleted =
                  floor < currentFloor || (floor === TOTAL_FLOORS && isVictory);
                const isActive = floor === currentFloor && !isCompleted;
                const progressionTier = getFloorProgressionTier(floor, slotIdx);

                const chamberBg = isCompleted
                  ? palette.chamberCompletedBg
                  : isActive
                    ? palette.chamberActiveBg
                    : palette.chamberLockedBg;
                const chamberBorder = isCompleted
                  ? palette.borderCompleted
                  : isActive
                    ? palette.borderActive
                    : '#475480';
                const roofFill = isCompleted || isActive ? palette.roofMain : palette.roofShadow;
                const roofHighlight = isCompleted
                  ? palette.roofHi
                  : isActive
                    ? palette.accentHighlight
                    : '#475480';
                const numColor = isCompleted
                  ? palette.accentText
                  : isActive
                    ? palette.accentHighlight
                    : '#8B98B8';

                return (
                  <div
                    key={floor}
                    ref={(el) => {
                      floorRefs.current[floor] = el;
                    }}
                    role="listitem"
                    data-floor-level={floor}
                    style={{ width: `${chamberWidthPx}px` }}
                    className="relative z-10 mx-auto flex flex-col items-center"
                  >
                    {/* Cornice Roof */}
                    <div
                      className="w-full border-x-2 border-t-2 border-[#080B16]"
                      style={{
                        height: `${FLOOR_ROOF_HEIGHT_PX}px`,
                        backgroundColor: roofFill,
                        boxShadow: `inset 0 2px 0 ${roofHighlight}`,
                      }}
                    />

                    {/* Chamber (left-aligned floor label so centered Luffy never covers it) */}
                    <div
                      className="relative flex w-full items-center justify-between border-x-2 border-t-2 px-2 overflow-hidden"
                      style={{
                        height: `${DEMO_CHAMBER_HEIGHT_PX}px`,
                        backgroundColor: chamberBg,
                        borderColor: chamberBorder,
                        boxShadow: `inset 0 2px 0 rgba(8,11,22,0.55), inset 0 -2px 0 ${chamberBorder}`,
                      }}
                    >
                      <span className="flex items-center gap-1">
                        <span
                          className="font-pixel-hud text-sm leading-none px-text-shadow"
                          style={{ color: numColor }}
                        >
                          0{floor}
                        </span>
                        <span className="font-pixel-body text-[8px] uppercase tracking-wide text-[#A7B2D1]">
                          {progressionTier === 4 ? 'CIMA' : `PISO ${floor}`}
                        </span>
                      </span>

                      <span className="flex w-[14px] items-center justify-end">
                        {isCompleted ? (
                          <PixelIcon name="check" size={12} />
                        ) : isActive ? (
                          <PixelIcon name="spark" size={12} />
                        ) : (
                          <PixelIcon name="lock" size={11} />
                        )}
                      </span>
                    </div>

                    {/* Walkable Front Terrace Deck */}
                    <div
                      className="w-full border-2 border-[#080B16]"
                      style={{
                        height: `${FLOOR_TERRACE_HEIGHT_PX}px`,
                        backgroundColor: isActive
                          ? palette.accentHighlight
                          : isCompleted
                            ? palette.borderCompleted
                            : palette.roofShadow,
                        boxShadow: 'inset 0 2px 0 rgba(255,255,255,0.25)',
                      }}
                    />
                  </div>
                );
              })}
            </div>

            {/* Base Pedestal */}
            <div
              className="relative z-10 -mt-[1px] border-2 border-[#080B16]"
              style={{
                width: `${PEDESTAL_WIDTH_PX}px`,
                height: '18px',
                backgroundColor: palette.pedestalMain,
                boxShadow: `inset 0 3px 0 ${palette.pedestalHi}, inset 0 -3px 0 ${palette.pedestalShadow}`,
              }}
            />
          </div>
        </section>
      </div>
    </div>
  );
};
