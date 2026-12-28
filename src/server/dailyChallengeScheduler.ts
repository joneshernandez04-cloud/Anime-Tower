import {
  generateDailyChallengeDefinition,
  generateDailyClassicChallengeDefinition,
  getCurrentUtcDateString,
} from './dailyChallengeQuestionProvider.ts';
import { DailyChallengeRepository } from './dailyChallengeRepository.ts';
import { logServerError, logServerWarn } from './security/safeLogger.ts';

export const DEFAULT_DAILY_HORIZON_DAYS = 7;
export const DEFAULT_DAILY_SCHEDULER_INTERVAL_MS = 30 * 60_000; // 30 minutes

export interface DailyChallengeHorizonReport {
  readonly baseDateUtc: string;
  readonly horizonDays: number;
  readonly datesChecked: readonly string[];
  readonly createdDates: readonly string[];
  readonly existingDates: readonly string[];
  readonly failedDates: ReadonlyArray<{ date: string; reason: string }>;
}

export interface DailyChallengeSchedulerStatus {
  readonly horizonDays: number;
  readonly lastRunAt: string | null;
  readonly todayPrepared: boolean;
  readonly preparedCount: number;
  readonly lastError: string | null;
}

export function addUtcDays(baseDateUtc: string, offsetDays: number): string {
  const baseMs = Date.parse(`${baseDateUtc}T00:00:00.000Z`);
  return new Date(baseMs + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Idempotently pre-generates and freezes Daily Challenges for `[baseDate .. baseDate + horizonDays - 1]` (UTC).
 * Never overwrites existing frozen challenges.
 */
export async function prepareDailyChallengeHorizon(params: {
  repo: DailyChallengeRepository;
  now?: Date;
  horizonDays?: number;
}): Promise<DailyChallengeHorizonReport> {
  const now = params.now ?? new Date();
  const baseDateUtc = getCurrentUtcDateString(now);
  const horizonDays = Math.max(1, Math.min(30, Math.floor(params.horizonDays ?? DEFAULT_DAILY_HORIZON_DAYS)));

  const datesChecked: string[] = [];
  const createdDates: string[] = [];
  const existingDates: string[] = [];
  const failedDates: Array<{ date: string; reason: string }> = [];

  for (let offset = 0; offset < horizonDays; offset += 1) {
    const targetDate = addUtcDays(baseDateUtc, offset);
    datesChecked.push(targetDate);

    let expertTopicId: string | undefined;

    // 1. Ensure Expert daily challenge exists (independent error isolation)
    try {
      const existingExpert = await params.repo.getChallengeByDate(targetDate, 'expert');
      if (existingExpert) {
        expertTopicId = existingExpert.topicId;
        existingDates.push(targetDate);
      } else {
        const generated = generateDailyChallengeDefinition({
          challengeDate: targetDate,
          createdAt: now.toISOString(),
        });
        if (!generated.ok) {
          failedDates.push({ date: targetDate, reason: `expert: ${generated.message}` });
          logServerWarn(
            `DailyChallengeScheduler: failed to generate expert ${targetDate}: ${generated.message}`,
            null
          );
        } else {
          const { created, challenge } = await params.repo.createChallengeIfNotExists(
            generated.definition,
            { preparedBy: 'scheduler_horizon', mode: 'expert' }
          );
          expertTopicId = challenge.topicId;
          if (created) {
            createdDates.push(targetDate);
          } else {
            existingDates.push(targetDate);
          }
        }
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Error inesperado al preparar reto diario experto.';
      failedDates.push({ date: targetDate, reason: `expert: ${message}` });
      logServerError(`DailyChallengeScheduler error preparing expert ${targetDate}`, err);
    }

    // 2. Independently ensure Classic daily challenge exists with a distinct topic from Expert
    try {
      const classicExists = await params.repo.hasChallengeForDate(targetDate, 'classic');
      if (!classicExists) {
        const generatedClassic = generateDailyClassicChallengeDefinition({
          challengeDate: targetDate,
          excludeTopicId: expertTopicId,
          createdAt: now.toISOString(),
        });
        if (!generatedClassic.ok) {
          failedDates.push({ date: targetDate, reason: `classic: ${generatedClassic.message}` });
          logServerWarn(
            `DailyChallengeScheduler: failed to generate classic ${targetDate}: ${generatedClassic.message}`,
            null
          );
        } else {
          await params.repo.createChallengeIfNotExists(
            generatedClassic.definition,
            { preparedBy: 'scheduler_horizon', mode: 'classic' }
          );
        }
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Error inesperado al preparar reto diario clásico.';
      failedDates.push({ date: targetDate, reason: `classic: ${message}` });
      logServerError(`DailyChallengeScheduler error preparing classic ${targetDate}`, err);
    }
  }

  return {
    baseDateUtc,
    horizonDays,
    datesChecked,
    createdDates,
    existingDates,
    failedDates,
  };
}

export interface DailyChallengeSchedulerOptions {
  horizonDays?: number;
  intervalMs?: number;
  getNow?: () => Date;
  autoStart?: boolean;
}

/**
 * Background scheduler that keeps a rolling UTC horizon of frozen Daily Challenges
 * materialized BEFORE any player visits `/api/daily-challenge/today`.
 */
export class DailyChallengeScheduler {
  private readonly repo: DailyChallengeRepository;
  private readonly horizonDays: number;
  private readonly intervalMs: number;
  private readonly getNow: () => Date;

  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: Promise<DailyChallengeHorizonReport> | null = null;
  private stopped = false;

  private lastRunAt: string | null = null;
  private todayPrepared = false;
  private preparedCount = 0;
  private lastError: string | null = null;

  constructor(
    repo: DailyChallengeRepository,
    options: DailyChallengeSchedulerOptions = {}
  ) {
    this.repo = repo;
    this.horizonDays = Math.max(
      1,
      Math.min(30, Math.floor(options.horizonDays ?? DEFAULT_DAILY_HORIZON_DAYS))
    );
    this.intervalMs = Math.max(
      60_000,
      Math.floor(options.intervalMs ?? DEFAULT_DAILY_SCHEDULER_INTERVAL_MS)
    );
    this.getNow = options.getNow ?? (() => new Date());

    if (options.autoStart) {
      this.start();
    }
  }

  public start(): void {
    if (this.stopped || this.timer) return;
    void this.ensureHorizon();
    this.timer = setInterval(() => {
      void this.ensureHorizon();
    }, this.intervalMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  public stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public getStatus(): DailyChallengeSchedulerStatus {
    return {
      horizonDays: this.horizonDays,
      lastRunAt: this.lastRunAt,
      todayPrepared: this.todayPrepared,
      preparedCount: this.preparedCount,
      lastError: this.lastError,
    };
  }

  public ensureHorizon(): Promise<DailyChallengeHorizonReport> {
    if (this.inFlight) return this.inFlight;
    const now = this.getNow();
    const run = prepareDailyChallengeHorizon({
      repo: this.repo,
      now,
      horizonDays: this.horizonDays,
    })
      .then((report) => {
        this.lastRunAt = now.toISOString();
        this.preparedCount =
          report.createdDates.length + report.existingDates.length;
        this.todayPrepared =
          report.createdDates.includes(report.baseDateUtc) ||
          report.existingDates.includes(report.baseDateUtc);
        this.lastError =
          report.failedDates.length > 0
            ? `${report.failedDates.length} fecha(s) fallaron al prepararse.`
            : null;
        return report;
      })
      .catch((err) => {
        this.lastRunAt = now.toISOString();
        this.lastError =
          err instanceof Error ? err.message : 'Error de scheduler desconocido.';
        logServerError('DailyChallengeScheduler run failed', err);
        return {
          baseDateUtc: getCurrentUtcDateString(now),
          horizonDays: this.horizonDays,
          datesChecked: [],
          createdDates: [],
          existingDates: [],
          failedDates: [{ date: getCurrentUtcDateString(now), reason: this.lastError }],
        };
      })
      .finally(() => {
        this.inFlight = null;
      });

    this.inFlight = run;
    return run;
  }
}
