import crypto from 'node:crypto';
import {
  DEFAULT_AVATAR_ID,
  getAvatarById,
  isValidAvatarId,
} from '../../game/avatarCatalog.ts';
import {
  calculateMatchReward,
  calculateOnlineParticipantReward,
  ECONOMY_CURRENCY_NAME,
  evaluateAvatarPurchase,
  getDefaultUnlockedAvatarIds,
  normalizeUnlockedAvatarIds,
  ONLINE_ANTI_ABUSE_LIMITS,
  resolveSafeActiveAvatarId,
  type EconomyMatchInput,
  type EconomyNonGrantReason,
  type EconomyTransactionKind,
  type OnlineIneligibilityReason,
  type OnlineOutcomeStatus,
  type OnlineRewardBreakdownLine,
  type OnlineRewardMode,
  type OnlineRewardStatus,
  type RewardBreakdownLine,
} from '../../game/economyRules.ts';
import type {
  DbQueryExecutor,
  DbTransactionClient,
} from './types.ts';

/* ============================================================================
   ANIME TOWER — ETAPA 5 · FASE 3 (LOTE 2)
   PostgreSQL transactional repository for internal cosmetic economy
   (Fragmentos de Torre) & avatar ownership.

   Key guarantees:
   - Row-level locking (`SELECT ... FOR UPDATE`) on `player_wallets` for every
     credit and debit so concurrent operations serialize safely.
   - Authoritative prices read strictly from `AVATAR_CATALOG`.
   - Non-negative balance enforced in application logic AND SQL `CHECK`.
   - Append-only immutable ledger (`economy_transactions`) with `UNIQUE`
     `idempotency_key` preventing duplicate rewards and duplicate purchases.
   - Solo client match rewards ALWAYS carry `trust_level = 'unverified_client'`
     and NEVER enter competitive verified rankings.
   - Strict player isolation (`WHERE player_id = $1`) on every query/mutation.
   ============================================================================ */

export type PersistedEconomyTrustLevel =
  | 'unverified_client'
  | 'server_verified'
  | 'system';

export interface PersistedEconomyTransaction {
  id: string;
  playerId: string;
  idempotencyKey: string;
  kind: EconomyTransactionKind;
  trustLevel: PersistedEconomyTrustLevel;
  delta: number;
  balanceAfter: number;
  sourceRef: string;
  description: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface PersistedPlayerEconomyState {
  playerId: string;
  currencyName: string;
  balance: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
  unlockedAvatarIds: string[];
  activeAvatarId: string;
  recentTransactions: PersistedEconomyTransaction[];
  updatedAt: string;
}

export interface PersistedMatchRewardOutcome {
  granted: boolean;
  duplicate: boolean;
  grantedFragments: number;
  rawFragments: number;
  newBalance: number;
  breakdown: RewardBreakdownLine[];
  isNewInfiniteRecord: boolean;
  isFirstTopicClear: boolean;
  cappedByDailyLimit: boolean;
  /** Solo client matches are permanently classified as `unverified_client` */
  trustLevel: 'unverified_client';
  nonGrantReason?: EconomyNonGrantReason;
  transactionId: string | null;
}

export type PersistedAvatarPurchaseOutcome =
  | {
      ok: true;
      duplicate: false;
      purchasedAvatarId: string;
      pricePaid: number;
      balanceAfter: number;
      lifetimeSpent: number;
      unlockedAvatarIds: string[];
      activeAvatarId: string;
      transaction: PersistedEconomyTransaction;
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
      balance?: number;
      price?: number;
      missingFragments?: number;
    };

export type PersistedSetActiveAvatarOutcome =
  | {
      ok: true;
      activeAvatarId: string;
    }
  | {
      ok: false;
      code: 'UNKNOWN_AVATAR' | 'AVATAR_NOT_OWNED';
      error: string;
      activeAvatarId: string;
    };

interface WalletRow {
  player_id: string;
  balance: number;
  lifetime_earned: number;
  lifetime_spent: number;
  active_avatar_id: string;
  updated_at: Date | string;
}

interface AvatarRow {
  avatar_id: string;
}

interface TransactionRow {
  id: string;
  player_id: string;
  idempotency_key: string;
  kind: EconomyTransactionKind;
  trust_level: PersistedEconomyTrustLevel;
  delta: number;
  balance_after: number;
  source_ref: string;
  description: string;
  metadata: Record<string, unknown> | string | null;
  created_at: Date | string;
}

const ONE_HOUR_MS = 60 * 60 * 1000;

function toIso(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toInt(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function parseMetadata(
  raw: Record<string, unknown> | string | null | undefined
): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function mapTransactionRow(row: TransactionRow): PersistedEconomyTransaction {
  return {
    id: row.id,
    playerId: row.player_id,
    idempotencyKey: row.idempotency_key,
    kind: row.kind,
    trustLevel: row.trust_level,
    delta: toInt(row.delta),
    balanceAfter: toInt(row.balance_after),
    sourceRef: row.source_ref ?? '',
    description: row.description ?? '',
    metadata: parseMetadata(row.metadata),
    createdAt: toIso(row.created_at),
  };
}

function getStartOfUtcDayIso(nowMs: number): string {
  const d = new Date(nowMs);
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0)
  ).toISOString();
}

export class EconomyRepository {
  private readonly db: DbQueryExecutor;

  constructor(db: DbQueryExecutor) {
    this.db = db;
  }

  /**
   * Idempotently guarantees a player has an initialized wallet row and all
   * default free catalog avatars (`classic_climber`). Safe for legacy accounts.
   */
  public async ensurePlayerEconomyInitializedInTx(
    tx: DbTransactionClient,
    playerId: string,
    nowIso: string = new Date().toISOString()
  ): Promise<void> {
    await tx.query(
      `
      INSERT INTO player_wallets (
        player_id, balance, lifetime_earned, lifetime_spent, active_avatar_id, created_at, updated_at
      )
      VALUES ($1, 0, 0, 0, $2, $3, $3)
      ON CONFLICT (player_id) DO NOTHING
      `,
      [playerId, DEFAULT_AVATAR_ID, nowIso]
    );

    const defaults = getDefaultUnlockedAvatarIds();
    for (const defaultId of defaults) {
      await tx.query(
        `
        INSERT INTO player_avatars (player_id, avatar_id, unlock_source, price_paid, unlocked_at)
        VALUES ($1, $2, 'default', 0, $3)
        ON CONFLICT (player_id, avatar_id) DO NOTHING
        `,
        [playerId, defaultId, nowIso]
      );
    }
  }

  private async fetchUnlockedAvatarIdsInTx(
    tx: DbTransactionClient,
    playerId: string
  ): Promise<string[]> {
    const res = await tx.query<AvatarRow>(
      `
      SELECT avatar_id
      FROM player_avatars
      WHERE player_id = $1
      ORDER BY unlocked_at ASC, avatar_id ASC
      `,
      [playerId]
    );
    return normalizeUnlockedAvatarIds(res.rows.map((r) => r.avatar_id));
  }

  /**
   * Reads the player's authoritative wallet, unlocked avatar inventory,
   * safe active avatar, and recent ledger entries (strictly scoped by playerId).
   */
  public async getPlayerEconomyState(
    playerId: string,
    options: { recentTransactionsLimit?: number } = {}
  ): Promise<PersistedPlayerEconomyState> {
    const txLimit = Math.max(
      1,
      Math.min(50, Math.floor(options.recentTransactionsLimit ?? 20))
    );

    return this.db.withTransaction(async (tx) => {
      await this.ensurePlayerEconomyInitializedInTx(tx, playerId);

      const walletRes = await tx.query<WalletRow>(
        `
        SELECT player_id, balance, lifetime_earned, lifetime_spent, active_avatar_id, updated_at
        FROM player_wallets
        WHERE player_id = $1
        LIMIT 1
        `,
        [playerId]
      );

      const wallet = walletRes.rows[0];
      const unlockedAvatarIds = await this.fetchUnlockedAvatarIdsInTx(tx, playerId);
      const safeActiveAvatarId = resolveSafeActiveAvatarId(
        wallet?.active_avatar_id,
        unlockedAvatarIds
      );

      const txRes = await tx.query<TransactionRow>(
        `
        SELECT id, player_id, idempotency_key, kind, trust_level, delta,
               balance_after, source_ref, description, metadata, created_at
        FROM economy_transactions
        WHERE player_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2
        `,
        [playerId, txLimit]
      );

      return {
        playerId,
        currencyName: ECONOMY_CURRENCY_NAME,
        balance: toInt(wallet?.balance),
        lifetimeEarned: toInt(wallet?.lifetime_earned),
        lifetimeSpent: toInt(wallet?.lifetime_spent),
        unlockedAvatarIds,
        activeAvatarId: safeActiveAvatarId,
        recentTransactions: txRes.rows.map(mapTransactionRow),
        updatedAt: toIso(wallet?.updated_at),
      };
    });
  }

  /**
   * Paginated immutable transaction ledger for a single authenticated player.
   */
  public async listPlayerTransactions(
    playerId: string,
    options: { limit?: number; offset?: number } = {}
  ): Promise<{ items: PersistedEconomyTransaction[]; total: number }> {
    const limit = Math.max(1, Math.min(50, Math.floor(options.limit ?? 25)));
    const offset = Math.max(0, Math.min(2000, Math.floor(options.offset ?? 0)));

    const countRes = await this.db.query<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM economy_transactions WHERE player_id = $1`,
      [playerId]
    );

    const rowsRes = await this.db.query<TransactionRow>(
      `
      SELECT id, player_id, idempotency_key, kind, trust_level, delta,
             balance_after, source_ref, description, metadata, created_at
      FROM economy_transactions
      WHERE player_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT $2 OFFSET $3
      `,
      [playerId, limit, offset]
    );

    return {
      items: rowsRes.rows.map(mapTransactionRow),
      total: toInt(countRes.rows[0]?.cnt),
    };
  }

  /**
   * Atomically purchases an avatar for `playerId` using authoritative catalog
   * pricing (`AVATAR_CATALOG`) and row-level locking (`SELECT ... FOR UPDATE`).
   * Guarantees:
   * - Concurrent calls serialize cleanly; never produces negative balances.
   * - Duplicate purchases return `ALREADY_OWNED` without debiting.
   * - DB errors abort and roll back cleanly without fabricating purchases.
   */
  public async purchaseAvatar(
    playerId: string,
    avatarId: string,
    options: { nowMs?: number } = {}
  ): Promise<PersistedAvatarPurchaseOutcome> {
    if (!isValidAvatarId(avatarId)) {
      return {
        ok: false,
        duplicate: false,
        code: 'UNKNOWN_AVATAR',
        error: 'El avatar solicitado no existe en el catálogo oficial.',
      };
    }

    const nowMs =
      options.nowMs !== undefined && Number.isFinite(options.nowMs)
        ? options.nowMs
        : Date.now();
    const nowIso = new Date(nowMs).toISOString();

    return this.db.withTransaction(async (tx) => {
      await this.ensurePlayerEconomyInitializedInTx(tx, playerId, nowIso);

      // Lock the player's wallet row so concurrent purchases execute sequentially
      const walletRes = await tx.query<WalletRow>(
        `
        SELECT player_id, balance, lifetime_earned, lifetime_spent, active_avatar_id, updated_at
        FROM player_wallets
        WHERE player_id = $1
        FOR UPDATE
        `,
        [playerId]
      );

      const wallet = walletRes.rows[0];
      const currentBalance = toInt(wallet?.balance);
      const unlockedAvatarIds = await this.fetchUnlockedAvatarIdsInTx(tx, playerId);

      const evaluation = evaluateAvatarPurchase({
        avatarId,
        currentBalance,
        unlockedAvatarIds,
      });

      if (!evaluation.ok) {
        return {
          ok: false,
          duplicate: evaluation.code === 'ALREADY_OWNED',
          code: evaluation.code,
          error: evaluation.error,
          balance: currentBalance,
          price: evaluation.price,
          missingFragments: evaluation.missingFragments,
        };
      }

      // Guarded atomic debit ensuring balance can never become negative
      const debitRes = await tx.query<WalletRow>(
        `
        UPDATE player_wallets
        SET
          balance = balance - $2,
          lifetime_spent = lifetime_spent + $2,
          updated_at = $3
        WHERE player_id = $1 AND balance >= $2
        RETURNING player_id, balance, lifetime_earned, lifetime_spent, active_avatar_id, updated_at
        `,
        [playerId, evaluation.price, nowIso]
      );

      if (debitRes.rows.length === 0) {
        return {
          ok: false,
          duplicate: false,
          code: 'INSUFFICIENT_FUNDS',
          error: `Saldo insuficiente para desbloquear a ${evaluation.avatar.name}.`,
          balance: currentBalance,
          price: evaluation.price,
          missingFragments: Math.max(0, evaluation.price - currentBalance),
        };
      }

      const updatedWallet = debitRes.rows[0];
      const balanceAfter = toInt(updatedWallet.balance);

      const avatarInsert = await tx.query<AvatarRow>(
        `
        INSERT INTO player_avatars (player_id, avatar_id, unlock_source, price_paid, unlocked_at)
        VALUES ($1, $2, 'purchase', $3, $4)
        ON CONFLICT (player_id, avatar_id) DO NOTHING
        RETURNING avatar_id
        `,
        [playerId, evaluation.avatar.id, evaluation.price, nowIso]
      );

      if (avatarInsert.rows.length === 0) {
        throw new Error(
          `Avatar ownership conflict during locked purchase of ${evaluation.avatar.id}`
        );
      }

      const txId = crypto.randomUUID();
      const idempotencyKey = `avatar_purchase:${playerId}:${evaluation.avatar.id}`;
      const description = `Desbloqueo de avatar: ${evaluation.avatar.name}`;
      const metadata = {
        avatarId: evaluation.avatar.id,
        avatarName: evaluation.avatar.name,
        pricePaid: evaluation.price,
      };

      const txInsert = await tx.query<TransactionRow>(
        `
        INSERT INTO economy_transactions (
          id, player_id, idempotency_key, kind, trust_level, delta,
          balance_after, source_ref, description, metadata, created_at
        )
        VALUES ($1, $2, $3, 'avatar_purchase', 'system', $4, $5, $6, $7, $8::jsonb, $9)
        RETURNING id, player_id, idempotency_key, kind, trust_level, delta,
                  balance_after, source_ref, description, metadata, created_at
        `,
        [
          txId,
          playerId,
          idempotencyKey,
          -evaluation.price,
          balanceAfter,
          evaluation.avatar.id,
          description,
          JSON.stringify(metadata),
          nowIso,
        ]
      );

      const nextUnlocked = normalizeUnlockedAvatarIds([
        ...unlockedAvatarIds,
        evaluation.avatar.id,
      ]);

      return {
        ok: true,
        duplicate: false,
        purchasedAvatarId: evaluation.avatar.id,
        pricePaid: evaluation.price,
        balanceAfter,
        lifetimeSpent: toInt(updatedWallet.lifetime_spent),
        unlockedAvatarIds: nextUnlocked,
        activeAvatarId: resolveSafeActiveAvatarId(
          updatedWallet.active_avatar_id,
          nextUnlocked
        ),
        transaction: mapTransactionRow(txInsert.rows[0]),
      };
    });
  }

  /**
   * Updates the player's equipped avatar ONLY if it exists in `AVATAR_CATALOG`
   * AND is owned by the player (or unlocked by default).
   */
  public async setActiveAvatar(
    playerId: string,
    avatarId: string,
    options: { nowMs?: number } = {}
  ): Promise<PersistedSetActiveAvatarOutcome> {
    if (!isValidAvatarId(avatarId)) {
      const state = await this.getPlayerEconomyState(playerId, {
        recentTransactionsLimit: 1,
      });
      return {
        ok: false,
        code: 'UNKNOWN_AVATAR',
        error: 'El avatar solicitado no existe en el catálogo oficial.',
        activeAvatarId: state.activeAvatarId,
      };
    }

    const nowMs =
      options.nowMs !== undefined && Number.isFinite(options.nowMs)
        ? options.nowMs
        : Date.now();
    const nowIso = new Date(nowMs).toISOString();

    return this.db.withTransaction(async (tx) => {
      await this.ensurePlayerEconomyInitializedInTx(tx, playerId, nowIso);

      const walletRes = await tx.query<WalletRow>(
        `
        SELECT player_id, balance, lifetime_earned, lifetime_spent, active_avatar_id, updated_at
        FROM player_wallets
        WHERE player_id = $1
        FOR UPDATE
        `,
        [playerId]
      );

      const unlockedAvatarIds = await this.fetchUnlockedAvatarIdsInTx(tx, playerId);
      const safeCurrent = resolveSafeActiveAvatarId(
        walletRes.rows[0]?.active_avatar_id,
        unlockedAvatarIds
      );

      const avatar = getAvatarById(avatarId);
      if (!avatar.unlockedByDefault && !unlockedAvatarIds.includes(avatar.id)) {
        return {
          ok: false,
          code: 'AVATAR_NOT_OWNED',
          error: `Debes desbloquear a ${avatar.name} antes de equiparlo.`,
          activeAvatarId: safeCurrent,
        };
      }

      await tx.query(
        `
        UPDATE player_wallets
        SET active_avatar_id = $2, updated_at = $3
        WHERE player_id = $1
        `,
        [playerId, avatar.id, nowIso]
      );

      return {
        ok: true,
        activeAvatarId: avatar.id,
      };
    });
  }

  /**
   * Resolves prior rewarded economic milestones strictly from credited
   * `economy_transactions` (`kind = 'match_reward' AND delta > 0`) for this
   * account. Decouples reward eligibility from raw statistics, quota-capped
   * matches (0 fragments), and legacy `local_import` stats migrations.
   */
  private async getRewardedMilestonesInTx(
    tx: DbTransactionClient,
    playerId: string,
    topicId: string
  ): Promise<{
    previousInfiniteBestFloor: number;
    hasPreviouslyClearedTopic: boolean;
  }> {
    const infiniteRes = await tx.query<{ best_floor: string | number }>(
      `
      SELECT COALESCE(MAX(mp.floor_reached), 0) AS best_floor
      FROM economy_transactions et
      INNER JOIN matches m ON m.id::text = et.source_ref
      INNER JOIN match_participants mp
        ON mp.match_id = m.id AND mp.player_id = et.player_id
      WHERE et.player_id = $1
        AND et.kind = 'match_reward'
        AND et.delta > 0
        AND m.mode = 'infinite'
      `,
      [playerId]
    );

    const classicTopicRes = await tx.query<{ cleared: number }>(
      `
      SELECT 1 AS cleared
      FROM economy_transactions et
      INNER JOIN matches m ON m.id::text = et.source_ref
      INNER JOIN match_participants mp
        ON mp.match_id = m.id AND mp.player_id = et.player_id
      WHERE et.player_id = $1
        AND et.kind = 'match_reward'
        AND et.delta > 0
        AND m.mode = 'classic'
        AND m.topic_id = $2
        AND mp.completed_tower = TRUE
      LIMIT 1
      `,
      [playerId, topicId]
    );

    return {
      previousInfiniteBestFloor: toInt(infiniteRes.rows[0]?.best_floor),
      hasPreviouslyClearedTopic: classicTopicRes.rows.length > 0,
    };
  }

  /**
   * Grants Fragmentos de Torre for a client-submitted solo match (`classic` or
   * `infinite`) INSIDE an existing PostgreSQL transaction (used by
   * `MatchRepository.recordClientMatch`).
   *
   * Option A Trust Policy:
   * - ALWAYS persists `trust_level = 'unverified_client'` (NEVER `server_verified`).
   * - Enforces idempotency via `idempotency_key = 'match_reward:' + matchId`.
   * - Enforces rolling 60-min match quota & UTC-day fragment cap under row lock.
   */
  public async grantClientMatchRewardInTx(
    tx: DbTransactionClient,
    params: {
      playerId: string;
      matchId: string;
      matchInput: EconomyMatchInput;
      previousInfiniteBestFloor?: number;
      hasPreviouslyClearedTopic?: boolean;
      nowMs?: number;
    }
  ): Promise<PersistedMatchRewardOutcome> {
    const nowMs =
      params.nowMs !== undefined && Number.isFinite(params.nowMs)
        ? params.nowMs
        : Date.now();
    const nowIso = new Date(nowMs).toISOString();

    await this.ensurePlayerEconomyInitializedInTx(tx, params.playerId, nowIso);

    // Lock wallet row to serialize concurrent match reward grants & quota reads
    const walletRes = await tx.query<WalletRow>(
      `
      SELECT player_id, balance, lifetime_earned, lifetime_spent, active_avatar_id, updated_at
      FROM player_wallets
      WHERE player_id = $1
      FOR UPDATE
      `,
      [params.playerId]
    );
    const currentBalance = toInt(walletRes.rows[0]?.balance);

    const idempotencyKey = `match_reward:${params.matchId}`;
    const existingTx = await tx.query<TransactionRow>(
      `
      SELECT id, player_id, idempotency_key, kind, trust_level, delta,
             balance_after, source_ref, description, metadata, created_at
      FROM economy_transactions
      WHERE player_id = $1 AND idempotency_key = $2
      LIMIT 1
      `,
      [params.playerId, idempotencyKey]
    );

    if (existingTx.rows.length > 0) {
      const prevMeta = parseMetadata(existingTx.rows[0].metadata);
      const prevBreakdown = Array.isArray(prevMeta.breakdown)
        ? (prevMeta.breakdown as RewardBreakdownLine[])
        : [];
      return {
        granted: false,
        duplicate: true,
        grantedFragments: 0,
        rawFragments: toInt(existingTx.rows[0].delta),
        newBalance: currentBalance,
        breakdown: prevBreakdown,
        isNewInfiniteRecord: false,
        isFirstTopicClear: false,
        cappedByDailyLimit: false,
        trustLevel: 'unverified_client',
        nonGrantReason: 'DUPLICATE_MATCH',
        transactionId: existingTx.rows[0].id,
      };
    }

    const derivedMilestones =
      params.previousInfiniteBestFloor === undefined ||
      params.hasPreviouslyClearedTopic === undefined
        ? await this.getRewardedMilestonesInTx(
            tx,
            params.playerId,
            typeof params.matchInput.topicId === 'string'
              ? params.matchInput.topicId.trim()
              : ''
          )
        : null;

    const previousInfiniteBestFloor =
      params.previousInfiniteBestFloor ??
      derivedMilestones?.previousInfiniteBestFloor ??
      0;
    const hasPreviouslyClearedTopic =
      params.hasPreviouslyClearedTopic ??
      derivedMilestones?.hasPreviouslyClearedTopic ??
      false;

    const oneHourAgoIso = new Date(nowMs - ONE_HOUR_MS).toISOString();
    const startOfDayIso = getStartOfUtcDayIso(nowMs);

    const hourlyRes = await tx.query<{ cnt: string | number }>(
      `
      SELECT COUNT(*) AS cnt
      FROM economy_transactions
      WHERE player_id = $1
        AND kind = 'match_reward'
        AND delta > 0
        AND created_at >= $2
      `,
      [params.playerId, oneHourAgoIso]
    );

    const dailyRes = await tx.query<{ total: string | number }>(
      `
      SELECT COALESCE(SUM(delta), 0) AS total
      FROM economy_transactions
      WHERE player_id = $1
        AND kind = 'match_reward'
        AND delta > 0
        AND created_at >= $2
      `,
      [params.playerId, startOfDayIso]
    );

    const calculation = calculateMatchReward(params.matchInput, {
      previousInfiniteBestFloor,
      hasPreviouslyClearedTopic,
      quota: {
        rewardedMatchesLastHour: toInt(hourlyRes.rows[0]?.cnt),
        fragmentsEarnedToday: toInt(dailyRes.rows[0]?.total),
      },
      trustLevel: 'unverified_client',
    });

    const granted = Math.max(0, calculation.grantedFragments);
    if (granted <= 0 || !calculation.validatedMatch) {
      return {
        granted: false,
        duplicate: false,
        grantedFragments: 0,
        rawFragments: calculation.rawFragments,
        newBalance: currentBalance,
        breakdown: calculation.breakdown,
        isNewInfiniteRecord: calculation.isNewInfiniteRecord,
        isFirstTopicClear: calculation.isFirstTopicClear,
        cappedByDailyLimit: calculation.cappedByDailyLimit,
        trustLevel: 'unverified_client',
        nonGrantReason: calculation.nonGrantReason,
        transactionId: null,
      };
    }

    const updatedWalletRes = await tx.query<{ balance: number }>(
      `
      UPDATE player_wallets
      SET
        balance = balance + $2,
        lifetime_earned = lifetime_earned + $2,
        updated_at = $3
      WHERE player_id = $1
      RETURNING balance
      `,
      [params.playerId, granted, nowIso]
    );
    const newBalance = toInt(updatedWalletRes.rows[0]?.balance);

    const validated = calculation.validatedMatch;
    const modeLabel =
      validated.mode === 'classic' ? 'Torre Clásica' : 'Modo Infinito';
    const description = `${modeLabel} · ${validated.topicName} (+${granted} ${ECONOMY_CURRENCY_NAME})`;
    const txId = crypto.randomUUID();
    const metadata = {
      matchId: params.matchId,
      mode: validated.mode,
      topicId: validated.topicId,
      topicName: validated.topicName,
      maxLevelReached: validated.maxLevelReached,
      completedTower: validated.completedTower,
      rawFragments: calculation.rawFragments,
      cappedByDailyLimit: calculation.cappedByDailyLimit,
      isNewInfiniteRecord: calculation.isNewInfiniteRecord,
      isFirstTopicClear: calculation.isFirstTopicClear,
      breakdown: calculation.breakdown,
    };

    await tx.query(
      `
      INSERT INTO economy_transactions (
        id, player_id, idempotency_key, kind, trust_level, delta,
        balance_after, source_ref, description, metadata, created_at
      )
      VALUES ($1, $2, $3, 'match_reward', 'unverified_client', $4, $5, $6, $7, $8::jsonb, $9)
      `,
      [
        txId,
        params.playerId,
        idempotencyKey,
        granted,
        newBalance,
        params.matchId,
        description,
        JSON.stringify(metadata),
        nowIso,
      ]
    );

    return {
      granted: true,
      duplicate: false,
      grantedFragments: granted,
      rawFragments: calculation.rawFragments,
      newBalance,
      breakdown: calculation.breakdown,
      isNewInfiniteRecord: calculation.isNewInfiniteRecord,
      isFirstTopicClear: calculation.isFirstTopicClear,
      cappedByDailyLimit: calculation.cappedByDailyLimit,
      trustLevel: 'unverified_client',
      transactionId: txId,
    };
  }

  /**
   * Read-only lookup for idempotent replays of an already-recorded match.
   * Never modifies balance or writes new ledger rows.
   */
  public async getExistingMatchRewardInTx(
    tx: DbTransactionClient,
    playerId: string,
    matchId: string
  ): Promise<PersistedMatchRewardOutcome> {
    const walletRes = await tx.query<{ balance: number }>(
      `SELECT balance FROM player_wallets WHERE player_id = $1 LIMIT 1`,
      [playerId]
    );
    const currentBalance = toInt(walletRes.rows[0]?.balance);

    const txRes = await tx.query<TransactionRow>(
      `
      SELECT id, player_id, idempotency_key, kind, trust_level, delta,
             balance_after, source_ref, description, metadata, created_at
      FROM economy_transactions
      WHERE player_id = $1 AND idempotency_key = $2
      LIMIT 1
      `,
      [playerId, `match_reward:${matchId}`]
    );

    const existing = txRes.rows[0];
    const meta = parseMetadata(existing?.metadata);
    const breakdown = Array.isArray(meta.breakdown)
      ? (meta.breakdown as RewardBreakdownLine[])
      : [];

    return {
      granted: false,
      duplicate: true,
      grantedFragments: 0,
      rawFragments: existing ? toInt(existing.delta) : 0,
      newBalance: currentBalance,
      breakdown,
      isNewInfiniteRecord: false,
      isFirstTopicClear: false,
      cappedByDailyLimit: false,
      trustLevel: 'unverified_client',
      nonGrantReason: 'DUPLICATE_MATCH',
      transactionId: existing?.id ?? null,
    };
  }

  /**
   * Atomically settles server-verified Fragmentos de Torre rewards for all
   * participants of an online match inside the caller's PostgreSQL transaction.
   *
   * Security & financial integrity guarantees:
   * - Global idempotency key per (match, player): `online_reward:${matchId}:${playerId}`.
   * - Deterministic ascending lock order on `player_wallets` (`SELECT ... FOR UPDATE`)
   *   across all eligible authenticated participants to prevent deadlocks.
   * - Rolling 24h (300 fragments), 60m (10 matches), 45s cooldown, and 24h pair cap (3 matches).
   * - Guests never receive wallets, transactions, or pair records.
   */
  public async grantOnlineMatchRewardsInTx(
    tx: DbTransactionClient,
    params: {
      matchId: string;
      mode: OnlineRewardMode;
      topicId: string;
      topicName: string;
      roomCode: string;
      durationMs: number;
      validRounds: number;
      isTie: boolean;
      participants: Array<{
        playerId: string | null;
        seatIndex: number;
        correctAnswers: number;
        totalAnswers: number;
        floorsCleared: number;
        placement: number;
        won: boolean;
        outcomeStatus: OnlineOutcomeStatus;
      }>;
      nowMs?: number;
    }
  ): Promise<OnlineMatchRewardSettlementOutcome> {
    const nowMs =
      params.nowMs !== undefined && Number.isFinite(params.nowMs)
        ? params.nowMs
        : Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const hourAgoIso = new Date(nowMs - 60 * 60 * 1000).toISOString();
    const dayAgoIso = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    const cooldownAgoIso = new Date(
      nowMs - ONLINE_ANTI_ABUSE_LIMITS.cooldownSecondsBetweenRewards * 1000
    ).toISOString();

    const authenticatedCount = params.participants.filter(
      (p) => Boolean(p.playerId)
    ).length;

    const matchEligibilityInput = {
      mode: params.mode,
      participantCount: params.participants.length,
      authenticatedParticipantCount: authenticatedCount,
      durationMs: params.durationMs,
      validRounds: params.validRounds,
      isTie: params.isTie,
    };

    const pureCalculations = params.participants.map((participant) => ({
      participant,
      calc: calculateOnlineParticipantReward(matchEligibilityInput, {
        playerId: participant.playerId,
        correctAnswers: participant.correctAnswers,
        totalAnswers: participant.totalAnswers,
        floorsCleared: participant.floorsCleared,
        placement: participant.placement,
        won: participant.won,
        outcomeStatus: participant.outcomeStatus,
      }),
    }));

    // Deterministic ascending lock order across all eligible authenticated players
    const eligiblePlayerIds = Array.from(
      new Set(
        pureCalculations
          .filter((entry) => entry.calc.eligible && entry.participant.playerId)
          .map((entry) => entry.participant.playerId as string)
      )
    ).sort((a, b) => a.localeCompare(b));

    const walletBalanceByPlayer = new Map<string, number>();
    const quotaBlockByPlayer = new Map<string, OnlineIneligibilityReason>();
    const remainingDailyByPlayer = new Map<string, number>();

    for (const playerId of eligiblePlayerIds) {
      await this.ensurePlayerEconomyInitializedInTx(tx, playerId, nowIso);

      const walletRes = await tx.query<WalletRow>(
        `
        SELECT player_id, balance, lifetime_earned, lifetime_spent, active_avatar_id, updated_at
        FROM player_wallets
        WHERE player_id = $1
        FOR UPDATE
        `,
        [playerId]
      );
      walletBalanceByPlayer.set(playerId, toInt(walletRes.rows[0]?.balance));

      const quotaRes = await tx.query<{
        hourly_count: string | number;
        daily_fragments: string | number;
        cooldown_hits: string | number;
      }>(
        `
        SELECT
          COUNT(*) FILTER (WHERE created_at >= $2)::int AS hourly_count,
          COALESCE(SUM(delta) FILTER (WHERE created_at >= $3), 0)::bigint AS daily_fragments,
          COUNT(*) FILTER (WHERE created_at >= $4)::int AS cooldown_hits
        FROM economy_transactions
        WHERE player_id = $1
          AND kind = 'match_reward'
          AND trust_level = 'server_verified'
          AND created_at >= $3
        `,
        [playerId, hourAgoIso, dayAgoIso, cooldownAgoIso]
      );

      const hourlyCount = toInt(quotaRes.rows[0]?.hourly_count);
      const dailyFragments = toInt(quotaRes.rows[0]?.daily_fragments);
      const cooldownHits = toInt(quotaRes.rows[0]?.cooldown_hits);

      if (cooldownHits > 0) {
        quotaBlockByPlayer.set(playerId, 'COOLDOWN_ACTIVE');
      } else if (
        hourlyCount >= ONLINE_ANTI_ABUSE_LIMITS.maxRewardedOnlineMatchesPerHour
      ) {
        quotaBlockByPlayer.set(playerId, 'HOURLY_MATCH_CAP_REACHED');
      } else if (
        dailyFragments >= ONLINE_ANTI_ABUSE_LIMITS.maxDailyOnlineFragments24h
      ) {
        quotaBlockByPlayer.set(playerId, 'DAILY_FRAGMENT_CAP_REACHED');
      } else {
        remainingDailyByPlayer.set(
          playerId,
          Math.max(
            0,
            ONLINE_ANTI_ABUSE_LIMITS.maxDailyOnlineFragments24h - dailyFragments
          )
        );
      }
    }

    // Evaluate rolling 24h pair cap across ALL authenticated participants in the match
    // (including ineligible/forfeited/disconnected accounts to prevent win-trading bypasses)
    const allAuthPlayerIds = Array.from(
      new Set(
        params.participants
          .map((p) => p.playerId)
          .filter((id): id is string => Boolean(id))
      )
    ).sort((a, b) => a.localeCompare(b));
    const pairBlockedIds = new Set<string>();

    for (let i = 0; i < allAuthPlayerIds.length; i += 1) {
      for (let j = i + 1; j < allAuthPlayerIds.length; j += 1) {
        const playerA = allAuthPlayerIds[i];
        const playerB = allAuthPlayerIds[j];
        const pairRes = await tx.query<{ cnt: string | number }>(
          `
          SELECT COUNT(*)::int AS cnt
          FROM online_reward_pair_grants
          WHERE player_a_id = $1
            AND player_b_id = $2
            AND granted_at >= $3
          `,
          [playerA, playerB, dayAgoIso]
        );
        if (
          toInt(pairRes.rows[0]?.cnt) >=
          ONLINE_ANTI_ABUSE_LIMITS.maxPairRewardedMatches24h
        ) {
          pairBlockedIds.add(playerA);
          pairBlockedIds.add(playerB);
        }
      }
    }

    const participantOutcomes: OnlineParticipantRewardOutcome[] = [];
    const actuallyRewardedPlayerIds: string[] = [];

    for (const { participant, calc } of pureCalculations) {
      if (!participant.playerId) {
        await tx.query(
          `
          UPDATE match_participants
          SET reward_fragments = 0, reward_status = 'guest'
          WHERE match_id = $1 AND seat_index = $2
          `,
          [params.matchId, participant.seatIndex]
        );
        participantOutcomes.push({
          playerId: null,
          seatIndex: participant.seatIndex,
          granted: false,
          duplicate: false,
          grantedFragments: 0,
          rawFragments: 0,
          newBalance: null,
          rewardStatus: 'guest',
          breakdown: [],
          nonGrantReason: 'NOT_AUTHENTICATED_GUEST',
          transactionId: null,
        });
        continue;
      }

      const playerId = participant.playerId;

      // Check idempotency BEFORE quota/pair checks so retries never overwrite settled records
      const idempotencyKey = `online_reward:${params.matchId}:${playerId}`;
      const existingTx = await tx.query<TransactionRow>(
        `
        SELECT id, player_id, idempotency_key, kind, trust_level, delta,
               balance_after, source_ref, description, metadata, created_at
        FROM economy_transactions
        WHERE idempotency_key = $1
        LIMIT 1
        `,
        [idempotencyKey]
      );

      if (existingTx.rows.length > 0) {
        const existingBalance =
          walletBalanceByPlayer.get(playerId) ??
          toInt(existingTx.rows[0].balance_after);
        participantOutcomes.push({
          playerId,
          seatIndex: participant.seatIndex,
          granted: false,
          duplicate: true,
          grantedFragments: 0,
          rawFragments: toInt(existingTx.rows[0].delta),
          newBalance: existingBalance,
          rewardStatus: 'granted',
          breakdown: calc.breakdown,
          transactionId: existingTx.rows[0].id,
        });
        continue;
      }

      if (!calc.eligible) {
        await tx.query(
          `
          UPDATE match_participants
          SET reward_fragments = 0, reward_status = 'ineligible'
          WHERE match_id = $1 AND seat_index = $2
          `,
          [params.matchId, participant.seatIndex]
        );
        participantOutcomes.push({
          playerId,
          seatIndex: participant.seatIndex,
          granted: false,
          duplicate: false,
          grantedFragments: 0,
          rawFragments: 0,
          newBalance: null,
          rewardStatus: 'ineligible',
          breakdown: [],
          nonGrantReason: calc.nonGrantReason,
          transactionId: null,
        });
        continue;
      }

      const currentBalance = walletBalanceByPlayer.get(playerId) ?? 0;
      const quotaReason = quotaBlockByPlayer.get(playerId);
      if (quotaReason) {
        await tx.query(
          `
          UPDATE match_participants
          SET reward_fragments = 0, reward_status = 'capped'
          WHERE match_id = $1 AND seat_index = $2
          `,
          [params.matchId, participant.seatIndex]
        );
        participantOutcomes.push({
          playerId,
          seatIndex: participant.seatIndex,
          granted: false,
          duplicate: false,
          grantedFragments: 0,
          rawFragments: calc.cappedFragments,
          newBalance: currentBalance,
          rewardStatus: 'capped',
          breakdown: calc.breakdown,
          nonGrantReason: quotaReason,
          transactionId: null,
        });
        continue;
      }

      if (pairBlockedIds.has(playerId)) {
        await tx.query(
          `
          UPDATE match_participants
          SET reward_fragments = 0, reward_status = 'capped'
          WHERE match_id = $1 AND seat_index = $2
          `,
          [params.matchId, participant.seatIndex]
        );
        participantOutcomes.push({
          playerId,
          seatIndex: participant.seatIndex,
          granted: false,
          duplicate: false,
          grantedFragments: 0,
          rawFragments: calc.cappedFragments,
          newBalance: currentBalance,
          rewardStatus: 'capped',
          breakdown: calc.breakdown,
          nonGrantReason: 'PAIR_DAILY_CAP_REACHED',
          transactionId: null,
        });
        continue;
      }

      const remainingDaily = remainingDailyByPlayer.get(playerId) ?? 0;
      const grantedFragments = Math.min(calc.cappedFragments, remainingDaily);
      const cappedByDaily = grantedFragments < calc.cappedFragments;

      if (grantedFragments <= 0) {
        await tx.query(
          `
          UPDATE match_participants
          SET reward_fragments = 0, reward_status = 'capped'
          WHERE match_id = $1 AND seat_index = $2
          `,
          [params.matchId, participant.seatIndex]
        );
        participantOutcomes.push({
          playerId,
          seatIndex: participant.seatIndex,
          granted: false,
          duplicate: false,
          grantedFragments: 0,
          rawFragments: calc.cappedFragments,
          newBalance: currentBalance,
          rewardStatus: 'capped',
          breakdown: calc.breakdown,
          nonGrantReason: 'DAILY_FRAGMENT_CAP_REACHED',
          transactionId: null,
        });
        continue;
      }

      const newBalance = currentBalance + grantedFragments;
      walletBalanceByPlayer.set(playerId, newBalance);
      remainingDailyByPlayer.set(
        playerId,
        Math.max(0, remainingDaily - grantedFragments)
      );

      await tx.query(
        `
        UPDATE player_wallets
        SET
          balance = balance + $2,
          lifetime_earned = lifetime_earned + $2,
          updated_at = $3
        WHERE player_id = $1
        `,
        [playerId, grantedFragments, nowIso]
      );

      const txId = crypto.randomUUID();
      const modeLabel =
        params.mode === 'versus' ? 'Versus Online' : 'Survival Online';
      const description = `${modeLabel} · ${params.topicName} (${
        participant.won ? 'Victoria' : `Puesto #${participant.placement}`
      })`;

      await tx.query(
        `
        INSERT INTO economy_transactions (
          id, player_id, idempotency_key, kind, trust_level, delta,
          balance_after, source_ref, description, metadata, created_at
        )
        VALUES ($1, $2, $3, 'match_reward', 'server_verified', $4, $5, $6, $7, $8::jsonb, $9)
        `,
        [
          txId,
          playerId,
          idempotencyKey,
          grantedFragments,
          newBalance,
          params.matchId,
          description,
          JSON.stringify({
            mode: params.mode,
            topicId: params.topicId,
            roomCode: params.roomCode,
            placement: participant.placement,
            won: participant.won,
            correctAnswers: participant.correctAnswers,
            floorsCleared: participant.floorsCleared,
            cappedByDailyLimit: cappedByDaily,
            breakdown: calc.breakdown,
          }),
          nowIso,
        ]
      );

      const status: OnlineRewardStatus = cappedByDaily ? 'capped' : 'granted';
      await tx.query(
        `
        UPDATE match_participants
        SET reward_fragments = $3, reward_status = $4
        WHERE match_id = $1 AND seat_index = $2
        `,
        [params.matchId, participant.seatIndex, grantedFragments, status]
      );

      actuallyRewardedPlayerIds.push(playerId);
      participantOutcomes.push({
        playerId,
        seatIndex: participant.seatIndex,
        granted: true,
        duplicate: false,
        grantedFragments,
        rawFragments: calc.cappedFragments,
        newBalance,
        rewardStatus: status,
        breakdown: calc.breakdown,
        transactionId: txId,
      });
    }

    // Record canonical pairs (player_a_id < player_b_id) whenever at least one
    // member of an authenticated pair in this match actually received rewards
    const rewardedSet = new Set(actuallyRewardedPlayerIds);

    for (let i = 0; i < allAuthPlayerIds.length; i += 1) {
      for (let j = i + 1; j < allAuthPlayerIds.length; j += 1) {
        const playerA = allAuthPlayerIds[i];
        const playerB = allAuthPlayerIds[j];
        if (!rewardedSet.has(playerA) && !rewardedSet.has(playerB)) {
          continue;
        }
        await tx.query(
          `
          INSERT INTO online_reward_pair_grants (
            id, match_id, player_a_id, player_b_id, mode, granted_at
          )
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (match_id, player_a_id, player_b_id) DO NOTHING
          `,
          [
            crypto.randomUUID(),
            params.matchId,
            playerA,
            playerB,
            params.mode,
            nowIso,
          ]
        );
      }
    }

    return {
      matchId: params.matchId,
      participants: participantOutcomes,
    };
  }
}

export interface OnlineParticipantRewardOutcome {
  playerId: string | null;
  seatIndex: number;
  granted: boolean;
  duplicate: boolean;
  grantedFragments: number;
  rawFragments: number;
  newBalance: number | null;
  rewardStatus: OnlineRewardStatus;
  breakdown: OnlineRewardBreakdownLine[];
  nonGrantReason?: OnlineIneligibilityReason;
  transactionId: string | null;
}

export interface OnlineMatchRewardSettlementOutcome {
  matchId: string;
  participants: OnlineParticipantRewardOutcome[];
}
