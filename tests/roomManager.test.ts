import { afterEach, describe, expect, it } from 'vitest';
import { CATEGORY_TOPICS, FRANCHISE_TOPICS, ALL_TOPICS } from '../src/game/catalog';
import {
  isValidRoomCode,
  normalizeRoomCode,
  RoomManager,
  type RoomSocketLike,
} from '../src/server/roomManager';
import type { ServerRoomMessage } from '../src/game/roomTypes';

class MockRoomSocket implements RoomSocketLike {
  public readyState = 1;
  public readonly messages: ServerRoomMessage[] = [];
  public closedWith: { code?: number; reason?: string } | null = null;

  send(data: string): void {
    this.messages.push(JSON.parse(data) as ServerRoomMessage);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.closedWith = { code, reason };
  }

  lastState() {
    const msg = [...this.messages]
      .reverse()
      .find((m): m is Extract<ServerRoomMessage, { type: 'room:state' }> => m.type === 'room:state');
    return msg?.state ?? null;
  }

  lastError() {
    return [...this.messages]
      .reverse()
      .find((m): m is Extract<ServerRoomMessage, { type: 'room:error' }> => m.type === 'room:error');
  }
}

describe('Área G — Salas multijugador (RoomManager)', () => {
  const managers: RoomManager[] = [];

  function createManager(options: ConstructorParameters<typeof RoomManager>[0] = {}) {
    const manager = new RoomManager({
      useAi: false,
      introDurationMs: 0,
      lobbyDisconnectGraceMs: 40,
      ...options,
    });
    managers.push(manager);
    return manager;
  }

  afterEach(() => {
    while (managers.length > 0) {
      managers.pop()!.dispose();
    }
  });

  it('normaliza y valida códigos de sala correctamente', () => {
    expect(normalizeRoomCode(' ab-cd23 ')).toBe('ABCD23');
    expect(isValidRoomCode('ABCD23')).toBe(true);
    expect(isValidRoomCode('AB12')).toBe(false);
    expect(isValidRoomCode('OOOOOO')).toBe(false); // O/0/I/1 excluidos del alfabeto
  });

  it('crea sala Versus, une hasta 4 jugadores, rechaza 5to jugador y exige token válido para controles de host', () => {
    const manager = createManager();
    const hostSock = new MockRoomSocket();
    const guestSock = new MockRoomSocket();
    const thirdSock = new MockRoomSocket();
    const fourthSock = new MockRoomSocket();
    const extraSock = new MockRoomSocket();

    const host = manager.createRoom(
      {
        mode: 'versus',
        playerName: 'Naruto',
        topicMode: 'manual',
        selectedTopicId: 'naruto',
      },
      hostSock
    );
    expect(host).not.toBeNull();
    expect(isValidRoomCode(host!.code)).toBe(true);

    const preview = manager.getRoomPreview(host!.code);
    expect(preview.exists).toBe(true);
    expect(preview.canJoin).toBe(true);
    expect(preview.playerCount).toBe(1);
    expect(preview.maxPlayers).toBe(4);

    const guest = manager.joinRoom({ code: host!.code, playerName: 'Sasuke' }, guestSock);
    expect(guest).not.toBeNull();
    const p3 = manager.joinRoom({ code: host!.code, playerName: 'Sakura' }, thirdSock);
    expect(p3).not.toBeNull();
    const p4 = manager.joinRoom({ code: host!.code, playerName: 'Kakashi' }, fourthSock);
    expect(p4).not.toBeNull();
    expect(manager.getRoomPreview(host!.code).canJoin).toBe(false);

    // 5to jugador rechazado por capacidad
    const fifth = manager.joinRoom({ code: host!.code, playerName: 'Rock Lee' }, extraSock);
    expect(fifth).toBeNull();
    expect(extraSock.lastError()).toBeDefined();

    // Token falsificado rechazado con UNAUTHORIZED
    const fakeStart = manager.startMatch(
      {
        code: host!.code,
        playerId: host!.playerId,
        playerToken: 'invalid-token-value',
      },
      hostSock
    );
    expect(fakeStart).toBe(false);
    expect(hostSock.lastError()?.code).toBe('UNAUTHORIZED');

    // Invitado no puede iniciar la partida
    const guestStart = manager.startMatch(
      {
        code: host!.code,
        playerId: guest!.playerId,
        playerToken: guest!.playerToken,
      },
      guestSock
    );
    expect(guestStart).toBe(false);
  });

  it('permite expulsar en lobby, transferir host al abandonar y cerrar sala cuando queda vacía', () => {
    const manager = createManager();
    const s1 = new MockRoomSocket();
    const s2 = new MockRoomSocket();
    const s3 = new MockRoomSocket();

    const p1 = manager.createRoom({ mode: 'survival', playerName: 'Host', initialLives: 2 }, s1)!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'J2' }, s2)!;
    const p3 = manager.joinRoom({ code: p1.code, playerName: 'J3' }, s3)!;

    // Host expulsa a J3
    manager.kickPlayer(
      { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, targetPlayerId: p3.playerId },
      s1
    );
    expect(s3.messages.some((m) => m.type === 'room:kicked')).toBe(true);
    expect(manager.getRoomPreview(p1.code).playerCount).toBe(2);

    // Host abandona -> J2 se convierte en nuevo host
    manager.leaveRoom(
      { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken },
      s1
    );
    const stateAfterLeave = s2.lastState();
    expect(stateAfterLeave?.hostPlayerId).toBe(p2.playerId);
    expect(stateAfterLeave?.players).toHaveLength(1);

    // J2 abandona -> la sala se cierra automáticamente
    manager.leaveRoom(
      { code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken },
      s2
    );
    expect(manager.getRoomPreview(p1.code).exists).toBe(false);
  });

  it('sincroniza desconexión, reconexión por token y cierre tras expirar ventana de gracia en lobby', async () => {
    const manager = createManager({ lobbyDisconnectGraceMs: 45 });
    const s1 = new MockRoomSocket();
    const s2 = new MockRoomSocket();

    const p1 = manager.createRoom(
      { mode: 'versus', playerName: 'Host', topicMode: 'manual', selectedTopicId: 'dragon-ball' },
      s1
    )!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'Rival' }, s2)!;

    // Desconexión de J2 en lobby y reconexión inmediata antes de 45ms
    manager.handleDisconnect(s2);
    expect(s1.lastState()?.players.find((p) => p.id === p2.playerId)?.connected).toBe(false);

    const s2Reconnected = new MockRoomSocket();
    const rejoined = manager.rejoinRoom(
      { code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken },
      s2Reconnected
    );
    expect(rejoined).not.toBeNull();
    expect(s1.lastState()?.players.find((p) => p.id === p2.playerId)?.connected).toBe(true);

    // Ahora J2 se desconecta y NO reconecta -> tras la ventana de gracia es removido del lobby
    manager.handleDisconnect(s2Reconnected);
    await new Promise((r) => setTimeout(r, 90));
    expect(manager.getRoomPreview(p1.code).playerCount).toBe(1);
  });

  it('congela el reloj durante validación IA en Supervivencia, restaura el tiempo en error y permite victoria por rendición', async () => {
    let releaseValidation!: () => void;
    const manager = createManager({
      introDurationMs: 0,
      validateAnswer: async () => {
        await new Promise<void>((resolve) => {
          releaseValidation = resolve;
        });
        return {
          isValid: false,
          canonicalAnswer: '',
          canonicalId: '',
          confidence: 0.9,
          reason: 'Respuesta inválida simulada.',
          alreadyUsed: false,
          source: 'gemini',
        };
      },
    });

    const s1 = new MockRoomSocket();
    const s2 = new MockRoomSocket();
    const p1 = manager.createRoom(
      { mode: 'survival', playerName: 'Rojo', initialLives: 1 },
      s1
    )!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'Azul' }, s2)!;

    expect(
      manager.startMatch(
        { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken },
        s1
      )
    ).toBe(true);

    // Wait for roulette (3600ms) or skip: actually triggerRouletteRound takes 3600ms.
    await new Promise((r) => setTimeout(r, 3700));

    const playingState = s1.lastState()!;
    expect(playingState.phase).toBe('playing');
    expect(playingState.activePlayerId).toBe(p1.playerId);

    const submitPromise = manager.submitAnswer(
      {
        code: p1.code,
        playerId: p1.playerId,
        playerToken: p1.playerToken,
        answer: 'Respuesta desconocida externa',
      },
      s1
    );

    const validatingState = s1.lastState()!;
    expect(validatingState.isValidating).toBe(true);
    expect(validatingState.turnEndsAt).toBeNull();
    expect(typeof validatingState.pausedRemainingMs).toBe('number');
    const frozenMs = validatingState.pausedRemainingMs!;

    await new Promise((r) => setTimeout(r, 120));
    releaseValidation();
    await submitPromise;

    const resumedState = s1.lastState()!;
    expect(resumedState.isValidating).toBe(false);
    expect(resumedState.pausedRemainingMs).toBeNull();
    expect(resumedState.turnEndsAt).not.toBeNull();
    expect(Math.abs(resumedState.turnEndsAt! - Date.now() - frozenMs)).toBeLessThan(120);

    // Rendición de Rojo otorga victoria a Azul
    const forfeited = manager.forfeitTurn(
      { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken },
      s1
    );
    expect(forfeited).toBe(true);
    const finished = s2.lastState()!;
    expect(finished.phase).toBe('finished');
    expect(finished.result?.winnerPlayerId).toBe(p2.playerId);
    expect(finished.result?.finishReason).toBe('forfeit');
  });

  it('aplica poolFilter (all/franchise/category) en ruleta de versus y tower-rush y bloquea a no anfitriones', () => {
    const manager = createManager();
    const sHost = new MockRoomSocket();
    const sGuest = new MockRoomSocket();
    const host = manager.createRoom(
      { mode: 'versus', playerName: 'Host', topicMode: 'roulette', poolFilter: 'all' },
      sHost
    )!;
    const guest = manager.joinRoom({ code: host.code, playerName: 'Guest' }, sGuest)!;

    expect(sHost.lastState()!.poolFilter).toBe('all');

    // Invitado no puede cambiar poolFilter
    expect(
      manager.updateSettings(
        { code: host.code, playerId: guest.playerId, playerToken: guest.playerToken, poolFilter: 'franchise' },
        sGuest
      )
    ).toBe(false);
    expect(sHost.lastState()!.poolFilter).toBe('all');

    // Host cambia a 'franchise' en Versus y sincroniza
    expect(
      manager.updateSettings(
        { code: host.code, playerId: host.playerId, playerToken: host.playerToken, poolFilter: 'franchise' },
        sHost
      )
    ).toBe(true);
    expect(sGuest.lastState()!.poolFilter).toBe('franchise');

    // Arranca Versus y comprueba que los candidatos de ruleta pertenecen solo a FRANCHISE_TOPICS
    const franchiseIds = new Set(FRANCHISE_TOPICS.map((t) => t.id));
    expect(
      manager.startMatch({ code: host.code, playerId: host.playerId, playerToken: host.playerToken }, sHost)
    ).toBe(true);
    const vRoulette = sHost.lastState()!.roulette!;
    expect(vRoulette.candidateTopicIds.length).toBeGreaterThan(0);
    expect(vRoulette.candidateTopicIds.every((id) => franchiseIds.has(id))).toBe(true);
    expect(franchiseIds.has(vRoulette.selectedTopicId)).toBe(true);

    // Nueva sala Tower Rush con poolFilter: 'category'
    const tHost = new MockRoomSocket();
    const tGuest = new MockRoomSocket();
    const tr = manager.createRoom(
      { mode: 'tower-rush', playerName: 'TRHost', topicMode: 'roulette', poolFilter: 'category' },
      tHost
    )!;
    const trGuest = manager.joinRoom({ code: tr.code, playerName: 'TRGuest' }, tGuest)!;
    expect(trGuest.state.poolFilter).toBe('category');
    expect(tHost.lastState()!.poolFilter).toBe('category');

    const categoryIds = new Set(CATEGORY_TOPICS.map((t) => t.id));
    expect(
      manager.startMatch({ code: tr.code, playerId: tr.playerId, playerToken: tr.playerToken }, tHost)
    ).toBe(true);
    const trRoulette = tHost.lastState()!.roulette!;
    expect(trRoulette.candidateTopicIds.length).toBeGreaterThan(0);
    expect(trRoulette.candidateTopicIds.every((id) => categoryIds.has(id))).toBe(true);
    expect(categoryIds.has(trRoulette.selectedTopicId)).toBe(true);

    // Comprobar 'all' acepta todo el catálogo en sala independiente
    const aHost = new MockRoomSocket();
    const aGuest = new MockRoomSocket();
    const allRoom = manager.createRoom(
      { mode: 'versus', playerName: 'AHost', topicMode: 'roulette', poolFilter: 'all' },
      aHost
    )!;
    manager.joinRoom({ code: allRoom.code, playerName: 'AGuest' }, aGuest);
    const allIds = new Set(ALL_TOPICS.map((t) => t.id));
    expect(
      manager.startMatch({ code: allRoom.code, playerId: allRoom.playerId, playerToken: allRoom.playerToken }, aHost)
    ).toBe(true);
    expect(allIds.has(aHost.lastState()!.roulette!.selectedTopicId)).toBe(true);
  });
});
