import crypto from 'node:crypto';

const REDACT_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  // Google / Gemini API keys
  { pattern: /AIza[0-9A-Za-z_-]{16,}/g, replacement: '[REDACTED_KEY]' },
  // Query parameters carrying keys or tokens
  {
    pattern: /([?&](?:key|api_key|apikey|token|access_token)=)[^&\s"'<>]+/gi,
    replacement: '$1[REDACTED]',
  },
  // Authorization Bearer headers
  { pattern: /(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, replacement: '$1[REDACTED]' },
  // Custom health probe header or env assignments
  {
    pattern: /((?:x-health-probe-token|GEMINI_API_KEY|HEALTH_PROBE_TOKEN|DATABASE_URL)\s*[:=]\s*["']?)[^\s"',}]+/gi,
    replacement: '$1[REDACTED]',
  },
  // PostgreSQL connection strings (with or without credentials)
  {
    pattern: /postgres(?:ql)?:\/\/[^\s"'<>]+/gi,
    replacement: 'postgresql://[REDACTED]',
  },
  // Session cookies
  {
    pattern: /(anime_tower_session=)[^;\s"']+/gi,
    replacement: '$1[REDACTED]',
  },
  // JSON-embedded credentials, player tokens, passwords or API keys
  {
    pattern: /("(?:playerToken|apiKey|token|authorization|password|passwordHash|password_hash|sessionToken|cookie)"\s*:\s*")[^"]+(")/gi,
    replacement: '$1[REDACTED]$2',
  },
  // Key=value playerToken logs
  {
    pattern: /(playerToken\s*[:=]\s*)[0-9a-f]{16,64}/gi,
    replacement: '$1[REDACTED]',
  },
];

/**
 * Strips sensitive credentials, tokens, and log-injection control characters
 * from arbitrary strings before logging or exposing diagnostic summaries.
 */
export function redactSensitiveText(raw: string, maxLength = 240): string {
  let out = String(raw ?? '');
  for (const { pattern, replacement } of REDACT_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  // Normalize newlines & control chars to prevent log forging
  out = out
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (out.length > maxLength) {
    return `${out.slice(0, Math.max(0, maxLength - 1))}…`;
  }
  return out;
}

/**
 * Formats an unknown error safely for server logs without dumping raw SDK
 * request objects, headers, API keys, or unredacted stack traces.
 */
export function formatSafeError(error: unknown, maxLength = 240): string {
  if (error instanceof Error) {
    const base = `${error.name || 'Error'}: ${error.message || 'Unknown error'}`;
    return redactSensitiveText(base, maxLength);
  }
  if (typeof error === 'string') {
    return redactSensitiveText(error, maxLength);
  }
  if (error && typeof error === 'object') {
    const maybe = error as { name?: unknown; message?: unknown; code?: unknown };
    const parts = [
      typeof maybe.name === 'string' ? maybe.name : 'Error',
      typeof maybe.code === 'string' || typeof maybe.code === 'number'
        ? `[${maybe.code}]`
        : '',
      typeof maybe.message === 'string' ? maybe.message : 'Unexpected object error',
    ].filter(Boolean);
    return redactSensitiveText(parts.join(' '), maxLength);
  }
  return redactSensitiveText(String(error ?? 'Unknown error'), maxLength);
}

export function logServerWarn(context: string, detail: unknown): void {
  const safeContext = redactSensitiveText(context, 80);
  const safeDetail =
    typeof detail === 'string'
      ? redactSensitiveText(detail)
      : formatSafeError(detail);
  console.warn(`[ANIME TOWER] ${safeContext}: ${safeDetail}`);
}

export function logServerError(context: string, detail: unknown): void {
  const safeContext = redactSensitiveText(context, 80);
  const safeDetail =
    typeof detail === 'string'
      ? redactSensitiveText(detail)
      : formatSafeError(detail);
  console.error(`[ANIME TOWER] ${safeContext}: ${safeDetail}`);
}

/**
 * Constant-time secret comparison using SHA-256 digests so neither content nor
 * byte length leaks through timing side channels.
 */
export function safeSecretEquals(expected: string, provided: string): boolean {
  if (
    typeof expected !== 'string' ||
    typeof provided !== 'string' ||
    expected.length === 0 ||
    provided.length === 0
  ) {
    return false;
  }
  const digestA = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(provided, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}
