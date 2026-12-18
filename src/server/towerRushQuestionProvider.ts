import crypto from 'node:crypto';
import {
  isConceptuallyDuplicateQuestion,
  validateInfinitePromptQuality,
} from '../game/infiniteEngine.ts';
import {
  normalizeAnswerText,
  resolveEquivalentCanonicalId,
} from '../game/matcher.ts';
import {
  buildInfiniteSeedQuestions,
  buildLocalTowerQuestions,
  getThematicQuestionPool,
} from '../game/questionBank.ts';
import type { TowerRushTowerFloors, VersusQuestionPublic } from '../game/roomTypes.ts';
import { getDifficultyForLevel, getInfiniteTrapTier } from '../game/scoring.ts';
import type { KnownAnswer, TowerQuestion } from '../game/types.ts';
import type { AiQuestionBankIndex } from './aiQuestionBankService.ts';
import { resolveCuratedEntityForTopic } from './answerLearningService.ts';
import { generateInfiniteNextQuestionsWithAI } from './geminiService.ts';
import { toPublicVersusQuestion } from './versusQuestionProvider.ts';

export interface TowerRushPreparedQuestion {
  readonly floor: number;
  readonly opaqueQuestionId: string;
  readonly question: TowerQuestion;
  readonly allowedCanonicalIds: ReadonlySet<string>;
  readonly allowedEntitiesById: ReadonlyMap<string, KnownAnswer>;
}

export type ClosedUniverseBuildResult =
  | {
      ok: true;
      allowedCanonicalIds: Set<string>;
      allowedEntitiesById: Map<string, KnownAnswer>;
      sanitizedQuestion: TowerQuestion;
    }
  | {
      ok: false;
      reason:
        | 'NO_VERIFIABLE_ENTITIES'
        | 'CANONICAL_ID_COLLISION'
        | 'INVALID_ENTITY';
    };

export interface PrepareTowerRushSequenceOptions {
  topicId: string;
  totalFloors: TowerRushTowerFloors;
  recentPrompts?: readonly string[];
  useAi?: boolean;
  aiQuestionBankIndex?: AiQuestionBankIndex;
  generateInfiniteNext?: typeof generateInfiniteNextQuestionsWithAI;
  localPoolOverride?: readonly TowerQuestion[];
  aiTimeoutMs?: number;
}

export type PrepareTowerRushSequenceResult =
  | {
      ok: true;
      questions: readonly TowerRushPreparedQuestion[];
    }
  | {
      ok: false;
      code: 'INSUFFICIENT_QUESTIONS';
      message: string;
    };

export function toPublicTowerRushQuestion(
  prepared: TowerRushPreparedQuestion
): VersusQuestionPublic {
  return toPublicVersusQuestion(prepared.question, prepared.opaqueQuestionId);
}

/**
 * Builds the closed, normalized canonical entity universe for a candidate question.
 * - Rejects questions without verifiable canonical entities.
 * - Rejects questions where two distinct entities normalize to the same canonicalId
 *   instead of merging them silently.
 * - For legacy questions without `knownAnswers`, resolves `obviousAnswers` strictly
 *   against the curated topic catalog (never fabricates slugs from free text).
 */
export function buildClosedEntityUniverse(
  question: TowerQuestion
): ClosedUniverseBuildResult {
  const allowedCanonicalIds = new Set<string>();
  const allowedEntitiesById = new Map<string, KnownAnswer>();
  const rawCanonicalIdByNormalized = new Map<string, string>();

  if (question.knownAnswers.length > 0) {
    for (const ka of question.knownAnswers) {
      const rawId = typeof ka.canonicalId === 'string' ? ka.canonicalId.trim() : '';
      const rawName =
        typeof ka.canonicalName === 'string' ? ka.canonicalName.trim() : '';
      if (!rawId || !rawName) {
        return { ok: false, reason: 'INVALID_ENTITY' };
      }

      const normalizedId = resolveEquivalentCanonicalId(rawId);
      if (!normalizedId) {
        return { ok: false, reason: 'INVALID_ENTITY' };
      }

      const existing = allowedEntitiesById.get(normalizedId);
      if (existing) {
        const prevRawId = rawCanonicalIdByNormalized.get(normalizedId);
        const sameName =
          normalizeAnswerText(existing.canonicalName) ===
          normalizeAnswerText(rawName);
        if (prevRawId !== rawId || !sameName) {
          return { ok: false, reason: 'CANONICAL_ID_COLLISION' };
        }
        continue;
      }

      rawCanonicalIdByNormalized.set(normalizedId, rawId);
      allowedCanonicalIds.add(normalizedId);
      allowedEntitiesById.set(normalizedId, {
        canonicalId: normalizedId,
        canonicalName: rawName,
        aliases: Array.isArray(ka.aliases)
          ? ka.aliases.map((a) => a.trim()).filter(Boolean)
          : [],
      });
    }
  } else if (question.obviousAnswers.length > 0) {
    const emptyKnownQuestion: TowerQuestion = { ...question, knownAnswers: [] };
    for (const rawAns of question.obviousAnswers) {
      const ans = typeof rawAns === 'string' ? rawAns.trim() : '';
      if (!ans) continue;

      const resolved = resolveCuratedEntityForTopic(
        question.topicId,
        emptyKnownQuestion,
        ans
      );
      if (resolved.status !== 'resolved') {
        continue;
      }

      const normalizedId = resolveEquivalentCanonicalId(resolved.canonicalId);
      if (!normalizedId) continue;

      const existing = allowedEntitiesById.get(normalizedId);
      if (existing) {
        const sameName =
          normalizeAnswerText(existing.canonicalName) ===
          normalizeAnswerText(resolved.canonicalName);
        if (!sameName) {
          return { ok: false, reason: 'CANONICAL_ID_COLLISION' };
        }
        if (
          !existing.aliases.some(
            (a) => normalizeAnswerText(a) === normalizeAnswerText(ans)
          ) &&
          normalizeAnswerText(existing.canonicalName) !== normalizeAnswerText(ans)
        ) {
          existing.aliases.push(ans);
        }
        continue;
      }

      rawCanonicalIdByNormalized.set(normalizedId, resolved.canonicalId);
      allowedCanonicalIds.add(normalizedId);
      allowedEntitiesById.set(normalizedId, {
        canonicalId: normalizedId,
        canonicalName: resolved.canonicalName,
        aliases:
          normalizeAnswerText(resolved.canonicalName) !== normalizeAnswerText(ans)
            ? [ans]
            : [],
      });
    }
  }

  if (allowedCanonicalIds.size === 0) {
    return { ok: false, reason: 'NO_VERIFIABLE_ENTITIES' };
  }

  const sanitizedQuestion: TowerQuestion = {
    ...question,
    knownAnswers: Array.from(allowedEntitiesById.values()),
  };

  return {
    ok: true,
    allowedCanonicalIds,
    allowedEntitiesById,
    sanitizedQuestion,
  };
}

/**
 * Computes the maximum bipartite matching size M_k between prior floors
 * (0 .. previousSets.length - 1) and the candidate floor's `currentSet` (S_k),
 * where an edge (j, c) exists iff c ∈ S_j ∩ S_k.
 */
export function computeMaxBipartiteMatching(
  previousSets: ReadonlyArray<ReadonlySet<string>>,
  currentSet: ReadonlySet<string>
): number {
  if (previousSets.length === 0 || currentSet.size === 0) {
    return 0;
  }

  const adj: string[][] = previousSets.map((prevSet) => {
    const edges: string[] = [];
    for (const id of currentSet) {
      if (prevSet.has(id)) {
        edges.push(id);
      }
    }
    return edges;
  });

  const matchRightToLeft = new Map<string, number>();

  const tryAugment = (leftIdx: number, visited: Set<string>): boolean => {
    for (const rightId of adj[leftIdx]) {
      if (visited.has(rightId)) continue;
      visited.add(rightId);

      const pairedLeft = matchRightToLeft.get(rightId);
      if (pairedLeft === undefined || tryAugment(pairedLeft, visited)) {
        matchRightToLeft.set(rightId, leftIdx);
        return true;
      }
    }
    return false;
  };

  let matching = 0;
  for (let leftIdx = 0; leftIdx < adj.length; leftIdx += 1) {
    if (adj[leftIdx].length === 0) continue;
    if (tryAugment(leftIdx, new Set<string>())) {
      matching += 1;
      if (matching >= currentSet.size) {
        return matching;
      }
    }
  }

  return matching;
}

/**
 * Verifies Hall's anti-exhaustion invariant M_k < |S_k| across every floor k = 0..N-1.
 */
export function isSequenceFeasibleForHall(
  sets: ReadonlyArray<ReadonlySet<string>>
): boolean {
  for (let k = 0; k < sets.length; k += 1) {
    const sK = sets[k];
    if (sK.size === 0) return false;
    const mK = computeMaxBipartiteMatching(sets.slice(0, k), sK);
    if (mK >= sK.size) return false;
  }
  return true;
}

function getFloorDifficultyPreferenceScore(
  q: TowerQuestion,
  floor: number,
  entityCount: number
): number {
  if (floor <= 3) {
    const tagBonus = q.difficultyTag === 'facil' ? 40 : q.difficultyTag === 'medio' ? 15 : 0;
    return tagBonus + Math.min(20, entityCount * 2);
  }
  if (floor <= 6) {
    const tagBonus = q.difficultyTag === 'medio' ? 40 : q.difficultyTag === 'facil' ? 15 : 10;
    return tagBonus + Math.min(15, entityCount);
  }
  const tagBonus = q.difficultyTag === 'dificil' ? 40 : q.difficultyTag === 'medio' ? 20 : 0;
  const closedBonus = q.closedCanonicalPool ? 10 : 0;
  return tagBonus + closedBonus + Math.min(12, entityCount);
}

function tryPrepareCandidate(params: {
  candidate: TowerQuestion;
  floor: number;
  selected: readonly TowerRushPreparedQuestion[];
  enforcePromptQuality: boolean;
}): TowerRushPreparedQuestion | null {
  const { candidate, floor, selected, enforcePromptQuality } = params;
  const selectedQuestions = selected.map((s) => s.question);
  const selectedPrompts = selectedQuestions.map((q) => q.prompt);

  if (enforcePromptQuality) {
    const quality = validateInfinitePromptQuality(
      candidate.prompt,
      selectedPrompts,
      floor
    );
    if (!quality.ok) {
      return null;
    }
  } else {
    const normPrompt = normalizeAnswerText(candidate.prompt);
    if (!normPrompt || normPrompt.length < 10) return null;
    if (selectedPrompts.some((p) => normalizeAnswerText(p) === normPrompt)) {
      return null;
    }
  }

  if (
    selectedQuestions.length > 0 &&
    isConceptuallyDuplicateQuestion(candidate, selectedQuestions)
  ) {
    return null;
  }

  const universe = buildClosedEntityUniverse(candidate);
  if (!universe.ok) {
    return null;
  }

  const previousSets = selected.map((s) => s.allowedCanonicalIds);
  const mK = computeMaxBipartiteMatching(previousSets, universe.allowedCanonicalIds);
  if (mK >= universe.allowedCanonicalIds.size) {
    return null;
  }

  const normalizedQuestion: TowerQuestion = {
    ...universe.sanitizedQuestion,
    level: floor,
    difficulty: getDifficultyForLevel(floor),
    difficultyTag:
      floor <= 3 ? 'facil' : floor <= 6 ? 'medio' : 'dificil',
    trapTier: getInfiniteTrapTier(floor),
  };

  return {
    floor,
    opaqueQuestionId: `trq_${crypto.randomBytes(6).toString('hex')}`,
    question: normalizedQuestion,
    allowedCanonicalIds: universe.allowedCanonicalIds,
    allowedEntitiesById: universe.allowedEntitiesById,
  };
}

function fillSequenceFromCandidates(params: {
  selected: TowerRushPreparedQuestion[];
  totalFloors: TowerRushTowerFloors;
  candidates: readonly TowerQuestion[];
  recentPromptSet: ReadonlySet<string>;
  respectRecent: boolean;
  enforcePromptQuality: boolean;
}): void {
  const {
    selected,
    totalFloors,
    candidates,
    recentPromptSet,
    respectRecent,
    enforcePromptQuality,
  } = params;

  while (selected.length < totalFloors) {
    const floor = selected.length + 1;
    let bestPrepared: TowerRushPreparedQuestion | null = null;
    let bestScore = -1;

    for (const candidate of candidates) {
      if (respectRecent && recentPromptSet.has(normalizeAnswerText(candidate.prompt))) {
        continue;
      }
      const prepared = tryPrepareCandidate({
        candidate,
        floor,
        selected,
        enforcePromptQuality,
      });
      if (!prepared) continue;

      const score =
        getFloorDifficultyPreferenceScore(
          candidate,
          floor,
          prepared.allowedCanonicalIds.size
        ) + Math.random() * 6;
      if (score > bestScore) {
        bestScore = score;
        bestPrepared = prepared;
      }
    }

    if (!bestPrepared) {
      break;
    }
    selected.push(bestPrepared);
  }
}

async function generatePreMatchAiCandidates(params: {
  topicId: string;
  startFloor: number;
  neededCount: number;
  askedPrompts: string[];
  generateInfiniteNext: typeof generateInfiniteNextQuestionsWithAI;
  timeoutMs: number;
}): Promise<TowerQuestion[]> {
  const timeoutPromise = new Promise<TowerQuestion[]>((resolve) => {
    const timer = setTimeout(() => resolve([]), params.timeoutMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  });

  const aiPromise = params
    .generateInfiniteNext({
      topicId: params.topicId,
      startLevel: params.startFloor,
      count: Math.max(2, params.neededCount),
      usedAnswers: [],
      askedPrompts: params.askedPrompts,
      alreadyTargetedIds: [],
      useAiGeneration: true,
    })
    .then((res) => res.questions ?? [])
    .catch(() => [] as TowerQuestion[]);

  return Promise.race([aiPromise, timeoutPromise]);
}

/**
 * Prepares and freezes the immutable 7- or 10-floor question sequence BEFORE intro starts.
 * Priority:
 * 1. Curated local bank
 * 2. AiQuestionBankIndex (persisted bank in memory)
 * 3. Pre-match Gemini generation (only if needed & enabled, never mid-race)
 * 4. Deterministic local fallback (relaxing recentPrompts while preserving Hall feasibility)
 */
export async function prepareTowerRushSequence(
  options: PrepareTowerRushSequenceOptions
): Promise<PrepareTowerRushSequenceResult> {
  const {
    topicId,
    totalFloors,
    recentPrompts = [],
    useAi = false,
    aiQuestionBankIndex,
    generateInfiniteNext = generateInfiniteNextQuestionsWithAI,
    localPoolOverride,
    aiTimeoutMs = 6_000,
  } = options;

  const recentList = [...recentPrompts];
  const recentPromptSet = new Set(recentList.map((p) => normalizeAnswerText(p)));
  const selected: TowerRushPreparedQuestion[] = [];

  // 1. Curated local bank (ordered by classic/infinite seeds first, then full thematic pool)
  let curatedPool: TowerQuestion[];
  if (localPoolOverride) {
    curatedPool = [...localPoolOverride];
  } else {
    const classicSeed = buildLocalTowerQuestions(topicId, recentList);
    const infiniteSeed = buildInfiniteSeedQuestions(topicId, recentList);
    const thematicPool = getThematicQuestionPool(topicId);
    const seenIds = new Set<string>();
    curatedPool = [];
    for (const q of [
      ...classicSeed,
      ...infiniteSeed.seedQuestions,
      ...infiniteSeed.reserveLocalQuestions,
      ...thematicPool,
    ]) {
      const key = `${q.id}:${normalizeAnswerText(q.prompt)}`;
      if (seenIds.has(key)) continue;
      seenIds.add(key);
      curatedPool.push(q);
    }
  }

  fillSequenceFromCandidates({
    selected,
    totalFloors,
    candidates: curatedPool,
    recentPromptSet,
    respectRecent: true,
    enforcePromptQuality: true,
  });

  // 2. AiQuestionBankIndex (in-memory persisted bank, read-only)
  if (selected.length < totalFloors && aiQuestionBankIndex) {
    while (selected.length < totalFloors) {
      const floor = selected.length + 1;
      const picked = aiQuestionBankIndex.selectCompatibleQuestion({
        topicId,
        targetLevel: Math.max(8, floor),
        isSuddenDeath: false,
        usedAnswers: [],
        askedQuestions: selected.map((s) => s.question),
      });
      if (!picked) break;
      const prepared = tryPrepareCandidate({
        candidate: picked.question,
        floor,
        selected,
        enforcePromptQuality: true,
      });
      if (!prepared) break;
      selected.push(prepared);
    }
  }

  // 3. Optional pre-match Gemini generation ONLY if 1+2 didn't complete the tower
  if (selected.length < totalFloors && useAi) {
    const aiQuestions = await generatePreMatchAiCandidates({
      topicId,
      startFloor: selected.length + 1,
      neededCount: totalFloors - selected.length,
      askedPrompts: selected.map((s) => s.question.prompt),
      generateInfiniteNext,
      timeoutMs: aiTimeoutMs,
    });
    if (aiQuestions.length > 0) {
      fillSequenceFromCandidates({
        selected,
        totalFloors,
        candidates: aiQuestions,
        recentPromptSet,
        respectRecent: false,
        enforcePromptQuality: true,
      });
    }
  }

  // 4. Deterministic local fallback: relax recentPrompts (keep Hall & conceptual uniqueness strict!)
  if (selected.length < totalFloors) {
    fillSequenceFromCandidates({
      selected,
      totalFloors,
      candidates: curatedPool,
      recentPromptSet,
      respectRecent: false,
      enforcePromptQuality: true,
    });
  }

  // 4b. Deterministic bounded backtracking recovery: prioritize candidates that preserve
  // maximum Hall headroom (smallest matching / fewest consumed future answers) without ever
  // relaxing M_k < |S_k| or conceptual uniqueness.
  if (selected.length < totalFloors) {
    const withUniverse = curatedPool
      .map((q) => ({ q, u: buildClosedEntityUniverse(q) }))
      .filter(
        (item): item is { q: TowerQuestion; u: Extract<ClosedUniverseBuildResult, { ok: true }> } =>
          item.u.ok
      );

    // Order candidates so tight-pool questions sit in earlier floors (where fewer prior answers
    // exist) and broad-pool questions sit in later floors (where <= 9 prior answers can't exhaust them).
    const orderedForBacktrack = [...withUniverse].sort(
      (a, b) => a.u.allowedCanonicalIds.size - b.u.allowedCanonicalIds.size
    );

    const runBacktrack = (enforcePromptQuality: boolean): TowerRushPreparedQuestion[] | null => {
      let steps = 0;
      const maxSteps = 400;
      const dfs = (acc: TowerRushPreparedQuestion[]): TowerRushPreparedQuestion[] | null => {
        if (acc.length === totalFloors) return acc;
        if (steps >= maxSteps) return null;
        steps += 1;
        const floor = acc.length + 1;
        // Prefer candidates fitting the floor's size bracket, then any feasible candidate
        for (const item of orderedForBacktrack) {
          const prepared = tryPrepareCandidate({
            candidate: item.q,
            floor,
            selected: acc,
            enforcePromptQuality,
          });
          if (!prepared) continue;
          const res = dfs([...acc, prepared]);
          if (res) return res;
          if (steps >= maxSteps) return null;
        }
        return null;
      };
      return dfs([]);
    };

    const recovered = runBacktrack(true) ?? runBacktrack(false);
    if (recovered && recovered.length === totalFloors) {
      selected.splice(0, selected.length, ...recovered);
    }
  }

  if (
    selected.length !== totalFloors ||
    !isSequenceFeasibleForHall(selected.map((s) => s.allowedCanonicalIds))
  ) {
    return {
      ok: false,
      code: 'INSUFFICIENT_QUESTIONS',
      message:
        'No hay suficientes preguntas válidas disponibles para esta temática y longitud de torre.',
    };
  }

  return {
    ok: true,
    questions: Object.freeze(selected),
  };
}
