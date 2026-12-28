import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModeSelector } from '../src/components/ModeSelector';
import { PublicOnlineDirectoryView } from '../src/components/PublicOnlineDirectoryView';
import { DEFAULT_VERSUS_SESSION } from '../src/game/storage';
import type { PlayerStats } from '../src/game/types';

const mockStats: PlayerStats = {
  gamesPlayed: 0,
  gamesCompleted: 0,
  bestScore: 0,
  totalScoreAccumulated: 0,
  averageScore: 0,
  totalQuestionsAnswered: 0,
  totalQuestionsCorrect: 0,
  successRate: 0,
  bestStreak: 0,
  maxLevelRecord: 0,
  infiniteGamesPlayed: 0,
  infiniteBestFloor: 0,
  infiniteBestScore: 0,
  infiniteTotalFloorsCleared: 0,
  topicStats: {},
  recentMatches: [],
};

const mockVersusSession = { ...DEFAULT_VERSUS_SESSION };

describe('Lote 5 — ModeSelector 4 tarjetas y PublicOnlineDirectoryView', () => {
  it('mantiene intactos los 4 modos locales y renderiza 4 cuadros distintos bajo SALAS ONLINE', () => {
    const html = renderToStaticMarkup(
      React.createElement(ModeSelector, {
        stats: mockStats,
        versusSession: mockVersusSession,
        onSelectMode: () => {},
        onOpenOnlineRoom: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
      })
    );

    // 4 modos locales intactos
    expect(html).toContain('data-testid="mode-classic-btn"');
    expect(html).toContain('data-testid="mode-infinite-btn"');
    expect(html).toContain('data-testid="mode-versus-btn"');
    expect(html).toContain('data-testid="mode-survival-btn"');

    // 4 cuadros online distintos (incluyendo Capitán Otaku)
    expect(html).toContain('SALAS ONLINE');
    expect(html).toContain('data-testid="mode-online-public-section"');
    expect(html).toContain('data-testid="mode-online-versus-btn"');
    expect(html).toContain('data-testid="mode-online-survival-btn"');
    expect(html).toContain('data-testid="mode-online-tower-rush-btn"');
    expect(html).toContain('data-testid="mode-online-capitan-otaku-btn"');
    expect(html).not.toContain('Juega con amigos por enlace');
  });

  it('renderiza el menú compartido parametrizable para los 4 modos con botones futuros deshabilitados', () => {
    for (const [mode, title] of [
      ['versus', 'VERSUS ONLINE'],
      ['survival', 'SUPERVIVENCIA'],
      ['tower-rush', 'TOWER RUSH'],
      ['capitan-otaku', 'CAPITÁN OTAKU'],
    ] as const) {
      const html = renderToStaticMarkup(
        React.createElement(PublicOnlineDirectoryView, {
          mode,
          soundEnabled: true,
          onToggleSound: () => {},
          onOpenSettings: () => {},
          onBack: () => {},
          onJoinRoomCode: () => {},
          onCreateRoom: () => {},
          onQuickMatchJoined: () => {},
        })
      );

      expect(html).toContain(`data-testid="public-directory-view-${mode}"`);
      expect(html).toContain(title);
      expect(html).toContain('data-testid="public-directory-quickmatch-btn"');
      expect(html).toContain('data-testid="public-directory-create-btn"');
      expect(html).toContain('PARTIDA RÁPIDA');
      expect(html).toContain('CREAR SALA');
      const quickBtnMatch = html.match(/<button[^>]*data-testid="public-directory-quickmatch-btn"[^>]*>/);
      const createBtnMatch = html.match(/<button[^>]*data-testid="public-directory-create-btn"[^>]*>/);
      expect(quickBtnMatch?.[0]).not.toContain('disabled=""');
      expect(createBtnMatch?.[0]).not.toContain('disabled=""');
      expect(html).toContain('data-testid="public-directory-loading"');
    }
  });
});
