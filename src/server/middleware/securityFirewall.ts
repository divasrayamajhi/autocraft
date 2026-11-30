import type { NextFunction, Request, Response } from 'express';

// ============================================================================
// AutoCraft Pro — Application & Edge-Parity Security Firewall Middleware
// Enforces:
//   1. Security Response Headers (iframe-safe for preview, HSTS in HTTPS)
//   2. Strict Subdomain Host-Header Validation (*.autocraftpro.com.np / *.autocraft.com)
//   3. Strict Dynamic CORS Policy (never Access-Control-Allow-Origin: *)
//   4. OWASP Payload Guard (blocks SQLi, XSS, and path-traversal signatures)
//   5. Sliding-Window Rate Limiting (100 req/min /api/*, 5 req/min auth endpoints)
// ============================================================================

const SUBDOMAIN_HOST_REGEX =
  /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)?(autocraftpro\.com\.np|autocraft\.com)$/;

const ALLOWED_PREVIEW_SUFFIXES = [
  '.run.app',
  '.ai.studio',
  '.web.app',
  '.firebaseapp.com',
];

function getExtraAllowedDomains(): string[] {
  const raw = process.env.ALLOWED_CORS_DOMAINS || '';
  return raw
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

function getConfiguredAppHostname(): string | null {
  const raw = process.env.APP_URL;
  if (!raw) return null;
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isValidPlatformHostname(rawHost: string): boolean {
  const hostname = rawHost.trim().toLowerCase().split(':')[0];
  if (!hostname) return false;

  if (SUBDOMAIN_HOST_REGEX.test(hostname)) return true;

  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return process.env.NODE_ENV !== 'production';
  }

  if (ALLOWED_PREVIEW_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    return true;
  }

  const configuredHost = getConfiguredAppHostname();
  if (configuredHost && hostname === configuredHost) {
    return true;
  }

  const extra = getExtraAllowedDomains();
  return extra.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
}

export function isValidCorsOrigin(originHeader: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }

  const isLocalDev =
    process.env.NODE_ENV !== 'production' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

  if (!isLocalDev && parsed.protocol !== 'https:') {
    return false;
  }

  return isValidPlatformHostname(parsed.hostname);
}

/**
 * 1. Security Headers Middleware (compatible with AI Studio preview iframe)
 */
export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.removeHeader('X-Powered-By');

  if (req.secure || req.header('x-forwarded-proto') === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }
  next();
}

/**
 * 2. Strict Subdomain Host-Header Validation
 * Drops requests with spoofed or unrecognized Host headers before hitting route handlers.
 */
export function validateHostHeader(req: Request, res: Response, next: NextFunction): void {
  const host = (req.headers.host || '').trim();
  if (!host || !isValidPlatformHostname(host)) {
    res.status(400).json({
      error: 'Blocked by Edge Firewall: Invalid or unrecognized Host header.',
    });
    return;
  }
  next();
}

/**
 * 3. Strict Dynamic Tenant CORS Policy
 * Never uses Access-Control-Allow-Origin: *. Validates Origin against verified
 * https://<valid-tenant>.autocraftpro.com.np / *.autocraft.com origins.
 */
export function strictTenantCors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');

  if (!origin) {
    next();
    return;
  }

  if (!isValidCorsOrigin(origin)) {
    if (req.path.startsWith('/api/')) {
      res.status(403).json({
        error: 'Blocked by CORS Policy: Origin is not an authorized AutoCraft Pro workspace.',
      });
      return;
    }
    next();
    return;
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, X-Tenant-Subdomain, X-Requested-With'
  );
  res.setHeader('Access-Control-Max-Age', '600');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

/**
 * 4. Defense-in-Depth OWASP Top 10 Request Inspection Guard
 * Complements Cloudflare WAF & parameterized queries by blocking SQLi, XSS,
 * and path-traversal attempts in URL/query inputs on /api/* routes.
 */
const OWASP_SUSPICIOUS_PATTERNS: RegExp[] = [
  /(\bunion\b[\s\S]{0,40}\bselect\b)/i,
  /(\bdrop\b\s+\btable\b|\btruncate\b\s+\btable\b)/i,
  /(;\s*(delete|drop|alter|insert|update)\s+)/i,
  /(<\s*script\b|javascript:|onerror\s*=|onload\s*=)/i,
  /(\.\.[/\\]\.\.[/\\])/,
];

function containsMaliciousPayload(value: string): boolean {
  if (!value) return false;
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    decoded = value;
  }
  return OWASP_SUSPICIOUS_PATTERNS.some((pattern) => pattern.test(decoded));
}

export function owaspPayloadGuard(req: Request, res: Response, next: NextFunction): void {
  if (!req.path.startsWith('/api/')) {
    next();
    return;
  }

  if (containsMaliciousPayload(req.originalUrl || '')) {
    res.status(403).json({
      error: 'Blocked by WAF Guard: Malicious request payload detected.',
    });
    return;
  }

  for (const [, val] of Object.entries(req.query || {})) {
    const strVal = typeof val === 'string' ? val : Array.isArray(val) ? val.join(' ') : '';
    if (containsMaliciousPayload(strVal)) {
      res.status(403).json({
        error: 'Blocked by WAF Guard: Malicious query parameter detected.',
      });
      return;
    }
  }

  next();
}

/**
 * 5. Sliding-Window Rate Limiter (Per-IP and Per-Tenant)
 */
interface RateLimitBucket {
  timestamps: number[];
}

interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyGenerator?: (req: Request) => string;
}

export function extractClientIp(req: Request): string {
  // Rely on Express's trust-proxy-resolved req.ip rather than the client-spoofable
  // leftmost X-Forwarded-For entry so attackers cannot forge allowlisted IPs.
  const rawIp = (req.ip || req.socket.remoteAddress || 'unknown').trim();
  return rawIp.startsWith('::ffff:') ? rawIp.slice(7) : rawIp;
}

export function createRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, RateLimitBucket>();

  // Background cleanup so buckets never grow unbounded
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [key, bucket] of buckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
      if (bucket.timestamps.length === 0) {
        buckets.delete(key);
      }
    }
  }, Math.max(30_000, options.windowMs));
  cleanupTimer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const identity = options.keyGenerator ? options.keyGenerator(req) : extractClientIp(req);
    const key = `${options.keyPrefix}:${identity}`;

    const bucket = buckets.get(key) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= options.maxRequests) {
      const oldestTs = bucket.timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldestTs + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('X-RateLimit-Reset', String(Math.ceil((oldestTs + options.windowMs) / 1000)));
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait before retrying.',
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(key, bucket);

    const remaining = Math.max(0, options.maxRequests - bucket.timestamps.length);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil((now + options.windowMs) / 1000)));
    next();
  };
}

// Pre-configured Defense-in-Depth Rate Limiters
export const authRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 5,
  keyPrefix: 'auth',
});

export const apiIpRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 100,
  keyPrefix: 'api-ip',
});

export const apiTenantRateLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 100,
  keyPrefix: 'api-tenant',
  keyGenerator: (req) => {
    const tenantHeader = (req.header('x-tenant-subdomain') || req.hostname || 'root')
      .trim()
      .toLowerCase();
    return `${tenantHeader}:${extractClientIp(req)}`;
  },
});
