import {
  AVATAR_CATALOG,
  AVATAR_CURRENCY_NAME,
  DEFAULT_AVATAR_ID,
  getAvatarById,
  isValidAvatarId,
  type AvatarDefinition,
} from './avatarCatalog.ts';
import { getTopicById } from './catalog.ts';
import {
  getBasePointsForLevel,
  QUESTION_TIME_LIMIT_SECONDS,
  TOTAL_TOWER_LEVELS,
} from './scoring.ts';

/* ============================================================================
   ANIME TOWER — ETAPA 5 · FASE 3 (LOTE 1)
   Pure, deterministic internal economy rules shared by guest mode and future
   server-authoritative persistence.
   ============================================================================ */

export const ECONOMY_CURRENCY_NAME = AVATAR_CURRENCY_NAME;

/** Only Classic and Infinite solo modes grant Fragmentos de Torre in Fase 3 */
export const ECONOMY_ELIGIBLE_MODES = ['classic', 'infinite'] as const;
export type EconomyEligibleMode = (typeof ECONOMY_ELIGIBLE_MODES)[number];

/**
 * Honest trust classification for reward origins.
 * Solo matches submitted by the browser MUST NEVER be labelled `server_verified`.
 */
export type RewardTrustLevel =
  | 'guest_local'
  | 'unverified_client'
  | 'server_verified';

export const ECONOMY_REWARD_CONFIG = {
  /** Torre Clásica */
  classicCompletionBase: 10,
  classicPerFloor: 5,
  classicTowerConquestBonus: 30,
  classicFirstTopicClearBonus: 25,

  /** Modo Infinito */
  infiniteCompletionBase: 10,
  infinitePerFloor: 4,
  infinitePerFloorMax: 80,
  infiniteRecordBaseBonus: 25,
  infiniteRecordPerExtraFloor: 5,
  infiniteRecordTotalMax: 75,
  infiniteRecordMinFloor: 3,
} as const;

export const ECONOMY_ANTI_ABUSE_LIMITS = {
  /** Minimum correct answers required to receive any match reward */
  minCorrectAnswersForReward: 1,
  /** Maximum rewarded solo matches per rolling 60-minute window */
  maxRewardedMatchesPerHour: 12,
  /** Maximum Fragmentos de Torre earned per calendar day from client/guest solo runs */
  maxDailySoloFragments: 600,
  /** Maximum plausible floor count in a single Infinite match */
  maxInfiniteFloorsPerMatch: 500,
  /** Maximum retained transactions in local guest history */
  maxGuestTransactionHistory: 50,
  /** Maximum retained match deduplication keys in local guest storage */
  maxGuestRewardedMatchKeys: 200,
} as const;

export const GUEST_ECONOMY_LIMITATIONS_NOTICE =
  'Modo Invitado: tus Fragmentos de Torre, historial y avatares desbloqueados se guardan únicamente en este navegador. No se sincronizan entre dispositivos ni se transfieren al crear o iniciar sesión en una cuenta registrada.';

export type EconomyTransactionKind =
  | 'match_reward'
  | 'avatar_purchase'
  | 'milestone_bonus'
  | 'admin_adjustment';

export type RewardBreakdownCode =
  | 'match_completion'
  | 'classic_floors'
  | 'classic_conquest'
  | 'classic_first_topic_clear'
  | 'infinite_floors'
  | 'infinite_new_record';

export interface RewardBreakdownLine {
  code: RewardBreakdownCode;
  label: string;
  amount: number;
}

export type EconomyNonGrantReason =
  | 'MODE_NOT_ELIGIBLE'
  | 'INVALID_MATCH_PAYLOAD'
  | 'ZERO_CORRECT_ANSWERS'
  | 'DUPLICATE_MATCH'
  | 'HOURLY_MATCH_CAP_REACHED'
  | 'DAILY_FRAGMENT_CAP_REACHED';

export interface EconomyMatchInput {
  matchKey: string;
  mode: string;
  topicId: string;
  score: number;
  correctCount: number;
  failedCount: number;
  maxLevelReached: number;
  bestStreak: number;
  completedTower: boolean;
  playedAt?: string;
}

export interface ValidatedEconomyMatch {
  matchKey: string;
  mode: EconomyEligibleMode;
  topicId: string;
  topicName: string;
  score: number;
  correctCount: number;
  failedCount: number;
  maxLevelReached: number;
  bestStreak: number;
  completedTower: boolean;
  playedAt: string;
}

export type MatchValidationOutcome =
  | {
      ok: true;
      value: ValidatedEconomyMatch;
    }
  | {
      ok: false;
      reason: 'MODE_NOT_ELIGIBLE' | 'INVALID_MATCH_PAYLOAD';
      error: string;
    };

export interface EconomyQuotaSnapshot {
  /** Number of solo matches already rewarded in the rolling 60-minute window */
  rewardedMatchesLastHour: number;
  /** Fragmentos already granted today from solo matches */
  fragmentsEarnedToday: number;
}

export interface EconomyRewardContext {
  /** Authoritative previous personal best floor in Infinite BEFORE this match */
  previousInfiniteBestFloor: number;
  /** Whether the player had ALREADY conquered this topic in Classic BEFORE this match */
  hasPreviouslyClearedTopic: boolean;
  /** Optional anti-abuse quota snapshot (evaluated when provided) */
  quota?: EconomyQuotaSnapshot;
  /** Honest provenance tag for the calculated reward */
  trustLevel: RewardTrustLevel;
}

export interface MatchRewardCalculation {
  eligible: boolean;
  grantedFragments: number;
  rawFragments: number;
  breakdown: RewardBreakdownLine[];
  isNewInfiniteRecord: boolean;
  isFirstTopicClear: boolean;
  cappedByDailyLimit: boolean;
  trustLevel: RewardTrustLevel;
  nonGrantReason?: EconomyNonGrantReason;
  validationError?: string;
  validatedMatch?: ValidatedEconomyMatch;
}

export interface EconomyTransactionRecord {
  id: string;
  idempotencyKey: string;
  kind: EconomyTransactionKind;
  /** Positive for credits, negative for avatar purchases; never 0 */
  delta: number;
  balanceAfter: number;
  sourceRef: string;
  description: string;
  trustLevel: RewardTrustLevel;
  breakdown?: RewardBreakdownLine[];
  createdAt: string;
}

export type AvatarOwnershipStatus = 'locked' | 'unlocked' | 'equipped';

export interface AvatarEconomyView {
  avatar: AvatarDefinition;
  price: number;
  status: AvatarOwnershipStatus;
  unlocked: boolean;
  equipped: boolean;
  /** Preview demonstration is always available, even for locked avatars */
  canPreviewDemo: true;
  canPurchase: boolean;
  missingFragments: number;
}

export type AvatarPurchaseEvaluation =
  | {
      ok: true;
      avatar: AvatarDefinition;
      price: number;
      balanceAfter: number;
    }
  | {
      ok: false;
      code:
        | 'UNKNOWN_AVATAR'
        | 'ALREADY_OWNED'
        | 'INVALID_BALANCE'
        | 'INSUFFICIENT_FUNDS';
      error: string;
      price?: number;
      missingFragments?: number;
    };

const MATCH_KEY_REGEX = /^[a-zA-Z0-9:_-]{8,96}$/;
const MAX_SPEED_BONUS_PER_LEVEL = QUESTION_TIME_LIMIT_SECONDS * 2; // 60 pts

function isNonNegativeSafeInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

export function isEconomyEligibleMode(mode: unknown): mode is EconomyEligibleMode {
  return mode === 'classic' || mode === 'infinite';
}

/**
 * Returns the exact minimum and maximum score mathematically possible
 * under `src/game/scoring.ts` for a given mode and number of correct floors.
 *
 * NOTE: Coherence checks catch impossible payloads, NOT forged plausible payloads.
 * Client-submitted solo matches must always retain `unverified_client` / `guest_local`.
 */
export function getTheoreticalScoreBounds(
  mode: EconomyEligibleMode,
  correctCount: number
): { minScore: number; maxScore: number } {
  const safeCount = Math.max(0, Math.floor(correctCount));
  if (safeCount === 0) {
    return { minScore: 0, maxScore: 0 };
  }

  if (mode === 'classic') {
    const clamped = Math.min(TOTAL_TOWER_LEVELS, safeCount);
    let minScore = 0;
    let maxScore = 0;
    // Lowest possible floors: 1..clamped with 0 speed bonus
    for (let lvl = 1; lvl <= clamped; lvl += 1) {
      minScore += getBasePointsForLevel(lvl);
    }
    // Highest possible floors (e.g. if timeoutMode === 'continue'): top `clamped` floors + 60 speed bonus each
    for (
      let lvl = TOTAL_TOWER_LEVELS;
      lvl > TOTAL_TOWER_LEVELS - clamped;
      lvl -= 1
    ) {
      maxScore += getBasePointsForLevel(lvl) + MAX_SPEED_BONUS_PER_LEVEL;
    }
    return { minScore, maxScore };
  }

  // Infinite mode stops on first failure, so floors cleared are strictly 1..safeCount
  const clamped = Math.min(
    ECONOMY_ANTI_ABUSE_LIMITS.maxInfiniteFloorsPerMatch,
    safeCount
  );
  let minScore = 0;
  let maxScore = 0;
  for (let lvl = 1; lvl <= clamped; lvl += 1) {
    const base = getBasePointsForLevel(lvl);
    minScore += base;
    maxScore += base + MAX_SPEED_BONUS_PER_LEVEL;
  }
  return { minScore, maxScore };
}

/**
 * Validates match structure, mode eligibility, topic membership and mathematical
 * coherence against the game's scoring rules.
 */
export function validateMatchForReward(
  input: EconomyMatchInput
): MatchValidationOutcome {
  if (!input || typeof input !== 'object') {
    return {
      ok: false,
      reason: 'INVALID_MATCH_PAYLOAD',
      error: 'El resumen de partida es inválido.',
    };
  }

  if (!isEconomyEligibleMode(input.mode)) {
    return {
      ok: false,
      reason: 'MODE_NOT_ELIGIBLE',
      error:
        'Solo Torre Clásica y Modo Infinito otorgan Fragmentos de Torre en esta fase.',
    };
  }

  const rawKey = typeof input.matchKey === 'string' ? input.matchKey.trim() : '';
  if (!MATCH_KEY_REGEX.test(rawKey)) {
    return {
      ok: false,
      reason: 'INVALID_MATCH_PAYLOAD',
      error: 'La clave de partida (matchKey) tiene un formato inválido.',
    };
  }

  const rawTopicId = typeof input.topicId === 'string' ? input.topicId.trim() : '';
  const topic = rawTopicId ? getTopicById(rawTopicId) : undefined;
  if (!topic) {
    return {
      ok: false,
      reason: 'INVALID_MATCH_PAYLOAD',
      error: 'La temática indicada no pertenece al catálogo oficial.',
    };
  }

  const {
    score,
    correctCount,
    failedCount,
    maxLevelReached,
    bestStreak,
    completedTower,
  } = input;

  if (
    !isNonNegativeSafeInt(score) ||
    !isNonNegativeSafeInt(correctCount) ||
    !isNonNegativeSafeInt(failedCount) ||
    !isNonNegativeSafeInt(maxLevelReached) ||
    !isNonNegativeSafeInt(bestStreak) ||
    typeof completedTower !== 'boolean'
  ) {
    return {
      ok: false,
      reason: 'INVALID_MATCH_PAYLOAD',
      error: 'Los contadores de la partida deben ser enteros no negativos válidos.',
    };
  }

  if (bestStreak > correctCount) {
    return {
      ok: false,
      reason: 'INVALID_MATCH_PAYLOAD',
      error: 'La mejor racha no puede superar el número de respuestas correctas.',
    };
  }

  if (input.mode === 'classic') {
    if (
      correctCount > TOTAL_TOWER_LEVELS ||
      failedCount > TOTAL_TOWER_LEVELS ||
      correctCount + failedCount > TOTAL_TOWER_LEVELS ||
      maxLevelReached > TOTAL_TOWER_LEVELS
    ) {
      return {
        ok: false,
        reason: 'INVALID_MATCH_PAYLOAD',
        error: 'Los valores de pisos exceden los 7 niveles de Torre Clásica.',
      };
    }

    if (correctCount === 0 && maxLevelReached !== 0) {
      return {
        ok: false,
        reason: 'INVALID_MATCH_PAYLOAD',
        error: 'No puede existir piso máximo alcanzado con 0 aciertos.',
      };
    }

    if (correctCount > 0 && maxLevelReached < correctCount) {
      return {
        ok: false,
        reason: 'INVALID_MATCH_PAYLOAD',
        error: 'maxLevelReached no puede ser inferior a correctCount.',
      };
    }

    const expectedConquest =
      correctCount === TOTAL_TOWER_LEVELS &&
      maxLevelReached === TOTAL_TOWER_LEVELS &&
      failedCount === 0;
    if (completedTower !== expectedConquest) {
      return {
        ok: false,
        reason: 'INVALID_MATCH_PAYLOAD',
        error:
          'El indicador completedTower no coincide con los pisos completados de Torre Clásica.',
      };
    }
  } else {
    // Modo Infinito
    if (completedTower) {
      return {
        ok: false,
        reason: 'INVALID_MATCH_PAYLOAD',
        error: 'El Modo Infinito no tiene conquista de torre clásica.',
      };
    }
    if (correctCount > ECONOMY_ANTI_ABUSE_LIMITS.maxInfiniteFloorsPerMatch) {
      return {
        ok: false,
        reason: 'INVALID_MATCH_PAYLOAD',
        error: 'El número de pisos excede el máximo permitido por partida.',
      };
    }
    if (failedCount > 1) {
      return {
        ok: false,
        reason: 'INVALID_MATCH_PAYLOAD',
        error: 'En Modo Infinito la partida termina al primer fallo.',
      };
    }
    if (maxLevelReached !== correctCount) {
      return {
        ok: false,
        reason: 'INVALID_MATCH_PAYLOAD',
        error: 'En Modo Infinito maxLevelReached debe coincidir con correctCount.',
      };
    }
  }

  const bounds = getTheoreticalScoreBounds(input.mode, correctCount);
  if (score < bounds.minScore || score > bounds.maxScore) {
    return {
      ok: false,
      reason: 'INVALID_MATCH_PAYLOAD',
      error: `La puntuación (${score}) está fuera del rango matemático válido [${bounds.minScore}, ${bounds.maxScore}].`,
    };
  }

  let playedAt = new Date().toISOString();
  if (input.playedAt !== undefined) {
    const parsed =
      typeof input.playedAt === 'string' ? Date.parse(input.playedAt) : Number.NaN;
    if (!Number.isFinite(parsed)) {
      return {
        ok: false,
        reason: 'INVALID_MATCH_PAYLOAD',
        error: 'La fecha playedAt de la partida es inválida.',
      };
    }
    playedAt = new Date(parsed).toISOString();
  }

  return {
    ok: true,
    value: {
      matchKey: rawKey,
      mode: input.mode,
      topicId: topic.id,
      topicName: topic.name,
      score,
      correctCount,
      failedCount,
      maxLevelReached,
      bestStreak,
      completedTower,
      playedAt,
    },
  };
}

/**
 * Pure, deterministic reward calculation for Torre Clásica and Modo Infinito.
 * Applies approved reward table + anti-abuse hourly/daily caps.
 */
export function calculateMatchReward(
  matchInput: EconomyMatchInput,
  context: EconomyRewardContext
): MatchRewardCalculation {
  const validation = validateMatchForReward(matchInput);
  if (!validation.ok) {
    return {
      eligible: false,
      grantedFragments: 0,
      rawFragments: 0,
      breakdown: [],
      isNewInfiniteRecord: false,
      isFirstTopicClear: false,
      cappedByDailyLimit: false,
      trustLevel: context.trustLevel,
      nonGrantReason: validation.reason,
      validationError: validation.error,
    };
  }

  const match = validation.value;

  if (match.correctCount < ECONOMY_ANTI_ABUSE_LIMITS.minCorrectAnswersForReward) {
    return {
      eligible: false,
      grantedFragments: 0,
      rawFragments: 0,
      breakdown: [],
      isNewInfiniteRecord: false,
      isFirstTopicClear: false,
      cappedByDailyLimit: false,
      trustLevel: context.trustLevel,
      nonGrantReason: 'ZERO_CORRECT_ANSWERS',
      validatedMatch: match,
    };
  }

  const breakdown: RewardBreakdownLine[] = [];
  let isNewInfiniteRecord = false;
  let isFirstTopicClear = false;

  if (match.mode === 'classic') {
    breakdown.push({
      code: 'match_completion',
      label: 'Partida finalizada',
      amount: ECONOMY_REWARD_CONFIG.classicCompletionBase,
    });

    const floorReward = match.correctCount * ECONOMY_REWARD_CONFIG.classicPerFloor;
    breakdown.push({
      code: 'classic_floors',
      label: `${match.correctCount} ${match.correctCount === 1 ? 'piso superado' : 'pisos superados'}`,
      amount: floorReward,
    });

    if (match.completedTower) {
      breakdown.push({
        code: 'classic_conquest',
        label: 'Conquista de Torre Clásica (7 pisos)',
        amount: ECONOMY_REWARD_CONFIG.classicTowerConquestBonus,
      });

      if (!context.hasPreviouslyClearedTopic) {
        isFirstTopicClear = true;
        breakdown.push({
          code: 'classic_first_topic_clear',
          label: `Primera conquista: ${match.topicName}`,
          amount: ECONOMY_REWARD_CONFIG.classicFirstTopicClearBonus,
        });
      }
    }
  } else {
    // Modo Infinito
    breakdown.push({
      code: 'match_completion',
      label: 'Partida finalizada',
      amount: ECONOMY_REWARD_CONFIG.infiniteCompletionBase,
    });

    const floorReward = Math.min(
      ECONOMY_REWARD_CONFIG.infinitePerFloorMax,
      match.correctCount * ECONOMY_REWARD_CONFIG.infinitePerFloor
    );
    breakdown.push({
      code: 'infinite_floors',
      label: `${match.correctCount} ${match.correctCount === 1 ? 'piso superado' : 'pisos superados'}`,
      amount: floorReward,
    });

    const prevBest = Math.max(
      0,
      Number.isFinite(context.previousInfiniteBestFloor)
        ? Math.floor(context.previousInfiniteBestFloor)
        : 0
    );

    if (
      match.maxLevelReached >= ECONOMY_REWARD_CONFIG.infiniteRecordMinFloor &&
      match.maxLevelReached > prevBest
    ) {
      isNewInfiniteRecord = true;
      const floorsAbovePrevious = match.maxLevelReached - prevBest;
      const rawRecordBonus =
        ECONOMY_REWARD_CONFIG.infiniteRecordBaseBonus +
        floorsAbovePrevious * ECONOMY_REWARD_CONFIG.infiniteRecordPerExtraFloor;
      const cappedRecordBonus = Math.min(
        ECONOMY_REWARD_CONFIG.infiniteRecordTotalMax,
        rawRecordBonus
      );
      breakdown.push({
        code: 'infinite_new_record',
        label: `Nuevo récord Infinito (Piso ${match.maxLevelReached})`,
        amount: cappedRecordBonus,
      });
    }
  }

  const rawFragments = breakdown.reduce((sum, item) => sum + item.amount, 0);

  // Evaluate anti-abuse caps when quota snapshot is provided
  if (context.quota) {
    const hourlyCount = Math.max(0, Math.floor(context.quota.rewardedMatchesLastHour));
    if (hourlyCount >= ECONOMY_ANTI_ABUSE_LIMITS.maxRewardedMatchesPerHour) {
      return {
        eligible: false,
        grantedFragments: 0,
        rawFragments,
        breakdown,
        isNewInfiniteRecord,
        isFirstTopicClear,
        cappedByDailyLimit: false,
        trustLevel: context.trustLevel,
        nonGrantReason: 'HOURLY_MATCH_CAP_REACHED',
        validatedMatch: match,
      };
    }

    const dailyEarned = Math.max(0, Math.floor(context.quota.fragmentsEarnedToday));
    const remainingDaily = Math.max(
      0,
      ECONOMY_ANTI_ABUSE_LIMITS.maxDailySoloFragments - dailyEarned
    );
    if (remainingDaily <= 0) {
      return {
        eligible: false,
        grantedFragments: 0,
        rawFragments,
        breakdown,
        isNewInfiniteRecord,
        isFirstTopicClear,
        cappedByDailyLimit: true,
        trustLevel: context.trustLevel,
        nonGrantReason: 'DAILY_FRAGMENT_CAP_REACHED',
        validatedMatch: match,
      };
    }

    const grantedFragments = Math.min(rawFragments, remainingDaily);
    return {
      eligible: true,
      grantedFragments,
      rawFragments,
      breakdown,
      isNewInfiniteRecord,
      isFirstTopicClear,
      cappedByDailyLimit: grantedFragments < rawFragments,
      trustLevel: context.trustLevel,
      validatedMatch: match,
    };
  }

  return {
    eligible: true,
    grantedFragments: rawFragments,
    rawFragments,
    breakdown,
    isNewInfiniteRecord,
    isFirstTopicClear,
    cappedByDailyLimit: false,
    trustLevel: context.trustLevel,
    validatedMatch: match,
  };
}

/* ============================================================================
   CATALOG OWNERSHIP, PRICING & SAFE ACTIVE AVATAR RULES
   ============================================================================ */

export function getDefaultUnlockedAvatarIds(): string[] {
  const defaults = AVATAR_CATALOG.filter((a) => a.unlockedByDefault).map(
    (a) => a.id
  );
  if (!defaults.includes(DEFAULT_AVATAR_ID)) {
    defaults.unshift(DEFAULT_AVATAR_ID);
  }
  return defaults;
}

/**
 * Normalizes any list of unlocked avatar IDs against `AVATAR_CATALOG`,
 * deduplicating entries and always ensuring default free avatars are included.
 */
export function normalizeUnlockedAvatarIds(
  unlockedIds: readonly unknown[]
): string[] {
  const set = new Set<string>(getDefaultUnlockedAvatarIds());
  for (const candidate of unlockedIds) {
    if (isValidAvatarId(candidate)) {
      set.add(candidate);
    }
  }
  return Array.from(set);
}

export function isAvatarUnlockedForPlayer(
  avatarId: unknown,
  unlockedAvatarIds: readonly string[]
): boolean {
  if (!isValidAvatarId(avatarId)) return false;
  const avatar = getAvatarById(avatarId);
  if (avatar.unlockedByDefault) return true;
  return unlockedAvatarIds.includes(avatar.id);
}

/**
 * Guarantees the active avatar is always both valid in the catalog and
 * actually unlocked by the player, falling back safely to `classic_climber`.
 */
export function resolveSafeActiveAvatarId(
  requestedAvatarId: unknown,
  unlockedAvatarIds: readonly string[]
): string {
  if (isAvatarUnlockedForPlayer(requestedAvatarId, unlockedAvatarIds)) {
    return requestedAvatarId as string;
  }
  return DEFAULT_AVATAR_ID;
}

/**
 * Authoritative purchase rule evaluation strictly derived from `AVATAR_CATALOG`.
 * Never accepts caller-supplied prices and guarantees non-negative balances.
 */
export function evaluateAvatarPurchase(params: {
  avatarId: unknown;
  currentBalance: number;
  unlockedAvatarIds: readonly string[];
}): AvatarPurchaseEvaluation {
  if (!isValidAvatarId(params.avatarId)) {
    return {
      ok: false,
      code: 'UNKNOWN_AVATAR',
      error: 'El avatar solicitado no existe en el catálogo oficial.',
    };
  }

  const avatar = getAvatarById(params.avatarId);
  if (avatar.unlockedByDefault || params.unlockedAvatarIds.includes(avatar.id)) {
    return {
      ok: false,
      code: 'ALREADY_OWNED',
      error: `${avatar.name} ya está desbloqueado en tu inventario.`,
      price: avatar.price,
    };
  }

  if (!isNonNegativeSafeInt(params.currentBalance)) {
    return {
      ok: false,
      code: 'INVALID_BALANCE',
      error: 'El saldo actual es inválido.',
      price: avatar.price,
    };
  }

  const price = Math.max(0, Math.floor(avatar.price));
  if (params.currentBalance < price) {
    return {
      ok: false,
      code: 'INSUFFICIENT_FUNDS',
      error: `Necesitas ${price - params.currentBalance} ${ECONOMY_CURRENCY_NAME} más para desbloquear a ${avatar.name}.`,
      price,
      missingFragments: price - params.currentBalance,
    };
  }

  return {
    ok: true,
    avatar,
    price,
    balanceAfter: params.currentBalance - price,
  };
}

/**
 * Builds the UI-ready view model for any avatar in `AVATAR_CATALOG`.
 * Note: `canPreviewDemo` is always true so locked characters remain testable.
 */
export function buildAvatarEconomyView(params: {
  avatar: AvatarDefinition;
  balance: number;
  unlockedAvatarIds: readonly string[];
  activeAvatarId: string;
}): AvatarEconomyView {
  const safeBalance = isNonNegativeSafeInt(params.balance) ? params.balance : 0;
  const unlocked = isAvatarUnlockedForPlayer(
    params.avatar.id,
    params.unlockedAvatarIds
  );
  const equipped = unlocked && params.activeAvatarId === params.avatar.id;
  const status: AvatarOwnershipStatus = equipped
    ? 'equipped'
    : unlocked
      ? 'unlocked'
      : 'locked';
  const price = Math.max(0, Math.floor(params.avatar.price));
  const missingFragments = unlocked ? 0 : Math.max(0, price - safeBalance);

  return {
    avatar: params.avatar,
    price,
    status,
    unlocked,
    equipped,
    canPreviewDemo: true,
    canPurchase: !unlocked && safeBalance >= price,
    missingFragments,
  };
}

/* ============================================================================
   M3-B: ONLINE MULTIPLAYER REWARDS (Versus Online & Survival Online)
   ============================================================================ */

export type OnlineRewardMode = 'versus' | 'survival';
export type OnlineOutcomeStatus =
  | 'completed'
  | 'eliminated'
  | 'forfeited'
  | 'disconnected';

export type OnlineRewardStatus =
  | 'none'
  | 'granted'
  | 'ineligible'
  | 'capped'
  | 'guest';

export type OnlineRewardBreakdownCode =
  | 'online_participation'
  | 'online_correct_answers'
  | 'online_floors_cleared'
  | 'online_victory'
  | 'online_second_place'
  | 'online_tie_first';

export interface OnlineRewardBreakdownLine {
  code: OnlineRewardBreakdownCode;
  label: string;
  amount: number;
}

export const ONLINE_REWARD_CONFIG = {
  versus: {
    participation: 10,
    perCorrectAnswer: 2,
    correctAnswerCap: 20,
    win2Players: 25,
    win3To4Players: 35,
    secondPlace3To4Players: 12,
    tieFirstPlace: 15,
    maxPerPlayer: 65,
  },
  survival: {
    participation: 10,
    perCorrectFloor: 3,
    performanceCap: 24,
    win2Players: 25,
    win3To4Players: 35,
    secondPlace3To4Players: 12,
    maxPerPlayer: 70,
  },
} as const;

export const ONLINE_ANTI_ABUSE_LIMITS = {
  minParticipants: 2,
  minAuthenticatedParticipants: 1,
  minDurationMs: 20_000,
  minValidRounds: 2,
  minCorrectAnswers: 1,
  minTotalAnswers: 1,
  maxDailyOnlineFragments24h: 300,
  maxRewardedOnlineMatchesPerHour: 10,
  cooldownSecondsBetweenRewards: 45,
  maxPairRewardedMatches24h: 3,
} as const;

export type OnlineIneligibilityReason =
  | 'NOT_AUTHENTICATED_GUEST'
  | 'INSUFFICIENT_PARTICIPANTS'
  | 'NO_AUTHENTICATED_PARTICIPANTS'
  | 'DURATION_TOO_SHORT'
  | 'INSUFFICIENT_ROUNDS'
  | 'PLAYER_FORFEITED'
  | 'PLAYER_DISCONNECTED'
  | 'ZERO_CORRECT_ANSWERS'
  | 'ZERO_TOTAL_ANSWERS'
  | 'HOURLY_MATCH_CAP_REACHED'
  | 'COOLDOWN_ACTIVE'
  | 'PAIR_DAILY_CAP_REACHED'
  | 'DAILY_FRAGMENT_CAP_REACHED';

export interface OnlineMatchEligibilityInput {
  mode: OnlineRewardMode;
  participantCount: number;
  authenticatedParticipantCount: number;
  durationMs: number;
  validRounds: number;
  isTie?: boolean;
}

export interface OnlineParticipantRewardInput {
  playerId: string | null;
  correctAnswers: number;
  totalAnswers: number;
  floorsCleared: number;
  placement: number;
  won: boolean;
  outcomeStatus: OnlineOutcomeStatus;
}

export interface OnlineRewardCalculation {
  eligible: boolean;
  rawFragments: number;
  cappedFragments: number;
  maxModeFragments: number;
  breakdown: OnlineRewardBreakdownLine[];
  nonGrantReason?: OnlineIneligibilityReason;
}

/**
 * Evaluates whether an online match as a whole meets the server-verified
 * minimum conditions to grant Fragmentos de Torre.
 */
export function evaluateOnlineMatchEligibility(
  match: OnlineMatchEligibilityInput
): { eligible: true } | { eligible: false; reason: OnlineIneligibilityReason } {
  if (match.participantCount < ONLINE_ANTI_ABUSE_LIMITS.minParticipants) {
    return { eligible: false, reason: 'INSUFFICIENT_PARTICIPANTS' };
  }
  if (
    match.authenticatedParticipantCount <
    ONLINE_ANTI_ABUSE_LIMITS.minAuthenticatedParticipants
  ) {
    return { eligible: false, reason: 'NO_AUTHENTICATED_PARTICIPANTS' };
  }
  if (match.durationMs < ONLINE_ANTI_ABUSE_LIMITS.minDurationMs) {
    return { eligible: false, reason: 'DURATION_TOO_SHORT' };
  }
  if (match.validRounds < ONLINE_ANTI_ABUSE_LIMITS.minValidRounds) {
    return { eligible: false, reason: 'INSUFFICIENT_ROUNDS' };
  }
  return { eligible: true };
}

/**
 * Pure, deterministic calculation of Fragmentos de Torre for a single
 * participant in a server-verified Versus Online or Survival Online match.
 * Does not apply rolling DB anti-abuse quotas (handled transactionally).
 */
export function calculateOnlineParticipantReward(
  match: OnlineMatchEligibilityInput,
  participant: OnlineParticipantRewardInput
): OnlineRewardCalculation {
  const maxModeFragments =
    match.mode === 'versus'
      ? ONLINE_REWARD_CONFIG.versus.maxPerPlayer
      : ONLINE_REWARD_CONFIG.survival.maxPerPlayer;

  if (!participant.playerId) {
    return {
      eligible: false,
      rawFragments: 0,
      cappedFragments: 0,
      maxModeFragments,
      breakdown: [],
      nonGrantReason: 'NOT_AUTHENTICATED_GUEST',
    };
  }

  const matchCheck = evaluateOnlineMatchEligibility(match);
  if (!matchCheck.eligible) {
    return {
      eligible: false,
      rawFragments: 0,
      cappedFragments: 0,
      maxModeFragments,
      breakdown: [],
      nonGrantReason: matchCheck.reason,
    };
  }

  if (participant.outcomeStatus === 'forfeited') {
    return {
      eligible: false,
      rawFragments: 0,
      cappedFragments: 0,
      maxModeFragments,
      breakdown: [],
      nonGrantReason: 'PLAYER_FORFEITED',
    };
  }

  if (participant.outcomeStatus === 'disconnected') {
    return {
      eligible: false,
      rawFragments: 0,
      cappedFragments: 0,
      maxModeFragments,
      breakdown: [],
      nonGrantReason: 'PLAYER_DISCONNECTED',
    };
  }

  const safeCorrect = Math.max(0, Math.floor(participant.correctAnswers));
  const safeTotal = Math.max(0, Math.floor(participant.totalAnswers));
  const safeFloors = Math.max(0, Math.floor(participant.floorsCleared));

  if (safeTotal < ONLINE_ANTI_ABUSE_LIMITS.minTotalAnswers) {
    return {
      eligible: false,
      rawFragments: 0,
      cappedFragments: 0,
      maxModeFragments,
      breakdown: [],
      nonGrantReason: 'ZERO_TOTAL_ANSWERS',
    };
  }

  if (safeCorrect < ONLINE_ANTI_ABUSE_LIMITS.minCorrectAnswers) {
    return {
      eligible: false,
      rawFragments: 0,
      cappedFragments: 0,
      maxModeFragments,
      breakdown: [],
      nonGrantReason: 'ZERO_CORRECT_ANSWERS',
    };
  }

  const breakdown: OnlineRewardBreakdownLine[] = [];

  if (match.mode === 'versus') {
    const cfg = ONLINE_REWARD_CONFIG.versus;
    breakdown.push({
      code: 'online_participation',
      label: 'Participación válida (Versus Online)',
      amount: cfg.participation,
    });

    const perfBonus = Math.min(
      cfg.correctAnswerCap,
      safeCorrect * cfg.perCorrectAnswer
    );
    if (perfBonus > 0) {
      breakdown.push({
        code: 'online_correct_answers',
        label: `Respuestas correctas (${safeCorrect})`,
        amount: perfBonus,
      });
    }

    if (match.isTie && participant.placement === 1) {
      breakdown.push({
        code: 'online_tie_first',
        label: 'Empate en 1.er lugar',
        amount: cfg.tieFirstPlace,
      });
    } else if (participant.won) {
      const winBonus =
        match.participantCount >= 3 ? cfg.win3To4Players : cfg.win2Players;
      breakdown.push({
        code: 'online_victory',
        label:
          match.participantCount >= 3
            ? 'Victoria (3–4 jugadores)'
            : 'Victoria (2 jugadores)',
        amount: winBonus,
      });
    } else if (participant.placement === 2 && match.participantCount >= 3) {
      breakdown.push({
        code: 'online_second_place',
        label: '2.º lugar (3–4 jugadores)',
        amount: cfg.secondPlace3To4Players,
      });
    }
  } else {
    const cfg = ONLINE_REWARD_CONFIG.survival;
    breakdown.push({
      code: 'online_participation',
      label: 'Participación válida (Survival Online)',
      amount: cfg.participation,
    });

    const perfUnits = Math.max(safeCorrect, safeFloors);
    const perfBonus = Math.min(
      cfg.performanceCap,
      perfUnits * cfg.perCorrectFloor
    );
    if (perfBonus > 0) {
      breakdown.push({
        code: 'online_floors_cleared',
        label: `Rondas/pisos superados (${perfUnits})`,
        amount: perfBonus,
      });
    }

    if (participant.won) {
      const winBonus =
        match.participantCount >= 3 ? cfg.win3To4Players : cfg.win2Players;
      breakdown.push({
        code: 'online_victory',
        label:
          match.participantCount >= 3
            ? 'Victoria (3–4 jugadores)'
            : 'Victoria (2 jugadores)',
        amount: winBonus,
      });
    } else if (participant.placement === 2 && match.participantCount >= 3) {
      breakdown.push({
        code: 'online_second_place',
        label: '2.º lugar (3–4 jugadores)',
        amount: cfg.secondPlace3To4Players,
      });
    }
  }

  const rawFragments = breakdown.reduce((sum, item) => sum + item.amount, 0);
  const cappedFragments = Math.min(maxModeFragments, rawFragments);

  return {
    eligible: true,
    rawFragments,
    cappedFragments,
    maxModeFragments,
    breakdown,
  };
}
