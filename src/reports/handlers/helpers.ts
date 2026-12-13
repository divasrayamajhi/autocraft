import type { Invoice, ManualInvoiceRecord } from '../../types.ts';
import { isCreditNoteInvoice, isInvoiceSyncedToCbms, round2 } from '../../utils/accountingEngine.ts';
import { daysBetweenIso } from '../datePresets.ts';
import type { ReportColumnDef, ReportDataSource, ReportFilterValues, ReportRow } from '../types.ts';

export const norm = (s?: unknown): string => String(s ?? '').trim().toLowerCase();

export const asArray = (v: unknown): string[] => {
  if (!v) return [];
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  const str = String(v).trim();
  return str ? str.split(',').map((x) => x.trim()).filter(Boolean) : [];
};

export const inRangeDate = (isoDate: string | undefined, from: string, to: string): boolean => {
  const d = (isoDate || '').slice(0, 10);
  if (!d) return false;
  return d >= from && d <= to;
};

export const inNumberRange = (val: number, rangeVal: unknown): boolean => {
  if (!rangeVal || typeof rangeVal !== 'object') return true;
  const { min, max } = rangeVal as { min?: number | string; max?: number | string };
  if (min !== undefined && min !== '' && Number.isFinite(Number(min)) && val < Number(min)) return false;
  if (max !== undefined && max !== '' && Number.isFinite(Number(max)) && val > Number(max)) return false;
  return true;
};

export const formatDrCr = (signedBalance: number, naturalSide: 'Dr' | 'Cr' = 'Dr'): string => {
  const rounded = round2(signedBalance);
  if (Math.abs(rounded) < 0.005) return 'Rs. 0.00';
  const absFormatted = Math.abs(rounded).toLocaleString('en-NP', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const side = rounded >= 0 ? naturalSide : naturalSide === 'Dr' ? 'Cr' : 'Dr';
  return `Rs. ${absFormatted} ${side}`;
};

/**
 * Resolves IRD CBMS status separately from payment status (§5).
 * Non-IRD tenants always get 'Not Applicable' (and the column is omitted by permissions).
 */
export const resolveCbmsStatus = (
  inv: Invoice | ManualInvoiceRecord,
  isIrdMode: boolean
): 'Synced' | 'Pending' | 'Failed' | 'Not Applicable' => {
  if (!isIrdMode) return 'Not Applicable';
  if ('billingMethod' in inv && inv.billingMethod === 'Manual') {
    return 'Not Applicable';
  }
  const irdInv = inv as Invoice;
  if (irdInv.cbmsStatus) return irdInv.cbmsStatus;
  return isInvoiceSyncedToCbms(irdInv) ? 'Synced' : 'Pending';
};

export const getAgeBucketLabel = (days: number): '0-30' | '31-60' | '61-90' | '90+' => {
  if (days <= 30) return '0-30';
  if (days <= 60) return '31-60';
  if (days <= 90) return '61-90';
  return '90+';
};

export const bucketizeOverdueAmount = (
  daysPast: number,
  amount: number,
  bucketSetup: string
): { currentBucket: number; b1: number; b2: number; b3: number; b4: number; b5: number } => {
  const res = { currentBucket: 0, b1: 0, b2: 0, b3: 0, b4: 0, b5: 0 };
  const amt = round2(amount);
  if (amt <= 0) return res;
  if (daysPast <= 0) {
    res.currentBucket = amt;
  } else if (bucketSetup === 'short') {
    if (daysPast <= 15) res.b1 = amt;
    else if (daysPast <= 30) res.b2 = amt;
    else if (daysPast <= 60) res.b3 = amt;
    else if (daysPast <= 90) res.b4 = amt;
    else res.b5 = amt;
  } else {
    if (daysPast <= 30) res.b1 = amt;
    else if (daysPast <= 60) res.b2 = amt;
    else if (daysPast <= 90) res.b3 = amt;
    else if (daysPast <= 180) res.b4 = amt;
    else res.b5 = amt;
  }
  return res;
};

/**
 * Computes net GL control account balance as of `asOfDate` from posted journal entries
 * (Single source of truth for §4 reconciliation checks).
 */
export const computeGlAccountBalanceAsOf = (
  ds: ReportDataSource,
  accountCode: string,
  asOfDate: string,
  naturalSide: 'Dr' | 'Cr' = 'Dr'
): number => {
  let dr = 0;
  let cr = 0;
  for (const je of ds.journalEntries || []) {
    const d = (je.date || '').slice(0, 10);
    if (d && d > asOfDate) continue;
    for (const line of je.lines || []) {
      if (line.accountCode === accountCode) {
        dr += Number(line.debit) || 0;
        cr += Number(line.credit) || 0;
      }
    }
  }
  return round2(naturalSide === 'Dr' ? dr - cr : cr - dr);
};

/**
 * Computes period net movement of a GL account between `from` and `to` inclusive.
 */
export const computeGlAccountPeriodMovement = (
  ds: ReportDataSource,
  accountCode: string,
  from: string,
  to: string,
  naturalSide: 'Dr' | 'Cr' = 'Cr'
): number => {
  let dr = 0;
  let cr = 0;
  for (const je of ds.journalEntries || []) {
    if (!inRangeDate(je.date, from, to)) continue;
    for (const line of je.lines || []) {
      if (line.accountCode === accountCode) {
        dr += Number(line.debit) || 0;
        cr += Number(line.credit) || 0;
      }
    }
  }
  return round2(naturalSide === 'Dr' ? dr - cr : cr - dr);
};

export const applyQuickSearch = (
  rows: ReportRow[],
  columns: ReportColumnDef[],
  quickSearch?: string
): ReportRow[] => {
  const q = norm(quickSearch);
  if (!q) return rows;
  const visibleKeys = columns.map((c) => c.key);
  return rows.filter((row) => {
    if (row._rowType && row._rowType !== 'data') return true;
    return visibleKeys.some((k) => norm(row[k]).includes(q));
  });
};

export const sortDataRows = (
  rows: ReportRow[],
  sortBy?: string,
  sortDir: 'asc' | 'desc' = 'asc'
): ReportRow[] => {
  if (!sortBy) return rows;
  // Preserve positional ordering for opening/closing/group_header rows
  const hasStructuredRows = rows.some(
    (r) => r._rowType === 'opening' || r._rowType === 'closing' || r._rowType === 'subtotal' || r._rowType === 'group_header'
  );
  if (hasStructuredRows) return rows;

  const mult = sortDir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const va = a[sortBy];
    const vb = b[sortBy];
    if (va === vb) return 0;
    if (va === undefined || va === null) return 1;
    if (vb === undefined || vb === null) return -1;
    if (typeof va === 'number' && typeof vb === 'number') {
      return (va - vb) * mult;
    }
    return String(va).localeCompare(String(vb), undefined, { numeric: true }) * mult;
  });
};

export const computeFullTotals = (
  rows: ReportRow[],
  totalKeys: string[] = []
): Record<string, number> => {
  const totals: Record<string, number> = {};
  for (const k of totalKeys) totals[k] = 0;

  for (const row of rows) {
    if (row._rowType && row._rowType !== 'data') continue;
    for (const k of totalKeys) {
      const val = Number(row[k]);
      if (Number.isFinite(val)) {
        totals[k] = round2((totals[k] || 0) + val);
      }
    }
  }
  return totals;
};

/**
 * Inserts group headers and per-group subtotal rows over the full filtered result set.
 */
export const applyGroupingWithSubtotals = (
  rows: ReportRow[],
  groupByField: string | undefined,
  totalKeys: string[] = [],
  labelColumnKey: string
): ReportRow[] => {
  if (!groupByField || groupByField === 'none') return rows;
  const groups = new Map<string, ReportRow[]>();
  for (const row of rows) {
    if (row._rowType && row._rowType !== 'data') continue;
    const key = String(row[groupByField] ?? 'Uncategorized') || 'Uncategorized';
    const arr = groups.get(key) || [];
    arr.push(row);
    groups.set(key, arr);
  }

  const output: ReportRow[] = [];
  for (const [groupKey, groupRows] of groups.entries()) {
    output.push({
      _rowId: `grp-hdr-${groupKey}`,
      _rowType: 'group_header',
      _groupKey: groupKey,
      [labelColumnKey]: `${groupKey} (${groupRows.length} rows)`,
    });
    output.push(...groupRows);
    if (totalKeys.length > 0) {
      const sub: ReportRow = {
        _rowId: `grp-sub-${groupKey}`,
        _rowType: 'subtotal',
        _groupKey: groupKey,
        [labelColumnKey]: `Subtotal — ${groupKey}`,
      };
      for (const tk of totalKeys) {
        sub[tk] = round2(groupRows.reduce((s, r) => s + (Number(r[tk]) || 0), 0));
      }
      output.push(sub);
    }
  }
  return output;
};

/**
 * Returns unified sales invoices (IRD invoices + non-IRD manual invoices) respecting tenant mode.
 * Manual invoices are always included for non-IRD tenants and preserved for upgraded tenants.
 */
export const getUnifiedCustomerInvoices = (ds: ReportDataSource) => {
  const irdDocs = (ds.invoices || []).map((inv) => {
    const isCN = isCreditNoteInvoice(inv);
    const date = (inv.date || inv.createdAt || '').slice(0, 10);
    const taxable = Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0);
    const nonTaxable = Number(inv.totalNonTaxableAmount ?? 0);
    const vat = Number(inv.vatAmount ?? inv.totalVatAmount ?? 0);
    const discount = Number(inv.discountTotal ?? inv.totalDiscount ?? 0);
    const gross = Number(inv.subTotal ?? round2(taxable + discount));
    const total = Number(inv.grandTotal ?? round2(taxable + nonTaxable + vat));
    const paid = Number(inv.paidAmount ?? inv.amountPaid ?? 0);
    const balance = isCN ? 0 : Math.max(0, Number(inv.balanceDue ?? round2(total - paid)));
    const dueDate = (inv.dueDate || date).slice(0, 10);
    return {
      docId: inv.id,
      docType: isCN ? ('Credit Note' as const) : ('Tax Invoice' as const),
      source: 'ird_invoice' as const,
      billNo: inv.invoiceNumber,
      date,
      dueDate,
      customerId: inv.customerId || '',
      customerName: inv.companyName || inv.customerName || 'Walk-in Customer',
      customerPan: inv.customerPan || inv.customerPanVat || '',
      vehicleReg: inv.vehicleReg || '',
      grossAmount: gross,
      discount,
      nonTaxable,
      taxableAmount: taxable,
      vatAmount: vat,
      netTotal: total,
      paidAmount: paid,
      outstanding: balance,
      paymentStatus: isCN
        ? 'Paid'
        : balance <= 0.01
          ? 'Paid'
          : paid > 0.01
            ? 'Partially Paid'
            : 'Unpaid',
      cbmsStatus: resolveCbmsStatus(inv, ds.isIrdMode),
      items: inv.items || [],
      isCreditNote: isCN,
      rawIrd: inv as Invoice | undefined,
      rawManual: undefined as ManualInvoiceRecord | undefined,
    };
  });

  const manualDocs = (ds.manualInvoices || []).map((m) => {
    const date = (m.invoiceDate || m.createdAt || '').slice(0, 10);
    const dueDate = (m.dueDate || date).slice(0, 10);
    return {
      docId: m.id,
      docType: 'Manual Invoice' as const,
      source: 'manual_invoice' as const,
      billNo: m.physicalInvoiceNumber ? `${m.erpSalesId} (#${m.physicalInvoiceNumber})` : m.erpSalesId,
      date,
      dueDate,
      customerId: m.customerId || '',
      customerName: m.customerName || 'Walk-in Customer',
      customerPan: '',
      vehicleReg: m.vehicleReg || '',
      grossAmount: round2(m.subtotal),
      discount: 0,
      nonTaxable: 0,
      taxableAmount: round2(m.subtotal),
      vatAmount: round2(m.vatAmount),
      netTotal: round2(m.totalAmount),
      paidAmount: round2(m.paidAmount),
      outstanding: round2(Math.max(0, m.balanceDue)),
      paymentStatus: m.paymentStatus || (m.balanceDue <= 0.01 ? 'Paid' : m.paidAmount > 0.01 ? 'Partially Paid' : 'Unpaid'),
      cbmsStatus: 'Not Applicable' as const,
      items: [
        {
          id: `${m.id}-line`,
          itemType: (m.sourceType === 'OTC Parts Sale' ? 'Part' : 'Service') as 'Part' | 'Service',
          description: `${m.sourceType}${m.sourceRefNumber ? ` (${m.sourceRefNumber})` : ''}`,
          quantity: 1,
          unitPrice: round2(m.subtotal),
          taxableAmount: round2(m.subtotal),
          vatRate: m.vatRate || 13,
          vatAmount: round2(m.vatAmount),
          totalAmount: round2(m.totalAmount),
        },
      ],
      isCreditNote: false,
      rawIrd: undefined as Invoice | undefined,
      rawManual: m as ManualInvoiceRecord | undefined,
    };
  });

  return [...irdDocs, ...manualDocs];
};

export const matchCustomerFilter = (
  customerId: string | undefined,
  customerName: string | undefined,
  filterVal: unknown,
  ds: ReportDataSource
): boolean => {
  const ids = asArray(filterVal);
  if (ids.length === 0) return true;
  const targetNames = new Set(
    ids
      .map((id) => ds.customers.find((c) => c.id === id)?.name)
      .filter(Boolean)
      .map((n) => norm(n))
  );
  return (
    (Boolean(customerId) && ids.includes(customerId!)) ||
    ids.some((id) => norm(id) === norm(customerName)) ||
    targetNames.has(norm(customerName))
  );
};

export const matchSupplierFilter = (
  supplierId: string | undefined,
  supplierName: string | undefined,
  filterVal: unknown,
  ds: ReportDataSource
): boolean => {
  const ids = asArray(filterVal);
  if (ids.length === 0) return true;
  const targetNames = new Set(
    ids
      .map((id) => ds.suppliers.find((s) => s.id === id)?.name)
      .filter(Boolean)
      .map((n) => norm(n))
  );
  return (
    (Boolean(supplierId) && ids.includes(supplierId!)) ||
    ids.some((id) => norm(id) === norm(supplierName)) ||
    targetNames.has(norm(supplierName))
  );
};

export const daysPastReference = (refDate: string, asOfDate: string): number =>
  daysBetweenIso(refDate, asOfDate);

export const getDateWindow = (filters: ReportFilterValues): { from: string; to: string; asOf: string } => {
  const from = String(filters.date_from || '2000-01-01').slice(0, 10);
  const to = String(filters.date_to || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const asOf = String(filters.as_of_date || to).slice(0, 10);
  return { from, to, asOf };
};
