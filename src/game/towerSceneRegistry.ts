import { ALL_TOPICS } from './catalog';
import { getTowerTheme, type TowerThemeConfig } from '../pixel/towerThemes';
import {
  AVAILABLE_TOWER_IDS,
  DEFAULT_GENERAL_TOWER_ID,
  getDefaultTowerIdForTopic,
  isValidTowerId,
  TOPIC_COMPLETE_TOWER_MAP,
  type TowerId,
} from './towerIds';

export {
  AVAILABLE_TOWER_IDS,
  DEFAULT_GENERAL_TOWER_ID,
  getDefaultTowerIdForTopic,
  isValidTowerId,
  TOPIC_COMPLETE_TOWER_MAP,
  type TowerId,
};

/**
 * Single global vertical distance (in native stage pixels) between two consecutive
 * landing surfaces across ALL towers, themes, and game modes (Classic, Infinite,
 * Survival, Versus Local, Versus Online).
 * Approved in T1.2 / T1.3 — NEVER alter to compensate animation offsets.
 */
export const FLOOR_STEP = 76;

export const CLASSIC_TOWER_FLOOR_COUNT = 7;
export const TOWER_STAGE_WIDTH = 264;
export const TOWER_STAGE_AXIS_X = 132;
export const CLASSIC_TOWER_HEIGHT = 668;
export const INFINITE_BASE_HEIGHT = 100;
export const INFINITE_MODULE_HEIGHT = 88;

/** Exact 7 Classic landing deck Y coordinates (P1=576 down to P7=120 in steps of FLOOR_STEP=76) */
export const CLASSIC_FLOOR_FEET_Y = [576, 500, 424, 348, 272, 196, 120] as const;

/** Approved Lote T1.3 / T2 / T2.4 cinematic intro timings */
export const CINEMATIC_INTRO_TIMINGS = {
  /** Portada temática inicial de 3.0s (0.5s lead + 1.0s fade-in + 1.5s hold) */
  coverMs: 3000,
  /** Retardo antes de comenzar el difuminado del título en la portada (0.5s) */
  coverTitleDelayMs: 500,
  /** Apertura cinematográfica de dos paneles desde el centro (3.0s -> 3.75s) */
  coverSplitOpenMs: 750,
  /** Estado 1 (Torre): Torre completa despejada tras abrir puertas (+1s extra para apreciar el título) */
  fullTowerMs: 1500,
  /** Difuminado de entrada completo y perceptible (1.0s exacto) */
  titleFadeInMs: 1000,
  /** Permanencia visible histórica de referencia */
  titleHoldMs: 2000,
  /** Duración total de portada temática (3.0s) */
  titleStageMs: 3000,
  /** Acercamiento nítido hacia el punto de partida */
  zoomMs: 920,
  /** Mensaje «¡COMIENCEN!» antes de la primera pregunta */
  startBannerMs: 1050,
  /** Curva equilibrada aprobada en T1.3 (progresión perceptible durante 1.0s completo) */
  titleFadeEasing: [0.37, 0, 0.63, 1] as const,
} as const;

export const CINEMATIC_INTRO_TOTAL_MS =
  CINEMATIC_INTRO_TIMINGS.coverMs +
  CINEMATIC_INTRO_TIMINGS.coverSplitOpenMs +
  CINEMATIC_INTRO_TIMINGS.fullTowerMs +
  CINEMATIC_INTRO_TIMINGS.zoomMs +
  CINEMATIC_INTRO_TIMINGS.startBannerMs;

/** Approved 8 master architectural archetypes defined in T0 */
export type TowerMasterArchetype =
  | 'pagoda-shinobi'
  | 'naval-mast'
  | 'bastion-fortress'
  | 'arcane-citadel'
  | 'cursed-shrine'
  | 'urban-arena'
  | 'cyber-monolith'
  | 'industrial-archive';

export type TowerAssetTier = 'diorama-v2' | 'compat-adapter';

export interface TowerAmbientIntegration {
  /** Stepped pixel-art contact shadow behind the tower base */
  contactShadow?: boolean;
  /** Base ambient occlusion & ground transition blending stone base into cobblestone */
  baseTransition?: boolean;
  /** Subtle nocturnal tone harmonization without dimming warm windows */
  nightTone?: boolean;
  /** Subtle bottom twilight mist */
  bottomMist?: boolean;
  /** Optional foreground ambient particles */
  ambientParticles?: boolean;
  /** Opacity tuning (0..1) */
  contactShadowOpacity?: number;
  baseOcclusionOpacity?: number;
  nightTintOpacity?: number;
  bottomMistOpacity?: number;
}

export interface TowerDioramaAssetSet {
  classicTowerUrl: string;
  /** Static pixel-art backdrop URL (Konoha/Sunny) or null when reusing a shared PixelSceneBackdrop variant */
  backdropUrl: string | null;
  /** Shared PixelSceneBackdrop variant reused without duplicating assets (e.g. 'title' for Anime Tower) */
  backdropComponentVariant?: 'title' | 'select' | 'arena';
  infiniteBaseUrl: string;
  infiniteModuleUrls: readonly [string, string, string, string];
  /** Optional grounded stone/plaza apron below foundation (e.g. Anime Tower) */
  groundApron?: {
    backgroundColor: string;
    borderTopColor: string;
    highlightColor: string;
    stripeColor: string;
  };
  /** Optional non-destructive nocturnal/grounding integration parameters */
  ambientIntegration?: TowerAmbientIntegration;
}

export interface TowerPresentationConfig {
  /** Place/tower title displayed directly over the scene during Estado 2 (no box/card) */
  locationTitle: string;
  ornamentAccentHex: string;
  exitVariant: 'wind-mist' | 'sea-breeze';
  /** Reserved for future environmental location lots (not invented in T2) */
  futureLocationKey: string | null;
}

export interface TowerCatalogEntry {
  id: TowerId;
  name: string;
  subtitle: string;
  originLabel: string;
  thumbnailUrl: string;
  assets: TowerDioramaAssetSet;
  presentation: TowerPresentationConfig;
  usableLaneWidth: number;
}

export interface TowerSceneConfig {
  topicId: string;
  /** Independent resolved tower ID (distinct from topicId and architectural archetype) */
  towerId: TowerId;
  /** True when the topic has no dedicated complete tower yet and automatically uses Anime Tower */
  isFallbackTower: boolean;
  archetype: TowerMasterArchetype;
  assetTier: TowerAssetTier;
  legacyTheme: TowerThemeConfig;
  assets: TowerDioramaAssetSet | null;
  presentation: TowerPresentationConfig;
  /** Shared geometric contract (FLOOR_STEP = 76 for all towers) */
  metrics: {
    width: number;
    classicHeight: number;
    axisX: number;
    floorStep: number;
    baseHeight: number;
    moduleHeight: number;
    classicFloorsY: readonly number[];
    usableLaneWidth: number;
  };
}

// T3.1 Official General Tower: Anime Tower (reuses existing main menu backdrop variant="title")
const ANIME_TOWER_ASSETS: TowerDioramaAssetSet = {
  classicTowerUrl: new URL('../assets/towers/anime_tower.png', import.meta.url).href,
  backdropUrl: null,
  backdropComponentVariant: 'title',
  infiniteBaseUrl: new URL('../assets/towers/anime_inf_base.png', import.meta.url).href,
  infiniteModuleUrls: [
    new URL('../assets/towers/anime_inf_mod_0.png', import.meta.url).href,
    new URL('../assets/towers/anime_inf_mod_1.png', import.meta.url).href,
    new URL('../assets/towers/anime_inf_mod_2.png', import.meta.url).href,
    new URL('../assets/towers/anime_inf_mod_3.png', import.meta.url).href,
  ],
  groundApron: {
    backgroundColor: '#111728',
    borderTopColor: '#080B16',
    highlightColor: '#3B4B6B',
    stripeColor: '#0B0F1D',
  },
};

// Approved T1.3 / V6 migrated assets (Atalaya Konoha V6 & Mástil Sunny)
const KONOHA_ASSETS: TowerDioramaAssetSet = {
  classicTowerUrl: new URL('../assets/towers/konoha_tower_v6.png', import.meta.url).href,
  backdropUrl: new URL('../assets/towers/konoha_backdrop.png', import.meta.url).href,
  infiniteBaseUrl: new URL('../assets/towers/konoha_inf_base.png', import.meta.url).href,
  infiniteModuleUrls: [
    new URL('../assets/towers/konoha_inf_mod_0.png', import.meta.url).href,
    new URL('../assets/towers/konoha_inf_mod_1.png', import.meta.url).href,
    new URL('../assets/towers/konoha_inf_mod_2.png', import.meta.url).href,
    new URL('../assets/towers/konoha_inf_mod_3.png', import.meta.url).href,
  ],
  groundApron: {
    backgroundColor: '#2A3147',
    borderTopColor: '#080B16',
    highlightColor: '#5D6782',
    stripeColor: '#1D2236',
  },
};

const SUNNY_ASSETS: TowerDioramaAssetSet = {
  classicTowerUrl: new URL('../assets/towers/sunny_tower.png', import.meta.url).href,
  backdropUrl: new URL('../assets/towers/sunny_backdrop.png', import.meta.url).href,
  infiniteBaseUrl: new URL('../assets/towers/sunny_inf_base.png', import.meta.url).href,
  infiniteModuleUrls: [
    new URL('../assets/towers/sunny_inf_mod_0.png', import.meta.url).href,
    new URL('../assets/towers/sunny_inf_mod_1.png', import.meta.url).href,
    new URL('../assets/towers/sunny_inf_mod_2.png', import.meta.url).href,
    new URL('../assets/towers/sunny_inf_mod_3.png', import.meta.url).href,
  ],
};

/** Catalog of the 3 complete, selectable Diorama V2 towers */
export const TOWER_CATALOG: Readonly<Record<TowerId, TowerCatalogEntry>> = {
  'anime-tower': {
    id: 'anime-tower',
    name: 'Anime Tower',
    subtitle: 'Ciudadela Celestial',
    originLabel: 'General',
    thumbnailUrl: ANIME_TOWER_ASSETS.classicTowerUrl,
    assets: ANIME_TOWER_ASSETS,
    presentation: {
      locationTitle: 'Anime Tower',
      ornamentAccentHex: '#F0C66A',
      exitVariant: 'wind-mist',
      futureLocationKey: 'anime_tower_citadel',
    },
    usableLaneWidth: 124,
  },
  konoha: {
    id: 'konoha',
    name: 'Atalaya Konoha',
    subtitle: 'Aldea de la Hoja',
    originLabel: 'Naruto',
    thumbnailUrl: KONOHA_ASSETS.classicTowerUrl,
    assets: KONOHA_ASSETS,
    presentation: {
      locationTitle: 'Konoha',
      ornamentAccentHex: '#F0C66A',
      exitVariant: 'wind-mist',
      futureLocationKey: 'konoha_village',
    },
    usableLaneWidth: 124,
  },
  sunny: {
    id: 'sunny',
    name: 'Mástil Sunny',
    subtitle: 'Grand Line',
    originLabel: 'One Piece',
    thumbnailUrl: SUNNY_ASSETS.classicTowerUrl,
    assets: SUNNY_ASSETS,
    presentation: {
      locationTitle: 'Mástil Sunny',
      ornamentAccentHex: '#77D8D5',
      exitVariant: 'sea-breeze',
      futureLocationKey: 'grand_line_sea',
    },
    usableLaneWidth: 112,
  },
};

export const AVAILABLE_TOWERS: readonly TowerCatalogEntry[] = AVAILABLE_TOWER_IDS.map(
  (id) => TOWER_CATALOG[id]
);

export function getTowerCatalogEntry(towerId: TowerId): TowerCatalogEntry {
  return TOWER_CATALOG[towerId] ?? TOWER_CATALOG[DEFAULT_GENERAL_TOWER_ID];
}

/** Approved 40-frame unclipped-hat continuous-grip Luffy climb sheet (migrated from T1.3) */
export const LUFFY_CLIMB_40F_URL = new URL(
  '../assets/towers/luffy_climb_40f.png',
  import.meta.url
).href;

export const LUFFY_CLIMB_40F_META = {
  frameCount: 40,
  frameWidth: 64,
  frameHeight: 192,
  anchorX: 32,
  anchorY: 187,
  minGripNativeY: 76,
  maxGripNativeY: 175,
  gripStepNativeY: 3,
} as const;

/** Exact assignment of all 36 topics to the 8 T0 master architectural archetypes */
export const TOPIC_ARCHETYPE_MAP: Readonly<Record<string, TowerMasterArchetype>> = {
  // 1. pagoda-shinobi (6)
  naruto: 'pagoda-shinobi',
  'dragon-ball': 'pagoda-shinobi',
  bleach: 'pagoda-shinobi',
  'demon-slayer': 'pagoda-shinobi',
  romance: 'pagoda-shinobi',
  'cultura-general': 'pagoda-shinobi',
  // 2. naval-mast (2)
  'one-piece': 'naval-mast',
  'accion-aventura': 'naval-mast',
  // 3. bastion-fortress (4)
  'attack-on-titan': 'bastion-fortress',
  seinen: 'bastion-fortress',
  protagonistas: 'bastion-fortress',
  'organizaciones-grupos': 'bastion-fortress',
  // 4. arcane-citadel (4)
  frieren: 'arcane-citadel',
  'black-clover': 'arcane-citadel',
  isekai: 'arcane-citadel',
  fantasia: 'arcane-citadel',
  // 5. cursed-shrine (3)
  'jujutsu-kaisen': 'cursed-shrine',
  'terror-sobrenatural': 'cursed-shrine',
  antagonistas: 'cursed-shrine',
  // 6. urban-arena (6)
  'my-hero-academia': 'urban-arena',
  'hunter-x-hunter': 'urban-arena',
  haikyuu: 'urban-arena',
  deportes: 'urban-arena',
  shonen: 'urban-arena',
  'slice-of-life': 'urban-arena',
  // 7. cyber-monolith (4)
  'blue-lock': 'cyber-monolith',
  'one-punch-man': 'cyber-monolith',
  'ciencia-ficcion': 'cyber-monolith',
  'poderes-habilidades': 'cyber-monolith',
  // 8. industrial-archive (7)
  'fullmetal-alchemist': 'industrial-archive',
  'chainsaw-man': 'industrial-archive',
  'misterio-psicologico': 'industrial-archive',
  'manga-adaptaciones': 'industrial-archive',
  'jojos-bizarre-adventure': 'industrial-archive',
  personajes: 'industrial-archive',
  comedia: 'industrial-archive',
};

function buildConfigForTopic(
  topicId: string,
  overrideTowerId?: TowerId | null
): TowerSceneConfig {
  const legacyTheme = getTowerTheme(topicId);
  const archetype: TowerMasterArchetype =
    TOPIC_ARCHETYPE_MAP[topicId] ?? 'arcane-citadel';

  const dedicatedTowerId = TOPIC_COMPLETE_TOWER_MAP[topicId] ?? null;
  const resolvedOverride =
    overrideTowerId && isValidTowerId(overrideTowerId) ? overrideTowerId : null;
  const towerId: TowerId =
    resolvedOverride ?? dedicatedTowerId ?? DEFAULT_GENERAL_TOWER_ID;
  const isFallbackTower = !resolvedOverride && dedicatedTowerId === null;
  const catalogEntry = TOWER_CATALOG[towerId];

  const presentation: TowerPresentationConfig = resolvedOverride
    ? catalogEntry.presentation
    : dedicatedTowerId
      ? catalogEntry.presentation
      : {
          locationTitle: catalogEntry.presentation.locationTitle,
          ornamentAccentHex: catalogEntry.presentation.ornamentAccentHex,
          exitVariant: archetype === 'naval-mast' ? 'sea-breeze' : 'wind-mist',
          futureLocationKey: catalogEntry.presentation.futureLocationKey,
        };

  return {
    topicId,
    towerId,
    isFallbackTower,
    archetype,
    assetTier: 'diorama-v2',
    legacyTheme,
    assets: catalogEntry.assets,
    presentation,
    metrics: {
      width: TOWER_STAGE_WIDTH,
      classicHeight: CLASSIC_TOWER_HEIGHT,
      axisX: TOWER_STAGE_AXIS_X,
      floorStep: FLOOR_STEP,
      baseHeight: INFINITE_BASE_HEIGHT,
      moduleHeight: INFINITE_MODULE_HEIGHT,
      classicFloorsY: CLASSIC_FLOOR_FEET_Y,
      usableLaneWidth: catalogEntry.usableLaneWidth,
    },
  };
}

/** Complete registry of all 36 topics indexed by real topicId from catalog.ts */
export const TOWER_SCENE_REGISTRY: Readonly<Record<string, TowerSceneConfig>> =
  Object.fromEntries(ALL_TOPICS.map((t) => [t.id, buildConfigForTopic(t.id)]));

export function getTowerSceneConfig(
  topicId: string,
  overrideTowerId?: TowerId | null
): TowerSceneConfig {
  if (overrideTowerId && isValidTowerId(overrideTowerId)) {
    return buildConfigForTopic(topicId, overrideTowerId);
  }
  return TOWER_SCENE_REGISTRY[topicId] ?? buildConfigForTopic(topicId);
}

/** Exact Y landing coordinate for Classic Mode (1..7) */
export function getClassicFloorFeetY(floor: number): number {
  const idx = Math.max(0, Math.min(CLASSIC_TOWER_FLOOR_COUNT - 1, Math.floor(floor) - 1));
  return CLASSIC_FLOOR_FEET_Y[idx];
}

/**
 * Exact Y landing coordinate for Infinite/Survival/Versus modes (1..N without upper limit).
 * Maintains exact `FLOOR_STEP = 76` separation between consecutive floors.
 */
export function getInfiniteFloorFeetY(
  floor: number,
  stageTotalHeight: number,
  baseHeight: number = INFINITE_BASE_HEIGHT
): number {
  const safeFloor = Math.max(1, Math.floor(floor));
  const baseTopY = stageTotalHeight - baseHeight;
  return baseTopY + 8 - (safeFloor - 1) * FLOOR_STEP;
}

/**
 * Deterministic non-repeating modular pattern for infinite tower floors (30+ floors seamless).
 */
const INFINITE_MOD_SEQUENCE = [0, 1, 2, 3, 1, 3, 0, 2, 3, 1, 2, 0, 3, 2, 1, 0, 2, 1, 3, 0, 1, 2] as const;

export function getInfiniteModuleIndexForFloor(floor: number): 0 | 1 | 2 | 3 {
  const safeIdx = Math.max(0, Math.floor(floor) - 1);
  return INFINITE_MOD_SEQUENCE[safeIdx % INFINITE_MOD_SEQUENCE.length];
}

/**
 * Computes non-overlapping horizontal X offsets (in native tower stage px) relative to `axisX`
 * for 1, 2, 3, or 4 concurrent characters sharing a floor platform.
 */
export function getMultiLaneOffsetsPx(
  totalPlayers: number,
  usableLaneWidth: number = 120
): readonly number[] {
  const count = Math.max(1, Math.min(4, Math.floor(totalPlayers)));
  if (count === 1) return [0];
  if (count === 2) {
    const spread = Math.round(usableLaneWidth * 0.24);
    return [-spread, spread];
  }
  if (count === 3) {
    const spread = Math.round(usableLaneWidth * 0.34);
    return [-spread, 0, spread];
  }
  const outer = Math.round(usableLaneWidth * 0.42);
  const inner = Math.round(usableLaneWidth * 0.14);
  return [-outer, -inner, inner, outer];
}
