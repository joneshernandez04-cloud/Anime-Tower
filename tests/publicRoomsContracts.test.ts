import { afterEach, describe, expect, it } from 'vitest';
import type { OnlineRoomMode, ServerRoomMessage } from '../src/game/roomTypes';
import { RoomManager, type RoomSocketLike } from '../src/server/roomManager';
import { parseAndValidateWsMessage } from '../src/server/security/validators';

class MockRoomSocket implements RoomSocketLike {
  public readyState = 1;
  public readonly messages: ServerRoomMessage[] = [];

  send(data: string): void {
    this.messages.push(JSON.parse(data) as ServerRoomMessage);
  }

  close(): void {
    this.readyState = 3;
  }

  lastState() {
    const msg = [...this.messages]
      .reverse()
      .find(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' | 'room:joined' }> =>
          m.type === 'room:state' || m.type === 'room:joined'
      );
    return msg?.state ?? null;
  }
}

describe('Lote 3 — Modelo y contratos de visibilidad de salas públicas', () => {
  const managers: RoomManager[] = [];

  function createManager() {
    const m = new RoomManager({
      useAi: false,
      introDurationMs: 0,
      lobbyDisconnectGraceMs: 500,
    });
    managers.push(m);
    return m;
  }

  afterEach(() => {
    for (const m of managers) m.dispose();
    managers.length = 0;
  });

  it('valida visibility en room:create, la rechaza en valores inválidos y la bloquea en room:update-settings', () => {
    const legacy = parseAndValidateWsMessage(
      JSON.stringify({ type: 'room:create', mode: 'versus', playerName: 'Host' })
    );
    expect(legacy.ok).toBe(true);
    if (legacy.ok && legacy.value.type === 'room:create') {
      expect(legacy.value.visibility).toBeUndefined();
    }

    const priv = parseAndValidateWsMessage(
      JSON.stringify({ type: 'room:create', mode: 'versus', visibility: 'private', playerName: 'Host' })
    );
    expect(priv.ok).toBe(true);

    const pub = parseAndValidateWsMessage(
      JSON.stringify({ type: 'room:create', mode: 'capitan-otaku', visibility: 'public', playerName: 'Host' })
    );
    expect(pub.ok).toBe(true);

    const invalid = parseAndValidateWsMessage(
      JSON.stringify({ type: 'room:create', mode: 'versus', visibility: 'friends-only', playerName: 'Host' })
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.code).toBe('INVALID_MESSAGE');

    // Inmutabilidad: room:update-settings rechaza visibility como campo no permitido
    const mutateAttempt = parseAndValidateWsMessage(
      JSON.stringify({
        type: 'room:update-settings',
        code: 'ABCDEF',
        playerId: 'p_1',
        playerToken: 'tok_1',
        visibility: 'public',
      })
    );
    expect(mutateAttempt.ok).toBe(false);
    if (!mutateAttempt.ok) expect(mutateAttempt.code).toBe('UNKNOWN_FIELD');
  });

  it('valida contratos directory:subscribe y directory:unsubscribe', () => {
    const subOk = parseAndValidateWsMessage(
      JSON.stringify({ type: 'directory:subscribe', mode: 'tower-rush' })
    );
    expect(subOk.ok).toBe(true);

    const subBad = parseAndValidateWsMessage(
      JSON.stringify({ type: 'directory:subscribe', mode: 'classic' })
    );
    expect(subBad.ok).toBe(false);

    const unsubAll = parseAndValidateWsMessage(
      JSON.stringify({ type: 'directory:unsubscribe' })
    );
    expect(unsubAll.ok).toBe(true);

    const unsubMode = parseAndValidateWsMessage(
      JSON.stringify({ type: 'directory:unsubscribe', mode: 'survival' })
    );
    expect(unsubMode.ok).toBe(true);
  });

  it('crea privadas por defecto, preserva visibilidad tras reconexión e impide mutaciones', () => {
    const manager = createManager();

    const sDefault = new MockRoomSocket();
    const defaultRoom = manager.createRoom({ mode: 'versus', playerName: 'P1' }, sDefault)!;
    expect(defaultRoom.state.visibility).toBe('private');

    const sPrivate = new MockRoomSocket();
    const privateRoom = manager.createRoom(
      { mode: 'survival', visibility: 'private', playerName: 'P2' },
      sPrivate
    )!;
    expect(privateRoom.state.visibility).toBe('private');

    const sPublic = new MockRoomSocket();
    const publicRoom = manager.createRoom(
      { mode: 'capitan-otaku', visibility: 'public', playerName: 'P3' },
      sPublic
    )!;
    expect(publicRoom.state.visibility).toBe('public');

    // Intento directo de mutar visibility vía updateSettings es ignorado
    manager.updateSettings(
      {
        code: privateRoom.code,
        playerId: privateRoom.playerId,
        playerToken: privateRoom.playerToken,
        initialLives: 4,
        ...({ visibility: 'public' } as Record<string, unknown>),
      },
      sPrivate
    );
    expect(sPrivate.lastState()!.visibility).toBe('private');

    // Reconexión conserva visibilidad pública y privada
    const sPublicReconnect = new MockRoomSocket();
    expect(
      manager.rejoinRoom(
        {
          code: publicRoom.code,
          playerId: publicRoom.playerId,
          playerToken: publicRoom.playerToken,
        },
        sPublicReconnect
      )
    ).toBe(true);
    expect(sPublicReconnect.lastState()!.visibility).toBe('public');

    const sPrivateReconnect = new MockRoomSocket();
    expect(
      manager.rejoinRoom(
        {
          code: privateRoom.code,
          playerId: privateRoom.playerId,
          playerToken: privateRoom.playerToken,
        },
        sPrivateReconnect
      )
    ).toBe(true);
    expect(sPrivateReconnect.lastState()!.visibility).toBe('private');
  });

  it('aísla estrictamente salas privadas, llenas, cerradas o de torneo en listPublicRoomSummaries y devuelve DTOs inmutables', () => {
    const manager = createManager();
    const modes: OnlineRoomMode[] = ['versus', 'survival', 'tower-rush', 'capitan-otaku'];

    // Crear 1 privada y 1 pública por cada modo
    const createdPublicCodes = new Map<OnlineRoomMode, string>();
    const createdPrivateCodes = new Set<string>();
    for (const mode of modes) {
      const priv = manager.createRoom(
        { mode, visibility: 'private', playerName: `Priv-${mode}` },
        new MockRoomSocket()
      )!;
      createdPrivateCodes.add(priv.code);

      const pub = manager.createRoom(
        {
          mode,
          visibility: 'public',
          playerName: `Pub-${mode}`,
          ...(mode === 'tower-rush' ? { towerFloors: 10 } : {}),
          ...(mode === 'survival' ? { initialLives: 4 } : {}),
          ...(mode === 'capitan-otaku'
            ? { captainWinMode: 'points', captainTargetScore: 25 }
            : {}),
        },
        new MockRoomSocket()
      )!;
      createdPublicCodes.set(mode, pub.code);
    }

    const allPublic = manager.listPublicRoomSummaries();
    expect(allPublic).toHaveLength(4);

    // Ninguna sala privada aparece
    for (const dto of allPublic) {
      expect(createdPrivateCodes.has(dto.code)).toBe(false);
      expect(dto.phase).toBe('lobby');
      expect(dto.maxPlayers).toBe(4);
      // Cero datos personales/tokens/campos internos
      const keys = Object.keys(dto);
      expect(keys).not.toContain('playerToken');
      expect(keys).not.toContain('players');
      expect(keys).not.toContain('hostPlayerId');
      expect(keys).not.toContain('roomId');
      expect(keys).not.toContain('accountPlayerId');
      expect(Object.isFrozen(dto)).toBe(true);
    }

    // Filtro por modo devuelve solo ese modo y conserva parámetros específicos
    const rushList = manager.listPublicRoomSummaries('tower-rush');
    expect(rushList).toHaveLength(1);
    expect(rushList[0].code).toBe(createdPublicCodes.get('tower-rush'));
    expect(rushList[0].towerFloors).toBe(10);

    const captainList = manager.listPublicRoomSummaries('capitan-otaku');
    expect(captainList).toHaveLength(1);
    expect(captainList[0].captainWinMode).toBe('points');
    expect(captainList[0].captainTargetScore).toBe(25);

    // Intento de mutar el DTO falla por congelación y no afecta el estado interno
    expect(() => {
      (rushList[0] as { playerCount: number }).playerCount = 99;
    }).toThrow();
    expect(manager.listPublicRoomSummaries('tower-rush')[0].playerCount).toBe(1);

    // Llenar la sala pública de versus (4 jugadores) -> desaparece del directorio
    const versusCode = createdPublicCodes.get('versus')!;
    for (let i = 2; i <= 4; i++) {
      manager.joinRoom({ code: versusCode, playerName: `J${i}` }, new MockRoomSocket());
    }
    expect(manager.listPublicRoomSummaries('versus')).toHaveLength(0);

    // Cerrar la sala de supervivencia al salir el anfitrión -> desaparece del directorio
    const survivalList = manager.listPublicRoomSummaries('survival');
    expect(survivalList).toHaveLength(1);
    // Simular cierre con una nueva sala pública vacía
    const sTemp = new MockRoomSocket();
    const temp = manager.createRoom(
      { mode: 'survival', visibility: 'public', playerName: 'Temp' },
      sTemp
    )!;
    manager.leaveRoom(
      { code: temp.code, playerId: temp.playerId, playerToken: temp.playerToken },
      sTemp
    );
    expect(manager.listPublicRoomSummaries('survival').some((r) => r.code === temp.code)).toBe(false);
  });
});
