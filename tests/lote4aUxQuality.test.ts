import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { HowToPlayModal, StatsModal } from '../src/components/Modals';
import { ResultsScreen } from '../src/components/ResultsScreen';
import { SurvivalResultsScreen } from '../src/components/SurvivalResultsScreen';
import { SurvivalSetupScreen } from '../src/components/SurvivalSetupScreen';
import { TopicIntroCover } from '../src/components/TopicIntroCover';
import { TowerVisual, type TowerTierInfo } from '../src/components/TowerVisual';
import { VersusResultsScreen } from '../src/components/VersusResultsScreen';
import { getTopicById } from '../src/game/catalog';
import type {
  GameSummary,
  PlayerStats,
  SurvivalConfig,
  SurvivalMatchSummary,
  VersusMatchSummary,
  VersusSessionState,
} from '../src/game/types';
import {
  createMediaQueryController,
  TABLET_SM_MEDIA_QUERY,
  type MediaQueryListLike,
} from '../src/hooks/useIsDesktopLg';

function readProjectFile(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), 'utf8');
}

const SAMPLE_TIERS: TowerTierInfo[] = Array.from({ length: 7 }, (_, i) => ({
  level: i + 1,
  status: i === 0 ? 'failed' : 'locked',
}));

const SAMPLE_STATS: PlayerStats = {
  gamesPlayed: 2,
  gamesCompleted: 1,
  bestScore: 1450,
  totalScoreAccumulated: 2100,
  averageScore: 1050,
  totalQuestionsAnswered: 14,
  totalQuestionsCorrect: 10,
  successRate: 71,
  bestStreak: 7,
  maxLevelRecord: 7,
  infiniteBestFloor: 9,
  infiniteBestScore: 2200,
  infiniteGamesPlayed: 1,
  infiniteTotalFloorsCleared: 9,
  topicStats: {},
  recentMatches: [],
};

describe('Lote 4A · UX-01 Scroll reset on screen & online phase changes', () => {
  it('resets vertical scroll to top when App screen or OnlineRoomScreen phase changes', () => {
    const appSrc = readProjectFile('src/App.tsx');
    expect(appSrc).toContain(
      "window.scrollTo({ top: 0, left: 0, behavior: 'auto' })"
    );
    expect(appSrc).toMatch(/useEffect\([\s\S]*window\.scrollTo[\s\S]*\[screen\]/);

    const onlineSrc = readProjectFile('src/components/OnlineRoomScreen.tsx');
    expect(onlineSrc).toContain(
      "window.scrollTo({ top: 0, left: 0, behavior: 'auto' })"
    );
    expect(onlineSrc).toMatch(
      /useEffect\([\s\S]*window\.scrollTo[\s\S]*\[roomState\?\.phase\]/
    );
  });
});

describe('Lote 4A · UX-02 TopicIntroCover typography, compact landscape, and hidden-tab pause', () => {
  it('replaces non-existent font-pixel-display with font-pixel-title and wires pageVisibility pause', () => {
    const introSrc = readProjectFile('src/components/TopicIntroCover.tsx');
    expect(introSrc).not.toContain('font-pixel-display');
    expect(introSrc).toContain('font-pixel-title');
    expect(introSrc).toContain('subscribePageVisibility');
    expect(introSrc).toContain('isDocumentHidden');
    expect(introSrc).toContain('landscape-compact-intro');
    expect(introSrc).toContain('app-screen-shell');
    expect(introSrc).toContain('safe-top-bar');
    expect(introSrc).toContain('safe-bottom-bar');

    const css = readProjectFile('src/index.css');
    expect(css).toContain('.landscape-compact-intro-grid');
    expect(css).toContain('.landscape-compact-intro-clock');

    const html = renderToStaticMarkup(
      React.createElement(TopicIntroCover, {
        topic: getTopicById('naruto')!,
        modeLabel: 'Torre Clásica',
        source: 'manual',
      })
    );
    expect(html).toContain('font-pixel-title');
    expect(html).not.toContain('font-pixel-display');
    expect(html).toContain('Naruto');
  });
});

describe('Lote 4A · UX-03 Single TowerVisual mount in results screens via useIsSmUp', () => {
  it('reacts to TABLET_SM_MEDIA_QUERY (min-width: 640px) changes cleanly with ref-counted listeners', () => {
    let matches = true;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const fakeMql: MediaQueryListLike = {
      get matches() {
        return matches;
      },
      addEventListener: (_type, cb) => {
        listeners.add(cb);
      },
      removeEventListener: (_type, cb) => {
        listeners.delete(cb);
      },
    };
    const controller = createMediaQueryController(
      TABLET_SM_MEDIA_QUERY,
      () => fakeMql
    );

    const onChange = vi.fn();
    const unsub = controller.subscribe(onChange);
    expect(controller.getSnapshot()).toBe(true);
    expect(controller.hasActiveMediaListener()).toBe(true);

    matches = false;
    listeners.forEach((cb) => cb({ matches: false } as MediaQueryListEvent));
    expect(controller.getSnapshot()).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);

    unsub();
    expect(controller.hasActiveMediaListener()).toBe(false);
  });

  it('mounts strictly ONE TowerVisual in ResultsScreen and VersusResultsScreen', () => {
    const soloSummary: GameSummary = {
      gameMode: 'classic',
      topicId: 'naruto',
      topicName: 'Naruto',
      topicMode: 'franchise',
      outcomes: [
        {
          level: 1,
          difficulty: 'Fácil',
          prompt: 'Un ninja de Konoha',
          status: 'failed',
          attempts: 0,
          timeUsedSeconds: 30,
          timeRemainingSeconds: 0,
          basePoints: 0,
          speedBonus: 0,
          totalPoints: 0,
          alternativeAnswers: ['Naruto Uzumaki'],
        },
      ],
      totalScore: 0,
      correctCount: 0,
      failedCount: 1,
      unreachedCount: 6,
      maxLevelReached: 0,
      completedTower: false,
      successRate: 0,
      totalTimeSeconds: 30,
      bestStreak: 0,
      rank: 'Aprendiz',
      playedAt: new Date().toISOString(),
    };

    const resultsHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: soloSummary,
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    const soloTowers =
      (resultsHtml.match(/data-testid="tower-(vertical|horizontal)"/g) ?? [])
        .length;
    expect(soloTowers).toBe(1);

    const versusSummary: VersusMatchSummary = {
      topicId: 'naruto',
      topicName: 'Naruto',
      topicMode: 'franchise',
      topicSource: 'manual',
      redName: 'Equipo Rojo',
      blueName: 'Equipo Azul',
      winnerTeam: 'blue',
      loserTeam: 'red',
      finishReason: 'forfeit',
      decisiveFloor: 1,
      decisivePrompt: 'Un ninja de Konoha',
      decisiveValidAnswers: ['Naruto Uzumaki'],
      redFloorsCleared: 0,
      blueFloorsCleared: 0,
      redScore: 0,
      blueScore: 0,
      redFastestSeconds: null,
      blueFastestSeconds: null,
      outcomes: [
        {
          level: 1,
          difficulty: 'Fácil',
          prompt: 'Un ninja de Konoha',
          team: 'red',
          status: 'failed',
          attempts: 0,
          timeUsedSeconds: 5,
          timeRemainingSeconds: 25,
          basePoints: 0,
          speedBonus: 0,
          totalPoints: 0,
          alternativeAnswers: ['Naruto Uzumaki'],
        },
      ],
      playedAt: new Date().toISOString(),
    };
    const versusSession: VersusSessionState = {
      redName: 'Equipo Rojo',
      blueName: 'Equipo Azul',
      redWins: 0,
      blueWins: 1,
      matchesPlayed: 1,
      startingPreference: 'red',
      lastStarter: 'red',
    };

    const versusHtml = renderToStaticMarkup(
      React.createElement(VersusResultsScreen, {
        summary: versusSummary,
        session: versusSession,
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onRematch: () => {},
        onSpinRoulette: () => {},
        onChangeTopic: () => {},
        onEditTeams: () => {},
        onBackToMenu: () => {},
      })
    );
    const versusTowers =
      (versusHtml.match(/data-testid="tower-(vertical|horizontal)"/g) ?? [])
        .length;
    expect(versusTowers).toBe(1);
  });
});

describe('Lote 4A · UX-04 Contextual return screen from OnlineRoomScreen', () => {
  it('records originating screen for title, select-mode, versus-setup, and survival-setup with title fallback', () => {
    const appSrc = readProjectFile('src/App.tsx');
    expect(appSrc).toContain("useState<AppScreen>('title')");
    expect(appSrc).toContain("handleOpenOnlineRoom('versus', '', 'title')");
    expect(appSrc).toContain("handleOpenOnlineRoom(mode ?? 'versus', '', 'select-mode')");
    expect(appSrc).toContain("handleOpenOnlineRoom('versus', '', 'versus-setup')");
    expect(appSrc).toContain("handleOpenOnlineRoom('survival', '', 'survival-setup')");
    expect(appSrc).toContain('const target = onlineReturnScreen;');
    expect(appSrc).toContain('setScreen(target);');
  });
});

describe('Lote 4A · UX-05 Accurate ¡CIMA! vs ¡VICTORIA! tower celebration', () => {
  it('renders ¡VICTORIA! without ¡CIMA! or fireworks when celebrateVictory=true and celebrateSummit=false', () => {
    const victoryHtml = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: SAMPLE_TIERS,
        variant: 'vertical',
        gameMode: 'versus',
        topicId: 'naruto',
        totalCompletedCount: 0,
        celebrateSummit: false,
        celebrateVictory: true,
      })
    );
    expect(victoryHtml).toContain('¡VICTORIA!');
    expect(victoryHtml).not.toContain('¡CIMA!');
    expect(victoryHtml).not.toContain('animate-px-firework');

    const summitHtml = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: SAMPLE_TIERS,
        variant: 'vertical',
        gameMode: 'versus',
        topicId: 'naruto',
        totalCompletedCount: 7,
        celebrateSummit: true,
        celebrateVictory: false,
      })
    );
    expect(summitHtml).toContain('¡CIMA!');
    expect(summitHtml).toContain('animate-px-firework');

    const defeatHtml = renderToStaticMarkup(
      React.createElement(TowerVisual, {
        tiers: SAMPLE_TIERS,
        variant: 'vertical',
        gameMode: 'classic',
        topicId: 'naruto',
        totalCompletedCount: 2,
        celebrateSummit: false,
        celebrateVictory: false,
      })
    );
    expect(defeatHtml).not.toContain('¡CIMA!');
    expect(defeatHtml).not.toContain('¡VICTORIA!');
  });

  it('guards celebrateSummit by >= 7 cleared floors in VersusResultsScreen and OnlineRoomScreen', () => {
    const versusSrc = readProjectFile('src/components/VersusResultsScreen.tsx');
    expect(versusSrc).toContain('const reachedSummit = totalCleared >= 7;');
    expect(versusSrc).toContain('celebrateSummit={reachedSummit}');
    expect(versusSrc).toContain('celebrateVictory={!reachedSummit}');

    const onlineSrc = readProjectFile('src/components/OnlineRoomScreen.tsx');
    expect(onlineSrc).toContain('const reachedSummit = completedInTower >= 7;');
    expect(onlineSrc).toContain('celebrateSummit={reachedSummit}');
    expect(onlineSrc).toContain('celebrateVictory={!reachedSummit}');
  });
});

describe('Lote 4A · UX-06 Results screen consistency (header, arena backdrop, above-fold Survival CTAs)', () => {
  it('renders unified header controls, arena backdrop, and hero CTAs above podium in SurvivalResultsScreen', () => {
    const summary: SurvivalMatchSummary = {
      config: {
        playerCount: 2,
        playerNames: ['Jugador 1', 'Jugador 2', 'J3', 'J4'],
        initialLives: 3,
        poolFilter: 'all',
        orderMode: 'ordered',
      },
      winner: {
        id: 'p1',
        slot: 0,
        name: 'Jugador 1',
        lives: 2,
        maxLives: 3,
        score: 420,
        floorsCleared: 3,
        fastestSeconds: 4,
        eliminated: false,
        eliminatedAtOrder: null,
        towersSurvived: 2,
      },
      podium: [
        {
          id: 'p1',
          slot: 0,
          name: 'Jugador 1',
          lives: 2,
          maxLives: 3,
          score: 420,
          floorsCleared: 3,
          fastestSeconds: 4,
          eliminated: false,
          eliminatedAtOrder: null,
          towersSurvived: 2,
        },
        {
          id: 'p2',
          slot: 1,
          name: 'Jugador 2',
          lives: 0,
          maxLives: 3,
          score: 120,
          floorsCleared: 1,
          fastestSeconds: 9,
          eliminated: true,
          eliminatedAtOrder: 1,
          towersSurvived: 1,
        },
      ],
      towerHistory: [],
      totalTowersPlayed: 2,
      totalFloorsCleared: 4,
      playedAt: new Date().toISOString(),
    };

    const html = renderToStaticMarkup(
      React.createElement(SurvivalResultsScreen, {
        summary,
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onPlayAgain: () => {},
        onEditSetup: () => {},
        onBackToMenu: () => {},
      })
    );

    expect(html).toContain('<header');
    expect(html).toContain('Silenciar sonido');
    expect(html).toContain('Abrir configuración');
    expect(html).toContain('Menú principal');
    // Play-again button must appear BEFORE the podium section (above the fold inside Hero)
    expect(html.indexOf('data-testid="survival-play-again-btn"')).toBeLessThan(
      html.indexOf('data-testid="survival-podium"')
    );

    const survivalSrc = readProjectFile(
      'src/components/SurvivalResultsScreen.tsx'
    );
    expect(survivalSrc).toContain('variant="arena"');
    expect(survivalSrc).toContain('name="home"');

    const onlineSrc = readProjectFile('src/components/OnlineRoomScreen.tsx');
    expect(onlineSrc).toMatch(
      /roomState\.phase === 'finished'[\s\S]*?<PixelSceneBackdrop variant="arena"/
    );
  });
});

describe('Lote 4A · UX-07 StatsModal guest mode clean UX & zero technical DB copy', () => {
  it('removes PostgreSQL and DATABASE_URL jargon, guards rankings fetch, and disables account form cleanly', () => {
    const modalsSrc = readProjectFile('src/components/Modals.tsx');
    expect(modalsSrc).not.toContain('PostgreSQL');
    expect(modalsSrc).not.toContain('DATABASE_URL');
    expect(modalsSrc).toContain('if (!persistenceEnabled)');
    expect(modalsSrc).toContain('disabled={authBusy || !persistenceEnabled}');
    expect(modalsSrc).toContain('rankings-local-mode-notice');
    expect(modalsSrc).toContain('account-local-mode-notice');

    const html = renderToStaticMarkup(
      React.createElement(StatsModal, {
        stats: SAMPLE_STATS,
        authSession: {
          authenticated: false,
          mode: 'guest',
          persistenceEnabled: false,
          player: null,
        },
        onClose: () => {},
      })
    );
    expect(html).not.toContain('PostgreSQL');
    expect(html).not.toContain('DATABASE_URL');
  });
});

describe('Lote 4A · UX-08 Two-step scoreboard reset & cross-tab search preservation', () => {
  it('uses useTwoStepConfirm for Versus scoreboard reset', () => {
    const vsSrc = readProjectFile('src/components/VersusSetupScreen.tsx');
    expect(vsSrc).toContain('useTwoStepConfirm');
    expect(vsSrc).toContain('¿Confirmar reinicio?');
    expect(vsSrc).toContain('versus-reset-scoreboard-cancel-btn');
  });

  it('preserves query on tab switch and offers cross-tab CTA in TopicSelector', () => {
    const topicSrc = readProjectFile('src/components/TopicSelector.tsx');
    expect(topicSrc).toContain('topic-switch-other-tab-btn');
    expect(topicSrc).toContain('otherTabCount');
    // Switching tabs must not clear query
    expect(topicSrc).not.toMatch(/setActiveMode\(nextTab\);\s*setQuery\(''\)/);
    expect(topicSrc).not.toMatch(/setActiveMode\('franchise'\);\s*setQuery\(''\)/);
    expect(topicSrc).not.toMatch(/setActiveMode\('category'\);\s*setQuery\(''\)/);
  });
});

describe('Lote 4A · UX-09 Accurate informational rules & dynamic turn-order copy', () => {
  it('matches real Infinite rules (pisos 1-7, IA piso 8, Trampas extremas piso 11), updates HowToPlayModal, and renders dynamic J1 -> J{playerCount}', () => {
    const topicSrc = readProjectFile('src/components/TopicSelector.tsx');
    expect(topicSrc).toContain('Pisos 1–7 del banco local');
    expect(topicSrc).toContain('Trampas extremas desde el piso 11');
    expect(topicSrc).not.toContain('pisos 1–3');
    expect(topicSrc).not.toContain('desde el piso 10');

    const howToPlayHtml = renderToStaticMarkup(
      React.createElement(HowToPlayModal, { onClose: () => {} })
    );
    expect(howToPlayHtml).toContain('Modo Versus');
    expect(howToPlayHtml).toContain('Modo Supervivencia');
    expect(howToPlayHtml).toContain('Sala Online');

    const baseConfig: SurvivalConfig = {
      playerCount: 2,
      playerNames: ['J1', 'J2', 'J3', 'J4'],
      initialLives: 3,
      poolFilter: 'all',
      orderMode: 'ordered',
    };
    const html2 = renderToStaticMarkup(
      React.createElement(SurvivalSetupScreen, {
        config: baseConfig,
        onUpdateConfig: () => {},
        onStartMatch: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
      })
    );
    expect(html2).toContain('Secuencial (J1 → J2)');
    expect(html2).not.toContain('Secuencial (J1 → J4)');

    const html3 = renderToStaticMarkup(
      React.createElement(SurvivalSetupScreen, {
        config: { ...baseConfig, playerCount: 3 },
        onUpdateConfig: () => {},
        onStartMatch: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
      })
    );
    expect(html3).toContain('Secuencial (J1 → J3)');
  });
});

describe('Lote 4A · UX-10 Safe areas & dynamic viewport shell across secondary screens and fallbacks', () => {
  it('replaces min-h-screen with app-screen-shell and safe-area classes on all secondary screens & fallbacks', () => {
    const targets = [
      'src/components/ModeSelector.tsx',
      'src/components/TopicSelector.tsx',
      'src/components/VersusSetupScreen.tsx',
      'src/components/SurvivalSetupScreen.tsx',
      'src/components/TopicRouletteScreen.tsx',
      'src/components/ResultsScreen.tsx',
      'src/components/VersusResultsScreen.tsx',
      'src/components/SurvivalResultsScreen.tsx',
      'src/components/TopicIntroCover.tsx',
      'src/components/ScreenLoadingFallback.tsx',
    ];

    for (const relPath of targets) {
      const src = readProjectFile(relPath);
      expect(src, `${relPath} must not use rigid min-h-screen`).not.toContain(
        'min-h-screen'
      );
      expect(src, `${relPath} must use app-screen-shell`).toContain(
        'app-screen-shell'
      );
      expect(src, `${relPath} must include safe-top-bar`).toContain(
        'safe-top-bar'
      );
      expect(src, `${relPath} must include safe-bottom-bar`).toContain(
        'safe-bottom-bar'
      );
    }

    const fallbackSrc = readProjectFile(
      'src/components/ScreenLoadingFallback.tsx'
    );
    expect(fallbackSrc).toContain('modal-viewport-overlay');
  });
});

describe('Lote 4A · UX-11 Feedback visual parity & online document.body.dataset.state', () => {
  it('applies rpg-input-error / rpg-input-accepted in OnlineRoomScreen, idle hint in SurvivalPlayScreen, and online body state sync', () => {
    const onlineSrc = readProjectFile('src/components/OnlineRoomScreen.tsx');
    expect(onlineSrc).toContain('rpg-input-accepted');
    expect(onlineSrc).toContain('rpg-input-error');
    expect(onlineSrc).toContain("onBodyStateChange?.('playing')");
    expect(onlineSrc).toContain("onBodyStateChange?.('gameover')");

    const survivalPlaySrc = readProjectFile(
      'src/components/SurvivalPlayScreen.tsx'
    );
    expect(survivalPlaySrc).toContain("feedback.type === 'idle'");

    const appSrc = readProjectFile('src/App.tsx');
    expect(appSrc).toContain("else if (screen === 'online-room')");
    expect(appSrc).toContain('bodyState = onlineBodyState;');
  });
});
