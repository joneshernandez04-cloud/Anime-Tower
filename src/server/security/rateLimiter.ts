import type express from 'express';
import type http from 'node:http';

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  maxEntries?: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

/**
 * Bounded, single-instance in-memory fixed-window rate limiter.
 *
 * Known operational limitation:
 * - State lives in process memory; in horizontally scaled multi-instance
 *   deployments, counters are per-instance rather than globally shared
 *   (a shared store such as Redis would be needed if scaled past 1 instance).
 * - Entries are strictly capped via `maxEntries` and swept periodically so
 *   IP-flooding cannot cause unbounded memory growth.
 */
export class MemoryRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxEntries: number;
  private readonly sweepTimer: ReturnType<typeof setInterval>;

  constructor(config: RateLimitConfig) {
    this.windowMs = Math.max(250, Math.floor(config.windowMs));
    this.maxRequests = Math.max(1, Math.floor(config.maxRequests));
    this.maxEntries = Math.max(100, Math.floor(config.maxEntries ?? 10_000));

    const sweepIntervalMs = Math.min(60_000, Math.max(5_000, this.windowMs));
    this.sweepTimer = setInterval(() => this.sweepExpired(), sweepIntervalMs);
    if (typeof this.sweepTimer.unref === 'function') {
      this.sweepTimer.unref();
    }
  }

  public consume(key: string, now = Date.now()): RateLimitDecision {
    const safeKey = key || 'unknown';
    const existing = this.buckets.get(safeKey);

    if (!existing || existing.resetAtMs <= now) {
      if (this.buckets.size >= this.maxEntries) {
        this.evictOldest(now);
      }
      const resetAtMs = now + this.windowMs;
      this.buckets.set(safeKey, { count: 1, resetAtMs });
      return {
        allowed: true,
        limit: this.maxRequests,
        remaining: Math.max(0, this.maxRequests - 1),
        resetAtMs,
        retryAfterSeconds: Math.ceil(this.windowMs / 1000),
      };
    }

    if (existing.count >= this.maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.resetAtMs - now) / 1000)
      );
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        resetAtMs: existing.resetAtMs,
        retryAfterSeconds,
      };
    }

    existing.count += 1;
    // Refresh insertion order for approximate LRU eviction
    this.buckets.delete(safeKey);
    this.buckets.set(safeKey, existing);

    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - existing.count),
      resetAtMs: existing.resetAtMs,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((existing.resetAtMs - now) / 1000)
      ),
    };
  }

  public reset(): void {
    this.buckets.clear();
  }

  public dispose(): void {
    clearInterval(this.sweepTimer);
    this.buckets.clear();
  }

  private sweepExpired(now = Date.now()): void {
    for (const [k, entry] of this.buckets.entries()) {
      if (entry.resetAtMs <= now) {
        this.buckets.delete(k);
      }
    }
  }

  private evictOldest(now: number): void {
    this.sweepExpired(now);
    while (this.buckets.size >= this.maxEntries) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }
}

function normalizeIp(raw: string | undefined): string {
  if (!raw) return 'unknown';
  const trimmed = raw.trim();
  if (!trimmed) return 'unknown';
  // Normalize IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 -> 127.0.0.1)
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

function isTrustedProxyHop(remoteAddress: string): boolean {
  const ip = normalizeIp(remoteAddress);
  return (
    ip === '127.0.0.1' ||
    ip === '::1' ||
    ip.startsWith('10.') ||
    ip.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip) ||
    ip.startsWith('fc') ||
    ip.startsWith('fd')
  );
}

/**
 * Resolves the client IP from an Express request (trusting Express's
 * `trust proxy: 1` configuration).
 */
export function resolveExpressClientIp(req: express.Request): string {
  return normalizeIp(req.ip || req.socket?.remoteAddress);
}

/**
 * Resolves the client IP from a raw Node HTTP IncomingMessage (WebSocket
 * upgrade). Mirrors `trust proxy: 1`: only trusts the rightmost X-Forwarded-For
 * hop appended by a local/private reverse proxy (e.g. Render), preventing
 * clients from spoofing arbitrary IPs via a forged X-Forwarded-For prefix.
 */
export function resolveRawClientIp(
  req: http.IncomingMessage,
  trustProxy = true
): string {
  const remote = normalizeIp(req.socket?.remoteAddress);
  if (trustProxy && isTrustedProxyHop(remote)) {
    const xff = req.headers['x-forwarded-for'];
    const headerValue = Array.isArray(xff) ? xff[xff.length - 1] : xff;
    if (typeof headerValue === 'string' && headerValue.trim().length > 0) {
      const hops = headerValue
        .split(',')
        .map((part) => normalizeIp(part))
        .filter((part) => part !== 'unknown');
      if (hops.length > 0) {
        return hops[hops.length - 1];
      }
    }
  }
  return remote;
}

export function applyRateLimitHeaders(
  res: express.Response,
  decision: RateLimitDecision
): void {
  const resetSeconds = Math.max(
    1,
    Math.ceil((decision.resetAtMs - Date.now()) / 1000)
  );
  res.setHeader('RateLimit-Limit', String(decision.limit));
  res.setHeader('RateLimit-Remaining', String(decision.remaining));
  res.setHeader('RateLimit-Reset', String(resetSeconds));
  if (!decision.allowed) {
    res.setHeader('Retry-After', String(decision.retryAfterSeconds));
  }
}

export function createRateLimitMiddleware(
  limiter: MemoryRateLimiter,
  options: {
    errorMessage?: string;
    keyBuilder?: (req: express.Request) => string;
  } = {}
): express.RequestHandler {
  const errorMessage =
    options.errorMessage ??
    'Demasiadas solicitudes. Espera unos segundos e inténtalo de nuevo.';

  return (req, res, next) => {
    const key = options.keyBuilder
      ? options.keyBuilder(req)
      : resolveExpressClientIp(req);
    const decision = limiter.consume(key);
    applyRateLimitHeaders(res, decision);

    if (!decision.allowed) {
      res.status(429).json({
        error: errorMessage,
        code: 'RATE_LIMITED',
        retryAfterSeconds: decision.retryAfterSeconds,
      });
      return;
    }

    next();
  };
}
