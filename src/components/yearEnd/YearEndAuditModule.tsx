import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Scale,
  Unlock,
  X,
} from 'lucide-react';
import type {
  AdvanceTaxInstallment,
  AuditReportConfig,
  Customer,
  CustomerTdsCredit,
  ExpenseRecord,
  FinancialAccount,
  FixedAsset,
  FixedAssetTaxPoolOpening,
  GLJournalEntry,
  Invoice,
  LoanAccount,
  OpeningBalanceLine,
  OpeningBalancesState,
  PurchaseOrder,
  PurchaseReturnRecord,
  ManualSalesReturnRecord,
  SupplierRecord,
  VatPeriodFiling,
  WorkshopProfile,
} from '../../types';
import { adToBs } from '../../utils/nepaliDate';
import { generateUniqueId, round2 } from '../../utils/accountingEngine';
import { formatNepaliDecimal, NEPAL_FISCAL_YEARS } from '../../utils/fixedAssetsEngine';
import {
  buildIncomeTaxProvisionJournalEntry,
  buildNfrsAuditReport,
  buildOpeningBalancesJournalEntry,
  buildOpeningPartySettlementJournalEntry,
  buildYearEndAdjustmentWithAutoReversal,
  computeAnnex13Parties,
  computeIncomeTaxForFiscalYear,
  computeMonthlyVatReconciliation,
  downloadCombinedAuditorExcelPack,
  YEAR_END_JV_TEMPLATES,
} from '../../utils/yearEndAuditEngine';

export type YearEndSubTab = 'vat_filing' | 'annex13_tax' | 'nfrs_audit' | 'opening_balances';

interface YearEndAuditModuleProps {
  initialTab?: YearEndSubTab;
  workshopProfile: WorkshopProfile;
  invoices: Invoice[];
  salesReturns: ManualSalesReturnRecord[];
  purchaseOrders: PurchaseOrder[];
  purchaseReturns: PurchaseReturnRecord[];
  customers: Customer[];
  suppliers: SupplierRecord[];
  expenses: ExpenseRecord[];
  journalEntries: GLJournalEntry[];
  fixedAssets: FixedAsset[];
  poolOpenings: FixedAssetTaxPoolOpening[];
  loans: LoanAccount[];
  financialAccounts: FinancialAccount[];
  advanceTaxInstallments: AdvanceTaxInstallment[];
  customerTdsCredits: CustomerTdsCredit[];
  vatPeriodFilings: VatPeriodFiling[];
  openingBalances?: OpeningBalancesState;
  auditReportConfig?: AuditReportConfig;
  currentUserName: string;
  onSaveVatPeriodFiling: (filing: VatPeriodFiling) => void;
  onToggleVatPeriodLock: (bsMonthKey: string, isLocked: boolean) => void;
  onPostJournalEntries: (entries: GLJournalEntry[]) => void;
  onSaveOpeningBalances: (state: OpeningBalancesState, journalEntry?: GLJournalEntry | null) => void;
  onSaveAuditReportConfig: (config: AuditReportConfig) => void;
}

const DEFAULT_AUDIT_CONFIG: AuditReportConfig = {
  entityType: 'Private Limited Company',
  reportingStandard: 'NFRS for SMEs',
  corporateTaxRatePct: 25,
  accountingPolicies:
    'Financial statements are prepared in accordance with NFRS for SMEs under the historical cost convention on an accrual basis. Inventories are valued at lower of FIFO cost and net realizable value. Property, plant and equipment are depreciated using WDV/SLM as disclosed in Note 4.',
  customNotes: 'All amounts are stated in Nepalese Rupees (NPR) unless otherwise specified.',
  directorSignatoryName: 'Managing Director',
  directorSignatoryTitle: 'Board of Directors',
  auditorFirmName: 'Chartered Accountants',
  auditorName: 'Statutory Auditor',
  auditorMembershipNo: 'ICAN-XXXX',
  updatedAt: new Date().toISOString(),
};

export const YearEndAuditModule: React.FC<YearEndAuditModuleProps> = ({
  initialTab = 'vat_filing',
  workshopProfile,
  invoices,
  salesReturns,
  purchaseOrders,
  purchaseReturns,
  customers,
  suppliers,
  expenses,
  journalEntries,
  fixedAssets,
  poolOpenings,
  loans,
  financialAccounts,
  advanceTaxInstallments,
  customerTdsCredits,
  vatPeriodFilings,
  openingBalances,
  auditReportConfig,
  currentUserName,
  onSaveVatPeriodFiling,
  onToggleVatPeriodLock,
  onPostJournalEntries,
  onSaveOpeningBalances,
  onSaveAuditReportConfig,
}) => {
  const [activeTab, setActiveTab] = useState<YearEndSubTab>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const todayAd = new Date().toISOString().slice(0, 10);
  const todayBs = adToBs(todayAd);
  const defaultFy =
    todayBs.month >= 4
      ? `${todayBs.year}/${String((todayBs.year + 1) % 1000).padStart(3, '0')}`
      : `${todayBs.year - 1}/${String(todayBs.year % 1000).padStart(3, '0')}`;

  const [selectedFy, setSelectedFy] = useState<string>(
    NEPAL_FISCAL_YEARS.includes(defaultFy) ? defaultFy : '2083/084'
  );
  const [nonDeductibleAddBacks, setNonDeductibleAddBacks] = useState<number>(0);
  const [banner, setBanner] = useState<string | null>(null);

  const [configDraft, setConfigDraft] = useState<AuditReportConfig>(auditReportConfig || DEFAULT_AUDIT_CONFIG);
  useEffect(() => {
    if (auditReportConfig) setConfigDraft(auditReportConfig);
  }, [auditReportConfig]);

  // Year-End Adjustment Auto-Reversing JV state
  const [yeTemplateId, setYeTemplateId] = useState<string>(YEAR_END_JV_TEMPLATES[0].id);
  const [yeAmount, setYeAmount] = useState<number>(0);
  const [yeNarration, setYeNarration] = useState<string>('');
  const [yeAutoReverse, setYeAutoReverse] = useState<boolean>(true);

  // Opening Balances draft state
  const [obDraft, setObDraft] = useState<OpeningBalancesState>(
    openingBalances || {
      booksStartDateAd: todayAd,
      booksStartDateBs: todayBs.formatted,
      fiscalYear: selectedFy,
      priorVatCreditCarryForward: 0,
      priorRetainedEarnings: 0,
      lines: [],
      updatedAt: new Date().toISOString(),
    }
  );
  useEffect(() => {
    if (openingBalances) setObDraft(openingBalances);
  }, [openingBalances]);

  const [newObLine, setNewObLine] = useState({
    accountCode: '1020',
    accountName: 'Bank Account',
    accountType: 'Asset' as OpeningBalanceLine['accountType'],
    partyName: '',
    debit: 0,
    credit: 0,
  });

  // Computed reports
  const vatRecon = useMemo(
    () =>
      computeMonthlyVatReconciliation(
        selectedFy,
        invoices,
        salesReturns,
        purchaseOrders,
        purchaseReturns,
        vatPeriodFilings
      ),
    [selectedFy, invoices, salesReturns, purchaseOrders, purchaseReturns, vatPeriodFilings]
  );

  const annex13 = useMemo(
    () =>
      computeAnnex13Parties(
        selectedFy,
        invoices,
        salesReturns,
        purchaseOrders,
        purchaseReturns,
        customers,
        suppliers
      ),
    [selectedFy, invoices, salesReturns, purchaseOrders, purchaseReturns, customers, suppliers]
  );

  const incomeTax = useMemo(
    () =>
      computeIncomeTaxForFiscalYear(
        selectedFy,
        journalEntries,
        fixedAssets,
        poolOpenings,
        advanceTaxInstallments,
        customerTdsCredits,
        configDraft.corporateTaxRatePct || 25,
        nonDeductibleAddBacks
      ),
    [
      selectedFy,
      journalEntries,
      fixedAssets,
      poolOpenings,
      advanceTaxInstallments,
      customerTdsCredits,
      configDraft.corporateTaxRatePct,
      nonDeductibleAddBacks,
    ]
  );

  const nfrsReport = useMemo(
    () =>
      buildNfrsAuditReport(
        selectedFy,
        journalEntries,
        fixedAssets,
        loans,
        invoices,
        purchaseOrders,
        vatPeriodFilings,
        expenses
      ),
    [selectedFy, journalEntries, fixedAssets, loans, invoices, purchaseOrders, vatPeriodFilings, expenses]
  );

  const obTotals = useMemo(() => {
    const dr = round2(obDraft.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
    const cr = round2(obDraft.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0));
    return { dr, cr, diff: round2(dr - cr) };
  }, [obDraft.lines]);

  // Handlers
  const handleMarkVatMonthFiled = (row: (typeof vatRecon)[number]) => {
    const monthKey = `${row.bsYear}-${String(row.bsMonth).padStart(2, '0')}`;
    const filing: VatPeriodFiling = {
      id: row.filing?.id || generateUniqueId('VATF'),
      bsMonthKey: monthKey,
      fiscalYear: selectedFy,
      filedOutputVat: row.booksOutputVat,
      filedInputVat: row.booksInputVat,
      filedNetPayable: row.booksNetVat,
      submissionNumber: row.filing?.submissionNumber || `IRD-VAT-${monthKey.replace('-', '')}`,
      filedDateAd: todayAd,
      filedDateBs: todayBs.formatted,
      isLocked: true,
      filedBy: currentUserName,
    };
    onSaveVatPeriodFiling(filing);
    setBanner(`Marked ${row.monthLabel} VAT Return filed & locked against retroactive edits.`);
  };

  const handlePostTaxProvision = () => {
    const je = buildIncomeTaxProvisionJournalEntry(
      selectedFy,
      incomeTax.estimatedTaxLiability,
      journalEntries.length,
      currentUserName
    );
    if (!je) return;
    onPostJournalEntries([je]);
    setBanner(`Posted Year-End Income Tax Provision ${je.entryNumber} for Rs. ${formatNepaliDecimal(je.totalAmount)}.`);
  };

  const handlePostYearEndAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    const tpl = YEAR_END_JV_TEMPLATES.find((t) => t.id === yeTemplateId) || YEAR_END_JV_TEMPLATES[0];
    if (yeAmount <= 0) return;
    const entries = buildYearEndAdjustmentWithAutoReversal(
      selectedFy,
      tpl,
      yeAmount,
      yeNarration || tpl.label,
      yeAutoReverse,
      journalEntries.length,
      currentUserName
    );
    if (entries.length === 0) return;
    onPostJournalEntries(entries);
    setYeAmount(0);
    setYeNarration('');
    setBanner(
      entries.length === 2
        ? `Posted ${entries[0].entryNumber} (Ashadh end) + 1 Shrawan auto-reversal ${entries[1].entryNumber}.`
        : `Posted year-end adjustment ${entries[0].entryNumber}.`
    );
  };

  const handleAddObLine = () => {
    if ((newObLine.debit || 0) <= 0 && (newObLine.credit || 0) <= 0) return;
    setObDraft((prev) => ({
      ...prev,
      lines: [
        ...prev.lines,
        {
          id: generateUniqueId('OBL'),
          accountCode: newObLine.accountCode.trim() || '1020',
          accountName: newObLine.accountName.trim() || 'Account',
          accountType: newObLine.accountType,
          partyName: newObLine.partyName.trim() || undefined,
          debit: round2(Math.max(0, Number(newObLine.debit) || 0)),
          credit: round2(Math.max(0, Number(newObLine.credit) || 0)),
          settledAmount: 0,
          settlementHistory: [],
        },
      ],
    }));
    setNewObLine({ ...newObLine, partyName: '', debit: 0, credit: 0 });
  };

  const handleSaveOpeningBalances = (postToGl: boolean) => {
    const nextState: OpeningBalancesState = {
      ...obDraft,
      fiscalYear: selectedFy,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUserName,
    };
    let je: GLJournalEntry | null = null;
    if (postToGl) {
      if (Math.abs(obTotals.diff) > 0.05) {
        setBanner(`Opening balances must balance (Dr = Cr) before posting. Current difference: Rs. ${formatNepaliDecimal(obTotals.diff)}.`);
        return;
      }
      je = buildOpeningBalancesJournalEntry(nextState, journalEntries.length, currentUserName);
      if (je) nextState.postedJournalNumber = je.entryNumber;
    }
    onSaveOpeningBalances(nextState, je);
    setBanner(je ? `Opening balances posted to GL (${je.entryNumber}).` : 'Saved opening balances draft.');
  };

  const handleSettleOpeningPartyLine = (line: OpeningBalanceLine, isReversal = false) => {
    const cap = line.accountType === 'Customer AR' ? line.debit : line.credit;
    const alreadySettled = line.settledAmount || 0;
    const remaining = round2(Math.max(0, cap - alreadySettled));
    const settleAmt = isReversal ? alreadySettled : remaining;
    if (settleAmt <= 0) return;

    const je = buildOpeningPartySettlementJournalEntry(
      line.accountType === 'Customer AR' ? 'Customer' : 'Supplier',
      line.partyName || line.accountName,
      settleAmt,
      todayAd,
      financialAccounts[0],
      journalEntries.length,
      currentUserName,
      isReversal,
      isReversal ? 'Reversal of opening settlement' : ''
    );
    if (!je) return;

    const updatedLines = obDraft.lines.map((l) => {
      if (l.id !== line.id) return l;
      return {
        ...l,
        settledAmount: isReversal ? 0 : round2(alreadySettled + settleAmt),
        settlementHistory: [
          ...(l.settlementHistory || []),
          {
            id: generateUniqueId('OBS'),
            dateAd: todayAd,
            amount: settleAmt,
            reference: je.entryNumber,
            isReversed: isReversal,
            reversalReason: isReversal ? 'Reversed by user' : undefined,
          },
        ],
      };
    });
    const nextState = { ...obDraft, lines: updatedLines, updatedAt: new Date().toISOString() };
    setObDraft(nextState);
    onSaveOpeningBalances(nextState, je);
    setBanner(
      isReversal
        ? `Reversed opening balance settlement for ${line.partyName || line.accountName} (${je.entryNumber}).`
        : `Settled opening balance Rs. ${formatNepaliDecimal(settleAmt)} for ${line.partyName || line.accountName} (${je.entryNumber}).`
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h2 className="text-lg font-bold text-[#111827] tracking-tight">
            Year-End Filing, NFRS Audit &amp; Opening Balances
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5 leading-snug">
            VAT Period Locks &amp; Recon · Annex 13 (&gt; Rs 1L) · Income Tax Computation · NFRS Statements &amp; Auditor Excel Pack
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedFy}
            onChange={(e) => setSelectedFy(e.target.value)}
            className="h-9 px-2.5 border border-slate-300 rounded-lg text-xs bg-white font-medium"
          >
            {NEPAL_FISCAL_YEARS.map((fy) => (
              <option key={fy} value={fy}>FY {fy}</option>
            ))}
          </select>
          <button
            onClick={() =>
              downloadCombinedAuditorExcelPack(
                workshopProfile,
                configDraft,
                nfrsReport,
                annex13,
                vatRecon,
                incomeTax,
                fixedAssets,
                poolOpenings
              )
            }
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4]"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Auditor Year-End Pack (.xls)
          </button>
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 border-b border-[#E8EBF0] overflow-x-auto">
        {(
          [
            { id: 'vat_filing', label: 'VAT Recon & Period Locks', icon: Lock },
            { id: 'annex13_tax', label: 'Annex 13 & Income Tax', icon: ClipboardCheck },
            { id: 'nfrs_audit', label: 'NFRS Audit Report & Checks', icon: BookOpenCheck },
            { id: 'opening_balances', label: 'Opening Balances & Year-End JVs', icon: Scale },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${
                active
                  ? 'border-[#2450e6] text-[#2450e6]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111827] hover:border-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: VAT RECON & PERIOD LOCKS ================= */}
      {activeTab === 'vat_filing' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
            Locking a filed Bikram Sambat month prevents issuing, modifying, or cancelling tax invoices in that period so filed IRD VAT returns always reconcile 100% with your books.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-200 text-[11px] text-slate-600">
                <tr>
                  <th className="text-left px-3.5 py-2.5 font-semibold">BS Month</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Books Output VAT</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Books Input VAT</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Books Net VAT</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Filed Net VAT</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Variance</th>
                  <th className="text-right px-3.5 py-2.5 font-semibold">Filing &amp; Lock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {vatRecon.map((row) => {
                  const monthKey = `${row.bsYear}-${String(row.bsMonth).padStart(2, '0')}`;
                  return (
                    <tr key={monthKey} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-2.5 font-semibold text-slate-900">{row.monthLabel}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatNepaliDecimal(row.booksOutputVat)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatNepaliDecimal(row.booksInputVat)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{formatNepaliDecimal(row.booksNetVat)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{row.isFiled ? formatNepaliDecimal(row.filedNetVat) : '—'}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums font-semibold ${Math.abs(row.variance) > 0.5 ? 'text-rose-600' : 'text-emerald-700'}`}>
                        {row.isFiled ? formatNepaliDecimal(row.variance) : '—'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        {!row.isFiled ? (
                          <button
                            onClick={() => handleMarkVatMonthFiled(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#2450e6] text-white text-[11px] font-semibold hover:bg-[#1d42c4]"
                          >
                            <Lock className="w-3 h-3" /> Mark Filed &amp; Lock
                          </button>
                        ) : (
                          <button
                            onClick={() => onToggleVatPeriodLock(monthKey, !row.isLocked)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold ${
                              row.isLocked
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : 'border-amber-300 bg-amber-50 text-amber-800'
                            }`}
                          >
                            {row.isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                            {row.isLocked ? 'Locked (Filed)' : 'Unlocked'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 2: ANNEX 13 & INCOME TAX ================= */}
      {activeTab === 'annex13_tax' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Income Tax Computation */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Income Tax Computation (FY {selectedFy})</h3>
              <button
                onClick={handlePostTaxProvision}
                disabled={incomeTax.estimatedTaxLiability <= 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4] disabled:opacity-40"
              >
                Post Tax Provision JV
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tax Rate (%)</label>
                <input
                  type="number"
                  step="0.5"
                  value={configDraft.corporateTaxRatePct}
                  onChange={(e) => setConfigDraft({ ...configDraft, corporateTaxRatePct: Number(e.target.value) || 0 })}
                  className="h-9 w-full px-2.5 border border-slate-300 rounded-lg text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Non-Deductible Add-Backs (Rs)</label>
                <input
                  type="number"
                  min={0}
                  value={nonDeductibleAddBacks}
                  onChange={(e) => setNonDeductibleAddBacks(Math.max(0, Number(e.target.value) || 0))}
                  className="h-9 w-full px-2.5 border border-slate-300 rounded-lg text-xs tabular-nums"
                />
              </div>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {[
                { label: 'Accounting Profit Before Tax', val: incomeTax.accountingProfitBeforeTax },
                { label: 'Add: Book Depreciation Disallowed', val: incomeTax.bookDepreciationAddBack },
                { label: 'Add: Non-Deductible Expenses / Add-Backs', val: incomeTax.nonDeductibleAddBacks },
                { label: 'Add: Taxable Pool Disposal Gain (Schedule 2)', val: incomeTax.taxableGainOnPoolDisposal },
                { label: 'Less: Tax Depreciation (Schedule 2 / Annex 5)', val: -incomeTax.taxDepreciationSchedule2 },
                { label: 'Taxable Income', val: incomeTax.taxableIncome, bold: true },
                { label: `Corporate Tax @ ${incomeTax.taxRatePct}%`, val: incomeTax.estimatedTaxLiability, bold: true },
                { label: 'Less: Advance Tax Paid (Poush/Chaitra/Ashadh)', val: -incomeTax.advanceTaxPaid },
                { label: 'Less: Customer-Withheld TDS Credits', val: -incomeTax.customerTdsCredits },
                { label: 'Net Tax Payable / (Refundable)', val: incomeTax.netTaxPayableOrRefund, bold: true, accent: true },
              ].map((row) => (
                <div key={row.label} className={`py-2 flex justify-between ${row.bold ? 'font-bold' : ''}`}>
                  <span className="text-slate-700">{row.label}</span>
                  <span className={`font-mono tabular-nums ${row.accent ? 'text-[#2450e6]' : 'text-slate-900'}`}>
                    Rs. {formatNepaliDecimal(row.val)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Annex 13 Parties >= Rs 1 Lakh */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Annex 13 — Parties &gt;= Rs. 1,00,000</h3>
                <p className="text-[11px] text-slate-500">Missing 9-digit PANs are flagged in red prior to IRD e-filing.</p>
              </div>
              <span className="text-xs font-semibold text-slate-600">{annex13.length} parties</span>
            </div>
            {annex13.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No customers or suppliers crossed Rs. 1,00,000 in FY {selectedFy} yet.
              </div>
            ) : (
              <div className="overflow-x-auto flex-1">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="text-left px-4 py-2.5">Party</th>
                      <th className="text-left px-3 py-2.5">PAN / VAT</th>
                      <th className="text-right px-3 py-2.5">Taxable</th>
                      <th className="text-right px-4 py-2.5">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {annex13.map((p) => (
                      <tr key={`${p.partyType}-${p.partyId}`} className={p.isPanMissing ? 'bg-rose-50/60' : ''}>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{p.partyName}</div>
                          <div className="text-slate-500">{p.partyType} · {p.documentCount} bills</div>
                        </td>
                        <td className="px-3 py-2.5 font-mono">
                          {p.isPanMissing ? (
                            <span className="text-rose-600 font-bold">MISSING PAN</span>
                          ) : (
                            p.panVatNumber
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatNepaliDecimal(p.taxableAmount)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{formatNepaliDecimal(p.totalAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 3: NFRS AUDIT REPORT & PRE-AUDIT CHECKS ================= */}
      {activeTab === 'nfrs_audit' && (
        <div className="space-y-4">
          {/* Pre-Audit Checks */}
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Automated Pre-Audit Checks</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {nfrsReport.preAuditChecks.map((chk) => (
                <div
                  key={chk.id}
                  className={`p-3 rounded-lg border text-xs ${
                    chk.status === 'pass'
                      ? 'bg-emerald-50/60 border-emerald-200'
                      : chk.status === 'warn'
                        ? 'bg-amber-50/70 border-amber-200'
                        : 'bg-rose-50/70 border-rose-200'
                  }`}
                >
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    {chk.status === 'pass' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    )}
                    {chk.title}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1">{chk.detail}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Statement of Financial Position & Statement of Profit or Loss */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[
              { title: `Statement of Financial Position (as at ${nfrsReport.endBs} BS)`, lines: nfrsReport.balanceSheet },
              { title: `Statement of Profit or Loss (FY ${nfrsReport.fiscalYear})`, lines: nfrsReport.profitAndLoss },
            ].map((stmt) => (
              <div key={stmt.title} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-900">
                  {stmt.title}
                </div>
                <table className="w-full text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="text-left px-3 py-2">Note</th>
                      <th className="text-left px-3 py-2">Particulars</th>
                      <th className="text-right px-3 py-2">FY {nfrsReport.fiscalYear}</th>
                      <th className="text-right px-3 py-2">FY {nfrsReport.priorFiscalYear}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stmt.lines.map((l, idx) => (
                      <tr key={idx} className={l.isTotal ? 'bg-slate-50 font-bold' : l.isHeader ? 'bg-slate-100/70 font-bold text-slate-600' : ''}>
                        <td className="px-3 py-2 text-slate-400">{l.noteNumber || ''}</td>
                        <td className="px-3 py-2 text-slate-900">{l.label}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {l.isHeader ? '' : formatNepaliDecimal(l.currentYear)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-500">
                          {l.isHeader ? '' : formatNepaliDecimal(l.priorYear)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>

          {/* Statement of Cash Flows + Editable Notes & Signatures */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-sm font-bold text-slate-900">
                Statement of Cash Flows &amp; Equity Summary
              </div>
              <div className="p-4 space-y-2 text-xs">
                {nfrsReport.cashFlowSummary.map((r, i) => (
                  <div key={i} className={`flex justify-between py-1 ${r.isTotal ? 'font-bold border-t border-slate-200 pt-2' : ''}`}>
                    <span>{r.label}</span>
                    <span className="tabular-nums">Rs. {formatNepaliDecimal(r.currentYear)}</span>
                  </div>
                ))}
                <div className="pt-3 mt-2 border-t border-slate-200 text-slate-600">
                  <strong>Equity Split:</strong> Capital Rs. {formatNepaliDecimal(nfrsReport.changesInEquity.openingCapital)} · Prior Retained Earnings Rs.{' '}
                  {formatNepaliDecimal(nfrsReport.changesInEquity.priorRetainedEarnings)} · Current Year Profit Rs.{' '}
                  {formatNepaliDecimal(nfrsReport.changesInEquity.currentYearProfit)}
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Editable NFRS Notes, Policies &amp; Signatories</h3>
                <button
                  onClick={() => {
                    onSaveAuditReportConfig({ ...configDraft, updatedAt: new Date().toISOString() });
                    setBanner('Saved NFRS audit report policies, notes & signature lines.');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold"
                >
                  <Save className="w-3.5 h-3.5" /> Save Config
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Entity Type</label>
                  <select value={configDraft.entityType} onChange={(e) => setConfigDraft({ ...configDraft, entityType: e.target.value as AuditReportConfig['entityType'] })} className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white">
                    <option value="Private Limited Company">Private Limited Company</option>
                    <option value="Proprietorship Firm">Proprietorship Firm</option>
                    <option value="Partnership Firm">Partnership Firm</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Reporting Standard</label>
                  <select value={configDraft.reportingStandard} onChange={(e) => setConfigDraft({ ...configDraft, reportingStandard: e.target.value as AuditReportConfig['reportingStandard'] })} className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white">
                    <option value="NFRS for SMEs">NFRS for SMEs</option>
                    <option value="Full NFRS">Full NFRS</option>
                    <option value="NAS for Micro Entities">NAS for Micro Entities</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Director Signatory</label>
                  <input value={configDraft.directorSignatoryName} onChange={(e) => setConfigDraft({ ...configDraft, directorSignatoryName: e.target.value })} className="w-full px-2.5 py-1.5 border border-slate-300 rounded" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Auditor / CA Firm &amp; ICAN #</label>
                  <input value={`${configDraft.auditorName} (${configDraft.auditorMembershipNo})`} onChange={(e) => setConfigDraft({ ...configDraft, auditorName: e.target.value })} className="w-full px-2.5 py-1.5 border border-slate-300 rounded" />
                </div>
              </div>
              <textarea
                rows={3}
                value={configDraft.accountingPolicies}
                onChange={(e) => setConfigDraft({ ...configDraft, accountingPolicies: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
              />
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 4: OPENING BALANCES & AUTO-REVERSING JVs ================= */}
      {activeTab === 'opening_balances' && (
        <div className="space-y-4">
          {/* Opening Balances */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Unified Opening Balances (Prior BS &amp; VAT Credit B/F)</h3>
                <p className="text-[11px] text-slate-500">
                  Enter opening Assets, Liabilities, Equity, old VAT credit carry-forward, and Customer/Supplier opening dues. Total Dr must equal Total Cr.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleSaveOpeningBalances(false)}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Save Draft
                </button>
                <button
                  onClick={() => handleSaveOpeningBalances(true)}
                  disabled={obDraft.lines.length === 0 || Math.abs(obTotals.diff) > 0.05}
                  className="h-9 px-3.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold disabled:opacity-40"
                >
                  Post Opening Balances JV
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Books Start Date (BS)</label>
                <input value={obDraft.booksStartDateBs} onChange={(e) => setObDraft({ ...obDraft, booksStartDateBs: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Prior VAT Credit Carry-Forward (Rs)</label>
                <input type="number" min={0} value={obDraft.priorVatCreditCarryForward} onChange={(e) => setObDraft({ ...obDraft, priorVatCreditCarryForward: Number(e.target.value) || 0 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-slate-500">Total Debit / Credit</div>
                <div className="font-bold text-slate-900 tabular-nums mt-0.5">
                  Dr {formatNepaliDecimal(obTotals.dr)} / Cr {formatNepaliDecimal(obTotals.cr)}
                </div>
              </div>
              <div className={`p-2.5 rounded-lg border ${Math.abs(obTotals.diff) <= 0.05 ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-200'}`}>
                <div className="text-slate-500">Balance Check</div>
                <div className={`font-bold tabular-nums mt-0.5 ${Math.abs(obTotals.diff) <= 0.05 ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {Math.abs(obTotals.diff) <= 0.05 ? 'Balanced (0.00)' : `Out by Rs. ${formatNepaliDecimal(obTotals.diff)}`}
                </div>
              </div>
            </div>

            {/* Add Opening Balance Line */}
            <div className="grid grid-cols-2 sm:grid-cols-7 gap-2 items-end text-xs bg-slate-50 p-3 rounded-lg border border-slate-200">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Type</label>
                <select value={newObLine.accountType} onChange={(e) => setNewObLine({ ...newObLine, accountType: e.target.value as OpeningBalanceLine['accountType'] })} className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white">
                  <option value="Asset">Asset</option>
                  <option value="Liability">Liability</option>
                  <option value="Equity">Equity</option>
                  <option value="Customer AR">Customer Opening AR</option>
                  <option value="Supplier AP">Supplier Opening AP</option>
                  <option value="VAT Credit Carry-Forward">VAT Credit B/F</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">GL Code</label>
                <input value={newObLine.accountCode} onChange={(e) => setNewObLine({ ...newObLine, accountCode: e.target.value })} className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white" />
              </div>
              <div className="col-span-2">
                <label className="block font-semibold text-slate-600 mb-1">Account / Party Name</label>
                <input value={newObLine.accountName} onChange={(e) => setNewObLine({ ...newObLine, accountName: e.target.value, partyName: e.target.value })} className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Debit (Rs)</label>
                <input type="number" min={0} value={newObLine.debit || ''} onChange={(e) => setNewObLine({ ...newObLine, debit: Number(e.target.value) || 0 })} className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-right tabular-nums" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Credit (Rs)</label>
                <input type="number" min={0} value={newObLine.credit || ''} onChange={(e) => setNewObLine({ ...newObLine, credit: Number(e.target.value) || 0 })} className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-right tabular-nums" />
              </div>
              <button type="button" onClick={handleAddObLine} className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded bg-[#2450e6] text-white font-semibold">
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>

            {obDraft.lines.length > 0 && (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="text-left px-3 py-2">Code &amp; Account</th>
                      <th className="text-left px-3 py-2">Type</th>
                      <th className="text-right px-3 py-2">Debit</th>
                      <th className="text-right px-3 py-2">Credit</th>
                      <th className="text-right px-3 py-2">Opening Settlement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {obDraft.lines.map((l) => {
                      const isParty = l.accountType === 'Customer AR' || l.accountType === 'Supplier AP';
                      const settled = l.settledAmount || 0;
                      const cap = l.accountType === 'Customer AR' ? l.debit : l.credit;
                      return (
                        <tr key={l.id}>
                          <td className="px-3 py-2 font-medium text-slate-900">{l.accountCode} · {l.accountName}</td>
                          <td className="px-3 py-2 text-slate-500">{l.accountType}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatNepaliDecimal(l.debit)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatNepaliDecimal(l.credit)}</td>
                          <td className="px-3 py-2 text-right">
                            {isParty ? (
                              settled < cap ? (
                                <button
                                  onClick={() => handleSettleOpeningPartyLine(l, false)}
                                  className="text-[#2450e6] font-semibold hover:underline"
                                >
                                  Settle Opening ({formatNepaliDecimal(cap - settled)})
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleSettleOpeningPartyLine(l, true)}
                                  className="inline-flex items-center gap-1 text-amber-700 font-semibold hover:underline"
                                >
                                  <RotateCcw className="w-3 h-3" /> Reverse Settlement
                                </button>
                              )
                            ) : (
                              <button
                                onClick={() => setObDraft((p) => ({ ...p, lines: p.lines.filter((x) => x.id !== l.id) }))}
                                className="text-rose-500 hover:underline"
                              >
                                Remove
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Year-End Adjustment JV Templates with 1 Shrawan Auto-Reversal */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Year-End Adjustment JVs with 1 Shrawan Auto-Reversal</h3>
              <p className="text-[11px] text-slate-500">
                Post Ashadh-end accruals or prepayments and automatically schedule their exact reversing journal on 1 Shrawan of the next fiscal year.
              </p>
            </div>
            <form onSubmit={handlePostYearEndAdjustment} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Adjustment Template</label>
                <select value={yeTemplateId} onChange={(e) => setYeTemplateId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {YEAR_END_JV_TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Amount (Rs) *</label>
                <input type="number" min={1} required value={yeAmount || ''} onChange={(e) => setYeAmount(Number(e.target.value) || 0)} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Narration</label>
                <input value={yeNarration} onChange={(e) => setYeNarration(e.target.value)} placeholder="e.g. Ashadh office rent payable" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="flex flex-col gap-2">
                <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={yeAutoReverse} onChange={(e) => setYeAutoReverse(e.target.checked)} />
                  Auto-reverse on 1 Shrawan
                </label>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white font-semibold hover:bg-[#1d42c4]">
                  Post Year-End JV
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
