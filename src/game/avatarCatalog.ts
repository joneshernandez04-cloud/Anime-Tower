import luffyMetadata from '../assets/avatars/luffy_strawhat/metadata.json' with { type: 'json' };
import zoroMetadata from '../assets/avatars/zoro_santoryu/metadata.json' with { type: 'json' };
import narutoMetadata from '../assets/avatars/naruto_uzumaki/metadata.json' with { type: 'json' };
import sasukeMetadata from '../assets/avatars/sasuke_uchiha/metadata.json' with { type: 'json' };
import gokuMetadata from '../assets/avatars/goku_saiyan/metadata.json' with { type: 'json' };
import vegetaMetadata from '../assets/avatars/vegeta_prince/metadata.json' with { type: 'json' };

const luffyPortraitUrl = new URL('../assets/avatars/luffy_strawhat/portrait.png', import.meta.url).href;
const luffySpritesheetUrl = new URL('../assets/avatars/luffy_strawhat/spritesheet.png', import.meta.url).href;
const zoroPortraitUrl = new URL('../assets/avatars/zoro_santoryu/portrait.png', import.meta.url).href;
const zoroSpritesheetUrl = new URL('../assets/avatars/zoro_santoryu/spritesheet.png', import.meta.url).href;
const narutoPortraitUrl = new URL('../assets/avatars/naruto_uzumaki/portrait.png', import.meta.url).href;
const narutoSpritesheetUrl = new URL('../assets/avatars/naruto_uzumaki/spritesheet.png', import.meta.url).href;
const sasukePortraitUrl = new URL('../assets/avatars/sasuke_uchiha/portrait.png', import.meta.url).href;
const sasukeSpritesheetUrl = new URL('../assets/avatars/sasuke_uchiha/spritesheet.png', import.meta.url).href;
const gokuPortraitUrl = new URL('../assets/avatars/goku_saiyan/portrait.png', import.meta.url).href;
const gokuSpritesheetUrl = new URL('../assets/avatars/goku_saiyan/spritesheet.png', import.meta.url).href;
const vegetaPortraitUrl = new URL('../assets/avatars/vegeta_prince/portrait.png', import.meta.url).href;
const vegetaSpritesheetUrl = new URL('../assets/avatars/vegeta_prince/spritesheet.png', import.meta.url).href;

export type AvatarAnimationName = 'idle' | 'climb' | 'land' | 'victory' | 'defeat';

export type AvatarFranchiseId = 'original' | 'one-piece' | 'dragon-ball' | 'naruto';

export type AvatarFranchiseFilter = 'all' | AvatarFranchiseId;

export type AvatarRenderKind = 'classic_matrix' | 'spritesheet';

export type AvatarRarity = 'inicial' | 'comun' | 'raro' | 'epico' | 'legendario';

export type AvatarLicenseStatus =
  | 'original'
  | 'internal_prototype_requires_license'
  | 'licensed';

export type AvatarAscentStyle =
  | 'standard-leap'
  | 'elastic-grapple'
  | 'blade-dash'
  | 'ki-dash'
  | 'chakra-step';

export type AvatarAscentVfxKind =
  | 'sparks'
  | 'rubber-snap'
  | 'blade-slash'
  | 'dust-puff'
  | 'ki-aura'
  | 'chakra-smoke';

export interface AvatarPoint {
  x: number;
  y: number;
}

export interface AvatarAnimationSpec {
  row: number;
  startCol: number;
  frameCount: number;
  fps: number;
  loop: boolean;
  /** Optional total playback duration in ms (defaults to frameCount / fps * 1000) */
  durationMs?: number;
  /** Optional per-frame durations in ms for weighted timing & snappy blinks */
  frameDurationsMs?: readonly number[];
  /** Optional per-frame native-pixel upward foot lift during climb */
  footLiftNativePx?: readonly number[];
  /** Optional per-animation anchor override in native frame pixels */
  anchor?: AvatarPoint;
  /** Optional per-frame pixel offsets in native frame coordinates */
  frameOffsets?: readonly AvatarPoint[];
}

export interface AvatarAscentVfxSpec {
  kind: AvatarAscentVfxKind;
  primaryColor: string;
  secondaryColor: string;
  /** VFX always render behind the character so nothing overlaps the sprite face/torso */
  layer: 'behind';
  origin: 'feet' | 'body-back';
}

export interface AvatarAscentProfile {
  style: AvatarAscentStyle;
  label: string;
  /** Time spent on the origin platform executing anticipation/launch before vertical travel */
  anticipationMs: number;
  /** Duration of the smooth floor-to-floor movement */
  travelMs: number;
  /** Duration of the grounded landing recovery sequence on the destination platform */
  landingMs: number;
  /** CSS timing function for the travel glide */
  easing: string;
  /** Optional character-specific background VFX emitted during ascent */
  vfx?: AvatarAscentVfxSpec;
}

export interface AvatarSpritesheetSpec {
  spritesheetUrl: string;
  portraitUrl: string;
  metadataUrl: string;
  frameWidth: number;
  frameHeight: number;
  sheetWidth: number;
  sheetHeight: number;
  columns: number;
  rows: number;
  /** Bottom-center foot contact anchor in native frame pixels */
  anchor: AvatarPoint;
  /** Visual body height (px) excluding upper vertical action headroom (defaults to frameWidth) */
  visualBodyHeight?: number;
  animations: Record<'idle' | 'climb' | 'land' | 'victory', AvatarAnimationSpec> & {
    defeat?: AvatarAnimationSpec;
  };
}

export interface AvatarPreviewProfile {
  /** Initial grounded idle beat on the lower demo platform before anticipation (ms) */
  idleLeadMs: number;
  /** Duration of the victory celebration loop on the upper platform after landing (ms) */
  victoryDurationMs: number;
  /** Brief calm idle settle after victory before returning cleanly to start (ms) */
  returnSettleMs: number;
  /** Display width (px) for the character inside the two-platform store demo stage */
  stageSpriteWidthPx: number;
  /** Vertical climb gap (px) between the lower and upper demo platforms */
  climbDistancePx: number;
}

export interface AvatarDefinition {
  id: string;
  name: string;
  title: string;
  franchiseId: AvatarFranchiseId;
  franchiseLabel: string;
  rarity: AvatarRarity;
  /** Planned unlock price in Fragmentos de Torre (enforced in Fase 3 economy) */
  price: number;
  unlockedByDefault: boolean;
  /** True during pilot validation so players can preview & equip the pilot */
  pilotPreviewAvailable: boolean;
  renderKind: AvatarRenderKind;
  accentHex: string;
  badgeHex: string;
  description: string;
  associatedTopicId?: string;
  licenseStatus: AvatarLicenseStatus;
  licenseNotice?: string;
  ascentProfile: AvatarAscentProfile;
  previewProfile: AvatarPreviewProfile;
  spritesheet?: AvatarSpritesheetSpec;
}

export interface AvatarFranchiseMeta {
  id: AvatarFranchiseId;
  label: string;
  accentHex: string;
  plannedStageNote?: string;
}

export const DEFAULT_AVATAR_ID = 'classic_climber';
export const PILOT_AVATAR_ID = 'luffy_strawhat';
export const AVATAR_CURRENCY_NAME = 'Fragmentos de Torre';

export const AVATAR_FRANCHISES: readonly AvatarFranchiseMeta[] = [
  {
    id: 'original',
    label: 'Original',
    accentHex: '#25D9C4',
  },
  {
    id: 'one-piece',
    label: 'One Piece',
    accentHex: '#F2C44E',
  },
  {
    id: 'dragon-ball',
    label: 'Dragon Ball',
    accentHex: '#F97316',
  },
  {
    id: 'naruto',
    label: 'Naruto',
    accentHex: '#FACC15',
  },
];

const PROTOTYPE_LICENSE_NOTICE =
  'Prototipo interno no comercial generado desde cero. Requiere licencia oficial de los titulares de derechos antes de cualquier distribución pública.';

function buildSpritesheetSpec(
  id: string,
  spritesheetUrl: string,
  portraitUrl: string,
  meta: Omit<typeof luffyMetadata, 'editableSource'> & { editableSource?: string }
): AvatarSpritesheetSpec {
  return {
    spritesheetUrl,
    portraitUrl,
    metadataUrl: `/src/assets/avatars/${id}/metadata.json`,
    frameWidth: meta.frameWidth,
    frameHeight: meta.frameHeight,
    sheetWidth: meta.sheetWidth,
    sheetHeight: meta.sheetHeight,
    columns: meta.columns,
    rows: meta.rows,
    anchor: { x: meta.anchor.x, y: meta.anchor.y },
    visualBodyHeight: meta.visualBodyHeight,
    animations: {
      idle: { ...meta.animations.idle },
      climb: { ...meta.animations.climb },
      land: { ...meta.animations.land },
      victory: { ...meta.animations.victory },
    },
  };
}

export const AVATAR_CATALOG: readonly AvatarDefinition[] = [
  {
    id: DEFAULT_AVATAR_ID,
    name: 'Escalador Clásico',
    title: 'Aventurero de la Torre',
    franchiseId: 'original',
    franchiseLabel: 'Anime Tower Original',
    rarity: 'inicial',
    price: 0,
    unlockedByDefault: true,
    pilotPreviewAvailable: true,
    renderKind: 'classic_matrix',
    accentHex: '#25D9C4',
    badgeHex: '#0F766E',
    description:
      'El escalador pixel art retro original de 16 bits incluido desde el primer piso para todos los jugadores.',
    licenseStatus: 'original',
    ascentProfile: {
      style: 'standard-leap',
      label: 'Salto clásico de plataforma',
      anticipationMs: 140,
      travelMs: 480,
      landingMs: 200,
      easing: 'cubic-bezier(0.37, 0, 0.63, 1)',
      vfx: {
        kind: 'sparks',
        primaryColor: '#77D8D5',
        secondaryColor: '#FCE6A6',
        layer: 'behind',
        origin: 'feet',
      },
    },
    previewProfile: {
      idleLeadMs: 380,
      victoryDurationMs: 1200,
      returnSettleMs: 340,
      stageSpriteWidthPx: 48,
      climbDistancePx: 84,
    },
  },
  {
    id: PILOT_AVATAR_ID,
    name: 'Monkey D. Luffy',
    title: 'Capitán Sombrero de Paja',
    franchiseId: 'one-piece',
    franchiseLabel: 'One Piece',
    rarity: 'epico',
    price: 300,
    unlockedByDefault: false,
    pilotPreviewAvailable: true,
    renderKind: 'spritesheet',
    accentHex: '#F2C44E',
    badgeHex: '#D92E3A',
    description:
      'Estira sus brazos con el poder de la Gomu Gomu para impulsarse entre pisos y celebrar con su sombrero de paja.',
    associatedTopicId: 'one-piece',
    licenseStatus: 'internal_prototype_requires_license',
    licenseNotice: PROTOTYPE_LICENSE_NOTICE,
    ascentProfile: {
      style: 'elastic-grapple',
      label: 'Impulso elástico Gomu Gomu',
      anticipationMs: 260,
      travelMs: 620,
      landingMs: 260,
      easing: 'cubic-bezier(0.37, 0, 0.63, 1)',
      vfx: {
        kind: 'rubber-snap',
        primaryColor: '#FFE885',
        secondaryColor: '#F6C89E',
        layer: 'behind',
        origin: 'feet',
      },
    },
    previewProfile: {
      idleLeadMs: 420,
      victoryDurationMs: 1340,
      returnSettleMs: 360,
      stageSpriteWidthPx: 64,
      climbDistancePx: 84,
    },
    spritesheet: buildSpritesheetSpec(
      'luffy_strawhat',
      luffySpritesheetUrl,
      luffyPortraitUrl,
      luffyMetadata
    ),
  },
  {
    id: 'zoro_santoryu',
    name: 'Roronoa Zoro',
    title: 'Cazador de Piratas',
    franchiseId: 'one-piece',
    franchiseLabel: 'One Piece',
    rarity: 'epico',
    price: 300,
    unlockedByDefault: false,
    pilotPreviewAvailable: true,
    renderKind: 'spritesheet',
    accentHex: '#34D399',
    badgeHex: '#065F46',
    description:
      'Asciende con impulsos ágiles y firmes usando sus tres katanas como contrapeso en cada salto.',
    associatedTopicId: 'one-piece',
    licenseStatus: 'internal_prototype_requires_license',
    licenseNotice: PROTOTYPE_LICENSE_NOTICE,
    ascentProfile: {
      style: 'blade-dash',
      label: 'Corte ascendente Santoryu',
      anticipationMs: 180,
      travelMs: 520,
      landingMs: 240,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      vfx: {
        kind: 'blade-slash',
        primaryColor: '#6EE7B7',
        secondaryColor: '#ECFDF5',
        layer: 'behind',
        origin: 'body-back',
      },
    },
    previewProfile: {
      idleLeadMs: 400,
      victoryDurationMs: 1200,
      returnSettleMs: 340,
      stageSpriteWidthPx: 64,
      climbDistancePx: 84,
    },
    spritesheet: buildSpritesheetSpec(
      'zoro_santoryu',
      zoroSpritesheetUrl,
      zoroPortraitUrl,
      zoroMetadata
    ),
  },
  {
    id: 'naruto_uzumaki',
    name: 'Naruto Uzumaki',
    title: 'Ninja de Konoha',
    franchiseId: 'naruto',
    franchiseLabel: 'Naruto',
    rarity: 'epico',
    price: 300,
    unlockedByDefault: false,
    pilotPreviewAvailable: true,
    renderKind: 'spritesheet',
    accentHex: '#FB923C',
    badgeHex: '#C2410C',
    description:
      'Sube la torre con saltos ninja cargados de chakra, estela veloz y una celebración llena de energía.',
    associatedTopicId: 'naruto',
    licenseStatus: 'internal_prototype_requires_license',
    licenseNotice: PROTOTYPE_LICENSE_NOTICE,
    ascentProfile: {
      style: 'chakra-step',
      label: 'Salto ninja de Chakra',
      anticipationMs: 190,
      travelMs: 540,
      landingMs: 250,
      easing: 'cubic-bezier(0.34, 1.2, 0.64, 1)',
      vfx: {
        kind: 'chakra-smoke',
        primaryColor: '#FDBA74',
        secondaryColor: '#38BDF8',
        layer: 'behind',
        origin: 'feet',
      },
    },
    previewProfile: {
      idleLeadMs: 400,
      victoryDurationMs: 1200,
      returnSettleMs: 340,
      stageSpriteWidthPx: 64,
      climbDistancePx: 84,
    },
    spritesheet: buildSpritesheetSpec(
      'naruto_uzumaki',
      narutoSpritesheetUrl,
      narutoPortraitUrl,
      narutoMetadata
    ),
  },
  {
    id: 'sasuke_uchiha',
    name: 'Sasuke Uchiha',
    title: 'Vengador Uchiha',
    franchiseId: 'naruto',
    franchiseLabel: 'Naruto',
    rarity: 'epico',
    price: 300,
    unlockedByDefault: false,
    pilotPreviewAvailable: true,
    renderKind: 'spritesheet',
    accentHex: '#60A5FA',
    badgeHex: '#312E81',
    description:
      'Escala con desplazamientos precisos envueltos en destellos de Chidori y aterrizaje silencioso.',
    associatedTopicId: 'naruto',
    licenseStatus: 'internal_prototype_requires_license',
    licenseNotice: PROTOTYPE_LICENSE_NOTICE,
    ascentProfile: {
      style: 'chakra-step',
      label: 'Impulso relámpago Chidori',
      anticipationMs: 160,
      travelMs: 480,
      landingMs: 220,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      vfx: {
        kind: 'sparks',
        primaryColor: '#38BDF8',
        secondaryColor: '#E0F2FE',
        layer: 'behind',
        origin: 'body-back',
      },
    },
    previewProfile: {
      idleLeadMs: 400,
      victoryDurationMs: 1200,
      returnSettleMs: 340,
      stageSpriteWidthPx: 64,
      climbDistancePx: 84,
    },
    spritesheet: buildSpritesheetSpec(
      'sasuke_uchiha',
      sasukeSpritesheetUrl,
      sasukePortraitUrl,
      sasukeMetadata
    ),
  },
  {
    id: 'goku_saiyan',
    name: 'Son Goku',
    title: 'Guerrero Saiyajin',
    franchiseId: 'dragon-ball',
    franchiseLabel: 'Dragon Ball',
    rarity: 'epico',
    price: 300,
    unlockedByDefault: false,
    pilotPreviewAvailable: true,
    renderKind: 'spritesheet',
    accentHex: '#F97316',
    badgeHex: '#1D4ED8',
    description:
      'Asciende volando mediante impulsos de ki (Bukujutsu) y celebra con energía.',
    associatedTopicId: 'dragon-ball',
    licenseStatus: 'internal_prototype_requires_license',
    licenseNotice: PROTOTYPE_LICENSE_NOTICE,
    ascentProfile: {
      style: 'ki-dash',
      label: 'Vuelo Bukujutsu',
      anticipationMs: 200,
      travelMs: 540,
      landingMs: 250,
      easing: 'cubic-bezier(0.37, 0, 0.63, 1)',
      vfx: {
        kind: 'ki-aura',
        primaryColor: '#FACC15',
        secondaryColor: '#7DD3FC',
        layer: 'behind',
        origin: 'body-back',
      },
    },
    previewProfile: {
      idleLeadMs: 400,
      victoryDurationMs: 1200,
      returnSettleMs: 340,
      stageSpriteWidthPx: 64,
      climbDistancePx: 84,
    },
    spritesheet: buildSpritesheetSpec(
      'goku_saiyan',
      gokuSpritesheetUrl,
      gokuPortraitUrl,
      gokuMetadata
    ),
  },
  {
    id: 'vegeta_prince',
    name: 'Vegeta',
    title: 'Príncipe de los Saiyajin',
    franchiseId: 'dragon-ball',
    franchiseLabel: 'Dragon Ball',
    rarity: 'epico',
    price: 300,
    unlockedByDefault: false,
    pilotPreviewAvailable: true,
    renderKind: 'spritesheet',
    accentHex: '#38BDF8',
    badgeHex: '#1E3A8A',
    description:
      'Se eleva con propulsión compacta de ki, aterrizaje contundente y la postura orgullosa del príncipe Saiyajin.',
    associatedTopicId: 'dragon-ball',
    licenseStatus: 'internal_prototype_requires_license',
    licenseNotice: PROTOTYPE_LICENSE_NOTICE,
    ascentProfile: {
      style: 'ki-dash',
      label: 'Propulsión Saiyajin',
      anticipationMs: 190,
      travelMs: 510,
      landingMs: 240,
      easing: 'cubic-bezier(0.25, 1, 0.5, 1)',
      vfx: {
        kind: 'ki-aura',
        primaryColor: '#38BDF8',
        secondaryColor: '#FDE047',
        layer: 'behind',
        origin: 'body-back',
      },
    },
    previewProfile: {
      idleLeadMs: 400,
      victoryDurationMs: 1200,
      returnSettleMs: 340,
      stageSpriteWidthPx: 64,
      climbDistancePx: 84,
    },
    spritesheet: buildSpritesheetSpec(
      'vegeta_prince',
      vegetaSpritesheetUrl,
      vegetaPortraitUrl,
      vegetaMetadata
    ),
  },
];

const AVATAR_BY_ID = new Map<string, AvatarDefinition>(
  AVATAR_CATALOG.map((avatar) => [avatar.id, avatar])
);

export function isValidAvatarId(avatarId: unknown): avatarId is string {
  return typeof avatarId === 'string' && AVATAR_BY_ID.has(avatarId);
}

export function getAvatarById(avatarId?: string | null): AvatarDefinition {
  if (avatarId && AVATAR_BY_ID.has(avatarId)) {
    return AVATAR_BY_ID.get(avatarId)!;
  }
  return AVATAR_BY_ID.get(DEFAULT_AVATAR_ID)!;
}

export function isChibiSpritesheetAvatar(avatarId?: string | null): boolean {
  const avatar = getAvatarById(avatarId);
  return avatar.renderKind === 'spritesheet' && Boolean(avatar.spritesheet);
}

export function getAvatarsByFranchise(
  franchise: AvatarFranchiseFilter
): readonly AvatarDefinition[] {
  if (franchise === 'all') return AVATAR_CATALOG;
  return AVATAR_CATALOG.filter((avatar) => avatar.franchiseId === franchise);
}

export function getAvatarAnimationSpec(
  avatar: AvatarDefinition,
  animation: AvatarAnimationName
): AvatarAnimationSpec | undefined {
  if (!avatar.spritesheet) return undefined;
  return avatar.spritesheet.animations[animation] ?? avatar.spritesheet.animations.idle;
}

export function getAvatarAnchor(
  avatar: AvatarDefinition,
  animation: AvatarAnimationName = 'idle'
): AvatarPoint {
  const sheet = avatar.spritesheet;
  if (!sheet) {
    return { x: 6, y: 12 };
  }
  const animSpec = getAvatarAnimationSpec(avatar, animation);
  return animSpec?.anchor ?? sheet.anchor;
}

export interface AvatarDisplayMetrics {
  width: number;
  height: number;
  scale: number;
  anchorX: number;
  anchorY: number;
}

/**
 * Computes exact CSS display dimensions and scaled foot-anchor coordinates
 * for a given base display width (matching frameWidth proportions).
 */
export function getAvatarDisplayMetrics(
  avatar: AvatarDefinition,
  displayWidth: number,
  animation: AvatarAnimationName = 'idle'
): AvatarDisplayMetrics {
  const sheet = avatar.spritesheet;
  if (!sheet) {
    const height = Math.round(displayWidth * (14 / 12));
    return {
      width: displayWidth,
      height,
      scale: displayWidth / 12,
      anchorX: displayWidth / 2,
      anchorY: Math.round(height * (12 / 14)),
    };
  }
  const scale = displayWidth / sheet.frameWidth;
  const height = Math.round(sheet.frameHeight * scale);
  const anchor = getAvatarAnchor(avatar, animation);
  return {
    width: displayWidth,
    height,
    scale,
    anchorX: Math.round(anchor.x * scale),
    anchorY: Math.round(anchor.y * scale),
  };
}

/**
 * Computes total duration (ms) for an avatar's complete store demonstration:
 * idle lead -> real ascent (anticipation + travel + landing) -> victory -> idle settle.
 */
export function getAvatarPreviewDurationMs(avatar: AvatarDefinition): number {
  const { idleLeadMs, victoryDurationMs, returnSettleMs } = avatar.previewProfile;
  const { anticipationMs, travelMs, landingMs } = avatar.ascentProfile;
  return (
    Math.max(0, idleLeadMs) +
    Math.max(80, anticipationMs) +
    Math.max(200, travelMs) +
    Math.max(120, landingMs) +
    Math.max(400, victoryDurationMs) +
    Math.max(0, returnSettleMs)
  );
}
