import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DevAvatarPreviewModal } from '../src/components/DevAvatarPreviewModal';
import {
  OwnedAvatarQuickPicker,
  resolveDistinctOwnedAvatars,
} from '../src/components/OwnedAvatarQuickPicker';
import { ResultsScreen } from '../src/components/ResultsScreen';
import { SurvivalResultsScreen } from '../src/components/SurvivalResultsScreen';
import { SurvivalSetupScreen } from '../src/components/SurvivalSetupScreen';
import { TopicIntroCover } from '../src/components/TopicIntroCover';
import { TopicSelector } from '../src/components/TopicSelector';
import { TowerCinematicIntro } from '../src/components/tower/TowerCinematicIntro';
import { VersusPodiumView } from '../src/components/versus-online/VersusPodiumView';
import { VersusResultsScreen } from '../src/components/VersusResultsScreen';
import { VersusSetupScreen } from '../src/components/VersusSetupScreen';
import { AVATAR_CATALOG } from '../src/game/avatarCatalog';
import { getTopicById } from '../src/game/catalog';
import {
  CINEMATIC_INTRO_TIMINGS,
  CINEMATIC_INTRO_TOTAL_MS,
} from '../src/game/towerSceneRegistry';
import type {
  GameSummary,
  SurvivalConfig,
  SurvivalMatchSummary,
  VersusMatchSummary,
  VersusSessionState,
} from '../src/game/types';

function readProjectFile(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), 'utf8');
}

const SIX_V31_IDS = [
  'luffy_strawhat',
  'zoro_santoryu',
  'naruto_uzumaki',
  'sasuke_uchiha',
  'goku_saiyan',
  'vegeta_prince',
] as const;

describe('LOTE T2.4 · Portada Temática de 3s, Apertura Central, Selección de Personajes y Torres en Resultados', () => {
  it('Fase 1: renderiza portada temática de 3s con 1 a 4 participantes seleccionados, difuminado de 1s y puertas partidas desde el centro sobre TowerScene', () => {
    expect(CINEMATIC_INTRO_TIMINGS.coverMs).toBe(3000);
    expect(CINEMATIC_INTRO_TIMINGS.coverTitleDelayMs).toBe(500);
    expect(CINEMATIC_INTRO_TIMINGS.titleFadeInMs).toBe(1000);
    expect(CINEMATIC_INTRO_TIMINGS.titleFadeEasing).toEqual([0.37, 0, 0.63, 1]);
    expect(CINEMATIC_INTRO_TOTAL_MS).toBe(7220);

    const sunnyTopic = getTopicById('one-piece')!;

    for (const count of [1, 2, 3, 4]) {
      const participants = SIX_V31_IDS.slice(0, count).map((avatarId, idx) => ({
        id: `p${idx + 1}`,
        name: `Tripulante${idx + 1}`,
        avatarId,
        floor: 1,
        isLocal: idx === 0,
      }));

      const html = renderToStaticMarkup(
        React.createElement(TowerCinematicIntro, {
          topicId: sunnyTopic.id,
          topic: sunnyTopic,
          mode: 'classic',
          modeLabel: 'Torre Clásica',
          participants,
          onComplete: () => {},
        })
      );

      // Both TowerScene underneath AND center-split TopicIntroCover doors mounted simultaneously (no black screen)
      expect(html).toContain('data-testid="tower-intro-scene"');
      expect(html).toContain('data-testid="topic-intro-cover"');
      expect(html).toContain('data-testid="intro-cover-door-left"');
      expect(html).toContain('data-testid="intro-cover-door-right"');
      expect(html).toContain('data-testid="intro-cover-title-block"');
      expect(html).toContain('data-testid="intro-cover-location"');
      expect(html).toContain('Mástil Sunny');
      expect(html).toContain('One Piece');

      for (const p of participants) {
        expect(html).toContain(`data-participant-avatar="${p.avatarId}"`);
      }
    }

    // Verify opening doors translate outward from center (-52% / +52%)
    const openingHtml = renderToStaticMarkup(
      React.createElement(TopicIntroCover, {
        topic: sunnyTopic,
        modeLabel: 'Versus Online',
        source: 'manual',
        embeddedOverlay: true,
        splitState: 'opening',
        participants: [
          { id: 'p1', name: 'Luffy', avatarId: 'luffy_strawhat', floor: 1 },
          { id: 'p2', name: 'Zoro', avatarId: 'zoro_santoryu', floor: 1 },
        ],
      })
    );
    expect(openingHtml).toContain('data-split-state="opening"');
    expect(openingHtml).toContain('translate3d(-52%, 0, 0)');
    expect(openingHtml).toContain('translate3d(52%, 0, 0)');
  });

  it('Fase 2: respeta propiedad de avatares, reparte avatares distintos cuando hay varios desbloqueados e integra selector en pantallas de preparación', () => {
    // Guest owning only classic_climber cannot equip locked avatars even if tampered
    const guestResolved = resolveDistinctOwnedAvatars(
      4,
      ['luffy_strawhat', 'zoro_santoryu', 'naruto_uzumaki', 'goku_saiyan'],
      ['classic_climber'],
      'classic_climber'
    );
    expect(guestResolved).toEqual([
      'classic_climber',
      'classic_climber',
      'classic_climber',
      'classic_climber',
    ]);

    // Player owning 4 V3.1 avatars gets 4 distinct characters by default
    const multiOwned = resolveDistinctOwnedAvatars(
      4,
      undefined,
      ['classic_climber', 'naruto_uzumaki', 'sasuke_uchiha', 'luffy_strawhat', 'zoro_santoryu'],
      'naruto_uzumaki'
    );
    expect(new Set(multiOwned).size).toBe(4);
    expect(multiOwned[0]).toBe('naruto_uzumaki');

    // T3.3-E: Local setup screens (Classic/Infinite, Versus Local, Survival) NO LONGER show redundant avatar pickers
    const topicSelHtml = renderToStaticMarkup(
      React.createElement(TopicSelector, {
        gameMode: 'classic',
        activeAvatarId: 'luffy_strawhat',
        unlockedAvatarIds: ['classic_climber', 'luffy_strawhat'],
        onSelectAvatar: () => {},
        onSelectTopic: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
      })
    );
    expect(topicSelHtml).not.toContain('data-testid="solo-topic-avatar-root"');

    const versusSession: VersusSessionState = {
      redName: 'Rojo',
      blueName: 'Azul',
      redAvatarId: 'goku_saiyan',
      blueAvatarId: 'vegeta_prince',
      redWins: 1,
      blueWins: 0,
      matchesPlayed: 1,
      startingPreference: 'red',
    };
    const versusSetupHtml = renderToStaticMarkup(
      React.createElement(VersusSetupScreen, {
        session: versusSession,
        unlockedAvatarIds: ['classic_climber', 'goku_saiyan', 'vegeta_prince'],
        onUpdateSession: () => {},
        onResetScoreboard: () => {},
        onOpenRoulette: () => {},
        onOpenManualTopics: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
      })
    );
    expect(versusSetupHtml).not.toContain('data-testid="versus-red-avatar-root"');
    expect(versusSetupHtml).not.toContain('data-testid="versus-blue-avatar-root"');

    const survivalCfg: SurvivalConfig = {
      playerCount: 3,
      playerNames: ['A', 'B', 'C', 'D'],
      playerAvatars: ['luffy_strawhat', 'zoro_santoryu', 'naruto_uzumaki', 'classic_climber'],
      initialLives: 3,
      poolFilter: 'all',
      orderMode: 'ordered',
    };
    const survivalSetupHtml = renderToStaticMarkup(
      React.createElement(SurvivalSetupScreen, {
        config: survivalCfg,
        unlockedAvatarIds: ['classic_climber', 'luffy_strawhat', 'zoro_santoryu', 'naruto_uzumaki'],
        onUpdateConfig: () => {},
        onStartMatch: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
      })
    );
    expect(survivalSetupHtml).not.toContain('data-testid="survival-avatar-0-root"');
    expect(survivalSetupHtml).not.toContain('data-testid="survival-avatar-1-root"');
    expect(survivalSetupHtml).not.toContain('data-testid="survival-avatar-2-root"');

    // DevAvatarPreviewModal renders all catalog avatars and is gated behind import.meta.env.DEV in App.tsx
    const devHtml = renderToStaticMarkup(
      React.createElement(DevAvatarPreviewModal, { onClose: () => {} })
    );
    expect(devHtml).toContain('data-testid="dev-avatar-preview-modal"');
    expect(devHtml).toContain('SOLO DEV · SIN IMPACTO EN ECONOMÍA');
    for (const a of AVATAR_CATALOG) {
      expect(devHtml).toContain(a.name);
    }
    expect(readProjectFile('src/App.tsx')).toContain('import.meta.env.DEV');
  });

  it('Fase 3: sustituye TowerVisual por TowerScene en los 5 modos de resultados con los 6 personajes V3.1', () => {
    // Zero TowerVisual imports left in any results screen
    for (const relPath of [
      'src/components/ResultsScreen.tsx',
      'src/components/VersusResultsScreen.tsx',
      'src/components/SurvivalResultsScreen.tsx',
      'src/components/versus-online/VersusPodiumView.tsx',
    ]) {
      const src = readProjectFile(relPath);
      expect(src).not.toContain('TowerVisual');
      expect(src).toContain('TowerScene');
    }

    // 1 & 2. Classic (7-floor Konoha) and Infinite (sliding window Sunny, no summit)
    const classicSummary: GameSummary = {
      gameMode: 'classic',
      topicId: 'naruto',
      topicName: 'Naruto',
      topicMode: 'franchise',
      totalScore: 1400,
      correctCount: 7,
      failedCount: 0,
      unreachedCount: 0,
      successRate: 100,
      totalTimeSeconds: 45,
      bestStreak: 7,
      maxLevelReached: 7,
      completedTower: true,
      rank: 'Leyenda Otaku',
      outcomes: [],
      playedAt: new Date().toISOString(),
    };
    const classicResHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: classicSummary,
        activeAvatarId: 'naruto_uzumaki',
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(classicResHtml).toContain('data-testid="results-tower-scene"');
    expect(classicResHtml).toContain('data-asset-tier="diorama-v2"');
    expect(classicResHtml).toContain('data-avatar-id="naruto_uzumaki"');
    expect(classicResHtml).toContain('data-avatar-animation="victory"');

    const infSummary: GameSummary = {
      ...classicSummary,
      gameMode: 'infinite',
      topicId: 'one-piece',
      topicName: 'One Piece',
      completedTower: false,
      isNewInfiniteRecord: false,
      correctCount: 14,
      maxLevelReached: 14,
    };
    const infResHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: infSummary,
        activeAvatarId: 'luffy_strawhat',
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(infResHtml).toContain('data-testid="results-tower-scene"');
    expect(infResHtml).toContain('data-floor="14"');
    expect(infResHtml).toContain('data-avatar-id="luffy_strawhat"');

    // 3. Versus Local Results (Goku vs Vegeta on Sunny)
    const versusSummary: VersusMatchSummary = {
      topicId: 'one-piece',
      topicName: 'One Piece',
      topicMode: 'franchise',
      topicSource: 'manual',
      redName: 'GokuTeam',
      blueName: 'VegetaTeam',
      redAvatarId: 'goku_saiyan',
      blueAvatarId: 'vegeta_prince',
      winnerTeam: 'red',
      loserTeam: 'blue',
      finishReason: 'timeout',
      decisiveFloor: 5,
      decisivePrompt: 'Pregunta P5',
      decisiveValidAnswers: ['Luffy'],
      redScore: 500,
      blueScore: 400,
      redFloorsCleared: 3,
      blueFloorsCleared: 2,
      redFastestSeconds: 4,
      blueFastestSeconds: 5,
      outcomes: [],
      playedAt: new Date().toISOString(),
    };
    const versusResHtml = renderToStaticMarkup(
      React.createElement(VersusResultsScreen, {
        summary: versusSummary,
        session: {
          redName: 'GokuTeam',
          blueName: 'VegetaTeam',
          redAvatarId: 'goku_saiyan',
          blueAvatarId: 'vegeta_prince',
          redWins: 1,
          blueWins: 0,
          matchesPlayed: 1,
          startingPreference: 'red',
        },
        onRematch: () => {},
        onSpinRoulette: () => {},
        onChangeTopic: () => {},
        onEditTeams: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(versusResHtml).toContain('data-testid="versus-results-tower-scene"');
    expect(versusResHtml).toContain('data-avatar-id="goku_saiyan"');
    expect(versusResHtml).toContain('data-avatar-id="vegeta_prince"');

    // 4. Survival Results (4 V3.1 avatars)
    const survivalSummary: SurvivalMatchSummary = {
      config: {
        playerCount: 4,
        playerNames: ['P1', 'P2', 'P3', 'P4'],
        playerAvatars: ['zoro_santoryu', 'sasuke_uchiha', 'luffy_strawhat', 'naruto_uzumaki'],
        initialLives: 2,
        poolFilter: 'all',
        orderMode: 'ordered',
      },
      winner: {
        id: 'sp1',
        slot: 0,
        name: 'P1',
        avatarId: 'zoro_santoryu',
        lives: 1,
        maxLives: 2,
        eliminated: false,
        eliminatedAtOrder: null,
        floorsCleared: 6,
        score: 800,
        fastestSeconds: 3,
        towersSurvived: 2,
      },
      podium: [
        {
          id: 'sp1',
          slot: 0,
          name: 'P1',
          avatarId: 'zoro_santoryu',
          lives: 1,
          maxLives: 2,
          eliminated: false,
          eliminatedAtOrder: null,
          floorsCleared: 6,
          score: 800,
          fastestSeconds: 3,
          towersSurvived: 2,
        },
        {
          id: 'sp2',
          slot: 1,
          name: 'P2',
          avatarId: 'sasuke_uchiha',
          lives: 0,
          maxLives: 2,
          eliminated: true,
          eliminatedAtOrder: 1,
          floorsCleared: 4,
          score: 500,
          fastestSeconds: 4,
          towersSurvived: 1,
        },
      ],
      totalFloorsCleared: 10,
      totalTowersPlayed: 2,
      towerHistory: [
        {
          roundNumber: 2,
          topicId: 'naruto',
          topicName: 'Naruto',
          floorsCleared: 4,
          fallenPlayerSlot: 1,
          fallenPlayerName: 'P2',
          fallenPlayerEliminated: true,
          fallenPlayerRemainingLives: 0,
          finishReason: 'timeout',
          decisiveFloor: 5,
          decisivePrompt: 'Pregunta',
          decisiveValidAnswers: ['Itachi'],
        },
      ],
      playedAt: new Date().toISOString(),
    };
    const survivalResHtml = renderToStaticMarkup(
      React.createElement(SurvivalResultsScreen, {
        summary: survivalSummary,
        onPlayAgain: () => {},
        onEditSetup: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(survivalResHtml).toContain('data-testid="survival-results-tower-scene"');
    expect(survivalResHtml).toContain('data-avatar-id="zoro_santoryu"');
    expect(survivalResHtml).toContain('data-avatar-id="sasuke_uchiha"');

    // 5. Versus Online Podium View
    const podiumHtml = renderToStaticMarkup(
      React.createElement(VersusPodiumView, {
        topicId: 'naruto',
        topicName: 'Naruto',
        roomCode: 'WIN123',
        localPlayerId: 'vp1',
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onVoteRematch: () => {},
        onLeaveRoom: () => {},
        versus: {
          matchPhase: 'podium',
          roundId: 4,
          isSuddenDeath: false,
          suddenDeathRound: 0,
          currentFloor: 5,
          introEndsAt: null,
          roundEndsAt: null,
          revealEndsAt: null,
          rematchEndsAt: Date.now() + 15000,
          currentQuestion: null,
          globalUsedAnswers: [],
          reveal: null,
          isTie: false,
          hasWinner: true,
          winnerPlayerIds: ['vp1'],
          players: [
            {
              id: 'vp1',
              slot: 0,
              name: 'Campeon',
              avatarId: 'naruto_uzumaki',
              isHost: true,
              connected: true,
              participationState: 'active',
              currentFloor: 5,
              hasAnsweredCurrentRound: true,
              isValidatingCurrentRound: false,
              wrongAttemptsCurrentRound: 0,
              effectiveDeadlineAt: null,
              answeredAtMs: null,
              eliminatedAtRound: null,
              placement: 1,
              score: 900,
              correctAnswers: 4,
              wins: 1,
              rematchVote: 'pending',
            },
            {
              id: 'vp2',
              slot: 1,
              name: 'Rival',
              avatarId: 'sasuke_uchiha',
              isHost: false,
              connected: true,
              participationState: 'eliminated',
              currentFloor: 4,
              hasAnsweredCurrentRound: false,
              isValidatingCurrentRound: false,
              wrongAttemptsCurrentRound: 1,
              effectiveDeadlineAt: null,
              answeredAtMs: null,
              eliminatedAtRound: 4,
              placement: 2,
              score: 600,
              correctAnswers: 3,
              wins: 0,
              rematchVote: 'pending',
            },
          ],
        },
      })
    );
    expect(podiumHtml).toContain('data-testid="versus-podium-tower-scene"');
    expect(podiumHtml).toContain('data-avatar-id="naruto_uzumaki"');
    expect(podiumHtml).toContain('data-avatar-id="sasuke_uchiha"');

    // OwnedAvatarQuickPicker direct check
    const pickerHtml = renderToStaticMarkup(
      React.createElement(OwnedAvatarQuickPicker, {
        selectedAvatarId: 'classic_climber',
        unlockedAvatarIds: ['classic_climber'],
        onSelectAvatar: () => {},
      })
    );
    expect(pickerHtml).toContain('Escalador Clásico');
  });
});
