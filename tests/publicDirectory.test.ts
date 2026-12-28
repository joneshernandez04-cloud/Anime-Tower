import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnlineRoomMode, ServerRoomMessage } from '../src/game/roomTypes';
import { RoomManager, type RoomSocketLike } from '../src/server/roomManager';

class MockSocket implements RoomSocketLike {
  public readyState = 1;
  public readonly messages: ServerRoomMessage[] = [];

  send(data: string): void {
    this.messages.push(JSON.parse(data) as ServerRoomMessage);
  }

  close(): void {
    this.readyState = 3;
  }

  directoryMessages() {
    return this.messages.filter(
      (
        m
      ): m is Extract<
        ServerRoomMessage,
        { type: 'directory:snapshot' | 'directory:updated' }
      > => m.type === 'directory:snapshot' || m.type === 'directory:updated'
    );
  }

  clearMessages(): void {
    this.messages.length = 0;
  }
}

describe('Lote 4 — Directorio público en vivo (RoomManager)', () => {
  const managers: RoomManager[] = [];

  function createManager() {
    const m = new RoomManager({
      useAi: false,
      introDurationMs: 0,
      lobbyDisconnectGraceMs: 500,
      directoryFlushMs: 100,
    });
    managers.push(m);
    return m;
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    for (const m of managers) m.dispose();
    managers.length = 0;
    vi.useRealTimers();
  });

  it('envía snapshot inicial inmediato por modo y aísla estrictamente modos y salas privadas', () => {
    const manager = createManager();
    const modes: OnlineRoomMode[] = ['versus', 'survival', 'tower-rush', 'capitan-otaku'];

    // Crear 1 sala privada y 1 pública por cada modo
    for (const mode of modes) {
      manager.createRoom({ mode, visibility: 'private', playerName: `Priv-${mode}` }, new MockSocket());
      manager.createRoom({ mode, visibility: 'public', playerName: `Pub-${mode}` }, new MockSocket());
    }

    for (const mode of modes) {
      const watcher = new MockSocket();
      manager.subscribeDirectory(mode, watcher);
      const msgs = watcher.directoryMessages();
      expect(msgs).toHaveLength(1);
      expect(msgs[0].type).toBe('directory:snapshot');
      expect(msgs[0].mode).toBe(mode);
      expect(typeof msgs[0].serverNow).toBe('number');
      expect(msgs[0].rooms).toHaveLength(1);
      expect(msgs[0].rooms[0].mode).toBe(mode);
    }
  });

  it('agrupa ráfagas, actualiza ante creación/entrada/llena/salida/inicio/cierre y no emite por salas privadas ni duplicados', () => {
    const manager = createManager();
    const watcher = new MockSocket();
    manager.subscribeDirectory('versus', watcher);
    watcher.clearMessages();

    // 1. Crear y modificar una sala privada -> CERO emisiones
    const privHost = new MockSocket();
    const priv = manager.createRoom(
      { mode: 'versus', visibility: 'private', playerName: 'PrivHost' },
      privHost
    )!;
    manager.joinRoom({ code: priv.code, playerName: 'PrivGuest' }, new MockSocket());
    vi.advanceTimersByTime(200);
    expect(watcher.directoryMessages()).toHaveLength(0);

    // 2. Crear 2 salas públicas en ráfaga -> se agrupan en 1 sola directory:updated
    const s1 = new MockSocket();
    const r1 = manager.createRoom({ mode: 'versus', visibility: 'public', playerName: 'H1' }, s1)!;
    const s2 = new MockSocket();
    const r2 = manager.createRoom({ mode: 'versus', visibility: 'public', playerName: 'H2' }, s2)!;
    expect(watcher.directoryMessages()).toHaveLength(0);
    vi.advanceTimersByTime(100);
    let updates = watcher.directoryMessages();
    expect(updates).toHaveLength(1);
    expect(updates[0].type).toBe('directory:updated');
    expect(updates[0].rooms).toHaveLength(2);
    watcher.clearMessages();

    // 3. Llenar r1 (4 jugadores) -> desaparece del directorio; r2 sigue con 1 jugador
    const sG2 = new MockSocket();
    const g2 = manager.joinRoom({ code: r1.code, playerName: 'G2' }, sG2)!;
    manager.joinRoom({ code: r1.code, playerName: 'G3' }, new MockSocket());
    manager.joinRoom({ code: r1.code, playerName: 'G4' }, new MockSocket());
    vi.advanceTimersByTime(100);
    updates = watcher.directoryMessages();
    expect(updates).toHaveLength(1);
    expect(updates[0].rooms.map((r) => r.code)).toEqual([r2.code]);
    watcher.clearMessages();

    // 4. Sale un jugador de r1 -> vuelve a aparecer con playerCount: 3
    manager.leaveRoom({ code: r1.code, playerId: g2.playerId, playerToken: g2.playerToken }, sG2);
    vi.advanceTimersByTime(100);
    updates = watcher.directoryMessages();
    expect(updates).toHaveLength(1);
    expect(updates[0].rooms.find((r) => r.code === r1.code)?.playerCount).toBe(3);
    watcher.clearMessages();

    // 5. Cambiar poolFilter en r2 (solo afecta directorio de versus) y luego iniciar partida en r1
    manager.updateSettings(
      { code: r2.code, playerId: r2.playerId, playerToken: r2.playerToken, poolFilter: 'franchise' },
      s2
    );
    vi.advanceTimersByTime(100);
    updates = watcher.directoryMessages();
    expect(updates).toHaveLength(1);
    expect(updates[0].rooms.find((r) => r.code === r2.code)?.poolFilter).toBe('franchise');
    watcher.clearMessages();

    // 6. Iniciar partida en r1 -> desaparece
    manager.startMatch({ code: r1.code, playerId: r1.playerId, playerToken: r1.playerToken }, s1);
    vi.advanceTimersByTime(100);
    updates = watcher.directoryMessages();
    expect(updates).toHaveLength(1);
    expect(updates[0].rooms.map((r) => r.code)).toEqual([r2.code]);
    watcher.clearMessages();

    // 7. Cerrar r2 -> directorio vacío
    manager.leaveRoom({ code: r2.code, playerId: r2.playerId, playerToken: r2.playerToken }, s2);
    vi.advanceTimersByTime(100);
    updates = watcher.directoryMessages();
    expect(updates).toHaveLength(1);
    expect(updates[0].rooms).toHaveLength(0);
    watcher.clearMessages();

    // 8. Crear y borrar antes del flush -> snapshot final sigue vacío, sin emisión duplicada
    const sTemp = new MockSocket();
    const rTemp = manager.createRoom({ mode: 'versus', visibility: 'public', playerName: 'Temp' }, sTemp)!;
    manager.leaveRoom({ code: rTemp.code, playerId: rTemp.playerId, playerToken: rTemp.playerToken }, sTemp);
    vi.advanceTimersByTime(150);
    expect(watcher.directoryMessages()).toHaveLength(0);
  });

  it('soporta múltiples modos independientes, cancelación idempotente y limpieza al desconectar o cerrar', () => {
    const manager = createManager();
    const w1 = new MockSocket();
    const w2 = new MockSocket();

    // w1 suscrito a tower-rush y capitan-otaku; w2 solo a capitan-otaku
    manager.subscribeDirectory('tower-rush', w1);
    manager.subscribeDirectory('capitan-otaku', w1);
    manager.subscribeDirectory('capitan-otaku', w2);
    w1.clearMessages();
    w2.clearMessages();

    // Cambio en tower-rush solo notifica a w1
    manager.createRoom({ mode: 'tower-rush', visibility: 'public', playerName: 'TR' }, new MockSocket());
    vi.advanceTimersByTime(100);
    expect(w1.directoryMessages()).toHaveLength(1);
    expect(w1.directoryMessages()[0].mode).toBe('tower-rush');
    expect(w2.directoryMessages()).toHaveLength(0);
    w1.clearMessages();

    // Cancelar capitan-otaku en w1 (doble cancelación es idempotente)
    manager.unsubscribeDirectory(w1, 'capitan-otaku');
    manager.unsubscribeDirectory(w1, 'capitan-otaku');
    manager.createRoom({ mode: 'capitan-otaku', visibility: 'public', playerName: 'CO' }, new MockSocket());
    vi.advanceTimersByTime(100);
    expect(w1.directoryMessages()).toHaveLength(0);
    expect(w2.directoryMessages()).toHaveLength(1);
    w2.clearMessages();

    // Desconectar w2 elimina todas sus suscripciones
    manager.handleDisconnect(w2);
    manager.createRoom({ mode: 'capitan-otaku', visibility: 'public', playerName: 'CO2' }, new MockSocket());
    vi.advanceTimersByTime(100);
    expect(w2.directoryMessages()).toHaveLength(0);

    // dispose limpia timers pendientes sin lanzar errores
    manager.createRoom({ mode: 'tower-rush', visibility: 'public', playerName: 'TR2' }, new MockSocket());
    manager.dispose();
    vi.advanceTimersByTime(500);
    expect(w1.directoryMessages()).toHaveLength(0);
  });
});
