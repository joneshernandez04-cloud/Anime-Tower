import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getGuestProgressionView } from '../src/game/guestProgressionStorage.ts';
import { createAnimeTowerServer } from '../src/server/createAppServer.ts';
import { EconomyRepository } from '../src/server/db/economyRepository.ts';
import { MatchRepository } from '../src/server/db/matchRepository.ts';
import { ProgressionRepository } from '../src/server/db/progressionRepository.ts';
import {
  createGoogleIdTokenVerifier,
  GoogleTokenVerificationError,
} from '../src/server/security/googleAuth.ts';
import {
  createMigratedTestDb,
  type PgliteTestDatabase,
} from './helpers/pgliteExecutor.ts';

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function signRs256Jwt(
  privateKey: crypto.KeyObject,
  kid: string,
  payload: Record<string, unknown>
): string {
  const headerB64 = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const signingInput = `${headerB64}.${payloadB64}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), privateKey);
  return `${signingInput}.${toBase64Url(signature)}`;
}

describe('Lote 2M — Verificador OIDC de Google (RS256, JWKS, audiencia, expiración y anti-replay)', () => {
  const TEST_CLIENT_ID = 'test-client-id-12345.apps.googleusercontent.com';
  const keyPair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicJwk = keyPair.publicKey.export({ format: 'jwk' }) as Record<
    string,
    unknown
  >;
  const KID = 'google-test-kid-1';

  const makeFetchMock = () => {
    return async () =>
      new Response(
        JSON.stringify({
          keys: [
            {
              ...publicJwk,
              kid: KID,
              alg: 'RS256',
              use: 'sig',
            },
          ],
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=300',
          },
        }
      );
  };

  it('valida firma RS256, emisor, audiencia, expiración y rechaza tokens expirados, manipulados, audiencia incorrecta o repetidos', async () => {
    let fakeNowMs = Date.parse('2026-12-05T16:00:00.000Z');
    const nowSec = () => Math.floor(fakeNowMs / 1000);

    const verifier = createGoogleIdTokenVerifier({
      clientId: TEST_CLIENT_ID,
      fetchImpl: makeFetchMock() as typeof fetch,
      nowMs: () => fakeNowMs,
    })!;

    expect(verifier).toBeTruthy();

    // 1. Token válido
    const validToken = signRs256Jwt(keyPair.privateKey, KID, {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'google-sub-001',
      email: 'Otaku@Example.com',
      email_verified: true,
      name: 'Otaku Hero',
      iat: nowSec(),
      exp: nowSec() + 3600,
      jti: 'jti-unique-1',
    });

    const verified = await verifier(validToken);
    expect(verified.sub).toBe('google-sub-001');
    expect(verified.emailNormalized).toBe('otaku@example.com');

    // 2. Anti-replay: reutilizar el mismo token debe fallar
    await expect(verifier(validToken)).rejects.toMatchObject({
      code: 'REPLAYED_GOOGLE_TOKEN',
    });

    // 3. Token expirado
    const expiredToken = signRs256Jwt(keyPair.privateKey, KID, {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'google-sub-001',
      email: 'otaku@example.com',
      email_verified: true,
      iat: nowSec() - 7200,
      exp: nowSec() - 120,
      jti: 'jti-expired-1',
    });
    await expect(verifier(expiredToken)).rejects.toMatchObject({
      code: 'EXPIRED_GOOGLE_TOKEN',
    });

    // 4. Audiencia incorrecta
    const wrongAudToken = signRs256Jwt(keyPair.privateKey, KID, {
      iss: 'https://accounts.google.com',
      aud: 'other-client-id.apps.googleusercontent.com',
      sub: 'google-sub-001',
      email: 'otaku@example.com',
      email_verified: true,
      iat: nowSec(),
      exp: nowSec() + 3600,
      jti: 'jti-wrong-aud',
    });
    await expect(verifier(wrongAudToken)).rejects.toMatchObject({
      code: 'INVALID_GOOGLE_AUDIENCE',
    });

    // 5. Firma manipulada
    const parts = validToken.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${toBase64Url('tampered-signature')}`;
    await expect(verifier(tampered)).rejects.toBeInstanceOf(
      GoogleTokenVerificationError
    );

    // 6. Email sin verificar
    const unverifiedEmailToken = signRs256Jwt(keyPair.privateKey, KID, {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      sub: 'google-sub-001',
      email: 'otaku@example.com',
      email_verified: false,
      iat: nowSec(),
      exp: nowSec() + 3600,
      jti: 'jti-unverified-email',
    });
    await expect(verifier(unverifiedEmailToken)).rejects.toMatchObject({
      code: 'UNVERIFIED_GOOGLE_EMAIL',
    });
  });
});

describe('Lote 2M — Coexistencia de métodos de acceso, vinculación segura, economía y progresión', () => {
  const TEST_CLIENT_ID = 'anime-tower-test.apps.googleusercontent.com';
  const keyPair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicJwk = keyPair.publicKey.export({ format: 'jwk' }) as Record<
    string,
    unknown
  >;
  const KID = 'google-test-kid-2';

  let db: PgliteTestDatabase;
  let baseUrl: string;
  let closeServer: () => Promise<void>;
  let economyRepo: EconomyRepository;
  let progressionRepo: ProgressionRepository;
  let matchRepo: MatchRepository;

  const nowSec = () => Math.floor(Date.now() / 1000);
  const makeToken = (overrides: Record<string, unknown>) =>
    signRs256Jwt(keyPair.privateKey, KID, {
      iss: 'https://accounts.google.com',
      aud: TEST_CLIENT_ID,
      email_verified: true,
      iat: nowSec(),
      exp: nowSec() + 3600,
      jti: crypto.randomUUID(),
      ...overrides,
    });

  beforeAll(async () => {
    db = await createMigratedTestDb();
    economyRepo = new EconomyRepository(db);
    progressionRepo = new ProgressionRepository(db, economyRepo);
    matchRepo = new MatchRepository(db, economyRepo, progressionRepo);

    const verifier = createGoogleIdTokenVerifier({
      clientId: TEST_CLIENT_ID,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            keys: [{ ...publicJwk, kid: KID, alg: 'RS256', use: 'sig' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch,
    })!;

    const server = createAnimeTowerServer({
      database: db,
      closeDatabaseOnShutdown: false,
      reconcileOrphanedRooms: false,
      googleClientId: TEST_CLIENT_ID,
      verifyGoogleIdToken: verifier,
      security: {
        isProduction: false,
        allowedOrigins: ['http://127.0.0.1'],
        rateLimits: {
          authRegister: { windowMs: 60_000, maxRequests: 100 },
          authLogin: { windowMs: 60_000, maxRequests: 100 },
        },
      },
    });

    await new Promise<void>((resolve) => {
      server.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    closeServer = () => server.close();
  });

  afterAll(async () => {
    await closeServer();
    await db.close();
  });

  it('1-4 & 10 & 12: registro e inicio de sesión tradicional + Google, recuperación de economía/misiones/logros y cierre de sesión', async () => {
    // Registro inicial con Google (caso 4)
    const googleCred1 = makeToken({
      sub: 'sub_luffy_google_01',
      email: 'luffy.pirate@example.com',
      name: 'Monkey D. Luffy',
    });

    const regGoogleRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ credential: googleCred1 }),
    });
    expect(regGoogleRes.status).toBe(201);
    const regCookie = (regGoogleRes.headers.get('set-cookie') ?? '').split(';')[0];
    expect(regCookie).toContain('anime_tower_session=');
    const regJson = (await regGoogleRes.json()) as {
      isNewAccount: boolean;
      player: { id: string; username: string; hasGoogleLinked: boolean; hasPassword: boolean };
    };
    expect(regJson.isNewAccount).toBe(true);
    expect(regJson.player.hasGoogleLinked).toBe(true);
    expect(regJson.player.hasPassword).toBe(false);

    // Registrar partida válida y reclamar misión para generar economía + logros en PostgreSQL
    const matchRes = await fetch(`${baseUrl}/api/matches/record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: regCookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        idempotencyKey: 'google_run_001',
        mode: 'classic',
        topicId: 'one-piece',
        score: 2100,
        correctCount: 7,
        failedCount: 0,
        maxLevelReached: 7,
        bestStreak: 7,
        completedTower: true,
        rank: 'Leyenda Otaku',
        playedAt: '2026-12-05T16:00:00.000Z',
        durationMs: 90000,
      }),
    });
    expect(matchRes.status).toBe(201);

    const claimRes = await fetch(
      `${baseUrl}/api/progression/missions/reach_floor_three/claim`,
      {
        method: 'POST',
        headers: { Cookie: regCookie, Origin: baseUrl },
      }
    );
    expect(claimRes.status).toBe(200);

    // Cierre de sesión y verificación de revocación (caso 12)
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: regCookie, Origin: baseUrl },
    });
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: regCookie },
    });
    const meLogoutJson = (await meAfterLogout.json()) as {
      authenticated: boolean;
      googleAuthEnabled: boolean;
      googleClientId: string;
    };
    expect(meLogoutJson.authenticated).toBe(false);
    expect(meLogoutJson.googleAuthEnabled).toBe(true);
    expect(meLogoutJson.googleClientId).toBe(TEST_CLIENT_ID);

    // Inicio de sesión posterior con Google (caso 3) y recuperación de progreso/economía (caso 10)
    const googleCred2 = makeToken({
      sub: 'sub_luffy_google_01',
      email: 'luffy.pirate@example.com',
      name: 'Monkey D. Luffy',
    });
    const loginGoogleRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ credential: googleCred2 }),
    });
    expect(loginGoogleRes.status).toBe(200);
    const loginCookie = (loginGoogleRes.headers.get('set-cookie') ?? '').split(';')[0];
    const loginJson = (await loginGoogleRes.json()) as {
      isNewAccount: boolean;
      player: { id: string };
    };
    expect(loginJson.isNewAccount).toBe(false);
    expect(loginJson.player.id).toBe(regJson.player.id);

    const econRes = await fetch(`${baseUrl}/api/economy/state`, {
      headers: { Cookie: loginCookie },
    });
    const econJson = (await econRes.json()) as { balance: number; unlockedAvatarIds: string[] };
    expect(econJson.balance).toBeGreaterThan(30);
    expect(econJson.unlockedAvatarIds).toContain('classic_climber');

    const progRes = await fetch(`${baseUrl}/api/progression/state`, {
      headers: { Cookie: loginCookie },
    });
    const progJson = (await progRes.json()) as {
      missions: Array<{ id: string; status: string }>;
      achievements: Array<{ id: string; unlocked: boolean }>;
    };
    expect(
      progJson.missions.find((m) => m.id === 'reach_floor_three')?.status
    ).toBe('claimed');
    expect(
      progJson.achievements.find((a) => a.id === 'experienced_climber')?.unlocked
    ).toBe(true);
  });

  it('1, 2, 7, 8, 9: registro/login tradicional (usuario o correo), rechazo de auto-vinculación, vinculación segura con contraseña y bloqueo de identidad duplicada', async () => {
    // Registro tradicional con correo y contraseña (caso 1)
    const tradReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        username: 'zoro_swordsman',
        displayName: 'Roronoa Zoro',
        email: 'zoro@example.com',
        password: 'SantoryuPassword123!',
      }),
    });
    expect(tradReg.status).toBe(201);
    const zoroCookie = (tradReg.headers.get('set-cookie') ?? '').split(';')[0];
    const zoroId = ((await tradReg.json()) as { player: { id: string } }).player.id;

    // Login tradicional usando el correo electrónico (caso 2)
    const tradLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        username: 'zoro@example.com',
        password: 'SantoryuPassword123!',
      }),
    });
    expect(tradLogin.status).toBe(200);

    // Intento de entrar directo con Google usando el mismo correo SIN vincular (caso 8):
    // NO debe auto-vincular ni crear cuenta duplicada
    const unlinkedGoogleRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        credential: makeToken({
          sub: 'sub_zoro_google_01',
          email: 'zoro@example.com',
          name: 'Zoro Google',
        }),
      }),
    });
    expect(unlinkedGoogleRes.status).toBe(409);
    const unlinkedJson = (await unlinkedGoogleRes.json()) as { code: string };
    expect(unlinkedJson.code).toBe('ACCOUNT_LINK_REQUIRED');

    // Vinculación con contraseña incorrecta -> 401 (caso 7)
    const badLink = await fetch(`${baseUrl}/api/auth/google/link`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: zoroCookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        credential: makeToken({
          sub: 'sub_zoro_google_01',
          email: 'zoro@example.com',
        }),
        currentPassword: 'WrongPassword!',
      }),
    });
    expect(badLink.status).toBe(401);

    // Vinculación segura demostrando control con contraseña correcta (caso 7)
    const goodLink = await fetch(`${baseUrl}/api/auth/google/link`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: zoroCookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        credential: makeToken({
          sub: 'sub_zoro_google_01',
          email: 'zoro@example.com',
        }),
        currentPassword: 'SantoryuPassword123!',
      }),
    });
    expect(goodLink.status).toBe(200);
    const goodLinkJson = (await goodLink.json()) as {
      ok: boolean;
      player: { id: string; hasGoogleLinked: boolean };
    };
    expect(goodLinkJson.ok).toBe(true);
    expect(goodLinkJson.player.hasGoogleLinked).toBe(true);

    // Ahora iniciar sesión con Google debe entrar en la MISMA cuenta de Zoro
    const googleAfterLink = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        credential: makeToken({
          sub: 'sub_zoro_google_01',
          email: 'zoro@example.com',
        }),
      }),
    });
    expect(googleAfterLink.status).toBe(200);
    const linkedLoginJson = (await googleAfterLink.json()) as {
      player: { id: string };
    };
    expect(linkedLoginJson.player.id).toBe(zoroId);

    // Otro jugador intenta vincular el MISMO sub de Google -> 409 (caso 9)
    const secondReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        username: 'sanji_cook',
        password: 'DiableJambePassword123!',
      }),
    });
    expect(secondReg.status).toBe(201);
    const sanjiCookie = (secondReg.headers.get('set-cookie') ?? '').split(';')[0];

    const hijackLink = await fetch(`${baseUrl}/api/auth/google/link`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sanjiCookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        credential: makeToken({
          sub: 'sub_zoro_google_01',
          email: 'zoro@example.com',
        }),
        currentPassword: 'DiableJambePassword123!',
      }),
    });
    expect(hijackLink.status).toBe(409);
    const hijackJson = (await hijackLink.json()) as { code: string };
    expect(hijackJson.code).toBe('GOOGLE_ALREADY_LINKED_TO_OTHER');
  });

  it('5 & 6 & 11: rechaza tokens inválidos/expirados/audiencia incorrecta en HTTP y mantiene operativo el modo invitado', async () => {
    const expiredRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        credential: makeToken({
          sub: 'sub_exp',
          email: 'exp@example.com',
          exp: nowSec() - 120,
        }),
      }),
    });
    expect(expiredRes.status).toBe(401);

    const wrongAudRes = await fetch(`${baseUrl}/api/auth/google`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({
        credential: makeToken({
          sub: 'sub_aud',
          email: 'aud@example.com',
          aud: 'wrong-client.apps.googleusercontent.com',
        }),
      }),
    });
    expect(wrongAudRes.status).toBe(401);

    // Modo invitado (caso 11) sigue operativo sin sesión ni PostgreSQL
    const guestMap = new Map<string, string>();
    const memStorage: Storage = {
      get length() {
        return guestMap.size;
      },
      clear: () => guestMap.clear(),
      getItem: (k) => guestMap.get(k) ?? null,
      key: (i) => Array.from(guestMap.keys())[i] ?? null,
      removeItem: (k) => {
        guestMap.delete(k);
      },
      setItem: (k, v) => {
        guestMap.set(k, v);
      },
    };
    const guestProg = getGuestProgressionView({ storage: memStorage });
    expect(guestProg.view.missions.length).toBe(8);
    expect(guestProg.view.achievements.length).toBe(8);
  });
});
