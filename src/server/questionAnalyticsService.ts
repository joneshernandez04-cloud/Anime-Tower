import crypto from 'node:crypto';
import { normalizeAnswerText } from '../game/matcher.ts';
import { getThematicQuestionPool } from '../game/questionBank.ts';
import type { TowerQuestion } from '../game/types.ts';
import { buildStableQuestionKey } from './answerLearningService.ts';
import {
  isUndefinedTableError,
  StorageAvailabilityGate,
  type StorageAvailabilityStatus,
} from './db/storageAvailability.ts';
import {
  type AnalyticsPersistable,
  type AnalyticsTrustLevel,
  type PlayerQuestionResolution,
  type QuestionAnalyticsEventInput,
  QuestionAnalyticsRepository,
  type QuestionOrigin,
  type QuestionOutcomeType,
} from './db/questionAnalyticsRepository.ts';
import { logServerWarn } from './security/safeLogger.ts';

export interface RecordQuestionOutcomeInput {
  eventId: string;
  question: TowerQuestion;
  floor?: number;
  questionOrigin?: QuestionOrigin;
  trustLevel: AnalyticsTrustLevel;
  outcome: QuestionOutcomeType;
  canonicalId?: string | null;
  responseTimeMs?: number | null;
}

export interface RecordPlayerQuestionInput {
  eventId: string;
  question: TowerQuestion;
  floor?: number;
  questionOrigin?: QuestionOrigin;
  trustLevel: AnalyticsTrustLevel;
  resolution: PlayerQuestionResolution;
  attempts: number;
  solveTimeMs?: number | null;
  canonicalId?: string | null;
}

export interface QuestionAnalyticsQueueStats {
  pendingCount: number;
  savedCount: number;
  droppedCount: number;
  failedBatchesCount: number;
  flushCount: number;
  storageStatus: StorageAvailabilityStatus;
}

export interface QuestionAnalyticsServiceOptions {
  maxQueueSize?: number;
  batchSize?: number;
  flushIntervalMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  autoStartTimer?: boolean;
  missingTableCooldownMs?: number;
}

const curatedKeysByTopicCache = new Map<string, Set<string>>();

export function isKnownCuratedQuestion(topicId: string, prompt: string): boolean {
  let keys = curatedKeysByTopicCache.get(topicId);
  if (!keys) {
    keys = new Set(
      getThematicQuestionPool(topicId).map((q) =>
        buildStableQuestionKey(topicId, q.prompt)
      )
    );
    curatedKeysByTopicCache.set(topicId, keys);
  }
  return keys.has(buildStableQuestionKey(topicId, prompt));
}

export function inferQuestionOrigin(question: TowerQuestion): QuestionOrigin {
  if (question.id.includes('-inf-bank-')) {
    return 'ai_bank';
  }
  if (question.id.includes('-inf-ai-')) {
    return 'gemini_live';
  }
  return 'local';
}

export function computeNormalizedPromptHash(prompt: string): string {
  return crypto
    .createHash('sha256')
    .update(normalizeAnswerText(prompt), 'utf8')
    .digest('hex')
    .slice(0, 32);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Non-blocking, bounded in-memory queue for aggregated question & answer-pattern analytics.
 *
 * Durability note: Events reside in memory until flushed to PostgreSQL on a periodic
 * interval or graceful shutdown; an abrupt process crash (SIGKILL/OOM) can drop
 * unflushed events. Saturated or failing batches are tracked in `droppedCount` and
 * never block or fail live gameplay.
 */
export class QuestionAnalyticsService {
  private readonly repo: QuestionAnalyticsRepository | null;
  private readonly maxQueueSize: number;
  private readonly batchSize: number;
  private readonly flushIntervalMs: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly availabilityGate: StorageAvailabilityGate;

  private readonly pendingMap = new Map<string, AnalyticsPersistable>();
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private activeFlushPromise: Promise<void> | null = null;
  private stopped = false;

  private savedCount = 0;
  private droppedCount = 0;
  private failedBatchesCount = 0;
  private flushCount = 0;

  constructor(
    repo: QuestionAnalyticsRepository | null,
    options: QuestionAnalyticsServiceOptions = {}
  ) {
    this.repo = repo;
    this.maxQueueSize = Math.max(10, Math.floor(options.maxQueueSize ?? 1_000));
    this.batchSize = Math.max(1, Math.floor(options.batchSize ?? 50));
    this.flushIntervalMs = Math.max(
      100,
      Math.floor(options.flushIntervalMs ?? 2_500)
    );
    this.maxRetries = Math.max(0, Math.floor(options.maxRetries ?? 3));
    this.baseBackoffMs = Math.max(10, Math.floor(options.baseBackoffMs ?? 400));
    this.availabilityGate = new StorageAvailabilityGate(
      'QuestionAnalyticsService',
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

  public getStats(): QuestionAnalyticsQueueStats {
    return {
      pendingCount: this.pendingMap.size,
      savedCount: this.savedCount,
      droppedCount: this.droppedCount,
      failedBatchesCount: this.failedBatchesCount,
      flushCount: this.flushCount,
      storageStatus: this.availabilityGate.getStatus(),
    };
  }

  public recordPlayerQuestion(input: RecordPlayerQuestionInput): boolean {
    if (this.stopped || !this.repo) {
      return false;
    }
    const eventId = `pq|${input.eventId}`.slice(0, 180);
    if (this.pendingMap.has(eventId)) {
      return true;
    }
    if (this.pendingMap.size >= this.maxQueueSize) {
      this.droppedCount += 1;
      return false;
    }
    this.pendingMap.set(eventId, {
      kind: 'player_question',
      eventId,
      topicId: input.question.topicId,
      questionKey: buildStableQuestionKey(
        input.question.topicId,
        input.question.prompt
      ),
      promptHash: computeNormalizedPromptHash(input.question.prompt),
      floor: Math.max(
        1,
        Math.min(200, Math.floor(input.floor ?? input.question.level ?? 1))
      ),
      questionOrigin: input.questionOrigin ?? inferQuestionOrigin(input.question),
      trustLevel: input.trustLevel,
      resolution: input.resolution,
      attempts: Math.max(0, Math.min(50, Math.floor(input.attempts))),
      solveTimeMs: input.solveTimeMs ?? null,
      canonicalId:
        input.resolution === 'solved' && input.canonicalId
          ? input.canonicalId.slice(0, 120)
          : null,
    });
    return true;
  }

  public recordQuestionOutcome(input: RecordQuestionOutcomeInput): boolean {
    if (this.stopped || !this.repo) {
      return false;
    }

    const questionKey = buildStableQuestionKey(
      input.question.topicId,
      input.question.prompt
    );
    const promptHash = computeNormalizedPromptHash(input.question.prompt);
    const floor = Math.max(
      1,
      Math.min(200, Math.floor(input.floor ?? input.question.level ?? 1))
    );
    const origin = input.questionOrigin ?? inferQuestionOrigin(input.question);

    const event: QuestionAnalyticsEventInput = {
      eventId: input.eventId.slice(0, 180),
      topicId: input.question.topicId,
      questionKey,
      promptHash,
      floor,
      questionOrigin: origin,
      trustLevel: input.trustLevel,
      outcome: input.outcome,
      canonicalId:
        input.outcome === 'correct' && input.canonicalId
          ? input.canonicalId.slice(0, 120)
          : null,
      responseTimeMs:
        input.responseTimeMs !== undefined ? input.responseTimeMs : null,
    };

    if (this.pendingMap.has(event.eventId)) {
      return true;
    }

    if (this.pendingMap.size >= this.maxQueueSize) {
      this.droppedCount += 1;
      return false;
    }

    this.pendingMap.set(event.eventId, event);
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
        const batchItems: AnalyticsPersistable[] = [];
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
            const count = await this.repo!.persistBatch(batchItems);
            persisted = true;
            this.savedCount += count;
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
          logServerWarn('Question analytics batch dropped after retries', lastError);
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
