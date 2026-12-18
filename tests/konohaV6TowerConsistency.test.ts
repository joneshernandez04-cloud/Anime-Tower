import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TowerScene } from '../src/components/tower/TowerScene';
import { TowerRushArenaView } from '../src/components/tower-rush/TowerRushArenaView';
import { TowerRushPodiumView } from '../src/components/tower-rush/TowerRushPodiumView';
import { VersusMultiTowerVisual } from '../src/components/versus-online/VersusMultiTowerVisual';
import type { TowerRushPublicState, VersusPlayerPublicState } from '../src/game/roomTypes';

describe('Fase 4.2 — Konoha V6 en todos los modos y Podio Tower Rush', () => {
  it('renderiza konoha_tower_v6.png en modo local, Versus Online, Supervivencia Online y Tower Rush (7 y 10 pisos) sin usar konoha_inf_*', () => {
    const localHtml = renderToStaticMarkup(
      React.createElement(TowerScene, {
        topicId: 'naruto',
        towerId: 'konoha',
        mode: 'classic',
        participants: [{ id: 'p1', name: 'Naruto', floor: 1 }],
        focusFloor: 1,
      })
    );
    expect(localHtml).toContain('konoha_tower_v6.png');

    const versusPlayers: VersusPlayerPublicState[] = [
      {
        id: 'p1',
        slot: 0,
        name: 'Naruto',
        avatarId: 'naruto_uzumaki',
        isHost: true,
        connected: true,
        participationState: 'active',
        currentFloor: 3,
        hasAnsweredCurrentRound: false,
        isValidatingCurrentRound: false,
        wrongAttemptsCurrentRound: 0,
        effectiveDeadlineAt: null,
        answeredAtMs: null,
        eliminatedAtRound: null,
        placement: null,
        score: 200,
        correctAnswers: 2,
        wins: 0,
        rematchVote: 'pending',
      },
    ];
    const versusHtml = renderToStaticMarkup(
      React.createElement(VersusMultiTowerVisual, {
        topicId: 'naruto',
        towerId: 'konoha',
        currentFloor: 3,
        roundId: 3,
        matchPhase: 'round_open',
        players: versusPlayers,
        localPlayerId: 'p1',
        advancedPlayerIds: [],
        isSuddenDeath: false,
      })
    );
    expect(versusHtml).toContain('konoha_tower_v6.png');
    expect(versusHtml).not.toContain('konoha_inf_');

    const survivalHtml = renderToStaticMarkup(
      React.createElement(TowerScene, {
        topicId: 'naruto',
        towerId: 'konoha',
        mode: 'infinite',
        participants: [{ id: 'p1', name: 'Sasuke', floor: 5 }],
        focusFloor: 5,
      })
    );
    expect(survivalHtml).toContain('konoha_tower_v6.png');
    expect(survivalHtml).not.toContain('konoha_inf_');

    for (const totalFloors of [7, 10] as const) {
      const rushState: TowerRushPublicState = {
        matchPhase: 'playing',
        totalFloors,
        introEndsAt: null,
        rematchEndsAt: null,
        myQuestion: {
          questionId: 'q1',
          level: 1,
          difficulty: 'Fácil',
          prompt: 'Pregunta de prueba',
          trapTier: 'bait',
        },
        myUsedAnswers: [],
        players: [
          {
            id: 'p1',
            slot: 0,
            name: 'Naruto',
            avatarId: 'naruto_uzumaki',
            isHost: true,
            connected: true,
            status: 'racing',
            currentFloor: totalFloors,
            highestFloorReached: totalFloors,
            floorsCompletedByAnswer: 0,
            correctAnswers: 0,
            wrongAttempts: 0,
            wrongAttemptsCurrentFloor: 0,
            isValidatingCurrentFloor: false,
            floorStartedAtMs: Date.now(),
            floorEndsAt: Date.now() + 30_000,
            effectiveDeadlineAt: Date.now() + 30_000,
            totalCorrectTimeMs: 0,
            placement: null,
            wins: 0,
            rematchVote: 'pending',
          },
        ],
        winnerPlayerId: null,
        hasWinner: false,
        winnerElapsedMs: null,
      };
      const rushHtml = renderToStaticMarkup(
        React.createElement(TowerRushArenaView, {
          topicId: 'naruto',
          towerId: 'konoha',
          topicName: 'Naruto',
          roomCode: 'ABC123',
          towerRush: rushState,
          localPlayerId: 'p1',
          clockOffsetMs: 0,
          privateFeedback: null,
          errorBanner: null,
          isReconnecting: false,
          soundEnabled: true,
          onToggleSound: () => {},
          onOpenSettings: () => {},
          onSubmitAnswer: () => {},
          onLeaveRoom: () => {},
        })
      );
      expect(rushHtml).toContain('konoha_tower_v6.png');
      expect(rushHtml).not.toContain('konoha_inf_');
      expect(rushHtml).toContain(`META P${totalFloors}`);
    }
  });

  it('mantiene Sunny sin regresiones en modos local y online', () => {
    const sunnyHtml = renderToStaticMarkup(
      React.createElement(TowerScene, {
        topicId: 'one-piece',
        towerId: 'sunny',
        mode: 'infinite',
        maxFloors: 10,
        participants: [{ id: 'p1', name: 'Luffy', floor: 4 }],
        focusFloor: 4,
      })
    );
    expect(sunnyHtml).toContain('sunny_inf_base.png');
    expect(sunnyHtml).toContain('sunny_inf_mod_');
    expect(sunnyHtml).not.toContain('konoha_tower_v6.png');
  });

  it('TowerRushPodiumView muestra resumen de preguntas, tiempo exacto del ganador, botón VOLVER A LA SALA sin contador y cierre sin ganador', () => {
    const winState: TowerRushPublicState = {
      matchPhase: 'podium',
      totalFloors: 7,
      introEndsAt: null,
      rematchEndsAt: null,
      myQuestion: null,
      myUsedAnswers: [],
      players: [
        {
          id: 'p1',
          slot: 0,
          name: 'Luffy',
          avatarId: 'luffy_strawhat',
          isHost: true,
          connected: true,
          status: 'won',
          currentFloor: 7,
          highestFloorReached: 7,
          floorsCompletedByAnswer: 7,
          correctAnswers: 7,
          wrongAttempts: 1,
          wrongAttemptsCurrentFloor: 0,
          isValidatingCurrentFloor: false,
          floorStartedAtMs: null,
          floorEndsAt: null,
          effectiveDeadlineAt: null,
          totalCorrectTimeMs: 42_000,
          placement: 1,
          wins: 1,
          rematchVote: 'pending',
        },
      ],
      winnerPlayerId: 'p1',
      hasWinner: true,
      winnerElapsedMs: 154_000, // 02:34
      questionRecap: Array.from({ length: 7 }, (_, i) => ({
        floor: i + 1,
        question: `Pregunta del piso ${i + 1}`,
        possibleAnswers: [`Obvia ${i + 1}`, `Alternativa ${i + 1}`],
        mostObviousAnswer: `Obvia ${i + 1}`,
      })),
    };

    const winHtml = renderToStaticMarkup(
      React.createElement(TowerRushPodiumView, {
        topicId: 'one-piece',
        towerId: 'sunny',
        topicName: 'One Piece',
        roomCode: 'XYZ789',
        towerRush: winState,
        localPlayerId: 'p1',
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onReturnToLobby: () => {},
        onLeaveRoom: () => {},
      })
    );

    expect(winHtml).toContain('¡TORRE COMPLETADA!');
    expect(winHtml).toContain('Ganador: Luffy');
    expect(winHtml).toContain('Tiempo de finalización: 02:34');
    expect(winHtml).toContain('RECORRIDO DE LA TORRE');
    expect(winHtml).toContain('Pregunta del piso 7');
    expect(winHtml).toContain('Más obvia: Obvia 1');
    expect(winHtml).toContain('Alternativa 1');
    expect(winHtml).toContain('VOLVER A LA SALA');
    expect(winHtml).not.toContain('REVANCHA');

    // No-winner case
    const noWinState: TowerRushPublicState = {
      ...winState,
      players: [{ ...winState.players[0], status: 'locked_timeout', wins: 0 }],
      winnerPlayerId: null,
      hasWinner: false,
      winnerElapsedMs: null,
    };
    const noWinHtml = renderToStaticMarkup(
      React.createElement(TowerRushPodiumView, {
        topicId: 'one-piece',
        towerId: 'sunny',
        topicName: 'One Piece',
        roomCode: 'XYZ789',
        towerRush: noWinState,
        localPlayerId: 'p1',
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onReturnToLobby: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(noWinHtml).toContain('Sin ganador — Torre sin completar');
    expect(noWinHtml).not.toContain('Tiempo de finalización');
    expect(noWinHtml).not.toContain('¡TORRE COMPLETADA!');
  });
});
