import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import type { ServerRoomMessage } from '../src/game/roomTypes';
import { CapitanOtakuQuestionProvider } from '../src/server/capitanOtakuQuestionProvider';
import { CapitanOtakuRepository } from '../src/server/capitanOtakuRepository';
import { runMigrations } from '../src/server/db/migrator';
import { RoomManager, type RoomSocketLike } from '../src/server/roomManager';
import { PgliteTestDatabase } from './helpers/pgliteExecutor';

function createMockSocket() {
  const sent: ServerRoomMessage[] = [];
  const socket: RoomSocketLike = {
    readyState: 1,
    send(data: string) {
      sent.push(JSON.parse(data) as ServerRoomMessage);
    },
  };
  return { socket, sent };
}

async function flushAsync() {
  await new Promise((r) => setTimeout(r, 30));
}

describe('Lote 6 — Capitán Otaku integrado en RoomManager + protocolo WS captain:*', () => {
  const managers: RoomManager[] = [];
  const dbs: PgliteTestDatabase[] = [];

  afterEach(async () => {
    for (const m of managers) m.dispose();
    managers.length = 0;
    for (const d of dbs) await d.close();
    dbs.length = 0;
  });

  async function setupWithPersistence() {
    const db = new PgliteTestDatabase(new PGlite());
    await runMigrations(db);
    dbs.push(db);

    const captainRepository = new CapitanOtakuRepository(db);
    const captainQuestionProvider = new CapitanOtakuQuestionProvider({
      anilistClient: null, // 100% Wiki Lore determinista sin red
    });

    const manager = new RoomManager({
      useAi: false,
      captainQuestionProvider,
      captainRepository,
      captainIntroDurationMs: 0,
      captainRevealSuspenseDurationMs: 0,
      captainRevealDurationMs: 250,
    });
    managers.push(manager);
    return { manager, captainRepository };
  }

  it('crea sala capitan-otaku (2–4 jugadores), rechaza un 5º y evita mezclar modalidades', async () => {
    const { manager } = await setupWithPersistence();
    const s1 = createMockSocket();
    const s2 = createMockSocket();
    const s3 = createMockSocket();
    const s4 = createMockSocket();
    const s5 = createMockSocket();

    const p1 = manager.createRoom(
      { mode: 'capitan-otaku', playerName: 'Akira' },
      s1.socket
    );
    expect(p1).not.toBeNull();
    expect(p1!.state.mode).toBe('capitan-otaku');

    const p2 = manager.joinRoom({ code: p1!.code, playerName: 'Ren' }, s2.socket);
    const p3 = manager.joinRoom({ code: p1!.code, playerName: 'Mika' }, s3.socket);
    const p4 = manager.joinRoom({ code: p1!.code, playerName: 'Taro' }, s4.socket);
    const p5 = manager.joinRoom({ code: p1!.code, playerName: 'Extra' }, s5.socket);

    expect(p2).not.toBeNull();
    expect(p3).not.toBeNull();
    expect(p4).not.toBeNull();
    expect(p5).toBeNull(); // Rechaza 5º jugador

    // Rechaza evento versus en sala capitan-otaku
    await manager.submitVersusAnswer(
      {
        code: p1!.code,
        playerId: p1!.playerId,
        playerToken: p1!.playerToken,
        roundId: 1,
        answer: 'test',
      },
      s1.socket
    );
    expect(s1.sent.some((m) => m.type === 'room:error' && m.code === 'INVALID_MODE')).toBe(
      true
    );
  });

  it('procesa acciones captain:*, protege exactAnswer antes de reveal, persiste en PGlite y reconecta sin filtrar respuesta', async () => {
    const { manager, captainRepository } = await setupWithPersistence();
    const s1 = createMockSocket();
    const s2 = createMockSocket();

    const p1 = manager.createRoom(
      { mode: 'capitan-otaku', playerName: 'Akira' },
      s1.socket
    )!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'Ren' }, s2.socket)!;

    expect(
      manager.startMatch(
        { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken },
        s1.socket
      )
    ).toBe(true);
    await flushAsync();

    // Sincronización devuelve estado público SIN respuesta exacta ni explicación
    s1.sent.length = 0;
    manager.syncCaptainState(
      { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken },
      s1.socket
    );
    const stateMsg = s1.sent.find((m) => m.type === 'room:state');
    expect(stateMsg && stateMsg.type === 'room:state').toBe(true);
    if (!stateMsg || stateMsg.type !== 'room:state') return;

    const co = stateMsg.state.captainOtaku!;
    expect(co.phase).toBe('betting');
    expect(co.totalRounds).toBe(7);
    expect(co.reveal).toBeNull();
    const qRaw = co.currentQuestion as unknown as Record<string, unknown>;
    expect(qRaw.exactAnswerCanonical).toBeUndefined();
    expect(qRaw.exactAnswerScaled).toBeUndefined();
    expect(qRaw.explanation).toBeUndefined();
    expect(qRaw.sourceUrl).toBeUndefined();

    // Acción con token inválido se rechaza
    const badAuth = await manager.submitCaptainAction(
      {
        code: p1.code,
        playerId: p1.playerId,
        playerToken: 'TOKEN_FALSO',
        actionId: 'bad-1',
        turnSeq: co.turnSeq,
        action: { kind: 'raiseBid', bid: '10' },
      },
      s1.socket
    );
    expect(badAuth).toBe(false);

    // Acción válida del primer jugador (apuesta alta para probar persistencia de -1 si se hunde o +4 si sobrevive)
    const ok1 = await manager.submitCaptainAction(
      {
        code: p1.code,
        playerId: p1.playerId,
        playerToken: p1.playerToken,
        actionId: 'act-1',
        turnSeq: co.turnSeq,
        action: { kind: 'raiseBid', bid: '999999999999' },
      },
      s1.socket
    );
    expect(ok1).toBe(true);

    // Acción duplicada con mismo actionId no altera turnSeq
    const dup1 = await manager.submitCaptainAction(
      {
        code: p1.code,
        playerId: p1.playerId,
        playerToken: p1.playerToken,
        actionId: 'act-1',
        turnSeq: co.turnSeq,
        action: { kind: 'raiseBid', bid: '999999999999' },
      },
      s1.socket
    );
    expect(dup1).toBe(true);
    const ackDup = s1.sent
      .filter((m) => m.type === 'captain:action-accepted')
      .slice(-1)[0];
    expect(ackDup && ackDup.type === 'captain:action-accepted' && ackDup.deduplicated).toBe(true);

    // Desconexión y reconexión de p2 durante betting: no pierde estado ni filtra respuesta
    manager.handleDisconnect(s2.socket);
    const s2Re = createMockSocket();
    const rejoined = manager.rejoinRoom(
      { code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken },
      s2Re.socket
    );
    expect(rejoined).toBe(true);
    const joinedMsg = s2Re.sent.find((m) => m.type === 'room:joined');
    expect(joinedMsg && joinedMsg.type === 'room:joined').toBe(true);
    if (joinedMsg && joinedMsg.type === 'room:joined') {
      expect(joinedMsg.state.captainOtaku?.currentCaptainId).toBe(p1.playerId);
      expect(joinedMsg.state.captainOtaku?.reveal).toBeNull();
    }

    // p2 elige desert -> cierra ronda -> barco se hunde (p1: -1, p2: +2) -> persistido en PGlite!
    const ok2 = await manager.submitCaptainAction(
      {
        code: p1.code,
        playerId: p2.playerId,
        playerToken: p2.playerToken,
        actionId: 'act-2',
        turnSeq: co.turnSeq + 1,
        action: { kind: 'desert' },
      },
      s2Re.socket
    );
    expect(ok2).toBe(true);
    await flushAsync();

    const standings = await captainRepository.getStandings(co.matchId);
    expect(standings.find((p) => p.participantKey === p1.playerId)?.totalScore).toBe(-1);
    expect(standings.find((p) => p.participantKey === p1.playerId)?.captainRounds).toBe(1);
    expect(standings.find((p) => p.participantKey === p2.playerId)?.totalScore).toBe(2);
  });

  it('regresa al lobby al terminar las 7 rondas, bloquea a invitados, limpia el motor/timers y permite iniciar una segunda partida limpia', async () => {
    const { manager } = await setupWithPersistence();
    const s1 = createMockSocket();
    const s2 = createMockSocket();
    const p1 = manager.createRoom({ mode: 'capitan-otaku', playerName: 'Host' }, s1.socket)!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'Invitado' }, s2.socket)!;

    expect(
      manager.startMatch(
        { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken },
        s1.socket
      )
    ).toBe(true);
    await flushAsync();

    // Helper para leer el último room:state enviado al anfitrión
    const getLastState = () => {
      const msgs = s1.sent.filter((m): m is Extract<ServerRoomMessage, { type: 'room:state' }> => m.type === 'room:state');
      return msgs[msgs.length - 1]?.state;
    };

    // Completar las 7 rondas hasta el podio
    for (let r = 1; r <= 7; r++) {
      const cur = getLastState()!.captainOtaku!;
      expect(cur.roundNumber).toBe(r);
      const firstId = cur.turnPlayerId!;
      const first = firstId === p1.playerId ? { p: p1, s: s1.socket } : { p: p2, s: s2.socket };
      const second = firstId === p1.playerId ? { p: p2, s: s2.socket } : { p: p1, s: s1.socket };

      await manager.submitCaptainAction(
        {
          code: p1.code,
          playerId: first.p.playerId,
          playerToken: first.p.playerToken,
          actionId: `ret-r${r}-1`,
          turnSeq: cur.turnSeq,
          action: { kind: 'raiseBid', bid: '0.2' },
        },
        first.s
      );
      const mid = getLastState()!.captainOtaku!;
      await manager.submitCaptainAction(
        {
          code: p1.code,
          playerId: second.p.playerId,
          playerToken: second.p.playerToken,
          actionId: `ret-r${r}-2`,
          turnSeq: mid.turnSeq,
          action: { kind: 'joinCrew' },
        },
        second.s
      );

      // Consenso de continuar en ambas cuentas
      await manager.submitCaptainContinue(
        { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundNumber: r },
        s1.socket
      );
      await manager.submitCaptainContinue(
        { code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken, roundNumber: r },
        s2.socket
      );
    }

    const podiumRoom = getLastState()!;
    expect(podiumRoom.phase).toBe('finished');
    expect(podiumRoom.captainOtaku?.phase).toBe('podium');

    // Invitado NO puede regresar la sala al lobby
    s2.sent.length = 0;
    const guestReturn = manager.returnToLobby(
      { code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken },
      s2.socket
    );
    expect(guestReturn).toBe(false);
    expect(s2.sent.some((m) => m.type === 'room:error' && m.code === 'UNAUTHORIZED')).toBe(true);
    expect(getLastState()!.phase).toBe('finished');

    // Anfitrión SÍ regresa al lobby y limpia captainOtakuEngine
    const hostReturn = manager.returnToLobby(
      { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken },
      s1.socket
    );
    expect(hostReturn).toBe(true);
    const lobbyState = getLastState()!;
    expect(lobbyState.phase).toBe('lobby');
    expect(lobbyState.captainOtaku).toBeNull();
    expect(lobbyState.players).toHaveLength(2);

    // Doble llamada idempotente no rompe el lobby
    expect(
      manager.returnToLobby(
        { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken },
        s1.socket
      )
    ).toBe(false);

    // Segunda partida limpia en la misma sala -> Ronda 1, nuevo matchId, primer turno 20s
    const oldMatchId = podiumRoom.captainOtaku!.matchId;
    expect(
      manager.startMatch(
        { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken },
        s1.socket
      )
    ).toBe(true);
    await flushAsync();
    const match2 = getLastState()!;
    expect(match2.phase).toBe('playing');
    expect(match2.captainOtaku?.matchId).not.toBe(oldMatchId);
    expect(match2.captainOtaku?.roundNumber).toBe(1);
    expect(match2.captainOtaku?.turnDurationMs).toBe(20_000);
    expect(match2.captainOtaku?.currentCaptainId).toBeNull();
    expect(match2.captainOtaku?.reveal).toBeNull();
  });

  it('mantiene bloqueo estricto de avatares por defecto y desbloquea todo el catálogo solo con allowAllAvatarsInDev=true', () => {
    const lastState = (sent: ServerRoomMessage[]) => {
      const msg = [...sent]
        .reverse()
        .find((m) => m.type === 'room:state' || m.type === 'room:joined');
      if (!msg || (msg.type !== 'room:state' && msg.type !== 'room:joined')) {
        throw new Error('No se recibió estado de sala');
      }
      return msg.state;
    };

    const strictManager = new RoomManager({ useAi: false });
    managers.push(strictManager);
    const sGuest = createMockSocket();
    const sAccount = createMockSocket();

    const strictHost = strictManager.createRoom(
      {
        mode: 'capitan-otaku',
        playerName: 'Invitado',
        avatarId: 'luffy_strawhat',
      },
      sGuest.socket
    )!;
    expect(lastState(sGuest.sent).players[0].avatarId).toBe('classic_climber');

    sGuest.sent.length = 0;
    expect(
      strictManager.selectAvatar(
        {
          code: strictHost.code,
          playerId: strictHost.playerId,
          playerToken: strictHost.playerToken,
          avatarId: 'goku_saiyan',
        },
        sGuest.socket
      )
    ).toBe(false);
    expect(
      sGuest.sent.some((m) => m.type === 'room:error' && m.code === 'AVATAR_NOT_OWNED')
    ).toBe(true);

    const strictAccount = strictManager.joinRoom(
      {
        code: strictHost.code,
        playerName: 'CuentaSinUnlock',
        accountPlayerId: 'acc-1',
        accountUsername: 'CuentaSinUnlock',
        unlockedAvatarIds: ['classic_climber'],
        avatarId: 'naruto_uzumaki',
      },
      sAccount.socket
    )!;
    expect(
      lastState(sAccount.sent).players.find((p) => p.id === strictAccount.playerId)
        ?.avatarId
    ).toBe('classic_climber');

    sAccount.sent.length = 0;
    expect(
      strictManager.selectAvatar(
        {
          code: strictHost.code,
          playerId: strictAccount.playerId,
          playerToken: strictAccount.playerToken,
          avatarId: 'naruto_uzumaki',
          unlockedAvatarIds: ['classic_climber'],
        },
        sAccount.socket
      )
    ).toBe(false);
    expect(
      sAccount.sent.some((m) => m.type === 'room:error' && m.code === 'AVATAR_NOT_OWNED')
    ).toBe(true);

    // Con allowAllAvatarsInDev=true (solo servidor local de desarrollo): invitados y cuentas prueban todo el catálogo
    const devManager = new RoomManager({ useAi: false, allowAllAvatarsInDev: true });
    managers.push(devManager);
    const d1 = createMockSocket();
    const d2 = createMockSocket();
    const d3 = createMockSocket();

    const devHost = devManager.createRoom(
      {
        mode: 'capitan-otaku',
        playerName: 'DevHost',
        avatarId: 'luffy_strawhat',
      },
      d1.socket
    )!;
    const devGuest = devManager.joinRoom(
      {
        code: devHost.code,
        playerName: 'DevGuest',
        avatarId: 'zoro_santoryu',
      },
      d2.socket
    )!;
    const devBad = devManager.joinRoom(
      {
        code: devHost.code,
        playerName: 'DevBad',
        avatarId: 'not_a_real_avatar',
      },
      d3.socket
    )!;

    const devState = lastState(d1.sent);
    expect(devState.players.find((p) => p.id === devHost.playerId)?.avatarId).toBe(
      'luffy_strawhat'
    );
    expect(devState.players.find((p) => p.id === devGuest.playerId)?.avatarId).toBe(
      'zoro_santoryu'
    );
    expect(devState.players.find((p) => p.id === devBad.playerId)?.avatarId).toBe(
      'classic_climber'
    );

    expect(
      devManager.selectAvatar(
        {
          code: devHost.code,
          playerId: devGuest.playerId,
          playerToken: devGuest.playerToken,
          avatarId: 'goku_saiyan',
        },
        d2.socket
      )
    ).toBe(true);

    d2.sent.length = 0;
    expect(
      devManager.selectAvatar(
        {
          code: devHost.code,
          playerId: devGuest.playerId,
          playerToken: devGuest.playerToken,
          avatarId: 'not_a_real_avatar',
        },
        d2.socket
      )
    ).toBe(false);
    expect(
      d2.sent.some((m) => m.type === 'room:error' && m.code === 'INVALID_AVATAR')
    ).toBe(true);

    expect(
      lastState(d1.sent).players.find((p) => p.id === devGuest.playerId)?.avatarId
    ).toBe('goku_saiyan');
  });
});
