import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_AVATAR_ID,
  getAvatarById,
  isValidAvatarId,
  type AvatarDefinition,
} from '../game/avatarCatalog';
import { resolveSafeActiveAvatarId } from '../game/economyRules';

export const AVATAR_PILOT_STORAGE_KEY = 'anime_tower_avatar_pilot_v1';

interface StoredAvatarPilotState {
  activeAvatarId: string;
}

export function loadStoredActiveAvatarId(): string {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_AVATAR_ID;
  }
  try {
    const raw = window.localStorage.getItem(AVATAR_PILOT_STORAGE_KEY);
    if (!raw) return DEFAULT_AVATAR_ID;
    const parsed = JSON.parse(raw) as Partial<StoredAvatarPilotState> | null;
    if (parsed && isValidAvatarId(parsed.activeAvatarId)) {
      return parsed.activeAvatarId;
    }
    return DEFAULT_AVATAR_ID;
  } catch {
    return DEFAULT_AVATAR_ID;
  }
}

export function saveStoredActiveAvatarId(avatarId: string): string {
  const safeId = isValidAvatarId(avatarId) ? avatarId : DEFAULT_AVATAR_ID;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const payload: StoredAvatarPilotState = { activeAvatarId: safeId };
      window.localStorage.setItem(AVATAR_PILOT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private-mode restrictions cleanly
    }
  }
  return safeId;
}

export interface AvatarSelectionSyncOptions {
  /** Authoritative active avatar from usePlayerEconomy (guest or cloud account) */
  activeAvatarId?: string;
  /** Authoritative unlocked avatar IDs used to guard against equipping locked avatars */
  unlockedAvatarIds?: readonly string[];
  /** Delegated setter (persists to PostgreSQL in account mode or guest storage in guest mode) */
  onSelectAvatar?: (avatarId: string) => void | Promise<unknown>;
}

export interface AvatarSelectionState {
  activeAvatarId: string;
  activeAvatar: AvatarDefinition;
  selectAvatar: (avatarId: string) => void;
  resetToClassic: () => void;
}

/**
 * Avatar selection hook maintaining full backwards compatibility with Fase 2
 * callers while allowing controlled delegation to `usePlayerEconomy` in Fase 3.
 */
export function useAvatarSelection(
  syncOptions?: AvatarSelectionSyncOptions
): AvatarSelectionState {
  const isControlled = Boolean(
    syncOptions &&
      (syncOptions.activeAvatarId !== undefined ||
        syncOptions.onSelectAvatar !== undefined)
  );

  const [localAvatarId, setLocalAvatarId] = useState<string>(() =>
    loadStoredActiveAvatarId()
  );

  useEffect(() => {
    if (!isControlled) {
      saveStoredActiveAvatarId(localAvatarId);
    }
  }, [isControlled, localAvatarId]);

  const effectiveAvatarId = isControlled
    ? syncOptions?.unlockedAvatarIds
      ? resolveSafeActiveAvatarId(
          syncOptions.activeAvatarId,
          syncOptions.unlockedAvatarIds
        )
      : isValidAvatarId(syncOptions?.activeAvatarId)
        ? syncOptions.activeAvatarId
        : DEFAULT_AVATAR_ID
    : localAvatarId;

  const selectAvatar = useCallback(
    (avatarId: string) => {
      if (isControlled && syncOptions?.onSelectAvatar) {
        void syncOptions.onSelectAvatar(avatarId);
        return;
      }
      const safeId = isValidAvatarId(avatarId) ? avatarId : DEFAULT_AVATAR_ID;
      setLocalAvatarId(safeId);
    },
    [isControlled, syncOptions]
  );

  const resetToClassic = useCallback(() => {
    if (isControlled && syncOptions?.onSelectAvatar) {
      void syncOptions.onSelectAvatar(DEFAULT_AVATAR_ID);
      return;
    }
    setLocalAvatarId(DEFAULT_AVATAR_ID);
  }, [isControlled, syncOptions]);

  return {
    activeAvatarId: effectiveAvatarId,
    activeAvatar: getAvatarById(effectiveAvatarId),
    selectAvatar,
    resetToClassic,
  };
}
