import { describe, expect, it } from 'vitest';
import { parseCanonicalDecimal } from '../src/server/capitanOtaku/decimal';
import {
  CAPITAN_OTAKU_OPENING_TURN_MS,
  CAPITAN_OTAKU_TURN_DURATION_MS,
  CapitanOtakuMatchEngine,
  type CapitanOtakuInitPlayer,
} from '../src/server/capitanOtakuMatchEngine';
import type { CapitanOtakuPreparedQuestion } from '../src/server/capitanOtakuQuestionProvider';

function makeQuestion(
  idx: number,
  exactCanonical: string
): CapitanOtakuPreparedQuestion {
  const parsed = parseCanonicalDecimal(exactCanonical);
  if (!parsed.ok) {
    throw new Error(`Invalid test decimal: ${exactCanonical}`);
  }
  return Object.freeze({
    questionId: `test:q${idx}`,
    prompt: `Pregunta de prueba #${idx}`,
    anime: `Anime ${idx}`,
    exactAnswerCanonical: parsed.value.canonical,
    exactAnswerScaled: parsed.value.scaled,
    explanation: `Explicación secreta ${idx}`,
    source: 'wiki',
    categoryLabel: 'Historia',
    sourceUrl: `https://example.fandom.com/wiki/Test_${idx}`,
    isAdvancedManga: false,
  });
}

function makePlayers(count: number): CapitanOtakuInitPlayer[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    seatIndex: i,
    name: `Jugador ${i + 1}`,
    avatarId: `avatar_${i + 1}`,
    connected: true,
  }));
}

function makeSevenQuestions(answers?: string[]): CapitanOtakuPreparedQuestion[] {
  const vals = answers ?? ['10', '0.2', '1.048596', '5.5', '9.8', '189.2', '100'];
  return vals.map((v, i) => makeQuestion(i + 1, v));
}

describe('CapitanOtakuMatchEngine — reglas autoritativas', () => {
  it('valida límites de participantes (2 a 4) y prepara 7 rondas congeladas', () => {
    expect(
      () =>
        new CapitanOtakuMatchEngine({
          matchId: 'm-1',
          players: makePlayers(1),
          questions: makeSevenQuestions(),
        })
    ).toThrow(/INVALID_PLAYER_COUNT/);

    expect(
      () =>
        new CapitanOtakuMatchEngine({
          matchId: 'm-5',
          players: makePlayers(5),
          questions: makeSevenQuestions(),
        })
    ).toThrow(/INVALID_PLAYER_COUNT/);

    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-ok',
      players: makePlayers(4),
      questions: makeSevenQuestions(),
    });
    const pub = engine.getPublicState();
    expect(pub.phase).toBe('waiting');
    expect(pub.totalRounds).toBe(7);
    expect(pub.players.every((p) => p.score === 0 && p.captainRounds === 0)).toBe(true);
  });

  it('ejecuta correctamente partida de 2 jugadores con cambio de Capitán y cierre inmediato', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-2p',
      players: makePlayers(2),
      questions: makeSevenQuestions(['20', '20', '20', '20', '20', '20', '20']),
    });
    engine.startNextRound(1_000);
    expect(engine.getPublicState().turnPlayerId).toBe('p1');

    // No se puede desertar/embarcar antes de que exista Capitán
    const invalidEarly = engine.submitAction({
      playerId: 'p1',
      actionId: 'a0',
      turnSeq: 1,
      action: { kind: 'joinCrew' },
      nowMs: 1_500,
    });
    expect(invalidEarly.ok).toBe(false);
    if (!invalidEarly.ok) expect(invalidEarly.code).toBe('NEED_FIRST_CAPTAIN');

    // p1 apuesta 10 -> Capitán p1
    const r1 = engine.submitAction({
      playerId: 'p1',
      actionId: 'a1',
      turnSeq: 1,
      action: { kind: 'raiseBid', bid: '10' },
      nowMs: 2_000,
    });
    expect(r1.ok).toBe(true);
    expect(engine.getPublicState().currentCaptainId).toBe('p1');

    // p2 sube a 15 -> Capitán p2; p1 vuelve a pending
    const r2 = engine.submitAction({
      playerId: 'p2',
      actionId: 'a2',
      turnSeq: 2,
      action: { kind: 'raiseBid', bid: '15' },
      nowMs: 3_000,
    });
    expect(r2.ok).toBe(true);
    expect(engine.getPublicState().currentCaptainId).toBe('p2');
    expect(engine.getPublicState().players.find((p) => p.id === 'p1')?.roundRole).toBe('pending');
    expect(engine.getPublicState().turnPlayerId).toBe('p1');

    // p1 elige Tripulante -> siguiente elegible es p2 (Capitán) -> cierre inmediato
    const r3 = engine.submitAction({
      playerId: 'p1',
      actionId: 'a3',
      turnSeq: 3,
      action: { kind: 'joinCrew' },
      nowMs: 4_000,
    });
    expect(r3.ok).toBe(true);
    if (r3.ok) expect(r3.roundClosed).toBe(true);

    const state = engine.getPublicState();
    expect(state.phase).toBe('round_reveal');
    expect(state.reveal?.outcome).toBe('survive');
    expect(state.players.find((p) => p.id === 'p2')?.score).toBe(4);
    expect(state.players.find((p) => p.id === 'p2')?.captainRounds).toBe(1);
    expect(state.players.find((p) => p.id === 'p1')?.score).toBe(2);
    expect(state.players.find((p) => p.id === 'p1')?.captainRounds).toBe(0);
  });

  it('soporta 3 y 4 jugadores con rotación +1, bloqueos de rol y re-puja de ex-Capitán', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-4p',
      players: makePlayers(4),
      questions: makeSevenQuestions(['50', '50', '50', '50', '50', '50', '50']),
    });
    engine.startNextRound(0);
    // Ronda 1 orden: p1, p2, p3, p4
    expect(engine.getPublicState().turnOrderPlayerIds).toEqual(['p1', 'p2', 'p3', 'p4']);

    engine.submitAction({ playerId: 'p1', actionId: 'b1', turnSeq: 1, action: { kind: 'raiseBid', bid: '20' }, nowMs: 100 });
    engine.submitAction({ playerId: 'p2', actionId: 'b2', turnSeq: 2, action: { kind: 'raiseBid', bid: '25' }, nowMs: 200 });
    engine.submitAction({ playerId: 'p3', actionId: 'b3', turnSeq: 3, action: { kind: 'joinCrew' }, nowMs: 300 });
    engine.submitAction({ playerId: 'p4', actionId: 'b4', turnSeq: 4, action: { kind: 'desert' }, nowMs: 400 });

    // p1 recupera turno y sube a 30 -> p2 vuelve a pending
    const r5 = engine.submitAction({
      playerId: 'p1',
      actionId: 'b5',
      turnSeq: 5,
      action: { kind: 'raiseBid', bid: '30' },
      nowMs: 500,
    });
    expect(r5.ok).toBe(true);
    expect(engine.getPublicState().currentCaptainId).toBe('p1');
    expect(engine.getPublicState().turnPlayerId).toBe('p2'); // p3 y p4 se saltan (bloqueados)

    // p2 elige Desertor -> regresa a p1 -> cierre inmediato
    const r6 = engine.submitAction({
      playerId: 'p2',
      actionId: 'b6',
      turnSeq: 6,
      action: { kind: 'desert' },
      nowMs: 600,
    });
    expect(r6.ok && r6.roundClosed).toBe(true);

    // Verificar rotación +1 en Ronda 2: p2, p3, p4, p1
    engine.advanceAfterReveal();
    engine.startNextRound(2_000);
    expect(engine.getPublicState().turnOrderPlayerIds).toEqual(['p2', 'p3', 'p4', 'p1']);
  });

  it('garantiza precisión decimal exacta (0.2, 1.048596, 5.5 vs 5.4) y rechaza inválidos', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-dec',
      players: makePlayers(2),
      questions: makeSevenQuestions(['0.2', '1.048596', '5.4', '5.5', '10', '10', '10']),
    });

    // Ronda 1: 0.2 === 0.2 -> survive (sin bono extra)
    engine.startNextRound(0);
    engine.submitAction({ playerId: 'p1', actionId: 'd1', turnSeq: 1, action: { kind: 'raiseBid', bid: '0.2' }, nowMs: 10 });
    engine.submitAction({ playerId: 'p2', actionId: 'd2', turnSeq: 2, action: { kind: 'joinCrew' }, nowMs: 20 });
    expect(engine.getPublicState().reveal?.outcome).toBe('survive');
    expect(engine.getPublicState().players.find((p) => p.id === 'p1')?.score).toBe(4);

    // Ronda 2: 1.048596 === 1.048596 -> survive
    engine.advanceAfterReveal();
    engine.startNextRound(100);
    // Rechazar >6 decimales y <= 0
    const badDec = engine.submitAction({
      playerId: 'p2',
      actionId: 'd-bad1',
      turnSeq: engine.getPublicState().turnSeq,
      action: { kind: 'raiseBid', bid: '1.1234567' },
      nowMs: 110,
    });
    expect(badDec.ok).toBe(false);
    if (!badDec.ok) expect(badDec.code).toBe('INVALID_BID');

    engine.submitAction({ playerId: 'p2', actionId: 'd3', turnSeq: engine.getPublicState().turnSeq, action: { kind: 'raiseBid', bid: '1.048596' }, nowMs: 120 });
    // Igualar la apuesta exacta del Capitán (1.048596 === 1.048596) convierte a p1 en Tripulante sin mover el sombrero
    const matchBid = engine.submitAction({ playerId: 'p1', actionId: 'd4-eq', turnSeq: engine.getPublicState().turnSeq, action: { kind: 'raiseBid', bid: '1.048596' }, nowMs: 130 });
    expect(matchBid.ok).toBe(true);
    expect(engine.getPublicState().reveal?.outcome).toBe('survive');
    expect(engine.getPublicState().reveal?.captainId).toBe('p2');
    expect(engine.getPublicState().reveal?.rolesByPlayerId.p1).toBe('crew');
    expect(engine.getPublicState().players.find((p) => p.id === 'p1')?.lastBidCanonical).toBe('1.048596');

    // Ronda 3: exact 5.4, bid 5.5 -> sink (Capitán -1, Desertor +2)
    engine.advanceAfterReveal();
    engine.startNextRound(200);
    engine.submitAction({ playerId: 'p1', actionId: 'd5', turnSeq: engine.getPublicState().turnSeq, action: { kind: 'raiseBid', bid: '5.5' }, nowMs: 210 });
    engine.submitAction({ playerId: 'p2', actionId: 'd6', turnSeq: engine.getPublicState().turnSeq, action: { kind: 'desert' }, nowMs: 220 });
    expect(engine.getPublicState().reveal?.outcome).toBe('sink');
    expect(engine.getPublicState().players.find((p) => p.id === 'p1')?.score).toBe(5); // 4 + 2 (crew igualando) - 1 (sink)
    expect(engine.getPublicState().players.find((p) => p.id === 'p2')?.score).toBe(8); // 2 + 4 + 2
  });

  it('conserva puntuaciones negativas sin Math.max(0, score) y suma captainRounds al hundirse', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-neg',
      players: makePlayers(2),
      questions: makeSevenQuestions(['5', '5', '5', '5', '5', '5', '5']),
    });
    engine.startNextRound(0);
    engine.submitAction({ playerId: 'p1', actionId: 'n1', turnSeq: 1, action: { kind: 'raiseBid', bid: '10' }, nowMs: 10 });
    engine.submitAction({ playerId: 'p2', actionId: 'n2', turnSeq: 2, action: { kind: 'desert' }, nowMs: 20 });

    const p1 = engine.getPublicState().players.find((p) => p.id === 'p1');
    const p2 = engine.getPublicState().players.find((p) => p.id === 'p2');
    expect(p1?.score).toBe(-1);
    expect(p1?.captainRounds).toBe(1);
    expect(p2?.score).toBe(2);

    // Resolución repetida no duplica puntos
    engine.resolveCurrentRound('sink');
    expect(engine.getPublicState().players.find((p) => p.id === 'p1')?.score).toBe(-1);
  });

  it('Lote 5 (ciclo 4): primer timeout sin Capitán registra apuesta 0 (captain); timeout con Capitán pasa a desert', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-to',
      players: makePlayers(2),
      questions: makeSevenQuestions(['10', '10', '10', '10', '10', '10', '10']),
    });
    engine.startNextRound(1_000);
    // El primer turno efectivo de cada ronda dura 20s (CAPITAN_OTAKU_OPENING_TURN_MS)
    const deadline = 1_000 + CAPITAN_OTAKU_OPENING_TURN_MS;

    // Acción recibida exactamente en turnEndsAtMs se rechaza
    const late = engine.submitAction({
      playerId: 'p1',
      actionId: 'to-late',
      turnSeq: 1,
      action: { kind: 'raiseBid', bid: '5' },
      nowMs: deadline,
    });
    expect(late.ok).toBe(false);
    if (!late.ok) expect(late.code).toBe('TURN_EXPIRED');

    // Timeout de p1 (turnSeq 1, SIN Capitán) -> apuesta válida 0 y toma la capitanía
    expect(engine.handleTimeout({ expectedTurnSeq: 1, nowMs: deadline })).toBe(true);
    const afterP1 = engine.getPublicState();
    expect(afterP1.currentCaptainId).toBe('p1');
    expect(afterP1.currentBidCanonical).toBe('0');
    expect(afterP1.players.find((p) => p.id === 'p1')?.roundRole).toBe('captain');
    expect(afterP1.players.find((p) => p.id === 'p1')?.lastBidCanonical).toBe('0');

    // Timeout duplicado / mensaje tardío NO alteran la apuesta 0 ni la capitanía
    expect(engine.handleTimeout({ expectedTurnSeq: 1, nowMs: deadline + 500 })).toBe(false);
    expect(
      engine.submitAction({
        playerId: 'p1',
        actionId: 'to-very-late',
        turnSeq: 1,
        action: { kind: 'raiseBid', bid: '5' },
        nowMs: deadline + 600,
      }).ok
    ).toBe(false);
    expect(engine.getPublicState().currentBidCanonical).toBe('0');
    expect(engine.getPublicState().players.find((p) => p.id === 'p1')?.roundRole).toBe('captain');

    // Timeout de p2 (turnSeq 2, CON Capitán p1 vigente) -> desert automático
    expect(engine.handleTimeout({ expectedTurnSeq: 2, nowMs: deadline + CAPITAN_OTAKU_TURN_DURATION_MS })).toBe(true);

    const state = engine.getPublicState();
    expect(state.phase).toBe('round_reveal');
    expect(state.reveal?.outcome).toBe('survive');
    expect(state.reveal?.bidCanonical).toBe('0');
    expect(state.reveal?.captainId).toBe('p1');
    expect(state.reveal?.rolesByPlayerId.p1).toBe('captain');
    expect(state.reveal?.rolesByPlayerId.p2).toBe('desert');
    expect(state.players.find((p) => p.id === 'p1')?.score).toBe(4);
    expect(state.players.find((p) => p.id === 'p2')?.score).toBe(0);
    expect(state.players.find((p) => p.id === 'p1')?.captainRounds).toBe(1);
  });

  it('cuando ya existe apuesta y vence el turno, cuenta como desert (0 si sobrevive, +2 si se hunde)', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-to-desert',
      players: makePlayers(3),
      questions: makeSevenQuestions(['10', '10', '10', '10', '10', '10', '10']),
    });
    engine.startNextRound(0);

    // Ronda 1: p1 apuesta 20 (hundirá). p2 agota tiempo -> desert (+2). p3 agota tiempo -> desert (+2).
    engine.submitAction({ playerId: 'p1', actionId: 'td1', turnSeq: 1, action: { kind: 'raiseBid', bid: '20' }, nowMs: 100 });
    // Rechazar apuesta inferior a 20
    const lower = engine.submitAction({ playerId: 'p2', actionId: 'td-low', turnSeq: 2, action: { kind: 'raiseBid', bid: '19.999999' }, nowMs: 200 });
    expect(lower.ok).toBe(false);
    if (!lower.ok) expect(lower.code).toBe('BID_MUST_BE_HIGHER');

    expect(engine.handleTimeout({ expectedTurnSeq: 2, nowMs: 100 + CAPITAN_OTAKU_TURN_DURATION_MS })).toBe(true);
    expect(engine.handleTimeout({ expectedTurnSeq: 3, nowMs: 100 + CAPITAN_OTAKU_TURN_DURATION_MS * 2 })).toBe(true);

    const r1 = engine.getPublicState();
    expect(r1.phase).toBe('round_reveal');
    expect(r1.reveal?.outcome).toBe('sink');
    expect(r1.reveal?.rolesByPlayerId.p2).toBe('desert');
    expect(r1.reveal?.rolesByPlayerId.p3).toBe('desert');
    expect(r1.players.find((p) => p.id === 'p1')?.score).toBe(-1);
    expect(r1.players.find((p) => p.id === 'p2')?.score).toBe(2);
    expect(r1.players.find((p) => p.id === 'p3')?.score).toBe(2);

    // Ronda 2 (rotación +1: abre p2): p2 apuesta 5 (sobrevive). p3 vence -> desert (0 pts). p1 vence -> desert (0 pts).
    engine.advanceAfterReveal();
    engine.startNextRound(50_000);
    const seqStart = engine.getPublicState().turnSeq;
    engine.submitAction({ playerId: 'p2', actionId: 'td2-cap', turnSeq: seqStart, action: { kind: 'raiseBid', bid: '5' }, nowMs: 50_100 });
    expect(engine.handleTimeout({ expectedTurnSeq: seqStart + 1, nowMs: 50_100 + CAPITAN_OTAKU_TURN_DURATION_MS })).toBe(true);
    // Timeout repetido no altera nada
    expect(engine.handleTimeout({ expectedTurnSeq: seqStart + 1, nowMs: 50_100 + CAPITAN_OTAKU_TURN_DURATION_MS + 50 })).toBe(false);
    expect(engine.handleTimeout({ expectedTurnSeq: seqStart + 2, nowMs: 50_100 + CAPITAN_OTAKU_TURN_DURATION_MS * 2 })).toBe(true);

    const r2 = engine.getPublicState();
    expect(r2.phase).toBe('round_reveal');
    expect(r2.reveal?.outcome).toBe('survive');
    expect(r2.reveal?.rolesByPlayerId.p3).toBe('desert');
    expect(r2.reveal?.rolesByPlayerId.p1).toBe('desert');
    expect(r2.players.find((p) => p.id === 'p2')?.score).toBe(6); // 2 + 4
    expect(r2.players.find((p) => p.id === 'p3')?.score).toBe(2); // 2 + 0 (desert cuando sobrevive)
    expect(r2.players.find((p) => p.id === 'p1')?.score).toBe(-1); // -1 + 0 (desert cuando sobrevive)
  });

  it('asigna 20s al primer turno efectivo de cada ronda y 15s a los posteriores (incluido ex-Capitán)', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-dur',
      players: makePlayers(3),
      questions: makeSevenQuestions(['50', '50', '50', '50', '50', '50', '50']),
    });
    engine.startNextRound(1_000);
    // Primer turno efectivo de Ronda 1: 20_000 ms
    expect(engine.getPublicState().turnDurationMs).toBe(20_000);
    expect(engine.getPublicState().turnEndsAtMs).toBe(21_000);

    // Segundo turno: 15_000 ms
    engine.submitAction({ playerId: 'p1', actionId: 'dur-1', turnSeq: 1, action: { kind: 'raiseBid', bid: '10' }, nowMs: 5_000 });
    expect(engine.getPublicState().turnDurationMs).toBe(15_000);
    expect(engine.getPublicState().turnEndsAtMs).toBe(20_000);

    // Tercer turno (p2 supera -> p1 vuelve a pending): sigue siendo 15_000 ms
    engine.submitAction({ playerId: 'p2', actionId: 'dur-2', turnSeq: 2, action: { kind: 'raiseBid', bid: '20' }, nowMs: 7_000 });
    expect(engine.getPublicState().turnDurationMs).toBe(15_000);
    engine.submitAction({ playerId: 'p3', actionId: 'dur-3', turnSeq: 3, action: { kind: 'joinCrew' }, nowMs: 9_000 });
    expect(engine.getPublicState().turnPlayerId).toBe('p1');
    expect(engine.getPublicState().turnDurationMs).toBe(15_000); // ex-Capitán NO vuelve a recibir 20s

    // Cerrar Ronda 1 e iniciar Ronda 2 -> primer turno vuelve a ser 20_000 ms
    engine.submitAction({ playerId: 'p1', actionId: 'dur-4', turnSeq: 4, action: { kind: 'joinCrew' }, nowMs: 11_000 });
    engine.advanceAfterReveal();
    engine.startNextRound(50_000);
    expect(engine.getPublicState().turnDurationMs).toBe(20_000);
    expect(engine.getPublicState().turnEndsAtMs).toBe(70_000);
  });

  it('separa desconexión temporal del Capitán de abandono definitivo (void sin reasignar capitanía)', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-disc',
      players: makePlayers(3),
      questions: makeSevenQuestions(['50', '50', '50', '50', '50', '50', '50']),
    });
    engine.startNextRound(0);
    engine.submitAction({ playerId: 'p1', actionId: 'c1', turnSeq: 1, action: { kind: 'raiseBid', bid: '20' }, nowMs: 10 });

    // Desconexión temporal no invalida la apuesta de p1
    engine.setPlayerConnection('p1', false);
    expect(engine.getPublicState().currentCaptainId).toBe('p1');
    expect(engine.getPublicState().currentBidCanonical).toBe('20');

    // Abandono definitivo de p1 (Capitán) -> ronda anulada (void)
    engine.markPlayerLeft('p1', 20);
    expect(engine.getPublicState().phase).toBe('round_reveal');
    expect(engine.getPublicState().reveal?.outcome).toBe('void');
    expect(engine.getPublicState().currentCaptainId).toBeNull();
  });

  it('protege respuesta exacta y explicación antes de round_reveal y aplica idempotencia + turnSeq', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-sec',
      players: makePlayers(2),
      questions: makeSevenQuestions(['42', '42', '42', '42', '42', '42', '42']),
    });
    engine.startNextRound(0);

    const bettingState = engine.getPublicState();
    expect(bettingState.reveal).toBeNull();
    const q = bettingState.currentQuestion as unknown as Record<string, unknown>;
    expect(q.exactAnswerCanonical).toBeUndefined();
    expect(q.exactAnswerScaled).toBeUndefined();
    expect(q.explanation).toBeUndefined();
    expect(q.sourceUrl).toBeUndefined();

    // Jugador fuera de turno rechazado
    const wrongTurn = engine.submitAction({
      playerId: 'p2',
      actionId: 's-wrong',
      turnSeq: 1,
      action: { kind: 'raiseBid', bid: '10' },
      nowMs: 10,
    });
    expect(wrongTurn.ok).toBe(false);
    if (!wrongTurn.ok) expect(wrongTurn.code).toBe('NOT_YOUR_TURN');

    // Acción válida y repetición idempotente
    const ok1 = engine.submitAction({
      playerId: 'p1',
      actionId: 's-dup',
      turnSeq: 1,
      action: { kind: 'raiseBid', bid: '10' },
      nowMs: 20,
    });
    const ok2 = engine.submitAction({
      playerId: 'p1',
      actionId: 's-dup',
      turnSeq: 1,
      action: { kind: 'raiseBid', bid: '10' },
      nowMs: 25,
    });
    expect(ok1.ok && !ok1.deduplicated).toBe(true);
    expect(ok2.ok && ok2.deduplicated).toBe(true);
    expect(engine.getPublicState().turnSeq).toBe(2);

    // turnSeq obsoleto rechazado
    const stale = engine.submitAction({
      playerId: 'p2',
      actionId: 's-stale',
      turnSeq: 1,
      action: { kind: 'joinCrew' },
      nowMs: 30,
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.code).toBe('STALE_TURN');

    // El estado público está congelado (inmutable)
    expect(Object.isFrozen(bettingState)).toBe(true);
    expect(Object.isFrozen(bettingState.players[0])).toBe(true);
  });

  it('calcula podio final con desempate por captainRounds y empate compartido sin criterios ocultos', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-podium',
      players: makePlayers(3),
      questions: makeSevenQuestions(['10', '10', '10', '10', '10', '10', '10']),
    });
    let now = 0;
    for (let r = 1; r <= 7; r++) {
      engine.startNextRound(now);
      const order = engine.getPublicState().turnOrderPlayerIds;
      const first = order[0];
      // Primera ronda: p1 Capitán (+4, 1 cap), p2 Crew (+2), p3 Crew (+2)
      // Restantes: todos timeout salvo quien toque primero apuesta 5 para cerrar
      engine.submitAction({
        playerId: first,
        actionId: `pod-${r}-cap`,
        turnSeq: engine.getPublicState().turnSeq,
        action: { kind: 'raiseBid', bid: '5' },
        nowMs: now + 10,
      });
      while (engine.getPhase() === 'betting') {
        const tp = engine.getPublicState().turnPlayerId!;
        engine.submitAction({
          playerId: tp,
          actionId: `pod-${r}-${tp}`,
          turnSeq: engine.getPublicState().turnSeq,
          action: { kind: 'joinCrew' },
          nowMs: now + 20,
        });
      }
      now += 1000;
      engine.advanceAfterReveal();
    }

    const pub = engine.getPublicState();
    expect(pub.phase).toBe('podium');
    expect(pub.podium).toHaveLength(3);
    // p1 fue Capitán 3 veces (rondas 1,4,7 -> 3*4 + 4*2 = 20)
    // p2 fue Capitán 2 veces (rondas 2,5 -> 2*4 + 5*2 = 18)
    // p3 fue Capitán 2 veces (rondas 3,6 -> 2*4 + 5*2 = 18) -> empate compartido en 2º puesto!
    expect(pub.podium[0]).toMatchObject({ id: 'p1', placement: 1, score: 20, captainRounds: 3 });
    expect(pub.podium[1].placement).toBe(2);
    expect(pub.podium[2].placement).toBe(2);
    expect(pub.podium[1].score).toBe(18);
    expect(pub.podium[2].score).toBe(18);
    expect(pub.winnerIds).toEqual(['p1']);
    expect(pub.isTie).toBe(false);
  });

  it('Lote 4 (ciclo 4): round_suspense de 3s oculta respuesta y puntos; luego round_reveal otorga 10s completos una sola vez', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-susp-4',
      players: makePlayers(2),
      questions: makeSevenQuestions(['50', '50', '50', '50', '50', '50', '50']),
      revealSuspenseDurationMs: 3_000,
      revealDurationMs: 10_000,
    });
    engine.startNextRound(100_000);
    const s1 = engine.getPublicState();
    const first = s1.turnPlayerId!;
    const second = s1.players.find((p) => p.id !== first)!.id;

    engine.submitAction({
      playerId: first,
      actionId: 's-bid-1',
      turnSeq: s1.turnSeq,
      action: { kind: 'raiseBid', bid: '10' },
      nowMs: 100_500,
    });
    const s2 = engine.getPublicState();
    const closeAt = 101_000;
    engine.submitAction({
      playerId: second,
      actionId: 's-crew-2',
      turnSeq: s2.turnSeq,
      action: { kind: 'joinCrew' },
      nowMs: closeAt,
    });

    // Durante el suspenso: SIN reveal, SIN puntos actualizados, SIN permitir Continuar
    const susp = engine.getPublicState();
    expect(susp.phase).toBe('round_suspense');
    expect(susp.suspenseEndsAtMs).toBe(closeAt + 3_000);
    expect(susp.reveal).toBeNull();
    expect(susp.players.find((p) => p.id === first)?.score).toBe(0);
    expect(susp.players.find((p) => p.id === second)?.score).toBe(0);
    expect(
      engine.confirmContinue({ playerId: first, roundNumber: 1, nowMs: closeAt + 1_000 }).ok
    ).toBe(false);
    // Antes de los 3s NO avanza
    expect(
      engine.finishRevealSuspense({ expectedRoundNumber: 1, nowMs: closeAt + 2_999 })
    ).toBe(false);

    // Al cumplirse 3s exactos: revela respuesta, consolida puntos y arranca 10s completos
    const revealAt = closeAt + 3_000;
    expect(
      engine.finishRevealSuspense({ expectedRoundNumber: 1, nowMs: revealAt })
    ).toBe(true);
    const rev = engine.getPublicState();
    expect(rev.phase).toBe('round_reveal');
    expect(rev.suspenseEndsAtMs).toBeNull();
    expect(rev.reveal?.exactAnswerCanonical).toBe('50');
    expect(rev.reveal?.pointsDeltaByPlayerId[first]).toBe(4);
    expect(rev.reveal?.pointsDeltaByPlayerId[second]).toBe(2);
    expect(rev.players.find((p) => p.id === first)?.score).toBe(4);
    expect(rev.players.find((p) => p.id === second)?.score).toBe(2);
    expect(rev.revealStartedAtMs).toBe(revealAt);
    expect(rev.revealEndsAtMs).toBe(revealAt + 10_000);

    // Segundo intento idempotente -> NO duplica puntos
    expect(
      engine.finishRevealSuspense({ expectedRoundNumber: 1, nowMs: revealAt + 100 })
    ).toBe(false);
    expect(engine.getPublicState().players.find((p) => p.id === first)?.score).toBe(4);
  });

  it('admite formato por rondas entre 5 y 10 y rechaza valores fuera de rango', () => {
    expect(
      () =>
        new CapitanOtakuMatchEngine({
          matchId: 'm-r4',
          players: makePlayers(2),
          questions: makeSevenQuestions(),
          winMode: 'rounds',
          totalRounds: 4,
        })
    ).toThrow(/INVALID_TOTAL_ROUNDS/);

    expect(
      () =>
        new CapitanOtakuMatchEngine({
          matchId: 'm-r11',
          players: makePlayers(2),
          questions: Array.from({ length: 11 }, (_, i) => makeQuestion(i + 1, '10')),
          winMode: 'rounds',
          totalRounds: 11,
        })
    ).toThrow(/INVALID_TOTAL_ROUNDS/);

    const engine5 = new CapitanOtakuMatchEngine({
      matchId: 'm-r5',
      players: makePlayers(2),
      questions: makeSevenQuestions().slice(0, 5),
      winMode: 'rounds',
      totalRounds: 5,
    });
    expect(engine5.getPublicState().winMode).toBe('rounds');
    expect(engine5.getPublicState().totalRounds).toBe(5);
    expect(engine5.getPublicState().targetScore).toBeNull();

    const engine10 = new CapitanOtakuMatchEngine({
      matchId: 'm-r10',
      players: makePlayers(2),
      questions: Array.from({ length: 10 }, (_, i) => makeQuestion(i + 1, '10')),
      winMode: 'rounds',
      totalRounds: 10,
    });
    expect(engine10.getPublicState().totalRounds).toBe(10);
  });

  it('termina de inmediato en formato por puntos al alcanzar la meta (15 pts)', () => {
    const engine = new CapitanOtakuMatchEngine({
      matchId: 'm-pts-15',
      players: makePlayers(2),
      questions: Array.from({ length: 10 }, (_, i) => makeQuestion(i + 1, '100')),
      winMode: 'points',
      targetScore: 15,
    });
    expect(engine.getPublicState().winMode).toBe('points');
    expect(engine.getPublicState().targetScore).toBe(15);

    let now = 1_000;
    let roundsPlayed = 0;
    while (engine.getPhase() !== 'podium' && roundsPlayed < 10) {
      engine.startNextRound(now);
      const st = engine.getPublicState();
      const first = st.turnPlayerId!;
      const second = first === 'p1' ? 'p2' : 'p1';
      engine.submitAction({
        playerId: first,
        actionId: `pts-${roundsPlayed}-a1`,
        turnSeq: st.turnSeq,
        action: { kind: 'raiseBid', bid: '50' },
        nowMs: now + 500,
      });
      engine.submitAction({
        playerId: second,
        actionId: `pts-${roundsPlayed}-a2`,
        turnSeq: engine.getPublicState().turnSeq,
        action: { kind: 'desert' },
        nowMs: now + 1_000,
      });
      engine.advanceAfterReveal();
      roundsPlayed += 1;
      now += 20_000;
    }

    const end = engine.getPublicState();
    expect(end.phase).toBe('podium');
    expect(end.players.some((p) => p.score >= 15)).toBe(true);
    expect(roundsPlayed).toBeLessThan(10);
  });
});
