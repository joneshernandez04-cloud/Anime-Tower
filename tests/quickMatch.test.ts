import { afterEach, describe, expect, it } from 'vitest';
import type { OnlineRoomMode, ServerRoomMessage } from '../src/game/roomTypes';
import {
  buildQuickMatchCompatibilityKey,
  getDefaultQuickMatchConfig,
  RoomManager,
  type RoomSocketLike,
} from '../src/server/roomManager';
import { parseAndValidateWsMessage } from '../src/server/security/validators';

class MockSocket implements RoomSocketLike {
  public readyState = 1;
  public readonly messages: ServerRoomMessage[] = [];

  send(data: string): void {
    this.messages.push(JSON.parse(data) as ServerRoomMessage);
  }

  close(): void {
    this.readyState = 3;
  }

  lastQuickMatch() {
    return [...this.messages]
      .reverse()
      .find((m): m is Extract<ServerRoomMessage, { type: 'quickmatch:status' }> => m.type === 'quickmatch:status');
  }
}

describe('Lote 7 — Partida rápida y matchmaking', () => {
  const managers: RoomManager[] = [];

  function createManager() {
    const m = new RoomManager({
      useAi: false,
      introDurationMs: 0,
      lobbyDisconnectGraceMs: 500,
      directoryFlushMs: 50,
    });
    managers.push(m);
    return m;
  }

  afterEach(() => {
    for (const m of managers) m.dispose();
    managers.length = 0;
  });

  it('valida mensajes quickmatch:join y quickmatch:cancel', () => {
    expect(
      parseAndValidateWsMessage(
        JSON.stringify({ type: 'quickmatch:join', mode: 'versus', playerName: 'Ana' })
      ).ok
    ).toBe(true);
    expect(
      parseAndValidateWsMessage(
        JSON.stringify({ type: 'quickmatch:join', mode: 'invalid', playerName: 'Ana' })
      ).ok
    ).toBe(false);
    expect(parseAndValidateWsMessage(JSON.stringify({ type: 'quickmatch:cancel' })).ok).toBe(true);
  });

  it('calcula claves canónicas de compatibilidad por modo y distingue parámetros relevantes', () => {
    const vBase = buildQuickMatchCompatibilityKey(getDefaultQuickMatchConfig('versus'));
    const vSame = buildQuickMatchCompatibilityKey({
      mode: 'versus',
      maxPlayers: 4,
      topicMode: 'roulette',
      poolFilter: 'all',
    });
    expect(vBase).toBe(vSame);

    const vFranchise = buildQuickMatchCompatibilityKey({
      mode: 'versus',
      maxPlayers: 4,
      topicMode: 'roulette',
      poolFilter: 'franchise',
    });
    expect(vBase).not.toBe(vFranchise);

    const vManual = buildQuickMatchCompatibilityKey({
      mode: 'versus',
      maxPlayers: 4,
      topicMode: 'manual',
      selectedTopicId: 'naruto',
      poolFilter: 'all',
    });
    expect(vBase).not.toBe(vManual);

    const s3 = buildQuickMatchCompatibilityKey(getDefaultQuickMatchConfig('survival'));
    const s5 = buildQuickMatchCompatibilityKey({
      mode: 'survival',
      maxPlayers: 4,
      topicMode: 'roulette',
      poolFilter: 'all',
      initialLives: 5,
    });
    expect(s3).not.toBe(s5);

    const t7 = buildQuickMatchCompatibilityKey(getDefaultQuickMatchConfig('tower-rush'));
    const t10 = buildQuickMatchCompatibilityKey({
      mode: 'tower-rush',
      maxPlayers: 4,
      topicMode: 'roulette',
      poolFilter: 'all',
      towerFloors: 10,
    });
    expect(t7).not.toBe(t10);

    const cRounds7 = buildQuickMatchCompatibilityKey(getDefaultQuickMatchConfig('capitan-otaku'));
    const cPoints20 = buildQuickMatchCompatibilityKey({
      mode: 'capitan-otaku',
      maxPlayers: 4,
      topicMode: 'roulette',
      poolFilter: 'all',
      captainWinMode: 'points',
      captainTargetScore: 20,
    });
    expect(cRounds7).not.toBe(cPoints20);
  });

  it('une a sala pública compatible en los 4 modos e ignora privadas, llenas, iniciadas o incompatibles', () => {
    const manager = createManager();
    const modes: OnlineRoomMode[] = ['versus', 'survival', 'tower-rush', 'capitan-otaku'];

    for (const mode of modes) {
      // Privada compatible -> debe ignorarse
      manager.createRoom(
        { mode, visibility: 'private', playerName: `Priv-${mode}` },
        new MockSocket()
      );
      // Pública incompatible -> debe ignorarse
      manager.createRoom(
        {
          mode,
          visibility: 'public',
          playerName: `Incomp-${mode}`,
          ...(mode === 'versus' ? { poolFilter: 'franchise' } : {}),
          ...(mode === 'survival' ? { initialLives: 5 } : {}),
          ...(mode === 'tower-rush' ? { towerFloors: 10 } : {}),
          ...(mode === 'capitan-otaku' ? { captainWinMode: 'points', captainTargetScore: 25 } : {}),
        },
        new MockSocket()
      );
      // Pública compatible -> DEBE elegirse
      const compat = manager.createRoom(
        { mode, visibility: 'public', playerName: `Compat-${mode}` },
        new MockSocket()
      )!;

      const seeker = new MockSocket();
      const res = manager.requestQuickMatch({ mode, playerName: `Seek-${mode}` }, seeker);
      expect(res.status).toBe('matched');
      if (res.status === 'matched') {
        expect(res.code).toBe(compat.code);
        expect(res.source).toBe('existing_room');
      }
      expect(seeker.lastQuickMatch()?.status).toBe('matched');
    }
  });

  it('empareja cola FIFO atómicamente, deduplica, cancela, limpia desconexiones y respeta cuentas duplicadas', () => {
    const manager = createManager();

    // P1 busca en capitan-otaku -> entra en espera
    const s1 = new MockSocket();
    const r1 = manager.requestQuickMatch(
      { mode: 'capitan-otaku', playerName: 'P1', accountPlayerId: 'acc-1' },
      s1
    );
    expect(r1.status).toBe('searching');
    expect(manager.getQuickMatchQueueCount('capitan-otaku')).toBe(1);

    // Doble solicitud del mismo socket NO duplica cola
    const r1Dup = manager.requestQuickMatch(
      { mode: 'capitan-otaku', playerName: 'P1', accountPlayerId: 'acc-1' },
      s1
    );
    expect(r1Dup.status).toBe('searching');
    expect(manager.getQuickMatchQueueCount('capitan-otaku')).toBe(1);

    // Misma cuenta en otro socket NO se autoempareja
    const s1Other = new MockSocket();
    const rSameAcc = manager.requestQuickMatch(
      { mode: 'capitan-otaku', playerName: 'P1', accountPlayerId: 'acc-1' },
      s1Other
    );
    expect(rSameAcc.status).toBe('searching');
    expect(manager.getQuickMatchQueueCount('capitan-otaku')).toBe(1);

    // Cancelar impide emparejamiento posterior
    expect(manager.cancelQuickMatch(s1Other)).toBe(true);
    expect(s1Other.lastQuickMatch()?.status).toBe('cancelled');
    expect(manager.getQuickMatchQueueCount('capitan-otaku')).toBe(0);

    // Desconexión limpia cola
    const sDisc = new MockSocket();
    manager.requestQuickMatch({ mode: 'survival', playerName: 'Disc' }, sDisc);
    expect(manager.getQuickMatchQueueCount('survival')).toBe(1);
    manager.handleDisconnect(sDisc);
    expect(manager.getQuickMatchQueueCount('survival')).toBe(0);

    // Emparejamiento real FIFO de 2 jugadores compatibles en tower-rush
    const a = new MockSocket();
    const b = new MockSocket();
    expect(
      manager.requestQuickMatch({ mode: 'tower-rush', playerName: 'A', accountPlayerId: 'acc-a' }, a).status
    ).toBe('searching');
    const paired = manager.requestQuickMatch(
      { mode: 'tower-rush', playerName: 'B', accountPlayerId: 'acc-b' },
      b
    );
    expect(paired.status).toBe('matched');
    if (paired.status === 'matched') {
      expect(paired.source).toBe('queue_pair');
      expect(a.lastQuickMatch()?.code).toBe(paired.code);
      expect(b.lastQuickMatch()?.code).toBe(paired.code);
      const summary = manager.listPublicRoomSummaries('tower-rush').find((r) => r.code === paired.code);
      expect(summary?.playerCount).toBe(2);
    }
    expect(manager.getQuickMatchQueueCount('tower-rush')).toBe(0);

    // Un jugador ya en sala no puede buscar partida rápida
    const already = manager.requestQuickMatch(
      { mode: 'versus', playerName: 'A', accountPlayerId: 'acc-a' },
      a
    );
    expect(already.status).toBe('error');
    if (already.status === 'error') expect(already.code).toBe('ALREADY_IN_ROOM');
  });

  it('reserva atómicamente la última plaza y drena cola cuando se crea una sala pública compatible', () => {
    const manager = createManager();

    // Crear sala pública de versus y llenarla hasta 3/4
    const room = manager.createRoom(
      { mode: 'versus', visibility: 'public', playerName: 'H' },
      new MockSocket()
    )!;
    manager.joinRoom({ code: room.code, playerName: 'J2' }, new MockSocket());
    manager.joinRoom({ code: room.code, playerName: 'J3' }, new MockSocket());

    // Dos buscadores compiten por la última plaza (4/4): el primero entra, el segundo espera en cola
    const c1 = new MockSocket();
    const c2 = new MockSocket();
    const res1 = manager.requestQuickMatch({ mode: 'versus', playerName: 'C1' }, c1);
    const res2 = manager.requestQuickMatch({ mode: 'versus', playerName: 'C2' }, c2);
    expect(res1.status).toBe('matched');
    expect(res2.status).toBe('searching');
    expect(manager.listPublicRoomSummaries('versus')).toHaveLength(0); // sala llena excluida

    // Al crearse una nueva sala pública compatible, c2 se une automáticamente
    const nextRoom = manager.createRoom(
      { mode: 'versus', visibility: 'public', playerName: 'H2' },
      new MockSocket()
    )!;
    expect(c2.lastQuickMatch()?.status).toBe('matched');
    expect(c2.lastQuickMatch()?.code).toBe(nextRoom.code);
    expect(manager.getQuickMatchQueueCount('versus')).toBe(0);
  });
});
