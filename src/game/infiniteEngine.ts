import { getTopicById } from './catalog.ts';
import { getNarrowConstraintFallbackPrompts } from './data/infiniteDeepQuestions.ts';
import {
  findUsedCollision,
  normalizeAnswerText,
  slugifyCanonicalId,
} from './matcher.ts';
import { getDifficultyForLevel, getInfiniteTrapTier } from './scoring.ts';
import type {
  KnownAnswer,
  QuestionDifficultyTag,
  TowerQuestion,
  UsedAnswerRecord,
} from './types.ts';

export interface HistoryTrapTarget {
  canonicalId: string;
  canonicalName: string;
  usedAtFloor: number;
  spentOnPrompt?: string;
  alreadyTrapped: boolean;
  trapLeverageScore: number;
  suggestedAngles: string[];
}

export interface AnswerHistoryAnalysis {
  topicId: string;
  topicName: string;
  targetFloor: number;
  targetDifficultyTag: QuestionDifficultyTag;
  allowedDifficultyTags: QuestionDifficultyTag[];
  maxValidPoolSize: number;
  minUnusedEscapes: number;
  maxUnusedEscapes: number | null;
  minTotalVerifiedAnswers: number;
  totalUsedCount: number;
  spentEntities: Array<{
    floor: number;
    canonicalId: string;
    canonicalName: string;
    aliases: string[];
    spentOnPrompt?: string;
    alreadyTrapped: boolean;
  }>;
  priorityTrapTargets: HistoryTrapTarget[];
  avoidedThematicTags: string[];
  trapDirective: string;
}

export interface FactAuditCandidateVerdict {
  canonicalName: string;
  satisfiesLiterally: boolean;
  confidence: number;
  canonReason: string;
}

export interface FactAuditQuestionResult {
  level: number;
  isSolvable: boolean;
  isSingleCharacterSignatureTrap: boolean;
  isAmbiguous: boolean;
  isBroadOrGeneral?: boolean;
  totalCanonicalMatchesInCanon?: number;
  auditSummary: string;
  candidateVerdicts: FactAuditCandidateVerdict[];
}

export interface PrunedCandidateOutcome {
  ok: boolean;
  verifiedAnswers: KnownAnswer[];
  mostObvious?: KnownAnswer;
  unusedEscapeCount: number;
  prunedNames: string[];
  rejectReason?: string;
}

const STOPWORDS = new Set([
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'uno',
  'que',
  'en',
  'por',
  'para',
  'con',
  'sin',
  'al',
  'su',
  'sus',
  'se',
  'haya',
  'hayan',
  'es',
  'son',
  'fue',
  'fueron',
  'era',
  'eran',
  'sido',
  'o',
  'y',
  'nombra',
  'menciona',
  'indica',
  'senala',
  'personaje',
  'anime',
  'miembro',
  'integrante',
  'alguna',
  'alguno',
  'algunos',
  'algunas',
  'sobre',
  'entre',
  'como',
  'cuyo',
  'cuya',
  'quien',
  'quienes',
  'esta',
  'este',
  'estos',
  'estas',
  'desde',
  'hasta',
]);

export function getDifficultyTagForFloor(floor: number): QuestionDifficultyTag {
  if (floor <= 3) return 'facil';
  if (floor <= 6) return 'medio';
  if (floor <= 10) return 'dificil';
  return 'extremo';
}

export function getAllowedDifficultyTagsForFloor(
  floor: number
): QuestionDifficultyTag[] {
  if (floor <= 3) return ['facil', 'medio'];
  if (floor <= 6) return ['medio', 'facil', 'dificil'];
  if (floor <= 10) return ['dificil', 'extremo', 'medio'];
  return ['extremo', 'dificil'];
}

export function getMaxValidPoolSizeForTag(tag: QuestionDifficultyTag): number {
  switch (tag) {
    case 'facil':
      return 12;
    case 'medio':
      return 9;
    case 'dificil':
      return 4;
    case 'extremo':
      return 2;
  }
}

/**
 * Minimum number of verified UNUSED escape answers required for a floor to be fair.
 * - Floors 1–3 (Fácil): 5+ valid answers
 * - Floors 4–6 (Intermedio): at least 3 verified unused escapes
 * - Floors 7–10 (Difícil / Acorralamiento estricto): at least 1 (and at most 3)
 * - Floors 11+ (Extremo / Trampa quirúrgica): at least 1 (and at most 2)
 */
export function getMinUnusedEscapesForFloor(floor: number): number {
  if (floor <= 3) return 5;
  if (floor <= 6) return 3;
  return 1;
}

/**
 * Maximum number of UNUSED valid canonical answers allowed on a floor:
 * - Floors 1–6: uncapped (broad bait & tactical floors)
 * - Floors 7–10 (after Q6): strictly at most 3 unused answers (1 to 3)
 * - Floors 11+ (after Q10): strictly at most 2 unused answers (1 to 2)
 */
export function getMaxUnusedEscapesForFloor(floor: number): number | null {
  if (floor <= 6) return null;
  if (floor <= 10) return 3;
  return 2;
}

export function getMinTotalVerifiedAnswersForFloor(floor: number): number {
  if (floor <= 3) return 5;
  if (floor <= 6) return 4;
  if (floor <= 10) return 2;
  return 1;
}

/**
 * Detects broad/general prompts that are prohibited starting after Question 6 (Floor 7+).
 * Allows specific closed-pool questions (e.g., "uno de los dos/tres...", "que haya derrotado...",
 * specific canon arcs, pairs, trios, and narrow qualifications).
 */
export function isBroadOrGeneralPrompt(prompt: string): boolean {
  const norm = normalizeAnswerText(prompt);
  if (!norm) return true;

  // Explicit broad/general umbrella phrases
  const explicitBroadPatterns: RegExp[] = [
    /^nombra un personaje (?:famoso |popular |principal |iconico |querido |importante |relevante )?de [a-z0-9\s']+$/,
    /^menciona un personaje (?:famoso |popular |principal |iconico |querido )?de [a-z0-9\s']+$/,
    /^nombra un(?:a)? (?:protagonista|heroe|heroina|villano|antagonista|enemigo) (?:famoso |popular |iconico |principal )?(?:de |del |en )[a-z0-9\s']+$/,
    /^nombra un anime (?:famoso |popular |iconico |clasico |moderno |conocido )?(?:de |del )?[a-z0-9\s']+$/,
    /^menciona un anime (?:famoso |popular |iconico |clasico |moderno )?(?:de |del )?[a-z0-9\s']+$/,
    /\bcualquier personaje\b/,
    /\bcualquier anime\b/,
    /\bpersonaje popular de\b/,
    /\bpersonaje famoso de\b/,
    /\banime famoso de\b/,
    /\banime popular de\b/,
    /^nombra un(?:a)? personaje (?:presente |que estuvo )?(?:en |durante )/,
    /^nombra un(?:a)? personaje con (?:una )?recompensa (?:superior|mayor|inferior|menor|de mas) a /,
    /^nombra un(?:a)? (?:tripulante|miembro) de (?:los )?(?:sombrero de paja|sombreros de paja|akatsuki|tropa fantasma|brigada fantasma|espada|cuerpo de exploracion|clase 1 a|hashira|pilares|gotei 13|toros negros)$/,
    /^nombra un(?:a)? (?:ninja|pirata|shinigami|saiyajin|cazador|hechicero|alquimista|heroe profesional|estudiante|villano) (?:de |del |en )(?:konoha|one piece|dragon ball|bleach|naruto|my hero academia|jujutsu kaisen|demon slayer|hunter x hunter|fullmetal alchemist|black clover|one punch man|haikyuu|blue lock|chainsaw man|frieren|attack on titan|jojo)$/,
  ];

  if (explicitBroadPatterns.some((re) => re.test(norm))) {
    return true;
  }

  // Check if the prompt has zero real set-bounding qualifiers and is just a short broad prompt.
  // Broad context words (e.g. "durante", "presente en", "recompensa") are NOT sufficient by themselves.
  const hasNarrowQualifier =
    /\b(uno de los dos|una de las dos|uno de los tres|una de las tres|uno de los cuatro|una de las cuatro|dos |tres |cuatro |trio|duo|dupla|pareja|hermanos|gemelas|sannin|big three|dark trio|originales|fundadores|que haya|que pueda|que posea|que uso|que utiliz|que derroto|que murio|que fallecio|que enfrento|que compart|que recib|que desperto|que perdio|que lidero|que entreno|que jugo|que anoto|que marco|que aprobo|que paso|que obtuvo|que pertenecio|que fue|que se convirtio|que lucho|que peleo|que creo|que escribio|que produjo|que dirigio|que sirvio|que acompano|que sobrevivio|que protegio|que sacrifico|arco de|saga de|guerra de|examen|torneo|duelo|final de|primera mitad|temporada 1|parte [1-7]|etapa|excluyendo|sin contar|con el |con la )\b/.test(
      norm
    );

  const tokens = norm.split(' ').filter(Boolean);
  if (!hasNarrowQualifier && tokens.length <= 10) {
    return true;
  }

  return false;
}

export function countUnusedEscapes(
  knownAnswers: KnownAnswer[],
  usedAnswers: UsedAnswerRecord[]
): number {
  const seen = new Set<string>();
  let unused = 0;
  for (const ka of knownAnswers) {
    if (seen.has(ka.canonicalId)) continue;
    seen.add(ka.canonicalId);
    const isUsed =
      findUsedCollision(
        ka.canonicalName,
        usedAnswers,
        ka.canonicalId,
        ka.canonicalName
      ) !== null ||
      ka.aliases.some(
        (alias) =>
          findUsedCollision(
            alias,
            usedAnswers,
            ka.canonicalId,
            ka.canonicalName
          ) !== null
      );
    if (!isUsed) {
      unused += 1;
    }
  }
  return unused;
}

const FACT_AUDIT_CONFIDENCE_THRESHOLD = 0.75;

const POSITIVE_AUDIT_SUMMARY_RE =
  /\b(la pregunta es valida|pregunta valida|pregunta correcta|es correcta|cumplen? con)\b/;
const NEGATIVE_AUDIT_SUMMARY_RE =
  /\b(no es|invalida|incorrecta|ambigua|demasiado general|generica|falsa|error|rechaz|prohibid|insuficiente)\b/;

/**
 * Validates a raw JSON audit item parsed from Gemini against required schema fields and types.
 * Unknown extra properties on the raw payload are intentionally ignored and never propagated
 * onto the returned FactAuditQuestionResult / FactAuditCandidateVerdict objects.
 */
export function validateFactAuditResult(
  raw: unknown
): { ok: true; value: FactAuditQuestionResult } | { ok: false; reason: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'objeto de auditoría inválido' };
  }
  const obj = raw as Record<string, unknown>;

  if (
    typeof obj.level !== 'number' ||
    !Number.isInteger(obj.level) ||
    obj.level < 1
  ) {
    return { ok: false, reason: 'campo level inválido' };
  }
  if (typeof obj.isSolvable !== 'boolean') {
    return { ok: false, reason: 'campo isSolvable faltante o inválido' };
  }
  if (typeof obj.isSingleCharacterSignatureTrap !== 'boolean') {
    return {
      ok: false,
      reason: 'campo isSingleCharacterSignatureTrap faltante o inválido',
    };
  }
  if (typeof obj.isAmbiguous !== 'boolean') {
    return { ok: false, reason: 'campo isAmbiguous faltante o inválido' };
  }
  if (typeof obj.isBroadOrGeneral !== 'boolean') {
    return { ok: false, reason: 'campo isBroadOrGeneral faltante o inválido' };
  }
  if (
    typeof obj.totalCanonicalMatchesInCanon !== 'number' ||
    !Number.isInteger(obj.totalCanonicalMatchesInCanon) ||
    obj.totalCanonicalMatchesInCanon < 0
  ) {
    return {
      ok: false,
      reason: 'campo totalCanonicalMatchesInCanon faltante o inválido',
    };
  }
  if (typeof obj.auditSummary !== 'string' || !obj.auditSummary.trim()) {
    return { ok: false, reason: 'campo auditSummary faltante o vacío' };
  }
  if (!Array.isArray(obj.candidateVerdicts) || obj.candidateVerdicts.length === 0) {
    return { ok: false, reason: 'campo candidateVerdicts faltante o vacío' };
  }

  const candidateVerdicts: FactAuditCandidateVerdict[] = [];
  for (const item of obj.candidateVerdicts) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, reason: 'elemento inválido en candidateVerdicts' };
    }
    const v = item as Record<string, unknown>;
    if (typeof v.canonicalName !== 'string' || !v.canonicalName.trim()) {
      return { ok: false, reason: 'canonicalName inválido en candidateVerdicts' };
    }
    if (typeof v.satisfiesLiterally !== 'boolean') {
      return { ok: false, reason: 'satisfiesLiterally inválido en candidateVerdicts' };
    }
    if (
      typeof v.confidence !== 'number' ||
      !Number.isFinite(v.confidence) ||
      v.confidence < 0 ||
      v.confidence > 1
    ) {
      return { ok: false, reason: 'confidence fuera de rango [0, 1] en candidateVerdicts' };
    }
    if (typeof v.canonReason !== 'string' || !v.canonReason.trim()) {
      return { ok: false, reason: 'canonReason faltante o vacío en candidateVerdicts' };
    }
    candidateVerdicts.push({
      canonicalName: v.canonicalName.trim(),
      satisfiesLiterally: v.satisfiesLiterally,
      confidence: v.confidence,
      canonReason: v.canonReason.trim(),
    });
  }

  return {
    ok: true,
    value: {
      level: obj.level,
      isSolvable: obj.isSolvable,
      isSingleCharacterSignatureTrap: obj.isSingleCharacterSignatureTrap,
      isAmbiguous: obj.isAmbiguous,
      isBroadOrGeneral: obj.isBroadOrGeneral,
      totalCanonicalMatchesInCanon: obj.totalCanonicalMatchesInCanon,
      auditSummary: obj.auditSummary.trim(),
      candidateVerdicts,
    },
  };
}

/**
 * Detects contradictions between structured audit flags, canon counts, and textual explanations.
 * Fail-closed: never auto-accepts a rejected question based on positive prose.
 */
export function detectFactAuditContradiction(
  audit: FactAuditQuestionResult,
  targetFloor: number
): string | null {
  const maxUnused = getMaxUnusedEscapesForFloor(targetFloor);
  if (
    audit.isBroadOrGeneral === true &&
    typeof audit.totalCanonicalMatchesInCanon === 'number' &&
    Number.isFinite(audit.totalCanonicalMatchesInCanon) &&
    audit.totalCanonicalMatchesInCanon > 0 &&
    maxUnused !== null &&
    audit.totalCanonicalMatchesInCanon <= maxUnused
  ) {
    return `isBroadOrGeneral=true contradice totalCanonicalMatchesInCanon=${audit.totalCanonicalMatchesInCanon} para piso ${targetFloor}`;
  }

  const verifiedCount = (audit.candidateVerdicts ?? []).filter(
    (v) =>
      v &&
      v.satisfiesLiterally === true &&
      typeof v.confidence === 'number' &&
      Number.isFinite(v.confidence) &&
      v.confidence >= FACT_AUDIT_CONFIDENCE_THRESHOLD
  ).length;

  if (
    audit.isSingleCharacterSignatureTrap === true &&
    ((typeof audit.totalCanonicalMatchesInCanon === 'number' &&
      audit.totalCanonicalMatchesInCanon > 1) ||
      verifiedCount >= 2)
  ) {
    return 'isSingleCharacterSignatureTrap=true contradice múltiples respuestas canónicas válidas';
  }

  if (
    audit.isSolvable === true &&
    typeof audit.totalCanonicalMatchesInCanon === 'number' &&
    audit.totalCanonicalMatchesInCanon === 0
  ) {
    return 'isSolvable=true contradice totalCanonicalMatchesInCanon=0';
  }

  const normSummary = normalizeAnswerText(audit.auditSummary ?? '');
  if (
    (audit.isBroadOrGeneral === true || !audit.isSolvable || audit.isAmbiguous === true) &&
    normSummary &&
    POSITIVE_AUDIT_SUMMARY_RE.test(normSummary) &&
    !NEGATIVE_AUDIT_SUMMARY_RE.test(normSummary)
  ) {
    return `veredicto estructurado contradice auditSummary ("${audit.auditSummary}")`;
  }

  for (const verdict of audit.candidateVerdicts ?? []) {
    if (
      verdict &&
      verdict.satisfiesLiterally === true &&
      typeof verdict.confidence === 'number' &&
      Number.isFinite(verdict.confidence) &&
      verdict.confidence >= FACT_AUDIT_CONFIDENCE_THRESHOLD &&
      isCandidateReasonContradictingAcceptance(verdict.canonReason ?? '')
    ) {
      return `veredicto de "${verdict.canonicalName}" (satisfiesLiterally=true) contradice su canonReason`;
    }
  }

  return null;
}

/**
 * Clause-level check for whether a candidate's `canonReason` unambiguously asserts
 * that the candidate is invalid/non-canonical, while ignoring safe negative phrases
 * that deny a negative trait (e.g. "no es relleno", "no es inventado", "no existe otro").
 */
export function isCandidateReasonContradictingAcceptance(canonReason: string): boolean {
  const norm = normalizeAnswerText(canonReason);
  if (!norm) return false;

  const clauses = norm
    .split(/[.,;():]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  for (const clause of clauses) {
    // Strip safe negations of harmful traits before evaluating assertions of invalidity
    const withoutSafeNegations = clause
      .replace(
        /\b(?:no es|no son|no fue|no fueron|sin)\s+(?:un |una |de )?(?:relleno|inventad[oa]s?|fals[oa]s?|incorrect[oa]s?|alucinad[oa]s?|no canonic[oa]s?)\b/g,
        ' '
      )
      .replace(/\bno existe(?:n)? otr[oa]s?\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!withoutSafeNegations) continue;

    if (
      /\b(?:no cumple|no pertenece|no existe en el canon|no es canonic[oa]|no es canon|es relleno|es de relleno|personaje de relleno|es fals[oa]|es incorrect[oa]|respuesta inventada|personaje inventado|alucinacion)\b/.test(
        withoutSafeNegations
      )
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Deterministic fail-closed gate applied after the independent AI factual audit.
 * Strips every candidate that fails literal canonical verification and enforces:
 * - Floor 7–10: strictly non-general AND 1 <= unused <= 3
 * - Floor 11+: strictly non-general AND 1 <= unused <= 2
 */
export function pruneAndValidateCandidateAnswers(params: {
  prompt: string;
  targetFloor: number;
  proposedAnswers: KnownAnswer[];
  rawMostObviousAnswer: string;
  audit: FactAuditQuestionResult | undefined;
  usedAnswers: UsedAnswerRecord[];
}): PrunedCandidateOutcome {
  const {
    prompt,
    targetFloor,
    proposedAnswers,
    rawMostObviousAnswer,
    audit,
    usedAnswers,
  } = params;

  if (!audit) {
    return {
      ok: false,
      verifiedAnswers: [],
      unusedEscapeCount: 0,
      prunedNames: [],
      rejectReason: 'sin resultado de auditoría factual independiente',
    };
  }

  if (
    typeof audit.isSolvable !== 'boolean' ||
    typeof audit.isSingleCharacterSignatureTrap !== 'boolean' ||
    typeof audit.isAmbiguous !== 'boolean' ||
    !Array.isArray(audit.candidateVerdicts)
  ) {
    return {
      ok: false,
      verifiedAnswers: [],
      unusedEscapeCount: 0,
      prunedNames: [],
      rejectReason: 'resultado de auditoría factual malformado o incompleto',
    };
  }

  const contradiction = detectFactAuditContradiction(audit, targetFloor);
  if (contradiction) {
    return {
      ok: false,
      verifiedAnswers: [],
      unusedEscapeCount: 0,
      prunedNames: [],
      rejectReason: `auditoría factual contradictoria o no confiable (${contradiction})`,
    };
  }

  if (!audit.isSolvable || audit.isAmbiguous) {
    return {
      ok: false,
      verifiedAnswers: [],
      unusedEscapeCount: 0,
      prunedNames: [],
      rejectReason: `pregunta rechazada por el auditor factual (${audit.auditSummary || 'ambigua o sin suficientes respuestas canónicas'})`,
    };
  }

  if (targetFloor >= 7 && (audit.isBroadOrGeneral || isBroadOrGeneralPrompt(prompt))) {
    return {
      ok: false,
      verifiedAnswers: [],
      unusedEscapeCount: 0,
      prunedNames: [],
      rejectReason: `pregunta demasiado general prohibida desde el piso 7 (${audit.auditSummary || prompt})`,
    };
  }

  if (audit.isSingleCharacterSignatureTrap && targetFloor <= 10) {
    return {
      ok: false,
      verifiedAnswers: [],
      unusedEscapeCount: 0,
      prunedNames: [],
      rejectReason: `trampa de habilidad exclusiva de un solo personaje prohibida en piso ${targetFloor} (${audit.auditSummary || prompt})`,
    };
  }

  const verdictById = new Map<string, FactAuditCandidateVerdict>();
  const verdictByNorm = new Map<string, FactAuditCandidateVerdict>();
  for (const verdict of audit.candidateVerdicts) {
    if (!verdict || typeof verdict.canonicalName !== 'string') continue;
    const trimmed = verdict.canonicalName.trim();
    if (!trimmed) continue;
    verdictById.set(slugifyCanonicalId(trimmed), verdict);
    verdictByNorm.set(normalizeAnswerText(trimmed), verdict);
  }

  const verifiedAnswers: KnownAnswer[] = [];
  const prunedNames: string[] = [];
  const seenIds = new Set<string>();

  for (const candidate of proposedAnswers) {
    if (seenIds.has(candidate.canonicalId)) continue;
    seenIds.add(candidate.canonicalId);

    const directVerdict =
      verdictById.get(candidate.canonicalId) ??
      verdictByNorm.get(normalizeAnswerText(candidate.canonicalName)) ??
      candidate.aliases
        .map(
          (alias) =>
            verdictById.get(slugifyCanonicalId(alias)) ??
            verdictByNorm.get(normalizeAnswerText(alias))
        )
        .find((v): v is FactAuditCandidateVerdict => Boolean(v));

    const passed =
      Boolean(directVerdict) &&
      directVerdict!.satisfiesLiterally === true &&
      typeof directVerdict!.confidence === 'number' &&
      Number.isFinite(directVerdict!.confidence) &&
      directVerdict!.confidence >= FACT_AUDIT_CONFIDENCE_THRESHOLD &&
      !isCandidateReasonContradictingAcceptance(directVerdict!.canonReason ?? '');

    if (passed) {
      verifiedAnswers.push(candidate);
    } else {
      prunedNames.push(candidate.canonicalName);
    }
  }

  const minTotal = getMinTotalVerifiedAnswersForFloor(targetFloor);
  const minUnused = getMinUnusedEscapesForFloor(targetFloor);
  const maxUnused = getMaxUnusedEscapesForFloor(targetFloor);
  const unusedEscapeCount = countUnusedEscapes(verifiedAnswers, usedAnswers);
  const lockedVerifiedCount = Math.max(
    0,
    verifiedAnswers.length - unusedEscapeCount
  );

  if (audit.isSingleCharacterSignatureTrap && unusedEscapeCount < minUnused) {
    return {
      ok: false,
      verifiedAnswers,
      unusedEscapeCount,
      prunedNames,
      rejectReason: `trampa de personaje único sin escapes verificados suficientes (${unusedEscapeCount}/${minUnused})`,
    };
  }

  if (verifiedAnswers.length < minTotal) {
    const prunedDetail =
      prunedNames.length > 0
        ? ` (se descartaron como falsas: ${prunedNames.join(', ')})`
        : '';
    return {
      ok: false,
      verifiedAnswers,
      unusedEscapeCount,
      prunedNames,
      rejectReason: `solo ${verifiedAnswers.length} respuestas verificadas canónicamente (mínimo ${minTotal} para piso ${targetFloor})${prunedDetail}`,
    };
  }

  if (unusedEscapeCount < minUnused) {
    const prunedDetail =
      prunedNames.length > 0
        ? ` (se descartaron como falsas: ${prunedNames.join(', ')})`
        : '';
    return {
      ok: false,
      verifiedAnswers,
      unusedEscapeCount,
      prunedNames,
      rejectReason: `solo ${unusedEscapeCount} escapes verificados sin usar en piso ${targetFloor} (se requieren al menos ${minUnused})${prunedDetail}`,
    };
  }

  if (maxUnused !== null && unusedEscapeCount > maxUnused) {
    return {
      ok: false,
      verifiedAnswers,
      unusedEscapeCount,
      prunedNames,
      rejectReason: `tiene ${unusedEscapeCount} respuestas válidas sin usar en piso ${targetFloor} (máximo permitido: ${maxUnused})`,
    };
  }

  if (
    maxUnused !== null &&
    typeof audit.totalCanonicalMatchesInCanon === 'number' &&
    Number.isFinite(audit.totalCanonicalMatchesInCanon) &&
    audit.totalCanonicalMatchesInCanon > 0
  ) {
    const estimatedRemainingInCanon = Math.max(
      unusedEscapeCount,
      audit.totalCanonicalMatchesInCanon - lockedVerifiedCount
    );
    if (estimatedRemainingInCanon > maxUnused) {
      return {
        ok: false,
        verifiedAnswers,
        unusedEscapeCount,
        prunedNames,
        rejectReason: `el universo canónico real tiene ~${estimatedRemainingInCanon} respuestas sin usar para piso ${targetFloor} (máximo estricto: ${maxUnused})`,
      };
    }
  }

  const rawObviousId = slugifyCanonicalId(rawMostObviousAnswer);
  const matchedObvious =
    verifiedAnswers.find(
      (ka) =>
        ka.canonicalId === rawObviousId ||
        ka.aliases.some((alias) => slugifyCanonicalId(alias) === rawObviousId)
    ) ??
    verifiedAnswers.find(
      (ka) =>
        findUsedCollision(
          ka.canonicalName,
          usedAnswers,
          ka.canonicalId,
          ka.canonicalName
        ) !== null
    ) ??
    verifiedAnswers[0];

  return {
    ok: true,
    verifiedAnswers,
    mostObvious: matchedObvious,
    unusedEscapeCount,
    prunedNames,
  };
}

export function sanitizeInfinitePrompt(rawPrompt: string): string {
  return rawPrompt
    .trim()
    .replace(/^(?:piso|nivel|ronda|pregunta)\s*#?\d+\s*[:.\-–—]\s*/i, '')
    .trim();
}

/**
 * Rejects floor-numbered prompts ("Piso 15: ...") and numeric/counting/year/age/quantity
 * trivia ("¿Cuántos...?", "estrenado en 2010", "más de 2 temporadas"), while allowing
 * canonical anime proper nouns that contain numbers (e.g., "Super Saiyan 3", "CP9", "Universo 6").
 */
export function isNumericOrFloorPrompt(prompt: string): boolean {
  const trimmed = prompt.trim();
  const norm = normalizeAnswerText(trimmed);

  // 1. Floor / level / round number prefix anywhere at start
  if (/^(?:piso|nivel|ronda|pregunta)\s*#?\d+/i.test(trimmed)) {
    return true;
  }

  // 2. Numeric / quantity / date / age / counting questions
  const numericQuestionPatterns: RegExp[] = [
    /\bcuantos\b/,
    /\bcuantas\b/,
    /\ben que ano\b/,
    /\bque ano\b/,
    /\bque edad\b/,
    /\bnumero de\b/,
    /\bcantidad de\b/,
    /\bporcentaje\b/,
    /\bfecha de estreno\b/,
    /\bcuantas veces\b/,
    /\bcuantos episodios\b/,
    /\bcuantos capitulos\b/,
    /\bcuantas temporadas\b/,
    /\b(?:antes|despues|partir)\s+(?:del?\s+)?(?:ano\s+)?(?:19|20)\d{2}\b/,
    /\bestrenad[oa]\s+(?:en|antes|despues|entre)\s+.*\b(?:19|20)\d{2}\b/,
    /\bdecada\s+de\s+los\s+\d{2,4}\b/,
    /\bmas\s+de\s+(?:\d+|una?|dos|tres|cuatro|cinco|diez|cien)\s+(?:temporadas|episodios|capitulos|anos|veces|peliculas)\b/,
    /\bmenos\s+de\s+(?:\d+|una?|dos|tres|cuatro|cinco|diez)\s+(?:temporadas|episodios|capitulos|anos|veces)\b/,
  ];

  return numericQuestionPatterns.some((pattern) => pattern.test(norm));
}

export function isGenericOrRepeatablePrompt(prompt: string): boolean {
  const norm = normalizeAnswerText(prompt);
  const genericPatterns = [
    'que aun no hayas utilizado',
    'que no hayas utilizado',
    'que no hayas usado',
    'que aun no hayas usado',
    'sin repetir respuestas',
    'nombra otro personaje aliado o antagonista',
    'nombra otro anime personaje o referente',
    'nombra cualquier personaje',
    'nombra otro personaje de',
    'menciona otro personaje de',
    'nombra otro anime de',
    'que no haya aparecido todavia en tu torre',
  ];
  return genericPatterns.some((phrase) => norm.includes(phrase));
}

export function isSingleAnswerRiddle(prompt: string): boolean {
  const norm = normalizeAnswerText(prompt);
  return (
    /^(?:identifica|senala|indica)\s+(?:al|a la|quien es el|quien es la)\b/.test(
      norm
    ) ||
    /\bel unico\b|\bla unica\b/.test(norm)
  );
}

function extractMeaningfulTokens(text: string): Set<string> {
  const tokens = normalizeAnswerText(text)
    .split(' ')
    .filter((tok) => tok.length >= 3 && !STOPWORDS.has(tok));
  return new Set(tokens);
}

export function isNearDuplicatePrompt(
  candidate: string,
  askedPrompts: string[]
): boolean {
  const normCandidate = normalizeAnswerText(candidate);
  if (!normCandidate) return true;

  const candidateTokens = extractMeaningfulTokens(candidate);

  for (const asked of askedPrompts) {
    const normAsked = normalizeAnswerText(asked);
    if (normAsked === normCandidate) {
      return true;
    }
    const askedTokens = extractMeaningfulTokens(asked);
    const minSize = Math.min(candidateTokens.size, askedTokens.size);
    if (minSize >= 3) {
      let intersection = 0;
      for (const tok of candidateTokens) {
        if (askedTokens.has(tok)) intersection += 1;
      }
      const union = candidateTokens.size + askedTokens.size - intersection;
      if (minSize === 3) {
        if (union > 0 && intersection === 3 && intersection / union >= 0.75) {
          return true;
        }
      } else if (
        (union > 0 && intersection / union >= 0.58) ||
        (minSize > 0 && intersection / minSize >= 0.78)
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Detects whether two questions effectively ask for the same canonical answer pool
 * (e.g., Spanish paraphrases of the exact same group/concept across merged banks or AI batches),
 * while preserving legitimate bait->trap narrowing (e.g., 10-answer broad pool vs 3-answer subset,
 * or 3-answer Floor 7 trio trap vs 2-answer Floor 11 duo trap).
 */
export function haveNearIdenticalAnswerSet(
  answersA: KnownAnswer[],
  answersB: KnownAnswer[]
): boolean {
  if (answersA.length === 0 || answersB.length === 0) return false;
  const setA = new Set(answersA.map((ka) => ka.canonicalId).filter(Boolean));
  const setB = new Set(answersB.map((ka) => ka.canonicalId).filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return false;

  let intersection = 0;
  for (const id of setA) {
    if (setB.has(id)) intersection += 1;
  }
  if (intersection === 0) return false;

  const union = setA.size + setB.size - intersection;
  const minSize = Math.min(setA.size, setB.size);
  const jaccard = intersection / union;
  const containment = intersection / minSize;

  // Tiny closed pools (<= 3 answers): block identical or 3/4 overlaps (J >= 0.75),
  // but allow distinct trio (3) vs duo (2) traps (J = 0.67) unless prompts also collide.
  if (minSize <= 3) {
    return jaccard >= 0.75;
  }

  // Medium/large pools (>= 4 answers): block paraphrased same-group questions
  return jaccard >= 0.62 || (containment >= 0.88 && jaccard >= 0.55);
}

/**
 * Returns true if `candidate` duplicates any question in `existing` either by prompt wording
 * (paraphrase / near-duplicate text) OR by having a near-identical canonical answer pool.
 */
export function isConceptuallyDuplicateQuestion(
  candidate: Pick<TowerQuestion, 'prompt' | 'knownAnswers'>,
  existing: Array<Pick<TowerQuestion, 'prompt' | 'knownAnswers'>>
): boolean {
  if (existing.length === 0) return false;
  if (
    isNearDuplicatePrompt(
      candidate.prompt,
      existing.map((q) => q.prompt)
    )
  ) {
    return true;
  }
  return existing.some((q) =>
    haveNearIdenticalAnswerSet(candidate.knownAnswers, q.knownAnswers)
  );
}

export function validateInfinitePromptQuality(
  prompt: string,
  askedPrompts: string[],
  targetFloor?: number
): { ok: boolean; reason?: string } {
  const cleaned = sanitizeInfinitePrompt(prompt);
  if (!cleaned || cleaned.length < 20) {
    return { ok: false, reason: 'enunciado vacío o demasiado corto' };
  }
  if (isNumericOrFloorPrompt(cleaned)) {
    return {
      ok: false,
      reason: `enunciado numérico o con prefijo de piso prohibido: "${cleaned}"`,
    };
  }
  if (isGenericOrRepeatablePrompt(cleaned)) {
    return {
      ok: false,
      reason: `enunciado genérico prohibido: "${cleaned}"`,
    };
  }
  if (isSingleAnswerRiddle(cleaned)) {
    return {
      ok: false,
      reason: `enunciado formulado como adivinanza de respuesta única: "${cleaned}"`,
    };
  }
  if (targetFloor !== undefined && targetFloor >= 7 && isBroadOrGeneralPrompt(cleaned)) {
    return {
      ok: false,
      reason: `pregunta general prohibida desde el piso 7: "${cleaned}"`,
    };
  }
  if (isNearDuplicatePrompt(cleaned, askedPrompts)) {
    return {
      ok: false,
      reason: `enunciado repetido o demasiado similar a uno previo: "${cleaned}"`,
    };
  }
  return { ok: true };
}

/**
 * Analyzes the player's full answer history before generating or selecting the next
 * Infinite Mode floor. Produces ranked trap targets, avoided thematic angles, and
 * explicit difficulty/trap directives for the AI and thematic database engine.
 */
export function analyzeAnswerHistory(params: {
  topicId: string;
  targetFloor: number;
  usedAnswers: UsedAnswerRecord[];
  askedPrompts: string[];
  alreadyTargetedIds?: string[];
  databasePool?: TowerQuestion[];
}): AnswerHistoryAnalysis {
  const {
    topicId,
    targetFloor,
    usedAnswers,
    askedPrompts,
    alreadyTargetedIds = [],
    databasePool = [],
  } = params;

  const topic = getTopicById(topicId);
  const topicName = topic?.name ?? topicId;
  const targetDifficultyTag = getDifficultyTagForFloor(targetFloor);
  const allowedDifficultyTags = getAllowedDifficultyTagsForFloor(targetFloor);
  const maxValidPoolSize = getMaxValidPoolSizeForTag(targetDifficultyTag);
  const targetedSet = new Set(alreadyTargetedIds);

  // Measure which thematic tags were already covered by asked prompts
  const tagCounts = new Map<string, number>();
  const normalizedAsked = new Set(askedPrompts.map(normalizeAnswerText));
  for (const dbQ of databasePool) {
    if (normalizedAsked.has(normalizeAnswerText(dbQ.prompt))) {
      for (const tag of dbQ.thematicTags ?? []) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
  }
  const avoidedThematicTags = Array.from(tagCounts.entries())
    .filter(([, count]) => count >= 2)
    .map(([tag]) => tag);

  // Score every entity in the player's answer history as a deliberate trap target
  const spentEntities = usedAnswers.map((u) => ({
    floor: u.level,
    canonicalId: u.canonicalId,
    canonicalName: u.canonicalName,
    aliases: u.aliases ?? [],
    spentOnPrompt: u.questionPrompt,
    alreadyTrapped: targetedSet.has(u.canonicalId),
  }));

  const rankedTargets: HistoryTrapTarget[] = spentEntities.map((entry, idx) => {
    const matchingDbQuestions = databasePool.filter((dbQ) =>
      dbQ.knownAnswers.some(
        (ka) =>
          ka.canonicalId === entry.canonicalId ||
          findUsedCollision(
            ka.canonicalName,
            [usedAnswers[idx]],
            ka.canonicalId,
            ka.canonicalName
          ) !== null
      )
    );

    const untargetedBonus = entry.alreadyTrapped ? 0 : 18;
    const leverageBonus = Math.min(10, matchingDbQuestions.length * 2);
    const recencyBonus = Math.min(
      6,
      Math.floor(((idx + 1) / Math.max(1, spentEntities.length)) * 6)
    );
    const suggestedAngles = Array.from(
      new Set(
        matchingDbQuestions
          .flatMap((q) => q.thematicTags ?? [])
          .filter((tag) => !avoidedThematicTags.includes(tag))
      )
    ).slice(0, 4);

    return {
      canonicalId: entry.canonicalId,
      canonicalName: entry.canonicalName,
      usedAtFloor: entry.floor,
      spentOnPrompt: entry.spentOnPrompt,
      alreadyTrapped: entry.alreadyTrapped,
      trapLeverageScore: untargetedBonus + leverageBonus + recencyBonus,
      suggestedAngles,
    };
  });

  rankedTargets.sort((a, b) => b.trapLeverageScore - a.trapLeverageScore);

  const minUnusedEscapes = getMinUnusedEscapesForFloor(targetFloor);
  const maxUnusedEscapes = getMaxUnusedEscapesForFloor(targetFloor);
  const minTotalVerifiedAnswers = getMinTotalVerifiedAnswersForFloor(targetFloor);

  let trapDirective =
    'TRAMPA TÁCTICA SUAVE (dificultad medio, pisos 4–6): Formula una condición compartida por un grupo, facción, linaje, rango o arco (mínimo 5 personajes canónicos en el universo de la serie) donde una entidad ya gastada sea una opción natural, garantizando AL MENOS 3 escapes canónicos reales fuera del historial.';

  if (targetFloor >= 7 && targetFloor <= 10) {
    trapDirective =
      'ACORRALAMIENTO CERRADO ESTRICTO (pisos 7–10, después de la pregunta 6): PROHIBIDO preguntas generales o abiertas. Diseña una pregunta de universo canónico cerrado basada en el historial que deje EXCLUSIVAMENTE entre 1 y 3 respuestas válidas posibles SIN USAR (excluyendo las que ya respondió el jugador). Si existen más de 3 respuestas válidas restantes en todo el canon, la pregunta será rechazada.';
  } else if (targetFloor >= 11) {
    trapDirective =
      'TRAMPA QUIRÚRGICA EXTREMA (piso 11+, después de la pregunta 10): PROHIBIDO preguntas generales o amplias. Diseña una condición canónica cerrada y ultraespecífica que ataque el historial del jugador y deje EXCLUSIVAMENTE 1 o 2 respuestas válidas posibles MÁXIMO SIN USAR (nunca 0, nunca 3 o más en todo el canon).';
  }

  return {
    topicId,
    topicName,
    targetFloor,
    targetDifficultyTag,
    allowedDifficultyTags,
    maxValidPoolSize,
    minUnusedEscapes,
    maxUnusedEscapes,
    minTotalVerifiedAnswers,
    totalUsedCount: usedAnswers.length,
    spentEntities,
    priorityTrapTargets: rankedTargets,
    avoidedThematicTags,
    trapDirective,
  };
}

/**
 * Selects the best unasked, specific, non-numeric question from the thematic database
 * using explicit difficulty tags, closed-pool enforcement for Floor 7+, and the player's
 * analyzed answer history.
 */
export function selectThematicDatabaseQuestion(params: {
  topicId: string;
  targetFloor: number;
  databasePool: TowerQuestion[];
  usedAnswers: UsedAnswerRecord[];
  askedPrompts: string[];
  askedQuestions?: Array<Pick<TowerQuestion, 'prompt' | 'knownAnswers'>>;
  alreadyTargetedIds?: string[];
}): TowerQuestion {
  const {
    topicId,
    targetFloor,
    databasePool,
    usedAnswers,
    askedPrompts,
    askedQuestions = [],
    alreadyTargetedIds = [],
  } = params;

  const topic = getTopicById(topicId);
  const topicName = topic?.name ?? topicId;
  const isFranchise = topic?.mode === 'franchise';

  const historyAnalysis = analyzeAnswerHistory({
    topicId,
    targetFloor,
    usedAnswers,
    askedPrompts,
    alreadyTargetedIds,
    databasePool,
  });

  const priorityTargetIds = new Set(
    historyAnalysis.priorityTrapTargets
      .filter((t) => !t.alreadyTrapped)
      .slice(0, 5)
      .map((t) => t.canonicalId)
  );
  const alreadyTargetedSet = new Set(alreadyTargetedIds);
  const avoidedTagSet = new Set(historyAnalysis.avoidedThematicTags);

  // Build full conceptual history: explicit askedQuestions + any database question whose prompt
  // matches askedPrompts, so answer-set duplicates are blocked even when only prompts are supplied.
  const effectiveAskedQuestions: Array<
    Pick<TowerQuestion, 'prompt' | 'knownAnswers'>
  > = [...askedQuestions];
  if (askedPrompts.length > 0) {
    for (const dbQ of databasePool) {
      if (isNearDuplicatePrompt(dbQ.prompt, askedPrompts)) {
        effectiveAskedQuestions.push({
          prompt: dbQ.prompt,
          knownAnswers: dbQ.knownAnswers,
        });
      }
    }
  }

  // 1. Filter thematic database strictly: specific, non-numeric, non-generic, unasked
  // (no text OR concept duplicates, strictly non-general for targetFloor >= 7), and NEVER allow 0-unused dead-ends!
  const eligible = databasePool.filter((q) => {
    const quality = validateInfinitePromptQuality(q.prompt, askedPrompts, targetFloor);
    if (!quality.ok) return false;
    if (isConceptuallyDuplicateQuestion(q, effectiveAskedQuestions)) return false;
    if (q.knownAnswers.length > 0 && countUnusedEscapes(q.knownAnswers, usedAnswers) < 1) {
      return false;
    }
    return true;
  });

  const minRequiredEscapes = historyAnalysis.minUnusedEscapes;
  const maxAllowedEscapes = historyAnalysis.maxUnusedEscapes;

  let candidatePool: TowerQuestion[] = [];

  if (targetFloor >= 7 && maxAllowedEscapes !== null) {
    const isClosedOrNarrowExtreme = (q: TowerQuestion): boolean =>
      q.closedCanonicalPool === true ||
      (q.difficultyTag === 'extremo' && q.knownAnswers.length <= 3);

    // On Floors 7–10, first try closed-pool 'dificil' (non-extremo) traps so Floor 11+
    // surgical 2-answer traps stay reserved for Floor 11+!
    if (targetFloor <= 10) {
      candidatePool = eligible.filter((q) => {
        const unused = countUnusedEscapes(q.knownAnswers, usedAnswers);
        return (
          q.closedCanonicalPool === true &&
          q.difficultyTag !== 'extremo' &&
          unused >= 1 &&
          unused <= maxAllowedEscapes
        );
      });
    }

    // Tier A (Strict): closedCanonicalPool (or narrow extreme) AND 1 <= unused <= maxAllowedEscapes
    if (candidatePool.length === 0) {
      candidatePool = eligible.filter((q) => {
        const unused = countUnusedEscapes(q.knownAnswers, usedAnswers);
        return (
          isClosedOrNarrowExtreme(q) &&
          unused >= 1 &&
          unused <= maxAllowedEscapes
        );
      });
    }

    // Tier B: any non-general narrow pool whose unused answers strictly fit [1, maxAllowedEscapes]
    if (candidatePool.length === 0) {
      candidatePool = eligible.filter((q) => {
        const unused = countUnusedEscapes(q.knownAnswers, usedAnswers);
        return (
          unused >= 1 &&
          unused <= maxAllowedEscapes &&
          q.knownAnswers.length <= (targetFloor >= 11 ? 4 : 5)
        );
      });
    }

    // Tier C: any non-general question whose remaining unused escapes fit [1, maxAllowedEscapes]
    if (candidatePool.length === 0) {
      candidatePool = eligible.filter((q) => {
        const unused = countUnusedEscapes(q.knownAnswers, usedAnswers);
        return unused >= 1 && unused <= maxAllowedEscapes;
      });
    }

    // Tier D (Exhaustion fallback on very deep offline runs): closedCanonicalPool with >= 1 unused
    if (candidatePool.length === 0) {
      candidatePool = eligible.filter(
        (q) =>
          q.closedCanonicalPool === true &&
          countUnusedEscapes(q.knownAnswers, usedAnswers) >= 1
      );
    }

    // Tier E: tightest unasked non-general question with >= 1 unused
    if (candidatePool.length === 0) {
      candidatePool = eligible.filter(
        (q) => countUnusedEscapes(q.knownAnswers, usedAnswers) >= 1
      );
    }
  } else {
    // Floors 1–6: enforce minimum unused escapes strictly before stepping down
    candidatePool = eligible.filter(
      (q) => countUnusedEscapes(q.knownAnswers, usedAnswers) >= minRequiredEscapes
    );
    if (candidatePool.length === 0 && minRequiredEscapes > 2) {
      candidatePool = eligible.filter(
        (q) => countUnusedEscapes(q.knownAnswers, usedAnswers) >= 2
      );
    }
    if (candidatePool.length === 0) {
      candidatePool = eligible.filter(
        (q) => countUnusedEscapes(q.knownAnswers, usedAnswers) >= 1
      );
    }
  }

  const scored = candidatePool.map((q) => {
    const qTag: QuestionDifficultyTag =
      q.difficultyTag ?? getDifficultyTagForFloor(q.level);
    const unusedCount = countUnusedEscapes(q.knownAnswers, usedAnswers);
    const trapHit =
      findUsedCollision(
        q.mostObviousAnswer,
        usedAnswers,
        q.mostObviousCanonicalId,
        q.mostObviousAnswer
      ) ??
      q.knownAnswers
        .map((ka) =>
          findUsedCollision(
            ka.canonicalName,
            usedAnswers,
            ka.canonicalId,
            ka.canonicalName
          )
        )
        .find((hit): hit is UsedAnswerRecord => hit !== null) ??
      null;

    const isAlreadyTargeted =
      Boolean(q.mostObviousCanonicalId) &&
      alreadyTargetedSet.has(q.mostObviousCanonicalId);

    const priorityTrapBonus =
      trapHit && priorityTargetIds.has(trapHit.canonicalId)
        ? 34
        : trapHit && !isAlreadyTargeted
          ? 20
          : trapHit
            ? 8
            : 0;

    const alreadyTargetedPenalty = isAlreadyTargeted ? -16 : 0;

    // Count how many answers of this question are already locked by the player
    const lockedAnswersCount = q.knownAnswers.filter(
      (ka) =>
        findUsedCollision(
          ka.canonicalName,
          usedAnswers,
          ka.canonicalId,
          ka.canonicalName
        ) !== null
    ).length;
    const squeezeBonus =
      targetFloor <= 6
        ? Math.min(8, lockedAnswersCount * 3)
        : Math.min(20, lockedAnswersCount * 8);

    const closedPoolBonus =
      targetFloor >= 7 && q.closedCanonicalPool === true ? 24 : 0;

    // Match explicit difficulty tag to current floor band (and reserve 'extremo' for Floor 11+)
    const tagRank = historyAnalysis.allowedDifficultyTags.indexOf(qTag);
    let difficultyMatchBonus =
      targetFloor <= 6 && qTag === 'extremo'
        ? -30
        : tagRank === 0
          ? 16
          : tagRank === 1
            ? 7
            : tagRank === 2
              ? 2
              : -6;
    if (targetFloor >= 7 && targetFloor <= 10 && qTag === 'extremo') {
      difficultyMatchBonus -= 18;
    }

    // Reward exact cap compliance on Floor 7+ and fair headroom on Floors 4–6
    let poolFitBonus = 0;
    if (targetFloor <= 6) {
      poolFitBonus = unusedCount >= minRequiredEscapes ? 12 : -10;
    } else if (maxAllowedEscapes !== null) {
      if (unusedCount >= 1 && unusedCount <= maxAllowedEscapes) {
        poolFitBonus =
          targetFloor <= 10 ? 12 + unusedCount * 2 : 18 - unusedCount * 2;
      } else {
        poolFitBonus = -Math.min(24, (unusedCount - maxAllowedEscapes) * 6);
      }
    }

    const freshAngleBonus =
      (q.thematicTags ?? []).length > 0 &&
      !(q.thematicTags ?? []).some((t) => avoidedTagSet.has(t))
        ? 5
        : 0;

    return {
      question: q,
      trapHit,
      score:
        priorityTrapBonus +
        alreadyTargetedPenalty +
        squeezeBonus +
        closedPoolBonus +
        difficultyMatchBonus +
        poolFitBonus +
        freshAngleBonus,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    const picked = scored[0];
    return {
      ...picked.question,
      id: `${topicId}-inf-db-${targetFloor}-${Date.now()}`,
      level: targetFloor,
      difficulty: getDifficultyForLevel(targetFloor),
      difficultyTag:
        picked.question.difficultyTag ?? historyAnalysis.targetDifficultyTag,
      trapTier: getInfiniteTrapTier(targetFloor),
      trapSourceLevel: picked.trapHit?.level ?? picked.question.trapSourceLevel,
    };
  }

  // 2. Secondary thematic tier: difficulty-tagged qualitative non-numeric templates.
  // Never attach unrelated characters from other questions as obviousAnswers / alternatives.
  const templates = getNarrowConstraintFallbackPrompts(topicName, isFranchise);
  const unaskedTemplates = templates.filter(
    (tpl) => validateInfinitePromptQuality(tpl.prompt, askedPrompts).ok
  );

  // Order templates by difficulty tag closeness to current floor
  unaskedTemplates.sort((a, b) => {
    const rankA = historyAnalysis.allowedDifficultyTags.indexOf(a.difficultyTag);
    const rankB = historyAnalysis.allowedDifficultyTags.indexOf(b.difficultyTag);
    const normA = rankA === -1 ? 99 : rankA;
    const normB = rankB === -1 ? 99 : rankB;
    return normA - normB;
  });

  const chosenTemplate = unaskedTemplates[0];
  if (chosenTemplate) {
    return {
      id: `${topicId}-inf-tpl-${chosenTemplate.id}-${targetFloor}-${Date.now()}`,
      level: targetFloor,
      topicId,
      topicName,
      difficulty: getDifficultyForLevel(targetFloor),
      difficultyTag: chosenTemplate.difficultyTag,
      thematicTags: chosenTemplate.thematicTags,
      trapTier: getInfiniteTrapTier(targetFloor),
      prompt: chosenTemplate.prompt,
      mostObviousAnswer: '',
      mostObviousCanonicalId: '',
      trapSourceLevel: undefined,
      obviousAnswers: [],
      knownAnswers: [],
      referenceNotes: chosenTemplate.notes,
    };
  }

  // 3. Final non-numeric, non-generic synthesis (only reached after 25–35+ offline floors)
  const roleDimensions = isFranchise
    ? [
        'que haya luchado en un escenario aéreo, espacial o sobrenatural',
        'que posea una técnica o habilidad heredada de su linaje o maestro',
        'que haya actuado como guardián, escolta o mano derecha de un líder',
        'que haya perdido temporalmente sus poderes o quedado incapacitado en un arco',
        'que haya intervenido de forma decisiva en un rescate o fuga imposible',
        'que sea reconocido por un atuendo, armadura o accesorio simbólico',
        'que haya enfrentado directamente al protagonista sin llegar a ser su enemigo final',
        'que haya entrenado en un lugar aislado o dimensión especial',
      ]
    : [
        'donde los combates dependan de la estrategia psicológica y las reglas estrictas',
        'cuya ambientación mezcle elementos históricos con fantasía o ciencia ficción',
        'donde un objeto maldito, reliquia o tecnología prohibida desencadene el conflicto',
        'cuyo grupo protagonista esté formado por marginados o rebeldes contra un imperio',
        'célebre por un final agridulce o de gran impacto emocional',
        'donde el viaje físico entre regiones o reinos estructure toda la narrativa',
      ];

  const synthesizedPrompt =
    roleDimensions
      .map((clause) =>
        isFranchise
          ? `Nombra un personaje canónico de ${topicName} ${clause}.`
          : `Nombra un anime de ${topicName} ${clause}.`
      )
      .find((candidate) =>
        validateInfinitePromptQuality(candidate, askedPrompts).ok
      ) ??
    (isFranchise
      ? `Nombra un personaje canónico de ${topicName} vinculado a un arco decisivo de la trama.`
      : `Nombra un anime representativo de ${topicName} con un conflicto central memorable.`);

  return {
    id: `${topicId}-inf-synth-${targetFloor}-${Date.now()}`,
    level: targetFloor,
    topicId,
    topicName,
    difficulty: getDifficultyForLevel(targetFloor),
    difficultyTag: historyAnalysis.targetDifficultyTag,
    thematicTags: ['sintesis-tematica'],
    trapTier: getInfiniteTrapTier(targetFloor),
    prompt: synthesizedPrompt,
    mostObviousAnswer: '',
    mostObviousCanonicalId: '',
    trapSourceLevel: undefined,
    obviousAnswers: [],
    knownAnswers: [],
    referenceNotes: `Restricción cualitativa temática en ${topicName}.`,
  };
}
