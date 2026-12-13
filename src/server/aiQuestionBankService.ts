import { haveNearIdenticalAnswerSet } from '../game/infiniteEngine.ts';
import type { TowerQuestion, UsedAnswerRecord } from '../game/types.ts';
import {
  type AiBankQuestionEntry,
  AiQuestionBankRepository,
  reconstructTowerQuestionFromBank,
  type SaveAiQuestionCandidateInput,
} from './db/aiQuestionBankRepository.ts';
import {
  isUndefinedTableError as isPgUndefinedTableError,
  StorageAvailabilityGate,
} from './db/storageAvailability.ts';
import { computeNormalizedPromptHash } from './questionAnalyticsService.ts';
import { logServerWarn } from './security/safeLogger.ts';
import { validateVersusQuestionForFloor } from './versusQuestionProvider.ts';

function isUndefinedTableError(error: unknown): boolean {
  if (isPgUndefinedTableError(error)) return true;
  if (!error || typeof error !== 'object') return false;
  const msg = String((error as { message?: unknown }).message ?? '').toLowerCase();
  return msg.includes('ai_generated_questions') && msg.includes('does not exist');
}

export interface AiQuestionBankIndexOptions {
  maxEntries?: number;
  refreshIntervalMs?: number;
  autoStartTimer?: boolean;
}

export class AiQuestionBankIndex {
  private readonly repo: AiQuestionBankRepository | null;
  private readonly maxEntries: number;
  private readonly refreshIntervalMs: number;

  private byTopic = new Map<string, AiBankQuestionEntry[]>();
  private totalCount = 0;
  private missingTableDetected = false;
  private loggedMissingTable = false;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private activeRefresh: Promise<void> | null = null;
  private stopped = false;

  constructor(
    repo: AiQuestionBankRepository | null,
    options: AiQuestionBankIndexOptions = {}
  ) {
    this.repo = repo;
    this.maxEntries = Math.max(100, Math.floor(options.maxEntries ?? 5_000));
    this.refreshIntervalMs = Math.max(
      1_000,
      Math.floor(options.refreshIntervalMs ?? 60_000)
    );

    if (options.autoStartTimer !== false && this.repo) {
      this.refreshTimer = setInterval(() => {
        void this.refreshNow();
      }, this.refreshIntervalMs);
      if (typeof this.refreshTimer.unref === 'function') {
        this.refreshTimer.unref();
      }
    }
  }

  public getStats(): {
    topicCount: number;
    questionCount: number;
    missingTableDetected: boolean;
  } {
    return {
      topicCount: this.byTopic.size,
      questionCount: this.totalCount,
      missingTableDetected: this.missingTableDetected,
    };
  }

  public async refreshNow(): Promise<void> {
    if (this.stopped || !this.repo) return;
    if (this.activeRefresh) return this.activeRefresh;

    const run = async () => {
      try {
        const rows = await this.repo!.listBankQuestions({
          statuses: ['approved', 'candidate'],
          limit: this.maxEntries,
        });
        const nextByTopic = new Map<string, AiBankQuestionEntry[]>();
        for (const row of rows) {
          let list = nextByTopic.get(row.topicId);
          if (!list) {
            list = [];
            nextByTopic.set(row.topicId, list);
          }
          list.push(row);
        }
        this.byTopic = nextByTopic;
        this.totalCount = rows.length;
        this.missingTableDetected = false;
      } catch (err) {
        if (isUndefinedTableError(err)) {
          this.missingTableDetected = true;
          if (!this.loggedMissingTable) {
            this.loggedMissingTable = true;
            logServerWarn(
              'AiQuestionBankIndex: ai_generated_questions table not present yet (42P01); continuing with live Gemini/local fallback',
              err
            );
          }
          return;
        }
        logServerWarn('AiQuestionBankIndex refresh skipped due to DB error', err);
      }
    };

    this.activeRefresh = run().finally(() => {
      this.activeRefresh = null;
    });
    return this.activeRefresh;
  }

  /**
   * Selects a compatible persisted question (`approved` prioritized over `candidate`)
   * for `targetLevel` (8+), strictly validating against live `usedAnswers`, floor bounds,
   * and match prompt/answer-set uniqueness.
   */
  public selectCompatibleQuestion(params: {
    topicId: string;
    targetLevel: number;
    isSuddenDeath?: boolean;
    usedAnswers: readonly UsedAnswerRecord[];
    askedQuestions: ReadonlyArray<Pick<TowerQuestion, 'prompt' | 'knownAnswers'>>;
  }): { question: TowerQuestion; entry: AiBankQuestionEntry } | null {
    const entries = this.byTopic.get(params.topicId);
    if (!entries || entries.length === 0) return null;

    const sorted = [...entries].sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === 'approved' ? -1 : 1;
      }
      if (a.usageCount !== b.usageCount) {
        return a.usageCount - b.usageCount;
      }
      return a.promptHash.localeCompare(b.promptHash);
    });

    const isSuddenDeath = params.isSuddenDeath ?? params.targetLevel >= 16;

    for (const entry of sorted) {
      if (entry.minFloor > params.targetLevel) continue;
      const reconstructed = reconstructTowerQuestionFromBank(
        entry,
        params.targetLevel
      );

      const check = validateVersusQuestionForFloor({
        question: reconstructed,
        floor: params.targetLevel,
        isSuddenDeath,
        globalUsedAnswers: params.usedAnswers,
        askedQuestions: params.askedQuestions,
        strictMaxBound: true,
        strictMinBound: true,
      });

      if (!check.ok) continue;

      if (
        params.askedQuestions.some((prev) =>
          haveNearIdenticalAnswerSet(reconstructed.knownAnswers, prev.knownAnswers)
        )
      ) {
        continue;
      }

      return { question: reconstructed, entry };
    }

    return null;
  }

  public stop(): void {
    this.stopped = true;
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }
}

type BankQueueTask =
  | { kind: 'save_candidate'; key: string; input: SaveAiQuestionCandidateInput }
  | {
      kind: 'record_usage';
      key: string;
      topicId: string;
      questionKey: string;
      verifiedMatchObserved: boolean;
    };

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AiQuestionBankService {
  private readonly repo: AiQuestionBankRepository | null;
  private readonly maxQueueSize: number;
  private readonly flushIntervalMs: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly availabilityGate: StorageAvailabilityGate;

  private readonly pendingMap = new Map<string, BankQueueTask>();
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private activeFlush: Promise<void> | null = null;
  private stopped = false;

  private savedCandidatesCount = 0;
  private droppedCount = 0;

  constructor(
    repo: AiQuestionBankRepository | null,
    options: {
      maxQueueSize?: number;
      flushIntervalMs?: number;
      maxRetries?: number;
      baseBackoffMs?: number;
      autoStartTimer?: boolean;
      missingTableCooldownMs?: number;
    } = {}
  ) {
    this.repo = repo;
    this.maxQueueSize = Math.max(10, Math.floor(options.maxQueueSize ?? 300));
    this.flushIntervalMs = Math.max(100, Math.floor(options.flushIntervalMs ?? 2_500));
    this.maxRetries = Math.max(0, Math.floor(options.maxRetries ?? 3));
    this.baseBackoffMs = Math.max(10, Math.floor(options.baseBackoffMs ?? 400));
    this.availabilityGate = new StorageAvailabilityGate(
      'AiQuestionBankService',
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

  public getStats() {
    return {
      pendingCount: this.pendingMap.size,
      savedCandidatesCount: this.savedCandidatesCount,
      droppedCount: this.droppedCount,
      storageStatus: this.availabilityGate.getStatus(),
    };
  }

  private usageSeq = 0;

  public enqueueCandidate(input: SaveAiQuestionCandidateInput): boolean {
    if (this.stopped || !this.repo) return false;
    const promptHash = computeNormalizedPromptHash(input.prompt);
    const key = `save|${input.topicId}|${promptHash}`;
    if (this.pendingMap.has(key)) return true;
    if (this.pendingMap.size >= this.maxQueueSize) {
      this.droppedCount += 1;
      return false;
    }
    this.pendingMap.set(key, { kind: 'save_candidate', key, input });
    return true;
  }

  public enqueueUsage(params: {
    topicId: string;
    questionKey: string;
    verifiedMatchObserved: boolean;
  }): boolean {
    if (this.stopped || !this.repo) return false;
    const key = `use|${params.topicId}|${params.questionKey}|${(this.usageSeq += 1)}`;
    if (this.pendingMap.size >= this.maxQueueSize) {
      this.droppedCount += 1;
      return false;
    }
    this.pendingMap.set(key, {
      kind: 'record_usage',
      key,
      topicId: params.topicId,
      questionKey: params.questionKey,
      verifiedMatchObserved: params.verifiedMatchObserved,
    });
    return true;
  }

  public async flushOnce(forceProbe = false): Promise<void> {
    if (!this.repo || this.pendingMap.size === 0) return;
    if (this.activeFlush) return this.activeFlush;
    if (!this.availabilityGate.canAttempt(forceProbe)) return;

    const run = async () => {
      while (this.pendingMap.size > 0) {
        const keys: string[] = [];
        const tasks: BankQueueTask[] = [];
        for (const [k, v] of this.pendingMap.entries()) {
          keys.push(k);
          tasks.push(v);
          if (tasks.length >= 25) break;
        }
        for (const k of keys) this.pendingMap.delete(k);

        let batchAborted = false;
        let missingTable = false;
        for (let idx = 0; idx < tasks.length; idx += 1) {
          const task = tasks[idx];
          if (missingTable) {
            if (!this.pendingMap.has(task.key)) {
              if (this.pendingMap.size >= this.maxQueueSize) {
                this.droppedCount += 1;
              } else {
                this.pendingMap.set(task.key, task);
              }
            }
            continue;
          }
          if (batchAborted) {
            this.droppedCount += 1;
            continue;
          }
          let done = false;
          for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
            try {
              if (task.kind === 'save_candidate') {
                const outcome = await this.repo!.saveCandidateQuestion(task.input);
                if (outcome.inserted) {
                  this.savedCandidatesCount += 1;
                }
              } else {
                await this.repo!.recordUsageAndEvaluatePromotion({
                  topicId: task.topicId,
                  questionKey: task.questionKey,
                  verifiedMatchObserved: task.verifiedMatchObserved,
                });
              }
              done = true;
              this.availabilityGate.markAvailable();
              break;
            } catch (err) {
              if (isUndefinedTableError(err)) {
                missingTable = true;
                this.availabilityGate.markMissingTable();
                if (!this.pendingMap.has(task.key)) {
                  if (this.pendingMap.size >= this.maxQueueSize) {
                    this.droppedCount += 1;
                  } else {
                    this.pendingMap.set(task.key, task);
                  }
                }
                break;
              }
              if (attempt < this.maxRetries && !this.stopped) {
                await sleepMs(this.baseBackoffMs * Math.pow(2, attempt));
              }
            }
          }
          if (!done && !missingTable) {
            this.availabilityGate.markTransientFailure();
            this.droppedCount += 1;
            batchAborted = true;
          }
        }
        if (batchAborted || missingTable) break;
      }
    };

    this.activeFlush = run().finally(() => {
      this.activeFlush = null;
    });
    return this.activeFlush;
  }

  public async flushAndStop(timeoutMs = 3_000): Promise<void> {
    this.stopped = true;
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.repo || (this.pendingMap.size === 0 && !this.activeFlush)) {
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
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }
}
