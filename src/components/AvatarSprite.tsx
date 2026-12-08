import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getAvatarAnimationSpec,
  getAvatarById,
  type AvatarAnimationName,
  type AvatarDefinition,
} from '../game/avatarCatalog';
import {
  isDocumentHidden,
  subscribePageVisibility,
} from '../hooks/pageVisibility';
import { PixelSprite, type PixelMatrix } from '../pixel/PixelSprite';

/* Classic 12x14 matrix fallback so classic_climber and any asset load failure stay 100% seamless */
const CLASSIC_IDLE_FRAMES: readonly PixelMatrix[] = [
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

const CLASSIC_CLIMB_FRAMES: readonly PixelMatrix[] = [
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

const CLASSIC_LAND_FRAMES: readonly PixelMatrix[] = [
  [
    '............',
    '............',
    '....kkkk....',
    '...kttttk...',
    '..ktwwwwtk..',
    '..ktwkkwtk..',
    '..ktwwwwtk..',
    '.kllkttcckll',
    '..kkvvvvvvkk',
    '..kV....Vk..',
    '..kk....kk..',
    '.w........w.',
    '............',
    '............',
  ],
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
];

const CLASSIC_VICTORY_FRAMES: readonly PixelMatrix[] = [
  [
    '.k..kkkk..k.',
    'kwk.ktttkwk.',
    '.k.ktwwwwtk.',
    '...ktwkkwtk.',
    '...ktwwwwtk.',
    '..kllttcck..',
    '.kllvvvvllk.',
    '..kllvvllk..',
    '...kvVVvk...',
    '..kV....Vk..',
    '..kk....kk..',
    '............',
    '............',
    '............',
  ],
  [
    'y...kkkk...y',
    '.k.kttttk.k.',
    'kwktwwwwtkwk',
    '.k.ktwkkwtk.',
    '...ktwwwwtk.',
    '..kllttcck..',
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

const CLASSIC_DEFEAT_FRAMES: readonly PixelMatrix[] = [
  [
    '............',
    '............',
    '............',
    '............',
    '....kkkk....',
    '...kttttk...',
    '..ktwwwwtk..',
    '..ktkwwktk..',
    '..ktwwwwtk..',
    '..kllttcck..',
    '.kllvvvvllk.',
    '.kk.kV..Vk..',
    '....kk..kk..',
    '............',
  ],
];

function getClassicFramesForAnimation(
  animation: AvatarAnimationName
): { frames: readonly PixelMatrix[]; fps: number } {
  if (animation === 'climb') {
    return { frames: CLASSIC_CLIMB_FRAMES, fps: 7 };
  }
  if (animation === 'land') {
    return { frames: CLASSIC_LAND_FRAMES, fps: 8 };
  }
  if (animation === 'victory') {
    return { frames: CLASSIC_VICTORY_FRAMES, fps: 5 };
  }
  if (animation === 'defeat') {
    return { frames: CLASSIC_DEFEAT_FRAMES, fps: 2 };
  }
  return { frames: CLASSIC_IDLE_FRAMES, fps: 3 };
}

export interface AvatarSpriteProps {
  /** Business avatar ID from AVATAR_CATALOG (defaults to classic_climber) */
  avatarId?: string | null;
  /** Standardized animation state across Cover, Tower, Results, and Store */
  animation?: AvatarAnimationName;
  /**
   * Base character display width in CSS pixels (proportional to frameWidth).
   * For tall frames (e.g. 64x96 with upward action headroom), rendered height scales
   * proportionally unless trimHeadroom is true.
   */
  size?: number;
  /**
   * When true, trims unused upper action headroom so square boxes (Cover, Results)
   * frame the character's visualBodyHeight cleanly without shrinking or bottom-clipping.
   */
  trimHeadroom?: boolean;
  /** Optional pause override (e.g., frozen frame inspection) */
  paused?: boolean;
  /**
   * Optional explicit frame index controlled externally (e.g. TowerVisual rAF climb controller).
   * When provided, internal setInterval playback is bypassed to avoid dual-clock desynchronization.
   */
  frameIndexOverride?: number;
  /** Optional FPS override */
  fpsOverride?: number;
  /** Optional loop override (useful in Store animation preview for one-shot clips) */
  loopOverride?: boolean;
  /** Allows core celebratory animations (e.g. real victory) to step frames smoothly even under prefers-reduced-motion */
  allowReducedMotionPlayback?: boolean;
  /** Change this key to cleanly restart a non-looping animation from frame 0 */
  resetKey?: string | number;
  /** Optional callback invoked once a non-looping animation finishes its final frame */
  onAnimationEnd?: () => void;
  /** Optional palette overrides used only for the classic_matrix avatar */
  classicPaletteOverrides?: Record<string, string>;
  /** Optional accessible label; omitted treats sprite as decorative */
  title?: string;
  className?: string;
}

const AvatarSpriteInner: React.FC<AvatarSpriteProps> = ({
  avatarId,
  animation = 'idle',
  size = 64,
  trimHeadroom = false,
  paused = false,
  frameIndexOverride,
  fpsOverride,
  loopOverride,
  allowReducedMotionPlayback = false,
  resetKey,
  onAnimationEnd,
  classicPaletteOverrides,
  title,
  className = '',
}) => {
  const effectiveAllowReducedMotion =
    allowReducedMotionPlayback || animation === 'idle';
  const avatar: AvatarDefinition = useMemo(
    () => getAvatarById(avatarId),
    [avatarId]
  );
  const sheet = avatar.spritesheet;
  const animSpec = useMemo(
    () => getAvatarAnimationSpec(avatar, animation),
    [avatar, animation]
  );

  const [frameIndex, setFrameIndex] = useState(0);
  const [imageFailed, setImageFailed] = useState(false);

  const hasFrameOverride =
    typeof frameIndexOverride === 'number' && Number.isFinite(frameIndexOverride);

  const onAnimationEndRef = useRef(onAnimationEnd);
  onAnimationEndRef.current = onAnimationEnd;
  const completedRef = useRef(false);

  useEffect(() => {
    setImageFailed(false);
  }, [sheet?.spritesheetUrl]);

  useEffect(() => {
    setFrameIndex(0);
    completedRef.current = false;
  }, [avatar.id, animation, resetKey]);

  const shouldLoop = loopOverride ?? animSpec?.loop ?? true;

  // Frame stepper obeying page visibility (Lote 2B) & prefers-reduced-motion (Lote 3C)
  // Completely bypassed when frameIndexOverride is provided so only one clock drives playback.
  useEffect(() => {
    if (hasFrameOverride) {
      return;
    }

    if (
      !sheet ||
      !animSpec ||
      imageFailed ||
      paused ||
      animSpec.frameCount <= 1
    ) {
      setFrameIndex(0);
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion && !effectiveAllowReducedMotion) {
      setFrameIndex(0);
      return;
    }

    const frameDurations =
      fpsOverride === undefined &&
      animSpec.frameDurationsMs &&
      animSpec.frameDurationsMs.length >= animSpec.frameCount
        ? animSpec.frameDurationsMs
        : null;

    const effectiveFps = Math.max(1, fpsOverride ?? animSpec.fps);
    const fixedIntervalMs = Math.max(50, Math.round(1000 / effectiveFps));
    let timeoutId: number | null = null;
    let currentFrame = 0;

    const clearTimer = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const scheduleNext = () => {
      if (timeoutId !== null || isDocumentHidden()) return;
      const delayMs = frameDurations
        ? Math.max(30, frameDurations[currentFrame] ?? fixedIntervalMs)
        : fixedIntervalMs;
      timeoutId = window.setTimeout(() => {
        timeoutId = null;
        const next = currentFrame + 1;
        if (next >= animSpec.frameCount) {
          if (shouldLoop) {
            currentFrame = 0;
            setFrameIndex(0);
            scheduleNext();
          } else {
            if (!completedRef.current) {
              completedRef.current = true;
              onAnimationEndRef.current?.();
            }
            currentFrame = animSpec.frameCount - 1;
            setFrameIndex(currentFrame);
          }
          return;
        }
        currentFrame = next;
        setFrameIndex(next);
        scheduleNext();
      }, delayMs);
    };

    const startLoop = () => {
      scheduleNext();
    };

    const stopLoop = () => {
      clearTimer();
    };

    startLoop();

    const unsubscribeVisibility = subscribePageVisibility((hidden) => {
      if (hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    });

    return () => {
      unsubscribeVisibility();
      stopLoop();
    };
  }, [
    hasFrameOverride,
    sheet,
    animSpec,
    imageFailed,
    paused,
    fpsOverride,
    shouldLoop,
    effectiveAllowReducedMotion,
    resetKey,
  ]);

  // Render classic 12x14 PixelSprite when classic_climber is selected OR if spritesheet fails to load
  if (avatar.renderKind !== 'spritesheet' || !sheet || !animSpec || imageFailed) {
    const classic = getClassicFramesForAnimation(animation);
    const classicWidth = Math.max(16, Math.round(size * 0.62));
    const classicFramesToRender = hasFrameOverride
      ? [
          classic.frames[
            Math.min(
              Math.max(0, Math.floor(frameIndexOverride!)),
              Math.max(0, classic.frames.length - 1)
            )
          ],
        ]
      : classic.frames;
    return (
      <span
        className={`inline-flex items-end justify-center shrink-0 select-none ${className}`}
        style={{ width: `${size}px`, height: `${size}px` }}
        data-avatar-id={avatar.id}
        data-avatar-render="classic-matrix"
        data-avatar-animation={animation}
      >
        <PixelSprite
          frames={classicFramesToRender}
          size={classicWidth}
          fps={
            paused || hasFrameOverride
              ? 0.001
              : (fpsOverride ?? classic.fps)
          }
          paletteOverrides={classicPaletteOverrides}
          allowReducedMotionPlayback={effectiveAllowReducedMotion}
          title={title}
        />
      </span>
    );
  }

  const rawFrame = hasFrameOverride ? Math.floor(frameIndexOverride!) : frameIndex;
  const safeFrame = Math.min(
    Math.max(0, rawFrame),
    Math.max(0, animSpec.frameCount - 1)
  );
  const col = animSpec.startCol + safeFrame;
  const row = animSpec.row;

  const scale = size / sheet.frameWidth;
  const fullCellWidth = size;
  const fullCellHeight = Math.round(sheet.frameHeight * scale);
  const visualBodyHeightPx = Math.round(
    (sheet.visualBodyHeight ?? sheet.frameWidth) * scale
  );
  const topBreathingPx = Math.round(4 * scale);
  const headroomTrimPx = trimHeadroom
    ? Math.max(0, fullCellHeight - visualBodyHeightPx - topBreathingPx)
    : 0;

  const displayWidth = fullCellWidth;
  const displayHeight = fullCellHeight - headroomTrimPx;

  const bgWidth = Math.round(sheet.sheetWidth * scale);
  const bgHeight = Math.round(sheet.sheetHeight * scale);
  const frameOffset = animSpec.frameOffsets?.[safeFrame];
  const offsetX = frameOffset ? Math.round(frameOffset.x * scale) : 0;
  const offsetY = frameOffset ? Math.round(frameOffset.y * scale) : 0;

  const bgPosX = -(col * fullCellWidth) + offsetX;
  const bgPosY = -(row * fullCellHeight) - headroomTrimPx + offsetY;
  const isDefeatFallback = animation === 'defeat' && !sheet.animations.defeat;

  return (
    <span
      className={`relative inline-block shrink-0 select-none ${className}`}
      style={{
        width: `${displayWidth}px`,
        height: `${displayHeight}px`,
        backgroundImage: `url("${sheet.spritesheetUrl}")`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: `${bgWidth}px ${bgHeight}px`,
        backgroundPosition: `${bgPosX}px ${bgPosY}px`,
        imageRendering: 'pixelated',
        ...(isDefeatFallback
          ? {
              filter: 'grayscale(0.75) brightness(0.68) contrast(1.06)',
              transform: 'translateY(2px)',
              opacity: 0.85,
            }
          : {}),
      }}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      data-avatar-id={avatar.id}
      data-avatar-render="spritesheet"
      data-avatar-animation={animation}
      data-avatar-frame={safeFrame}
      data-avatar-defeat-fallback={isDefeatFallback ? 'true' : undefined}
    >
      {/* Hidden native image probe ensures network error fallback & naturalWidth observability */}
      <img
        src={sheet.spritesheetUrl}
        alt=""
        aria-hidden="true"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setImageFailed(true)}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
    </span>
  );
};

export const AvatarSprite = React.memo(AvatarSpriteInner);
AvatarSprite.displayName = 'AvatarSprite';

export interface AvatarPortraitProps {
  avatarId?: string | null;
  size?: number;
  className?: string;
  alt?: string;
}

const AvatarPortraitInner: React.FC<AvatarPortraitProps> = ({
  avatarId,
  size = 64,
  className = '',
  alt,
}) => {
  const avatar = useMemo(() => getAvatarById(avatarId), [avatarId]);
  const [portraitFailed, setPortraitFailed] = useState(false);

  useEffect(() => {
    setPortraitFailed(false);
  }, [avatar.spritesheet?.portraitUrl]);

  const isDecorative = alt === '';

  if (
    avatar.renderKind !== 'spritesheet' ||
    !avatar.spritesheet?.portraitUrl ||
    portraitFailed
  ) {
    return (
      <span
        aria-hidden={isDecorative ? true : undefined}
        className={`inline-flex items-center justify-center shrink-0 select-none ${className}`}
        style={{ width: `${size}px`, height: `${size}px` }}
        data-avatar-portrait-id={avatar.id}
      >
        <AvatarSprite
          avatarId={avatar.id}
          animation="idle"
          size={size}
          trimHeadroom
          paused
          title={isDecorative ? undefined : (alt ?? avatar.name)}
        />
      </span>
    );
  }

  return (
    <img
      src={avatar.spritesheet.portraitUrl}
      alt={isDecorative ? '' : (alt ?? `Retrato de ${avatar.name}`)}
      aria-hidden={isDecorative ? true : undefined}
      width={size}
      height={size}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setPortraitFailed(true)}
      data-avatar-portrait-id={avatar.id}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        imageRendering: 'pixelated',
      }}
      className={`pixel-art shrink-0 select-none object-contain ${className}`}
    />
  );
};

export const AvatarPortrait = React.memo(AvatarPortraitInner);
AvatarPortrait.displayName = 'AvatarPortrait';
