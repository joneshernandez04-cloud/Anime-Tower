import crypto from 'node:crypto';
import { normalizeAnswerText, slugifyCanonicalId } from '../game/matcher.ts';
import { getThematicQuestionPool } from '../game/questionBank.ts';
import type { TowerQuestion } from '../game/types.ts';
import { logServerWarn } from './security/safeLogger.ts';
import {
  isUndefinedTableError,
  StorageAvailabilityGate,
  type StorageAvailabilityStatus,
} from './db/storageAvailability.ts';
import {
  ALIAS_LEARNING_POLICY,
  AnswerLearningRepository,
  type LearningObservationInput,
  type LearningVerdictSource,
} from './db/answerLearningRepository.ts';

export interface AnswerLearningContext {
  accountPlayerId: string | null;
  verifiedMatchKey: string | null;
}

export interface RecordGeminiValidationOutcomeInput {
  userAnswer: string;
  question: TowerQuestion;
  isValid: boolean;
  alreadyUsed: boolean;
  connectionError?: boolean;
  canonicalAnswer: string;
  confidence: number;
  modelName: string;
  source: LearningVerdictSource;
  context?: AnswerLearningContext;
}

export interface AnswerLearningQueueStats {
  pendingCount: number;
  savedCount: number;
  droppedCount: number;
  failedBatchesCount: number;
  flushCount: number;
  storageStatus: StorageAvailabilityStatus;
}

export interface AnswerLearningServiceOptions {
  maxQueueSize?: number;
  batchSize?: number;
  flushIntervalMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  autoStartTimer?: boolean;
  missingTableCooldownMs?: number;
}

interface TopicEntityIndex {
  byKey: Map<string, Set<string>>;
  canonicalNames: Map<string, string>;
}

const topicEntityIndexCache = new Map<string, TopicEntityIndex>();

function getTopicEntityIndex(topicId: string): TopicEntityIndex {
  const cached = topicEntityIndexCache.get(topicId);
  if (cached) return cached;

  const byKey = new Map<string, Set<string>>();
  const canonicalNames = new Map<string, string>();
  const addKey = (rawKey: string, canonicalId: string) => {
    const norm = normalizeAnswerText(rawKey);
    if (!norm) return;
    let set = byKey.get(norm);
    if (!set) {
      set = new Set<string>();
      byKey.set(norm, set);
    }
    set.add(canonicalId);
  };

  const pool = getThematicQuestionPool(topicId);
  for (const q of pool) {
    for (const ka of q.knownAnswers) {
      if (!canonicalNames.has(ka.canonicalId)) {
        canonicalNames.set(ka.canonicalId, ka.canonicalName);
      }
      addKey(ka.canonicalId, ka.canonicalId);
      addKey(ka.canonicalName, ka.canonicalId);
      for (const alias of ka.aliases) {
        addKey(alias, ka.canonicalId);
      }
    }
  }

  const index = { byKey, canonicalNames };
  topicEntityIndexCache.set(topicId, index);
  return index;
}

const ORDINAL_TOKENS = new Set([
  'primer',
  'primero',
  'primera',
  'segundo',
  'segunda',
  'tercer',
  'tercero',
  'tercera',
  'cuarto',
  'cuarta',
  'quinto',
  'quinta',
  'sexto',
  'sexta',
  'septimo',
  'septima',
  'octavo',
  'octava',
  'noveno',
  'novena',
  'decimo',
  'decima',
  '1ro',
  '2do',
  '3ro',
  'first',
  'second',
  'third',
]);

const DESCRIPTIVE_STARTERS = new Set([
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'aquel',
  'aquella',
  'ese',
  'esa',
  'the',
  'a',
  'an',
]);

const RELATIONSHIP_OR_ROLE_CONNECTORS = new Set(['de', 'del', 'of']);
const GENERIC_ROLE_OR_RELATION_NOUNS = new Set([
  'rey',
  'reina',
  'hokage',
  'kazekage',
  'mizukage',
  'tsuchikage',
  'raikage',
  'capitan',
  'comandante',
  'general',
  'lider',
  'jefe',
  'maestro',
  'maestra',
  'profesor',
  'profesora',
  'hermano',
  'hermana',
  'padre',
  'madre',
  'hijo',
  'hija',
  'tio',
  'tia',
  'abuelo',
  'abuela',
  'esposo',
  'esposa',
  'novio',
  'novia',
  'amigo',
  'amiga',
  'rival',
  'discipulo',
  'discipula',
  'aprendiz',
  'portador',
  'portadora',
  'usuario',
  'usuaria',
  'dueno',
  'duena',
  'miembro',
  'integrante',
  'personaje',
  'protagonista',
  'antagonista',
  'villano',
  'villana',
  'heroe',
  'heroina',
]);

const GENERIC_ROLE_MODIFIERS = new Set([
  'mayor',
  'menor',
  'mago',
  'maga',
  'supremo',
  'suprema',
  'principal',
  'secundario',
  'secundaria',
  'legendario',
  'legendaria',
  'fuerte',
  'oscuro',
  'oscura',
  'blanco',
  'blanca',
  'negro',
  'negra',
]);

/**
 * Distinguishes descriptive phrases, indirect clues, and ordinal/role titles
 * (e.g. "segundo rey mago", "el hermano de asta", "hermano mayor", "hokage")
 * from genuine entity aliases without banning words globally when they are
 * part of the entity's own name.
 */
export function isDescriptiveOrRoleNonAlias(
  aliasNormalized: string,
  canonicalName: string
): boolean {
  const words = aliasNormalized.split(' ').filter(Boolean);
  if (words.length === 0) return true;

  const canonicalWords = normalizeAnswerText(canonicalName)
    .split(' ')
    .filter(Boolean);
  const canonicalWordSet = new Set(canonicalWords);

  // Single generic role/relation noun not present in the canonical name (e.g. "hokage", "capitan")
  if (
    words.length === 1 &&
    GENERIC_ROLE_OR_RELATION_NOUNS.has(words[0]) &&
    !canonicalWordSet.has(words[0])
  ) {
    return true;
  }

  // Two-word generic role + modifier/role phrase (e.g. "hermano mayor", "rey mago")
  if (
    words.length === 2 &&
    GENERIC_ROLE_OR_RELATION_NOUNS.has(words[0]) &&
    !canonicalWordSet.has(words[0]) &&
    (GENERIC_ROLE_MODIFIERS.has(words[1]) || GENERIC_ROLE_OR_RELATION_NOUNS.has(words[1]))
  ) {
    return true;
  }

  // Long multi-word descriptions that are far longer than the canonical name
  if (words.length >= 6 && words.length > canonicalWords.length + 2) {
    return true;
  }

  // Ordinal + title/role phrase not present in the canonical entity's own name
  if (
    words.length >= 2 &&
    ORDINAL_TOKENS.has(words[0]) &&
    !canonicalWordSet.has(words[0])
  ) {
    return true;
  }

  // Article/demonstrative descriptive phrase ("el ...", "un ...") unless canonical starts the same way
  if (
    words.length >= 2 &&
    DESCRIPTIVE_STARTERS.has(words[0]) &&
    canonicalWords[0] !== words[0]
  ) {
    return true;
  }

  // "<role/relation> de/del/of <other>" indirect reference not part of canonical name
  for (let i = 0; i < words.length - 1; i += 1) {
    if (
      GENERIC_ROLE_OR_RELATION_NOUNS.has(words[i]) &&
      RELATIONSHIP_OR_ROLE_CONNECTORS.has(words[i + 1]) &&
      !canonicalWordSet.has(words[i])
    ) {
      return true;
    }
  }

  return false;
}

export function buildStableQuestionKey(topicId: string, prompt: string): string {
  const normPrompt = normalizeAnswerText(prompt);
  return crypto
    .createHash('sha256')
    .update(`${topicId}|${normPrompt}`, 'utf8')
    .digest('hex')
    .slice(0, 32);
}

export function containsSensitivePiiPattern(rawInput: string): boolean {
  const text = rawInput.trim();
  if (!text) return false;
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text)) return true;
  if (/https?:\/\/|www\./i.test(text)) return true;
  if (/(?:\+?\d[\s().-]*){7,}/.test(text)) return true;
  return false;
}

export function resolveCuratedEntityForTopic(
  topicId: string,
  question: TowerQuestion,
  geminiCanonicalAnswer: string
):
  | { status: 'resolved'; canonicalId: string; canonicalName: string }
  | { status: 'ambiguous' | 'uncatalogued' } {
  const candNorm = normalizeAnswerText(geminiCanonicalAnswer);
  const candSlug = slugifyCanonicalId(geminiCanonicalAnswer);
  if (!candNorm && !candSlug) {
    return { status: 'uncatalogued' };
  }

  // 1. Prefer exact unequivocal match within the current question's curated knownAnswers
  const questionMatches = new Map<string, string>();
  for (const ka of question.knownAnswers) {
    const namesToCheck = [ka.canonicalName, ...ka.aliases];
    const isMatch =
      ka.canonicalId === candSlug ||
      namesToCheck.some(
        (n) => normalizeAnswerText(n) === candNorm || slugifyCanonicalId(n) === candSlug
      );
    if (isMatch) {
      questionMatches.set(ka.canonicalId, ka.canonicalName);
    }
  }

  if (questionMatches.size === 1) {
    const [canonicalId, canonicalName] = Array.from(questionMatches.entries())[0];
    return { status: 'resolved', canonicalId, canonicalName };
  }
  if (questionMatches.size > 1) {
    return { status: 'ambiguous' };
  }

  // 2. Fallback to curated entities within the same topicId (never cross-franchise)
  const topicIndex = getTopicEntityIndex(topicId);
  const matchedIds = new Set<string>();
  const normHits = candNorm ? topicIndex.byKey.get(candNorm) : undefined;
  if (normHits) {
    for (const id of normHits) matchedIds.add(id);
  }
  const slugNorm = candSlug.replace(/-/g, ' ');
  const slugHits = slugNorm ? topicIndex.byKey.get(slugNorm) : undefined;
  if (slugHits) {
    for (const id of slugHits) matchedIds.add(id);
  }

  if (matchedIds.size === 1) {
    const canonicalId = Array.from(matchedIds)[0];
    return {
      status: 'resolved',
      canonicalId,
      canonicalName: topicIndex.canonicalNames.get(canonicalId) ?? geminiCanonicalAnswer.trim(),
    };
  }
  if (matchedIds.size > 1) {
    return { status: 'ambiguous' };
  }

  return { status: 'uncatalogued' };
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Non-blocking, bounded in-memory learning queue for Gemini validation outcomes.
 *
 * Durability note: Events reside in memory until flushed to PostgreSQL on a periodic
 * interval or graceful shutdown; an abrupt process crash (SIGKILL/OOM) can drop
 * unflushed events. Saturated or permanently failing batches are counted in
 * `droppedCount` and never block or fail live gameplay.
 */
export class AnswerLearningService {
  private readonly repo: AnswerLearningRepository | null;
  private readonly maxQueueSize: number;
  private readonly batchSize: number;
  private readonly flushIntervalMs: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly availabilityGate: StorageAvailabilityGate;

  private readonly pendingMap = new Map<string, LearningObservationInput>();
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private activeFlushPromise: Promise<void> | null = null;
  private stopped = false;

  private savedCount = 0;
  private droppedCount = 0;
  private failedBatchesCount = 0;
  private flushCount = 0;

  constructor(
    repo: AnswerLearningRepository | null,
    options: AnswerLearningServiceOptions = {}
  ) {
    this.repo = repo;
    this.maxQueueSize = Math.max(10, Math.floor(options.maxQueueSize ?? 500));
    this.batchSize = Math.max(1, Math.floor(options.batchSize ?? 40));
    this.flushIntervalMs = Math.max(100, Math.floor(options.flushIntervalMs ?? 2_500));
    this.maxRetries = Math.max(0, Math.floor(options.maxRetries ?? 3));
    this.baseBackoffMs = Math.max(10, Math.floor(options.baseBackoffMs ?? 400));
    this.availabilityGate = new StorageAvailabilityGate(
      'AnswerLearningService',
      options.missingTableCooldownMs
    );

    if (options.autoStartTimer !== false && this.repo) {
      this.flushTimer = setInterval(() => {
        void this.flushOnce();
      }, this.flushIntervalMs);
      if (typeof this.flushTimer.unref === 'function') {
        this.flushTimer.unref();
      }
    }
  }

  public getStats(): AnswerLearningQueueStats {
    return {
      pendingCount: this.pendingMap.size,
      savedCount: this.savedCount,
      droppedCount: this.droppedCount,
      failedBatchesCount: this.failedBatchesCount,
      flushCount: this.flushCount,
      storageStatus: this.availabilityGate.getStatus(),
    };
  }

  public recordGeminiOutcome(input: RecordGeminiValidationOutcomeInput): void {
    if (this.stopped || !this.repo) {
      return;
    }
    if (input.alreadyUsed || input.connectionError) {
      return;
    }

    const rawTrimmed = input.userAnswer.trim();
    if (
      !rawTrimmed ||
      rawTrimmed.length > ALIAS_LEARNING_POLICY.maxRawAnswerLength ||
      containsSensitivePiiPattern(rawTrimmed)
    ) {
      return;
    }

    const normalizedInput = normalizeAnswerText(rawTrimmed);
    if (!normalizedInput) {
      return;
    }

    if (input.isValid) {
      const resolution = resolveCuratedEntityForTopic(
        input.question.topicId,
        input.question,
        input.canonicalAnswer
      );
      if (resolution.status !== 'resolved') {
        return;
      }

      if (isDescriptiveOrRoleNonAlias(normalizedInput, resolution.canonicalName)) {
        return;
      }

      // Skip if this normalized form is already a curated variant of this exact entity in the question
      const alreadyInQuestion = input.question.knownAnswers.some(
        (ka) =>
          ka.canonicalId === resolution.canonicalId &&
          [ka.canonicalName, ...ka.aliases].some(
            (v) => normalizeAnswerText(v) === normalizedInput
          )
      );
      if (alreadyInQuestion) {
        return;
      }

      // Detect if this normalized form already belongs to a DIFFERENT curated entity in the same topic
      const topicIndex = getTopicEntityIndex(input.question.topicId);
      const existingOwners = topicIndex.byKey.get(normalizedInput);
      const hasCuratedCollision = Boolean(
        existingOwners &&
          Array.from(existingOwners).some((id) => id !== resolution.canonicalId)
      );

      const accountPlayerId = input.context?.accountPlayerId ?? null;
      const verifiedMatchKey = input.context?.verifiedMatchKey ?? null;

      this.enqueue({
        kind: 'alias',
        topicId: input.question.topicId,
        canonicalId: resolution.canonicalId,
        canonicalName: resolution.canonicalName,
        aliasRaw: rawTrimmed,
        aliasNormalized: normalizedInput,
        confidence: input.confidence,
        modelName: input.modelName,
        source: input.source,
        accountPlayerId,
        verifiedMatchKey,
        hasCuratedCollision,
      });
      return;
    }

    // Wrong answer observation (strictly scoped to topic_id + question_key)
    if (input.confidence < ALIAS_LEARNING_POLICY.minWrongAnswerConfidence) {
      return;
    }

    const questionKey = buildStableQuestionKey(
      input.question.topicId,
      input.question.prompt
    );
    const referenceAnswers = (
      input.question.knownAnswers.length > 0
        ? input.question.knownAnswers.map((k) => k.canonicalName)
        : input.question.obviousAnswers
    ).slice(0, 4);

    this.enqueue({
      kind: 'wrong',
      topicId: input.question.topicId,
      questionKey,
      wrongNormalized: normalizedInput,
      sampleRaw: rawTrimmed.slice(0, ALIAS_LEARNING_POLICY.maxWrongSampleLength),
      referenceAnswers,
      confidence: input.confidence,
      modelName: input.modelName,
      source: input.source,
    });
  }

  public enqueue(item: LearningObservationInput): boolean {
    if (this.stopped || !this.repo) {
      return false;
    }

    const dedupeKey =
      item.kind === 'alias'
        ? `a|${item.topicId}|${item.aliasNormalized}|${item.canonicalId}|${item.accountPlayerId ?? 'guest'}|${item.verifiedMatchKey ?? 'none'}`
        : `w|${item.topicId}|${item.questionKey}|${item.wrongNormalized}`;

    const existing = this.pendingMap.get(dedupeKey);
    if (existing) {
      if (existing.kind === 'wrong' && item.kind === 'wrong') {
        existing.countDelta = (existing.countDelta ?? 1) + (item.countDelta ?? 1);
        existing.confidence = item.confidence;
        existing.modelName = item.modelName;
        existing.source = item.source;
      } else if (existing.kind === 'alias' && item.kind === 'alias') {
        // Authenticated accounts can only contribute 1 evidence; guests can aggregate capped observations
        if (!existing.accountPlayerId) {
          existing.countDelta = Math.min(20, (existing.countDelta ?? 1) + 1);
        }
      }
      return true;
    }

    if (this.pendingMap.size >= this.maxQueueSize) {
      this.droppedCount += 1;
      return false;
    }

    this.pendingMap.set(dedupeKey, { ...item, countDelta: item.countDelta ?? 1 });
    return true;
  }

  public async flushOnce(forceProbe = false): Promise<void> {
    if (!this.repo || this.pendingMap.size === 0) {
      return;
    }
    if (this.activeFlushPromise) {
      return this.activeFlushPromise;
    }
    if (!this.availabilityGate.canAttempt(forceProbe)) {
      return;
    }

    const run = async () => {
      while (this.pendingMap.size > 0) {
        const batchKeys: string[] = [];
        const batchItems: LearningObservationInput[] = [];
        for (const [k, v] of this.pendingMap.entries()) {
          batchKeys.push(k);
          batchItems.push(v);
          if (batchItems.length >= this.batchSize) break;
        }
        for (const k of batchKeys) {
          this.pendingMap.delete(k);
        }

        let persisted = false;
        let missingTable = false;
        let lastError: unknown;
        for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
          try {
            await this.repo!.persistBatch(batchItems);
            persisted = true;
            this.savedCount += batchItems.length;
            this.flushCount += 1;
            this.availabilityGate.markAvailable();
            break;
          } catch (err) {
            lastError = err;
            if (isUndefinedTableError(err)) {
              missingTable = true;
              this.availabilityGate.markMissingTable();
              break;
            }
            if (attempt < this.maxRetries && !this.stopped) {
              await sleepMs(this.baseBackoffMs * Math.pow(2, attempt));
            }
          }
        }

        if (missingTable) {
          for (let idx = 0; idx < batchKeys.length; idx += 1) {
            const k = batchKeys[idx];
            if (!this.pendingMap.has(k)) {
              if (this.pendingMap.size >= this.maxQueueSize) {
                this.droppedCount += 1;
              } else {
                this.pendingMap.set(k, batchItems[idx]);
              }
            }
          }
          break;
        }

        if (!persisted) {
          this.availabilityGate.markTransientFailure();
          this.droppedCount += batchItems.length;
          this.failedBatchesCount += 1;
          logServerWarn('Answer learning batch dropped after retries', lastError);
          break;
        }
      }
    };

    this.activeFlushPromise = run().finally(() => {
      this.activeFlushPromise = null;
    });
    return this.activeFlushPromise;
  }

  public async flushAndStop(timeoutMs = 3_000): Promise<void> {
    this.stopped = true;
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.repo || (this.pendingMap.size === 0 && !this.activeFlushPromise)) {
      return;
    }

    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        this.flushOnce(true).catch(() => undefined),
        new Promise<void>((resolve) => {
          timeoutHandle = setTimeout(resolve, Math.max(100, timeoutMs));
          if (typeof timeoutHandle.unref === 'function') {
            timeoutHandle.unref();
          }
        }),
      ]);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }
}
