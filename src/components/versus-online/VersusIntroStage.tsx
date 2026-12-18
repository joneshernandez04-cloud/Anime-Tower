import React, { useMemo } from 'react';
import type { VersusPlayerPublicState } from '../../game/roomTypes';
import { SURVIVAL_SEAT_META } from '../../game/survivalEngine';
import type { TowerId } from '../../game/towerIds';
import type { TopicDefinition } from '../../game/types';
import { TowerCinematicIntro } from '../tower/TowerCinematicIntro';
import type { TowerSceneParticipant } from '../tower/TowerScene';

export interface VersusIntroStageProps {
  topic: TopicDefinition;
  /** Shared tower selected in the Versus Online lobby */
  towerId?: TowerId | null;
  players: ReadonlyArray<
    Pick<VersusPlayerPublicState, 'id' | 'slot' | 'name' | 'avatarId'>
  >;
  localPlayerId: string | null;
  introEndsAt: number | null;
  clockOffsetMs?: number;
  isReconnecting?: boolean;
}

const noopComplete = () => {};

/**
 * Versus Online synchronized cinematic intro (Lote T2.1):
 * - Reuses the exact shared 5-state `TowerCinematicIntro` (0.5s full -> 1.0s fade-in + 2.0s hold -> zoom -> ¡COMIENCEN!).
 * - Driven strictly by server-authoritative `introEndsAt` + `clockOffsetMs` so all 2–4 clients stay synchronized.
 * - Never transitions to Round 1 on its own; awaits the server's `round_open` broadcast.
 */
export const VersusIntroStage: React.FC<VersusIntroStageProps> = ({
  topic,
  towerId = null,
  players,
  localPlayerId,
  introEndsAt,
  clockOffsetMs = 0,
  isReconnecting = false,
}) => {
  const participants: TowerSceneParticipant[] = useMemo(
    () =>
      [...players]
        .sort((a, b) => a.slot - b.slot)
        .map((player) => {
          const seatMeta =
            SURVIVAL_SEAT_META[player.slot] ?? SURVIVAL_SEAT_META[0];
          return {
            id: player.id,
            name: player.name,
            avatarId: player.avatarId,
            floor: 1,
            ascendingFromFloor: null,
            ascentTriggerKey: 0,
            eliminated: false,
            isLocal: player.id === localPlayerId,
            accentHex: seatMeta.borderHex,
          };
        }),
    [players, localPlayerId]
  );

  return (
    <div data-testid="versus-intro-stage" className="relative h-[100dvh] w-full">
      {isReconnecting && (
        <div
          role="status"
          data-testid="versus-intro-reconnecting"
          className="pointer-events-none absolute inset-x-0 top-4 z-50 mx-auto w-full max-w-xl border-2 border-[#D99B26] bg-[#302412]/95 px-4 py-2 text-center font-pixel-body text-sm text-[#F0C66A]"
        >
          Reconectando con la sala...
        </div>
      )}

      <TowerCinematicIntro
        topicId={topic.id}
        towerId={towerId}
        mode="infinite"
        modeLabel={`Versus Online · ${players.length} Jugadores`}
        participants={participants}
        syncEndsAtMs={introEndsAt}
        clockOffsetMs={clockOffsetMs}
        onComplete={noopComplete}
      />
    </div>
  );
};
