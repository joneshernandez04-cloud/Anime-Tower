import { findUsedCollision, slugifyCanonicalId } from './matcher.ts';
import type {
  DifficultyLabel,
  GameMode,
  GameSummary,
  InfiniteTrapTier,
  LevelOutcome,
  PlayerRank,
  TopicMode,
  TowerQuestion,
  TrapRegretSummary,
  UsedAnswerRecord,
} from './types.ts';

export const TOTAL_TOWER_LEVELS = 7;
export const LOCAL_BANK_MAX_FLOOR = 7;
export const QUESTION_TIME_LIMIT_SECONDS = 30;
export const INFINITE_SEED_FLOORS = 6;

export const LEVEL_BASE_POINTS: Record<number, number> = {
  1: 100,
  2: 150,
  3: 200,
  4: 250,
  5: 300,
  6: 400,
  7: 500,
};

export const LEVEL_DIFFICULTY: Record<number, DifficultyLabel> = {
  1: 'Fácil',
  2: 'Fácil',
  3: 'Fácil-intermedio',
  4: 'Intermedio',
  5: 'Intermedio-difícil',
  6: 'Difícil',
  7: 'Muy difícil',
};

export function getBasePointsForLevel(level: number): number {
  if (LEVEL_BASE_POINTS[level] !== undefined) {
    return LEVEL_BASE_POINTS[level];
  }
  if (level > TOTAL_TOWER_LEVELS) {
    return 500 + (level - TOTAL_TOWER_LEVELS) * 75;
  }
  return 100;
}

export function getDifficultyForLevel(level: number): DifficultyLabel {
  if (LEVEL_DIFFICULTY[level] !== undefined) {
    return LEVEL_DIFFICULTY[level];
  }
  if (level >= 11) {
    return 'Trampa extrema';
  }
  if (level >= 7) {
    return 'Muy difícil';
  }
  return 'Intermedio';
}

export function getInfiniteTrapTier(level: number): InfiniteTrapTier {
  if (level <= 3) return 'bait';
  if (level <= 6) return 'tactical';
  if (level <= 10) return 'cornering';
  return 'extreme';
}

export function getInfiniteTierLabel(tier: InfiniteTrapTier): string {
  switch (tier) {
    case 'bait':
      return 'Fase 1 · Cebo inicial';
    case 'tactical':
      return 'Fase 2 · Trampa táctica';
    case 'cornering':
      return 'Fase 3 · Acorralamiento';
    case 'extreme':
      return 'Fase 4 · Trampa extrema';
  }
}

/**
 * Moderate speed bonus (+2 pts per remaining second, capped at +60 pts)
 * so answering accurately always outweighs raw speed.
 */
export function calculateSpeedBonus(timeRemainingSeconds: number): number {
  const clamped = Math.max(
    0,
    Math.min(QUESTION_TIME_LIMIT_SECONDS, Math.floor(timeRemainingSeconds))
  );
  return clamped * 2;
}

export function calculateLevelScore(
  level: number,
  timeRemainingSeconds: number
): { basePoints: number; speedBonus: number; totalPoints: number } {
  const basePoints = getBasePointsForLevel(level);
  const speedBonus = calculateSpeedBonus(timeRemainingSeconds);
  return {
    basePoints,
    speedBonus,
    totalPoints: basePoints + speedBonus,
  };
}

/**
 * Assigns a rank based on score, tower completion, and accuracy.
 * Classic max base points across 7 levels = 1900; max with speed bonus = 2320.
 * Infinite scales smoothly with deep floor streaks.
 */
export function assignPlayerRank(
  totalScore: number,
  correctCount: number,
  completedTower: boolean,
  gameMode: GameMode = 'classic'
): PlayerRank {
  if (gameMode === 'infinite') {
    if (correctCount >= 12 || totalScore >= 4800) {
      return 'Leyenda Otaku';
    }
    if (correctCount >= 9 || totalScore >= 3000) {
      return 'Maestro del Anime';
    }
    if (correctCount >= 6 || totalScore >= 1600) {
      return 'Especialista';
    }
    if (correctCount >= 3 || totalScore >= 600) {
      return 'Explorador';
    }
    return 'Aprendiz';
  }

  if (completedTower && totalScore >= 2050) {
    return 'Leyenda Otaku';
  }
  if (completedTower || (correctCount >= 6 && totalScore >= 1450)) {
    return 'Maestro del Anime';
  }
  if (correctCount >= 4 || totalScore >= 850) {
    return 'Especialista';
  }
  if (correctCount >= 2 || totalScore >= 300) {
    return 'Explorador';
  }
  return 'Aprendiz';
}

export function computeBestStreak(outcomes: LevelOutcome[]): number {
  let best = 0;
  let current = 0;
  for (const outcome of outcomes) {
    if (outcome.status === 'completed') {
      current += 1;
      if (current > best) best = current;
    } else {
      current = 0;
    }
  }
  return best;
}

/**
 * Enriches played (completed or failed) outcomes with the most obvious answer,
 * other valid alternatives, and personalized trap-regret / trap-escape insights.
 * Conceals prompt and answer details for unreached levels so future runs stay unspoiled.
 */
export function enrichOutcomesWithStrategicRecap(
  outcomes: LevelOutcome[],
  questions: TowerQuestion[],
  usedAnswers: UsedAnswerRecord[],
  gameMode: GameMode = 'classic'
): LevelOutcome[] {
  const questionByLevel = new Map(questions.map((q) => [q.level, q]));
  const floorUnit = gameMode === 'infinite' ? 'piso' : 'nivel';

  return outcomes.map((outcome) => {
    if (outcome.status === 'unreached') {
      return {
        ...outcome,
        prompt: '',
        mostObviousAnswer: undefined,
        mostObviousUsedAtLevel: undefined,
        alternativeAnswers: undefined,
        trapRegretMessage: undefined,
        escapedTrap: false,
      };
    }

    const question = questionByLevel.get(outcome.level);
    if (!question) {
      return outcome;
    }

    const hasVerifiedAnswers = question.knownAnswers.length > 0;
    const mostObviousAnswer = hasVerifiedAnswers
      ? question.mostObviousAnswer ||
        question.obviousAnswers[0] ||
        question.knownAnswers[0]?.canonicalName ||
        ''
      : '';
    const mostObviousId = mostObviousAnswer
      ? question.mostObviousCanonicalId || slugifyCanonicalId(mostObviousAnswer)
      : '';

    // Check if the player already spent this level's most obvious answer on an earlier level
    const priorUsed = usedAnswers.filter((u) => u.level < outcome.level);
    const obviousKnownEntry = mostObviousId
      ? question.knownAnswers.find((k) => k.canonicalId === mostObviousId)
      : undefined;
    let collision = mostObviousAnswer
      ? findUsedCollision(
          mostObviousAnswer,
          priorUsed,
          mostObviousId,
          mostObviousAnswer
        )
      : null;
    if (!collision && obviousKnownEntry) {
      for (const alias of obviousKnownEntry.aliases) {
        const aliasHit = findUsedCollision(
          alias,
          priorUsed,
          mostObviousId,
          mostObviousAnswer
        );
        if (aliasHit) {
          collision = aliasHit;
          break;
        }
      }
    }

    const acceptedId = outcome.acceptedAnswer
      ? slugifyCanonicalId(outcome.acceptedAnswer)
      : '';

    const unusedAlternatives: string[] = [];
    const usedFallbackAlternatives: string[] = [];
    const seenIds = new Set<string>(mostObviousId ? [mostObviousId] : []);
    if (acceptedId) {
      seenIds.add(acceptedId);
    }

    for (const candidate of question.knownAnswers) {
      if (seenIds.has(candidate.canonicalId)) continue;
      seenIds.add(candidate.canonicalId);
      const alreadySpent =
        findUsedCollision(
          candidate.canonicalName,
          priorUsed,
          candidate.canonicalId,
          candidate.canonicalName
        ) !== null ||
        candidate.aliases.some(
          (alias) =>
            findUsedCollision(
              alias,
              priorUsed,
              candidate.canonicalId,
              candidate.canonicalName
            ) !== null
        );
      if (alreadySpent) {
        usedFallbackAlternatives.push(candidate.canonicalName);
      } else {
        unusedAlternatives.push(candidate.canonicalName);
      }
    }

    const alternativeAnswers = (
      unusedAlternatives.length > 0
        ? unusedAlternatives
        : usedFallbackAlternatives
    ).slice(0, 5);

    const mostObviousUsedAtLevel = collision?.level;
    const trapRegretMessage =
      outcome.status === 'failed' &&
      mostObviousAnswer &&
      mostObviousUsedAtLevel !== undefined
        ? `¡Oh, qué mal! Tuviste que haberte guardado a ${mostObviousAnswer} (que usaste en el ${floorUnit} ${mostObviousUsedAtLevel}) para esta pregunta.`
        : undefined;
    const escapedTrap =
      outcome.status === 'completed' &&
      Boolean(mostObviousAnswer) &&
      mostObviousUsedAtLevel !== undefined;

    return {
      ...outcome,
      mostObviousAnswer: mostObviousAnswer || undefined,
      mostObviousUsedAtLevel,
      alternativeAnswers,
      trapRegretMessage,
      escapedTrap,
    };
  });
}

export function buildGameSummary(params: {
  gameMode?: GameMode;
  topicId: string;
  topicName: string;
  topicMode: TopicMode;
  outcomes: LevelOutcome[];
  questions?: TowerQuestion[];
  usedAnswers?: UsedAnswerRecord[];
  playedAt?: string;
}): GameSummary {
  const { topicId, topicName, topicMode } = params;
  const gameMode: GameMode = params.gameMode ?? 'classic';
  const outcomes =
    params.questions && params.questions.length > 0
      ? enrichOutcomesWithStrategicRecap(
          params.outcomes,
          params.questions,
          params.usedAnswers ?? [],
          gameMode
        )
      : params.outcomes;

  const correctCount = outcomes.filter((o) => o.status === 'completed').length;
  const failedCount = outcomes.filter((o) => o.status === 'failed').length;
  const unreachedCount =
    gameMode === 'infinite'
      ? 0
      : outcomes.filter((o) => o.status === 'unreached').length;

  const totalScore = outcomes.reduce((sum, o) => sum + o.totalPoints, 0);
  const totalTimeSeconds = Math.round(
    outcomes.reduce((sum, o) => sum + o.timeUsedSeconds, 0)
  );
  const attemptedCount = correctCount + failedCount;
  const successRate =
    gameMode === 'infinite'
      ? attemptedCount > 0
        ? Math.round((correctCount / attemptedCount) * 100)
        : 0
      : Math.round((correctCount / TOTAL_TOWER_LEVELS) * 100);
  const bestStreak = computeBestStreak(outcomes);

  const completedLevels = outcomes
    .filter((o) => o.status === 'completed')
    .map((o) => o.level);
  const maxLevelReached =
    completedLevels.length > 0 ? Math.max(...completedLevels) : 0;
  const completedTower =
    gameMode === 'classic' && correctCount === TOTAL_TOWER_LEVELS;

  const rank = assignPlayerRank(
    totalScore,
    correctCount,
    completedTower,
    gameMode
  );

  const trappedFailure = outcomes.find(
    (o) =>
      o.status === 'failed' &&
      o.mostObviousAnswer &&
      o.mostObviousUsedAtLevel !== undefined &&
      o.trapRegretMessage
  );

  const primaryTrapRegret: TrapRegretSummary | undefined = trappedFailure
    ? {
        level: trappedFailure.level,
        mostObviousAnswer: trappedFailure.mostObviousAnswer!,
        usedAtLevel: trappedFailure.mostObviousUsedAtLevel!,
        message: trappedFailure.trapRegretMessage!,
      }
    : undefined;

  return {
    gameMode,
    topicId,
    topicName,
    topicMode,
    totalScore,
    correctCount,
    failedCount,
    unreachedCount,
    successRate,
    totalTimeSeconds,
    bestStreak,
    maxLevelReached,
    completedTower,
    rank,
    primaryTrapRegret,
    outcomes,
    playedAt: params.playedAt ?? new Date().toISOString(),
  };
}
