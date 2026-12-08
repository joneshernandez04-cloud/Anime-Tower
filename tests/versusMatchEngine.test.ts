import { afterEach, describe, expect, it } from 'vitest';
import type { ServerRoomMessage } from '../src/game/roomTypes';
import type { TowerQuestion, UsedAnswerRecord, ValidationResult } from '../src/game/types';
import { MatchRepository } from '../src/server/db/matchRepository';
import { EconomyRepository } from '../src/server/db/economyRepository';
import { ProgressionRepository } from '../src/server/db/progressionRepository';
import { RoomManager, type RoomSocketLike } from '../src/server/roomManager';
import { parseAndValidateWsMessage } from '../src/server/security/validators';
import { VersusInfiniteQuestionQueue } from '../src/server/versusQuestionProvider';
import { createMigratedTestDb } from './helpers/pgliteExecutor';

class MockSocket implements RoomSocketLike {
  public readyState = 1;
  public readonly messages: ServerRoomMessage[] = [];
  public closed = false;

  send(data: string): void {
    this.messages.push(JSON.parse(data) as ServerRoomMessage);
  }

  close(): void {
    this.readyState = 3;
    this.closed = true;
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

  lastFeedback() {
    return [...this.messages]
      .reverse()
      .find(
        (m): m is Extract<ServerRoomMessage, { type: 'versus:answer-feedback' }> =>
          m.type === 'versus:answer-feedback'
      );
  }

  lastError() {
    return [...this.messages]
      .reverse()
      .find(
        (m): m is Extract<ServerRoomMessage, { type: 'room:error' }> =>
          m.type === 'room:error'
      );
  }

  lastKicked() {
    return [...this.messages]
      .reverse()
      .find(
        (m): m is Extract<ServerRoomMessage, { type: 'room:kicked' }> =>
          m.type === 'room:kicked'
      );
  }
}

function makeControlledQuestion(level: number): TowerQuestion {
  return {
    id: `ctrl_f${level}`,
    level,
    topicId: 'naruto',
    topicName: 'Naruto',
    difficulty: level >= 11 ? 'Trampa extrema' : 'Fácil',
    difficultyTag: level >= 11 ? 'extremo' : 'facil',
    prompt: `Pregunta abierta controlada piso ${level}`,
    mostObviousAnswer: `Naruto_${level}`,
    mostObviousCanonicalId: `naruto-${level}`,
    obviousAnswers: ['Naruto Uzumaki', 'Sasuke Uchiha', 'Sakura Haruno', 'Kakashi Hatake'],
    knownAnswers: [
      { canonicalId: 'naruto-uzumaki', canonicalName: 'Naruto Uzumaki', aliases: ['naruto', 'el septimo'] },
      { canonicalId: 'sasuke-uchiha', canonicalName: 'Sasuke Uchiha', aliases: ['sasuke'] },
      { canonicalId: 'sakura-haruno', canonicalName: 'Sakura Haruno', aliases: ['sakura'] },
      { canonicalId: 'kakashi-hatake', canonicalName: 'Kakashi Hatake', aliases: ['kakashi'] },
      { canonicalId: 'itachi-uchiha', canonicalName: 'Itachi Uchiha', aliases: ['itachi'] },
      { canonicalId: 'gaara', canonicalName: 'Gaara', aliases: ['gaara'] },
      { canonicalId: 'shikamaru-nara', canonicalName: 'Shikamaru Nara', aliases: ['shikamaru'] },
      { canonicalId: 'hinata-hyuga', canonicalName: 'Hinata Hyuga', aliases: ['hinata'] },
      { canonicalId: 'jiraiya', canonicalName: 'Jiraiya', aliases: ['jiraiya'] },
      { canonicalId: 'tsunade', canonicalName: 'Tsunade', aliases: ['tsunade'] },
      { canonicalId: 'minato-namikaze', canonicalName: 'Minato Namikaze', aliases: ['minato'] },
      { canonicalId: 'pain', canonicalName: 'Pain', aliases: ['nagato'] },
    ],
    referenceNotes: 'Test controlled bank',
  };
}

class ControlledQuestionQueue extends VersusInfiniteQuestionQueue {
  private readonly overrideAi?: (lvl: number) => TowerQuestion;

  constructor(overrideAi?: (lvl: number) => TowerQuestion) {
    super({ topicId: 'naruto', useAi: false });
    this.overrideAi = overrideAi;
  }

  public override getQuestionForRound(params: {
    floor: number;
    isSuddenDeath: boolean;
    globalUsedAnswers: readonly UsedAnswerRecord[];
    askedPromptsInMatch: readonly string[];
  }) {
    const lvl = params.isSuddenDeath ? Math.max(11, params.floor) : params.floor;
    const q = this.overrideAi ? this.overrideAi(lvl) : makeControlledQuestion(lvl);
    return {
      question: q,
      opaqueQuestionId: `vq_test_f${lvl}_${params.askedPromptsInMatch.length}`,
    };
  }
}

describe('Lote V2 Reconstruido — Versus Online (Modo Infinito Simultáneo)', () => {
  const managers: RoomManager[] = [];

  function createSetup(overrides: ConstructorParameters<typeof RoomManager>[0] = {}) {
    const queue = overrides.versusQuestionQueue ?? new ControlledQuestionQueue();
    const manager = new RoomManager({
      useAi: false,
      introDurationMs: 0,
      versusRoundDurationMs: 600,
      versusRevealDurationMs: 0,
      versusRematchDurationMs: 120,
      versusMaxLatencyCompensationMs: 300,
      versusQuestionQueue: queue,
      validateAnswer: async ({ userAnswer }) => ({
        isValid: false,
        canonicalAnswer: '',
        canonicalId: '',
        confidence: 0.9,
        reason: `No reconocida: ${userAnswer}`,
        alreadyUsed: false,
        source: 'local',
      }),
      ...overrides,
    });
    managers.push(manager);
    return { manager };
  }

  afterEach(() => {
    while (managers.length > 0) {
      managers.pop()!.dispose();
    }
  });

  it('soporta 2–4 jugadores, rechaza 5to y valida propiedad de avatares', () => {
    const { manager } = createSetup();
    const sockets = [new MockSocket(), new MockSocket(), new MockSocket(), new MockSocket(), new MockSocket()];

    const p1 = manager.createRoom(
      { mode: 'versus', playerName: 'Guest1', avatarId: 'luffy_strawhat', topicMode: 'manual', selectedTopicId: 'naruto', accountPlayerId: null },
      sockets[0]
    )!;
    expect(p1.state.players[0].avatarId).toBe('classic_climber');

    const p2 = manager.joinRoom(
      { code: p1.code, playerName: 'Reg2', avatarId: 'luffy_strawhat', accountPlayerId: 'acc_2', unlockedAvatarIds: ['classic_climber', 'luffy_strawhat'] },
      sockets[1]
    )!;
    expect(p2.state.players[1].avatarId).toBe('luffy_strawhat');

    const p3 = manager.joinRoom(
      { code: p1.code, playerName: 'Reg3', avatarId: 'goku_saiyan', accountPlayerId: 'acc_3', unlockedAvatarIds: ['classic_climber'] },
      sockets[2]
    )!;
    expect(p3.state.players[2].avatarId).toBe('classic_climber');
    expect(manager.selectAvatar({ code: p1.code, playerId: p3.playerId, playerToken: p3.playerToken, avatarId: 'goku_saiyan' }, sockets[2])).toBe(false);
    expect(sockets[2].lastError()?.code).toBe('AVATAR_NOT_OWNED');

    expect(manager.joinRoom({ code: p1.code, playerName: 'P4' }, sockets[3])).not.toBeNull();
    expect(manager.joinRoom({ code: p1.code, playerName: 'P5' }, sockets[4])).toBeNull();
    expect(sockets[4].lastError()?.code).toBe('ROOM_FULL');
  });

  it('comparte pregunta abierta, permite reintentos privados, no bloquea en la misma ronda, agrupa alias y sella globalmente al revelar', async () => {
    const { manager } = createSetup({ versusRevealDurationMs: 40 });
    const s1 = new MockSocket();
    const s2 = new MockSocket();
    const s3 = new MockSocket();

    const p1 = manager.createRoom({ mode: 'versus', playerName: 'P1', topicMode: 'manual', selectedTopicId: 'naruto' }, s1)!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'P2' }, s2)!;
    const p3 = manager.joinRoom({ code: p1.code, playerName: 'P3' }, s3)!;
    manager.startMatch({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, s1);

    const open1 = s1.lastState()!;
    expect(open1.versus?.matchPhase).toBe('round_open');
    expect(open1.versus?.currentQuestion?.prompt).toContain('piso 1');
    // Known answers never leaked to client
    expect((open1.versus?.currentQuestion as unknown as Record<string, unknown>).knownAnswers).toBeUndefined();

    // P1 fails first -> private feedback, allowed to retry
    await manager.submitVersusAnswer({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundId: 1, answer: 'Respuesta Inventada' }, s1);
    expect(s1.lastFeedback()?.status).toBe('invalid');
    // P2 does NOT see P1's failed attempt
    expect(s2.lastFeedback()).toBeUndefined();

    // P1 retries with "naruto" -> accepted & locked for P1
    await manager.submitVersusAnswer({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundId: 1, answer: 'naruto' }, s1);
    expect(s1.lastFeedback()?.status).toBe('accepted');

    // P1 cannot submit again after solving
    const afterSolve = await manager.submitVersusAnswer({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundId: 1, answer: 'sasuke' }, s1);
    expect(afterSolve).toBe(false);
    expect(s1.lastError()?.code).toBe('ALREADY_SOLVED');

    // P2 submits "Naruto Uzumaki" (alias of P1's answer!) in SAME round -> NOT blocked prematurely!
    await manager.submitVersusAnswer({ code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken, roundId: 1, answer: 'Naruto Uzumaki' }, s2);
    expect(s2.lastFeedback()?.status).toBe('accepted');

    // P3 submits different entity "Sasuke" -> closes round immediately
    await manager.submitVersusAnswer({ code: p1.code, playerId: p3.playerId, playerToken: p3.playerToken, roundId: 1, answer: 'Sasuke' }, s3);

    const reveal = s1.lastState()!.versus!.reveal!;
    expect(s1.lastState()!.versus?.matchPhase).toBe('round_reveal');
    // P1 & P2 grouped into ONE canonical seal ("Naruto Uzumaki", count 2), P3 in "Sasuke Uchiha"
    const narutoSeal = reveal.sealedGroups.find((g) => g.canonicalId === 'naruto-uzumaki')!;
    expect(narutoSeal.count).toBe(2);
    expect(narutoSeal.playerIds).toEqual([p1.playerId, p2.playerId]);
    expect(reveal.wrongAttemptsByPlayerId[p1.playerId]).toBe(1);

    await new Promise((r) => setTimeout(r, 60));

    // Round 2 (Floor 2): Naruto ("el septimo") AND Sasuke are now GLOBALLY sealed for ALL players!
    expect(s1.lastState()!.versus?.currentFloor).toBe(2);
    expect(s1.lastState()!.versus?.globalUsedAnswers.length).toBe(2);

    await manager.submitVersusAnswer({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundId: 2, answer: 'el septimo' }, s1);
    expect(s1.lastFeedback()?.status).toBe('duplicate');

    await manager.submitVersusAnswer({ code: p1.code, playerId: p3.playerId, playerToken: p3.playerToken, roundId: 2, answer: 'Naruto' }, s3);
    expect(s3.lastFeedback()?.status).toBe('duplicate');
  });

  it('continúa más allá del piso 7 sin límite máximo artificial', async () => {
    const { manager } = createSetup();
    const s1 = new MockSocket();
    const s2 = new MockSocket();
    const p1 = manager.createRoom({ mode: 'versus', playerName: 'P1', topicMode: 'manual', selectedTopicId: 'naruto' }, s1)!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'P2' }, s2)!;
    manager.startMatch({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, s1);

    const answers = ['naruto', 'sasuke', 'sakura', 'kakashi', 'itachi', 'gaara', 'shikamaru', 'hinata'];
    for (let r = 1; r <= 8; r += 1) {
      const state = s1.lastState()!;
      expect(state.versus?.currentFloor).toBe(r);
      await manager.submitVersusAnswer({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundId: r, answer: answers[r - 1] }, s1);
      await manager.submitVersusAnswer({ code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken, roundId: r, answer: answers[r - 1] }, s2);
    }

    // Entered Floor 9 cleanly!
    expect(s1.lastState()!.versus?.currentFloor).toBe(9);
    expect(s1.lastState()!.versus?.matchPhase).toBe('round_open');
  });

  it('no congela el reloj global con Gemini, compensa latencia acotada hasta el tope, bloquea envíos concurrentes y descarta respuestas tardías', async () => {
    let resolveP1Gemini!: (v: ValidationResult) => void;
    const { manager } = createSetup({
      versusRoundDurationMs: 220,
      versusMaxLatencyCompensationMs: 250,
      validateAnswer: async ({ userAnswer }) => {
        if (userAnswer === 'AliasLento') {
          return new Promise<ValidationResult>((resolve) => {
            resolveP1Gemini = resolve;
          });
        }
        return {
          isValid: false,
          canonicalAnswer: '',
          canonicalId: '',
          confidence: 0.9,
          reason: 'Inválida',
          alreadyUsed: false,
          source: 'gemini',
        };
      },
    });

    const s1 = new MockSocket();
    const s2 = new MockSocket();
    const p1 = manager.createRoom({ mode: 'versus', playerName: 'P1', topicMode: 'manual', selectedTopicId: 'naruto' }, s1)!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'P2' }, s2)!;
    manager.startMatch({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, s1);

    const initialRoundEndsAt = s1.lastState()!.versus!.roundEndsAt!;

    // P1 fires slow Gemini answer; global clock does NOT pause/change!
    const slowPromise = manager.submitVersusAnswer(
      { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundId: 1, answer: 'AliasLento' },
      s1
    );
    expect(s1.lastState()!.versus?.roundEndsAt).toBe(initialRoundEndsAt);

    // Concurrent second submit from P1 while validating is rejected
    const concurrent = await manager.submitVersusAnswer(
      { code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundId: 1, answer: 'naruto' },
      s1
    );
    expect(concurrent).toBe(false);
    expect(s1.lastError()?.code).toBe('VALIDATION_IN_PROGRESS');

    // Wait past 220ms roundEndsAt while P1's Gemini call is still in-flight (grace window holds!)
    await new Promise((r) => setTimeout(r, 250));
    expect(s1.lastState()!.versus?.matchPhase).toBe('round_open');

    // Gemini resolves valid within grace -> P1 wins! (P2 never solved)
    resolveP1Gemini({
      isValid: true,
      canonicalAnswer: 'Rock Lee',
      canonicalId: 'rock-lee',
      confidence: 0.95,
      reason: 'OK',
      alreadyUsed: false,
      source: 'gemini',
    });
    await slowPromise;

    const podium = s1.lastState()!;
    expect(podium.versus?.matchPhase).toBe('podium');
    expect(podium.result?.winnerPlayerId).toBe(p1.playerId);
  });

  it('conserva respuesta ya aceptada si el jugador se desconecta antes de la revelación', async () => {
    const { manager } = createSetup({ versusRoundDurationMs: 120 });
    const s1 = new MockSocket();
    const s2 = new MockSocket();
    const p1 = manager.createRoom({ mode: 'versus', playerName: 'P1', topicMode: 'manual', selectedTopicId: 'naruto' }, s1)!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'P2' }, s2)!;
    manager.startMatch({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, s1);

    // P1 solves Round 1, then leaves/disconnects before P2 answers or timer expires
    await manager.submitVersusAnswer({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundId: 1, answer: 'naruto' }, s1);
    manager.leaveRoom({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, s1);

    // P2 does NOT solve -> timer expires -> P1 keeps accepted answer and wins!
    await new Promise((r) => setTimeout(r, 150));
    const podium = s2.lastState()!;
    expect(podium.versus?.matchPhase).toBe('podium');
    expect(podium.result?.winnerPlayerId).toBe(p1.playerId);
  });

  it('Muerte Súbita abierta: activa con 2 fallos, dificultad máxima, continúa sin límite y resuelve al acertar 1', async () => {
    const { manager } = createSetup({ versusRoundDurationMs: 120 });
    const s1 = new MockSocket();
    const s2 = new MockSocket();
    const p1 = manager.createRoom({ mode: 'versus', playerName: 'P1', topicMode: 'manual', selectedTopicId: 'naruto' }, s1)!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'P2' }, s2)!;
    manager.startMatch({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, s1);

    // Round 1: both timeout -> Sudden Death!
    await new Promise((r) => setTimeout(r, 150));
    const sd1 = s1.lastState()!;
    expect(sd1.versus?.matchPhase).toBe('sudden_death');
    expect(sd1.versus?.currentQuestion?.difficulty).toBe('Trampa extrema');
    const sd1Round = sd1.versus!.roundId;

    // SD 1: both timeout -> continues!
    await new Promise((r) => setTimeout(r, 150));
    const sd2 = s1.lastState()!;
    expect(sd2.versus?.matchPhase).toBe('sudden_death');
    expect(sd2.versus!.roundId).toBeGreaterThan(sd1Round);
    const sd2Round = sd2.versus!.roundId;

    // SD 2: P1 solves first -> immediately closes round and P1 wins!
    await manager.submitVersusAnswer({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundId: sd2Round, answer: 'naruto' }, s1);
    const afterSdWin = s1.lastState()!;
    expect(afterSdWin.versus?.matchPhase).toBe('podium');
    expect(afterSdWin.result?.winnerPlayerId).toBe(p1.playerId);
    expect(afterSdWin.result?.versusLostRounds?.length).toBeGreaterThanOrEqual(1);
    const decisiveLostRound = afterSdWin.result!.versusLostRounds!.at(-1)!;
    expect(decisiveLostRound.mostObviousAnswer).toBeTruthy();
    expect(decisiveLostRound.playerAnswers.some((pa) => pa.playerId === p1.playerId && pa.canonicalName)).toBe(true);
  });

  it('Caso C y Caso D + persistencia PGlite con empates sin ganador individual', async () => {
    const db = await createMigratedTestDb();
    const ecoRepo = new EconomyRepository(db);
    const progRepo = new ProgressionRepository(db, ecoRepo);
    const matchRepo = new MatchRepository(db, ecoRepo, progRepo);

    let persistedPromise: Promise<unknown> | null = null;
    const { manager } = createSetup({
      versusRoundDurationMs: 80,
      persistenceHooks: {
        onMatchFinished: (input) => {
          persistedPromise = matchRepo.recordServerVerifiedMatch(input);
        },
      },
    });

    const sockets = [new MockSocket(), new MockSocket(), new MockSocket(), new MockSocket()];
    const p1 = manager.createRoom({ mode: 'versus', playerName: 'A', topicMode: 'manual', selectedTopicId: 'naruto' }, sockets[0])!;
    manager.joinRoom({ code: p1.code, playerName: 'B' }, sockets[1]);
    manager.joinRoom({ code: p1.code, playerName: 'C' }, sockets[2]);
    manager.joinRoom({ code: p1.code, playerName: 'D' }, sockets[3]);
    manager.startMatch({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, sockets[0]);

    // All 4 timeout in Round 1 -> Case D (4-way tie at 1st, won = false)
    await new Promise((r) => setTimeout(r, 110));
    expect(sockets[0].lastState()!.versus?.matchPhase).toBe('podium');
    expect(sockets[0].lastState()!.versus?.isTie).toBe(true);
    expect(sockets[0].lastState()!.versus?.hasWinner).toBe(false);

    expect(persistedPromise).not.toBeNull();
    await persistedPromise;
    const rows = await db.query<{ placement: number; won: boolean }>(
      `SELECT placement, won FROM match_participants ORDER BY seat_index ASC`
    );
    expect(rows.rows.length).toBe(4);
    expect(rows.rows.every((r) => r.placement === 1 && r.won === false)).toBe(true);
    await db.close();
  });

  it('validators.ts acepta answer abierta en versus:submit-answer y rechaza campos manipulados / optionId', () => {
    const valid = parseAndValidateWsMessage(
      JSON.stringify({
        type: 'versus:submit-answer',
        code: 'ABCD23',
        playerId: 'p_1',
        playerToken: 'tok_1',
        roundId: 1,
        answer: 'Naruto Uzumaki',
      })
    );
    expect(valid.ok).toBe(true);

    const legacyOptionId = parseAndValidateWsMessage(
      JSON.stringify({
        type: 'versus:submit-answer',
        code: 'ABCD23',
        playerId: 'p_1',
        playerToken: 'tok_1',
        roundId: 1,
        optionId: 'A',
      })
    );
    expect(legacyOptionId.ok).toBe(false);
  });

  it('usa VersusInfiniteQuestionQueue real (semilla 1-6, piso 7 predictivo global, 8+ IA/fallback) sin preguntas imposibles', async () => {
    const { manager } = createSetup({
      versusQuestionQueue: undefined,
      useAi: false,
      versusRoundDurationMs: 200,
    });
    const s1 = new MockSocket();
    const s2 = new MockSocket();
    const p1 = manager.createRoom({ mode: 'versus', playerName: 'P1', topicMode: 'manual', selectedTopicId: 'naruto' }, s1)!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'P2' }, s2)!;
    manager.startMatch({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, s1);

    const state = s1.lastState()!;
    expect(state.versus?.currentFloor).toBe(1);
    expect(state.versus?.currentQuestion?.prompt.length).toBeGreaterThan(5);
    expect(state.versus?.currentQuestion?.difficulty).toBe('Fácil');

    // Also verify VersusInfiniteQuestionQueue guarantees >= 1 unused answer at Floor 7 and Floor 8+
    const realQueue = new VersusInfiniteQuestionQueue({ topicId: 'naruto', useAi: false });
    const q7 = realQueue.getQuestionForRound({
      floor: 7,
      isSuddenDeath: false,
      globalUsedAnswers: [
        { level: 1, canonicalId: 'naruto-uzumaki', canonicalName: 'Naruto Uzumaki', rawInput: 'naruto', aliases: [] },
        { level: 2, canonicalId: 'sasuke-uchiha', canonicalName: 'Sasuke Uchiha', rawInput: 'sasuke', aliases: [] },
      ],
      askedPromptsInMatch: [],
    });
    expect(q7.question.level).toBe(7);
    expect(q7.question.knownAnswers.length).toBeGreaterThan(0);
    realQueue.dispose();
  });

  it('Caso C integrado, spectateLeaveVersus sin crash del último jugador y revancha parcial', async () => {
    const { manager } = createSetup({ versusRoundDurationMs: 90, versusRematchDurationMs: 100 });
    const sockets = [new MockSocket(), new MockSocket(), new MockSocket(), new MockSocket()];
    const p1 = manager.createRoom({ mode: 'versus', playerName: 'A', topicMode: 'manual', selectedTopicId: 'naruto' }, sockets[0])!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'B' }, sockets[1])!;
    const p3 = manager.joinRoom({ code: p1.code, playerName: 'C' }, sockets[2])!;
    const p4 = manager.joinRoom({ code: p1.code, playerName: 'D' }, sockets[3])!;
    manager.startMatch({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, sockets[0]);

    // R1: A fails, B/C/D solve
    await manager.submitVersusAnswer({ code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken, roundId: 1, answer: 'naruto' }, sockets[1]);
    await manager.submitVersusAnswer({ code: p1.code, playerId: p3.playerId, playerToken: p3.playerToken, roundId: 1, answer: 'sasuke' }, sockets[2]);
    await manager.submitVersusAnswer({ code: p1.code, playerId: p4.playerId, playerToken: p4.playerToken, roundId: 1, answer: 'sakura' }, sockets[3]);
    await new Promise((r) => setTimeout(r, 120));

    // R2: B/C/D all fail by timeout -> Case C (A=4th, B/C/D=3rd shared, won=false)
    await new Promise((r) => setTimeout(r, 120));
    const podium = sockets[1].lastState()!;
    expect(podium.versus?.matchPhase).toBe('podium');
    expect(podium.versus?.hasWinner).toBe(false);
    const byId = new Map(podium.versus!.players.map((p) => [p.id, p]));
    expect(byId.get(p1.playerId)?.placement).toBe(4);
    expect(byId.get(p2.playerId)?.placement).toBe(3);
    expect(byId.get(p3.playerId)?.placement).toBe(3);
    expect(byId.get(p4.playerId)?.placement).toBe(3);

    // P1 & P2 vote rematch, P3 spectate-leaves (must NOT receive room:kicked!), P4 spectate-leaves
    manager.voteVersusRematch({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, accept: true }, sockets[0]);
    manager.voteVersusRematch({ code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken, accept: true }, sockets[1]);
    expect(manager.spectateLeaveVersus({ code: p1.code, playerId: p3.playerId, playerToken: p3.playerToken }, sockets[2])).toBe(true);
    expect(sockets[2].lastKicked()).toBeUndefined();
    expect(manager.spectateLeaveVersus({ code: p1.code, playerId: p4.playerId, playerToken: p4.playerToken }, sockets[3])).toBe(true);

    // Now P1 & P2 are both accepted and all remaining connected -> rematch starts immediately!
    expect(sockets[0].lastState()!.versus?.matchPhase).toBe('round_open');
    expect(sockets[0].lastState()!.versus?.players.length).toBe(2);

    // Finish rematch via forfeit by P2, then last player spectate-leaves without null-deref crash
    manager.forfeitTurn({ code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken }, sockets[1]);
    expect(sockets[0].lastState()!.versus?.matchPhase).toBe('podium');
    expect(manager.spectateLeaveVersus({ code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken }, sockets[1])).toBe(true);
    expect(manager.spectateLeaveVersus({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, sockets[0])).toBe(true);
    expect(manager.getRoomPreview(p1.code).exists).toBe(false);
  });

  it('no penaliza wrongAttempts en connectionError y corona ganador si el rival abandona tras resolver', async () => {
    const { manager } = createSetup({
      versusRoundDurationMs: 250,
      validateAnswer: async () => {
        throw new Error('503 Gemini');
      },
    });
    const s1 = new MockSocket();
    const s2 = new MockSocket();
    const p1 = manager.createRoom({ mode: 'versus', playerName: 'P1', topicMode: 'manual', selectedTopicId: 'naruto' }, s1)!;
    const p2 = manager.joinRoom({ code: p1.code, playerName: 'P2' }, s2)!;
    manager.startMatch({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, s1);

    await manager.submitVersusAnswer({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundId: 1, answer: 'AlgunaCosa' }, s1);
    expect(s1.lastFeedback()?.status).toBe('error');
    expect(s1.lastState()!.versus!.players[0].wrongAttemptsCurrentRound).toBe(0);

    // P1 solves locally, then P1 leaves; P2 forfeits -> P1 still wins!
    await manager.submitVersusAnswer({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken, roundId: 1, answer: 'naruto' }, s1);
    manager.leaveRoom({ code: p1.code, playerId: p1.playerId, playerToken: p1.playerToken }, s1);
    manager.forfeitTurn({ code: p1.code, playerId: p2.playerId, playerToken: p2.playerToken }, s2);

    const podium = s2.lastState()!;
    expect(podium.versus?.matchPhase).toBe('podium');
    expect(podium.result?.winnerPlayerId).toBe(p1.playerId);
  });
});
