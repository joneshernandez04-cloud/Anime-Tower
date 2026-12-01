import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getTopicById } from '../game/catalog.ts';
import {
  findUsedCollision,
  normalizeAnswerText,
  slugifyCanonicalId,
  validateAnswerLocally,
} from '../game/matcher.ts';
import {
  analyzeAnswerHistory,
  type FactAuditQuestionResult,
  getDifficultyTagForFloor,
  haveNearIdenticalAnswerSet,
  isNearDuplicatePrompt,
  pruneAndValidateCandidateAnswers,
  sanitizeInfinitePrompt,
  validateInfinitePromptQuality,
} from '../game/infiniteEngine.ts';
import {
  buildInfiniteLocalFallbackQuestion,
  buildLocalTowerQuestions,
  getThematicQuestionPool,
  selectPredictiveFloor7Question,
} from '../game/questionBank.ts';
import {
  getDifficultyForLevel,
  getInfiniteTrapTier,
  LOCAL_BANK_MAX_FLOOR,
} from '../game/scoring.ts';
import type {
  KnownAnswer,
  QuestionDifficultyTag,
  TowerQuestion,
  UsedAnswerRecord,
  ValidationResult,
} from '../game/types.ts';

type FreeTierModel = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
type RuntimeModelId = FreeTierModel | (string & {});

const GENERATION_MODEL_ORDER: FreeTierModel[] = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
];

const VALIDATION_MODEL_ORDER: FreeTierModel[] = [
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
];

const AUDIT_MODEL_ORDER: FreeTierModel[] = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
];

const DAILY_QUOTA_COOLDOWN_MS = 10 * 60 * 1000;
const SHORT_RATE_LIMIT_COOLDOWN_MS = 5 * 1000;
const DISCOVERED_MODELS_TTL_MS = 30 * 60 * 1000;
const modelCooldownUntil = new Map<string, number>();

let discoveredFallbackModelsCache: {
  models: string[];
  fetchedAt: number;
} | null = null;

interface CachedValidationEntry {
  isValid: boolean;
  canonicalAnswer: string;
  canonicalId: string;
  confidence: number;
  reason: string;
  cachedAt: number;
}

const VALIDATION_CACHE_MAX_ENTRIES = 1500;
const VALIDATION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const validationVerdictCache = new Map<string, CachedValidationEntry>();

function buildValidationCacheKey(
  topicId: string,
  prompt: string,
  userAnswer: string
): string {
  return `${topicId}|${normalizeAnswerText(prompt)}|${normalizeAnswerText(userAnswer)}`;
}

function getCachedValidation(
  key: string
): CachedValidationEntry | null {
  const hit = validationVerdictCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.cachedAt > VALIDATION_CACHE_TTL_MS) {
    validationVerdictCache.delete(key);
    return null;
  }
  // Refresh LRU order
  validationVerdictCache.delete(key);
  validationVerdictCache.set(key, hit);
  return hit;
}

function setCachedValidation(key: string, entry: CachedValidationEntry): void {
  if (validationVerdictCache.size >= VALIDATION_CACHE_MAX_ENTRIES) {
    const oldestKey = validationVerdictCache.keys().next().value;
    if (oldestKey) {
      validationVerdictCache.delete(oldestKey);
    }
  }
  validationVerdictCache.set(key, entry);
}

let cachedClient: GoogleGenAI | null = null;

function getCleanGeminiApiKey(): string | null {
  const raw = process.env.GEMINI_API_KEY?.trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^["']+|["']+$/g, '').trim();
  if (!cleaned || cleaned === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return cleaned;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = getCleanGeminiApiKey();
  if (!apiKey) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

function getErrorText(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name} ${error.message}`;
  }
  return String(error ?? '');
}

function isQuotaExhaustedError(error: unknown): boolean {
  const text = getErrorText(error);
  return (
    text.includes('429') ||
    text.includes('RESOURCE_EXHAUSTED') ||
    text.includes('Quota exceeded') ||
    text.includes('rate-limit')
  );
}

function isApiKeyError(error: unknown): boolean {
  const text = getErrorText(error);
  return (
    text.includes('API_KEY_INVALID') ||
    text.includes('API key not valid') ||
    text.includes('PERMISSION_DENIED') ||
    text.includes('403')
  );
}

function isDeprecatedOrNonTextModel(modelName: string): boolean {
  const lower = modelName.toLowerCase();
  if (!lower.startsWith('gemini-')) return true;
  if (
    lower.startsWith('gemini-1.0') ||
    lower.startsWith('gemini-1.5') ||
    lower.startsWith('gemini-2.0') ||
    lower === 'gemini-pro' ||
    lower === 'gemini-pro-vision'
  ) {
    return true;
  }
  const blockedFragments = [
    'embedding',
    'imagen',
    'image',
    'veo',
    'tts',
    'audio',
    'live',
    'transcribe',
    'translate',
    'lyria',
    'omni',
    'genie',
    'robotics',
    'computer-use',
    'aqa',
    'vision',
    'exp-image',
  ];
  return blockedFragments.some((frag) => lower.includes(frag));
}

export function rankDiscoveredGeminiModels(rawModelNames: string[]): string[] {
  const normalized = Array.from(
    new Set(
      rawModelNames
        .map((name) => name.replace(/^models\//i, '').trim())
        .filter((name) => name.length > 0 && !isDeprecatedOrNonTextModel(name))
    )
  );

  const scoreModel = (name: string): number => {
    const lower = name.toLowerCase();
    let score = 0;
    if (lower.includes('flash-lite')) score += 400;
    else if (lower.includes('hydrogen')) score += 360;
    else if (lower.includes('flash')) score += 300;
    else if (lower.includes('pro')) score += 120;

    if (lower.includes('gemini-4')) score += 80;
    else if (lower.includes('gemini-3.1')) score += 70;
    else if (lower.includes('gemini-3')) score += 60;
    else if (lower.includes('gemini-2.5')) score += 50;

    if (lower.includes('preview')) score -= 10;
    if (lower.includes('exp')) score -= 25;
    if (lower.includes('thinking')) score -= 40;
    return score;
  };

  return normalized.sort((a, b) => scoreModel(b) - scoreModel(a));
}

export function extractJsonObjectText(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '{}';

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

export function buildThinkingConfigForModel(
  model: string,
  level: 'minimal' | 'low'
): { thinkingLevel: ThinkingLevel } | undefined {
  const lower = model.toLowerCase();
  if (lower === 'gemini-3.1-flash-lite' || lower.startsWith('gemini-3.1-flash-lite-')) {
    return {
      thinkingLevel:
        level === 'minimal' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
    };
  }
  if (
    lower === 'gemini-4-hydrogen' ||
    lower.startsWith('gemini-4-') ||
    lower.startsWith('gemini-3-') ||
    lower.startsWith('gemini-3.')
  ) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  return undefined;
}

function getOptionalOverrideModel(): string | null {
  const raw = process.env.GEMINI_MODEL?.trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^["']+|["']+$/g, '').replace(/^models\//i, '').trim();
  if (!cleaned || isDeprecatedOrNonTextModel(cleaned)) return null;
  return cleaned;
}

async function discoverRuntimeFallbackModels(
  ai: GoogleGenAI,
  alreadyTried: Set<string>
): Promise<string[]> {
  const now = Date.now();
  if (
    discoveredFallbackModelsCache &&
    now - discoveredFallbackModelsCache.fetchedAt < DISCOVERED_MODELS_TTL_MS
  ) {
    return discoveredFallbackModelsCache.models.filter((m) => !alreadyTried.has(m));
  }

  try {
    const pager = await withCallTimeout(ai.models.list(), 5500, 'models.list');
    const names: string[] = [];
    for await (const model of pager) {
      const supported = Array.isArray(model.supportedActions)
        ? model.supportedActions
        : [];
      const canGenerate =
        supported.length === 0 ||
        supported.some((act) => act.toLowerCase().includes('generatecontent'));
      if (canGenerate && typeof model.name === 'string') {
        names.push(model.name);
      }
      if (names.length >= 60) break;
    }
    const ranked = rankDiscoveredGeminiModels(names).slice(0, 4);
    discoveredFallbackModelsCache = { models: ranked, fetchedAt: now };
    if (ranked.length > 0) {
      console.info(
        `[ANIME TOWER] Discovered active Gemini fallback models: ${ranked.join(', ')}`
      );
    }
    return ranked.filter((m) => !alreadyTried.has(m));
  } catch (listError) {
    console.warn(
      '[ANIME TOWER] Could not list runtime fallback models:',
      getErrorText(listError)
    );
    return [];
  }
}

function isModelUnavailableError(error: unknown): boolean {
  const text = getErrorText(error);
  return (
    text.includes('404') ||
    text.includes('NOT_FOUND') ||
    text.includes('is not found') ||
    text.includes('not supported for generateContent') ||
    text.includes('Model not found')
  );
}

function isBadRequestModelConfigError(error: unknown): boolean {
  const text = getErrorText(error);
  return (
    text.includes('400') &&
    (text.includes('INVALID_ARGUMENT') ||
      text.includes('thinking') ||
      text.includes('not supported'))
  );
}

function withCallTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`TIMEOUT (${timeoutMs}ms) on ${label}`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function getOrderedAvailableModels(preferred: RuntimeModelId[]): RuntimeModelId[] {
  const now = Date.now();
  const override = getOptionalOverrideModel();
  const baseList: RuntimeModelId[] = override
    ? [override, ...preferred.filter((m) => m !== override)]
    : preferred;
  const ready = baseList.filter(
    (model) => (modelCooldownUntil.get(model) ?? 0) <= now
  );
  // If every model is currently in cooldown, still attempt them in preferred order
  // in case a short per-minute limit just recovered.
  return ready.length > 0 ? ready : baseList;
}

async function runAcrossModels<T>(
  preferredModels: RuntimeModelId[],
  execute: (model: RuntimeModelId) => Promise<T>,
  options: {
    timeoutMs?: number;
    maxRetriesPerModel?: number;
    aiForDiscovery?: GoogleGenAI;
  } = {}
): Promise<T> {
  const initialModels = getOrderedAvailableModels(preferredModels);
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxRetriesPerModel = options.maxRetriesPerModel ?? 1;
  const tried = new Set<string>();
  let lastError: unknown;
  let sawUnavailable = false;

  const tryModelList = async (models: RuntimeModelId[]): Promise<{ ok: true; value: T } | { ok: false }> => {
    for (const model of models) {
      tried.add(model);
      for (let attempt = 0; attempt <= maxRetriesPerModel; attempt += 1) {
        try {
          const value = await withCallTimeout(execute(model), timeoutMs, model);
          return { ok: true, value };
        } catch (error) {
          lastError = error;

          if (isApiKeyError(error)) {
            throw error;
          }

          if (isModelUnavailableError(error) || isBadRequestModelConfigError(error)) {
            sawUnavailable = true;
            modelCooldownUntil.set(model, Date.now() + DAILY_QUOTA_COOLDOWN_MS);
            console.warn(
              `[ANIME TOWER] Model ${model} unavailable/incompatible (${getErrorText(error).slice(0, 160)}); switching to fallback model.`
            );
            break;
          }

          if (isQuotaExhaustedError(error)) {
            const errText = getErrorText(error);
            const isDailyLimit =
              errText.includes('PerDay') ||
              errText.includes('per day') ||
              errText.includes('daily');
            if (!isDailyLimit && attempt < maxRetriesPerModel) {
              await new Promise((resolve) => setTimeout(resolve, 900));
              continue;
            }
            const cooldownMs = isDailyLimit
              ? DAILY_QUOTA_COOLDOWN_MS
              : SHORT_RATE_LIMIT_COOLDOWN_MS;
            modelCooldownUntil.set(model, Date.now() + cooldownMs);
            console.warn(
              `[ANIME TOWER] Model ${model} quota/rate-limited (429, daily=${isDailyLimit}); switching to fallback model.`
            );
            break;
          }

          if (getErrorText(error).includes('TIMEOUT')) {
            console.warn(
              `[ANIME TOWER] Model ${model} timed out after ${timeoutMs}ms; switching to fallback model.`
            );
            break;
          }

          if (attempt < maxRetriesPerModel) {
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
        }
      }
    }
    return { ok: false };
  };

  const primaryResult = await tryModelList(initialModels);
  if (primaryResult.ok) {
    return primaryResult.value;
  }

  // If primary configured models returned 404/NOT_FOUND (e.g. external API key tier on Render),
  // dynamically discover active non-deprecated Gemini models enabled for this key.
  if (sawUnavailable && options.aiForDiscovery) {
    const discovered = await discoverRuntimeFallbackModels(
      options.aiForDiscovery,
      tried
    );
    if (discovered.length > 0) {
      const fallbackResult = await tryModelList(discovered);
      if (fallbackResult.ok) {
        return fallbackResult.value;
      }
    }
  }

  throw lastError;
}

export interface GenerateTowerResponse {
  questions: TowerQuestion[];
  source: 'gemini' | 'local';
  warning?: string;
}

export async function generateTowerQuestionsWithAI(params: {
  topicId: string;
  recentPrompts?: string[];
  recentQuestionIds?: string[];
  useAiGeneration?: boolean;
}): Promise<GenerateTowerResponse> {
  const topic = getTopicById(params.topicId);
  if (!topic) {
    throw new Error('Temática no encontrada en el catálogo.');
  }

  // Floors 1–7 ALWAYS use the curated local bank across all game modes
  // (AI generation starts exclusively at Floor 8+ based on players' answers).
  const localTowerQuestions = buildLocalTowerQuestions(
    topic.id,
    params.recentQuestionIds ?? params.recentPrompts ?? []
  );

  return {
    questions: localTowerQuestions,
    source: 'local',
  };
}

interface RawInfiniteQuestion {
  level: number;
  targetedHistoryAnswer: string;
  trapStrategy: string;
  difficultyTag: string;
  thematicTags: string[];
  prompt: string;
  mostObviousAnswer: string;
  trapSourceLevel: number;
  estimatedTotalCanonicalCount?: number;
  knownAnswers: Array<{
    canonicalName: string;
    aliases: string[];
    canonEvidence?: string;
  }>;
  referenceNotes: string;
}

interface StructuralCandidate {
  targetLevel: number;
  raw: RawInfiniteQuestion;
  prompt: string;
  proposedAnswers: KnownAnswer[];
  rawMostObvious: string;
  canonEvidenceByName: Record<string, string>;
}

const VALID_DIFFICULTY_TAGS = new Set<QuestionDifficultyTag>([
  'facil',
  'medio',
  'dificil',
  'extremo',
]);

async function auditInfiniteQuestionsFactually(
  ai: GoogleGenAI,
  params: {
    topicName: string;
    topicMode: 'franchise' | 'category';
    candidates: StructuralCandidate[];
  }
): Promise<Map<number, FactAuditQuestionResult>> {
  const { topicName, topicMode, candidates } = params;
  const results = new Map<number, FactAuditQuestionResult>();
  if (candidates.length === 0) return results;

  const scopeRule =
    topicMode === 'franchise'
      ? `TODAS las respuestas deben pertenecer estrictamente al canon oficial de "${topicName}". Rechaza personajes de relleno no canónico o de otras series.`
      : `TODAS las respuestas deben pertenecer objetivamente a la categoría "${topicName}" y cumplir literalmente el enunciado.`;

  const auditSystemInstruction = [
    'Eres un AUDITOR FACTUAL EXTREMADAMENTE ESTRICTO de canon de anime para ANIME TOWER.',
    'Tu ÚNICO trabajo es cazar preguntas injustas, generales, abiertas, ambiguas, o con respuestas falsas/alucinadas ANTES de que lleguen al jugador.',
    scopeRule,
    '',
    'NORMAS ESTRICTAS DE AUDITORÍA (TOLERANCIA CERO A ALUCINACIONES Y PREGUNTAS GENERALES):',
    '1. NO tienes ningún incentivo para aprobar preguntas ni respuestas. Ante la mínima duda o imprecisión, marca `satisfiesLiterally: false`.',
    '2. EVALÚA CADA CANDIDATO POR SEPARADO contra TODAS las palabras literales de `prompt`. Si un personaje NO cumple literalmente el enunciado exacto, marca `satisfiesLiterally: false`.',
    '3. DETECCIÓN DE PREGUNTAS GENERALES (`isBroadOrGeneral`):',
    '   - Marca `isBroadOrGeneral: true` si la pregunta es abierta o genérica (ej. "Nombra un personaje de...", "Nombra un miembro de los Sombrero de Paja", "Nombra un villano", "Nombra un estudiante de la Clase 1-A") o si admite un grupo amplio en el canon.',
    '4. CONTEO REAL DEL CANON (`totalCanonicalMatchesInCanon`):',
    '   - Estima el número REAL TOTAL de respuestas canónicas válidas que existen en TODA la obra/categoría para ese enunciado (NO cuentes solo los ejemplos en `proposedAnswers`, cuenta TODAS las entidades reales del canon que lo cumplen).',
    '   - Ejemplo: Si la pregunta dice "Nombra un capitán del Gotei 13" y solo propusieron 3 ejemplos, `totalCanonicalMatchesInCanon` debe ser 13 (o más), NO 3.',
    '5. DETECCIÓN DE TRAMPAS DE PERSONAJE ÚNICO (`isSingleCharacterSignatureTrap`):',
    '   - Marca `isSingleCharacterSignatureTrap: true` si en todo el canon solo existe 1 único personaje que cumple la condición.',
    '6. `isSolvable`: marca `true` si en el canon real existen suficientes entidades verificables (al menos 2 para pisos <= 10, o al menos 1 para pisos 11+).',
    '7. `isAmbiguous`: marca `true` si la premisa es contradictoria, confusa o contiene errores factuales del canon.',
    '8. Devuelve un objeto en `candidateVerdicts` para CADA nombre exacto de `proposedAnswers`, usando el MISMO `canonicalName` exacto recibido.',
    '9. Redacta `auditSummary` y cada `canonReason` en español conciso (máximo 18 palabras).',
  ].join('\n');

  const auditPayload = JSON.stringify({
    topicName,
    topicMode,
    questionsToAudit: candidates.map((c) => ({
      level: c.targetLevel,
      prompt: c.prompt,
      proposedAnswers: c.proposedAnswers.map((a) => ({
        canonicalName: a.canonicalName,
        claimedEvidence: c.canonEvidenceByName[a.canonicalName] ?? '',
      })),
    })),
    instruction:
      'Audita factualmente cada pregunta y cada candidato en proposedAnswers. Evalúa isBroadOrGeneral y totalCanonicalMatchesInCanon con rigor total.',
  });

  const requiresDeepThinking = candidates.some((c) => c.targetLevel >= 7);

  const response = await runAcrossModels(
    AUDIT_MODEL_ORDER,
    (model) => {
      const thinkingConfig = buildThinkingConfigForModel(model, 'low');
      return ai.models.generateContent({
        model,
        contents: auditPayload,
        config: {
          systemInstruction: auditSystemInstruction,
          ...(thinkingConfig
            ? {
                thinkingConfig: requiresDeepThinking
                  ? { thinkingLevel: ThinkingLevel.MEDIUM }
                  : thinkingConfig,
              }
            : {}),
          responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            audits: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  level: { type: Type.INTEGER },
                  isSolvable: { type: Type.BOOLEAN },
                  isSingleCharacterSignatureTrap: { type: Type.BOOLEAN },
                  isAmbiguous: { type: Type.BOOLEAN },
                  isBroadOrGeneral: { type: Type.BOOLEAN },
                  totalCanonicalMatchesInCanon: { type: Type.INTEGER },
                  auditSummary: { type: Type.STRING },
                  candidateVerdicts: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        canonicalName: { type: Type.STRING },
                        satisfiesLiterally: { type: Type.BOOLEAN },
                        confidence: { type: Type.NUMBER },
                        canonReason: { type: Type.STRING },
                      },
                      required: [
                        'canonicalName',
                        'satisfiesLiterally',
                        'confidence',
                        'canonReason',
                      ],
                    },
                  },
                },
                required: [
                  'level',
                  'isSolvable',
                  'isSingleCharacterSignatureTrap',
                  'isAmbiguous',
                  'isBroadOrGeneral',
                  'totalCanonicalMatchesInCanon',
                  'auditSummary',
                  'candidateVerdicts',
                ],
              },
            },
            },
            required: ['audits'],
          },
        },
      });
    },
    { aiForDiscovery: ai }
  );

  const rawText = extractJsonObjectText(response.text ?? '{}');
  const parsed = JSON.parse(rawText) as { audits?: FactAuditQuestionResult[] };
  for (const audit of parsed.audits ?? []) {
    if (audit && typeof audit.level === 'number') {
      results.set(audit.level, audit);
    }
  }
  return results;
}

export async function generateInfiniteNextQuestionsWithAI(params: {
  topicId: string;
  startLevel: number;
  count?: number;
  usedAnswers: UsedAnswerRecord[];
  askedPrompts?: string[];
  alreadyTargetedIds?: string[];
  useAiGeneration?: boolean;
}): Promise<GenerateTowerResponse> {
  const topic = getTopicById(params.topicId);
  if (!topic) {
    throw new Error('Temática no encontrada en el catálogo.');
  }

  const count = Math.max(1, Math.min(3, Math.floor(params.count ?? 2)));
  const startLevel = Math.max(1, Math.floor(params.startLevel));
  const askedPrompts = params.askedPrompts ?? [];
  const usedAnswers = params.usedAnswers ?? [];
  const alreadyTargetedIds = params.alreadyTargetedIds ?? [];
  const databasePool = getThematicQuestionPool(topic.id);

  const buildLocalQuestionForLevel = (
    targetLevel: number,
    seenPrompts: string[],
    targetedIds: string[]
  ): TowerQuestion => {
    if (targetLevel === LOCAL_BANK_MAX_FLOOR) {
      return selectPredictiveFloor7Question({
        topicId: topic.id,
        usedAnswers,
        askedPrompts: seenPrompts,
        alreadyTargetedIds: targetedIds,
      });
    }
    return buildInfiniteLocalFallbackQuestion({
      topicId: topic.id,
      targetLevel,
      usedAnswers,
      askedPrompts: seenPrompts,
      alreadyTargetedIds: targetedIds,
    });
  };

  const buildLocalBatch = (levels?: number[]): TowerQuestion[] => {
    const targetLevels =
      levels ?? Array.from({ length: count }, (_, i) => startLevel + i);
    const batch: TowerQuestion[] = [];
    const seen = [...askedPrompts];
    const localTargeted = [...alreadyTargetedIds];
    for (const lvl of targetLevels) {
      const q = buildLocalQuestionForLevel(lvl, seen, localTargeted);
      seen.push(q.prompt);
      if (q.mostObviousCanonicalId) {
        localTargeted.push(q.mostObviousCanonicalId);
      }
      batch.push(q);
    }
    return batch;
  };

  // Floors 1–7 ALWAYS come from the local bank; AI generation starts strictly at Floor 8+
  const requestedLevels = Array.from({ length: count }, (_, i) => startLevel + i);
  const localOnlyLevels = requestedLevels.filter((lvl) => lvl <= LOCAL_BANK_MAX_FLOOR);
  const aiEligibleLevels = requestedLevels.filter((lvl) => lvl > LOCAL_BANK_MAX_FLOOR);

  if (params.useAiGeneration === false || aiEligibleLevels.length === 0) {
    return { questions: buildLocalBatch(requestedLevels), source: 'local' };
  }

  const prefilledLocalMap = new Map<number, TowerQuestion>();
  const runningAskedWithLocal = [...askedPrompts];
  const runningTargetedWithLocal = [...alreadyTargetedIds];
  const knownAskedQuestions: Array<Pick<TowerQuestion, 'prompt' | 'knownAnswers'>> = [];
  if (askedPrompts.length > 0) {
    for (const dbQ of databasePool) {
      if (isNearDuplicatePrompt(dbQ.prompt, askedPrompts)) {
        knownAskedQuestions.push({
          prompt: dbQ.prompt,
          knownAnswers: dbQ.knownAnswers,
        });
      }
    }
  }
  for (const lvl of localOnlyLevels) {
    const q = buildLocalQuestionForLevel(
      lvl,
      runningAskedWithLocal,
      runningTargetedWithLocal
    );
    prefilledLocalMap.set(lvl, q);
    runningAskedWithLocal.push(q.prompt);
    knownAskedQuestions.push({
      prompt: q.prompt,
      knownAnswers: q.knownAnswers,
    });
    if (q.mostObviousCanonicalId) {
      runningTargetedWithLocal.push(q.mostObviousCanonicalId);
    }
  }

  const ai = getGeminiClient();
  if (!ai) {
    return {
      questions: buildLocalBatch(requestedLevels),
      source: 'local',
      warning: 'Gemini no configurado en el servidor; usando base de datos temática local.',
    };
  }

  // Analyze the player's answer history BEFORE generating Floor 8+
  const historyAnalysis = analyzeAnswerHistory({
    topicId: topic.id,
    targetFloor: aiEligibleLevels[0],
    usedAnswers,
    askedPrompts: runningAskedWithLocal,
    alreadyTargetedIds: runningTargetedWithLocal,
    databasePool,
  });

  const buildFloorSpec = (level: number, targetIndex: number) => {
    const floorHistory = analyzeAnswerHistory({
      topicId: topic.id,
      targetFloor: level,
      usedAnswers,
      askedPrompts: runningAskedWithLocal,
      alreadyTargetedIds: runningTargetedWithLocal,
      databasePool,
    });
    const preferredTarget =
      floorHistory.priorityTrapTargets.length > 0
        ? floorHistory.priorityTrapTargets[
            targetIndex % floorHistory.priorityTrapTargets.length
          ]
        : undefined;

    return {
      level,
      difficultyTag: floorHistory.targetDifficultyTag,
      minUnusedEscapes: floorHistory.minUnusedEscapes,
      maxUnusedEscapes: floorHistory.maxUnusedEscapes,
      minTotalVerifiedAnswers: floorHistory.minTotalVerifiedAnswers,
      maxValidPoolSize: floorHistory.maxValidPoolSize,
      banGeneralQuestions: level >= 7,
      banSingleCharacterAbilities: level <= 10,
      trapDirective: floorHistory.trapDirective,
      preferredTarget: preferredTarget
        ? {
            canonicalName: preferredTarget.canonicalName,
            usedAtFloor: preferredTarget.usedAtFloor,
            spentOnPrompt: preferredTarget.spentOnPrompt,
            suggestedAngles: preferredTarget.suggestedAngles,
          }
        : null,
    };
  };

  const modeScope =
    topic.mode === 'franchise'
      ? `TODAS las preguntas deben pertenecer EXCLUSIVAMENTE a la franquicia de anime "${topic.name}". Jamás incluyas personajes ni obras de otra franquicia.`
      : `TODAS las preguntas deben pertenecer a la categoría/género de anime "${topic.name}" (${topic.subtitle}), pudiendo abarcar animes pertinentes.`;

  const systemInstruction = [
    'Eres el director adaptativo de ANIME TOWER para pisos avanzados (piso 8 en adelante), inspirado en Kabloom.',
    'ANTES de redactar cada pregunta, analiza `answerHistoryAnalysis` y respeta con RIGOR MATEMÁTICO las cotas `minUnusedEscapes` y `maxUnusedEscapes` de cada piso en `floorSpecs`.',
    modeScope,
    '',
    'REGLAS INQUEBRANTABLES DE CONTEO CERRADO Y NO-GENERALIDAD:',
    '1. PROHIBIDO PREGUNTAS GENERALES O ABIERTAS (desde el piso 7 en adelante):',
    '   - Jamás preguntes por "un personaje de X", "un miembro de [grupo grande]", "un villano", "un anime famoso", etc.',
    '   - Toda pregunta debe definir un UNIVERSO CANÓNICO CERRADO Y EXACTO (tríos exactos, dúos, subgrupos cerrados, hitos concretos de un arco, portadores exactos de una técnica o título).',
    '2. RESPETA ESTRICTAMENTE EL LÍMITE MÁXIMO DE RESPUESTAS POSIBLES SIN USAR (excluyendo `usedAnswers`):',
    '   - PISOS 8–10 (después de la pregunta 6): El universo canónico REAL de la pregunta, descontando lo que ya está en `usedAnswers`, DEBE dejar EXCLUSIVAMENTE entre 1 y 3 respuestas válidas posibles (`1 <= unused <= 3`). Si en todo el canon existen 4 o más respuestas sin usar, un auditor independiente la RECHAZARÁ.',
    '   - PISOS 11+ (después de la pregunta 10): El universo canónico REAL de la pregunta, descontando `usedAnswers`, DEBE dejar EXCLUSIVAMENTE 1 o 2 respuestas válidas MÁXIMO (`1 <= unused <= 2`, nunca 0, nunca 3 o más en todo el canon).',
    '   - Diseña la trampa atacando una o más entidades que el jugador YA gastó en `usedAnswers` (por ejemplo: un grupo cerrado de 3 o 4 personajes del que el jugador ya gastó 1 o 2, dejando exactamente 1–2 sin usar).',
    '3. TOLERANCIA CERO A RELLENO INVENTADO (HABRÁ AUDITORÍA FACTUAL INDEPENDIENTE):',
    '   - Incluye TODAS las respuestas canónicas que cumplen el enunciado en `knownAnswers` (incluyendo la(s) ya gastadas que sirven de trampa + las 1–3 o 1–2 respuestas sin usar), y reporta `estimatedTotalCanonicalCount` con honestidad.',
    '   - Cada elemento en `knownAnswers` DEBE incluir `canonEvidence` (1 frase concreta verificable del canon que demuestre por qué cumple LITERALMENTE el enunciado).',
    '4. PREGUNTAS ESPECÍFICAS Y NO NUMÉRICAS:',
    '   - PROHIBIDO incluir "Piso X:", "Nivel X:" o números de ronda en el enunciado.',
    '   - PROHIBIDO hacer preguntas numéricas, de conteo, edades, fechas, años de estreno o cantidades ("¿Cuántos...?", "¿En qué año...?", "antes del año 2010", "más de 2 temporadas").',
    '   - PROHIBIDO redactar adivinanzas de respuesta única ("Identifica al único guerrero que..."). Redacta SIEMPRE con "Nombra un/una..." o "Menciona un/una...".',
    '   - PROHIBIDO nombrar en el enunciado a las respuestas válidas ni mencionar qué ya usó el jugador.',
    '5. NUNCA repitas, parafrasees ni preguntes por el mismo grupo, subgrupo o conjunto de respuestas que alguna pregunta de `askedPrompts`, ni repitas conceptos dentro del mismo lote.',
    '6. `referenceNotes` conciso (máximo 12 palabras).',
    ...(topic.id === 'cultura-general'
      ? [
          '7. RESTRICCIÓN OBLIGATORIA DE TEMÁTICA: En "Cultura general del anime" está ESTRICTAMENTE PROHIBIDO formular preguntas sobre directores de anime o directores de cine de animación.',
        ]
      : topic.id === 'jojos-bizarre-adventure'
        ? [
            '7. RESTRICCIÓN OBLIGATORIA DE CANON: En "JoJo\'s Bizarre Adventure" limita TODAS las preguntas y respuestas a Partes 1–6 y ÚNICAMENTE las Etapas 1–3 emitidas del anime de Steel Ball Run (Parte 7). PROHIBIDO preguntar sobre arcos no emitidos del manga de Steel Ball Run (D4C, Love Train, Tusk Act 4, Ball Breaker) ni sobre Partes 8–9 (JoJolion, The JOJOLands).',
          ]
        : []),
  ].join('\n');

  const requestBatchFromGemini = async (
    specs: ReturnType<typeof buildFloorSpec>[],
    avoidPrompts: string[],
    correctiveNote?: string
  ): Promise<RawInfiniteQuestion[]> => {
    const userPrompt = JSON.stringify({
      topicName: topic.name,
      topicMode: topic.mode,
      answerHistoryAnalysis: {
        totalUsedCount: historyAnalysis.totalUsedCount,
        spentEntities: historyAnalysis.spentEntities.map((e) => ({
          floor: e.floor,
          canonicalName: e.canonicalName,
          spentOnPrompt: e.spentOnPrompt,
          alreadyTrapped: e.alreadyTrapped,
        })),
        priorityTrapTargets: historyAnalysis.priorityTrapTargets
          .slice(0, 6)
          .map((t) => ({
            canonicalName: t.canonicalName,
            usedAtFloor: t.usedAtFloor,
            suggestedAngles: t.suggestedAngles,
          })),
        avoidedThematicTags: historyAnalysis.avoidedThematicTags,
      },
      askedPrompts: avoidPrompts.slice(-36),
      floorSpecs: specs,
      correctiveNote,
      instruction: `Analiza el historial y genera exactamente ${specs.length} pregunta(s) de universo canónico CERRADO (PROHIBIDO preguntas generales), no numéricas, 100% verificables y cumpliendo EXACTAMENTE minUnusedEscapes <= respuestas sin usar <= maxUnusedEscapes.`,
    });

    const response = await runAcrossModels(
      GENERATION_MODEL_ORDER,
      (model) => {
        const thinkingConfig = buildThinkingConfigForModel(model, 'low');
        return ai.models.generateContent({
          model,
          contents: userPrompt,
          config: {
            systemInstruction,
            ...(thinkingConfig ? { thinkingConfig } : {}),
            responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    level: { type: Type.INTEGER },
                    targetedHistoryAnswer: { type: Type.STRING },
                    trapStrategy: { type: Type.STRING },
                    difficultyTag: { type: Type.STRING },
                    thematicTags: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    prompt: { type: Type.STRING },
                    mostObviousAnswer: { type: Type.STRING },
                    trapSourceLevel: { type: Type.INTEGER },
                    estimatedTotalCanonicalCount: { type: Type.INTEGER },
                    knownAnswers: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          canonicalName: { type: Type.STRING },
                          aliases: {
                            type: Type.ARRAY,
                            items: { type: Type.STRING },
                          },
                          canonEvidence: { type: Type.STRING },
                        },
                        required: ['canonicalName', 'aliases', 'canonEvidence'],
                      },
                    },
                    referenceNotes: { type: Type.STRING },
                  },
                  required: [
                    'level',
                    'targetedHistoryAnswer',
                    'trapStrategy',
                    'difficultyTag',
                    'thematicTags',
                    'prompt',
                    'mostObviousAnswer',
                    'trapSourceLevel',
                    'estimatedTotalCanonicalCount',
                    'knownAnswers',
                    'referenceNotes',
                  ],
                },
              },
              },
              required: ['questions'],
            },
          },
        });
      },
      { aiForDiscovery: ai }
    );

    const rawText = extractJsonObjectText(response.text ?? '{}');
    const parsed = JSON.parse(rawText) as { questions?: RawInfiniteQuestion[] };
    return Array.isArray(parsed.questions) ? parsed.questions : [];
  };

  const extractStructuralCandidate = (
    raw: RawInfiniteQuestion | undefined,
    targetLevel: number,
    runningAskedPrompts: string[],
    runningAskedAnswerSets: KnownAnswer[][]
  ): { candidate?: StructuralCandidate; rejectReason?: string } => {
    if (!raw) {
      return { rejectReason: 'pregunta faltante en la respuesta' };
    }

    const prompt = sanitizeInfinitePrompt(String(raw.prompt ?? ''));
    const quality = validateInfinitePromptQuality(
      prompt,
      runningAskedPrompts,
      targetLevel
    );
    if (!quality.ok) {
      return { rejectReason: quality.reason };
    }
    if (
      topic.id === 'cultura-general' &&
      /\b(director(?:es|as?)?|dirigid[oa]s?\s+por)\b/i.test(prompt)
    ) {
      return {
        rejectReason:
          'en Cultura general del anime están prohibidas las preguntas sobre directores',
      };
    }
    if (
      topic.id === 'jojos-bizarre-adventure' &&
      /\b(jojolion|jojolands|parte\s*[89]|part\s*[89]|gappy|jodio|wonder of u|soft\s*&\s*wet|love train|tusk act 4|ball breaker|d4c|dirty deeds done dirt cheap)\b/i.test(
        prompt
      )
    ) {
      return {
        rejectReason:
          'solo se permite contenido del anime emitido de JoJo (Partes 1-6 y Etapas 1-3 de Steel Ball Run)',
      };
    }

    const canonEvidenceByName: Record<string, string> = {};
    const proposedAnswers: KnownAnswer[] = [];
    const seenIds = new Set<string>();

    for (const ka of raw.knownAnswers ?? []) {
      if (!ka || typeof ka.canonicalName !== 'string') continue;
      const canonicalName = ka.canonicalName.trim();
      if (!canonicalName) continue;
      const canonicalId = slugifyCanonicalId(canonicalName);
      if (seenIds.has(canonicalId)) continue;
      seenIds.add(canonicalId);

      proposedAnswers.push({
        canonicalId,
        canonicalName,
        aliases: Array.isArray(ka.aliases)
          ? ka.aliases.map((a) => String(a).trim()).filter(Boolean)
          : [],
      });
      if (typeof ka.canonEvidence === 'string' && ka.canonEvidence.trim()) {
        canonEvidenceByName[canonicalName] = ka.canonEvidence.trim();
      }
    }

    const rawMostObvious =
      String(raw.mostObviousAnswer ?? '').trim() ||
      String(raw.targetedHistoryAnswer ?? '').trim() ||
      proposedAnswers[0]?.canonicalName ||
      '';
    const obviousId = slugifyCanonicalId(rawMostObvious);

    const hasObviousInList = proposedAnswers.some(
      (ka) =>
        ka.canonicalId === obviousId ||
        ka.aliases.some((alias) => slugifyCanonicalId(alias) === obviousId)
    );
    if (!hasObviousInList && rawMostObvious) {
      proposedAnswers.unshift({
        canonicalId: obviousId,
        canonicalName: rawMostObvious,
        aliases: [],
      });
    }

    const minProposed = targetLevel >= 11 ? 1 : 2;
    if (!rawMostObvious || proposedAnswers.length < minProposed) {
      return {
        rejectReason: 'faltan respuestas válidas de escape en knownAnswers',
      };
    }

    if (
      runningAskedAnswerSets.some((prevAnswers) =>
        haveNearIdenticalAnswerSet(proposedAnswers, prevAnswers)
      )
    ) {
      return {
        rejectReason: `concepto o conjunto de respuestas repetido respecto a una pregunta anterior: "${prompt}"`,
      };
    }

    return {
      candidate: {
        targetLevel,
        raw,
        prompt,
        proposedAnswers,
        rawMostObvious,
        canonEvidenceByName,
      },
    };
  };

  const evaluateBatchWithFactualAudit = async (
    rawBatch: RawInfiniteQuestion[],
    specs: ReturnType<typeof buildFloorSpec>[],
    runningAskedPrompts: string[],
    runningAskedAnswerSets: KnownAnswer[][]
  ): Promise<{
    accepted: Map<number, TowerQuestion>;
    rejectedSpecs: ReturnType<typeof buildFloorSpec>[];
    rejectionNotes: string[];
  }> => {
    const accepted = new Map<number, TowerQuestion>();
    const rejectedSpecs: ReturnType<typeof buildFloorSpec>[] = [];
    const rejectionNotes: string[] = [];
    const structuralCandidates: StructuralCandidate[] = [];
    const batchPromptsPreview = [...runningAskedPrompts];
    const batchAnswerSetsPreview = [...runningAskedAnswerSets];

    for (let idx = 0; idx < specs.length; idx += 1) {
      const spec = specs[idx];
      const targetLevel = spec.level;
      const raw =
        rawBatch.find((item) => item.level === targetLevel) ?? rawBatch[idx];
      const check = extractStructuralCandidate(
        raw,
        targetLevel,
        batchPromptsPreview,
        batchAnswerSetsPreview
      );
      if (check.candidate) {
        structuralCandidates.push(check.candidate);
        batchPromptsPreview.push(check.candidate.prompt);
        batchAnswerSetsPreview.push(check.candidate.proposedAnswers);
      } else {
        rejectedSpecs.push(buildFloorSpec(targetLevel, idx + count));
        if (check.rejectReason) {
          rejectionNotes.push(`Piso ${targetLevel}: ${check.rejectReason}`);
        }
      }
    }

    if (structuralCandidates.length === 0) {
      return { accepted, rejectedSpecs, rejectionNotes };
    }

    // Stage 2: Independent Gemini Factual Audit (fail-closed)
    let auditByLevel: Map<number, FactAuditQuestionResult>;
    try {
      auditByLevel = await auditInfiniteQuestionsFactually(ai, {
        topicName: topic.name,
        topicMode: topic.mode,
        candidates: structuralCandidates,
      });
    } catch (auditError) {
      console.warn(
        '[ANIME TOWER] Infinite Stage 2 factual audit failed (fail-closed -> fallback):',
        getErrorText(auditError)
      );
      for (const candidate of structuralCandidates) {
        rejectedSpecs.push(buildFloorSpec(candidate.targetLevel, count + 1));
        rejectionNotes.push(
          `Piso ${candidate.targetLevel}: auditoría factual no disponible`
        );
      }
      return { accepted, rejectedSpecs, rejectionNotes };
    }

    for (let idx = 0; idx < structuralCandidates.length; idx += 1) {
      const candidate = structuralCandidates[idx];
      const audit = auditByLevel.get(candidate.targetLevel);
      const pruned = pruneAndValidateCandidateAnswers({
        prompt: candidate.prompt,
        targetFloor: candidate.targetLevel,
        proposedAnswers: candidate.proposedAnswers,
        rawMostObviousAnswer: candidate.rawMostObvious,
        audit,
        usedAnswers,
      });

      if (pruned.prunedNames.length > 0) {
        console.warn(
          `[ANIME TOWER] Fact-audit pruned false answers on ${topic.id} P${candidate.targetLevel}: ${pruned.prunedNames.join(', ')}`
        );
      }

      if (!pruned.ok || !pruned.mostObvious) {
        console.warn(
          `[ANIME TOWER] Rejected AI infinite question on ${topic.id} P${candidate.targetLevel}: ${pruned.rejectReason}`
        );
        rejectedSpecs.push(buildFloorSpec(candidate.targetLevel, idx + count));
        if (pruned.rejectReason) {
          rejectionNotes.push(
            `Piso ${candidate.targetLevel}: ${pruned.rejectReason}`
          );
        }
        continue;
      }

      const matchedObvious = pruned.mostObvious;
      const verifiedAnswers = pruned.verifiedAnswers;

      if (
        runningAskedAnswerSets.some((prevAnswers) =>
          haveNearIdenticalAnswerSet(verifiedAnswers, prevAnswers)
        )
      ) {
        console.warn(
          `[ANIME TOWER] Rejected AI infinite question on ${topic.id} P${candidate.targetLevel}: answer set duplicates a prior floor`
        );
        rejectedSpecs.push(buildFloorSpec(candidate.targetLevel, idx + count));
        rejectionNotes.push(
          `Piso ${candidate.targetLevel}: las respuestas verificadas repiten una pregunta anterior`
        );
        continue;
      }

      const usedCollision = findUsedCollision(
        matchedObvious.canonicalName,
        usedAnswers,
        matchedObvious.canonicalId,
        matchedObvious.canonicalName
      );
      const rawTrapSource = Number(candidate.raw.trapSourceLevel ?? 0);
      const trapSourceLevel =
        usedCollision?.level ??
        (rawTrapSource >= 1 && rawTrapSource < candidate.targetLevel
          ? rawTrapSource
          : undefined);

      const normalizedDiffTag = normalizeAnswerText(
        String(candidate.raw.difficultyTag ?? '')
      ) as QuestionDifficultyTag;
      const difficultyTag: QuestionDifficultyTag = VALID_DIFFICULTY_TAGS.has(
        normalizedDiffTag
      )
        ? normalizedDiffTag
        : getDifficultyTagForFloor(candidate.targetLevel);

      const thematicTags = Array.isArray(candidate.raw.thematicTags)
        ? candidate.raw.thematicTags
            .map((t) => String(t).trim())
            .filter(Boolean)
            .slice(0, 4)
        : [];

      runningAskedPrompts.push(candidate.prompt);
      runningAskedAnswerSets.push(verifiedAnswers);

      accepted.set(candidate.targetLevel, {
        id: `${topic.id}-inf-ai-${candidate.targetLevel}-${Date.now()}`,
        level: candidate.targetLevel,
        topicId: topic.id,
        topicName: topic.name,
        difficulty: getDifficultyForLevel(candidate.targetLevel),
        difficultyTag,
        thematicTags,
        trapTier: getInfiniteTrapTier(candidate.targetLevel),
        prompt: candidate.prompt,
        mostObviousAnswer:
          usedCollision?.canonicalName ?? matchedObvious.canonicalName,
        mostObviousCanonicalId:
          usedCollision?.canonicalId ?? matchedObvious.canonicalId,
        trapSourceLevel,
        obviousAnswers: [
          usedCollision?.canonicalName ?? matchedObvious.canonicalName,
          ...verifiedAnswers
            .filter((k) => k.canonicalId !== matchedObvious.canonicalId)
            .slice(0, 2)
            .map((k) => k.canonicalName),
        ],
        knownAnswers: verifiedAnswers,
        referenceNotes: String(candidate.raw.referenceNotes ?? '').trim(),
      });
    }

    return { accepted, rejectedSpecs, rejectionNotes };
  };

  try {
    const generationStartedAt = Date.now();
    const initialSpecs = aiEligibleLevels.map((lvl, idx) =>
      buildFloorSpec(lvl, idx)
    );
    const firstBatch = await requestBatchFromGemini(
      initialSpecs,
      runningAskedWithLocal
    );

    const runningAskedPrompts = [...runningAskedWithLocal];
    const runningAskedAnswerSets: KnownAnswer[][] = knownAskedQuestions.map(
      (q) => q.knownAnswers
    );
    const resultsByLevel = new Map<number, TowerQuestion>(prefilledLocalMap);

    const firstEval = await evaluateBatchWithFactualAudit(
      firstBatch,
      initialSpecs,
      runningAskedPrompts,
      runningAskedAnswerSets
    );
    for (const [lvl, q] of firstEval.accepted.entries()) {
      resultsByLevel.set(lvl, q);
    }

    // Corrective retry (also audited by Stage 2) only if rejected slots remain and we are within latency budget
    const elapsedMs = Date.now() - generationStartedAt;
    if (firstEval.rejectedSpecs.length > 0 && elapsedMs < 12000) {
      try {
        const retryBatch = await requestBatchFromGemini(
          firstEval.rejectedSpecs,
          runningAskedPrompts,
          `El auditor factual rechazó el intento anterior: ${firstEval.rejectionNotes.join(' | ')}. Formula una condición de UNIVERSO CERRADO (prohibido preguntas generales y prohibido repetir conceptos o grupos de preguntas previas) con 100% veracidad canónica y cumpliendo estrictamente minUnusedEscapes <= respuestas sin usar <= maxUnusedEscapes.`
        );

        const retryEval = await evaluateBatchWithFactualAudit(
          retryBatch,
          firstEval.rejectedSpecs,
          runningAskedPrompts,
          runningAskedAnswerSets
        );
        for (const [lvl, q] of retryEval.accepted.entries()) {
          resultsByLevel.set(lvl, q);
        }
      } catch (retryError) {
        console.warn(
          '[ANIME TOWER] Infinite corrective retry skipped:',
          getErrorText(retryError)
        );
      }
    }

    const hydrated: TowerQuestion[] = [];
    const targetedIdsWithBatch = [...runningTargetedWithLocal];
    const runningAskedQuestionsList: Array<
      Pick<TowerQuestion, 'prompt' | 'knownAnswers'>
    > = [
      ...knownAskedQuestions,
      ...Array.from(resultsByLevel.values()).map((q) => ({
        prompt: q.prompt,
        knownAnswers: q.knownAnswers,
      })),
    ];
    let aiCount = 0;

    for (const targetLevel of requestedLevels) {
      const readyQuestion = resultsByLevel.get(targetLevel);
      if (readyQuestion) {
        hydrated.push(readyQuestion);
        if (readyQuestion.mostObviousCanonicalId) {
          targetedIdsWithBatch.push(readyQuestion.mostObviousCanonicalId);
        }
        if (targetLevel > LOCAL_BANK_MAX_FLOOR) {
          aiCount += 1;
        }
      } else {
        const fb =
          targetLevel === LOCAL_BANK_MAX_FLOOR
            ? selectPredictiveFloor7Question({
                topicId: topic.id,
                usedAnswers,
                askedPrompts: runningAskedPrompts,
                askedQuestions: runningAskedQuestionsList,
                alreadyTargetedIds: targetedIdsWithBatch,
              })
            : buildInfiniteLocalFallbackQuestion({
                topicId: topic.id,
                targetLevel,
                usedAnswers,
                askedPrompts: runningAskedPrompts,
                askedQuestions: runningAskedQuestionsList,
                alreadyTargetedIds: targetedIdsWithBatch,
              });
        hydrated.push(fb);
        runningAskedPrompts.push(fb.prompt);
        runningAskedQuestionsList.push({
          prompt: fb.prompt,
          knownAnswers: fb.knownAnswers,
        });
        if (fb.mostObviousCanonicalId) {
          targetedIdsWithBatch.push(fb.mostObviousCanonicalId);
        }
      }
    }

    return {
      questions: hydrated,
      source: aiCount > 0 ? 'gemini' : 'local',
    };
  } catch (error) {
    console.error(
      '[ANIME TOWER] Gemini infinite question generation fallback:',
      error
    );
    return {
      questions: buildLocalBatch(requestedLevels),
      source: 'local',
    };
  }
}

interface GeminiValidationPayload {
  isValid: boolean;
  canonicalAnswer: string;
  confidence: number;
  reason: string;
  alreadyUsed: boolean;
}

async function runGeminiJudge(
  ai: GoogleGenAI,
  params: {
    question: TowerQuestion;
    userAnswer: string;
    usedAnswers: UsedAnswerRecord[];
    strictSecondCheck: boolean;
  }
): Promise<GeminiValidationPayload> {
  const { question, userAnswer, usedAnswers, strictSecondCheck } = params;
  const topic = getTopicById(question.topicId);
  const franchiseConstraint =
    topic?.mode === 'franchise'
      ? `REGLA DE FRANQUICIA: Solo acepta respuestas que pertenezcan canónicamente a "${question.topicName}". Rechaza cualquier personaje, técnica o elemento de otro anime.`
      : `REGLA DE CATEGORÍA: La respuesta debe encajar de forma verificable y directa en la temática "${question.topicName}" y responder exactamente a la pregunta.`;

  const systemInstruction = [
    'Eres un árbitro estricto y experto en anime para el juego de trivia ANIME TOWER.',
    'Evalúa si la respuesta del jugador es objetivamente válida para la pregunta actual.',
    franchiseConstraint,
    'NORMAS OBLIGATORIAS:',
    '1. Reconoce nombres completos, abreviados, apellidos, alias oficiales, apodos, nombres de nacimiento, transliteraciones japonesas/occidentales y errores ortográficos menores.',
    '2. DETECCIÓN OBLIGATORIA DE REPETICIÓN (PRIORIDAD MÁXIMA): Antes de aprobar, revisa CADA entrada en `usedAnswers`. Si `playerAnswer` se refiere a la MISMA persona o entidad que alguna entrada de `usedAnswers` (incluyendo variantes con o sin espacios, guiones o romanizaciones — por ejemplo "Ten Shin Han", "Tenshinhan", "Ten Shinhan" y "Tien" son la MISMA entidad; "Son Goku", "Kakarotto", "Kakarot" o "Goku" son la MISMA entidad; "Naruto Uzumaki", "Naruto" o "Séptimo Hokage" son la MISMA entidad), DEBES responder `alreadyUsed: true`, `isValid: false`, y poner en `canonicalAnswer` el `canonicalName` exacto de `usedAnswers`.',
    '3. ENTIDADES NUMERADAS DISTINTAS: Respeta estrictamente los números en nombres y designaciones. "Androide 17", "Androide 18", "Androide 16", "Androide 19", "Androide 20", "Gamma 1" y "Gamma 2" son personajes COMPLETAMENTE DISTINTOS. NUNCA corrijas ni conviertas un número en otro (por ejemplo, nunca conviertas "Androide 18" en "Androide 17").',
    '4. Nunca inventes personajes ni hechos. Si es ambiguo o no existe evidencia clara en el canon, responde isValid = false.',
    '5. NUNCA reveles otras respuestas correctas en el campo `reason`.',
    '6. Redacta `reason` en español, breve (máximo 18 palabras), claro y directo.',
    '7. Asigna `confidence` entre 0.0 y 1.0 con honestidad.',
    strictSecondCheck
      ? 'MODO SEGUNDA COMPROBACIÓN ESTRICTA: Esta es una verificación de desempate. Acepta SOLO si estás completamente seguro de la veracidad canónica y de que no repite ninguna entidad usada.'
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const payload = JSON.stringify({
    topic: question.topicName,
    level: question.level,
    difficulty: question.difficulty,
    question: question.prompt,
    referenceNotes: question.referenceNotes,
    knownValidExamples: question.knownAnswers.slice(0, 12).map((a) => a.canonicalName),
    usedAnswers: usedAnswers.map((u) => ({
      level: u.level,
      canonicalName: u.canonicalName,
      rawInput: u.rawInput,
    })),
    playerAnswer: userAnswer,
  });

  const response = await runAcrossModels(
    VALIDATION_MODEL_ORDER,
    (model) => {
      const thinkingConfig = buildThinkingConfigForModel(
        model,
        strictSecondCheck ? 'low' : 'minimal'
      );

      return ai.models.generateContent({
        model,
        contents: payload,
        config: {
          systemInstruction,
          ...(thinkingConfig ? { thinkingConfig } : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isValid: { type: Type.BOOLEAN },
              canonicalAnswer: { type: Type.STRING },
              confidence: { type: Type.NUMBER },
              reason: { type: Type.STRING },
              alreadyUsed: { type: Type.BOOLEAN },
            },
            required: [
              'isValid',
              'canonicalAnswer',
              'confidence',
              'reason',
              'alreadyUsed',
            ],
          },
        },
      });
    },
    { timeoutMs: 12_000, maxRetriesPerModel: 0, aiForDiscovery: ai }
  );

  const text = extractJsonObjectText(response.text ?? '{}');
  const parsed = JSON.parse(text) as Partial<GeminiValidationPayload>;

  return {
    isValid: Boolean(parsed.isValid),
    canonicalAnswer: String(parsed.canonicalAnswer ?? '').trim(),
    confidence: Math.max(0, Math.min(1, Number(parsed.confidence ?? 0))),
    reason: String(parsed.reason ?? '').trim() || 'Evaluación completada.',
    alreadyUsed: Boolean(parsed.alreadyUsed),
  };
}

export async function validateAnswerWithAI(params: {
  userAnswer: string;
  question: TowerQuestion;
  usedAnswers: UsedAnswerRecord[];
  confidenceThreshold?: number;
}): Promise<ValidationResult> {
  const { userAnswer, question, usedAnswers } = params;
  const threshold = Math.max(
    0.55,
    Math.min(0.95, params.confidenceThreshold ?? 0.72)
  );

  // 1. Instant local check for known answers & direct canonical collisions
  const localHit = validateAnswerLocally(userAnswer, question, usedAnswers);
  if (localHit) {
    return localHit;
  }

  // 2. Check server-side validation cache (conserves Gemini quota on repeated answers)
  const cacheKey = buildValidationCacheKey(
    question.topicId,
    question.prompt,
    userAnswer
  );
  const cached = getCachedValidation(cacheKey);
  if (cached) {
    if (cached.isValid) {
      // Always verify live duplicate collision against THIS match's usedAnswers!
      const cachedCollision = findUsedCollision(
        userAnswer,
        usedAnswers,
        cached.canonicalId,
        cached.canonicalAnswer
      );
      if (cachedCollision) {
        return {
          isValid: false,
          canonicalAnswer: cachedCollision.canonicalName,
          canonicalId: cachedCollision.canonicalId,
          confidence: Math.max(cached.confidence, 0.9),
          reason: `Ya utilizaste "${cachedCollision.canonicalName}" en el nivel ${cachedCollision.level}. Prueba otra entidad.`,
          alreadyUsed: true,
          source: 'gemini',
        };
      }
      if (cached.confidence >= threshold) {
        return {
          isValid: true,
          canonicalAnswer: cached.canonicalAnswer,
          canonicalId: cached.canonicalId,
          confidence: cached.confidence,
          reason: cached.reason,
          alreadyUsed: false,
          source: 'gemini',
        };
      }
    } else if (cached.confidence >= 0.8) {
      return {
        isValid: false,
        canonicalAnswer: '',
        canonicalId: '',
        confidence: cached.confidence,
        reason: cached.reason,
        alreadyUsed: false,
        source: 'gemini',
      };
    }
  }

  // 3. Ask Gemini for broader semantic/alias/universe validation
  const ai = getGeminiClient();
  if (!ai) {
    return {
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: 0.9,
      reason:
        'Respuesta no reconocida en el banco local para esta pregunta. Intenta otra respuesta.',
      alreadyUsed: false,
      source: 'local',
    };
  }

  try {
    const startedAt = Date.now();
    let verdict = await runGeminiJudge(ai, {
      question,
      userAnswer,
      usedAnswers,
      strictSecondCheck: false,
    });

    let doubleChecked = false;

    // Second check only when Gemini is uncertain AND we still have comfortable latency budget
    if (
      verdict.isValid &&
      !verdict.alreadyUsed &&
      verdict.confidence < threshold &&
      verdict.confidence >= 0.45 &&
      Date.now() - startedAt < 4500
    ) {
      doubleChecked = true;
      try {
        verdict = await runGeminiJudge(ai, {
          question,
          userAnswer,
          usedAnswers,
          strictSecondCheck: true,
        });
      } catch (secondError) {
        console.warn(
          '[ANIME TOWER] Gemini second-check skipped after error:',
          getErrorText(secondError)
        );
      }
    }

    const canonicalName = verdict.canonicalAnswer || userAnswer.trim();
    const canonicalId = slugifyCanonicalId(canonicalName);

    // Deterministic guard: double-check canonical answer against usedAnswers locally
    const collision = findUsedCollision(
      userAnswer,
      usedAnswers,
      canonicalId,
      canonicalName
    );
    if (verdict.alreadyUsed || collision) {
      const matchedName = collision?.canonicalName ?? canonicalName;
      return {
        isValid: false,
        canonicalAnswer: matchedName,
        canonicalId: collision?.canonicalId ?? canonicalId,
        confidence: Math.max(verdict.confidence, 0.9),
        reason: collision
          ? `Ya utilizaste "${collision.canonicalName}" en el nivel ${collision.level}. Prueba otra entidad.`
          : verdict.reason || 'Esa respuesta ya fue utilizada en esta partida.',
        alreadyUsed: true,
        source: 'gemini',
        doubleChecked,
      };
    }

    if (verdict.isValid && verdict.confidence >= threshold) {
      const finalReason = verdict.reason || `Respuesta aceptada: ${canonicalName}.`;
      setCachedValidation(cacheKey, {
        isValid: true,
        canonicalAnswer: canonicalName,
        canonicalId,
        confidence: verdict.confidence,
        reason: finalReason,
        cachedAt: Date.now(),
      });
      return {
        isValid: true,
        canonicalAnswer: canonicalName,
        canonicalId,
        confidence: verdict.confidence,
        reason: finalReason,
        alreadyUsed: false,
        source: 'gemini',
        doubleChecked,
      };
    }

    const rejectReason =
      verdict.isValid && verdict.confidence < threshold
        ? 'No hay suficiente certeza para validar esa respuesta. Intenta ser más específico.'
        : verdict.reason || 'La respuesta no cumple con la pregunta actual.';

    if (!verdict.isValid && verdict.confidence >= 0.8) {
      setCachedValidation(cacheKey, {
        isValid: false,
        canonicalAnswer: '',
        canonicalId: '',
        confidence: verdict.confidence,
        reason: rejectReason,
        cachedAt: Date.now(),
      });
    }

    return {
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: verdict.confidence,
      reason: rejectReason,
      alreadyUsed: false,
      source: 'gemini',
      doubleChecked,
    };
  } catch (error) {
    const errText = getErrorText(error);
    console.error('[ANIME TOWER] Gemini validation error:', errText);

    let reason =
      'Error temporal de conexión con el validador IA. Puedes reintentar sin penalización.';
    if (isQuotaExhaustedError(error)) {
      reason =
        'Se alcanzó temporalmente el límite gratuito del validador IA. Intenta de nuevo en unos segundos o prueba otra respuesta conocida.';
    } else if (isApiKeyError(error)) {
      reason =
        'La clave GEMINI_API_KEY configurada en el servidor no es válida o no tiene permisos. Revísala en las variables de entorno sin comillas.';
    } else if (isModelUnavailableError(error)) {
      reason =
        'Los modelos configurados no están disponibles para la clave GEMINI_API_KEY actual. Verifica tu proyecto de Gemini API.';
    } else if (errText.includes('TIMEOUT')) {
      reason =
        'El validador IA tardó demasiado en responder. Tu tiempo quedó protegido; intenta nuevamente.';
    }

    return {
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: 0,
      reason,
      alreadyUsed: false,
      source: 'local',
      connectionError: true,
    };
  }
}
