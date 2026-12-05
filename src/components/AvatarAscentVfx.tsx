import React from 'react';
import type { AvatarAscentVfxSpec } from '../game/avatarCatalog';

interface VfxParticle {
  vx: string;
  vy: string;
  size: number;
  delay: string;
  widthMultiplier?: number;
}

const STANDARD_FEET_PARTICLES: readonly VfxParticle[] = [
  { vx: '-16px', vy: '-6px', size: 4, delay: '0ms' },
  { vx: '15px', vy: '-8px', size: 4, delay: '15ms' },
  { vx: '-22px', vy: '2px', size: 3, delay: '35ms' },
  { vx: '20px', vy: '1px', size: 3, delay: '25ms' },
  { vx: '-10px', vy: '-16px', size: 3, delay: '45ms' },
  { vx: '10px', vy: '-14px', size: 3, delay: '55ms' },
];

const KI_AURA_PARTICLES: readonly VfxParticle[] = [
  { vx: '-14px', vy: '-22px', size: 4, delay: '0ms' },
  { vx: '14px', vy: '-24px', size: 4, delay: '20ms' },
  { vx: '-7px', vy: '-30px', size: 5, delay: '35ms' },
  { vx: '7px', vy: '-28px', size: 5, delay: '15ms' },
  { vx: '0px', vy: '-34px', size: 4, delay: '45ms' },
  { vx: '-20px', vy: '-12px', size: 3, delay: '55ms' },
  { vx: '20px', vy: '-12px', size: 3, delay: '50ms' },
];

const CHAKRA_SMOKE_PARTICLES: readonly VfxParticle[] = [
  { vx: '-18px', vy: '-10px', size: 6, delay: '0ms' },
  { vx: '18px', vy: '-10px', size: 6, delay: '15ms' },
  { vx: '-10px', vy: '-20px', size: 5, delay: '30ms' },
  { vx: '10px', vy: '-20px', size: 5, delay: '35ms' },
  { vx: '0px', vy: '-24px', size: 4, delay: '45ms' },
];

const BLADE_SLASH_PARTICLES: readonly VfxParticle[] = [
  { vx: '-20px', vy: '-18px', size: 3, delay: '0ms', widthMultiplier: 3 },
  { vx: '18px', vy: '-22px', size: 3, delay: '20ms', widthMultiplier: 3 },
  { vx: '-14px', vy: '-6px', size: 3, delay: '35ms', widthMultiplier: 2 },
  { vx: '14px', vy: '-8px', size: 3, delay: '40ms', widthMultiplier: 2 },
  { vx: '0px', vy: '-26px', size: 4, delay: '50ms' },
];

const DUST_PUFF_PARTICLES: readonly VfxParticle[] = [
  { vx: '-18px', vy: '-4px', size: 5, delay: '0ms' },
  { vx: '18px', vy: '-4px', size: 5, delay: '15ms' },
  { vx: '-11px', vy: '-12px', size: 4, delay: '30ms' },
  { vx: '11px', vy: '-12px', size: 4, delay: '35ms' },
];

function getParticlesForVfx(kind: AvatarAscentVfxSpec['kind']): readonly VfxParticle[] {
  switch (kind) {
    case 'ki-aura':
      return KI_AURA_PARTICLES;
    case 'chakra-smoke':
      return CHAKRA_SMOKE_PARTICLES;
    case 'blade-slash':
      return BLADE_SLASH_PARTICLES;
    case 'dust-puff':
      return DUST_PUFF_PARTICLES;
    case 'rubber-snap':
    case 'sparks':
    default:
      return STANDARD_FEET_PARTICLES;
  }
}

function prefersReducedMotionNow(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

export interface AvatarAscentVfxProps {
  burstKey: number;
  vfx?: AvatarAscentVfxSpec;
  anchorX: number;
  anchorY: number;
  yOffsetPx?: number;
  reducedMotion?: boolean;
  testId?: string;
}

/**
 * Shared profile-driven behind-character VFX layer for both TowerVisual and AvatarStoreScreen.
 * Renders strictly behind the character sprite (z-0) and respects prefers-reduced-motion.
 */
export const AvatarAscentVfx: React.FC<AvatarAscentVfxProps> = ({
  burstKey,
  vfx,
  anchorX,
  anchorY,
  yOffsetPx = -2,
  reducedMotion,
  testId,
}) => {
  if (burstKey <= 0 || !vfx) return null;
  const isReducedMotion = reducedMotion ?? prefersReducedMotionNow();
  if (isReducedMotion) return null;

  const particles = getParticlesForVfx(vfx.kind);
  const originTopOffset =
    vfx.origin === 'body-back' ? yOffsetPx - 14 : yOffsetPx;

  return (
    <span
      key={`${vfx.kind}-${burstKey}`}
      aria-hidden="true"
      data-testid={testId ?? `avatar-ascent-vfx-${vfx.kind}`}
      data-vfx-kind={vfx.kind}
      data-vfx-origin={vfx.origin}
      className="pointer-events-none absolute z-0"
      style={{
        left: `${anchorX}px`,
        top: `${anchorY + originTopOffset}px`,
      }}
    >
      {particles.map((p, idx) => (
        <span
          key={idx}
          className="absolute block animate-px-feet-vfx"
          style={
            {
              left: '0px',
              top: '0px',
              width: `${p.size * (p.widthMultiplier ?? 1)}px`,
              height: `${p.size}px`,
              backgroundColor:
                idx % 2 === 0 ? vfx.primaryColor : vfx.secondaryColor,
              boxShadow: '0 0 0 1px #080B16',
              '--vx': p.vx,
              '--vy': p.vy,
              '--sx': p.vx,
              '--sy': p.vy,
              animationDelay: p.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </span>
  );
};

export interface AvatarAscentTetherSvgProps {
  svgRef: React.RefObject<SVGSVGElement | null>;
  outlineRef: React.RefObject<SVGLineElement | null>;
  fillRef: React.RefObject<SVGLineElement | null>;
  shadeRef: React.RefObject<SVGLineElement | null>;
  gripRef: React.RefObject<SVGRectElement | null>;
  testId: string;
  zIndexClass?: string;
  variant?: 'tower' | 'store';
}

/**
 * Shared behind-sprite SVG tether layer for `rubber-snap` / `elastic-grapple` avatars.
 * Preserves Luffy's exact pixel-art Gomu Gomu arm stretch in both TowerVisual and AvatarStoreScreen.
 */
export const AvatarAscentTetherSvg: React.FC<AvatarAscentTetherSvgProps> = ({
  svgRef,
  outlineRef,
  fillRef,
  shadeRef,
  gripRef,
  testId,
  zIndexClass = 'z-20',
  variant = 'tower',
}) => {
  const isStore = variant === 'store';
  return (
    <svg
      ref={svgRef}
      aria-hidden="true"
      data-testid={testId}
      shapeRendering="crispEdges"
      className={`pointer-events-none absolute inset-0 ${zIndexClass} h-full w-full overflow-visible`}
      style={{ opacity: 0 }}
    >
      <line
        ref={outlineRef}
        x1="0"
        y1="0"
        x2="0"
        y2="0"
        stroke="#080B16"
        strokeWidth={isStore ? '8' : '6'}
        strokeLinecap="square"
      />
      <line
        ref={fillRef}
        x1="0"
        y1="0"
        x2="0"
        y2="0"
        stroke="#F6C89E"
        strokeWidth={isStore ? '4' : '3'}
        strokeLinecap="square"
      />
      <line
        ref={shadeRef}
        x1="0"
        y1="0"
        x2="0"
        y2="0"
        stroke="#C98C63"
        strokeWidth={isStore ? '1.5' : '1'}
        strokeLinecap="square"
      />
      <rect
        ref={gripRef}
        x="0"
        y="0"
        width={isStore ? '8' : '6'}
        height={isStore ? '5' : '4'}
        fill="#F6C89E"
        stroke="#080B16"
        strokeWidth={isStore ? '1.5' : '1'}
        style={{ opacity: 0 }}
      />
    </svg>
  );
};
