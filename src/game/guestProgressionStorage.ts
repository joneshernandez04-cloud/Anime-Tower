import {
  validateMatchForReward,
  type EconomyMatchInput,
} from './economyRules.ts';
import {
  grantGuestMissionReward,
  loadGuestEconomyState,
  type GuestEconomyState,
} from './guestEconomyStorage.ts';
import {
  ACHIEVEMENT_CATALOG,
  createEmptyProgressionMetrics,
  evaluateAchievements,
  evaluateMissions,
  getMissionById,
  isValidAchievementId,
  isValidMissionId,
  MISSION_CATALOG,
  summarizeProgression,
  type AchievementView,
  type MissionView,
  type ProgressionDelta,
  type ProgressionMetrics,
  type ProgressionSummary,
  type StoredAchievementRecord,
  type StoredMissionProgressRecord,
} from './progressionCatalog.ts';

/* ============================================================================
   ANIME TOWER — LOTE 2L
   Browser-local persistence for Guest Mode missions & permanent achievements.
   - Strictly isolated to this browser (never imported into registered accounts).
   - Deduplicates matches by `matchKey` and validates via `validateMatchForReward`.
   - Requires >= 1 correct answer so 0-correct instant quits never farm progress.
   - Recovers cleanly from corrupted localStorage data.
   ============================================================================ */

export const GUEST_PROGRESSION_STORAGE_KEY = 'anime_tower_guest_progression_v1';
export const GUEST_PROGRESSION_SCHEMA_VERSION = 1 as const;
const MAX_TRACKED_MATCH_KEYS = 300;

export interface GuestProgressionState {
  version: typeof GUEST_PROGRESSION_SCHEMA_VERSION;
  metrics: ProgressionMetrics;
  playedValidTopicIds: string[];
  recordedMatchKeys: string[];
  missions: Record<string, StoredMissionProgressRecord>;
  achievements: Record<string, StoredAchievementRecord>;
  updatedAt: string;
}

export interface GuestProgressionView {
  missions: MissionView[];
  achievements: AchievementView[];
  metrics: ProgressionMetrics;
  summary: ProgressionSummary;
  updatedAt: string;
}

export type GuestMissionClaimResult =
  | {
      ok: true;
      duplicate: false;
      missionId: string;
      rewardFragments: number;
      balanceAfter: number;
      view: GuestProgressionView;
      economyState: GuestEconomyState;
    }
  | {
      ok: false;
      duplicate: boolean;
      code:
        | 'UNKNOWN_MISSION'
        | 'ACCOUNT_REQUIRED'
        | 'MISSION_NOT_COMPLETED'
        | 'ALREADY_CLAIMED';
      error: string;
      view: GuestProgressionView;
    };

function getSafeStorage(storageOverride?: Storage | null): Storage | null {
  if (storageOverride !== undefined) return storageOverride;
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

function safeNonNegInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function safeIsoOrNull(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

export function createInitialGuestProgressionState(
  nowMs: number = Date.now(),
  unlockedAvatarsCount = 1
): GuestProgressionState {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  return {
    version: GUEST_PROGRESSION_SCHEMA_VERSION,
    metrics: {
      ...createEmptyProgressionMetrics(),
      unlockedAvatarsCount: Math.max(1, Math.floor(unlockedAvatarsCount)),
    },
    playedValidTopicIds: [],
    recordedMatchKeys: [],
    missions: {},
    achievements: {},
    updatedAt: new Date(safeNow).toISOString(),
  };
}

export function loadGuestProgressionState(
  storageOverride?: Storage | null,
  nowMs: number = Date.now()
): GuestProgressionState {
  const storage = getSafeStorage(storageOverride);
  const economy = loadGuestEconomyState(storageOverride, nowMs);
  const unlockedAvatarsCount = Math.max(1, economy.unlockedAvatarIds.length);

  if (!storage) {
    return createInitialGuestProgressionState(nowMs, unlockedAvatarsCount);
  }

  try {
    const raw = storage.getItem(GUEST_PROGRESSION_STORAGE_KEY);
    if (!raw) {
      return createInitialGuestProgressionState(nowMs, unlockedAvatarsCount);
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) {
      return createInitialGuestProgressionState(nowMs, unlockedAvatarsCount);
    }

    const rawMetrics = isPlainObject(parsed.metrics) ? parsed.metrics : {};
    const playedValidTopicIds = Array.isArray(parsed.playedValidTopicIds)
      ? Array.from(
          new Set(
            parsed.playedValidTopicIds.filter(
              (id): id is string => typeof id === 'string' && id.trim().length > 0
            )
          )
        ).slice(0, 100)
      : [];

    const recordedMatchKeys = Array.isArray(parsed.recordedMatchKeys)
      ? Array.from(
          new Set(
            parsed.recordedMatchKeys.filter(
              (k): k is string => typeof k === 'string' && k.trim().length > 0
            )
          )
        ).slice(-MAX_TRACKED_MATCH_KEYS)
      : [];

    const missions: Record<string, StoredMissionProgressRecord> = {};
    if (isPlainObject(parsed.missions)) {
      for (const [id, rec] of Object.entries(parsed.missions)) {
        if (!isValidMissionId(id) || !isPlainObject(rec)) continue;
        const def = getMissionById(id)!;
        const progress = Math.min(def.target, safeNonNegInt(rec.progress));
        const completedAt = safeIsoOrNull(rec.completedAt);
        const claimedAt = completedAt ? safeIsoOrNull(rec.claimedAt) : null;
        missions[id] = {
          missionId: id,
          progress,
          completedAt,
          claimedAt,
          rewardTransactionId:
            typeof rec.rewardTransactionId === 'string'
              ? rec.rewardTransactionId
              : null,
        };
      }
    }

    const achievements: Record<string, StoredAchievementRecord> = {};
    if (isPlainObject(parsed.achievements)) {
      for (const [id, rec] of Object.entries(parsed.achievements)) {
        if (!isValidAchievementId(id) || !isPlainObject(rec)) continue;
        const unlockedAt = safeIsoOrNull(rec.unlockedAt);
        if (!unlockedAt) continue;
        achievements[id] = {
          achievementId: id,
          unlockedAt,
        };
      }
    }

    const metrics: ProgressionMetrics = {
      classicValidMatches: safeNonNegInt(rawMetrics.classicValidMatches),
      classicTowersCompleted: safeNonNegInt(rawMetrics.classicTowersCompleted),
      classicMaxFloor: Math.min(7, safeNonNegInt(rawMetrics.classicMaxFloor)),
      infiniteBestFloor: safeNonNegInt(rawMetrics.infiniteBestFloor),
      totalValidMatches: safeNonNegInt(rawMetrics.totalValidMatches),
      totalCorrectAnswers: safeNonNegInt(rawMetrics.totalCorrectAnswers),
      bestStreak: safeNonNegInt(rawMetrics.bestStreak),
      distinctValidTopics: Math.max(
        playedValidTopicIds.length,
        safeNonNegInt(rawMetrics.distinctValidTopics)
      ),
      onlineVerifiedMatches: 0,
      onlineVerifiedWins: 0,
      unlockedAvatarsCount,
    };

    const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
    const updatedAt =
      safeIsoOrNull(parsed.updatedAt) ?? new Date(safeNowMs).toISOString();

    return {
      version: GUEST_PROGRESSION_SCHEMA_VERSION,
      metrics,
      playedValidTopicIds,
      recordedMatchKeys,
      missions,
      achievements,
      updatedAt,
    };
  } catch {
    return createInitialGuestProgressionState(nowMs, unlockedAvatarsCount);
  }
}

function saveGuestProgressionState(
  state: GuestProgressionState,
  storageOverride?: Storage | null
): void {
  const storage = getSafeStorage(storageOverride);
  if (!storage) return;
  try {
    storage.setItem(GUEST_PROGRESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function reconcileGuestProgression(
  state: GuestProgressionState,
  nowIso: string
): { state: GuestProgressionState; delta: ProgressionDelta } {
  const nextMissions: Record<string, StoredMissionProgressRecord> = {
    ...state.missions,
  };
  const nextAchievements: Record<string, StoredAchievementRecord> = {
    ...state.achievements,
  };

  const newlyCompletedMissionIds: string[] = [];
  const newlyUnlockedAchievementIds: string[] = [];

  for (const def of MISSION_CATALOG) {
    if (def.requiresAccount) continue;
    const prev = nextMissions[def.id];
    const liveVal = Math.min(def.target, safeNonNegInt(state.metrics[def.metric]));
    const progress = Math.min(def.target, Math.max(prev?.progress ?? 0, liveVal));
    const wasCompleted = Boolean(prev?.completedAt);
    const isNowCompleted = wasCompleted || progress >= def.target;
    const completedAt = prev?.completedAt ?? (isNowCompleted ? nowIso : null);

    nextMissions[def.id] = {
      missionId: def.id,
      progress,
      completedAt,
      claimedAt: prev?.claimedAt ?? null,
      rewardTransactionId: prev?.rewardTransactionId ?? null,
    };

    if (!wasCompleted && isNowCompleted) {
      newlyCompletedMissionIds.push(def.id);
    }
  }

  for (const def of ACHIEVEMENT_CATALOG) {
    if (def.requiresAccount) continue;
    if (nextAchievements[def.id]) continue;
    const liveVal = safeNonNegInt(state.metrics[def.metric]);
    if (liveVal >= def.target) {
      nextAchievements[def.id] = {
        achievementId: def.id,
        unlockedAt: nowIso,
      };
      newlyUnlockedAchievementIds.push(def.id);
    }
  }

  return {
    state: {
      ...state,
      missions: nextMissions,
      achievements: nextAchievements,
      updatedAt: nowIso,
    },
    delta: {
      newlyCompletedMissionIds,
      newlyUnlockedAchievementIds,
    },
  };
}

export function buildGuestProgressionView(
  state: GuestProgressionState
): GuestProgressionView {
  const missionMap = new Map(Object.entries(state.missions));
  const achievementMap = new Map(Object.entries(state.achievements));
  const missions = evaluateMissions(state.metrics, missionMap, { isGuest: true });
  const achievements = evaluateAchievements(state.metrics, achievementMap);
  const summary = summarizeProgression(missions, achievements);

  return {
    missions,
    achievements,
    metrics: state.metrics,
    summary,
    updatedAt: state.updatedAt,
  };
}

export function getGuestProgressionView(
  options?: { storage?: Storage | null; nowMs?: number }
): { view: GuestProgressionView; delta: ProgressionDelta } {
  const nowMs =
    options?.nowMs !== undefined && Number.isFinite(options.nowMs)
      ? options.nowMs
      : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const current = loadGuestProgressionState(options?.storage, nowMs);
  const reconciled = reconcileGuestProgression(current, nowIso);
  if (
    reconciled.delta.newlyCompletedMissionIds.length > 0 ||
    reconciled.delta.newlyUnlockedAchievementIds.length > 0
  ) {
    saveGuestProgressionState(reconciled.state, options?.storage);
  }
  return {
    view: buildGuestProgressionView(reconciled.state),
    delta: reconciled.delta,
  };
}

/**
 * Records a validated solo match (Classic or Infinite) into Guest progression.
 * Rejects invalid payloads, duplicate matchKeys, and 0-correct matches.
 */
export function recordGuestMatchProgression(
  matchInput: EconomyMatchInput,
  options?: { storage?: Storage | null; nowMs?: number }
): {
  recorded: boolean;
  duplicate: boolean;
  view: GuestProgressionView;
  delta: ProgressionDelta;
} {
  const nowMs =
    options?.nowMs !== undefined && Number.isFinite(options.nowMs)
      ? options.nowMs
      : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const current = loadGuestProgressionState(options?.storage, nowMs);

  const validation = validateMatchForReward(matchInput);
  if (!validation.ok) {
    return {
      recorded: false,
      duplicate: false,
      view: buildGuestProgressionView(current),
      delta: { newlyCompletedMissionIds: [], newlyUnlockedAchievementIds: [] },
    };
  }

  const match = validation.value;
  if (match.correctCount < 1) {
    return {
      recorded: false,
      duplicate: false,
      view: buildGuestProgressionView(current),
      delta: { newlyCompletedMissionIds: [], newlyUnlockedAchievementIds: [] },
    };
  }

  if (current.recordedMatchKeys.includes(match.matchKey)) {
    return {
      recorded: false,
      duplicate: true,
      view: buildGuestProgressionView(current),
      delta: { newlyCompletedMissionIds: [], newlyUnlockedAchievementIds: [] },
    };
  }

  const nextTopics = current.playedValidTopicIds.includes(match.topicId)
    ? current.playedValidTopicIds
    : [...current.playedValidTopicIds, match.topicId];

  const isClassic = match.mode === 'classic';
  const isInfinite = match.mode === 'infinite';

  const nextMetrics: ProgressionMetrics = {
    ...current.metrics,
    classicValidMatches:
      current.metrics.classicValidMatches + (isClassic ? 1 : 0),
    classicTowersCompleted:
      current.metrics.classicTowersCompleted +
      (isClassic && match.completedTower ? 1 : 0),
    classicMaxFloor: isClassic
      ? Math.min(7, Math.max(current.metrics.classicMaxFloor, match.maxLevelReached))
      : current.metrics.classicMaxFloor,
    infiniteBestFloor: isInfinite
      ? Math.max(current.metrics.infiniteBestFloor, match.maxLevelReached)
      : current.metrics.infiniteBestFloor,
    totalValidMatches: current.metrics.totalValidMatches + 1,
    totalCorrectAnswers:
      current.metrics.totalCorrectAnswers + match.correctCount,
    bestStreak: Math.max(current.metrics.bestStreak, match.bestStreak),
    distinctValidTopics: nextTopics.length,
  };

  const updatedRaw: GuestProgressionState = {
    ...current,
    metrics: nextMetrics,
    playedValidTopicIds: nextTopics,
    recordedMatchKeys: [...current.recordedMatchKeys, match.matchKey].slice(
      -MAX_TRACKED_MATCH_KEYS
    ),
    updatedAt: nowIso,
  };

  const reconciled = reconcileGuestProgression(updatedRaw, nowIso);
  saveGuestProgressionState(reconciled.state, options?.storage);

  return {
    recorded: true,
    duplicate: false,
    view: buildGuestProgressionView(reconciled.state),
    delta: reconciled.delta,
  };
}

/**
 * Claims a completed mission reward in Guest Mode, crediting Fragmentos through
 * `guestEconomyStorage` with strict duplicate-claim protection.
 */
export function claimGuestMissionReward(
  missionId: string,
  options?: { storage?: Storage | null; nowMs?: number }
): GuestMissionClaimResult {
  const nowMs =
    options?.nowMs !== undefined && Number.isFinite(options.nowMs)
      ? options.nowMs
      : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const current = reconcileGuestProgression(
    loadGuestProgressionState(options?.storage, nowMs),
    nowIso
  ).state;

  if (!isValidMissionId(missionId)) {
    return {
      ok: false,
      duplicate: false,
      code: 'UNKNOWN_MISSION',
      error: 'La misión solicitada no existe en el catálogo oficial.',
      view: buildGuestProgressionView(current),
    };
  }

  const def = getMissionById(missionId)!;
  if (def.requiresAccount) {
    return {
      ok: false,
      duplicate: false,
      code: 'ACCOUNT_REQUIRED',
      error: 'Esta misión requiere una cuenta registrada y partidas online verificadas.',
      view: buildGuestProgressionView(current),
    };
  }

  const record = current.missions[def.id];
  if (!record || !record.completedAt || record.progress < def.target) {
    return {
      ok: false,
      duplicate: false,
      code: 'MISSION_NOT_COMPLETED',
      error: `Todavía no has completado la misión "${def.title}".`,
      view: buildGuestProgressionView(current),
    };
  }

  if (record.claimedAt) {
    return {
      ok: false,
      duplicate: true,
      code: 'ALREADY_CLAIMED',
      error: `La recompensa de "${def.title}" ya fue reclamada anteriormente.`,
      view: buildGuestProgressionView(current),
    };
  }

  const rewardOutcome = grantGuestMissionReward(
    {
      missionId: def.id,
      missionTitle: def.title,
      rewardFragments: def.rewardFragments,
    },
    { storage: options?.storage, nowMs }
  );

  if (!rewardOutcome.ok) {
    if (rewardOutcome.code === 'ALREADY_CLAIMED') {
      const synced: GuestProgressionState = {
        ...current,
        missions: {
          ...current.missions,
          [def.id]: {
            ...record,
            claimedAt: record.claimedAt ?? nowIso,
          },
        },
        updatedAt: nowIso,
      };
      saveGuestProgressionState(synced, options?.storage);
      return {
        ok: false,
        duplicate: true,
        code: 'ALREADY_CLAIMED',
        error: rewardOutcome.error,
        view: buildGuestProgressionView(synced),
      };
    }
    return {
      ok: false,
      duplicate: false,
      code: 'MISSION_NOT_COMPLETED',
      error: rewardOutcome.error,
      view: buildGuestProgressionView(current),
    };
  }

  const nextState: GuestProgressionState = {
    ...current,
    missions: {
      ...current.missions,
      [def.id]: {
        ...record,
        claimedAt: nowIso,
        rewardTransactionId: rewardOutcome.transaction.id,
      },
    },
    updatedAt: nowIso,
  };
  saveGuestProgressionState(nextState, options?.storage);

  return {
    ok: true,
    duplicate: false,
    missionId: def.id,
    rewardFragments: def.rewardFragments,
    balanceAfter: rewardOutcome.balanceAfter,
    view: buildGuestProgressionView(nextState),
    economyState: rewardOutcome.state,
  };
}
