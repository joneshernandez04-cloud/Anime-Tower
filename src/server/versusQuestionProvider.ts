import crypto from 'node:crypto';
import {
  countUnusedEscapes,
  isConceptuallyDuplicateQuestion,
  selectThematicDatabaseQuestion,
  validateInfinitePromptQuality,
} from '../game/infiniteEngine.ts';
import { findUsedCollision } from '../game/matcher.ts';
import {
  buildInfiniteSeedQuestions,
  getThematicQuestionPool,
  selectPredictiveFloor7Question,
} from '../game/questionBank.ts';
import {
  getDifficultyForLevel,
  getInfiniteTrapTier,
  LOCAL_BANK_MAX_FLOOR,
} from '../game/scoring.ts';
import type { TowerQuestion, UsedAnswerRecord } from '../game/types.ts';
import type { VersusQuestionPublic } from '../game/roomTypes.ts';
import { generateInfiniteNextQuestionsWithAI } from './geminiService.ts';
import type { AiQuestionBankIndex } from './aiQuestionBankService.ts';

export interface VersusEscapeBounds {
  min: number;
  max: number | null;
}

/**
 * Definitive Versus Online difficulty distribution by floor:
 * - Floors 1–3: initial local bank (min 5)
 * - Floors 4–6: predictive progressive reduction (min 3 on F4, min 2 on F5–F6, trapping obvious answers)
 * - Floor 7: predictive closed-pool trap (1–3 unused canonical entities)
 * - Floors 8–9: Gemini / fallback (1–3 unused canonical entities)
 * - Floors 10–15: high difficulty (1–2 unused canonical entities)
 * - Floors 16+ or Sudden Death: extreme difficulty (strictly 1 unused canonical entity)
 */
export function getVersusEscapeBoundsForFloor(
  floor: number,
  isSuddenDeath: boolean
): VersusEscapeBounds {
  if (isSuddenDeath || floor >= 16) {
    return { min: 1, max: 1 };
  }
  if (floor >= 10) {
    return { min: 1, max: 2 };
  }
  if (floor >= 7) {
    return { min: 1, max: 3 };
  }
  if (floor >= 5) {
    return { min: 2, max: null };
  }
  if (floor === 4) {
    return { min: 3, max: null };
  }
  return { min: 5, max: null };
}

export function toPublicVersusQuestion(
  q: TowerQuestion,
  opaqueQuestionId: string
): VersusQuestionPublic {
  return {
    questionId: opaqueQuestionId,
    level: q.level,
    difficulty: q.difficulty ?? getDifficultyForLevel(q.level),
    prompt: q.prompt,
    trapTier: q.trapTier ?? getInfiniteTrapTier(q.level),
  };
}

/**
 * Counts remaining unsealed canonical answers on `question`, discounting
 * both `knownAnswers` (entities + aliases) and `obviousAnswers` when `knownAnswers` is empty.
 */
export function countRemainingValidAnswers(
  question: TowerQuestion,
  globalUsedAnswers: readonly UsedAnswerRecord[]
): number {
  const usedCopy = [...globalUsedAnswers];
  if (question.knownAnswers.length > 0) {
    return countUnusedEscapes(question.knownAnswers, usedCopy);
  }
  if (question.obviousAnswers.length > 0) {
    return question.obviousAnswers.filter(
      (ans) => findUsedCollision(ans, usedCopy) === null
    ).length;
  }
  return 0;
}

/**
 * Checks that at least one known canonical answer on `question` is NOT already
 * in `globalUsedAnswers` (discounting both canonical names and aliases).
 */
export function hasUnusedValidAnswer(
  question: TowerQuestion,
  globalUsedAnswers: readonly UsedAnswerRecord[]
): boolean {
  return countRemainingValidAnswers(question, globalUsedAnswers) >= 1;
}

/**
 * Server-side validation of a candidate question against:
 * 1. Prompt quality & floor specificity (`validateInfinitePromptQuality`)
 * 2. Conceptual uniqueness (`isConceptuallyDuplicateQuestion`)
 * 3. Unsealed canonical entities >= 1 (never impossible)
 * 4. Floor difficulty bounds (`min` and `max`)
 */
export function validateVersusQuestionForFloor(params: {
  question: TowerQuestion;
  floor: number;
  isSuddenDeath: boolean;
  globalUsedAnswers: readonly UsedAnswerRecord[];
  askedQuestions: ReadonlyArray<Pick<TowerQuestion, 'prompt' | 'knownAnswers'>>;
  strictMaxBound?: boolean;
  strictMinBound?: boolean;
}): { ok: boolean; unusedCount: number; reason?: string } {
  const {
    question,
    floor,
    isSuddenDeath,
    globalUsedAnswers,
    askedQuestions,
    strictMaxBound = true,
    strictMinBound = true,
  } = params;

  const askedPrompts = askedQuestions.map((q) => q.prompt);
  const quality = validateInfinitePromptQuality(
    question.prompt,
    askedPrompts,
    floor
  );
  if (!quality.ok) {
    return { ok: false, unusedCount: 0, reason: 'PROMPT_QUALITY_FAILED' };
  }

  if (
    askedQuestions.length > 0 &&
    isConceptuallyDuplicateQuestion(question, [...askedQuestions])
  ) {
    return { ok: false, unusedCount: 0, reason: 'CONCEPTUAL_DUPLICATE' };
  }

  const unusedCount = countRemainingValidAnswers(question, globalUsedAnswers);
  if (unusedCount < 1) {
    return { ok: false, unusedCount, reason: 'NO_UNUSED_ANSWERS' };
  }

  const bounds = getVersusEscapeBoundsForFloor(floor, isSuddenDeath);
  if (strictMinBound && unusedCount < bounds.min) {
    return { ok: false, unusedCount, reason: 'BELOW_MIN_ESCAPES' };
  }
  if (strictMaxBound && bounds.max !== null && unusedCount > bounds.max) {
    return { ok: false, unusedCount, reason: 'EXCEEDS_MAX_ESCAPES' };
  }

  return { ok: true, unusedCount };
}

export function getReferenceAnswersForReveal(
  question: TowerQuestion,
  globalUsedAnswers: readonly UsedAnswerRecord[]
): string[] {
  const usedCopy = [...globalUsedAnswers];
  const unused = question.knownAnswers
    .filter((k) => countUnusedEscapes([k], usedCopy) >= 1)
    .map((k) => k.canonicalName)
    .slice(0, 4);
  if (unused.length > 0) return unused;
  return question.obviousAnswers
    .filter((ans) => findUsedCollision(ans, usedCopy) === null)
    .slice(0, 4);
}

export interface VersusQuestionQueueOptions {
  topicId: string;
  useAi?: boolean;
  recentPrompts?: string[];
  generateInfiniteNext?: typeof generateInfiniteNextQuestionsWithAI;
  aiQuestionBankIndex?: AiQuestionBankIndex;
  onAiBankQuestionServed?: (info: { topicId: string; questionKey: string }) => void;
  /**
   * Optional frozen question packet shared by all matches of a tournament round.
   * Each instance receives a defensive deep clone and maintains its own cursor.
   */
  preloadedQuestions?: readonly TowerQuestion[];
  /**
   * Optional deterministic seed for a tournament round. When set, every match in
   * that round receives the exact same Sudden Death fallback sequence with an
   * independent cursor and zero redundant per-table Gemini calls.
   */
  tournamentRoundSeed?: string;
}

function createSeededPrng(seedText: string): () => number {
  const hash = crypto.createHash('sha256').update(seedText, 'utf8').digest();
  let state = hash.readUInt32LE(0);
  // Mulberry32 deterministic 32-bit PRNG (never uses Math.random()).
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function cloneQuestion(q: TowerQuestion): TowerQuestion {
  return structuredClone(q);
}

/**
 * Shared per-match open-text question provider for Versus Online.
 * Mirrors Infinite Mode's predictive & difficulty system while operating on
 * the match's global sealed `globalUsedAnswers`:
 * - Floors 1–3: initial local seed
 * - Floors 4–7: dynamic predictive selection using `mostObviousCanonicalId` & `globalUsedAnswers`
 * - Floors 8–9: AI prefetch / local fallback (max 3 unused canonical entities)
 * - Floors 10–15: AI prefetch / local fallback (1–2 unused canonical entities)
 * - Floors 16+ / Sudden Death: AI prefetch / local fallback (max 1 unused canonical entity)
 * Revalidates upcoming queued questions after every round reveal.
 */
export class VersusInfiniteQuestionQueue {
  private readonly topicId: string;
  private readonly useAi: boolean;
  private readonly generateInfiniteNext: typeof generateInfiniteNextQuestionsWithAI;
  private readonly aiQuestionBankIndex?: AiQuestionBankIndex;
  private readonly onAiBankQuestionServed?: (info: {
    topicId: string;
    questionKey: string;
  }) => void;
  private seedFloor1To3: TowerQuestion[] = [];
  private preloadedQuestions: TowerQuestion[] = [];
  private preloadedCursor = 0;
  private tournamentRoundSeed: string | null = null;
  private deterministicSuddenDeathPool: TowerQuestion[] = [];
  private suddenDeathCursor = 0;
  private upcomingQueue: TowerQuestion[] = [];
  private askedQuestionsHistory: TowerQuestion[] = [];
  private recentPrompts: string[];
  private latestGlobalUsedAnswers: UsedAnswerRecord[] = [];
  private latestFloor = 1;
  private latestIsSuddenDeath = false;
  private prefetchingFromFloor: number | null = null;
  private disposed = false;

  constructor(options: VersusQuestionQueueOptions) {
    this.topicId = options.topicId;
    this.useAi = options.useAi !== false;
    this.recentPrompts = [...(options.recentPrompts ?? [])];
    this.generateInfiniteNext =
      options.generateInfiniteNext ?? generateInfiniteNextQuestionsWithAI;
    this.aiQuestionBankIndex = options.aiQuestionBankIndex;
    this.onAiBankQuestionServed = options.onAiBankQuestionServed;
    this.tournamentRoundSeed =
      typeof options.tournamentRoundSeed === 'string' &&
      options.tournamentRoundSeed.trim().length > 0
        ? options.tournamentRoundSeed.trim()
        : null;

    if (options.preloadedQuestions && options.preloadedQuestions.length > 0) {
      this.preloadedQuestions = options.preloadedQuestions.map(cloneQuestion);
      this.seedFloor1To3 = this.preloadedQuestions.slice(0, 3).map(cloneQuestion);
      this.recentPrompts = [
        ...this.recentPrompts,
        ...this.seedFloor1To3.map((q) => q.prompt),
      ].slice(-24);
    } else {
      const { seedQuestions } = buildInfiniteSeedQuestions(
        this.topicId,
        this.recentPrompts
      );
      this.seedFloor1To3 = seedQuestions.filter((q) => q.level <= 3);
      this.recentPrompts = [
        ...this.recentPrompts,
        ...this.seedFloor1To3.map((q) => q.prompt),
      ].slice(-24);
    }

    if (this.tournamentRoundSeed) {
      const rng = createSeededPrng(`${this.tournamentRoundSeed}:${this.topicId}:sd`);
      const pool = getThematicQuestionPool(this.topicId);
      const sourcePool =
        pool.length > 0
          ? pool
          : this.preloadedQuestions.length > 0
            ? this.preloadedQuestions
            : this.seedFloor1To3;
      this.deterministicSuddenDeathPool = seededShuffle(sourcePool, rng).map(
        cloneQuestion
      );
    }
  }

  public dispose(): void {
    this.disposed = true;
  }

  public getRecentPrompts(): string[] {
    return [...this.recentPrompts];
  }

  public getUpcomingQueueLength(): number {
    return this.upcomingQueue.length;
  }

  /**
   * Revalidates all queued upcoming questions against the latest `globalUsedAnswers`
   * after a round reveal, discarding any question that became impossible (0 unused),
   * below the current floor, or out of its floor/Sudden-Death difficulty bounds.
   */
  public revalidateAfterReveal(
    nextFloor: number,
    globalUsedAnswers: readonly UsedAnswerRecord[],
    isSuddenDeath = false
  ): void {
    if (this.disposed) return;

    this.latestFloor = nextFloor;
    this.latestIsSuddenDeath = isSuddenDeath;
    this.latestGlobalUsedAnswers = [...globalUsedAnswers];

    this.upcomingQueue = this.upcomingQueue.filter((q) => {
      if (!isSuddenDeath && q.level < nextFloor) return false;
      const effectiveSD = isSuddenDeath || q.level >= 16;
      const check = validateVersusQuestionForFloor({
        question: q,
        floor: effectiveSD ? Math.max(16, q.level) : q.level,
        isSuddenDeath: effectiveSD,
        globalUsedAnswers: this.latestGlobalUsedAnswers,
        askedQuestions: this.askedQuestionsHistory,
        strictMaxBound: true,
        strictMinBound: true,
      });
      return check.ok;
    });
  }

  /**
   * Synchronously selects a shared `TowerQuestion` for the given floor (or
   * maximum-difficulty Sudden Death floor) ensuring server-validated bounds and
   * at least one unsealed canonical answer against `globalUsedAnswers`.
   */
  public getQuestionForRound(params: {
    floor: number;
    isSuddenDeath: boolean;
    globalUsedAnswers: readonly UsedAnswerRecord[];
    askedPromptsInMatch: readonly string[];
  }): { question: TowerQuestion; opaqueQuestionId: string } {
    this.latestFloor = params.floor;
    this.latestIsSuddenDeath = params.isSuddenDeath;
    this.latestGlobalUsedAnswers = [...params.globalUsedAnswers];

    const targetLevel = params.isSuddenDeath
      ? Math.max(16, params.floor)
      : params.floor;

    const alreadyTargetedIds = this.askedQuestionsHistory
      .filter((q) => Boolean(q.mostObviousCanonicalId))
      .map((q) => q.mostObviousCanonicalId);

    let candidate: TowerQuestion | undefined;

    // 0. Tournament preloaded frozen packet (independent cursor per table)
    if (!params.isSuddenDeath && this.preloadedQuestions.length > 0 && this.preloadedCursor < this.preloadedQuestions.length) {
      candidate = cloneQuestion(this.preloadedQuestions[this.preloadedCursor]);
      this.preloadedCursor += 1;
    }

    // 0.5. Tournament deterministic Sudden Death sequence (identical order per roundSeed, independent cursor per table)
    if (!candidate && params.isSuddenDeath && this.deterministicSuddenDeathPool.length > 0) {
      const idx = this.suddenDeathCursor % this.deterministicSuddenDeathPool.length;
      this.suddenDeathCursor += 1;
      candidate = cloneQuestion(this.deterministicSuddenDeathPool[idx]);
    }

    // 1. Floors 1–3: initial curated seed
    if (!candidate && !params.isSuddenDeath && targetLevel <= 3) {
      const seedCandidate = this.seedFloor1To3.find(
        (q) =>
          q.level === targetLevel &&
          !params.askedPromptsInMatch.includes(q.prompt)
      );
      if (
        seedCandidate &&
        validateVersusQuestionForFloor({
          question: seedCandidate,
          floor: targetLevel,
          isSuddenDeath: false,
          globalUsedAnswers: params.globalUsedAnswers,
          askedQuestions: this.askedQuestionsHistory,
          strictMaxBound: false,
          strictMinBound: false,
        }).ok
      ) {
        candidate = seedCandidate;
      }
    }

    // 2. Floors 4–7: dynamic predictive selection using Infinite Mode's trap engine + globalUsedAnswers
    if (!candidate && !params.isSuddenDeath && targetLevel >= 4 && targetLevel <= 7) {
      if (targetLevel === LOCAL_BANK_MAX_FLOOR) {
        const pred7 = selectPredictiveFloor7Question({
          topicId: this.topicId,
          usedAnswers: [...params.globalUsedAnswers],
          askedPrompts: [...params.askedPromptsInMatch],
          askedQuestions: this.askedQuestionsHistory,
          alreadyTargetedIds,
        });
        if (
          validateVersusQuestionForFloor({
            question: pred7,
            floor: 7,
            isSuddenDeath: false,
            globalUsedAnswers: params.globalUsedAnswers,
            askedQuestions: this.askedQuestionsHistory,
            strictMaxBound: true,
            strictMinBound: true,
          }).ok
        ) {
          candidate = pred7;
        }
      } else {
        const databasePool = getThematicQuestionPool(this.topicId);
        const predMid = selectThematicDatabaseQuestion({
          topicId: this.topicId,
          targetFloor: targetLevel,
          databasePool,
          usedAnswers: [...params.globalUsedAnswers],
          askedPrompts: [...params.askedPromptsInMatch],
          askedQuestions: this.askedQuestionsHistory,
          alreadyTargetedIds,
        });
        if (
          validateVersusQuestionForFloor({
            question: predMid,
            floor: targetLevel,
            isSuddenDeath: false,
            globalUsedAnswers: params.globalUsedAnswers,
            askedQuestions: this.askedQuestionsHistory,
            strictMaxBound: false,
            strictMinBound: true,
          }).ok
        ) {
          candidate = predMid;
        }
      }
    }

    // 3. Floors 8+ & Sudden Death: check revalidated AI/upcoming queue first
    if (!candidate && (params.isSuddenDeath || targetLevel >= 8)) {
      const queuedIdx = this.upcomingQueue.findIndex((q) => {
        if (!params.isSuddenDeath && q.level !== targetLevel) return false;
        return validateVersusQuestionForFloor({
          question: q,
          floor: targetLevel,
          isSuddenDeath: params.isSuddenDeath,
          globalUsedAnswers: params.globalUsedAnswers,
          askedQuestions: this.askedQuestionsHistory,
          strictMaxBound: true,
          strictMinBound: true,
        }).ok;
      });
      if (queuedIdx >= 0) {
        candidate = this.upcomingQueue.splice(queuedIdx, 1)[0];
      }
    }

    // 3.5. Synchronous in-memory AI question bank lookup for Floors 8+ & Sudden Death
    if (!candidate && (params.isSuddenDeath || targetLevel >= 8) && this.aiQuestionBankIndex) {
      const picked = this.aiQuestionBankIndex.selectCompatibleQuestion({
        topicId: this.topicId,
        targetLevel,
        isSuddenDeath: params.isSuddenDeath,
        usedAnswers: params.globalUsedAnswers,
        askedQuestions: this.askedQuestionsHistory,
      });
      if (picked) {
        candidate = picked.question;
        try {
          this.onAiBankQuestionServed?.({
            topicId: this.topicId,
            questionKey: picked.entry.questionKey,
          });
        } catch {
          // ignore
        }
      }
    }

    // 4. Guaranteed local recovery respecting strict tier bounds first, then relaxed unique fallback
    if (!candidate) {
      candidate = this.pickGuaranteedTieredLocalQuestion({
        targetLevel,
        isSuddenDeath: params.isSuddenDeath,
        globalUsedAnswers: params.globalUsedAnswers,
        askedPromptsInMatch: params.askedPromptsInMatch,
        alreadyTargetedIds,
      });
    }

    const normalized: TowerQuestion = {
      ...candidate,
      level: targetLevel,
      difficulty: params.isSuddenDeath
        ? 'Trampa extrema'
        : getDifficultyForLevel(targetLevel),
      trapTier: params.isSuddenDeath
        ? 'extreme'
        : getInfiniteTrapTier(targetLevel),
    };

    this.askedQuestionsHistory.push(normalized);
    this.recentPrompts = [...this.recentPrompts, normalized.prompt].slice(-24);

    return {
      question: normalized,
      opaqueQuestionId: `vq_${crypto.randomBytes(6).toString('hex')}`,
    };
  }

  /**
   * Pre-fetches Floor 8+ (or Floor 16+ in early Sudden Death) asynchronously via Gemini,
   * validating incoming questions against the *latest* `globalUsedAnswers` on resolution
   * so stale closures can never inject impossible or over-broad questions.
   */
  public prefetchUpcoming(
    currentFloor: number,
    globalUsedAnswers: readonly UsedAnswerRecord[],
    isSuddenDeath = false
  ): void {
    if (this.disposed || !this.useAi || this.tournamentRoundSeed !== null) return;
    if (!isSuddenDeath && currentFloor < 6) return;

    this.latestFloor = currentFloor;
    this.latestIsSuddenDeath = isSuddenDeath;
    this.latestGlobalUsedAnswers = [...globalUsedAnswers];

    const targetStart = isSuddenDeath
      ? Math.max(16, currentFloor)
      : Math.max(8, currentFloor + 1);
    const neededLevels = [targetStart, targetStart + 1].filter(
      (lvl) => !this.upcomingQueue.some((q) => q.level === lvl)
    );
    if (neededLevels.length === 0) return;

    const firstMissing = neededLevels[0];
    if (this.prefetchingFromFloor === firstMissing) return;
    this.prefetchingFromFloor = firstMissing;

    const askedPrompts = [
      ...this.askedQuestionsHistory.map((q) => q.prompt),
      ...this.upcomingQueue.map((q) => q.prompt),
    ];
    const alreadyTargetedIds = this.askedQuestionsHistory
      .filter((q) => q.level >= 4 && Boolean(q.mostObviousCanonicalId))
      .map((q) => q.mostObviousCanonicalId);

    void this.generateInfiniteNext({
      topicId: this.topicId,
      startLevel: firstMissing,
      count: 2,
      usedAnswers: [...this.latestGlobalUsedAnswers],
      askedPrompts,
      alreadyTargetedIds,
      useAiGeneration: true,
    })
      .then((res) => {
        if (this.disposed || res.questions.length === 0) return;

        // Revalidate against the LATEST globalUsedAnswers & floor (never stale closure!)
        const currentAsked = [
          ...this.askedQuestionsHistory,
          ...this.upcomingQueue,
        ];
        for (const q of res.questions) {
          if (!this.latestIsSuddenDeath && q.level < this.latestFloor) {
            continue;
          }
          if (this.upcomingQueue.some((existing) => existing.level === q.level)) {
            continue;
          }
          const effectiveSD = this.latestIsSuddenDeath || q.level >= 16;
          const check = validateVersusQuestionForFloor({
            question: q,
            floor: effectiveSD ? Math.max(16, q.level) : q.level,
            isSuddenDeath: effectiveSD,
            globalUsedAnswers: this.latestGlobalUsedAnswers,
            askedQuestions: currentAsked,
            strictMaxBound: true,
            strictMinBound: true,
          });
          if (check.ok) {
            this.upcomingQueue.push(q);
            currentAsked.push(q);
          }
        }
        this.upcomingQueue.sort((a, b) => a.level - b.level);
      })
      .catch(() => {
        // Local recovery in `getQuestionForRound` handles missing floors synchronously
      })
      .finally(() => {
        if (this.prefetchingFromFloor === firstMissing) {
          this.prefetchingFromFloor = null;
        }
      });
  }

  private pickGuaranteedTieredLocalQuestion(params: {
    targetLevel: number;
    isSuddenDeath: boolean;
    globalUsedAnswers: readonly UsedAnswerRecord[];
    askedPromptsInMatch: readonly string[];
    alreadyTargetedIds: string[];
  }): TowerQuestion {
    const {
      targetLevel,
      isSuddenDeath,
      globalUsedAnswers,
      askedPromptsInMatch,
      alreadyTargetedIds,
    } = params;

    const pool = getThematicQuestionPool(this.topicId);
    const askedSet = new Set(askedPromptsInMatch);

    // 1. Strict tier match (both min and max bounds, quality, unasked, non-duplicate)
    const strictMatches = pool.filter((q) => {
      if (askedSet.has(q.prompt)) return false;
      return validateVersusQuestionForFloor({
        question: q,
        floor: targetLevel,
        isSuddenDeath,
        globalUsedAnswers,
        askedQuestions: this.askedQuestionsHistory,
        strictMaxBound: true,
        strictMinBound: true,
      }).ok;
    });

    if (strictMatches.length > 0) {
      strictMatches.sort((a, b) => {
        const aTarget = alreadyTargetedIds.includes(a.mostObviousCanonicalId) ? 0 : 1;
        const bTarget = alreadyTargetedIds.includes(b.mostObviousCanonicalId) ? 0 : 1;
        if (aTarget !== bTarget) return aTarget - bTarget;
        const aUnused = countRemainingValidAnswers(a, globalUsedAnswers);
        const bUnused = countRemainingValidAnswers(b, globalUsedAnswers);
        return aUnused - bUnused;
      });
      return strictMatches[0];
    }

    // 2. Relax min bound while preserving strict max bound, prompt quality, and unasked uniqueness
    const maxBounded = pool.filter((q) => {
      if (askedSet.has(q.prompt)) return false;
      return validateVersusQuestionForFloor({
        question: q,
        floor: targetLevel,
        isSuddenDeath,
        globalUsedAnswers,
        askedQuestions: this.askedQuestionsHistory,
        strictMaxBound: true,
        strictMinBound: false,
      }).ok;
    });
    if (maxBounded.length > 0) {
      maxBounded.sort(
        (a, b) =>
          countRemainingValidAnswers(a, globalUsedAnswers) -
          countRemainingValidAnswers(b, globalUsedAnswers)
      );
      return maxBounded[0];
    }

    // 3. Any unasked non-duplicate question with >= 1 unsealed canonical answer
    const unaskedSolvable = pool.filter(
      (q) =>
        !askedSet.has(q.prompt) &&
        !isConceptuallyDuplicateQuestion(q, this.askedQuestionsHistory) &&
        hasUnusedValidAnswer(q, globalUsedAnswers)
    );
    if (unaskedSolvable.length > 0) {
      unaskedSolvable.sort(
        (a, b) =>
          countRemainingValidAnswers(a, globalUsedAnswers) -
          countRemainingValidAnswers(b, globalUsedAnswers)
      );
      return unaskedSolvable[0];
    }

    // 4. Delegate to Infinite Mode's thematic database selector (produces unique qualitative fallback if pool exhausted)
    const thematicPick = selectThematicDatabaseQuestion({
      topicId: this.topicId,
      targetFloor: targetLevel,
      databasePool: pool,
      usedAnswers: [...globalUsedAnswers],
      askedPrompts: [...askedPromptsInMatch],
      askedQuestions: this.askedQuestionsHistory,
      alreadyTargetedIds,
    });
    if (!askedSet.has(thematicPick.prompt)) {
      return thematicPick;
    }

    // 5. Never repeat an already-asked prompt even under extreme offline pool exhaustion
    const anyUnasked = pool.find(
      (q) => !askedSet.has(q.prompt) && hasUnusedValidAnswer(q, globalUsedAnswers)
    );
    return anyUnasked ?? thematicPick;
  }
}
