import { describe, expect, it } from 'vitest';
import { ALL_TOPICS } from '../src/game/catalog';
import { validateAnswerLocally } from '../src/game/matcher';
import { buildLocalTowerQuestions } from '../src/game/questionBank';
import { buildGameSummary, calculateLevelScore, TOTAL_TOWER_LEVELS } from '../src/game/scoring';
import {
  applyVersusWin,
  DEFAULT_SURVIVAL_CONFIG,
  DEFAULT_VERSUS_SESSION,
  resolveStartingTeam,
  sanitizeTeamName,
} from '../src/game/storage';
import {
  applySurvivalLifeLoss,
  buildSurvivalPodium,
  createSurvivalPlayers,
  getAvailableSurvivalTopics,
  getNextLivingPlayerIndex,
} from '../src/game/survivalEngine';
import type { LevelOutcome, UsedAnswerRecord } from '../src/game/types';

describe('Área F — Reglas y transiciones coherentes en Classic, Versus y Survival', () => {
  it('Modo Classic: recorre coherentemente los 7 pisos acumulando usadas y completando la torre', () => {
    const questions = buildLocalTowerQuestions('shonen');
    expect(questions).toHaveLength(TOTAL_TOWER_LEVELS);

    const used: UsedAnswerRecord[] = [];
    const outcomes: LevelOutcome[] = [];

    for (const q of questions) {
      const choice = q.knownAnswers.find(
        (ka) => validateAnswerLocally(ka.canonicalName, q, used)?.isValid
      );
      expect(choice).toBeDefined();

      const verdict = validateAnswerLocally(choice!.canonicalName, q, used);
      expect(verdict?.isValid).toBe(true);

      const score = calculateLevelScore(q.level, 20);
      used.push({
        level: q.level,
        canonicalId: verdict!.canonicalId,
        canonicalName: verdict!.canonicalAnswer,
        rawInput: choice!.canonicalName,
        aliases: choice!.aliases,
      });
      outcomes.push({
        level: q.level,
        difficulty: q.difficulty,
        prompt: q.prompt,
        status: 'completed',
        acceptedAnswer: verdict!.canonicalAnswer,
        basePoints: score.basePoints,
        speedBonus: score.speedBonus,
        totalPoints: score.totalPoints,
        timeUsedSeconds: 10,
        timeRemainingSeconds: 20,
        attempts: 1,
      });
    }

    const summary = buildGameSummary({
      gameMode: 'classic',
      topicId: 'shonen',
      topicName: 'Shōnen',
      topicMode: 'category',
      outcomes,
      questions,
      usedAnswers: used,
    });

    expect(summary.completedTower).toBe(true);
    expect(summary.correctCount).toBe(7);
    expect(summary.failedCount).toBe(0);
    expect(summary.bestStreak).toBe(7);
    expect(summary.totalScore).toBe(1900 + 7 * 40);
    expect(summary.rank).toBe('Leyenda Otaku');
  });

  it('Modo Versus Local: sanea nombres, contabiliza victorias y alterna iniciador en revancha', () => {
    expect(sanitizeTeamName('   Equipo   Dragón   ', 'Equipo Rojo')).toBe('Equipo Dragón');
    expect(sanitizeTeamName('   ', 'Equipo Azul')).toBe('Equipo Azul');

    const firstStarter = resolveStartingTeam('red');
    expect(firstStarter).toBe('red');

    const afterMatch1 = applyVersusWin(DEFAULT_VERSUS_SESSION, 'blue', firstStarter);
    expect(afterMatch1.blueWins).toBe(1);
    expect(afterMatch1.redWins).toBe(0);
    expect(afterMatch1.matchesPlayed).toBe(1);
    expect(afterMatch1.lastStarter).toBe('red');

    const rematchStarter = resolveStartingTeam('red', afterMatch1.lastStarter, true);
    expect(rematchStarter).toBe('blue');
  });

  it('Modo Supervivencia: gestiona vidas, eliminaciones, podio inverso y ruleta sin repeticiones', () => {
    const players = createSurvivalPlayers({
      ...DEFAULT_SURVIVAL_CONFIG,
      playerCount: 3,
      playerNames: ['Luffy', 'Zoro', 'Nami', 'Sanji'],
      initialLives: 2,
      orderMode: 'ordered',
    });
    expect(players).toHaveLength(3);
    expect(players.every((p) => p.lives === 2 && !p.eliminated)).toBe(true);

    // J1 pierde 1 vida (queda con 1) -> turno pasa a J2
    const loss1 = applySurvivalLifeLoss(players, 0);
    expect(loss1.wasEliminated).toBe(false);
    expect(loss1.winner).toBeNull();
    expect(loss1.nextActiveIndex).toBe(1);
    expect(loss1.players[1].towersSurvived).toBe(1);
    expect(loss1.players[2].towersSurvived).toBe(1);

    // J1 pierde su última vida -> eliminado 1º
    const loss2 = applySurvivalLifeLoss(loss1.players, 0);
    expect(loss2.wasEliminated).toBe(true);
    expect(loss2.fallenPlayer.eliminatedAtOrder).toBe(1);
    expect(loss2.livingCount).toBe(2);
    expect(loss2.winner).toBeNull();
    expect(getNextLivingPlayerIndex(loss2.players, 0)).toBe(1);

    // J2 pierde sus 2 vidas -> eliminado 2º -> J3 gana
    const loss3 = applySurvivalLifeLoss(loss2.players, 1);
    const loss4 = applySurvivalLifeLoss(loss3.players, 1);
    expect(loss4.wasEliminated).toBe(true);
    expect(loss4.winner?.name).toBe('Nami');

    const podium = buildSurvivalPodium(loss4.players);
    expect(podium.map((p) => p.name)).toEqual(['Nami', 'Zoro', 'Luffy']);

    // Ruleta excluye temáticas jugadas y recicla excluyendo la última al agotar pool
    const allIds = ALL_TOPICS.map((t) => t.id);
    const partial = getAvailableSurvivalTopics('all', allIds.slice(0, 35));
    expect(partial.poolRecycled).toBe(false);
    expect(partial.topics).toHaveLength(1);
    expect(partial.topics[0].id).toBe(allIds[35]);

    const exhausted = getAvailableSurvivalTopics('all', allIds, allIds[35]);
    expect(exhausted.poolRecycled).toBe(true);
    expect(exhausted.topics.some((t) => t.id === allIds[35])).toBe(false);
    expect(exhausted.topics).toHaveLength(allIds.length - 1);
  });
});
