import type { NextFunction, Request, Response } from 'express';
import {
  findOrClaimTenantUser,
  findTenantBySubdomain,
  getTenantBillingConfig,
  type TenantRow,
  type TenantUserRow,
} from '../db.ts';
import { verifyFirebaseIdToken } from '../firebaseAdmin.ts';

export const SUBDOMAIN_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const DEFAULT_TENANT_SUBDOMAIN = 'lavish';

export interface TenantAuthenticatedRequest extends Request {
  tenantId?: string;
  tenant?: TenantRow;
  user?: TenantUserRow & { firebaseUid: string };
}

/**
 * Extracts tenant subdomain from req.hostname (e.g., `lavish` from `lavish.autocraftpro.net`).
 * On localhost, 127.0.0.1, .run.app, .web.app, .firebaseapp.com, or .ai.studio, reads the
 * `x-tenant-subdomain` header or falls back to 'lavish'.
 */
export function extractSubdomainFromRequest(req: Request): string | null {
  const host = (req.hostname || '').trim().toLowerCase();
  const isHostedPreviewOrLocal =
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app') ||
    host.endsWith('.ai.studio') ||
    host.endsWith('.web.app') ||
    host.endsWith('.firebaseapp.com');

  if (isHostedPreviewOrLocal) {
    const headerSubdomain = req.header('x-tenant-subdomain');
    if (headerSubdomain && headerSubdomain.trim().length > 0) {
      const cleaned = headerSubdomain.trim().toLowerCase();
      return SUBDOMAIN_REGEX.test(cleaned) ? cleaned : null;
    }
    return DEFAULT_TENANT_SUBDOMAIN;
  }

  // Handle apex domain autocraftpro.net and www.autocraftpro.net
  const parts = host.split('.').filter(Boolean);
  const isApex =
    host === 'autocraftpro.net' ||
    host === 'www.autocraftpro.net' ||
    parts.length < 3 ||
    parts[0] === 'www';

  if (isApex) {
    const headerSubdomain = req.header('x-tenant-subdomain');
    if (headerSubdomain && headerSubdomain.trim().length > 0) {
      const cleaned = headerSubdomain.trim().toLowerCase();
      return SUBDOMAIN_REGEX.test(cleaned) ? cleaned : null;
    }
    return DEFAULT_TENANT_SUBDOMAIN;
  }

  const sub = parts[0];
  return SUBDOMAIN_REGEX.test(sub) ? sub : null;
}

/**
 * Rejects any untrusted client attempt to inject tenant_id / tenantId via
 * JSON request body or URL query parameters (Zero-Trust Tenant Resolution).
 */
function hasClientInjectedTenantId(req: Request): boolean {
  if (req.query && ('tenant_id' in req.query || 'tenantId' in req.query)) {
    return true;
  }
  if (
    req.body &&
    typeof req.body === 'object' &&
    !Array.isArray(req.body) &&
    ('tenant_id' in req.body || 'tenantId' in req.body)
  ) {
    return true;
  }
  return false;
}

/**
 * Zero-Trust Tenant Resolution & Verified Firebase JWT Middleware.
 * 1. Rejects any client-supplied tenant_id / tenantId in body or query.
 * 2. Verifies the Firebase / Google OAuth Bearer JWT (and email_verified).
 * 3. Resolves tenant strictly on the server from the validated subdomain slug.
 * 4. Cross-checks the verified Firebase UID against the tenant's `users` table
 *    inside a PostgreSQL RLS-isolated transaction.
 */
export async function requireTenantAuth(
  req: TenantAuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (hasClientInjectedTenantId(req)) {
    res.status(400).json({
      error:
        'Zero-Trust Policy Violation: tenant_id cannot be supplied in request body or query string.',
    });
    return;
  }

  const subdomain = extractSubdomainFromRequest(req);
  if (!subdomain) {
    res.status(404).json({ error: 'Tenant Not Found' });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing Firebase Bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty Bearer token' });
    return;
  }

  let decoded;
  try {
    decoded = await verifyFirebaseIdToken(token);
  } catch (verifyErr) {
    console.error('Firebase ID token verification failed:', verifyErr);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
    return;
  }

  if (decoded.email_verified !== true) {
    res.status(403).json({
      error: 'Forbidden: Verified email address is required to access workspace APIs.',
    });
    return;
  }

  try {
    const tenant = await findTenantBySubdomain(subdomain);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant Not Found' });
      return;
    }

    const email = decoded.email || '';
    const tenantUser = await findOrClaimTenantUser({
      tenantId: tenant.id,
      tenantSubdomain: tenant.subdomain,
      firebaseUid: decoded.uid,
      email,
    });

    if (!tenantUser || tenantUser.tenant_id !== tenant.id) {
      res.status(403).json({
        error: 'Forbidden: Your account is not a registered member of this company workspace.',
      });
      return;
    }

    // Server-derived authoritative tenant context (never from body/query)
    req.tenantId = tenant.id;
    req.tenant = tenant;
    req.user = { ...tenantUser, firebaseUid: decoded.uid };
    next();
  } catch (err) {
    console.error('Tenant middleware error:', err);
    res.status(500).json({ error: 'Internal server error while resolving tenant workspace.' });
  }
}

/**
 * Enforces server-side tenant module entitlements (e.g., blocking IRD/CBMS tax
 * invoice generation when a tenant is in Non-IRD billing mode).
 */
export function requireTenantModule(moduleKey: string) {
  return async (
    req: TenantAuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    if (!req.tenantId) {
      res.status(401).json({ error: 'Unauthorized: Missing tenant context.' });
      return;
    }
    try {
      const cfg = await getTenantBillingConfig(req.tenantId);
      const hasModule =
        moduleKey === 'billing'
          ? cfg.ird_cbms_enabled && cfg.enabled_modules.includes('billing')
          : cfg.enabled_modules.includes(moduleKey);

      if (!hasModule) {
        res.status(403).json({
          error:
            moduleKey === 'billing'
              ? 'Forbidden: IRD/CBMS electronic invoicing is not enabled for this Non-IRD tenant.'
              : `Forbidden: Module "${moduleKey}" is not enabled for this workspace.`,
        });
        return;
      }
      next();
    } catch (err) {
      console.error('Module entitlement check failed:', err);
      res.status(500).json({ error: 'Failed to verify module entitlement.' });
    }
  };
}
