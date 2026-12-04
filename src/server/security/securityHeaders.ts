import type express from 'express';

export interface SecurityHeadersOptions {
  isProduction: boolean;
}

function buildContentSecurityPolicy(isProduction: boolean): string {
  // Production uses strict 'self' for scripts; dev allows 'unsafe-inline' so
  // Vite's development module preamble continues working without console errors.
  const scriptSrc = isProduction ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'";

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
    scriptSrc,
    // Google Fonts CSS + Tailwind/Motion inline animation styles
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob:",
    "connect-src 'self' ws: wss:",
  ].join('; ');
}

function isRequestHttps(req: express.Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

/**
 * Applies defensive HTTP security headers compatible with Render production,
 * Google Fonts, WebSockets (/ws/rooms), and the AI Studio preview iframe
 * (intentionally avoiding X-Frame-Options: DENY / frame-ancestors 'none').
 */
export function createSecurityHeadersMiddleware(
  options: SecurityHeadersOptions
): express.RequestHandler {
  const cspHeader = buildContentSecurityPolicy(options.isProduction);

  return (req, res, next) => {
    res.setHeader('Content-Security-Policy', cspHeader);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()'
    );
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

    if (options.isProduction && isRequestHttps(req)) {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=15552000; includeSubDomains'
      );
    }

    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }

    next();
  };
}
