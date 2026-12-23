import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  TournamentBracketPanel,
  type TournamentMatchAssignment,
} from '../src/components/TournamentBracketPanel.tsx';
import type { PublicTournamentStateDTO } from '../src/server/tournamentRepository.ts';

function makeLobbyTournament(overrides: Partial<PublicTournamentStateDTO> = {}): PublicTournamentStateDTO {
  const joinedAt = '2026-12-22T00:00:00.000Z';
  return {
    id: 't-ident-1',
    code: 'ABCD1234',
    hostPlayerId: 'player-host',
    topicId: 'shonen',
    towerId: null,
    status: 'lobby',
    maxPlayers: 4,
    bracketSize: null,
    currentRound: 0,
    totalRounds: 0,
    participantCount: 4,
    championPlayerId: null,
    noShowTimeoutMs: 60000,
    createdAt: joinedAt,
    startedAt: null,
    finishedAt: null,
    participants: [
      { playerId: 'player-host', displayName: 'AoiDemo', avatarId: 'luffy_strawhat', seedSlot: 1, status: 'registered', eliminationReason: null, eliminatedRound: null, joinedAt },
      { playerId: 'player-p2', displayName: 'RenDemo', avatarId: 'naruto_uzumaki', seedSlot: 2, status: 'registered', eliminationReason: null, eliminatedRound: null, joinedAt },
      { playerId: 'player-p3', displayName: 'MikaDemo', avatarId: 'goku_saiyan', seedSlot: 3, status: 'registered', eliminationReason: null, eliminatedRound: null, joinedAt },
      { playerId: 'player-p4', displayName: 'TaroDemo', avatarId: 'luffy_strawhat', seedSlot: 4, status: 'registered', eliminationReason: null, eliminatedRound: null, joinedAt },
    ],
    rounds: [],
    matches: [],
    ...overrides,
  };
}

function renderPanel(params: {
  tournament: PublicTournamentStateDTO;
  currentAccountPlayerId: string | null;
  assignment?: TournamentMatchAssignment | null;
}) {
  return renderToStaticMarkup(
    React.createElement(TournamentBracketPanel, {
      tournament: params.tournament,
      currentAccountPlayerId: params.currentAccountPlayerId,
      assignment: params.assignment ?? null,
      errorMessage: null,
      onStartTournament: vi.fn(),
      onLeaveTournament: vi.fn(),
      onEnterAssignedMatch: vi.fn(),
      onCloseView: vi.fn(),
    })
  );
}

describe('Tournament authenticated identity propagation regression', () => {
  it('wires accountPlayerId from authSession.player.id into OnlineRoomScreen inside App.tsx', () => {
    const appSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf8'
    );
    const screenSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/OnlineRoomScreen.tsx'),
      'utf8'
    );

    expect(appSrc).toContain('accountPlayerId={');
    expect(appSrc).toContain('authSession.authenticated');
    expect(appSrc).toContain('authSession.player?.id ?? null');
    expect(screenSrc).toContain('currentAccountPlayerId={accountPlayerId}');
  });

  it('recognizes authenticated host as participant + host (shows Iniciar and Salir, never Espectador)', () => {
    const html = renderPanel({
      tournament: makeLobbyTournament(),
      currentAccountPlayerId: 'player-host',
    });

    expect(html).toContain('data-testid="tournament-start-btn"');
    expect(html).toContain('data-testid="tournament-leave-btn"');
    expect(html).not.toContain('Espectador');
  });

  it('recognizes authenticated non-host participant (shows Salir, hides Iniciar and Espectador)', () => {
    const html = renderPanel({
      tournament: makeLobbyTournament(),
      currentAccountPlayerId: 'player-p2',
    });

    expect(html).toContain('data-testid="tournament-leave-btn"');
    expect(html).not.toContain('data-testid="tournament-start-btn"');
    expect(html).not.toContain('Espectador');
  });

  it('keeps unauthenticated (null) and external users strictly as spectators without actions', () => {
    for (const viewerId of [null, 'outsider-player-99']) {
      const html = renderPanel({
        tournament: makeLobbyTournament(),
        currentAccountPlayerId: viewerId,
      });

      expect(html).toContain('Espectador');
      expect(html).not.toContain('data-testid="tournament-start-btn"');
      expect(html).not.toContain('data-testid="tournament-leave-btn"');
      expect(html).not.toContain('data-testid="tournament-enter-match-btn"');
    }
  });

  it('shows eliminated spectator badge without active match entry privileges', () => {
    const joinedAt = '2026-12-22T00:00:00.000Z';
    const eliminatedTournament = makeLobbyTournament({
      status: 'in_progress',
      bracketSize: 4,
      currentRound: 2,
      totalRounds: 2,
      participants: [
        { playerId: 'player-host', displayName: 'AoiDemo', avatarId: 'luffy_strawhat', seedSlot: 1, status: 'eliminated', eliminationReason: 'versus_loss', eliminatedRound: 1, joinedAt },
        { playerId: 'player-p2', displayName: 'RenDemo', avatarId: 'naruto_uzumaki', seedSlot: 2, status: 'active', eliminationReason: null, eliminatedRound: null, joinedAt },
        { playerId: 'player-p3', displayName: 'MikaDemo', avatarId: 'goku_saiyan', seedSlot: 3, status: 'eliminated', eliminationReason: 'versus_loss', eliminatedRound: 1, joinedAt },
        { playerId: 'player-p4', displayName: 'TaroDemo', avatarId: 'luffy_strawhat', seedSlot: 4, status: 'active', eliminationReason: null, eliminatedRound: null, joinedAt },
      ],
    });

    const html = renderPanel({
      tournament: eliminatedTournament,
      currentAccountPlayerId: 'player-host',
      assignment: null,
    });

    expect(html).toContain('data-testid="tournament-eliminated-badge"');
    expect(html).not.toContain('data-testid="tournament-enter-match-btn"');
    expect(html).not.toContain('data-testid="tournament-start-btn"');
  });
});
