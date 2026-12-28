import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RoomManager } from '../src/server/roomManager.ts';
import { parseAndValidateWsMessage } from '../src/server/security/validators.ts';
import type { ServerRoomMessage } from '../src/game/roomTypes.ts';

class MockSocket {
  public readyState = 1;
  public messages: ServerRoomMessage[] = [];
  public send(raw: string): void {
    this.messages.push(JSON.parse(raw) as ServerRoomMessage);
  }
  public lastJoined(): Extract<ServerRoomMessage, { type: 'room:joined' }> {
    const found = [...this.messages].reverse().find((m) => m.type === 'room:joined');
    if (!found || found.type !== 'room:joined') throw new Error('No room:joined message');
    return found;
  }
  public chatMessages(): Extract<ServerRoomMessage, { type: 'room:chat-message' }>[] {
    return this.messages.filter(
      (m): m is Extract<ServerRoomMessage, { type: 'room:chat-message' }> =>
        m.type === 'room:chat-message'
    );
  }
  public chatHistories(): Extract<ServerRoomMessage, { type: 'room:chat-history' }>[] {
    return this.messages.filter(
      (m): m is Extract<ServerRoomMessage, { type: 'room:chat-history' }> =>
        m.type === 'room:chat-history'
    );
  }
}

describe('Chat de sala online y unión directa desde directorio público', () => {
  it('valida room:chat (sanitización, límites 1..200 y auth obligatorio)', () => {
    const base = {
      type: 'room:chat',
      code: 'ABC234',
      playerId: 'p-1',
      playerToken: 'a'.repeat(32),
    };

    const ok = parseAndValidateWsMessage(
      JSON.stringify({ ...base, text: '  Hola\u0007 sala! 🔥👑  ' })
    );
    expect(ok.ok).toBe(true);
    if (ok.ok && ok.value.type === 'room:chat') {
      expect(ok.value.text).toBe('Hola sala! 🔥👑');
    }

    const empty = parseAndValidateWsMessage(JSON.stringify({ ...base, text: '   ' }));
    expect(empty.ok).toBe(false);

    const tooLong = parseAndValidateWsMessage(
      JSON.stringify({ ...base, text: 'x'.repeat(201) })
    );
    expect(tooLong.ok).toBe(false);

    const badAuth = parseAndValidateWsMessage(
      JSON.stringify({ type: 'room:chat', code: 'ABC234', text: 'hola' })
    );
    expect(badAuth.ok).toBe(false);
  });

  it('envía room:chat-message solo a la misma sala y entrega historial (máx 50) en join/rejoin', () => {
    const manager = new RoomManager();
    const sHostA = new MockSocket();
    const sGuestA = new MockSocket();
    const sHostB = new MockSocket();

    manager.createRoom({ mode: 'versus', visibility: 'public', playerName: 'HostA' }, sHostA as never);
    const joinHostA = sHostA.lastJoined();

    manager.createRoom({ mode: 'versus', visibility: 'public', playerName: 'HostB' }, sHostB as never);

    // Host A envía 52 mensajes -> historial debe retener los últimos 50
    for (let i = 1; i <= 52; i += 1) {
      manager.sendChatMessage(
        {
          code: joinHostA.code,
          playerId: joinHostA.playerId,
          playerToken: joinHostA.playerToken,
          text: `msg-${i}`,
        },
        sHostA as never
      );
    }

    // Aislamiento: HostB no recibe ningún mensaje de sala A
    expect(sHostB.chatMessages()).toHaveLength(0);
    expect(sHostA.chatMessages()).toHaveLength(52);

    // GuestA se une -> recibe room:chat-history con los últimos 50 (msg-3 .. msg-52)
    manager.joinRoom({ code: joinHostA.code, playerName: 'GuestA' }, sGuestA as never);
    const histories = sGuestA.chatHistories();
    expect(histories).toHaveLength(1);
    expect(histories[0].messages).toHaveLength(50);
    expect(histories[0].messages[0].text).toBe('msg-3');
    expect(histories[0].messages[49].text).toBe('msg-52');

    // GuestA envía un mensaje -> ambos en sala A lo reciben; sala B sigue en 0
    const joinGuestA = sGuestA.lastJoined();
    manager.sendChatMessage(
      {
        code: joinGuestA.code,
        playerId: joinGuestA.playerId,
        playerToken: joinGuestA.playerToken,
        text: 'Hola a todos',
      },
      sGuestA as never
    );
    expect(sHostA.chatMessages().at(-1)?.message.text).toBe('Hola a todos');
    expect(sHostA.chatMessages().at(-1)?.message.playerName).toBe('GuestA');
    expect(sGuestA.chatMessages().at(-1)?.message.text).toBe('Hola a todos');
    expect(sHostB.chatMessages()).toHaveLength(0);

    // Rejoin recibe el historial actualizado incluyendo 'Hola a todos'
    const sGuestARejoin = new MockSocket();
    manager.rejoinRoom(
      {
        code: joinGuestA.code,
        playerId: joinGuestA.playerId,
        playerToken: joinGuestA.playerToken,
      },
      sGuestARejoin as never
    );
    const rejoinHistory = sGuestARejoin.chatHistories();
    expect(rejoinHistory).toHaveLength(1);
    expect(rejoinHistory[0].messages.at(-1)?.text).toBe('Hola a todos');
    expect(rejoinHistory[0].messages).toHaveLength(50);

    manager.dispose();
  });

  it('PublicOnlineDirectoryView se une directamente con joinRoom al pulsar Unirse', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/PublicOnlineDirectoryView.tsx'),
      'utf8'
    );
    expect(src).toContain('const [joiningCode, setJoiningCode] = useState<string | null>(null);');
    expect(src).toContain('const handleDirectJoin = (room: PublicRoomSummaryDTO) => {');
    expect(src).toContain('clientRef.current?.joinRoom(');
    expect(src).toContain("onClick={() => handleDirectJoin(room)}");
    expect(src).toContain("{joiningCode === room.code ? 'Uniendo...' : 'Unirse'}");
  });
});
