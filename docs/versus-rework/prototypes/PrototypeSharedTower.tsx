import React from 'react';
import { AvatarSprite } from '../../../src/components/AvatarSprite';
import {
  FLOOR_CHAMBER_WIDTHS_PX,
  getVerticalFloorFeetY,
  TOWER_STACK_WIDTH_PX,
  TowerVisual,
  type TowerTierInfo,
} from '../../../src/components/TowerVisual';
import { SURVIVAL_SEAT_META } from '../../../src/game/survivalEngine';
import type { SurvivalSeatSlot } from '../../../src/game/types';

export interface PrototypePlayer {
  id: string;
  slot: SurvivalSeatSlot;
  name: string;
  shortTag: string;
  avatarId: string;
  currentFloor: number;
  score: number;
  status: 'accepted' | 'responding' | 'eliminated';
  isLocal?: boolean;
}

export const PROTOTYPE_PLAYERS: PrototypePlayer[] = [
  {
    id: 'p1',
    slot: 0,
    name: 'HostNaruto',
    shortTag: 'TÚ',
    avatarId: 'naruto_uzumaki',
    currentFloor: 3,
    score: 2150,
    status: 'accepted',
    isLocal: true,
  },
  {
    id: 'p2',
    slot: 1,
    name: 'SasukePro',
    shortTag: 'J2',
    avatarId: 'sasuke_uchiha',
    currentFloor: 3,
    score: 1940,
    status: 'responding',
  },
  {
    id: 'p3',
    slot: 2,
    name: 'GokuSSJ',
    shortTag: 'J3',
    avatarId: 'goku_saiyan',
    currentFloor: 3,
    score: 1880,
    status: 'responding',
  },
  {
    id: 'p4',
    slot: 3,
    name: 'LuffyD',
    shortTag: 'J4',
    avatarId: 'luffy_strawhat',
    currentFloor: 2,
    score: 920,
    status: 'eliminated',
  },
];

export const PROTOTYPE_SEALED_ITEMS = [
  { level: 1, canonicalName: 'Naruto Uzumaki' },
  { level: 1, canonicalName: 'Sasuke Uchiha' },
  { level: 2, canonicalName: 'Kakashi Hatake' },
  { level: 2, canonicalName: 'Itachi Uchiha' },
];

export const PROTOTYPE_TIERS: TowerTierInfo[] = [
  { level: 1, status: 'completed' },
  { level: 2, status: 'completed' },
  { level: 3, status: 'active' },
  { level: 4, status: 'locked' },
  { level: 5, status: 'locked' },
  { level: 6, status: 'locked' },
  { level: 7, status: 'locked' },
];

function getLaneOffsetPx(
  playerIdx: number,
  totalOnFloor: number,
  chamberWidthPx: number
): number {
  const usableHalf = Math.max(44, Math.round(chamberWidthPx * 0.36));
  if (totalOnFloor <= 1) return 0;
  if (totalOnFloor === 2) return playerIdx === 0 ? -24 : 24;
  if (totalOnFloor === 3) return [-38, 0, 38][playerIdx] ?? 0;
  const step = (usableHalf * 2) / 3;
  return Math.round(-usableHalf + playerIdx * step);
}

interface PrototypeTowerProps {
  variant: 'vertical' | 'horizontal';
  players?: readonly PrototypePlayer[];
  currentFloor?: number;
}

/**
 * Wraps the authentic Infinite Mode `TowerVisual` with a non-overlapping
 * multi-avatar overlay positioned on the exact terrace coordinates (`getVerticalFloorFeetY`).
 */
export const PrototypeAuthenticMultiTower: React.FC<PrototypeTowerProps> = ({
  variant,
  players = PROTOTYPE_PLAYERS,
  currentFloor = 3,
}) => {
  if (variant === 'horizontal') {
    return (
      <div className="flex flex-col gap-2">
        <TowerVisual
          tiers={PROTOTYPE_TIERS}
          variant="horizontal"
          gameMode="infinite"
          topicId="naruto"
          activeAvatarId="naruto_uzumaki"
          totalCompletedCount={currentFloor - 1}
        />
        {/* Compact multi-player floor indicators right under the authentic horizontal tower */}
        <div className="rpg-inset flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5">
          {players.map((p) => {
            const seat = SURVIVAL_SEAT_META[p.slot];
            return (
              <div
                key={p.id}
                className="flex items-center gap-1.5 text-xs font-pixel-hud"
              >
                <span
                  className="inline-block h-2.5 w-2.5 border border-[#080B16]"
                  style={{ backgroundColor: seat.borderHex }}
                />
                <span className="text-[#FFFDF7]">{p.shortTag}</span>
                <span className="text-[#A6B4CC]">P{p.currentFloor}</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Group players by floor to compute clean horizontal lane offsets within the authentic terrace width
  const sorted = [...players].sort((a, b) => a.slot - b.slot);
  const byFloor = new Map<number, PrototypePlayer[]>();
  for (const p of sorted) {
    const list = byFloor.get(p.currentFloor) ?? [];
    list.push(p);
    byFloor.set(p.currentFloor, list);
  }

  // Matches TowerVisual vertical container padding + title block height
  const TITLE_BLOCK_OFFSET_PX = 54;

  return (
    <div
      className="relative inline-flex justify-center"
      style={{ width: `${TOWER_STACK_WIDTH_PX + 16}px` }}
    >
      <TowerVisual
        tiers={PROTOTYPE_TIERS}
        variant="vertical"
        gameMode="infinite"
        topicId="naruto"
        activeAvatarId="naruto_uzumaki"
        totalCompletedCount={currentFloor - 1}
        showcase
      />

      {/* Multi-Avatar Overlay anchored to the authentic TowerVisual terraces */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-30 flex justify-center"
      >
        <div
          className="relative"
          style={{ width: `${TOWER_STACK_WIDTH_PX}px`, height: '480px' }}
        >
          {sorted.map((player) => {
            const slotIdx = Math.max(0, Math.min(6, 7 - player.currentFloor));
            const feetY = TITLE_BLOCK_OFFSET_PX + getVerticalFloorFeetY(slotIdx);
            const chamberW = FLOOR_CHAMBER_WIDTHS_PX[slotIdx] ?? 188;
            const floorGroup = byFloor.get(player.currentFloor) ?? [player];
            const idxInFloor = floorGroup.findIndex((x) => x.id === player.id);
            const offsetX = getLaneOffsetPx(idxInFloor, floorGroup.length, chamberW);
            const seat = SURVIVAL_SEAT_META[player.slot];
            const isElim = player.status === 'eliminated';

            return (
              <div
                key={player.id}
                className="absolute flex flex-col items-center"
                style={{
                  left: `${TOWER_STACK_WIDTH_PX / 2 + offsetX}px`,
                  top: `${feetY}px`,
                  transform: 'translate(-50%, -100%)',
                }}
              >
                <span
                  className="mb-[1px] border border-[#080B16] px-1 font-pixel-hud text-[10px] leading-none text-[#101426]"
                  style={{
                    backgroundColor: isElim ? '#B43D45' : seat.borderHex,
                    color: isElim ? '#FFFDF7' : '#101426',
                  }}
                >
                  {player.shortTag}
                </span>
                <AvatarSprite
                  avatarId={player.avatarId}
                  animation={isElim ? 'defeat' : 'idle'}
                  size={30}
                  trimHeadroom
                />
                <span
                  className="block h-[3px] w-4 bg-[#080B16]/60"
                  style={{ marginTop: '-2px' }}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
