export type AvatarAnimationName = 'idle' | 'climb' | 'land' | 'victory';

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
  | 'ki-dash'
  | 'chakra-step';

export type AvatarAscentVfxKind =
  | 'sparks'
  | 'rubber-snap'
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
  animations: Record<AvatarAnimationName, AvatarAnimationSpec>;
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
    plannedStageNote: 'Piloto activo en Fase 2.1',
  },
  {
    id: 'dragon-ball',
    label: 'Dragon Ball',
    accentHex: '#F97316',
    plannedStageNote: 'Colección prevista en Fase 4',
  },
  {
    id: 'naruto',
    label: 'Naruto',
    accentHex: '#FACC15',
    plannedStageNote: 'Colección prevista en Fase 4',
  },
];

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
      'Personaje piloto de la línea Chibi JRPG 16-bit. Ejecuta su ascenso elástico Gomu Gomu entre plataformas con ciclos de reposo, escalada, aterrizaje y victoria en 64×96.',
    associatedTopicId: 'one-piece',
    licenseStatus: 'internal_prototype_requires_license',
    licenseNotice:
      'Prototipo interno no comercial generado desde cero. Requiere licencia oficial de los titulares de derechos antes de cualquier distribución pública.',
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
    spritesheet: {
      spritesheetUrl: '/src/assets/avatars/luffy_strawhat/spritesheet.png',
      portraitUrl: '/src/assets/avatars/luffy_strawhat/portrait.png',
      metadataUrl: '/src/assets/avatars/luffy_strawhat/metadata.json',
      frameWidth: 64,
      frameHeight: 96,
      sheetWidth: 384,
      sheetHeight: 384,
      columns: 6,
      rows: 4,
      anchor: { x: 32, y: 91 },
      visualBodyHeight: 64,
      animations: {
        idle: {
          row: 0,
          startCol: 0,
          frameCount: 4,
          fps: 4,
          loop: true,
          durationMs: 1000,
        },
        climb: {
          row: 1,
          startCol: 0,
          frameCount: 6,
          fps: 10,
          loop: false,
          durationMs: 660,
        },
        land: {
          row: 2,
          startCol: 0,
          frameCount: 3,
          fps: 12,
          loop: false,
          durationMs: 220,
        },
        victory: {
          row: 3,
          startCol: 0,
          frameCount: 4,
          fps: 6,
          loop: true,
          durationMs: 667,
        },
      },
    },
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
