import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { getTheoreticalScoreBounds } from '../src/game/economyRules.ts';
import {
  GUEST_ECONOMY_STORAGE_KEY,
  loadGuestEconomyState,
  purchaseGuestAvatar,
  recordGuestMatchReward,
} from '../src/game/guestEconomyStorage.ts';
import type { GameSummary } from '../src/game/types.ts';
import { PlayerEconomyController } from '../src/hooks/usePlayerEconomy.ts';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { DisabledDatabase } from '../src/server/db/pool.ts';
import {
  fetchCloudEconomyState,
  fetchCloudEconomyTransactions,
  purchaseCloudAvatar,
  recordSinglePlayerMatchToCloud,
  setCloudActiveAvatar,
  type AuthSessionState,
} from '../src/services/persistenceApi.ts';
import { createMigratedTestDb } from './helpers/pgliteExecutor.ts';

function extractCookieValue(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public get length(): number {
    return this.map.size;
  }
  public clear(): void {
    this.map.clear();
  }
  public getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  public key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  public removeItem(key: string): void {
    this.map.delete(key);
  }
  public setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

function buildValidClassicBody(overrides: Record<string, unknown> = {}) {
  const correctCount =
    typeof overrides.correctCount === 'number' ? overrides.correctCount : 7;
  const failedCount =
    typeof overrides.failedCount === 'number'
      ? overrides.failedCount
      : 7 - correctCount;
  const bounds = getTheoreticalScoreBounds('classic', correctCount);
  return {
    idempotencyKey: `solo_${Math.random().toString(36).slice(2, 12)}_${Date.now()}`,
    mode: 'classic',
    topicId: 'one-piece',
    score: bounds.minScore,
    correctCount,
    failedCount,
    maxLevelReached: correctCount,
    bestStreak: correctCount,
    completedTower: correctCount === 7 && failedCount === 0,
    rank: 'Leyenda de la Torre',
    durationMs: 41_000,
    playedAt: '2026-06-20T12:00:00.000Z',
    ...overrides,
  };
}

function buildValidGameSummary(overrides: Partial<GameSummary> = {}): GameSummary {
  const bounds = getTheoreticalScoreBounds('classic', 7);
  return {
    gameMode: 'classic',
    topicId: 'one-piece',
    topicName: 'One Piece',
    topicMode: 'franchise',
    completedTower: true,
    maxLevelReached: 7,
    correctCount: 7,
    failedCount: 0,
    unreachedCount: 0,
    totalScore: bounds.minScore,
    totalTimeSeconds: 45,
    successRate: 100,
    bestStreak: 7,
    rank: 'Leyenda Otaku',
    outcomes: [],
    playedAt: '2026-06-20T12:00:00.000Z',
    ...overrides,
  };
}

describe('Economy REST API, Security & Client Synchronization (ETAPA 5 · FASE 3 · LOTE 3)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  async function startTestServer(options?: {
    isProduction?: boolean;
    disabledDb?: boolean;
    rateLimits?: {
      economyRead?: { windowMs: number; maxRequests: number };
      avatarPurchase?: { windowMs: number; maxRequests: number };
      avatarEquip?: { windowMs: number; maxRequests: number };
    };
  }) {
    const db = options?.disabledDb
      ? new DisabledDatabase()
      : await createMigratedTestDb();
    const server = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: true,
      security: {
        isProduction: options?.isProduction ?? false,
        rateLimits: {
          authRegister: { windowMs: 60_000, maxRequests: 30 },
          authLogin: { windowMs: 60_000, maxRequests: 30 },
          matchRecord: { windowMs: 60_000, maxRequests: 50 },
          ...(options?.rateLimits ?? {}),
        },
      },
    });
    cleanups.push(() => server.close());
    await new Promise<void>((resolve) =>
      server.httpServer.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.httpServer.address() as AddressInfo;
    return {
      db,
      baseUrl: `http://127.0.0.1:${port}`,
    };
  }

  async function registerUser(
    baseUrl: string,
    username: string,
    origin?: string
  ): Promise<{ cookie: string; playerId: string; username: string }> {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(origin ? { Origin: origin } : {}),
      },
      body: JSON.stringify({
        username,
        displayName: username,
        password: 'StrongPassword#2026',
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { player: { id: string; username: string } };
    return {
      cookie: extractCookieValue(res.headers.get('set-cookie')),
      playerId: body.player.id,
      username: body.player.username,
    };
  }

  it('rejects unauthenticated requests with 401 and sets Cache-Control: no-store on all economy routes', async () => {
    const { baseUrl } = await startTestServer();

    const stateRes = await fetch(`${baseUrl}/api/economy/state`);
    expect(stateRes.status).toBe(401);
    expect(stateRes.headers.get('cache-control')).toContain('no-store');
    expect((await stateRes.json()).code).toBe('UNAUTHENTICATED');

    const txRes = await fetch(`${baseUrl}/api/economy/transactions`);
    expect(txRes.status).toBe(401);
    expect(txRes.headers.get('cache-control')).toContain('no-store');
    expect((await txRes.json()).code).toBe('UNAUTHENTICATED');

    const buyRes = await fetch(`${baseUrl}/api/avatars/purchase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ avatarId: 'luffy_strawhat' }),
    });
    expect(buyRes.status).toBe(401);
    expect(buyRes.headers.get('cache-control')).toContain('no-store');
    expect((await buyRes.json()).code).toBe('UNAUTHENTICATED');

    const equipRes = await fetch(`${baseUrl}/api/avatars/active`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ avatarId: 'classic_climber' }),
    });
    expect(equipRes.status).toBe(401);
    expect(equipRes.headers.get('cache-control')).toContain('no-store');
    expect((await equipRes.json()).code).toBe('UNAUTHENTICATED');

    const matchRes = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildValidClassicBody()),
    });
    expect(matchRes.status).toBe(401);
    expect(matchRes.headers.get('cache-control')).toContain('no-store');
  });

  it('enforces CSRF Origin checks (403) and strict schema/extra-field rejection (400)', async () => {
    const { baseUrl } = await startTestServer({ isProduction: true });
    const allowedOrigin = 'https://anime-tower.onrender.com';
    const user = await registerUser(baseUrl, 'SecurityGuard', allowedOrigin);

    // 1. Third-party Origin rejected with 403 on purchase and equip
    const evilBuy = await fetch(`${baseUrl}/api/avatars/purchase`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: user.cookie,
        Origin: 'https://malicious.example',
      },
      body: JSON.stringify({ avatarId: 'luffy_strawhat' }),
    });
    expect(evilBuy.status).toBe(403);
    expect(evilBuy.headers.get('cache-control')).toContain('no-store');
    expect((await evilBuy.json()).code).toBe('CSRF_ORIGIN_REJECTED');

    const evilEquip = await fetch(`${baseUrl}/api/avatars/active`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: user.cookie,
        Origin: 'https://malicious.example',
      },
      body: JSON.stringify({ avatarId: 'classic_climber' }),
    });
    expect(evilEquip.status).toBe(403);
    expect((await evilEquip.json()).code).toBe('CSRF_ORIGIN_REJECTED');

    // 2. Missing Origin in production with session cookie rejected with 403
    const missingOriginBuy = await fetch(`${baseUrl}/api/avatars/purchase`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: user.cookie,
      },
      body: JSON.stringify({ avatarId: 'luffy_strawhat' }),
    });
    expect(missingOriginBuy.status).toBe(403);
    expect((await missingOriginBuy.json()).code).toBe('CSRF_MISSING_ORIGIN');

    // 3. Manipulated / extra fields rejected with 400 (client cannot inject price/balance/playerId/reward)
    const tamperedBuyPrice = await fetch(`${baseUrl}/api/avatars/purchase`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: user.cookie,
        Origin: allowedOrigin,
      },
      body: JSON.stringify({ avatarId: 'luffy_strawhat', price: 0 }),
    });
    expect(tamperedBuyPrice.status).toBe(400);
    expect((await tamperedBuyPrice.json()).code).toBe('UNKNOWN_FIELD');

    const tamperedEquipPlayer = await fetch(`${baseUrl}/api/avatars/active`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: user.cookie,
        Origin: allowedOrigin,
      },
      body: JSON.stringify({
        avatarId: 'classic_climber',
        playerId: 'other-player',
      }),
    });
    expect(tamperedEquipPlayer.status).toBe(400);
    expect((await tamperedEquipPlayer.json()).code).toBe('UNKNOWN_FIELD');

    const tamperedMatchReward = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: user.cookie,
        Origin: allowedOrigin,
      },
      body: JSON.stringify({
        ...buildValidClassicBody(),
        reward: 9999,
        trustLevel: 'server_verified',
      }),
    });
    expect(tamperedMatchReward.status).toBe(400);
    expect((await tamperedMatchReward.json()).code).toBe('UNKNOWN_FIELD');

    const unknownAvatarBuy = await fetch(`${baseUrl}/api/avatars/purchase`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: user.cookie,
        Origin: allowedOrigin,
      },
      body: JSON.stringify({ avatarId: 'not_in_catalog' }),
    });
    expect(unknownAvatarBuy.status).toBe(400);
    expect((await unknownAvatarBuy.json()).code).toBe('UNKNOWN_AVATAR');

    // Extra query parameter (`playerId`) on GET economy routes rejected with 400
    const badStateQuery = await fetch(
      `${baseUrl}/api/economy/state?playerId=someone_else`,
      { headers: { Cookie: user.cookie } }
    );
    expect(badStateQuery.status).toBe(400);
    expect((await badStateQuery.json()).code).toBe('UNKNOWN_QUERY_PARAM');

    const badTxQuery = await fetch(
      `${baseUrl}/api/economy/transactions?limit=999`,
      { headers: { Cookie: user.cookie } }
    );
    expect(badTxQuery.status).toBe(400);
    expect((await badTxQuery.json()).code).toBe('INVALID_QUERY_PARAM');
  });

  it('handles full match rewards, idempotency, unverified_client trust, avatar purchase/duplicate/equip, and strict account isolation', async () => {
    const { baseUrl } = await startTestServer();
    const userA = await registerUser(baseUrl, 'PirateKingA');
    const userB = await registerUser(baseUrl, 'NinjaRivalB');

    // 1. User A cannot equip locked luffy_strawhat -> 403 AVATAR_NOT_OWNED
    const lockedEquip = await fetch(`${baseUrl}/api/avatars/active`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ avatarId: 'luffy_strawhat' }),
    });
    expect(lockedEquip.status).toBe(403);
    expect((await lockedEquip.json()).code).toBe('AVATAR_NOT_OWNED');

    // 2. Earn 300 Fragmentos across 3 distinct first-clear Classic matches
    const matchKey1 = 'classic_idem_onepiece_01';
    const match1Body = buildValidClassicBody({
      idempotencyKey: matchKey1,
      topicId: 'one-piece',
    });

    const match1Res = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify(match1Body),
    });
    expect(match1Res.status).toBe(201);
    expect(match1Res.headers.get('cache-control')).toContain('no-store');
    const match1Json = await match1Res.json();
    expect(match1Json.verificationSource).toBe('unverified_client');
    expect(match1Json.duplicate).toBe(false);
    expect(match1Json.reward).toMatchObject({
      granted: true,
      duplicate: false,
      grantedFragments: 100,
      newBalance: 100,
      isFirstTopicClear: true,
      trustLevel: 'unverified_client',
    });
    expect(Array.isArray(match1Json.reward.breakdown)).toBe(true);
    expect(match1Json.reward.breakdown.length).toBeGreaterThanOrEqual(4);

    // 3. Replaying the exact same match idempotencyKey is idempotent (200, 0 extra fragments, still unverified_client)
    const replayRes = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify(match1Body),
    });
    expect(replayRes.status).toBe(200);
    const replayJson = await replayRes.json();
    expect(replayJson.duplicate).toBe(true);
    expect(replayJson.verificationSource).toBe('unverified_client');
    expect(replayJson.reward.duplicate).toBe(true);
    expect(replayJson.reward.granted).toBe(false);
    expect(replayJson.reward.grantedFragments).toBe(0);
    expect(replayJson.reward.newBalance).toBe(100);
    expect(replayJson.reward.trustLevel).toBe('unverified_client');

    // Earn 200 more Fragmentos (naruto + dragon-ball -> total 300)
    for (const topicId of ['naruto', 'dragon-ball']) {
      const r = await fetch(`${baseUrl}/api/matches/record`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
        body: JSON.stringify(buildValidClassicBody({ topicId })),
      });
      expect(r.status).toBe(201);
      const j = await r.json();
      expect(j.reward.grantedFragments).toBe(100);
      expect(j.reward.trustLevel).toBe('unverified_client');
    }

    // Competitive rankings MUST remain completely unpolluted by unverified_client matches
    const rankingsRes = await fetch(`${baseUrl}/api/rankings?scope=global`);
    expect(rankingsRes.status).toBe(200);
    const rankingsJson = await rankingsRes.json();
    expect(rankingsJson.entries).toEqual([]);
    expect(rankingsJson.verificationPolicy).toBe('server_verified_only');

    // 4. Purchase luffy_strawhat (300 Fragmentos) -> 201
    const buyRes = await fetch(`${baseUrl}/api/avatars/purchase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ avatarId: 'luffy_strawhat' }),
    });
    expect(buyRes.status).toBe(201);
    expect(buyRes.headers.get('cache-control')).toContain('no-store');
    const buyJson = await buyRes.json();
    expect(buyJson.ok).toBe(true);
    expect(buyJson.pricePaid).toBe(300);
    expect(buyJson.balanceAfter).toBe(0);
    expect(buyJson.unlockedAvatarIds).toEqual([
      'classic_climber',
      'luffy_strawhat',
    ]);

    // 5. Duplicate purchase -> 409 ALREADY_OWNED, duplicate: true, zero extra debit
    const dupBuyRes = await fetch(`${baseUrl}/api/avatars/purchase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ avatarId: 'luffy_strawhat' }),
    });
    expect(dupBuyRes.status).toBe(409);
    const dupBuyJson = await dupBuyRes.json();
    expect(dupBuyJson.ok).toBe(false);
    expect(dupBuyJson.duplicate).toBe(true);
    expect(dupBuyJson.code).toBe('ALREADY_OWNED');
    expect(dupBuyJson.balance).toBe(0);

    // 6. Equip luffy_strawhat -> 200
    const equipRes = await fetch(`${baseUrl}/api/avatars/active`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: userA.cookie },
      body: JSON.stringify({ avatarId: 'luffy_strawhat' }),
    });
    expect(equipRes.status).toBe(200);
    expect(await equipRes.json()).toEqual({
      ok: true,
      activeAvatarId: 'luffy_strawhat',
    });

    // 7. Verify GET /api/economy/state and GET /api/economy/transactions for User A
    const stateA = await fetch(`${baseUrl}/api/economy/state`, {
      headers: { Cookie: userA.cookie },
    });
    expect(stateA.status).toBe(200);
    expect(stateA.headers.get('cache-control')).toContain('no-store');
    const stateAJson = await stateA.json();
    expect(stateAJson.playerId).toBe(userA.playerId);
    expect(stateAJson.balance).toBe(0);
    expect(stateAJson.lifetimeEarned).toBe(300);
    expect(stateAJson.lifetimeSpent).toBe(300);
    expect(stateAJson.activeAvatarId).toBe('luffy_strawhat');
    expect(stateAJson.unlockedAvatarIds).toEqual([
      'classic_climber',
      'luffy_strawhat',
    ]);

    const txA = await fetch(
      `${baseUrl}/api/economy/transactions?limit=2&offset=0`,
      { headers: { Cookie: userA.cookie } }
    );
    expect(txA.status).toBe(200);
    const txAJson = await txA.json();
    expect(txAJson.total).toBe(4);
    expect(txAJson.items).toHaveLength(2);
    expect(txAJson.items[0].kind).toBe('avatar_purchase');
    expect(txAJson.items[0].delta).toBe(-300);

    // 8. Account Isolation: User B has 0 balance, 0 transactions, and gets 403 equipping luffy_strawhat
    const stateB = await fetch(`${baseUrl}/api/economy/state`, {
      headers: { Cookie: userB.cookie },
    });
    expect(stateB.status).toBe(200);
    const stateBJson = await stateB.json();
    expect(stateBJson.playerId).toBe(userB.playerId);
    expect(stateBJson.balance).toBe(0);
    expect(stateBJson.unlockedAvatarIds).toEqual(['classic_climber']);
    expect(stateBJson.activeAvatarId).toBe('classic_climber');
    expect(stateBJson.recentTransactions).toEqual([]);

    const txB = await fetch(`${baseUrl}/api/economy/transactions`, {
      headers: { Cookie: userB.cookie },
    });
    expect(txB.status).toBe(200);
    const txBJson = await txB.json();
    expect(txBJson.total).toBe(0);
    expect(txBJson.items).toEqual([]);

    const equipB = await fetch(`${baseUrl}/api/avatars/active`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: userB.cookie },
      body: JSON.stringify({ avatarId: 'luffy_strawhat' }),
    });
    expect(equipB.status).toBe(403);
    expect((await equipB.json()).code).toBe('AVATAR_NOT_OWNED');
  });

  it('returns 503 DATABASE_UNAVAILABLE when DisabledDatabase is active and enforces rate limits', async () => {
    const { baseUrl: disabledUrl } = await startTestServer({ disabledDb: true });

    const endpoints: Array<{ method: string; path: string; body?: object }> = [
      { method: 'GET', path: '/api/economy/state' },
      { method: 'GET', path: '/api/economy/transactions' },
      {
        method: 'POST',
        path: '/api/avatars/purchase',
        body: { avatarId: 'luffy_strawhat' },
      },
      {
        method: 'PUT',
        path: '/api/avatars/active',
        body: { avatarId: 'classic_climber' },
      },
      {
        method: 'POST',
        path: '/api/matches/record',
        body: buildValidClassicBody(),
      },
    ];

    for (const ep of endpoints) {
      const res = await fetch(`${disabledUrl}${ep.path}`, {
        method: ep.method,
        headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      expect(res.status).toBe(503);
      expect(res.headers.get('cache-control')).toContain('no-store');
      expect((await res.json()).code).toBe('DATABASE_UNAVAILABLE');
    }

    // Verify rate limiting returns 429 RATE_LIMITED with Cache-Control: no-store
    const { baseUrl: rlUrl } = await startTestServer({
      rateLimits: {
        avatarPurchase: { windowMs: 60_000, maxRequests: 2 },
      },
    });
    const user = await registerUser(rlUrl, 'RateLimitedBuyer');

    for (let i = 0; i < 2; i += 1) {
      const r = await fetch(`${rlUrl}/api/avatars/purchase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: user.cookie },
        body: JSON.stringify({ avatarId: 'luffy_strawhat' }),
      });
      expect(r.status).toBe(409); // insufficient funds
    }

    const third = await fetch(`${rlUrl}/api/avatars/purchase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: user.cookie },
      body: JSON.stringify({ avatarId: 'luffy_strawhat' }),
    });
    expect(third.status).toBe(429);
    expect(third.headers.get('cache-control')).toContain('no-store');
    expect((await third.json()).code).toBe('RATE_LIMITED');
  });

  it('synchronizes guest vs account economy cleanly on login, logout, match rewards, and 503 errors without leaking guest balance', async () => {
    const { baseUrl } = await startTestServer();
    const user = await registerUser(baseUrl, 'SyncClimber');

    // Prepare guest browser storage with 300 Fragmentos and unlocked Luffy (must NEVER be imported to account!)
    const guestStorage = new MemoryStorage();
    for (const topicId of ['one-piece', 'naruto', 'dragon-ball']) {
      recordGuestMatchReward(
        {
          matchKey: `guest_match_${topicId}_01`,
          mode: 'classic',
          topicId,
          score: getTheoreticalScoreBounds('classic', 7).minScore,
          correctCount: 7,
          failedCount: 0,
          maxLevelReached: 7,
          bestStreak: 7,
          completedTower: true,
        },
        { storage: guestStorage }
      );
    }
    const guestBuy = purchaseGuestAvatar('luffy_strawhat', {
      storage: guestStorage,
    });
    expect(guestBuy.ok).toBe(true);
    expect(loadGuestEconomyState(guestStorage).unlockedAvatarIds).toEqual([
      'classic_climber',
      'luffy_strawhat',
    ]);

    // Route persistenceApi calls against our live test server with user's HttpOnly cookie
    const originalFetch = globalThis.fetch;
    const activeCookie = { value: user.cookie };
    const patchedFetch: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const target = url.startsWith('/') ? `${baseUrl}${url}` : url;
      const headers = new Headers(init?.headers);
      if (activeCookie.value) {
        headers.set('Cookie', activeCookie.value);
      }
      return originalFetch(target, { ...init, headers });
    };
    globalThis.fetch = patchedFetch;
    cleanups.push(async () => {
      globalThis.fetch = originalFetch;
    });

    const controller = new PlayerEconomyController({
      storage: guestStorage,
      mirrorGuestAvatarSelection: false,
      api: {
        fetchCloudEconomyState,
        fetchCloudEconomyTransactions,
        purchaseCloudAvatar,
        setCloudActiveAvatar,
        recordSinglePlayerMatchToCloud,
      },
    });

    // 1. Starts in guest mode with guest localStorage state
    expect(controller.getSnapshot().mode).toBe('guest');
    expect(controller.getSnapshot().syncStatus).toBe('local');
    expect(controller.getSnapshot().unlockedAvatarIds).toEqual([
      'classic_climber',
      'luffy_strawhat',
    ]);

    // 2. Login switches to PostgreSQL account state: balance = 0, ONLY classic_climber (zero guest import!)
    const loggedInSession: AuthSessionState = {
      authenticated: true,
      mode: 'account',
      persistenceEnabled: true,
      player: {
        id: user.playerId,
        username: user.username,
        displayName: user.username,
        role: 'player',
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      },
    };

    const syncedSnap = await controller.syncWithSession(loggedInSession);
    expect(syncedSnap.mode).toBe('account');
    expect(syncedSnap.syncStatus).toBe('synced');
    expect(syncedSnap.balance).toBe(0);
    expect(syncedSnap.unlockedAvatarIds).toEqual(['classic_climber']);
    expect(syncedSnap.activeAvatarId).toBe('classic_climber');
    expect(syncedSnap.notice).toBeNull();

    // 3. Record a Classic solo match via persistenceApi -> updates cloud balance & keeps unverified_client
    const matchReward = await controller.recordSoloMatch(
      buildValidGameSummary({ topicId: 'one-piece', topicName: 'One Piece' }),
      'sync_solo_match_001'
    );
    expect(matchReward.ok).toBe(true);
    expect(matchReward.granted).toBe(true);
    expect(matchReward.grantedFragments).toBe(100);
    expect(matchReward.newBalance).toBe(100);
    expect(matchReward.trustLevel).toBe('unverified_client');
    expect(controller.getSnapshot().balance).toBe(100);
    expect(controller.getSnapshot().transactions).toHaveLength(1);
    expect(controller.getSnapshot().transactions[0].trustLevel).toBe(
      'unverified_client'
    );

    // 4. Logout wipes all account economy data in memory and restores guest localStorage cleanly
    activeCookie.value = '';
    const guestAfterLogout = await controller.syncWithSession({
      authenticated: false,
      mode: 'guest',
      persistenceEnabled: true,
      player: null,
    });
    expect(guestAfterLogout.mode).toBe('guest');
    expect(guestAfterLogout.playerId).toBeNull();
    expect(guestAfterLogout.syncStatus).toBe('local');
    expect(guestAfterLogout.balance).toBe(0); // guest spent their 300 on Luffy earlier
    expect(guestAfterLogout.unlockedAvatarIds).toEqual([
      'classic_climber',
      'luffy_strawhat',
    ]);
    expect(guestAfterLogout.lastMatchReward).toBeNull();
    expect(guestStorage.getItem(GUEST_ECONOMY_STORAGE_KEY)).toBeTruthy();

    // 5. When PostgreSQL is unavailable (503), controller surfaces honest error without simulating sync
    const { baseUrl: disabledUrl } = await startTestServer({ disabledDb: true });
    globalThis.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const target = url.startsWith('/') ? `${disabledUrl}${url}` : url;
      return originalFetch(target, init);
    };

    const errorSnap = await controller.syncWithSession(loggedInSession);
    expect(errorSnap.mode).toBe('account');
    expect(errorSnap.syncStatus).toBe('error');
    expect(errorSnap.syncErrorCode).toBe('DATABASE_UNAVAILABLE');
    expect(errorSnap.balance).toBeNull();
    expect(errorSnap.unlockedAvatarIds).toEqual(['classic_climber']);

    const failedBuy = await controller.purchaseAvatar('luffy_strawhat');
    expect(failedBuy.ok).toBe(false);
    expect(failedBuy.code).toBe('DATABASE_UNAVAILABLE');
    expect(controller.getSnapshot().unlockedAvatarIds).toEqual(['classic_climber']);

    const failedMatch = await controller.recordSoloMatch(
      buildValidGameSummary(),
      'sync_failed_match_503'
    );
    expect(failedMatch.ok).toBe(false);
    expect(failedMatch.granted).toBe(false);
    expect(failedMatch.grantedFragments).toBe(0);
    expect(failedMatch.errorCode).toBe('DATABASE_UNAVAILABLE');
  });
});
