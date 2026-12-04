import { afterEach, describe, expect, it } from 'vitest';
import {
  isValidRoomCode,
  RoomManager,
  sanitizePlayerName,
  type RoomSocketLike,
} from '../src/server/roomManager';
import type { ServerRoomMessage } from '../src/game/roomTypes';

class MockSocket implements RoomSocketLike {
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

  lastError() {
    return [...this.messages]
      .reverse()
      .find(
        (m): m is Extract<ServerRoomMessage, { type: 'room:error' }> =>
          m.type === 'room:error'
      );
  }

  lastState() {
    return [...this.messages]
      .reverse()
      .find(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state'
      )?.state;
  }
}

describe('Seguridad Multijugador — Autorización, Vínculo Socket-Sesión y Protección de Estado', () => {
  const managers: RoomManager[] = [];

  function createManager(
    options: ConstructorParameters<typeof RoomManager>[0] = {}
  ): RoomManager {
    const manager = new RoomManager({
      useAi: false,
      introDurationMs: 0,
      lobbyDisconnectGraceMs: 50,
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

  it('bloquea replay de acciones desde un socket ajeno incluso con playerId y playerToken válidos', async () => {
    const manager = createManager();
    const hostSock = new MockSocket();
    const guestSock = new MockSocket();
    const attackerSock = new MockSocket();

    const host = manager.createRoom(
      {
        mode: 'versus',
        playerName: 'HostLegit',
        topicMode: 'manual',
        selectedTopicId: 'naruto',
      },
      hostSock
    )!;
    const guest = manager.joinRoom({ code: host.code, playerName: 'GuestLegit' }, guestSock)!;

    // Atacante intenta cambiar ajustes o iniciar partida con las credenciales del host desde otro socket
    const hijackSettings = manager.updateSettings(
      {
        code: host.code,
        playerId: host.playerId,
        playerToken: host.playerToken,
        initialLives: 1,
      },
      attackerSock
    );
    expect(hijackSettings).toBe(false);
    expect(attackerSock.lastError()?.code).toBe('UNAUTHORIZED');

    // Host legítimo inicia partida
    expect(
      manager.startMatch(
        { code: host.code, playerId: host.playerId, playerToken: host.playerToken },
        hostSock
      )
    ).toBe(true);

    // Atacante intenta rendir al jugador activo desde otro socket sin reconexión autorizada
    const hijackForfeit = manager.forfeitTurn(
      { code: host.code, playerId: host.playerId, playerToken: host.playerToken },
      attackerSock
    );
    expect(hijackForfeit).toBe(false);
    expect(attackerSock.lastError()?.code).toBe('UNAUTHORIZED');
    expect(hostSock.lastState()?.phase).toBe('playing');

    // Atacante intenta enviar respuesta desde otro socket
    const hijackAnswer = await manager.submitAnswer(
      {
        code: host.code,
        playerId: host.playerId,
        playerToken: host.playerToken,
        answer: 'Naruto Uzumaki',
      },
      attackerSock
    );
    expect(hijackAnswer).toBe(false);

    // Invitado tampoco puede responder fuera de turno ni expulsar ni regresar al lobby
    const outOfTurn = await manager.submitAnswer(
      {
        code: host.code,
        playerId: guest.playerId,
        playerToken: guest.playerToken,
        answer: 'Sasuke Uchiha',
      },
      guestSock
    );
    expect(outOfTurn).toBe(false);

    const guestLobbyReset = manager.returnToLobby(
      { code: host.code, playerId: guest.playerId, playerToken: guest.playerToken },
      guestSock
    );
    expect(guestLobbyReset).toBe(false);
    expect(hostSock.lastState()?.phase).toBe('playing');
  });

  it('cierra el socket anterior desplazado al ejecutar room:rejoin legítimo e impide comandos desde el socket antiguo', () => {
    const manager = createManager();
    const s1Old = new MockSocket();
    const s1New = new MockSocket();
    const s2 = new MockSocket();

    const host = manager.createRoom(
      { mode: 'versus', playerName: 'Rojo', topicMode: 'manual', selectedTopicId: 'naruto' },
      s1Old
    )!;
    manager.joinRoom({ code: host.code, playerName: 'Azul' }, s2);

    // Reconexión legítima con token válido en nuevo socket
    const rejoined = manager.rejoinRoom(
      { code: host.code, playerId: host.playerId, playerToken: host.playerToken },
      s1New
    );
    expect(rejoined).toBe(true);
    expect(s1Old.closedWith?.code).toBe(4001);

    // El socket antiguo ya no puede ejecutar acciones
    const oldStart = manager.startMatch(
      { code: host.code, playerId: host.playerId, playerToken: host.playerToken },
      s1Old
    );
    expect(oldStart).toBe(false);

    // El nuevo socket sí controla la sala normalmente
    const newStart = manager.startMatch(
      { code: host.code, playerId: host.playerId, playerToken: host.playerToken },
      s1New
    );
    expect(newStart).toBe(true);
  });

  it('sanitiza nombres de jugador contra caracteres de control/HTML y garantiza códigos de sala válidos', () => {
    expect(sanitizePlayerName('<script>alert(1)</script>', 'Fallback')).toBe(
      'scriptalert(1)/scr'
    );
    expect(sanitizePlayerName('\u0000\u001F   ', 'Jugador 1')).toBe('Jugador 1');

    const manager = createManager();
    for (let i = 0; i < 15; i += 1) {
      const sock = new MockSocket();
      const created = manager.createRoom({ mode: 'survival', playerName: `P${i}` }, sock);
      expect(created).not.toBeNull();
      expect(isValidRoomCode(created!.code)).toBe(true);
    }
    expect(manager.getActiveRoomCount()).toBe(15);
  });
});
