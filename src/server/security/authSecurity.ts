import crypto from 'node:crypto';
import type express from 'express';
import type http from 'node:http';
import { isValidAvatarId } from '../../game/avatarCatalog.ts';
import { ALL_TOPICS, getTopicById } from '../../game/catalog.ts';
import { validateMatchForReward } from '../../game/economyRules.ts';
import type { ValidationOutcome } from './validators.ts';
import { evaluateWsOrigin, normalizeOrigin } from './wsOriginPolicy.ts';

export const SESSION_COOKIE_NAME = 'anime_tower_session';
export const DEFAULT_SESSION_TTL_DAYS = 14;

const SCRYPT_KEYLEN = 64;
const SCRYPT_OPTIONS: crypto.ScryptOptions = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 32 * 1024 * 1024,
};

// Precomputed dummy salt/hash so failed logins for unknown usernames still perform
// a real scrypt derivation and avoid username-enumeration timing differences.
const DUMMY_SALT = '0123456789abcdef0123456789abcdef';
const DUMMY_HASH_HEX = crypto
  .scryptSync('anime-tower-dummy-password-guard', DUMMY_SALT, SCRYPT_KEYLEN, SCRYPT_OPTIONS)
  .toString('hex');

export interface PasswordHashResult {
  salt: string;
  hash: string;
}

export function hashPassword(password: string): Promise<PasswordHashResult> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, SCRYPT_OPTIONS, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve({
        salt,
        hash: derivedKey.toString('hex'),
      });
    });
  });
}

export function verifyPassword(
  password: string,
  salt: string,
  expectedHashHex: string
): Promise<boolean> {
  return new Promise((resolve) => {
    if (!salt || !expectedHashHex || expectedHashHex.length !== SCRYPT_KEYLEN * 2) {
      resolve(false);
      return;
    }
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, SCRYPT_OPTIONS, (err, derivedKey) => {
      if (err) {
        resolve(false);
        return;
      }
      try {
        const expectedBuf = Buffer.from(expectedHashHex, 'hex');
        if (expectedBuf.length !== derivedKey.length) {
          resolve(false);
          return;
        }
        resolve(crypto.timingSafeEqual(expectedBuf, derivedKey));
      } catch {
        resolve(false);
      }
    });
  });
}

export async function runDummyPasswordCheck(password: string): Promise<void> {
  await verifyPassword(password, DUMMY_SALT, DUMMY_HASH_HEX);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (typeof cookieHeader !== 'string' || !cookieHeader.trim()) {
    return result;
  }
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function extractSessionTokenFromRequest(
  req: http.IncomingMessage
): string | null {
  const cookies = parseCookies(req.headers.cookie);
  const raw = cookies[SESSION_COOKIE_NAME];
  if (!raw || raw.length < 20 || raw.length > 160) {
    return null;
  }
  return raw;
}

function isRequestHttps(req: express.Request, isProduction: boolean): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  const firstProto = (Array.isArray(proto) ? proto[0] : proto ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (firstProto === 'https') return true;
  return isProduction;
}

export function setSessionCookie(
  req: express.Request,
  res: express.Response,
  rawToken: string,
  ttlSeconds: number,
  isProduction: boolean
): void {
  const secureFlag = isRequestHttps(req, isProduction) ? '; Secure' : '';
  const maxAge = Math.max(60, Math.floor(ttlSeconds));
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secureFlag}`;
  res.setHeader('Set-Cookie', cookie);
}

export function clearSessionCookie(
  req: express.Request,
  res: express.Response,
  isProduction: boolean
): void {
  const secureFlag = isRequestHttps(req, isProduction) ? '; Secure' : '';
  const cookie = `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureFlag}`;
  res.setHeader('Set-Cookie', cookie);
}

/**
 * CSRF / Origin protection for cookie-authenticated or session-creating HTTP mutations.
 * Reuses Etapa 2's Origin allowlist policy so cross-site POST forms or third-party
 * origins cannot forge login, registration, match recording, or localStorage imports.
 */
export function createCsrfOriginMiddleware(
  allowedOrigins: Set<string>,
  options: { isProduction: boolean }
): express.RequestHandler {
  return (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }

    const rawOrigin = req.headers.origin;
    const rawReferer = req.headers.referer;

    // If Origin header is present, evaluate strictly with Etapa 2 policy
    if (typeof rawOrigin === 'string' && rawOrigin.trim().length > 0) {
      const check = evaluateWsOrigin(req, allowedOrigins, {
        isProduction: options.isProduction,
        allowMissingOrigin: false,
      });
      if (!check.allowed) {
        res.status(403).json({
          error: 'Origen de solicitud no permitido.',
          code: 'CSRF_ORIGIN_REJECTED',
        });
        return;
      }
      next();
      return;
    }

    // Fallback check on Referer when Origin is absent
    if (typeof rawReferer === 'string' && rawReferer.trim().length > 0) {
      const refOrigin = normalizeOrigin(rawReferer);
      if (!refOrigin) {
        res.status(403).json({
          error: 'Cabecera Referer inválida.',
          code: 'CSRF_REFERER_REJECTED',
        });
        return;
      }
      const syntheticReq = {
        headers: {
          ...req.headers,
          origin: refOrigin,
        },
      } as http.IncomingMessage;
      const check = evaluateWsOrigin(syntheticReq, allowedOrigins, {
        isProduction: options.isProduction,
        allowMissingOrigin: false,
      });
      if (!check.allowed) {
        res.status(403).json({
          error: 'Origen Referer no permitido.',
          code: 'CSRF_REFERER_REJECTED',
        });
        return;
      }
      next();
      return;
    }

    // In production, if a session cookie is sent on a state-changing request without
    // Origin or Referer, reject to defend against stripped-origin CSRF vectors.
    if (options.isProduction && extractSessionTokenFromRequest(req)) {
      res.status(403).json({
        error: 'Se requiere cabecera Origin válida para operaciones autenticadas.',
        code: 'CSRF_MISSING_ORIGIN',
      });
      return;
    }

    next();
  };
}

/* ============================================================================
   STRICT INPUT VALIDATORS FOR AUTH, MATCHES, MIGRATIONS & RANKINGS
   ============================================================================ */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasUnexpectedKey(obj: Record<string, unknown>, allowed: Set<string>): boolean {
  return Object.keys(obj).some((k) => !allowed.has(k));
}

function cleanText(raw: string, maxLen: number): string {
  return raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

const USERNAME_REGEX = /^[a-zA-Z0-9_-]{3,24}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ValidatedUsernameUpdatePayload {
  username: string;
  usernameNormalized: string;
}

export function validateUsernameUpdatePayload(
  body: unknown
): ValidationOutcome<ValidatedUsernameUpdatePayload> {
  if (!isPlainObject(body)) {
    return { ok: false, status: 400, code: 'INVALID_BODY', error: 'Cuerpo JSON inválido.' };
  }
  if (hasUnexpectedKey(body, new Set(['username']))) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La solicitud contiene campos no permitidos.',
    };
  }
  if (typeof body.username !== 'string' || !USERNAME_REGEX.test(body.username.trim())) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_USERNAME',
      error: 'El usuario debe tener entre 3 y 24 caracteres (letras, números, _ o -).',
    };
  }
  const username = body.username.trim();
  return {
    ok: true,
    value: {
      username,
      usernameNormalized: username.toLowerCase(),
    },
  };
}

export interface ValidatedRegisterPayload {
  username: string;
  usernameNormalized: string;
  displayName: string;
  email: string | null;
  emailNormalized: string | null;
  password: string;
}

export function validateRegisterPayload(
  body: unknown
): ValidationOutcome<ValidatedRegisterPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, status: 400, code: 'INVALID_BODY', error: 'Cuerpo JSON inválido.' };
  }
  if (hasUnexpectedKey(body, new Set(['username', 'displayName', 'email', 'password']))) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La solicitud contiene campos no permitidos.',
    };
  }
  if (typeof body.username !== 'string' || !USERNAME_REGEX.test(body.username.trim())) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_USERNAME',
      error: 'El usuario debe tener entre 3 y 24 caracteres (letras, números, _ o -).',
    };
  }
  let email: string | null = null;
  let emailNormalized: string | null = null;
  if (body.email !== undefined && body.email !== null && String(body.email).trim() !== '') {
    if (typeof body.email !== 'string') {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_EMAIL',
        error: 'El correo electrónico no tiene un formato válido.',
      };
    }
    const trimmedEmail = body.email.trim();
    if (trimmedEmail.length > 120 || !EMAIL_REGEX.test(trimmedEmail)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_EMAIL',
        error: 'El correo electrónico no tiene un formato válido.',
      };
    }
    email = trimmedEmail;
    emailNormalized = trimmedEmail.toLowerCase();
  }
  if (
    typeof body.password !== 'string' ||
    body.password.length < 8 ||
    body.password.length > 128
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PASSWORD',
      error: 'La contraseña debe tener entre 8 y 128 caracteres.',
    };
  }
  const username = body.username.trim();
  let displayName = username;
  if (body.displayName !== undefined) {
    if (typeof body.displayName !== 'string' || body.displayName.length > 40) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_DISPLAY_NAME',
        error: 'Nombre visible inválido.',
      };
    }
    const cleaned = cleanText(body.displayName, 24);
    if (cleaned.length < 2) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_DISPLAY_NAME',
        error: 'El nombre visible debe tener al menos 2 caracteres.',
      };
    }
    displayName = cleaned;
  }

  return {
    ok: true,
    value: {
      username,
      usernameNormalized: username.toLowerCase(),
      displayName,
      email,
      emailNormalized,
      password: body.password,
    },
  };
}

export interface ValidatedLoginPayload {
  usernameNormalized: string;
  password: string;
}

export function validateLoginPayload(
  body: unknown
): ValidationOutcome<ValidatedLoginPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, status: 400, code: 'INVALID_BODY', error: 'Cuerpo JSON inválido.' };
  }
  if (hasUnexpectedKey(body, new Set(['username', 'password']))) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La solicitud contiene campos no permitidos.',
    };
  }
  const identifier = typeof body.username === 'string' ? body.username.trim() : '';
  const isEmailIdentifier = identifier.includes('@') && EMAIL_REGEX.test(identifier) && identifier.length <= 120;
  const isUsernameIdentifier = identifier.length >= 3 && identifier.length <= 24;
  if (!isUsernameIdentifier && !isEmailIdentifier) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CREDENTIALS',
      error: 'Usuario o contraseña inválidos.',
    };
  }
  if (
    typeof body.password !== 'string' ||
    body.password.length < 1 ||
    body.password.length > 128
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CREDENTIALS',
      error: 'Usuario o contraseña inválidos.',
    };
  }

  return {
    ok: true,
    value: {
      usernameNormalized: identifier.toLowerCase(),
      password: body.password,
    },
  };
}

export interface ValidatedGoogleAuthPayload {
  credential: string;
}

export function validateGoogleAuthPayload(
  body: unknown
): ValidationOutcome<ValidatedGoogleAuthPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, status: 400, code: 'INVALID_BODY', error: 'Cuerpo JSON inválido.' };
  }
  if (hasUnexpectedKey(body, new Set(['credential']))) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La solicitud contiene campos no permitidos.',
    };
  }
  const credential = typeof body.credential === 'string' ? body.credential.trim() : '';
  if (!credential || credential.length > 4096 || credential.split('.').length !== 3) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_GOOGLE_TOKEN',
      error: 'La credencial de Google no es válida.',
    };
  }
  return {
    ok: true,
    value: { credential },
  };
}

export interface ValidatedGoogleLinkPayload {
  credential: string;
  currentPassword?: string;
}

export function validateGoogleLinkPayload(
  body: unknown
): ValidationOutcome<ValidatedGoogleLinkPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, status: 400, code: 'INVALID_BODY', error: 'Cuerpo JSON inválido.' };
  }
  if (hasUnexpectedKey(body, new Set(['credential', 'currentPassword']))) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La solicitud contiene campos no permitidos.',
    };
  }
  const credential = typeof body.credential === 'string' ? body.credential.trim() : '';
  if (!credential || credential.length > 4096 || credential.split('.').length !== 3) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_GOOGLE_TOKEN',
      error: 'La credencial de Google no es válida.',
    };
  }
  let currentPassword: string | undefined;
  if (body.currentPassword !== undefined) {
    if (
      typeof body.currentPassword !== 'string' ||
      body.currentPassword.length > 128
    ) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PASSWORD',
        error: 'Contraseña actual inválida.',
      };
    }
    currentPassword = body.currentPassword;
  }
  return {
    ok: true,
    value: {
      credential,
      ...(currentPassword !== undefined ? { currentPassword } : {}),
    },
  };
}

export interface ValidatedClientMatchPayload {
  idempotencyKey: string;
  mode: 'classic' | 'infinite' | 'versus' | 'survival';
  topicId: string;
  topicName: string;
  score: number;
  correctCount: number;
  failedCount: number;
  maxLevelReached: number;
  bestStreak: number;
  completedTower: boolean;
  rank: string;
  playedAt: string;
  durationMs: number;
}

const VALID_CLIENT_MATCH_MODES = new Set(['classic', 'infinite']);
const SERVER_VERIFIED_ONLY_MODES = new Set(['versus', 'survival']);

export function validateClientMatchPayload(
  body: unknown
): ValidationOutcome<ValidatedClientMatchPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, status: 400, code: 'INVALID_BODY', error: 'Cuerpo JSON inválido.' };
  }
  const allowed = new Set([
    'idempotencyKey',
    'mode',
    'topicId',
    'score',
    'correctCount',
    'failedCount',
    'maxLevelReached',
    'bestStreak',
    'completedTower',
    'rank',
    'playedAt',
    'durationMs',
  ]);
  if (hasUnexpectedKey(body, allowed)) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La solicitud de partida contiene campos no permitidos.',
    };
  }

  if (
    typeof body.idempotencyKey !== 'string' ||
    !/^[a-zA-Z0-9:_-]{8,96}$/.test(body.idempotencyKey.trim())
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_IDEMPOTENCY_KEY',
      error: 'Clave de idempotencia inválida.',
    };
  }
  if (typeof body.mode !== 'string') {
    return { ok: false, status: 400, code: 'INVALID_MODE', error: 'Modo de juego inválido.' };
  }
  if (SERVER_VERIFIED_ONLY_MODES.has(body.mode)) {
    return {
      ok: false,
      status: 400,
      code: 'MODE_NOT_ELIGIBLE',
      error: 'Los modos Versus y Supervivencia solo se registran de forma autoritativa en el servidor.',
    };
  }
  if (!VALID_CLIENT_MATCH_MODES.has(body.mode)) {
    return { ok: false, status: 400, code: 'INVALID_MODE', error: 'Modo de juego inválido.' };
  }
  if (typeof body.topicId !== 'string' || body.topicId.length > 64) {
    return { ok: false, status: 400, code: 'INVALID_TOPIC', error: 'Temática inválida.' };
  }
  const topic = getTopicById(body.topicId.trim());
  if (!topic) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_TOPIC',
      error: 'La temática no pertenece al catálogo oficial.',
    };
  }

  const score = body.score;
  const correctCount = body.correctCount;
  const failedCount = body.failedCount ?? 0;
  const maxLevelReached = body.maxLevelReached;
  const bestStreak = body.bestStreak ?? 0;
  const durationMs = body.durationMs ?? 0;

  const validInt = (val: unknown, min: number, max: number): val is number =>
    typeof val === 'number' && Number.isInteger(val) && val >= min && val <= max;

  if (!validInt(score, 0, 5_000_000)) {
    return { ok: false, status: 400, code: 'INVALID_SCORE', error: 'Puntuación fuera de rango.' };
  }
  if (!validInt(correctCount, 0, 500)) {
    return { ok: false, status: 400, code: 'INVALID_FIELD', error: 'correctCount fuera de rango.' };
  }
  if (!validInt(failedCount, 0, 500)) {
    return { ok: false, status: 400, code: 'INVALID_FIELD', error: 'failedCount fuera de rango.' };
  }
  if (!validInt(maxLevelReached, 0, 500)) {
    return { ok: false, status: 400, code: 'INVALID_FIELD', error: 'maxLevelReached fuera de rango.' };
  }
  if (!validInt(bestStreak, 0, 500)) {
    return { ok: false, status: 400, code: 'INVALID_FIELD', error: 'bestStreak fuera de rango.' };
  }
  if (!validInt(durationMs, 0, 86_400_000)) {
    return { ok: false, status: 400, code: 'INVALID_FIELD', error: 'durationMs fuera de rango.' };
  }
  if (typeof body.completedTower !== 'boolean') {
    return { ok: false, status: 400, code: 'INVALID_TYPE', error: 'completedTower debe ser booleano.' };
  }
  if (body.rank !== undefined && (typeof body.rank !== 'string' || body.rank.length > 48)) {
    return { ok: false, status: 400, code: 'INVALID_FIELD', error: 'rank inválido.' };
  }

  let playedAtIso = new Date().toISOString();
  if (body.playedAt !== undefined) {
    if (typeof body.playedAt !== 'string' || body.playedAt.length > 40) {
      return { ok: false, status: 400, code: 'INVALID_DATE', error: 'playedAt inválido.' };
    }
    const parsedTime = Date.parse(body.playedAt);
    if (!Number.isFinite(parsedTime)) {
      return { ok: false, status: 400, code: 'INVALID_DATE', error: 'playedAt no es una fecha válida.' };
    }
    playedAtIso = new Date(parsedTime).toISOString();
  }

  const trimmedKey = body.idempotencyKey.trim();
  const mode = body.mode as ValidatedClientMatchPayload['mode'];

  if (mode === 'classic' || mode === 'infinite') {
    const mathCheck = validateMatchForReward({
      matchKey: trimmedKey,
      mode,
      topicId: topic.id,
      score,
      correctCount,
      failedCount,
      maxLevelReached,
      bestStreak,
      completedTower: body.completedTower,
      playedAt: playedAtIso,
    });
    if (!mathCheck.ok) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_MATCH_PAYLOAD',
        error: mathCheck.error,
      };
    }
  }

  return {
    ok: true,
    value: {
      idempotencyKey: trimmedKey,
      mode,
      topicId: topic.id,
      topicName: topic.name,
      score,
      correctCount,
      failedCount,
      maxLevelReached,
      bestStreak,
      completedTower: body.completedTower,
      rank: typeof body.rank === 'string' ? cleanText(body.rank, 40) : '',
      playedAt: playedAtIso,
      durationMs,
    },
  };
}

export interface ValidatedLocalMigrationTopicStat {
  topicId: string;
  topicName: string;
  plays: number;
  completions: number;
  bestScore: number;
}

export interface ValidatedLocalMigrationRecentMatch {
  gameMode: 'classic' | 'infinite';
  topicId: string;
  topicName: string;
  score: number;
  correctCount: number;
  maxLevelReached: number;
  rank: string;
  completedTower: boolean;
  playedAt: string;
}

export interface ValidatedLocalMigrationPayload {
  sourceVersion: string;
  fingerprintSeed: string;
  stats: {
    gamesPlayed: number;
    gamesCompleted: number;
    bestScore: number;
    totalScoreAccumulated: number;
    totalQuestionsAnswered: number;
    totalQuestionsCorrect: number;
    bestStreak: number;
    maxLevelRecord: number;
    infiniteGamesPlayed: number;
    infiniteBestFloor: number;
    infiniteBestScore: number;
    infiniteTotalFloorsCleared: number;
    topicStats: ValidatedLocalMigrationTopicStat[];
    recentMatches: ValidatedLocalMigrationRecentMatch[];
  };
}

export function validateLocalMigrationPayload(
  body: unknown
): ValidationOutcome<ValidatedLocalMigrationPayload> {
  if (!isPlainObject(body)) {
    return { ok: false, status: 400, code: 'INVALID_BODY', error: 'Cuerpo JSON inválido.' };
  }
  if (hasUnexpectedKey(body, new Set(['sourceVersion', 'fingerprintSeed', 'stats']))) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La solicitud de migración contiene campos no permitidos.',
    };
  }

  const sourceVersion =
    typeof body.sourceVersion === 'string' && body.sourceVersion.trim().length > 0
      ? cleanText(body.sourceVersion, 32)
      : 'v1';

  const fingerprintSeed =
    typeof body.fingerprintSeed === 'string' &&
    /^[a-zA-Z0-9:_-]{6,120}$/.test(body.fingerprintSeed.trim())
      ? body.fingerprintSeed.trim()
      : '';

  if (!isPlainObject(body.stats)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_MIGRATION_DATA',
      error: 'Los datos locales de estadísticas están incompletos o corruptos.',
    };
  }

  const s = body.stats;
  const nonNegInt = (val: unknown, max: number): number | null => {
    if (val === undefined) return 0;
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > max) {
      return null;
    }
    return Math.floor(val);
  };

  const gamesPlayed = nonNegInt(s.gamesPlayed, 100_000);
  const gamesCompleted = nonNegInt(s.gamesCompleted, 100_000);
  const bestScore = nonNegInt(s.bestScore, 5_000_000);
  const totalScoreAccumulated = nonNegInt(s.totalScoreAccumulated, 500_000_000);
  const totalQuestionsAnswered = nonNegInt(s.totalQuestionsAnswered, 2_000_000);
  const totalQuestionsCorrect = nonNegInt(s.totalQuestionsCorrect, 2_000_000);
  const bestStreak = nonNegInt(s.bestStreak, 500);
  const maxLevelRecord = nonNegInt(s.maxLevelRecord, 7);
  const infiniteGamesPlayed = nonNegInt(s.infiniteGamesPlayed, 100_000);
  const infiniteBestFloor = nonNegInt(s.infiniteBestFloor, 500);
  const infiniteBestScore = nonNegInt(s.infiniteBestScore, 5_000_000);
  const infiniteTotalFloorsCleared = nonNegInt(s.infiniteTotalFloorsCleared, 2_000_000);

  if (
    gamesPlayed === null ||
    gamesCompleted === null ||
    bestScore === null ||
    totalScoreAccumulated === null ||
    totalQuestionsAnswered === null ||
    totalQuestionsCorrect === null ||
    bestStreak === null ||
    maxLevelRecord === null ||
    infiniteGamesPlayed === null ||
    infiniteBestFloor === null ||
    infiniteBestScore === null ||
    infiniteTotalFloorsCleared === null
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_MIGRATION_DATA',
      error: 'Se detectaron valores numéricos corruptos o fuera de rango en los datos locales.',
    };
  }

  if (gamesCompleted > gamesPlayed || totalQuestionsCorrect > Math.max(totalQuestionsAnswered, totalQuestionsCorrect)) {
    return {
      ok: false,
      status: 400,
      code: 'INCONSISTENT_MIGRATION_DATA',
      error: 'Las estadísticas locales contienen contadores incoherentes.',
    };
  }

  const topicStats: ValidatedLocalMigrationTopicStat[] = [];
  if (s.topicStats !== undefined) {
    if (!isPlainObject(s.topicStats)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_MIGRATION_DATA',
        error: 'topicStats local inválido.',
      };
    }
    const entries = Object.entries(s.topicStats);
    if (entries.length > 80) {
      return {
        ok: false,
        status: 400,
        code: 'ARRAY_LIMIT_EXCEEDED',
        error: 'topicStats excede el número máximo permitido.',
      };
    }
    for (const [key, entry] of entries) {
      if (!isPlainObject(entry)) continue;
      const topic = getTopicById(key);
      if (!topic) continue;
      const plays = nonNegInt(entry.plays, 100_000);
      const completions = nonNegInt(entry.completions, 100_000);
      const tBestScore = nonNegInt(entry.bestScore, 5_000_000);
      if (plays === null || completions === null || tBestScore === null) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MIGRATION_DATA',
          error: 'Valores inválidos en topicStats local.',
        };
      }
      if (plays > 0 || tBestScore > 0) {
        topicStats.push({
          topicId: topic.id,
          topicName: topic.name,
          plays,
          completions: Math.min(completions, plays),
          bestScore: tBestScore,
        });
      }
    }
  }

  const recentMatches: ValidatedLocalMigrationRecentMatch[] = [];
  if (s.recentMatches !== undefined) {
    if (!Array.isArray(s.recentMatches)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_MIGRATION_DATA',
        error: 'recentMatches local debe ser un arreglo.',
      };
    }
    if (s.recentMatches.length > 25) {
      return {
        ok: false,
        status: 400,
        code: 'ARRAY_LIMIT_EXCEEDED',
        error: 'recentMatches excede el límite permitido.',
      };
    }
    for (const item of s.recentMatches) {
      if (!isPlainObject(item)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MIGRATION_DATA',
          error: 'Entrada corrupta en recentMatches.',
        };
      }
      const mode: 'classic' | 'infinite' =
        item.gameMode === 'infinite' ? 'infinite' : 'classic';
      const rawTopicId = typeof item.topicId === 'string' ? item.topicId.trim() : '';
      const rawTopicName =
        typeof item.topicName === 'string' ? cleanText(item.topicName, 80) : '';
      const catalogById = rawTopicId ? getTopicById(rawTopicId) : undefined;
      const catalogByName =
        !catalogById && rawTopicName
          ? ALL_TOPICS.find(
              (t) => t.name.toLowerCase() === rawTopicName.toLowerCase()
            )
          : undefined;
      const resolvedTopic = catalogById ?? catalogByName;
      const resolvedTopicId = resolvedTopic?.id ?? (rawTopicId || 'naruto');
      const resolvedTopicName = resolvedTopic?.name ?? (rawTopicName || 'Anime');

      const score = nonNegInt(item.score, 5_000_000);
      const correctCount = nonNegInt(item.correctCount, 500);
      const maxLevel = nonNegInt(item.maxLevelReached ?? item.correctCount, 500);
      if (score === null || correctCount === null || maxLevel === null) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_MIGRATION_DATA',
          error: 'Valores inválidos en recentMatches.',
        };
      }
      const parsedDate =
        typeof item.playedAt === 'string' && Number.isFinite(Date.parse(item.playedAt))
          ? new Date(Date.parse(item.playedAt)).toISOString()
          : new Date().toISOString();

      recentMatches.push({
        gameMode: mode,
        topicId: resolvedTopicId,
        topicName: resolvedTopicName,
        score,
        correctCount,
        maxLevelReached: maxLevel,
        rank: typeof item.rank === 'string' ? cleanText(item.rank, 40) : '',
        completedTower: Boolean(item.completedTower),
        playedAt: parsedDate,
      });
    }
  }

  return {
    ok: true,
    value: {
      sourceVersion,
      fingerprintSeed,
      stats: {
        gamesPlayed,
        gamesCompleted,
        bestScore,
        totalScoreAccumulated,
        totalQuestionsAnswered,
        totalQuestionsCorrect,
        bestStreak,
        maxLevelRecord,
        infiniteGamesPlayed,
        infiniteBestFloor,
        infiniteBestScore,
        infiniteTotalFloorsCleared,
        topicStats,
        recentMatches,
      },
    },
  };
}

/* ============================================================================
   STRICT INPUT VALIDATORS FOR ECONOMY & AVATAR ENDPOINTS (ETAPA 5 · FASE 3)
   Rejects extra/tampered fields (price, balance, playerId, reward, etc.).
   ============================================================================ */

const AVATAR_ID_REGEX = /^[a-z0-9_-]{2,48}$/;

export interface ValidatedAvatarIdPayload {
  avatarId: string;
}

export function validateAvatarIdPayload(
  body: unknown
): ValidationOutcome<ValidatedAvatarIdPayload> {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_BODY',
      error: 'Cuerpo JSON inválido.',
    };
  }

  if (hasUnexpectedKey(body, new Set(['avatarId']))) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_FIELD',
      error: 'La solicitud contiene campos no permitidos.',
    };
  }

  if (typeof body.avatarId !== 'string') {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_AVATAR_ID',
      error: 'Debes indicar un identificador de avatar válido.',
    };
  }

  const avatarId = body.avatarId.trim();
  if (!AVATAR_ID_REGEX.test(avatarId)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_AVATAR_ID',
      error: 'El formato de avatarId es inválido.',
    };
  }

  if (!isValidAvatarId(avatarId)) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_AVATAR',
      error: 'El avatar solicitado no existe en el catálogo oficial.',
    };
  }

  return {
    ok: true,
    value: { avatarId },
  };
}

function parseStrictQueryInt(
  raw: unknown,
  fallback: number,
  min: number,
  max: number
): { ok: true; value: number } | { ok: false } {
  if (raw === undefined) {
    return { ok: true, value: fallback };
  }
  if (typeof raw !== 'string') {
    return { ok: false };
  }
  const trimmed = raw.trim();
  if (!/^\d{1,6}$/.test(trimmed)) {
    return { ok: false };
  }
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < min || n > max) {
    return { ok: false };
  }
  return { ok: true, value: n };
}

export function validateEconomyStateQuery(
  query: Record<string, unknown>
): ValidationOutcome<{ recentTransactionsLimit: number }> {
  if (hasUnexpectedKey(query, new Set(['recentLimit']))) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_QUERY_PARAM',
      error: 'La consulta contiene parámetros no permitidos.',
    };
  }

  const parsedLimit = parseStrictQueryInt(query.recentLimit, 20, 1, 50);
  if (!parsedLimit.ok) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_QUERY_PARAM',
      error: 'El parámetro recentLimit debe ser un entero entre 1 y 50.',
    };
  }

  return {
    ok: true,
    value: { recentTransactionsLimit: parsedLimit.value },
  };
}

export function validateEconomyTransactionsQuery(
  query: Record<string, unknown>
): ValidationOutcome<{ limit: number; offset: number }> {
  if (hasUnexpectedKey(query, new Set(['limit', 'offset']))) {
    return {
      ok: false,
      status: 400,
      code: 'UNKNOWN_QUERY_PARAM',
      error: 'La consulta contiene parámetros no permitidos.',
    };
  }

  const parsedLimit = parseStrictQueryInt(query.limit, 25, 1, 50);
  if (!parsedLimit.ok) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_QUERY_PARAM',
      error: 'El parámetro limit debe ser un entero entre 1 y 50.',
    };
  }

  const parsedOffset = parseStrictQueryInt(query.offset, 0, 0, 2000);
  if (!parsedOffset.ok) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_QUERY_PARAM',
      error: 'El parámetro offset debe ser un entero entre 0 y 2000.',
    };
  }

  return {
    ok: true,
    value: { limit: parsedLimit.value, offset: parsedOffset.value },
  };
}

