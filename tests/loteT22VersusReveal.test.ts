import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { VersusArenaView } from '../src/components/versus-online/VersusArenaView';
import { VersusMultiTowerVisual } from '../src/components/versus-online/VersusMultiTowerVisual';
import { VersusSealedAnswersPanel } from '../src/components/versus-online/VersusSealedAnswersPanel';
import {
  computeRevealTimelineSnapshot,
  computeVersusRevealBounds,
  computeVersusRevealDurationMs,
  orderSealedGroupsDeterministically,
  VERSUS_REVEAL_SCHEDULE,
} from '../src/components/versus-online/versusRevealTimeline';
import type {
  VersusPlayerPublicState,
  VersusPublicState,
  VersusRoundRevealState,
} from '../src/game/roomTypes';

function makePlayer(
  overrides: Partial<VersusPlayerPublicState> & {
    id: string;
    name: string;
    slot: 0 | 1 | 2 | 3;
  }
): VersusPlayerPublicState {
  return {
    avatarId: 'classic_climber',
    isHost: overrides.slot === 0,
    connected: true,
    participationState: 'active',
    currentFloor: 2,
    hasAnsweredCurrentRound: true,
    isValidatingCurrentRound: false,
    wrongAttemptsCurrentRound: 0,
    effectiveDeadlineAt: null,
    answeredAtMs: null,
    eliminatedAtRound: null,
    placement: null,
    score: 100,
    correctAnswers: 1,
    wins: 0,
    rematchVote: 'pending',
    ...overrides,
  };
}

describe('LOTE T2.2 · Animación de Respuestas Selladas y Revelación en Versus Online', () => {
  const fourPlayers: VersusPlayerPublicState[] = [
    makePlayer({ id: 'p1', name: 'NarutoFan', slot: 0, currentFloor: 2 }),
    makePlayer({ id: 'p2', name: 'SasukePro', slot: 1, currentFloor: 2 }),
    makePlayer({ id: 'p3', name: 'SakuraHeal', slot: 2, currentFloor: 2 }),
    makePlayer({
      id: 'p4',
      name: 'RockLee',
      slot: 3,
      currentFloor: 1,
      participationState: 'eliminated',
      eliminatedAtRound: 1,
      hasAnsweredCurrentRound: false,
      wrongAttemptsCurrentRound: 2,
    }),
  ];

  const threePlayerDurationMs = computeVersusRevealDurationMs({
    playerAnswerCount: 3,
    canonicalGroupCount: 3,
  });

  const fourPlayerReveal: VersusRoundRevealState = {
    roundId: 1,
    sealedGroups: [
      { canonicalId: 'sakura', canonicalName: 'Sakura Haruno', playerIds: ['p3'], count: 1 },
      { canonicalId: 'naruto', canonicalName: 'Naruto Uzumaki', playerIds: ['p1'], count: 1 },
      { canonicalId: 'sasuke', canonicalName: 'Sasuke Uchiha', playerIds: ['p2'], count: 1 },
    ],
    noAnswerPlayerIds: ['p4'],
    wrongAttemptsByPlayerId: { p1: 0, p2: 0, p3: 0, p4: 2 },
    validReferenceAnswers: ['Kakashi Hatake', 'Itachi Uchiha'],
    eliminatedPlayerIds: ['p4'],
    advancedPlayerIds: ['p1', 'p2', 'p3'],
    revealStartedAt: 100_000,
    revealEndsAt: 100_000 + threePlayerDurationMs,
  };

  it('ordena respuestas canónicas de forma determinista por slot del participante', () => {
    const ordered = orderSealedGroupsDeterministically(
      fourPlayerReveal.sealedGroups,
      fourPlayers
    );
    expect(ordered.map((g) => g.canonicalId)).toEqual([
      'naruto',
      'sasuke',
      'sakura',
    ]);
  });

  it('progresa en 3 fases estrictas (T3.4): aparición 1 a 1 (con SIN RESPUESTA) -> tachado simultáneo -> vuelo por grupo -> resultados -> ascenso', () => {
    const bounds = computeVersusRevealBounds({
      playerAnswerCount: 3,
      noAnswerCount: 1,
      canonicalGroupCount: 3,
    });
    const revealStartedAt = 100_000;
    const revealEndsAt = revealStartedAt + bounds.totalDurationMs;

    // FASE 1: aparición 1 a 1 (en t=100ms solo 1 visible, cero tachados, cero vuelos)
    const sReveal1 = computeRevealTimelineSnapshot({
      playerAnswerCount: 3,
      noAnswerCount: 1,
      groupCount: 3,
      revealStartedAt,
      revealEndsAt,
      nowMs: revealStartedAt + 100,
    });
    expect(sReveal1.stage).toBe('sealing');
    expect(sReveal1.sealingSubPhase).toBe('reveal');
    expect(sReveal1.revealedPlayerCount).toBe(1);
    expect(sReveal1.simultaneousStrikeProgress).toBe(0);
    expect(sReveal1.flyingGroupIndex).toBe(-1);
    expect(sReveal1.completedSealedCount).toBe(0);
    expect(sReveal1.canStartAscent).toBe(false);

    // FASE 2: tachado SIMULTÁNEO (todas las 4 tarjetas ya visibles; ningún vuelo comienza aún)
    const sStrike = computeRevealTimelineSnapshot({
      playerAnswerCount: 3,
      noAnswerCount: 1,
      groupCount: 3,
      revealStartedAt,
      revealEndsAt,
      nowMs: revealStartedAt + bounds.phase2StartMs + 250,
    });
    expect(sStrike.stage).toBe('sealing');
    expect(sStrike.sealingSubPhase).toBe('strike');
    expect(sStrike.revealedPlayerCount).toBe(4);
    expect(sStrike.simultaneousStrikeProgress).toBeGreaterThan(0);
    expect(sStrike.simultaneousStrikeProgress).toBeLessThan(1);
    expect(sStrike.flyingGroupIndex).toBe(-1);
    expect(sStrike.completedSealedCount).toBe(0);

    // FASE 3: vuelo 1 a 1 por grupo canónico (grupo 0 volando; luego reconexión en grupo 2 con 2 ya sellados)
    const sFly0 = computeRevealTimelineSnapshot({
      playerAnswerCount: 3,
      noAnswerCount: 1,
      groupCount: 3,
      revealStartedAt,
      revealEndsAt,
      nowMs: revealStartedAt + bounds.phase3StartMs + 200,
    });
    expect(sFly0.sealingSubPhase).toBe('fly');
    expect(sFly0.allStruck).toBe(true);
    expect(sFly0.flyingGroupIndex).toBe(0);
    expect(sFly0.completedSealedCount).toBe(0);

    const flyStride =
      VERSUS_REVEAL_SCHEDULE.flyPerGroupMs + VERSUS_REVEAL_SCHEDULE.flyGapMs;
    const sReconnect = computeRevealTimelineSnapshot({
      playerAnswerCount: 3,
      noAnswerCount: 1,
      groupCount: 3,
      revealStartedAt,
      revealEndsAt,
      nowMs: revealStartedAt + bounds.phase3StartMs + 2 * flyStride + 150,
    });
    expect(sReconnect.stage).toBe('sealing');
    expect(sReconnect.sealingSubPhase).toBe('fly');
    expect(sReconnect.flyingGroupIndex).toBe(2);
    expect(sReconnect.completedSealedCount).toBe(2);
    expect(sReconnect.canStartAscent).toBe(false);

    // Sin etapa results tras post-vuelo: pasa DIRECTO a 'ascend' (quita cuadro y comienza escalar)
    const sAscend = computeRevealTimelineSnapshot({
      playerAnswerCount: 3,
      noAnswerCount: 1,
      groupCount: 3,
      revealStartedAt,
      revealEndsAt,
      nowMs: revealStartedAt + bounds.postFlightEndMs + 50,
    });
    expect(sAscend.stage).toBe('ascend');
    expect(sAscend.canStartAscent).toBe(true);
  });

  it('muestra aparición 1 a 1 incluyendo SIN RESPUESTA, tachado simultáneo y no muestra bloque final durante sealing', () => {
    const bounds = computeVersusRevealBounds({
      playerAnswerCount: 3,
      noAnswerCount: 1,
      canonicalGroupCount: 3,
    });
    const timeline = computeRevealTimelineSnapshot({
      playerAnswerCount: 3,
      noAnswerCount: 1,
      groupCount: 3,
      revealStartedAt: 100_000,
      revealEndsAt: 100_000 + bounds.totalDurationMs,
      nowMs: 100_000 + bounds.phase2StartMs + 250, // inside simultaneous strike phase
    });

    const html = renderToStaticMarkup(
      React.createElement(VersusSealedAnswersPanel, {
        reveal: fourPlayerReveal,
        players: fourPlayers,
        localPlayerId: 'p1',
        timeline,
      })
    );

    expect(html).toContain('TACHANDO RESPUESTAS · RONDA 1');
    expect(html).toContain('data-testid="reveal-strikethrough-bar"');
    expect(html).toContain('Naruto Uzumaki');
    expect(html).toContain('Sasuke Uchiha');
    expect(html).toContain('Sakura Haruno');
    expect(html).toContain('SIN RESPUESTA');
    expect(html).not.toContain('data-testid="sealed-no-answer-block"');
  });

  it('retiene a los supervivientes en el piso origen y al eliminado de pie hasta canStartAscent=true', () => {
    const htmlHold = renderToStaticMarkup(
      React.createElement(VersusMultiTowerVisual, {
        variant: 'stage',
        topicId: 'naruto',
        currentFloor: 2,
        roundId: 1,
        matchPhase: 'round_reveal',
        players: fourPlayers,
        localPlayerId: 'p1',
        advancedPlayerIds: ['p1', 'p2', 'p3'],
        isSuddenDeath: false,
        canStartAscent: false,
      })
    );

    // Survivors held at floor 1 (origin) before climb starts
    expect(htmlHold).toContain('data-player-id="p1" data-floor="1"');
    expect(htmlHold).toContain('data-player-id="p2" data-floor="1"');
    expect(htmlHold).toContain('data-player-id="p3" data-floor="1"');
    // Newly eliminated in round 1 does NOT play defeat yet while reading answers
    expect(htmlHold).not.toContain('data-avatar-animation="defeat"');

    const htmlAscend = renderToStaticMarkup(
      React.createElement(VersusMultiTowerVisual, {
        variant: 'stage',
        topicId: 'naruto',
        currentFloor: 2,
        roundId: 1,
        matchPhase: 'round_reveal',
        players: fourPlayers,
        localPlayerId: 'p1',
        advancedPlayerIds: ['p1', 'p2', 'p3'],
        isSuddenDeath: false,
        canStartAscent: true,
      })
    );

    // Survivors advance together to floor 2 while p4 plays defeat simultaneously on floor 1
    expect(htmlAscend).toContain('data-player-id="p1" data-floor="2"');
    expect(htmlAscend).toContain('data-player-id="p2" data-floor="2"');
    expect(htmlAscend).toContain('data-player-id="p3" data-floor="2"');
    expect(htmlAscend).toContain('data-player-id="p4" data-floor="1"');
    expect(htmlAscend).toContain('data-avatar-animation="defeat"');
  });

  it('retiene respuestas nuevas en TowerSealedAnswersWidget hasta que termina su vuelo', () => {
    const now = Date.now();
    const durMs = computeVersusRevealDurationMs({
      playerAnswerCount: 2,
      canonicalGroupCount: 2,
    });
    const versus: VersusPublicState = {
      matchPhase: 'round_reveal',
      roundId: 1,
      isSuddenDeath: false,
      suddenDeathRound: 0,
      currentFloor: 2,
      introEndsAt: null,
      roundEndsAt: null,
      revealEndsAt: now + durMs,
      rematchEndsAt: null,
      currentQuestion: {
        questionId: 'q1',
        level: 1,
        difficulty: 'Fácil',
        prompt: 'Menciona un miembro del Equipo 7.',
        trapTier: 'bait',
      },
      globalUsedAnswers: [
        { level: 1, canonicalName: 'Naruto Uzumaki', playerSlot: 0, playerName: 'NarutoFan' },
        { level: 1, canonicalName: 'Sasuke Uchiha', playerSlot: 1, playerName: 'SasukePro' },
      ],
      reveal: {
        ...fourPlayerReveal,
        sealedGroups: fourPlayerReveal.sealedGroups.slice(1, 3),
        revealStartedAt: now,
        revealEndsAt: now + durMs,
      },
      players: fourPlayers,
      isTie: false,
      winnerPlayerIds: [],
      hasWinner: false,
    };

    const html = renderToStaticMarkup(
      React.createElement(VersusArenaView, {
        topicId: 'naruto',
        topicName: 'Naruto',
        roomCode: 'T22TST',
        versus,
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        privateFeedback: null,
        errorBanner: null,
        isReconnecting: false,
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onSubmitAnswer: () => {},
        onSpectateLeave: () => {},
        onLeaveRoom: () => {},
      })
    );

    // At t = 0 of round_reveal, neither item has landed in RESPUESTAS SELLADAS yet
    expect(html).toContain('data-testid="versus-sealed-answers-panel"');
    expect(html).toContain('Aún no hay respuestas selladas');
  });
});
