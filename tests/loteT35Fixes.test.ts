import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TopicIntroCover } from '../src/components/TopicIntroCover';
import { TowerCinematicIntro } from '../src/components/tower/TowerCinematicIntro';
import { VersusArenaView } from '../src/components/versus-online/VersusArenaView';
import { VersusPodiumView } from '../src/components/versus-online/VersusPodiumView';
import { VersusSealedAnswersPanel } from '../src/components/versus-online/VersusSealedAnswersPanel';
import {
  computeRevealTimelineSnapshot,
  computeVersusRevealBounds,
  VERSUS_REVEAL_SCHEDULE,
} from '../src/components/versus-online/versusRevealTimeline';
import { getTopicById } from '../src/game/catalog';
import type {
  VersusPlayerPublicState,
  VersusPublicState,
  VersusRoundRevealState,
} from '../src/game/roomTypes';
import type { TowerQuestion } from '../src/game/types';
import { VersusMatchEngine } from '../src/server/versusMatchEngine';
import { VersusInfiniteQuestionQueue } from '../src/server/versusQuestionProvider';

function makeSuddenDeathQuestion(idx: number): TowerQuestion {
  return {
    id: `sd_q_${idx}`,
    level: 12,
    topicId: 'naruto',
    topicName: 'Naruto',
    difficulty: 'Trampa extrema',
    difficultyTag: 'extremo',
    thematicTags: ['test'],
    prompt: `Pregunta de muerte súbita #${idx}`,
    mostObviousAnswer: `Respuesta ${idx}`,
    mostObviousCanonicalId: `ans_${idx}`,
    trapSourceLevel: 12,
    trapTier: 'extreme',
    obviousAnswers: [`Respuesta ${idx}`],
    knownAnswers: [
      {
        canonicalId: `ans_${idx}_a`,
        canonicalName: `Ninjas ${idx} A`,
        aliases: [`ninjas ${idx} a`, `a${idx}`],
      },
      {
        canonicalId: `ans_${idx}_b`,
        canonicalName: `Ninjas ${idx} B`,
        aliases: [`ninjas ${idx} b`, `b${idx}`],
      },
    ],
    closedCanonicalPool: true,
    referenceNotes: '',
  };
}

describe('T3.5 — Correcciones de Intro, Podio Online, Muerte Súbita (máx 3) y Respuestas Válidas', () => {
  it('1. Separa títulos: TopicIntroCover muestra temática inmediata (sin animación ni torre) y TowerCinematicIntro muestra título de torre en la cima', () => {
    const naruto = getTopicById('naruto')!;
    const coverHtml = renderToStaticMarkup(
      React.createElement(TopicIntroCover, {
        topic: naruto,
        modeLabel: 'Torre Clásica',
        source: 'manual',
      })
    );
    expect(coverHtml).toContain(`>${naruto.name}<`);
    expect(coverHtml).not.toContain('Anime Tower');
    expect(coverHtml).not.toContain('>Konoha<');
    // Immediate title block (div, NOT animated blur/opacity motion.div)
    expect(coverHtml).toContain('<div data-testid="intro-cover-title-block">');

    for (const [topicId, towerId, expectedTitle] of [
      ['naruto', 'anime-tower', 'Anime Tower'],
      ['naruto', 'konoha', 'Konoha'],
      ['one-piece', 'sunny', 'Mástil Sunny'],
    ] as const) {
      const introHtml = renderToStaticMarkup(
        React.createElement(TowerCinematicIntro, {
          topicId,
          towerId,
          mode: 'infinite',
          modeLabel: 'Versus Online',
          participants: [{ id: 'p1', name: 'P1', avatarId: 'classic_climber', floor: 1 }],
          syncEndsAtMs: Date.now() + 2800, // after doors open (phase='full')
          onComplete: () => {},
        })
      );
      expect(introHtml).toContain('data-testid="tower-intro-tower-title"');
      expect(introHtml).toContain(`data-tower-id="${towerId}"`);
      expect(introHtml).toContain(`>${expectedTitle}<`);
    }
  });

  it('2. Podio online muestra botón VOLVER A LA SALA para el anfitrión y dispara returnToLobby sin esperar cuenta regresiva', () => {
    const players: VersusPlayerPublicState[] = [
      {
        id: 'host',
        slot: 0,
        name: 'Host',
        avatarId: 'classic_climber',
        isHost: true,
        connected: true,
        participationState: 'finished',
        currentFloor: 3,
        hasAnsweredCurrentRound: true,
        isValidatingCurrentRound: false,
        wrongAttemptsCurrentRound: 0,
        effectiveDeadlineAt: null,
        answeredAtMs: 1000,
        eliminatedAtRound: null,
        placement: 1,
        score: 200,
        correctAnswers: 2,
        wins: 1,
        rematchVote: 'pending',
      },
      {
        id: 'guest',
        slot: 1,
        name: 'Invitado',
        avatarId: 'classic_climber',
        isHost: false,
        connected: true,
        participationState: 'eliminated',
        currentFloor: 2,
        hasAnsweredCurrentRound: false,
        isValidatingCurrentRound: false,
        wrongAttemptsCurrentRound: 1,
        effectiveDeadlineAt: null,
        answeredAtMs: null,
        eliminatedAtRound: 2,
        placement: 2,
        score: 100,
        correctAnswers: 1,
        wins: 0,
        rematchVote: 'pending',
      },
    ];
    const versus: VersusPublicState = {
      matchPhase: 'podium',
      roundId: 2,
      isSuddenDeath: false,
      suddenDeathRound: 0,
      currentFloor: 3,
      introEndsAt: null,
      roundEndsAt: null,
      revealEndsAt: null,
      rematchEndsAt: Date.now() + 20_000,
      currentQuestion: null,
      globalUsedAnswers: [],
      reveal: null,
      players,
      isTie: false,
      winnerPlayerIds: ['host'],
      hasWinner: true,
    };

    const hostHtml = renderToStaticMarkup(
      React.createElement(VersusPodiumView, {
        topicId: 'naruto',
        towerId: 'anime-tower',
        topicName: 'Naruto',
        roomCode: 'XYZ123',
        versus: {
          ...versus,
          players: players.map((p) =>
            p.id === 'host' ? { ...p, rematchVote: 'accepted' as const } : p
          ),
        },
        localPlayerId: 'host',
        decisiveValidAnswers: ['Sasuke Uchiha', 'Kakashi Hatake'],
        soundEnabled: true,
        onToggleSound: vi.fn(),
        onOpenSettings: vi.fn(),
        onVoteRematch: vi.fn(),
        onReturnToLobby: vi.fn(),
        onLeaveRoom: vi.fn(),
      })
    );
    expect(hostHtml).toContain('data-testid="versus-podium-actions-grid"');
    expect(hostHtml).toContain('sm:grid-cols-3');
    expect(hostHtml).toContain('data-testid="versus-podium-return-lobby-btn"');
    expect(hostHtml).toContain('VOLVER A LA SALA');
    expect(hostHtml).toContain('data-testid="versus-podium-rematch-btn"');
    expect(hostHtml).toContain('data-testid="versus-podium-exit-btn"');
    expect(hostHtml).toContain('Host ha pulsado REVANCHA');
    expect(hostHtml).toContain('data-testid="versus-podium-valid-answers"');
    expect(hostHtml).toContain('Sasuke Uchiha · Kakashi Hatake');

    const guestHtml = renderToStaticMarkup(
      React.createElement(VersusPodiumView, {
        topicId: 'naruto',
        towerId: 'anime-tower',
        topicName: 'Naruto',
        roomCode: 'XYZ123',
        versus,
        localPlayerId: 'guest',
        soundEnabled: true,
        onToggleSound: vi.fn(),
        onOpenSettings: vi.fn(),
        onVoteRematch: vi.fn(),
        onReturnToLobby: vi.fn(),
        onLeaveRoom: vi.fn(),
      })
    );
    expect(guestHtml).not.toContain('data-testid="versus-podium-return-lobby-btn"');
  });

  it('3. Muerte Súbita dura máximo 3 rondas en servidor y declara EMPATE sin generar una 4ª ronda', async () => {
    vi.useFakeTimers();
    let finishPayload: {
      isTie: boolean;
      winnerId: string | null;
      finishReason: string;
    } | null = null;

    const queue = new VersusInfiniteQuestionQueue({
      topicId: 'naruto',
      useAi: false,
    });
    // Pre-seed deterministic questions (1 normal + 3 sudden death)
    vi.spyOn(queue, 'getQuestionForRound').mockImplementation(({ floor }: { floor: number }) => ({
      question: makeSuddenDeathQuestion(floor),
      opaqueQuestionId: `op_${floor}`,
    }));

    const engine = new VersusMatchEngine({
      topicId: 'naruto',
      topicName: 'Naruto',
      useAi: false,
      introDurationMs: 0,
      roundDurationMs: 200,
      revealDurationMs: 0,
      rematchDurationMs: 5000,
      questionQueue: queue,
      callbacks: {
        onPrivatePlayerMessage: vi.fn(),
        onStateChanged: vi.fn(),
        onHostChanged: vi.fn(),
        onMatchStarted: vi.fn(),
        onMatchFinished: (res) => {
          finishPayload = {
            isTie: res.isTie,
            winnerId: res.winnerId,
            finishReason: res.finishReason,
          };
        },
        onKickNonRematchPlayers: vi.fn(),
        onReturnToLobby: vi.fn(),
        onRoomClosed: vi.fn(),
      },
    });

    engine.startMatch(
      [
        { id: 'p1', slot: 0, name: 'J1', avatarId: 'classic_climber', isHost: true, connected: true, accountPlayerId: null, wins: 0 },
        { id: 'p2', slot: 1, name: 'J2', avatarId: 'classic_climber', isHost: false, connected: true, accountPlayerId: null, wins: 0 },
      ],
      'naruto',
      'Naruto'
    );

    // Normal round 1: both fail -> triggers Sudden Death!
    await vi.advanceTimersByTimeAsync(220);
    expect(engine.getIsSuddenDeath()).toBe(true);
    expect(engine.getPhase()).toBe('sudden_death');

    // SD Round 1, 2, 3: both tie (both fail/timeout) -> after SD Round 3, MUST end in EMPATE (no SD Round 4!)
    await vi.advanceTimersByTimeAsync(220); // SD 1 ends -> opens SD 2
    expect(engine.getPhase()).toBe('sudden_death');
    await vi.advanceTimersByTimeAsync(220); // SD 2 ends -> opens SD 3
    expect(engine.getPhase()).toBe('sudden_death');
    await vi.advanceTimersByTimeAsync(220); // SD 3 ends -> MUST enter podium as tie!

    expect(engine.getPhase()).toBe('podium');
    expect(finishPayload).not.toBeNull();
    expect(finishPayload!.isTie).toBe(true);
    expect(finishPayload!.winnerId).toBeNull();
    expect(finishPayload!.finishReason).toBe('tie');

    engine.dispose();
    vi.useRealTimers();
  });

  it('4. Respuestas válidas NO aparecen durante round_reveal y el formulario incluye Rendirse debajo de Confirmar', () => {
    const players: VersusPlayerPublicState[] = [0, 1].map((slot) => ({
      id: `p${slot + 1}`,
      slot: slot as 0 | 1,
      name: `J${slot + 1}`,
      avatarId: 'classic_climber',
      isHost: slot === 0,
      connected: true,
      participationState: 'active',
      currentFloor: 1,
      hasAnsweredCurrentRound: false,
      isValidatingCurrentRound: false,
      wrongAttemptsCurrentRound: 0,
      effectiveDeadlineAt: null,
      answeredAtMs: null,
      eliminatedAtRound: null,
      placement: null,
      score: 0,
      correctAnswers: 0,
      wins: 0,
      rematchVote: 'pending',
    }));

    const bounds = computeVersusRevealBounds({
      playerAnswerCount: 1,
      noAnswerCount: 1,
      canonicalGroupCount: 1,
    });
    const t0 = 100_000;
    const reveal: VersusRoundRevealState = {
      roundId: 1,
      sealedGroups: [
        { canonicalId: 'naruto', canonicalName: 'Naruto Uzumaki', playerIds: ['p1'], count: 1 },
      ],
      noAnswerPlayerIds: ['p2'],
      wrongAttemptsByPlayerId: { p1: 0, p2: 2 },
      validReferenceAnswers: ['Sasuke Uchiha', 'Kakashi Hatake'],
      eliminatedPlayerIds: ['p2'],
      advancedPlayerIds: ['p1'],
      revealStartedAt: t0,
      revealEndsAt: t0 + bounds.totalDurationMs,
    };

    // During round_reveal (Phase 1..3), validReferenceAnswers NEVER appear in VersusSealedAnswersPanel
    const snapSealing = computeRevealTimelineSnapshot({
      playerAnswerCount: 1,
      noAnswerCount: 1,
      groupCount: 1,
      revealStartedAt: t0,
      revealEndsAt: reveal.revealEndsAt,
      nowMs: t0 + VERSUS_REVEAL_SCHEDULE.revealPerPlayerMs + VERSUS_REVEAL_SCHEDULE.stepGapMs + 100,
    });
    const htmlSealing = renderToStaticMarkup(
      React.createElement(VersusSealedAnswersPanel, {
        reveal,
        players,
        localPlayerId: 'p1',
        timeline: snapSealing,
      })
    );
    expect(htmlSealing).toContain('SIN RESPUESTA');
    expect(htmlSealing).not.toContain('Sasuke Uchiha');

    // In round_open, "Rendirse" red button renders below CONFIRMAR
    const arenaHtml = renderToStaticMarkup(
      React.createElement(VersusArenaView, {
        topicId: 'naruto',
        towerId: 'anime-tower',
        topicName: 'Naruto',
        roomCode: 'XYZ123',
        versus: {
          matchPhase: 'round_open',
          roundId: 1,
          isSuddenDeath: false,
          suddenDeathRound: 0,
          currentFloor: 1,
          introEndsAt: null,
          roundEndsAt: Date.now() + 25_000,
          revealEndsAt: null,
          rematchEndsAt: null,
          currentQuestion: {
            questionId: 'q1',
            level: 1,
            difficulty: 'Fácil',
            prompt: '¿Quién es el séptimo Hokage?',
            trapTier: 'bait',
          },
          globalUsedAnswers: [],
          reveal: null,
          players,
          isTie: false,
          winnerPlayerIds: [],
          hasWinner: false,
        },
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        privateFeedback: null,
        errorBanner: null,
        isReconnecting: false,
        soundEnabled: true,
        onToggleSound: vi.fn(),
        onOpenSettings: vi.fn(),
        onSubmitAnswer: vi.fn(),
        onForfeit: vi.fn(),
        onSpectateLeave: vi.fn(),
        onLeaveRoom: vi.fn(),
      })
    );
    expect(arenaHtml).toContain('data-testid="versus-surrender-btn"');
    expect(arenaHtml).toContain('>Rendirse<');
  });
});
