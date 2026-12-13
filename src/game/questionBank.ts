import { getTopicById } from './catalog.ts';
import { CATEGORY_QUESTIONS_PART_1 } from './data/categoryQuestionsPart1.ts';
import { CATEGORY_QUESTIONS_PART_2 } from './data/categoryQuestionsPart2.ts';
import { EXPANDED_CATEGORY_TRAPS } from './data/expandedCategoryTraps.ts';
import { EXPANDED_CATEGORY_TRAPS_EXTRA } from './data/expandedCategoryTrapsExtra.ts';
import { EXPANDED_FRANCHISE_BANK_PART_1 } from './data/expandedFranchiseBankPart1.ts';
import { EXPANDED_FRANCHISE_BANK_PART_2 } from './data/expandedFranchiseBankPart2.ts';
import { FRANCHISE_QUESTIONS_PART_1 } from './data/franchiseQuestionsPart1.ts';
import { FRANCHISE_QUESTIONS_PART_2 } from './data/franchiseQuestionsPart2.ts';
import { hydrateTowerQuestions, type RawLevelQuestion } from './data/helpers.ts';
import { INFINITE_DEEP_QUESTIONS } from './data/infiniteDeepQuestions.ts';
import { CATEGORY_TRAP_UPGRADES } from './data/trapUpgradesCategories.ts';
import { FRANCHISE_TRAP_UPGRADES } from './data/trapUpgradesFranchises.ts';
import {
  isConceptuallyDuplicateQuestion,
  isNearDuplicatePrompt,
  selectThematicDatabaseQuestion,
} from './infiniteEngine.ts';
import { normalizeAnswerText } from './matcher.ts';
import {
  getDifficultyForLevel,
  INFINITE_SEED_FLOORS,
  LOCAL_BANK_MAX_FLOOR,
  TOTAL_TOWER_LEVELS,
} from './scoring.ts';
import type { TowerQuestion, UsedAnswerRecord } from './types.ts';

const ALL_RAW_BANKS: Record<string, RawLevelQuestion[]> = {
  ...FRANCHISE_QUESTIONS_PART_1,
  ...FRANCHISE_QUESTIONS_PART_2,
  ...CATEGORY_QUESTIONS_PART_1,
  ...CATEGORY_QUESTIONS_PART_2,
};

const ALL_TRAP_UPGRADES: Record<string, RawLevelQuestion[]> = {
  ...FRANCHISE_TRAP_UPGRADES,
  ...CATEGORY_TRAP_UPGRADES,
};

const ALL_EXPANDED_BANKS: Record<string, RawLevelQuestion[]> = {
  ...EXPANDED_FRANCHISE_BANK_PART_1,
  ...EXPANDED_FRANCHISE_BANK_PART_2,
  ...EXPANDED_CATEGORY_TRAPS,
};

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function deduplicateQuestions(questions: TowerQuestion[]): TowerQuestion[] {
  // Prioritize closedCanonicalPool traps and richer answer arrays when deduplicating
  const sorted = [...questions].sort((a, b) => {
    const aClosed = a.closedCanonicalPool ? 1 : 0;
    const bClosed = b.closedCanonicalPool ? 1 : 0;
    if (aClosed !== bClosed) return bClosed - aClosed;
    return b.knownAnswers.length - a.knownAnswers.length;
  });

  const unique: TowerQuestion[] = [];
  for (const q of sorted) {
    if (!isConceptuallyDuplicateQuestion(q, unique)) {
      unique.push(q);
    }
  }
  return unique;
}

function getClassicHydratedQuestionsForTopic(topicId: string): TowerQuestion[] {
  const topic = getTopicById(topicId);
  const topicName = topic?.name ?? topicId;
  const basePool = ALL_RAW_BANKS[topicId] ?? ALL_RAW_BANKS['cultura-general'];
  const upgrades = ALL_TRAP_UPGRADES[topicId] ?? [];
  const upgradedLevels = new Set(upgrades.map((u) => u.level));
  const mergedPool = [
    ...upgrades,
    ...basePool.filter((q) => !upgradedLevels.has(q.level)),
  ];
  return hydrateTowerQuestions(topicId, topicName, mergedPool);
}

const thematicPoolCache = new Map<string, TowerQuestion[]>();

/**
 * Read-only catalog of every curated question the server may legitimately see for a topic:
 * the thematic pool PLUS the classic hydrated tower bank. Used only to verify that reported
 * questions exist; it does not influence question selection.
 */
export function getCuratedQuestionCatalogForTopic(topicId: string): TowerQuestion[] {
  const byPrompt = new Map<string, TowerQuestion>();
  for (const q of getThematicQuestionPool(topicId)) {
    byPrompt.set(normalizeAnswerText(q.prompt), q);
  }
  for (const q of getClassicHydratedQuestionsForTopic(topicId)) {
    const key = normalizeAnswerText(q.prompt);
    if (!byPrompt.has(key)) byPrompt.set(key, q);
  }
  return Array.from(byPrompt.values());
}

/**
 * Returns the complete, conceptually deduplicated, difficulty-tagged thematic database pool
 * for a topic, combining expanded canon banks, closed-pool traps, deep Infinite Mode traps,
 * Kabloom trap upgrades, and base level questions without paraphrased duplicates.
 */
export function getThematicQuestionPool(topicId: string): TowerQuestion[] {
  const cached = thematicPoolCache.get(topicId);
  if (cached) {
    return [...cached];
  }

  const topic = getTopicById(topicId);
  const topicName = topic?.name ?? topicId;
  const basePool = ALL_RAW_BANKS[topicId] ?? ALL_RAW_BANKS['cultura-general'];
  const upgrades = ALL_TRAP_UPGRADES[topicId] ?? [];
  const expanded = ALL_EXPANDED_BANKS[topicId] ?? [];
  const expandedExtra = EXPANDED_CATEGORY_TRAPS_EXTRA[topicId] ?? [];
  const deepPool = INFINITE_DEEP_QUESTIONS[topicId] ?? [];
  const hydrated = hydrateTowerQuestions(topicId, topicName, [
    ...expanded,
    ...expandedExtra,
    ...deepPool,
    ...upgrades,
    ...basePool,
  ]);
  const deduped = deduplicateQuestions(hydrated);
  thematicPoolCache.set(topicId, deduped);
  return [...deduped];
}

/**
 * Selects a coherent 7-level tower of questions for any topic from the curated local bank
 * with zero repeated or conceptually duplicated prompts:
 * - Levels 1–6: varied progressive bait & tactical questions (preserving Bait -> Trap chains).
 * - Level 7: strictly non-general closed-pool trap (1–3 canonical answers), which Classic
 *   Mode also dynamically swaps once Floor 6 completes via selectPredictiveFloor7Question.
 */
export function buildLocalTowerQuestions(
  topicId: string,
  recentQuestionIds: string[] = []
): TowerQuestion[] {
  const hydrated = getClassicHydratedQuestionsForTopic(topicId);
  const thematicPool = getThematicQuestionPool(topicId);
  const recentSet = new Set(recentQuestionIds);
  const recentNormalized = new Set(
    recentQuestionIds.map((entry) => normalizeAnswerText(entry))
  );
  const selected: TowerQuestion[] = [];

  for (let level = 1; level <= TOTAL_TOWER_LEVELS; level += 1) {
    let candidates = hydrated.filter(
      (q) => q.level === level && !isConceptuallyDuplicateQuestion(q, selected)
    );

    // If the classic level slot duplicated an earlier level conceptually, substitute from
    // the full deduplicated thematic pool instead of repeating the same question!
    if (candidates.length === 0) {
      const minAnswers = level <= 4 ? 4 : 2;
      const earlyObviousIds = new Set(
        selected
          .filter((q) => q.level <= 3 && q.mostObviousCanonicalId)
          .map((q) => q.mostObviousCanonicalId)
      );
      const uniqueFromThematic = thematicPool.filter(
        (q) =>
          !isConceptuallyDuplicateQuestion(q, selected) &&
          q.knownAnswers.length >= minAnswers &&
          (level <= 6 ? q.closedCanonicalPool !== true : true)
      );
      if (level >= 5) {
        const trapAligned = uniqueFromThematic.filter(
          (q) =>
            q.mostObviousCanonicalId &&
            earlyObviousIds.has(q.mostObviousCanonicalId)
        );
        candidates =
          trapAligned.length > 0 ? trapAligned : uniqueFromThematic;
      } else {
        candidates = uniqueFromThematic;
      }
    }

    if (candidates.length === 0) {
      candidates = thematicPool.filter(
        (q) => !isConceptuallyDuplicateQuestion(q, selected)
      );
    }
    if (candidates.length === 0) {
      continue;
    }

    const unseen = candidates.filter(
      (q) =>
        !recentSet.has(q.id) &&
        !recentNormalized.has(normalizeAnswerText(q.prompt))
    );
    const pool = unseen.length > 0 ? unseen : candidates;
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    selected.push({
      ...chosen,
      level,
      difficulty: getDifficultyForLevel(level),
      difficultyTag:
        level <= 3 ? 'facil' : level <= 6 ? 'medio' : 'dificil',
      trapTier:
        level <= 3 ? 'bait' : level <= 6 ? 'tactical' : 'cornering',
    });
  }

  return selected;
}

/**
 * Returns 6 varied, progressive, non-repeating opening floors (Floors 1–6) immediately
 * from the curated local bank across all continuous modes (Infinite, Versus, Survival):
 * - Floors 1–3: broad 'facil' bait prompts (5+ valid answers) with retry rotation.
 * - Floors 4–6: tactical 'medio' prompts (4+ valid answers) that continue baiting key entities.
 * Floor 7 is then chosen dynamically from the local bank via selectPredictiveFloor7Question
 * based on the exact answers the players spent on Floors 1–6, and AI generation starts at Floor 8+.
 */
export function buildInfiniteSeedQuestions(
  topicId: string,
  recentQuestionIds: string[] = []
): {
  seedQuestions: TowerQuestion[];
  reserveLocalQuestions: TowerQuestion[];
} {
  const fullPool = getThematicQuestionPool(topicId);
  const recentSet = new Set(recentQuestionIds);
  const recentPrompts = recentQuestionIds.filter(Boolean);
  const uniquePool = deduplicateQuestions(fullPool);

  const isRecentlySeen = (q: TowerQuestion): boolean =>
    recentSet.has(q.id) || isNearDuplicatePrompt(q.prompt, recentPrompts);

  // Exclude closed-pool Floor 7/11+ traps from Floors 1–6 seeds so they stay fresh for Floor 7+!
  const nonClosedPool = uniquePool.filter((q) => q.closedCanonicalPool !== true);

  // --- Floors 1–3: broad 'facil' bait questions ---
  const easyCount = Math.min(3, INFINITE_SEED_FLOORS);
  const broadEasyPool = nonClosedPool.filter(
    (q) => q.difficultyTag === 'facil' && q.knownAnswers.length >= 5
  );
  const broadAccessiblePool = nonClosedPool.filter(
    (q) =>
      (q.difficultyTag === 'facil' && q.knownAnswers.length >= 5) ||
      (q.difficultyTag === 'medio' && q.knownAnswers.length >= 6)
  );

  let openingPool =
    broadEasyPool.length >= easyCount * 2
      ? broadEasyPool
      : broadAccessiblePool.length >= easyCount * 2
        ? broadAccessiblePool
        : nonClosedPool.filter(
            (q) => q.difficultyTag !== 'extremo' && q.knownAnswers.length >= 5
          );
  if (openingPool.length < easyCount) {
    openingPool = nonClosedPool.filter((q) => q.knownAnswers.length >= 4);
  }
  if (openingPool.length < easyCount) {
    openingPool = uniquePool;
  }

  const pickedEarly: TowerQuestion[] = [];
  const usedObviousIds = new Set<string>();

  const tryPick = (
    target: TowerQuestion[],
    limit: number,
    list: TowerQuestion[],
    alreadyChosen: TowerQuestion[],
    enforceDistinctObvious: boolean
  ) => {
    for (const candidate of list) {
      if (target.length >= limit) break;
      const allChosen = [...alreadyChosen, ...target];
      if (isConceptuallyDuplicateQuestion(candidate, allChosen)) {
        continue;
      }
      if (
        enforceDistinctObvious &&
        candidate.mostObviousCanonicalId &&
        usedObviousIds.has(candidate.mostObviousCanonicalId)
      ) {
        continue;
      }
      target.push(candidate);
      if (candidate.mostObviousCanonicalId) {
        usedObviousIds.add(candidate.mostObviousCanonicalId);
      }
    }
  };

  const unseenEasy = shuffleArray(
    openingPool.filter((q) => !isRecentlySeen(q) && q.difficultyTag === 'facil')
  );
  const unseenOpenOther = shuffleArray(
    openingPool.filter((q) => !isRecentlySeen(q) && q.difficultyTag !== 'facil')
  );
  const seenEasy = shuffleArray(
    openingPool.filter((q) => isRecentlySeen(q) && q.difficultyTag === 'facil')
  );
  const seenOpenOther = shuffleArray(
    openingPool.filter((q) => isRecentlySeen(q) && q.difficultyTag !== 'facil')
  );

  tryPick(pickedEarly, easyCount, unseenEasy, [], true);
  tryPick(pickedEarly, easyCount, unseenOpenOther, [], true);
  tryPick(pickedEarly, easyCount, unseenEasy, [], false);
  tryPick(pickedEarly, easyCount, unseenOpenOther, [], false);
  tryPick(pickedEarly, easyCount, seenEasy, [], true);
  tryPick(pickedEarly, easyCount, seenOpenOther, [], true);
  tryPick(pickedEarly, easyCount, seenEasy, [], false);
  tryPick(pickedEarly, easyCount, seenOpenOther, [], false);

  pickedEarly.sort((a, b) => {
    const aEasy = a.difficultyTag === 'facil' ? 0 : 1;
    const bEasy = b.difficultyTag === 'facil' ? 0 : 1;
    if (aEasy !== bEasy) return aEasy - bEasy;
    return b.knownAnswers.length - a.knownAnswers.length;
  });

  // --- Floors 4–6: tactical 'medio' questions (never extreme, never closed-pool Floor 7/11 traps) ---
  const midCount = Math.max(0, INFINITE_SEED_FLOORS - pickedEarly.length);
  const pickedMid: TowerQuestion[] = [];

  if (midCount > 0) {
    let tacticalPool = nonClosedPool.filter(
      (q) =>
        q.difficultyTag !== 'extremo' &&
        q.knownAnswers.length >= 4 &&
        !isConceptuallyDuplicateQuestion(q, pickedEarly)
    );
    if (tacticalPool.length < midCount) {
      tacticalPool = nonClosedPool.filter(
        (q) =>
          q.knownAnswers.length >= 3 &&
          !isConceptuallyDuplicateQuestion(q, pickedEarly)
      );
    }
    if (tacticalPool.length < midCount) {
      tacticalPool = uniquePool.filter(
        (q) => !isConceptuallyDuplicateQuestion(q, pickedEarly)
      );
    }

    const unseenMid = shuffleArray(
      tacticalPool.filter((q) => !isRecentlySeen(q) && q.difficultyTag === 'medio')
    );
    const unseenMidOther = shuffleArray(
      tacticalPool.filter((q) => !isRecentlySeen(q) && q.difficultyTag !== 'medio')
    );
    const seenMid = shuffleArray(
      tacticalPool.filter((q) => isRecentlySeen(q) && q.difficultyTag === 'medio')
    );
    const seenMidOther = shuffleArray(
      tacticalPool.filter((q) => isRecentlySeen(q) && q.difficultyTag !== 'medio')
    );

    tryPick(pickedMid, midCount, unseenMid, pickedEarly, false);
    tryPick(pickedMid, midCount, unseenMidOther, pickedEarly, false);
    tryPick(pickedMid, midCount, seenMid, pickedEarly, false);
    tryPick(pickedMid, midCount, seenMidOther, pickedEarly, false);

    pickedMid.sort((a, b) => b.knownAnswers.length - a.knownAnswers.length);
  }

  const combined = [...pickedEarly, ...pickedMid].slice(0, INFINITE_SEED_FLOORS);
  const stamp = Date.now();
  const seedQuestions = combined.map((q, idx) => {
    const level = idx + 1;
    return {
      ...q,
      id: `${topicId}-inf-seed-${level}-${stamp}-${Math.floor(Math.random() * 1000)}`,
      level,
      difficulty: getDifficultyForLevel(level),
      difficultyTag: (level <= 3 ? 'facil' : 'medio') as 'facil' | 'medio',
      trapTier: (level <= 3 ? 'bait' : 'tactical') as 'bait' | 'tactical',
      trapSourceLevel: undefined,
    };
  });

  const reserveLocalQuestions = uniquePool.filter(
    (q) => !isConceptuallyDuplicateQuestion(q, seedQuestions)
  );

  return { seedQuestions, reserveLocalQuestions };
}

/**
 * Dynamically selects Floor 7 from the curated local bank using the real answers
 * players spent on Floors 1–6:
 * - Strictly non-general prompt.
 * - Strictly 1 to 3 valid UNUSED canonical answers remaining (excluding usedAnswers).
 * - Actively predicts & traps answers already spent by the player on Floors 1–6.
 */
export function selectPredictiveFloor7Question(params: {
  topicId: string;
  usedAnswers: UsedAnswerRecord[];
  askedPrompts: string[];
  askedQuestions?: Array<Pick<TowerQuestion, 'prompt' | 'knownAnswers'>>;
  alreadyTargetedIds?: string[];
}): TowerQuestion {
  const databasePool = getThematicQuestionPool(params.topicId);
  const selected = selectThematicDatabaseQuestion({
    topicId: params.topicId,
    targetFloor: LOCAL_BANK_MAX_FLOOR,
    databasePool,
    usedAnswers: params.usedAnswers,
    askedPrompts: params.askedPrompts,
    askedQuestions: params.askedQuestions,
    alreadyTargetedIds: params.alreadyTargetedIds,
  });

  return {
    ...selected,
    id: `${params.topicId}-p7-pred-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    level: LOCAL_BANK_MAX_FLOOR,
    difficulty: getDifficultyForLevel(LOCAL_BANK_MAX_FLOOR),
    difficultyTag: 'dificil',
    trapTier: 'cornering',
  };
}

/**
 * Selects the best unasked, specific, non-numeric question from the difficulty-tagged
 * thematic database using the player's analyzed answer history.
 */
export function buildInfiniteLocalFallbackQuestion(params: {
  topicId: string;
  targetLevel: number;
  usedAnswers: UsedAnswerRecord[];
  askedPrompts: string[];
  askedQuestions?: Array<Pick<TowerQuestion, 'prompt' | 'knownAnswers'>>;
  alreadyTargetedIds?: string[];
}): TowerQuestion {
  const databasePool = getThematicQuestionPool(params.topicId);
  return selectThematicDatabaseQuestion({
    topicId: params.topicId,
    targetFloor: params.targetLevel,
    databasePool,
    usedAnswers: params.usedAnswers,
    askedPrompts: params.askedPrompts,
    askedQuestions: params.askedQuestions,
    alreadyTargetedIds: params.alreadyTargetedIds,
  });
}

/**
 * Merges incoming prefetched/AI questions into an existing match queue while strictly
 * preventing duplicate levels, duplicate wording, or conceptually identical answer pools.
 * Any colliding incoming slot is transparently replaced with a fresh unique local fallback.
 */
export function mergeUniqueUpcomingQuestions(params: {
  existing: TowerQuestion[];
  incoming: TowerQuestion[];
  topicId: string;
  usedAnswers: UsedAnswerRecord[];
}): TowerQuestion[] {
  const { existing, incoming, topicId, usedAnswers } = params;
  if (incoming.length === 0) return existing;

  const merged = [...existing];
  const existingLevels = new Set(merged.map((q) => q.level));
  let changed = false;

  for (const candidate of incoming) {
    if (existingLevels.has(candidate.level)) continue;
    existingLevels.add(candidate.level);
    changed = true;

    if (!isConceptuallyDuplicateQuestion(candidate, merged)) {
      merged.push(candidate);
      continue;
    }

    const askedPrompts = merged.map((q) => q.prompt);
    const alreadyTargetedIds = merged
      .filter((q) => q.level >= 7 && q.mostObviousCanonicalId)
      .map((q) => q.mostObviousCanonicalId);
    const replacement =
      candidate.level === LOCAL_BANK_MAX_FLOOR
        ? selectPredictiveFloor7Question({
            topicId,
            usedAnswers,
            askedPrompts,
            askedQuestions: merged,
            alreadyTargetedIds,
          })
        : buildInfiniteLocalFallbackQuestion({
            topicId,
            targetLevel: candidate.level,
            usedAnswers,
            askedPrompts,
            askedQuestions: merged,
            alreadyTargetedIds,
          });
    merged.push(replacement);
  }

  if (!changed) return existing;
  return merged.sort((a, b) => a.level - b.level);
}

export function getRegisteredBankTopicIds(): string[] {
  return Object.keys(ALL_RAW_BANKS);
}

