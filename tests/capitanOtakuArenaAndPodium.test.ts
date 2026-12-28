import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CapitanOtakuPublicState } from '../src/game/roomTypes';
import { CapitanOtakuArenaView } from '../src/components/capitan-otaku/CapitanOtakuArenaView';
import { CapitanOtakuPodiumView } from '../src/components/capitan-otaku/CapitanOtakuPodiumView';
import { PixelCaptainHatSvg, PixelShipSprite } from '../src/components/capitan-otaku/CapitanOtakuPixelScene';
import { TopicIntroCover } from '../src/components/TopicIntroCover';
import { TowerCinematicIntro } from '../src/components/tower/TowerCinematicIntro';

function makeBaseState(overrides?: Partial<CapitanOtakuPublicState>): CapitanOtakuPublicState {
  return {
    matchId: 'co-ui-1',
    phase: 'betting',
    roundNumber: 2,
    totalRounds: 7,
    currentQuestion: {
      questionId: 'wiki:q1',
      prompt: '¿Cuántos dedos de Sukuna existen en total?',
      anime: 'Jujutsu Kaisen',
      source: 'wiki',
      categoryLabel: 'Historia',
    },
    currentBidCanonical: '15.5',
    currentCaptainId: 'p1',
    turnOrderPlayerIds: ['p1', 'p2', 'p3'],
    turnPlayerId: 'p2',
    turnSeq: 2,
    turnStartedAtMs: Date.now() - 3_000,
    turnDurationMs: 15_000,
    turnEndsAtMs: Date.now() + 12_000,
    players: [
      {
        id: 'p1',
        seatIndex: 0,
        name: 'Akira',
        avatarId: 'classic_climber',
        connected: true,
        leftMatch: false,
        score: -1,
        captainRounds: 1,
        roundRole: 'captain',
        lastBidCanonical: '15.5',
        placement: null,
      },
      {
        id: 'p2',
        seatIndex: 1,
        name: 'Ren',
        avatarId: 'classic_climber',
        connected: true,
        leftMatch: false,
        score: 2,
        captainRounds: 0,
        roundRole: 'pending',
        lastBidCanonical: null,
        placement: null,
      },
      {
        id: 'p3',
        seatIndex: 2,
        name: 'Mika',
        avatarId: 'classic_climber',
        connected: true,
        leftMatch: false,
        score: 0,
        captainRounds: 0,
        roundRole: 'desert',
        lastBidCanonical: null,
        placement: null,
      },
    ],
    reveal: null,
    revealGeneration: 0,
    revealStartedAtMs: null,
    revealEndsAtMs: null,
    revealRequiredPlayerIds: [],
    revealContinuePlayerIds: [],
    podium: [],
    isTie: false,
    winnerIds: [],
    ...overrides,
  };
}

describe('Lote 9 — CapitanOtakuArenaView & CapitanOtakuPodiumView', () => {
  it('renderiza la arena del barco con sombrero en el Capitán (no en el turno activo) y oculta respuesta antes del reveal', () => {
    const html = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'BARC01',
        state: makeBaseState(),
        localPlayerId: 'p2',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    // Sombrero en p1 (Capitán), NO en p2 (turno activo)
    expect(html).toContain('data-testid="captain-hat-owner-p1"');
    expect(html).not.toContain('data-testid="captain-hat-owner-p2"');
    // Apuesta decimal exacta preservada
    expect(html).toContain('15.5');
    // Respuesta exacta y panel reveal ocultos durante betting
    expect(html).not.toContain('data-testid="captain-reveal-panel"');
    // Barra segmentada dinámica con 15 bloques para turno estándar
    expect(html).toContain('data-segments="15"');
    // Primer turno de 20s muestra 20 bloques
    const openHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'BARC01',
        state: makeBaseState({ turnSeq: 1, turnDurationMs: 20_000, turnEndsAtMs: Date.now() + 20_000 }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(openHtml).toContain('data-segments="20"');
    // Controles visibles porque es turno de p2
    expect(html).toContain('data-testid="captain-raise-bid-btn"');
    expect(html).toContain('data-testid="captain-crew-btn"');
    expect(html).toContain('data-testid="captain-desert-btn"');
    // Puntuación negativa -1 visible
    expect(html).toContain('-1');
  });

  it('muestra revelación minimalista (survive/sink/void) con respuesta exacta, sin explicaciones ni fuentes, y botón Continuar', () => {
    const now = Date.now();
    const baseReveal = {
      roundNumber: 2,
      exactAnswerCanonical: '1.048596',
      explanation: 'Valor exacto del medidor de divergencia.',
      sourceUrl: 'https://steins-gate.fandom.com/wiki/Divergence_Meter',
      captainId: 'p1',
      bidCanonical: '15.5',
      pointsDeltaByPlayerId: { p1: -1, p2: 0, p3: 2 },
      rolesByPlayerId: { p1: 'captain' as const, p2: 'crew' as const, p3: 'desert' as const },
      captainRoundAwardedToPlayerId: 'p1',
    };

    // 1. Sink + jugador local pendiente de confirmar
    const sinkHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'BARC01',
        state: makeBaseState({
          phase: 'round_reveal',
          turnPlayerId: null,
          turnEndsAtMs: null,
          revealGeneration: 2,
          revealStartedAtMs: now - 3_000,
          revealEndsAtMs: now + 7_000,
          revealRequiredPlayerIds: ['p1', 'p2', 'p3'],
          revealContinuePlayerIds: ['p2'],
          reveal: { ...baseReveal, outcome: 'sink' },
        }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onContinue: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(sinkHtml).toContain('data-testid="captain-reveal-panel"');
    expect(sinkHtml).toContain('¡EL BARCO SE HUNDIÓ!');
    expect(sinkHtml).toContain('1.048596');
    // Pregunta desaparece en round_reveal
    expect(sinkHtml).not.toContain('data-testid="captain-question-prompt"');
    // Explicación y link de fuente NO se renderizan
    expect(sinkHtml).not.toContain('Valor exacto del medidor de divergencia.');
    expect(sinkHtml).not.toContain('Verificar fuente');
    expect(sinkHtml).not.toContain('steins-gate.fandom.com');
    // Botón Continuar activo + indicador 1/3 LISTOS + cuenta atrás
    expect(sinkHtml).toContain('data-testid="captain-continue-btn"');
    expect(sinkHtml).toContain('CONTINUAR');
    expect(sinkHtml).toContain('captain-num');
    expect(sinkHtml).toContain('1/3');
    expect(sinkHtml).toContain('LISTOS');
    expect(sinkHtml).toContain('data-testid="captain-reveal-countdown"');
    expect(sinkHtml).toContain('AVANCE AUTOMÁTICO EN');

    // 2. Survive + jugador local ya confirmado -> botón disabled LISTO
    const surviveConfirmedHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'BARC01',
        state: makeBaseState({
          phase: 'round_reveal',
          turnPlayerId: null,
          turnEndsAtMs: null,
          revealGeneration: 2,
          revealStartedAtMs: now - 3_000,
          revealEndsAtMs: now + 7_000,
          revealRequiredPlayerIds: ['p1', 'p2'],
          revealContinuePlayerIds: ['p1'],
          reveal: { ...baseReveal, outcome: 'survive' },
        }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onContinue: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(surviveConfirmedHtml).toContain('¡EL BARCO SOBREVIVIÓ!');
    expect(surviveConfirmedHtml).toContain('disabled=""');
    expect(surviveConfirmedHtml).toContain('LISTO');
    expect(surviveConfirmedHtml).toMatch(/captain-num[^>]*>1\/2<\/span>\s*LISTOS/);

    // 3. Void + jugador que abandonó (NO requerido) -> sin botón CONTINUAR
    const voidLeftHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'BARC01',
        state: makeBaseState({
          phase: 'round_reveal',
          turnPlayerId: null,
          turnEndsAtMs: null,
          revealGeneration: 2,
          revealStartedAtMs: now - 2_000,
          revealEndsAtMs: now + 8_000,
          revealRequiredPlayerIds: ['p2'],
          revealContinuePlayerIds: [],
          reveal: { ...baseReveal, outcome: 'void' },
        }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onContinue: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(voidLeftHtml).toContain('RONDA ANULADA');
    expect(voidLeftHtml).toContain('1.048596');
    expect(voidLeftHtml).not.toContain('data-testid="captain-continue-btn"');
    expect(voidLeftHtml).toMatch(/captain-num[^>]*>0\/1<\/span>\s*LISTOS/);
  });

  it('renderiza el podio con empate compartido, puntuaciones negativas y capitanías', () => {
    const podiumState = makeBaseState({
      phase: 'podium',
      podium: [
        { placement: 1, id: 'p2', name: 'Ren', avatarId: 'classic_climber', score: 12, captainRounds: 3 },
        { placement: 1, id: 'p3', name: 'Mika', avatarId: 'classic_climber', score: 12, captainRounds: 3 },
        { placement: 3, id: 'p1', name: 'Akira', avatarId: 'classic_climber', score: -2, captainRounds: 2 },
      ],
      isTie: true,
      winnerIds: ['p2', 'p3'],
    });
    const html = renderToStaticMarkup(
      React.createElement(CapitanOtakuPodiumView, {
        roomCode: 'POD001',
        state: podiumState,
        localPlayerId: 'p1',
        isHost: true,
        onReturnToLobby: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(html).toContain('Empate: Ren y Mika');
    expect(html).toMatch(/Capitanías:\s*<span[^>]*captain-num[^>]*>3<\/span>/);
    expect(html).toMatch(/Capitanías:\s*<span[^>]*captain-num[^>]*>2<\/span>/);
    expect(html).toContain('-2');
  });

  it('usa el nuevo escenario pixel-art SVG en capas independientes sin assets antiguos y soporta 2, 3 y 4 jugadores', () => {
    const makePlayers = (count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        id: `p${idx + 1}`,
        seatIndex: idx,
        name: `J${idx + 1}`,
        avatarId: 'classic_climber',
        connected: true,
        leftMatch: false,
        score: idx,
        captainRounds: idx === 0 ? 1 : 0,
        roundRole: (idx === 0 ? 'captain' : 'pending') as 'captain' | 'pending',
        lastBidCanonical: idx === 0 ? '10' : null,
        placement: null,
      }));

    for (const count of [2, 3, 4]) {
      const html = renderToStaticMarkup(
        React.createElement(CapitanOtakuArenaView, {
          roomCode: 'PIX16B',
          state: makeBaseState({ players: makePlayers(count), currentCaptainId: 'p1' }),
          localPlayerId: 'p2',
          clockOffsetMs: 0,
          soundEnabled: true,
          onToggleSound: () => {},
          onSendAction: () => {},
          onContinue: () => {},
          onSync: () => {},
          onLeaveRoom: () => {},
        })
      );

      // 5 capas independientes preparadas para Lote 4 y Lote 5
      expect(html).toContain('data-testid="captain-layer-sky"');
      expect(html).toContain('data-testid="captain-layer-horizon"');
      expect(html).toContain('data-testid="captain-layer-ocean-back"');
      expect(html).toContain('data-testid="captain-ship-group"');
      expect(html).toContain('data-testid="captain-layer-ship"');
      expect(html).toContain('data-testid="captain-layer-ocean-waves"');
      // Nuevo sombrero pixel-art SVG nítido
      expect(html).toContain('data-testid="captain-hat-icon"');
      expect(html).toContain('shape-rendering="crispEdges"');
      // Cero dependencias de imágenes antiguas generadas por IA en la arena
      expect(html).not.toContain('ship_arena_backdrop');
      expect(html).not.toContain('sky_ocean_backdrop');
      expect(html).not.toContain('ship_layer');
      expect(html).not.toContain('captain_hat.png');
      // Todos los jugadores presentes sobre la cubierta
      for (let i = 1; i <= count; i++) {
        expect(html).toContain(`data-testid="captain-player-p${i}"`);
      }
    }
  });

  it('Lote 4: survive usa victory y barco flotando; sink usa defeat, barco hundiéndose y burbujas; void usa idle; desertor queda fuera', () => {
    const baseReveal = {
      roundNumber: 2,
      exactAnswerCanonical: '15',
      explanation: 'Explicación oculta.',
      sourceUrl: 'https://example.com',
      captainId: 'p1',
      bidCanonical: '10',
      pointsDeltaByPlayerId: { p1: 4, p2: 2, p3: 0 },
      rolesByPlayerId: { p1: 'captain' as const, p2: 'crew' as const, p3: 'desert' as const },
      captainRoundAwardedToPlayerId: 'p1',
    };

    // 1. Survive: Capitán y Tripulante con victory, Desertor fuera de cubierta, barco flotando sin burbujas
    const surviveHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'ANIM01',
        state: makeBaseState({
          phase: 'round_reveal',
          turnPlayerId: null,
          turnEndsAtMs: null,
          revealGeneration: 2,
          reveal: { ...baseReveal, outcome: 'survive' },
        }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onContinue: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(surviveHtml).toContain('data-ship-state="floating"');
    expect(surviveHtml).toContain('captain-pixel-bob');
    expect(surviveHtml).not.toContain('captain-ship-sink');
    expect(surviveHtml).not.toContain('data-testid="captain-sink-bubbles"');
    expect(surviveHtml).toContain('data-testid="captain-player-p1" data-avatar-state="victory"');
    expect(surviveHtml).toContain('data-testid="captain-player-p2" data-avatar-state="victory"');
    expect(surviveHtml).not.toContain('data-testid="captain-player-p3"');

    // 2. Sink: Capitán y Tripulante con defeat, Desertor fuera, barco hundiéndose + burbujas
    const sinkHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'ANIM01',
        state: makeBaseState({
          phase: 'round_reveal',
          turnPlayerId: null,
          turnEndsAtMs: null,
          revealGeneration: 3,
          reveal: { ...baseReveal, outcome: 'sink', pointsDeltaByPlayerId: { p1: -1, p2: 0, p3: 2 } },
        }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onContinue: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(sinkHtml).toContain('data-ship-state="sinking"');
    expect(sinkHtml).toContain('captain-ship-sink');
    expect(sinkHtml).toContain('data-testid="captain-sink-bubbles"');
    expect(sinkHtml).toContain('data-testid="captain-player-p1" data-avatar-state="defeat"');
    expect(sinkHtml).toContain('data-testid="captain-player-p2" data-avatar-state="defeat"');
    expect(sinkHtml).not.toContain('data-testid="captain-player-p3"');

    // 3. Void: sin victory, sin defeat, sin hundimiento, sin burbujas (todos en idle)
    const voidHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'ANIM01',
        state: makeBaseState({
          phase: 'round_reveal',
          turnPlayerId: null,
          turnEndsAtMs: null,
          revealGeneration: 4,
          players: [
            { id: 'p1', seatIndex: 0, name: 'A', avatarId: 'classic_climber', connected: true, leftMatch: false, score: 0, captainRounds: 0, roundRole: 'timeout', lastBidCanonical: null, placement: null },
            { id: 'p2', seatIndex: 1, name: 'B', avatarId: 'classic_climber', connected: true, leftMatch: false, score: 0, captainRounds: 0, roundRole: 'timeout', lastBidCanonical: null, placement: null },
          ],
          reveal: {
            ...baseReveal,
            outcome: 'void',
            captainId: null,
            bidCanonical: null,
            pointsDeltaByPlayerId: { p1: 0, p2: 0 },
            rolesByPlayerId: { p1: 'timeout', p2: 'timeout' },
            captainRoundAwardedToPlayerId: null,
          },
        }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onContinue: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(voidHtml).toContain('data-ship-state="floating"');
    expect(voidHtml).not.toContain('captain-ship-sink');
    expect(voidHtml).not.toContain('data-testid="captain-sink-bubbles"');
    expect(voidHtml).toContain('data-testid="captain-player-p1" data-avatar-state="idle"');
    expect(voidHtml).toContain('data-testid="captain-player-p2" data-avatar-state="idle"');
  });

  it('Lote 5: excluye leftMatch de cubierta, conserva desconectados temporales y no ejecuta paneo en montaje inicial', () => {
    const html = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'PAN001',
        state: makeBaseState({
          roundNumber: 2,
          players: [
            { id: 'p1', seatIndex: 0, name: 'Activo', avatarId: 'classic_climber', connected: true, leftMatch: false, score: 4, captainRounds: 1, roundRole: 'pending', lastBidCanonical: null, placement: null },
            { id: 'p2', seatIndex: 1, name: 'TempDC', avatarId: 'classic_climber', connected: false, leftMatch: false, score: 2, captainRounds: 0, roundRole: 'pending', lastBidCanonical: null, placement: null },
            { id: 'p3', seatIndex: 2, name: 'SeFue', avatarId: 'classic_climber', connected: false, leftMatch: true, score: 0, captainRounds: 0, roundRole: 'left', lastBidCanonical: null, placement: null },
          ],
          currentCaptainId: null,
          currentBidCanonical: null,
        }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onContinue: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(html).toContain('data-testid="captain-camera-track" data-panning="false"');
    expect(html).toContain('data-testid="captain-player-p1"');
    expect(html).toContain('data-testid="captain-player-p2"'); // desconectado temporal SÍ permanece a bordo
    expect(html).not.toContain('data-testid="captain-player-p3"'); // leftMatch NO regresa a cubierta
    expect(html).not.toContain('data-testid="captain-hat-icon"'); // sin Capitán en nueva ronda -> sin sombrero
  });

  it('podio muestra VOLVER AL LOBBY solo al anfitrión y lo oculta a los invitados', () => {
    const podiumState = makeBaseState({
      phase: 'podium',
      podium: [
        { placement: 1, id: 'p1', name: 'Host', avatarId: 'classic_climber', score: 10, captainRounds: 2 },
        { placement: 2, id: 'p2', name: 'Invitado', avatarId: 'classic_climber', score: 4, captainRounds: 1 },
      ],
      winnerIds: ['p1'],
    });
    const hostHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuPodiumView, {
        roomCode: 'POD002',
        state: podiumState,
        localPlayerId: 'p1',
        isHost: true,
        onReturnToLobby: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(hostHtml).toContain('data-testid="captain-return-lobby-btn"');
    expect(hostHtml).toContain('VOLVER AL LOBBY');

    const guestHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuPodiumView, {
        roomCode: 'POD002',
        state: podiumState,
        localPlayerId: 'p2',
        isHost: false,
        onReturnToLobby: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(guestHtml).not.toContain('data-testid="captain-return-lobby-btn"');
    expect(guestHtml).not.toContain('VOLVER AL LOBBY');
  });

  it('portada exclusiva de Capitán Otaku reutiliza TopicIntroCover sin referencias a One Piece ni a franquicias', () => {
    const html = renderToStaticMarkup(
      React.createElement(TopicIntroCover, {
        modeLabel: 'Capitán Otaku',
        source: 'manual',
        footerLabel: 'Ronda 1/7 · 20s primer turno',
        customIdentity: {
          seedId: 'capitan-otaku-mode',
          metaLabel: 'Modo Online · 7 rondas',
          kicker: 'TRAVESÍA EN ALTA MAR',
          title: 'CAPITÁN OTAKU',
          subtitle: 'APUESTAS ANIME EN ALTA MAR',
          emblem: null,
          heroVisual: React.createElement(
            'div',
            { 'data-testid': 'captain-intro-ship-emblem' },
            React.createElement(PixelShipSprite),
            React.createElement(PixelCaptainHatSvg)
          ),
        },
        participants: [
          { id: 'p1', name: 'Host', avatarId: 'classic_climber', floor: 1 },
          { id: 'p2', name: 'Invitado', avatarId: 'classic_climber', floor: 1 },
        ],
        endsAtMs: Date.now() + 3_000,
        clockOffsetMs: 0,
      })
    );
    expect(html).toContain('data-testid="topic-intro-cover"');
    expect(html).toContain('CAPITÁN OTAKU');
    expect(html).toContain('APUESTAS ANIME EN ALTA MAR');
    expect(html).toContain('Ronda 1/7 · 20s primer turno');
    expect(html).toContain('data-testid="captain-intro-ship-emblem"');
    expect(html).toContain('data-testid="captain-layer-ship"');
    expect(html).toContain('data-testid="captain-hat-icon"');
    expect(html).toContain('data-testid="intro-cover-participants"');
    expect(html.toLowerCase()).not.toContain('one piece');
    expect(html.toLowerCase()).not.toContain('one-piece');
    expect(html).not.toContain('Piso 1 · 30s por pregunta');
    expect(html).not.toContain('Franquicia');
  });

  it('Lote 3: HUD en dos columnas para turno local, oculta "Acción registrada." y preserva errores reales', () => {
    const longPrompt =
      'En el primer episodio ("Asteroid Blues"), ¿de cuántos Woolongs es la recompensa oficial por la cabeza de Asimov Solensan?';

    // Turno local + feedback accepted ("Acción registrada.") -> NO debe aparecer
    const myTurnHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'UCK7VZ',
        state: makeBaseState({
          currentQuestion: {
            questionId: 'wiki:cb1',
            prompt: longPrompt,
            anime: 'Cowboy Bebop',
            source: 'wiki',
            categoryLabel: 'Historia',
          },
        }),
        localPlayerId: 'p2',
        clockOffsetMs: 0,
        feedback: { id: 10, kind: 'accepted', message: 'Acción registrada.' },
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(myTurnHtml).toContain('data-testid="captain-hud-section"');
    expect(myTurnHtml).toContain('data-testid="captain-question-panel"');
    expect(myTurnHtml).toContain('data-testid="captain-controls-panel"');
    expect(myTurnHtml).toContain('Asteroid Blues');
    expect(myTurnHtml).toContain('Asimov Solensan');
    expect(myTurnHtml).not.toContain('Acción registrada.');
    expect(myTurnHtml).not.toContain('data-testid="captain-action-error"');

    // Error real del servidor -> SÍ debe aparecer
    const rejectedHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'UCK7VZ',
        state: makeBaseState(),
        localPlayerId: 'p2',
        clockOffsetMs: 0,
        feedback: { id: 11, kind: 'rejected', message: 'Tu apuesta debe superar la actual.' },
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(rejectedHtml).toContain('data-testid="captain-action-error"');
    expect(rejectedHtml).toContain('Tu apuesta debe superar la actual.');

    // Turno de otro jugador -> no reserva columna de controles vacíos
    const waitHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'UCK7VZ',
        state: makeBaseState(),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        feedback: { id: 12, kind: 'accepted', message: 'Acción registrada.' },
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(waitHtml).not.toContain('data-testid="captain-controls-panel"');
    expect(waitHtml).toContain('data-testid="captain-wait-status"');
    expect(waitHtml).not.toContain('Acción registrada.');
  });

  it('Lote 4: barco modular 16-bit incluye grupos semánticos y marcador de turno con base de contraste', () => {
    const html = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'SHIP04',
        state: makeBaseState(),
        localPlayerId: 'p2',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    for (const part of ['rigging', 'mast', 'sails', 'railings', 'stern', 'bow', 'deck', 'hull']) {
      expect(html).toContain(`data-part="${part}"`);
      expect(html).toContain(`id="captain-ship-${part}"`);
    }
    expect(html).toContain('shape-rendering="crispEdges"');
    expect(html).toContain('data-testid="captain-turn-marker-p2"');
    expect(html).toContain('bg-[#0B1222]/92');
  });

  it('Lote 5: océano en tres planos independientes con estela de flotación que se oculta al hundirse', () => {
    // Flotando (betting): 3 planos independientes + estela de casco activa, sin burbujas
    const floatingHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'SEA005',
        state: makeBaseState(),
        localPlayerId: 'p2',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(floatingHtml).toContain('data-testid="captain-ocean-plane-a"');
    expect(floatingHtml).toContain('data-testid="captain-ocean-plane-b"');
    expect(floatingHtml).toContain('data-testid="captain-ocean-plane-c"');
    expect(floatingHtml).toContain('data-testid="captain-hull-wake"');
    expect(floatingHtml).toContain('captain-ocean-plane-a');
    expect(floatingHtml).toContain('captain-ocean-plane-b');
    expect(floatingHtml).toContain('captain-ocean-plane-c');
    expect(floatingHtml).toContain('captain-pixel-bob');
    expect(floatingHtml).not.toContain('data-testid="captain-sink-bubbles"');

    // Hundimiento (sink): estela de navegación desaparece, burbujas de hundimiento permanecen
    const sinkingHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'SEA005',
        state: makeBaseState({
          phase: 'round_reveal',
          turnPlayerId: null,
          turnEndsAtMs: null,
          revealGeneration: 1,
          reveal: {
            roundNumber: 2,
            outcome: 'sink',
            exactAnswerCanonical: '15',
            explanation: '',
            sourceUrl: '',
            captainId: 'p1',
            bidCanonical: '10',
            pointsDeltaByPlayerId: { p1: -1, p2: 0, p3: 0 },
            rolesByPlayerId: { p1: 'captain', p2: 'crew', p3: 'desert' },
            captainRoundAwardedToPlayerId: 'p1',
          },
        }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(sinkingHtml).toContain('data-testid="captain-ocean-plane-a"');
    expect(sinkingHtml).toContain('data-testid="captain-ocean-plane-b"');
    expect(sinkingHtml).toContain('data-testid="captain-ocean-plane-c"');
    expect(sinkingHtml).not.toContain('data-testid="captain-hull-wake"');
    expect(sinkingHtml).toContain('data-testid="captain-sink-bubbles"');
  });

  it('Lote 2 (ciclo 4): TowerCinematicIntro reutiliza puertas, título CAPITÁN OTAKU y ¡COMIENCEN! con customStage', () => {
    const now = Date.now();
    // Etapa opening (t=3200ms -> puertas abiertas + título CAPITÁN OTAKU)
    const openingHtml = renderToStaticMarkup(
      React.createElement(TowerCinematicIntro, {
        topicId: 'capitan-otaku',
        mode: 'classic',
        modeLabel: 'Capitán Otaku',
        customDisplayTitle: 'CAPITÁN OTAKU',
        customFooterLabel: 'Ronda 1/7 · 20s primer turno',
        customExitVariant: 'sea-breeze',
        customAccentHex: '#77D8D5',
        customIdentity: {
          seedId: 'capitan-otaku-mode',
          metaLabel: 'Modo Online · 7 rondas',
          kicker: 'TRAVESÍA EN ALTA MAR',
          title: 'CAPITÁN OTAKU',
          subtitle: 'APUESTAS ANIME EN ALTA MAR',
          emblem: null,
        },
        customStage: React.createElement('div', { 'data-testid': 'captain-intro-custom-stage' }, 'STAGE'),
        participants: [
          { id: 'p1', name: 'Host', avatarId: 'classic_climber', floor: 1 },
          { id: 'p2', name: 'Invitado', avatarId: 'classic_climber', floor: 1 },
        ],
        syncEndsAtMs: now + 4_000, // ~3220ms transcurridos de 7220ms -> opening!
        clockOffsetMs: 0,
        onComplete: () => {},
      })
    );
    expect(openingHtml).toContain('data-testid="tower-cinematic-intro"');
    expect(openingHtml).toContain('data-intro-phase="opening"');
    expect(openingHtml).toContain('data-split-state="opening"');
    expect(openingHtml).toContain('data-testid="captain-intro-custom-stage"');
    expect(openingHtml).toContain('data-testid="tower-intro-tower-title"');
    expect(openingHtml).toContain('data-tower-title="CAPITÁN OTAKU"');
    expect(openingHtml).toContain('Ronda 1/7 · 20s primer turno');
    expect(openingHtml.toLowerCase()).not.toContain('one piece');

    // Etapa start (t=6500ms -> ¡COMIENCEN! antes de la primera pregunta)
    const startHtml = renderToStaticMarkup(
      React.createElement(TowerCinematicIntro, {
        topicId: 'capitan-otaku',
        mode: 'classic',
        modeLabel: 'Capitán Otaku',
        customDisplayTitle: 'CAPITÁN OTAKU',
        customStage: React.createElement('div', { 'data-testid': 'captain-intro-custom-stage' }, 'STAGE'),
        participants: [{ id: 'p1', name: 'Host', avatarId: 'classic_climber', floor: 1 }],
        syncEndsAtMs: now + 700, // ~6520ms transcurridos -> start!
        clockOffsetMs: 0,
        onComplete: () => {},
      })
    );
    expect(startHtml).toContain('data-intro-phase="start"');
    expect(startHtml).toContain('data-testid="tower-intro-start-banner"');
    expect(startHtml).toContain('¡COMIENCEN!');
  });

  it('Lote 3 (ciclo 4): Desertores aparecen en salvavidas amarillo fuera del grupo barco y sin repetir deriva en montaje', () => {
    const html = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'BUOY03',
        state: makeBaseState({
          players: [
            { id: 'p1', seatIndex: 0, name: 'Cap', avatarId: 'classic_climber', connected: true, leftMatch: false, score: 0, captainRounds: 1, roundRole: 'captain', lastBidCanonical: '10', placement: null },
            { id: 'p2', seatIndex: 1, name: 'Des1', avatarId: 'classic_climber', connected: true, leftMatch: false, score: 0, captainRounds: 0, roundRole: 'desert', lastBidCanonical: null, placement: null },
            { id: 'p3', seatIndex: 2, name: 'Des2', avatarId: 'classic_climber', connected: true, leftMatch: false, score: 0, captainRounds: 0, roundRole: 'desert', lastBidCanonical: null, placement: null },
            { id: 'p4', seatIndex: 3, name: 'Crew', avatarId: 'classic_climber', connected: true, leftMatch: false, score: 0, captainRounds: 0, roundRole: 'crew', lastBidCanonical: null, placement: null },
          ],
        }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(html).toContain('data-testid="captain-desert-water-layer"');
    // No están dentro de cubierta (no aparecen como captain-player-*)
    expect(html).not.toContain('data-testid="captain-player-p2"');
    expect(html).not.toContain('data-testid="captain-player-p3"');
    // Sí están en sus salvavidas amarillos sin repetir deriva histórica
    expect(html).toContain('data-testid="captain-desert-buoy-p2" data-buoy-drift="false"');
    expect(html).toContain('data-testid="captain-desert-buoy-p3" data-buoy-drift="false"');
    expect(html).toContain('data-testid="captain-lifebuoy-sprite"');
    // Posiciones horizontales distintas
    expect(html).toContain('left:13%;bottom:7.8%');
    expect(html).toContain('left:23.5%;bottom:12%');
  });

  it('Lote 4 (ciclo 4): muestra anuncio de suspenso sin respuesta y desglose individual de puntos al revelar', () => {
    const now = Date.now();
    // 1. Suspenso: texto exacto, sin respuesta, sin desglose, sin botón Continuar
    const suspHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'SUSP04',
        state: makeBaseState({
          phase: 'round_suspense',
          turnPlayerId: null,
          turnEndsAtMs: null,
          suspenseEndsAtMs: now + 3_000,
          reveal: null,
        }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onContinue: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(suspHtml).toContain('data-testid="captain-suspense-banner"');
    expect(suspHtml).toContain('Todos los participantes hicieron sus apuestas, la respuesta es...');
    expect(suspHtml).not.toContain('data-testid="captain-reveal-panel"');
    expect(suspHtml).not.toContain('data-testid="captain-reveal-points-breakdown"');
    expect(suspHtml).not.toContain('data-testid="captain-continue-btn"');

    // 2. Revelación: desglose individual (+4 puntos, −1 punto, 0 puntos) conservando DESERTOR
    const revHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'SUSP04',
        state: makeBaseState({
          phase: 'round_reveal',
          turnPlayerId: null,
          turnEndsAtMs: null,
          revealGeneration: 1,
          revealStartedAtMs: now,
          revealEndsAtMs: now + 10_000,
          revealRequiredPlayerIds: ['p1', 'p2', 'p3'],
          revealContinuePlayerIds: [],
          reveal: {
            roundNumber: 2,
            outcome: 'sink',
            exactAnswerCanonical: '12',
            explanation: '',
            sourceUrl: '',
            captainId: 'p1',
            bidCanonical: '15.5',
            pointsDeltaByPlayerId: { p1: -1, p2: 0, p3: 2 },
            rolesByPlayerId: { p1: 'captain', p2: 'crew', p3: 'desert' },
            captainRoundAwardedToPlayerId: 'p1',
          },
        }),
        localPlayerId: 'p1',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onContinue: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(revHtml).toContain('data-testid="captain-reveal-points-breakdown"');
    expect(revHtml).toContain('−1 punto');
    expect(revHtml).toContain('0 puntos');
    expect(revHtml).toContain('+2 puntos');
    expect(revHtml).toContain('DESERTOR');
  });

  it('Lote 5 (ciclo 4): primer timeout como apuesta 0 muestra capitán con "0" (sin TIMEOUT ni salvavidas)', () => {
    const html = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'ZERO05',
        state: makeBaseState({
          currentBidCanonical: '0',
          currentCaptainId: 'p1',
          turnPlayerId: 'p2',
          players: [
            { id: 'p1', seatIndex: 0, name: 'Primero', avatarId: 'classic_climber', connected: true, leftMatch: false, score: 0, captainRounds: 0, roundRole: 'captain', lastBidCanonical: '0', placement: null },
            { id: 'p2', seatIndex: 1, name: 'Segundo', avatarId: 'classic_climber', connected: true, leftMatch: false, score: 0, captainRounds: 0, roundRole: 'pending', lastBidCanonical: null, placement: null },
          ],
        }),
        localPlayerId: 'p2',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(html).toContain('data-testid="captain-hat-owner-p1"');
    expect(html).toMatch(/data-testid="captain-current-bid"[^>]*>0</);
    expect(html).toContain('data-testid="captain-player-p1"');
    expect(html).not.toContain('data-testid="captain-desert-buoy-p1"');
    expect(html).not.toContain('TIMEOUT');
    expect(html).not.toContain('DESERTOR');
  });

  it('Lote 8 regresión: PixelCaptainHatSvg y CapitanOtakuPodiumView nunca renderizan un SVG sin dimensiones explícitas', () => {
    const emptyClassHtml = renderToStaticMarkup(
      React.createElement(PixelCaptainHatSvg, { className: '' })
    );
    expect(emptyClassHtml).toContain('viewBox="0 0 32 16"');
    expect(emptyClassHtml).toContain('h-[18px]');
    expect(emptyClassHtml).toContain('w-[36px]');

    const defaultHtml = renderToStaticMarkup(React.createElement(PixelCaptainHatSvg));
    expect(defaultHtml).toContain('h-[18px]');
    expect(defaultHtml).toContain('w-[36px]');

    const podiumHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuPodiumView, {
        roomCode: 'P0DIUM',
        state: makeBaseState({
          phase: 'podium',
          podium: [
            {
              id: 'p1',
              name: 'Luffy',
              avatarId: 'luffy_strawhat',
              score: 12,
              captainRounds: 3,
              placement: 1,
            },
          ],
        }),
        localPlayerId: 'p1',
        isHost: true,
        onReturnToLobby: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(podiumHtml).toContain('h-[26px] w-[52px] sm:h-[34px] sm:w-[68px]');
    expect(podiumHtml).toContain('data-testid="captain-return-lobby-btn"');
    expect(podiumHtml).toContain('data-testid="captain-podium-ship-scene"');
    expect(podiumHtml).toContain('data-testid="captain-podium-exit-btn"');
    expect(podiumHtml).not.toContain('data-testid="captain-podium-exit-confirm-modal"');
  });

  it('Ciclo #5 Lote 4: tabla de puntuaciones visible en escritorio, cerrada por defecto en móvil y sin duplicados', () => {
    const html = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'TABLA1',
        state: makeBaseState({
          currentCaptainId: 'p2',
          players: [
            { id: 'p1', seatIndex: 0, name: 'Akira', avatarId: 'classic_climber', connected: true, leftMatch: false, score: -1, captainRounds: 0, roundRole: 'desert', lastBidCanonical: null, placement: null },
            { id: 'p2', seatIndex: 1, name: 'Luffy', avatarId: 'luffy_strawhat', connected: true, leftMatch: false, score: 8, captainRounds: 2, roundRole: 'captain', lastBidCanonical: '12', placement: null },
            { id: 'p3', seatIndex: 2, name: 'Zoro', avatarId: 'zoro_santoryu', connected: true, leftMatch: false, score: 4, captainRounds: 1, roundRole: 'crew', lastBidCanonical: null, placement: null },
            { id: 'p4', seatIndex: 3, name: 'Goku', avatarId: 'goku_saiyan', connected: true, leftMatch: false, score: 0, captainRounds: 0, roundRole: 'pending', lastBidCanonical: null, placement: null },
            // Duplicado simulado para comprobar deduplicación estable por id
            { id: 'p2', seatIndex: 1, name: 'Luffy', avatarId: 'luffy_strawhat', connected: true, leftMatch: false, score: 8, captainRounds: 2, roundRole: 'captain', lastBidCanonical: '12', placement: null },
          ],
        }),
        localPlayerId: 'p3',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );

    expect(html).toContain('data-testid="captain-scoreboard-desktop"');
    expect(html).toContain('data-testid="captain-scoreboard-toggle-btn"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('data-testid="captain-scoreboard-mobile"');
    // Orden DESC por puntuación: Luffy (8) antes que Zoro (4) antes que Goku (0) antes que Akira (-1)
    const idxLuffy = html.indexOf('data-testid="captain-scoreboard-desktop-row-p2"');
    const idxZoro = html.indexOf('data-testid="captain-scoreboard-desktop-row-p3"');
    const idxGoku = html.indexOf('data-testid="captain-scoreboard-desktop-row-p4"');
    const idxAkira = html.indexOf('data-testid="captain-scoreboard-desktop-row-p1"');
    expect(idxLuffy).toBeGreaterThan(-1);
    expect(idxLuffy).toBeLessThan(idxZoro);
    expect(idxZoro).toBeLessThan(idxGoku);
    expect(idxGoku).toBeLessThan(idxAkira);
    // Sin filas duplicadas
    expect(html.match(/data-testid="captain-scoreboard-desktop-row-p2"/g)?.length).toBe(1);
    // Roles autoritativos y .captain-num
    expect(html).toMatch(/data-testid="captain-scoreboard-desktop-role-p2"[^>]*>Capitán</);
    expect(html).toMatch(/data-testid="captain-scoreboard-desktop-role-p1"[^>]*>Desertor</);
    expect(html).toMatch(/data-testid="captain-scoreboard-desktop-role-p3"[^>]*>Trip\.</);
    expect(html).toMatch(/data-testid="captain-scoreboard-desktop-role-p4"[^>]*>Pend\.</);
    expect(html).toMatch(/data-testid="captain-scoreboard-desktop-score-p1"[^>]*captain-num[^>]*>-1</);
  });

  it('Ciclo #5 Lote 5: podio reutiliza estructura Versus (header, banner, tarjetas 2 col, victory/defeat por ganador real, escena barco y modal salida)', () => {
    const html = renderToStaticMarkup(
      React.createElement(CapitanOtakuPodiumView, {
        roomCode: 'VERSUS',
        state: makeBaseState({
          phase: 'podium',
          isTie: true,
          winnerIds: ['p1', 'p2'],
          players: [
            { id: 'p1', seatIndex: 0, name: 'Luffy', avatarId: 'luffy_strawhat', connected: true, leftMatch: false, score: 12, captainRounds: 3, roundRole: 'captain', lastBidCanonical: null, placement: 1 },
            { id: 'p2', seatIndex: 1, name: 'Zoro', avatarId: 'zoro_santoryu', connected: true, leftMatch: false, score: 12, captainRounds: 2, roundRole: 'crew', lastBidCanonical: null, placement: 1 },
            { id: 'p3', seatIndex: 2, name: 'Goku', avatarId: 'goku_saiyan', connected: false, leftMatch: false, score: 4, captainRounds: 1, roundRole: 'crew', lastBidCanonical: null, placement: 3 },
            { id: 'p4', seatIndex: 3, name: 'Akira', avatarId: 'classic_climber', connected: false, leftMatch: true, score: -1, captainRounds: 0, roundRole: 'desert', lastBidCanonical: null, placement: 4 },
          ],
          podium: [
            { id: 'p1', name: 'Luffy', avatarId: 'luffy_strawhat', score: 12, captainRounds: 3, placement: 1 },
            { id: 'p2', name: 'Zoro', avatarId: 'zoro_santoryu', score: 12, captainRounds: 2, placement: 1 },
            { id: 'p3', name: 'Goku', avatarId: 'goku_saiyan', score: 4, captainRounds: 1, placement: 3 },
            { id: 'p4', name: 'Akira', avatarId: 'classic_climber', score: -1, captainRounds: 0, placement: 4 },
          ],
        }),
        localPlayerId: 'p2',
        isHost: false,
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onReturnToLobby: () => {},
        onLeaveRoom: () => {},
      })
    );

    expect(html).toContain('SALA VERSUS');
    expect(html).toContain('Empate: Luffy y Zoro');
    expect(html).toContain('data-testid="captain-podium-ship-scene"');
    expect(html).toContain('data-testid="captain-podium-actions-grid"');
    expect(html).toContain('data-testid="captain-podium-exit-btn"');
    expect(html).not.toContain('data-testid="captain-return-lobby-btn"');
    // Ganadores reales (empate en 1º) usan victory; los demás derrota
    expect(html).toContain('data-testid="captain-podium-row-p1" data-placement="1" data-winner="true" data-animation="victory"');
    expect(html).toContain('data-testid="captain-podium-row-p2" data-placement="1" data-winner="true" data-animation="victory"');
    expect(html).toContain('data-testid="captain-podium-row-p3" data-placement="3" data-winner="false" data-animation="defeat"');
    expect(html).toContain('data-testid="captain-podium-row-p4" data-placement="4" data-winner="false" data-animation="defeat"');
    expect(html).toContain('Zoro (Tú)');
    expect(html).toContain('DESCONECTADO');
    expect(html).toContain('ABANDONÓ');
    expect(html).toContain('captain-num');
  });

  it('muestra META de puntos en arena y podio cuando winMode es points', () => {
    const arenaHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuArenaView, {
        roomCode: 'META01',
        state: makeBaseState({ winMode: 'points', targetScore: 20, roundNumber: 3, totalRounds: 30 }),
        localPlayerId: 'p2',
        clockOffsetMs: 0,
        soundEnabled: true,
        onToggleSound: () => {},
        onSendAction: () => {},
        onSync: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(arenaHtml).toContain('META 20 PTS');
    expect(arenaHtml).toContain('R3');

    const podiumHtml = renderToStaticMarkup(
      React.createElement(CapitanOtakuPodiumView, {
        roomCode: 'META01',
        state: makeBaseState({
          phase: 'podium',
          winMode: 'points',
          targetScore: 20,
          roundNumber: 5,
          totalRounds: 30,
          isTie: false,
          winnerIds: ['p1'],
          players: [
            { id: 'p1', seatIndex: 0, name: 'Luffy', avatarId: 'luffy_strawhat', connected: true, leftMatch: false, score: 20, captainRounds: 4, roundRole: 'captain', lastBidCanonical: null, placement: 1 },
            { id: 'p2', seatIndex: 1, name: 'Vegeta', avatarId: 'vegeta_saiyan', connected: true, leftMatch: false, score: 8, captainRounds: 1, roundRole: 'crew', lastBidCanonical: null, placement: 2 },
          ],
          podium: [
            { id: 'p1', name: 'Luffy', avatarId: 'luffy_strawhat', score: 20, captainRounds: 4, placement: 1 },
            { id: 'p2', name: 'Vegeta', avatarId: 'vegeta_saiyan', score: 8, captainRounds: 1, placement: 2 },
          ],
        }),
        localPlayerId: 'p1',
        isHost: true,
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onReturnToLobby: () => {},
        onLeaveRoom: () => {},
      })
    );
    expect(podiumHtml).toContain('META ');
    expect(podiumHtml).toContain('20 pts');
    expect(podiumHtml).toContain('5 rondas');
  });
});
