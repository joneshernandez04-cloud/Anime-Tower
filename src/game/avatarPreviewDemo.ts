import {
  advanceAscentElapsedMs,
  sampleAscentFrame,
  type AscentTetherSample,
} from '../components/TowerVisual';
import {
  getAvatarAnimationSpec,
  getAvatarDisplayMetrics,
  getAvatarPreviewDurationMs,
  type AvatarAnimationName,
  type AvatarDefinition,
} from './avatarCatalog';

export type AvatarPreviewDemoPhase =
  | 'idle_start'
  | 'anticipation'
  | 'travel'
  | 'land'
  | 'victory'
  | 'idle_end';

export interface AvatarPreviewDemoInput {
  avatar: AvatarDefinition;
  elapsedMs: number;
  originX: number;
  originY: number;
  destX: number;
  destY: number;
  reducedMotion?: boolean;
}

export interface AvatarPreviewDemoSample {
  x: number;
  y: number;
  spriteOffsetY: number;
  phase: AvatarPreviewDemoPhase;
  animation: AvatarAnimationName;
  frameIndex: number | undefined;
  airborneFactor: number;
  tether: AscentTetherSample;
  /** 0..1 overall progress across the full demonstration sequence */
  progress: number;
  /** Which demo platform currently holds the character's grounded stance */
  activePlatform: 'lower' | 'upper';
  completed: boolean;
}

export const PREVIEW_HIDDEN_TETHER: AscentTetherSample = {
  visible: false,
  extension: 0,
  fromX: 0,
  fromY: 0,
  toX: 0,
  toY: 0,
  anchored: false,
  opacity: 0,
};

const CLASSIC_ANIMATION_META: Record<
  AvatarAnimationName,
  { frameCount: number; fps: number }
> = {
  idle: { frameCount: 2, fps: 3 },
  climb: { frameCount: 2, fps: 7 },
  land: { frameCount: 2, fps: 8 },
  victory: { frameCount: 2, fps: 5 },
  defeat: { frameCount: 2, fps: 4 },
};

function getLoopFrameIndex(
  avatar: AvatarDefinition,
  animation: AvatarAnimationName,
  localElapsedMs: number
): number {
  const spec = getAvatarAnimationSpec(avatar, animation);
  const frameCount = Math.max(
    1,
    spec?.frameCount ?? CLASSIC_ANIMATION_META[animation].frameCount
  );
  if (spec?.frameDurationsMs && spec.frameDurationsMs.length >= frameCount) {
    let total = 0;
    for (let i = 0; i < frameCount; i += 1) {
      total += spec.frameDurationsMs[i];
    }
    if (total > 0) {
      const t = ((localElapsedMs % total) + total) % total;
      let acc = 0;
      for (let i = 0; i < frameCount; i += 1) {
        acc += spec.frameDurationsMs[i];
        if (t < acc) return i;
      }
      return frameCount - 1;
    }
  }
  const fps = Math.max(1, spec?.fps ?? CLASSIC_ANIMATION_META[animation].fps);
  const frameDurationMs = 1000 / fps;
  return Math.floor(Math.max(0, localElapsedMs) / frameDurationMs) % frameCount;
}

export function getDemoPhaseLabel(phase: AvatarPreviewDemoPhase): string {
  switch (phase) {
    case 'idle_start':
      return 'REPOSO INICIAL';
    case 'anticipation':
      return 'ANTICIPACIÓN';
    case 'travel':
      return 'ESCALADA ESPECIAL';
    case 'land':
      return 'ATERRIZAJE';
    case 'victory':
      return '¡VICTORIA!';
    case 'idle_end':
      return 'REPOSO FINAL';
  }
}

/**
 * Computes exact foot anchor coordinates inside the store stage wrapper for both
 * spritesheet avatars (64×96, etc.) and classic_matrix avatars rendered by AvatarSprite.
 */
export function getPreviewStageAnchor(avatar: AvatarDefinition): {
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  scale: number;
} {
  const displayWidth = avatar.previewProfile.stageSpriteWidthPx;
  if (avatar.renderKind === 'spritesheet' && avatar.spritesheet) {
    const m = getAvatarDisplayMetrics(avatar, displayWidth, 'idle');
    return {
      width: m.width,
      height: m.height,
      anchorX: m.anchorX,
      anchorY: m.anchorY,
      scale: m.scale,
    };
  }
  // Classic matrix AvatarSprite renders a square `size x size` bottom-aligned box
  return {
    width: displayWidth,
    height: displayWidth,
    anchorX: Math.round(displayWidth / 2),
    anchorY: Math.max(1, displayWidth - 2),
    scale: displayWidth / 12,
  };
}

/**
 * Pure, generic, data-driven demonstration sampler for AvatarStoreScreen.
 * Directly delegates anticipation, physical travel, elastic tether, sprite foot-lift
 * compensation, and landing to TowerVisual's real `sampleAscentFrame()`.
 *
 * Sequence:
 * 1. idle_start  -> lower platform in `idle`
 * 2. anticipation -> origin posture + special reach (e.g. Gomu Gomu elastic stretch)
 * 3. travel      -> continuous physical movement up to the upper platform
 * 4. land        -> grounded touchdown on the upper platform
 * 5. victory     -> complete celebration loop on the upper platform
 * 6. idle_end    -> brief calm recovery before resetting cleanly to initial lower-platform idle
 */
export function sampleAvatarPreviewDemoFrame(
  input: AvatarPreviewDemoInput
): AvatarPreviewDemoSample {
  const { avatar, originX, originY, destX, destY } = input;
  const elapsed = Math.max(0, input.elapsedMs);
  const reducedMotion = Boolean(input.reducedMotion);

  const idleLeadMs = Math.max(0, avatar.previewProfile.idleLeadMs);
  const anticipationMs = Math.max(80, avatar.ascentProfile.anticipationMs);
  const travelMs = Math.max(200, avatar.ascentProfile.travelMs);
  const landingMs = Math.max(120, avatar.ascentProfile.landingMs);
  const ascentTotalMs = anticipationMs + travelMs + landingMs;
  const victoryDurationMs = Math.max(400, avatar.previewProfile.victoryDurationMs);
  const returnSettleMs = Math.max(0, avatar.previewProfile.returnSettleMs);

  const totalMs = Math.max(1, getAvatarPreviewDurationMs(avatar));
  const progress = Math.min(1, elapsed / totalMs);

  const ascentStartMs = idleLeadMs;
  const ascentEndMs = ascentStartMs + ascentTotalMs;
  const victoryEndMs = ascentEndMs + victoryDurationMs;
  const demoEndMs = victoryEndMs + returnSettleMs;

  const isChibi = avatar.renderKind === 'spritesheet' && Boolean(avatar.spritesheet);
  const hasElasticTether =
    isChibi && avatar.ascentProfile.style === 'elastic-grapple';
  const stageAnchor = getPreviewStageAnchor(avatar);

  // 1. Grounded idle lead on lower demonstration platform
  if (elapsed < ascentStartMs) {
    return {
      x: originX,
      y: originY,
      spriteOffsetY: 0,
      phase: 'idle_start',
      animation: 'idle',
      frameIndex: getLoopFrameIndex(avatar, 'idle', elapsed),
      airborneFactor: 0,
      tether: PREVIEW_HIDDEN_TETHER,
      progress,
      activePlatform: 'lower',
      completed: false,
    };
  }

  // 2–4. Real ascent engine (anticipation -> physical climb -> landing)
  if (elapsed < ascentEndMs) {
    const ascentSample = sampleAscentFrame({
      elapsedMs: elapsed - ascentStartMs,
      originX,
      originY,
      destX,
      destY,
      anticipationMs,
      travelMs,
      landingMs,
      orientation: 'vertical',
      isChibi,
      reducedMotion,
      hasElasticTether,
      climbFootLiftNativePx:
        avatar.spritesheet?.animations.climb.footLiftNativePx,
      climbFrameCount: avatar.spritesheet?.animations.climb.frameCount,
      landFrameCount: avatar.spritesheet?.animations.land.frameCount,
      spriteScale: stageAnchor.scale,
    });

    const mappedPhase: AvatarPreviewDemoPhase =
      ascentSample.phase === 'anticipation'
        ? 'anticipation'
        : ascentSample.phase === 'travel'
          ? 'travel'
          : 'land';

    return {
      x: ascentSample.x,
      y: ascentSample.y,
      spriteOffsetY: ascentSample.spriteOffsetY,
      phase: mappedPhase,
      animation: ascentSample.animation,
      frameIndex: ascentSample.frameIndex,
      airborneFactor: ascentSample.airborneFactor,
      tether: ascentSample.tether,
      progress,
      activePlatform: mappedPhase === 'land' ? 'upper' : 'lower',
      completed: false,
    };
  }

  // 5. Full victory celebration loop grounded on the upper platform
  if (elapsed < victoryEndMs) {
    const victoryLocalMs = elapsed - ascentEndMs;
    return {
      x: destX,
      y: destY,
      spriteOffsetY: 0,
      phase: 'victory',
      animation: 'victory',
      frameIndex: getLoopFrameIndex(avatar, 'victory', victoryLocalMs),
      airborneFactor: 0,
      tether: PREVIEW_HIDDEN_TETHER,
      progress,
      activePlatform: 'upper',
      completed: false,
    };
  }

  // 6. Calm idle settle before completing and returning cleanly to initial lower platform
  if (elapsed < demoEndMs) {
    const settleLocalMs = elapsed - victoryEndMs;
    return {
      x: destX,
      y: destY,
      spriteOffsetY: 0,
      phase: 'idle_end',
      animation: 'idle',
      frameIndex: getLoopFrameIndex(avatar, 'idle', settleLocalMs),
      airborneFactor: 0,
      tether: PREVIEW_HIDDEN_TETHER,
      progress,
      activePlatform: 'upper',
      completed: false,
    };
  }

  // 7. Complete: back to initial lower platform in calm resting idle, ready to replay
  return {
    x: originX,
    y: originY,
    spriteOffsetY: 0,
    phase: 'idle_start',
    animation: 'idle',
    frameIndex: undefined,
    airborneFactor: 0,
    tether: PREVIEW_HIDDEN_TETHER,
    progress: 1,
    activePlatform: 'lower',
    completed: true,
  };
}

export { advanceAscentElapsedMs };
