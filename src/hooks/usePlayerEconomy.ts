import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_AVATAR_ID,
  getAvatarById,
  type AvatarDefinition,
} from '../game/avatarCatalog';
import {
  ECONOMY_CURRENCY_NAME,
  getDefaultUnlockedAvatarIds,
  GUEST_ECONOMY_LIMITATIONS_NOTICE,
  normalizeUnlockedAvatarIds,
  resolveSafeActiveAvatarId,
  type EconomyNonGrantReason,
  type EconomyTransactionKind,
  type RewardBreakdownLine,
} from '../game/economyRules';
import {
  loadGuestEconomyState,
  purchaseGuestAvatar,
  recordGuestMatchReward,
  selectGuestActiveAvatar,
  type GuestEconomyState,
} from '../game/guestEconomyStorage';
import type { ProgressionDelta } from '../game/progressionCatalog';
import type { GameSummary } from '../game/types';
import {
  fetchCloudEconomyState,
  fetchCloudEconomyTransactions,
  purchaseCloudAvatar,
  recordSinglePlayerMatchToCloud,
  setCloudActiveAvatar,
  type AuthSessionState,
  type CloudEconomyState,
  type CloudEconomyTransaction,
} from '../services/persistenceApi';
import { saveStoredActiveAvatarId } from './useAvatarSelection';

/* ============================================================================
   ANIME TOWER — ETAPA 5 · FASE 3 (LOTE 3)
   Synchronized player economy controller & React hook.

   Guarantees:
   - Guest mode reads/writes strictly from browser-local `guestEconomyStorage`.
   - Login loads authoritative economy state from PostgreSQL (`/api/economy/state`)
     without EVER importing guest balances or guest avatar unlocks.
   - Logout wipes all in-memory account economy state immediately and restores
     local guest state cleanly.
   - PostgreSQL outages (503) or network errors expose honest `syncStatus: 'error'`
     and NEVER simulate sync, fake purchases, or fabricate rewards.
   - Solo account match rewards ALWAYS preserve `trustLevel: 'unverified_client'`.
   ============================================================================ */

export type EconomySyncStatus = 'local' | 'loading' | 'synced' | 'error';

export interface UnifiedEconomyTransaction {
  id: string;
  idempotencyKey: string;
  kind: EconomyTransactionKind;
  delta: number;
  balanceAfter: number;
  sourceRef: string;
  description: string;
  trustLevel: 'guest_local' | 'unverified_client' | 'server_verified' | 'system';
  createdAt: string;
  breakdown?: RewardBreakdownLine[];
}

export interface UnifiedMatchRewardResult {
  ok: boolean;
  mode: 'guest' | 'account';
  granted: boolean;
  duplicate: boolean;
  grantedFragments: number;
  rawFragments: number;
  newBalance: number | null;
  breakdown: RewardBreakdownLine[];
  isNewInfiniteRecord: boolean;
  isFirstTopicClear: boolean;
  cappedByDailyLimit: boolean;
  trustLevel: 'guest_local' | 'unverified_client';
  nonGrantReason?: EconomyNonGrantReason;
  transactionId: string | null;
  progressionDelta?: ProgressionDelta;
  error?: string;
  errorCode?: string;
}

export interface UnifiedAvatarPurchaseResult {
  ok: boolean;
  duplicate: boolean;
  purchasedAvatarId?: string;
  pricePaid?: number;
  balanceAfter?: number;
  code?: string;
  error?: string;
  missingFragments?: number;
}

export interface UnifiedSetActiveAvatarResult {
  ok: boolean;
  activeAvatarId: string;
  code?: string;
  error?: string;
}

export interface PlayerEconomySnapshot {
  mode: 'guest' | 'account';
  playerId: string | null;
  currencyName: string;
  syncStatus: EconomySyncStatus;
  syncError: string | null;
  syncErrorCode: string | null;
  /** Authoritative balance (`null` while account state is loading or unavailable) */
  balance: number | null;
  lifetimeEarned: number;
  lifetimeSpent: number;
  unlockedAvatarIds: string[];
  activeAvatarId: string;
  transactions: UnifiedEconomyTransaction[];
  lastMatchReward: UnifiedMatchRewardResult | null;
  notice: string | null;
  updatedAt: string | null;
}

export interface PlayerEconomyApiAdapter {
  fetchCloudEconomyState: typeof fetchCloudEconomyState;
  fetchCloudEconomyTransactions: typeof fetchCloudEconomyTransactions;
  purchaseCloudAvatar: typeof purchaseCloudAvatar;
  setCloudActiveAvatar: typeof setCloudActiveAvatar;
  recordSinglePlayerMatchToCloud: typeof recordSinglePlayerMatchToCloud;
}

const DEFAULT_API_ADAPTER: PlayerEconomyApiAdapter = {
  fetchCloudEconomyState,
  fetchCloudEconomyTransactions,
  purchaseCloudAvatar,
  setCloudActiveAvatar,
  recordSinglePlayerMatchToCloud,
};

function mapCloudTransaction(tx: CloudEconomyTransaction): UnifiedEconomyTransaction {
  const rawBreakdown = Array.isArray(tx.metadata?.breakdown)
    ? (tx.metadata.breakdown as RewardBreakdownLine[])
    : undefined;
  return {
    id: tx.id,
    idempotencyKey: tx.idempotencyKey,
    kind: tx.kind,
    delta: tx.delta,
    balanceAfter: tx.balanceAfter,
    sourceRef: tx.sourceRef,
    description: tx.description,
    trustLevel: tx.trustLevel,
    createdAt: tx.createdAt,
    breakdown: rawBreakdown,
  };
}

function snapshotFromGuestState(
  guest: GuestEconomyState,
  lastMatchReward: UnifiedMatchRewardResult | null = null
): PlayerEconomySnapshot {
  const unlockedAvatarIds = normalizeUnlockedAvatarIds(guest.unlockedAvatarIds);
  const activeAvatarId = resolveSafeActiveAvatarId(
    guest.activeAvatarId,
    unlockedAvatarIds
  );

  return {
    mode: 'guest',
    playerId: null,
    currencyName: ECONOMY_CURRENCY_NAME,
    syncStatus: 'local',
    syncError: null,
    syncErrorCode: null,
    balance: guest.balance,
    lifetimeEarned: guest.lifetimeEarned,
    lifetimeSpent: guest.lifetimeSpent,
    unlockedAvatarIds,
    activeAvatarId,
    transactions: guest.transactions.map((tx) => ({
      id: tx.id,
      idempotencyKey: tx.idempotencyKey,
      kind: tx.kind,
      delta: tx.delta,
      balanceAfter: tx.balanceAfter,
      sourceRef: tx.sourceRef,
      description: tx.description,
      trustLevel: tx.trustLevel,
      createdAt: tx.createdAt,
      breakdown: tx.breakdown,
    })),
    lastMatchReward,
    notice: GUEST_ECONOMY_LIMITATIONS_NOTICE,
    updatedAt: guest.updatedAt,
  };
}

function snapshotFromCloudState(
  cloud: CloudEconomyState,
  lastMatchReward: UnifiedMatchRewardResult | null = null
): PlayerEconomySnapshot {
  const unlockedAvatarIds = normalizeUnlockedAvatarIds(cloud.unlockedAvatarIds);
  const activeAvatarId = resolveSafeActiveAvatarId(
    cloud.activeAvatarId,
    unlockedAvatarIds
  );

  return {
    mode: 'account',
    playerId: cloud.playerId,
    currencyName: cloud.currencyName || ECONOMY_CURRENCY_NAME,
    syncStatus: 'synced',
    syncError: null,
    syncErrorCode: null,
    balance: cloud.balance,
    lifetimeEarned: cloud.lifetimeEarned,
    lifetimeSpent: cloud.lifetimeSpent,
    unlockedAvatarIds,
    activeAvatarId,
    transactions: cloud.recentTransactions.map(mapCloudTransaction),
    lastMatchReward,
    notice: null,
    updatedAt: cloud.updatedAt,
  };
}

function createLoadingAccountSnapshot(playerId: string): PlayerEconomySnapshot {
  return {
    mode: 'account',
    playerId,
    currencyName: ECONOMY_CURRENCY_NAME,
    syncStatus: 'loading',
    syncError: null,
    syncErrorCode: null,
    balance: null,
    lifetimeEarned: 0,
    lifetimeSpent: 0,
    unlockedAvatarIds: getDefaultUnlockedAvatarIds(),
    activeAvatarId: DEFAULT_AVATAR_ID,
    transactions: [],
    lastMatchReward: null,
    notice: null,
    updatedAt: null,
  };
}

export interface PlayerEconomyControllerOptions {
  api?: Partial<PlayerEconomyApiAdapter>;
  storage?: Storage | null;
  mirrorGuestAvatarSelection?: boolean;
}

/**
 * Framework-agnostic synchronization controller backing `usePlayerEconomy`.
 * Separates guest localStorage economy strictly from PostgreSQL account economy.
 */
export class PlayerEconomyController {
  private readonly api: PlayerEconomyApiAdapter;
  private readonly storage?: Storage | null;
  private readonly mirrorGuestAvatarSelection: boolean;
  private snapshot: PlayerEconomySnapshot;
  private listeners = new Set<(next: PlayerEconomySnapshot) => void>();
  private syncEpoch = 0;

  constructor(options: PlayerEconomyControllerOptions = {}) {
    this.api = { ...DEFAULT_API_ADAPTER, ...(options.api ?? {}) };
    this.storage = options.storage;
    this.mirrorGuestAvatarSelection = options.mirrorGuestAvatarSelection ?? true;
    this.snapshot = snapshotFromGuestState(loadGuestEconomyState(this.storage));
  }

  public getSnapshot(): PlayerEconomySnapshot {
    return this.snapshot;
  }

  public subscribe(listener: (next: PlayerEconomySnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(next: PlayerEconomySnapshot): void {
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  /**
   * Synchronizes economy state whenever authentication changes:
   * - Login / account switch: wipes prior state in memory and fetches authoritative
   *   PostgreSQL state without importing any guest local balance or avatar unlocks.
   * - Logout / guest: wipes all account data in memory and restores guest localStorage.
   */
  public async syncWithSession(
    authSession: AuthSessionState
  ): Promise<PlayerEconomySnapshot> {
    this.syncEpoch += 1;
    const epoch = this.syncEpoch;

    if (!authSession.authenticated || !authSession.player?.id) {
      const guestState = loadGuestEconomyState(this.storage);
      const next = snapshotFromGuestState(guestState, null);
      if (this.mirrorGuestAvatarSelection && this.storage === undefined) {
        saveStoredActiveAvatarId(next.activeAvatarId);
      }
      this.emit(next);
      return next;
    }

    const playerId = authSession.player.id;
    this.emit(createLoadingAccountSnapshot(playerId));

    const res = await this.api.fetchCloudEconomyState();
    // Discard stale responses if session changed (e.g. logout or account switch) mid-flight
    if (epoch !== this.syncEpoch) {
      return this.snapshot;
    }

    if (!res.ok || !res.data) {
      const errorSnap: PlayerEconomySnapshot = {
        ...createLoadingAccountSnapshot(playerId),
        syncStatus: 'error',
        syncError:
          res.error ??
          'No se pudo sincronizar la economía de tu cuenta con PostgreSQL.',
        syncErrorCode: res.code ?? 'ECONOMY_SYNC_FAILED',
      };
      this.emit(errorSnap);
      return errorSnap;
    }

    const synced = snapshotFromCloudState(res.data, null);
    this.emit(synced);
    return synced;
  }

  public async refresh(): Promise<PlayerEconomySnapshot> {
    if (this.snapshot.mode === 'guest' || !this.snapshot.playerId) {
      const guestState = loadGuestEconomyState(this.storage);
      const next = snapshotFromGuestState(guestState, this.snapshot.lastMatchReward);
      this.emit(next);
      return next;
    }

    const epoch = this.syncEpoch;
    const playerId = this.snapshot.playerId;
    const prevReward = this.snapshot.lastMatchReward;

    const res = await this.api.fetchCloudEconomyState();
    if (epoch !== this.syncEpoch) {
      return this.snapshot;
    }

    if (!res.ok || !res.data) {
      const errorSnap: PlayerEconomySnapshot = {
        ...this.snapshot,
        mode: 'account',
        playerId,
        syncStatus: 'error',
        syncError:
          res.error ??
          'No se pudo actualizar el estado económico desde PostgreSQL.',
        syncErrorCode: res.code ?? 'ECONOMY_SYNC_FAILED',
      };
      this.emit(errorSnap);
      return errorSnap;
    }

    const synced = snapshotFromCloudState(res.data, prevReward);
    this.emit(synced);
    return synced;
  }

  public async purchaseAvatar(
    avatarId: string
  ): Promise<UnifiedAvatarPurchaseResult> {
    if (this.snapshot.mode === 'guest') {
      const outcome = purchaseGuestAvatar(avatarId, { storage: this.storage });
      this.emit(snapshotFromGuestState(outcome.state, this.snapshot.lastMatchReward));
      if (!outcome.ok) {
        return {
          ok: false,
          duplicate: outcome.duplicate,
          code: outcome.code,
          error: outcome.error,
          missingFragments: outcome.missingFragments,
        };
      }
      return {
        ok: true,
        duplicate: false,
        purchasedAvatarId: outcome.purchasedAvatarId,
        pricePaid: outcome.pricePaid,
        balanceAfter: outcome.balanceAfter,
      };
    }

    const epoch = this.syncEpoch;
    const needsFullHydration =
      this.snapshot.syncStatus !== 'synced' || this.snapshot.balance === null;
    const res = await this.api.purchaseCloudAvatar(avatarId);
    if (epoch !== this.syncEpoch) {
      return {
        ok: false,
        duplicate: false,
        code: 'SESSION_CHANGED',
        error: 'La sesión cambió durante la compra.',
      };
    }

    if (!res.ok || !res.data) {
      const details = res.details ?? {};
      const duplicate = Boolean(details.duplicate) || res.code === 'ALREADY_OWNED';
      const missingFragments =
        typeof details.missingFragments === 'number'
          ? details.missingFragments
          : undefined;

      // Surface honest database outage without fabricating purchases
      if (res.status === 503 || res.status === 0 || res.code === 'DATABASE_UNAVAILABLE') {
        this.emit({
          ...this.snapshot,
          syncStatus: 'error',
          syncError:
            res.error ?? 'PostgreSQL no está disponible para completar la compra.',
          syncErrorCode: res.code ?? 'DATABASE_UNAVAILABLE',
        });
      }

      return {
        ok: false,
        duplicate,
        code: res.code,
        error: res.error ?? 'No se pudo completar la compra del avatar.',
        missingFragments,
      };
    }

    const data = res.data;
    const nextUnlocked = normalizeUnlockedAvatarIds(data.unlockedAvatarIds);
    const nextActive = resolveSafeActiveAvatarId(data.activeAvatarId, nextUnlocked);
    const tx = mapCloudTransaction(data.transaction);
    const nextLifetimeSpent =
      typeof data.lifetimeSpent === 'number' &&
      Number.isInteger(data.lifetimeSpent) &&
      data.lifetimeSpent >= 0
        ? data.lifetimeSpent
        : this.snapshot.lifetimeSpent + data.pricePaid;

    if (needsFullHydration) {
      const refreshRes = await this.api.fetchCloudEconomyState();
      if (epoch !== this.syncEpoch) {
        return {
          ok: false,
          duplicate: false,
          code: 'SESSION_CHANGED',
          error: 'La sesión cambió durante la sincronización posterior a la compra.',
        };
      }
      if (refreshRes.ok && refreshRes.data) {
        this.emit(
          snapshotFromCloudState(refreshRes.data, this.snapshot.lastMatchReward)
        );
      } else {
        // Never mark an incomplete snapshot as synced when full hydration fails
        this.emit({
          ...this.snapshot,
          syncStatus: 'error',
          syncError:
            refreshRes.error ??
            'La compra se registró, pero no se pudo sincronizar el estado completo.',
          syncErrorCode: refreshRes.code ?? 'ECONOMY_SYNC_FAILED',
          balance: data.balanceAfter,
          lifetimeSpent: nextLifetimeSpent,
          unlockedAvatarIds: nextUnlocked,
          activeAvatarId: nextActive,
          transactions: [
            tx,
            ...this.snapshot.transactions.filter(
              (item) => item.idempotencyKey !== tx.idempotencyKey
            ),
          ].slice(0, 50),
          updatedAt: tx.createdAt,
        });
      }
    } else {
      this.emit({
        ...this.snapshot,
        syncStatus: 'synced',
        syncError: null,
        syncErrorCode: null,
        balance: data.balanceAfter,
        lifetimeSpent: nextLifetimeSpent,
        unlockedAvatarIds: nextUnlocked,
        activeAvatarId: nextActive,
        transactions: [
          tx,
          ...this.snapshot.transactions.filter(
            (item) => item.idempotencyKey !== tx.idempotencyKey
          ),
        ].slice(0, 50),
        updatedAt: tx.createdAt,
      });
    }

    return {
      ok: true,
      duplicate: false,
      purchasedAvatarId: data.purchasedAvatarId,
      pricePaid: data.pricePaid,
      balanceAfter: data.balanceAfter,
    };
  }

  public async selectActiveAvatar(
    avatarId: string
  ): Promise<UnifiedSetActiveAvatarResult> {
    if (this.snapshot.mode === 'guest') {
      const outcome = selectGuestActiveAvatar(avatarId, { storage: this.storage });
      this.emit(snapshotFromGuestState(outcome.state, this.snapshot.lastMatchReward));
      if (!outcome.ok) {
        return {
          ok: false,
          activeAvatarId: outcome.activeAvatarId,
          code: outcome.code,
          error: outcome.error,
        };
      }
      if (this.mirrorGuestAvatarSelection && this.storage === undefined) {
        saveStoredActiveAvatarId(outcome.activeAvatarId);
      }
      return {
        ok: true,
        activeAvatarId: outcome.activeAvatarId,
      };
    }

    const epoch = this.syncEpoch;
    const needsFullHydration =
      this.snapshot.syncStatus !== 'synced' || this.snapshot.balance === null;
    const res = await this.api.setCloudActiveAvatar(avatarId);
    if (epoch !== this.syncEpoch) {
      return {
        ok: false,
        activeAvatarId: this.snapshot.activeAvatarId,
        code: 'SESSION_CHANGED',
        error: 'La sesión cambió durante la selección de avatar.',
      };
    }

    if (!res.ok || !res.data) {
      if (res.status === 503 || res.status === 0 || res.code === 'DATABASE_UNAVAILABLE') {
        this.emit({
          ...this.snapshot,
          syncStatus: 'error',
          syncError:
            res.error ?? 'PostgreSQL no está disponible para guardar tu avatar activo.',
          syncErrorCode: res.code ?? 'DATABASE_UNAVAILABLE',
        });
      }
      return {
        ok: false,
        activeAvatarId: this.snapshot.activeAvatarId,
        code: res.code,
        error: res.error ?? 'No se pudo equipar el avatar solicitado.',
      };
    }

    if (needsFullHydration) {
      const refreshRes = await this.api.fetchCloudEconomyState();
      if (epoch !== this.syncEpoch) {
        return {
          ok: false,
          activeAvatarId: this.snapshot.activeAvatarId,
          code: 'SESSION_CHANGED',
          error: 'La sesión cambió durante la sincronización del avatar.',
        };
      }
      if (refreshRes.ok && refreshRes.data) {
        const synced = snapshotFromCloudState(
          refreshRes.data,
          this.snapshot.lastMatchReward
        );
        this.emit(synced);
        return {
          ok: true,
          activeAvatarId: synced.activeAvatarId,
        };
      }
      // Keep honest error status when full authoritative state could not be hydrated
      this.emit({
        ...this.snapshot,
        syncStatus: 'error',
        syncError:
          refreshRes.error ??
          'El avatar se actualizó, pero no se pudo recuperar el estado completo de tu cuenta.',
        syncErrorCode: refreshRes.code ?? 'ECONOMY_SYNC_FAILED',
      });
      return {
        ok: true,
        activeAvatarId: res.data.activeAvatarId,
      };
    }

    const safeActive = resolveSafeActiveAvatarId(
      res.data.activeAvatarId,
      this.snapshot.unlockedAvatarIds
    );
    this.emit({
      ...this.snapshot,
      syncStatus: 'synced',
      syncError: null,
      syncErrorCode: null,
      activeAvatarId: safeActive,
      updatedAt: new Date().toISOString(),
    });

    return {
      ok: true,
      activeAvatarId: safeActive,
    };
  }

  /**
   * Records a solo match (Classic or Infinite) and updates economy state:
   * - Guest mode: computes & persists deterministic local reward (`guest_local`).
   * - Account mode: submits to `POST /api/matches/record`, preserves server-authoritative
   *   `trustLevel: 'unverified_client'`, and never fabricates rewards on DB outage.
   */
  public async recordSoloMatch(
    summary: GameSummary,
    idempotencyKey: string
  ): Promise<UnifiedMatchRewardResult> {
    if (this.snapshot.mode === 'guest') {
      const outcome = recordGuestMatchReward(
        {
          matchKey: idempotencyKey,
          mode: summary.gameMode,
          topicId: summary.topicId,
          score: summary.totalScore,
          correctCount: summary.correctCount,
          failedCount: summary.failedCount,
          maxLevelReached: summary.maxLevelReached,
          bestStreak: summary.bestStreak,
          completedTower: summary.completedTower,
          playedAt: summary.playedAt,
        },
        { storage: this.storage }
      );

      const rewardResult: UnifiedMatchRewardResult = {
        ok: true,
        mode: 'guest',
        granted: outcome.grantedFragments > 0,
        duplicate: outcome.duplicate,
        grantedFragments: outcome.grantedFragments,
        rawFragments: outcome.rawFragments,
        newBalance: outcome.state.balance,
        breakdown: outcome.calculation.breakdown,
        isNewInfiniteRecord: outcome.calculation.isNewInfiniteRecord,
        isFirstTopicClear: outcome.calculation.isFirstTopicClear,
        cappedByDailyLimit: outcome.calculation.cappedByDailyLimit,
        trustLevel: 'guest_local',
        nonGrantReason: outcome.nonGrantReason,
        transactionId: outcome.transaction?.id ?? null,
      };

      this.emit(snapshotFromGuestState(outcome.state, rewardResult));
      return rewardResult;
    }

    const epoch = this.syncEpoch;
    const needsFullHydration =
      this.snapshot.syncStatus !== 'synced' || this.snapshot.balance === null;
    const res = await this.api.recordSinglePlayerMatchToCloud(
      summary,
      idempotencyKey
    );

    if (epoch !== this.syncEpoch) {
      return {
        ok: false,
        mode: 'account',
        granted: false,
        duplicate: false,
        grantedFragments: 0,
        rawFragments: 0,
        newBalance: null,
        breakdown: [],
        isNewInfiniteRecord: false,
        isFirstTopicClear: false,
        cappedByDailyLimit: false,
        trustLevel: 'unverified_client',
        transactionId: null,
        error: 'La sesión cambió durante el registro de la partida.',
        errorCode: 'SESSION_CHANGED',
      };
    }

    if (!res.ok || !res.data) {
      const failedResult: UnifiedMatchRewardResult = {
        ok: false,
        mode: 'account',
        granted: false,
        duplicate: false,
        grantedFragments: 0,
        rawFragments: 0,
        newBalance: this.snapshot.balance,
        breakdown: [],
        isNewInfiniteRecord: false,
        isFirstTopicClear: false,
        cappedByDailyLimit: false,
        trustLevel: 'unverified_client',
        transactionId: null,
        error:
          res.error ??
          'No se pudo registrar la partida ni acreditar Fragmentos en PostgreSQL.',
        errorCode: res.code ?? 'MATCH_RECORD_FAILED',
      };

      if (res.status === 503 || res.status === 0 || res.code === 'DATABASE_UNAVAILABLE') {
        this.emit({
          ...this.snapshot,
          syncStatus: 'error',
          syncError: failedResult.error ?? null,
          syncErrorCode: failedResult.errorCode ?? 'DATABASE_UNAVAILABLE',
          lastMatchReward: failedResult,
        });
      } else {
        this.emit({
          ...this.snapshot,
          lastMatchReward: failedResult,
        });
      }

      return failedResult;
    }

    const cloudReward = res.data.reward;
    const rewardResult: UnifiedMatchRewardResult = {
      ok: true,
      mode: 'account',
      granted: Boolean(cloudReward?.granted),
      duplicate: Boolean(cloudReward?.duplicate ?? res.data.duplicate),
      grantedFragments: cloudReward?.grantedFragments ?? 0,
      rawFragments: cloudReward?.rawFragments ?? 0,
      newBalance: cloudReward?.newBalance ?? this.snapshot.balance,
      breakdown: cloudReward?.breakdown ?? [],
      isNewInfiniteRecord: Boolean(cloudReward?.isNewInfiniteRecord),
      isFirstTopicClear: Boolean(cloudReward?.isFirstTopicClear),
      cappedByDailyLimit: Boolean(cloudReward?.cappedByDailyLimit),
      trustLevel: 'unverified_client',
      nonGrantReason: cloudReward?.nonGrantReason,
      transactionId: cloudReward?.transactionId ?? null,
      progressionDelta: res.data.progressionDelta,
    };

    if (needsFullHydration) {
      const refreshRes = await this.api.fetchCloudEconomyState();
      if (epoch !== this.syncEpoch) {
        return {
          ...rewardResult,
          ok: false,
          error: 'La sesión cambió durante la sincronización de la partida.',
          errorCode: 'SESSION_CHANGED',
        };
      }
      if (refreshRes.ok && refreshRes.data) {
        this.emit(snapshotFromCloudState(refreshRes.data, rewardResult));
      } else {
        // Never mark an incomplete snapshot as synced when full hydration fails
        this.emit({
          ...this.snapshot,
          syncStatus: 'error',
          syncError:
            refreshRes.error ??
            'La partida se registró, pero no se pudo sincronizar el estado económico completo.',
          syncErrorCode: refreshRes.code ?? 'ECONOMY_SYNC_FAILED',
          balance: rewardResult.newBalance,
          lastMatchReward: rewardResult,
        });
      }
      return rewardResult;
    }

    this.emit({
      ...this.snapshot,
      syncStatus: 'synced',
      syncError: null,
      syncErrorCode: null,
      balance: rewardResult.newBalance,
      lifetimeEarned:
        this.snapshot.lifetimeEarned +
        (rewardResult.granted ? rewardResult.grantedFragments : 0),
      lastMatchReward: rewardResult,
      updatedAt: new Date().toISOString(),
    });

    // Refresh recent transactions from authoritative PostgreSQL when fragments were credited
    if (rewardResult.granted) {
      const refreshRes = await this.api.fetchCloudEconomyState();
      if (epoch === this.syncEpoch && refreshRes.ok && refreshRes.data) {
        this.emit(snapshotFromCloudState(refreshRes.data, rewardResult));
      }
    }

    return rewardResult;
  }

  public async loadTransactions(params?: {
    limit?: number;
    offset?: number;
  }): Promise<{
    ok: boolean;
    items: UnifiedEconomyTransaction[];
    total: number;
    error?: string;
    code?: string;
  }> {
    const limit = Math.max(1, Math.min(50, Math.floor(params?.limit ?? 25)));
    const offset = Math.max(0, Math.floor(params?.offset ?? 0));

    if (this.snapshot.mode === 'guest') {
      const all = this.snapshot.transactions;
      return {
        ok: true,
        items: all.slice(offset, offset + limit),
        total: all.length,
      };
    }

    const epoch = this.syncEpoch;
    const res = await this.api.fetchCloudEconomyTransactions({ limit, offset });
    if (epoch !== this.syncEpoch) {
      return {
        ok: false,
        items: [],
        total: 0,
        code: 'SESSION_CHANGED',
        error: 'La sesión cambió mientras se cargaba el historial de movimientos.',
      };
    }

    if (!res.ok || !res.data) {
      return {
        ok: false,
        items: [],
        total: 0,
        error: res.error ?? 'No se pudo cargar el historial de movimientos.',
        code: res.code,
      };
    }

    return {
      ok: true,
      items: res.data.items.map(mapCloudTransaction),
      total: res.data.total,
    };
  }
}

export interface UsePlayerEconomyResult extends PlayerEconomySnapshot {
  activeAvatar: AvatarDefinition;
  refreshEconomy: () => Promise<PlayerEconomySnapshot>;
  purchaseAvatar: (avatarId: string) => Promise<UnifiedAvatarPurchaseResult>;
  selectActiveAvatar: (avatarId: string) => Promise<UnifiedSetActiveAvatarResult>;
  recordSoloMatch: (
    summary: GameSummary,
    idempotencyKey: string
  ) => Promise<UnifiedMatchRewardResult>;
  loadTransactions: (params?: { limit?: number; offset?: number }) => Promise<{
    ok: boolean;
    items: UnifiedEconomyTransaction[];
    total: number;
    error?: string;
    code?: string;
  }>;
}

/**
 * React hook synchronizing Guest localStorage economy and Registered Account
 * PostgreSQL economy strictly by authenticated session state.
 */
export function usePlayerEconomy(
  authSession: AuthSessionState,
  options?: PlayerEconomyControllerOptions
): UsePlayerEconomyResult {
  const controllerRef = useRef<PlayerEconomyController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new PlayerEconomyController(options);
  }

  const [snapshot, setSnapshot] = useState<PlayerEconomySnapshot>(() =>
    controllerRef.current!.getSnapshot()
  );

  useEffect(() => {
    const controller = controllerRef.current!;
    return controller.subscribe(setSnapshot);
  }, []);

  const authKey =
    authSession.authenticated && authSession.player?.id
      ? `account:${authSession.player.id}`
      : 'guest';

  useEffect(() => {
    const controller = controllerRef.current!;
    void controller.syncWithSession(authSession);
    // Re-sync strictly when authenticated status or player ID changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authKey]);

  const refreshEconomy = useCallback(
    () => controllerRef.current!.refresh(),
    []
  );
  const purchaseAvatar = useCallback(
    (avatarId: string) => controllerRef.current!.purchaseAvatar(avatarId),
    []
  );
  const selectActiveAvatar = useCallback(
    (avatarId: string) => controllerRef.current!.selectActiveAvatar(avatarId),
    []
  );
  const recordSoloMatch = useCallback(
    (summary: GameSummary, idempotencyKey: string) =>
      controllerRef.current!.recordSoloMatch(summary, idempotencyKey),
    []
  );
  const loadTransactions = useCallback(
    (params?: { limit?: number; offset?: number }) =>
      controllerRef.current!.loadTransactions(params),
    []
  );

  const activeAvatar = useMemo(
    () => getAvatarById(snapshot.activeAvatarId),
    [snapshot.activeAvatarId]
  );

  return {
    ...snapshot,
    activeAvatar,
    refreshEconomy,
    purchaseAvatar,
    selectActiveAvatar,
    recordSoloMatch,
    loadTransactions,
  };
}
