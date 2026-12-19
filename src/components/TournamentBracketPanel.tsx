import React, { useMemo, useState } from 'react';
import type { PublicTournamentStateDTO } from '../server/tournamentRepository';
import { PixelIcon } from '../pixel/PixelIcons';

export interface TournamentMatchAssignment {
  readonly tournamentId: string;
  readonly matchId: string;
  readonly roundNumber: number;
  readonly roomCode: string;
}

interface TournamentBracketPanelProps {
  tournament: PublicTournamentStateDTO;
  currentAccountPlayerId: string | null;
  assignment: TournamentMatchAssignment | null;
  errorMessage?: string | null;
  onStartTournament: (tournamentId: string) => void;
  onLeaveTournament: (tournamentId: string) => void;
  onEnterAssignedMatch: (assignment: TournamentMatchAssignment) => void;
  onCloseView: () => void;
}

const MATCH_STATUS_LABEL: Record<string, string> = {
  pending: 'Pendiente',
  check_in: 'Check-in',
  ready: 'Listo',
  active: 'En juego',
  suspended: 'Suspendido',
  completed: 'Finalizado',
  bye: 'BYE',
  walkover: 'Walkover',
  double_no_show: 'Doble aus.',
  cancelled: 'Cancelado',
};

function getRoundLabel(roundNumber: number, totalRounds: number): string {
  if (roundNumber === totalRounds) return 'Final';
  if (roundNumber === totalRounds - 1) return 'Semis';
  if (roundNumber === totalRounds - 2) return 'Cuartos';
  return `Ronda ${roundNumber}`;
}

/**
 * Compact complementary bracket & lobby panel embedded inside OnlineRoomScreen.
 * Never duplicates VersusIntroStage, VersusArenaView, or VersusPodiumView.
 */
export const TournamentBracketPanel: React.FC<TournamentBracketPanelProps> = ({
  tournament,
  currentAccountPlayerId,
  assignment,
  errorMessage,
  onStartTournament,
  onLeaveTournament,
  onEnterAssignedMatch,
  onCloseView,
}) => {
  const [copied, setCopied] = useState(false);
  const [mobileRound, setMobileRound] = useState<number>(
    Math.max(1, tournament.currentRound || 1)
  );

  const playerMap = useMemo(() => {
    const map = new Map<string, { displayName: string; avatarId: string; status: string }>();
    for (const p of tournament.participants) {
      map.set(p.playerId, {
        displayName: p.displayName,
        avatarId: p.avatarId,
        status: p.status,
      });
    }
    return map;
  }, [tournament.participants]);

  const isHost =
    currentAccountPlayerId !== null &&
    tournament.hostPlayerId === currentAccountPlayerId;

  const myParticipant = currentAccountPlayerId
    ? tournament.participants.find((p) => p.playerId === currentAccountPlayerId)
    : undefined;

  const roundsList = useMemo(() => {
    const total = Math.max(1, tournament.totalRounds || 1);
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }, [tournament.totalRounds]);

  const matchesByRound = useMemo(() => {
    const grouped = new Map<number, typeof tournament.matches>();
    for (const r of roundsList) {
      grouped.set(
        r,
        tournament.matches
          .filter((m) => m.roundNumber === r)
          .sort((a, b) => a.matchIndex - b.matchIndex)
      );
    }
    return grouped;
  }, [tournament.matches, roundsList]);

  const activeAssignment =
    assignment && assignment.tournamentId === tournament.id ? assignment : null;

  const handleCopyCode = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(tournament.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const nameFor = (playerId: string | null, isByeSlot: boolean): string => {
    if (!playerId) return isByeSlot ? 'BYE' : 'Por definir';
    return playerMap.get(playerId)?.displayName ?? 'Jugador';
  };

  const selectedMobileRound = roundsList.includes(mobileRound)
    ? mobileRound
    : roundsList[0];

  return (
    <div
      data-testid="tournament-bracket-panel"
      className="rpg-panel w-full max-w-4xl mx-auto p-4 sm:p-5 space-y-4 text-[#F2E8D5]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#3A4256] pb-3">
        <div className="flex items-center gap-2">
          <PixelIcon name="trophy" size={20} />
          <h2 className="font-pixel-title text-sm sm:text-base uppercase tracking-wider text-[#F4D06F]">
            Torneo
          </h2>
          <span className="rounded bg-[#1B2230] px-2 py-0.5 font-pixel-title text-[10px] uppercase text-[#9FB4D1]">
            {tournament.participantCount}/{tournament.maxPlayers}
          </span>
          {tournament.status === 'in_progress' && (
            <span className="rounded bg-[#26334D] px-2 py-0.5 font-pixel-title text-[10px] uppercase text-[#7DD3FC]">
              {getRoundLabel(tournament.currentRound, tournament.totalRounds)}
            </span>
          )}
          {tournament.status === 'completed' && (
            <span className="rounded bg-[#2F3D24] px-2 py-0.5 font-pixel-title text-[10px] uppercase text-[#A3E635]">
              Finalizado
            </span>
          )}
          {tournament.status === 'cancelled' && (
            <span className="rounded bg-[#4A2525] px-2 py-0.5 font-pixel-title text-[10px] uppercase text-[#FCA5A5]">
              Cancelado
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="tournament-copy-code-btn"
            onClick={handleCopyCode}
            className="rpg-inset flex items-center gap-1.5 px-2.5 py-1 font-pixel-title text-xs tracking-widest text-[#F4D06F] hover:brightness-110"
          >
            <span>{tournament.code}</span>
            <span className="text-[10px] text-[#9FB4D1]">
              {copied ? 'Copiado' : 'Copiar'}
            </span>
          </button>
          <button
            type="button"
            data-testid="tournament-close-btn"
            onClick={onCloseView}
            className="rpg-inset px-2.5 py-1 font-pixel-title text-[10px] uppercase text-[#C9D3E6] hover:text-white"
          >
            Cerrar
          </button>
        </div>
      </div>

      {errorMessage && (
        <div
          data-testid="tournament-error-banner"
          className="rounded border border-[#A83A3A] bg-[#3A1B1B] px-3 py-2 font-pixel-body text-xs text-[#FCA5A5]"
        >
          {errorMessage}
        </div>
      )}

      {/* Champion banner */}
      {tournament.status === 'completed' && tournament.championPlayerId && (
        <div
          data-testid="tournament-champion-banner"
          className="flex items-center justify-center gap-2 rounded border border-[#EAB308] bg-[#2B2410] px-4 py-3 text-center"
        >
          <PixelIcon name="trophy" size={22} />
          <span className="font-pixel-title text-xs sm:text-sm uppercase text-[#FDE047]">
            Campeón: {nameFor(tournament.championPlayerId, false)}
          </span>
        </div>
      )}

      {tournament.status === 'cancelled' && !tournament.championPlayerId && (
        <div
          data-testid="tournament-cancelled-banner"
          className="rounded border border-[#6B7280] bg-[#1F2430] px-4 py-3 text-center font-pixel-title text-xs uppercase text-[#D1D5DB]"
        >
          Sin campeón
        </div>
      )}

      {/* Assigned match banner */}
      {activeAssignment && tournament.status === 'in_progress' && (
        <div
          data-testid="tournament-assigned-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#38BDF8] bg-[#14293A] px-3 py-2.5"
        >
          <span className="font-pixel-title text-xs uppercase text-[#7DD3FC]">
            Mesa lista · {getRoundLabel(activeAssignment.roundNumber, tournament.totalRounds)}
          </span>
          <button
            type="button"
            data-testid="tournament-enter-match-btn"
            onClick={() => onEnterAssignedMatch(activeAssignment)}
            className="rounded bg-[#38BDF8] px-3 py-1 font-pixel-title text-xs uppercase text-[#0B111E] hover:brightness-110"
          >
            Entrar
          </button>
        </div>
      )}

      {/* Status notice for eliminated / spectator */}
      {tournament.status === 'in_progress' &&
        myParticipant &&
        (myParticipant.status === 'eliminated' || myParticipant.status === 'no_show') && (
          <div
            data-testid="tournament-eliminated-badge"
            className="rounded border border-[#5B3A3A] bg-[#2A1C1C] px-3 py-1.5 font-pixel-title text-[11px] uppercase text-[#FCA5A5]"
          >
            Eliminado · Espectador
          </div>
        )}

      {/* LOBBY VIEW */}
      {tournament.status === 'lobby' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {tournament.participants.map((p) => (
              <div
                key={p.playerId}
                className="rpg-inset flex items-center justify-between gap-1 px-2.5 py-2"
              >
                <span className="truncate font-pixel-body text-xs font-bold text-[#F2E8D5]">
                  {p.displayName}
                </span>
                {p.playerId === tournament.hostPlayerId && (
                  <span className="rounded bg-[#3A2F12] px-1.5 py-0.5 font-pixel-title text-[9px] uppercase text-[#F4D06F]">
                    Host
                  </span>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {myParticipant ? (
              <button
                type="button"
                data-testid="tournament-leave-btn"
                onClick={() => onLeaveTournament(tournament.id)}
                className="rpg-inset px-3 py-2 font-pixel-title text-xs uppercase text-[#FCA5A5] hover:brightness-110"
              >
                Salir
              </button>
            ) : (
              <span className="font-pixel-title text-[10px] uppercase text-[#9FB4D1]">
                Espectador
              </span>
            )}

            {isHost && (
              <div className="flex items-center gap-2">
                {tournament.participantCount < 4 && (
                  <span
                    data-testid="tournament-min-players-hint"
                    className="font-pixel-title text-[10px] uppercase text-[#9FB4D1]"
                  >
                    {4 - tournament.participantCount === 1
                      ? 'Falta 1'
                      : `Faltan ${4 - tournament.participantCount}`}
                  </span>
                )}
                <button
                  type="button"
                  data-testid="tournament-start-btn"
                  disabled={tournament.participantCount < 4}
                  onClick={() => onStartTournament(tournament.id)}
                  className="rounded bg-[#F4D06F] px-4 py-2 font-pixel-title text-xs uppercase text-[#161B26] hover:brightness-105 disabled:opacity-40"
                >
                  Iniciar
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* BRACKET VIEW */}
      {tournament.status !== 'lobby' && (
        <div className="space-y-3">
          {/* Mobile round tabs */}
          <div className="flex sm:hidden gap-1.5 overflow-x-auto pb-1">
            {roundsList.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setMobileRound(r)}
                className={`shrink-0 rounded px-2.5 py-1 font-pixel-title text-[10px] uppercase ${
                  selectedMobileRound === r
                    ? 'bg-[#F4D06F] text-[#161B26]'
                    : 'bg-[#1B2230] text-[#9FB4D1]'
                }`}
              >
                {getRoundLabel(r, tournament.totalRounds)}
              </button>
            ))}
          </div>

          {/* Desktop columns / Mobile selected round */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {roundsList.map((r) => {
              const roundMatches = matchesByRound.get(r) ?? [];
              const hiddenOnMobile = r !== selectedMobileRound ? 'hidden sm:block' : '';
              return (
                <div key={r} className={`space-y-2 ${hiddenOnMobile}`}>
                  <div className="font-pixel-title text-[11px] uppercase tracking-wider text-[#F4D06F]">
                    {getRoundLabel(r, tournament.totalRounds)}
                  </div>
                  <div className="space-y-2">
                    {roundMatches.map((m) => (
                      <div
                        key={m.id}
                        className="rpg-inset space-y-1 p-2 text-xs"
                      >
                        <div className="flex items-center justify-between text-[9px] uppercase text-[#9FB4D1]">
                          <span>#{m.matchIndex + 1}</span>
                          <span>{MATCH_STATUS_LABEL[m.status] ?? m.status}</span>
                        </div>
                        <div
                          className={`truncate font-pixel-body ${
                            m.winnerPlayerId && m.winnerPlayerId === m.slotAPlayerId
                              ? 'font-bold text-[#A3E635]'
                              : 'text-[#F2E8D5]'
                          }`}
                        >
                          {nameFor(m.slotAPlayerId, m.isBye)}
                        </div>
                        <div
                          className={`truncate font-pixel-body ${
                            m.winnerPlayerId && m.winnerPlayerId === m.slotBPlayerId
                              ? 'font-bold text-[#A3E635]'
                              : 'text-[#F2E8D5]'
                          }`}
                        >
                          {nameFor(m.slotBPlayerId, m.isBye)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
