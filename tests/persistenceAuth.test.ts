import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { createMigratedTestDb } from './helpers/pgliteExecutor.ts';

function extractCookieValue(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}

describe('Account authentication, scrypt sessions, CSRF & user isolation', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  async function startTestServer(options?: {
    isProduction?: boolean;
    authLoginMax?: number;
  }) {
    const db = await createMigratedTestDb();
    const server = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: true,
      security: {
        isProduction: options?.isProduction ?? false,
        rateLimits: {
          authLogin: {
            windowMs: 60_000,
            maxRequests: options?.authLoginMax ?? 20,
          },
          authRegister: { windowMs: 60_000, maxRequests: 20 },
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

  it('registers with scrypt, sets HttpOnly cookie, resolves /api/auth/me, and revokes on logout', async () => {
    const { db, baseUrl } = await startTestServer();

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'Kakashi_01',
        displayName: 'Kakashi Hatake',
        password: 'StrongPassword123!',
      }),
    });
    expect(regRes.status).toBe(201);
    const setCookie = regRes.headers.get('set-cookie');
    expect(setCookie).toContain('anime_tower_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    const regBody = await regRes.json();
    expect(regBody.authenticated).toBe(true);
    expect(regBody.player.username).toBe('Kakashi_01');
    expect(regBody.player.displayName).toBe('Kakashi Hatake');
    expect(regBody.player.password_hash).toBeUndefined();

    // Verify password is stored hashed with scrypt + unique salt (never plaintext)
    const dbUser = await db.query<{ password_hash: string; password_salt: string }>(
      `SELECT password_hash, password_salt FROM players WHERE username_normalized = 'kakashi_01'`
    );
    expect(dbUser.rows).toHaveLength(1);
    expect(dbUser.rows[0].password_hash).not.toContain('StrongPassword123!');
    expect(dbUser.rows[0].password_hash.length).toBe(128);
    expect(dbUser.rows[0].password_salt.length).toBe(32);

    const cookie = extractCookieValue(setCookie);

    // Duplicate registration (case-insensitive) fails cleanly with 409
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'kakashi_01',
        password: 'AnotherPassword123!',
      }),
    });
    expect(dupRes.status).toBe(409);

    // Session cookie authenticates /api/auth/me
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    expect(meRes.status).toBe(200);
    const me = await meRes.json();
    expect(me.authenticated).toBe(true);
    expect(me.player.username).toBe('Kakashi_01');

    // Logout revokes session in DB so replaying the old cookie fails
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(logoutRes.status).toBe(200);

    const afterLogoutMe = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    const afterLogoutBody = await afterLogoutMe.json();
    expect(afterLogoutBody.authenticated).toBe(false);
    expect(afterLogoutBody.player).toBeNull();

    // Valid login succeeds, invalid password fails with 401
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'kakashi_01',
        password: 'WrongPassword!',
      }),
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'KAKASHI_01',
        password: 'StrongPassword123!',
      }),
    });
    expect(goodLogin.status).toBe(200);
    expect(goodLogin.headers.get('set-cookie')).toContain('HttpOnly');
  });

  it('enforces CSRF Origin checks, production Secure cookies, and login rate limits', async () => {
    const { baseUrl } = await startTestServer({
      isProduction: true,
      authLoginMax: 2,
    });

    // Forged third-party Origin is blocked by CSRF guard
    const evilOriginRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil-phishing.example',
      },
      body: JSON.stringify({
        username: 'victim_01',
        password: 'StrongPassword123!',
      }),
    });
    expect(evilOriginRes.status).toBe(403);
    expect((await evilOriginRes.json()).code).toBe('CSRF_ORIGIN_REJECTED');

    // Allowed production origin succeeds and sets Secure cookie
    const okRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://anime-tower.onrender.com',
      },
      body: JSON.stringify({
        username: 'prod_player',
        password: 'StrongPassword123!',
      }),
    });
    expect(okRes.status).toBe(201);
    const prodCookie = okRes.headers.get('set-cookie');
    expect(prodCookie).toContain('Secure');
    expect(prodCookie).toContain('HttpOnly');

    // Cookie-authenticated mutation without Origin/Referer is blocked in production
    const missingOriginMutation = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: extractCookieValue(prodCookie),
      },
      body: JSON.stringify({}),
    });
    expect(missingOriginMutation.status).toBe(403);
    expect((await missingOriginMutation.json()).code).toBe('CSRF_MISSING_ORIGIN');

    // Rate limiting on login blocks brute-force bursts
    for (let i = 0; i < 2; i += 1) {
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://anime-tower.onrender.com',
        },
        body: JSON.stringify({ username: 'prod_player', password: 'wrong' }),
      });
    }
    const throttled = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://anime-tower.onrender.com',
      },
      body: JSON.stringify({ username: 'prod_player', password: 'wrong' }),
    });
    expect(throttled.status).toBe(429);
    expect((await throttled.json()).code).toBe('RATE_LIMITED');
  });

  it('enforces strict user isolation across stats, history, and idempotency keys', async () => {
    const { baseUrl } = await startTestServer();

    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'player_alpha', password: 'Password123!' }),
    });
    const cookieA = extractCookieValue(regA.headers.get('set-cookie'));

    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'player_beta', password: 'Password123!' }),
    });
    const cookieB = extractCookieValue(regB.headers.get('set-cookie'));

    // Unauthenticated request to profile stats/history is rejected
    expect((await fetch(`${baseUrl}/api/profile/stats`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/profile/history`)).status).toBe(401);

    // Player A records a match with key `shared_key_001`
    const recA = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        idempotencyKey: 'shared_key_001',
        mode: 'classic',
        topicId: 'naruto',
        score: 2100,
        correctCount: 7,
        failedCount: 0,
        maxLevelReached: 7,
        bestStreak: 7,
        completedTower: true,
        rank: 'Leyenda del Anime',
      }),
    });
    expect(recA.status).toBe(201);

    // Player B sees 0 matches in their own history (isolated from Player A)
    const histB = await fetch(`${baseUrl}/api/profile/history`, {
      headers: { Cookie: cookieB },
    });
    expect(histB.status).toBe(200);
    const histBJson = await histB.json();
    expect(histBJson.total).toBe(0);
    expect(histBJson.items).toEqual([]);

    // Player B cannot replay or hijack Player A's idempotencyKey
    const hijackB = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieB },
      body: JSON.stringify({
        idempotencyKey: 'shared_key_001',
        mode: 'classic',
        topicId: 'naruto',
        score: 2200,
        correctCount: 7,
        failedCount: 0,
        maxLevelReached: 7,
        bestStreak: 7,
        completedTower: true,
        rank: 'Leyenda',
      }),
    });
    expect(hijackB.status).toBe(409);
    expect((await hijackB.json()).code).toBe('IDEMPOTENCY_KEY_CONFLICT');
  });
});
