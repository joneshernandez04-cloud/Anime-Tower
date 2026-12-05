import { DEFAULT_AVATAR_ID, getAvatarById, isValidAvatarId } from './avatarCatalog.ts';
import { getTopicById } from './catalog.ts';
import {
  calculateMatchReward,
  ECONOMY_ANTI_ABUSE_LIMITS,
  ECONOMY_CURRENCY_NAME,
  evaluateAvatarPurchase,
  getDefaultUnlockedAvatarIds,
  GUEST_ECONOMY_LIMITATIONS_NOTICE,
  isAvatarUnlockedForPlayer,
  normalizeUnlockedAvatarIds,
  resolveSafeActiveAvatarId,
  type EconomyMatchInput,
  type EconomyNonGrantReason,
  type EconomyTransactionKind,
  type EconomyTransactionRecord,
  type MatchRewardCalculation,
  type RewardBreakdownLine,
} from './economyRules.ts';

/* ============================================================================
   ANIME TOWER — ETAPA 5 · FASE 3 (LOTE 1)
   Browser-local persistence for Guest Mode economy (`localStorage`).
   - Strictly isolated to this browser (never syncs across devices).
   - Never imported into registered PostgreSQL accounts.
   - Guarantees non-negative balance, match deduplication, duplicate-purchase
     prevention, bounded history, and safe recovery from corrupt storage data.
   ============================================================================ */

export const GUEST_ECONOMY_STORAGE_KEY = 'anime_tower_guest_economy_v1';
export const GUEST_ECONOMY_SCHEMA_VERSION = 1 as const;

const ONE_HOUR_MS = 60 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * ONE_HOUR_MS;

export interface GuestDailyCounter {
  /** YYYY-MM-DD (UTC) */
  dateKey: string;
  amount: number;
}

export interface GuestEconomyState {
  version: typeof GUEST_ECONOMY_SCHEMA_VERSION;
  balance: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
  unlockedAvatarIds: string[];
  activeAvatarId: string;
  clearedClassicTopicIds: string[];
  claimedMissionIds?: string[];
  infiniteBestFloor: number;
  rewardedMatchKeys: string[];
  rewardTimestampsMs: number[];
  dailyFragmentsEarned: GuestDailyCounter;
  transactions: EconomyTransactionRecord[];
  updatedAt: string;
}

export interface GuestEconomyLoadResult {
  state: GuestEconomyState;
  recoveredFromCorruption: boolean;
  notice: string;
}

export interface GuestMatchRewardOutcome {
  duplicate: boolean;
  grantedFragments: number;
  rawFragments: number;
  nonGrantReason?: EconomyNonGrantReason;
  calculation: MatchRewardCalculation;
  transaction: EconomyTransactionRecord | null;
  state: GuestEconomyState;
}

export type GuestAvatarPurchaseOutcome =
  | {
      ok: true;
      duplicate: false;
      purchasedAvatarId: string;
      pricePaid: number;
      balanceAfter: number;
      transaction: EconomyTransactionRecord;
      state: GuestEconomyState;
    }
  | {
      ok: false;
      duplicate: boolean;
      code:
        | 'UNKNOWN_AVATAR'
        | 'ALREADY_OWNED'
        | 'INVALID_BALANCE'
        | 'INSUFFICIENT_FUNDS';
      error: string;
      missingFragments?: number;
      state: GuestEconomyState;
    };

export type GuestSelectAvatarOutcome =
  | {
      ok: true;
      activeAvatarId: string;
      state: GuestEconomyState;
    }
  | {
      ok: false;
      code: 'UNKNOWN_AVATAR' | 'AVATAR_NOT_OWNED';
      error: string;
      activeAvatarId: string;
      state: GuestEconomyState;
    };

function getSafeStorage(storageOverride?: Storage | null): Storage | null {
  if (storageOverride !== undefined) {
    return storageOverride;
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function safeNonNegInt(value: unknown, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.min(max, Math.floor(value));
}

export function getUtcDateKey(nowMs: number = Date.now()): string {
  const safeMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  return new Date(safeMs).toISOString().slice(0, 10);
}

export function createGuestMatchKey(prefix = 'guest'): string {
  const safePrefix =
    prefix
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 16) || 'guest';
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `${safePrefix}_${globalThis.crypto.randomUUID().replace(/-/g, '')}`;
  }
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 12);
  return `${safePrefix}_${ts}_${rand}`;
}

function createTransactionId(prefix: string): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createInitialGuestEconomyState(
  nowMs: number = Date.now()
): GuestEconomyState {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  return {
    version: GUEST_ECONOMY_SCHEMA_VERSION,
    balance: 0,
    lifetimeEarned: 0,
    lifetimeSpent: 0,
    unlockedAvatarIds: getDefaultUnlockedAvatarIds(),
    activeAvatarId: DEFAULT_AVATAR_ID,
    clearedClassicTopicIds: [],
    claimedMissionIds: [],
    infiniteBestFloor: 0,
    rewardedMatchKeys: [],
    rewardTimestampsMs: [],
    dailyFragmentsEarned: {
      dateKey: getUtcDateKey(safeNow),
      amount: 0,
    },
    transactions: [],
    updatedAt: new Date(safeNow).toISOString(),
  };
}

const VALID_TX_KINDS = new Set<EconomyTransactionKind>([
  'match_reward',
  'avatar_purchase',
  'milestone_bonus',
  'admin_adjustment',
]);

function sanitizeBreakdown(raw: unknown): RewardBreakdownLine[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned: RewardBreakdownLine[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!isPlainObject(item)) continue;
    if (
      typeof item.code !== 'string' ||
      typeof item.label !== 'string' ||
      typeof item.amount !== 'number' ||
      !Number.isFinite(item.amount)
    ) {
      continue;
    }
    const amt = Math.floor(item.amount);
    if (amt <= 0) continue;
    cleaned.push({
      code: item.code as RewardBreakdownLine['code'],
      label: item.label.slice(0, 80),
      amount: amt,
    });
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeTransaction(raw: unknown): EconomyTransactionRecord | null {
  if (!isPlainObject(raw)) return null;
  if (
    typeof raw.id !== 'string' ||
    !raw.id.trim() ||
    typeof raw.idempotencyKey !== 'string' ||
    !raw.idempotencyKey.trim() ||
    typeof raw.kind !== 'string' ||
    !VALID_TX_KINDS.has(raw.kind as EconomyTransactionKind) ||
    typeof raw.delta !== 'number' ||
    !Number.isFinite(raw.delta) ||
    Math.trunc(raw.delta) === 0 ||
    typeof raw.balanceAfter !== 'number' ||
    !Number.isFinite(raw.balanceAfter) ||
    raw.balanceAfter < 0 ||
    typeof raw.description !== 'string'
  ) {
    return null;
  }

  const createdAt =
    typeof raw.createdAt === 'string' && Number.isFinite(Date.parse(raw.createdAt))
      ? new Date(Date.parse(raw.createdAt)).toISOString()
      : new Date().toISOString();

  return {
    id: raw.id.slice(0, 80),
    idempotencyKey: raw.idempotencyKey.slice(0, 128),
    kind: raw.kind as EconomyTransactionKind,
    delta: Math.trunc(raw.delta),
    balanceAfter: Math.floor(raw.balanceAfter),
    sourceRef: typeof raw.sourceRef === 'string' ? raw.sourceRef.slice(0, 96) : '',
    description: raw.description.slice(0, 160),
    trustLevel: 'guest_local',
    breakdown: sanitizeBreakdown(raw.breakdown),
    createdAt,
  };
}

/**
 * Sanitizes an untrusted parsed payload into a guaranteed-valid `GuestEconomyState`.
 * Returns `recoveredFromCorruption: true` if the payload was missing required shape
 * or contained corrupt values that had to be repaired/discarded.
 */
export function sanitizeGuestEconomyState(
  raw: unknown,
  nowMs: number = Date.now()
): { state: GuestEconomyState; recoveredFromCorruption: boolean } {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (!isPlainObject(raw) || raw.version !== GUEST_ECONOMY_SCHEMA_VERSION) {
    return {
      state: createInitialGuestEconomyState(safeNow),
      recoveredFromCorruption: true,
    };
  }

  let repaired = false;

  const parseStrictNonNeg = (value: unknown, max: number): number => {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < 0 ||
      !Number.isInteger(value)
    ) {
      repaired = true;
      return safeNonNegInt(value, max);
    }
    if (value > max) {
      repaired = true;
      return max;
    }
    return value;
  };

  const balance = parseStrictNonNeg(raw.balance, 10_000_000);
  const lifetimeEarned = parseStrictNonNeg(raw.lifetimeEarned, 100_000_000);
  const lifetimeSpent = parseStrictNonNeg(raw.lifetimeSpent, 100_000_000);
  const infiniteBestFloor = parseStrictNonNeg(
    raw.infiniteBestFloor,
    ECONOMY_ANTI_ABUSE_LIMITS.maxInfiniteFloorsPerMatch
  );

  const rawUnlocked = Array.isArray(raw.unlockedAvatarIds)
    ? raw.unlockedAvatarIds
    : (repaired = true, []);
  const unlockedAvatarIds = normalizeUnlockedAvatarIds(rawUnlocked);
  if (
    Array.isArray(raw.unlockedAvatarIds) &&
    raw.unlockedAvatarIds.some((id) => !isValidAvatarId(id))
  ) {
    repaired = true;
  }

  const activeAvatarId = resolveSafeActiveAvatarId(
    raw.activeAvatarId,
    unlockedAvatarIds
  );
  if (raw.activeAvatarId !== activeAvatarId) {
    repaired = true;
  }

  const clearedSet = new Set<string>();
  if (Array.isArray(raw.clearedClassicTopicIds)) {
    for (const topicId of raw.clearedClassicTopicIds) {
      if (typeof topicId === 'string' && getTopicById(topicId)) {
        clearedSet.add(topicId);
      } else {
        repaired = true;
      }
    }
  } else if (raw.clearedClassicTopicIds !== undefined) {
    repaired = true;
  }

  const matchKeySet = new Set<string>();
  if (Array.isArray(raw.rewardedMatchKeys)) {
    for (const key of raw.rewardedMatchKeys) {
      if (typeof key === 'string' && key.trim().length >= 8 && key.trim().length <= 96) {
        matchKeySet.add(key.trim());
      } else {
        repaired = true;
      }
    }
  } else if (raw.rewardedMatchKeys !== undefined) {
    repaired = true;
  }
  const rewardedMatchKeys = Array.from(matchKeySet).slice(
    0,
    ECONOMY_ANTI_ABUSE_LIMITS.maxGuestRewardedMatchKeys
  );

  const minTs = safeNow - TWENTY_FOUR_HOURS_MS;
  const rewardTimestampsMs: number[] = [];
  if (Array.isArray(raw.rewardTimestampsMs)) {
    for (const ts of raw.rewardTimestampsMs) {
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0 && ts <= safeNow + 60_000) {
        if (ts >= minTs) {
          rewardTimestampsMs.push(Math.floor(ts));
        }
      } else {
        repaired = true;
      }
    }
  } else if (raw.rewardTimestampsMs !== undefined) {
    repaired = true;
  }

  const todayKey = getUtcDateKey(safeNow);
  let dailyFragmentsEarned: GuestDailyCounter = { dateKey: todayKey, amount: 0 };
  if (isPlainObject(raw.dailyFragmentsEarned)) {
    const rawDate = raw.dailyFragmentsEarned.dateKey;
    const rawAmt = raw.dailyFragmentsEarned.amount;
    if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      if (rawDate === todayKey) {
        dailyFragmentsEarned = {
          dateKey: todayKey,
          amount: parseStrictNonNeg(rawAmt, 1_000_000),
        };
      }
    } else {
      repaired = true;
    }
  } else if (raw.dailyFragmentsEarned !== undefined) {
    repaired = true;
  }

  const transactions: EconomyTransactionRecord[] = [];
  if (Array.isArray(raw.transactions)) {
    const seenKeys = new Set<string>();
    for (const entry of raw.transactions) {
      const cleaned = sanitizeTransaction(entry);
      if (!cleaned) {
        repaired = true;
        continue;
      }
      if (seenKeys.has(cleaned.idempotencyKey)) continue;
      seenKeys.add(cleaned.idempotencyKey);
      transactions.push(cleaned);
      if (transactions.length >= ECONOMY_ANTI_ABUSE_LIMITS.maxGuestTransactionHistory) {
        break;
      }
    }
  } else if (raw.transactions !== undefined) {
    repaired = true;
  }

  const updatedAt =
    typeof raw.updatedAt === 'string' && Number.isFinite(Date.parse(raw.updatedAt))
      ? new Date(Date.parse(raw.updatedAt)).toISOString()
      : new Date(safeNow).toISOString();

  const claimedMissionSet = new Set<string>();
  if (Array.isArray(raw.claimedMissionIds)) {
    for (const id of raw.claimedMissionIds) {
      if (typeof id === 'string' && /^[a-z0-9_]{3,64}$/.test(id.trim())) {
        claimedMissionSet.add(id.trim());
      } else {
        repaired = true;
      }
    }
  } else if (raw.claimedMissionIds !== undefined) {
    repaired = true;
  }

  return {
    state: {
      version: GUEST_ECONOMY_SCHEMA_VERSION,
      balance,
      lifetimeEarned,
      lifetimeSpent,
      unlockedAvatarIds,
      activeAvatarId,
      clearedClassicTopicIds: Array.from(clearedSet),
      claimedMissionIds: Array.from(claimedMissionSet),
      infiniteBestFloor,
      rewardedMatchKeys,
      rewardTimestampsMs: rewardTimestampsMs.slice(
        -ECONOMY_ANTI_ABUSE_LIMITS.maxGuestRewardedMatchKeys
      ),
      dailyFragmentsEarned,
      transactions,
      updatedAt,
    },
    recoveredFromCorruption: repaired,
  };
}

export function saveGuestEconomyState(
  state: GuestEconomyState,
  storageOverride?: Storage | null
): void {
  const storage = getSafeStorage(storageOverride);
  if (!storage) return;
  try {
    storage.setItem(GUEST_ECONOMY_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore private-mode or quota errors gracefully without crashing gameplay
  }
}

export function inspectAndLoadGuestEconomyState(
  storageOverride?: Storage | null,
  nowMs: number = Date.now()
): GuestEconomyLoadResult {
  const storage = getSafeStorage(storageOverride);
  if (!storage) {
    return {
      state: createInitialGuestEconomyState(nowMs),
      recoveredFromCorruption: false,
      notice: GUEST_ECONOMY_LIMITATIONS_NOTICE,
    };
  }

  let raw: string | null = null;
  try {
    raw = storage.getItem(GUEST_ECONOMY_STORAGE_KEY);
  } catch {
    return {
      state: createInitialGuestEconomyState(nowMs),
      recoveredFromCorruption: false,
      notice: GUEST_ECONOMY_LIMITATIONS_NOTICE,
    };
  }

  if (!raw || !raw.trim()) {
    return {
      state: createInitialGuestEconomyState(nowMs),
      recoveredFromCorruption: false,
      notice: GUEST_ECONOMY_LIMITATIONS_NOTICE,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const recovered = createInitialGuestEconomyState(nowMs);
    saveGuestEconomyState(recovered, storage);
    return {
      state: recovered,
      recoveredFromCorruption: true,
      notice: GUEST_ECONOMY_LIMITATIONS_NOTICE,
    };
  }

  const { state, recoveredFromCorruption } = sanitizeGuestEconomyState(
    parsed,
    nowMs
  );
  if (recoveredFromCorruption) {
    saveGuestEconomyState(state, storage);
  }

  return {
    state,
    recoveredFromCorruption,
    notice: GUEST_ECONOMY_LIMITATIONS_NOTICE,
  };
}

export function loadGuestEconomyState(
  storageOverride?: Storage | null,
  nowMs: number = Date.now()
): GuestEconomyState {
  return inspectAndLoadGuestEconomyState(storageOverride, nowMs).state;
}

export function resetGuestEconomyState(
  storageOverride?: Storage | null,
  nowMs: number = Date.now()
): GuestEconomyState {
  const storage = getSafeStorage(storageOverride);
  if (storage) {
    try {
      storage.removeItem(GUEST_ECONOMY_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }
  return createInitialGuestEconomyState(nowMs);
}

/**
 * Records a completed solo match (Classic or Infinite) into Guest local economy.
 * Enforces strict match deduplication, first-clear tracking, Infinite record
 * verification against stored local best, and anti-abuse hourly/daily quotas.
 */
export function recordGuestMatchReward(
  match: EconomyMatchInput,
  options?: {
    storage?: Storage | null;
    nowMs?: number;
  }
): GuestMatchRewardOutcome {
  const nowMs =
    options?.nowMs !== undefined && Number.isFinite(options.nowMs)
      ? options.nowMs
      : Date.now();
  const storage = options?.storage;
  const current = loadGuestEconomyState(storage, nowMs);

  const normalizedKey =
    typeof match?.matchKey === 'string' ? match.matchKey.trim() : '';
  if (normalizedKey && current.rewardedMatchKeys.includes(normalizedKey)) {
    const previousTx =
      current.transactions.find(
        (tx) => tx.idempotencyKey === `match_reward:${normalizedKey}`
      ) ?? null;
    return {
      duplicate: true,
      grantedFragments: 0,
      rawFragments: 0,
      nonGrantReason: 'DUPLICATE_MATCH',
      calculation: {
        eligible: false,
        grantedFragments: 0,
        rawFragments: 0,
        breakdown: previousTx?.breakdown ?? [],
        isNewInfiniteRecord: false,
        isFirstTopicClear: false,
        cappedByDailyLimit: false,
        trustLevel: 'guest_local',
        nonGrantReason: 'DUPLICATE_MATCH',
      },
      transaction: previousTx,
      state: current,
    };
  }

  const todayKey = getUtcDateKey(nowMs);
  const oneHourAgo = nowMs - ONE_HOUR_MS;
  const recentTimestamps = current.rewardTimestampsMs.filter(
    (ts) => ts >= nowMs - TWENTY_FOUR_HOURS_MS && ts <= nowMs + 60_000
  );
  const rewardedMatchesLastHour = recentTimestamps.filter(
    (ts) => ts >= oneHourAgo
  ).length;
  const fragmentsEarnedToday =
    current.dailyFragmentsEarned.dateKey === todayKey
      ? current.dailyFragmentsEarned.amount
      : 0;

  const topicId = typeof match?.topicId === 'string' ? match.topicId.trim() : '';
  const hasPreviouslyClearedTopic =
    current.clearedClassicTopicIds.includes(topicId);

  const calculation = calculateMatchReward(match, {
    previousInfiniteBestFloor: current.infiniteBestFloor,
    hasPreviouslyClearedTopic,
    quota: {
      rewardedMatchesLastHour,
      fragmentsEarnedToday,
    },
    trustLevel: 'guest_local',
  });

  // Invalid payloads or ineligible modes leave state completely untouched
  if (!calculation.validatedMatch) {
    return {
      duplicate: false,
      grantedFragments: 0,
      rawFragments: 0,
      nonGrantReason: calculation.nonGrantReason,
      calculation,
      transaction: null,
      state: current,
    };
  }

  const validated = calculation.validatedMatch;
  const nextRewardedKeys = [
    validated.matchKey,
    ...current.rewardedMatchKeys,
  ].slice(0, ECONOMY_ANTI_ABUSE_LIMITS.maxGuestRewardedMatchKeys);

  const granted = Math.max(0, calculation.grantedFragments);

  const nextClearedTopics =
    validated.mode === 'classic' &&
    validated.completedTower &&
    calculation.isFirstTopicClear &&
    granted > 0 &&
    !hasPreviouslyClearedTopic
      ? [...current.clearedClassicTopicIds, validated.topicId]
      : current.clearedClassicTopicIds;

  const nextInfiniteBest =
    validated.mode === 'infinite' && granted > 0
      ? Math.max(current.infiniteBestFloor, validated.maxLevelReached)
      : current.infiniteBestFloor;

  const nextBalance = current.balance + granted;
  const nextLifetimeEarned = current.lifetimeEarned + granted;
  const nowIso = new Date(nowMs).toISOString();

  let transaction: EconomyTransactionRecord | null = null;
  let nextTransactions = current.transactions;
  let nextTimestamps = recentTimestamps;
  let nextDailyCounter: GuestDailyCounter = {
    dateKey: todayKey,
    amount: fragmentsEarnedToday,
  };

  if (granted > 0) {
    const modeLabel =
      validated.mode === 'classic' ? 'Torre Clásica' : 'Modo Infinito';
    transaction = {
      id: createTransactionId('tx_reward'),
      idempotencyKey: `match_reward:${validated.matchKey}`,
      kind: 'match_reward',
      delta: granted,
      balanceAfter: nextBalance,
      sourceRef: validated.matchKey,
      description: `${modeLabel} · ${validated.topicName} (+${granted} ${ECONOMY_CURRENCY_NAME})`,
      trustLevel: 'guest_local',
      breakdown: calculation.breakdown,
      createdAt: nowIso,
    };
    nextTransactions = [transaction, ...current.transactions].slice(
      0,
      ECONOMY_ANTI_ABUSE_LIMITS.maxGuestTransactionHistory
    );
    nextTimestamps = [...recentTimestamps, Math.floor(nowMs)].slice(
      -ECONOMY_ANTI_ABUSE_LIMITS.maxGuestRewardedMatchKeys
    );
    nextDailyCounter = {
      dateKey: todayKey,
      amount: fragmentsEarnedToday + granted,
    };
  }

  const nextState: GuestEconomyState = {
    ...current,
    balance: nextBalance,
    lifetimeEarned: nextLifetimeEarned,
    clearedClassicTopicIds: nextClearedTopics,
    infiniteBestFloor: nextInfiniteBest,
    rewardedMatchKeys: nextRewardedKeys,
    rewardTimestampsMs: nextTimestamps,
    dailyFragmentsEarned: nextDailyCounter,
    transactions: nextTransactions,
    updatedAt: nowIso,
  };

  saveGuestEconomyState(nextState, storage);

  return {
    duplicate: false,
    grantedFragments: granted,
    rawFragments: calculation.rawFragments,
    nonGrantReason: calculation.nonGrantReason,
    calculation,
    transaction,
    state: nextState,
  };
}

/**
 * Atomically purchases an avatar in Guest local storage using authoritative
 * catalog pricing. Prevents negative balances and duplicate purchases.
 */
export function purchaseGuestAvatar(
  avatarId: string,
  options?: {
    storage?: Storage | null;
    nowMs?: number;
  }
): GuestAvatarPurchaseOutcome {
  const nowMs =
    options?.nowMs !== undefined && Number.isFinite(options.nowMs)
      ? options.nowMs
      : Date.now();
  const storage = options?.storage;
  const current = loadGuestEconomyState(storage, nowMs);

  const evaluation = evaluateAvatarPurchase({
    avatarId,
    currentBalance: current.balance,
    unlockedAvatarIds: current.unlockedAvatarIds,
  });

  if (!evaluation.ok) {
    return {
      ok: false,
      duplicate: evaluation.code === 'ALREADY_OWNED',
      code: evaluation.code,
      error: evaluation.error,
      missingFragments: evaluation.missingFragments,
      state: current,
    };
  }

  const nowIso = new Date(nowMs).toISOString();
  const nextUnlocked = normalizeUnlockedAvatarIds([
    ...current.unlockedAvatarIds,
    evaluation.avatar.id,
  ]);
  const transaction: EconomyTransactionRecord = {
    id: createTransactionId('tx_buy'),
    idempotencyKey: `avatar_purchase:guest:${evaluation.avatar.id}`,
    kind: 'avatar_purchase',
    delta: -evaluation.price,
    balanceAfter: evaluation.balanceAfter,
    sourceRef: evaluation.avatar.id,
    description: `Desbloqueo de avatar: ${evaluation.avatar.name}`,
    trustLevel: 'guest_local',
    createdAt: nowIso,
  };

  const nextState: GuestEconomyState = {
    ...current,
    balance: evaluation.balanceAfter,
    lifetimeSpent: current.lifetimeSpent + evaluation.price,
    unlockedAvatarIds: nextUnlocked,
    transactions: [transaction, ...current.transactions].slice(
      0,
      ECONOMY_ANTI_ABUSE_LIMITS.maxGuestTransactionHistory
    ),
    updatedAt: nowIso,
  };

  saveGuestEconomyState(nextState, storage);

  return {
    ok: true,
    duplicate: false,
    purchasedAvatarId: evaluation.avatar.id,
    pricePaid: evaluation.price,
    balanceAfter: evaluation.balanceAfter,
    transaction,
    state: nextState,
  };
}

/**
 * Selects an active avatar in Guest local storage ONLY if it is valid and unlocked.
 */
export function selectGuestActiveAvatar(
  avatarId: string,
  options?: {
    storage?: Storage | null;
    nowMs?: number;
  }
): GuestSelectAvatarOutcome {
  const nowMs =
    options?.nowMs !== undefined && Number.isFinite(options.nowMs)
      ? options.nowMs
      : Date.now();
  const storage = options?.storage;
  const current = loadGuestEconomyState(storage, nowMs);

  if (!isValidAvatarId(avatarId)) {
    return {
      ok: false,
      code: 'UNKNOWN_AVATAR',
      error: 'El avatar solicitado no existe en el catálogo.',
      activeAvatarId: current.activeAvatarId,
      state: current,
    };
  }

  if (!isAvatarUnlockedForPlayer(avatarId, current.unlockedAvatarIds)) {
    const avatar = getAvatarById(avatarId);
    return {
      ok: false,
      code: 'AVATAR_NOT_OWNED',
      error: `Debes desbloquear a ${avatar.name} antes de equiparlo.`,
      activeAvatarId: current.activeAvatarId,
      state: current,
    };
  }

  const nextState: GuestEconomyState = {
    ...current,
    activeAvatarId: avatarId,
    updatedAt: new Date(nowMs).toISOString(),
  };

  saveGuestEconomyState(nextState, storage);

  return {
    ok: true,
    activeAvatarId: avatarId,
    state: nextState,
  };
}

export function getGuestActiveAvatarId(
  storageOverride?: Storage | null
): string {
  const state = loadGuestEconomyState(storageOverride);
  return resolveSafeActiveAvatarId(state.activeAvatarId, state.unlockedAvatarIds);
}

export type GuestMissionRewardOutcome =
  | {
      ok: true;
      duplicate: false;
      missionId: string;
      rewardFragments: number;
      balanceAfter: number;
      transaction: EconomyTransactionRecord;
      state: GuestEconomyState;
    }
  | {
      ok: false;
      duplicate: boolean;
      code: 'INVALID_REWARD' | 'ALREADY_CLAIMED';
      error: string;
      state: GuestEconomyState;
    };

/**
 * Credits a completed mission's Fragmentos de Torre reward into Guest Mode
 * local storage with strict idempotency (`mission_reward:guest:<missionId>`).
 */
export function grantGuestMissionReward(
  params: {
    missionId: string;
    missionTitle: string;
    rewardFragments: number;
  },
  options?: {
    storage?: Storage | null;
    nowMs?: number;
  }
): GuestMissionRewardOutcome {
  const nowMs =
    options?.nowMs !== undefined && Number.isFinite(options.nowMs)
      ? options.nowMs
      : Date.now();
  const storage = options?.storage;
  const current = loadGuestEconomyState(storage, nowMs);

  const safeReward = Math.floor(params.rewardFragments);
  if (!params.missionId || !Number.isFinite(safeReward) || safeReward <= 0) {
    return {
      ok: false,
      duplicate: false,
      code: 'INVALID_REWARD',
      error: 'La recompensa de misión solicitada es inválida.',
      state: current,
    };
  }

  const idempotencyKey = `mission_reward:guest:${params.missionId}`;
  const existingClaimedIds = current.claimedMissionIds ?? [];
  const alreadyClaimed =
    existingClaimedIds.includes(params.missionId) ||
    current.transactions.some((tx) => tx.idempotencyKey === idempotencyKey);
  if (alreadyClaimed) {
    return {
      ok: false,
      duplicate: true,
      code: 'ALREADY_CLAIMED',
      error: `La recompensa de "${params.missionTitle}" ya fue reclamada.`,
      state: current,
    };
  }

  const nowIso = new Date(nowMs).toISOString();
  const balanceAfter = current.balance + safeReward;
  const transaction: EconomyTransactionRecord = {
    id: createTransactionId('tx_mission'),
    idempotencyKey,
    kind: 'milestone_bonus',
    delta: safeReward,
    balanceAfter,
    sourceRef: params.missionId,
    description: `Misión completada: ${params.missionTitle} (+${safeReward} ${ECONOMY_CURRENCY_NAME})`,
    trustLevel: 'guest_local',
    createdAt: nowIso,
  };

  const nextState: GuestEconomyState = {
    ...current,
    balance: balanceAfter,
    lifetimeEarned: current.lifetimeEarned + safeReward,
    claimedMissionIds: Array.from(
      new Set([...existingClaimedIds, params.missionId])
    ),
    transactions: [transaction, ...current.transactions].slice(
      0,
      ECONOMY_ANTI_ABUSE_LIMITS.maxGuestTransactionHistory
    ),
    updatedAt: nowIso,
  };

  saveGuestEconomyState(nextState, storage);

  return {
    ok: true,
    duplicate: false,
    missionId: params.missionId,
    rewardFragments: safeReward,
    balanceAfter,
    transaction,
    state: nextState,
  };
}
