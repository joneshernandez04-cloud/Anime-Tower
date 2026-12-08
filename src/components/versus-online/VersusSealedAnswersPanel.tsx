import React, { useLayoutEffect, useMemo, useRef } from 'react';
import type {
  VersusPlayerPublicState,
  VersusRoundRevealState,
} from '../../game/roomTypes';
import { SURVIVAL_SEAT_META } from '../../game/survivalEngine';
import { PixelIcon } from '../../pixel/PixelIcons';
import {
  buildOrderedRevealPlayerEntries,
  orderSealedGroupsDeterministically,
  type RevealTimelineSnapshot,
} from './versusRevealTimeline';

export interface VersusSealedAnswersPanelProps {
  reveal: VersusRoundRevealState;
  players: readonly VersusPlayerPublicState[];
  localPlayerId: string | null;
  /** Synchronized 3-phase timeline (Phase 1 1-by-1 reveal -> Phase 2 simultaneous strike -> Phase 3 canonical flight) */
  timeline?: RevealTimelineSnapshot | null;
  /** Returns target bounding rect of TowerSealedAnswersWidget for FLIP flight */
  getSealedTargetRect?: () => DOMRect | null;
}

/**
 * Displays the server-confirmed round reveal with strict 3-phase choreography (T3.4):
 * 1. Phase 1 (reveal): ALL participant cards (answered + SIN RESPUESTA) appear 1-by-1 and stay visible.
 * 2. Phase 2 (strike): ALL answered cards strike simultaneously once all cards are visible.
 * 3. Phase 3 (fly): canonical groups fly 1-by-1 to the right sealed panel (shared canonicalId flies together).
 *
 * Anti-regression guarantee (T3.4):
 * Once a canonical group finishes its flight (`groupIndex < timeline.completedSealedCount`),
 * its origin card(s) remain permanently hidden (`opacity: 0, visibility: hidden`) across
 * `fly`, `post_fly`, `results`, and `ascend` — NEVER snapping back to the question box!
 */
export const VersusSealedAnswersPanel: React.FC<VersusSealedAnswersPanelProps> = ({
  reveal,
  players,
  localPlayerId,
  timeline = null,
  getSealedTargetRect,
}) => {
  const playerById = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );

  const orderedGroups = useMemo(
    () => orderSealedGroupsDeterministically(reveal.sealedGroups, players),
    [reveal.sealedGroups, players]
  );

  const orderedPlayerEntries = useMemo(
    () =>
      buildOrderedRevealPlayerEntries(
        orderedGroups,
        players,
        reveal.noAnswerPlayerIds
      ),
    [orderedGroups, players, reveal.noAnswerPlayerIds]
  );

  // Per-player card refs and cached untransformed FLIP deltas (captured before Phase 3 flight)
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const flyDeltasRef = useRef<{
    roundId: number;
    deltas: Map<string, { dx: number; dy: number }>;
  }>({ roundId: 0, deltas: new Map() });

  const isProgressive = Boolean(timeline);
  const showResultsSection = !isProgressive || timeline!.stage !== 'sealing';

  // Capture untransformed FLIP deltas for all answered cards BEFORE Phase 3 flight begins
  useLayoutEffect(() => {
    if (!timeline || timeline.stage !== 'sealing') return;
    if (flyDeltasRef.current.roundId !== reveal.roundId) {
      flyDeltasRef.current = { roundId: reveal.roundId, deltas: new Map() };
    }
    if (
      timeline.sealingSubPhase === 'fly' ||
      timeline.sealingSubPhase === 'post_fly'
    ) {
      return;
    }
    const targetRect = getSealedTargetRect?.();
    if (!targetRect || targetRect.width <= 0 || targetRect.height <= 0) return;

    const targetCx = targetRect.left + targetRect.width / 2;
    const targetCy = targetRect.top + targetRect.height / 2;

    for (const entry of orderedPlayerEntries) {
      if (!entry.hasAnswer) continue;
      const el = cardRefs.current.get(entry.playerId);
      if (!el) continue;
      const srcRect = el.getBoundingClientRect();
      if (srcRect.width > 0 && srcRect.height > 0) {
        flyDeltasRef.current.deltas.set(entry.playerId, {
          dx: targetCx - (srcRect.left + srcRect.width / 2),
          dy: targetCy - (srcRect.top + srcRect.height / 2),
        });
      }
    }
  }, [
    reveal.roundId,
    orderedPlayerEntries,
    timeline?.stage,
    timeline?.sealingSubPhase,
    timeline?.revealedPlayerCount,
    getSealedTargetRect,
  ]);

  const computeFlyStyle = (
    playerId: string,
    progress: number
  ): React.CSSProperties => {
    const clamped = Math.min(1, Math.max(0, progress));
    const eased = 1 - Math.pow(1 - clamped, 3);
    const cached =
      flyDeltasRef.current.roundId === reveal.roundId
        ? flyDeltasRef.current.deltas.get(playerId)
        : undefined;
    const dx = cached?.dx ?? 180;
    const dy = cached?.dy ?? -24;
    const scale = 1 - 0.62 * eased;
    const opacity = Math.max(0.05, 1 - 0.92 * eased);
    return {
      transform: `translate3d(${(dx * eased).toFixed(1)}px, ${(dy * eased).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`,
      opacity,
      zIndex: 45,
      willChange: 'transform, opacity',
    };
  };

  const headerTitle = useMemo(() => {
    if (!timeline || timeline.stage !== 'sealing') {
      return `RESPUESTAS SELLADAS · RONDA ${reveal.roundId}`;
    }
    switch (timeline.sealingSubPhase) {
      case 'reveal':
        return `REVELANDO RESPUESTAS · RONDA ${reveal.roundId}`;
      case 'strike':
        return `TACHANDO RESPUESTAS · RONDA ${reveal.roundId}`;
      case 'fly':
      case 'post_fly':
        return `SELLANDO EN HISTORIAL · RONDA ${reveal.roundId}`;
      default:
        return `RESPUESTAS SELLADAS · RONDA ${reveal.roundId}`;
    }
  }, [timeline, reveal.roundId]);

  return (
    <section
      data-testid="versus-sealed-answers-panel"
      data-reveal-stage={timeline?.stage ?? 'static'}
      data-reveal-subphase={timeline?.sealingSubPhase ?? 'static'}
      aria-label="Revelación de respuestas selladas"
      className="rpg-panel border-[#F0C66A] bg-[#151B32]/95 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#080B16] pb-2.5">
        <div className="flex items-center gap-2">
          <PixelIcon name="check" size={18} />
          <h2 className="font-pixel-title text-xs sm:text-sm text-[#F0C66A] px-text-shadow">
            {headerTitle}
          </h2>
        </div>
        {showResultsSection && (
          <span
            data-testid="versus-reveal-summary-counts"
            className="font-pixel-hud text-sm text-[#77D8D5]"
          >
            {reveal.advancedPlayerIds.length} AVANZAN ·{' '}
            {reveal.eliminatedPlayerIds.length} ELIMINADOS
          </span>
        )}
      </div>

      {/* Progressive Per-Player Cards (kept mounted through sealing AND results so sealed answers NEVER reappear!) */}
      {isProgressive && orderedPlayerEntries.length > 0 && (
        <div
          data-testid="versus-reveal-cards-grid"
          className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2"
        >
          {orderedPlayerEntries.map((entry, playerIdx) => {
            const seatMeta =
              SURVIVAL_SEAT_META[entry.slot as 0 | 1 | 2 | 3] ??
              SURVIVAL_SEAT_META[0];
            const fails = reveal.wrongAttemptsByPlayerId[entry.playerId] ?? 0;

            const isRevealed = playerIdx < timeline!.revealedPlayerCount;
            const isCurrentlyRevealing =
              timeline!.sealingSubPhase === 'reveal' &&
              playerIdx === timeline!.activeRevealPlayerIndex;

            if (!entry.hasAnswer) {
              return (
                <div
                  key={`${reveal.roundId}:${entry.playerId}`}
                  data-testid={`reveal-player-card-${entry.playerId}`}
                  data-reveal-item-state={isRevealed ? 'no-answer' : 'hidden'}
                  aria-hidden={!isRevealed}
                  style={
                    isRevealed
                      ? undefined
                      : { opacity: 0, pointerEvents: 'none' }
                  }
                  className={`relative border-2 border-dashed p-3 transition-colors duration-200 ${
                    isCurrentlyRevealing
                      ? 'border-[#F0C66A] bg-[#2D1824] shadow-[0_0_16px_rgba(240,198,106,0.28)]'
                      : 'border-[#E15759] bg-[#2A1520]/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1 border border-[#080B16] px-2 py-0.5 font-pixel-hud text-sm text-[#101426]"
                      style={{ backgroundColor: seatMeta.borderHex }}
                    >
                      {entry.playerName}
                      {entry.playerId === localPlayerId ? ' (Tú)' : ''}
                    </span>
                    <span className="border border-[#E15759] bg-[#151B32] px-1.5 py-0.5 font-pixel-hud text-xs text-[#F2ACA6]">
                      SIN RESPUESTA
                    </span>
                  </div>
                  {fails > 0 && (
                    <p className="mt-2 font-pixel-hud text-xs text-[#F2ACA6]">
                      {fails} {fails === 1 ? 'intento fallido' : 'intentos fallidos'}
                    </p>
                  )}
                </div>
              );
            }

            const isGroupAlreadySealed =
              entry.groupIndex < timeline!.completedSealedCount;
            const isGroupFlying =
              timeline!.sealingSubPhase === 'fly' &&
              entry.groupIndex === timeline!.flyingGroupIndex &&
              !isGroupAlreadySealed;

            const isSimultaneousStriking =
              timeline!.sealingSubPhase === 'strike';
            const strikeProgress = timeline!.allStruck ||
              timeline!.sealingSubPhase === 'fly' ||
              timeline!.sealingSubPhase === 'post_fly' ||
              timeline!.stage !== 'sealing'
              ? 1
              : isSimultaneousStriking
                ? timeline!.simultaneousStrikeProgress
                : 0;

            const itemState = !isRevealed
              ? 'hidden'
              : isGroupAlreadySealed
                ? 'sealed'
                : isGroupFlying
                  ? 'flying'
                  : isSimultaneousStriking
                    ? 'striking'
                    : strikeProgress >= 1
                      ? 'struck'
                      : 'revealed';

            const cardStyle: React.CSSProperties | undefined = !isRevealed
              ? { opacity: 0, pointerEvents: 'none' }
              : isGroupAlreadySealed
                ? { opacity: 0, pointerEvents: 'none', visibility: 'hidden' }
                : isGroupFlying
                  ? computeFlyStyle(entry.playerId, timeline!.flyingGroupProgress)
                  : undefined;

            return (
              <div
                key={`${reveal.roundId}:${entry.playerId}`}
                ref={(node) => {
                  if (node) cardRefs.current.set(entry.playerId, node);
                  else cardRefs.current.delete(entry.playerId);
                }}
                data-testid={`reveal-player-card-${entry.playerId}`}
                data-canonical-id={entry.canonicalId ?? ''}
                data-group-index={entry.groupIndex}
                data-reveal-item-state={itemState}
                aria-hidden={!isRevealed || isGroupAlreadySealed}
                style={cardStyle}
                className={`relative border-2 p-3 transition-colors duration-200 ${
                  isGroupFlying || isSimultaneousStriking || isCurrentlyRevealing
                    ? 'border-[#F0C66A] bg-[#1D2847] shadow-[0_0_16px_rgba(240,198,106,0.28)]'
                    : 'border-[#39B9D0] bg-[#101426]/90'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1 border border-[#080B16] px-2 py-0.5 font-pixel-hud text-sm text-[#101426]"
                    style={{ backgroundColor: seatMeta.borderHex }}
                  >
                    {entry.playerName}
                    {entry.playerId === localPlayerId ? ' (Tú)' : ''}
                  </span>
                  {entry.groupSize > 1 && (
                    <span className="border border-[#080B16] bg-[#39B9D0] px-1.5 py-0.5 font-pixel-hud text-xs text-[#101426]">
                      ×{entry.groupSize} IGUAL
                    </span>
                  )}
                </div>

                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="relative inline-block font-pixel-title text-xs text-[#77D8D5] px-text-shadow">
                    <span>{entry.canonicalName}</span>
                    <span
                      aria-hidden="true"
                      data-testid="reveal-strikethrough-bar"
                      className="pointer-events-none absolute left-0 top-1/2 h-[3px] w-full -translate-y-1/2 origin-left bg-[#E15759]"
                      style={{
                        transform: `scaleX(${strikeProgress.toFixed(3)})`,
                        opacity: strikeProgress > 0 ? 1 : 0,
                      }}
                    />
                  </span>
                  {fails > 0 && (
                    <span className="font-pixel-hud text-xs text-[#F2ACA6]">
                      {fails} {fails === 1 ? 'intento fallido' : 'intentos fallidos'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Static Summary Cards (ONLY when rendered without progressive timeline) */}
      {!isProgressive && orderedGroups.length > 0 && (
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {orderedGroups.map((group) => (
            <div
              key={group.canonicalId}
              data-testid={`sealed-group-${group.canonicalId}`}
              data-reveal-item-state="sealed"
              className="relative border-2 border-[#39B9D0] bg-[#101426]/90 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="relative inline-block font-pixel-title text-xs text-[#77D8D5] px-text-shadow">
                  <span className="line-through decoration-[#E15759] decoration-2">
                    {group.canonicalName}
                  </span>
                </span>
                <span className="border border-[#080B16] bg-[#39B9D0] px-1.5 py-0.5 font-pixel-hud text-xs text-[#101426]">
                  ×{group.count}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {group.playerIds.map((pid) => {
                  const p = playerById.get(pid);
                  if (!p) return null;
                  const seatMeta =
                    SURVIVAL_SEAT_META[p.slot] ?? SURVIVAL_SEAT_META[0];
                  const fails = reveal.wrongAttemptsByPlayerId[pid] ?? 0;
                  return (
                    <span
                      key={pid}
                      className="inline-flex items-center gap-1 border border-[#080B16] px-2 py-0.5 font-pixel-hud text-sm text-[#101426]"
                      style={{ backgroundColor: seatMeta.borderHex }}
                    >
                      {p.name}
                      {pid === localPlayerId ? ' (Tú)' : ''}
                      {fails > 0 && (
                        <span className="ml-1 text-xs opacity-80">
                          · {fails} {fails === 1 ? 'intento fallido' : 'intentos fallidos'}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Unsolved / "Sin respuesta" (ONLY when rendered statically without progressive timeline) */}
      {!isProgressive && reveal.noAnswerPlayerIds.length > 0 && (
        <div
          data-testid="sealed-no-answer-block"
          className="mt-3 border-2 border-dashed border-[#E15759] bg-[#2A1520]/70 p-3"
        >
          <p className="font-pixel-hud text-sm uppercase text-[#F2ACA6]">
            SIN RESPUESTA ({reveal.noAnswerPlayerIds.length})
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {reveal.noAnswerPlayerIds.map((pid) => {
              const p = playerById.get(pid);
              const fails = reveal.wrongAttemptsByPlayerId[pid] ?? 0;
              return (
                <span
                  key={pid}
                  className="border border-[#E15759] bg-[#151B32] px-2 py-0.5 font-pixel-body text-xs font-bold text-[#F2ACA6]"
                >
                  {p?.name ?? 'Jugador'}
                  {pid === localPlayerId ? ' (Tú)' : ''}
                  {fails > 0
                    ? ` · ${fails} ${fails === 1 ? 'intento fallido' : 'intentos fallidos'}`
                    : ''}
                </span>
              );
            })}
          </div>
          {reveal.validReferenceAnswers.length > 0 && (
            <p className="mt-2 font-pixel-body text-xs text-[#D8CCB6]">
              Respuestas válidas de referencia:{' '}
              <strong className="text-[#FCE6A6]">
                {reveal.validReferenceAnswers.slice(0, 4).join(', ')}
              </strong>
            </p>
          )}
        </div>
      )}
    </section>
  );
};
