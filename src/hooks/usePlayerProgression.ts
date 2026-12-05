import { useCallback, useEffect, useRef, useState } from 'react';
import {
  claimGuestMissionReward,
  getGuestProgressionView,
  recordGuestMatchProgression,
} from '../game/guestProgressionStorage';
import {
  summarizeProgression,
  type AchievementView,
  type MissionView,
  type ProgressionDelta,
  type ProgressionSummary,
} from '../game/progressionCatalog';
import type { GameSummary } from '../game/types';
import {
  claimCloudMissionReward,
  fetchCloudProgressionState,
  type AuthSessionState,
  type CloudProgressionState,
} from '../services/persistenceApi';

/* ============================================================================
   ANIME TOWER — LOTE 2L
   Synchronized player missions & achievements hook.
   - Guest mode reads/writes strictly from browser-local `guestProgressionStorage`.
   - Account mode loads authoritative state from PostgreSQL (`/api/progression/state`).
   - Logout immediately wipes in-memory account progression and restores guest state.
   - Claiming a mission reward refreshes both progression and economy balance.
   ============================================================================ */

export type ProgressionSyncStatus = 'local' | 'loading' | 'synced' | 'error';

export interface PlayerProgressionSnapshot {
  mode: 'guest' | 'account';
  playerId: string | null;
  syncStatus: ProgressionSyncStatus;
  syncError: string | null;
  missions: MissionView[];
  achievements: AchievementView[];
  summary: ProgressionSummary;
  updatedAt: string | null;
}

export interface UnifiedMissionClaimResult {
  ok: boolean;
  duplicate: boolean;
  missionId: string;
  rewardFragments?: number;
  balanceAfter?: number;
  code?: string;
  error?: string;
}

function createGuestSnapshot(): PlayerProgressionSnapshot {
  const { view } = getGuestProgressionView();
  return {
    mode: 'guest',
    playerId: null,
    syncStatus: 'local',
    syncError: null,
    missions: view.missions,
    achievements: view.achievements,
    summary: view.summary,
    updatedAt: view.updatedAt,
  };
}

function createLoadingAccountSnapshot(playerId: string): PlayerProgressionSnapshot {
  return {
    mode: 'account',
    playerId,
    syncStatus: 'loading',
    syncError: null,
    missions: [],
    achievements: [],
    summary: summarizeProgression([], []),
    updatedAt: null,
  };
}

function snapshotFromCloud(cloud: CloudProgressionState): PlayerProgressionSnapshot {
  return {
    mode: 'account',
    playerId: cloud.playerId,
    syncStatus: 'synced',
    syncError: null,
    missions: cloud.missions,
    achievements: cloud.achievements,
    summary: cloud.summary,
    updatedAt: cloud.updatedAt,
  };
}

export function usePlayerProgression(
  authSession: AuthSessionState,
  options?: {
    onEconomyChanged?: () => void;
    unlockedAvatarsCount?: number;
  }
) {
  const isAccount = Boolean(authSession.authenticated && authSession.player?.id);
  const playerId = isAccount ? authSession.player!.id : null;
  const onEconomyChangedRef = useRef(options?.onEconomyChanged);
  onEconomyChangedRef.current = options?.onEconomyChanged;

  const [snapshot, setSnapshot] = useState<PlayerProgressionSnapshot>(() =>
    createGuestSnapshot()
  );
  const [lastDelta, setLastDelta] = useState<ProgressionDelta | null>(null);
  const requestSeqRef = useRef(0);
  const prevUnlockedCountRef = useRef<number | undefined>(
    options?.unlockedAvatarsCount
  );

  const refresh = useCallback(async (): Promise<void> => {
    const seq = ++requestSeqRef.current;

    if (!playerId) {
      setSnapshot(createGuestSnapshot());
      return;
    }

    setSnapshot((prev) =>
      prev.mode === 'account' && prev.playerId === playerId && prev.syncStatus === 'synced'
        ? prev
        : createLoadingAccountSnapshot(playerId)
    );

    const res = await fetchCloudProgressionState();
    if (requestSeqRef.current !== seq) return;

    if (res.ok && res.data) {
      setSnapshot(snapshotFromCloud(res.data));
      return;
    }

    setSnapshot((prev) => ({
      ...prev,
      mode: 'account',
      playerId,
      syncStatus: 'error',
      syncError:
        res.error ??
        'No se pudieron cargar tus misiones y logros desde el servidor.',
    }));
  }, [playerId]);

  useEffect(() => {
    setLastDelta(null);
    void refresh();
  }, [playerId, refresh]);

  // Re-evaluate progression when avatar inventory count actually changes (e.g. "Coleccionista")
  useEffect(() => {
    const nextCount = options?.unlockedAvatarsCount;
    if (nextCount === undefined) return;
    if (prevUnlockedCountRef.current === nextCount) return;
    prevUnlockedCountRef.current = nextCount;
    void refresh();
  }, [options?.unlockedAvatarsCount, refresh]);

  const recordGuestSoloMatch = useCallback(
    (summary: GameSummary, matchKey: string): ProgressionDelta => {
      const outcome = recordGuestMatchProgression({
        matchKey,
        mode: summary.gameMode,
        topicId: summary.topicId,
        score: summary.totalScore,
        correctCount: summary.correctCount,
        failedCount: summary.failedCount,
        maxLevelReached: summary.maxLevelReached,
        bestStreak: summary.bestStreak,
        completedTower: summary.completedTower,
        playedAt: summary.playedAt,
      });

      setSnapshot({
        mode: 'guest',
        playerId: null,
        syncStatus: 'local',
        syncError: null,
        missions: outcome.view.missions,
        achievements: outcome.view.achievements,
        summary: outcome.view.summary,
        updatedAt: outcome.view.updatedAt,
      });

      if (
        outcome.delta.newlyCompletedMissionIds.length > 0 ||
        outcome.delta.newlyUnlockedAchievementIds.length > 0
      ) {
        setLastDelta(outcome.delta);
      }

      return outcome.delta;
    },
    []
  );

  const notifyServerMatchRecorded = useCallback(
    (delta?: ProgressionDelta) => {
      if (
        delta &&
        (delta.newlyCompletedMissionIds.length > 0 ||
          delta.newlyUnlockedAchievementIds.length > 0)
      ) {
        setLastDelta(delta);
      }
      void refresh();
    },
    [refresh]
  );

  const claimMission = useCallback(
    async (missionId: string): Promise<UnifiedMissionClaimResult> => {
      if (!playerId) {
        const res = claimGuestMissionReward(missionId);
        setSnapshot({
          mode: 'guest',
          playerId: null,
          syncStatus: 'local',
          syncError: null,
          missions: res.view.missions,
          achievements: res.view.achievements,
          summary: res.view.summary,
          updatedAt: res.view.updatedAt,
        });

        if (res.ok) {
          onEconomyChangedRef.current?.();
          return {
            ok: true,
            duplicate: false,
            missionId: res.missionId,
            rewardFragments: res.rewardFragments,
            balanceAfter: res.balanceAfter,
          };
        }

        return {
          ok: false,
          duplicate: res.duplicate,
          missionId,
          code: res.code,
          error: res.error,
        };
      }

      const seq = ++requestSeqRef.current;
      const apiRes = await claimCloudMissionReward(missionId);
      if (requestSeqRef.current !== seq) {
        return {
          ok: false,
          duplicate: false,
          missionId,
          code: 'SESSION_CHANGED',
          error: 'La sesión cambió mientras se procesaba la recompensa.',
        };
      }
      if (apiRes.ok && apiRes.data) {
        setSnapshot(snapshotFromCloud(apiRes.data.progression));
        onEconomyChangedRef.current?.();
        return {
          ok: true,
          duplicate: false,
          missionId: apiRes.data.missionId,
          rewardFragments: apiRes.data.rewardFragments,
          balanceAfter: apiRes.data.balanceAfter,
        };
      }

      const duplicate = apiRes.code === 'ALREADY_CLAIMED';
      if (duplicate) {
        void refresh();
      }
      return {
        ok: false,
        duplicate,
        missionId,
        code: apiRes.code,
        error: apiRes.error ?? 'No se pudo reclamar la recompensa de la misión.',
      };
    },
    [playerId, refresh]
  );

  const clearLastDelta = useCallback(() => {
    setLastDelta(null);
  }, []);

  return {
    ...snapshot,
    lastDelta,
    clearLastDelta,
    refresh,
    recordGuestSoloMatch,
    notifyServerMatchRecorded,
    claimMission,
  };
}
