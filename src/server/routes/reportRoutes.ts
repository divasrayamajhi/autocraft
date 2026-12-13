import express, { type Response } from 'express';
import { z } from 'zod';
import {
  canExportReport,
  canViewReport,
  resolveReportPermissions,
} from '../../reports/permissions.ts';
import {
  REPORT_CATEGORIES,
  REPORT_REGISTRY,
  getReportByKeyOrRoute,
} from '../../reports/registry.ts';
import {
  MAX_EXPORT_ROWS,
  ReportExecutionError,
  executeReport,
  invalidateTenantReportCache,
  shouldAuditReportRun,
} from '../../reports/reportEngine.ts';
import type {
  ReportDataSource,
  ReportFilterValues,
  SavedReportSearch,
} from '../../reports/types.ts';
import { buildCsvString } from '../../utils/documentExport.ts';
import type { TenantAuthenticatedRequest } from '../middleware/tenantAuth.ts';

export interface ReportAuditLogEntry {
  id: string;
  tenantId: string;
  userId: string;
  userEmail: string;
  userRole: string;
  action: 'REPORT_RUN' | 'REPORT_EXPORT';
  reportKey: string;
  reportName: string;
  category: string;
  format?: 'csv' | 'xlsx' | 'json';
  filters: ReportFilterValues;
  rowCount: number;
  timestamp: string;
}

// Per-tenant isolated stores keyed strictly by server-verified req.tenantId
const tenantDataSources = new Map<string, ReportDataSource>();
const tenantSavedSearches = new Map<string, SavedReportSearch[]>();
const tenantReportAuditLogs = new Map<string, ReportAuditLogEntry[]>();

export function registerTenantReportDataSource(tenantId: string, ds: ReportDataSource): void {
  tenantDataSources.set(tenantId, { ...ds, tenantId });
  invalidateTenantReportCache(tenantId);
}

export function getTenantReportAuditLogs(tenantId: string): ReportAuditLogEntry[] {
  return [...(tenantReportAuditLogs.get(tenantId) || [])];
}

function recordReportAudit(entry: Omit<ReportAuditLogEntry, 'id' | 'timestamp'>): ReportAuditLogEntry {
  const full: ReportAuditLogEntry = {
    ...entry,
    id: `rpt-aud-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
  };
  const list = tenantReportAuditLogs.get(entry.tenantId) || [];
  list.unshift(full);
  if (list.length > 2000) list.length = 2000;
  tenantReportAuditLogs.set(entry.tenantId, list);
  return full;
}

function createEmptyTenantDataSource(tenantId: string): ReportDataSource {
  return {
    tenantId,
    isIrdMode: false,
    profile: {
      name: 'AutocraftPro Workshop',
      legalEntityName: 'AutocraftPro Workshop',
      panVatNumber: '',
      address: '',
      city: '',
      district: '',
      province: '',
      contactNumber: '',
      email: '',
      website: '',
      fiscalYear: '2082/2083',
      irdCbmsEnabled: false,
      irdApiUrl: '',
      irdUsername: '',
      currencySymbol: 'Rs.',
      currencyCode: 'NPR',
      defaultVatRate: 13,
    },
    customers: [],
    suppliers: [],
    parts: [],
    servicePriceBook: [],
    bays: [],
    technicians: [],
    jobCards: [],
    appointments: [],
    invoices: [],
    manualInvoices: [],
    manualSalesPayments: [],
    manualSalesReturns: [],
    partsQuotations: [],
    partsSalesOrders: [],
    partsSalesReturns: [],
    deliveryChallans: [],
    purchaseOrders: [],
    purchaseReturns: [],
    expenses: [],
    supplierPayments: [],
    paymentAllocations: [],
    financialAccounts: [],
    glAccounts: [],
    journalEntries: [],
    vatLedger: [],
    cashierVouchers: [],
    cashierDayCloses: [],
    bankReconciliations: [],
    lettersOfCredit: [],
    importCostings: [],
    warrantyClaims: [],
    insuranceClaims: [],
    readyNotifications: [],
  };
}

function hasClientTenantIdOverride(req: TenantAuthenticatedRequest): boolean {
  const q = req.query || {};
  const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  return (
    'tenant_id' in q ||
    'tenantId' in q ||
    'tenant_id' in b ||
    'tenantId' in b ||
    (b.filters && typeof b.filters === 'object' && ('tenant_id' in (b.filters as Record<string, unknown>) || 'tenantId' in (b.filters as Record<string, unknown>)))
  );
}

const categoryParamSchema = z.enum(['finance', 'sales', 'purchase', 'inventory', 'service']);
const slugParamSchema = z.string().regex(/^[a-z0-9_-]{2,80}$/);

const runRequestSchema = z
  .object({
    filters: z.record(z.string(), z.unknown()).optional().default({}),
    page: z.number().int().min(1).max(10000).optional().default(1),
    pageSize: z.number().int().min(10).max(200).optional().default(50),
    sortBy: z.string().max(64).optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

const exportRequestSchema = z
  .object({
    filters: z.record(z.string(), z.unknown()).optional().default({}),
    format: z.enum(['csv', 'xlsx', 'json']).optional().default('csv'),
    sortBy: z.string().max(64).optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
    visibleColumns: z.array(z.string().max(64)).max(50).optional(),
  })
  .strict();

const savedSearchCreateSchema = z
  .object({
    reportKey: z.string().min(3).max(80),
    name: z.string().trim().min(1).max(80),
    filters: z.record(z.string(), z.unknown()),
    sharedWithRole: z.string().max(40).optional(),
  })
  .strict();

export function createReportRouter(): express.Router {
  const router = express.Router();

  // Reject any client-supplied tenant_id / tenantId across every report endpoint
  router.use((req: TenantAuthenticatedRequest, res: Response, next) => {
    if (!req.tenantId || !req.user) {
      res.status(401).json({ error: 'Authenticated tenant session is required.' });
      return;
    }
    if (hasClientTenantIdOverride(req)) {
      res.status(400).json({ error: 'tenant_id must not be supplied by the client.' });
      return;
    }
    next();
  });

  // GET /api/reports/registry — returns categories and reports permitted for the authenticated role
  router.get('/registry', (req: TenantAuthenticatedRequest, res: Response) => {
    const perms = resolveReportPermissions({ role: req.user?.role });
    const ds = tenantDataSources.get(req.tenantId!) || createEmptyTenantDataSource(req.tenantId!);
    const isAdmin = req.user?.role === 'owner' || req.user?.role === 'admin';

    const reports = REPORT_REGISTRY.filter((r) => {
      if (r.coverageStatus === 'blocked') return isAdmin;
      return canViewReport(perms, r);
    }).map((r) => ({
      code: r.code,
      key: r.key,
      slug: r.slug,
      category: r.category,
      name: r.name,
      description: r.description,
      template: r.template,
      coverageStatus: r.coverageStatus,
      blockedReason: r.blockedReason,
      reusesExistingTarget: r.reusesExistingTarget,
      canExport: r.coverageStatus !== 'blocked' && canExportReport(perms, r),
      isStatutory: r.isStatutory,
      supportsChart: r.supportsChart,
    }));

    const activeCategories = REPORT_CATEGORIES.filter((c) =>
      reports.some((r) => r.category === c.id && r.coverageStatus !== 'blocked')
    );

    res.json({
      isIrdMode: ds.isIrdMode,
      categories: activeCategories,
      reports,
    });
  });

  // GET /api/reports/audit-logs — tenant-scoped report run & export audit trail (admin/owner/accountant only)
  router.get('/audit-logs', (req: TenantAuthenticatedRequest, res: Response) => {
    const role = (req.user?.role || '').toLowerCase();
    if (role !== 'owner' && role !== 'admin' && role !== 'accountant') {
      res.status(403).json({ error: 'Forbidden: report audit logs require admin or accountant role.' });
      return;
    }
    res.json({ items: getTenantReportAuditLogs(req.tenantId!).slice(0, 200) });
  });

  // GET /api/reports/saved-searches
  router.get('/saved-searches', (req: TenantAuthenticatedRequest, res: Response) => {
    const all = tenantSavedSearches.get(req.tenantId!) || [];
    const reportKey = typeof req.query.reportKey === 'string' ? req.query.reportKey : undefined;
    const mine = all.filter(
      (s) =>
        s.tenantId === req.tenantId &&
        (s.userId === req.user!.id || (s.sharedWithRole && s.sharedWithRole === req.user!.role)) &&
        (!reportKey || s.reportKey === reportKey)
    );
    res.json({ items: mine });
  });

  // POST /api/reports/saved-searches
  router.post('/saved-searches', (req: TenantAuthenticatedRequest, res: Response) => {
    const parsed = savedSearchCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid saved search payload.', details: parsed.error.flatten() });
      return;
    }
    const report = getReportByKeyOrRoute(parsed.data.reportKey);
    if (!report || report.coverageStatus === 'blocked') {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const perms = resolveReportPermissions({ role: req.user?.role });
    if (!canViewReport(perms, report)) {
      res.status(403).json({ error: 'Forbidden: cannot save search for an unauthorized report.' });
      return;
    }

    const item: SavedReportSearch = {
      id: `srch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      tenantId: req.tenantId!,
      userId: req.user!.id,
      reportKey: report.key,
      name: parsed.data.name,
      filters: parsed.data.filters as ReportFilterValues,
      sharedWithRole: parsed.data.sharedWithRole,
      createdAt: new Date().toISOString(),
    };

    const list = tenantSavedSearches.get(req.tenantId!) || [];
    list.unshift(item);
    tenantSavedSearches.set(req.tenantId!, list);
    res.status(201).json({ item });
  });

  // DELETE /api/reports/saved-searches/:id
  router.delete('/saved-searches/:id', (req: TenantAuthenticatedRequest, res: Response) => {
    const list = tenantSavedSearches.get(req.tenantId!) || [];
    const idx = list.findIndex(
      (s) =>
        s.id === req.params.id &&
        s.tenantId === req.tenantId &&
        (s.userId === req.user!.id || req.user!.role === 'owner' || req.user!.role === 'admin')
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Saved search not found.' });
      return;
    }
    list.splice(idx, 1);
    tenantSavedSearches.set(req.tenantId!, list);
    res.json({ deleted: true });
  });

  // POST /api/reports/:category/:slug/run
  router.post('/:category/:slug/run', (req: TenantAuthenticatedRequest, res: Response) => {
    const catCheck = categoryParamSchema.safeParse(req.params.category);
    const slugCheck = slugParamSchema.safeParse(req.params.slug);
    if (!catCheck.success || !slugCheck.success) {
      res.status(400).json({ error: 'Invalid report category or identifier.' });
      return;
    }
    const bodyCheck = runRequestSchema.safeParse(req.body || {});
    if (!bodyCheck.success) {
      res.status(400).json({ error: 'Invalid report run parameters.', details: bodyCheck.error.flatten() });
      return;
    }

    const report = getReportByKeyOrRoute(catCheck.data, slugCheck.data);
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (report.coverageStatus === 'blocked') {
      res.status(422).json({ error: report.blockedReason || 'Report is blocked due to missing source data.' });
      return;
    }

    const perms = resolveReportPermissions({ role: req.user?.role });
    if (!canViewReport(perms, report)) {
      res.status(403).json({ error: `Forbidden: missing permission ${report.permission}` });
      return;
    }

    const ds = tenantDataSources.get(req.tenantId!) || createEmptyTenantDataSource(req.tenantId!);

    try {
      const result = executeReport(
        {
          reportKey: report.key,
          filters: bodyCheck.data.filters as ReportFilterValues,
          page: bodyCheck.data.page,
          pageSize: bodyCheck.data.pageSize,
          sortBy: bodyCheck.data.sortBy,
          sortDir: bodyCheck.data.sortDir,
        },
        ds,
        perms
      );

      if (shouldAuditReportRun(report) && !result.validationError) {
        recordReportAudit({
          tenantId: req.tenantId!,
          userId: req.user!.id,
          userEmail: req.user!.email,
          userRole: req.user!.role,
          action: 'REPORT_RUN',
          reportKey: report.key,
          reportName: report.name,
          category: report.category,
          filters: result.appliedFilters,
          rowCount: result.totalRowCount,
        });
      }

      res.json(result);
    } catch (err) {
      if (err instanceof ReportExecutionError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to execute report.' });
    }
  });

  // POST /api/reports/:category/:slug/export
  router.post('/:category/:slug/export', (req: TenantAuthenticatedRequest, res: Response) => {
    const catCheck = categoryParamSchema.safeParse(req.params.category);
    const slugCheck = slugParamSchema.safeParse(req.params.slug);
    if (!catCheck.success || !slugCheck.success) {
      res.status(400).json({ error: 'Invalid report category or identifier.' });
      return;
    }
    const bodyCheck = exportRequestSchema.safeParse(req.body || {});
    if (!bodyCheck.success) {
      res.status(400).json({ error: 'Invalid export request.', details: bodyCheck.error.flatten() });
      return;
    }

    const report = getReportByKeyOrRoute(catCheck.data, slugCheck.data);
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (report.coverageStatus === 'blocked') {
      res.status(422).json({ error: report.blockedReason || 'Report is blocked due to missing source data.' });
      return;
    }

    const perms = resolveReportPermissions({ role: req.user?.role });
    if (!canExportReport(perms, report)) {
      res.status(403).json({ error: `Forbidden: missing export permission ${report.exportPermission}` });
      return;
    }

    const ds = tenantDataSources.get(req.tenantId!) || createEmptyTenantDataSource(req.tenantId!);

    try {
      const result = executeReport(
        {
          reportKey: report.key,
          filters: bodyCheck.data.filters as ReportFilterValues,
          sortBy: bodyCheck.data.sortBy,
          sortDir: bodyCheck.data.sortDir,
          exportAll: true,
        },
        ds,
        perms,
        { bypassCache: true }
      );

      if (result.validationError) {
        res.status(400).json({ error: result.validationError });
        return;
      }

      if (result.totalRowCount > MAX_EXPORT_ROWS) {
        res.status(413).json({
          error: `Export exceeds the ${MAX_EXPORT_ROWS.toLocaleString()} row limit (${result.totalRowCount.toLocaleString()} rows). Please narrow your date range or filters.`,
        });
        return;
      }

      // Always audit every report export (§3.5)
      recordReportAudit({
        tenantId: req.tenantId!,
        userId: req.user!.id,
        userEmail: req.user!.email,
        userRole: req.user!.role,
        action: 'REPORT_EXPORT',
        reportKey: report.key,
        reportName: report.name,
        category: report.category,
        format: bodyCheck.data.format,
        filters: result.appliedFilters,
        rowCount: result.rows.length,
      });

      const visibleSet = bodyCheck.data.visibleColumns?.length
        ? new Set(bodyCheck.data.visibleColumns)
        : null;
      // Only ever allow columns that passed permission stripping
      const exportCols = result.columns.filter((c) => !visibleSet || visibleSet.has(c.key));

      if (bodyCheck.data.format === 'json') {
        res.json({
          reportKey: result.reportKey,
          reportName: result.reportName,
          generatedAt: result.generatedAt,
          columns: exportCols,
          rows: result.rows,
          totals: result.totals,
        });
        return;
      }

      const headers = exportCols.map((c) => c.label);
      const dataRows: Array<Array<string | number>> = result.rows.map((row) =>
        exportCols.map((c) => {
          const val = row[c.key];
          if (val === undefined || val === null) return '';
          if (typeof val === 'number') return val;
          if (typeof val === 'boolean') return val ? 'Yes' : 'No';
          return String(val);
        })
      );
      if (Object.keys(result.totals).length > 0) {
        dataRows.push(
          exportCols.map((c, idx) =>
            idx === 0 ? 'TOTAL' : result.totals[c.key] !== undefined ? result.totals[c.key] : ''
          )
        );
      }

      const csv = buildCsvString(headers, dataRows);
      const safeSlug = report.slug.replace(/[^a-z0-9-]/gi, '-');
      const dateStamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-${dateStamp}.csv"`);
      res.send(csv);
    } catch (err) {
      if (err instanceof ReportExecutionError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: 'Failed to export report.' });
    }
  });

  return router;
}
