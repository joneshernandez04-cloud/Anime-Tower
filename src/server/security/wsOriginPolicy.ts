import type http from 'node:http';

const DEFAULT_PRODUCTION_ORIGINS = ['https://anime-tower.onrender.com'];

export interface WsOriginPolicyConfig {
  isProduction: boolean;
  allowedOrigins?: string[];
  allowMissingOrigin?: boolean;
}

export interface WsOriginCheckResult {
  allowed: boolean;
  origin: string | null;
  reason: string;
}

export function normalizeOrigin(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return `${parsed.protocol}//${parsed.host.toLowerCase()}`;
  } catch {
    return null;
  }
}

export function buildAllowedOriginsSet(
  envAllowedOrigins?: string,
  envAppUrl?: string,
  extraOrigins?: string[]
): Set<string> {
  const result = new Set<string>();

  for (const origin of DEFAULT_PRODUCTION_ORIGINS) {
    const norm = normalizeOrigin(origin);
    if (norm) result.add(norm);
  }

  const appOrigin = normalizeOrigin(envAppUrl);
  if (appOrigin) {
    result.add(appOrigin);
  }

  if (typeof envAllowedOrigins === 'string' && envAllowedOrigins.trim()) {
    for (const part of envAllowedOrigins.split(',')) {
      const norm = normalizeOrigin(part);
      if (norm) result.add(norm);
    }
  }

  if (Array.isArray(extraOrigins)) {
    for (const origin of extraOrigins) {
      const norm = normalizeOrigin(origin);
      if (norm) result.add(norm);
    }
  }

  return result;
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]' || lower === '::1';
}

/**
 * Evaluates whether an incoming WebSocket HTTP upgrade request satisfies the
 * ANIME TOWER Origin policy:
 * - Always allows https://anime-tower.onrender.com, APP_URL, and ALLOWED_ORIGINS.
 * - Allows same-origin requests whose Origin host matches the request Host
 *   (covers local dev, AI Studio preview URLs, and Render custom domains).
 * - In non-production, allows loopback origins and missing Origin (for local
 *   tooling and integration tests).
 * - In production, rejects mismatched or missing Origin headers unless
 *   `WS_ALLOW_MISSING_ORIGIN=true` is explicitly enabled.
 */
export function evaluateWsOrigin(
  request: http.IncomingMessage,
  allowedOrigins: Set<string>,
  config: WsOriginPolicyConfig
): WsOriginCheckResult {
  const rawOriginHeader = request.headers.origin;
  const rawOrigin = Array.isArray(rawOriginHeader)
    ? rawOriginHeader[0]
    : rawOriginHeader;

  if (!rawOrigin) {
    const allowMissing =
      config.allowMissingOrigin ??
      (!config.isProduction || process.env.WS_ALLOW_MISSING_ORIGIN === 'true');
    return allowMissing
      ? { allowed: true, origin: null, reason: 'missing-origin-allowed' }
      : { allowed: false, origin: null, reason: 'missing-origin-rejected' };
  }

  const normalizedOrigin = normalizeOrigin(rawOrigin);
  if (!normalizedOrigin) {
    return { allowed: false, origin: rawOrigin, reason: 'malformed-origin' };
  }

  if (allowedOrigins.has(normalizedOrigin)) {
    return { allowed: true, origin: normalizedOrigin, reason: 'allowlist-match' };
  }

  const parsedOrigin = new URL(normalizedOrigin);

  // Same-origin check against the Host header of the upgrade request
  const rawHostHeader = request.headers.host;
  const requestHost = (
    Array.isArray(rawHostHeader) ? rawHostHeader[0] : rawHostHeader ?? ''
  )
    .trim()
    .toLowerCase();

  const forwardedProtoRaw = request.headers['x-forwarded-proto'];
  const forwardedProto = (
    Array.isArray(forwardedProtoRaw)
      ? forwardedProtoRaw[0]
      : forwardedProtoRaw ?? ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();

  const requireHttpsSameOrigin =
    forwardedProto === 'https' ||
    (config.isProduction && !isLoopbackHost(parsedOrigin.hostname));

  if (
    requestHost &&
    parsedOrigin.host.toLowerCase() === requestHost &&
    (!requireHttpsSameOrigin || parsedOrigin.protocol === 'https:')
  ) {
    return { allowed: true, origin: normalizedOrigin, reason: 'same-origin-host' };
  }

  if (!config.isProduction && isLoopbackHost(parsedOrigin.hostname)) {
    return { allowed: true, origin: normalizedOrigin, reason: 'dev-loopback' };
  }

  return {
    allowed: false,
    origin: normalizedOrigin,
    reason: 'origin-not-allowed',
  };
}
