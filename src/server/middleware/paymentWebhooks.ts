import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { extractClientIp } from './securityFirewall.ts';

// ============================================================================
// AutoCraft Pro — Payment Gateway Webhook Firewall
// Protects /api/webhooks/{esewa|khalti|fonepay|nchl} with:
//   1. Strict Static IP / CIDR Allowlisting per Payment Provider
//   2. Cryptographic HMAC-SHA256 Signature Verification (constant-time compare)
//   3. Replay-Attack Timestamp Window Guard (+/- 5 minutes)
// ============================================================================

export type PaymentWebhookProvider = 'esewa' | 'khalti' | 'fonepay' | 'nchl';

export interface WebhookAuthenticatedRequest extends Request {
  rawBody?: Buffer;
  webhookProvider?: PaymentWebhookProvider;
  webhookSourceIp?: string;
}

interface ProviderSecurityConfig {
  allowedIpsEnvVar: string;
  secretEnvVar: string;
  signatureHeader: string;
}

const PROVIDER_CONFIGS: Record<PaymentWebhookProvider, ProviderSecurityConfig> = {
  esewa: {
    allowedIpsEnvVar: 'ESEWA_WEBHOOK_ALLOWED_IPS',
    secretEnvVar: 'ESEWA_WEBHOOK_SECRET',
    signatureHeader: 'x-esewa-signature',
  },
  khalti: {
    allowedIpsEnvVar: 'KHALTI_WEBHOOK_ALLOWED_IPS',
    secretEnvVar: 'KHALTI_WEBHOOK_SECRET',
    signatureHeader: 'x-khalti-signature',
  },
  fonepay: {
    allowedIpsEnvVar: 'FONEPAY_WEBHOOK_ALLOWED_IPS',
    secretEnvVar: 'FONEPAY_WEBHOOK_SECRET',
    signatureHeader: 'x-fonepay-signature',
  },
  nchl: {
    allowedIpsEnvVar: 'NCHL_WEBHOOK_ALLOWED_IPS',
    secretEnvVar: 'NCHL_WEBHOOK_SECRET',
    signatureHeader: 'x-nchl-signature',
  },
};

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

export function isIpInAllowlist(clientIp: string, allowlistEntries: string[]): boolean {
  const normalizedIp = clientIp.trim().startsWith('::ffff:')
    ? clientIp.trim().slice(7)
    : clientIp.trim();

  for (const rawEntry of allowlistEntries) {
    const entry = rawEntry.trim();
    if (!entry) continue;

    if (!entry.includes('/')) {
      if (normalizedIp === entry) return true;
      continue;
    }

    const [cidrBase, prefixStr] = entry.split('/');
    const prefix = Number(prefixStr);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) continue;

    const ipInt = ipv4ToUint32(normalizedIp);
    const baseInt = ipv4ToUint32(cidrBase);
    if (ipInt === null || baseInt === null) continue;

    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    if ((ipInt & mask) === (baseInt & mask)) {
      return true;
    }
  }
  return false;
}

function verifyHmacSha256(rawPayload: Buffer, secret: string, providedSigHeader: string): boolean {
  const cleaned = providedSigHeader.trim().replace(/^sha256=/i, '');
  if (!cleaned) return false;

  const expectedHex = crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
  const expectedBase64 = crypto.createHmac('sha256', secret).update(rawPayload).digest('base64');

  const candidateBuf = Buffer.from(cleaned, 'utf8');
  const hexBuf = Buffer.from(expectedHex, 'utf8');
  const b64Buf = Buffer.from(expectedBase64, 'utf8');

  if (candidateBuf.length === hexBuf.length && crypto.timingSafeEqual(candidateBuf, hexBuf)) {
    return true;
  }
  if (candidateBuf.length === b64Buf.length && crypto.timingSafeEqual(candidateBuf, b64Buf)) {
    return true;
  }
  return false;
}

const REPLAY_WINDOW_MS = 5 * 60 * 1000;

export function requirePaymentWebhookSecurity(provider: PaymentWebhookProvider) {
  const cfg = PROVIDER_CONFIGS[provider];

  return (req: WebhookAuthenticatedRequest, res: Response, next: NextFunction): void => {
    const sourceIp = extractClientIp(req);
    req.webhookProvider = provider;
    req.webhookSourceIp = sourceIp;

    // 1. Static IP / CIDR Whitelist Enforcement
    const rawAllowlist = (process.env[cfg.allowedIpsEnvVar] || '').trim();
    const allowlist = rawAllowlist
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (allowlist.length === 0) {
      res.status(503).json({
        error: `Webhook firewall not configured: ${cfg.allowedIpsEnvVar} allowlist is required.`,
      });
      return;
    }

    if (!isIpInAllowlist(sourceIp, allowlist)) {
      res.status(403).json({
        error: `Forbidden: Source IP is not whitelisted for ${provider.toUpperCase()} callbacks.`,
      });
      return;
    }

    // 2. Cryptographic HMAC-SHA256 Signature Verification
    const secret = (process.env[cfg.secretEnvVar] || '').trim();
    if (!secret) {
      res.status(503).json({
        error: `Webhook firewall not configured: ${cfg.secretEnvVar} signing secret is required.`,
      });
      return;
    }

    const signatureHeader =
      req.header(cfg.signatureHeader) || req.header('x-webhook-signature') || '';
    const rawPayload = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');

    if (!signatureHeader || !verifyHmacSha256(rawPayload, secret, signatureHeader)) {
      res.status(401).json({
        error: `Unauthorized: Invalid ${provider.toUpperCase()} HMAC signature.`,
      });
      return;
    }

    // 3. Optional Replay-Protection Timestamp Window Check
    const tsHeader = req.header('x-webhook-timestamp');
    if (tsHeader) {
      const parsedTs = /^\d+$/.test(tsHeader)
        ? Number(tsHeader) * (tsHeader.length <= 10 ? 1000 : 1)
        : Date.parse(tsHeader);
      if (!Number.isFinite(parsedTs) || Math.abs(Date.now() - parsedTs) > REPLAY_WINDOW_MS) {
        res.status(401).json({
          error: 'Unauthorized: Webhook timestamp outside acceptable replay window.',
        });
        return;
      }
    }

    next();
  };
}
