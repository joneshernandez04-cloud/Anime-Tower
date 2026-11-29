import {
  buildInfiniteLocalFallbackQuestion,
  buildLocalTowerQuestions,
  selectPredictiveFloor7Question,
} from '../game/questionBank';
import { validateAnswerLocally } from '../game/matcher';
import { LOCAL_BANK_MAX_FLOOR } from '../game/scoring';
import type {
  TowerQuestion,
  UsedAnswerRecord,
  ValidationResult,
} from '../game/types';

export interface FetchTowerQuestionsResult {
  questions: TowerQuestion[];
  source: 'gemini' | 'local';
  warning?: string;
}

/* ============================================================================
   RESILIENT NETWORK STATE, EXPONENTIAL BACKOFF RETRY & AUTOMATIC RECONNECTION
   Ensures uninterrupted gameplay even across temporary network dropouts or
   transient backend hiccups by falling back cleanly to the local engine and
   probing /api/health automatically to recover AI capabilities.
   ============================================================================ */

interface NetworkState {
  degradedUntil: number;
  consecutiveFailures: number;
  reconnectTimerId: ReturnType<typeof setTimeout> | null;
  probeInFlight: boolean;
}

const networkState: NetworkState = {
  degradedUntil: 0,
  consecutiveFailures: 0,
  reconnectTimerId: null,
  probeInFlight: false,
};

const MAX_RECONNECT_BACKOFF_MS = 30_000;
const BASE_RECONNECT_BACKOFF_MS = 3_000;

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isNetworkDegraded(): boolean {
  if (isBrowserOffline()) return true;
  return Date.now() < networkState.degradedUntil;
}

function markNetworkHealthy(): void {
  networkState.consecutiveFailures = 0;
  networkState.degradedUntil = 0;
  if (networkState.reconnectTimerId !== null) {
    clearTimeout(networkState.reconnectTimerId);
    networkState.reconnectTimerId = null;
  }
}

function scheduleHealthProbe(): void {
  if (
    typeof window === 'undefined' ||
    networkState.reconnectTimerId !== null ||
    networkState.probeInFlight
  ) {
    return;
  }

  const delayMs = Math.min(
    MAX_RECONNECT_BACKOFF_MS,
    BASE_RECONNECT_BACKOFF_MS * Math.pow(2, Math.max(0, networkState.consecutiveFailures - 1))
  );

  networkState.reconnectTimerId = setTimeout(() => {
    networkState.reconnectTimerId = null;
    void probeBackendHealth();
  }, delayMs);
}

function markNetworkFailure(): void {
  networkState.consecutiveFailures = Math.min(
    networkState.consecutiveFailures + 1,
    6
  );
  // Short circuit-breaker window so subsequent floors fall back instantly
  // instead of stalling the 30-second countdown timer.
  const cooldownMs = Math.min(
    MAX_RECONNECT_BACKOFF_MS,
    BASE_RECONNECT_BACKOFF_MS * Math.pow(2, networkState.consecutiveFailures - 1)
  );
  networkState.degradedUntil = Date.now() + cooldownMs;
  scheduleHealthProbe();
}

export async function probeBackendHealth(): Promise<boolean> {
  if (isBrowserOffline() || networkState.probeInFlight) {
    return false;
  }
  networkState.probeInFlight = true;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4000);

  try {
    const res = await fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (res.ok) {
      markNetworkHealthy();
      return true;
    }
    scheduleHealthProbe();
    return false;
  } catch {
    clearTimeout(timeoutId);
    scheduleHealthProbe();
    return false;
  } finally {
    networkState.probeInFlight = false;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    networkState.degradedUntil = 0;
    void probeBackendHealth();
  });
  window.addEventListener('offline', () => {
    networkState.degradedUntil = Date.now() + MAX_RECONNECT_BACKOFF_MS;
  });
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

async function postJsonWithRetry<T>(
  url: string,
  payload: unknown,
  options: { timeoutMs: number; maxRetries: number; retryBaseDelayMs?: number }
): Promise<T> {
  const retryBase = options.retryBaseDelayMs ?? 320;
  let lastError: unknown;

  for (let attempt = 0; attempt <= options.maxRetries; attempt += 1) {
    const controller = new AbortController();
    const attemptTimeout =
      attempt === 0
        ? options.timeoutMs
        : Math.max(4000, Math.floor(options.timeoutMs * 0.65));
    const timeoutId = setTimeout(() => controller.abort(), attemptTimeout);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        if (isRetryableStatus(response.status) && attempt < options.maxRetries) {
          await waitMs(retryBase * Math.pow(2, attempt));
          continue;
        }
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as T;
      markNetworkHealthy();
      return data;
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = error;
      if (attempt < options.maxRetries && !isBrowserOffline()) {
        await waitMs(retryBase * Math.pow(2, attempt));
        continue;
      }
    }
  }

  markNetworkFailure();
  throw lastError ?? new Error('Network request failed');
}

/* ============================================================================
   PUBLIC GAMEPLAY NETWORK ENDPOINTS (WITH ZERO-INTERRUPTION LOCAL FALLBACK)
   ============================================================================ */

export async function fetchTowerQuestions(params: {
  topicId: string;
  recentPrompts: string[];
  recentQuestionIds: string[];
  useAiGeneration: boolean;
}): Promise<FetchTowerQuestionsResult> {
  // Pisos 1–7 siempre se sirven desde el banco curado local en todos los modos.
  return {
    questions: buildLocalTowerQuestions(
      params.topicId,
      params.recentQuestionIds
    ),
    source: 'local',
  };
}

export async function fetchInfiniteNextQuestions(params: {
  topicId: string;
  startLevel: number;
  count: number;
  usedAnswers: UsedAnswerRecord[];
  askedPrompts: string[];
  alreadyTargetedIds: string[];
  useAiGeneration: boolean;
}): Promise<FetchTowerQuestionsResult> {
  const buildLocalBatch = (): FetchTowerQuestionsResult => {
    const batch: TowerQuestion[] = [];
    const seenPrompts = [...params.askedPrompts];
    const targetedIds = [...params.alreadyTargetedIds];
    for (let i = 0; i < params.count; i += 1) {
      const targetLevel = params.startLevel + i;
      const q =
        targetLevel === LOCAL_BANK_MAX_FLOOR
          ? selectPredictiveFloor7Question({
              topicId: params.topicId,
              usedAnswers: params.usedAnswers,
              askedPrompts: seenPrompts,
              alreadyTargetedIds: targetedIds,
            })
          : buildInfiniteLocalFallbackQuestion({
              topicId: params.topicId,
              targetLevel,
              usedAnswers: params.usedAnswers,
              askedPrompts: seenPrompts,
              alreadyTargetedIds: targetedIds,
            });
      seenPrompts.push(q.prompt);
      if (q.mostObviousCanonicalId) {
        targetedIds.push(q.mostObviousCanonicalId);
      }
      batch.push(q);
    }
    return { questions: batch, source: 'local' };
  };

  // Pisos 1–7 siempre salen del banco local sin consumir cuota de IA.
  const endLevel = params.startLevel + Math.max(1, params.count) - 1;
  if (endLevel <= LOCAL_BANK_MAX_FLOOR) {
    return buildLocalBatch();
  }

  if (!params.useAiGeneration || isNetworkDegraded()) {
    if (isNetworkDegraded()) {
      scheduleHealthProbe();
    }
    return buildLocalBatch();
  }

  try {
    const data = await postJsonWithRetry<FetchTowerQuestionsResult>(
      '/api/questions/infinite-next',
      params,
      { timeoutMs: 18_000, maxRetries: 1, retryBaseDelayMs: 400 }
    );
    if (!Array.isArray(data.questions) || data.questions.length === 0) {
      throw new Error('Lote infinito vacío.');
    }
    return data;
  } catch {
    return buildLocalBatch();
  }
}

export async function validatePlayerAnswer(params: {
  userAnswer: string;
  question: TowerQuestion;
  usedAnswers: UsedAnswerRecord[];
  confidenceThreshold: number;
}): Promise<ValidationResult> {
  // Fast local check first so known answers and duplicates respond instantaneously (<5ms)
  const localVerdict = validateAnswerLocally(
    params.userAnswer,
    params.question,
    params.usedAnswers
  );
  if (localVerdict) {
    return localVerdict;
  }

  if (isBrowserOffline()) {
    scheduleHealthProbe();
    return {
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: 0,
      reason:
        'Sin conexión para validar respuestas fuera del banco local. Prueba con otra respuesta conocida sin penalización.',
      alreadyUsed: false,
      source: 'local',
      connectionError: true,
    };
  }

  try {
    return await postJsonWithRetry<ValidationResult>(
      '/api/answers/validate',
      params,
      { timeoutMs: 9_000, maxRetries: 1, retryBaseDelayMs: 280 }
    );
  } catch {
    return {
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: 0,
      reason:
        'Sin conexión con el validador IA. Intenta con otra respuesta o vuelve a enviar sin penalización.',
      alreadyUsed: false,
      source: 'local',
      connectionError: true,
    };
  }
}
