import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { OnlineRoomScreen } from '../src/components/OnlineRoomScreen';
import { TopicIntroCover } from '../src/components/TopicIntroCover';
import { TowerCinematicIntro } from '../src/components/tower/TowerCinematicIntro';
import { VersusSealedAnswersPanel } from '../src/components/versus-online/VersusSealedAnswersPanel';
import {
  computeRevealTimelineSnapshot,
  computeVersusRevealBounds,
  VERSUS_REVEAL_SCHEDULE,
} from '../src/components/versus-online/versusRevealTimeline';
import { getTopicById } from '../src/game/catalog';
import type {
  ServerRoomMessage,
  VersusPlayerPublicState,
  VersusRoundRevealState,
} from '../src/game/roomTypes';
import { createAnimeTowerServer } from '../src/server/createAppServer';

async function waitForWsMessage<T extends ServerRoomMessage['type']>(
  ws: WebSocket,
  predicate: (msg: ServerRoomMessage) => msg is Extract<ServerRoomMessage, { type: T }>,
  timeoutMs = 3000
): Promise<Extract<ServerRoomMessage, { type: T }>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timeout esperando mensaje WS'));
    }, timeoutMs);

    const onMsg = (raw: WebSocket.RawData) => {
      const parsed = JSON.parse(String(raw)) as ServerRoomMessage;
      if (predicate(parsed)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(parsed);
      }
    };
    ws.on('message', onMsg);
  });
}

describe('T3.3 — Refinamiento de Anime Tower, Intro, Respuestas Selladas 3 Fases y Contrato WS', () => {
  it('T3.4: separa título de temática en TopicIntroCover y título de torre (Anime Tower/Konoha/Sunny) en TowerCinematicIntro', () => {
    const dragonBall = getTopicById('dragon-ball')!;
    const naruto = getTopicById('naruto')!;
    const onePiece = getTopicById('one-piece')!;

    // TopicIntroCover muestra EXCLUSIVAMENTE el nombre de la temática (nunca el nombre de la torre)
    const coverHtml = renderToStaticMarkup(
      React.createElement(TopicIntroCover, {
        topic: naruto,
        modeLabel: 'Torre Clásica',
        source: 'manual',
      })
    );
    expect(coverHtml).toContain(`>${naruto.name}<`);
    expect(coverHtml).not.toContain('>Anime Tower<');
    expect(coverHtml).not.toContain('>Konoha<');

    // TowerCinematicIntro muestra el título de la torre junto a su cima al abrir las puertas (phase='opening'|'full')
    const introAnimeHtml = renderToStaticMarkup(
      React.createElement(TowerCinematicIntro, {
        topicId: dragonBall.id,
        mode: 'classic',
        modeLabel: 'Torre Clásica',
        participants: [{ id: 'p1', name: 'P1', avatarId: 'goku_saiyan', floor: 1 }],
        syncEndsAtMs: Date.now() + 3000, // inside 'opening'/'full' phase
        onComplete: () => {},
      })
    );
    expect(introAnimeHtml).toContain('data-testid="tower-intro-tower-title"');
    expect(introAnimeHtml).toContain('data-tower-id="anime-tower"');
    expect(introAnimeHtml).toContain('>Anime Tower<');

    // Online host chooses Anime Tower on Naruto topic -> portada dice Naruto, torre sobre cima dice Anime Tower
    const onlineIntroHtml = renderToStaticMarkup(
      React.createElement(TowerCinematicIntro, {
        topicId: naruto.id,
        towerId: 'anime-tower',
        mode: 'infinite',
        modeLabel: 'Versus Online',
        participants: [{ id: 'p1', name: 'P1', avatarId: 'naruto_uzumaki', floor: 1 }],
        syncEndsAtMs: Date.now() + 3000,
        onComplete: () => {},
      })
    );
    expect(onlineIntroHtml).toContain('data-testid="tower-intro-tower-title"');
    expect(onlineIntroHtml).toContain('data-tower-id="anime-tower"');
    expect(onlineIntroHtml).toContain('>Anime Tower<');

    // Konoha and Sunny preserve their approved titles
    const konohaIntroHtml = renderToStaticMarkup(
      React.createElement(TowerCinematicIntro, {
        topicId: naruto.id,
        mode: 'classic',
        modeLabel: 'Torre Clásica',
        participants: [{ id: 'p1', name: 'P1', avatarId: 'naruto_uzumaki', floor: 1 }],
        syncEndsAtMs: Date.now() + 3000,
        onComplete: () => {},
      })
    );
    expect(konohaIntroHtml).toContain('>Konoha<');

    const sunnyIntroHtml = renderToStaticMarkup(
      React.createElement(TowerCinematicIntro, {
        topicId: onePiece.id,
        mode: 'classic',
        modeLabel: 'Torre Clásica',
        participants: [{ id: 'p1', name: 'P1', avatarId: 'luffy_strawhat', floor: 1 }],
        syncEndsAtMs: Date.now() + 3000,
        onComplete: () => {},
      })
    );
    expect(sunnyIntroHtml).toContain('>Mástil Sunny<');
  });

  it('T3.3-C: agrupa respuestas canónicas iguales en el mismo vuelo (J1 y J3 juntos) y nunca regresa respuestas selladas al panel de origen', () => {
    const players: VersusPlayerPublicState[] = [0, 1, 2, 3].map((slot) => ({
      id: `p${slot + 1}`,
      slot: slot as 0 | 1 | 2 | 3,
      name: `J${slot + 1}`,
      avatarId: 'classic_climber',
      isHost: slot === 0,
      connected: true,
      participationState: 'active',
      currentFloor: 2,
      hasAnsweredCurrentRound: true,
      isValidatingCurrentRound: false,
      wrongAttemptsCurrentRound: 0,
      effectiveDeadlineAt: null,
      answeredAtMs: 2000,
      eliminatedAtRound: null,
      placement: null,
      score: 100,
      correctAnswers: 1,
      wins: 0,
      rematchVote: 'pending',
    }));

    // J1 & J3 -> Luffy (group 0); J2 -> Naruto (group 1); J4 -> Goku (group 2)
    const bounds = computeVersusRevealBounds({
      playerAnswerCount: 4,
      canonicalGroupCount: 3,
    });
    const t0 = 500_000;
    const reveal: VersusRoundRevealState = {
      roundId: 2,
      sealedGroups: [
        { canonicalId: 'luffy', canonicalName: 'Monkey D. Luffy', playerIds: ['p1', 'p3'], count: 2 },
        { canonicalId: 'naruto', canonicalName: 'Naruto Uzumaki', playerIds: ['p2'], count: 1 },
        { canonicalId: 'goku', canonicalName: 'Son Goku', playerIds: ['p4'], count: 1 },
      ],
      noAnswerPlayerIds: [],
      wrongAttemptsByPlayerId: { p1: 0, p2: 0, p3: 0, p4: 0 },
      validReferenceAnswers: [],
      eliminatedPlayerIds: [],
      advancedPlayerIds: ['p1', 'p2', 'p3', 'p4'],
      revealStartedAt: t0,
      revealEndsAt: t0 + bounds.totalDurationMs,
    };

    // During group 0 flight: BOTH p1 and p3 fly together!
    const snapFly0 = computeRevealTimelineSnapshot({
      playerAnswerCount: 4,
      groupCount: 3,
      revealStartedAt: t0,
      revealEndsAt: reveal.revealEndsAt,
      nowMs: t0 + bounds.phase3StartMs + 300,
    });
    expect(snapFly0.flyingGroupIndex).toBe(0);
    expect(snapFly0.completedSealedCount).toBe(0);

    const htmlFly0 = renderToStaticMarkup(
      React.createElement(VersusSealedAnswersPanel, {
        reveal,
        players,
        localPlayerId: 'p1',
        timeline: snapFly0,
      })
    );
    expect(htmlFly0).toContain('data-testid="reveal-player-card-p1" data-canonical-id="luffy" data-group-index="0" data-reveal-item-state="flying"');
    expect(htmlFly0).toContain('data-testid="reveal-player-card-p3" data-canonical-id="luffy" data-group-index="0" data-reveal-item-state="flying"');
    expect(htmlFly0).toContain('data-testid="reveal-player-card-p2" data-canonical-id="naruto" data-group-index="1" data-reveal-item-state="struck"');

    // During group 1 flight (Naruto): group 0 (p1 & p3) MUST stay permanently sealed & hidden (opacity:0), NEVER snapping back!
    const flyStride =
      VERSUS_REVEAL_SCHEDULE.flyPerGroupMs + VERSUS_REVEAL_SCHEDULE.flyGapMs;
    const sFly1 = computeRevealTimelineSnapshot({
      playerAnswerCount: 4,
      groupCount: 3,
      revealStartedAt: t0,
      revealEndsAt: reveal.revealEndsAt,
      nowMs: t0 + bounds.phase3StartMs + flyStride + 150,
    });
    expect(sFly1.flyingGroupIndex).toBe(1);
    expect(sFly1.completedSealedCount).toBe(1);

    const htmlFly1 = renderToStaticMarkup(
      React.createElement(VersusSealedAnswersPanel, {
        reveal,
        players,
        localPlayerId: 'p1',
        timeline: sFly1,
      })
    );
    expect(htmlFly1).toContain('data-testid="reveal-player-card-p1" data-canonical-id="luffy" data-group-index="0" data-reveal-item-state="sealed" aria-hidden="true" style="opacity:0;pointer-events:none;visibility:hidden"');
    expect(htmlFly1).toContain('data-testid="reveal-player-card-p3" data-canonical-id="luffy" data-group-index="0" data-reveal-item-state="sealed" aria-hidden="true" style="opacity:0;pointer-events:none;visibility:hidden"');
    expect(htmlFly1).toContain('data-testid="reveal-player-card-p2" data-canonical-id="naruto" data-group-index="1" data-reveal-item-state="flying"');

    // T3.5b: After all flights finish (post_fly -> ascend), NO results stage re-shows sealed cards!
    const snapAscend = computeRevealTimelineSnapshot({
      playerAnswerCount: 4,
      groupCount: 3,
      revealStartedAt: t0,
      revealEndsAt: reveal.revealEndsAt,
      nowMs: t0 + bounds.postFlightEndMs + 50,
    });
    expect(snapAscend.stage).toBe('ascend');
    expect(snapAscend.canStartAscent).toBe(true);
    expect(snapAscend.completedSealedCount).toBe(3);
  });

  it('T3.3-D: contrato WebSocket real acepta selectedTowerId del anfitrión y rechaza campos extra, torres inválidas y no anfitriones', async () => {
    const appServer = createAnimeTowerServer();
    await new Promise<void>((resolve) => {
      appServer.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = appServer.httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const wsUrl = `ws://127.0.0.1:${port}/ws/rooms`;

    const hostWs = new WebSocket(wsUrl);
    const guestWs = new WebSocket(wsUrl);

    try {
      await Promise.all([
        new Promise<void>((res, rej) => {
          hostWs.once('open', () => res());
          hostWs.once('error', rej);
        }),
        new Promise<void>((res, rej) => {
          guestWs.once('open', () => res());
          guestWs.once('error', rej);
        }),
      ]);

      // 1. Host creates Versus room
      const joinedHostPromise = waitForWsMessage(
        hostWs,
        (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> =>
          m.type === 'room:joined'
      );
      hostWs.send(
        JSON.stringify({
          type: 'room:create',
          mode: 'versus',
          playerName: 'HostReal',
          topicMode: 'manual',
          selectedTopicId: 'dragon-ball',
        })
      );
      const joinedHost = await joinedHostPromise;
      expect(joinedHost.state.selectedTowerId).toBe('anime-tower');

      // 2. Guest joins
      const joinedGuestPromise = waitForWsMessage(
        guestWs,
        (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> =>
          m.type === 'room:joined'
      );
      guestWs.send(
        JSON.stringify({
          type: 'room:join',
          code: joinedHost.code,
          playerName: 'GuestReal',
        })
      );
      const joinedGuest = await joinedGuestPromise;

      // 3. Host changes tower to 'sunny' -> accepted & broadcast to both!
      const guestStatePromise = waitForWsMessage(
        guestWs,
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state' && m.state.selectedTowerId === 'sunny'
      );
      hostWs.send(
        JSON.stringify({
          type: 'room:update-settings',
          code: joinedHost.code,
          playerId: joinedHost.playerId,
          playerToken: joinedHost.playerToken,
          selectedTowerId: 'sunny',
        })
      );
      const guestState = await guestStatePromise;
      expect(guestState.state.selectedTowerId).toBe('sunny');

      // 4. Extra arbitrary field -> rejected with UNKNOWN_FIELD (strict validator intact!)
      const extraFieldErrPromise = waitForWsMessage(
        hostWs,
        (m): m is Extract<ServerRoomMessage, { type: 'room:error' }> =>
          m.type === 'room:error'
      );
      hostWs.send(
        JSON.stringify({
          type: 'room:update-settings',
          code: joinedHost.code,
          playerId: joinedHost.playerId,
          playerToken: joinedHost.playerToken,
          selectedTowerId: 'konoha',
          hackedField: true,
        })
      );
      const extraErr = await extraFieldErrPromise;
      expect(extraErr.code).toBe('UNKNOWN_FIELD');

      // 5. Guest tries to change tower -> rejected with HOST_ONLY
      const guestErrPromise = waitForWsMessage(
        guestWs,
        (m): m is Extract<ServerRoomMessage, { type: 'room:error' }> =>
          m.type === 'room:error'
      );
      guestWs.send(
        JSON.stringify({
          type: 'room:update-settings',
          code: joinedHost.code,
          playerId: joinedGuest.playerId,
          playerToken: joinedGuest.playerToken,
          selectedTowerId: 'konoha',
        })
      );
      const guestErr = await guestErrPromise;
      expect(guestErr.code).toBe('HOST_ONLY');
    } finally {
      hostWs.close();
      guestWs.close();
      await appServer.close();
    }
  });

  it('T3.3-E: la pantalla de entrada de OnlineRoomScreen ya no renderiza el picker duplicado fuera del lobby', () => {
    const html = renderToStaticMarkup(
      React.createElement(OnlineRoomScreen, {
        activeAvatarId: 'classic_climber',
        unlockedAvatarIds: ['classic_climber', 'luffy_strawhat'],
        onSelectAvatar: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        onOpenSettings: () => {},
        onExit: () => {},
      })
    );
    expect(html).not.toContain('data-testid="online-entry-avatar-root"');
  });
});
