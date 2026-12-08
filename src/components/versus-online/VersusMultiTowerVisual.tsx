import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  VersusMatchPhase,
  VersusPlayerPublicState,
} from '../../game/roomTypes';
import { SURVIVAL_SEAT_META } from '../../game/survivalEngine';
import type { TowerId } from '../../game/towerIds';
import { getTowerTheme } from '../../pixel/towerThemes';
import { TowerScene, type TowerSceneParticipant } from '../tower/TowerScene';

export interface VersusMultiTowerVisualProps {
  topicId: string;
  /** Shared tower selected for the online room */
  towerId?: TowerId | null;
  currentFloor: number;
  roundId: number;
  matchPhase: VersusMatchPhase;
  players: readonly VersusPlayerPublicState[];
  localPlayerId: string | null;
  advancedPlayerIds: readonly string[];
  isSuddenDeath: boolean;
  /** 'stage' = full-bleed background scene (default in Arena); 'embedded' = standalone card */
  variant?: 'stage' | 'embedded';
  dimmed?: boolean;
  /** Gates round_reveal climb & newly-eliminated defeat until reveal animations complete */
  canStartAscent?: boolean;
}

/**
 * Computes non-overlapping horizontal lane percentages inside a floor platform
 * based on total participants (2, 3, or 4).
 */
export function getLaneOffsetPct(playerIndex: number, totalPlayers: number): number {
  const safeTotal = Math.max(1, Math.min(4, totalPlayers));
  if (safeTotal === 2) {
    return playerIndex === 0 ? 30 : 70;
  }
  if (safeTotal === 3) {
    return [20, 50, 80][playerIndex] ?? 50;
  }
  return [14, 38, 62, 86][playerIndex] ?? 50;
}

/**
 * Versus Online multi-player infinite tower powered by the shared `TowerScene` system (T2).
 * - Replaces the legacy independent rectangular floor stack with Diorama V2 / Compat Adapter
 *   architecture (`FLOOR_STEP = 76`, sliding infinite window, anchored shadows, Luffy 40f).
 * - Deduplicates server-authoritative ascent animations strictly by `roundId` in `round_reveal`.
 * - Eliminated players remain grounded in `defeat` animation on the floor where they fell.
 */
export const VersusMultiTowerVisual: React.FC<VersusMultiTowerVisualProps> = ({
  topicId,
  towerId = null,
  currentFloor,
  roundId,
  matchPhase,
  players,
  localPlayerId,
  advancedPlayerIds,
  isSuddenDeath,
  variant = 'embedded',
  dimmed = false,
  canStartAscent = true,
}) => {
  const theme = useMemo(() => getTowerTheme(topicId), [topicId]);
  const [climbingIds, setClimbingIds] = useState<string[]>([]);
  const animatedRoundsRef = useRef<Set<number>>(new Set());
  const climbTimerRef = useRef<number | null>(null);
  const advancedKey = advancedPlayerIds.join(',');

  // Clear timer only on unmount so repeated room:state updates in the same round never cancel cleanup
  useEffect(() => {
    return () => {
      if (climbTimerRef.current !== null) {
        window.clearTimeout(climbTimerRef.current);
        climbTimerRef.current = null;
      }
    };
  }, []);

  // Deduplicate ascent animation strictly by roundId once canStartAscent is true
  useEffect(() => {
    if (matchPhase !== 'round_reveal') {
      if (climbTimerRef.current !== null) {
        window.clearTimeout(climbTimerRef.current);
        climbTimerRef.current = null;
      }
      setClimbingIds([]);
      if (matchPhase === 'lobby' || matchPhase === 'intro') {
        animatedRoundsRef.current.clear();
      }
      return;
    }

    if (!canStartAscent) {
      return;
    }

    if (
      advancedPlayerIds.length > 0 &&
      !animatedRoundsRef.current.has(roundId)
    ) {
      animatedRoundsRef.current.add(roundId);
      setClimbingIds([...advancedPlayerIds]);
      if (climbTimerRef.current !== null) {
        window.clearTimeout(climbTimerRef.current);
      }
      climbTimerRef.current = window.setTimeout(() => {
        climbTimerRef.current = null;
        setClimbingIds([]);
      }, 1020);
    }
  }, [matchPhase, roundId, advancedKey, canStartAscent]);

  const sortedPlayers = useMemo(
    () => [...players].sort((a, b) => a.slot - b.slot),
    [players]
  );

  const climbingSet = useMemo(() => new Set(climbingIds), [climbingIds]);
  const advancedSet = useMemo(() => new Set(advancedPlayerIds), [advancedKey]);
  const holdSurvivorsAtOrigin =
    matchPhase === 'round_reveal' && !canStartAscent;

  const effectiveFocusFloor = useMemo(() => {
    if (holdSurvivorsAtOrigin && advancedPlayerIds.length > 0) {
      return Math.max(1, currentFloor - 1);
    }
    return currentFloor;
  }, [holdSurvivorsAtOrigin, advancedPlayerIds.length, currentFloor]);

  const participants: TowerSceneParticipant[] = useMemo(
    () =>
      sortedPlayers.map((player) => {
        const seatMeta = SURVIVAL_SEAT_META[player.slot] ?? SURVIVAL_SEAT_META[0];
        const isEliminated =
          player.participationState === 'eliminated' ||
          player.participationState === 'spectator';
        const isNewlyEliminatedHolding =
          holdSurvivorsAtOrigin &&
          player.participationState === 'eliminated' &&
          player.eliminatedAtRound === roundId;
        const isClimbing =
          !holdSurvivorsAtOrigin && climbingSet.has(player.id) && !isEliminated;
        const serverFloor = Math.max(1, player.currentFloor);
        const displayFloor =
          holdSurvivorsAtOrigin && advancedSet.has(player.id) && serverFloor > 1
            ? serverFloor - 1
            : serverFloor;
        return {
          id: player.id,
          name: player.name,
          avatarId: player.avatarId,
          floor: displayFloor,
          ascendingFromFloor:
            isClimbing && serverFloor > 1 ? serverFloor - 1 : null,
          ascentTriggerKey: isClimbing ? roundId : 0,
          eliminated: isEliminated && !isNewlyEliminatedHolding,
          isLocal: player.id === localPlayerId,
          accentHex: seatMeta.borderHex,
        };
      }),
    [
      sortedPlayers,
      holdSurvivorsAtOrigin,
      climbingSet,
      advancedSet,
      roundId,
      localPlayerId,
    ]
  );

  if (variant === 'stage') {
    return (
      <div
        data-testid="versus-multi-tower"
        data-current-floor={currentFloor}
        data-sudden-death={isSuddenDeath ? 'true' : 'false'}
        className="relative h-full w-full overflow-hidden"
      >
        <TowerScene
          topicId={topicId}
          towerId={towerId}
          mode="infinite"
          participants={participants}
          focusFloor={effectiveFocusFloor}
          cameraMode="zoom"
          layout="stage"
          showBackdrop
          dimmed={dimmed}
          isSuddenDeath={isSuddenDeath}
          testId="versus-online-tower-scene"
        />
      </div>
    );
  }

  return (
    <div
      data-testid="versus-multi-tower"
      data-current-floor={currentFloor}
      data-sudden-death={isSuddenDeath ? 'true' : 'false'}
      className="rpg-panel relative flex w-full flex-col overflow-hidden p-2.5 sm:p-3"
      style={{
        borderColor: isSuddenDeath ? '#E15759' : theme.palette.borderActive,
        backgroundColor: '#12182B',
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-2 border-b-2 border-[#080B16] pb-1.5">
        <span className="font-pixel-title text-[11px] sm:text-xs text-[#F0C66A] px-text-shadow">
          {isSuddenDeath ? 'TORRE · MUERTE SÚBITA' : `TORRE INFINITA · PISO ${currentFloor}`}
        </span>
        <span className="font-pixel-hud text-sm text-[#A6B4CC]">
          {sortedPlayers.filter((p) => p.participationState === 'active').length}/{sortedPlayers.length} ACTIVOS
        </span>
      </div>

      {/* Shared Monumental Infinite TowerScene (2–4 concurrent lanes, FLOOR_STEP=76, anchored shadows) */}
      <TowerScene
        topicId={topicId}
        towerId={towerId}
        mode="infinite"
        participants={participants}
        focusFloor={effectiveFocusFloor}
        cameraMode="zoom"
        layout="embedded"
        showBackdrop
        isSuddenDeath={isSuddenDeath}
        testId="versus-online-tower-scene"
        className="min-h-[420px] sm:min-h-[470px] border-2 border-[#080B16]"
      />
    </div>
  );
};
