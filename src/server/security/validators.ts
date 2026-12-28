import { isValidAvatarId } from '../../game/avatarCatalog.ts';
import { getTopicById } from '../../game/catalog.ts';
import { isValidTowerId, type TowerId } from '../../game/towerIds.ts';
import type {
  CapitanOtakuRoundsOption,
  CapitanOtakuTargetScoreOption,
  CapitanOtakuTurnSecondsOption,
  CapitanOtakuWinMode,
  ClientRoomMessage,
  OnlineRoomMode,
  OnlineTopicSelectionMode,
  RoomVisibility,
  TowerRushTowerFloors,
} from '../../game/roomTypes.ts';
import type {
  DifficultyLabel,
  InfiniteTrapTier,
  KnownAnswer,
  QuestionDifficultyTag,
  RoulettePoolFilter,
  TowerQuestion,
  UsedAnswerRecord,
} from '../../game/types.ts';

export type ValidationOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; code: string; error: string };

const GENERATE_ALLOWED_KEYS = new Set([
  'topicId',
  'recentPrompts',
  'recentQuestionIds',
  'useAiGeneration',
]);

const INFINITE_NEXT_ALLOWED_KEYS = new Set([
  'topicId',
  'startLevel',
  'count',
  'usedAnswers',
  'askedPrompts',
  'alreadyTargetedIds',
  'useAiGeneration',
]);

const VALIDATE_ANSWER_ALLOWED_KEYS = new Set([
  'userAnswer',
  'question',
  'usedAnswers',
  'confidenceThreshold',
]);

const QUESTION_ALLOWED_KEYS = new Set([
  'id',
  'level',
  'topicId',
  'topicName',
  'difficulty',
  'difficultyTag',
  'thematicTags',
  'prompt',
  'mostObviousAnswer',
  'mostObviousCanonicalId',
  'trapSourceLevel',
  'trapTier',
  'obviousAnswers',
  'knownAnswers',
  'closedCanonicalPool',
  'referenceNotes',
]);

const KNOWN_ANSWER_ALLOWED_KEYS = new Set([
  'canonicalId',
  'canonicalName',
  'aliases',
]);

const USED_ANSWER_ALLOWED_KEYS = new Set([
  'level',
  'canonicalId',
  'canonicalName',
  'rawInput',
  'aliases',
  'questionPrompt',
]);

const VALID_DIFFICULTIES = new Set<DifficultyLabel>([
  'Fácil',
  'Fácil-intermedio',
  'Intermedio',
  'Intermedio-difícil',
  'Difícil',
  'Muy difícil',
  'Trampa extrema',
]);

const VALID_DIFFICULTY_TAGS = new Set<QuestionDifficultyTag>([
  'facil',
  'medio',
  'dificil',
  'extremo',
]);

const VALID_TRAP_TIERS = new Set<InfiniteTrapTier>([
  'bait',
  'tactical',
  'cornering',
  'extreme',
]);

const VALID_ROOM_MODES = new Set<OnlineRoomMode>([
  'versus',
  'survival',
  'tower-rush',
  'capitan-otaku',
]);
const VALID_TOPIC_MODES = new Set<OnlineTopicSelectionMode>([
  'roulette',
  'manual',
]);
const VALID_POOL_FILTERS = new Set<RoulettePoolFilter>([
  'all',
  'franchise',
  'category',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function findUnexpectedKey(
  obj: Record<string, unknown>,
  allowed: Set<string>
): string | null {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      return key;
    }
  }
  return null;
}

function sanitizeText(value: string, maxLength: number): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

function validateStringArray(
  raw: unknown,
  fieldName: string,
  maxItems: number,
  maxItemLength: number
): ValidationOutcome<string[]> {
  if (raw === undefined) {
    return { ok: true, value: [] };
  }
  if (!Array.isArray(raw)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TYPE',
      error: `El campo ${fieldName} debe ser una lista de textos.`,
    };
  }
  if (raw.length > maxItems) {
    return {
      ok: false,
      status: 400,
      code: 'ARRAY_LIMIT_EXCEEDED',
      error: `El campo ${fieldName} excede el límite de ${maxItems} elementos.`,
    };
  }
  const cleaned: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_ITEM_TYPE',
        error: `Todos los elementos de ${fieldName} deben ser texto.`,
      };
    }
    if (item.length > maxItemLength) {
      return {
        ok: false,
        status: 400,
        code: 'STRING_TOO_LONG',
        error: `Un elemento de ${fieldName} excede la longitud máxima permitida.`,
      };
    }
    cleaned.push(sanitizeText(item, maxItemLength));
  }
  return { ok: true, value: cleaned };
}

function validateUsedAnswersArray(
  raw: unknown,
  maxItems = 120
): ValidationOutcome<UsedAnswerRecord[]> {
  if (raw === undefined) {
    return { ok: true, value: [] };
  }
  if (!Array.isArray(raw)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TYPE',
      error: 'El campo usedAnswers debe ser una lista.',
    };
  }
  if (raw.length > maxItems) {
    return {
      ok: false,
      status: 400,
      code: 'ARRAY_LIMIT_EXCEEDED',
      error: `El campo usedAnswers excede el límite de ${maxItems} elementos.`,
    };
  }

  const normalized: UsedAnswerRecord[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_ITEM_TYPE',
        error: 'Cada entrada de usedAnswers debe ser un objeto válido.',
      };
    }
    const unexpected = findUnexpectedKey(item, USED_ANSWER_ALLOWED_KEYS);
    if (unexpected) {
      return {
        ok: false,
        status: 400,
        code: 'UNKNOWN_FIELD',
        error: 'El campo usedAnswers contiene propiedades no permitidas.',
      };
    }
    if (
      typeof item.canonicalName !== 'string' ||
      item.canonicalName.trim().length === 0 ||
      item.canonicalName.length > 100
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_FIELD',
        error: 'canonicalName inválido dentro de usedAnswers.',
      };
    }
    if (
      typeof item.level !== 'number' ||
      !Number.isFinite(item.level) ||
      item.level < 1 ||
      item.level > 200
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_RANGE',
        error: 'level fuera de rango dentro de usedAnswers.',
      };
    }
    if (
      item.canonicalId !== undefined &&
      (typeof item.canonicalId !== 'string' || item.canonicalId.length > 80)
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_FIELD',
        error: 'canonicalId inválido dentro de usedAnswers.',
      };
    }
    if (
      item.rawInput !== undefined &&
      (typeof item.rawInput !== 'string' || item.rawInput.length > 140)
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_FIELD',
        error: 'rawInput inválido dentro de usedAnswers.',
      };
    }
    if (
      item.questionPrompt !== undefined &&
      (typeof item.questionPrompt !== 'string' ||
        item.questionPrompt.length > 320)
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_FIELD',
        error: 'questionPrompt inválido dentro de usedAnswers.',
      };
    }
    const aliasesRes = validateStringArray(
      item.aliases,
      'usedAnswers.aliases',
      16,
      100
    );
    if (!aliasesRes.ok) return aliasesRes;

    const canonicalName = sanitizeText(item.canonicalName, 100);
    normalized.push({
      level: Math.floor(item.level),
      canonicalId: sanitizeText(
        typeof item.canonicalId === 'string' && item.canonicalId.trim()
          ? item.canonicalId
          : canonicalName,
        80
      ),
      canonicalName,
      rawInput: sanitizeText(
        typeof item.rawInput === 'string' && item.rawInput.trim()
          ? item.rawInput
          : canonicalName,
        120
      ),
      aliases: aliasesRes.value.slice(0, 12),
      questionPrompt:
        typeof item.questionPrompt === 'string'
          ? sanitizeText(item.questionPrompt, 260)
          : undefined,
    });
  }

  return { ok: true, value: normalized };
}

export interface ValidatedGenerateQuestionsPayload {
  topicId: string;
  recentPrompts: string[];
  recentQuestionIds: string[];
  useAiGeneration: boolean;
}

export function validateGenerateQuestionsPayload(
  body: unknown
): ValidationOutcome<ValidatedGenerateQuestionsPayload> {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BODY',
      error: 'Cuerpo JSON inválido.',
    };
  }
  const unexpected = findUnexpectedKey(body, GENERATE_ALLOWED_KEYS);
  if (unexpected) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La solicitud contiene campos no permitidos.',
    };
  }
  if (
    typeof body.topicId !== 'string' ||
    body.topicId.trim().length === 0 ||
    body.topicId.length > 64
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TOPIC',
      error: 'Temática inválida.',
    };
  }

  const topic = getTopicById(body.topicId.trim());
  if (!topic) {
    return {
      ok: false,
      status: 404,
      code: 'TOPIC_NOT_FOUND',
      error: 'La temática solicitada no existe.',
    };
  }

  const recentPromptsRes = validateStringArray(
    body.recentPrompts,
    'recentPrompts',
    30,
    240
  );
  if (!recentPromptsRes.ok) return recentPromptsRes;

  const recentIdsRes = validateStringArray(
    body.recentQuestionIds,
    'recentQuestionIds',
    40,
    120
  );
  if (!recentIdsRes.ok) return recentIdsRes;

  if (
    body.useAiGeneration !== undefined &&
    typeof body.useAiGeneration !== 'boolean'
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TYPE',
      error: 'useAiGeneration debe ser booleano.',
    };
  }

  return {
    ok: true,
    value: {
      topicId: topic.id,
      recentPrompts: recentPromptsRes.value.slice(0, 20),
      recentQuestionIds: recentIdsRes.value.slice(0, 28),
      useAiGeneration: body.useAiGeneration ?? true,
    },
  };
}

export interface ValidatedInfiniteNextPayload {
  topicId: string;
  startLevel: number;
  count: number;
  usedAnswers: UsedAnswerRecord[];
  askedPrompts: string[];
  alreadyTargetedIds: string[];
  useAiGeneration: boolean;
}

export function validateInfiniteNextPayload(
  body: unknown
): ValidationOutcome<ValidatedInfiniteNextPayload> {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BODY',
      error: 'Cuerpo JSON inválido.',
    };
  }
  const unexpected = findUnexpectedKey(body, INFINITE_NEXT_ALLOWED_KEYS);
  if (unexpected) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La solicitud contiene campos no permitidos.',
    };
  }
  if (
    typeof body.topicId !== 'string' ||
    body.topicId.trim().length === 0 ||
    body.topicId.length > 64
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TOPIC',
      error: 'Temática inválida.',
    };
  }

  const topic = getTopicById(body.topicId.trim());
  if (!topic) {
    return {
      ok: false,
      status: 404,
      code: 'TOPIC_NOT_FOUND',
      error: 'La temática solicitada no existe.',
    };
  }

  let startLevel = 4;
  if (body.startLevel !== undefined) {
    if (
      typeof body.startLevel !== 'number' ||
      !Number.isInteger(body.startLevel) ||
      body.startLevel < 1 ||
      body.startLevel > 200
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_RANGE',
        error: 'startLevel debe ser un entero entre 1 y 200.',
      };
    }
    startLevel = body.startLevel;
  }

  let count = 2;
  if (body.count !== undefined) {
    if (
      typeof body.count !== 'number' ||
      !Number.isInteger(body.count) ||
      body.count < 1 ||
      body.count > 3
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_RANGE',
        error: 'count debe ser un entero entre 1 y 3.',
      };
    }
    count = body.count;
  }

  const usedAnswersRes = validateUsedAnswersArray(body.usedAnswers, 120);
  if (!usedAnswersRes.ok) return usedAnswersRes;

  const askedPromptsRes = validateStringArray(
    body.askedPrompts,
    'askedPrompts',
    120,
    280
  );
  if (!askedPromptsRes.ok) return askedPromptsRes;

  const targetedIdsRes = validateStringArray(
    body.alreadyTargetedIds,
    'alreadyTargetedIds',
    120,
    80
  );
  if (!targetedIdsRes.ok) return targetedIdsRes;

  if (
    body.useAiGeneration !== undefined &&
    typeof body.useAiGeneration !== 'boolean'
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TYPE',
      error: 'useAiGeneration debe ser booleano.',
    };
  }

  return {
    ok: true,
    value: {
      topicId: topic.id,
      startLevel,
      count,
      usedAnswers: usedAnswersRes.value,
      askedPrompts: askedPromptsRes.value,
      alreadyTargetedIds: targetedIdsRes.value,
      useAiGeneration: body.useAiGeneration ?? true,
    },
  };
}

export interface ValidatedAnswerRequestPayload {
  userAnswer: string;
  question: TowerQuestion;
  usedAnswers: UsedAnswerRecord[];
  confidenceThreshold: number;
}

export function validateAnswerRequestPayload(
  body: unknown
): ValidationOutcome<ValidatedAnswerRequestPayload> {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BODY',
      error: 'Cuerpo JSON inválido.',
    };
  }
  const unexpectedRoot = findUnexpectedKey(body, VALIDATE_ANSWER_ALLOWED_KEYS);
  if (unexpectedRoot) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La solicitud contiene campos no permitidos.',
    };
  }

  if (
    typeof body.userAnswer !== 'string' ||
    body.userAnswer.length > 140 ||
    sanitizeText(body.userAnswer, 140).length === 0
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_ANSWER',
      error: 'Respuesta de texto inválida.',
    };
  }

  if (!isPlainObject(body.question)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_QUESTION',
      error: 'Datos de pregunta incompletos.',
    };
  }

  const question = body.question;
  const unexpectedQuestionKey = findUnexpectedKey(
    question,
    QUESTION_ALLOWED_KEYS
  );
  if (unexpectedQuestionKey) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La pregunta contiene propiedades no permitidas.',
    };
  }

  if (
    typeof question.prompt !== 'string' ||
    typeof question.topicId !== 'string' ||
    typeof question.level !== 'number' ||
    !Array.isArray(question.knownAnswers)
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_QUESTION',
      error: 'Datos de pregunta incompletos.',
    };
  }

  const cleanPrompt = sanitizeText(question.prompt, 320);
  if (cleanPrompt.length < 3 || question.prompt.length > 360) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PROMPT',
      error: 'El enunciado de la pregunta no tiene una longitud válida.',
    };
  }

  if (
    !Number.isInteger(question.level) ||
    question.level < 1 ||
    question.level > 200
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_RANGE',
      error: 'Nivel de pregunta fuera de rango.',
    };
  }

  if (question.topicId.length > 64) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TOPIC',
      error: 'Temática de pregunta inválida.',
    };
  }

  const catalogTopic = getTopicById(question.topicId.trim());
  if (!catalogTopic) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_TOPIC',
      error: 'La temática de la pregunta no pertenece al catálogo oficial.',
    };
  }

  if (question.knownAnswers.length > 60) {
    return {
      ok: false,
      status: 400,
      code: 'ARRAY_LIMIT_EXCEEDED',
      error: 'knownAnswers excede el límite máximo permitido.',
    };
  }

  const knownAnswers: KnownAnswer[] = [];
  for (const ka of question.knownAnswers) {
    if (!isPlainObject(ka)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_ITEM_TYPE',
        error: 'Entrada inválida en knownAnswers.',
      };
    }
    const extraKaKey = findUnexpectedKey(ka, KNOWN_ANSWER_ALLOWED_KEYS);
    if (extraKaKey) {
      return {
        ok: false,
        status: 400,
        code: 'UNKNOWN_FIELD',
        error: 'knownAnswers contiene propiedades no permitidas.',
      };
    }
    if (
      typeof ka.canonicalName !== 'string' ||
      typeof ka.canonicalId !== 'string' ||
      ka.canonicalName.length > 100 ||
      ka.canonicalId.length > 80
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_FIELD',
        error: 'Entrada inválida en knownAnswers.',
      };
    }
    const aliasesRes = validateStringArray(
      ka.aliases,
      'knownAnswers.aliases',
      16,
      100
    );
    if (!aliasesRes.ok) return aliasesRes;

    knownAnswers.push({
      canonicalId: sanitizeText(ka.canonicalId, 80),
      canonicalName: sanitizeText(ka.canonicalName, 100),
      aliases: aliasesRes.value.slice(0, 12),
    });
  }

  const obviousAnswersRes = validateStringArray(
    question.obviousAnswers,
    'obviousAnswers',
    10,
    100
  );
  if (!obviousAnswersRes.ok) return obviousAnswersRes;

  const thematicTagsRes = validateStringArray(
    question.thematicTags,
    'thematicTags',
    6,
    40
  );
  if (!thematicTagsRes.ok) return thematicTagsRes;

  if (
    question.id !== undefined &&
    (typeof question.id !== 'string' || question.id.length > 120)
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FIELD',
      error: 'El campo question.id es inválido.',
    };
  }
  if (
    question.topicName !== undefined &&
    (typeof question.topicName !== 'string' || question.topicName.length > 100)
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FIELD',
      error: 'El campo question.topicName es inválido.',
    };
  }
  if (
    question.mostObviousAnswer !== undefined &&
    (typeof question.mostObviousAnswer !== 'string' ||
      question.mostObviousAnswer.length > 120)
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FIELD',
      error: 'El campo question.mostObviousAnswer es inválido.',
    };
  }
  if (
    question.mostObviousCanonicalId !== undefined &&
    (typeof question.mostObviousCanonicalId !== 'string' ||
      question.mostObviousCanonicalId.length > 100)
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FIELD',
      error: 'El campo question.mostObviousCanonicalId es inválido.',
    };
  }
  if (
    question.referenceNotes !== undefined &&
    (typeof question.referenceNotes !== 'string' ||
      question.referenceNotes.length > 400)
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FIELD',
      error: 'El campo question.referenceNotes excede el tamaño permitido o tiene tipo inválido.',
    };
  }
  if (
    question.closedCanonicalPool !== undefined &&
    typeof question.closedCanonicalPool !== 'boolean'
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TYPE',
      error: 'question.closedCanonicalPool debe ser booleano.',
    };
  }
  if (
    question.trapSourceLevel !== undefined &&
    (typeof question.trapSourceLevel !== 'number' ||
      !Number.isInteger(question.trapSourceLevel) ||
      question.trapSourceLevel < 1 ||
      question.trapSourceLevel > 200)
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_RANGE',
      error: 'question.trapSourceLevel fuera de rango.',
    };
  }
  if (
    question.difficulty !== undefined &&
    (typeof question.difficulty !== 'string' ||
      !VALID_DIFFICULTIES.has(question.difficulty as DifficultyLabel))
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FIELD',
      error: 'question.difficulty tiene un valor no permitido.',
    };
  }

  const difficulty: DifficultyLabel =
    typeof question.difficulty === 'string'
      ? (question.difficulty as DifficultyLabel)
      : 'Intermedio';

  const difficultyTag: QuestionDifficultyTag | undefined =
    typeof question.difficultyTag === 'string' &&
    VALID_DIFFICULTY_TAGS.has(question.difficultyTag as QuestionDifficultyTag)
      ? (question.difficultyTag as QuestionDifficultyTag)
      : undefined;

  const trapTier: InfiniteTrapTier | undefined =
    typeof question.trapTier === 'string' &&
    VALID_TRAP_TIERS.has(question.trapTier as InfiniteTrapTier)
      ? (question.trapTier as InfiniteTrapTier)
      : undefined;

  const mostObviousAnswer =
    typeof question.mostObviousAnswer === 'string' &&
    question.mostObviousAnswer.trim().length > 0
      ? sanitizeText(question.mostObviousAnswer, 100)
      : obviousAnswersRes.value[0] ?? knownAnswers[0]?.canonicalName ?? '';

  const mostObviousCanonicalId =
    typeof question.mostObviousCanonicalId === 'string' &&
    question.mostObviousCanonicalId.trim().length > 0
      ? sanitizeText(question.mostObviousCanonicalId, 80)
      : knownAnswers[0]?.canonicalId ?? '';

  const usedAnswersRes = validateUsedAnswersArray(body.usedAnswers, 120);
  if (!usedAnswersRes.ok) return usedAnswersRes;

  let confidenceThreshold = 0.72;
  if (body.confidenceThreshold !== undefined) {
    if (
      typeof body.confidenceThreshold !== 'number' ||
      !Number.isFinite(body.confidenceThreshold) ||
      body.confidenceThreshold < 0.5 ||
      body.confidenceThreshold > 0.99
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_RANGE',
        error: 'confidenceThreshold debe estar entre 0.5 y 0.99.',
      };
    }
    confidenceThreshold = Math.max(
      0.6,
      Math.min(0.9, body.confidenceThreshold)
    );
  }

  const sanitizedQuestion: TowerQuestion = {
    id:
      typeof question.id === 'string'
        ? sanitizeText(question.id, 120) || 'q'
        : 'q',
    level: question.level,
    topicId: catalogTopic.id,
    topicName: catalogTopic.name,
    difficulty,
    ...(difficultyTag ? { difficultyTag } : {}),
    ...(thematicTagsRes.value.length > 0
      ? { thematicTags: thematicTagsRes.value }
      : {}),
    prompt: cleanPrompt,
    mostObviousAnswer,
    mostObviousCanonicalId,
    ...(typeof question.trapSourceLevel === 'number' &&
    Number.isInteger(question.trapSourceLevel) &&
    question.trapSourceLevel >= 1 &&
    question.trapSourceLevel <= 200
      ? { trapSourceLevel: question.trapSourceLevel }
      : {}),
    ...(trapTier ? { trapTier } : {}),
    obviousAnswers: obviousAnswersRes.value,
    knownAnswers,
    ...(typeof question.closedCanonicalPool === 'boolean'
      ? { closedCanonicalPool: question.closedCanonicalPool }
      : {}),
    referenceNotes:
      typeof question.referenceNotes === 'string'
        ? sanitizeText(question.referenceNotes, 320)
        : '',
  };

  return {
    ok: true,
    value: {
      userAnswer: sanitizeText(body.userAnswer, 140),
      question: sanitizedQuestion,
      usedAnswers: usedAnswersRes.value,
      confidenceThreshold,
    },
  };
}

/* ============================================================================
   WEBSOCKET (/ws/rooms) MESSAGE VALIDATION
   ============================================================================ */

const WS_ALLOWED_KEYS_BY_TYPE: Record<ClientRoomMessage['type'], Set<string>> = {
  ping: new Set(['type']),
  'room:create': new Set([
    'type',
    'mode',
    'visibility',
    'playerName',
    'avatarId',
    'topicMode',
    'selectedTopicId',
    'selectedTowerId',
    'towerFloors',
    'captainWinMode',
    'captainRounds',
    'captainTargetScore',
    'captainTurnSeconds',
    'poolFilter',
    'initialLives',
  ]),
  'room:join': new Set(['type', 'code', 'playerName', 'avatarId']),
  'room:select-avatar': new Set([
    'type',
    'code',
    'playerId',
    'playerToken',
    'avatarId',
  ]),
  'room:rejoin': new Set(['type', 'code', 'playerId', 'playerToken']),
  'room:update-settings': new Set([
    'type',
    'code',
    'playerId',
    'playerToken',
    'mode',
    'topicMode',
    'selectedTopicId',
    'selectedTowerId',
    'towerFloors',
    'captainWinMode',
    'captainRounds',
    'captainTargetScore',
    'captainTurnSeconds',
    'poolFilter',
    'initialLives',
  ]),
  'room:kick': new Set([
    'type',
    'code',
    'playerId',
    'playerToken',
    'targetPlayerId',
  ]),
  'room:start': new Set(['type', 'code', 'playerId', 'playerToken']),
  'room:submit-answer': new Set([
    'type',
    'code',
    'playerId',
    'playerToken',
    'answer',
  ]),
  'room:forfeit': new Set(['type', 'code', 'playerId', 'playerToken']),
  'room:rematch': new Set(['type', 'code', 'playerId', 'playerToken']),
  'room:return-lobby': new Set(['type', 'code', 'playerId', 'playerToken']),
  'room:leave': new Set(['type', 'code', 'playerId', 'playerToken']),
  'room:chat': new Set(['type', 'code', 'playerId', 'playerToken', 'text']),
  'versus:submit-answer': new Set([
    'type',
    'code',
    'playerId',
    'playerToken',
    'roundId',
    'answer',
  ]),
  'versus:spectate-leave': new Set(['type', 'code', 'playerId', 'playerToken']),
  'versus:rematch-vote': new Set([
    'type',
    'code',
    'playerId',
    'playerToken',
    'accept',
  ]),
  'rush:submit-answer': new Set([
    'type',
    'code',
    'playerId',
    'playerToken',
    'floor',
    'answer',
  ]),
  'rush:rematch-vote': new Set([
    'type',
    'code',
    'playerId',
    'playerToken',
    'accept',
  ]),
  'captain:action': new Set([
    'type',
    'code',
    'playerId',
    'playerToken',
    'actionId',
    'turnSeq',
    'action',
  ]),
  'captain:sync': new Set(['type', 'code', 'playerId', 'playerToken']),
  'captain:continue': new Set(['type', 'code', 'playerId', 'playerToken', 'roundNumber']),
  'tournament:create': new Set(['type', 'topicId', 'towerId', 'maxPlayers']),
  'tournament:join': new Set(['type', 'code']),
  'tournament:leave': new Set(['type', 'tournamentId']),
  'tournament:start': new Set(['type', 'tournamentId']),
  'tournament:spectate': new Set(['type', 'code']),
  'tournament:sync': new Set(['type', 'tournamentId']),
  'directory:subscribe': new Set(['type', 'mode']),
  'directory:unsubscribe': new Set(['type', 'mode']),
  'quickmatch:join': new Set(['type', 'mode', 'playerName', 'avatarId']),
  'quickmatch:cancel': new Set(['type']),
};

function isBoundedString(
  val: unknown,
  minLen: number,
  maxLen: number
): val is string {
  return typeof val === 'string' && val.length >= minLen && val.length <= maxLen;
}

function validateRoomAuthFields(
  obj: Record<string, unknown>
): ValidationOutcome<{ code: string; playerId: string; playerToken: string }> {
  if (
    !isBoundedString(obj.code, 1, 12) ||
    !isBoundedString(obj.playerId, 1, 48) ||
    !isBoundedString(obj.playerToken, 1, 80)
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_MESSAGE',
      error: 'Credenciales de sala incompletas o inválidas.',
    };
  }
  return {
    ok: true,
    value: {
      code: obj.code,
      playerId: obj.playerId,
      playerToken: obj.playerToken,
    },
  };
}

export function parseAndValidateWsMessage(
  rawText: string
): ValidationOutcome<ClientRoomMessage> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_JSON',
      error: 'Mensaje WebSocket JSON inválido.',
    };
  }

  if (!isPlainObject(parsed) || typeof parsed.type !== 'string') {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_MESSAGE',
      error: 'Formato de mensaje WebSocket inválido.',
    };
  }

  const msgType = parsed.type as ClientRoomMessage['type'];
  const allowedKeys = WS_ALLOWED_KEYS_BY_TYPE[msgType];
  if (!allowedKeys) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_MESSAGE_TYPE',
      error: 'Tipo de evento WebSocket no permitido.',
    };
  }

  const unexpectedKey = findUnexpectedKey(parsed, allowedKeys);
  if (unexpectedKey) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'El mensaje WebSocket contiene campos no permitidos.',
    };
  }

  switch (msgType) {
    case 'ping':
      return { ok: true, value: { type: 'ping' } };

    case 'room:create': {
      if (
        typeof parsed.mode !== 'string' ||
        !VALID_ROOM_MODES.has(parsed.mode as OnlineRoomMode)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Modo de sala inválido.',
        };
      }
      if (!isBoundedString(parsed.playerName, 0, 40)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Nombre de jugador inválido.',
        };
      }
      if (
        parsed.topicMode !== undefined &&
        (typeof parsed.topicMode !== 'string' ||
          !VALID_TOPIC_MODES.has(parsed.topicMode as OnlineTopicSelectionMode))
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Modo de temática inválido.',
        };
      }
      if (
        parsed.selectedTopicId !== undefined &&
        !isBoundedString(parsed.selectedTopicId, 1, 64)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Temática seleccionada inválida.',
        };
      }
      if (
        parsed.poolFilter !== undefined &&
        (typeof parsed.poolFilter !== 'string' ||
          !VALID_POOL_FILTERS.has(parsed.poolFilter as RoulettePoolFilter))
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Filtro de ruleta inválido.',
        };
      }
      if (
        parsed.initialLives !== undefined &&
        (typeof parsed.initialLives !== 'number' ||
          !Number.isInteger(parsed.initialLives) ||
          parsed.initialLives < 1 ||
          parsed.initialLives > 5)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Número de vidas iniciales inválido.',
        };
      }
      if (
        parsed.selectedTowerId !== undefined &&
        !isValidTowerId(parsed.selectedTowerId)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_TOWER_ID',
          error: 'Torre seleccionada inválida.',
        };
      }
      if (
        parsed.towerFloors !== undefined &&
        parsed.towerFloors !== 7 &&
        parsed.towerFloors !== 10
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'La torre debe tener 7 o 10 pisos.',
        };
      }
      if (
        parsed.captainWinMode !== undefined &&
        parsed.captainWinMode !== 'rounds' &&
        parsed.captainWinMode !== 'points'
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'El formato de Capitán Otaku debe ser por rondas o por puntos.',
        };
      }
      if (
        parsed.captainRounds !== undefined &&
        (typeof parsed.captainRounds !== 'number' ||
          !Number.isInteger(parsed.captainRounds) ||
          parsed.captainRounds < 5 ||
          parsed.captainRounds > 10)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Las rondas de Capitán Otaku deben estar entre 5 y 10.',
        };
      }
      if (
        parsed.captainTargetScore !== undefined &&
        parsed.captainTargetScore !== 15 &&
        parsed.captainTargetScore !== 20 &&
        parsed.captainTargetScore !== 25 &&
        parsed.captainTargetScore !== 30
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'La meta de puntos debe ser 15, 20, 25 o 30.',
        };
      }
      if (
        parsed.captainTurnSeconds !== undefined &&
        parsed.captainTurnSeconds !== 15 &&
        parsed.captainTurnSeconds !== 20 &&
        parsed.captainTurnSeconds !== 25 &&
        parsed.captainTurnSeconds !== 30
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'El tiempo por turno debe ser 15, 20, 25 o 30 segundos.',
        };
      }
      if (
        parsed.visibility !== undefined &&
        parsed.visibility !== 'private' &&
        parsed.visibility !== 'public'
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Visibilidad de sala inválida.',
        };
      }
      if (
        parsed.avatarId !== undefined &&
        (!isBoundedString(parsed.avatarId, 1, 64) || !isValidAvatarId(parsed.avatarId))
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Avatar seleccionado inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'room:create',
          mode: parsed.mode as OnlineRoomMode,
          visibility: parsed.visibility as RoomVisibility | undefined,
          playerName: parsed.playerName,
          avatarId: parsed.avatarId as string | undefined,
          topicMode: parsed.topicMode as OnlineTopicSelectionMode | undefined,
          selectedTopicId: parsed.selectedTopicId as string | undefined,
          selectedTowerId: parsed.selectedTowerId as TowerId | undefined,
          towerFloors: parsed.towerFloors as TowerRushTowerFloors | undefined,
          captainWinMode: parsed.captainWinMode as CapitanOtakuWinMode | undefined,
          captainRounds: parsed.captainRounds as CapitanOtakuRoundsOption | undefined,
          captainTargetScore: parsed.captainTargetScore as CapitanOtakuTargetScoreOption | undefined,
          captainTurnSeconds: parsed.captainTurnSeconds as CapitanOtakuTurnSecondsOption | undefined,
          poolFilter: parsed.poolFilter as RoulettePoolFilter | undefined,
          initialLives: parsed.initialLives as number | undefined,
        },
      };
    }

    case 'room:join': {
      if (
        !isBoundedString(parsed.code, 1, 12) ||
        !isBoundedString(parsed.playerName, 0, 40)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Datos para unirse a la sala inválidos.',
        };
      }
      if (
        parsed.visibility !== undefined &&
        parsed.visibility !== 'private' &&
        parsed.visibility !== 'public'
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Visibilidad de sala inválida.',
        };
      }
      if (
        parsed.avatarId !== undefined &&
        (!isBoundedString(parsed.avatarId, 1, 64) || !isValidAvatarId(parsed.avatarId))
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Avatar seleccionado inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'room:join',
          code: parsed.code,
          playerName: parsed.playerName,
          avatarId: parsed.avatarId as string | undefined,
        },
      };
    }

    case 'room:select-avatar': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      if (!isBoundedString(parsed.avatarId, 1, 64) || !isValidAvatarId(parsed.avatarId)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Avatar seleccionado inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'room:select-avatar',
          ...auth.value,
          avatarId: parsed.avatarId,
        },
      };
    }

    case 'room:rejoin':
    case 'room:start':
    case 'room:forfeit':
    case 'room:rematch':
    case 'room:return-lobby':
    case 'room:leave':
    case 'versus:spectate-leave':
    case 'captain:sync': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      return {
        ok: true,
        value: {
          type: msgType,
          ...auth.value,
        },
      };
    }

    case 'room:chat': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      if (typeof parsed.text !== 'string') {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'El mensaje debe tener entre 1 y 200 caracteres.',
        };
      }
      const text = parsed.text.replace(/[\u0000-\u001F\u007F]/g, '').trim();
      if (text.length < 1 || text.length > 200) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'El mensaje debe tener entre 1 y 200 caracteres.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'room:chat',
          ...auth.value,
          text,
        },
      };
    }

    case 'captain:continue': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      if (
        typeof parsed.roundNumber !== 'number' ||
        !Number.isInteger(parsed.roundNumber) ||
        parsed.roundNumber < 1 ||
        parsed.roundNumber > 100
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'roundNumber inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'captain:continue',
          ...auth.value,
          roundNumber: parsed.roundNumber,
        },
      };
    }

    case 'captain:action': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      if (!isBoundedString(parsed.actionId, 1, 80)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'actionId inválido.',
        };
      }
      if (
        typeof parsed.turnSeq !== 'number' ||
        !Number.isInteger(parsed.turnSeq) ||
        parsed.turnSeq < 1 ||
        parsed.turnSeq > 100_000
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'turnSeq inválido.',
        };
      }
      const rawAction = parsed.action;
      if (!rawAction || typeof rawAction !== 'object' || Array.isArray(rawAction)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Acción de Capitán Otaku inválida.',
        };
      }
      const act = rawAction as Record<string, unknown>;
      if (act.kind === 'joinCrew' || act.kind === 'desert') {
        return {
          ok: true,
          value: {
            type: 'captain:action',
            ...auth.value,
            actionId: parsed.actionId,
            turnSeq: parsed.turnSeq,
            action: { kind: act.kind },
          },
        };
      }
      if (
        act.kind === 'raiseBid' &&
        (typeof act.bid === 'number' || (typeof act.bid === 'string' && act.bid.length <= 40))
      ) {
        return {
          ok: true,
          value: {
            type: 'captain:action',
            ...auth.value,
            actionId: parsed.actionId,
            turnSeq: parsed.turnSeq,
            action: { kind: 'raiseBid', bid: act.bid },
          },
        };
      }
      return {
        ok: false,
        status: 400,
        code: 'INVALID_MESSAGE',
        error: 'Tipo de acción o apuesta de Capitán Otaku inválida.',
      };
    }

    case 'versus:submit-answer': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      if (
        typeof parsed.roundId !== 'number' ||
        !Number.isInteger(parsed.roundId) ||
        parsed.roundId < 1 ||
        parsed.roundId > 10_000
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Identificador de ronda inválido.',
        };
      }
      if (
        !isBoundedString(parsed.answer, 1, 140) ||
        sanitizeText(parsed.answer, 140).length === 0
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Respuesta inválida o demasiado larga.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'versus:submit-answer',
          ...auth.value,
          roundId: parsed.roundId,
          answer: sanitizeText(parsed.answer, 140),
        },
      };
    }

    case 'versus:rematch-vote': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      if (typeof parsed.accept !== 'boolean') {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Voto de revancha inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'versus:rematch-vote',
          ...auth.value,
          accept: parsed.accept,
        },
      };
    }

    case 'rush:submit-answer': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      if (
        typeof parsed.floor !== 'number' ||
        !Number.isInteger(parsed.floor) ||
        parsed.floor < 1 ||
        parsed.floor > 10
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Piso inválido.',
        };
      }
      if (
        !isBoundedString(parsed.answer, 1, 140) ||
        sanitizeText(parsed.answer, 140).length === 0
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Respuesta inválida o demasiado larga.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'rush:submit-answer',
          ...auth.value,
          floor: parsed.floor,
          answer: sanitizeText(parsed.answer, 140),
        },
      };
    }

    case 'rush:rematch-vote': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      if (typeof parsed.accept !== 'boolean') {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Voto de revancha inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'rush:rematch-vote',
          ...auth.value,
          accept: parsed.accept,
        },
      };
    }

    case 'tournament:create': {
      if (!isBoundedString(parsed.topicId, 1, 80)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Temática de torneo inválida.',
        };
      }
      if (
        parsed.towerId !== undefined &&
        !isBoundedString(parsed.towerId, 1, 80)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Torre de torneo inválida.',
        };
      }
      if (
        parsed.maxPlayers !== 4 &&
        parsed.maxPlayers !== 8 &&
        parsed.maxPlayers !== 16 &&
        parsed.maxPlayers !== 32
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Capacidad de torneo inválida (4, 8, 16 o 32).',
        };
      }
      return {
        ok: true,
        value: {
          type: 'tournament:create',
          topicId: parsed.topicId.trim(),
          towerId:
            typeof parsed.towerId === 'string'
              ? parsed.towerId.trim()
              : undefined,
          maxPlayers: parsed.maxPlayers,
        },
      };
    }

    case 'tournament:join':
    case 'tournament:spectate': {
      if (!isBoundedString(parsed.code, 4, 16)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Código de torneo inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: msgType,
          code: parsed.code.trim().toUpperCase(),
        },
      };
    }

    case 'tournament:leave':
    case 'tournament:start':
    case 'tournament:sync': {
      if (!isBoundedString(parsed.tournamentId, 8, 80)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Identificador de torneo inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: msgType,
          tournamentId: parsed.tournamentId.trim(),
        },
      };
    }

    case 'room:kick': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      if (!isBoundedString(parsed.targetPlayerId, 1, 48)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Jugador objetivo inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'room:kick',
          ...auth.value,
          targetPlayerId: parsed.targetPlayerId,
        },
      };
    }

    case 'room:submit-answer': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      if (
        !isBoundedString(parsed.answer, 1, 140) ||
        sanitizeText(parsed.answer, 140).length === 0
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Respuesta inválida o demasiado larga.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'room:submit-answer',
          ...auth.value,
          answer: sanitizeText(parsed.answer, 140),
        },
      };
    }

    case 'directory:subscribe': {
      if (
        typeof parsed.mode !== 'string' ||
        !VALID_ROOM_MODES.has(parsed.mode as OnlineRoomMode)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Modo de directorio inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'directory:subscribe',
          mode: parsed.mode as OnlineRoomMode,
        },
      };
    }

    case 'directory:unsubscribe': {
      if (
        parsed.mode !== undefined &&
        (typeof parsed.mode !== 'string' ||
          !VALID_ROOM_MODES.has(parsed.mode as OnlineRoomMode))
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Modo de directorio inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'directory:unsubscribe',
          mode: parsed.mode as OnlineRoomMode | undefined,
        },
      };
    }

    case 'quickmatch:join': {
      if (
        typeof parsed.mode !== 'string' ||
        !VALID_ROOM_MODES.has(parsed.mode as OnlineRoomMode)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Modo de partida rápida inválido.',
        };
      }
      if (!isBoundedString(parsed.playerName, 0, 40)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Nombre de jugador inválido.',
        };
      }
      if (
        parsed.avatarId !== undefined &&
        (!isBoundedString(parsed.avatarId, 1, 64) || !isValidAvatarId(parsed.avatarId))
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Avatar seleccionado inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'quickmatch:join',
          mode: parsed.mode as OnlineRoomMode,
          playerName: parsed.playerName,
          avatarId: parsed.avatarId as string | undefined,
        },
      };
    }

    case 'quickmatch:cancel':
      return { ok: true, value: { type: 'quickmatch:cancel' } };

    case 'room:update-settings': {
      const auth = validateRoomAuthFields(parsed);
      if (!auth.ok) return auth;
      if (
        parsed.mode !== undefined &&
        (typeof parsed.mode !== 'string' ||
          !VALID_ROOM_MODES.has(parsed.mode as OnlineRoomMode))
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Modo de sala inválido.',
        };
      }
      if (
        parsed.topicMode !== undefined &&
        (typeof parsed.topicMode !== 'string' ||
          !VALID_TOPIC_MODES.has(parsed.topicMode as OnlineTopicSelectionMode))
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Modo de temática inválido.',
        };
      }
      if (
        parsed.selectedTopicId !== undefined &&
        !isBoundedString(parsed.selectedTopicId, 1, 64)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Temática seleccionada inválida.',
        };
      }
      if (
        parsed.selectedTowerId !== undefined &&
        !isValidTowerId(parsed.selectedTowerId)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_TOWER_ID',
          error: 'Torre seleccionada inválida.',
        };
      }
      if (
        parsed.towerFloors !== undefined &&
        parsed.towerFloors !== 7 &&
        parsed.towerFloors !== 10
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'La torre debe tener 7 o 10 pisos.',
        };
      }
      if (
        parsed.captainWinMode !== undefined &&
        parsed.captainWinMode !== 'rounds' &&
        parsed.captainWinMode !== 'points'
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'El formato de Capitán Otaku debe ser por rondas o por puntos.',
        };
      }
      if (
        parsed.captainRounds !== undefined &&
        (typeof parsed.captainRounds !== 'number' ||
          !Number.isInteger(parsed.captainRounds) ||
          parsed.captainRounds < 5 ||
          parsed.captainRounds > 10)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Las rondas de Capitán Otaku deben estar entre 5 y 10.',
        };
      }
      if (
        parsed.captainTargetScore !== undefined &&
        parsed.captainTargetScore !== 15 &&
        parsed.captainTargetScore !== 20 &&
        parsed.captainTargetScore !== 25 &&
        parsed.captainTargetScore !== 30
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'La meta de puntos debe ser 15, 20, 25 o 30.',
        };
      }
      if (
        parsed.captainTurnSeconds !== undefined &&
        parsed.captainTurnSeconds !== 15 &&
        parsed.captainTurnSeconds !== 20 &&
        parsed.captainTurnSeconds !== 25 &&
        parsed.captainTurnSeconds !== 30
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'El tiempo por turno debe ser 15, 20, 25 o 30 segundos.',
        };
      }
      if (
        parsed.poolFilter !== undefined &&
        (typeof parsed.poolFilter !== 'string' ||
          !VALID_POOL_FILTERS.has(parsed.poolFilter as RoulettePoolFilter))
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Filtro de ruleta inválido.',
        };
      }
      if (
        parsed.initialLives !== undefined &&
        (typeof parsed.initialLives !== 'number' ||
          !Number.isInteger(parsed.initialLives) ||
          parsed.initialLives < 1 ||
          parsed.initialLives > 5)
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MESSAGE',
          error: 'Número de vidas iniciales inválido.',
        };
      }
      return {
        ok: true,
        value: {
          type: 'room:update-settings',
          ...auth.value,
          mode: parsed.mode as OnlineRoomMode | undefined,
          topicMode: parsed.topicMode as OnlineTopicSelectionMode | undefined,
          selectedTopicId: parsed.selectedTopicId as string | undefined,
          selectedTowerId: parsed.selectedTowerId as TowerId | undefined,
          towerFloors: parsed.towerFloors as TowerRushTowerFloors | undefined,
          captainWinMode: parsed.captainWinMode as CapitanOtakuWinMode | undefined,
          captainRounds: parsed.captainRounds as CapitanOtakuRoundsOption | undefined,
          captainTargetScore: parsed.captainTargetScore as CapitanOtakuTargetScoreOption | undefined,
          captainTurnSeconds: parsed.captainTurnSeconds as CapitanOtakuTurnSecondsOption | undefined,
          poolFilter: parsed.poolFilter as RoulettePoolFilter | undefined,
          initialLives: parsed.initialLives as number | undefined,
        },
      };
    }
  }
}
