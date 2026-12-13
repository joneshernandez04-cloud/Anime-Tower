import type { AnswerLearningRepository } from './db/answerLearningRepository.ts';
import { logServerWarn } from './security/safeLogger.ts';

export interface ApprovedAliasIndexOptions {
  maxEntries?: number;
  refreshIntervalMs?: number;
  autoStartTimer?: boolean;
}

export interface ApprovedAliasIndexStats {
  topicCount: number;
  aliasCount: number;
  lastRefreshAt: string | null;
  missingTableDetected: boolean;
}

function isUndefinedTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = String((error as { code?: unknown }).code ?? '');
  if (code === '42P01') return true;
  const msg = String((error as { message?: unknown }).message ?? '').toLowerCase();
  return msg.includes('alias_candidates') && msg.includes('does not exist');
}

/**
 * In-memory authoritative index of `status = 'approved'` dynamic aliases,
 * scoped strictly by `topic_id -> canonical_id -> alias_normalized[]`.
 *
 * Refreshes periodically from PostgreSQL without querying the DB per answer,
 * and degrades silently if PostgreSQL is unavailable or migration 005 (`42P01`)
 * has not yet been applied.
 */
export class ApprovedAliasIndex {
  private readonly repo: AnswerLearningRepository | null;
  private readonly maxEntries: number;
  private readonly refreshIntervalMs: number;

  private byTopic = new Map<string, Map<string, string[]>>();
  private totalAliases = 0;
  private lastRefreshAt: string | null = null;
  private missingTableDetected = false;
  private loggedMissingTable = false;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private activeRefresh: Promise<void> | null = null;
  private stopped = false;

  constructor(
    repo: AnswerLearningRepository | null,
    options: ApprovedAliasIndexOptions = {}
  ) {
    this.repo = repo;
    this.maxEntries = Math.max(100, Math.floor(options.maxEntries ?? 10_000));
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

  public getAliasesForTopic(
    topicId: string
  ): ReadonlyMap<string, readonly string[]> | undefined {
    return this.byTopic.get(topicId);
  }

  public getStats(): ApprovedAliasIndexStats {
    return {
      topicCount: this.byTopic.size,
      aliasCount: this.totalAliases,
      lastRefreshAt: this.lastRefreshAt,
      missingTableDetected: this.missingTableDetected,
    };
  }

  public async refreshNow(): Promise<void> {
    if (this.stopped || !this.repo) {
      return;
    }
    if (this.activeRefresh) {
      return this.activeRefresh;
    }

    const run = async () => {
      try {
        const rows = await this.repo!.listApprovedAliasesForIndex(this.maxEntries);
        const nextByTopic = new Map<string, Map<string, string[]>>();
        let count = 0;

        for (const row of rows) {
          let topicMap = nextByTopic.get(row.topicId);
          if (!topicMap) {
            topicMap = new Map<string, string[]>();
            nextByTopic.set(row.topicId, topicMap);
          }
          let list = topicMap.get(row.canonicalId);
          if (!list) {
            list = [];
            topicMap.set(row.canonicalId, list);
          }
          if (!list.includes(row.aliasNormalized)) {
            list.push(row.aliasNormalized);
            count += 1;
          }
        }

        this.byTopic = nextByTopic;
        this.totalAliases = count;
        this.lastRefreshAt = new Date().toISOString();
        this.missingTableDetected = false;
      } catch (error) {
        if (isUndefinedTableError(error)) {
          this.missingTableDetected = true;
          if (!this.loggedMissingTable) {
            this.loggedMissingTable = true;
            logServerWarn(
              'ApprovedAliasIndex: alias_candidates table not present yet (42P01); continuing with static catalog',
              error
            );
          }
          return;
        }
        logServerWarn('ApprovedAliasIndex refresh skipped due to DB error', error);
      }
    };

    this.activeRefresh = run().finally(() => {
      this.activeRefresh = null;
    });
    return this.activeRefresh;
  }

  public stop(): void {
    this.stopped = true;
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }
}
