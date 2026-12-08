import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AvatarAscentVfx } from '../../../../../../src/components/AvatarAscentVfx';
import { AvatarSprite } from '../../../../../../src/components/AvatarSprite';
import {
  advanceAscentElapsedMs,
  sampleAscentFrame,
  type AscentTrajectorySample,
} from '../../../../../../src/components/TowerVisual';
import {
  getAvatarById,
  getAvatarDisplayMetrics,
  isChibiSpritesheetAvatar,
  type AvatarAnimationName,
} from '../../../../../../src/game/avatarCatalog';
import { soundEngine } from '../../../../../../src/game/sound';
import { PixelIcon } from '../../../../../../src/pixel/PixelIcons';
import anchorsData from '../../anchors.json';

const konohaTowerUrl = new URL('../assets/konoha_tower.png', import.meta.url).href;
const konohaBackdropUrl = new URL('../assets/konoha_backdrop.png', import.meta.url).href;
const konohaInfBaseUrl = new URL('../assets/konoha_inf_base.png', import.meta.url).href;
const konohaInfModUrls = [
  new URL('../assets/konoha_inf_mod_0.png', import.meta.url).href,
  new URL('../assets/konoha_inf_mod_1.png', import.meta.url).href,
  new URL('../assets/konoha_inf_mod_2.png', import.meta.url).href,
  new URL('../assets/konoha_inf_mod_3.png', import.meta.url).href,
];
const sunnyTowerUrl = new URL('../../sunny/assets/sunny_tower.png', import.meta.url).href;
const sunnyBackdropUrl = new URL('../../sunny/assets/sunny_backdrop.png', import.meta.url).href;
const luffyClimbT13Url = new URL('../../sunny/assets/luffy_climb_t13.png', import.meta.url).href;

/** Shared constant vertical distance between consecutive landing decks across ALL towers & modes */
export const FLOOR_STEP = anchorsData.floorStep; // 76 native px

export type PrototypeSceneId = 'konoha' | 'sunny';
export type PrototypeModeId = 'classic' | 'infinite';

export type CinematicStateId =
  | 'full'
  | 'title'
  | 'zoom'
  | 'dimmed'
  | 'start'
  | 'question'
  | 'confirmed'
  | 'dismiss'
  | 'focus'
  | 'climb'
  | 'round2'
  | 'detail';

export interface TowerScenePresentationMeta {
  /** Configurable place title displayed directly over the scene during Estado 2 */
  locationTitle: string;
  ornamentKind: 'konoha' | 'sunny';
  exitVariant: 'wind-mist' | 'sea-breeze';
}

/**
 * Configurable per-theme presentation titles (FASE 3).
 * Uses provisional prototype scene names until final environmental locations are approved.
 */
export const TOWER_SCENE_PRESENTATION_CONFIG: Record<PrototypeSceneId, TowerScenePresentationMeta> = {
  konoha: {
    locationTitle: 'Konoha',
    ornamentKind: 'konoha',
    exitVariant: 'wind-mist',
  },
  sunny: {
    locationTitle: 'Mástil Sunny',
    ornamentKind: 'sunny',
    exitVariant: 'sea-breeze',
  },
};

const INTRO_STAGE_FULL_MS = 500;
const INTRO_STAGE_TITLE_MS = 2500; // 0.5s difuminado (0.5s->1.0s) + 2.0s visible (1.0s->3.0s)
const INTRO_STAGE_ZOOM_MS = 920;
const INTRO_STAGE_START_BANNER_MS = 1050;

interface FloorAnchor {
  level: number;
  feetY: number;
  laneWidth: number;
  balconyWidth: number;
}

interface SealedEntry {
  canonicalId: string;
  canonicalName: string;
  floor: number;
}

const AVATAR_DISPLAY_WIDTH = 44; // Scale = 44/64 = 0.6875; fits 58px clear floor headroom
const LUFFY_T13_SCALE = AVATAR_DISPLAY_WIDTH / 64;
const LUFFY_T13_FRAME_COUNT = 40;
const LUFFY_T13_FRAME_W = 64;
const LUFFY_T13_FRAME_H = 192;
const LUFFY_T13_DISPLAY_W = AVATAR_DISPLAY_WIDTH; // 44
const LUFFY_T13_DISPLAY_H = Math.round(LUFFY_T13_FRAME_H * LUFFY_T13_SCALE); // 132
const LUFFY_T13_ANCHOR_X = Math.round(32 * LUFFY_T13_SCALE); // 22
const LUFFY_T13_ANCHOR_Y = 187 * LUFFY_T13_SCALE; // Exact 128.5625 for zero rounding drift!

const INFINITE_TOTAL_FLOORS = 22;
const INFINITE_PATTERN = [0, 1, 2, 3, 1, 3, 0, 2, 3, 1, 2, 0, 3, 2, 1, 0, 2, 1, 3, 0, 1, 2] as const;

const INITIAL_SEALED_KONOHA: readonly SealedEntry[] = [
  { canonicalId: 'kakashi_hatake', canonicalName: 'Kakashi Hatake', floor: 1 },
  { canonicalId: 'itachi_uchiha', canonicalName: 'Itachi Uchiha', floor: 1 },
  { canonicalId: 'jiraiya', canonicalName: 'Jiraiya', floor: 1 },
];

const INITIAL_SEALED_SUNNY: readonly SealedEntry[] = [
  { canonicalId: 'nami', canonicalName: 'Nami', floor: 1 },
  { canonicalId: 'sanji', canonicalName: 'Vinsmoke Sanji', floor: 1 },
];

const ALIAS_CANONICAL_MAP: Record<string, { canonicalId: string; canonicalName: string }> = {
  naruto: { canonicalId: 'naruto_uzumaki', canonicalName: 'Naruto Uzumaki' },
  'naruto uzumaki': { canonicalId: 'naruto_uzumaki', canonicalName: 'Naruto Uzumaki' },
  'septimo hokage': { canonicalId: 'naruto_uzumaki', canonicalName: 'Naruto Uzumaki' },
  sasuke: { canonicalId: 'sasuke_uchiha', canonicalName: 'Sasuke Uchiha' },
  'sasuke uchiha': { canonicalId: 'sasuke_uchiha', canonicalName: 'Sasuke Uchiha' },
  sakura: { canonicalId: 'sakura_haruno', canonicalName: 'Sakura Haruno' },
  'sakura haruno': { canonicalId: 'sakura_haruno', canonicalName: 'Sakura Haruno' },
  minato: { canonicalId: 'minato_namikaze', canonicalName: 'Minato Namikaze' },
  'minato namikaze': { canonicalId: 'minato_namikaze', canonicalName: 'Minato Namikaze' },
  'relampago amarillo': { canonicalId: 'minato_namikaze', canonicalName: 'Minato Namikaze' },
  kakashi: { canonicalId: 'kakashi_hatake', canonicalName: 'Kakashi Hatake' },
  'kakashi hatake': { canonicalId: 'kakashi_hatake', canonicalName: 'Kakashi Hatake' },
  zoro: { canonicalId: 'roronoa_zoro', canonicalName: 'Roronoa Zoro' },
  'roronoa zoro': { canonicalId: 'roronoa_zoro', canonicalName: 'Roronoa Zoro' },
  luffy: { canonicalId: 'monkey_d_luffy', canonicalName: 'Monkey D. Luffy' },
  'monkey d luffy': { canonicalId: 'monkey_d_luffy', canonicalName: 'Monkey D. Luffy' },
  'monkey d. luffy': { canonicalId: 'monkey_d_luffy', canonicalName: 'Monkey D. Luffy' },
  'sombrero de paja': { canonicalId: 'monkey_d_luffy', canonicalName: 'Monkey D. Luffy' },
  goku: { canonicalId: 'son_goku', canonicalName: 'Son Goku' },
  'son goku': { canonicalId: 'son_goku', canonicalName: 'Son Goku' },
  kakarotto: { canonicalId: 'son_goku', canonicalName: 'Son Goku' },
};

function resolveCanonicalAnswer(raw: string, fallbackName: string): {
  canonicalId: string;
  canonicalName: string;
} {
  const cleaned = raw.trim();
  if (!cleaned) {
    return {
      canonicalId: fallbackName.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
      canonicalName: fallbackName,
    };
  }
  const key = cleaned
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
  const hit = ALIAS_CANONICAL_MAP[key];
  if (hit) return hit;
  return {
    canonicalId: key.replace(/[^a-z0-9]+/g, '_'),
    canonicalName: cleaned,
  };
}

const SAMPLE_QUESTIONS: Record<
  'konoha_1' | 'konoha_2' | 'sunny_1',
  { round: number; difficulty: string; prompt: string; defaultInput: string; canonicalFallback: string }
> = {
  konoha_1: {
    round: 1,
    difficulty: 'FÁCIL',
    prompt:
      'Menciona un shinobi graduado de la Academia de Konoha que haya formado parte del Equipo 7 original bajo el mando de Kakashi Hatake.',
    defaultInput: 'Naruto',
    canonicalFallback: 'Naruto Uzumaki',
  },
  konoha_2: {
    round: 2,
    difficulty: 'MEDIA',
    prompt:
      'Menciona un Hokage que haya liderado la Aldea Oculta de la Hoja antes del nombramiento oficial de Naruto Uzumaki como Séptimo Hokage.',
    defaultInput: 'Minato',
    canonicalFallback: 'Minato Namikaze',
  },
  sunny_1: {
    round: 1,
    difficulty: 'FÁCIL',
    prompt:
      'Menciona un miembro fundador de los Piratas del Sombrero de Paja que navegue a bordo del Thousand Sunny.',
    defaultInput: 'Zoro',
    canonicalFallback: 'Roronoa Zoro',
  },
};

type ClimbInspectPhase = 'prep' | 'stretch' | 'reach' | 'pull' | 'clear' | 'release' | 'approach' | 'land';

function getInitialQueryParams() {
  if (typeof window === 'undefined') {
    return {
      scene: 'konoha' as PrototypeSceneId,
      mode: 'classic' as PrototypeModeId,
      state: 'full' as CinematicStateId,
      hasExplicitState: false,
      avatar: 'naruto_uzumaki',
      floor: 1,
      climbPhase: 'pull' as ClimbInspectPhase,
      reduced: false,
      sealedOpen: false,
      showControls: true,
      mobilePreview: false,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const scene: PrototypeSceneId = params.get('scene') === 'sunny' ? 'sunny' : 'konoha';
  const mode: PrototypeModeId =
    params.get('mode') === 'infinite' && scene === 'konoha' ? 'infinite' : 'classic';
  const stateParam = params.get('state') as CinematicStateId | null;
  const validStates: CinematicStateId[] = [
    'full',
    'title',
    'zoom',
    'dimmed',
    'start',
    'question',
    'confirmed',
    'dismiss',
    'focus',
    'climb',
    'round2',
    'detail',
  ];
  const hasExplicitState = Boolean(stateParam && validStates.includes(stateParam));
  const state: CinematicStateId = hasExplicitState ? (stateParam as CinematicStateId) : 'full';
  const defaultAvatar = scene === 'sunny' ? 'luffy_strawhat' : 'naruto_uzumaki';
  const avatar = params.get('avatar') || defaultAvatar;
  const floorParam = Number(params.get('floor'));
  const maxF = mode === 'infinite' ? INFINITE_TOTAL_FLOORS : 7;
  const floor =
    Number.isFinite(floorParam) && floorParam >= 1 && floorParam <= maxF
      ? Math.floor(floorParam)
      : state === 'round2'
        ? 2
        : 1;
  const cp = params.get('climbPhase') as ClimbInspectPhase | null;
  const validCp: ClimbInspectPhase[] = [
    'prep',
    'stretch',
    'reach',
    'pull',
    'clear',
    'release',
    'approach',
    'land',
  ];
  const climbPhase: ClimbInspectPhase = cp && validCp.includes(cp) ? cp : 'pull';
  const reduced =
    params.get('reduced') === '1' ||
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const sealedOpen = params.get('sealedOpen') === '1';
  const showControls = params.get('hud') !== '0';
  const mobilePreview = params.get('mobile') === '1';

  return {
    scene,
    mode,
    state,
    hasExplicitState,
    avatar,
    floor,
    climbPhase,
    reduced,
    sealedOpen,
    showControls,
    mobilePreview,
  };
}

/**
 * FASE 3: Architecturally Anchored Dual Shadow State
 * - Origin shadow stays on origin floor, shrinks & fades out during liftoff (u: 0 -> 0.38).
 * - Completely absent in mid-air (u: 0.38 -> 0.62) — NEVER chases character through the air!
 * - Destination shadow fades in & grows on destination floor during approach (u: 0.62 -> 1.00),
 *   so it is ALREADY visible before `land` starts!
 */
interface AnchoredShadowState {
  originOpacity: number;
  originWidth: number;
  destOpacity: number;
  destWidth: number;
}

function computeAnchoredShadows(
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
  // phase === 'travel'
  let originOpacity = 0;
  let originWidth = 8;
  if (uTravel < 0.38) {
    const k = 1 - uTravel / 0.38; // 1 -> 0
    originOpacity = Number((0.74 * k).toFixed(2));
    originWidth = Math.round(8 + 14 * k);
  }

  let destOpacity = 0;
  let destWidth = 8;
  if (uTravel > 0.62) {
    const k = Math.min(1, (uTravel - 0.62) / 0.38); // 0 -> 1 BEFORE land starts!
    destOpacity = Number((0.68 * k).toFixed(2));
    destWidth = Math.round(8 + 13 * k);
  }

  return { originOpacity, originWidth, destOpacity, destWidth };
}

export const TowerCinematicPrototype: React.FC = () => {
  const init = useMemo(() => getInitialQueryParams(), []);
  const [scene, setScene] = useState<PrototypeSceneId>(init.scene);
  const [mode, setMode] = useState<PrototypeModeId>(init.mode);
  const [cinematicState, setCinematicState] = useState<CinematicStateId>(init.state);
  const [avatarId, setAvatarId] = useState<string>(init.avatar);
  const [reducedMotion, setReducedMotion] = useState<boolean>(init.reduced);
  const [configOpen, setConfigOpen] = useState<boolean>(false);
  const [feedbackDurationMs, setFeedbackDurationMs] = useState<number>(1500);
  const [mobileSealedOpen, setMobileSealedOpen] = useState<boolean>(init.sealedOpen);
  const [simulatedKeyboardPx, setSimulatedKeyboardPx] = useState<number>(0);
  const [vvKeyboardInsetPx, setVvKeyboardInsetPx] = useState<number>(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState<boolean>(false);
  const [isInitialStartBanner, setIsInitialStartBanner] = useState<boolean>(
    init.state === 'start' || init.state === 'dimmed' || (!init.hasExplicitState && init.mode === 'classic')
  );
  const [showControls] = useState<boolean>(init.showControls);

  const [charFloor, setCharFloor] = useState<number>(init.floor);
  const [ascentSample, setAscentSample] = useState<AscentTrajectorySample | null>(null);
  const [travelU, setTravelU] = useState<number>(0); // 0..1 travel phase progress for anchored shadows
  const [vfxBurstKey, setVfxBurstKey] = useState<number>(0);

  const [sealedAnswers, setSealedAnswers] = useState<SealedEntry[]>(() =>
    init.scene === 'sunny' ? [...INITIAL_SEALED_SUNNY] : [...INITIAL_SEALED_KONOHA]
  );

  const initialQ =
    init.scene === 'sunny'
      ? SAMPLE_QUESTIONS.sunny_1
      : init.state === 'round2' || init.floor >= 2
        ? SAMPLE_QUESTIONS.konoha_2
        : SAMPLE_QUESTIONS.konoha_1;
  const [answerInput, setAnswerInput] = useState<string>(
    init.state === 'confirmed' ? initialQ.canonicalFallback : initialQ.defaultInput
  );

  const [viewport, setViewport] = useState(() => ({
    w: init.mobilePreview ? 390 : typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: init.mobilePreview ? 844 : typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  const timerIdsRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timerIdsRef.current = timerIdsRef.current.filter((x) => x !== id);
      fn();
    }, ms);
    timerIdsRef.current.push(id);
    return id;
  }, []);

  const clearAllTimers = useCallback(() => {
    for (const id of timerIdsRef.current) {
      window.clearTimeout(id);
    }
    timerIdsRef.current = [];
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => () => clearAllTimers(), [clearAllTimers]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (init.mobilePreview) return;
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [init.mobilePreview]);

  // Mobile Virtual Keyboard Detection via visualViewport API
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const syncKeyboardInset = () => {
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setVvKeyboardInsetPx(inset > 90 ? inset : 0);
    };
    syncKeyboardInset();
    vv.addEventListener('resize', syncKeyboardInset);
    vv.addEventListener('scroll', syncKeyboardInset);
    return () => {
      vv.removeEventListener('resize', syncKeyboardInset);
      vv.removeEventListener('scroll', syncKeyboardInset);
    };
  }, []);

  const avatarInfo = useMemo(() => getAvatarById(avatarId), [avatarId]);
  const isChibi = useMemo(() => isChibiSpritesheetAvatar(avatarId), [avatarId]);
  const isLuffy = avatarId === 'luffy_strawhat';
  const isSunny = scene === 'sunny';
  const isInfinite = mode === 'infinite' && scene === 'konoha';
  const isMobile = viewport.w < 768;
  const activeKeyboardPx = isMobile ? Math.max(vvKeyboardInsetPx, simulatedKeyboardPx) : 0;
  const isKeyboardOpen = activeKeyboardPx > 0;

  const classicMeta = scene === 'konoha' ? anchorsData.konoha : anchorsData.sunny;
  const infMeta = anchorsData.konohaInfinite;
  const maxFloor = isInfinite ? INFINITE_TOTAL_FLOORS : 7;

  const stageDims = useMemo(() => {
    if (!isInfinite) {
      return {
        width: classicMeta.width,
        height: classicMeta.height,
        axisX: classicMeta.axisX,
      };
    }
    const totalH = infMeta.baseHeight + INFINITE_TOTAL_FLOORS * FLOOR_STEP + 80;
    return {
      width: infMeta.width,
      height: totalH,
      axisX: infMeta.axisX,
    };
  }, [isInfinite, classicMeta, infMeta]);

  const getFloorFeetY = useCallback(
    (level: number): number => {
      const safe = Math.max(1, Math.min(maxFloor, level));
      if (!isInfinite) {
        return (classicMeta.floors[safe - 1] as FloorAnchor)?.feetY ?? classicMeta.floors[0].feetY;
      }
      const baseTopY = stageDims.height - infMeta.baseHeight;
      return baseTopY + 8 - (safe - 1) * FLOOR_STEP;
    },
    [isInfinite, maxFloor, classicMeta.floors, stageDims.height, infMeta.baseHeight]
  );

  /**
   * Computes ascent trajectory sample (strictly vertical center lane, ZERO 3rd arm).
   * For Luffy, locks BOTH hands onto P_next across 35 pixel-calibrated frames from reach -> traction -> mantle -> release -> land.
   */
  const computeAscentSample = useCallback(
    (elapsedMs: number, originY: number, destY: number): { sample: AscentTrajectorySample; uTravel: number } => {
      const prof = avatarInfo.ascentProfile;
      const antiMs = Math.max(120, isLuffy ? 340 : prof.anticipationMs);
      const travelMs = Math.max(240, isLuffy ? 820 : prof.travelMs);
      const landingMs = Math.max(160, prof.landingMs);

      const sample = sampleAscentFrame({
        elapsedMs,
        originX: stageDims.axisX,
        originY,
        destX: stageDims.axisX,
        destY,
        anticipationMs: antiMs,
        travelMs,
        landingMs,
        orientation: 'vertical',
        isChibi,
        reducedMotion: true, // Strictly vertical center lane (no lateral drift!)
        hasElasticTether: false, // ZERO 3rd arm — Luffy uses ONLY his 2 anatomical arms in luffy_climb_t13.png!
        climbFootLiftNativePx: isLuffy ? undefined : avatarInfo.spritesheet?.animations.climb.footLiftNativePx,
        climbFrameCount: isLuffy ? LUFFY_T13_FRAME_COUNT : avatarInfo.spritesheet?.animations.climb.frameCount,
        landFrameCount: avatarInfo.spritesheet?.animations.land.frameCount,
        spriteScale: AVATAR_DISPLAY_WIDTH / 64,
      });

      const uTravel =
        elapsedMs < antiMs
          ? 0
          : elapsedMs >= antiMs + travelMs
            ? 1
            : (elapsedMs - antiMs) / travelMs;

      // Continuous world-locked 2-arm frame selection for Luffy (zero hand slip during traction!)
      if (isLuffy && sample.animation === 'climb') {
        if (elapsedMs < antiMs * 0.28) {
          sample.frameIndex = 0; // Beat 1: Grounded crouch prep
        } else if (elapsedMs < antiMs * 0.50) {
          sample.frameIndex = 1; // Beat 1b: Both arms shooting up (40%)
        } else if (elapsedMs < antiMs * 0.72) {
          sample.frameIndex = 2; // Beat 1c: Both arms shooting up (75%)
        } else if (elapsedMs < antiMs) {
          sample.frameIndex = 3; // Beat 2: Full grip locked onto P_next (FLOOR_STEP = 76px)
        } else {
          // Beat 3 & 4: Compute exact native grip Y so hands remain nailed to destY until tucked feet clear P_next!
          const idealGripNativeY = 187 - (sample.y - destY) / LUFFY_T13_SCALE;
          if (idealGripNativeY <= 175) {
            sample.frameIndex = Math.max(3, Math.min(36, Math.round((idealGripNativeY - 76) / 3) + 3));
          } else if (uTravel < 0.90) {
            sample.frameIndex = 37; // Beat 5: Liberación (open-hand push-off AFTER feet & body cleared deck!)
          } else if (uTravel < 0.95) {
            sample.frameIndex = 38; // Vaulting onto platform
          } else {
            sample.frameIndex = 39; // Touchdown prep
          }
        }
      }

      return { sample, uTravel };
    },
    [avatarInfo, isChibi, isLuffy, stageDims.axisX]
  );

  // Static screenshot inspection support (?state=climb&climbPhase=prep|stretch|reach|pull|clear|release|approach|land)
  useEffect(() => {
    if (init.state === 'climb') {
      const originY = getFloorFeetY(init.floor);
      const destY = getFloorFeetY(Math.min(maxFloor, init.floor + 1));
      const prof = avatarInfo.ascentProfile;
      const antiMs = Math.max(120, isLuffy ? 340 : prof.anticipationMs);
      const travelMs = Math.max(240, isLuffy ? 820 : prof.travelMs);
      const elapsed =
        init.climbPhase === 'prep'
          ? antiMs * 0.14
          : init.climbPhase === 'stretch'
            ? antiMs * 0.56
            : init.climbPhase === 'reach'
              ? antiMs * 0.86
              : init.climbPhase === 'pull'
                ? antiMs + travelMs * 0.36
                : init.climbPhase === 'clear'
                  ? antiMs + travelMs * 0.72
                  : init.climbPhase === 'release'
                    ? antiMs + travelMs * 0.86
                    : init.climbPhase === 'approach'
                      ? antiMs + travelMs * 0.92
                      : antiMs + travelMs + 60;
      const { sample, uTravel } = computeAscentSample(elapsed, originY, destY);
      setAscentSample(sample);
      setTravelU(uTravel);
      setVfxBurstKey(1);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const executeAuthenticAscent = useCallback(
    (fromFloor: number, resolvedToSeal: { canonicalId: string; canonicalName: string } | null, chainToNextRound: boolean) => {
      const toFloor = Math.min(maxFloor, fromFloor + 1);
      if (toFloor === fromFloor) return;

      const originY = getFloorFeetY(fromFloor);
      const destY = getFloorFeetY(toFloor);
      const prof = avatarInfo.ascentProfile;
      const antiMs = Math.max(120, isLuffy ? 340 : prof.anticipationMs);
      const travelMs = Math.max(240, isLuffy ? 820 : prof.travelMs);
      const totalMs = antiMs + travelMs + prof.landingMs;

      setCinematicState('climb');
      setTravelU(0);
      setVfxBurstKey((k) => k + 1);

      let elapsedMs = 0;
      let prevTs: number | null = null;

      const tick = (now: number) => {
        const next = advanceAscentElapsedMs(elapsedMs, prevTs, now);
        elapsedMs = next.elapsedMs;
        prevTs = next.lastTimestamp;

        const { sample, uTravel } = computeAscentSample(elapsedMs, originY, destY);
        setAscentSample(sample);
        setTravelU(uTravel);

        if (!sample.completed && elapsedMs < totalMs + 16) {
          rafRef.current = window.requestAnimationFrame(tick);
        } else {
          rafRef.current = null;
          setCharFloor(toFloor);
          setAscentSample(null);
          setTravelU(0);

          if (resolvedToSeal) {
            setSealedAnswers((prev) =>
              prev.some((x) => x.canonicalId === resolvedToSeal.canonicalId)
                ? prev
                : [{ ...resolvedToSeal, floor: fromFloor }, ...prev]
            );
          }

          if (chainToNextRound) {
            scheduleTimer(() => {
              setCinematicState('round2');
              setAnswerInput(
                scene === 'sunny'
                  ? SAMPLE_QUESTIONS.sunny_1.defaultInput
                  : SAMPLE_QUESTIONS.konoha_2.defaultInput
              );
              setIsAutoPlaying(false);
            }, reducedMotion ? 220 : 600);
          }
        }
      };

      rafRef.current = window.requestAnimationFrame(tick);
    },
    [maxFloor, getFloorFeetY, avatarInfo, isLuffy, computeAscentSample, reducedMotion, scheduleTimer, scene]
  );

  // Strict Choreography (Fase 1 + Fase 4):
  // A(question) -> B(SAME card, ONLY input turns light green with canonical name + sound, 1.5s) -> C(card + sealed panel exit, 100% light) -> D(focus) -> E(climb + anchored shadows) -> F(next round)
  const triggerChoreographedAnswer = useCallback(
    (fromFloor: number, rawAnswer: string, chainToNextRound = true) => {
      clearAllTimers();
      setAscentSample(null);
      setTravelU(0);
      setMobileSealedOpen(false);

      const qMeta =
        scene === 'sunny'
          ? SAMPLE_QUESTIONS.sunny_1
          : fromFloor >= 2
            ? SAMPLE_QUESTIONS.konoha_2
            : SAMPLE_QUESTIONS.konoha_1;
      const resolved = resolveCanonicalAnswer(rawAnswer, qMeta.canonicalFallback);
      // Display canonical full name directly inside the SAME input field!
      setAnswerInput(resolved.canonicalName);

      try {
        soundEngine.play('correct');
      } catch {
        // Safe in headless environments
      }

      setCinematicState('confirmed');

      const holdMs = reducedMotion ? Math.min(1300, feedbackDurationMs) : feedbackDurationMs;
      scheduleTimer(() => {
        setCinematicState('dismiss');
        scheduleTimer(() => {
          setCinematicState('focus');
          scheduleTimer(() => {
            executeAuthenticAscent(fromFloor, resolved, chainToNextRound);
          }, reducedMotion ? 160 : 460);
        }, reducedMotion ? 140 : 420);
      }, holdMs);
    },
    [clearAllTimers, scene, reducedMotion, feedbackDurationMs, scheduleTimer, executeAuthenticAscent]
  );

  const goToState = useCallback(
    (next: CinematicStateId, overrideFloor?: number) => {
      clearAllTimers();
      setIsAutoPlaying(false);
      setAscentSample(null);
      setTravelU(0);
      const targetFloor = overrideFloor ?? (next === 'round2' ? Math.max(2, charFloor) : charFloor);

      if (next === 'climb') {
        executeAuthenticAscent(Math.min(maxFloor - 1, charFloor), null, false);
        return;
      }
      if (next === 'confirmed') {
        triggerChoreographedAnswer(charFloor, answerInput, true);
        return;
      }

      setCharFloor(targetFloor);
      setCinematicState(next);
      if (next === 'question') {
        setAnswerInput(scene === 'sunny' ? SAMPLE_QUESTIONS.sunny_1.defaultInput : SAMPLE_QUESTIONS.konoha_1.defaultInput);
      }
      if (next === 'round2') {
        setAnswerInput(scene === 'sunny' ? SAMPLE_QUESTIONS.sunny_1.defaultInput : SAMPLE_QUESTIONS.konoha_2.defaultInput);
      }
    },
    [clearAllTimers, charFloor, maxFloor, executeAuthenticAscent, triggerChoreographedAnswer, answerInput, scene]
  );

  // FASE 3: Real-time 4-state cinematic presentation sequence
  // 1.5s full tower -> 1.5s place name -> smooth zoom (name exits) -> ¡COMIENCEN! -> Question 1
  const runIntroSequence = useCallback(
    (targetScene: PrototypeSceneId, chainAnswerDemo = false) => {
      clearAllTimers();
      setIsAutoPlaying(true);
      setIsInitialStartBanner(true);
      setCharFloor(1);
      setAscentSample(null);
      setTravelU(0);
      setMobileSealedOpen(false);
      setSealedAnswers(targetScene === 'sunny' ? [...INITIAL_SEALED_SUNNY] : [...INITIAL_SEALED_KONOHA]);
      const q1 = targetScene === 'sunny' ? SAMPLE_QUESTIONS.sunny_1 : SAMPLE_QUESTIONS.konoha_1;
      setAnswerInput(q1.defaultInput);
      setCinematicState('full');

      // Estado 2: Nombre del lugar tras los primeros 1.5s
      scheduleTimer(() => {
        setCinematicState('title');
        // Estado 3: Acercamiento tras otros 1.5s (nombre desaparece durante la transición)
        scheduleTimer(() => {
          setCinematicState('zoom');
          // Estado 4: ¡COMIENCEN! al finalizar el zoom
          scheduleTimer(() => {
            setCinematicState('start');
            // Pregunta 1 tras ¡COMIENCEN!
            scheduleTimer(() => {
              setCinematicState('question');
              if (chainAnswerDemo) {
                scheduleTimer(() => {
                  triggerChoreographedAnswer(1, q1.defaultInput, true);
                }, 1800);
              } else {
                setIsAutoPlaying(false);
              }
            }, INTRO_STAGE_START_BANNER_MS);
          }, INTRO_STAGE_ZOOM_MS);
        }, INTRO_STAGE_TITLE_MS);
      }, INTRO_STAGE_FULL_MS);
    },
    [clearAllTimers, scheduleTimer, triggerChoreographedAnswer]
  );

  // Auto-play initial 4-state cinematic intro on open unless URL explicitly selects an inspection ?state=...
  useEffect(() => {
    if (!init.hasExplicitState && init.mode === 'classic') {
      runIntroSequence(init.scene, false);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const startAutoSequence = useCallback(() => {
    runIntroSequence(scene, true);
  }, [runIntroSequence, scene]);

  const handleSceneChange = (nextScene: PrototypeSceneId) => {
    setScene(nextScene);
    setMode('classic');
    setAvatarId(nextScene === 'sunny' ? 'luffy_strawhat' : 'naruto_uzumaki');
    runIntroSequence(nextScene, false);
  };

  const handleModeChange = (nextMode: PrototypeModeId) => {
    clearAllTimers();
    setIsAutoPlaying(false);
    setAscentSample(null);
    setTravelU(0);
    setMode(nextMode);
    if (nextMode === 'infinite') {
      setScene('konoha');
      setCharFloor(1);
      setCinematicState('zoom');
      setSealedAnswers([...INITIAL_SEALED_KONOHA]);
    } else {
      runIntroSequence('konoha', false);
    }
  };

  const charX = stageDims.axisX;
  const charY = ascentSample ? ascentSample.y : getFloorFeetY(charFloor);
  const charAnim: AvatarAnimationName = ascentSample ? ascentSample.animation : 'idle';
  const spriteOffsetY = ascentSample ? ascentSample.spriteOffsetY : 0;

  // FASE 3: Architecturally anchored origin & destination shadows (NEVER chase character in mid-air!)
  const shadowState = useMemo(
    () =>
      computeAnchoredShadows(
        Boolean(ascentSample),
        ascentSample ? ascentSample.phase : 'idle',
        travelU
      ),
    [ascentSample, travelU]
  );

  const avatarMetrics = useMemo(
    () => getAvatarDisplayMetrics(avatarInfo, AVATAR_DISPLAY_WIDTH, charAnim),
    [avatarInfo, charAnim]
  );

  const fullScale = useMemo(() => {
    const chromeH = showControls ? (isMobile ? 168 : 108) : 24;
    const usableH = Math.max(260, viewport.h - chromeH);
    const usableW = Math.max(240, viewport.w - 28);
    const refH = isInfinite ? 668 : classicMeta.height;
    const raw = Math.min(usableH / refH, usableW / stageDims.width);
    return Math.max(0.75, Math.min(1.6, Number(raw.toFixed(2))));
  }, [viewport.w, viewport.h, isMobile, showControls, isInfinite, classicMeta.height, stageDims.width]);

  // Both Estado 1 ('full') and Estado 2 ('title') display the FULL centered tower!
  const isZoomed = cinematicState !== 'full' && cinematicState !== 'title';
  const zoomScale = isMobile ? 1.5 : 1.75; // Balanced 16-bit framing: P1/P2 near lower area, P3 naturally clears question card!
  const targetScale = isZoomed ? zoomScale : fullScale;

  // FASE 4: STABLE CAMERA COMPOSITION
  // - NEVER pushes the camera downward to expose empty space below the tower when a question opens!
  // - On Floors 1..3, keeps the base of the tower cleanly anchored near the bottom edge of the stage.
  // - On Floor 1 (and partially Floor 2), the bottom-left question card may cover the character;
  //   by Floor 3, the character rises NATURALLY above the card without camera displacement!
  // - For higher floors (4+ / Infinite), pans smoothly upward ONLY to keep the character inside the upper visible window.
  const stageCenterY = viewport.h / 2 - (showControls ? (isMobile ? 28 : 18) : 0);
  const towerCenterNativeY = stageDims.height / 2;
  const fullGroundOffsetY = isMobile ? 22 : 24;

  // Base-anchored translateY: places bottom of tower (`stageDims.height`) cleanly near bottom of viewport above dock
  const bottomMarginPx = showControls ? (isMobile ? 116 : 56) : 12;
  const baseAnchoredTranslateY =
    (viewport.h - bottomMarginPx) - stageCenterY - (stageDims.height - towerCenterNativeY) * targetScale;

  // Follow-upward translateY: activates ONLY when character climbs high enough to approach top 34% of viewport
  const comfortTopScreenY = isMobile ? viewport.h * 0.34 : viewport.h * 0.36;
  const followUpTranslateY =
    comfortTopScreenY - stageCenterY - (charY - 26 - towerCenterNativeY) * targetScale;

  // Never go lower than baseAnchoredTranslateY (never expose empty space below the base!)
  const stableZoomTranslateY = Math.max(baseAnchoredTranslateY, followUpTranslateY);

  const translateY = isZoomed
    ? cinematicState === 'detail'
      ? baseAnchoredTranslateY
      : stableZoomTranslateY
    : fullGroundOffsetY;

  const isDialogUp =
    cinematicState === 'start' ||
    cinematicState === 'dimmed' ||
    cinematicState === 'question' ||
    cinematicState === 'confirmed' ||
    cinematicState === 'round2';

  const presentationMeta = TOWER_SCENE_PRESENTATION_CONFIG[scene];

  const backdropScale = isZoomed ? (isMobile ? 1.08 : 1.12) : 1;
  const altitudeRatio = Math.min(1, Math.max(0, (charFloor - 1) / 14));
  const activeQuestion =
    scene === 'sunny'
      ? SAMPLE_QUESTIONS.sunny_1
      : cinematicState === 'round2' || charFloor >= 2
        ? SAMPLE_QUESTIONS.konoha_2
        : SAMPLE_QUESTIONS.konoha_1;

  const cameraTransition = reducedMotion
    ? { duration: 0.16 }
    : ascentSample
      ? { duration: 0.08, ease: 'linear' as const }
      : cinematicState === 'zoom'
        ? { duration: 0.88, ease: [0.22, 1, 0.36, 1] as const }
        : { duration: 0.72, ease: [0.22, 1, 0.36, 1] as const };

  const visibleInfiniteFloors = useMemo(() => {
    if (!isInfinite) return [];
    const list: number[] = [];
    const lo = Math.max(1, charFloor - 4);
    const hi = Math.min(INFINITE_TOTAL_FLOORS + 2, charFloor + 5);
    for (let f = lo; f <= hi; f += 1) list.push(f);
    return list;
  }, [isInfinite, charFloor]);

  const showQuestionComposite =
    cinematicState === 'question' || cinematicState === 'confirmed' || cinematicState === 'round2';

  const useLuffyT13Climb = isLuffy && ascentSample !== null && charAnim === 'climb';
  const luffyFrameIdx = Math.max(0, Math.min(LUFFY_T13_FRAME_COUNT - 1, ascentSample?.frameIndex ?? 0));

  return (
    <div
      data-testid="t1-prototype-stage"
      data-scene={scene}
      data-mode={mode}
      data-cinematic-state={cinematicState}
      data-floor={charFloor}
      data-avatar={avatarId}
      className="relative overflow-hidden bg-[#101426] text-[#F2E8D5] select-none"
      style={{
        width: init.mobilePreview ? '390px' : '100vw',
        height: init.mobilePreview ? '844px' : '100dvh',
      }}
    >
      {/* LAYER 1: Existing 16-Bit Backdrop (kept per Fase 5) */}
      <motion.div
        aria-hidden="true"
        animate={{ scale: backdropScale }}
        transition={cameraTransition}
        className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center"
      >
        <img
          src={isSunny ? sunnyBackdropUrl : konohaBackdropUrl}
          alt=""
          className="pixel-art h-full w-full object-cover object-bottom"
        />
        {isInfinite && altitudeRatio > 0.1 && (
          <div
            className="absolute inset-0 bg-[#0B1024] transition-opacity duration-500"
            style={{ opacity: altitudeRatio * 0.42 }}
          />
        )}
      </motion.div>

      {/* LAYER 2: 2D Stable Camera Rig (Tower + Anchored Dual Shadows + Character) */}
      <div
        className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
        style={{ paddingBottom: showControls ? (isMobile ? '56px' : '36px') : '0px' }}
      >
        <motion.div
          animate={{ scale: targetScale, y: translateY }}
          transition={cameraTransition}
          className="relative"
          style={{
            width: `${stageDims.width}px`,
            height: `${stageDims.height}px`,
            transformOrigin: '50% 50%',
          }}
        >
          {/* Konoha Solidary Stone Plaza Apron (keeps foundation grounded) */}
          {!isSunny && (
            <div
              aria-hidden="true"
              data-testid="t1-konoha-ground-plaza"
              className="pointer-events-none absolute left-1/2 -translate-x-1/2"
              style={{
                top: `${stageDims.height - 16}px`,
                width: '1280px',
                height: '120px',
                backgroundColor: '#2A3147',
                borderTop: '2px solid #080B16',
                boxShadow: 'inset 0 2px 0 #5D6782',
                backgroundImage:
                  'repeating-linear-gradient(to bottom, transparent 0px, transparent 6px, #1D2236 6px, #1D2236 7px)',
                zIndex: 0,
              }}
            />
          )}

          {/* CLASSIC 7-FLOOR MONUMENT vs INFINITE MODULAR STACK */}
          {!isInfinite ? (
            <img
              src={isSunny ? sunnyTowerUrl : konohaTowerUrl}
              alt={isSunny ? 'Mástil Sunny (7 pisos) — One Piece' : 'Atalaya Konoha (7 pisos) — Naruto'}
              width={classicMeta.width}
              height={classicMeta.height}
              className="pixel-art relative z-[1] block h-full w-full"
            />
          ) : (
            <div className="relative z-[1] h-full w-full">
              <img
                src={konohaInfBaseUrl}
                alt=""
                width={infMeta.width}
                height={infMeta.baseHeight}
                className="pixel-art absolute left-0"
                style={{ top: `${stageDims.height - infMeta.baseHeight}px` }}
              />
              {visibleInfiniteFloors.map((lvl) => {
                const modIdx = INFINITE_PATTERN[(lvl - 1) % INFINITE_PATTERN.length];
                const feetY = getFloorFeetY(lvl);
                return (
                  <img
                    key={lvl}
                    src={konohaInfModUrls[modIdx]}
                    alt=""
                    width={infMeta.width}
                    height={infMeta.moduleHeight}
                    className="pixel-art absolute left-0"
                    style={{ top: `${feetY - FLOOR_STEP}px`, zIndex: 2 }}
                  />
                );
              })}
            </div>
          )}

          {/* Floor Marker Badge when zoomed */}
          {isZoomed && (
            <div
              aria-hidden="true"
              className="absolute border border-[#080B16] bg-[#151B32]/90 px-1.5 py-0.5 font-pixel-hud text-[9px] leading-none text-[#FCE6A6]"
              style={{
                left: `${stageDims.axisX - 78}px`,
                top: `${getFloorFeetY(charFloor) - 18}px`,
                zIndex: 15,
              }}
            >
              P{charFloor}
            </div>
          )}

          {/* Authentic Profile-Driven Ascent VFX (Naruto Chakra Smoke / Goku Ki / Luffy Sparks) */}
          <AvatarAscentVfx
            burstKey={vfxBurstKey}
            vfx={avatarInfo.ascentProfile.vfx}
            anchorX={charX}
            anchorY={charY}
            reducedMotion={reducedMotion}
          />

          {/* FASE 3: ORIGIN FLOOR SHADOW (Stays anchored on origin deck; shrinks & disappears on liftoff!) */}
          {shadowState.originOpacity > 0 && (
            <span
              aria-hidden="true"
              data-testid="t1-origin-shadow"
              style={{
                position: 'absolute',
                left: `${charX - shadowState.originWidth / 2}px`,
                top: `${getFloorFeetY(charFloor) - 1}px`,
                width: `${shadowState.originWidth}px`,
                height: '3px',
                backgroundColor: '#080B16',
                opacity: shadowState.originOpacity,
                zIndex: 18,
              }}
            />
          )}

          {/* FASE 3: DESTINATION FLOOR SHADOW (Appears on dest deck BEFORE land starts!) */}
          {shadowState.destOpacity > 0 && charFloor < maxFloor && (
            <span
              aria-hidden="true"
              data-testid="t1-dest-shadow"
              style={{
                position: 'absolute',
                left: `${charX - shadowState.destWidth / 2}px`,
                top: `${getFloorFeetY(charFloor + 1) - 1}px`,
                width: `${shadowState.destWidth}px`,
                height: '3px',
                backgroundColor: '#080B16',
                opacity: shadowState.destOpacity,
                zIndex: 18,
              }}
            />
          )}

          {/* Integrated Chibi V3.1 Character (Exact Foot-Anchor Positioning; 35-frame 2-arm Luffy sheet during climb!) */}
          {useLuffyT13Climb ? (
            <div
              data-testid="t1-character-anchor"
              data-luffy-2arm="true"
              data-frame-index={luffyFrameIdx}
              className="pixel-art absolute"
              style={{
                left: `${charX - LUFFY_T13_ANCHOR_X}px`,
                top: `${charY - LUFFY_T13_ANCHOR_Y + spriteOffsetY}px`,
                width: `${LUFFY_T13_DISPLAY_W}px`,
                height: `${LUFFY_T13_DISPLAY_H}px`,
                backgroundImage: `url(${luffyClimbT13Url})`,
                backgroundSize: `${LUFFY_T13_DISPLAY_W * LUFFY_T13_FRAME_COUNT}px ${LUFFY_T13_DISPLAY_H}px`,
                backgroundPosition: `${-luffyFrameIdx * LUFFY_T13_DISPLAY_W}px 0px`,
                backgroundRepeat: 'no-repeat',
                zIndex: 20,
              }}
            />
          ) : (
            <div
              data-testid="t1-character-anchor"
              data-feet-y={charY}
              data-floor-y={getFloorFeetY(charFloor)}
              className="absolute"
              style={{
                left: `${charX - avatarMetrics.anchorX}px`,
                top: `${charY - avatarMetrics.anchorY + spriteOffsetY}px`,
                zIndex: 20,
              }}
            >
              <AvatarSprite
                avatarId={avatarId}
                animation={charAnim}
                size={AVATAR_DISPLAY_WIDTH}
                trimHeadroom={false}
                frameIndexOverride={ascentSample?.frameIndex}
                allowReducedMotionPlayback={false}
                title={avatarInfo.name}
              />
            </div>
          )}
        </motion.div>
      </div>

      {/* LAYER 3: Compositor-Only Lighting Scrim */}
      <motion.div
        aria-hidden="true"
        animate={{ opacity: isDialogUp ? 1 : 0 }}
        transition={{ duration: reducedMotion ? 0.14 : 0.42 }}
        className="pointer-events-none absolute inset-0 z-20"
        style={{
          background:
            'radial-gradient(ellipse 64% 48% at 50% 34%, rgba(8,11,22,0.18) 0%, rgba(8,11,22,0.50) 62%, rgba(8,11,22,0.68) 100%)',
        }}
      />

      {/* TOP COMPACT HUD HEADER */}
      <header className="safe-top-bar pointer-events-auto relative z-30 flex items-center justify-between gap-2 border-b-2 border-[#080B16] bg-[#151B32]/90 px-3 py-2 sm:px-6">
        <p role="status" aria-live="polite" className="sr-only">
          {isSunny ? 'Mástil Sunny' : 'Atalaya Konoha'} ({isInfinite ? 'Infinito' : 'Clásico 7 Pisos'}), Piso {charFloor}, estado {cinematicState}.
        </p>
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 whitespace-nowrap border-2 border-[#080B16] bg-[#B53132] px-2 py-0.5 font-pixel-hud text-sm tracking-wider text-[#FCE6A6]">
            T1.3
          </span>
          <h1 className="truncate font-pixel-title text-xs sm:text-sm text-[#FFFDF7] px-text-shadow">
            {isSunny
              ? isMobile ? 'SUNNY' : 'MÁSTIL SUNNY · 7 PISOS'
              : isInfinite
                ? isMobile ? 'KONOHA ∞' : 'ATALAYA KONOHA · MODO INFINITO'
                : isMobile ? 'KONOHA' : 'ATALAYA KONOHA · 7 PISOS'}
          </h1>
          <span className="hidden md:inline font-pixel-hud text-base text-[#77D8D5]">
            · PISO {charFloor}{isInfinite ? ' (∞)' : '/7'} · {avatarInfo.name.toUpperCase()}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => handleSceneChange('konoha')}
            className={`rpg-btn px-1.5 sm:px-2 py-1 font-pixel-hud text-[11px] sm:text-sm ${
              scene === 'konoha' && !isInfinite ? 'rpg-btn-gold' : 'rpg-btn-slate'
            }`}
          >
            {isMobile ? 'KONOHA' : 'KONOHA 7F'}
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('infinite')}
            className={`rpg-btn px-1.5 sm:px-2 py-1 font-pixel-hud text-[11px] sm:text-sm ${
              isInfinite ? 'rpg-btn-gold' : 'rpg-btn-slate'
            }`}
          >
            {isMobile ? '∞' : 'INFINITO ∞'}
          </button>
          <button
            type="button"
            onClick={() => handleSceneChange('sunny')}
            className={`rpg-btn px-1.5 sm:px-2 py-1 font-pixel-hud text-[11px] sm:text-sm ${
              scene === 'sunny' ? 'rpg-btn-gold' : 'rpg-btn-slate'
            }`}
          >
            {isMobile ? 'SUNNY' : 'SUNNY 7F'}
          </button>
          <button
            type="button"
            data-testid="t1-accessibility-toggle"
            onClick={() => setConfigOpen((v) => !v)}
            aria-expanded={configOpen}
            aria-label="Configuración de movimiento y accesibilidad"
            className={`rpg-btn px-1.5 sm:px-2 py-1 font-pixel-hud text-[11px] sm:text-sm ${
              configOpen ? 'rpg-btn-cyan' : 'rpg-btn-slate'
            }`}
          >
            ⚙
          </button>
        </div>
      </header>

      {/* Accessibility & Motion Configuration Panel */}
      <AnimatePresence>
        {configOpen && (
          <motion.aside
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.16 }}
            aria-label="Configuración de movimiento"
            className="rpg-panel-dark pointer-events-auto absolute right-3 top-14 z-50 w-[300px] sm:w-[340px] p-3.5"
          >
            <div className="flex items-center justify-between border-b border-[#394D70] pb-2">
              <span className="font-pixel-title text-xs text-[#F0C66A]">
                ACCESIBILIDAD Y RITMO
              </span>
              <button
                type="button"
                onClick={() => setConfigOpen(false)}
                className="font-pixel-hud text-sm text-[#AEBAD0] hover:text-[#FFFDF7]"
              >
                CERRAR
              </button>
            </div>

            <div className="mt-2.5 space-y-2">
              <button
                type="button"
                onClick={() => setReducedMotion(false)}
                className={`w-full border-2 p-2 text-left ${
                  !reducedMotion
                    ? 'border-[#39B9D0] bg-[#1D2B4A]'
                    : 'border-[#080B16] bg-[#101426]'
                }`}
              >
                <p className="font-pixel-hud text-base text-[#FFFDF7]">
                  {!reducedMotion ? '● ' : '○ '}Movimiento normal
                </p>
                <p className="font-pixel-body text-xs text-[#C4D0E5]">
                  Reproduce las animaciones y transiciones completas.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setReducedMotion(true)}
                className={`w-full border-2 p-2 text-left ${
                  reducedMotion
                    ? 'border-[#39B9D0] bg-[#1D2B4A]'
                    : 'border-[#080B16] bg-[#101426]'
                }`}
              >
                <p className="font-pixel-hud text-base text-[#FFFDF7]">
                  {reducedMotion ? '● ' : '○ '}Movimiento reducido
                </p>
                <p className="font-pixel-body text-xs text-[#C4D0E5]">
                  Limita los desplazamientos de cámara y las animaciones amplias para personas que prefieren reducir el movimiento.
                </p>
              </button>

              <div className="border-t border-[#394D70] pt-2">
                <label className="flex items-center justify-between font-pixel-hud text-sm text-[#D8CCB6]">
                  <span>Duración feedback verde:</span>
                  <span className="text-[#FCE6A6]">{(feedbackDurationMs / 1000).toFixed(1)}s</span>
                </label>
                <input
                  type="range"
                  min={1000}
                  max={2500}
                  step={100}
                  value={feedbackDurationMs}
                  onChange={(e) => setFeedbackDurationMs(Number(e.target.value))}
                  className="rpg-range mt-1 w-full"
                />
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* LAYER 4A: FASE 3 Estado 2 — Place Title directly over the scene (ZERO box/card/panel!) */}
      <AnimatePresence>
        {cinematicState === 'title' && (
          <motion.div
            key={`place-title-${scene}`}
            data-testid="t1-place-title"
            initial={{
              opacity: 0,
              filter: reducedMotion ? 'blur(0px)' : 'blur(10px)',
              y: reducedMotion ? 0 : 8,
              scale: reducedMotion ? 1 : 0.97,
            }}
            animate={{
              opacity: 1,
              filter: 'blur(0px)',
              y: 0,
              scale: 1,
              transition: { duration: 1, ease: [0.37, 0, 0.63, 1] },
            }}
            exit={{
              opacity: 0,
              filter: reducedMotion ? 'blur(0px)' : 'blur(8px)',
              y: reducedMotion ? 0 : presentationMeta.exitVariant === 'wind-mist' ? -14 : -10,
              x: reducedMotion ? 0 : presentationMeta.exitVariant === 'wind-mist' ? 18 : -16,
              letterSpacing: reducedMotion ? undefined : '0.28em',
              transition: { duration: reducedMotion ? 0.35 : 0.65, ease: [0.4, 0, 0.2, 1] },
            }}
            className="pointer-events-none absolute inset-x-0 z-30 flex flex-col items-center justify-center px-4 text-center"
            style={{ top: isMobile ? '7.5%' : '6.8%' }}
          >
            <div className="flex items-center gap-3 sm:gap-4">
              {/* Discrete 16-bit pixel diamond accent matching theme (no box/card!) */}
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 rotate-45 border border-[#080B16]"
                style={{
                  backgroundColor: presentationMeta.ornamentKind === 'sunny' ? '#77D8D5' : '#F0C66A',
                  boxShadow: '0 2px 0 rgba(8,11,22,0.85)',
                }}
              />
              <h2
                className="font-pixel-title uppercase tracking-[0.16em] text-[#FFF7DF]"
                style={{
                  fontSize: isMobile ? '24px' : 'clamp(28px, 3.6vw, 44px)',
                  lineHeight: 1.15,
                  textShadow:
                    '-3px 0 0 #080B16, 3px 0 0 #080B16, 0 -3px 0 #080B16, 0 3px 0 #080B16, -2px -2px 0 #080B16, 2px -2px 0 #080B16, -2px 2px 0 #080B16, 2px 2px 0 #080B16, 0 6px 0 rgba(8,11,22,0.92), 0 10px 22px rgba(8,11,22,0.65)',
                }}
              >
                {presentationMeta.locationTitle}
              </h2>
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 rotate-45 border border-[#080B16]"
                style={{
                  backgroundColor: presentationMeta.ornamentKind === 'sunny' ? '#77D8D5' : '#F0C66A',
                  boxShadow: '0 2px 0 rgba(8,11,22,0.85)',
                }}
              />
            </div>
            {/* Tapered ornamental hairline rule (pure flourish, zero panel/rectangle) */}
            <div
              aria-hidden="true"
              className="mt-2 h-[2px] w-36 sm:w-52"
              style={{
                background:
                  presentationMeta.ornamentKind === 'sunny'
                    ? 'linear-gradient(90deg, transparent 0%, #77D8D5 30%, #FCE6A6 50%, #77D8D5 70%, transparent 100%)'
                    : 'linear-gradient(90deg, transparent 0%, #F0C66A 28%, #FFF7DF 50%, #F0C66A 72%, transparent 100%)',
                boxShadow: '0 2px 0 rgba(8,11,22,0.85)',
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* LAYER 4B: FASE 3 Estado 4 — ¡COMIENCEN! Initial Start Message (replaces RONDA 1 strictly on start; Round 2+ keeps RONDA N) */}
      <AnimatePresence>
        {(cinematicState === 'start' || cinematicState === 'dimmed') && (
          <motion.div
            key="round-banner"
            data-testid="t1-start-banner"
            initial={{ opacity: 0, scale: reducedMotion ? 1 : 0.86 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: reducedMotion ? 1 : 1.08 }}
            transition={{ duration: reducedMotion ? 0.14 : 0.34, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center px-4"
            style={{ paddingTop: isMobile ? '10vh' : '6vh' }}
          >
            {isInitialStartBanner && charFloor === 1 ? (
              <div className="text-center">
                <p
                  className="font-pixel-title tracking-[0.12em] text-[#FCE6A6]"
                  style={{
                    fontSize: isMobile ? '30px' : 'clamp(36px, 4.4vw, 54px)',
                    lineHeight: 1.1,
                    textShadow:
                      '-3px 0 0 #080B16, 3px 0 0 #080B16, 0 -3px 0 #080B16, 0 3px 0 #080B16, -2px -2px 0 #080B16, 2px -2px 0 #080B16, -2px 2px 0 #080B16, 2px 2px 0 #080B16, 0 7px 0 #8E5219, 0 12px 26px rgba(8,11,22,0.8)',
                  }}
                >
                  ¡COMIENCEN!
                </p>
              </div>
            ) : (
              <div className="rpg-panel-gold px-7 py-4 text-center">
                <p className="font-pixel-hud text-lg tracking-[0.22em] text-[#77D8D5]">
                  {isSunny ? 'MÁSTIL SUNNY' : 'ATALAYA KONOHA'} · PISO {charFloor}
                </p>
                <p className="mt-1 font-pixel-title text-2xl sm:text-3xl text-[#FCE6A6] px-text-shadow-lg">
                  RONDA {charFloor}
                </p>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* LAYER 5: Bottom-Left Question Card + Right Sealed Answers Panel (1792x850 Reference Composition!) */}
      <AnimatePresence mode="wait">
        {showQuestionComposite && (
          <motion.div
            key={`question-composite-r${charFloor}`}
            initial={{ opacity: 0, y: reducedMotion ? 0 : 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reducedMotion ? 0 : 20 }}
            transition={{ duration: reducedMotion ? 0.14 : 0.28 }}
            className="pointer-events-auto absolute inset-x-0 z-30 flex justify-center px-3 sm:px-6 lg:px-10"
            style={{
              bottom: isKeyboardOpen
                ? `${activeKeyboardPx + 10}px`
                : showControls
                  ? isMobile
                    ? '138px'
                    : '64px'
                  : '24px',
            }}
          >
            <div className="flex w-full max-w-[1160px] flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              {/* SAME QUESTION CARD — NEVER REPLACED! ONLY INPUT TURNS LIGHT GREEN ON CONFIRMED */}
              <section
                aria-label={`Pregunta de Piso ${charFloor}`}
                data-testid="t1-question-card"
                className="rpg-panel-cyan w-full lg:max-w-[580px] bg-[#151B32]/94 p-3.5 sm:p-5"
              >
                <div className="flex items-center justify-between gap-2 border-b-2 border-[#080B16] pb-2">
                  <div className="flex items-center gap-2">
                    <span className="border border-[#080B16] bg-[#F0C66A] px-2 py-0.5 font-pixel-title text-[10px] sm:text-xs text-[#101426]">
                      RONDA {charFloor}
                    </span>
                    <span className="font-pixel-hud text-base sm:text-lg text-[#77D8D5]">
                      PISO {charFloor}{isInfinite ? '' : '/7'} · {activeQuestion.difficulty}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {isMobile && (
                      <button
                        type="button"
                        data-testid="t1-mobile-sealed-toggle"
                        onClick={() => setMobileSealedOpen((v) => !v)}
                        aria-expanded={mobileSealedOpen}
                        className="rpg-btn rpg-btn-slate px-2 py-0.5 font-pixel-hud text-xs"
                      >
                        <PixelIcon name="lock" size={12} />
                        Selladas · {sealedAnswers.length}
                      </button>
                    )}
                    <span className="font-pixel-hud text-xl sm:text-2xl text-[#FCE6A6]">28s</span>
                  </div>
                </div>

                {/* Mobile Collapsible Sealed Answers Drawer */}
                {isMobile && mobileSealedOpen && (
                  <div
                    data-testid="t1-mobile-sealed-drawer"
                    className="rpg-panel-dark mt-2 max-h-[116px] overflow-y-auto p-2.5"
                  >
                    <p className="font-pixel-title text-[10px] text-[#F0C66A]">
                      RESPUESTAS SELLADAS ({sealedAnswers.length})
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {sealedAnswers.map((item) => (
                        <li
                          key={item.canonicalId}
                          className="rpg-inset flex items-center justify-between gap-2 px-2 py-1 text-xs"
                        >
                          <span className="truncate font-pixel-body text-[#F2E8D5]">
                            <strong className="font-pixel-hud text-[#C9ADF0]">P{item.floor}</strong> · {item.canonicalName}
                          </span>
                          <PixelIcon name="lock" size={12} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Question prompt ALWAYS stays visible in its exact original box */}
                <div className="rpg-inset mt-2.5 px-3.5 py-2.5 sm:px-4 sm:py-3.5">
                  <p className="font-pixel-body text-sm sm:text-lg font-semibold leading-snug text-[#FFFDF7]">
                    {activeQuestion.prompt}
                  </p>
                </div>

                {/* FASE 1: SAME FORM — ONLY THE INPUT FIELD TURNS LIGHT GREEN WITH CANONICAL FULL NAME */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (cinematicState === 'confirmed') return;
                    if (charFloor < maxFloor) {
                      triggerChoreographedAnswer(charFloor, answerInput, true);
                    } else {
                      goToState('full', 1);
                    }
                  }}
                  className="mt-2.5 flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    type="text"
                    data-testid="t1-answer-input"
                    data-correct={cinematicState === 'confirmed' ? 'true' : 'false'}
                    readOnly={cinematicState === 'confirmed'}
                    value={answerInput}
                    onChange={(e) => setAnswerInput(e.target.value)}
                    className={`min-h-[44px] flex-1 px-3 py-1.5 font-pixel-body text-base transition-colors duration-200 ${
                      cinematicState === 'confirmed'
                        ? 'border-2 border-[#166534] bg-[#86EFAC] font-bold text-[#080B16] shadow-[inset_2px_2px_0_rgba(255,255,255,0.45)]'
                        : 'rpg-input'
                    }`}
                    placeholder="Escribe tu respuesta (ej. Naruto, Minato, Zoro)..."
                  />
                  <button
                    type="submit"
                    disabled={cinematicState === 'confirmed'}
                    className="rpg-btn rpg-btn-gold min-h-[44px] px-4 py-1.5 font-pixel-title text-[11px] sm:text-xs shrink-0 disabled:opacity-75"
                  >
                    {charFloor < maxFloor ? 'CONFIRMAR' : 'REINICIAR'}
                  </button>
                </form>
              </section>

              {/* DESKTOP RIGHT PANEL: RESPUESTAS SELLADAS (Stays visible alongside card, disappears with card!) */}
              {!isMobile && (
                <aside
                  data-testid="t1-desktop-sealed-panel"
                  aria-label="Respuestas selladas"
                  className="rpg-panel-dark hidden lg:flex w-[276px] shrink-0 flex-col p-4"
                >
                  <div className="flex items-center justify-between border-b-2 border-[#394D70] pb-2">
                    <h2 className="font-pixel-title text-[11px] tracking-wider text-[#F0C66A] px-text-shadow">
                      RESPUESTAS SELLADAS
                    </h2>
                    <span className="font-pixel-hud text-base text-[#77D8D5]">
                      {sealedAnswers.length}
                    </span>
                  </div>

                  <ul className="mt-2.5 max-h-[168px] space-y-1.5 overflow-y-auto pr-1">
                    {sealedAnswers.map((item) => (
                      <li
                        key={item.canonicalId}
                        className="rpg-inset flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="shrink-0 font-pixel-hud text-sm text-[#C9ADF0]">
                            P{item.floor}
                          </span>
                          <span className="truncate font-pixel-body font-semibold text-[#F2E8D5]">
                            {item.canonicalName}
                          </span>
                        </div>
                        <PixelIcon name="lock" size={13} />
                      </li>
                    ))}
                  </ul>
                </aside>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* SIMULATED MOBILE VIRTUAL KEYBOARD OVERLAY (when testing keyboard ergonomics in DevTools / mobile preview) */}
      {isMobile && simulatedKeyboardPx > 0 && showQuestionComposite && (
        <div
          aria-hidden="true"
          data-testid="t1-simulated-keyboard"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-center justify-center border-t-2 border-[#394D70] bg-[#0C1020]/95 px-4 text-center"
          style={{ height: `${simulatedKeyboardPx}px` }}
        >
          <span className="font-pixel-hud text-sm tracking-wider text-[#77D8D5]">
            ⌨ TECLADO VIRTUAL DEL MÓVIL ({simulatedKeyboardPx}px)
          </span>
          <span className="mt-1 font-pixel-body text-xs text-[#AEBAD0]">
            La tarjeta sube automáticamente por encima del teclado vía visualViewport
          </span>
        </div>
      )}

      {/* ISOLATED PROTOTYPE CONTROL DOCK */}
      {showControls && (
        <footer className="safe-bottom-bar pointer-events-auto absolute inset-x-0 bottom-0 z-40 border-t-2 border-[#080B16] bg-[#101426]/95 px-2.5 py-2 sm:px-5">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {isInfinite ? (
                <>
                  <button
                    type="button"
                    onClick={() => triggerChoreographedAnswer(charFloor, answerInput, false)}
                    className="rpg-btn rpg-btn-gold px-2.5 py-1 font-pixel-hud text-xs sm:text-sm"
                  >
                    ▲ SUBIR PISO ({charFloor}→{Math.min(maxFloor, charFloor + 1)})
                  </button>
                  {[1, 3, 5, 10, 15, 18].map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => goToState('question', f)}
                      className={`rpg-btn px-2 py-1 font-pixel-hud text-xs sm:text-sm ${
                        charFloor === f ? 'rpg-btn-cyan' : 'rpg-btn-slate'
                      }`}
                    >
                      P{f}
                    </button>
                  ))}
                </>
              ) : scene === 'konoha' ? (
                <>
                  <button
                    type="button"
                    onClick={isAutoPlaying ? () => goToState('full', 1) : () => runIntroSequence('konoha', false)}
                    className="rpg-btn rpg-btn-gold px-2.5 py-1 font-pixel-hud text-xs sm:text-sm"
                  >
                    {isAutoPlaying ? 'DETENER' : '▶ INTRO'}
                  </button>
                  <button
                    type="button"
                    onClick={isAutoPlaying ? () => goToState('full', 1) : startAutoSequence}
                    className="rpg-btn rpg-btn-slate px-2 py-1 font-pixel-hud text-xs sm:text-sm"
                  >
                    ▶ DEMO
                  </button>
                  {(
                    [
                      ['full', '1. 7F'],
                      ['title', '2. Lugar'],
                      ['zoom', '3. Zoom'],
                      ['start', '4. ¡Comiencen!'],
                      ['question', 'P1 Preg'],
                      ['confirmed', 'Acierto→Subir'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => goToState(id, id === 'full' || id === 'title' ? 1 : undefined)}
                      className={`rpg-btn px-2 py-1 font-pixel-hud text-xs sm:text-sm ${
                        cinematicState === id && (id !== 'question' || charFloor === 1)
                          ? 'rpg-btn-cyan'
                          : 'rpg-btn-slate'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {[2, 3, 7].map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => goToState('question', f)}
                      className={`rpg-btn px-2 py-1 font-pixel-hud text-xs sm:text-sm ${
                        charFloor === f ? 'rpg-btn-gold' : 'rpg-btn-slate'
                      }`}
                    >
                      P{f}
                    </button>
                  ))}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={isAutoPlaying ? () => goToState('full', 1) : () => runIntroSequence('sunny', false)}
                    className="rpg-btn rpg-btn-gold px-2.5 py-1 font-pixel-hud text-xs sm:text-sm"
                  >
                    {isAutoPlaying ? 'DETENER' : '▶ INTRO'}
                  </button>
                  {(
                    [
                      ['full', '1. 7F'],
                      ['title', '2. Lugar'],
                      ['zoom', '3. Zoom'],
                      ['start', '4. ¡Comiencen!'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => goToState(id, 1)}
                      className={`rpg-btn px-2 py-1 font-pixel-hud text-xs sm:text-sm ${
                        cinematicState === id ? 'rpg-btn-cyan' : 'rpg-btn-slate'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => goToState('question', 1)}
                    className={`rpg-btn px-2 py-1 font-pixel-hud text-xs sm:text-sm ${
                      cinematicState === 'question' && charFloor === 1 ? 'rpg-btn-cyan' : 'rpg-btn-slate'
                    }`}
                  >
                    P1 Preg
                  </button>
                  <button
                    type="button"
                    onClick={() => goToState('question', 3)}
                    className={`rpg-btn px-2 py-1 font-pixel-hud text-xs sm:text-sm ${
                      cinematicState === 'question' && charFloor === 3 ? 'rpg-btn-cyan' : 'rpg-btn-slate'
                    }`}
                  >
                    P3 Preg
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerChoreographedAnswer(charFloor < 7 ? charFloor : 1, answerInput, true)}
                    className="rpg-btn rpg-btn-gold px-2.5 py-1 font-pixel-hud text-xs sm:text-sm"
                  >
                    ▲ Acierto→2-Arm Ascenso
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {scene === 'konoha' && (
                <>
                  <button
                    type="button"
                    onClick={() => setAvatarId('naruto_uzumaki')}
                    className={`rpg-btn px-2 py-1 font-pixel-hud text-xs sm:text-sm ${
                      avatarId === 'naruto_uzumaki' ? 'rpg-btn-gold' : 'rpg-btn-slate'
                    }`}
                  >
                    NARUTO
                  </button>
                  <button
                    type="button"
                    onClick={() => setAvatarId('goku_saiyan')}
                    className={`rpg-btn px-2 py-1 font-pixel-hud text-xs sm:text-sm ${
                      avatarId === 'goku_saiyan' ? 'rpg-btn-gold' : 'rpg-btn-slate'
                    }`}
                  >
                    GOKU
                  </button>
                </>
              )}
              <span className="hidden sm:inline font-pixel-hud text-xs text-[#AEBAD0]">
                {reducedMotion ? 'Movimiento reducido' : 'Movimiento normal'}
              </span>
              {isMobile && showQuestionComposite && (
                <button
                  type="button"
                  data-testid="t1-mobile-keyboard-toggle"
                  onClick={() => setSimulatedKeyboardPx((v) => (v > 0 ? 0 : 290))}
                  className={`rpg-btn px-2 py-1 font-pixel-hud text-xs ${
                    simulatedKeyboardPx > 0 ? 'rpg-btn-cyan' : 'rpg-btn-slate'
                  }`}
                >
                  {simulatedKeyboardPx > 0 ? '⌨ Ocultar teclado' : '⌨ Teclado móvil'}
                </button>
              )}
            </div>
          </div>
        </footer>
      )}
    </div>
  );
};
