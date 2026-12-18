import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ServerRoomMessage } from '../src/game/roomTypes';
import {
  RoomManager,
  type RoomPersistenceHooks,
  type RoomSocketLike,
} from '../src/server/roomManager';
import { parseAndValidateWsMessage } from '../src/server/security/validators';

class MockRoomSocket implements RoomSocketLike {
  public readyState = 1;
  public readonly messages: ServerRoomMessage[] = [];
  public readonly rawMessages: string[] = [];

  send(data: string): void {
    this.rawMessages.push(data);
    this.messages.push(JSON.parse(data) as ServerRoomMessage);
  }

  close(): void {
    this.readyState = 3;
  }

  lastJoined() {
    return [...this.messages]
      .reverse()
      .find(
        (m): m is Extract<ServerRoomMessage, { type: 'room:joined' }> =>
          m.type === 'room:joined'
      );
  }

  lastState() {
    const msg = [...this.messages]
      .reverse()
      .find(
        (m): m is Extract<ServerRoomMessage, { type: 'room:state' }> =>
          m.type === 'room:state'
      );
    return msg?.state ?? null;
  }

  lastError() {
    return [...this.messages]
      .reverse()
      .find(
        (m): m is Extract<ServerRoomMessage, { type: 'room:error' }> =>
          m.type === 'room:error'
      );
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

describe('Tower Rush — Integración RoomManager, WS, privacidad y aislamiento de persistencia v1', () => {
  const managers: RoomManager[] = [];

  afterEach(() => {
    while (managers.length > 0) {
      managers.pop()!.dispose();
    }
  });

  it('valida estrictamente mensajes WS de Tower Rush y rechaza valores fuera de contrato', () => {
    expect(
      parseAndValidateWsMessage(
        JSON.stringify({
          type: 'room:create',
          mode: 'tower-rush',
          playerName: 'Goku',
          towerFloors: 10,
        })
      ).ok
    ).toBe(true);

    expect(
      parseAndValidateWsMessage(
        JSON.stringify({
          type: 'room:create',
          mode: 'tower-rush',
          playerName: 'Goku',
          towerFloors: 12,
        })
      ).ok
    ).toBe(false);

    expect(
      parseAndValidateWsMessage(
        JSON.stringify({
          type: 'rush:submit-answer',
          code: 'ABC123',
          playerId: 'p1',
          playerToken: 'tok',
          floor: 7,
          answer: 'Naruto',
        })
      ).ok
    ).toBe(true);

    expect(
      parseAndValidateWsMessage(
        JSON.stringify({
          type: 'rush:submit-answer',
          code: 'ABC123',
          playerId: 'p1',
          playerToken: 'tok',
          floor: 11,
          answer: 'Naruto',
        })
      ).ok
    ).toBe(false);
  });

  it('aísla preguntas por socket, impide filtración de pisos futuros y no invoca hooks de persistencia ni economía en v1', async () => {
    const onSnapshot = vi.fn();
    const onRoomClosed = vi.fn();
    const onMatchFinished = vi.fn();
    const onQuestionAnalytics = vi.fn();
    const onPlayerQuestion = vi.fn();
    const onAiBankQuestionServed = vi.fn();

    const persistenceHooks: RoomPersistenceHooks = {
      onSnapshot,
      onRoomClosed,
      onMatchFinished,
    };

    const manager = new RoomManager({
      useAi: false,
      introDurationMs: 0,
      towerRushFloorDurationMs: 30_000,
      persistenceHooks,
      onQuestionAnalytics,
      onPlayerQuestion,
      onAiBankQuestionServed,
    });
    managers.push(manager);

    const hostSock = new MockRoomSocket();
    const guestSock = new MockRoomSocket();

    const host = manager.createRoom(
      {
        mode: 'tower-rush',
        playerName: 'HostRush',
        topicMode: 'manual',
        selectedTopicId: 'naruto',
        towerFloors: 10,
      },
      hostSock
    )!;
    expect(host.state.mode).toBe('tower-rush');
    expect(host.state.towerFloors).toBe(10);

    const guest = manager.joinRoom(
      { code: host.code, playerName: 'GuestRush' },
      guestSock
    )!;

    // Guest cannot change towerFloors; host can
    expect(
      manager.updateSettings(
        {
          code: host.code,
          playerId: guest.playerId,
          playerToken: guest.playerToken,
          towerFloors: 7,
        },
        guestSock
      )
    ).toBe(false);

    expect(
      manager.updateSettings(
        {
          code: host.code,
          playerId: host.playerId,
          playerToken: host.playerToken,
          towerFloors: 7,
        },
        hostSock
      )
    ).toBe(true);

    // Start match -> wait async prepareSequence
    expect(
      manager.startMatch(
        { code: host.code, playerId: host.playerId, playerToken: host.playerToken },
        hostSock
      )
    ).toBe(true);
    await sleep(30);

    const hostState1 = hostSock.lastState()!;
    const guestState1 = guestSock.lastState()!;
    expect(hostState1.phase).toBe('playing');
    expect(hostState1.towerRush?.totalFloors).toBe(7);
    expect(hostState1.towerRush?.myQuestion?.prompt).toBe(
      guestState1.towerRush?.myQuestion?.prompt
    );

    // Ensure no internal fields, future floors, or questionRecap leaked during playing
    const rawHostPayload = hostSock.rawMessages[hostSock.rawMessages.length - 1];
    expect(rawHostPayload).not.toContain('allowedCanonicalIds');
    expect(rawHostPayload).not.toContain('allowedEntitiesById');
    expect(rawHostPayload).not.toContain('knownAnswers');
    expect(rawHostPayload).not.toContain('questionRecap');

    // Host advances to Floor 2 using a curated answer via internal pool or reconnect test:
    // Rejoin preserves exact state & clock without resetting
    const reconnectSock = new MockRoomSocket();
    const rejoinOk = manager.rejoinRoom(
      {
        code: host.code,
        playerId: host.playerId,
        playerToken: host.playerToken,
      },
      reconnectSock
    );
    expect(rejoinOk).toBe(true);
    const rejoinedState = reconnectSock.lastJoined()!.state;
    expect(rejoinedState.towerRush?.myQuestion?.prompt).toBe(
      hostState1.towerRush?.myQuestion?.prompt
    );
    expect(rejoinedState.towerRush?.players[0].effectiveDeadlineAt).toBe(
      hostState1.towerRush?.players[0].effectiveDeadlineAt
    );

    // Guest leaves -> host remains racing (no automatic victory)
    manager.leaveRoom(
      { code: host.code, playerId: guest.playerId, playerToken: guest.playerToken },
      guestSock
    );
    expect(reconnectSock.lastState()?.phase).toBe('playing');

    // Host leaves -> room closes cleanly
    manager.leaveRoom(
      { code: host.code, playerId: host.playerId, playerToken: host.playerToken },
      reconnectSock
    );

    // Verify ZERO persistence / settlement / analytics hooks were invoked for Tower Rush v1
    expect(onSnapshot).not.toHaveBeenCalled();
    expect(onRoomClosed).not.toHaveBeenCalled();
    expect(onMatchFinished).not.toHaveBeenCalled();
    expect(onQuestionAnalytics).not.toHaveBeenCalled();
    expect(onPlayerQuestion).not.toHaveBeenCalled();
    expect(onAiBankQuestionServed).not.toHaveBeenCalled();
  });

  it('impide modificar towerFloors una vez iniciada la partida y rechaza room:forfeit en Tower Rush', async () => {
    const manager = new RoomManager({
      useAi: false,
      introDurationMs: 0,
    });
    managers.push(manager);

    const s1 = new MockRoomSocket();
    const s2 = new MockRoomSocket();
    const host = manager.createRoom(
      { mode: 'tower-rush', playerName: 'A', topicMode: 'manual', selectedTopicId: 'naruto' },
      s1
    )!;
    manager.joinRoom({ code: host.code, playerName: 'B' }, s2);

    manager.startMatch(
      { code: host.code, playerId: host.playerId, playerToken: host.playerToken },
      s1
    );
    await sleep(30);

    expect(
      manager.updateSettings(
        {
          code: host.code,
          playerId: host.playerId,
          playerToken: host.playerToken,
          towerFloors: 10,
        },
        s1
      )
    ).toBe(false);

    expect(
      manager.forfeitTurn(
        { code: host.code, playerId: host.playerId, playerToken: host.playerToken },
        s1
      )
    ).toBe(false);
    expect(s1.lastError()?.code).toBe('INVALID_ACTION');
  });
});
