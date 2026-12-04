import { describe, expect, it } from 'vitest';
import {
  assignPlayerRank,
  buildGameSummary,
  calculateLevelScore,
  calculateSpeedBonus,
  computeBestStreak,
  getBasePointsForLevel,
  getDifficultyForLevel,
  getInfiniteTrapTier,
  LEVEL_BASE_POINTS,
  QUESTION_TIME_LIMIT_SECONDS,
  TOTAL_TOWER_LEVELS,
} from '../src/game/scoring';
import type { LevelOutcome, TowerQuestion, UsedAnswerRecord } from '../src/game/types';

describe('Área C — Puntuación, dificultad, rangos y resumen', () => {
  it('mantiene los puntos base exactos de niveles 1–7 y la escala infinita 8+', () => {
    expect(TOTAL_TOWER_LEVELS).toBe(7);
    expect(QUESTION_TIME_LIMIT_SECONDS).toBe(30);
    expect(LEVEL_BASE_POINTS).toEqual({
      1: 100,
      2: 150,
      3: 200,
      4: 250,
      5: 300,
      6: 400,
      7: 500,
    });

    for (let lvl = 1; lvl <= 7; lvl += 1) {
      expect(getBasePointsForLevel(lvl)).toBe(LEVEL_BASE_POINTS[lvl]);
    }
    expect(getBasePointsForLevel(8)).toBe(575);
    expect(getBasePointsForLevel(10)).toBe(725);
    expect(getBasePointsForLevel(12)).toBe(875);
    expect(getBasePointsForLevel(0)).toBe(100);
  });

  it('calcula correctamente la bonificación de velocidad acotada [0, 60] y el puntaje total', () => {
    expect(calculateSpeedBonus(-5)).toBe(0);
    expect(calculateSpeedBonus(0)).toBe(0);
    expect(calculateSpeedBonus(15.9)).toBe(30);
    expect(calculateSpeedBonus(30)).toBe(60);
    expect(calculateSpeedBonus(99)).toBe(60);

    const breakdown = calculateLevelScore(5, 20);
    expect(breakdown).toEqual({
      basePoints: 300,
      speedBonus: 40,
      totalPoints: 340,
    });
  });

  it('respeta la progresión de dificultad y fases de trampa infinita', () => {
    expect(getDifficultyForLevel(1)).toBe('Fácil');
    expect(getDifficultyForLevel(2)).toBe('Fácil');
    expect(getDifficultyForLevel(3)).toBe('Fácil-intermedio');
    expect(getDifficultyForLevel(4)).toBe('Intermedio');
    expect(getDifficultyForLevel(5)).toBe('Intermedio-difícil');
    expect(getDifficultyForLevel(6)).toBe('Difícil');
    expect(getDifficultyForLevel(7)).toBe('Muy difícil');
    expect(getDifficultyForLevel(10)).toBe('Muy difícil');
    expect(getDifficultyForLevel(11)).toBe('Trampa extrema');

    expect(getInfiniteTrapTier(1)).toBe('bait');
    expect(getInfiniteTrapTier(3)).toBe('bait');
    expect(getInfiniteTrapTier(4)).toBe('tactical');
    expect(getInfiniteTrapTier(6)).toBe('tactical');
    expect(getInfiniteTrapTier(7)).toBe('cornering');
    expect(getInfiniteTrapTier(10)).toBe('cornering');
    expect(getInfiniteTrapTier(11)).toBe('extreme');
  });

  it('asigna rangos exactos en modo Classic e Infinite', () => {
    expect(assignPlayerRank(2100, 7, true, 'classic')).toBe('Leyenda Otaku');
    expect(assignPlayerRank(1900, 7, true, 'classic')).toBe('Maestro del Anime');
    expect(assignPlayerRank(1000, 4, false, 'classic')).toBe('Especialista');
    expect(assignPlayerRank(350, 2, false, 'classic')).toBe('Explorador');
    expect(assignPlayerRank(120, 1, false, 'classic')).toBe('Aprendiz');

    expect(assignPlayerRank(4900, 12, false, 'infinite')).toBe('Leyenda Otaku');
    expect(assignPlayerRank(3100, 9, false, 'infinite')).toBe('Maestro del Anime');
    expect(assignPlayerRank(1700, 6, false, 'infinite')).toBe('Especialista');
    expect(assignPlayerRank(650, 3, false, 'infinite')).toBe('Explorador');
    expect(assignPlayerRank(200, 1, false, 'infinite')).toBe('Aprendiz');
  });

  it('computa rachas, oculta niveles no alcanzados y no suma puntos de pisos fallidos o no alcanzados', () => {
    const outcomes: LevelOutcome[] = [
      {
        level: 1,
        difficulty: 'Fácil',
        prompt: 'P1',
        status: 'completed',
        acceptedAnswer: 'Luffy',
        basePoints: 100,
        speedBonus: 40,
        totalPoints: 140,
        timeUsedSeconds: 10,
        timeRemainingSeconds: 20,
        attempts: 1,
      },
      {
        level: 2,
        difficulty: 'Fácil',
        prompt: 'P2',
        status: 'completed',
        acceptedAnswer: 'Zoro',
        basePoints: 150,
        speedBonus: 30,
        totalPoints: 180,
        timeUsedSeconds: 15,
        timeRemainingSeconds: 15,
        attempts: 1,
      },
      {
        level: 3,
        difficulty: 'Fácil-intermedio',
        prompt: 'P3',
        status: 'failed',
        basePoints: 0,
        speedBonus: 0,
        totalPoints: 0,
        timeUsedSeconds: 30,
        timeRemainingSeconds: 0,
        attempts: 2,
      },
      {
        level: 4,
        difficulty: 'Intermedio',
        prompt: 'Pregunta secreta no alcanzada',
        status: 'unreached',
        basePoints: 0,
        speedBonus: 0,
        totalPoints: 0,
        timeUsedSeconds: 0,
        timeRemainingSeconds: 30,
        attempts: 0,
      },
    ];

    const questions: TowerQuestion[] = [
      {
        id: 'q1',
        level: 1,
        topicId: 'one-piece',
        topicName: 'One Piece',
        difficulty: 'Fácil',
        prompt: 'P1',
        mostObviousAnswer: 'Luffy',
        mostObviousCanonicalId: 'luffy',
        obviousAnswers: ['Luffy'],
        referenceNotes: '',
        knownAnswers: [{ canonicalId: 'luffy', canonicalName: 'Luffy', aliases: [] }],
      },
      {
        id: 'q2',
        level: 2,
        topicId: 'one-piece',
        topicName: 'One Piece',
        difficulty: 'Fácil',
        prompt: 'P2',
        mostObviousAnswer: 'Zoro',
        mostObviousCanonicalId: 'zoro',
        obviousAnswers: ['Zoro'],
        referenceNotes: '',
        knownAnswers: [{ canonicalId: 'zoro', canonicalName: 'Zoro', aliases: [] }],
      },
      {
        id: 'q3',
        level: 3,
        topicId: 'one-piece',
        topicName: 'One Piece',
        difficulty: 'Fácil-intermedio',
        prompt: 'P3',
        mostObviousAnswer: 'Luffy',
        mostObviousCanonicalId: 'luffy',
        obviousAnswers: ['Luffy'],
        referenceNotes: '',
        knownAnswers: [
          { canonicalId: 'luffy', canonicalName: 'Luffy', aliases: [] },
          { canonicalId: 'shanks', canonicalName: 'Shanks', aliases: [] },
        ],
      },
      {
        id: 'q4',
        level: 4,
        topicId: 'one-piece',
        topicName: 'One Piece',
        difficulty: 'Intermedio',
        prompt: 'Pregunta secreta no alcanzada',
        mostObviousAnswer: 'Nami',
        mostObviousCanonicalId: 'nami',
        obviousAnswers: ['Nami'],
        referenceNotes: '',
        knownAnswers: [{ canonicalId: 'nami', canonicalName: 'Nami', aliases: [] }],
      },
    ];

    const usedAnswers: UsedAnswerRecord[] = [
      { level: 1, canonicalId: 'luffy', canonicalName: 'Luffy', rawInput: 'Luffy', aliases: [] },
      { level: 2, canonicalId: 'zoro', canonicalName: 'Zoro', rawInput: 'Zoro', aliases: [] },
    ];

    expect(computeBestStreak(outcomes)).toBe(2);

    const summary = buildGameSummary({
      gameMode: 'classic',
      topicId: 'one-piece',
      topicName: 'One Piece',
      topicMode: 'franchise',
      outcomes,
      questions,
      usedAnswers,
      playedAt: '2026-12-01T00:00:00.000Z',
    });

    expect(summary.totalScore).toBe(320);
    expect(summary.correctCount).toBe(2);
    expect(summary.failedCount).toBe(1);
    expect(summary.unreachedCount).toBe(1);
    expect(summary.completedTower).toBe(false);
    expect(summary.maxLevelReached).toBe(2);
    expect(summary.primaryTrapRegret?.mostObviousAnswer).toBe('Luffy');
    expect(summary.primaryTrapRegret?.usedAtLevel).toBe(1);

    // El nivel no alcanzado queda oculto para no revelar spoilers
    const unreachedOutcome = summary.outcomes.find((o) => o.level === 4);
    expect(unreachedOutcome?.prompt).toBe('');
    expect(unreachedOutcome?.mostObviousAnswer).toBeUndefined();
  });
});
