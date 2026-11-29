import type {
  KnownAnswer,
  TowerQuestion,
  UsedAnswerRecord,
  ValidationResult,
} from './types.ts';

/**
 * Normalizes text by lowercasing, removing accents/diacritics,
 * stripping punctuation, and collapsing whitespace.
 */
export function normalizeAnswerText(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`´".,!?:;()[\]{}\-_/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenSortedKey(normalized: string): string {
  return normalized
    .split(' ')
    .filter(Boolean)
    .sort()
    .join(' ');
}

export function slugifyCanonicalId(name: string): string {
  return normalizeAnswerText(name).replace(/\s+/g, '-');
}

/**
 * Standard Levenshtein edit distance for minor typo resilience.
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) {
      prev[j] = curr[j];
    }
  }

  return prev[b.length];
}

export function compactAnswerKey(normalized: string): string {
  return normalized.replace(/\s+/g, '');
}

/**
 * Extracts all numeric sequences in order (e.g. "androide 18" -> "18",
 * "super saiyan 3" -> "3"). Fuzzy matching is strictly forbidden across
 * entries with differing numeric signatures so "Androide 18" can never
 * collapse into "Androide 17".
 */
export function extractDigitSignature(normalized: string): string {
  const digits = normalized.match(/\d+/g);
  return digits ? digits.join('|') : '';
}

export function hasCompatibleDigitSignature(aNorm: string, bNorm: string): boolean {
  return extractDigitSignature(aNorm) === extractDigitSignature(bNorm);
}

const GENERIC_SINGLE_TOKENS = new Set([
  'androide',
  'android',
  'numero',
  'super',
  'capitan',
  'captain',
  'maestro',
  'master',
  'doctor',
  'senor',
  'principe',
  'prince',
  'reina',
  'queen',
  'king',
  'lord',
  'gran',
  'great',
  'dios',
  'diosa',
  'emperador',
  'general',
  'teniente',
  'sargento',
  'profesor',
  'agente',
  'hermano',
  'hermana',
  'padre',
  'madre',
  'abuelo',
  'abuela',
  'joven',
  'viejo',
  'dark',
  'black',
  'white',
  'mega',
  'ultra',
  'gamma',
  'alpha',
  'beta',
  'omega',
  'cyber',
  'metal',
  'mecha',
  'golden',
  'silver',
]);

/**
 * Checks token-by-token fuzzy distance when two normalized strings share the
 * same multi-word count (e.g. "naruto uzumaki" vs "boruto uzumaki" or
 * "maki zenin" vs "mai zenin"). Short tokens (<= 4 chars) must match exactly,
 * and longer tokens allow at most 1 edit per word (max 2 total across the phrase).
 */
function getSameWordCountFuzzyDistance(
  tokensA: string[],
  tokensB: string[]
): number | null {
  let totalDist = 0;
  let differingTokens = 0;

  for (let i = 0; i < tokensA.length; i += 1) {
    const a = tokensA[i];
    const b = tokensB[i];
    if (a === b) continue;

    differingTokens += 1;
    const minLen = Math.min(a.length, b.length);
    // Short words/given names (<= 4 chars like Mai/Maki, Gon/Ging, Dio/Diego, Loid/Bond, Amor/Flor)
    // must match exactly so distinct characters/terms never collapse together.
    if (minLen <= 4) {
      return null;
    }

    if (Math.abs(a.length - b.length) > 1) {
      return null;
    }

    const d = levenshteinDistance(a, b);
    // Even for 5+ char words, allow at most 1 typo per token (blocks Gohan/Goten=2, Naruto/Boruto=2, Illumi/Milluki=2)
    if (d > 1) {
      return null;
    }

    totalDist += d;
    if (totalDist > 2 || differingTokens > 2) {
      return null;
    }
  }

  return totalDist > 0 ? totalDist : 0;
}

/**
 * Computes match distance between two normalized strings:
 * - 0: exact match, space-stripped compact match ("ten shin han" === "tenshinhan"),
 *      or token-sorted match ("naruto uzumaki" === "uzumaki naruto")
 * - 1..2: guarded Levenshtein typo match (ONLY if both share the exact same
 *      numeric signature and pass token-aware multi-word safety guards)
 * - null: no match
 */
export function getVariantMatchDistance(
  inputNorm: string,
  variantNorm: string
): number | null {
  if (!inputNorm || !variantNorm) return null;
  if (inputNorm === variantNorm) return 0;

  const inputCompact = compactAnswerKey(inputNorm);
  const variantCompact = compactAnswerKey(variantNorm);
  if (inputCompact && inputCompact === variantCompact) {
    return 0;
  }

  // Handle 2-word Japanese/Western name order swaps ("Naruto Uzumaki" <-> "Uzumaki Naruto")
  // without colliding distinct 3+ word phrases ("One For All" vs "All For One").
  const rawInputTokens = inputNorm.split(' ').filter(Boolean);
  const rawVariantTokens = variantNorm.split(' ').filter(Boolean);
  if (
    rawInputTokens.length === 2 &&
    rawVariantTokens.length === 2 &&
    tokenSortedKey(inputNorm) === tokenSortedKey(variantNorm)
  ) {
    return 0;
  }

  // Strict numeric identity guard: never fuzzy-match across different numbers
  if (!hasCompatibleDigitSignature(inputNorm, variantNorm)) {
    return null;
  }

  const inputTokens = rawInputTokens;
  const variantTokens = rawVariantTokens;

  // When both strings are multi-word with the same word count, enforce per-word typo bounds
  // so sibling names or phrases sharing a prefix/surname never cross-match.
  if (inputTokens.length >= 2 && inputTokens.length === variantTokens.length) {
    return getSameWordCountFuzzyDistance(inputTokens, variantTokens);
  }

  let bestDist: number | null = null;

  // Single-word typo tolerance (guarded for short tokens & initial letter)
  // Requiring minLen >= 6 and matching first letter prevents distinct 5-6 char
  // anime names from colliding (e.g. "Hanami" vs "Nanami", "Yandere" vs "Dandere",
  // "Shiro" vs "Shiroe", "Genos" vs "Genus").
  if (inputTokens.length === 1 && variantTokens.length === 1) {
    const maxLen = Math.max(inputNorm.length, variantNorm.length);
    const minLen = Math.min(inputNorm.length, variantNorm.length);
    if (minLen >= 6 && inputNorm[0] === variantNorm[0]) {
      const allowedEdits = maxLen >= 10 ? 2 : 1;
      if (Math.abs(inputNorm.length - variantNorm.length) <= allowedEdits) {
        const dist = levenshteinDistance(inputNorm, variantNorm);
        if (dist <= allowedEdits) {
          bestDist = dist;
        }
      }
    }
  }

  // Compact (space-stripped) typo tolerance when word counts differ
  // e.g., "tien shinhan" ("tienshinhan", 2 words) vs "ten shin han" ("tenshinhan", 3 words) -> distance 1
  if (inputTokens.length !== variantTokens.length) {
    const maxCompactLen = Math.max(inputCompact.length, variantCompact.length);
    const minCompactLen = Math.min(inputCompact.length, variantCompact.length);
    if (minCompactLen >= 8 && inputCompact[0] === variantCompact[0]) {
      const allowedCompactEdits = maxCompactLen >= 11 ? 2 : 1;
      if (
        Math.abs(inputCompact.length - variantCompact.length) <=
        allowedCompactEdits
      ) {
        const compactDist = levenshteinDistance(inputCompact, variantCompact);
        if (compactDist <= allowedCompactEdits) {
          bestDist =
            bestDist === null ? compactDist : Math.min(bestDist, compactDist);
        }
      }
    }
  }

  return bestDist;
}

/**
 * Checks whether two strings represent the same entity or alias,
 * supporting exact match, space-stripped compound match, reversed
 * Japanese/Western name order, and digit-safe slight spelling typos.
 */
export function matchesVariant(inputNorm: string, variantNorm: string): boolean {
  return getVariantMatchDistance(inputNorm, variantNorm) !== null;
}

/**
 * Strict distance-0 equivalence (exact, space-stripped compact, or token-reversed).
 * Used when comparing two already-resolved canonical entities so distinct characters
 * like "Tanjiro Kamado" vs "Tanjuro Kamado" or "Yandere" vs "Dandere" never collide.
 */
function isExactEntityVariantMatch(aNorm: string, bNorm: string): boolean {
  return getVariantMatchDistance(aNorm, bNorm) === 0;
}

/**
 * Conservative fuzzy check for unmapped raw inputs in duplicate detection:
 * avoids false positives between distinct words like "yandere"/"dandere",
 * "shiro"/"shiroe", or "tanjiro"/"tanjuro" while still catching genuine
 * spacing/typo duplicates like "Tien Shinhan" or "Android 17".
 */
function matchesDirectCollisionVariant(
  inputNorm: string,
  variantNorm: string
): boolean {
  const dist = getVariantMatchDistance(inputNorm, variantNorm);
  if (dist === null) return false;
  if (dist === 0) return true;

  // Never allow fuzzy duplicate collision across differing initial letters (e.g. yandere vs dandere)
  if (inputNorm[0] !== variantNorm[0]) return false;

  const inputTokens = inputNorm.split(' ').filter(Boolean);
  const variantTokens = variantNorm.split(' ').filter(Boolean);
  // For single words, require length >= 7 so short distinct names (Shiro/Shiroe, Genus/Genos) never collide
  if (inputTokens.length === 1 && variantTokens.length === 1) {
    return Math.min(inputNorm.length, variantNorm.length) >= 7 && dist === 1;
  }

  // For multi-word phrases, require exact match on the final word (or first word >= 7 chars if only 1 edit)
  // while blocking 1-char distinct Japanese given-name pairs like Tanjiro vs Tanjuro
  if (inputTokens.length >= 2 && inputTokens.length === variantTokens.length) {
    const lastA = inputTokens[inputTokens.length - 1];
    const lastB = variantTokens[variantTokens.length - 1];
    const firstA = inputTokens[0];
    const firstB = variantTokens[0];
    // If surnames are identical (e.g., "tanjiro kamado" vs "tanjuro kamado") and first names differ,
    // treat as potentially distinct family members unless the digit signature is present (e.g. "android 17" vs "androide 17")
    if (
      lastA === lastB &&
      firstA !== firstB &&
      extractDigitSignature(inputNorm) === ''
    ) {
      return false;
    }
    return dist <= 1;
  }

  return dist <= 1;
}

export function findMatchingKnownAnswer(
  rawInput: string,
  knownAnswers: KnownAnswer[]
): KnownAnswer | null {
  const inputNorm = normalizeAnswerText(rawInput);
  if (!inputNorm) return null;

  let bestEntry: KnownAnswer | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const entry of knownAnswers) {
    const candidates = [entry.canonicalName, ...entry.aliases];
    for (const candidate of candidates) {
      const dist = getVariantMatchDistance(
        inputNorm,
        normalizeAnswerText(candidate)
      );
      if (dist === null) continue;
      if (dist === 0) {
        return entry;
      }
      if (dist < bestDistance) {
        bestDistance = dist;
        bestEntry = entry;
      }
    }
  }

  return bestEntry;
}

/**
 * Checks whether an input or canonical answer collides with any entity
 * already used earlier in the same match (including aliases, compact
 * space-stripped forms, and canonical IDs) without falsely blocking
 * distinct characters or siblings.
 */
export function findUsedCollision(
  rawInput: string,
  usedAnswers: UsedAnswerRecord[],
  resolvedCanonicalId?: string,
  resolvedCanonicalName?: string,
  resolvedAliases?: string[]
): UsedAnswerRecord | null {
  const inputNorm = normalizeAnswerText(rawInput);
  const resolvedNameNorm = resolvedCanonicalName
    ? normalizeAnswerText(resolvedCanonicalName)
    : '';
  const hasResolvedEntity = Boolean(resolvedCanonicalId);
  const resolvedIdNorm = resolvedCanonicalId
    ? slugifyCanonicalId(resolvedCanonicalId)
    : resolvedNameNorm
      ? slugifyCanonicalId(resolvedNameNorm)
      : '';
  const resolvedIdCompact = resolvedIdNorm.replace(/-/g, '');
  const resolvedAliasNorms = (resolvedAliases ?? [])
    .map(normalizeAnswerText)
    .filter(Boolean);

  for (const used of usedAnswers) {
    const usedIdNorm = slugifyCanonicalId(used.canonicalId || used.canonicalName);
    const usedIdCompact = usedIdNorm.replace(/-/g, '');
    if (
      resolvedIdNorm &&
      (usedIdNorm === resolvedIdNorm ||
        (resolvedIdCompact.length >= 4 && usedIdCompact === resolvedIdCompact))
    ) {
      return used;
    }

    const usedVariants = [used.canonicalName, used.rawInput, ...used.aliases]
      .map(normalizeAnswerText)
      .filter(Boolean);

    if (hasResolvedEntity) {
      // When rawInput already resolved to a distinct curated entity (e.g. "Vegeta" vs "Rey Vegeta",
      // "Boruto Uzumaki" vs "Naruto Uzumaki", "Tanjuro Kamado" vs "Tanjiro Kamado"),
      // only block if exact/compact/token-reversed variants match (including rawInput itself so
      // typing an already-used name like "Captain Tsubasa" never slips past via a fuzzy match).
      for (const variant of usedVariants) {
        if (inputNorm && isExactEntityVariantMatch(inputNorm, variant)) {
          return used;
        }
        if (resolvedNameNorm && isExactEntityVariantMatch(resolvedNameNorm, variant)) {
          return used;
        }
        if (
          resolvedAliasNorms.length > 0 &&
          resolvedAliasNorms.some((alias) =>
            isExactEntityVariantMatch(alias, variant)
          )
        ) {
          return used;
        }
      }
      continue;
    }

    for (const variant of usedVariants) {
      if (inputNorm && matchesDirectCollisionVariant(inputNorm, variant)) {
        return used;
      }
      if (
        resolvedNameNorm &&
        matchesDirectCollisionVariant(resolvedNameNorm, variant)
      ) {
        return used;
      }
      if (
        resolvedAliasNorms.length > 0 &&
        resolvedAliasNorms.some((alias) =>
          isExactEntityVariantMatch(alias, variant)
        )
      ) {
        return used;
      }
    }

    // Check distinctive EXACT single-token match against a multi-word canonical name
    // e.g., previously used "Naruto Uzumaki" and player now types "Naruto" or "Uzumaki".
    // Strictly exact (never fuzzy, so "Genos" never hits "Dr. Genus") and only for unmapped inputs.
    const usedCanonicalNorm = normalizeAnswerText(used.canonicalName);
    const canonicalTokens = usedCanonicalNorm
      .split(' ')
      .filter((tok) => tok.length >= 4 && !GENERIC_SINGLE_TOKENS.has(tok));

    if (
      inputNorm &&
      !inputNorm.includes(' ') &&
      inputNorm.length >= 4 &&
      !GENERIC_SINGLE_TOKENS.has(inputNorm) &&
      hasCompatibleDigitSignature(inputNorm, usedCanonicalNorm)
    ) {
      if (canonicalTokens.some((tok) => inputNorm === tok)) {
        return used;
      }
    }
  }

  return null;
}

/**
 * Evaluates a user's answer strictly against the local database and used-answer ledger.
 * Returns null if the answer is not in the local known-answers list (so Gemini can judge it).
 */
export function validateAnswerLocally(
  rawInput: string,
  question: TowerQuestion,
  usedAnswers: UsedAnswerRecord[]
): ValidationResult | null {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      isValid: false,
      canonicalAnswer: '',
      canonicalId: '',
      confidence: 1,
      reason: 'Escribe una respuesta antes de confirmar.',
      alreadyUsed: false,
      source: 'local',
    };
  }

  // First check known answers for this question
  const knownMatch = findMatchingKnownAnswer(trimmed, question.knownAnswers);
  if (knownMatch) {
    const collision = findUsedCollision(
      trimmed,
      usedAnswers,
      knownMatch.canonicalId,
      knownMatch.canonicalName,
      knownMatch.aliases
    );
    if (collision) {
      return {
        isValid: false,
        canonicalAnswer: collision.canonicalName,
        canonicalId: collision.canonicalId,
        confidence: 1,
        reason: `Ya utilizaste "${collision.canonicalName}" en el nivel ${collision.level}. Prueba con otra respuesta.`,
        alreadyUsed: true,
        source: 'local',
      };
    }

    return {
      isValid: true,
      canonicalAnswer: knownMatch.canonicalName,
      canonicalId: knownMatch.canonicalId,
      confidence: 0.99,
      reason: `Respuesta correcta: ${knownMatch.canonicalName}.`,
      alreadyUsed: false,
      source: 'local',
    };
  }

  // Even if not in this question's knownAnswers list, check if it directly repeats a used answer
  const directCollision = findUsedCollision(trimmed, usedAnswers);
  if (directCollision) {
    return {
      isValid: false,
      canonicalAnswer: directCollision.canonicalName,
      canonicalId: directCollision.canonicalId,
      confidence: 0.96,
      reason: `Ya utilizaste "${directCollision.canonicalName}" en el nivel ${directCollision.level}. No puedes repetir entidades.`,
      alreadyUsed: true,
      source: 'local',
    };
  }

  // Unknown locally — defer to Gemini AI or fallback rejection
  return null;
}
