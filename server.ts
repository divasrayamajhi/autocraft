import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import {
  bulkSeedTenantRecords,
  createCustomer,
  createEncryptedTenantBackup,
  createInvoice,
  createTenantWithOwner,
  deactivateTenantIrdDb,
  deleteCustomer,
  deleteInventoryItem,
  deleteInvoice,
  deleteTenantIntegration,
  findTenantBySubdomain,
  getTenantBillingConfig,
  getTenantDashboardStats,
  listCustomersPaginated,
  listInventoryPaginated,
  listInvoicesPaginated,
  listTenantAuditLogsDb,
  listTenantBackupsDb,
  listTenantIntegrations,
  listTenantMigrationsDb,
  recordPaymentWebhookEvent,
  restoreTenantBackupDb,
  updateCustomer,
  updateInvoice,
  upgradeTenantToIrdDb,
  upsertInventoryItem,
  upsertTenantBillingConfig,
  upsertTenantIntegration,
  verifyTenantBackupDb,
} from './src/server/db.ts';
import { encryptCredentials } from './src/server/crypto.ts';
import { verifyFirebaseIdToken } from './src/server/firebaseAdmin.ts';
import {
  requirePaymentWebhookSecurity,
  type PaymentWebhookProvider,
  type WebhookAuthenticatedRequest,
} from './src/server/middleware/paymentWebhooks.ts';
import {
  apiIpRateLimiter,
  apiTenantRateLimiter,
  authRateLimiter,
  owaspPayloadGuard,
  securityHeaders,
  strictTenantCors,
  validateHostHeader,
} from './src/server/middleware/securityFirewall.ts';
import {
  extractSubdomainFromRequest,
  requireTenantAuth,
  type TenantAuthenticatedRequest,
} from './src/server/middleware/tenantAuth.ts';
import { createFinanceRouter } from './src/server/routes/financeRoutes.ts';
import { createIrdCbmsRouter } from './src/server/routes/irdCbmsRoutes.ts';
import { createReportRouter } from './src/server/routes/reportRoutes.ts';
import {
  createBackupSchema,
  createCustomerSchema,
  createInvoiceSchema,
  deactivateIrdSchema,
  paginationQuerySchema,
  paymentWebhookPayloadSchema,
  providerParamSchema,
  registerTenantSchema,
  restoreBackupSchema,
  seedTenantSchema,
  toAuditLogDto,
  toBackupDto,
  toBillingConfigDto,
  toCustomerDto,
  toIntegrationDto,
  toInventoryDto,
  toInvoiceDto,
  toMigrationDto,
  toTenantDto,
  toUserDto,
  updateBillingConfigSchema,
  updateCustomerSchema,
  updateInvoiceSchema,
  upgradeToIrdSchema,
  upsertIntegrationSchema,
  upsertInventorySchema,
  uuidParamSchema,
  validateStrictBody,
} from './src/server/validation/schemas.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // =========================================================================
  // TIER 1 & 4: EDGE-PARITY SECURITY HEADERS, HOST VALIDATION & STRICT CORS
  // =========================================================================
  app.use(securityHeaders);
  app.use(validateHostHeader);
  app.use(strictTenantCors);

  // Capture raw request buffer for cryptographic HMAC verification on payment webhooks
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as WebhookAuthenticatedRequest).rawBody = Buffer.from(buf);
      },
    })
  );

  // Defense-in-depth OWASP SQLi/XSS/path-traversal inspection on /api/*
  app.use(owaspPayloadGuard);

  // =========================================================================
  // 1. PUBLIC ENDPOINTS (Rate-Limited, Exempt from Tenant Auth Middleware)
  // =========================================================================

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'autocraft-pro' });
  });

  app.get('/api/tenant/resolve', apiIpRateLimiter, async (req: Request, res: Response) => {
    const subdomain = extractSubdomainFromRequest(req);
    if (!subdomain) {
      res.status(404).json({ error: 'Tenant Not Found' });
      return;
    }
    try {
      const tenant = await findTenantBySubdomain(subdomain);
      if (!tenant) {
        res.status(404).json({ error: 'Tenant Not Found', subdomain });
        return;
      }
      res.json({
        subdomain: tenant.subdomain,
        companyName: tenant.company_name,
      });
    } catch {
      res.status(500).json({ error: 'Unable to resolve workspace tenant.' });
    }
  });

  /**
   * POST /api/onboarding/register-tenant
   * Protected by strict 5 req/min auth rate limiter + .strict() Zod schema + Firebase JWT verification.
   */
  app.post(
    '/api/onboarding/register-tenant',
    authRateLimiter,
    validateStrictBody(registerTenantSchema),
    async (req: Request, res: Response) => {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Unauthorized: Missing Firebase Bearer token' });
        return;
      }

      const token = authHeader.slice('Bearer '.length).trim();
      let decoded;
      try {
        decoded = await verifyFirebaseIdToken(token);
      } catch {
        res.status(401).json({ error: 'Unauthorized: Invalid Firebase token' });
        return;
      }

      if (decoded.email_verified !== true) {
        res.status(403).json({
          error: 'Forbidden: Please verify your email address before registering a tenant.',
        });
        return;
      }

      const { subdomain, companyName, email: bodyEmail } = req.body as {
        subdomain: string;
        companyName: string;
        email?: string;
      };
      const ownerEmail = decoded.email || bodyEmail || '';
      if (!ownerEmail) {
        res.status(400).json({ error: 'Authenticated account must include an email address.' });
        return;
      }

      try {
        const created = await createTenantWithOwner({
          subdomain,
          companyName,
          firebaseUid: decoded.uid,
          email: ownerEmail,
        });

        res.status(201).json({
          tenant: toTenantDto(created.tenant),
          user: toUserDto(created.user),
        });
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode || 500;
        if (statusCode >= 500) {
          console.error('Tenant registration failed:', err);
          res.status(500).json({ error: 'Unable to register company tenant.' });
        } else {
          res.status(statusCode).json({
            error: err instanceof Error ? err.message : 'Unable to register company tenant.',
          });
        }
      }
    }
  );

  // =========================================================================
  // 2. PAYMENT GATEWAY WEBHOOK FIREWALL ROUTES
  //    Static IP/CIDR Allowlist + HMAC-SHA256 Signature + Replay Protection
  // =========================================================================
  const paymentProviders: PaymentWebhookProvider[] = ['esewa', 'khalti', 'fonepay', 'nchl'];
  for (const provider of paymentProviders) {
    app.post(
      `/api/webhooks/${provider}`,
      apiIpRateLimiter,
      requirePaymentWebhookSecurity(provider),
      validateStrictBody(paymentWebhookPayloadSchema),
      async (req: WebhookAuthenticatedRequest, res: Response) => {
        const payload = req.body as {
          transactionId: string;
          tenantSubdomain: string;
          amountNpr: number;
          status: string;
        };

        try {
          const tenant = await findTenantBySubdomain(payload.tenantSubdomain);
          if (!tenant) {
            res.status(404).json({ error: 'Target workspace tenant not found.' });
            return;
          }

          const result = await recordPaymentWebhookEvent({
            tenantId: tenant.id,
            provider,
            externalTxId: payload.transactionId,
            amountNpr: payload.amountNpr,
            sourceIp: req.webhookSourceIp || 'unknown',
          });

          res.status(result.duplicate ? 200 : 201).json({
            received: true,
            duplicate: result.duplicate,
            provider,
            transactionId: payload.transactionId,
          });
        } catch (err) {
          console.error(`Payment webhook processing failed (${provider}):`, err);
          res.status(500).json({ error: 'Failed to process payment callback.' });
        }
      }
    );
  }

  // =========================================================================
  // 2B. NEPAL IRD CBMS REAL-TIME API PROXY (/api/ird/cbms/*)
  //     Credentials stay strictly server-side; outbound host allowlisted to *.ird.gov.np
  // =========================================================================
  app.use('/api/ird/cbms', apiIpRateLimiter, createIrdCbmsRouter());


  // =========================================================================
  // 3. TENANT-ISOLATED PROTECTED /api/* ROUTES
  //    Per-IP & Per-Tenant Rate Limits (100 req/min) + Zero-Trust Tenant Auth
  //    + PostgreSQL RLS Transactions + Strict Zod Ingress + Explicit DTO Egress
  // =========================================================================
  const tenantRouter = express.Router();
  tenantRouter.use(apiIpRateLimiter);
  tenantRouter.use(apiTenantRateLimiter);
  tenantRouter.use(requireTenantAuth);

  // Dashboard Metrics (strictly scoped via RLS transaction + DTO)
  tenantRouter.get('/dashboard', async (req: TenantAuthenticatedRequest, res: Response) => {
    try {
      const stats = await getTenantDashboardStats(req.tenantId!);
      res.json({
        tenant: toTenantDto(req.tenant!),
        user: toUserDto(req.user!),
        metrics: stats,
      });
    } catch (err) {
      console.error('Failed to load tenant dashboard:', err);
      res.status(500).json({ error: 'Failed to load dashboard.' });
    }
  });

  // Paginated Customers
  tenantRouter.get('/customers', async (req: TenantAuthenticatedRequest, res: Response) => {
    const parsedQuery = paginationQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      res.status(400).json({ error: 'Invalid query parameters.' });
      return;
    }
    const { page, limit, search } = parsedQuery.data;
    try {
      const result = await listCustomersPaginated(req.tenantId!, page, limit, search);
      res.json({
        ...result,
        items: result.items.map(toCustomerDto),
      });
    } catch (err) {
      console.error('Failed to list customers:', err);
      res.status(500).json({ error: 'Failed to load customers.' });
    }
  });

  tenantRouter.post(
    '/customers',
    validateStrictBody(createCustomerSchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      try {
        const created = await createCustomer(req.tenantId!, req.body);
        res.status(201).json(toCustomerDto(created));
      } catch (err) {
        console.error('Failed to create customer:', err);
        res.status(500).json({ error: 'Failed to create customer.' });
      }
    }
  );

  tenantRouter.put(
    '/customers/:id',
    validateStrictBody(updateCustomerSchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      const idCheck = uuidParamSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        res.status(400).json({ error: 'Invalid customer ID format.' });
        return;
      }
      try {
        const updated = await updateCustomer(req.tenantId!, idCheck.data, req.body);
        if (!updated) {
          res.status(404).json({ error: 'Customer not found.' });
          return;
        }
        res.json(toCustomerDto(updated));
      } catch (err) {
        console.error('Failed to update customer:', err);
        res.status(500).json({ error: 'Failed to update customer.' });
      }
    }
  );

  tenantRouter.delete('/customers/:id', async (req: TenantAuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid customer ID format.' });
      return;
    }
    try {
      const removed = await deleteCustomer(req.tenantId!, idCheck.data);
      if (!removed) {
        res.status(404).json({ error: 'Customer not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      console.error('Failed to delete customer:', err);
      res.status(500).json({ error: 'Failed to delete customer.' });
    }
  });

  // Paginated Parts Inventory
  tenantRouter.get('/inventory', async (req: TenantAuthenticatedRequest, res: Response) => {
    const parsedQuery = paginationQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      res.status(400).json({ error: 'Invalid query parameters.' });
      return;
    }
    const { page, limit, search } = parsedQuery.data;
    try {
      const result = await listInventoryPaginated(req.tenantId!, page, limit, search);
      res.json({
        ...result,
        items: result.items.map(toInventoryDto),
      });
    } catch (err) {
      console.error('Failed to load inventory:', err);
      res.status(500).json({ error: 'Failed to load inventory.' });
    }
  });

  tenantRouter.post(
    '/inventory',
    validateStrictBody(upsertInventorySchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      try {
        const saved = await upsertInventoryItem(req.tenantId!, req.body);
        res.status(201).json(toInventoryDto(saved));
      } catch (err) {
        console.error('Failed to save inventory item:', err);
        res.status(500).json({ error: 'Failed to save inventory item.' });
      }
    }
  );

  tenantRouter.delete('/inventory/:id', async (req: TenantAuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid inventory item ID format.' });
      return;
    }
    try {
      const removed = await deleteInventoryItem(req.tenantId!, idCheck.data);
      if (!removed) {
        res.status(404).json({ error: 'Inventory item not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      console.error('Failed to delete inventory item:', err);
      res.status(500).json({ error: 'Failed to delete inventory item.' });
    }
  });

  // IRD VAT Invoices (Backed by PostgreSQL Immutable IRD Audit Lock Trigger)
  tenantRouter.get('/invoices', async (req: TenantAuthenticatedRequest, res: Response) => {
    const parsedQuery = paginationQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      res.status(400).json({ error: 'Invalid query parameters.' });
      return;
    }
    try {
      const result = await listInvoicesPaginated(
        req.tenantId!,
        parsedQuery.data.page,
        parsedQuery.data.limit
      );
      res.json({
        ...result,
        items: result.items.map(toInvoiceDto),
      });
    } catch (err) {
      console.error('Failed to load invoices:', err);
      res.status(500).json({ error: 'Failed to load invoices.' });
    }
  });

  tenantRouter.post(
    '/invoices',
    validateStrictBody(createInvoiceSchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      try {
        const cfg = await getTenantBillingConfig(req.tenantId!);
        const isManualInvoice = req.body.documentSource === 'manual_invoice';

        if (!isManualInvoice) {
          if (!cfg.ird_cbms_enabled || !cfg.enabled_modules.includes('billing')) {
            res.status(403).json({
              error:
                'Forbidden: Non-IRD tenants cannot generate CBMS/IRD electronic tax invoices. Record physical bills with documentSource="manual_invoice" or upgrade to IRD-Integrated billing.',
            });
            return;
          }
        } else {
          if (!cfg.enabled_modules.includes('sales_billing')) {
            res.status(403).json({
              error: 'Forbidden: Sales & Purchase module is not enabled for this workspace.',
            });
            return;
          }
          // Manual invoices must never claim CBMS/IRD electronic sync
          req.body.irdSynced = false;
        }

        const created = await createInvoice(req.tenantId!, req.body);
        res.status(201).json(toInvoiceDto(created));
      } catch (err) {
        console.error('Failed to create invoice:', err);
        res.status(500).json({ error: 'Failed to create invoice.' });
      }
    }
  );

  tenantRouter.patch(
    '/invoices/:id',
    validateStrictBody(updateInvoiceSchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      const idCheck = uuidParamSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        res.status(400).json({ error: 'Invalid invoice ID format.' });
        return;
      }
      try {
        const updated = await updateInvoice(req.tenantId!, idCheck.data, req.body);
        if (!updated) {
          res.status(404).json({ error: 'Invoice not found.' });
          return;
        }
        res.json(toInvoiceDto(updated));
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode || 500;
        if (statusCode === 403) {
          res.status(403).json({
            error:
              err instanceof Error
                ? err.message
                : 'IRD_AUDIT_LOCK: Finalized VAT invoices are immutable.',
          });
          return;
        }
        console.error('Failed to update invoice:', err);
        res.status(500).json({ error: 'Failed to update invoice.' });
      }
    }
  );

  tenantRouter.delete('/invoices/:id', async (req: TenantAuthenticatedRequest, res: Response) => {
    const idCheck = uuidParamSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid invoice ID format.' });
      return;
    }
    try {
      const removed = await deleteInvoice(req.tenantId!, idCheck.data);
      if (!removed) {
        res.status(404).json({ error: 'Invoice not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      const statusCode = (err as { statusCode?: number }).statusCode || 500;
      if (statusCode === 403) {
        res.status(403).json({
          error:
            err instanceof Error
              ? err.message
              : 'IRD_AUDIT_LOCK: Finalized VAT invoices cannot be deleted.',
        });
        return;
      }
      console.error('Failed to delete invoice:', err);
      res.status(500).json({ error: 'Failed to delete invoice.' });
    }
  });

  // Encrypted Tenant API Integrations (IRD CBMS, SMS Gateway, Payment Gateways)
  tenantRouter.get('/integrations', async (req: TenantAuthenticatedRequest, res: Response) => {
    try {
      const items = await listTenantIntegrations(req.tenantId!);
      res.json({ items: items.map(toIntegrationDto) });
    } catch (err) {
      console.error('Failed to load integrations:', err);
      res.status(500).json({ error: 'Failed to load integrations.' });
    }
  });

  tenantRouter.put(
    '/integrations/:provider',
    validateStrictBody(upsertIntegrationSchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      if (req.user?.role !== 'owner' && req.user?.role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: Only tenant admins can configure integrations.' });
        return;
      }
      const providerCheck = providerParamSchema.safeParse(req.params.provider);
      if (!providerCheck.success) {
        res.status(400).json({ error: 'Invalid integration provider name.' });
        return;
      }
      const rawCredentials =
        typeof req.body.credentials === 'string'
          ? req.body.credentials
          : JSON.stringify(req.body.credentials);

      try {
        const encrypted = encryptCredentials(rawCredentials);
        const saved = await upsertTenantIntegration(
          req.tenantId!,
          providerCheck.data,
          encrypted,
          req.body.isActive !== false
        );
        res.json(toIntegrationDto(saved));
      } catch (err) {
        console.error('Failed to save integration:', err);
        res.status(500).json({ error: 'Failed to save integration.' });
      }
    }
  );

  tenantRouter.delete(
    '/integrations/:provider',
    async (req: TenantAuthenticatedRequest, res: Response) => {
      if (req.user?.role !== 'owner' && req.user?.role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: Only tenant admins can remove integrations.' });
        return;
      }
      const providerCheck = providerParamSchema.safeParse(req.params.provider);
      if (!providerCheck.success) {
        res.status(400).json({ error: 'Invalid integration provider name.' });
        return;
      }
      try {
        const removed = await deleteTenantIntegration(req.tenantId!, providerCheck.data);
        if (!removed) {
          res.status(404).json({ error: 'Integration not found.' });
          return;
        }
        res.json({ deleted: true });
      } catch (err) {
        console.error('Failed to delete integration:', err);
        res.status(500).json({ error: 'Failed to delete integration.' });
      }
    }
  );

  // Sync active workshop customers & spare parts into tenant SQL records
  tenantRouter.post(
    '/sync/seed-tenant',
    validateStrictBody(seedTenantSchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      if (req.user?.role !== 'owner' && req.user?.role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: Only tenant admins can seed records.' });
        return;
      }
      try {
        const summary = await bulkSeedTenantRecords(
          req.tenantId!,
          req.body.customers,
          req.body.inventory
        );
        res.json(summary);
      } catch (err) {
        console.error('Failed to sync tenant data:', err);
        res.status(500).json({ error: 'Failed to sync tenant data.' });
      }
    }
  );

  // =========================================================================
  // Tenant Billing Configuration (Non-IRD vs IRD-Integrated) & Module Matrix
  // =========================================================================
  tenantRouter.get('/billing-config', async (req: TenantAuthenticatedRequest, res: Response) => {
    try {
      const cfg = await getTenantBillingConfig(req.tenantId!);
      res.json(toBillingConfigDto(cfg));
    } catch (err) {
      console.error('Failed to load billing config:', err);
      res.status(500).json({ error: 'Failed to load billing configuration.' });
    }
  });

  tenantRouter.put(
    '/billing-config',
    validateStrictBody(updateBillingConfigSchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      if (req.user?.role !== 'owner' && req.user?.role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: Only tenant admins can update billing configuration.' });
        return;
      }
      try {
        // Automatic encrypted backup before any module/billing configuration change
        const backup = await createEncryptedTenantBackup(req.tenantId!, {
          backupType: 'automatic_module_change',
          createdBy: req.user.email,
          notes: req.body.reason || 'Automatic pre-change backup before billing config update',
        });

        const updated = await upsertTenantBillingConfig(req.tenantId!, {
          ...req.body,
          updatedBy: req.user.email,
          backupId: backup.id,
        });
        res.json({
          billingConfig: toBillingConfigDto(updated),
          backup: toBackupDto(backup),
        });
      } catch (err) {
        console.error('Failed to update billing config:', err);
        res.status(500).json({ error: 'Failed to update billing configuration.' });
      }
    }
  );

  // =========================================================================
  // Encrypted Tenant Backups (AES-256-GCM + SHA-256 Verification + Restore)
  // =========================================================================
  tenantRouter.get('/backups', async (req: TenantAuthenticatedRequest, res: Response) => {
    try {
      const items = await listTenantBackupsDb(req.tenantId!);
      res.json({ items: items.map(toBackupDto) });
    } catch (err) {
      console.error('Failed to list tenant backups:', err);
      res.status(500).json({ error: 'Failed to load tenant backups.' });
    }
  });

  tenantRouter.post(
    '/backups',
    validateStrictBody(createBackupSchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      if (req.user?.role !== 'owner' && req.user?.role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: Only tenant admins can trigger backups.' });
        return;
      }
      try {
        const created = await createEncryptedTenantBackup(req.tenantId!, {
          backupType: req.body.backupType,
          createdBy: req.user.email,
          notes: req.body.notes,
        });
        res.status(201).json(toBackupDto(created));
      } catch (err) {
        console.error('Failed to create tenant backup:', err);
        res.status(500).json({ error: 'Failed to create encrypted backup.' });
      }
    }
  );

  tenantRouter.post(
    '/backups/:id/verify',
    async (req: TenantAuthenticatedRequest, res: Response) => {
      if (req.user?.role !== 'owner' && req.user?.role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: Only tenant admins can verify backups.' });
        return;
      }
      const idCheck = uuidParamSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        res.status(400).json({ error: 'Invalid backup ID format.' });
        return;
      }
      try {
        const result = await verifyTenantBackupDb(req.tenantId!, idCheck.data, req.user.email);
        if (!result.backup) {
          res.status(404).json({ error: 'Backup not found for this tenant.' });
          return;
        }
        res.json({
          verified: result.verified,
          reason: result.reason ?? null,
          backup: toBackupDto(result.backup),
        });
      } catch (err) {
        console.error('Failed to verify backup:', err);
        res.status(500).json({ error: 'Failed to verify backup integrity.' });
      }
    }
  );

  tenantRouter.post(
    '/backups/:id/restore',
    validateStrictBody(restoreBackupSchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      if (req.user?.role !== 'owner' && req.user?.role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: Only tenant admins can restore backups.' });
        return;
      }
      const idCheck = uuidParamSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        res.status(400).json({ error: 'Invalid backup ID format.' });
        return;
      }
      try {
        const result = await restoreTenantBackupDb(req.tenantId!, idCheck.data, req.user.email);
        if (!result.restored || !result.billingConfig) {
          res.status(400).json({ error: result.reason || 'Backup restore failed verification.' });
          return;
        }
        res.json({
          restored: true,
          billingConfig: toBillingConfigDto(result.billingConfig),
        });
      } catch (err) {
        console.error('Failed to restore backup:', err);
        res.status(500).json({ error: 'Failed to restore tenant backup.' });
      }
    }
  );

  // =========================================================================
  // Zero-Loss Non-IRD <-> IRD Migration & Controlled Deactivation Routes
  // =========================================================================
  tenantRouter.get('/migrations', async (req: TenantAuthenticatedRequest, res: Response) => {
    try {
      const items = await listTenantMigrationsDb(req.tenantId!);
      res.json({ items: items.map(toMigrationDto) });
    } catch (err) {
      console.error('Failed to list tenant migrations:', err);
      res.status(500).json({ error: 'Failed to load migration history.' });
    }
  });

  tenantRouter.post(
    '/migrations/upgrade-to-ird',
    validateStrictBody(upgradeToIrdSchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      if (req.user?.role !== 'owner' && req.user?.role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: Only tenant admins can run billing migrations.' });
        return;
      }
      try {
        const result = await upgradeTenantToIrdDb(req.tenantId!, {
          ...req.body,
          performedBy: req.user.email,
        });
        res.status(result.success ? 200 : 409).json({
          success: result.success,
          billingConfig: toBillingConfigDto(result.billingConfig),
          backup: toBackupDto(result.backup),
          migration: toMigrationDto(result.migration),
        });
      } catch (err) {
        console.error('IRD upgrade migration failed:', err);
        res.status(500).json({ error: 'Failed to execute Non-IRD to IRD migration.' });
      }
    }
  );

  tenantRouter.post(
    '/migrations/deactivate-ird',
    validateStrictBody(deactivateIrdSchema),
    async (req: TenantAuthenticatedRequest, res: Response) => {
      if (req.user?.role !== 'owner' && req.user?.role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: Only tenant admins can deactivate IRD billing.' });
        return;
      }
      try {
        const result = await deactivateTenantIrdDb(req.tenantId!, {
          performedBy: req.user.email,
          reason: req.body.reason,
        });
        res.json({
          billingConfig: toBillingConfigDto(result.billingConfig),
          backup: toBackupDto(result.backup),
          migration: toMigrationDto(result.migration),
        });
      } catch (err) {
        console.error('Controlled IRD deactivation failed:', err);
        res.status(500).json({ error: 'Failed to deactivate IRD billing.' });
      }
    }
  );

  // Security & Compliance Audit Trail
  tenantRouter.get('/audit-logs', async (req: TenantAuthenticatedRequest, res: Response) => {
    try {
      const items = await listTenantAuditLogsDb(req.tenantId!, 100);
      res.json({ items: items.map(toAuditLogDto) });
    } catch (err) {
      console.error('Failed to load audit logs:', err);
      res.status(500).json({ error: 'Failed to load audit logs.' });
    }
  });

  // Unified Finance, Cash/Bank Accounts, Allocations, Expenses, Supplier Payments & Cashier Day Close APIs
  tenantRouter.use('/finance', createFinanceRouter());

  // Unified Read-Only Reports Engine APIs (tenant-scoped, permission-enforced, audited)
  tenantRouter.use('/reports', createReportRouter());

  app.use('/api', tenantRouter);

  // =========================================================================
  // 4. VITE MIDDLEWARE (DEV) OR STATIC ASSETS (PROD)
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AutoCraft Pro server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
