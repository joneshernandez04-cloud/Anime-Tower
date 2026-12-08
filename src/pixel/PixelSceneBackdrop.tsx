import React, { useEffect, useRef, useState } from 'react';
import {
  isDocumentHidden,
  subscribePageVisibility,
} from '../hooks/pageVisibility';
import { PIXEL_PALETTE } from './palette';

export type PixelSceneVariant = 'title' | 'select' | 'arena';

export interface SceneBackdropAsset {
  webp: string;
  fallback: string;
  width: number;
  height: number;
}

export const SCENE_BACKDROPS: Record<PixelSceneVariant, SceneBackdropAsset> = {
  title: {
    webp: '/src/assets/images/pixel_bg_title_1795609658394.webp',
    fallback: '/src/assets/images/pixel_bg_title_1795609658394.jpg',
    width: 1376,
    height: 768,
  },
  select: {
    webp: '/src/assets/images/pixel_bg_select_1795609660718.webp',
    fallback: '/src/assets/images/pixel_bg_select_1795609660718.jpg',
    width: 1376,
    height: 768,
  },
  arena: {
    webp: '/src/assets/images/pixel_bg_arena_1795609659778.webp',
    fallback: '/src/assets/images/pixel_bg_arena_1795609659778.jpg',
    width: 1376,
    height: 768,
  },
};

interface PixelSceneBackdropProps {
  variant: PixelSceneVariant;
  /** Optional extra darkness scrim when text legibility needs higher contrast */
  dimLevel?: 'light' | 'medium' | 'deep';
  /** Positioning mode: 'fixed' (default full-viewport) or 'absolute' (contained inside embedded TowerScene) */
  positioning?: 'fixed' | 'absolute';
}

interface StarParticle {
  x: number;
  y: number;
  phase: number;
  brightColor: string;
  dimColor: string;
  cross: boolean;
}

interface CloudStrip {
  x: number;
  y: number;
  w: number;
  speed: number;
  color: string;
}

interface Firefly {
  x: number;
  y: number;
  phase: number;
  driftX: number;
  color: string;
}

// Low-resolution virtual canvas (320x180) scaled with image-rendering: pixelated
const VIRTUAL_W = 320;
const VIRTUAL_H = 180;

function createSceneParticles(variant: PixelSceneVariant) {
  const starCount = variant === 'title' ? 26 : variant === 'arena' ? 20 : 14;
  const stars: StarParticle[] = [];
  for (let i = 0; i < starCount; i += 1) {
    // Deterministic pseudo-random distribution
    const seed = (i + 1) * 7919;
    const x = (seed * 17) % VIRTUAL_W;
    const maxY = variant === 'select' ? 76 : 98;
    const y = 6 + ((seed * 31) % maxY);
    stars.push({
      x,
      y,
      phase: i % 4,
      brightColor:
        i % 5 === 0
          ? PIXEL_PALETTE.goldLit
          : i % 3 === 0
            ? PIXEL_PALETTE.turquoise
            : PIXEL_PALETTE.ivory,
      dimColor: PIXEL_PALETTE.slateLit,
      cross: i % 7 === 0,
    });
  }

  const clouds: CloudStrip[] =
    variant === 'select'
      ? [
          { x: 30, y: 26, w: 34, speed: 1, color: PIXEL_PALETTE.abyss },
          { x: 185, y: 42, w: 46, speed: 1, color: PIXEL_PALETTE.deep },
        ]
      : [
          { x: 18, y: 28, w: 44, speed: 1, color: PIXEL_PALETTE.deep },
          { x: 140, y: 46, w: 56, speed: 1, color: PIXEL_PALETTE.abyss },
          { x: 245, y: 22, w: 38, speed: 1, color: PIXEL_PALETTE.deep },
        ];

  const fireflyCount = variant === 'title' ? 14 : variant === 'select' ? 12 : 8;
  const fireflies: Firefly[] = [];
  for (let i = 0; i < fireflyCount; i += 1) {
    const seed = (i + 3) * 4993;
    fireflies.push({
      x: 12 + ((seed * 23) % (VIRTUAL_W - 24)),
      y: 95 + ((seed * 13) % 78),
      phase: i % 6,
      driftX: i % 2 === 0 ? 1 : -1,
      color:
        i % 3 === 0
          ? PIXEL_PALETTE.gold
          : i % 3 === 1
            ? PIXEL_PALETTE.turquoise
            : PIXEL_PALETTE.lavender,
    });
  }

  return { stars, clouds, fireflies };
}

const PixelSceneBackdropInner: React.FC<PixelSceneBackdropProps> = ({
  variant,
  dimLevel = variant === 'arena' ? 'deep' : variant === 'select' ? 'medium' : 'light',
  positioning = 'fixed',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setImgFailed(false);
  }, [variant]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { stars, clouds, fireflies } = createSceneParticles(variant);
    let tick = 0;

    const drawFrame = () => {
      ctx.clearRect(0, 0, VIRTUAL_W, VIRTUAL_H);

      // Slow 1px-stepped pixel clouds in upper sky
      for (const cloud of clouds) {
        const cx = Math.floor((cloud.x + Math.floor(tick / 6) * cloud.speed) % (VIRTUAL_W + cloud.w)) - cloud.w;
        ctx.fillStyle = cloud.color;
        ctx.globalAlpha = 0.35;
        ctx.fillRect(cx + 4, cloud.y, cloud.w - 8, 2);
        ctx.fillRect(cx, cloud.y + 2, cloud.w, 3);
        ctx.fillRect(cx + 6, cloud.y + 5, cloud.w - 12, 1);
      }

      // 2-frame twinkling pixel stars
      for (const s of stars) {
        const isBright = ((tick + s.phase) % 4) < 2;
        ctx.globalAlpha = isBright ? 0.9 : 0.45;
        ctx.fillStyle = isBright ? s.brightColor : s.dimColor;
        ctx.fillRect(s.x, s.y, 1, 1);
        if (s.cross && isBright) {
          ctx.fillRect(s.x - 1, s.y, 3, 1);
          ctx.fillRect(s.x, s.y - 1, 1, 3);
        }
      }

      // Drifting lantern sparks / mystical pixel fireflies rising in discrete 1px steps
      for (const f of fireflies) {
        const step = (tick + f.phase * 3) % 24;
        const fy = Math.floor(f.y - step * 1.4);
        const fx = Math.floor(f.x + ((step % 8 < 4) ? f.driftX : 0));
        const visible = step < 20 && (step % 3 !== 2);
        if (!visible || fy < 12) continue;

        ctx.globalAlpha = step > 15 ? 0.45 : 0.92;
        ctx.fillStyle = f.color;
        ctx.fillRect(fx, fy, 1, 1);
        if (step % 4 === 0) {
          ctx.fillRect(fx, fy - 1, 1, 1);
        }
      }

      ctx.globalAlpha = 1;
    };

    drawFrame();

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      return;
    }

    // Discrete retro 4 FPS animation tick (low CPU, pauses cleanly while tab is hidden)
    let intervalId: number | null = null;

    const startLoop = () => {
      if (intervalId !== null || isDocumentHidden()) return;
      intervalId = window.setInterval(() => {
        tick += 1;
        drawFrame();
      }, 260);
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
        drawFrame();
        startLoop();
      }
    });

    return () => {
      unsubscribeVisibility();
      stopLoop();
    };
  }, [variant]);

  const scrimOpacity =
    dimLevel === 'deep'
      ? 'bg-[#101426]/74'
      : dimLevel === 'medium'
        ? 'bg-[#101426]/62'
        : 'bg-[#101426]/28';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none ${positioning} inset-0 z-0 overflow-hidden bg-[#101426]`}
    >
      {!imgFailed ? (
        <picture className="block h-full w-full">
          <source srcSet={SCENE_BACKDROPS[variant].webp} type="image/webp" />
          <img
            src={SCENE_BACKDROPS[variant].fallback}
            alt=""
            width={SCENE_BACKDROPS[variant].width}
            height={SCENE_BACKDROPS[variant].height}
            referrerPolicy="no-referrer"
            loading={variant === 'title' ? 'eager' : 'lazy'}
            decoding="async"
            fetchPriority={variant === 'title' ? 'high' : 'auto'}
            onError={() => setImgFailed(true)}
            className="pixel-art h-full w-full object-cover object-center select-none"
          />
        </picture>
      ) : (
        <div className="h-full w-full bg-[#101426]" />
      )}

      {/* Low-resolution 320x180 pixel atmosphere canvas (stars, clouds, fireflies) */}
      <canvas
        ref={canvasRef}
        width={VIRTUAL_W}
        height={VIRTUAL_H}
        className="pixel-art absolute inset-0 h-full w-full"
      />

      {/* Flat atmospheric dark scrim (no blur, no glossy gradient) for WCAG AA UI readability */}
      <div className={`absolute inset-0 ${scrimOpacity}`} />
    </div>
  );
};

export const PixelSceneBackdrop = React.memo(PixelSceneBackdropInner);
PixelSceneBackdrop.displayName = 'PixelSceneBackdrop';
