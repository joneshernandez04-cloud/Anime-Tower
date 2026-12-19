import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AvatarSprite } from '../src/components/AvatarSprite';
import {
  VersusArenaView,
  type VersusPrivateFeedback,
} from '../src/components/versus-online/VersusArenaView';
import { VersusIntroStage } from '../src/components/versus-online/VersusIntroStage';
import { VersusMultiTowerVisual } from '../src/components/versus-online/VersusMultiTowerVisual';
import { VersusPodiumView } from '../src/components/versus-online/VersusPodiumView';
import { VersusSealedAnswersPanel } from '../src/components/versus-online/VersusSealedAnswersPanel';
import { ALL_TOPICS, getTopicById } from '../src/game/catalog';
import type {
  VersusPlayerPublicState,
  VersusPublicState,
  VersusRoundRevealState,
} from '../src/game/roomTypes';

function readProjectFile(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), 'utf8');
}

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
    ...overrides,
  };
}

function makeVersusState(
  overrides: Partial<VersusPublicState> = {}
): VersusPublicState {
  const players: VersusPlayerPublicState[] = overrides.players ?? [
    makePlayer({ id: 'p1', name: 'NarutoFan', slot: 0, avatarId: 'classic_climber' }),
    makePlayer({ id: 'p2', name: 'SasukePro', slot: 1, avatarId: 'naruto_uzumaki' }),
  ];

  return {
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
      questionId: 'q-1',
      level: 1,
      difficulty: 'Fácil',
      prompt: 'Menciona un personaje de Naruto que use Sharingan.',
      trapTier: 'bait',
    },
    globalUsedAnswers: [],
    reveal: null,
    players,
    isTie: false,
    winnerPlayerIds: [],
    hasWinner: false,
    ...overrides,
  };
}

describe('Lote V3 + T2.1 · VersusIntroStage (TowerCinematicIntro sincronizado con 2, 3 y 4 jugadores)', () => {
  const topic = getTopicById('naruto') ?? ALL_TOPICS[0];

  it.each([2, 3, 4])(
    'renderiza %i jugadores sobre la torre compartida con TowerCinematicIntro sincronizado sin tarjetas divididas',
    (count) => {
      const players: VersusPlayerPublicState[] = Array.from(
        { length: count },
        (_, idx) =>
          makePlayer({
            id: `p${idx + 1}`,
            name: `Jugador${idx + 1}`,
            slot: idx as 0 | 1 | 2 | 3,
            avatarId: idx === 0 ? 'classic_climber' : 'naruto_uzumaki',
          })
      );

      const htmlCover = renderToStaticMarkup(
        React.createElement(VersusIntroStage, {
          topic,
          players,
          localPlayerId: 'p2',
          introEndsAt: Date.now() + 6220,
          clockOffsetMs: 0,
        })
      );

      expect(htmlCover).toContain('data-testid="versus-intro-stage"');
      expect(htmlCover).toContain('data-testid="tower-cinematic-intro"');
      expect(htmlCover).toContain('data-intro-phase="cover"');
      expect(htmlCover).toContain('data-testid="intro-cover-door-left"');
      expect(htmlCover).toContain('data-testid="intro-cover-door-right"');
      expect(htmlCover).toContain('data-testid="tower-intro-scene"');
      expect(htmlCover).toContain('Konoha');
      expect(htmlCover).not.toContain('data-testid="versus-intro-local-player"');
      expect(htmlCover).not.toContain('data-testid="versus-intro-opponents"');
      expect(htmlCover).not.toContain('¡RONDA 1 EN MARCHA!');

      const htmlOpening = renderToStaticMarkup(
        React.createElement(VersusIntroStage, {
          topic,
          players,
          localPlayerId: 'p2',
          introEndsAt: Date.now() + 3900,
          clockOffsetMs: 0,
        })
      );
      expect(htmlOpening).toContain('data-intro-phase="opening"');
      expect(htmlOpening).toContain('data-split-state="opening"');

      const htmlStart = renderToStaticMarkup(
        React.createElement(VersusIntroStage, {
          topic,
          players,
          localPlayerId: 'p2',
          introEndsAt: Date.now() + 600,
          clockOffsetMs: 0,
        })
      );
      expect(htmlStart).toContain('data-intro-phase="start"');
      expect(htmlStart).toContain('¡COMIENCEN!');
    }
  );
});

describe('Lote V3 · VersusMultiTowerVisual (2–4 jugadores, carriles, pisos > 7 y derrota)', () => {
  it('asigna carriles horizontales distintos para 4 jugadores sin superposición', () => {
    const players: VersusPlayerPublicState[] = [
      makePlayer({ id: 'p1', name: 'P1', slot: 0, currentFloor: 3 }),
      makePlayer({ id: 'p2', name: 'P2', slot: 1, currentFloor: 3 }),
      makePlayer({ id: 'p3', name: 'P3', slot: 2, currentFloor: 3 }),
      makePlayer({ id: 'p4', name: 'P4', slot: 3, currentFloor: 3 }),
    ];

    const html = renderToStaticMarkup(
      React.createElement(VersusMultiTowerVisual, {
        topicId: 'naruto',
        currentFloor: 3,
        roundId: 3,
        matchPhase: 'round_open',
        isSuddenDeath: false,
        players,
        localPlayerId: 'p1',
        advancedPlayerIds: [],
      })
    );

    const laneMatches = [...html.matchAll(/data-lane-pct="([^"]+)"/g)].map(
      (m) => m[1]
    );
    expect(laneMatches).toHaveLength(4);
    expect(new Set(laneMatches).size).toBe(4);
  });

  it('mantiene al jugador eliminado en su piso con animación defeat y soporta pisos > 7', () => {
    const players: VersusPlayerPublicState[] = [
      makePlayer({
        id: 'p1',
        name: 'Sobreviviente',
        slot: 0,
        currentFloor: 10,
        participationState: 'active',
      }),
      makePlayer({
        id: 'p2',
        name: 'Caido',
        slot: 1,
        avatarId: 'naruto_uzumaki',
        currentFloor: 8,
        participationState: 'eliminated',
        eliminatedAtRound: 8,
      }),
    ];

    const html = renderToStaticMarkup(
      React.createElement(VersusMultiTowerVisual, {
        topicId: 'naruto',
        currentFloor: 10,
        roundId: 10,
        matchPhase: 'round_open',
        isSuddenDeath: false,
        players,
        localPlayerId: 'p1',
        advancedPlayerIds: [],
      })
    );

    expect(html).toContain('data-current-floor="10"');
    expect(html).toContain('PISO 10');
    expect(html).toContain('data-testid="versus-tower-floor-10"');
    expect(html).toContain('data-testid="versus-tower-floor-8"');
    expect(html).toContain('data-avatar-animation="defeat"');
    expect(html).toContain('data-avatar-defeat-fallback="true"');
  });

  it('deduplica la animación de ascenso estrictamente por roundId en round_reveal', () => {
    const src = readProjectFile(
      'src/components/versus-online/VersusMultiTowerVisual.tsx'
    );
    expect(src).toContain('animatedRoundsRef');
    expect(src).toContain('climbTimerRef');
    expect(src).toContain("matchPhase !== 'round_reveal'");
    expect(src).toContain('!animatedRoundsRef.current.has(roundId)');
  });
});

describe('Lote V3 · VersusSealedAnswersPanel (agrupación canónica, sin respuesta y conteo de errores)', () => {
  it('agrupa respuestas equivalentes, separa Sin respuesta y muestra solo conteo numérico de errores', () => {
    const players: VersusPlayerPublicState[] = [
      makePlayer({ id: 'p1', name: 'Alice', slot: 0 }),
      makePlayer({ id: 'p2', name: 'Bob', slot: 1 }),
      makePlayer({ id: 'p3', name: 'Carlos', slot: 2, participationState: 'eliminated' }),
    ];

    const reveal: VersusRoundRevealState = {
      roundId: 2,
      sealedGroups: [
        {
          canonicalId: 'itachi_uchiha',
          canonicalName: 'Itachi Uchiha',
          playerIds: ['p1', 'p2'],
          count: 2,
        },
      ],
      noAnswerPlayerIds: ['p3'],
      wrongAttemptsByPlayerId: {
        p1: 0,
        p2: 1,
        p3: 2,
      },
      eliminatedPlayerIds: ['p3'],
      advancedPlayerIds: ['p1', 'p2'],
      validReferenceAnswers: ['Itachi Uchiha', 'Kisame Hoshigaki', 'Pain'],
      revealEndsAt: Date.now() + 3000,
    };

    const html = renderToStaticMarkup(
      React.createElement(VersusSealedAnswersPanel, {
        reveal,
        players,
        localPlayerId: 'p1',
      })
    );

    expect(html).toContain('data-testid="versus-sealed-answers-panel"');
    expect(html).toContain('Itachi Uchiha');
    expect(html).toContain('×2');
    expect(html).toContain('Alice');
    expect(html).toContain('Bob');
    expect(html).toContain('data-testid="sealed-no-answer-block"');
    expect(html).toContain('SIN RESPUESTA');
    expect(html).toContain('Carlos');
    expect(html).toContain('2 intentos fallidos');
    expect(html).toContain('Kisame Hoshigaki');
  });
});

describe('Lote V3 · VersusArenaView (ronda simultánea, privacidad, reintentos, espectador y Muerte Súbita)', () => {
  const baseProps = {
    topicId: 'naruto',
    topicName: 'Naruto',
    roomCode: 'ABC123',
    localPlayerId: 'p1',
    clockOffsetMs: 0,
    privateFeedback: null as VersusPrivateFeedback | null,
    errorBanner: null as string | null,
    isReconnecting: false,
    soundEnabled: true,
    onToggleSound: vi.fn(),
    onOpenSettings: vi.fn(),
    onSubmitAnswer: vi.fn(),
    onSpectateLeave: vi.fn(),
    onLeaveRoom: vi.fn(),
  };

  it('muestra pregunta compartida, input de texto libre, estados de jugadores y no filtra respuestas ajenas en round_open', () => {
    const versus = makeVersusState({
      matchPhase: 'round_open',
      isSuddenDeath: false,
      players: [
        makePlayer({ id: 'p1', name: 'Alice', slot: 0, hasAnsweredCurrentRound: false }),
        makePlayer({ id: 'p2', name: 'Bob', slot: 1, hasAnsweredCurrentRound: true }),
        makePlayer({
          id: 'p3',
          name: 'Carlos',
          slot: 2,
          participationState: 'eliminated',
        }),
      ],
    });

    const html = renderToStaticMarkup(
      React.createElement(VersusArenaView, {
        ...baseProps,
        versus,
      })
    );

    expect(html).toContain('data-testid="versus-shared-prompt"');
    expect(html).toContain('Menciona un personaje de Naruto que use Sharingan.');
    expect(html).toContain('data-testid="versus-answer-input"');
    expect(html).toContain('data-testid="versus-multi-tower"');
    expect(html).toContain('data-testid="versus-online-tower-scene"');
    expect(html).toContain('data-testid="tower-desktop-sealed-panel"');
    expect(html).toContain('data-testid="versus-used-answers-list"');
    expect(html).not.toContain('HISTORIAL GLOBAL SELLADO');
    expect(html).toContain('Respondiendo');
    expect(html).toContain('Respuesta aceptada');
    expect(html).toContain('Eliminado');
    expect(html).not.toContain('data-testid="versus-sealed-answers-panel"');
    expect(html).not.toContain('data-testid="versus-sudden-death-banner"');
    expect(html).not.toContain('DIFICULTAD MÁXIMA');
  });

  it('muestra feedback privado de error y permite reintentar cuando la respuesta es rechazada o duplicada', () => {
    const versus = makeVersusState({
      matchPhase: 'round_open',
      roundId: 2,
      currentFloor: 2,
    });
    const feedback: VersusPrivateFeedback = {
      type: 'versus:answer-feedback',
      roundId: 2,
      status: 'duplicate',
      message: 'Esa respuesta ya fue sellada en una ronda anterior.',
    };

    const html = renderToStaticMarkup(
      React.createElement(VersusArenaView, {
        ...baseProps,
        versus,
        privateFeedback: feedback,
      })
    );

    expect(html).toContain('data-testid="versus-private-feedback"');
    expect(html).toContain('Esa respuesta ya fue sellada en una ronda anterior.');
    expect(html).toContain('data-testid="versus-answer-input"');
    expect(html).not.toMatch(/<input[^>]*data-testid="versus-answer-input"[^>]*\sdisabled=""/);
  });

  it('bloquea el input cuando el jugador local ya tiene respuesta aceptada provisionalmente', () => {
    const versus = makeVersusState({
      matchPhase: 'round_open',
      players: [
        makePlayer({ id: 'p1', name: 'Alice', slot: 0, hasAnsweredCurrentRound: true }),
        makePlayer({ id: 'p2', name: 'Bob', slot: 1, hasAnsweredCurrentRound: false }),
      ],
    });

    const html = renderToStaticMarkup(
      React.createElement(VersusArenaView, {
        ...baseProps,
        versus,
      })
    );

    expect(html).toMatch(/<input[^>]*data-testid="versus-answer-input"[^>]*\sdisabled=""/);
    expect(html).toContain('Respuesta aceptada provisionalmente');
  });

  it('activa el modo espectador no invasivo sin input para un jugador eliminado', () => {
    const versus = makeVersusState({
      matchPhase: 'round_open',
      players: [
        makePlayer({
          id: 'p1',
          name: 'Alice',
          slot: 0,
          participationState: 'eliminated',
          eliminatedAtRound: 2,
        }),
        makePlayer({ id: 'p2', name: 'Bob', slot: 1, participationState: 'active' }),
        makePlayer({ id: 'p3', name: 'Carol', slot: 2, participationState: 'active' }),
      ],
    });

    const html = renderToStaticMarkup(
      React.createElement(VersusArenaView, {
        ...baseProps,
        versus,
      })
    );

    expect(html).toContain('data-testid="versus-spectator-bar"');
    expect(html).toContain('data-testid="versus-spectate-leave-btn"');
    expect(html).toContain('Salir de la partida');
    expect(html).not.toContain('data-testid="versus-answer-area"');
    expect(html).not.toContain('data-testid="versus-answer-input"');
  });

  it('muestra banner de Muerte Súbita y DIFICULTAD MÁXIMA solo cuando el servidor activa isSuddenDeath', () => {
    const versus = makeVersusState({
      matchPhase: 'sudden_death',
      currentFloor: 6,
      roundId: 6,
      isSuddenDeath: true,
      suddenDeathRound: 2,
    });

    const html = renderToStaticMarkup(
      React.createElement(VersusArenaView, {
        ...baseProps,
        versus,
      })
    );

    expect(html).toContain('data-testid="versus-sudden-death-banner"');
    expect(html).toContain('MUERTE SÚBITA');
    expect(html).toContain('DIFICULTAD MÁXIMA');
    expect(html).not.toContain('2/3');
  });

  it('congela el reloj en 0s durante round_reveal y muestra VersusSealedAnswersPanel', () => {
    const versus = makeVersusState({
      matchPhase: 'round_reveal',
      roundId: 2,
      currentFloor: 2,
      roundEndsAt: null,
      reveal: {
        roundId: 2,
        sealedGroups: [
          {
            canonicalId: 'kakashi',
            canonicalName: 'Kakashi Hatake',
            playerIds: ['p1'],
            count: 1,
          },
        ],
        noAnswerPlayerIds: ['p2'],
        wrongAttemptsByPlayerId: { p1: 0, p2: 1 },
        validReferenceAnswers: ['Kakashi Hatake', 'Itachi Uchiha'],
        eliminatedPlayerIds: ['p2'],
        advancedPlayerIds: ['p1'],
        revealEndsAt: Date.now() + 3000,
      },
    });

    const html = renderToStaticMarkup(
      React.createElement(VersusArenaView, {
        ...baseProps,
        versus,
      })
    );

    expect(html).toContain('data-testid="versus-sealed-answers-panel"');
    expect(html).toContain('0s');
    expect(html).not.toContain('>30s<');
  });
});

describe('Lote V3 · VersusPodiumView (ganador único, empates y revancha)', () => {
  const baseProps = {
    topicId: 'naruto',
    topicName: 'Naruto',
    roomCode: 'XYZ789',
    localPlayerId: 'p1',
    clockOffsetMs: 0,
    soundEnabled: true,
    onToggleSound: vi.fn(),
    onOpenSettings: vi.fn(),
    onVoteRematch: vi.fn(),
    onLeaveRoom: vi.fn(),
  };

  it('muestra ganador único con animación victory y demás jugadores con defeat', () => {
    const p1 = makePlayer({
      id: 'p1',
      name: 'Campeon',
      slot: 0,
      currentFloor: 6,
      correctAnswers: 5,
      placement: 1,
    });
    const p2 = makePlayer({
      id: 'p2',
      name: 'Subcampeon',
      slot: 1,
      avatarId: 'naruto_uzumaki',
      participationState: 'eliminated',
      currentFloor: 5,
      correctAnswers: 4,
      placement: 2,
    });
    const p3 = makePlayer({
      id: 'p3',
      name: 'Tercero',
      slot: 2,
      participationState: 'eliminated',
      currentFloor: 3,
      correctAnswers: 2,
      placement: 3,
    });

    const versus = makeVersusState({
      matchPhase: 'podium',
      players: [p1, p2, p3],
      winnerPlayerIds: ['p1'],
      hasWinner: true,
      isTie: false,
      rematchEndsAt: Date.now() + 20_000,
    });

    const html = renderToStaticMarkup(
      React.createElement(VersusPodiumView, { ...baseProps, versus })
    );

    expect(html).toContain('data-testid="versus-podium-view"');
    expect(html).toContain('data-testid="versus-podium-headline"');
    expect(html).toContain('¡CAMPEON GANA!');
    expect(html).toContain('data-avatar-animation="victory"');
    expect(html).toContain('data-avatar-animation="defeat"');
    expect(html).toContain('data-testid="versus-podium-rematch-btn"');
    expect(html).toContain('data-testid="versus-podium-exit-btn"');
  });

  it('representa un empate cuádruple en 1º lugar sin inventar un ganador único', () => {
    const tiedPlayers = [0, 1, 2, 3].map((slot) =>
      makePlayer({
        id: `p${slot + 1}`,
        name: `Empatado${slot + 1}`,
        slot: slot as 0 | 1 | 2 | 3,
        participationState: 'eliminated',
        currentFloor: 1,
        correctAnswers: 0,
        placement: 1,
      })
    );

    const versus = makeVersusState({
      matchPhase: 'podium',
      players: tiedPlayers,
      winnerPlayerIds: [],
      hasWinner: false,
      isTie: true,
      rematchEndsAt: Date.now() + 18_000,
    });

    const html = renderToStaticMarkup(
      React.createElement(VersusPodiumView, { ...baseProps, versus })
    );

    expect(html).toContain('data-testid="versus-podium-headline"');
    expect(html).toContain('¡EMPATE MÚLTIPLE EN 1º PUESTO!');
    expect(html).toContain('1º (Empate)');
    expect(html).not.toContain('data-avatar-animation="victory"');
  });

  it('representa correctamente empates en posiciones secundarias (2º Empate)', () => {
    const p1 = makePlayer({
      id: 'p1',
      name: 'Primero',
      slot: 0,
      currentFloor: 5,
      correctAnswers: 4,
      placement: 1,
    });
    const p2 = makePlayer({
      id: 'p2',
      name: 'EmpateA',
      slot: 1,
      participationState: 'eliminated',
      currentFloor: 3,
      correctAnswers: 2,
      placement: 2,
    });
    const p3 = makePlayer({
      id: 'p3',
      name: 'EmpateB',
      slot: 2,
      participationState: 'eliminated',
      currentFloor: 3,
      correctAnswers: 2,
      placement: 2,
    });

    const versus = makeVersusState({
      matchPhase: 'podium',
      players: [p1, p2, p3],
      winnerPlayerIds: ['p1'],
      hasWinner: true,
      isTie: false,
      rematchEndsAt: Date.now() + 20_000,
    });

    const html = renderToStaticMarkup(
      React.createElement(VersusPodiumView, { ...baseProps, versus })
    );

    expect(html).toContain('¡PRIMERO GANA!');
    expect(html).toContain('2º (Empate)');
  });

  it('muestra banners de reconexión y error en el podio cuando corresponde', () => {
    const p1 = makePlayer({ id: 'p1', name: 'Uno', slot: 0, placement: 1 });
    const p2 = makePlayer({ id: 'p2', name: 'Dos', slot: 1, placement: 2 });
    const versus = makeVersusState({
      matchPhase: 'podium',
      players: [p1, p2],
      winnerPlayerIds: ['p1'],
      hasWinner: true,
    });

    const html = renderToStaticMarkup(
      React.createElement(VersusPodiumView, {
        ...baseProps,
        versus,
        isReconnecting: true,
        errorBanner: 'Error temporal de conexión',
      })
    );

    expect(html).toContain('data-testid="versus-podium-reconnecting"');
    expect(html).toContain('data-testid="versus-podium-error"');
    expect(html).toContain('Error temporal de conexión');
  });
});

describe('Lote V3 · AvatarSprite defeat e integración OnlineRoomScreen / App', () => {
  it('renderiza animación defeat en classic_climber y fallback visual en avatares chibi', () => {
    const classicHtml = renderToStaticMarkup(
      React.createElement(AvatarSprite, {
        avatarId: 'classic_climber',
        animation: 'defeat',
        size: 48,
      })
    );
    expect(classicHtml).toContain('data-avatar-animation="defeat"');

    const chibiHtml = renderToStaticMarkup(
      React.createElement(AvatarSprite, {
        avatarId: 'naruto_uzumaki',
        animation: 'defeat',
        size: 48,
      })
    );
    expect(chibiHtml).toContain('data-avatar-animation="defeat"');
    expect(chibiHtml).toContain('data-avatar-defeat-fallback="true"');
  });

  it('conecta OnlineRoomScreen con App, eventos privados y las 3 vistas de Versus Online sin tocar Versus Local', () => {
    const appSrc = readProjectFile('src/App.tsx');
    expect(appSrc).toContain('activeAvatarId={activeAvatarId}');

    const onlineSrc = readProjectFile('src/components/OnlineRoomScreen.tsx');
    expect(onlineSrc).toContain('onVersusAnswerFeedback');
    expect(onlineSrc).toContain('VersusIntroStage');
    expect(onlineSrc).toContain('VersusArenaView');
    expect(onlineSrc).toContain('VersusPodiumView');
    expect(onlineSrc).not.toContain('VERSUS (2–4)');
    expect(onlineSrc).not.toContain('SUPERV. (2–4)');
    expect(onlineSrc).toContain('VERSUS');
    expect(onlineSrc).toContain('SUPERV.');
    expect(onlineSrc).toContain('spectateLeaveVersus');
    expect(onlineSrc).toContain('voteVersusRematch');
    expect(onlineSrc).toContain('submitVersusAnswer');
    expect(onlineSrc).toContain('currentVersusRoundIdRef');
    expect(onlineSrc).toContain("code === 'ROOM_EXPIRED'");
    expect(onlineSrc).toContain("versusState.matchPhase === 'closed'");
  });
});
