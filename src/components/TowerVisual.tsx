import React, { useEffect, useRef, useState } from 'react';
import type { GameMode, TowerLevelStatus, VersusTeam } from '../game/types';
import { PixelIcon } from '../pixel/PixelIcons';
import { PIXEL_PALETTE } from '../pixel/palette';
import { PixelSprite, type PixelMatrix } from '../pixel/PixelSprite';
import {
  getFinialFrames,
  getTowerTheme,
  type TowerArchitecture,
  type TowerPalette,
  type TowerWeatherKind,
} from '../pixel/towerThemes';

export interface TowerTierInfo {
  level: number;
  status: TowerLevelStatus;
  answer?: string;
  team?: VersusTeam;
  playerCode?: string;
}

interface TowerVisualProps {
  tiers: TowerTierInfo[];
  variant: 'vertical' | 'horizontal';
  topicId?: string;
  gameMode?: GameMode;
  activeTeam?: VersusTeam;
  activePlayerColor?: string;
  totalCompletedCount?: number;
  bestInfiniteFloor?: number;
  ascendingLevel?: number | null;
  isUrgent?: boolean;
  celebrateSummit?: boolean;
  /** Optional showcase styling for the Title Screen monument */
  showcase?: boolean;
}

/* ============================================================================
   MULTI-STATE 12x14 PIXEL CLIMBER SPRITES (Idle, Leap, Urgent, Stumble, Cheer)
   ============================================================================ */

const CLIMBER_IDLE_FRAMES: readonly PixelMatrix[] = [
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

const CLIMBER_LEAP_FRAMES: readonly PixelMatrix[] = [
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

const CLIMBER_URGENT_FRAMES: readonly PixelMatrix[] = [
  [
    '.k..kkkk....',
    'ktk.krrrk...',
    '.k.krwwwwrk.',
    '...krwkkwrk.',
    '...krwwwwrk.',
    '...krrcck...',
    '..kllvvllk..',
    '.kllvvvvllk.',
    '..kllvvllk..',
    '...kvVVvk...',
    '..kV....Vk..',
    '..kk....kk..',
    '............',
    '............',
  ],
  [
    '....kkkk..k.',
    '...kyyyykktk',
    '..kywwwwyk.k',
    '..kywkkwyk..',
    '..kywwwwyk..',
    '...kyycck...',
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

const CLIMBER_VICTORY_FRAMES: readonly PixelMatrix[] = [
  [
    '.kk.kkkk.kk.',
    'kyykttttkyyk',
    '.kkktwwwwtk.',
    '...ktwkkwtk.',
    '..kltwwwwtlk',
    '.kllkttcckll',
    '..kkvvvvvvkk',
    '...klvvvvlk.',
    '...kvVVvk...',
    '..kV....Vk..',
    '..kk....kk..',
    '............',
    '............',
    '............',
  ],
  [
    '..k.kkkk.k..',
    '.k.kttttk.k.',
    '..ktwwwwtk..',
    '..ktwkkwtk..',
    '.klltwwwwllk',
    'kll.kttcckll',
    '.k..kvvvvk.k',
    '...klvvvvlk.',
    '...kvVVvk...',
    '...kV..Vk...',
    '...kk..kk...',
    '............',
    '............',
    '............',
  ],
];

const CLIMBER_STUMBLE_FRAMES: readonly PixelMatrix[] = [
  [
    '............',
    '....kkkk....',
    '...krrrrk...',
    '..krwkkwrk..',
    '..krwwwwrk..',
    '...krrRRk...',
    '..kllvvllk..',
    '...kvvvvk...',
    '..kV.kk.Vk..',
    '.kV......Vk.',
    '.kk......kk.',
    '............',
    '............',
    '............',
  ],
];

/* ============================================================================
   DETERMINISTIC PIXEL SPARK, FIREWORK & WEATHER PARTICLE LAYOUTS
   ============================================================================ */

const CLIMB_SPARKS = [
  { sx: '-26px', sy: '-32px', size: 5, delay: '0ms' },
  { sx: '24px', sy: '-34px', size: 4, delay: '30ms' },
  { sx: '-34px', sy: '-10px', size: 4, delay: '50ms' },
  { sx: '30px', sy: '-14px', size: 5, delay: '20ms' },
  { sx: '-18px', sy: '-44px', size: 3, delay: '70ms' },
  { sx: '14px', sy: '-46px', size: 4, delay: '60ms' },
  { sx: '-24px', sy: '12px', size: 4, delay: '40ms' },
  { sx: '22px', sy: '10px', size: 3, delay: '80ms' },
  { sx: '-6px', sy: '-38px', size: 5, delay: '15ms' },
  { sx: '4px', sy: '-24px', size: 3, delay: '95ms' },
] as const;

const FAIL_PUFFS = [
  { sx: '-22px', sy: '-16px', size: 6, delay: '0ms' },
  { sx: '20px', sy: '-18px', size: 5, delay: '40ms' },
  { sx: '-28px', sy: '6px', size: 5, delay: '70ms' },
  { sx: '26px', sy: '8px', size: 6, delay: '25ms' },
  { sx: '-8px', sy: '-24px', size: 4, delay: '90ms' },
  { sx: '10px', sy: '-22px', size: 5, delay: '55ms' },
] as const;

const SUMMIT_FIREWORKS = [
  { left: '14%', top: '8px', fx: '-22px', fy: '-26px', delay: '0ms', size: 5 },
  { left: '14%', top: '8px', fx: '16px', fy: '-30px', delay: '80ms', size: 4 },
  { left: '14%', top: '8px', fx: '-26px', fy: '10px', delay: '160ms', size: 4 },
  { left: '84%', top: '14px', fx: '24px', fy: '-26px', delay: '320ms', size: 5 },
  { left: '84%', top: '14px', fx: '-16px', fy: '-28px', delay: '400ms', size: 4 },
  { left: '84%', top: '14px', fx: '26px', fy: '12px', delay: '480ms', size: 4 },
  { left: '50%', top: '-4px', fx: '-20px', fy: '-32px', delay: '620ms', size: 5 },
  { left: '50%', top: '-4px', fx: '22px', fy: '-32px', delay: '700ms', size: 5 },
  { left: '50%', top: '-4px', fx: '0px', fy: '-38px', delay: '780ms', size: 4 },
] as const;

const WEATHER_SLOTS = [
  { left: '6%', top: '14%', wx: '16px', dur: '3.4s', delay: '-0.4s', size: 4 },
  { left: '90%', top: '26%', wx: '-18px', dur: '3.9s', delay: '-1.8s', size: 3 },
  { left: '12%', top: '48%', wx: '12px', dur: '3.1s', delay: '-2.2s', size: 3 },
  { left: '86%', top: '58%', wx: '-14px', dur: '4.1s', delay: '-0.9s', size: 4 },
  { left: '4%', top: '72%', wx: '18px', dur: '3.6s', delay: '-2.7s', size: 3 },
  { left: '93%', top: '76%', wx: '-12px', dur: '3.2s', delay: '-1.3s', size: 3 },
  { left: '20%', top: '18%', wx: '10px', dur: '2.9s', delay: '-0.2s', size: 3 },
  { left: '78%', top: '34%', wx: '-10px', dur: '3.7s', delay: '-2.1s', size: 4 },
] as const;

const SLOT_WIDTH_PERCENTS = [70, 74, 79, 84, 89, 94, 100];
// Floor slot height (9px roof + 36px chamber + 5px gap = 50px)
const FLOOR_STRIDE_PX = 50;

function getStatusLabel(status: TowerLevelStatus): string {
  switch (status) {
    case 'completed':
      return 'Completado';
    case 'active':
      return 'Activo';
    case 'failed':
      return 'Fallido';
    default:
      return 'Bloqueado';
  }
}

function formatFloorNum(level: number): string {
  return level < 10 ? `0${level}` : String(level);
}

/* ============================================================================
   10 HANDCRAFTED PIXEL-SVG ARCHITECTURAL ROOFS
   ============================================================================ */

const ArchitectureRoofBar: React.FC<{
  architecture: TowerArchitecture;
  status: TowerLevelStatus;
  isExtreme: boolean;
  isUrgent: boolean;
  team?: VersusTeam;
  palette: TowerPalette;
}> = ({ architecture, status, isExtreme, isUrgent, team, palette }) => {
  const isRedTeam = team === 'red';
  const isBlueTeam = team === 'blue';

  let roofMain: string = PIXEL_PALETTE.slate;
  let roofHi: string = PIXEL_PALETTE.slateLit;
  let roofShadow: string = PIXEL_PALETTE.deep;

  if (status === 'completed') {
    if (isRedTeam) {
      roofMain = PIXEL_PALETTE.coral;
      roofHi = PIXEL_PALETTE.coralLit;
      roofShadow = PIXEL_PALETTE.coralDark;
    } else if (isBlueTeam) {
      roofMain = PIXEL_PALETTE.cyan;
      roofHi = PIXEL_PALETTE.turquoise;
      roofShadow = PIXEL_PALETTE.cyanDark;
    } else {
      roofMain = palette.roofMain;
      roofHi = palette.roofHi;
      roofShadow = palette.roofShadow;
    }
  } else if (status === 'active') {
    if (isUrgent) {
      roofMain = PIXEL_PALETTE.coral;
      roofHi = PIXEL_PALETTE.goldLit;
      roofShadow = PIXEL_PALETTE.coralDark;
    } else if (isRedTeam) {
      roofMain = PIXEL_PALETTE.coral;
      roofHi = PIXEL_PALETTE.coralLit;
      roofShadow = PIXEL_PALETTE.coralDark;
    } else if (isBlueTeam) {
      roofMain = PIXEL_PALETTE.cyan;
      roofHi = PIXEL_PALETTE.turquoise;
      roofShadow = PIXEL_PALETTE.cyanDark;
    } else if (isExtreme) {
      roofMain = PIXEL_PALETTE.gold;
      roofHi = PIXEL_PALETTE.goldLit;
      roofShadow = PIXEL_PALETTE.goldDark;
    } else {
      roofMain = palette.roofHi;
      roofHi = palette.accentHighlight;
      roofShadow = palette.roofMain;
    }
  } else if (status === 'failed') {
    roofMain = PIXEL_PALETTE.coralDark;
    roofHi = PIXEL_PALETTE.coral;
    roofShadow = '#522224';
  }

  const ink = PIXEL_PALETTE.ink;

  switch (architecture) {
    case 'fortress-wall':
      return (
        <svg
          viewBox="0 0 40 6"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="pixel-art block h-[10px] w-[calc(100%+12px)] -mx-[6px] -mb-[1px]"
        >
          {/* Crenellated castle battlements */}
          <rect x="0" y="0" width="6" height="6" fill={ink} />
          <rect x="8" y="0" width="6" height="6" fill={ink} />
          <rect x="17" y="0" width="6" height="6" fill={ink} />
          <rect x="26" y="0" width="6" height="6" fill={ink} />
          <rect x="34" y="0" width="6" height="6" fill={ink} />
          <rect x="0" y="2" width="40" height="4" fill={ink} />

          <rect x="1" y="1" width="4" height="2" fill={roofHi} />
          <rect x="9" y="1" width="4" height="2" fill={roofHi} />
          <rect x="18" y="1" width="4" height="2" fill={roofHi} />
          <rect x="27" y="1" width="4" height="2" fill={roofHi} />
          <rect x="35" y="1" width="4" height="2" fill={roofHi} />

          <rect x="1" y="3" width="38" height="2" fill={roofMain} />
          <rect x="1" y="4" width="38" height="1" fill={roofShadow} />
        </svg>
      );

    case 'pirate-mast':
      return (
        <svg
          viewBox="0 0 40 6"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="pixel-art block h-[10px] w-[calc(100%+18px)] -mx-[9px] -mb-[1px]"
        >
          {/* Timber yardarm spar with rope knots & billowing sail trim */}
          <rect x="0" y="1" width="40" height="4" fill={ink} />
          <rect x="3" y="4" width="34" height="2" fill={ink} />
          <rect x="1" y="2" width="38" height="1" fill={roofHi} />
          <rect x="1" y="3" width="38" height="1" fill={roofMain} />
          <rect x="4" y="4" width="32" height="1" fill={roofShadow} />
          {/* Golden rope lashings */}
          <rect x="4" y="2" width="2" height="2" fill={palette.accentHighlight} />
          <rect x="19" y="1" width="2" height="4" fill={palette.accentHighlight} />
          <rect x="34" y="2" width="2" height="2" fill={palette.accentHighlight} />
        </svg>
      );

    case 'cyber-spire':
      return (
        <svg
          viewBox="0 0 40 6"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="pixel-art block h-[10px] w-[calc(100%+14px)] -mx-[7px] -mb-[1px]"
        >
          {/* Chamfered sci-fi visor canopy with neon light strip */}
          <rect x="3" y="0" width="34" height="2" fill={ink} />
          <rect x="1" y="2" width="38" height="4" fill={ink} />
          <rect x="4" y="1" width="32" height="1" fill={roofHi} />
          <rect x="2" y="2" width="36" height="2" fill={roofMain} />
          <rect x="2" y="4" width="36" height="1" fill={roofShadow} />
          {/* Neon LED conduit slits */}
          <rect x="6" y="3" width="7" height="1" fill={status === 'locked' ? PIXEL_PALETTE.slateLit : roofHi} />
          <rect x="16" y="3" width="8" height="1" fill={status === 'locked' ? PIXEL_PALETTE.slateLit : palette.accentHighlight} />
          <rect x="27" y="3" width="7" height="1" fill={status === 'locked' ? PIXEL_PALETTE.slateLit : roofHi} />
        </svg>
      );

    case 'cursed-shrine':
      return (
        <svg
          viewBox="0 0 40 6"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="pixel-art block h-[10px] w-[calc(100%+18px)] -mx-[9px] -mb-[1px]"
        >
          {/* Horned dark shrine eaves */}
          <rect x="0" y="0" width="3" height="4" fill={ink} />
          <rect x="37" y="0" width="3" height="4" fill={ink} />
          <rect x="2" y="2" width="36" height="4" fill={ink} />
          <rect x="6" y="1" width="28" height="2" fill={ink} />
          <rect x="1" y="1" width="2" height="2" fill={roofHi} />
          <rect x="37" y="1" width="2" height="2" fill={roofHi} />
          <rect x="7" y="2" width="26" height="1" fill={roofHi} />
          <rect x="3" y="3" width="34" height="2" fill={roofMain} />
          <rect x="3" y="4" width="34" height="1" fill={roofShadow} />
          {/* Central cursed talisman */}
          <rect x="19" y="2" width="2" height="3" fill={palette.accentHighlight} />
        </svg>
      );

    case 'arena-stadium':
      return (
        <svg
          viewBox="0 0 40 6"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="pixel-art block h-[10px] w-[calc(100%+14px)] -mx-[7px] -mb-[1px]"
        >
          {/* Stadium awning with twin corner floodlight bulbs */}
          <rect x="0" y="1" width="40" height="5" fill={ink} />
          <rect x="4" y="0" width="32" height="2" fill={ink} />
          <rect x="1" y="2" width="3" height="2" fill={status === 'locked' ? PIXEL_PALETTE.slateLit : palette.accentHighlight} />
          <rect x="36" y="2" width="3" height="2" fill={status === 'locked' ? PIXEL_PALETTE.slateLit : palette.accentHighlight} />
          <rect x="5" y="1" width="30" height="1" fill={roofHi} />
          <rect x="5" y="2" width="30" height="2" fill={roofMain} />
          <rect x="2" y="4" width="36" height="1" fill={roofShadow} />
          <rect x="11" y="2" width="1" height="2" fill={roofShadow} />
          <rect x="20" y="2" width="1" height="2" fill={roofShadow} />
          <rect x="28" y="2" width="1" height="2" fill={roofShadow} />
        </svg>
      );

    case 'alchemy-foundry':
      return (
        <svg
          viewBox="0 0 40 6"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="pixel-art block h-[10px] w-[calc(100%+12px)] -mx-[6px] -mb-[1px]"
        >
          {/* Industrial brass cornice with riveted gear teeth */}
          <rect x="2" y="0" width="36" height="6" fill={ink} />
          <rect x="0" y="2" width="40" height="4" fill={ink} />
          <rect x="3" y="1" width="34" height="1" fill={roofHi} />
          <rect x="1" y="2" width="38" height="2" fill={roofMain} />
          <rect x="1" y="4" width="38" height="1" fill={roofShadow} />
          {/* Brass rivets */}
          <rect x="5" y="3" width="2" height="1" fill={palette.accentHighlight} />
          <rect x="13" y="3" width="2" height="1" fill={palette.accentHighlight} />
          <rect x="25" y="3" width="2" height="1" fill={palette.accentHighlight} />
          <rect x="33" y="3" width="2" height="1" fill={palette.accentHighlight} />
        </svg>
      );

    case 'arcane-spire':
      return (
        <svg
          viewBox="0 0 40 6"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="pixel-art block h-[10px] w-[calc(100%+14px)] -mx-[7px] -mb-[1px]"
        >
          {/* Gothic wizard cornice with twin side pinnacles */}
          <rect x="2" y="0" width="2" height="4" fill={ink} />
          <rect x="36" y="0" width="2" height="4" fill={ink} />
          <rect x="5" y="1" width="30" height="5" fill={ink} />
          <rect x="1" y="3" width="38" height="3" fill={ink} />
          <rect x="2" y="1" width="2" height="2" fill={roofHi} />
          <rect x="36" y="1" width="2" height="2" fill={roofHi} />
          <rect x="6" y="2" width="28" height="1" fill={roofHi} />
          <rect x="2" y="3" width="36" height="2" fill={roofMain} />
          <rect x="2" y="4" width="36" height="1" fill={roofShadow} />
          <rect x="19" y="1" width="2" height="2" fill={palette.accentHighlight} />
        </svg>
      );

    case 'jojo-obelisk':
      return (
        <svg
          viewBox="0 0 40 6"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="pixel-art block h-[10px] w-[calc(100%+14px)] -mx-[7px] -mb-[1px]"
        >
          {/* Classical marble pediment with gilded star center */}
          <rect x="5" y="0" width="30" height="2" fill={ink} />
          <rect x="2" y="1" width="36" height="2" fill={ink} />
          <rect x="0" y="3" width="40" height="3" fill={ink} />
          <rect x="6" y="1" width="28" height="1" fill={roofHi} />
          <rect x="3" y="2" width="34" height="2" fill={roofMain} />
          <rect x="1" y="4" width="38" height="1" fill={roofShadow} />
          {/* Gilded Greek key studs */}
          <rect x="7" y="3" width="2" height="1" fill={palette.accentHighlight} />
          <rect x="18" y="2" width="4" height="2" fill={palette.accentHighlight} />
          <rect x="31" y="3" width="2" height="1" fill={palette.accentHighlight} />
        </svg>
      );

    case 'shinobi-tower':
      return (
        <svg
          viewBox="0 0 40 6"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="pixel-art block h-[10px] w-[calc(100%+16px)] -mx-[8px] -mb-[1px]"
        >
          {/* Steep shinobi watchtower eaves */}
          <rect x="0" y="3" width="40" height="3" fill={ink} />
          <rect x="2" y="1" width="36" height="3" fill={ink} />
          <rect x="8" y="0" width="24" height="2" fill={ink} />
          <rect x="9" y="1" width="22" height="1" fill={roofHi} />
          <rect x="3" y="2" width="34" height="2" fill={roofMain} />
          <rect x="1" y="4" width="38" height="1" fill={roofShadow} />
          <rect x="7" y="2" width="1" height="2" fill={roofShadow} />
          <rect x="14" y="2" width="1" height="2" fill={roofShadow} />
          <rect x="25" y="2" width="1" height="2" fill={roofShadow} />
          <rect x="32" y="2" width="1" height="2" fill={roofShadow} />
        </svg>
      );

    case 'pagoda':
    default:
      return (
        <svg
          viewBox="0 0 40 6"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="pixel-art block h-[10px] w-[calc(100%+16px)] -mx-[8px] -mb-[1px]"
        >
          <rect x="0" y="2" width="2" height="2" fill={ink} />
          <rect x="38" y="2" width="2" height="2" fill={ink} />
          <rect x="1" y="3" width="38" height="3" fill={ink} />
          <rect x="3" y="1" width="34" height="3" fill={ink} />
          <rect x="6" y="0" width="28" height="2" fill={ink} />
          <rect x="7" y="1" width="26" height="1" fill={roofHi} />
          <rect x="1" y="3" width="2" height="1" fill={roofHi} />
          <rect x="37" y="3" width="2" height="1" fill={roofHi} />
          <rect x="4" y="2" width="32" height="2" fill={roofMain} />
          <rect x="2" y="4" width="36" height="1" fill={roofShadow} />
          <rect x="9" y="2" width="1" height="2" fill={roofShadow} />
          <rect x="15" y="2" width="1" height="2" fill={roofShadow} />
          <rect x="20" y="2" width="1" height="2" fill={roofShadow} />
          <rect x="25" y="2" width="1" height="2" fill={roofShadow} />
          <rect x="31" y="2" width="1" height="2" fill={roofShadow} />
        </svg>
      );
  }
};

/* ============================================================================
   10 HANDCRAFTED PIXEL-SVG ARCHITECTURAL PEDESTALS (BASE MONUMENTS)
   ============================================================================ */

const ArchitecturePedestal: React.FC<{
  architecture: TowerArchitecture;
  palette: TowerPalette;
  showcase?: boolean;
}> = ({ architecture, palette, showcase = false }) => {
  const ink = PIXEL_PALETTE.ink;
  const main = palette.pedestalMain;
  const hi = palette.pedestalHi;
  const sh = palette.pedestalShadow;
  const acc = palette.pedestalAccent;
  const stoneHi = PIXEL_PALETTE.slateLit;
  const stoneMain = PIXEL_PALETTE.slate;
  const stoneSh = PIXEL_PALETTE.deep;

  return (
    <svg
      viewBox="0 0 32 10"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={`pixel-art block ${showcase ? 'w-[196px] h-[60px]' : 'w-[180px] h-[54px]'}`}
    >
      {/* Common stone sanctuary ground slab */}
      <rect x="0" y="7" width="32" height="3" fill={ink} />
      <rect x="1" y="8" width="30" height="1" fill={stoneMain} />
      <rect x="1" y="7" width="30" height="1" fill={stoneHi} />

      {architecture === 'pirate-mast' ? (
        <>
          {/* Wooden ship hull deck & golden anchor */}
          <rect x="2" y="2" width="28" height="6" fill={ink} />
          <rect x="3" y="3" width="26" height="4" fill={main} />
          <rect x="3" y="3" width="26" height="1" fill={hi} />
          <rect x="3" y="6" width="26" height="1" fill={sh} />
          <rect x="8" y="4" width="3" height="2" fill={acc} />
          <rect x="14" y="4" width="4" height="2" fill={PIXEL_PALETTE.ivory} />
          <rect x="21" y="4" width="3" height="2" fill={acc} />
        </>
      ) : architecture === 'fortress-wall' ? (
        <>
          {/* Castle drawbridge gatehouse */}
          <rect x="3" y="1" width="26" height="7" fill={ink} />
          <rect x="4" y="2" width="24" height="5" fill={main} />
          <rect x="4" y="2" width="24" height="1" fill={hi} />
          <rect x="11" y="3" width="10" height="5" fill={ink} />
          <rect x="12" y="4" width="8" height="4" fill={sh} />
          <rect x="15" y="4" width="2" height="4" fill={acc} />
          <rect x="6" y="4" width="2" height="2" fill={acc} />
          <rect x="24" y="4" width="2" height="2" fill={acc} />
        </>
      ) : architecture === 'cyber-spire' ? (
        <>
          {/* High-tech neon server pedestal */}
          <rect x="2" y="2" width="28" height="6" fill={ink} />
          <rect x="3" y="3" width="26" height="4" fill={stoneSh} />
          <rect x="3" y="3" width="26" height="1" fill={main} />
          <rect x="5" y="5" width="6" height="1" fill={acc} />
          <rect x="13" y="5" width="6" height="1" fill={hi} />
          <rect x="21" y="5" width="6" height="1" fill={acc} />
        </>
      ) : architecture === 'arena-stadium' ? (
        <>
          {/* Stadium player tunnel & scoreboard strip */}
          <rect x="2" y="1" width="28" height="7" fill={ink} />
          <rect x="3" y="2" width="26" height="5" fill={main} />
          <rect x="3" y="2" width="26" height="1" fill={hi} />
          <rect x="10" y="4" width="12" height="4" fill={ink} />
          <rect x="11" y="5" width="10" height="3" fill={PIXEL_PALETTE.abyss} />
          <rect x="5" y="4" width="3" height="2" fill={acc} />
          <rect x="24" y="4" width="3" height="2" fill={acc} />
        </>
      ) : architecture === 'jojo-obelisk' ? (
        <>
          {/* Classical marble plinth & gilded pillars */}
          <rect x="2" y="1" width="28" height="7" fill={ink} />
          <rect x="3" y="2" width="26" height="1" fill={hi} />
          <rect x="4" y="3" width="4" height="4" fill={main} />
          <rect x="10" y="3" width="12" height="4" fill={stoneSh} />
          <rect x="14" y="4" width="4" height="2" fill={acc} />
          <rect x="24" y="3" width="4" height="4" fill={main} />
        </>
      ) : architecture === 'alchemy-foundry' ? (
        <>
          {/* Brass gear & foundry arch base */}
          <rect x="3" y="1" width="26" height="7" fill={ink} />
          <rect x="4" y="2" width="24" height="5" fill={main} />
          <rect x="4" y="2" width="24" height="1" fill={hi} />
          <rect x="12" y="3" width="8" height="4" fill={ink} />
          <rect x="13" y="4" width="6" height="3" fill={acc} />
          <rect x="6" y="4" width="3" height="2" fill={sh} />
          <rect x="23" y="4" width="3" height="2" fill={sh} />
        </>
      ) : architecture === 'arcane-spire' ? (
        <>
          {/* Runic stone plinth with glowing crystal door */}
          <rect x="3" y="1" width="26" height="7" fill={ink} />
          <rect x="4" y="2" width="24" height="5" fill={stoneSh} />
          <rect x="4" y="2" width="24" height="1" fill={hi} />
          <rect x="13" y="3" width="6" height="5" fill={ink} />
          <rect x="14" y="4" width="4" height="4" fill={acc} />
          <rect x="7" y="4" width="2" height="2" fill={hi} />
          <rect x="23" y="4" width="2" height="2" fill={hi} />
        </>
      ) : (
        <>
          {/* Classic Japanese Torii / Shrine / Shinobi Gate */}
          <rect x="2" y="0" width="28" height="2" fill={ink} />
          <rect x="3" y="1" width="26" height="1" fill={main} />
          <rect x="5" y="2" width="22" height="2" fill={ink} />
          <rect x="6" y="2" width="20" height="1" fill={hi} />
          <rect x="6" y="3" width="3" height="5" fill={main} />
          <rect x="23" y="3" width="3" height="5" fill={main} />
          <rect x="14" y="1" width="4" height="2" fill={acc} />
          <rect x="11" y="5" width="10" height="3" fill={stoneSh} />
        </>
      )}
    </svg>
  );
};

/* ============================================================================
   THEMATIC AMBIENT WEATHER LAYER
   ============================================================================ */

const TowerWeatherLayer: React.FC<{
  weather: TowerWeatherKind;
  colors: [string, string];
  isUrgent: boolean;
}> = ({ weather, colors, isUrgent }) => {
  const animClass =
    weather === 'embers' || weather === 'ki-sparks' || weather === 'spirit-wisps' || weather === 'sea-spray'
      ? 'animate-px-weather-rise'
      : weather === 'neon-rain'
        ? 'animate-px-weather-rain'
        : weather === 'menacing-stars' || weather === 'arena-sparks'
          ? 'animate-px-weather-twinkle'
          : 'animate-px-weather-fall';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden z-0"
    >
      {WEATHER_SLOTS.map((slot, idx) => {
        const color = isUrgent && idx % 2 === 0 ? '#D87872' : colors[idx % 2];
        const isRain = weather === 'neon-rain';
        return (
          <span
            key={idx}
            className={`absolute block ${animClass}`}
            style={
              {
                left: slot.left,
                top: animClass === 'animate-px-weather-twinkle' ? slot.top : '0%',
                width: isRain ? '2px' : `${slot.size}px`,
                height: isRain ? '10px' : `${slot.size}px`,
                backgroundColor: color,
                boxShadow: `0 0 0 1px rgba(8,11,22,0.75)`,
                animationDelay: slot.delay,
                '--wx': slot.wx,
                '--wd': isUrgent ? '1.6s' : slot.dur,
              } as React.CSSProperties
            }
          />
        );
      })}
    </div>
  );
};

/* ============================================================================
   MAIN DYNAMIC 16-BIT TOWER COMPONENT
   ============================================================================ */

export const TowerVisual: React.FC<TowerVisualProps> = ({
  tiers,
  variant,
  topicId,
  gameMode = 'classic',
  activeTeam,
  activePlayerColor,
  totalCompletedCount,
  bestInfiniteFloor = 0,
  ascendingLevel = null,
  isUrgent = false,
  celebrateSummit = false,
  showcase = false,
}) => {
  const theme = getTowerTheme(topicId);
  const { palette } = theme;
  const finialFrames = getFinialFrames(theme.finial);

  const isVersus = gameMode === 'versus';
  const isSurvival = gameMode === 'survival';
  const isInfinite = gameMode === 'infinite' || isVersus || isSurvival;
  const completedInWindow = tiers.filter((t) => t.status === 'completed').length;
  const completedCount = totalCompletedCount ?? completedInWindow;
  const activeTier = tiers.find((t) => t.status === 'active');
  const failedTier = tiers.find((t) => t.status === 'failed');
  const highestVisibleLevel = tiers.reduce((max, t) => Math.max(max, t.level), 1);
  const isExtremeZone =
    isInfinite && (activeTier?.level ?? highestVisibleLevel) >= 10;

  // Track dynamic climb, stamp & failure animation pulses
  const [climbBurstKey, setClimbBurstKey] = useState(0);
  const [isClimbing, setIsClimbing] = useState(false);
  const [stampedLevel, setStampedLevel] = useState<number | null>(null);
  const [failBurstKey, setFailBurstKey] = useState(0);
  const [isTowerCrashing, setIsTowerCrashing] = useState(false);

  const prevCompletedRef = useRef<number>(completedCount);
  const prevAscendingRef = useRef<number | null>(ascendingLevel);
  const prevFailedLevelRef = useRef<number | null>(failedTier?.level ?? null);
  const activeTierLevel = activeTier?.level ?? null;

  useEffect(() => {
    const newlyAscending =
      ascendingLevel !== null && ascendingLevel !== prevAscendingRef.current;
    const climbed = newlyAscending || completedCount > prevCompletedRef.current;

    prevAscendingRef.current = ascendingLevel;
    prevCompletedRef.current = completedCount;

    if (climbed) {
      const sealed =
        ascendingLevel !== null
          ? ascendingLevel
          : activeTierLevel !== null
            ? activeTierLevel - 1
            : highestVisibleLevel;
      setClimbBurstKey((k) => k + 1);
      setIsClimbing(true);
      setStampedLevel(sealed);
      const t = window.setTimeout(() => {
        setIsClimbing(false);
      }, 540);
      return () => window.clearTimeout(t);
    }
  }, [ascendingLevel, completedCount, activeTierLevel, highestVisibleLevel]);

  useEffect(() => {
    const currentFailed = failedTier?.level ?? null;
    if (currentFailed !== null && currentFailed !== prevFailedLevelRef.current) {
      setFailBurstKey((k) => k + 1);
      setIsTowerCrashing(true);
      const t = window.setTimeout(() => setIsTowerCrashing(false), 520);
      prevFailedLevelRef.current = currentFailed;
      return () => window.clearTimeout(t);
    }
    if (currentFailed === null) {
      prevFailedLevelRef.current = null;
    }
  }, [failedTier?.level]);

  // Climber palette reflects active team in Versus, seat color in Survival, or theme accent in Solo
  const climberPaletteOverrides: Record<string, string> = isVersus
    ? activeTeam === 'red'
      ? { t: '#F2ACA6', c: '#D87872', l: '#FCE6A6', v: '#8E4340' }
      : { t: '#77D8D5', c: '#39B9D0', l: '#FCE6A6', v: '#237A91' }
    : isSurvival && activePlayerColor
      ? { t: activePlayerColor, c: activePlayerColor, l: '#FCE6A6', v: '#2A3759' }
      : theme.climberOverrides;

  const climberFrames = celebrateSummit
    ? CLIMBER_VICTORY_FRAMES
    : isTowerCrashing || Boolean(failedTier)
      ? CLIMBER_STUMBLE_FRAMES
      : isClimbing
        ? CLIMBER_LEAP_FRAMES
        : isUrgent
          ? CLIMBER_URGENT_FRAMES
          : CLIMBER_IDLE_FRAMES;

  const climberAnimClass = celebrateSummit
    ? 'animate-px-climber-victory'
    : isTowerCrashing
      ? 'animate-px-climber-stumble'
      : isClimbing
        ? 'animate-px-climber-leap'
        : isUrgent
          ? 'animate-px-climber-urgent'
          : 'animate-px-float';

  // Shared climber target resolution so the climber NEVER drops to the base
  // during the post-answer transition window (when floor N is completed and
  // floor N+1 is about to become active).
  const orderedTopDown = [...tiers].sort((a, b) => b.level - a.level);
  const activeSlotIndex = orderedTopDown.findIndex((t) => t.status === 'active');
  const failedSlotIndex = orderedTopDown.findIndex((t) => t.status === 'failed');
  const highestCompletedSlotIndex = orderedTopDown.findIndex(
    (t) => t.status === 'completed'
  );
  const ascendingTargetSlotIndex =
    ascendingLevel !== null
      ? (() => {
          const nextIdx = orderedTopDown.findIndex(
            (t) => t.level === ascendingLevel + 1
          );
          if (nextIdx >= 0) return nextIdx;
          const sameIdx = orderedTopDown.findIndex(
            (t) => t.level === ascendingLevel
          );
          return sameIdx >= 0 ? Math.max(0, sameIdx - 1) : -1;
        })()
      : -1;

  const climberSlotIndex = celebrateSummit
    ? 0
    : ascendingTargetSlotIndex >= 0
      ? ascendingTargetSlotIndex
      : activeSlotIndex >= 0
        ? activeSlotIndex
        : failedSlotIndex >= 0
          ? failedSlotIndex
          : highestCompletedSlotIndex >= 0
            ? highestCompletedSlotIndex
            : Math.max(0, orderedTopDown.length - 1);

  const climberTargetLevel = orderedTopDown[climberSlotIndex]?.level ?? null;

  /* ---------------- COMPACT MOBILE HORIZONTAL THEMED TOWER BAR ---------------- */
  if (variant === 'horizontal') {
    const ordered = [...tiers].sort((a, b) => a.level - b.level);

    return (
      <div
        data-testid="tower-horizontal"
        data-tower-theme={theme.id}
        data-tower-arch={theme.architecture}
        aria-label={
          isVersus
            ? `Duelo compartido: ${completedCount} pisos superados`
            : isSurvival
              ? `Supervivencia: ${completedCount} pisos superados en la torre actual`
              : isInfinite
                ? `Progreso infinito: ${completedCount} pisos superados`
                : `Progreso de la torre: ${completedCount} de 7 niveles completados`
        }
        className={`rpg-panel-dark relative w-full px-3 py-2.5 overflow-hidden ${
          isTowerCrashing
            ? 'animate-px-tower-crash'
            : isUrgent
              ? 'animate-px-tower-tension border-[#D87872]'
              : ''
        }`}
      >
        <div className="mb-2 flex items-center justify-between text-xs">
          <span
            className="font-pixel-body text-xs font-bold tracking-[0.12em] uppercase px-text-shadow truncate"
            style={{ color: isUrgent ? '#F2ACA6' : palette.accentHighlight }}
          >
            {theme.towerTitle}
          </span>
          <span
            className="font-pixel-hud text-lg leading-none shrink-0"
            style={{ color: palette.accentText }}
          >
            {isInfinite ? `${completedCount} SUPERADOS` : `${completedCount}/7`}
          </span>
        </div>

        <div className="relative grid grid-cols-7 gap-1.5 pt-2">
          {ordered.map((tier) => {
            const isActive = tier.status === 'active';
            const isCompleted = tier.status === 'completed';
            const isFailed = tier.status === 'failed';
            const isExtremeFloor = isInfinite && tier.level >= 10;
            const isJustStamped = stampedLevel === tier.level && isCompleted;
            const tierTeam = isActive ? (tier.team ?? activeTeam) : tier.team;

            let borderHex = '#394D70';
            let bgHex = '#101426';
            let textHex = '#A6B4CC';
            let roofHex = '#394D70';

            if (isCompleted) {
              if (tierTeam === 'red') {
                bgHex = '#3C1C28';
                borderHex = '#D87872';
                textHex = '#F2ACA6';
                roofHex = '#D87872';
              } else if (tierTeam === 'blue') {
                bgHex = '#17324C';
                borderHex = '#39B9D0';
                textHex = '#77D8D5';
                roofHex = '#39B9D0';
              } else {
                bgHex = palette.chamberCompletedBg;
                borderHex = palette.borderCompleted;
                textHex = '#FFFDF7';
                roofHex = palette.roofHi;
              }
            } else if (isActive) {
              if (isUrgent) {
                bgHex = '#471F2C';
                borderHex = '#F2ACA6';
                textHex = '#FFFDF7';
                roofHex = '#D87872';
              } else if (tierTeam === 'red') {
                bgHex = '#471F2C';
                borderHex = '#F2ACA6';
                textHex = '#FFFDF7';
                roofHex = '#F2ACA6';
              } else if (tierTeam === 'blue') {
                bgHex = '#1D3B59';
                borderHex = '#77D8D5';
                textHex = '#FFFDF7';
                roofHex = '#77D8D5';
              } else {
                bgHex = isExtremeFloor ? '#35233E' : palette.chamberActiveBg;
                borderHex = isExtremeFloor ? '#F0C66A' : palette.borderActive;
                textHex = '#FFFDF7';
                roofHex = isExtremeFloor ? '#F0C66A' : palette.accentHighlight;
              }
            } else if (isFailed) {
              bgHex = '#3A1B24';
              borderHex = '#D87872';
              textHex = '#F2ACA6';
              roofHex = '#D87872';
            }

            return (
              <div
                key={tier.level}
                title={`${isInfinite ? 'Piso' : 'Nivel'} ${tier.level} — ${getStatusLabel(tier.status)}${tier.answer ? `: ${tier.answer}` : ''}`}
                aria-label={`${isInfinite ? 'Piso' : 'Nivel'} ${tier.level}: ${getStatusLabel(tier.status)}`}
                className={`relative flex flex-col items-center ${
                  isJustStamped ? 'animate-px-floor-stamp' : ''
                }`}
              >
                {/* Jumping mini-climber marker perched over the active or ascending mobile floor */}
                {tier.level === climberTargetLevel && (
                  <div
                    key={`m-climber-${climbBurstKey}`}
                    aria-hidden="true"
                    className={`pointer-events-none absolute -top-3.5 left-1/2 -translate-x-1/2 z-20 ${climberAnimClass}`}
                  >
                    <PixelSprite
                      frames={climberFrames}
                      size={16}
                      fps={isClimbing || isUrgent ? 7 : 4}
                      paletteOverrides={climberPaletteOverrides}
                    />
                  </div>
                )}

                {/* Mini pixel spark burst on mobile climb */}
                {tier.level === climberTargetLevel && isClimbing && (
                  <div
                    key={`m-sparks-${climbBurstKey}`}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1 left-1/2 z-30"
                  >
                    {CLIMB_SPARKS.slice(0, 5).map((sp, i) => (
                      <span
                        key={i}
                        className="animate-px-spark absolute block"
                        style={
                          {
                            width: '3px',
                            height: '3px',
                            backgroundColor:
                              i % 2 === 0
                                ? palette.sparkPrimary
                                : palette.sparkSecondary,
                            '--sx': sp.sx,
                            '--sy': sp.sy,
                            animationDelay: sp.delay,
                          } as React.CSSProperties
                        }
                      />
                    ))}
                  </div>
                )}

                {/* Mini themed roof trim */}
                <div
                  className="h-[4px] w-full border-x border-t border-[#080B16]"
                  style={{ backgroundColor: roofHex }}
                />
                <div
                  className="flex h-8 w-full items-center justify-center border-2 font-pixel-hud text-lg leading-none"
                  style={{
                    backgroundColor: bgHex,
                    borderColor: borderHex,
                    color: textHex,
                  }}
                >
                  {isCompleted ? (
                    isVersus && tierTeam ? (
                      <span>{tierTeam === 'red' ? 'R' : 'A'}</span>
                    ) : isSurvival && tier.playerCode ? (
                      <span className="text-sm">{tier.playerCode}</span>
                    ) : (
                      <PixelIcon name="check" size={14} />
                    )
                  ) : isFailed ? (
                    <PixelIcon name="cross" size={14} />
                  ) : (
                    tier.level
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  /* ---------------- VERTICAL 16-BIT THEMED MONUMENT ---------------- */
  const climberTopOffsetPx = climberSlotIndex * FLOOR_STRIDE_PX + 10;

  return (
    <aside
      data-testid="tower-vertical"
      data-tower-theme={theme.id}
      data-tower-arch={theme.architecture}
      aria-label={
        isInfinite
          ? `Torre ${theme.towerTitle}: ${completedCount} pisos superados`
          : `Torre ${theme.towerTitle} de siete niveles: ${completedCount} de 7 completados`
      }
      className={`relative flex w-full flex-col items-center justify-center select-none py-1 ${
        isTowerCrashing
          ? 'animate-px-tower-crash'
          : isUrgent
            ? 'animate-px-tower-tension'
            : ''
      }`}
    >
      {/* Thematic Ambient Pixel Weather */}
      <TowerWeatherLayer
        weather={theme.weather}
        colors={theme.weatherColors}
        isUrgent={isUrgent}
      />

      {/* Epic Summit Beacon & Pixel Fireworks on Victory or Extreme Zone */}
      {(celebrateSummit || isExtremeZone) && (
        <div
          aria-hidden="true"
          className="animate-summit-beam pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 h-28 w-12 border-x-2 z-0"
          style={{
            borderColor: celebrateSummit ? palette.beaconColor : '#D87872',
            backgroundColor: celebrateSummit
              ? `${palette.beaconColor}33`
              : 'rgba(114, 84, 165, 0.25)',
          }}
        />
      )}

      {celebrateSummit && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-4 inset-x-0 h-24 z-30"
        >
          {SUMMIT_FIREWORKS.map((fw, idx) => (
            <span
              key={idx}
              className="animate-px-firework absolute block"
              style={
                {
                  left: fw.left,
                  top: fw.top,
                  width: `${fw.size}px`,
                  height: `${fw.size}px`,
                  backgroundColor:
                    idx % 2 === 0
                      ? palette.sparkPrimary
                      : palette.sparkSecondary,
                  boxShadow: '0 0 0 1px #080B16',
                  animationDelay: fw.delay,
                  '--fx': fw.fx,
                  '--fy': fw.fy,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* Themed Summit Finial & Monument Crest */}
      <div className="relative z-10 flex flex-col items-center">
        <div className="mb-1 flex items-center gap-1.5">
          {celebrateSummit && (
            <PixelIcon name="spark" size={14} className="animate-px-float" />
          )}
          <span
            className="font-pixel-body text-xs font-bold tracking-[0.14em] uppercase px-text-shadow"
            style={{
              color: celebrateSummit
                ? '#FCE6A6'
                : isUrgent
                  ? '#F2ACA6'
                  : isExtremeZone
                    ? '#F2ACA6'
                    : palette.accentHighlight,
            }}
          >
            {celebrateSummit
              ? '¡CIMA!'
              : isExtremeZone
                ? 'EXTREMO'
                : theme.towerTitle}
          </span>
          {celebrateSummit && (
            <PixelIcon name="spark" size={14} className="animate-px-float" />
          )}
        </div>

        <div className="flex items-center justify-center">
          <PixelSprite
            frames={finialFrames}
            size={48}
            fps={celebrateSummit ? 6 : isUrgent ? 5 : 2}
            paletteOverrides={theme.finialOverrides}
          />
        </div>
      </div>

      {/* Seven Architectural Tower Floors (Top -> Base) */}
      <div
        className={`relative z-10 -mt-[2px] flex w-full flex-col items-center gap-[5px] ${
          showcase ? 'max-w-[236px]' : 'max-w-[218px]'
        }`}
      >
        {/* Central Core Spine Pillar + Rising Climb Energy Surge */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-2 left-1/2 -translate-x-1/2 w-3.5 overflow-hidden border-x-2 border-[#080B16]"
          style={{ backgroundColor: palette.pillarCore }}
        >
          {isClimbing && (
            <div
              key={`spine-surge-${climbBurstKey}`}
              className="animate-px-spine-surge h-full w-full"
              style={{
                background: `linear-gradient(180deg, transparent 0%, ${palette.sparkPrimary} 50%, transparent 100%)`,
              }}
            />
          )}
        </div>

        {/* Dynamic Jumping Pixel Climber Avatar Positioned Continuously Along the Tower */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-7 z-30"
          style={{
            top: 0,
            transform: `translate3d(0, ${climberTopOffsetPx}px, 0)`,
            transition: 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <div
            key={`climber-action-${climbBurstKey}-${failBurstKey}`}
            className={climberAnimClass}
          >
            <PixelSprite
              frames={climberFrames}
              size={24}
              fps={isClimbing || isUrgent || celebrateSummit ? 7 : 3}
              paletteOverrides={climberPaletteOverrides}
            />
          </div>

          {/* Pixel Spark Explosion Emitted Around the Climber on Every Floor Ascent */}
          {isClimbing && (
            <div
              key={`climber-sparks-${climbBurstKey}`}
              className="pointer-events-none absolute left-3 top-3"
            >
              {CLIMB_SPARKS.map((sp, i) => (
                <span
                  key={i}
                  className="animate-px-spark absolute block"
                  style={
                    {
                      width: `${sp.size}px`,
                      height: `${sp.size}px`,
                      backgroundColor:
                        i % 2 === 0
                          ? palette.sparkPrimary
                          : palette.sparkSecondary,
                      boxShadow: '0 0 0 1px #080B16',
                      animationDelay: sp.delay,
                      '--sx': sp.sx,
                      '--sy': sp.sy,
                    } as React.CSSProperties
                  }
                />
              ))}
            </div>
          )}

          {/* Crimson/Ash Failure Puffs When Floor Fails */}
          {isTowerCrashing && (
            <div
              key={`fail-puffs-${failBurstKey}`}
              className="pointer-events-none absolute left-3 top-3"
            >
              {FAIL_PUFFS.map((puff, i) => (
                <span
                  key={i}
                  className="animate-px-fail-puff absolute block"
                  style={
                    {
                      width: `${puff.size}px`,
                      height: `${puff.size}px`,
                      backgroundColor: i % 2 === 0 ? '#D87872' : '#A6B4CC',
                      boxShadow: '0 0 0 1px #080B16',
                      animationDelay: puff.delay,
                      '--sx': puff.sx,
                      '--sy': puff.sy,
                    } as React.CSSProperties
                  }
                />
              ))}
            </div>
          )}
        </div>

        {orderedTopDown.map((tier, slotIdx) => {
          const isActive = tier.status === 'active';
          const isCompleted = tier.status === 'completed';
          const isFailed = tier.status === 'failed';
          const isExtremeFloor = isInfinite && tier.level >= 10;
          const isJustStamped = stampedLevel === tier.level && isCompleted;
          const tierTeam = isActive ? (tier.team ?? activeTeam) : tier.team;
          const widthPct =
            SLOT_WIDTH_PERCENTS[slotIdx] ??
            SLOT_WIDTH_PERCENTS[SLOT_WIDTH_PERCENTS.length - 1];

          let chamberBg: string = palette.chamberLockedBg;
          let chamberBorder: string = PIXEL_PALETTE.ink;
          let chamberInsetHi: string = '#202B49';
          let chamberInsetLow: string = PIXEL_PALETTE.ink;
          let numColor: string = '#A6B4CC';
          let activeLabelColor: string = palette.accentText;
          let windowDotColor: string = '#202B49';

          if (isCompleted) {
            if (tierTeam === 'red') {
              chamberBg = '#381B27';
              chamberInsetHi = '#D87872';
              numColor = '#F2ACA6';
              windowDotColor = '#D87872';
            } else if (tierTeam === 'blue') {
              chamberBg = '#152E47';
              chamberInsetHi = '#39B9D0';
              numColor = '#77D8D5';
              windowDotColor = '#39B9D0';
            } else {
              chamberBg = palette.chamberCompletedBg;
              chamberInsetHi = palette.borderCompleted;
              numColor = palette.accentHighlight;
              windowDotColor = palette.accentHighlight;
            }
          } else if (isActive) {
            if (isUrgent) {
              chamberBg = '#421C29';
              chamberBorder = '#F2ACA6';
              chamberInsetHi = '#D87872';
              chamberInsetLow = '#8E4340';
              numColor = '#FCE6A6';
              activeLabelColor = '#F2ACA6';
              windowDotColor = '#D87872';
            } else if (tierTeam === 'red') {
              chamberBg = '#421E2C';
              chamberBorder = '#D87872';
              chamberInsetHi = '#F2ACA6';
              chamberInsetLow = '#8E4340';
              numColor = '#F2ACA6';
              activeLabelColor = '#F2ACA6';
              windowDotColor = '#F2ACA6';
            } else if (tierTeam === 'blue') {
              chamberBg = '#1A334D';
              chamberBorder = '#39B9D0';
              chamberInsetHi = '#77D8D5';
              chamberInsetLow = '#237A91';
              numColor = '#77D8D5';
              activeLabelColor = '#77D8D5';
              windowDotColor = '#77D8D5';
            } else if (isExtremeFloor) {
              chamberBg = '#362038';
              chamberBorder = '#F0C66A';
              chamberInsetHi = '#F0C66A';
              chamberInsetLow = '#8E4340';
              numColor = '#FCE6A6';
              activeLabelColor = '#FCE6A6';
              windowDotColor = '#F0C66A';
            } else {
              chamberBg = palette.chamberActiveBg;
              chamberBorder = palette.borderActive;
              chamberInsetHi = palette.accentHighlight;
              chamberInsetLow = palette.roofShadow;
              numColor = palette.accentHighlight;
              activeLabelColor = palette.accentText;
              windowDotColor = palette.accentHighlight;
            }
          } else if (isFailed) {
            chamberBg = '#331822';
            chamberBorder = '#D87872';
            chamberInsetHi = '#8E4340';
            numColor = '#F2ACA6';
            windowDotColor = '#D87872';
          }

          return (
            <div
              key={tier.level}
              style={{
                width: `${widthPct}%`,
                animationDelay: celebrateSummit ? `${(6 - slotIdx) * 90}ms` : undefined,
              }}
              data-tier-level={tier.level}
              data-tier-status={tier.status}
              aria-label={`${isInfinite ? 'Piso' : 'Nivel'} ${tier.level}: ${getStatusLabel(tier.status)}${tier.answer ? `, ${tier.answer}` : ''}`}
              className={`relative z-10 flex flex-col items-center ${
                isJustStamped
                  ? 'animate-px-floor-stamp'
                  : celebrateSummit && isCompleted
                    ? 'animate-px-cascade'
                    : ''
              }`}
            >
              {/* Themed Pixel Architectural Cornice */}
              <ArchitectureRoofBar
                architecture={theme.architecture}
                status={tier.status}
                isExtreme={isExtremeFloor}
                isUrgent={isActive && isUrgent}
                team={tierTeam}
                palette={palette}
              />

              {/* Floor Chamber */}
              <div
                className="relative flex h-9 w-full items-center justify-between border-2 px-2 overflow-hidden"
                style={{
                  backgroundColor: chamberBg,
                  borderColor: chamberBorder,
                  boxShadow: `inset 2px 0 0 ${chamberInsetHi}, inset -2px 0 0 ${chamberInsetLow}`,
                }}
              >
                {/* Pixel fracture overlay when a floor has failed */}
                {isFailed && (
                  <svg
                    viewBox="0 0 40 12"
                    preserveAspectRatio="none"
                    shapeRendering="crispEdges"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full opacity-45"
                  >
                    <rect x="11" y="0" width="1" height="4" fill="#080B16" />
                    <rect x="12" y="4" width="2" height="2" fill="#080B16" />
                    <rect x="14" y="6" width="1" height="4" fill="#080B16" />
                    <rect x="28" y="2" width="1" height="3" fill="#080B16" />
                    <rect x="27" y="5" width="2" height="3" fill="#080B16" />
                  </svg>
                )}

                {/* Floor Number */}
                <span
                  className="font-pixel-hud text-xl leading-none shrink-0 relative z-10"
                  style={{ color: numColor }}
                >
                  {formatFloorNum(tier.level)}
                </span>

                {/* Central Thematic Window / Answer Plate */}
                <div className="mx-1.5 flex flex-1 items-center justify-center overflow-hidden relative z-10">
                  {isCompleted && tier.answer ? (
                    <span className="truncate font-pixel-body text-xs font-semibold text-[#FFFDF7]">
                      {tier.answer}
                    </span>
                  ) : isActive ? (
                    <span
                      className="font-pixel-hud text-base leading-none tracking-[0.12em] uppercase"
                      style={{ color: activeLabelColor }}
                    >
                      {showcase
                        ? `PISO ${tier.level}`
                        : isUrgent
                          ? '¡RÁPIDO!'
                          : isVersus && tierTeam
                            ? tierTeam === 'red'
                              ? 'ROJO'
                              : 'AZUL'
                            : 'ACTIVO'}
                    </span>
                  ) : isFailed ? (
                    <span className="font-pixel-hud text-base leading-none tracking-[0.12em] text-[#F2ACA6] uppercase">
                      CAÍDO
                    </span>
                  ) : (
                    /* Architecture-specific locked window motif */
                    <div className="flex items-center gap-1" aria-hidden="true">
                      {theme.architecture === 'pirate-mast' ? (
                        <>
                          <span className="block h-2.5 w-2.5 border border-[#080B16]" style={{ backgroundColor: windowDotColor }} />
                          <span className="block h-2.5 w-2.5 border border-[#080B16]" style={{ backgroundColor: windowDotColor }} />
                        </>
                      ) : theme.architecture === 'cyber-spire' ? (
                        <span className="block h-1.5 w-8 border border-[#080B16]" style={{ backgroundColor: windowDotColor }} />
                      ) : theme.architecture === 'fortress-wall' ? (
                        <>
                          <span className="block h-3 w-1 border border-[#080B16]" style={{ backgroundColor: windowDotColor }} />
                          <span className="block h-3 w-1 border border-[#080B16]" style={{ backgroundColor: windowDotColor }} />
                          <span className="block h-3 w-1 border border-[#080B16]" style={{ backgroundColor: windowDotColor }} />
                        </>
                      ) : (
                        <>
                          <span className="block h-2.5 w-2 border border-[#080B16]" style={{ backgroundColor: windowDotColor }} />
                          <span className="block h-2.5 w-2 border border-[#080B16]" style={{ backgroundColor: windowDotColor }} />
                          <span className="block h-2.5 w-2 border border-[#080B16]" style={{ backgroundColor: windowDotColor }} />
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Status Pixel Seal */}
                <span className="flex shrink-0 items-center justify-center relative z-10">
                  {isCompleted ? (
                    isVersus && tierTeam ? (
                      <span
                        className={`font-pixel-hud text-base font-bold leading-none ${
                          tierTeam === 'red' ? 'text-[#F2ACA6]' : 'text-[#77D8D5]'
                        }`}
                      >
                        {tierTeam === 'red' ? 'R' : 'A'}
                      </span>
                    ) : isSurvival && tier.playerCode ? (
                      <span className="font-pixel-hud text-sm font-bold leading-none text-[#7FB5A4]">
                        {tier.playerCode}
                      </span>
                    ) : (
                      <PixelIcon name="check" size={14} />
                    )
                  ) : isFailed ? (
                    <PixelIcon name="cross" size={14} />
                  ) : isActive ? (
                    <PixelIcon
                      name={isUrgent || isExtremeFloor ? 'flame' : 'spark'}
                      size={14}
                      className="animate-px-float"
                    />
                  ) : (
                    <PixelIcon name="lock" size={12} />
                  )}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Themed Architectural Base Pedestal */}
      <div
        className={`relative z-10 -mt-[1px] flex w-full flex-col items-center ${
          showcase ? 'max-w-[244px]' : 'max-w-[224px]'
        }`}
      >
        <ArchitecturePedestal
          architecture={theme.architecture}
          palette={palette}
          showcase={showcase}
        />

        {!showcase && (
          <div className="rpg-inset mt-2 w-full px-2.5 py-1 text-center">
            <p className="font-pixel-hud text-lg leading-tight text-[#FFFDF7]">
              {isInfinite
                ? bestInfiniteFloor > 0
                  ? `${completedCount} PISOS · RÉCORD P${bestInfiniteFloor}`
                  : `${completedCount} ${completedCount === 1 ? 'PISO' : 'PISOS'}`
                : `${completedCount} / 7 NIVELES`}
            </p>
          </div>
        )}
      </div>
    </aside>
  );
};
