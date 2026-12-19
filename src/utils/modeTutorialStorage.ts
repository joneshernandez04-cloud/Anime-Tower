export type TutorialModeId =
  | 'classic'
  | 'infinite'
  | 'daily'
  | 'versus'
  | 'survival'
  | 'tower-rush'
  | 'tournament';

export type ModeTutorialOutcome = 'completed' | 'skipped';

export interface ModeTutorialSeenRecord {
  readonly version: number;
  readonly outcome: ModeTutorialOutcome;
  readonly seenAt: string;
}

const STORAGE_PREFIX = 'anime-tower:mode-tutorial-seen:v1:';

export function getModeTutorialStorageKey(modeId: TutorialModeId): string {
  return `${STORAGE_PREFIX}${modeId}`;
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readModeTutorialRecord(
  modeId: TutorialModeId
): ModeTutorialSeenRecord | null {
  const storage = getSafeLocalStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(getModeTutorialStorageKey(modeId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ModeTutorialSeenRecord> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.version !== 'number' ||
      !Number.isInteger(parsed.version) ||
      parsed.version < 1 ||
      (parsed.outcome !== 'completed' && parsed.outcome !== 'skipped') ||
      typeof parsed.seenAt !== 'string'
    ) {
      return null;
    }
    return {
      version: parsed.version,
      outcome: parsed.outcome,
      seenAt: parsed.seenAt,
    };
  } catch {
    return null;
  }
}

/**
 * Returns true if the tutorial for `modeId` has NOT been completed or skipped
 * for `currentVersion` in this browser/device.
 * Safe under SSR, blocked localStorage, and corrupted JSON values.
 */
export function shouldShowModeTutorial(
  modeId: TutorialModeId,
  currentVersion: number
): boolean {
  const record = readModeTutorialRecord(modeId);
  if (!record) return true;
  return record.version < currentVersion;
}

/**
 * Persists that the player finished (`completed`) or skipped (`skipped`) the
 * current tutorial version for `modeId` in localStorage (device/browser scoped).
 * Never throws when storage is unavailable or quota-limited.
 */
export function markModeTutorialSeen(
  modeId: TutorialModeId,
  version: number,
  outcome: ModeTutorialOutcome,
  now: Date = new Date()
): boolean {
  const storage = getSafeLocalStorage();
  if (!storage) return false;
  if (!Number.isInteger(version) || version < 1) return false;

  const record: ModeTutorialSeenRecord = {
    version,
    outcome,
    seenAt: now.toISOString(),
  };
  try {
    storage.setItem(getModeTutorialStorageKey(modeId), JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function resetModeTutorial(modeId: TutorialModeId): boolean {
  const storage = getSafeLocalStorage();
  if (!storage) return false;
  try {
    storage.removeItem(getModeTutorialStorageKey(modeId));
    return true;
  } catch {
    return false;
  }
}
