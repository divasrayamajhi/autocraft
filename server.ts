import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import {
  bulkSeedTenantRecords,
  createCustomer,
  createInvoice,
  createTenantWithOwner,
  deleteCustomer,
  deleteInventoryItem,
  deleteInvoice,
  deleteTenantIntegration,
  findTenantBySubdomain,
  getTenantDashboardStats,
  listCustomersPaginated,
  listInventoryPaginated,
  listInvoicesPaginated,
  listTenantIntegrations,
  recordPaymentWebhookEvent,
  updateCustomer,
  updateInvoice,
  upsertInventoryItem,
  upsertTenantIntegration,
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
import {
  createCustomerSchema,
  createInvoiceSchema,
  paginationQuerySchema,
  paymentWebhookPayloadSchema,
  providerParamSchema,
  registerTenantSchema,
  seedTenantSchema,
  toCustomerDto,
  toIntegrationDto,
  toInventoryDto,
  toInvoiceDto,
  toTenantDto,
  toUserDto,
  updateCustomerSchema,
  updateInvoiceSchema,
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

  app.use('/api', tenantRouter);

  // =========================================================================
  // 4. VITE MIDDLEWARE (DEV) OR STATIC ASSETS (PROD)
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
