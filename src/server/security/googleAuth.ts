import crypto from 'node:crypto';

/* ============================================================================
   ANIME TOWER — LOTE 2M
   Server-side Google Identity Services (OpenID Connect ID Token) verifier.
   - Verifies RS256 JWT signature against Google's public JWKS keys.
   - Validates `iss`, `aud`, `exp`, `nbf`, `sub`, and `email_verified === true`.
   - Enforces anti-replay protection using `jti` (or token SHA-256) until expiry.
   - Stores zero Google access/refresh tokens and requires no Client Secret.
   ============================================================================ */

export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const VALID_GOOGLE_ISSUERS = new Set([
  'accounts.google.com',
  'https://accounts.google.com',
]);
const CLOCK_SKEW_SECONDS = 60;
const DEFAULT_JWKS_TTL_MS = 5 * 60 * 1000;
const MAX_REPLAY_CACHE_SIZE = 5_000;

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailNormalized: string;
  emailVerified: true;
  name: string | null;
  jti: string;
  exp: number;
}

export class GoogleTokenVerificationError extends Error {
  public readonly code:
    | 'GOOGLE_AUTH_NOT_CONFIGURED'
    | 'INVALID_GOOGLE_TOKEN'
    | 'EXPIRED_GOOGLE_TOKEN'
    | 'INVALID_GOOGLE_AUDIENCE'
    | 'UNVERIFIED_GOOGLE_EMAIL'
    | 'REPLAYED_GOOGLE_TOKEN'
    | 'GOOGLE_VERIFICATION_UNAVAILABLE';
  public readonly statusCode: number;

  constructor(
    code: GoogleTokenVerificationError['code'],
    message: string,
    statusCode = 401
  ) {
    super(message);
    this.name = 'GoogleTokenVerificationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type GoogleIdTokenVerifier = (
  idToken: string
) => Promise<VerifiedGoogleIdentity>;

interface GoogleJwk {
  kid?: string;
  kty?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
}

interface JwksCacheEntry {
  keysByKid: Map<string, crypto.KeyObject>;
  expiresAtMs: number;
}

function decodeBase64UrlToBuffer(segment: string): Buffer {
  const padded = segment
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(segment.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64');
}

function parseJsonSegment<T>(segment: string): T | null {
  try {
    const raw = decodeBase64UrlToBuffer(segment).toString('utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as T;
  } catch {
    return null;
  }
}

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return DEFAULT_JWKS_TTL_MS;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return DEFAULT_JWKS_TTL_MS;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_JWKS_TTL_MS;
  return Math.min(60 * 60 * 1000, Math.max(30 * 1000, seconds * 1000));
}

export interface CreateGoogleVerifierOptions {
  clientId?: string | null;
  jwksUrl?: string;
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
}

/**
 * Builds a stateful, replay-protected Google OIDC ID token verifier.
 * Returns `null` when `clientId` is not configured.
 */
export function createGoogleIdTokenVerifier(
  options: CreateGoogleVerifierOptions
): GoogleIdTokenVerifier | null {
  const clientId = typeof options.clientId === 'string' ? options.clientId.trim() : '';
  if (!clientId) return null;

  const jwksUrl = options.jwksUrl ?? GOOGLE_JWKS_URL;
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowMsFn = options.nowMs ?? (() => Date.now());

  let jwksCache: JwksCacheEntry | null = null;
  const usedTokenExpirations = new Map<string, number>();

  const pruneReplayCache = (nowSec: number) => {
    for (const [key, expSec] of usedTokenExpirations.entries()) {
      if (expSec <= nowSec) {
        usedTokenExpirations.delete(key);
      }
    }
    if (usedTokenExpirations.size > MAX_REPLAY_CACHE_SIZE) {
      const overflow = usedTokenExpirations.size - MAX_REPLAY_CACHE_SIZE;
      let removed = 0;
      for (const key of usedTokenExpirations.keys()) {
        usedTokenExpirations.delete(key);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  };

  const loadJwks = async (forceRefresh = false): Promise<Map<string, crypto.KeyObject>> => {
    const now = nowMsFn();
    if (!forceRefresh && jwksCache && jwksCache.expiresAtMs > now) {
      return jwksCache.keysByKid;
    }

    let response: Response;
    try {
      response = await fetchImpl(jwksUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new GoogleTokenVerificationError(
        'GOOGLE_VERIFICATION_UNAVAILABLE',
        'No se pudo contactar con Google para verificar tu identidad.',
        503
      );
    }

    if (!response.ok) {
      throw new GoogleTokenVerificationError(
        'GOOGLE_VERIFICATION_UNAVAILABLE',
        'El servicio de verificación de Google no está disponible en este momento.',
        503
      );
    }

    const body = (await response.json().catch(() => null)) as {
      keys?: GoogleJwk[];
    } | null;

    if (!body || !Array.isArray(body.keys)) {
      throw new GoogleTokenVerificationError(
        'GOOGLE_VERIFICATION_UNAVAILABLE',
        'Respuesta de claves de Google inválida.',
        503
      );
    }

    const keysByKid = new Map<string, crypto.KeyObject>();
    for (const jwk of body.keys) {
      if (!jwk || typeof jwk.kid !== 'string' || jwk.kty !== 'RSA') continue;
      try {
        const keyObj = crypto.createPublicKey({
          key: jwk as unknown as crypto.JsonWebKey,
          format: 'jwk',
        });
        keysByKid.set(jwk.kid, keyObj);
      } catch {
        // Ignore malformed JWK entry
      }
    }

    jwksCache = {
      keysByKid,
      expiresAtMs: now + parseMaxAgeMs(response.headers.get('cache-control')),
    };

    return keysByKid;
  };

  return async (idToken: string): Promise<VerifiedGoogleIdentity> => {
    const trimmed = typeof idToken === 'string' ? idToken.trim() : '';
    const parts = trimmed.split('.');
    if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
      throw new GoogleTokenVerificationError(
        'INVALID_GOOGLE_TOKEN',
        'La credencial de Google es inválida.',
        401
      );
    }

    const [headerB64, payloadB64, signatureB64] = parts;
    const header = parseJsonSegment<{ alg?: unknown; kid?: unknown; typ?: unknown }>(
      headerB64
    );
    const payload = parseJsonSegment<{
      iss?: unknown;
      aud?: unknown;
      sub?: unknown;
      email?: unknown;
      email_verified?: unknown;
      name?: unknown;
      exp?: unknown;
      nbf?: unknown;
      iat?: unknown;
      jti?: unknown;
    }>(payloadB64);

    if (
      !header ||
      !payload ||
      header.alg !== 'RS256' ||
      typeof header.kid !== 'string' ||
      !header.kid.trim()
    ) {
      throw new GoogleTokenVerificationError(
        'INVALID_GOOGLE_TOKEN',
        'La credencial de Google tiene un formato inválido.',
        401
      );
    }

    let keys = await loadJwks(false);
    let publicKey = keys.get(header.kid);
    if (!publicKey) {
      keys = await loadJwks(true);
      publicKey = keys.get(header.kid);
    }

    if (!publicKey) {
      throw new GoogleTokenVerificationError(
        'INVALID_GOOGLE_TOKEN',
        'No se pudo validar la firma de la credencial de Google.',
        401
      );
    }

    let signatureValid = false;
    try {
      const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
      const signature = decodeBase64UrlToBuffer(signatureB64);
      signatureValid = crypto.verify(
        'RSA-SHA256',
        signingInput,
        publicKey,
        signature
      );
    } catch {
      signatureValid = false;
    }

    if (!signatureValid) {
      throw new GoogleTokenVerificationError(
        'INVALID_GOOGLE_TOKEN',
        'La firma de la credencial de Google no es válida.',
        401
      );
    }

    if (typeof payload.iss !== 'string' || !VALID_GOOGLE_ISSUERS.has(payload.iss)) {
      throw new GoogleTokenVerificationError(
        'INVALID_GOOGLE_TOKEN',
        'El emisor de la credencial de Google no es válido.',
        401
      );
    }

    const audMatches =
      typeof payload.aud === 'string'
        ? payload.aud === clientId
        : Array.isArray(payload.aud)
          ? payload.aud.includes(clientId)
          : false;
    if (!audMatches) {
      throw new GoogleTokenVerificationError(
        'INVALID_GOOGLE_AUDIENCE',
        'La credencial de Google no corresponde a esta aplicación.',
        401
      );
    }

    const nowSec = Math.floor(nowMsFn() / 1000);
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
      throw new GoogleTokenVerificationError(
        'INVALID_GOOGLE_TOKEN',
        'La credencial de Google no incluye fecha de expiración.',
        401
      );
    }
    if (payload.exp + CLOCK_SKEW_SECONDS <= nowSec) {
      throw new GoogleTokenVerificationError(
        'EXPIRED_GOOGLE_TOKEN',
        'Tu sesión de Google expiró. Inténtalo de nuevo.',
        401
      );
    }
    if (
      payload.nbf !== undefined &&
      (typeof payload.nbf !== 'number' ||
        !Number.isFinite(payload.nbf) ||
        payload.nbf - CLOCK_SKEW_SECONDS > nowSec)
    ) {
      throw new GoogleTokenVerificationError(
        'INVALID_GOOGLE_TOKEN',
        'La credencial de Google todavía no es válida.',
        401
      );
    }

    if (
      typeof payload.sub !== 'string' ||
      !payload.sub.trim() ||
      payload.sub.length > 255
    ) {
      throw new GoogleTokenVerificationError(
        'INVALID_GOOGLE_TOKEN',
        'La credencial de Google no contiene un identificador válido.',
        401
      );
    }

    if (
      typeof payload.email !== 'string' ||
      !payload.email.trim() ||
      payload.email_verified !== true
    ) {
      throw new GoogleTokenVerificationError(
        'UNVERIFIED_GOOGLE_EMAIL',
        'Tu cuenta de Google debe tener un correo electrónico verificado.',
        401
      );
    }

    const replayId =
      typeof payload.jti === 'string' && payload.jti.trim().length > 0
        ? `jti:${payload.jti.trim()}`
        : `sha256:${crypto.createHash('sha256').update(trimmed, 'utf8').digest('hex')}`;

    pruneReplayCache(nowSec);
    if (usedTokenExpirations.has(replayId)) {
      throw new GoogleTokenVerificationError(
        'REPLAYED_GOOGLE_TOKEN',
        'Esta credencial de Google ya fue utilizada. Vuelve a pulsar Continuar con Google.',
        401
      );
    }
    usedTokenExpirations.set(replayId, payload.exp + CLOCK_SKEW_SECONDS);

    const cleanEmail = payload.email.trim();
    const cleanName =
      typeof payload.name === 'string' && payload.name.trim().length > 0
        ? payload.name.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 40)
        : null;

    return {
      sub: payload.sub.trim(),
      email: cleanEmail,
      emailNormalized: cleanEmail.toLowerCase(),
      emailVerified: true,
      name: cleanName,
      jti: replayId,
      exp: payload.exp,
    };
  };
}
