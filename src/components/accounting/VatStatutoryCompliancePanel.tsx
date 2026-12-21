import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Download,
  FileCheck,
  FileSignature,
  Printer,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  CbmsSubmissionLog,
  GLAccount,
  GLJournalEntry,
  Invoice,
  ManualSalesReturnRecord,
  PaymentAllocation,
  PurchaseOrder,
  PurchaseReturnRecord,
  SupplierPaymentRecord,
  WorkshopProfile,
} from '../../types';
import {
  formatAccountingNPR,
  isCreditNoteInvoice,
  isInvoiceSyncedToCbms,
  round2,
} from '../../utils/accountingEngine';
import { adToBs, formatBsYearMonthLabel, getBsYearMonthKey, getTodayAd } from '../../utils/nepaliDate';
import {
  buildInputVatAddBackJournalEntry,
  PurchaseBillVatOrdinanceAssessment,
  STANDARD_PAYMENT_LIMIT_DAYS,
  VAT_ORDINANCE_2083_AD_DATE,
  VAT_ORDINANCE_2083_BS_LABEL,
  VatOrdinance180Status,
  VatOrdinancePortfolioSummary,
} from '../../utils/vatOrdinance2083';
import { transmitDocumentToIrdCbms } from '../../services/irdCbmsService';

interface VatStatutoryCompliancePanelProps {
  mode: 'vat_sales_returns' | 'vat_purchase_returns' | 'vat_180_day_ordinance';
  profile: WorkshopProfile;
  filterMonth: string;
  availableMonths: string[];
  onFilterMonthChange: (m: string) => void;
  invoices: Invoice[];
  manualSalesReturns: ManualSalesReturnRecord[];
  purchaseOrders: PurchaseOrder[];
  purchaseReturns: PurchaseReturnRecord[];
  supplierPayments: SupplierPaymentRecord[];
  paymentAllocations: PaymentAllocation[];
  glAccounts: GLAccount[];
  ordinanceSummary: VatOrdinancePortfolioSummary;
  currentUserName?: string;
  onUpdatePurchaseOrder?: (updatedPO: PurchaseOrder) => void;
  onAddJournalEntry?: (entry: GLJournalEntry) => void;
  onAddGLAccount?: (account: GLAccount) => void;
  onVerifyAndSyncCbms?: (updatedInv: Invoice, log: CbmsSubmissionLog) => void;
  onOpenPrintModal: (type: 'sales_returns' | 'purchase_returns' | 'vat_return') => void;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const csv = [
    headers.join(','),
    ...rows.map((r) =>
      r
        .map((cell) => {
          const str = String(cell ?? '');
          return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
        })
        .join(',')
    ),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const VatStatutoryCompliancePanel: React.FC<VatStatutoryCompliancePanelProps> = ({
  mode,
  profile,
  filterMonth,
  availableMonths,
  onFilterMonthChange,
  invoices,
  manualSalesReturns,
  purchaseOrders,
  purchaseReturns,
  glAccounts,
  ordinanceSummary,
  currentUserName = 'Accountant',
  onUpdatePurchaseOrder,
  onAddJournalEntry,
  onAddGLAccount,
  onVerifyAndSyncCbms,
  onOpenPrintModal,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [syncingReturnId, setSyncingReturnId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'All' | VatOrdinance180Status>('All');
  const [banner, setBanner] = useState<{ tone: 'success' | 'warning' | 'error'; text: string } | null>(null);

  // Written Advance Agreement Modal State
  const [agreementModalPo, setAgreementModalPo] = useState<PurchaseOrder | null>(null);
  const [hasAgreement, setHasAgreement] = useState(true);
  const [agreedDays, setAgreedDays] = useState('240');
  const [agreementDate, setAgreementDate] = useState('');
  const [agreementReference, setAgreementReference] = useState('');
  const [supplierInvoiceDate, setSupplierInvoiceDate] = useState('');
  const [agreementFormError, setAgreementFormError] = useState<string | null>(null);

  // =========================================================================
  // 1. SALES RETURN REGISTER DATA (IRD Credit Notes + Manual Sales Returns)
  // =========================================================================
  const salesReturnRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const irdCreditNotes = invoices
      .filter((inv) => isCreditNoteInvoice(inv))
      .filter((inv) => filterMonth === 'All' || getBsYearMonthKey(inv.date || inv.createdAt, inv.bsDate) === filterMonth)
      .map((inv) => {
        const adDate = (inv.date || inv.createdAt || '').slice(0, 10);
        const bsDate = inv.bsDate || adToBs(adDate || undefined).formatted;
        const taxable = round2(Math.abs(Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0)));
        const vat = round2(Math.abs(Number(inv.vatAmount ?? inv.totalVatAmount ?? 0)));
        const gross = round2(Math.abs(Number(inv.grandTotal ?? round2(taxable + vat))));
        return {
          id: inv.id,
          source: 'IRD CBMS Credit Note' as const,
          creditNoteNumber: inv.invoiceNumber,
          originalInvoiceNumber: inv.originalInvoiceNumber || inv.originalInvoiceId || '—',
          dateAd: adDate,
          dateBs: bsDate,
          buyerName: inv.customerName,
          buyerPan: inv.customerPan || 'Consumer',
          reason: inv.creditNoteReason || 'Sales Return / Tax Adjustment',
          taxable,
          vat,
          gross,
          cbmsSynced: isInvoiceSyncedToCbms(inv),
          cbmsAck: inv.irdSyncDetails?.cbmsAckNumber || inv.irdCompliance?.irdAcknowledgementCode || '',
          rawInvoice: inv,
        };
      });

    const manualRows = (manualSalesReturns || [])
      .filter((ret) => filterMonth === 'All' || getBsYearMonthKey(ret.date) === filterMonth)
      .map((ret) => {
        const adDate = (ret.date || '').slice(0, 10);
        const bsDate = adToBs(adDate || undefined).formatted;
        const taxable = round2(Math.abs(Number(ret.subtotalAdjustment || 0)));
        const vat = round2(Math.abs(Number(ret.vatAdjustment || 0)));
        const gross = round2(Math.abs(Number(ret.totalAdjustment || round2(taxable + vat))));
        return {
          id: ret.id,
          source: 'Manual Sales Return' as const,
          creditNoteNumber: ret.creditNoteNumber || ret.returnNumber,
          originalInvoiceNumber: ret.physicalInvoiceNumber || ret.erpSalesId || '—',
          dateAd: adDate,
          dateBs: bsDate,
          buyerName: ret.customerName,
          buyerPan: 'Manual/Counter',
          reason: ret.reason || ret.returnType,
          taxable,
          vat,
          gross,
          cbmsSynced: false,
          cbmsAck: 'NON-IRD',
          rawInvoice: undefined as Invoice | undefined,
        };
      });

    return [...irdCreditNotes, ...manualRows]
      .filter((r) => {
        if (!q) return true;
        return (
          r.creditNoteNumber.toLowerCase().includes(q) ||
          r.originalInvoiceNumber.toLowerCase().includes(q) ||
          r.buyerName.toLowerCase().includes(q) ||
          r.buyerPan.toLowerCase().includes(q) ||
          r.reason.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.dateAd.localeCompare(a.dateAd));
  }, [invoices, manualSalesReturns, filterMonth, searchQuery]);

  const salesReturnTotals = useMemo(
    () =>
      salesReturnRows.reduce(
        (acc, r) => ({
          taxable: round2(acc.taxable + r.taxable),
          vat: round2(acc.vat + r.vat),
          gross: round2(acc.gross + r.gross),
        }),
        { taxable: 0, vat: 0, gross: 0 }
      ),
    [salesReturnRows]
  );

  // =========================================================================
  // 2. PURCHASE RETURN REGISTER DATA (Supplier Debit Notes)
  // =========================================================================
  const purchaseReturnRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (purchaseReturns || [])
      .filter((pr) => filterMonth === 'All' || getBsYearMonthKey(pr.date) === filterMonth)
      .map((pr) => {
        const adDate = (pr.date || '').slice(0, 10);
        const bsDate = adToBs(adDate || undefined).formatted;
        return {
          ...pr,
          dateAd: adDate,
          dateBs: bsDate,
        };
      })
      .filter((pr) => {
        if (!q) return true;
        return (
          pr.debitNoteNumber.toLowerCase().includes(q) ||
          pr.originalPoNumber.toLowerCase().includes(q) ||
          pr.supplierName.toLowerCase().includes(q) ||
          (pr.supplierPanVat || '').toLowerCase().includes(q) ||
          (pr.reason || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.dateAd.localeCompare(a.dateAd));
  }, [purchaseReturns, filterMonth, searchQuery]);

  const purchaseReturnTotals = useMemo(
    () =>
      purchaseReturnRows.reduce(
        (acc, r) => ({
          taxable: round2(acc.taxable + Number(r.subtotal || 0)),
          vat: round2(acc.vat + Number(r.vatAmount || 0)),
          gross: round2(acc.gross + Number(r.totalAmount || 0)),
        }),
        { taxable: 0, vat: 0, gross: 0 }
      ),
    [purchaseReturnRows]
  );

  // =========================================================================
  // 3. 180-DAY VAT ORDINANCE (23 MANGSIR 2083) DATA & ACTIONS
  // =========================================================================
  const filteredAssessments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ordinanceSummary.assessments.filter((a) => {
      if (statusFilter !== 'All' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.poNumber.toLowerCase().includes(q) ||
        a.billNumber.toLowerCase().includes(q) ||
        a.supplierName.toLowerCase().includes(q) ||
        a.supplierPanVat.toLowerCase().includes(q) ||
        a.addBackPeriodBsLabel.toLowerCase().includes(q)
      );
    });
  }, [ordinanceSummary.assessments, statusFilter, searchQuery]);

  const handleSyncSalesReturnToCbms = async (inv: Invoice) => {
    if (!onVerifyAndSyncCbms || syncingReturnId) return;
    setSyncingReturnId(inv.id);
    setBanner(null);
    try {
      const outcome = await transmitDocumentToIrdCbms(inv, profile, profile.irdCbmsEnvironment || 'uat');
      onVerifyAndSyncCbms(outcome.updatedInvoice, outcome.log);
      setBanner({
        tone: outcome.success ? (outcome.mode === 'uat_validation' ? 'warning' : 'success') : 'error',
        text: `${inv.invoiceNumber} (/api/billreturn) — ${outcome.log.message}`,
      });
    } finally {
      setSyncingReturnId(null);
    }
  };

  const openAgreementModal = (poId: string) => {
    const po = purchaseOrders.find((p) => p.id === poId);
    if (!po) return;
    setAgreementModalPo(po);
    setHasAgreement(Boolean(po.writtenPaymentAgreement));
    setAgreedDays(String(po.agreedPaymentTermDays || 240));
    const invDt = (po.supplierInvoiceDate || po.date || getTodayAd()).slice(0, 10);
    setSupplierInvoiceDate(invDt);
    setAgreementDate((po.agreementDate || invDt).slice(0, 10));
    setAgreementReference(po.agreementReference || '');
    setAgreementFormError(null);
  };

  const handleSaveWrittenAgreement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreementModalPo || !onUpdatePurchaseOrder) return;
    setAgreementFormError(null);

    const invDateClean = (supplierInvoiceDate || agreementModalPo.date || getTodayAd()).slice(0, 10);
    const parsedDays = Number(agreedDays);

    if (hasAgreement) {
      if (!Number.isFinite(parsedDays) || parsedDays <= STANDARD_PAYMENT_LIMIT_DAYS) {
        setAgreementFormError('Written payment period must be strictly greater than 180 days (e.g., 210, 240, or 365 days).');
        return;
      }
      if (!agreementDate) {
        setAgreementFormError('Please enter the execution date of the written agreement.');
        return;
      }
      if (agreementDate > invDateClean) {
        setAgreementFormError(
          `Ordinance Violation: Agreement date (${agreementDate}) cannot be after the supplier tax invoice date (${invDateClean}). It must be made in advance.`
        );
        return;
      }
      if (!agreementReference.trim()) {
        setAgreementFormError('Please enter a contract / agreement reference number for IRD audit proof.');
        return;
      }
    }

    const updatedPO: PurchaseOrder = {
      ...agreementModalPo,
      supplierInvoiceDate: invDateClean,
      writtenPaymentAgreement: hasAgreement,
      agreedPaymentTermDays: hasAgreement ? Math.round(parsedDays) : undefined,
      agreementDate: hasAgreement ? agreementDate : undefined,
      agreementReference: hasAgreement ? agreementReference.trim() : undefined,
    };

    onUpdatePurchaseOrder(updatedPO);
    setAgreementModalPo(null);
    setBanner({
      tone: 'success',
      text: hasAgreement
        ? `Saved written advance agreement (${Math.round(parsedDays)} days, Ref: ${agreementReference.trim()}) for ${updatedPO.poNumber}. Input VAT remains protected if settled within ${Math.round(parsedDays)} days.`
        : `Removed written agreement exception on ${updatedPO.poNumber}. Standard 180-day limit now applies.`,
    });
  };

  const handlePostAddBackVoucher = (assessment: PurchaseBillVatOrdinanceAssessment) => {
    if (!onAddJournalEntry || !onUpdatePurchaseOrder) return;
    if (assessment.disallowedInputVat <= 0 || assessment.isReversalPosted) return;

    const po = purchaseOrders.find((p) => p.id === assessment.poId);
    if (!po) return;

    // Ensure GL 6095 exists in Chart of Accounts before posting
    const has6095 = glAccounts.some((a) => a.accountCode === '6095');
    if (!has6095 && onAddGLAccount) {
      onAddGLAccount({
        id: 'GL-6095',
        accountCode: '6095',
        accountName: 'Disallowed Input VAT Expense (Ord. 23 Mangsir 2083)',
        category: 'Expense',
        subCategory: 'Statutory Tax Adjustment',
        currentBalance: 0,
        isSystemAccount: true,
        description: 'Input VAT added back for supplier bills unpaid beyond 180 days (or written advance agreement limit)',
      });
    }

    const jv = buildInputVatAddBackJournalEntry(assessment, currentUserName, getTodayAd());
    onAddJournalEntry(jv);

    onUpdatePurchaseOrder({
      ...po,
      vatReversalPosted: true,
      vatReversalJournalId: jv.entryNumber,
      vatReversalPeriod: `${assessment.addBackPeriodBsLabel} (${assessment.addBackPeriodAd})`,
      vatReversalAmount: assessment.disallowedInputVat,
      vatReversalPostedAt: new Date().toISOString(),
    });

    setBanner({
      tone: 'success',
      text: `Posted GL Add-Back Voucher ${jv.entryNumber} (Dr 6095 / Cr 1250 for ${formatAccountingNPR(assessment.disallowedInputVat)}) for ${assessment.billNumber} in return period ${assessment.addBackPeriodBsLabel}.`,
    });
  };

  const renderOrdinanceStatusBadge = (status: VatOrdinance180Status) => {
    switch (status) {
      case 'Paid Within Limit':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
            Paid Within Limit
          </span>
        );
      case 'Within 180-Day Window':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#EEF2FF] text-[#2450e6] border border-[#C7D2FE]">
            Within 180 Days
          </span>
        );
      case 'Expiring Soon':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
            Expiring &le; 30d
          </span>
        );
      case 'Protected by Written Agreement':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
            Written Agreement
          </span>
        );
      case 'Disallowed - Add-Back Required':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
            Disallowed &middot; Add-Back
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-500">
            N/A
          </span>
        );
    }
  };

  return (
    <div className="space-y-4">
      {banner && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 border ${
            banner.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : banner.tone === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.tone === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            {banner.text}
          </span>
          <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 1: STATUTORY SALES RETURN REGISTER (/api/billreturn)          */}
      {/* ================================================================= */}
      {mode === 'vat_sales_returns' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#E2E8F0] gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-[#2450e6]" />
                IRD Statutory Sales Return Register (Credit Note Book)
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Electronic Invoice Procedure 2082 &amp; VAT Rules 2052, Rule 23(1) &middot; Dedicated Sales Return Register synced with IRD CBMS <span className="font-mono font-semibold text-[#2450e6]">/api/billreturn</span> &middot; PAN {profile.panVatNumber}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenPrintModal('sales_returns')}
                className="px-3 py-1.5 bg-white hover:bg-slate-50 text-[#0F172A] border border-[#CBD5E1] rounded-lg text-xs font-semibold flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5 text-[#2450e6]" />
                Print A4 Register
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `IRD_Sales_Return_Register_${filterMonth}.csv`,
                    [
                      'Date (AD)',
                      'Date (BS)',
                      'Credit Note #',
                      'Ref Invoice #',
                      'Source',
                      'Buyer Name',
                      'Buyer PAN',
                      'Reason',
                      'Taxable Returned (NPR)',
                      '13% Output VAT Reversed (NPR)',
                      'Total Returned (NPR)',
                      'CBMS Ack',
                    ],
                    salesReturnRows.map((r) => [
                      r.dateAd,
                      r.dateBs,
                      r.creditNoteNumber,
                      r.originalInvoiceNumber,
                      r.source,
                      r.buyerName,
                      r.buyerPan,
                      r.reason,
                      r.taxable,
                      r.vat,
                      r.gross,
                      r.cbmsAck || 'PENDING',
                    ])
                  )
                }
                className="px-3 py-1.5 bg-white hover:bg-slate-50 text-[#0F172A] border border-[#CBD5E1] rounded-lg text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5 text-[#64748B]" />
                Export CSV
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search credit note #, original invoice #, buyer name, PAN, or reason..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
              />
            </div>
            <select
              value={filterMonth}
              onChange={(e) => onFilterMonthChange(e.target.value)}
              className="px-3 py-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs font-medium text-[#0F172A]"
            >
              <option value="All">All B.S. Months (FY {profile.fiscalYear})</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {formatBsYearMonthLabel(m)}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[11px] font-semibold border-b border-[#E2E8F0]">
                  <th className="p-3">Date (B.S. / A.D.)</th>
                  <th className="p-3">Credit Note #</th>
                  <th className="p-3">Original Invoice #</th>
                  <th className="p-3">Buyer &amp; PAN</th>
                  <th className="p-3">Reason for Return</th>
                  <th className="p-3 text-right">Taxable Reversed</th>
                  <th className="p-3 text-right">13% VAT Reversed</th>
                  <th className="p-3 text-right">Total Credit</th>
                  <th className="p-3 text-center">IRD CBMS (/api/billreturn)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {salesReturnRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-[#64748B]">
                      No sales returns or credit notes recorded for this period. Issue a Credit Note from Sales &amp; Billing to automatically populate this register.
                    </td>
                  </tr>
                ) : (
                  salesReturnRows.map((row) => (
                    <tr key={row.id} className="hover:bg-[#F8FAFC]">
                      <td className="p-3 font-mono whitespace-nowrap">
                        <div className="text-[#0F172A] font-semibold">{row.dateBs} B.S.</div>
                        <div className="text-[10px] text-[#64748B]">{row.dateAd}</div>
                      </td>
                      <td className="p-3 font-mono font-bold text-[#DC2626] whitespace-nowrap">
                        {row.creditNoteNumber}
                      </td>
                      <td className="p-3 font-mono text-[#2450e6] font-semibold whitespace-nowrap">
                        {row.originalInvoiceNumber}
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-[#0F172A]">{row.buyerName}</div>
                        <div className="text-[10px] font-mono text-[#64748B]">PAN: {row.buyerPan}</div>
                      </td>
                      <td className="p-3 text-[#475569] max-w-[220px]">{row.reason}</td>
                      <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatAccountingNPR(row.taxable)}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums font-bold text-[#DC2626] whitespace-nowrap">
                        {formatAccountingNPR(row.vat)}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums font-bold text-[#0F172A] whitespace-nowrap">
                        {formatAccountingNPR(row.gross)}
                      </td>
                      <td className="p-3 text-center whitespace-nowrap">
                        {row.rawInvoice ? (
                          <div className="inline-flex flex-col items-center gap-1">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                row.cbmsSynced
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {row.cbmsSynced ? row.cbmsAck || 'SYNCED' : 'PENDING CBMS'}
                            </span>
                            {onVerifyAndSyncCbms && (
                              <button
                                type="button"
                                disabled={syncingReturnId === row.rawInvoice.id}
                                onClick={() => handleSyncSalesReturnToCbms(row.rawInvoice!)}
                                className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#2450e6] hover:underline disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`w-3 h-3 ${syncingReturnId === row.rawInvoice.id ? 'animate-spin' : ''}`}
                                />
                                {row.cbmsSynced ? 'Re-Verify' : 'Sync /api/billreturn'}
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600">
                            Manual Return
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="bg-[#F8FAFC] font-bold text-[#0F172A] border-t-2 border-[#CBD5E1]">
                  <td colSpan={5} className="p-3 text-right uppercase text-[11px]">
                    Total Sales Returns / Output VAT Reversed:
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatAccountingNPR(salesReturnTotals.taxable)}
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums text-[#DC2626]">
                    {formatAccountingNPR(salesReturnTotals.vat)}
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatAccountingNPR(salesReturnTotals.gross)}
                  </td>
                  <td className="p-3 text-center text-[10px] text-[#2450e6]">IRD Annex 13</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 2: STATUTORY PURCHASE RETURN REGISTER (DEBIT NOTE BOOK)      */}
      {/* ================================================================= */}
      {mode === 'vat_purchase_returns' && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#E2E8F0] gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A] flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#2450e6]" />
                IRD Statutory Purchase Return Register (Supplier Debit Note Book)
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Electronic Invoice Procedure 2082 &amp; Nepal VAT Act 2052 &middot; Dedicated Purchase Return Register linked to entered Supplier Purchase Bills (13% ITC reversal deducted from Form VAT-01).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenPrintModal('purchase_returns')}
                className="px-3 py-1.5 bg-white hover:bg-slate-50 text-[#0F172A] border border-[#CBD5E1] rounded-lg text-xs font-semibold flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5 text-[#2450e6]" />
                Print A4 Register
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `IRD_Purchase_Return_Register_${filterMonth}.csv`,
                    [
                      'Date (AD)',
                      'Date (BS)',
                      'Debit Note #',
                      'Original PO / Bill #',
                      'Supplier Name',
                      'Supplier PAN',
                      'Reason',
                      'Taxable Returned (NPR)',
                      '13% Input VAT Reversed (NPR)',
                      'Total Debit Note (NPR)',
                    ],
                    purchaseReturnRows.map((r) => [
                      r.dateAd,
                      r.dateBs,
                      r.debitNoteNumber,
                      r.originalPoNumber,
                      r.supplierName,
                      r.supplierPanVat || '',
                      r.reason,
                      r.subtotal,
                      r.vatAmount,
                      r.totalAmount,
                    ])
                  )
                }
                className="px-3 py-1.5 bg-white hover:bg-slate-50 text-[#0F172A] border border-[#CBD5E1] rounded-lg text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5 text-[#64748B]" />
                Export CSV
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search debit note #, original PO/Bill #, supplier name, PAN, or reason..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
              />
            </div>
            <select
              value={filterMonth}
              onChange={(e) => onFilterMonthChange(e.target.value)}
              className="px-3 py-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs font-medium text-[#0F172A]"
            >
              <option value="All">All B.S. Months (FY {profile.fiscalYear})</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  {formatBsYearMonthLabel(m)}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[11px] font-semibold border-b border-[#E2E8F0]">
                  <th className="p-3">Date (B.S. / A.D.)</th>
                  <th className="p-3">Debit Note #</th>
                  <th className="p-3">Supplier Tax Bill #</th>
                  <th className="p-3">Supplier &amp; PAN</th>
                  <th className="p-3">Return Reason</th>
                  <th className="p-3 text-right">Taxable Returned</th>
                  <th className="p-3 text-right">13% ITC Reversed</th>
                  <th className="p-3 text-right">Total Debit Note</th>
                  <th className="p-3 text-center">Stock Adj</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {purchaseReturnRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-[#64748B]">
                      No supplier purchase returns / debit notes recorded for this period. Record a Purchase Return under Purchase &amp; Suppliers to auto-populate this register.
                    </td>
                  </tr>
                ) : (
                  purchaseReturnRows.map((pr) => (
                    <tr key={pr.id} className="hover:bg-[#F8FAFC]">
                      <td className="p-3 font-mono whitespace-nowrap">
                        <div className="text-[#0F172A] font-semibold">{pr.dateBs} B.S.</div>
                        <div className="text-[10px] text-[#64748B]">{pr.dateAd}</div>
                      </td>
                      <td className="p-3 font-mono font-bold text-[#DC2626] whitespace-nowrap">
                        {pr.debitNoteNumber}
                      </td>
                      <td className="p-3 font-mono text-[#2450e6] font-semibold whitespace-nowrap">
                        {pr.originalPoNumber}
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-[#0F172A]">{pr.supplierName}</div>
                        <div className="text-[10px] font-mono text-[#64748B]">
                          PAN: {pr.supplierPanVat || '—'}
                        </div>
                      </td>
                      <td className="p-3 text-[#475569] max-w-[220px]">{pr.reason}</td>
                      <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatAccountingNPR(pr.subtotal)}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums font-bold text-[#DC2626] whitespace-nowrap">
                        {formatAccountingNPR(pr.vatAmount)}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums font-bold text-[#0F172A] whitespace-nowrap">
                        {formatAccountingNPR(pr.totalAmount)}
                      </td>
                      <td className="p-3 text-center">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                          {pr.deductStock ? 'Stock Deducted' : 'Value Only'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="bg-[#F8FAFC] font-bold text-[#0F172A] border-t-2 border-[#CBD5E1]">
                  <td colSpan={5} className="p-3 text-right uppercase text-[11px]">
                    Total Purchase Returns / Input VAT Reversed:
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatAccountingNPR(purchaseReturnTotals.taxable)}
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums text-[#DC2626]">
                    {formatAccountingNPR(purchaseReturnTotals.vat)}
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatAccountingNPR(purchaseReturnTotals.gross)}
                  </td>
                  <td className="p-3 text-center text-[10px] text-[#2450e6]">Sec. 17 Reversal</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 3: NEPAL VAT ORDINANCE OF 23 MANGSIR 2083 (180-DAY RULE)     */}
      {/* ================================================================= */}
      {mode === 'vat_180_day_ordinance' && (
        <div className="space-y-4">
          {/* Statutory Rule Summary Card */}
          <div className="bg-white border border-[#C7D2FE] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] text-[#2450e6] flex items-center justify-center shrink-0">
                <Scale className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    Nepal VAT Ordinance of {VAT_ORDINANCE_2083_BS_LABEL} ({VAT_ORDINANCE_2083_AD_DATE} A.D.)
                  </h3>
                  <span className="px-2 py-0.5 rounded bg-[#EEF2FF] text-[#2450e6] text-[10px] font-bold">
                    180-Day Unpaid Supplier Rule
                  </span>
                </div>
                <ul className="text-xs text-[#475569] space-y-0.5 list-disc list-inside">
                  <li>
                    If a VAT-registered buyer does not pay the supplier within <strong>180 days</strong> of the tax invoice date, Input VAT (13% ITC) on the unpaid portion <strong>cannot be deducted</strong>.
                  </li>
                  <li>
                    If Input VAT was already deducted, it must be <strong>added back in the VAT return for the exact period when the 180 days end</strong> (posted to <span className="font-mono font-semibold text-[#0F172A]">Dr 6095 / Cr 1250</span>).
                  </li>
                  <li>
                    <strong>Written Agreement Exception:</strong> A written agreement made <strong>in advance</strong> (on or before the tax invoice date) setting a longer payment period preserves Input VAT deductibility provided payment is settled within that agreed period.
                  </li>
                </ul>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenPrintModal('vat_return')}
                className="px-3 py-2 bg-white hover:bg-slate-50 border border-[#CBD5E1] text-[#0F172A] rounded-lg text-xs font-semibold flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5 text-[#2450e6]" />
                Print Form VAT-01
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `Nepal_VAT_Ordinance_2083_180Day_Compliance.csv`,
                    [
                      'Bill / PO #',
                      'Supplier',
                      'Supplier PAN',
                      'Tax Invoice Date (AD)',
                      'Tax Invoice Date (BS)',
                      'Limit (Days)',
                      'Effective Deadline (AD)',
                      'Effective Deadline (BS)',
                      'Add-Back Return Period',
                      'Return-Adjusted Bill',
                      'Paid Within Limit',
                      'Unpaid At Limit',
                      'Net Input VAT',
                      'Eligible ITC',
                      'Disallowed Input VAT (Add-Back)',
                      'Status',
                      'GL Reversal Posted',
                    ],
                    filteredAssessments.map((a) => [
                      a.billNumber,
                      a.supplierName,
                      a.supplierPanVat,
                      a.invoiceDateAd,
                      a.invoiceDateBs,
                      a.effectiveLimitDays,
                      a.effectiveDeadlineAd,
                      a.effectiveDeadlineBs,
                      `${a.addBackPeriodBsLabel} (${a.addBackPeriodAd})`,
                      a.returnAdjustedGross,
                      a.paidWithinDeadline,
                      a.unpaidAtDeadline,
                      a.returnAdjustedInputVat,
                      a.eligibleInputVat,
                      a.disallowedInputVat,
                      a.status,
                      a.isReversalPosted ? 'Yes' : 'No',
                    ])
                  )
                }
                className="px-3 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Export Audit CSV
              </button>
            </div>
          </div>

          {/* 4 Ordinance KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase text-[#64748B]">Eligible Input VAT</div>
              <div className="text-lg sm:text-xl font-bold font-mono text-emerald-700 mt-1">
                {formatAccountingNPR(ordinanceSummary.totalEligibleInputVat)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">
                {ordinanceSummary.totalReceivedVatBills} received supplier tax bills
              </div>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase text-[#64748B]">Expiring Within 30 Days</div>
              <div className="text-lg sm:text-xl font-bold font-mono text-amber-600 mt-1">
                {formatAccountingNPR(ordinanceSummary.totalAtRiskInputVat)}
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">
                {ordinanceSummary.expiringSoonCount} bill(s) approaching deadline
              </div>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
              <div className="text-[11px] font-semibold uppercase text-[#64748B]">Written Advance Agreements</div>
              <div className="text-lg sm:text-xl font-bold text-[#2450e6] mt-1">
                {ordinanceSummary.protectedByAgreementCount} Active
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">Extended term &gt;180d on file</div>
            </div>

            <div className="bg-white border border-rose-200 rounded-xl p-4 bg-rose-50/30">
              <div className="text-[11px] font-semibold uppercase text-rose-700">Disallowed Input VAT (Add-Back)</div>
              <div className="text-lg sm:text-xl font-bold font-mono text-rose-700 mt-1">
                {formatAccountingNPR(ordinanceSummary.totalDisallowedInputVat)}
              </div>
              <div className="text-[11px] text-rose-600 mt-0.5">
                {ordinanceSummary.disallowedCount} bill(s) &middot; {formatAccountingNPR(ordinanceSummary.totalUnpostedAddBackVat)} unposted to GL
              </div>
            </div>
          </div>

          {/* Search & Status Filters */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search supplier bill #, PO #, supplier name, PAN, or add-back period..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {(
                  [
                    'All',
                    'Disallowed - Add-Back Required',
                    'Expiring Soon',
                    'Protected by Written Agreement',
                    'Within 180-Day Window',
                    'Paid Within Limit',
                  ] as const
                ).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors ${
                      statusFilter === st
                        ? 'bg-[#2450e6] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {st === 'Disallowed - Add-Back Required'
                      ? `Disallowed (${ordinanceSummary.disallowedCount})`
                      : st === 'Expiring Soon'
                      ? `Expiring (${ordinanceSummary.expiringSoonCount})`
                      : st === 'Protected by Written Agreement'
                      ? `Written Agmt (${ordinanceSummary.protectedByAgreementCount})`
                      : st}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[11px] font-semibold border-b border-[#E2E8F0]">
                    <th className="p-3">Supplier Bill / PO</th>
                    <th className="p-3">Tax Invoice Date</th>
                    <th className="p-3">Payment Limit &amp; Deadline</th>
                    <th className="p-3 text-right">Paid / Unpaid</th>
                    <th className="p-3 text-right">Eligible ITC</th>
                    <th className="p-3 text-right">Add-Back VAT</th>
                    <th className="p-3">Add-Back Period</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredAssessments.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-[#64748B]">
                        No received supplier VAT bills match this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredAssessments.map((a) => {
                      const po = purchaseOrders.find((p) => p.id === a.poId);
                      return (
                        <tr
                          key={a.poId}
                          className={`hover:bg-[#F8FAFC] ${
                            a.status === 'Disallowed - Add-Back Required' ? 'bg-rose-50/30' : ''
                          }`}
                        >
                          <td className="p-3">
                            <div className="font-mono font-bold text-[#2450e6]">{a.billNumber}</div>
                            <div className="font-semibold text-[#0F172A]">{a.supplierName}</div>
                            <div className="text-[10px] font-mono text-[#64748B]">PAN: {a.supplierPanVat}</div>
                          </td>
                          <td className="p-3 font-mono whitespace-nowrap">
                            <div className="text-[#0F172A] font-semibold">{a.invoiceDateBs} B.S.</div>
                            <div className="text-[10px] text-[#64748B]">
                              {a.invoiceDateAd} ({a.daysElapsed}d ago)
                            </div>
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            <div className="font-semibold text-[#0F172A] flex items-center gap-1">
                              <CalendarClock className="w-3.5 h-3.5 text-[#2450e6]" />
                              {a.effectiveLimitDays} days
                              {a.hasValidAdvanceAgreement && (
                                <span className="text-[10px] font-mono text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                                  Agmt
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] font-mono text-[#64748B]">
                              Due: {a.effectiveDeadlineBs} B.S. ({a.effectiveDeadlineAd})
                            </div>
                            {a.agreementInvalidReason && (
                              <div className="text-[10px] text-rose-600 max-w-[200px] whitespace-normal mt-0.5">
                                {a.agreementInvalidReason}
                              </div>
                            )}
                          </td>
                          <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="text-emerald-700">Paid: {formatAccountingNPR(a.paidWithinDeadline)}</div>
                            <div className={a.unpaidAtDeadline > 0 ? 'text-rose-600 font-semibold' : 'text-[#64748B]'}>
                              Unpaid: {formatAccountingNPR(a.unpaidAtDeadline)}
                            </div>
                          </td>
                          <td className="p-3 text-right font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                            {formatAccountingNPR(a.eligibleInputVat)}
                          </td>
                          <td className="p-3 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                            <span className={a.disallowedInputVat > 0 ? 'text-rose-700' : 'text-slate-400'}>
                              {formatAccountingNPR(a.disallowedInputVat)}
                            </span>
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            <div className="font-semibold text-[#0F172A]">{a.addBackPeriodBsLabel}</div>
                            <div className="text-[10px] font-mono text-[#64748B]">{a.addBackPeriodAd}</div>
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            <div>{renderOrdinanceStatusBadge(a.status)}</div>
                            {a.isReversalPosted && (
                              <div className="text-[10px] font-mono text-emerald-700 mt-1">
                                GL Reversed ({po?.vatReversalJournalId || 'Posted'})
                              </div>
                            )}
                          </td>
                          <td className="p-3 text-right whitespace-nowrap">
                            <div className="inline-flex flex-col items-end gap-1.5">
                              {onUpdatePurchaseOrder && (
                                <button
                                  type="button"
                                  onClick={() => openAgreementModal(a.poId)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold"
                                >
                                  <FileSignature className="w-3 h-3 text-[#2450e6]" />
                                  {a.hasValidAdvanceAgreement ? 'Edit Agreement' : 'Written Agmt'}
                                </button>
                              )}
                              {a.disallowedInputVat > 0 && !a.isReversalPosted && onAddJournalEntry && onUpdatePurchaseOrder && (
                                <button
                                  type="button"
                                  onClick={() => handlePostAddBackVoucher(a)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold"
                                >
                                  <Send className="w-3 h-3" />
                                  Post Add-Back JV
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* WRITTEN ADVANCE PAYMENT AGREEMENT MODAL (ORD. 23 MANGSIR 2083)    */}
      {/* ================================================================= */}
      {agreementModalPo && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] text-[#2450e6] flex items-center justify-center">
                  <FileSignature className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Written Advance Payment Agreement &mdash; {agreementModalPo.poNumber}
                  </h4>
                  <p className="text-xs text-slate-500">
                    {agreementModalPo.supplierName} &middot; Ordinance of {VAT_ORDINANCE_2083_BS_LABEL}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAgreementModalPo(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveWrittenAgreement} className="p-6 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#1E3A8A] leading-relaxed">
                <strong>Statutory Exception Rule:</strong> Input VAT remains deductible beyond 180 days{' '}
                <strong>only</strong> if a written agreement was executed <strong>in advance</strong> (on or before the supplier tax invoice date) specifying a longer payment period and payment is settled within that agreed period.
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Supplier Tax Invoice Date (A.D.)
                </label>
                <input
                  type="date"
                  value={supplierInvoiceDate}
                  onChange={(e) => setSupplierInvoiceDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
                  required
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasAgreement}
                  onChange={(e) => setHasAgreement(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#2450e6]"
                />
                <span className="font-semibold text-slate-800">
                  Written payment agreement executed in advance (longer than 180 days)
                </span>
              </label>

              {hasAgreement && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Agreed Payment Term (Days &gt; 180)
                    </label>
                    <input
                      type="number"
                      min={181}
                      max={1095}
                      value={agreedDays}
                      onChange={(e) => setAgreedDays(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Agreement Execution Date (must be &le; Invoice Date)
                    </label>
                    <input
                      type="date"
                      value={agreementDate}
                      onChange={(e) => setAgreementDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs font-mono"
                      required
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Written Contract / Agreement Reference #
                    </label>
                    <input
                      type="text"
                      placeholder="e.g., SUP-AGMT-2083-014 / Credit Supply Contract"
                      value={agreementReference}
                      onChange={(e) => setAgreementReference(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                      required
                    />
                  </div>
                </div>
              )}

              {agreementFormError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{agreementFormError}</span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAgreementModalPo(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 font-semibold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white font-semibold flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Save Compliance Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
