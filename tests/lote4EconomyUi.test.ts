import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AvatarStoreScreen } from '../src/components/AvatarStoreScreen';
import { ResultsScreen } from '../src/components/ResultsScreen';
import { DEFAULT_AVATAR_ID, PILOT_AVATAR_ID } from '../src/game/avatarCatalog';
import {
  ECONOMY_CURRENCY_NAME,
  getTheoreticalScoreBounds,
  GUEST_ECONOMY_LIMITATIONS_NOTICE,
} from '../src/game/economyRules';
import type { GameSummary } from '../src/game/types';
import {
  PlayerEconomyController,
  type PlayerEconomyApiAdapter,
  type UnifiedEconomyTransaction,
  type UnifiedMatchRewardResult,
} from '../src/hooks/usePlayerEconomy';
import { createAnimeTowerServer } from '../src/server/createAppServer';
import { DisabledDatabase } from '../src/server/db/pool';
import type {
  ApiResult,
  AuthSessionState,
  CloudEconomyState,
  CloudRecordMatchResponse,
  CloudSetActiveAvatarResponse,
} from '../src/services/persistenceApi';
import { createMigratedTestDb } from './helpers/pgliteExecutor';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

class CookieAgent {
  private cookies = new Map<string, string>();
  public readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private getCookieHeader(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  private captureCookies(res: Response): void {
    const getSetCookie = (
      res.headers as unknown as { getSetCookie?: () => string[] }
    ).getSetCookie;
    const rawCookies: string[] =
      typeof getSetCookie === 'function'
        ? getSetCookie.call(res.headers)
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];

    for (const raw of rawCookies) {
      const firstPart = raw.split(';')[0] ?? '';
      const eqIdx = firstPart.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (!val || raw.toLowerCase().includes('max-age=0')) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  public async request<T>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = {};
    const cookieHeader = this.getCookieHeader();
    if (cookieHeader) headers.Cookie = cookieHeader;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && method !== 'HEAD') {
      headers.Origin = this.baseUrl;
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    this.captureCookies(res);
    const json = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof json?.code === 'string' ? json.code : undefined,
        error:
          typeof json?.error === 'string'
            ? json.error
            : `HTTP ${res.status}`,
        details: json ?? undefined,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: json as T,
    };
  }
}

type TxPageRes = Awaited<
  ReturnType<PlayerEconomyApiAdapter['fetchCloudEconomyTransactions']>
>;
type PurchaseRes = Awaited<
  ReturnType<PlayerEconomyApiAdapter['purchaseCloudAvatar']>
>;

function buildApiAdapterForAgent(agent: CookieAgent): PlayerEconomyApiAdapter {
  return {
    fetchCloudEconomyState: () =>
      agent.request<CloudEconomyState>('GET', '/api/economy/state'),
    fetchCloudEconomyTransactions: (params) => {
      const limit = params?.limit ?? 25;
      const offset = params?.offset ?? 0;
      return agent.request<NonNullable<TxPageRes['data']>>(
        'GET',
        `/api/economy/transactions?limit=${limit}&offset=${offset}`
      );
    },
    purchaseCloudAvatar: (avatarId) =>
      agent.request<NonNullable<PurchaseRes['data']>>(
        'POST',
        '/api/avatars/purchase',
        { avatarId }
      ),
    setCloudActiveAvatar: (avatarId) =>
      agent.request<CloudSetActiveAvatarResponse>(
        'PUT',
        '/api/avatars/active',
        { avatarId }
      ),
    recordSinglePlayerMatchToCloud: (summary, idempotencyKey) =>
      agent.request<CloudRecordMatchResponse>('POST', '/api/matches/record', {
        idempotencyKey,
        mode: summary.gameMode,
        topicId: summary.topicId,
        score: summary.totalScore,
        correctCount: summary.correctCount,
        failedCount: summary.failedCount,
        maxLevelReached: summary.maxLevelReached,
        bestStreak: summary.bestStreak,
        completedTower: summary.completedTower,
        rank: summary.rank,
        durationMs: Math.max(0, Math.round(summary.totalTimeSeconds * 1000)),
        playedAt: summary.playedAt,
      }),
  };
}

function buildSampleSummary(overrides: Partial<GameSummary> = {}): GameSummary {
  const mode = overrides.gameMode ?? 'classic';
  const completedTower =
    overrides.completedTower ?? (mode === 'classic' ? true : false);
  const correctCount = overrides.correctCount ?? (mode === 'classic' ? 7 : 6);
  const maxLevelReached = overrides.maxLevelReached ?? correctCount;
  const bounds = getTheoreticalScoreBounds(
    mode === 'infinite' ? 'infinite' : 'classic',
    correctCount
  );
  const totalScore = overrides.totalScore ?? bounds.minScore;
  return {
    gameMode: mode,
    topicId: overrides.topicId ?? 'one-piece',
    topicName: overrides.topicName ?? 'One Piece',
    topicMode: overrides.topicMode ?? 'franchise',
    totalScore,
    correctCount,
    failedCount: overrides.failedCount ?? (completedTower ? 0 : 1),
    unreachedCount:
      overrides.unreachedCount ??
      (mode === 'classic' ? Math.max(0, 7 - correctCount) : 0),
    maxLevelReached,
    bestStreak: overrides.bestStreak ?? correctCount,
    totalTimeSeconds: overrides.totalTimeSeconds ?? 42,
    successRate: overrides.successRate ?? (completedTower ? 100 : 86),
    rank: overrides.rank ?? 'Leyenda Otaku',
    completedTower,
    isNewInfiniteRecord: overrides.isNewInfiniteRecord ?? false,
    outcomes: overrides.outcomes ?? [
      {
        level: 1,
        prompt: 'Menciona un miembro de los Sombrero de Paja',
        difficulty: 'Fácil',
        status: 'completed',
        acceptedAnswer: 'Zoro',
        attempts: 1,
        timeUsedSeconds: 6,
        timeRemainingSeconds: 24,
        basePoints: 100,
        speedBonus: 48,
        totalPoints: 148,
      },
    ],
    playedAt: overrides.playedAt ?? '2026-06-20T12:00:00.000Z',
  };
}

function makeAccountSession(id: string, username: string): AuthSessionState {
  return {
    authenticated: true,
    mode: 'account',
    persistenceEnabled: true,
    player: {
      id,
      username,
      displayName: username,
      role: 'player',
      createdAt: '2026-06-20T12:00:00.000Z',
      lastLoginAt: '2026-06-20T12:00:00.000Z',
    },
  };
}

const GUEST_SESSION: AuthSessionState = {
  authenticated: false,
  mode: 'guest',
  persistenceEnabled: true,
  player: null,
};

describe('Etapa 5 · Fase 3 · Lote 4 — UI de Economía, Tienda y Recompensas', () => {
  let db: Awaited<ReturnType<typeof createMigratedTestDb>>;
  let appServer: ReturnType<typeof createAnimeTowerServer>;
  let baseUrl = '';

  let disabledAppServer: ReturnType<typeof createAnimeTowerServer>;
  let disabledBaseUrl = '';

  beforeAll(async () => {
    db = await createMigratedTestDb();
    appServer = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: true,
      security: {
        isProduction: false,
        rateLimits: {
          authRegister: { windowMs: 60_000, maxRequests: 30 },
          authLogin: { windowMs: 60_000, maxRequests: 30 },
          matchRecord: { windowMs: 60_000, maxRequests: 50 },
        },
      },
    });
    await new Promise<void>((resolveListen) => {
      appServer.httpServer.listen(0, '127.0.0.1', () => resolveListen());
    });
    const { port } = appServer.httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;

    disabledAppServer = createAnimeTowerServer({
      database: new DisabledDatabase(),
      closeDatabaseOnShutdown: false,
      security: { isProduction: false },
    });
    await new Promise<void>((resolveListen) => {
      disabledAppServer.httpServer.listen(0, '127.0.0.1', () => resolveListen());
    });
    const dAddr = disabledAppServer.httpServer.address() as AddressInfo;
    disabledBaseUrl = `http://127.0.0.1:${dAddr.port}`;
  });

  afterAll(async () => {
    await appServer.close();
    await disabledAppServer.close();
  });

  beforeEach(async () => {
    await db.query('TRUNCATE TABLE players, matches RESTART IDENTITY CASCADE');
  });

  it('1. Guest store renders local balance, locked Luffy (300 Fragmentos), guest notice, preserved demo preview, and unlocks/equips after earning 300 Fragmentos', async () => {
    const storage = new MemoryStorage();
    const controller = new PlayerEconomyController({
      storage,
      mirrorGuestAvatarSelection: false,
    });

    // Initial guest state: 0 Fragmentos, Luffy locked, classic equipped
    const initialSnap = controller.getSnapshot();
    const lockedHtml = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: initialSnap.activeAvatarId,
        onSelectAvatar: (id) => controller.selectActiveAvatar(id),
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        economyMode: initialSnap.mode,
        balance: initialSnap.balance,
        currencyName: initialSnap.currencyName,
        syncStatus: initialSnap.syncStatus,
        economyNotice: initialSnap.notice,
        unlockedAvatarIds: initialSnap.unlockedAvatarIds,
        transactions: initialSnap.transactions,
        onPurchaseAvatar: (id) => controller.purchaseAvatar(id),
        onLoadTransactions: (p) => controller.loadTransactions(p),
      })
    );

    expect(lockedHtml).toContain('MODO INVITADO · LOCAL');
    expect(lockedHtml).toContain('data-testid="store-balance-value"');
    expect(lockedHtml).toContain('INVENTARIO (1)');
    expect(lockedHtml).toContain('300 FRAGMENTOS');
    expect(lockedHtml).toContain('BLOQUEADO · FALTAN 300');
    expect(lockedHtml).toContain(GUEST_ECONOMY_LIMITATIONS_NOTICE);
    expect(lockedHtml).toContain('data-testid="avatar-demo-btn"');
    expect(lockedHtml).toContain('PROBAR ANIMACIÓN');

    // Inspecting locked Luffy shows purchase disabled with shortfall message and NEVER shows equip button
    const lockedLuffyInspectHtml = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: PILOT_AVATAR_ID,
        onSelectAvatar: (id) => controller.selectActiveAvatar(id),
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        economyMode: initialSnap.mode,
        balance: initialSnap.balance,
        unlockedAvatarIds: initialSnap.unlockedAvatarIds,
        onPurchaseAvatar: (id) => controller.purchaseAvatar(id),
      })
    );
    expect(lockedLuffyInspectHtml).toContain('data-testid="avatar-purchase-btn"');
    expect(lockedLuffyInspectHtml).toContain('FALTAN 300 FRAGMENTOS');
    expect(lockedLuffyInspectHtml).toContain('data-testid="avatar-insufficient-notice"');
    expect(lockedLuffyInspectHtml).not.toContain('data-testid="avatar-equip-btn"');
    // Demo animation remains enabled even while locked (rendered directly on Anime Tower)!
    expect(lockedLuffyInspectHtml).toContain('data-testid="avatar-demo-btn"');
    expect(lockedLuffyInspectHtml).toContain('data-testid="avatar-store-anime-tower-scene"');
    expect(lockedLuffyInspectHtml).toContain('data-tower-id="anime-tower"');

    // Rejects equipping locked avatar in guest controller
    const lockedEquipAttempt = await controller.selectActiveAvatar(PILOT_AVATAR_ID);
    expect(lockedEquipAttempt.ok).toBe(false);
    expect(lockedEquipAttempt.activeAvatarId).toBe(DEFAULT_AVATAR_ID);

    // Earn 300 Fragmentos via 3 classic first clears (100 each)
    const topics = ['one-piece', 'naruto', 'dragon-ball'] as const;
    for (let i = 0; i < topics.length; i += 1) {
      const r = await controller.recordSoloMatch(
        buildSampleSummary({ topicId: topics[i], topicName: topics[i] }),
        `guest_clear_${i + 1}_12345`
      );
      expect(r.ok).toBe(true);
      expect(r.grantedFragments).toBe(100);
    }

    const readySnap = controller.getSnapshot();
    expect(readySnap.balance).toBe(300);

    // Now Luffy is affordable ("DISPONIBLE PARA COMPRAR" + "DESBLOQUEAR POR 300 FRAGMENTOS")
    const affordableHtml = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: PILOT_AVATAR_ID,
        onSelectAvatar: (id) => controller.selectActiveAvatar(id),
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        economyMode: readySnap.mode,
        balance: readySnap.balance,
        unlockedAvatarIds: readySnap.unlockedAvatarIds,
        onPurchaseAvatar: (id) => controller.purchaseAvatar(id),
      })
    );
    expect(affordableHtml).toContain('DISPONIBLE PARA COMPRAR');
    expect(affordableHtml).toContain('DESBLOQUEAR POR 300 FRAGMENTOS');

    // Purchase Luffy and verify duplicate prevention + equip
    const purchaseRes = await controller.purchaseAvatar(PILOT_AVATAR_ID);
    expect(purchaseRes.ok).toBe(true);
    expect(purchaseRes.pricePaid).toBe(300);
    expect(purchaseRes.balanceAfter).toBe(0);

    const dupPurchase = await controller.purchaseAvatar(PILOT_AVATAR_ID);
    expect(dupPurchase.ok).toBe(false);
    expect(dupPurchase.code).toBe('ALREADY_OWNED');
    expect(controller.getSnapshot().balance).toBe(0);

    const equipRes = await controller.selectActiveAvatar(PILOT_AVATAR_ID);
    expect(equipRes.ok).toBe(true);
    expect(controller.getSnapshot().activeAvatarId).toBe(PILOT_AVATAR_ID);

    // Inventory tab now lists 2 unlocked avatars and History tab shows match rewards + purchase
    const unlockedSnap = controller.getSnapshot();
    const inventoryHtml = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: unlockedSnap.activeAvatarId,
        onSelectAvatar: (id) => controller.selectActiveAvatar(id),
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        economyMode: unlockedSnap.mode,
        balance: unlockedSnap.balance,
        unlockedAvatarIds: unlockedSnap.unlockedAvatarIds,
        transactions: unlockedSnap.transactions,
        initialTab: 'inventory',
      })
    );
    expect(inventoryHtml).toContain('INVENTARIO (2)');
    expect(inventoryHtml).toContain(`data-testid="avatar-card-${PILOT_AVATAR_ID}"`);
    expect(inventoryHtml).toContain('EQUIPADO EN PARTIDAS');

    const historyHtml = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: unlockedSnap.activeAvatarId,
        onSelectAvatar: (id) => controller.selectActiveAvatar(id),
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        economyMode: unlockedSnap.mode,
        balance: unlockedSnap.balance,
        unlockedAvatarIds: unlockedSnap.unlockedAvatarIds,
        transactions: unlockedSnap.transactions,
        initialTab: 'history',
      })
    );
    expect(historyHtml).toContain('data-testid="avatar-history-panel"');
    expect(historyHtml).toContain('COMPRA DE AVATAR');
    expect(historyHtml).toContain('-300');
    expect(historyHtml).toContain('RECOMPENSA DE PARTIDA');
    expect(historyHtml).toContain('+100');
  });

  it('2. Registered account end-to-end flow with PostgreSQL: rewards, insufficient funds, purchase, duplicate prevention, equip, locked rejection, history pagination, and session isolation', async () => {
    const guestStorage = new MemoryStorage();

    // Seed guest with 100 local fragments first to verify zero contamination into Account A
    const guestController = new PlayerEconomyController({
      storage: guestStorage,
      mirrorGuestAvatarSelection: false,
    });
    await guestController.recordSoloMatch(
      buildSampleSummary({ topicId: 'naruto', topicName: 'Naruto' }),
      'guest_isolated_100'
    );
    expect(guestController.getSnapshot().balance).toBe(100);

    // Register Account A
    const agentA = new CookieAgent(baseUrl);
    const regA = await agentA.request<{
      player: { id: string; username: string };
    }>('POST', '/api/auth/register', {
      username: 'lote4_player_a',
      password: 'Password123!',
    });
    expect(regA.ok).toBe(true);
    const sessionA = makeAccountSession(regA.data!.player.id, 'lote4_player_a');

    // Connect controller to Account A via real HTTP adapter
    const accountController = new PlayerEconomyController({
      storage: guestStorage,
      mirrorGuestAvatarSelection: false,
      api: buildApiAdapterForAgent(agentA),
    });
    const syncedA0 = await accountController.syncWithSession(sessionA);
    expect(syncedA0.mode).toBe('account');
    expect(syncedA0.syncStatus).toBe('synced');
    expect(syncedA0.balance).toBe(0); // Guest 100 was NEVER transferred!
    expect(syncedA0.unlockedAvatarIds).toEqual([DEFAULT_AVATAR_ID]);

    // Locked equip rejected by backend (403 AVATAR_NOT_OWNED)
    const rejectedEquip = await accountController.selectActiveAvatar(PILOT_AVATAR_ID);
    expect(rejectedEquip.ok).toBe(false);
    expect(rejectedEquip.code).toBe('AVATAR_NOT_OWNED');

    // Insufficient funds purchase rejected by backend (400 INSUFFICIENT_FUNDS)
    const insufficientPurchase =
      await accountController.purchaseAvatar(PILOT_AVATAR_ID);
    expect(insufficientPurchase.ok).toBe(false);
    expect(insufficientPurchase.code).toBe('INSUFFICIENT_FUNDS');
    expect(insufficientPurchase.missingFragments).toBe(300);

    // Earn 300 Fragmentos in PostgreSQL via 3 classic first clears
    const topics = ['one-piece', 'naruto', 'dragon-ball'] as const;
    for (let i = 0; i < topics.length; i += 1) {
      const r = await accountController.recordSoloMatch(
        buildSampleSummary({ topicId: topics[i], topicName: topics[i] }),
        `acctA_classic_${i + 1}_key`
      );
      expect(r.ok).toBe(true);
      expect(r.granted).toBe(true);
      expect(r.grantedFragments).toBe(100);
      expect(r.trustLevel).toBe('unverified_client');
    }

    // Replaying same match key returns idempotent duplicate without double credit
    const replayRes = await accountController.recordSoloMatch(
      buildSampleSummary({ topicId: 'one-piece', topicName: 'One Piece' }),
      'acctA_classic_1_key'
    );
    expect(replayRes.ok).toBe(true);
    expect(replayRes.duplicate).toBe(true);
    expect(accountController.getSnapshot().balance).toBe(300);

    // Purchase Luffy in PostgreSQL -> balance 0, unlocked includes Luffy
    const buyA = await accountController.purchaseAvatar(PILOT_AVATAR_ID);
    expect(buyA.ok).toBe(true);
    expect(buyA.pricePaid).toBe(300);
    expect(buyA.balanceAfter).toBe(0);

    // Duplicate purchase returns 409 ALREADY_OWNED without double debit
    const dupBuyA = await accountController.purchaseAvatar(PILOT_AVATAR_ID);
    expect(dupBuyA.ok).toBe(false);
    expect(dupBuyA.duplicate).toBe(true);
    expect(dupBuyA.code).toBe('ALREADY_OWNED');
    expect(accountController.getSnapshot().balance).toBe(0);

    // Equip Luffy in PostgreSQL
    const equipA = await accountController.selectActiveAvatar(PILOT_AVATAR_ID);
    expect(equipA.ok).toBe(true);
    expect(accountController.getSnapshot().activeAvatarId).toBe(PILOT_AVATAR_ID);

    // Paginated transaction history API works cleanly
    const page1 = await accountController.loadTransactions({ limit: 2, offset: 0 });
    expect(page1.ok).toBe(true);
    expect(page1.items.length).toBe(2);
    expect(page1.total).toBe(4); // 3 match rewards + 1 avatar purchase
    const page2 = await accountController.loadTransactions({ limit: 2, offset: 2 });
    expect(page2.ok).toBe(true);
    expect(page2.items.length).toBe(2);

    // Render store in Account A synced state
    const snapA = accountController.getSnapshot();
    const acctStoreHtml = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: snapA.activeAvatarId,
        onSelectAvatar: (id) => accountController.selectActiveAvatar(id),
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        economyMode: snapA.mode,
        balance: snapA.balance,
        syncStatus: snapA.syncStatus,
        unlockedAvatarIds: snapA.unlockedAvatarIds,
        transactions: snapA.transactions,
      })
    );
    expect(acctStoreHtml).toContain('CUENTA SINCRONIZADA');
    expect(acctStoreHtml).toContain('INVENTARIO (2)');
    expect(acctStoreHtml).toContain('EQUIPADO EN PARTIDAS');
    expect(acctStoreHtml).toContain('data-testid="store-account-notice"');

    // Logout restores Guest (100 local fragments, classic only) with zero Account A contamination
    const afterLogout = await accountController.syncWithSession(GUEST_SESSION);
    expect(afterLogout.mode).toBe('guest');
    expect(afterLogout.balance).toBe(100);
    expect(afterLogout.unlockedAvatarIds).toEqual([DEFAULT_AVATAR_ID]);
    expect(afterLogout.activeAvatarId).toBe(DEFAULT_AVATAR_ID);

    // Switch to brand-new Account B -> 0 fragments, classic only (zero leak from Account A or Guest)
    const agentB = new CookieAgent(baseUrl);
    const regB = await agentB.request<{
      player: { id: string; username: string };
    }>('POST', '/api/auth/register', {
      username: 'lote4_player_b',
      password: 'Password123!',
    });
    expect(regB.ok).toBe(true);
    const sessionB = makeAccountSession(regB.data!.player.id, 'lote4_player_b');

    const controllerB = new PlayerEconomyController({
      storage: guestStorage,
      mirrorGuestAvatarSelection: false,
      api: buildApiAdapterForAgent(agentB),
    });
    const syncedB = await controllerB.syncWithSession(sessionB);
    expect(syncedB.mode).toBe('account');
    expect(syncedB.balance).toBe(0);
    expect(syncedB.unlockedAvatarIds).toEqual([DEFAULT_AVATAR_ID]);
    expect(syncedB.activeAvatarId).toBe(DEFAULT_AVATAR_ID);
  });

  it('3. Disabled PostgreSQL (503) surfaces honest sync errors in Store & Results and never fabricates rewards or purchases', async () => {
    const disabledAgent = new CookieAgent(disabledBaseUrl);
    const controller = new PlayerEconomyController({
      storage: new MemoryStorage(),
      mirrorGuestAvatarSelection: false,
      api: buildApiAdapterForAgent(disabledAgent),
    });

    const errorSnap = await controller.syncWithSession(
      makeAccountSession('player-503', 'offline_user')
    );
    expect(errorSnap.syncStatus).toBe('error');
    expect(errorSnap.balance).toBeNull();
    expect(errorSnap.syncErrorCode).toBe('DATABASE_UNAVAILABLE');

    const store503Html = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: PILOT_AVATAR_ID,
        onSelectAvatar: (id) => controller.selectActiveAvatar(id),
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        economyMode: errorSnap.mode,
        balance: errorSnap.balance,
        syncStatus: errorSnap.syncStatus,
        syncError: errorSnap.syncError,
        syncErrorCode: errorSnap.syncErrorCode,
        unlockedAvatarIds: errorSnap.unlockedAvatarIds,
        onPurchaseAvatar: (id) => controller.purchaseAvatar(id),
        onRefreshEconomy: () => controller.refresh(),
      })
    );
    expect(store503Html).toContain('data-testid="store-sync-error"');
    expect(store503Html).toContain('data-testid="store-retry-sync-btn"');
    expect(store503Html).toContain('NO DISPONIBLE');
    expect(store503Html).toContain('COMPRA NO DISPONIBLE');
    expect(store503Html).toContain('DATABASE_UNAVAILABLE');

    // Attempt solo match record against 503 DB -> fails honestly with zero fabricated reward
    const failedReward = await controller.recordSoloMatch(
      buildSampleSummary(),
      'match_503_outage_01'
    );
    expect(failedReward.ok).toBe(false);
    expect(failedReward.granted).toBe(false);
    expect(failedReward.grantedFragments).toBe(0);

    const results503Html = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: buildSampleSummary(),
        matchReward: failedReward,
        economyMode: 'account',
        currentBalance: null,
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(results503Html).toContain('data-testid="results-reward-error"');
    expect(results503Html).toContain('RECOMPENSA NO SINCRONIZADA');
    expect(results503Html).toContain('No se han acreditado fragmentos ficticios');
    expect(results503Html).not.toContain('data-testid="results-reward-granted"');
  });

  it('4. ResultsScreen renders Classic & Infinite rewards with breakdown, balance, guest vs account labels, zero-grant reasons, and non-duplicating idempotent duplicate state', () => {
    // Classic reward (Account)
    const classicReward: UnifiedMatchRewardResult = {
      ok: true,
      mode: 'account',
      granted: true,
      duplicate: false,
      grantedFragments: 100,
      rawFragments: 100,
      newBalance: 240,
      breakdown: [
        { code: 'match_completion', label: 'Partida finalizada', amount: 10 },
        { code: 'classic_floors', label: '7 pisos superados (×5)', amount: 35 },
        { code: 'classic_conquest', label: 'Torre conquistada', amount: 30 },
        {
          code: 'classic_first_topic_clear',
          label: 'Primera conquista en One Piece',
          amount: 25,
        },
      ],
      isNewInfiniteRecord: false,
      isFirstTopicClear: true,
      cappedByDailyLimit: false,
      trustLevel: 'unverified_client',
      transactionId: 'tx_classic_1',
    };

    const classicHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: buildSampleSummary({ gameMode: 'classic', completedTower: true }),
        matchReward: classicReward,
        economyMode: 'account',
        currentBalance: 240,
        onOpenAvatars: () => {},
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(classicHtml).toContain('data-testid="results-reward-granted"');
    expect(classicHtml).toContain(`+100 ${ECONOMY_CURRENCY_NAME.toUpperCase()}`);
    expect(classicHtml).toContain('TORRE CLÁSICA');
    expect(classicHtml).toContain('CUENTA SINCRONIZADA · PARTIDA INDIVIDUAL');
    expect(classicHtml).toContain('Primera conquista en One Piece');
    expect(classicHtml).toContain('SALDO ACTUAL:');
    expect(classicHtml).toContain('240');
    expect(classicHtml).toContain('data-testid="results-open-avatars-btn"');
    // Must NEVER label unverified_client rewards as server_verified / ranking-verified
    expect(classicHtml).not.toContain('server_verified');

    // Infinite reward (Guest with new personal record)
    const infiniteReward: UnifiedMatchRewardResult = {
      ok: true,
      mode: 'guest',
      granted: true,
      duplicate: false,
      grantedFragments: 74,
      rawFragments: 74,
      newBalance: 174,
      breakdown: [
        { code: 'match_completion', label: 'Partida finalizada', amount: 10 },
        { code: 'infinite_floors', label: '6 pisos superados (×4)', amount: 24 },
        {
          code: 'infinite_new_record',
          label: 'Nuevo récord personal (Piso 6)',
          amount: 40,
        },
      ],
      isNewInfiniteRecord: true,
      isFirstTopicClear: false,
      cappedByDailyLimit: false,
      trustLevel: 'guest_local',
      transactionId: 'tx_inf_1',
    };

    const infiniteHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: buildSampleSummary({
          gameMode: 'infinite',
          completedTower: false,
          isNewInfiniteRecord: true,
          correctCount: 6,
          maxLevelReached: 6,
        }),
        matchReward: infiniteReward,
        economyMode: 'guest',
        currentBalance: 174,
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(infiniteHtml).toContain(`+74 ${ECONOMY_CURRENCY_NAME.toUpperCase()}`);
    expect(infiniteHtml).toContain('MODO INFINITO');
    expect(infiniteHtml).toContain('MODO INVITADO · GUARDADO LOCAL');
    expect(infiniteHtml).toContain('Nuevo récord personal (Piso 6)');
    expect(infiniteHtml).toContain('174');

    // Idempotent duplicate response MUST NOT visually re-display "+100"
    const duplicateHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: buildSampleSummary(),
        matchReward: {
          ...classicReward,
          granted: false,
          duplicate: true,
          grantedFragments: 0,
        },
        economyMode: 'account',
        currentBalance: 240,
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(duplicateHtml).toContain('data-testid="results-reward-duplicate"');
    expect(duplicateHtml).toContain('RECOMPENSA YA ACREDITADA ANTERIORMENTE');
    expect(duplicateHtml).not.toContain('data-testid="results-reward-granted"');
    expect(duplicateHtml).not.toContain('+100');

    // Zero-grant valid reason (0 correct answers)
    const zeroHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: buildSampleSummary({
          completedTower: false,
          correctCount: 0,
          maxLevelReached: 0,
          totalScore: 0,
        }),
        matchReward: {
          ok: true,
          mode: 'guest',
          granted: false,
          duplicate: false,
          grantedFragments: 0,
          rawFragments: 0,
          newBalance: 50,
          breakdown: [],
          isNewInfiniteRecord: false,
          isFirstTopicClear: false,
          cappedByDailyLimit: false,
          trustLevel: 'guest_local',
          nonGrantReason: 'ZERO_CORRECT_ANSWERS',
          transactionId: null,
        },
        economyMode: 'guest',
        currentBalance: 50,
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(zeroHtml).toContain('data-testid="results-reward-zero"');
    expect(zeroHtml).toContain('Se requiere al menos 1 respuesta correcta');

    // Pending reward state
    const pendingHtml = renderToStaticMarkup(
      React.createElement(ResultsScreen, {
        summary: buildSampleSummary(),
        matchReward: null,
        matchRewardPending: true,
        economyMode: 'account',
        currentBalance: 140,
        onPlayAgain: () => {},
        onChangeTopic: () => {},
        onBackToMenu: () => {},
      })
    );
    expect(pendingHtml).toContain('data-testid="results-reward-pending"');
    expect(pendingHtml).toContain('SINCRONIZANDO RECOMPENSA CON POSTGRESQL');
  });

  it('5. Architecture, concurrency lock, empty history state, and responsive safeguards remain intact across App, AvatarStoreScreen, and ResultsScreen', () => {
    const appSrc = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const storeSrc = readFileSync(
      resolve(process.cwd(), 'src/components/AvatarStoreScreen.tsx'),
      'utf8'
    );
    const resultsSrc = readFileSync(
      resolve(process.cwd(), 'src/components/ResultsScreen.tsx'),
      'utf8'
    );

    // App.tsx reuses usePlayerEconomy & useAvatarSelection and clears matchRewardState on session change
    expect(appSrc).toContain('usePlayerEconomy(authSession)');
    expect(appSrc).toContain('useAvatarSelection({');
    expect(appSrc).toContain('.recordSoloMatch(finalSummary, idempotencyKey)');
    expect(appSrc).toContain('activeMatchRewardKeyRef');

    // AvatarStoreScreen reuses buildAvatarEconomyView, has synchronous double-click lock, never hardcodes avatar IDs
    expect(storeSrc).toContain('buildAvatarEconomyView');
    expect(storeSrc).toContain('actionLockRef.current');
    expect(storeSrc).toContain('min-h-[44px]');
    expect(storeSrc).toContain('tabular-nums');
    expect(storeSrc).toContain('grid-cols-1');
    expect(storeSrc).not.toContain("'luffy_strawhat'");
    expect(storeSrc).not.toContain('"luffy_strawhat"');

    // ResultsScreen never duplicates reward calculation formulas
    expect(resultsSrc).not.toContain('calculateSoloMatchReward');
    expect(resultsSrc).toContain('tabular-nums');
    expect(resultsSrc).toContain('min-h-[44px]');

    // Empty history state renders cleanly
    const emptyHistoryHtml = renderToStaticMarkup(
      React.createElement(AvatarStoreScreen, {
        activeAvatarId: DEFAULT_AVATAR_ID,
        onSelectAvatar: () => {},
        onBack: () => {},
        onOpenSettings: () => {},
        soundEnabled: true,
        onToggleSound: () => {},
        initialTab: 'history',
        transactions: [] as UnifiedEconomyTransaction[],
      })
    );
    expect(emptyHistoryHtml).toContain('data-testid="history-empty-state"');
    expect(emptyHistoryHtml).toContain('SIN MOVIMIENTOS TODAVÍA');
  });
});
