import type { UserAccount, UserRole } from '../types.ts';
import type { ReportCategory, ReportColumnDef, ReportDefinition, ReportFieldPermission, ReportRow } from './types.ts';

export interface EffectiveReportPermissions {
  canViewCategory: Record<ReportCategory, boolean>;
  canExportCategory: Record<ReportCategory, boolean>;
  allowedReportKeys: Set<string> | 'ALL';
  exportableReportKeys: Set<string> | 'ALL';
  viewCost: boolean;
  viewContactDetails: boolean;
  explicitGrants?: Set<string>;
  explicitDenies?: Set<string>;
}

/**
 * Resolves effective report permissions from either a frontend UserAccount/UserRole
 * or a backend authenticated tenant user role ('owner' | 'admin' | 'accountant' | 'advisor' | 'inventory' | 'technician' | 'cashier' | 'staff').
 *
 * Security rule (§3.5):
 * - Default new permissions to OFF for non-admin roles.
 * - Grant only reports equivalent to existing module access.
 * - Cost/margin columns require `reports.view_cost`.
 * - Contact details require `reports.view_contact_details`.
 */
export function resolveReportPermissions(input: {
  role?: UserRole | string;
  user?: UserAccount | null;
  customPermissionGrants?: string[];
  customPermissionDenies?: string[];
}): EffectiveReportPermissions {
  const rawRole = (input.user?.role || input.role || '').trim().toLowerCase();
  const explicitGrants = new Set(input.customPermissionGrants || []);
  const explicitDenies = new Set(input.customPermissionDenies || []);

  // Admin / Owner gets full access to all reports & sensitive columns
  if (rawRole === 'admin' || rawRole === 'owner') {
    return {
      canViewCategory: { finance: true, sales: true, purchase: true, inventory: true, service: true },
      canExportCategory: { finance: true, sales: true, purchase: true, inventory: true, service: true },
      allowedReportKeys: 'ALL',
      exportableReportKeys: 'ALL',
      viewCost: !explicitDenies.has('reports.view_cost'),
      viewContactDetails: !explicitDenies.has('reports.view_contact_details'),
      explicitGrants,
      explicitDenies,
    };
  }

  // Cashier / Accountant: full Finance & Accounting, Sales Billing/AR/VAT, Purchase AP/VAT; no cost margin by default
  if (rawRole === 'cashier' || rawRole === 'accountant') {
    const allowed = new Set<string>([
      // Finance (all active)
      'finance.detailed_ledger_balance',
      'finance.customer_payment_list',
      'finance.account_schedule',
      'finance.trial_balance_plus_all',
      'finance.bank_detail_ledger',
      'finance.bank_ledger_summary',
      'finance.customer_finance_report',
      'finance.cash_book',
      'finance.customer_advance_report',
      'finance.vendor_advance_report',
      'finance.lc_detail_ledger',
      'finance.lc_trial_balance',
      // Sales (billing, AR, VAT)
      'sales.spare_parts_daily_sales',
      'sales.customer_detail_ledger',
      'sales.aged_receivable',
      'sales.customer_ledger_summary',
      'sales.sales_vat_book',
      'sales.materialized_view',
      'sales.bill_summary',
      'sales.sales_report',
      // Purchase (AP, VAT, daily purchase)
      'purchase.vendor_detail_ledger',
      'purchase.aged_payable',
      'purchase.vendor_ledger_summary',
      'purchase.purchase_vat_book',
      'purchase.spare_parts_daily_purchase',
    ]);
    return {
      canViewCategory: { finance: true, sales: true, purchase: true, inventory: false, service: false },
      canExportCategory: { finance: true, sales: true, purchase: true, inventory: false, service: false },
      allowedReportKeys: allowed,
      exportableReportKeys: allowed,
      viewCost: explicitGrants.has('reports.view_cost') && !explicitDenies.has('reports.view_cost'),
      viewContactDetails:
        explicitGrants.has('reports.view_contact_details') && !explicitDenies.has('reports.view_contact_details'),
      explicitGrants,
      explicitDenies,
    };
  }

  // Inventory Manager: Inventory (all active), Purchase (all active), Spare parts sales
  if (rawRole === 'inventory manager' || rawRole === 'inventory') {
    const allowed = new Set<string>([
      'inventory.stock_summary_details',
      'inventory.available_inventory',
      'inventory.item_age_value',
      'inventory.item_age_qty',
      'inventory.abc_analysis',
      'inventory.closing_stock',
      'inventory.inventory_valuation',
      'inventory.item_stock_movement',
      'inventory.item_stock_ledger',
      'inventory.stock_report_detail',
      'inventory.item_sales_price',
      'purchase.vendor_detail_ledger',
      'purchase.aged_payable',
      'purchase.vendor_ledger_summary',
      'purchase.purchase_vat_book',
      'purchase.spare_parts_daily_purchase',
      'sales.spare_parts_daily_sales',
      'sales.sales_report',
      'service.job_type_stock_consumption',
      'service.spare_lube_performance',
    ]);
    return {
      canViewCategory: { finance: false, sales: true, purchase: true, inventory: true, service: true },
      canExportCategory: { finance: false, sales: true, purchase: true, inventory: true, service: true },
      allowedReportKeys: allowed,
      exportableReportKeys: allowed,
      viewCost: !explicitDenies.has('reports.view_cost'),
      viewContactDetails:
        explicitGrants.has('reports.view_contact_details') && !explicitDenies.has('reports.view_contact_details'),
      explicitGrants,
      explicitDenies,
    };
  }

  // Service Advisor: Service (all active), Customer & Sales reports (with contact details, WITHOUT cost/margin)
  if (rawRole === 'service advisor' || rawRole === 'advisor') {
    const allowed = new Set<string>([
      'service.free_service_report',
      'service.vehicle_history',
      'service.job_type_stock_consumption',
      'service.job_type_wise_sales',
      'service.labour_revenue',
      'service.service_summary',
      'service.service_report',
      'service.cost_time_estimation',
      'service.same_day_delivery',
      'service.workshop_progress_performance',
      'service.spare_lube_performance',
      'service.labour_performance',
      'service.service_reminder_report',
      'sales.vehicle_contact_details',
      'sales.spare_parts_daily_sales',
      'sales.bill_summary',
      'sales.sales_report',
    ]);
    return {
      canViewCategory: { finance: false, sales: true, purchase: false, inventory: false, service: true },
      canExportCategory: { finance: false, sales: true, purchase: false, inventory: false, service: true },
      allowedReportKeys: allowed,
      exportableReportKeys: allowed,
      viewCost: explicitGrants.has('reports.view_cost') && !explicitDenies.has('reports.view_cost'),
      viewContactDetails: !explicitDenies.has('reports.view_contact_details'),
      explicitGrants,
      explicitDenies,
    };
  }

  // Technician: limited workshop performance & vehicle history (no finance, no cost, no contact details, no export by default)
  if (rawRole === 'technician') {
    const allowed = new Set<string>([
      'service.vehicle_history',
      'service.service_report',
      'service.workshop_progress_performance',
      'service.labour_performance',
    ]);
    return {
      canViewCategory: { finance: false, sales: false, purchase: false, inventory: false, service: true },
      canExportCategory: { finance: false, sales: false, purchase: false, inventory: false, service: false },
      allowedReportKeys: allowed,
      exportableReportKeys: new Set<string>(),
      viewCost: false,
      viewContactDetails: false,
      explicitGrants,
      explicitDenies,
    };
  }

  // Default deny for unknown/unprivileged roles
  return {
    canViewCategory: { finance: false, sales: false, purchase: false, inventory: false, service: false },
    canExportCategory: { finance: false, sales: false, purchase: false, inventory: false, service: false },
    allowedReportKeys: new Set<string>(),
    exportableReportKeys: new Set<string>(),
    viewCost: false,
    viewContactDetails: false,
    explicitGrants,
    explicitDenies,
  };
}

export function canViewReport(perms: EffectiveReportPermissions, report: ReportDefinition): boolean {
  if (perms.explicitDenies?.has(report.permission)) return false;
  if (report.requiresContactPermission && !perms.viewContactDetails) {
    return false;
  }
  if (perms.explicitGrants?.has(report.permission)) return true;
  if (perms.allowedReportKeys === 'ALL') return true;
  return perms.allowedReportKeys.has(report.key);
}

export function canExportReport(perms: EffectiveReportPermissions, report: ReportDefinition): boolean {
  if (!canViewReport(perms, report)) return false;
  if (perms.explicitDenies?.has(report.exportPermission)) return false;
  if (perms.explicitGrants?.has(report.exportPermission)) return true;
  if (perms.exportableReportKeys === 'ALL') return true;
  return perms.exportableReportKeys.has(report.key);
}

export function hasFieldPermission(
  perms: EffectiveReportPermissions,
  fieldPerm?: ReportFieldPermission
): boolean {
  if (!fieldPerm) return true;
  if (fieldPerm === 'reports.view_cost') return perms.viewCost;
  if (fieldPerm === 'reports.view_contact_details') return perms.viewContactDetails;
  return false;
}

/**
 * Strips disallowed columns AND deletes their keys from every row, nested expandRow,
 * and totals object so sensitive cost/contact values can NEVER be leaked or inferred.
 */
export function filterColumnsAndRowsByPermissions(
  columns: ReportColumnDef[],
  rows: ReportRow[],
  totals: Record<string, number>,
  perms: EffectiveReportPermissions,
  isIrdMode: boolean
): {
  columns: ReportColumnDef[];
  rows: ReportRow[];
  totals: Record<string, number>;
  omittedSensitiveFields: string[];
} {
  const omittedSensitiveFields: string[] = [];
  const disallowedKeys = new Set<string>();

  const permittedColumns = columns.filter((col) => {
    if (col.irdOnly && !isIrdMode) {
      disallowedKeys.add(col.key);
      return false;
    }
    if (!hasFieldPermission(perms, col.requiresPermission)) {
      disallowedKeys.add(col.key);
      omittedSensitiveFields.push(col.label);
      return false;
    }
    return true;
  });

  if (disallowedKeys.size === 0) {
    return { columns: permittedColumns, rows, totals, omittedSensitiveFields };
  }

  const stripRow = (row: ReportRow): ReportRow => {
    const cleaned: ReportRow = { _rowId: row._rowId };
    for (const [k, v] of Object.entries(row)) {
      if (disallowedKeys.has(k)) continue;
      if (k === '_expandRows' && Array.isArray(v)) {
        cleaned._expandRows = v.map(stripRow);
      } else {
        cleaned[k] = v;
      }
    }
    return cleaned;
  };

  const cleanedTotals: Record<string, number> = {};
  for (const [k, v] of Object.entries(totals)) {
    if (!disallowedKeys.has(k)) {
      cleanedTotals[k] = v;
    }
  }

  return {
    columns: permittedColumns,
    rows: rows.map(stripRow),
    totals: cleanedTotals,
    omittedSensitiveFields,
  };
}

export function getPermissionMaskKey(perms: EffectiveReportPermissions): string {
  const keys =
    perms.allowedReportKeys === 'ALL'
      ? 'ALL'
      : Array.from(perms.allowedReportKeys).sort().join(',');
  return `${perms.viewCost ? 'C1' : 'C0'}:${perms.viewContactDetails ? 'P1' : 'P0'}:${keys.length}`;
}
