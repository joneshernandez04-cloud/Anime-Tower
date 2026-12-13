import { slugifyCanonicalId } from '../game/matcher';
import type {
  GameSummary,
  LevelOutcome,
  VersusMatchSummary,
} from '../game/types';

/**
 * Local-mode statistics reporting (browser side).
 *
 * The client only DESCRIBES what happened in a finished local run. The server decides
 * whether each question exists in its curated catalog, which canonical ids are valid and
 * how the data is classified (always `low_confidence`). Nothing here is proof of anything.
 */

export interface LocalStatsReportEntry {
  topicId: string;
  prompt: string;
  floor: number;
  resolution: 'solved' | 'failed' | 'no_response';
  attempts: number;
  canonicalId?: string;
  solveTimeMs?: number;
}

export interface LocalStatsReport {
  reportId: string;
  mode: 'classic' | 'infinite' | 'survival' | 'versus';
  entries: LocalStatsReportEntry[];
}

const MAX_ENTRIES = 60;

export function createReportId(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function outcomeToEntry(
  topicId: string,
  outcome: LevelOutcome
): LocalStatsReportEntry | null {
  // Questions the player never reached were never presented: they are not exposures.
  if (outcome.status === 'unreached' || !outcome.prompt) return null;

  if (outcome.status === 'completed') {
    return {
      topicId,
      prompt: outcome.prompt,
      floor: outcome.level,
      resolution: 'solved',
      attempts: Math.max(1, outcome.attempts),
      canonicalId: outcome.acceptedAnswer
        ? slugifyCanonicalId(outcome.acceptedAnswer)
        : undefined,
      solveTimeMs: Math.max(0, Math.round(outcome.timeUsedSeconds * 1000)),
    };
  }

  // A failed level with zero attempts means the timer ran out without any answer.
  return {
    topicId,
    prompt: outcome.prompt,
    floor: outcome.level,
    resolution: outcome.attempts > 0 ? 'failed' : 'no_response',
    attempts: Math.max(0, outcome.attempts),
  };
}

export function buildReportFromEntries(
  mode: 'classic' | 'infinite' | 'survival' | 'versus',
  entries: readonly LocalStatsReportEntry[]
): LocalStatsReport | null {
  const sliced = entries.slice(0, MAX_ENTRIES);
  if (sliced.length === 0) return null;
  return {
    reportId: createReportId(),
    mode,
    entries: sliced,
  };
}

export function buildReportFromGameSummary(
  summary: GameSummary
): LocalStatsReport | null {
  const entries = summary.outcomes
    .map((o) => outcomeToEntry(summary.topicId, o))
    .filter((e): e is LocalStatsReportEntry => e !== null)
    .slice(0, MAX_ENTRIES);
  if (entries.length === 0) return null;
  return {
    reportId: createReportId(),
    mode: summary.gameMode === 'infinite' ? 'infinite' : 'classic',
    entries,
  };
}

export function buildReportFromVersusSummary(
  summary: VersusMatchSummary
): LocalStatsReport | null {
  const entries = summary.outcomes
    .map((o) => outcomeToEntry(summary.topicId, o))
    .filter((e): e is LocalStatsReportEntry => e !== null)
    .slice(0, MAX_ENTRIES);
  if (entries.length === 0) return null;
  return {
    reportId: createReportId(),
    mode: 'versus',
    entries,
  };
}

/** Fire-and-forget: never throws, never delays the results screen. */
export function sendLocalStatsReport(report: LocalStatsReport | null): void {
  if (!report || typeof fetch !== 'function') return;
  try {
    void fetch('/api/stats/local-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Reporting is best-effort and must never affect gameplay.
  }
}
