import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Car,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Phone,
  Printer,
  RotateCcw,
  Search,
  User,
} from 'lucide-react';
import type { FinancialAccount } from '../../types.ts';
import type { ReportDataSource } from '../../reports/types.ts';
import {
  formatDrCr,
  getUnifiedCustomerInvoices,
  norm,
} from '../../reports/handlers/helpers.ts';
import { round2, toNepalBsDate } from '../../utils/accountingEngine.ts';
import { computePaymentUnallocated } from '../../utils/allocationEngine.ts';
import {
  exportTableToCsv,
  exportTableToExcel,
  exportTableToPrintPdf,
  type ExportTablePayload,
} from '../../utils/documentExport.ts';
import { getTodayAd } from '../../utils/nepaliDate.ts';

interface CustomerIndividualLedgerViewProps {
  dataSource: ReportDataSource;
  customerId: string;
  customerName: string;
  sourceReportName: string;
  canExport: boolean;
  currentUserId: string;
  onBack: () => void;
  onSelectCustomer: (customerId: string, customerName: string) => void;
}

type LedgerEntryType = 'Invoice' | 'Payment' | 'Credit Note' | 'Sales Return' | 'Refund';

interface CustomerLedgerRow {
  id: string;
  date: string;
  bsDate: string;
  refNo: string;
  entryType: LedgerEntryType;
  particulars: string;
  methodOrStatus: string;
  debit: number;
  credit: number;
}

const formatNpr = (val: number): string =>
  `NPR ${Number(val || 0).toLocaleString('en-NP', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const getEntryTypeBadge = (type: LedgerEntryType): string => {
  switch (type) {
    case 'Invoice':
      return 'bg-[#F4F2FF] text-[#6347F5] border-[#E4DEFF]';
    case 'Payment':
      return 'bg-[#ECFDF3] text-[#15803D] border-[#BBF7D0]';
    case 'Credit Note':
    case 'Sales Return':
      return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
    case 'Refund':
      return 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]';
  }
};

export const CustomerIndividualLedgerView: React.FC<CustomerIndividualLedgerViewProps> = ({
  dataSource,
  customerId,
  customerName,
  sourceReportName,
  canExport,
  currentUserId,
  onBack,
  onSelectCustomer,
}) => {
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | LedgerEntryType>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const customerRecord = useMemo(() => {
    const customers = dataSource.customers || [];
    if (customerId) {
      const byId = customers.find((c) => c.id === customerId);
      if (byId) return byId;
    }
    const targetNorm = norm(customerName);
    return customers.find((c) => norm(c.name) === targetNorm) || null;
  }, [dataSource.customers, customerId, customerName]);

  const resolvedId = customerRecord?.id || customerId || '';
  const resolvedName = customerRecord?.name || customerName || 'Customer';

  const matchesCustomer = (cId?: string, cName?: string): boolean => {
    if (resolvedId && cId && cId === resolvedId) return true;
    if (resolvedName && cName && norm(cName) === norm(resolvedName)) return true;
    return false;
  };

  // Build complete chronological customer sub-ledger (strictly read-only)
  const { allEntries, unallocatedAdvance } = useMemo(() => {
    const entries: CustomerLedgerRow[] = [];
    const finMap = new Map<string, FinancialAccount>(
      (dataSource.financialAccounts || []).map((a) => [a.id, a])
    );
    const allocations = dataSource.paymentAllocations || [];

    // 1. Unified Customer Invoices & IRD Credit Notes
    const unifiedDocs = getUnifiedCustomerInvoices(dataSource).filter((d) =>
      matchesCustomer(d.customerId, d.customerName)
    );
    for (const doc of unifiedDocs) {
      const dateStr = (doc.date || '').slice(0, 10);
      const bsStr = dateStr ? toNepalBsDate(dateStr) : '—';
      const jobRef =
        doc.source === 'ird_invoice'
          ? doc.rawIrd?.jobCardId || ''
          : doc.rawManual?.sourceRefNumber || '';
      if (doc.isCreditNote) {
        const amt = round2(Math.abs(doc.netTotal));
        entries.push({
          id: `doc-cn-${doc.docId}`,
          date: dateStr,
          bsDate: bsStr,
          refNo: doc.billNo,
          entryType: 'Credit Note',
          particulars: `Tax Credit Note${jobRef ? ` · ${jobRef}` : ''}${doc.vehicleReg ? ` · ${doc.vehicleReg}` : ''}`,
          methodOrStatus: doc.paymentStatus || 'Adjusted',
          debit: 0,
          credit: amt,
        });
      } else {
        const amt = round2(Math.max(0, doc.netTotal));
        entries.push({
          id: `doc-inv-${doc.docId}`,
          date: dateStr,
          bsDate: bsStr,
          refNo: doc.billNo,
          entryType: 'Invoice',
          particulars: `${doc.source === 'ird_invoice' ? 'IRD Tax Invoice' : 'Sales Invoice'}${jobRef ? ` · ${jobRef}` : ''}${doc.vehicleReg ? ` · ${doc.vehicleReg}` : ''}`,
          methodOrStatus: doc.paymentStatus || 'Unpaid',
          debit: amt,
          credit: 0,
        });
      }
    }

    // 2. Manual Sales Returns / Adjustments
    for (const ret of dataSource.manualSalesReturns || []) {
      if (!matchesCustomer(undefined, ret.customerName)) continue;
      const dateStr = (ret.date || '').slice(0, 10);
      const amt = round2(Math.abs(ret.totalAdjustment || 0));
      if (amt <= 0) continue;
      entries.push({
        id: `ret-${ret.id}`,
        date: dateStr,
        bsDate: dateStr ? toNepalBsDate(dateStr) : '—',
        refNo: ret.returnNumber || ret.creditNoteNumber || ret.id,
        entryType: 'Sales Return',
        particulars: `Sales Return against ${ret.physicalInvoiceNumber || ret.erpSalesId || 'Invoice'}${ret.reason ? ` — ${ret.reason}` : ''}`,
        methodOrStatus: ret.refundMethod || 'Credit Adjustment',
        debit: 0,
        credit: amt,
      });
    }

    // 3. Customer Payments & Refunds (manualSalesPayments)
    const recordedPaymentIds = new Set<string>();
    let totalAdvance = 0;

    for (const pay of dataSource.manualSalesPayments || []) {
      if (!matchesCustomer(pay.customerId, pay.customerName)) continue;
      recordedPaymentIds.add(pay.id);
      const dateStr = (pay.date || '').slice(0, 10);
      const amt = round2(Math.abs(pay.amount || 0));
      if (amt <= 0) continue;

      const acc = pay.financialAccountId ? finMap.get(pay.financialAccountId) : undefined;
      const accountLabel = acc ? `${acc.displayName} (${acc.code})` : pay.method || 'Cash';

      if (pay.isRefund) {
        entries.push({
          id: `pay-ref-${pay.id}`,
          date: dateStr,
          bsDate: dateStr ? toNepalBsDate(dateStr) : '—',
          refNo: pay.receiptNumber || pay.id,
          entryType: 'Refund',
          particulars: `Customer Refund via ${accountLabel}${pay.referenceNumber ? ` · Ref: ${pay.referenceNumber}` : ''}${pay.notes ? ` · ${pay.notes}` : ''}`,
          methodOrStatus: pay.method || 'Cash',
          debit: amt,
          credit: 0,
        });
      } else {
        const unalloc = computePaymentUnallocated(pay.amount, allocations, pay.id);
        totalAdvance = round2(totalAdvance + unalloc);
        entries.push({
          id: `pay-${pay.id}`,
          date: dateStr,
          bsDate: dateStr ? toNepalBsDate(dateStr) : '—',
          refNo: pay.receiptNumber || pay.id,
          entryType: 'Payment',
          particulars: `${pay.isAdvance ? 'Advance Receipt' : 'Payment Receipt'} via ${accountLabel}${pay.referenceNumber ? ` · Ref: ${pay.referenceNumber}` : ''}${pay.notes ? ` · ${pay.notes}` : ''}`,
          methodOrStatus: pay.method || 'Cash',
          debit: 0,
          credit: amt,
        });
      }
    }

    // 4. Direct IRD Invoice Payments not already captured in manualSalesPayments
    for (const inv of dataSource.invoices || []) {
      if (!matchesCustomer(inv.customerId, inv.companyName || inv.customerName)) continue;
      for (const pay of inv.payments || []) {
        if (!pay || pay.amount <= 0 || recordedPaymentIds.has(pay.id)) continue;
        const dateStr = (pay.date || inv.date || '').slice(0, 10);
        entries.push({
          id: `ird-pay-${pay.id}`,
          date: dateStr,
          bsDate: dateStr ? toNepalBsDate(dateStr) : '—',
          refNo: pay.referenceNumber || `RCPT-${inv.invoiceNumber}`,
          entryType: 'Payment',
          particulars: `Payment against ${inv.invoiceNumber}${pay.gatewayTransactionId ? ` · Txn: ${pay.gatewayTransactionId}` : ''}`,
          methodOrStatus: String(pay.method || 'Cash'),
          debit: 0,
          credit: round2(pay.amount),
        });
      }
    }

    // Sort chronologically (Debits before Credits on the same date)
    entries.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.debit > 0 && b.debit === 0) return -1;
      if (a.debit === 0 && b.debit > 0) return 1;
      return a.refNo.localeCompare(b.refNo);
    });

    return { allEntries: entries, unallocatedAdvance: totalAdvance };
  }, [dataSource, resolvedId, resolvedName]);

  // Apply date window, type filter, search filter & compute running balance
  const ledgerComputation = useMemo(() => {
    const q = norm(searchQuery);

    let openingBalance = 0;
    const inPeriodEntries: CustomerLedgerRow[] = [];

    for (const entry of allEntries) {
      if (dateFrom && entry.date && entry.date < dateFrom) {
        openingBalance = round2(openingBalance + entry.debit - entry.credit);
        continue;
      }
      if (dateTo && entry.date && entry.date > dateTo) {
        continue;
      }
      if (typeFilter !== 'ALL' && entry.entryType !== typeFilter) {
        continue;
      }
      if (
        q &&
        !norm(entry.refNo).includes(q) &&
        !norm(entry.particulars).includes(q) &&
        !norm(entry.methodOrStatus).includes(q) &&
        !norm(entry.entryType).includes(q)
      ) {
        continue;
      }
      inPeriodEntries.push(entry);
    }

    let running = openingBalance;
    let periodDebit = 0;
    let periodCredit = 0;
    let periodBilled = 0;
    let periodPayments = 0;
    let periodCreditsAdj = 0;

    const rowsWithBalance = inPeriodEntries.map((entry) => {
      running = round2(running + entry.debit - entry.credit);
      periodDebit = round2(periodDebit + entry.debit);
      periodCredit = round2(periodCredit + entry.credit);
      if (entry.entryType === 'Invoice') periodBilled = round2(periodBilled + entry.debit);
      if (entry.entryType === 'Payment') periodPayments = round2(periodPayments + entry.credit);
      if (entry.entryType === 'Credit Note' || entry.entryType === 'Sales Return') {
        periodCreditsAdj = round2(periodCreditsAdj + entry.credit);
      }
      return {
        ...entry,
        runningBalance: running,
        runningBalanceLabel: formatDrCr(running),
      };
    });

    return {
      openingBalance,
      periodDebit,
      periodCredit,
      periodBilled,
      periodPayments,
      periodCreditsAdj,
      closingBalance: running,
      rows: rowsWithBalance,
    };
  }, [allEntries, dateFrom, dateTo, typeFilter, searchQuery]);

  const handleExport = (format: 'csv' | 'xlsx' | 'print') => {
    const headers = [
      'Date (AD)',
      'Date (BS)',
      'Document / Ref No.',
      'Type',
      'Particulars',
      'Method / Status',
      'Debit (NPR)',
      'Credit (NPR)',
      'Running Balance',
    ];

    const dataRows: Array<Array<string | number>> = [];
    if (dateFrom) {
      dataRows.push([
        dateFrom,
        toNepalBsDate(dateFrom),
        'OPENING',
        'Opening Balance',
        `Brought forward prior to ${dateFrom}`,
        '—',
        ledgerComputation.openingBalance > 0 ? ledgerComputation.openingBalance.toFixed(2) : '',
        ledgerComputation.openingBalance < 0 ? Math.abs(ledgerComputation.openingBalance).toFixed(2) : '',
        formatDrCr(ledgerComputation.openingBalance),
      ]);
    }

    for (const r of ledgerComputation.rows) {
      dataRows.push([
        r.date || '—',
        r.bsDate || '—',
        r.refNo,
        r.entryType,
        r.particulars,
        r.methodOrStatus,
        r.debit > 0 ? r.debit.toFixed(2) : '',
        r.credit > 0 ? r.credit.toFixed(2) : '',
        r.runningBalanceLabel,
      ]);
    }

    dataRows.push([
      'TOTAL / CLOSING',
      '',
      '',
      '',
      `Closing Statement Balance (${ledgerComputation.rows.length} entries)`,
      '',
      ledgerComputation.periodDebit.toFixed(2),
      ledgerComputation.periodCredit.toFixed(2),
      formatDrCr(ledgerComputation.closingBalance),
    ]);

    const periodLabel =
      dateFrom || dateTo
        ? `Period: ${dateFrom || 'Beginning'} to ${dateTo || getTodayAd()}`
        : 'Period: Complete Customer History';
    const safeSlug = resolvedName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'customer';
    const stamp = new Date().toISOString().slice(0, 10);

    const payload: ExportTablePayload = {
      title: `Customer Individual Ledger — ${resolvedName}`,
      subtitle: `${periodLabel}${customerRecord?.phone ? ` | Phone: ${customerRecord.phone}` : ''}${customerRecord?.customerUid ? ` | UID: ${customerRecord.customerUid}` : ''}`,
      companyName: dataSource.profile.name,
      panVatNumber: dataSource.profile.panVatNumber,
      headers,
      rows: dataRows,
      footerNote: `Read-only Customer Ledger Statement | Generated ${new Date().toLocaleString()} | User: ${currentUserId}`,
    };

    if (format === 'print') {
      exportTableToPrintPdf(payload);
    } else if (format === 'xlsx') {
      exportTableToExcel(payload, `customer-ledger-${safeSlug}-${stamp}`);
    } else {
      exportTableToCsv(payload, `customer-ledger-${safeSlug}-${stamp}`);
    }

    setExportMessage(
      format === 'print'
        ? `Prepared print/PDF ledger for ${resolvedName}.`
        : `Exported ${ledgerComputation.rows.length} ledger entries (${format.toUpperCase()}).`
    );
    setTimeout(() => setExportMessage(null), 3500);
  };

  const customerOptions = useMemo(() => {
    const map = new Map<string, { id: string; name: string; phone?: string }>();
    for (const c of dataSource.customers || []) {
      map.set(c.id, { id: c.id, name: c.name, phone: c.phone });
    }
    if (resolvedName && !Array.from(map.values()).some((x) => x.id === resolvedId || norm(x.name) === norm(resolvedName))) {
      map.set(resolvedId || resolvedName, { id: resolvedId || resolvedName, name: resolvedName });
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [dataSource.customers, resolvedId, resolvedName]);

  return (
    <div className="space-y-4">
      {/* Top Customer Ledger Header Card */}
      <div className="bg-white rounded-2xl border border-[#E8EBF0] p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="mt-0.5 h-9 px-3 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#374151] hover:text-[#111827] inline-flex items-center gap-1.5 transition shrink-0 cursor-pointer"
              title={`Back to ${sourceReportName}`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to {sourceReportName}</span>
            </button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-[#F4F2FF] border border-[#E4DEFF] text-[#6347F5] text-[11px] font-bold tracking-wide">
                  CUSTOMER LEDGER
                </span>
                <h2 className="text-lg font-bold text-[#111827] tracking-tight truncate">
                  {resolvedName}
                </h2>
                {customerRecord?.customerType && (
                  <span className="px-2 py-0.5 rounded-md bg-[#F8F9FB] border border-[#E8EBF0] text-[11px] font-semibold text-[#4B5563]">
                    {customerRecord.customerType}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6B7280] mt-1">
                {customerRecord?.customerUid && (
                  <span className="inline-flex items-center gap-1 font-mono text-[#4B5563]">
                    <User className="w-3.5 h-3.5 text-[#9CA3AF]" />
                    {customerRecord.customerUid}
                  </span>
                )}
                {customerRecord?.phone && (
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Phone className="w-3.5 h-3.5 text-[#9CA3AF]" />
                    {customerRecord.phone}
                  </span>
                )}
                {customerRecord?.panVatNumber && (
                  <span className="font-mono">PAN/VAT: {customerRecord.panVatNumber}</span>
                )}
                {Array.isArray(customerRecord?.vehicles) && customerRecord.vehicles.length > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Car className="w-3.5 h-3.5 text-[#9CA3AF]" />
                    {customerRecord.vehicles.length} vehicle{customerRecord.vehicles.length === 1 ? '' : 's'} (
                    {customerRecord.vehicles.slice(0, 2).map((v) => v.registrationNumber).join(', ')}
                    {customerRecord.vehicles.length > 2 ? '…' : ''})
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right Controls: Customer Switcher + Export Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Switch Customer Ledger"
              value={resolvedId || resolvedName}
              onChange={(e) => {
                const chosen = customerOptions.find(
                  (c) => c.id === e.target.value || c.name === e.target.value
                );
                if (chosen) onSelectCustomer(chosen.id, chosen.name);
              }}
              className="h-9 min-w-[200px] max-w-[260px] rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] focus:bg-white px-3 text-xs font-medium text-[#111827] outline-none"
            >
              {customerOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.phone ? ` (${c.phone})` : ''}
                </option>
              ))}
            </select>

            {canExport && (
              <>
                <button
                  type="button"
                  onClick={() => handleExport('csv')}
                  className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#374151] transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('xlsx')}
                  className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#374151] transition cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#6347F5]" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('print')}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#6347F5] hover:bg-[#5236E0] text-xs font-semibold text-white transition cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print / PDF</span>
                </button>
              </>
            )}
          </div>
        </div>

        {exportMessage && (
          <div className="mt-3 px-3.5 py-2 rounded-xl bg-[#ECFDF3] border border-[#BBF7D0] text-xs text-[#15803D] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{exportMessage}</span>
          </div>
        )}
      </div>

      {/* 5-Column Financial KPI Summary Strip */}
      <div className="bg-white rounded-2xl border border-[#E8EBF0] shadow-[0_1px_2px_rgba(16,24,40,0.03)] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#ECEEF2]">
        <div className="p-4">
          <p className="text-[11px] font-medium text-[#6B7280]">Opening Balance</p>
          <p className="text-base font-bold text-[#111827] font-mono tabular-nums mt-1">
            {formatDrCr(ledgerComputation.openingBalance)}
          </p>
          <p className="text-[10.5px] text-[#9CA3AF] mt-0.5">
            {dateFrom ? `Prior to ${dateFrom}` : 'Start of ledger'}
          </p>
        </div>

        <div className="p-4">
          <p className="text-[11px] font-medium text-[#6B7280]">Total Billed (Dr)</p>
          <p className="text-base font-bold text-[#111827] font-mono tabular-nums mt-1">
            {formatNpr(ledgerComputation.periodBilled)}
          </p>
          <p className="text-[10.5px] text-[#9CA3AF] mt-0.5">Tax &amp; manual invoices</p>
        </div>

        <div className="p-4">
          <p className="text-[11px] font-medium text-[#6B7280]">Payments Received (Cr)</p>
          <p className="text-base font-bold text-[#15803D] font-mono tabular-nums mt-1">
            {formatNpr(ledgerComputation.periodPayments)}
          </p>
          <p className="text-[10.5px] text-[#9CA3AF] mt-0.5">Cash, Bank, QR &amp; Cheque</p>
        </div>

        <div className="p-4">
          <p className="text-[11px] font-medium text-[#6B7280]">Credit Notes &amp; Advance</p>
          <p className="text-base font-bold text-[#B45309] font-mono tabular-nums mt-1">
            {formatNpr(ledgerComputation.periodCreditsAdj)}
          </p>
          <p className="text-[10.5px] text-[#6B7280] font-mono tabular-nums mt-0.5">
            Unallocated Adv: {formatNpr(unallocatedAdvance)}
          </p>
        </div>

        <div className="p-4 bg-[#FAF9FF]">
          <p className="text-[11px] font-semibold text-[#6347F5]">Closing Net Balance</p>
          <p
            className={`text-base font-bold font-mono tabular-nums mt-1 ${
              ledgerComputation.closingBalance > 0.01
                ? 'text-[#DC2626]'
                : ledgerComputation.closingBalance < -0.01
                ? 'text-[#15803D]'
                : 'text-[#111827]'
            }`}
          >
            {formatDrCr(ledgerComputation.closingBalance)}
          </p>
          <p className="text-[10.5px] text-[#6B7280] mt-0.5">
            {ledgerComputation.closingBalance > 0.01
              ? 'Receivable from customer'
              : ledgerComputation.closingBalance < -0.01
              ? 'Credit / advance balance'
              : 'Account settled'}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-[#E8EBF0] p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end text-xs">
          <div className="lg:col-span-4">
            <label className="block text-[11px] font-semibold text-[#4B5563] mb-1">
              Search Ref / Particulars
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search invoice no, receipt, vehicle, payment method..."
                className="w-full h-9 pl-8 pr-3 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] focus:bg-white focus:border-[#6347F5] outline-none"
              />
            </div>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-[#4B5563] mb-1">Entry Type</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'ALL' | LedgerEntryType)}
              className="w-full h-9 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] focus:bg-white px-3 outline-none"
            >
              <option value="ALL">All Transactions</option>
              <option value="Invoice">Invoices (Dr)</option>
              <option value="Payment">Payments (Cr)</option>
              <option value="Credit Note">Credit Notes (Cr)</option>
              <option value="Sales Return">Sales Returns (Cr)</option>
              <option value="Refund">Refunds (Dr)</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-[#4B5563] mb-1">From Date (AD)</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full h-9 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] focus:bg-white px-3 font-mono outline-none"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-[#4B5563] mb-1">To Date (AD)</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full h-9 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] focus:bg-white px-3 font-mono outline-none"
            />
          </div>

          <div className="lg:col-span-2 flex items-center justify-end">
            <button
              type="button"
              onClick={() => {
                setDateFrom('');
                setDateTo('');
                setTypeFilter('ALL');
                setSearchQuery('');
              }}
              className="h-9 w-full sm:w-auto px-3.5 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#4B5563] hover:text-[#111827] inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </div>

      {/* Chronological Customer Ledger Table */}
      <div className="bg-white rounded-2xl border border-[#E8EBF0] shadow-[0_1px_2px_rgba(16,24,40,0.03)] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#ECEEF2] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-[#111827]">
            Individual Statement of Account ({ledgerComputation.rows.length} entr{ledgerComputation.rows.length === 1 ? 'y' : 'ies'})
          </span>
          <span className="text-[11px] text-[#6B7280]">
            Read-only double-entry customer sub-ledger (Dr = Receivable, Cr = Receipt / Adjustment)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr>
                <th className="px-4 py-3 uppercase whitespace-nowrap">Date (AD / BS)</th>
                <th className="px-4 py-3 uppercase whitespace-nowrap">Doc / Ref No.</th>
                <th className="px-4 py-3 uppercase whitespace-nowrap">Type</th>
                <th className="px-4 py-3 uppercase">Particulars</th>
                <th className="px-4 py-3 uppercase whitespace-nowrap">Method / Status</th>
                <th className="px-4 py-3 uppercase text-right whitespace-nowrap">Debit (NPR)</th>
                <th className="px-4 py-3 uppercase text-right whitespace-nowrap">Credit (NPR)</th>
                <th className="px-4 py-3 uppercase text-right whitespace-nowrap">Running Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F3F7]">
              {dateFrom && (
                <tr className="bg-[#F8F9FB] font-semibold text-[#374151]">
                  <td className="px-4 py-3 font-mono whitespace-nowrap">
                    <div>{dateFrom}</div>
                    <div className="text-[10px] text-[#6B7280]">{toNepalBsDate(dateFrom)} BS</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[#6B7280]">OPENING</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-[#F3F4F6] text-[#4B5563]">
                      Brought Forward
                    </span>
                  </td>
                  <td className="px-4 py-3">Opening balance prior to {dateFrom}</td>
                  <td className="px-4 py-3 text-[#9CA3AF]">—</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {ledgerComputation.openingBalance > 0
                      ? ledgerComputation.openingBalance.toLocaleString('en-NP', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                      : '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {ledgerComputation.openingBalance < 0
                      ? Math.abs(ledgerComputation.openingBalance).toLocaleString('en-NP', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                      : '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#111827]">
                    {formatDrCr(ledgerComputation.openingBalance)}
                  </td>
                </tr>
              )}

              {ledgerComputation.rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-sm text-[#6B7280]">
                    No ledger transactions found for {resolvedName} in the selected filter range.
                  </td>
                </tr>
              ) : (
                ledgerComputation.rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#FAFBFD]">
                    <td className="px-4 py-3 font-mono whitespace-nowrap">
                      <div className="text-[#111827] font-medium">{row.date || '—'}</div>
                      <div className="text-[10px] text-[#6B7280]">{row.bsDate} BS</div>
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-[#111827] whitespace-nowrap">
                      {row.refNo}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${getEntryTypeBadge(row.entryType)}`}
                      >
                        {row.entryType}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#374151] max-w-md">{row.particulars}</td>
                    <td className="px-4 py-3 text-[#6B7280] whitespace-nowrap">{row.methodOrStatus}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-[#111827] whitespace-nowrap">
                      {row.debit > 0
                        ? row.debit.toLocaleString('en-NP', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                        : <span className="text-[#D1D5DB]">—</span>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-[#15803D] whitespace-nowrap">
                      {row.credit > 0
                        ? row.credit.toLocaleString('en-NP', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                        : <span className="text-[#D1D5DB]">—</span>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#111827] whitespace-nowrap">
                      {row.runningBalanceLabel}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="bg-[#F8F9FB] border-t-2 border-[#E8EBF0] font-bold text-[#111827]">
                <td colSpan={5} className="px-4 py-3.5 text-right text-xs uppercase tracking-wider text-[#4B5563]">
                  Statement Totals &amp; Closing Balance
                </td>
                <td className="px-4 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {ledgerComputation.periodDebit.toLocaleString('en-NP', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </td>
                <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#15803D] whitespace-nowrap">
                  {ledgerComputation.periodCredit.toLocaleString('en-NP', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </td>
                <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#6347F5] whitespace-nowrap">
                  {formatDrCr(ledgerComputation.closingBalance)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};
