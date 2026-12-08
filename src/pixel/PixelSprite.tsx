import React, { useEffect, useMemo, useState } from 'react';
import {
  isDocumentHidden,
  subscribePageVisibility,
} from '../hooks/pageVisibility';
import { SPRITE_COLOR_MAP } from './palette';

export type PixelMatrix = readonly string[];

interface PixelSpriteProps {
  /** Single frame or array of discrete frames for pixel animation */
  frames: PixelMatrix | readonly PixelMatrix[];
  /** Rendered width in CSS pixels (integer multiple of grid width recommended) */
  size?: number;
  /** Optional explicit height (defaults to aspect-preserved size) */
  height?: number;
  /** Discrete frame rate in FPS when multiple frames are provided */
  fps?: number;
  /** Optional palette overrides per sprite key */
  paletteOverrides?: Record<string, string>;
  /** Allows subtle idle/celebration frame stepping even under prefers-reduced-motion */
  allowReducedMotionPlayback?: boolean;
  className?: string;
  title?: string;
}

interface MergedRect {
  x: number;
  y: number;
  w: number;
  fill: string;
}

function compileMatrix(
  matrix: PixelMatrix,
  overrides?: Record<string, string>
): { width: number; height: number; rects: MergedRect[] } {
  const height = matrix.length;
  const width = matrix.reduce((max, row) => Math.max(max, row.length), 0);
  const rects: MergedRect[] = [];

  for (let y = 0; y < height; y += 1) {
    const row = matrix[y];
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === '.' || ch === ' ') {
        x += 1;
        continue;
      }
      const fill = overrides?.[ch] ?? SPRITE_COLOR_MAP[ch];
      if (!fill) {
        x += 1;
        continue;
      }
      let runEnd = x + 1;
      while (runEnd < row.length && row[runEnd] === ch) {
        runEnd += 1;
      }
      rects.push({ x, y, w: runEnd - x, fill });
      x = runEnd;
    }
  }

  return { width, height, rects };
}

function isMultiFrame(
  frames: PixelMatrix | readonly PixelMatrix[]
): frames is readonly PixelMatrix[] {
  return frames.length > 0 && Array.isArray(frames[0]);
}

const PixelSpriteInner: React.FC<PixelSpriteProps> = ({
  frames,
  size = 16,
  height,
  fps = 4,
  paletteOverrides,
  allowReducedMotionPlayback = false,
  className = '',
  title,
}) => {
  const frameList: readonly PixelMatrix[] = useMemo(
    () => (isMultiFrame(frames) ? frames : [frames]),
    [frames]
  );

  const [frameIndex, setFrameIndex] = useState(0);

  useEffect(() => {
    if (frameList.length <= 1) {
      setFrameIndex(0);
      return;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion && !allowReducedMotionPlayback) {
      setFrameIndex(0);
      return;
    }

    const intervalMs = Math.max(80, Math.round(1000 / fps));
    let intervalId: number | null = null;

    const startLoop = () => {
      if (intervalId !== null || isDocumentHidden()) return;
      intervalId = window.setInterval(() => {
        setFrameIndex((prev) => (prev + 1) % frameList.length);
      }, intervalMs);
    };

    const stopLoop = () => {
      if (intervalId === null) return;
      window.clearInterval(intervalId);
      intervalId = null;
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
  }, [frameList, fps, allowReducedMotionPlayback]);

  const compiled = useMemo(
    () => compileMatrix(frameList[frameIndex % frameList.length], paletteOverrides),
    [frameList, frameIndex, paletteOverrides]
  );

  const renderedHeight =
    height ??
    (compiled.width > 0
      ? Math.round((size * compiled.height) / compiled.width)
      : size);

  return (
    <svg
      width={size}
      height={renderedHeight}
      viewBox={`0 0 ${compiled.width} ${compiled.height}`}
      shapeRendering="crispEdges"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      aria-label={title}
      className={`pixel-art shrink-0 inline-block ${className}`}
    >
      {title && <title>{title}</title>}
      {compiled.rects.map((r, idx) => (
        <rect key={idx} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
      ))}
    </svg>
  );
};

export const PixelSprite = React.memo(PixelSpriteInner);
PixelSprite.displayName = 'PixelSprite';
