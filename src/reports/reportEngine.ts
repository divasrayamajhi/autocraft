import { getTodayAd } from '../utils/nepaliDate.ts';
import {
  MAX_REPORT_RANGE_DAYS,
  resolveDatePreset,
  validateDateRangeBounds,
} from './datePresets.ts';
import { FINANCE_HANDLERS, type HandlerOutput } from './handlers/financeHandlers.ts';
import {
  applyGroupingWithSubtotals,
  applyQuickSearch,
  asArray,
  computeFullTotals,
  sortDataRows,
} from './handlers/helpers.ts';
import { INVENTORY_SERVICE_HANDLERS } from './handlers/inventoryServiceHandlers.ts';
import { SALES_PURCHASE_HANDLERS } from './handlers/salesPurchaseHandlers.ts';
import {
  canViewReport,
  filterColumnsAndRowsByPermissions,
  getPermissionMaskKey,
  type EffectiveReportPermissions,
} from './permissions.ts';
import { REPORT_BY_KEY } from './registry.ts';
import type {
  DatePresetKey,
  ReportDataSource,
  ReportDefinition,
  ReportEntityType,
  ReportFilterValues,
  ReportRunRequest,
  ReportRunResponse,
} from './types.ts';

export const MAX_EXPORT_ROWS = 50000;
export const DEFAULT_PAGE_SIZE = 50;
const CACHE_TTL_MS = 15_000;

const ALL_HANDLERS: Record<
  string,
  (ds: ReportDataSource, filters: ReportFilterValues) => HandlerOutput
> = {
  ...FINANCE_HANDLERS,
  ...SALES_PURCHASE_HANDLERS,
  ...INVENTORY_SERVICE_HANDLERS,
};

// Reports that perform custom aggregation on `group_by` inside their own handler
const INTERNAL_GROUPING_REPORTS = new Set<string>([
  'sales.sales_report',
  'service.service_summary',
]);

interface CacheEntry {
  expiresAt: number;
  response: ReportRunResponse;
}

// Strict per-tenant cache map: outer key is tenantId so tenants can NEVER cross-read cached results
const tenantReportCache = new Map<string, Map<string, CacheEntry>>();

export function invalidateTenantReportCache(tenantId: string): void {
  tenantReportCache.delete(tenantId);
}

export function clearAllReportCaches(): void {
  tenantReportCache.clear();
}

export function shouldAuditReportRun(report: ReportDefinition): boolean {
  return (
    report.category === 'finance' ||
    Boolean(report.requiresContactPermission) ||
    report.columns.some((c) => c.requiresPermission === 'reports.view_contact_details')
  );
}

export function getDefaultFiltersForReport(report: ReportDefinition): ReportFilterValues {
  const today = getTodayAd();
  const defaults: ReportFilterValues = {};

  for (const f of report.filters) {
    if (f.type === 'date_range') {
      const preset = (f.defaultValue as DatePresetKey) || 'this_fiscal_year';
      const resolved = resolveDatePreset(preset, today);
      defaults.date_preset = preset;
      defaults.date_from = resolved.from;
      defaults.date_to = resolved.to;
    } else if (f.type === 'as_of_date') {
      defaults.as_of_date = today;
    } else if (f.defaultValue !== undefined) {
      defaults[f.key] = f.defaultValue;
    }
  }

  if (report.defaultGroupBy) {
    defaults.group_by = report.defaultGroupBy;
  }

  return defaults;
}

export interface EntitySearchOption {
  value: string;
  label: string;
  sublabel?: string;
}

export function getEntitySearchOptions(
  entity: ReportEntityType,
  ds: ReportDataSource
): EntitySearchOption[] {
  switch (entity) {
    case 'customer':
      return (ds.customers || []).map((c) => ({
        value: c.id,
        label: c.name,
        sublabel: c.panVatNumber || c.panNumber || c.customerType,
      }));
    case 'supplier':
      return (ds.suppliers || []).map((s) => ({
        value: s.id,
        label: s.name,
        sublabel: s.panVatNumber || s.address || 'Supplier',
      }));
    case 'item':
      return (ds.parts || []).map((p) => ({
        value: p.id,
        label: `${p.sku || p.partNumber} — ${p.name}`,
        sublabel: `${p.category} · Stock: ${p.currentStock} ${p.unit}`,
      }));
    case 'vehicle': {
      const seen = new Set<string>();
      const opts: EntitySearchOption[] = [];
      for (const c of ds.customers || []) {
        for (const v of c.vehicles || []) {
          if (!v.registrationNumber || seen.has(v.registrationNumber)) continue;
          seen.add(v.registrationNumber);
          opts.push({
            value: v.registrationNumber,
            label: `${v.registrationNumber} — ${v.make} ${v.model}`,
            sublabel: c.name,
          });
        }
      }
      for (const jc of ds.jobCards || []) {
        const reg = jc.vehicle?.registrationNumber;
        if (!reg || seen.has(reg)) continue;
        seen.add(reg);
        opts.push({
          value: reg,
          label: `${reg} — ${jc.vehicle.make} ${jc.vehicle.model}`,
          sublabel: jc.customerName,
        });
      }
      return opts;
    }
    case 'gl_account':
      return (ds.glAccounts || []).map((a) => ({
        value: a.accountCode,
        label: `${a.accountCode} — ${a.accountName}`,
        sublabel: a.category,
      }));
    case 'cash_account':
      return (ds.financialAccounts || [])
        .filter((a) => a.accountType === 'cash')
        .map((a) => ({
          value: a.id,
          label: `${a.displayName} (${a.code})`,
          sublabel: `GL ${a.glAccountCode}`,
        }));
    case 'bank_account':
      return (ds.financialAccounts || [])
        .filter((a) => a.accountType === 'bank')
        .map((a) => ({
          value: a.id,
          label: `${a.displayName} (${a.code})`,
          sublabel: `${a.bankName || 'Bank'} · GL ${a.glAccountCode}`,
        }));
    case 'financial_account':
      return (ds.financialAccounts || []).map((a) => ({
        value: a.id,
        label: `${a.displayName} (${a.code})`,
        sublabel: `${a.accountType.toUpperCase()} · GL ${a.glAccountCode}`,
      }));
    case 'technician':
      return (ds.technicians || []).map((t) => ({
        value: t.id,
        label: t.name,
        sublabel: t.specialization,
      }));
    case 'lc':
      return (ds.lettersOfCredit || []).map((lc) => ({
        value: lc.id,
        label: `${lc.lcNumber} — ${lc.supplierName}`,
        sublabel: `${lc.issuingBank} (${lc.currency})`,
      }));
    case 'bay':
      return (ds.bays || []).map((b) => ({
        value: b.bayNumber,
        label: `${b.bayNumber} — ${b.name}`,
        sublabel: b.status,
      }));
    default:
      return [];
  }
}

export class ReportExecutionError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'ReportExecutionError';
    this.statusCode = statusCode;
  }
}

function normalizeAppliedFilters(
  report: ReportDefinition,
  rawFilters: ReportFilterValues
): ReportFilterValues {
  const defaults = getDefaultFiltersForReport(report);
  const merged: ReportFilterValues = { ...defaults, ...rawFilters };

  // If date_preset is specified and not 'custom', re-resolve if date_from/date_to missing
  const hasDateRange = report.filters.some((f) => f.type === 'date_range');
  if (hasDateRange) {
    const preset = (merged.date_preset as DatePresetKey) || 'this_fiscal_year';
    if (preset !== 'custom' && (!merged.date_from || !merged.date_to)) {
      const resolved = resolveDatePreset(preset);
      merged.date_from = resolved.from;
      merged.date_to = resolved.to;
    }
  }

  return merged;
}

export function executeReport(
  request: ReportRunRequest,
  ds: ReportDataSource,
  perms: EffectiveReportPermissions,
  options?: { bypassCache?: boolean }
): ReportRunResponse {
  const report = REPORT_BY_KEY.get(request.reportKey);
  if (!report) {
    throw new ReportExecutionError(`Unknown report key: ${request.reportKey}`, 404);
  }

  if (report.coverageStatus === 'blocked') {
    throw new ReportExecutionError(
      report.blockedReason || `Report "${report.name}" is blocked due to missing source data.`,
      422
    );
  }

  if (!canViewReport(perms, report)) {
    throw new ReportExecutionError(
      `Forbidden: you do not have permission (${report.permission}) to view "${report.name}".`,
      403
    );
  }

  const handler = ALL_HANDLERS[report.key];
  if (!handler) {
    throw new ReportExecutionError(`No execution handler registered for ${report.key}`, 500);
  }

  const appliedFilters = normalizeAppliedFilters(report, request.filters || {});
  const page = Math.max(1, Number(request.page || 1));
  const pageSize = Math.min(200, Math.max(10, Number(request.pageSize || DEFAULT_PAGE_SIZE)));
  const exportAll = Boolean(request.exportAll);

  // Validate required filters
  for (const f of report.filters) {
    if (f.irdOnly && !ds.isIrdMode) continue;
    if (!f.required) continue;

    if (f.type === 'date_range') {
      const check = validateDateRangeBounds(
        String(appliedFilters.date_from || ''),
        String(appliedFilters.date_to || ''),
        report.maxDateRangeDays || MAX_REPORT_RANGE_DAYS
      );
      if (!check.valid) {
        return {
          reportKey: report.key,
          reportName: report.name,
          category: report.category,
          template: report.template,
          generatedAt: new Date().toISOString(),
          isIrdMode: ds.isIrdMode,
          appliedFilters,
          columns: [],
          rows: [],
          totalRowCount: 0,
          page,
          pageSize,
          totals: {},
          validationError: check.error,
        };
      }
    } else if (f.type === 'as_of_date') {
      const asOf = String(appliedFilters.as_of_date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
        return {
          reportKey: report.key,
          reportName: report.name,
          category: report.category,
          template: report.template,
          generatedAt: new Date().toISOString(),
          isIrdMode: ds.isIrdMode,
          appliedFilters,
          columns: [],
          rows: [],
          totalRowCount: 0,
          page,
          pageSize,
          totals: {},
          validationError: `Valid ${f.label} (YYYY-MM-DD) is required.`,
        };
      }
    } else {
      const vals = asArray(appliedFilters[f.key]);
      if (vals.length === 0) {
        return {
          reportKey: report.key,
          reportName: report.name,
          category: report.category,
          template: report.template,
          generatedAt: new Date().toISOString(),
          isIrdMode: ds.isIrdMode,
          appliedFilters,
          columns: [],
          rows: [],
          totalRowCount: 0,
          page,
          pageSize,
          totals: {},
          validationError: `Please select "${f.label}" to run ${report.name}.`,
        };
      }
    }
  }

  // Also check optional date range bounds if provided
  if (appliedFilters.date_from && appliedFilters.date_to) {
    const check = validateDateRangeBounds(
      String(appliedFilters.date_from),
      String(appliedFilters.date_to),
      report.maxDateRangeDays || MAX_REPORT_RANGE_DAYS
    );
    if (!check.valid) {
      return {
        reportKey: report.key,
        reportName: report.name,
        category: report.category,
        template: report.template,
        generatedAt: new Date().toISOString(),
        isIrdMode: ds.isIrdMode,
        appliedFilters,
        columns: [],
        rows: [],
        totalRowCount: 0,
        page,
        pageSize,
        totals: {},
        validationError: check.error,
      };
    }
  }

  // Tenant-scoped cache lookup (keyed strictly by tenantId + reportKey + permission mask + params)
  const cacheKey = `${report.key}::${ds.isIrdMode ? 'IRD' : 'NON'}::${getPermissionMaskKey(perms)}::${JSON.stringify({
    appliedFilters,
    page: exportAll ? 'ALL' : page,
    pageSize: exportAll ? MAX_EXPORT_ROWS : pageSize,
    sortBy: request.sortBy || '',
    sortDir: request.sortDir || '',
  })}`;

  if (!options?.bypassCache) {
    const tenantBucket = tenantReportCache.get(ds.tenantId);
    const hit = tenantBucket?.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.response;
    }
  }

  // Execute read-only handler
  const rawResult = handler(ds, appliedFilters);

  // Strip disallowed columns & sensitive keys FIRST so quick_search and totals cannot leak restricted fields
  const initialTotals = computeFullTotals(rawResult.rows, report.totals || []);
  const stripped = filterColumnsAndRowsByPermissions(
    report.columns,
    rawResult.rows,
    initialTotals,
    perms,
    ds.isIrdMode
  );

  // Quick search across permitted columns only
  let workingRows = applyQuickSearch(
    stripped.rows,
    stripped.columns,
    typeof appliedFilters.quick_search === 'string' ? appliedFilters.quick_search : undefined
  );

  // Recompute full-set totals AFTER quick search and BEFORE pagination / grouping
  const permittedTotalKeys = (report.totals || []).filter((k) =>
    stripped.columns.some((c) => c.key === k)
  );
  const fullTotals = computeFullTotals(workingRows, permittedTotalKeys);

  // Sorting (preserves opening/closing/group_header rows)
  const sortBy = request.sortBy || report.defaultSort?.column;
  const sortDir = request.sortDir || report.defaultSort?.direction || 'asc';
  if (sortBy && stripped.columns.some((c) => c.key === sortBy)) {
    workingRows = sortDataRows(workingRows, sortBy, sortDir);
  }

  // Optional post-grouping with subtotals (for document registers like S1, P7)
  const groupByField = typeof appliedFilters.group_by === 'string' ? appliedFilters.group_by : undefined;
  if (
    groupByField &&
    groupByField !== 'none' &&
    report.groupByOptions &&
    !INTERNAL_GROUPING_REPORTS.has(report.key)
  ) {
    const labelCol = stripped.columns[0]?.key || 'date';
    workingRows = applyGroupingWithSubtotals(workingRows, groupByField, permittedTotalKeys, labelCol);
  }

  const totalRowCount = workingRows.length;
  const pagedRows = exportAll
    ? workingRows.slice(0, MAX_EXPORT_ROWS)
    : workingRows.slice((page - 1) * pageSize, page * pageSize);

  const response: ReportRunResponse = {
    reportKey: report.key,
    reportName: report.name,
    category: report.category,
    template: report.template,
    generatedAt: new Date().toISOString(),
    isIrdMode: ds.isIrdMode,
    appliedFilters,
    columns: stripped.columns,
    rows: pagedRows,
    totalRowCount,
    page: exportAll ? 1 : page,
    pageSize: exportAll ? pagedRows.length : pageSize,
    totals: fullTotals,
    summaryCards: rawResult.summaryCards,
    chartData: rawResult.chartData,
    reconciliationNote: rawResult.reconciliationNote,
    omittedSensitiveFields:
      stripped.omittedSensitiveFields.length > 0 ? stripped.omittedSensitiveFields : undefined,
  };

  // Store in tenant-scoped cache
  if (!options?.bypassCache) {
    let tenantBucket = tenantReportCache.get(ds.tenantId);
    if (!tenantBucket) {
      tenantBucket = new Map<string, CacheEntry>();
      tenantReportCache.set(ds.tenantId, tenantBucket);
    }
    if (tenantBucket.size > 100) {
      tenantBucket.clear();
    }
    tenantBucket.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      response,
    });
  }

  return response;
}
