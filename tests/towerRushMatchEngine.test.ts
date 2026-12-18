import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ServerRoomMessage } from '../src/game/roomTypes';
import type { TowerQuestion, ValidationResult } from '../src/game/types';
import {
  TowerRushMatchEngine,
  type TowerRushMatchInitPlayer,
} from '../src/server/towerRushMatchEngine';
import {
  buildClosedEntityUniverse,
  type TowerRushPreparedQuestion,
} from '../src/server/towerRushQuestionProvider';

function buildPreparedQuestions(count: 7 | 10): TowerRushPreparedQuestion[] {
  const out: TowerRushPreparedQuestion[] = [];
  for (let floor = 1; floor <= count; floor += 1) {
    // Share 'naruto-uzumaki' on floors 1 and 2 to test individual usage + independence,
    // while keeping unique entities per floor so Hall feasibility M_k < |S_k| holds.
    const raw: TowerQuestion = {
      id: `tr_q_${floor}`,
      level: floor,
      topicId: 'naruto',
      topicName: 'Naruto',
      difficulty: 'Fácil',
      difficultyTag: 'facil',
      prompt: `Pregunta controlada de prueba piso ${floor}`,
      mostObviousAnswer: `Heroe ${floor}`,
      mostObviousCanonicalId: `hero-${floor}`,
      obviousAnswers: [`Heroe ${floor}`, `Shinobi ${floor}`, 'Naruto Uzumaki'],
      knownAnswers: [
        {
          canonicalId: `hero-${floor}`,
          canonicalName: `Heroe ${floor}`,
          aliases: [`Alias Heroe ${floor}`, `H${floor}`],
        },
        {
          canonicalId: `shinobi-${floor}`,
          canonicalName: `Shinobi ${floor}`,
          aliases: [`S${floor}`],
        },
        {
          canonicalId: 'naruto-uzumaki',
          canonicalName: 'Naruto Uzumaki',
          aliases: ['Naruto', 'Septimo Hokage'],
        },
      ],
      referenceNotes: '',
    };
    const u = buildClosedEntityUniverse(raw);
    if (!u.ok) throw new Error('Failed test fixture');
    out.push({
      floor,
      opaqueQuestionId: `trq_${floor}`,
      question: u.sanitizedQuestion,
      allowedCanonicalIds: u.allowedCanonicalIds,
      allowedEntitiesById: u.allowedEntitiesById,
    });
  }
  return out;
}

function makePlayers(count: 2 | 3 | 4): TowerRushMatchInitPlayer[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p${idx + 1}`,
    slot: idx as 0 | 1 | 2 | 3,
    name: `Jugador ${idx + 1}`,
    avatarId: 'goku_saiyan',
    isHost: idx === 0,
    connected: true,
    wins: 0,
  }));
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

describe('TowerRushMatchEngine — Reglas, concurrencia, contrato canónico y arbitraje', () => {
  const engines: TowerRushMatchEngine[] = [];

  afterEach(() => {
    while (engines.length > 0) {
      engines.pop()!.dispose();
    }
  });

  function createEngine(params: {
    totalFloors?: 7 | 10;
    playerCount?: 2 | 3 | 4;
    floorDurationMs?: number;
    maxLatencyCompensationMs?: number;
    validateAnswer?: (args: unknown) => Promise<ValidationResult>;
    dynamicAliases?: Map<string, string[]>;
  }) {
    const totalFloors = params.totalFloors ?? 7;
    const questions = buildPreparedQuestions(totalFloors);
    const privateMessages: Array<{ playerId: string; msg: ServerRoomMessage }> = [];
    const finishEvents: unknown[] = [];
    const rematchRequests: TowerRushMatchInitPlayer[][] = [];
    const kickedCalls: string[][] = [];
    let returnLobbyCalls = 0;

    const defaultValidateAnswer = async (): Promise<ValidationResult> => ({
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: 0.1,
      reason: 'Respuesta incorrecta.',
      alreadyUsed: false,
      source: 'gemini',
    });

    const engine = new TowerRushMatchEngine({
      topicId: 'naruto',
      topicName: 'Naruto',
      totalFloors,
      questions,
      introDurationMs: 0,
      floorDurationMs: params.floorDurationMs ?? 30_000,
      maxLatencyCompensationMs: params.maxLatencyCompensationMs ?? 10_000,
      getDynamicAliasesForTopic: () => params.dynamicAliases,
      validateAnswer: (params.validateAnswer ?? defaultValidateAnswer) as never,
      callbacks: {
        onStateChanged: () => {},
        onPrivatePlayerMessage: (playerId, msg) => {
          privateMessages.push({ playerId, msg });
        },
        onMatchFinished: (evt) => {
          finishEvents.push(evt);
        },
        onRequestRematch: (accepted) => {
          rematchRequests.push(accepted);
        },
        onKickNonRematchPlayers: (ids) => {
          kickedCalls.push(ids);
        },
        onHostChanged: () => {},
        onReturnToLobby: () => {
          returnLobbyCalls += 1;
        },
        onRoomClosed: () => {},
      },
    });
    engines.push(engine);
    engine.startMatch(makePlayers(params.playerCount ?? 2));

    return {
      engine,
      privateMessages,
      finishEvents,
      rematchRequests,
      kickedCalls,
      getReturnLobbyCalls: () => returnLobbyCalls,
      lastFeedbackFor: (playerId: string) =>
        [...privateMessages]
          .reverse()
          .find((e) => e.playerId === playerId && e.msg.type === 'rush:answer-feedback')
          ?.msg as Extract<ServerRoomMessage, { type: 'rush:answer-feedback' }> | undefined,
    };
  }

  it('soporta partidas de 2, 3 y 4 jugadores en torres de 7 y 10 pisos con progreso independiente e idéntico orden', async () => {
    for (const count of [2, 3, 4] as const) {
      for (const floors of [7, 10] as const) {
        const ctx = createEngine({ totalFloors: floors, playerCount: count });
        const s1Start = ctx.engine.serializeForPlayer('p1');
        const s2Start = ctx.engine.serializeForPlayer('p2');
        expect(s1Start.myQuestion?.prompt).toBe(s2Start.myQuestion?.prompt);

        // P1 advances ahead to floor 3 independently while P2 stays on floor 1
        await ctx.engine.submitAnswer('p1', 1, 'Heroe 1');
        await ctx.engine.submitAnswer('p1', 2, 'Heroe 2');
        const p1State = ctx.engine.serializeForPlayer('p1');
        const p2State = ctx.engine.serializeForPlayer('p2');
        expect(p1State.myQuestion?.level).toBe(3);
        expect(p2State.myQuestion?.level).toBe(1);
        expect(p1State.players.find((p) => p.id === 'p1')?.currentFloor).toBe(3);
        expect(p2State.players.find((p) => p.id === 'p2')?.currentFloor).toBe(1);

        // P1 finishes floor N and wins immediately
        for (let f = 3; f <= floors; f += 1) {
          await ctx.engine.submitAnswer('p1', f, `Heroe ${f}`);
        }
        const finalState = ctx.engine.serializeForPlayer('p1');
        expect(finalState.matchPhase).toBe('podium');
        expect(finalState.hasWinner).toBe(true);
        expect(finalState.winnerPlayerId).toBe('p1');
        expect(ctx.finishEvents).toHaveLength(1);
      }
    }
  });

  it('permite reintentos incorrectos repetidos sin reiniciar el reloj y sin sellarlos, y bloquea solo aciertos propios', async () => {
    const ctx = createEngine({ totalFloors: 7, playerCount: 2 });
    const floorEndsBefore = ctx.engine.serializeForPlayer('p1').players[0].floorEndsAt;

    // Repeated wrong answers on floor 1
    await ctx.engine.submitAnswer('p1', 1, 'Respuesta Falsa');
    expect(ctx.lastFeedbackFor('p1')?.status).toBe('invalid');
    await ctx.engine.submitAnswer('p1', 1, 'Respuesta Falsa');
    expect(ctx.lastFeedbackFor('p1')?.status).toBe('invalid');
    expect(ctx.engine.serializeForPlayer('p1').players[0].floorEndsAt).toBe(floorEndsBefore);
    expect(ctx.engine.serializeForPlayer('p1').myUsedAnswers).toHaveLength(0);

    // P1 answers Naruto on floor 1 -> registers naruto-uzumaki ONLY for P1
    await ctx.engine.submitAnswer('p1', 1, 'Naruto');
    expect(ctx.engine.serializeForPlayer('p1').players[0].currentFloor).toBe(2);

    // P1 tries another variant of Naruto on floor 2 -> duplicate_self
    await ctx.engine.submitAnswer('p1', 2, 'Septimo Hokage');
    expect(ctx.lastFeedbackFor('p1')?.status).toBe('duplicate_self');
    expect(ctx.engine.serializeForPlayer('p1').players[0].currentFloor).toBe(2);

    // P2 CAN still use Naruto on floor 1 (independent per-player ledger!)
    await ctx.engine.submitAnswer('p2', 1, 'Naruto Uzumaki');
    expect(ctx.engine.serializeForPlayer('p2').players[1].currentFloor).toBe(2);

    // P1 can still reuse their earlier wrong answer on floor 2 as an incorrect attempt without duplicate_self
    await ctx.engine.submitAnswer('p1', 2, 'Respuesta Falsa');
    expect(ctx.lastFeedbackFor('p1')?.status).toBe('invalid');
  });

  it('acepta alias estáticos y dinámicos dentro de allowedCanonicalIds y rechaza entidades fuera del conjunto, ambiguas o uncatalogued', async () => {
    const dyn = new Map<string, string[]>([['hero-1', ['Alias Dinamico H1']]]);
    const aiMock = vi.fn(async ({ userAnswer }: { userAnswer: string }): Promise<ValidationResult> => {
      if (userAnswer === 'Sasuke de otra pregunta') {
        // Exists in Naruto general topic index, NOT in floor 1 allowedCanonicalIds
        return {
          isValid: true,
          canonicalAnswer: 'Sasuke Uchiha',
          canonicalId: 'sasuke-uchiha',
          confidence: 0.99,
          reason: 'ok',
          alreadyUsed: false,
          source: 'gemini',
        };
      }
      if (userAnswer === 'Respuesta Uncatalogued') {
        return {
          isValid: true,
          canonicalAnswer: 'Personaje Totalmente Inventado XYZ',
          canonicalId: 'personaje-totalmente-inventado-xyz',
          confidence: 0.99,
          reason: 'ok',
          alreadyUsed: false,
          source: 'gemini',
        };
      }
      if (userAnswer === 'Alias Gemini Curado') {
        return {
          isValid: true,
          canonicalAnswer: 'Alias Heroe 2',
          canonicalId: 'alias-heroe-2',
          confidence: 0.95,
          reason: 'ok',
          alreadyUsed: false,
          source: 'gemini',
        };
      }
      return {
        isValid: false,
        canonicalAnswer: '',
        canonicalId: '',
        confidence: 0.1,
        reason: 'incorrecto',
        alreadyUsed: false,
        source: 'gemini',
      };
    });

    const ctx = createEngine({
      totalFloors: 7,
      playerCount: 2,
      dynamicAliases: dyn,
      validateAnswer: aiMock as never,
    });

    // Dynamic alias on floor 1 -> resolves to hero-1
    await ctx.engine.submitAnswer('p1', 1, 'Alias Dinamico H1');
    expect(ctx.engine.serializeForPlayer('p1').players[0].currentFloor).toBe(2);

    // Topic entity NOT in floor 2 allowedCanonicalIds -> rejected!
    await ctx.engine.submitAnswer('p1', 2, 'Sasuke de otra pregunta');
    expect(ctx.lastFeedbackFor('p1')?.status).toBe('invalid');
    expect(ctx.engine.serializeForPlayer('p1').players[0].currentFloor).toBe(2);

    // Uncatalogued Gemini answer with 0.99 confidence -> rejected!
    await ctx.engine.submitAnswer('p1', 2, 'Respuesta Uncatalogued');
    expect(ctx.lastFeedbackFor('p1')?.status).toBe('invalid');
    expect(ctx.engine.serializeForPlayer('p1').players[0].currentFloor).toBe(2);

    // Curated entity resolved through Gemini -> accepted & mapped to canonical hero-2
    await ctx.engine.submitAnswer('p1', 2, 'Alias Gemini Curado');
    expect(ctx.engine.serializeForPlayer('p1').players[0].currentFloor).toBe(3);
    expect(ctx.engine.serializeForPlayer('p1').myUsedAnswers).toContain('Heroe 2');
  });

  it('avanza automáticamente al expirar el reloj en pisos intermedios y bloquea al jugador en el último piso', async () => {
    const ctx = createEngine({
      totalFloors: 7,
      playerCount: 2,
      floorDurationMs: 120,
      maxLatencyCompensationMs: 0,
    });

    // Advance P1 to floor 7 immediately so P1 hits timeout on final floor while P2 times out on floor 1
    for (let f = 1; f <= 6; f += 1) {
      await ctx.engine.submitAnswer('p1', f, `Heroe ${f}`);
    }
    expect(ctx.engine.serializeForPlayer('p1').players[0].currentFloor).toBe(7);

    await sleep(160);

    const p1 = ctx.engine.serializeForPlayer('p1').players[0];
    const p2 = ctx.engine.serializeForPlayer('p2').players[1];
    expect(p1.status).toBe('locked_timeout');
    expect(p2.status).toBe('racing');
    expect(p2.currentFloor).toBe(2); // auto-advanced from floor 1 without consuming a canonical answer
    expect(p2.floorsCompletedByAnswer).toBe(0);

    // Locked player cannot submit answers anymore
    const lockedRes = await ctx.engine.submitAnswer('p1', 7, 'Heroe 7');
    expect(lockedRes.accepted).toBe(false);

    // Wait until P2 also traverses floors 2..7 and locks on 7 -> all locked, no winner!
    await sleep(900);
    const finalState = ctx.engine.serializeForPlayer('p1');
    expect(finalState.matchPhase).toBe('podium');
    expect(finalState.hasWinner).toBe(false);
    expect(finalState.winnerPlayerId).toBeNull();
  });

  it('arbitraje de ganador: una validación Gemini anterior válida vence a una respuesta local posterior', async () => {
    let resolveP1Gemini!: (v: ValidationResult) => void;
    const p1GeminiPromise = new Promise<ValidationResult>((res) => {
      resolveP1Gemini = res;
    });

    const ctx = createEngine({
      totalFloors: 7,
      playerCount: 2,
      validateAnswer: vi.fn(async () => p1GeminiPromise) as never,
    });

    // Move both P1 and P2 to floor 7
    for (let f = 1; f <= 6; f += 1) {
      await ctx.engine.submitAnswer('p1', f, `Heroe ${f}`);
      await ctx.engine.submitAnswer('p2', f, `Shinobi ${f}`);
    }

    // P1 submits FIRST at t0 (hits Gemini async)
    const p1Pending = ctx.engine.submitAnswer('p1', 7, 'texto-ambiguo-resuelto-por-gemini');
    await sleep(15);

    // P2 submits SECOND at t0 + 15ms (instant local match!)
    await ctx.engine.submitAnswer('p2', 7, 'Shinobi 7');

    // Match must NOT finish yet because P1's earlier validation is still in flight!
    expect(ctx.engine.getPhase()).toBe('playing');

    // Now P1's Gemini resolves VALID -> P1 MUST win!
    resolveP1Gemini({
      isValid: true,
      canonicalAnswer: 'Heroe 7',
      canonicalId: 'hero-7',
      confidence: 0.95,
      reason: 'ok',
      alreadyUsed: false,
      source: 'gemini',
    });
    await p1Pending;

    expect(ctx.engine.getPhase()).toBe('podium');
    const state = ctx.engine.serializeForPlayer('p1');
    expect(state.hasWinner).toBe(true);
    expect(state.winnerPlayerId).toBe('p1');
  });

  it('arbitraje de ganador: si la validación Gemini anterior resulta inválida, gana el candidato válido posterior', async () => {
    let resolveP1Gemini!: (v: ValidationResult) => void;
    const p1GeminiPromise = new Promise<ValidationResult>((res) => {
      resolveP1Gemini = res;
    });

    const ctx = createEngine({
      totalFloors: 7,
      playerCount: 2,
      validateAnswer: vi.fn(async () => p1GeminiPromise) as never,
    });

    for (let f = 1; f <= 6; f += 1) {
      await ctx.engine.submitAnswer('p1', f, `Heroe ${f}`);
      await ctx.engine.submitAnswer('p2', f, `Shinobi ${f}`);
    }

    const p1Pending = ctx.engine.submitAnswer('p1', 7, 'respuesta-gemini-fallida');
    await sleep(15);
    await ctx.engine.submitAnswer('p2', 7, 'Shinobi 7');
    expect(ctx.engine.getPhase()).toBe('playing');

    // Third-party/late submissions on floor 7 after P2's valid candidate are rejected
    const p1SecondTry = await ctx.engine.submitAnswer('p1', 7, 'Heroe 7');
    expect(p1SecondTry.accepted).toBe(false);

    resolveP1Gemini({
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: 0.1,
      reason: 'Incorrecto',
      alreadyUsed: false,
      source: 'gemini',
    });
    await p1Pending;

    expect(ctx.engine.getPhase()).toBe('podium');
    expect(ctx.engine.serializeForPlayer('p2').winnerPlayerId).toBe('p2');
  });

  it('desconexión mantiene reloj corriendo, abandono pasa a left y el último jugador restante no gana automáticamente', async () => {
    const ctx = createEngine({ totalFloors: 7, playerCount: 2 });

    // Unexpected disconnect keeps P2 racing
    ctx.engine.setPlayerConnection('p2', false);
    expect(ctx.engine.serializeForPlayer('p1').players[1].status).toBe('racing');
    expect(ctx.engine.serializeForPlayer('p1').players[1].connected).toBe(false);

    // Explicit leave marks P2 as left; P1 does NOT win automatically!
    ctx.engine.handlePlayerLeave('p2');
    const midState = ctx.engine.serializeForPlayer('p1');
    expect(midState.matchPhase).toBe('playing');
    expect(midState.players[1].status).toBe('left');

    // P1 must still complete floor 7 to win
    for (let f = 1; f <= 7; f += 1) {
      await ctx.engine.submitAnswer('p1', f, `Heroe ${f}`);
    }
    expect(ctx.engine.getPhase()).toBe('podium');
    expect(ctx.engine.serializeForPlayer('p1').winnerPlayerId).toBe('p1');
  });

  it('protege contra piso incorrecto, envíos duplicados en vuelo y validaciones obsoletas', async () => {
    let resolveSlow!: (v: ValidationResult) => void;
    const ctx = createEngine({
      totalFloors: 7,
      playerCount: 2,
      validateAnswer: vi.fn(
        () =>
          new Promise<ValidationResult>((res) => {
            resolveSlow = res;
          })
      ) as never,
    });

    // Wrong floor
    const wrongFloor = await ctx.engine.submitAnswer('p1', 3, 'Heroe 3');
    expect(wrongFloor).toEqual({ accepted: false, reason: 'FLOOR_MISMATCH' });

    // In-flight validation blocks concurrent second submit
    const first = ctx.engine.submitAnswer('p1', 1, 'lenta-gemini');
    const second = await ctx.engine.submitAnswer('p1', 1, 'Heroe 1');
    expect(second).toEqual({ accepted: false, reason: 'VALIDATION_IN_PROGRESS' });

    // Player leaves while slow Gemini is in flight -> late resolution becomes STALE_VALIDATION
    ctx.engine.handlePlayerLeave('p1');
    resolveSlow({
      isValid: true,
      canonicalAnswer: 'Heroe 1',
      canonicalId: 'hero-1',
      confidence: 0.99,
      reason: 'ok',
      alreadyUsed: false,
      source: 'gemini',
    });
    const firstRes = await first;
    expect(firstRes).toEqual({ accepted: false, reason: 'STALE_VALIDATION' });
  });

  it('podio: expone questionRecap solo en podium, calcula winnerElapsedMs desde el inicio de carrera, permanece indefinidamente y retorna solo manualmente sin duplicados', async () => {
    const ctx1 = createEngine({
      totalFloors: 7,
      playerCount: 2,
    });
    expect(ctx1.engine.serializeForPlayer('p1').questionRecap).toBeUndefined();

    await sleep(30);
    for (let f = 1; f <= 7; f += 1) {
      await ctx1.engine.submitAnswer('p1', f, `Heroe ${f}`);
    }

    const podiumState = ctx1.engine.serializeForPlayer('p1');
    expect(podiumState.matchPhase).toBe('podium');
    expect(podiumState.questionRecap).toHaveLength(7);
    expect(podiumState.questionRecap?.[0].possibleAnswers).toContain('Heroe 1');
    expect(podiumState.questionRecap?.[0].mostObviousAnswer).toBe('Heroe 1');
    expect(typeof podiumState.winnerElapsedMs).toBe('number');
    expect(podiumState.winnerElapsedMs!).toBeGreaterThanOrEqual(20);

    // Podium must stay visible indefinitely (no automatic return to lobby)
    await sleep(200);
    expect(ctx1.engine.getPhase()).toBe('podium');
    expect(ctx1.getReturnLobbyCalls()).toBe(0);

    // Explicit returnToLobby executes immediately and only once
    expect(ctx1.engine.returnToLobby()).toBe(true);
    expect(ctx1.getReturnLobbyCalls()).toBe(1);
    expect(ctx1.engine.returnToLobby()).toBe(false);
    expect(ctx1.getReturnLobbyCalls()).toBe(1);

    // 10-floor recap also works and awaits manual return
    const ctx2 = createEngine({
      totalFloors: 10,
      playerCount: 2,
    });
    for (let f = 1; f <= 10; f += 1) {
      await ctx2.engine.submitAnswer('p2', f, `Shinobi ${f}`);
    }
    const podium10 = ctx2.engine.serializeForPlayer('p2');
    expect(podium10.questionRecap).toHaveLength(10);
    expect(ctx2.engine.returnToLobby()).toBe(true);
    expect(ctx2.getReturnLobbyCalls()).toBe(1);
  });

  it('winnerElapsedMs usa receivedAtMs del envío ganador (no cuando Gemini termina) y es null sin ganador', async () => {
    let resolveP1Gemini!: (v: ValidationResult) => void;
    const ctx = createEngine({
      totalFloors: 7,
      playerCount: 2,
      validateAnswer: vi.fn(
        () =>
          new Promise<ValidationResult>((res) => {
            resolveP1Gemini = res;
          })
      ) as never,
    });

    for (let f = 1; f <= 6; f += 1) {
      await ctx.engine.submitAnswer('p1', f, `Heroe ${f}`);
    }

    const tSubmitApprox = Date.now();
    const pending = ctx.engine.submitAnswer('p1', 7, 'lenta-gemini-final');
    // Delay Gemini resolution by 120ms
    await sleep(120);
    resolveP1Gemini({
      isValid: true,
      canonicalAnswer: 'Heroe 7',
      canonicalId: 'hero-7',
      confidence: 0.99,
      reason: 'ok',
      alreadyUsed: false,
      source: 'gemini',
    });
    await pending;

    const podium = ctx.engine.serializeForPlayer('p1');
    expect(podium.winnerElapsedMs).not.toBeNull();
    // Must reflect receipt time (~0-40ms), NOT the +120ms Gemini latency!
    expect(podium.winnerElapsedMs!).toBeLessThan(80);
    expect(tSubmitApprox).toBeGreaterThan(0);
  });

  it('gracia de cronómetro: resuelve envío previo al límite durante la gracia y rechaza nuevos intentos tras expirar', async () => {
    let resolveInGrace!: (v: ValidationResult) => void;
    const ctx = createEngine({
      totalFloors: 7,
      playerCount: 2,
      floorDurationMs: 120,
      maxLatencyCompensationMs: 500,
      validateAnswer: vi.fn(
        () =>
          new Promise<ValidationResult>((res) => {
            resolveInGrace = res;
          })
      ) as never,
    });

    // Submit BEFORE 120ms deadline (at ~20ms)
    await sleep(20);
    const inFlight = ctx.engine.submitAnswer('p1', 1, 'variante-gemini-en-gracia');

    // Wait past 120ms floorDurationMs so floorTimer fires while p1's Gemini is still in flight
    await sleep(130);

    // p2 already auto-advanced to Floor 2 at 120ms, so submitting to Floor 1 is rejected
    const lateP2 = await ctx.engine.submitAnswer('p2', 1, 'Heroe 1');
    expect(lateP2.accepted).toBe(false);
    expect(lateP2.reason).toBe('FLOOR_MISMATCH');

    // Resolve p1's in-flight Gemini validation during grace -> p1 advances to floor 2!
    resolveInGrace({
      isValid: true,
      canonicalAnswer: 'Heroe 1',
      canonicalId: 'hero-1',
      confidence: 0.96,
      reason: 'ok',
      alreadyUsed: false,
      source: 'gemini',
    });
    const res = await inFlight;
    expect(res.accepted).toBe(true);
    expect(ctx.engine.serializeForPlayer('p1').players[0].currentFloor).toBe(2);
  });
});
