import crypto from 'node:crypto';
import { normalizeAnswerText } from '../../game/matcher.ts';
import { getCuratedQuestionCatalogForTopic } from '../../game/questionBank.ts';
import { getTopicById } from '../../game/catalog.ts';
import type { TowerQuestion } from '../../game/types.ts';
import { buildStableQuestionKey } from '../answerLearningService.ts';
import type { PlayerQuestionResolution } from '../db/questionAnalyticsRepository.ts';

/**
 * Local-mode (Classic / Infinite / Survival local / Versus local) result reporting.
 *
 * Everything a browser sends is UNTRUSTED. This module:
 *  - never accepts trust/origin/event identifiers from the client,
 *  - resolves each reported question against the server's own curated catalog,
 *  - validates reported canonical ids against that question's own knownAnswers,
 *  - always classifies the output as `low_confidence`.
 */

export const LOCAL_REPORT_LIMITS = {
  maxEntriesPerBatch: 60,
  maxPromptLength: 400,
  maxFloor: 60,
  maxAttemptsPerEntry: 20,
  maxBodyBytes: 32 * 1024,
} as const;

const REPORT_ALLOWED_KEYS = new Set(['reportId', 'mode', 'entries']);
const ENTRY_ALLOWED_KEYS = new Set([
  'topicId',
  'prompt',
  'floor',
  'resolution',
  'attempts',
  'canonicalId',
  'solveTimeMs',
]);
const ALLOWED_MODES = new Set(['classic', 'infinite', 'survival', 'versus']);
const ALLOWED_RESOLUTIONS = new Set<PlayerQuestionResolution>([
  'solved',
  'failed',
  'no_response',
]);

export interface ValidatedLocalReportEntry {
  question: TowerQuestion;
  floor: number;
  resolution: PlayerQuestionResolution;
  attempts: number;
  canonicalId: string | null;
  solveTimeMs: number | null;
  eventId: string;
}

export interface ValidatedLocalReport {
  reportId: string;
  mode: 'classic' | 'infinite' | 'survival' | 'versus';
  entries: ValidatedLocalReportEntry[];
  rejectedEntries: number;
}

export type LocalReportOutcome =
  | { ok: true; value: ValidatedLocalReport }
  | { ok: false; status: number; code: string; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const catalogIndexCache = new Map<string, Map<string, TowerQuestion>>();

function getCatalogIndex(topicId: string): Map<string, TowerQuestion> {
  let index = catalogIndexCache.get(topicId);
  if (!index) {
    index = new Map<string, TowerQuestion>();
    for (const q of getCuratedQuestionCatalogForTopic(topicId)) {
      index.set(buildStableQuestionKey(topicId, q.prompt), q);
    }
    catalogIndexCache.set(topicId, index);
  }
  return index;
}

function fail(status: number, code: string, error: string): LocalReportOutcome {
  return { ok: false, status, code, error };
}

export function validateLocalReportPayload(body: unknown): LocalReportOutcome {
  if (!isPlainObject(body)) {
    return fail(400, 'INVALID_BODY', 'Cuerpo JSON inválido.');
  }
  for (const key of Object.keys(body)) {
    if (!REPORT_ALLOWED_KEYS.has(key)) {
      return fail(400, 'UNKNOWN_FIELD', 'La solicitud contiene campos no permitidos.');
    }
  }

  const reportId = body.reportId;
  if (
    typeof reportId !== 'string' ||
    !/^[A-Za-z0-9_-]{16,64}$/.test(reportId)
  ) {
    return fail(400, 'INVALID_REPORT_ID', 'Identificador de reporte inválido.');
  }

  if (typeof body.mode !== 'string' || !ALLOWED_MODES.has(body.mode)) {
    return fail(400, 'INVALID_MODE', 'Modo de juego inválido.');
  }

  if (!Array.isArray(body.entries) || body.entries.length === 0) {
    return fail(400, 'INVALID_ENTRIES', 'El reporte no contiene entradas.');
  }
  if (body.entries.length > LOCAL_REPORT_LIMITS.maxEntriesPerBatch) {
    return fail(413, 'BATCH_TOO_LARGE', 'El lote de estadísticas excede el tamaño máximo.');
  }

  const entries: ValidatedLocalReportEntry[] = [];
  const seenKeys = new Set<string>();
  let rejected = 0;

  for (const raw of body.entries) {
    if (!isPlainObject(raw)) {
      rejected += 1;
      continue;
    }
    if (Object.keys(raw).some((k) => !ENTRY_ALLOWED_KEYS.has(k))) {
      rejected += 1;
      continue;
    }

    const { topicId, prompt, floor, resolution, attempts, canonicalId, solveTimeMs } = raw;

    if (
      typeof topicId !== 'string' ||
      !getTopicById(topicId) ||
      typeof prompt !== 'string' ||
      prompt.length === 0 ||
      prompt.length > LOCAL_REPORT_LIMITS.maxPromptLength
    ) {
      rejected += 1;
      continue;
    }

    if (
      typeof floor !== 'number' ||
      !Number.isInteger(floor) ||
      floor < 1 ||
      floor > LOCAL_REPORT_LIMITS.maxFloor
    ) {
      rejected += 1;
      continue;
    }

    if (
      typeof resolution !== 'string' ||
      !ALLOWED_RESOLUTIONS.has(resolution as PlayerQuestionResolution)
    ) {
      rejected += 1;
      continue;
    }

    if (
      typeof attempts !== 'number' ||
      !Number.isInteger(attempts) ||
      attempts < 0 ||
      attempts > LOCAL_REPORT_LIMITS.maxAttemptsPerEntry
    ) {
      rejected += 1;
      continue;
    }

    // The server — not the browser — decides whether this question exists.
    const question = getCatalogIndex(topicId).get(
      buildStableQuestionKey(topicId, prompt)
    );
    if (!question) {
      rejected += 1;
      continue;
    }

    let safeCanonicalId: string | null = null;
    if (resolution === 'solved') {
      if (attempts < 1) {
        rejected += 1;
        continue;
      }
      if (typeof canonicalId === 'string' && canonicalId.length > 0) {
        const known = question.knownAnswers.find((k) => k.canonicalId === canonicalId);
        if (!known) {
          // Unknown canonical id for this exact question: drop the entry entirely
          // rather than recording a fabricated entity.
          rejected += 1;
          continue;
        }
        safeCanonicalId = known.canonicalId;
      }
    } else if (resolution === 'no_response' && attempts !== 0) {
      rejected += 1;
      continue;
    } else if (resolution === 'failed' && attempts < 1) {
      rejected += 1;
      continue;
    }

    let safeSolveTime: number | null = null;
    if (
      resolution === 'solved' &&
      typeof solveTimeMs === 'number' &&
      Number.isFinite(solveTimeMs) &&
      solveTimeMs >= 0 &&
      solveTimeMs <= 60_000
    ) {
      safeSolveTime = Math.round(solveTimeMs);
    }

    const questionKey = buildStableQuestionKey(topicId, prompt);
    // One entry per (question, floor) inside a report: repeated entries cannot inflate counters.
    const dedupInReport = `${questionKey}|${floor}`;
    if (seenKeys.has(dedupInReport)) {
      rejected += 1;
      continue;
    }
    seenKeys.add(dedupInReport);

    // Server-derived event id: report + question + floor. A replayed report maps to the same ids.
    const eventId = crypto
      .createHash('sha256')
      .update(`local|${reportId}|${normalizeAnswerText(prompt)}|${topicId}|${floor}`, 'utf8')
      .digest('hex')
      .slice(0, 48);

    entries.push({
      question,
      floor,
      resolution: resolution as PlayerQuestionResolution,
      attempts,
      canonicalId: safeCanonicalId,
      solveTimeMs: safeSolveTime,
      eventId,
    });
  }

  return {
    ok: true,
    value: {
      reportId,
      mode: body.mode as ValidatedLocalReport['mode'],
      entries,
      rejectedEntries: rejected,
    },
  };
}
