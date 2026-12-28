import crypto from 'node:crypto';
import { ALL_TOPICS, getTopicById } from '../game/catalog.ts';
import {
  getExpertSingleAnswerEntriesForTopic,
  getRegisteredExpertSingleTopicIds,
  type DailyExpertSingleAnswerEntry,
} from '../game/data/dailyExpertSingleAnswers.ts';
import { isConceptuallyDuplicateQuestion } from '../game/infiniteEngine.ts';
import {
  normalizeAnswerText,
  resolveEquivalentCanonicalId,
} from '../game/matcher.ts';
import { buildLocalTowerQuestions, getThematicQuestionPool } from '../game/questionBank.ts';
import { getDifficultyForLevel } from '../game/scoring.ts';
import type { KnownAnswer, TowerQuestion } from '../game/types.ts';
import { buildClosedEntityUniverse } from './towerRushQuestionProvider.ts';

export const DAILY_CHALLENGE_TOTAL_FLOORS = 7 as const;
export const DAILY_CHALLENGE_FLOOR_DURATION_MS = 30_000;
export const DAILY_CHALLENGE_GENERATOR_VERSION = 'daily-expert-v1';
export const DAILY_CLASSIC_GENERATOR_VERSION = 'daily-classic-v1';

export type DailyChallengeMode = 'expert' | 'classic';

export function isDailyChallengeMode(raw: unknown): raw is DailyChallengeMode {
  return raw === 'expert' || raw === 'classic';
}

export const EXPERT_MAX_CANONICAL_ANSWERS_BY_FLOOR: Readonly<Record<number, number>> =
  Object.freeze({
    1: 4,
    2: 4,
    3: 3,
    4: 3,
    5: 2,
    6: 2,
    7: 1,
  });

export type DailyChallengeQuestionOrigin =
  | 'curated_expert'
  | 'curated_expert_single'
  | 'curated_classic';

export interface DailyChallengePreparedQuestion {
  readonly floor: number;
  readonly opaqueQuestionId: string;
  readonly prompt: string;
  readonly difficultyLabel: string;
  readonly origin: DailyChallengeQuestionOrigin;
  readonly sourceQuestionId: string;
  readonly allowedCanonicalIds: readonly string[];
  readonly knownAnswers: readonly KnownAnswer[];
  readonly mostObviousCanonicalId: string;
  readonly mostObviousAnswer: string;
  readonly alternativeAnswers: readonly string[];
  readonly referenceNotes: string;
  readonly evidence?: string;
}

export interface DailyChallengeDefinition {
  readonly challengeDate: string; // YYYY-MM-DD (UTC)
  readonly mode?: DailyChallengeMode; // defaults to 'expert' for backwards compatibility
  readonly topicId: string;
  readonly topicName: string;
  readonly generatorVersion: string;
  readonly seedHash: string;
  readonly questions: readonly DailyChallengePreparedQuestion[];
  readonly witnessRouteCanonicalIds: readonly string[];
  readonly createdAt: string; // ISO UTC
}

export interface ExpertSolvabilityResult {
  readonly solvable: boolean;
  readonly witnessRoute: readonly string[] | null;
  readonly matchingSize: number;
  readonly reason?: string;
}

export type GenerateDailyChallengeResult =
  | { ok: true; definition: DailyChallengeDefinition }
  | {
      ok: false;
      code:
        | 'INVALID_DATE'
        | 'NO_ELIGIBLE_TOPICS'
        | 'NO_SOLVABLE_SEQUENCE';
      message: string;
    };

const UTC_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidUtcDateString(value: string): boolean {
  if (!UTC_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === value;
}

export function getCurrentUtcDateString(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Computes a stable SHA-256 hex seed from generator version, UTC date, and topicId.
 */
export function computeDailyChallengeSeedHash(
  generatorVersion: string,
  challengeDate: string,
  topicId: string
): string {
  return crypto
    .createHash('sha256')
    .update(`${generatorVersion}:${challengeDate}:${topicId}`, 'utf8')
    .digest('hex');
}

/**
 * Pure deterministic PRNG (Mulberry32) initialized from a hex seed hash.
 * Never touches Math.random().
 */
export function createSeededPrng(seedHex: string): () => number {
  const hash = seedHex.length >= 8
    ? seedHex
    : crypto.createHash('sha256').update(seedHex, 'utf8').digest('hex');
  let state = Number.parseInt(hash.slice(0, 8), 16) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle<T>(items: readonly T[], nextRand: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Exact mathematical solvability check for the 7-floor Expert tower.
 *
 * Given S_1..S_7 where each S_k is the closed canonical ID set for floor k:
 * - Enforces |S_k| >= 1 and |S_k| <= EXPERT_MAX_CANONICAL_ANSWERS_BY_FLOOR[k].
 * - Enforces |S_7| === 1, let S_7 = {x}.
 * - Constructs restricted sets S'_j = S_j \ {x} for j = 1..6.
 * - Computes a maximum bipartite matching between floors {1..6} and ⋃ S'_j.
 * - Solvable iff matching size === 6, yielding a witness route of 7 distinct IDs
 *   ending in x.
 *
 * Unlike the incremental Tower Rush check M_k < |S_k|, this allows x to appear
 * as a strategic trap in earlier floors (1..6) as long as at least one valid
 * 7-floor route avoids x until Floor 7.
 */
export function verifyExpertSequenceSolvability(
  sets: ReadonlyArray<ReadonlySet<string>>
): ExpertSolvabilityResult {
  if (sets.length !== DAILY_CHALLENGE_TOTAL_FLOORS) {
    return {
      solvable: false,
      witnessRoute: null,
      matchingSize: 0,
      reason: `Se esperaban ${DAILY_CHALLENGE_TOTAL_FLOORS} pisos, pero se recibieron ${sets.length}.`,
    };
  }

  for (let k = 0; k < DAILY_CHALLENGE_TOTAL_FLOORS; k += 1) {
    const floor = k + 1;
    const maxAllowed = EXPERT_MAX_CANONICAL_ANSWERS_BY_FLOOR[floor];
    const size = sets[k].size;
    if (size === 0) {
      return {
        solvable: false,
        witnessRoute: null,
        matchingSize: 0,
        reason: `El piso ${floor} no tiene respuestas canónicas válidas.`,
      };
    }
    if (size > maxAllowed) {
      return {
        solvable: false,
        witnessRoute: null,
        matchingSize: 0,
        reason: `El piso ${floor} tiene ${size} respuestas canónicas (máximo permitido: ${maxAllowed}).`,
      };
    }
  }

  const floor7Set = sets[6];
  if (floor7Set.size !== 1) {
    return {
      solvable: false,
      witnessRoute: null,
      matchingSize: 0,
      reason: `El piso 7 debe tener exactamente 1 respuesta canónica (recibidas: ${floor7Set.size}).`,
    };
  }

  const [floor7Entity] = Array.from(floor7Set);

  // Build restricted adjacency lists S'_j = S_j \ {x} for floors 0..5,
  // sorted deterministically so the witness route is reproducible.
  const restrictedAdj: string[][] = [];
  for (let j = 0; j < 6; j += 1) {
    const filtered: string[] = [];
    for (const id of sets[j]) {
      if (id !== floor7Entity) {
        filtered.push(id);
      }
    }
    filtered.sort();
    if (filtered.length === 0) {
      return {
        solvable: false,
        witnessRoute: null,
        matchingSize: 0,
        reason: `El piso ${j + 1} queda sin respuestas válidas tras reservar "${floor7Entity}" para el piso 7.`,
      };
    }
    restrictedAdj.push(filtered);
  }

  // Standard augmenting-path maximum bipartite matching (Kuhn's algorithm).
  const matchRightToLeft = new Map<string, number>();

  const tryAugment = (leftIdx: number, visited: Set<string>): boolean => {
    for (const rightId of restrictedAdj[leftIdx]) {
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

  let matchingSize = 0;
  for (let leftIdx = 0; leftIdx < 6; leftIdx += 1) {
    if (tryAugment(leftIdx, new Set<string>())) {
      matchingSize += 1;
    }
  }

  if (matchingSize < 6) {
    return {
      solvable: false,
      witnessRoute: null,
      matchingSize,
      reason: `Matching bipartito insuficiente en pisos 1–6 sin "${floor7Entity}" (${matchingSize}/6).`,
    };
  }

  const witness: string[] = new Array<string>(DAILY_CHALLENGE_TOTAL_FLOORS);
  for (const [canonicalId, leftIdx] of matchRightToLeft.entries()) {
    witness[leftIdx] = canonicalId;
  }
  witness[6] = floor7Entity;

  return {
    solvable: true,
    witnessRoute: Object.freeze(witness),
    matchingSize,
  };
}

interface InternalCandidate {
  readonly sourceQuestionId: string;
  readonly prompt: string;
  readonly promptNorm: string;
  readonly origin: DailyChallengeQuestionOrigin;
  readonly allowedCanonicalIds: readonly string[];
  readonly canonicalSet: ReadonlySet<string>;
  readonly knownAnswers: readonly KnownAnswer[];
  readonly mostObviousCanonicalId: string;
  readonly mostObviousAnswer: string;
  readonly alternativeAnswers: readonly string[];
  readonly referenceNotes: string;
  readonly evidence?: string;
}

function buildOpaqueQuestionId(
  seedHash: string,
  floor: number,
  sourceQuestionId: string
): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${seedHash}:floor:${floor}:${sourceQuestionId}`, 'utf8')
    .digest('hex')
    .slice(0, 12);
  return `dcq_${floor}_${digest}`;
}

function buildSingletonCandidate(
  entry: DailyExpertSingleAnswerEntry
): InternalCandidate | null {
  const canonicalId = resolveEquivalentCanonicalId(entry.canonicalId);
  const canonicalName = entry.canonicalName.trim();
  const prompt = entry.prompt.trim();
  if (!canonicalId || !canonicalName || !prompt) return null;

  const uniqueAliases: string[] = [];
  const seenAliasNorm = new Set<string>([normalizeAnswerText(canonicalName)]);
  for (const rawAlias of entry.aliases) {
    const trimmed = rawAlias.trim();
    if (!trimmed) continue;
    const norm = normalizeAnswerText(trimmed);
    if (!norm || seenAliasNorm.has(norm)) continue;
    seenAliasNorm.add(norm);
    uniqueAliases.push(trimmed);
  }

  const knownAnswer: KnownAnswer = {
    canonicalId,
    canonicalName,
    aliases: uniqueAliases,
  };

  return {
    sourceQuestionId: entry.id,
    prompt,
    promptNorm: normalizeAnswerText(prompt),
    origin: 'curated_expert_single',
    allowedCanonicalIds: [canonicalId],
    canonicalSet: new Set([canonicalId]),
    knownAnswers: [knownAnswer],
    mostObviousCanonicalId: canonicalId,
    mostObviousAnswer: canonicalName,
    alternativeAnswers: [],
    referenceNotes: entry.curationNotes,
    evidence: entry.evidence,
  };
}

function buildPoolCandidate(question: TowerQuestion): InternalCandidate | null {
  const universe = buildClosedEntityUniverse(question);
  if (!universe.ok) return null;
  const size = universe.allowedCanonicalIds.size;
  if (size < 1 || size > 4) return null;

  const knownAnswers = Array.from(universe.allowedEntitiesById.values());
  const allowedCanonicalIds = Array.from(universe.allowedCanonicalIds).sort();

  const rawObviousId = question.mostObviousCanonicalId
    ? resolveEquivalentCanonicalId(question.mostObviousCanonicalId)
    : '';
  const obviousEntity =
    (rawObviousId ? universe.allowedEntitiesById.get(rawObviousId) : undefined) ??
    knownAnswers[0];

  const alternativeAnswers = knownAnswers
    .filter((ka) => ka.canonicalId !== obviousEntity.canonicalId)
    .map((ka) => ka.canonicalName);

  return {
    sourceQuestionId: question.id,
    prompt: universe.sanitizedQuestion.prompt.trim(),
    promptNorm: normalizeAnswerText(universe.sanitizedQuestion.prompt),
    origin: 'curated_expert',
    allowedCanonicalIds,
    canonicalSet: new Set(allowedCanonicalIds),
    knownAnswers,
    mostObviousCanonicalId: obviousEntity.canonicalId,
    mostObviousAnswer: obviousEntity.canonicalName,
    alternativeAnswers,
    referenceNotes: question.referenceNotes,
  };
}

function getCanonicalCandidatesForTopic(topicId: string): {
  singletons: InternalCandidate[];
  multiCandidates: InternalCandidate[];
} {
  const singletons = getExpertSingleAnswerEntriesForTopic(topicId)
    .map(buildSingletonCandidate)
    .filter((c): c is InternalCandidate => c !== null)
    .sort((a, b) => a.sourceQuestionId.localeCompare(b.sourceQuestionId));

  const multiCandidates = getThematicQuestionPool(topicId)
    .map(buildPoolCandidate)
    .filter((c): c is InternalCandidate => c !== null)
    .sort((a, b) => {
      if (a.promptNorm !== b.promptNorm) {
        return a.promptNorm.localeCompare(b.promptNorm);
      }
      return a.sourceQuestionId.localeCompare(b.sourceQuestionId);
    });

  return { singletons, multiCandidates };
}

function isDuplicateAmongSelected(
  candidate: InternalCandidate,
  selected: readonly InternalCandidate[]
): boolean {
  if (selected.length === 0) return false;
  return isConceptuallyDuplicateQuestion(
    {
      prompt: candidate.prompt,
      knownAnswers: [...candidate.knownAnswers],
    },
    selected.map((s) => ({
      prompt: s.prompt,
      knownAnswers: [...s.knownAnswers],
    }))
  );
}

/**
 * Returns the sorted list of topicIds that have:
 * 1. At least one curated single-answer question for Floor 7.
 * 2. Enough curated questions for Floors 1–6 under [4,4,3,3,2,2].
 */
export function getEligibleDailyChallengeTopicIds(): string[] {
  const candidateTopicIds = [...getRegisteredExpertSingleTopicIds()].sort();
  return candidateTopicIds.filter((topicId) => {
    const { singletons, multiCandidates } = getCanonicalCandidatesForTopic(topicId);
    if (singletons.length < 1) return false;
    const le2 = multiCandidates.filter((c) => c.allowedCanonicalIds.length <= 2).length;
    const le3 = multiCandidates.filter((c) => c.allowedCanonicalIds.length <= 3).length;
    const le4 = multiCandidates.filter((c) => c.allowedCanonicalIds.length <= 4).length;
    return le2 >= 2 && le3 >= 4 && le4 >= 6;
  });
}

/**
 * Deterministically selects the daily topicId for a UTC date using epoch-day
 * rotation over the seeded-shuffled list of eligible topics (prevents consecutive
 * repeats across the full cycle).
 */
export function selectDailyTopicId(
  challengeDate: string,
  generatorVersion: string = DAILY_CHALLENGE_GENERATOR_VERSION,
  eligibleTopicIds: readonly string[] = getEligibleDailyChallengeTopicIds()
): string | null {
  if (eligibleTopicIds.length === 0) return null;
  const sorted = [...eligibleTopicIds].sort();
  const cycleSeed = computeDailyChallengeSeedHash(
    generatorVersion,
    'topic-rotation',
    'pool'
  );
  const rotatedOrder = deterministicShuffle(sorted, createSeededPrng(cycleSeed));
  const epochDay = Math.floor(
    Date.parse(`${challengeDate}T00:00:00.000Z`) / 86_400_000
  );
  const idx =
    ((epochDay % rotatedOrder.length) + rotatedOrder.length) %
    rotatedOrder.length;
  return rotatedOrder[idx];
}

function buildSolvableSequenceForTopic(params: {
  topicId: string;
  challengeDate: string;
  generatorVersion: string;
  seedHash: string;
  singletonPool?: readonly InternalCandidate[];
  multiPool?: readonly InternalCandidate[];
}):
  | {
      ok: true;
      questions: InternalCandidate[];
      witnessRoute: readonly string[];
    }
  | { ok: false; message: string } {
  const { topicId, seedHash } = params;
  const base = getCanonicalCandidatesForTopic(topicId);
  const singletons = params.singletonPool ? [...params.singletonPool] : base.singletons;
  const multiCandidates = params.multiPool ? [...params.multiPool] : base.multiCandidates;

  if (singletons.length === 0) {
    return {
      ok: false,
      message: `La temática "${topicId}" no dispone de preguntas curadas de respuesta única para el piso 7.`,
    };
  }

  const nextRand = createSeededPrng(seedHash);
  const epochDay = Math.floor(
    Date.parse(`${params.challengeDate}T00:00:00.000Z`) / 86_400_000
  );
  const topicCycleCount = Math.max(1, getEligibleDailyChallengeTopicIds().length);
  const cycleIndex = Math.floor(epochDay / topicCycleCount);
  const singletonBase = deterministicShuffle(
    singletons,
    createSeededPrng(
      computeDailyChallengeSeedHash(
        params.generatorVersion,
        'floor7-rotation',
        topicId
      )
    )
  );
  const startOffset =
    ((cycleIndex % singletonBase.length) + singletonBase.length) %
    singletonBase.length;
  const shuffledSingletons = [
    ...singletonBase.slice(startOffset),
    ...singletonBase.slice(0, startOffset),
  ];

  // Order each floor's candidate pool deterministically, preferring tighter pools
  // on higher floors (e.g. size 2 on F5–F6, size 3 on F3–F4, size 4 on F1–F2).
  const floorCandidatePools: InternalCandidate[][] = [];
  for (let floor = 1; floor <= 6; floor += 1) {
    const maxAllowed = EXPERT_MAX_CANONICAL_ANSWERS_BY_FLOOR[floor];
    const eligibleForFloor = multiCandidates.filter(
      (c) => c.allowedCanonicalIds.length >= 1 && c.allowedCanonicalIds.length <= maxAllowed
    );
    const shuffled = deterministicShuffle(eligibleForFloor, nextRand);
    // Prioritize exact bracket match (size === maxAllowed) while keeping tighter fallbacks
    shuffled.sort((a, b) => {
      const aExact = a.allowedCanonicalIds.length === maxAllowed ? 0 : 1;
      const bExact = b.allowedCanonicalIds.length === maxAllowed ? 0 : 1;
      return aExact - bExact;
    });
    floorCandidatePools.push(shuffled);
  }

  const MAX_STEPS = 2_000;

  for (const floor7 of shuffledSingletons) {
    let steps = 0;
    const chosen: InternalCandidate[] = [];

    const dfs = (floorIdx: number): { questions: InternalCandidate[]; witnessRoute: readonly string[] } | null => {
      if (floorIdx === 6) {
        const fullSeq = [...chosen, floor7];
        const solvability = verifyExpertSequenceSolvability(
          fullSeq.map((q) => q.canonicalSet)
        );
        if (solvability.solvable && solvability.witnessRoute) {
          return {
            questions: fullSeq,
            witnessRoute: solvability.witnessRoute,
          };
        }
        return null;
      }

      if (steps >= MAX_STEPS) return null;
      steps += 1;

      const floorCandidates = floorCandidatePools[floorIdx];
      for (const candidate of floorCandidates) {
        if (chosen.some((c) => c.sourceQuestionId === candidate.sourceQuestionId)) {
          continue;
        }
        if (candidate.sourceQuestionId === floor7.sourceQuestionId) {
          continue;
        }
        // Quick local prune: must have at least one canonical ID other than Floor 7's singleton
        if (
          candidate.allowedCanonicalIds.length === 1 &&
          candidate.allowedCanonicalIds[0] === floor7.allowedCanonicalIds[0]
        ) {
          continue;
        }
        if (isDuplicateAmongSelected(candidate, [...chosen, floor7])) {
          continue;
        }

        chosen.push(candidate);
        const result = dfs(floorIdx + 1);
        if (result) return result;
        chosen.pop();

        if (steps >= MAX_STEPS) return null;
      }

      return null;
    };

    const found = dfs(0);
    if (found) {
      return {
        ok: true,
        questions: found.questions,
        witnessRoute: found.witnessRoute,
      };
    }
  }

  return {
    ok: false,
    message: `No se pudo construir una secuencia experta resoluble de 7 pisos para la temática "${topicId}".`,
  };
}

export interface GenerateDailyChallengeOptions {
  challengeDate: string; // YYYY-MM-DD (UTC)
  topicIdOverride?: string;
  generatorVersion?: string;
  createdAt?: string; // ISO UTC
}

/**
 * Generates a deterministic, frozen-ready 7-floor Expert Daily Challenge definition
 * for the specified UTC date. Never uses Math.random() or runtime AI generation.
 */
export function generateDailyChallengeDefinition(
  options: GenerateDailyChallengeOptions
): GenerateDailyChallengeResult {
  const {
    challengeDate,
    generatorVersion = DAILY_CHALLENGE_GENERATOR_VERSION,
    createdAt = new Date().toISOString(),
  } = options;

  if (!isValidUtcDateString(challengeDate)) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      message: `Fecha UTC inválida para el reto diario: "${challengeDate}". Se esperaba formato YYYY-MM-DD.`,
    };
  }

  const eligibleTopics = getEligibleDailyChallengeTopicIds();
  if (eligibleTopics.length === 0) {
    return {
      ok: false,
      code: 'NO_ELIGIBLE_TOPICS',
      message:
        'No existen temáticas elegibles con banco singleton curado para el piso 7.',
    };
  }

  const topicId =
    options.topicIdOverride ??
    selectDailyTopicId(challengeDate, generatorVersion, eligibleTopics);

  if (!topicId || !eligibleTopics.includes(topicId)) {
    return {
      ok: false,
      code: 'NO_ELIGIBLE_TOPICS',
      message: `La temática "${topicId ?? ''}" no es elegible para el Reto Diario Experto.`,
    };
  }

  const seedHash = computeDailyChallengeSeedHash(
    generatorVersion,
    challengeDate,
    topicId
  );
  const built = buildSolvableSequenceForTopic({
    topicId,
    challengeDate,
    generatorVersion,
    seedHash,
  });

  if (!built.ok) {
    return {
      ok: false,
      code: 'NO_SOLVABLE_SEQUENCE',
      message: built.message,
    };
  }

  const topic = getTopicById(topicId);
  const topicName = topic?.name ?? topicId;

  const preparedQuestions: DailyChallengePreparedQuestion[] = built.questions.map(
    (q, idx) => {
      const floor = idx + 1;
      return {
        floor,
        opaqueQuestionId: buildOpaqueQuestionId(seedHash, floor, q.sourceQuestionId),
        prompt: q.prompt,
        difficultyLabel: getDifficultyForLevel(floor),
        origin: q.origin,
        sourceQuestionId: q.sourceQuestionId,
        allowedCanonicalIds: q.allowedCanonicalIds,
        knownAnswers: q.knownAnswers,
        mostObviousCanonicalId: q.mostObviousCanonicalId,
        mostObviousAnswer: q.mostObviousAnswer,
        alternativeAnswers: q.alternativeAnswers,
        referenceNotes: q.referenceNotes,
        ...(q.evidence ? { evidence: q.evidence } : {}),
      };
    }
  );

  return {
    ok: true,
    definition: {
      challengeDate,
      mode: 'expert',
      topicId,
      topicName,
      generatorVersion,
      seedHash,
      questions: Object.freeze(preparedQuestions),
      witnessRouteCanonicalIds: built.witnessRoute,
      createdAt,
    },
  };
}

export interface GenerateDailyClassicChallengeOptions {
  readonly challengeDate: string;
  readonly excludeTopicId?: string;
  readonly topicIdOverride?: string;
  readonly generatorVersion?: string;
  readonly createdAt?: string;
}

/**
 * Generates a deterministic 7-floor Classic Daily Challenge by reusing the canonical
 * Classic tower builder (`buildLocalTowerQuestions`) over `ALL_TOPICS`.
 * Guarantees a distinct topic from Expert when `excludeTopicId` is provided.
 */
export function generateDailyClassicChallengeDefinition(
  options: GenerateDailyClassicChallengeOptions
): GenerateDailyChallengeResult {
  const {
    challengeDate,
    excludeTopicId,
    generatorVersion = DAILY_CLASSIC_GENERATOR_VERSION,
    createdAt = new Date().toISOString(),
  } = options;

  if (!isValidUtcDateString(challengeDate)) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      message: `Fecha UTC inválida para el reto diario clásico: "${challengeDate}". Se esperaba formato YYYY-MM-DD.`,
    };
  }

  const allIds = ALL_TOPICS.map((t) => t.id).sort();
  const eligible = excludeTopicId ? allIds.filter((id) => id !== excludeTopicId) : allIds;
  if (eligible.length === 0) {
    return {
      ok: false,
      code: 'NO_ELIGIBLE_TOPICS',
      message: 'No hay temáticas disponibles distintas a la del Reto Diario Experto.',
    };
  }

  const topicId =
    options.topicIdOverride && eligible.includes(options.topicIdOverride)
      ? options.topicIdOverride
      : (() => {
          const digest = crypto
            .createHash('sha256')
            .update(`${generatorVersion}:${challengeDate}:classic-topic`, 'utf8')
            .digest();
          const idx = digest.readUInt32BE(0) % eligible.length;
          return eligible[idx];
        })();

  const topic = getTopicById(topicId);
  const topicName = topic?.name ?? topicId;
  const seedHash = crypto
    .createHash('sha256')
    .update(`${generatorVersion}:${challengeDate}:classic:${topicId}`, 'utf8')
    .digest('hex');

  const classicQuestions = buildLocalTowerQuestions(topicId);
  if (classicQuestions.length !== DAILY_CHALLENGE_TOTAL_FLOORS) {
    return {
      ok: false,
      code: 'NO_SOLVABLE_SEQUENCE',
      message: `La torre clásica para "${topicId}" no devolvió ${DAILY_CHALLENGE_TOTAL_FLOORS} pisos.`,
    };
  }

  const preparedQuestions: DailyChallengePreparedQuestion[] = [];
  const witnessRoute: string[] = [];
  const usedWitness = new Set<string>();

  for (let idx = 0; idx < classicQuestions.length; idx += 1) {
    const q = classicQuestions[idx];
    const floor = idx + 1;

    const byId = new Map<string, KnownAnswer>();
    for (const ka of q.knownAnswers) {
      const cid = resolveEquivalentCanonicalId(ka.canonicalId);
      if (!cid || byId.has(cid)) continue;
      byId.set(cid, {
        canonicalId: cid,
        canonicalName: ka.canonicalName,
        aliases: [...ka.aliases],
      });
    }
    const knownAnswers = Array.from(byId.values());
    const allowedCanonicalIds = knownAnswers.map((k) => k.canonicalId).sort();
    if (allowedCanonicalIds.length === 0) {
      return {
        ok: false,
        code: 'NO_SOLVABLE_SEQUENCE',
        message: `La pregunta clásica del piso ${floor} en "${topicId}" no tiene respuestas válidas.`,
      };
    }

    const rawObviousId = q.mostObviousCanonicalId
      ? resolveEquivalentCanonicalId(q.mostObviousCanonicalId)
      : '';
    const obviousEntity =
      (rawObviousId ? byId.get(rawObviousId) : undefined) ?? knownAnswers[0];
    const alternativeAnswers = knownAnswers
      .filter((k) => k.canonicalId !== obviousEntity.canonicalId)
      .map((k) => k.canonicalName);

    const witnessPick =
      allowedCanonicalIds.find((cid) => !usedWitness.has(cid)) ?? obviousEntity.canonicalId;
    usedWitness.add(witnessPick);
    witnessRoute.push(witnessPick);

    preparedQuestions.push({
      floor,
      opaqueQuestionId: buildOpaqueQuestionId(seedHash, floor, q.id),
      prompt: q.prompt.trim(),
      difficultyLabel: getDifficultyForLevel(floor),
      origin: 'curated_classic',
      sourceQuestionId: q.id,
      allowedCanonicalIds,
      knownAnswers,
      mostObviousCanonicalId: obviousEntity.canonicalId,
      mostObviousAnswer: obviousEntity.canonicalName,
      alternativeAnswers,
      referenceNotes: q.referenceNotes ?? '',
    });
  }

  return {
    ok: true,
    definition: {
      challengeDate,
      mode: 'classic',
      topicId,
      topicName,
      generatorVersion,
      seedHash,
      questions: Object.freeze(preparedQuestions),
      witnessRouteCanonicalIds: Object.freeze(witnessRoute),
      createdAt,
    },
  };
}
