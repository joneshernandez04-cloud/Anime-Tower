import { describe, expect, it } from 'vitest';
import { evaluateRoundEliminations } from '../src/server/versusRanking';

describe('Versus Ranking & Tie-Breaking (Reglas Definitivas)', () => {
  it('Caso A: queda un único jugador activo -> gana (1º, won=true) y eliminados en la ronda quedan 2º', () => {
    const res = evaluateRoundEliminations({
      activePlayers: [
        { id: 'p1', isCorrect: true },
        { id: 'p2', isCorrect: false },
        { id: 'p3', isCorrect: false },
      ],
      previouslyEliminated: [{ id: 'p4', placement: 4 }],
      isSuddenDeath: false,
    });

    expect(res.matchFinished).toBe(true);
    expect(res.hasWinner).toBe(true);
    expect(res.isTie).toBe(false);
    expect(res.winnerPlayerIds).toEqual(['p1']);
    expect(res.placementsByPlayerId).toEqual({
      p1: 1,
      p2: 2,
      p3: 2,
      p4: 4,
    });
    expect(res.wonByPlayerId).toEqual({
      p1: true,
      p2: false,
      p3: false,
      p4: false,
    });
  });

  it('Caso B: quedan exactamente 2 jugadores y ambos fallan -> activa Muerte Súbita sin eliminar', () => {
    const res = evaluateRoundEliminations({
      activePlayers: [
        { id: 'p1', isCorrect: false },
        { id: 'p2', isCorrect: false },
      ],
      previouslyEliminated: [
        { id: 'p3', placement: 3 },
        { id: 'p4', placement: 3 },
      ],
      isSuddenDeath: false,
    });

    expect(res.activateSuddenDeath).toBe(true);
    expect(res.matchFinished).toBe(false);
    expect(res.newlyEliminatedIds).toEqual([]);
    expect(res.survivorIds).toEqual(['p1', 'p2']);
  });

  it('Caso C: quedan 3 jugadores y los 3 fallan simultáneamente -> 3º compartido, won=false, sin ganador, previo 4º', () => {
    const res = evaluateRoundEliminations({
      activePlayers: [
        { id: 'p2', isCorrect: false },
        { id: 'p3', isCorrect: false },
        { id: 'p4', isCorrect: false },
      ],
      previouslyEliminated: [{ id: 'p1', placement: 4 }],
      isSuddenDeath: false,
    });

    expect(res.matchFinished).toBe(true);
    expect(res.hasWinner).toBe(false);
    expect(res.isTie).toBe(true);
    expect(res.winnerPlayerIds).toEqual([]);
    expect(res.placementsByPlayerId).toEqual({
      p1: 4,
      p2: 3,
      p3: 3,
      p4: 3,
    });
    expect(res.wonByPlayerId).toEqual({
      p1: false,
      p2: false,
      p3: false,
      p4: false,
    });
  });

  it('Caso D: los 4 jugadores fallan simultáneamente en ronda 1 -> 1º compartido, won=false, empate múltiple sin ganador', () => {
    const res = evaluateRoundEliminations({
      activePlayers: [
        { id: 'p1', isCorrect: false },
        { id: 'p2', isCorrect: false },
        { id: 'p3', isCorrect: false },
        { id: 'p4', isCorrect: false },
      ],
      previouslyEliminated: [],
      isSuddenDeath: false,
    });

    expect(res.matchFinished).toBe(true);
    expect(res.hasWinner).toBe(false);
    expect(res.isTie).toBe(true);
    expect(res.winnerPlayerIds).toEqual([]);
    expect(res.placementsByPlayerId).toEqual({
      p1: 1,
      p2: 1,
      p3: 1,
      p4: 1,
    });
    expect(res.wonByPlayerId).toEqual({
      p1: false,
      p2: false,
      p3: false,
      p4: false,
    });
  });

  it('Caso E: eliminaciones simultáneas anteriores mientras quedan activos -> comparten survivors.length + 1', () => {
    const round1 = evaluateRoundEliminations({
      activePlayers: [
        { id: 'p1', isCorrect: true },
        { id: 'p2', isCorrect: true },
        { id: 'p3', isCorrect: false },
        { id: 'p4', isCorrect: false },
      ],
      previouslyEliminated: [],
      isSuddenDeath: false,
    });

    expect(round1.matchFinished).toBe(false);
    expect(round1.placementsByPlayerId).toEqual({ p3: 3, p4: 3 });

    const round2 = evaluateRoundEliminations({
      activePlayers: [
        { id: 'p1', isCorrect: true },
        { id: 'p2', isCorrect: false },
      ],
      previouslyEliminated: [
        { id: 'p3', placement: 3 },
        { id: 'p4', placement: 3 },
      ],
      isSuddenDeath: false,
    });

    expect(round2.matchFinished).toBe(true);
    expect(round2.placementsByPlayerId).toEqual({
      p1: 1,
      p2: 2,
      p3: 3,
      p4: 3,
    });
  });

  it('Muerte Súbita: continúa si ambos aciertan o ambos fallan, y resuelve si 1 acierta y 1 falla', () => {
    const bothCorrect = evaluateRoundEliminations({
      activePlayers: [
        { id: 'p1', isCorrect: true },
        { id: 'p2', isCorrect: true },
      ],
      previouslyEliminated: [],
      isSuddenDeath: true,
    });
    expect(bothCorrect.continueSuddenDeath).toBe(true);
    expect(bothCorrect.matchFinished).toBe(false);

    const bothFail = evaluateRoundEliminations({
      activePlayers: [
        { id: 'p1', isCorrect: false },
        { id: 'p2', isCorrect: false },
      ],
      previouslyEliminated: [],
      isSuddenDeath: true,
    });
    expect(bothFail.continueSuddenDeath).toBe(true);
    expect(bothFail.matchFinished).toBe(false);

    const p2Wins = evaluateRoundEliminations({
      activePlayers: [
        { id: 'p1', isCorrect: false },
        { id: 'p2', isCorrect: true },
      ],
      previouslyEliminated: [],
      isSuddenDeath: true,
    });
    expect(p2Wins.matchFinished).toBe(true);
    expect(p2Wins.hasWinner).toBe(true);
    expect(p2Wins.winnerPlayerIds).toEqual(['p2']);
    expect(p2Wins.placementsByPlayerId).toEqual({ p1: 2, p2: 1 });
    expect(p2Wins.wonByPlayerId).toEqual({ p1: false, p2: true });
  });
});
