import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Landmark,
  Plus,
  Receipt,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  AdvanceTaxInstallment,
  CustomerTdsCredit,
  ExciseLedgerEntry,
  ExciseRateConfig,
  ExciseReturnFiling,
  FinancialAccount,
  GLJournalEntry,
  TdsDepositVoucher,
  TdsLedgerEntry,
  TdsRateConfig,
  WorkshopProfile,
} from '../../types';
import { adToBs, BS_MONTH_NAMES } from '../../utils/nepaliDate';
import { generateUniqueId, round2 } from '../../utils/accountingEngine';
import { formatNepaliDecimal, getFiscalYearBounds, NEPAL_FISCAL_YEARS } from '../../utils/fixedAssetsEngine';
import { getNextBsMonthDue25 } from '../../utils/payrollEngine';
import {
  buildEtdsMonthlyCsv,
  computeMonthlyExciseSummary,
  computeSchedule13Excise,
  DEFAULT_EXCISE_RATES,
  DEFAULT_NEPAL_TDS_RATES,
  isTdsDepositOverdue,
  resolveTdsRate,
} from '../../utils/taxComplianceEngine';
import { exportTableToExcel } from '../../utils/documentExport';

export type TaxComplianceSubTab = 'tds' | 'excise' | 'advance_tax';

interface TaxComplianceModuleProps {
  initialTab?: TaxComplianceSubTab;
  workshopProfile: WorkshopProfile;
  financialAccounts: FinancialAccount[];
  journalEntries: GLJournalEntry[];
  tdsRates: TdsRateConfig[];
  tdsEntries: TdsLedgerEntry[];
  tdsDeposits: TdsDepositVoucher[];
  exciseRates: ExciseRateConfig[];
  exciseEntries: ExciseLedgerEntry[];
  exciseFilings: ExciseReturnFiling[];
  advanceTaxInstallments: AdvanceTaxInstallment[];
  customerTdsCredits: CustomerTdsCredit[];
  currentUserName: string;
  onSaveTdsRates: (rates: TdsRateConfig[]) => void;
  onAddTdsEntry: (entry: TdsLedgerEntry) => void;
  onRecordTdsDeposit: (voucher: TdsDepositVoucher, entryIds: string[]) => void;
  onSaveExciseRates: (rates: ExciseRateConfig[]) => void;
  onAddExciseEntry: (entry: ExciseLedgerEntry) => void;
  onMarkExciseFiled: (filing: ExciseReturnFiling) => void;
  onRecordAdvanceTax: (inst: AdvanceTaxInstallment) => void;
  onAddCustomerTdsCredit: (credit: CustomerTdsCredit) => void;
}

const FY_MONTH_ORDER = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];

export const TaxComplianceModule: React.FC<TaxComplianceModuleProps> = ({
  initialTab = 'tds',
  workshopProfile,
  financialAccounts,
  journalEntries,
  tdsRates,
  tdsEntries,
  tdsDeposits,
  exciseRates,
  exciseEntries,
  exciseFilings,
  advanceTaxInstallments,
  customerTdsCredits,
  currentUserName,
  onSaveTdsRates,
  onAddTdsEntry,
  onRecordTdsDeposit,
  onSaveExciseRates,
  onAddExciseEntry,
  onMarkExciseFiled,
  onRecordAdvanceTax,
  onAddCustomerTdsCredit,
}) => {
  const [activeTab, setActiveTab] = useState<TaxComplianceSubTab>(initialTab);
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
  const [selectedBsMonth, setSelectedBsMonth] = useState<number>(todayBs.month || 4);
  const [tdsMonthFilter, setTdsMonthFilter] = useState<string>('ALL');
  const [banner, setBanner] = useState<string | null>(null);

  const activeTdsRates = tdsRates.length > 0 ? tdsRates : DEFAULT_NEPAL_TDS_RATES;
  const activeExciseRates = exciseRates.length > 0 ? exciseRates : DEFAULT_EXCISE_RATES;

  const fyStartYear = parseInt(selectedFy.slice(0, 4), 10) || 2083;
  const bsYearForMonth = selectedBsMonth >= 4 ? fyStartYear : fyStartYear + 1;
  const activeBsMonthKey = `${bsYearForMonth}-${String(selectedBsMonth).padStart(2, '0')}`;

  // ================= TDS STATE =================
  const [showTdsModal, setShowTdsModal] = useState(false);
  const [showDepositModal, setShowDepositModal] = useState(false);
  const [showTdsRatesModal, setShowTdsRatesModal] = useState(false);
  const [editableTdsRates, setEditableTdsRates] = useState<TdsRateConfig[]>(activeTdsRates);

  const [tdsForm, setTdsForm] = useState({
    partyName: '',
    partyPan: '',
    sourceType: 'Purchase Bill' as TdsLedgerEntry['sourceType'],
    sourceRefNumber: '',
    partyVatRegistered: true,
    tdsCategoryCode: activeTdsRates[0]?.code || 'SERVICE_FEE',
    grossPaymentAmount: 0,
    dateAd: todayAd,
  });

  const [depositForm, setDepositForm] = useState({
    irdReceiptNo: '',
    revenueCode: '11122',
    depositDateAd: todayAd,
    financialAccountId: financialAccounts[0]?.id || '',
    selectedIds: [] as string[],
  });

  const filteredTdsEntries = useMemo(
    () =>
      tdsEntries.filter(
        (e) =>
          (tdsMonthFilter === 'ALL' || e.bsMonthKey === tdsMonthFilter) &&
          (!selectedFy || e.fiscalYear === selectedFy)
      ),
    [tdsEntries, tdsMonthFilter, selectedFy]
  );

  const tdsKpis = useMemo(() => {
    let total = 0;
    let pending = 0;
    let overdue = 0;
    let deposited = 0;
    filteredTdsEntries.forEach((e) => {
      total += e.tdsAmount;
      if (e.status === 'Deposited') deposited += e.tdsAmount;
      else {
        pending += e.tdsAmount;
        if (isTdsDepositOverdue(e.dueDateBs, e.status)) overdue += e.tdsAmount;
      }
    });
    return { total: round2(total), pending: round2(pending), overdue: round2(overdue), deposited: round2(deposited) };
  }, [filteredTdsEntries]);

  // ================= EXCISE STATE =================
  const [showExciseModal, setShowExciseModal] = useState(false);
  const [showExciseRatesModal, setShowExciseRatesModal] = useState(false);
  const [editableExciseRates, setEditableExciseRates] = useState<ExciseRateConfig[]>(activeExciseRates);
  const [exciseOpeningCredit, setExciseOpeningCredit] = useState<number>(0);

  const [exciseForm, setExciseForm] = useState({
    direction: 'Output (Sale)' as ExciseLedgerEntry['direction'],
    documentNumber: '',
    partyName: '',
    productName: '',
    rateConfigId: activeExciseRates[0]?.id || '',
    quantity: 1,
    baseValue: 0,
    dateAd: todayAd,
  });

  const exciseSummary = useMemo(
    () => computeMonthlyExciseSummary(exciseEntries, exciseFilings, activeBsMonthKey, exciseOpeningCredit),
    [exciseEntries, exciseFilings, activeBsMonthKey, exciseOpeningCredit]
  );

  const monthExciseEntries = useMemo(
    () => exciseEntries.filter((e) => e.bsMonthKey === activeBsMonthKey),
    [exciseEntries, activeBsMonthKey]
  );

  // ================= ADVANCE TAX STATE =================
  const [corporateTaxRatePct, setCorporateTaxRatePct] = useState<number>(25);
  const [manualEstimatedProfit, setManualEstimatedProfit] = useState<string>('');
  const [showAdvTaxModal, setShowAdvTaxModal] = useState(false);
  const [showCustTdsModal, setShowCustTdsModal] = useState(false);

  const [advTaxForm, setAdvTaxForm] = useState({
    instalmentTerm: 'Poush (40%)' as AdvanceTaxInstallment['instalmentTerm'],
    paymentDateAd: todayAd,
    voucherNumber: '',
    amount: 0,
    financialAccountId: financialAccounts[0]?.id || '',
    notes: '',
  });

  const [custTdsForm, setCustTdsForm] = useState({
    customerName: '',
    customerPan: '',
    invoiceNumber: '',
    tdsCertificateNo: '',
    amount: 0,
    dateAd: todayAd,
  });

  const glEstimatedProfit = useMemo(() => {
    const bounds = getFiscalYearBounds(selectedFy);
    let rev = 0;
    let exp = 0;
    journalEntries.forEach((je) => {
      const d = (je.date || '').slice(0, 10);
      if (d < bounds.startAd || d > bounds.endAd) return;
      je.lines.forEach((l) => {
        if (l.accountCode.startsWith('4')) rev += l.credit - l.debit;
        else if (l.accountCode.startsWith('5') || l.accountCode.startsWith('6')) exp += l.debit - l.credit;
      });
    });
    return round2(Math.max(0, rev - exp));
  }, [journalEntries, selectedFy]);

  const effectiveEstimatedProfit =
    manualEstimatedProfit.trim() !== '' ? Math.max(0, Number(manualEstimatedProfit) || 0) : glEstimatedProfit;
  const totalEstimatedAnnualTax = round2(effectiveEstimatedProfit * (corporateTaxRatePct / 100));

  const fyAdvancePayments = useMemo(
    () => advanceTaxInstallments.filter((i) => i.fiscalYear === selectedFy),
    [advanceTaxInstallments, selectedFy]
  );
  const fyCustomerTdsCredits = useMemo(
    () => customerTdsCredits.filter((c) => c.fiscalYear === selectedFy),
    [customerTdsCredits, selectedFy]
  );
  const totalCustTdsCredit = round2(fyCustomerTdsCredits.reduce((s, c) => s + c.amount, 0));

  const advanceSchedule = useMemo(() => {
    const terms: Array<{ term: AdvanceTaxInstallment['instalmentTerm']; pct: number; dueBs: string }> = [
      { term: 'Poush (40%)', pct: 40, dueBs: `${fyStartYear}-09-30` },
      { term: 'Chaitra (70%)', pct: 70, dueBs: `${fyStartYear}-12-30` },
      { term: 'Ashadh (100%)', pct: 100, dueBs: `${fyStartYear + 1}-03-31` },
    ];
    let cumPaid = totalCustTdsCredit;
    return terms.map((t) => {
      const termPaid = round2(
        fyAdvancePayments.filter((p) => p.instalmentTerm === t.term).reduce((s, p) => s + p.amount, 0)
      );
      cumPaid = round2(cumPaid + termPaid);
      const cumRequired = round2(totalEstimatedAnnualTax * (t.pct / 100));
      const balanceDue = round2(Math.max(0, cumRequired - cumPaid));
      return { ...t, cumRequired, termPaid, cumPaid, balanceDue };
    });
  }, [fyStartYear, fyAdvancePayments, totalEstimatedAnnualTax, totalCustTdsCredit]);

  // Handlers
  const handleCreateTdsEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tdsForm.partyName.trim() || tdsForm.grossPaymentAmount <= 0) return;
    const resolved = resolveTdsRate(tdsForm.tdsCategoryCode, tdsForm.partyVatRegistered, activeTdsRates);
    const bs = adToBs(tdsForm.dateAd);
    const monthKey = `${bs.year}-${String(bs.month).padStart(2, '0')}`;
    const fy =
      bs.month >= 4
        ? `${bs.year}/${String((bs.year + 1) % 1000).padStart(3, '0')}`
        : `${bs.year - 1}/${String(bs.year % 1000).padStart(3, '0')}`;
    const tdsAmount = round2(tdsForm.grossPaymentAmount * (resolved.ratePct / 100));
    const entry: TdsLedgerEntry = {
      id: generateUniqueId('TDS'),
      entryNumber: `TDS-${monthKey.replace('-', '')}-${String(tdsEntries.length + 1).padStart(4, '0')}`,
      dateAd: tdsForm.dateAd,
      dateBs: bs.formatted,
      bsMonthKey: monthKey,
      fiscalYear: fy,
      sourceType: tdsForm.sourceType,
      sourceRefNumber: tdsForm.sourceRefNumber.trim() || 'MANUAL',
      partyName: tdsForm.partyName.trim(),
      partyPan: tdsForm.partyPan.trim() || undefined,
      partyVatRegistered: tdsForm.partyVatRegistered,
      tdsCategoryCode: tdsForm.tdsCategoryCode,
      tdsCategoryLabel: resolved.config?.label || tdsForm.tdsCategoryCode,
      revenueCode: resolved.config?.revenueCode || '11122',
      grossPaymentAmount: round2(tdsForm.grossPaymentAmount),
      tdsRatePct: resolved.ratePct,
      tdsAmount,
      netPaidToParty: round2(tdsForm.grossPaymentAmount - tdsAmount),
      dueDateBs: getNextBsMonthDue25(monthKey),
      status: 'Pending Deposit',
      createdBy: currentUserName,
      createdAt: new Date().toISOString(),
    };
    onAddTdsEntry(entry);
    setShowTdsModal(false);
    setBanner(`Recorded TDS entry ${entry.entryNumber} (Rs. ${formatNepaliDecimal(tdsAmount)} @ ${resolved.ratePct}%).`);
  };

  const handleRecordDepositSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = tdsEntries.filter((t) => depositForm.selectedIds.includes(t.id) && t.status !== 'Deposited');
    if (chosen.length === 0) return;
    const totalAmount = round2(chosen.reduce((s, c) => s + c.tdsAmount, 0));
    const bs = adToBs(depositForm.depositDateAd);
    const voucher: TdsDepositVoucher = {
      id: generateUniqueId('TDSV'),
      voucherNumber: `TDSV-${bs.year}-${String(tdsDeposits.length + 1).padStart(4, '0')}`,
      bsMonthKey: chosen[0].bsMonthKey,
      fiscalYear: selectedFy,
      depositDateAd: depositForm.depositDateAd,
      depositDateBs: bs.formatted,
      irdReceiptNo: depositForm.irdReceiptNo.trim() || `EBP-${Date.now().toString().slice(-6)}`,
      revenueCode: depositForm.revenueCode || chosen[0].revenueCode,
      totalAmount,
      entryIds: chosen.map((c) => c.id),
      financialAccountId: depositForm.financialAccountId || undefined,
      recordedBy: currentUserName,
      createdAt: new Date().toISOString(),
    };
    onRecordTdsDeposit(voucher, voucher.entryIds);
    setShowDepositModal(false);
    setBanner(`Recorded IRD TDS Deposit Voucher ${voucher.voucherNumber} for Rs. ${formatNepaliDecimal(totalAmount)} with GL entry.`);
  };

  const handleExportEtdsCsv = () => {
    const csv = '\uFEFF' + buildEtdsMonthlyCsv(filteredTdsEntries, tdsMonthFilter);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `IRD_ETDS_${selectedFy.replace('/', '_')}_${tdsMonthFilter}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCreateExciseEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const cfg = activeExciseRates.find((r) => r.id === exciseForm.rateConfigId) || activeExciseRates[0];
    if (!cfg || !exciseForm.productName.trim()) return;
    const calc = computeSchedule13Excise(exciseForm.baseValue, exciseForm.quantity, cfg.mode, cfg.rate);
    const bs = adToBs(exciseForm.dateAd);
    const monthKey = `${bs.year}-${String(bs.month).padStart(2, '0')}`;
    const fy =
      bs.month >= 4
        ? `${bs.year}/${String((bs.year + 1) % 1000).padStart(3, '0')}`
        : `${bs.year - 1}/${String(bs.year % 1000).padStart(3, '0')}`;
    const entry: ExciseLedgerEntry = {
      id: generateUniqueId('EXC'),
      entryNumber: `EXC-${monthKey.replace('-', '')}-${String(exciseEntries.length + 1).padStart(4, '0')}`,
      dateAd: exciseForm.dateAd,
      dateBs: bs.formatted,
      bsMonthKey: monthKey,
      fiscalYear: fy,
      direction: exciseForm.direction,
      refDocNumber: exciseForm.documentNumber.trim() || `EX-${Date.now().toString().slice(-5)}`,
      partyName: exciseForm.partyName.trim() || 'Counter / Supplier',
      itemName: exciseForm.productName.trim(),
      quantity: Math.max(0, Number(exciseForm.quantity) || 1),
      unit: cfg.unit || 'Unit',
      baseValue: round2(exciseForm.baseValue),
      exciseMode: cfg.mode,
      exciseRate: cfg.rate,
      exciseAmount: calc.exciseAmount,
      vatBaseAfterExcise: calc.vatBaseAfterExcise,
      createdAt: new Date().toISOString(),
    };
    onAddExciseEntry(entry);
    setShowExciseModal(false);
    setBanner(`Recorded Schedule 13 Excise entry (${entry.direction}) — Excise Rs. ${formatNepaliDecimal(calc.exciseAmount)}.`);
  };

  const handleMarkExciseFiled = () => {
    const filing: ExciseReturnFiling = {
      id: generateUniqueId('EXFIL'),
      bsMonthKey: activeBsMonthKey,
      fiscalYear: selectedFy,
      filedAt: new Date().toISOString(),
      filedBy: currentUserName,
      outputExcise: exciseSummary.outputExcise,
      inputExciseCredit: exciseSummary.totalInputCredit,
      openingCredit: exciseSummary.openingCredit,
      netPayable: exciseSummary.netPayable,
      closingCreditCarryForward: exciseSummary.closingCreditCarryForward,
      lastModifiedAfterFiling: false,
    };
    onMarkExciseFiled(filing);
    setBanner(`Marked monthly Excise return filed for ${activeBsMonthKey}.`);
  };

  const handleExportExciseExcel = () => {
    exportTableToExcel(
      {
        title: `Schedule 13 Excise Register (${activeBsMonthKey})`,
        subtitle: `FY ${selectedFy} · Due Date ${exciseSummary.dueDateBs} BS`,
        companyName: workshopProfile.name,
        panVatNumber: workshopProfile.panVatNumber,
        headers: ['Date (BS)', 'Direction', 'Doc #', 'Party', 'Product', 'Qty', 'Base Value', 'Excise', 'VAT Base', 'VAT 13%'],
        rows: monthExciseEntries.map((e) => [
          e.dateBs,
          e.direction,
          e.refDocNumber,
          e.partyName,
          e.itemName,
          e.quantity,
          e.baseValue.toFixed(2),
          e.exciseAmount.toFixed(2),
          e.vatBaseAfterExcise.toFixed(2),
          round2(e.vatBaseAfterExcise * 0.13).toFixed(2),
        ]),
      },
      `Excise_Register_${activeBsMonthKey}`
    );
  };

  const handleRecordAdvanceTaxSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (advTaxForm.amount <= 0) return;
    const bs = adToBs(advTaxForm.paymentDateAd);
    const inst: AdvanceTaxInstallment = {
      id: generateUniqueId('ATAX'),
      fiscalYear: selectedFy,
      instalmentTerm: advTaxForm.instalmentTerm,
      paymentDateAd: advTaxForm.paymentDateAd,
      paymentDateBs: bs.formatted,
      voucherNumber: advTaxForm.voucherNumber.trim() || `ATAX-${Date.now().toString().slice(-6)}`,
      amount: round2(advTaxForm.amount),
      financialAccountId: advTaxForm.financialAccountId || undefined,
      notes: advTaxForm.notes.trim() || undefined,
      recordedBy: currentUserName,
      createdAt: new Date().toISOString(),
    };
    onRecordAdvanceTax(inst);
    setShowAdvTaxModal(false);
    setBanner(`Recorded ${inst.instalmentTerm} Advance Income Tax payment of Rs. ${formatNepaliDecimal(inst.amount)} with GL entry.`);
  };

  const handleAddCustomerTdsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!custTdsForm.customerName.trim() || custTdsForm.amount <= 0) return;
    const bs = adToBs(custTdsForm.dateAd);
    const credit: CustomerTdsCredit = {
      id: generateUniqueId('CTDS'),
      fiscalYear: selectedFy,
      dateAd: custTdsForm.dateAd,
      dateBs: bs.formatted,
      customerName: custTdsForm.customerName.trim(),
      customerPan: custTdsForm.customerPan.trim() || undefined,
      invoiceNumber: custTdsForm.invoiceNumber.trim() || undefined,
      tdsCertificateNo: custTdsForm.tdsCertificateNo.trim() || `CERT-${Date.now().toString().slice(-5)}`,
      amount: round2(custTdsForm.amount),
      recordedBy: currentUserName,
      createdAt: new Date().toISOString(),
    };
    onAddCustomerTdsCredit(credit);
    setShowCustTdsModal(false);
    setBanner(`Recorded customer-withheld TDS credit of Rs. ${formatNepaliDecimal(credit.amount)} from ${credit.customerName}.`);
  };

  const pendingTdsForDeposit = tdsEntries.filter((t) => t.status !== 'Deposited');

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h2 className="text-lg font-bold text-[#111827] tracking-tight">TDS, Excise &amp; Advance Tax</h2>
          <p className="text-xs text-[#6B7280] mt-0.5 leading-snug">
            IRD monthly TDS &amp; ETDS (25th due date) · Schedule 13 Excise Duty · Advance Income Tax (Poush / Chaitra / Ashadh)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-[11px] font-semibold text-slate-500">Fiscal Year</label>
          <select
            value={selectedFy}
            onChange={(e) => setSelectedFy(e.target.value)}
            className="h-9 px-2.5 border border-slate-300 rounded-lg text-xs bg-white font-medium"
          >
            {NEPAL_FISCAL_YEARS.map((fy) => (
              <option key={fy} value={fy}>
                FY {fy}
              </option>
            ))}
          </select>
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
            { id: 'tds', label: 'TDS & ETDS', icon: Receipt },
            { id: 'excise', label: 'Excise Duty (Schedule 13)', icon: ShieldCheck },
            { id: 'advance_tax', label: 'Advance Income Tax', icon: Landmark },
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

      {/* ================= TAB 1: TDS & ETDS ================= */}
      {activeTab === 'tds' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Total TDS Withheld</div>
              <div className="text-base font-bold font-mono text-slate-900 mt-0.5 tabular-nums">Rs. {formatNepaliDecimal(tdsKpis.total)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Pending Deposit (Due 25th)</div>
              <div className="text-base font-bold font-mono text-[#2450e6] mt-0.5 tabular-nums">Rs. {formatNepaliDecimal(tdsKpis.pending)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Overdue Past 25th</div>
              <div className={`text-base font-bold font-mono mt-0.5 tabular-nums ${tdsKpis.overdue > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                Rs. {formatNepaliDecimal(tdsKpis.overdue)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Deposited to IRD</div>
              <div className="text-base font-bold font-mono text-emerald-700 mt-0.5 tabular-nums">Rs. {formatNepaliDecimal(tdsKpis.deposited)}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <select
                value={tdsMonthFilter}
                onChange={(e) => setTdsMonthFilter(e.target.value)}
                className="h-9 px-2.5 border border-slate-300 rounded-lg text-xs bg-white"
              >
                <option value="ALL">All BS Months ({selectedFy})</option>
                {FY_MONTH_ORDER.map((m) => {
                  const y = m >= 4 ? fyStartYear : fyStartYear + 1;
                  const k = `${y}-${String(m).padStart(2, '0')}`;
                  return (
                    <option key={k} value={k}>
                      {BS_MONTH_NAMES[m - 1]} {y}
                    </option>
                  );
                })}
              </select>
              <button
                onClick={() => {
                  setEditableTdsRates(activeTdsRates);
                  setShowTdsRatesModal(true);
                }}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Finance Act TDS Rates
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleExportEtdsCsv}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                ETDS Sheet (CSV)
              </button>
              <button
                onClick={() => {
                  setDepositForm((p) => ({
                    ...p,
                    selectedIds: pendingTdsForDeposit.map((x) => x.id),
                  }));
                  setShowDepositModal(true);
                }}
                disabled={pendingTdsForDeposit.length === 0}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#2450e6] text-[#2450e6] bg-white text-xs font-semibold hover:bg-blue-50 disabled:opacity-40"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Record Deposit Voucher
              </button>
              <button
                onClick={() => setShowTdsModal(true)}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4]"
              >
                <Plus className="w-3.5 h-3.5" />
                Record TDS Entry
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredTdsEntries.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No TDS deductions recorded for this period yet. TDS from Supplier Purchase Bills, Expenses, Loans, and Monthly Payroll automatically populate here.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                    <tr>
                      <th className="text-left px-3.5 py-2.5 font-semibold">Date (BS) &amp; Ref</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Party / PAN</th>
                      <th className="text-left px-3 py-2.5 font-semibold">TDS Heading &amp; Rev Code</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Gross</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Rate</th>
                      <th className="text-right px-3 py-2.5 font-semibold">TDS</th>
                      <th className="text-left px-3.5 py-2.5 font-semibold">Due 25th / Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTdsEntries.map((entry) => {
                      const overdue = isTdsDepositOverdue(entry.dueDateBs, entry.status);
                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/70">
                          <td className="px-3.5 py-2.5">
                            <div className="font-semibold text-slate-900">{entry.dateBs}</div>
                            <div className="text-[11px] text-slate-500">{entry.sourceType} · {entry.sourceRefNumber}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-800">{entry.partyName}</div>
                            <div className="text-[11px] text-slate-500">
                              PAN: {entry.partyPan || 'Missing'} · {entry.partyVatRegistered ? 'VAT Reg' : 'Non-VAT'}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="text-slate-800">{entry.tdsCategoryLabel}</div>
                            <div className="text-[11px] text-slate-400">Rev {entry.revenueCode}</div>
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">
                            {formatNepaliDecimal(entry.grossPaymentAmount)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{entry.tdsRatePct}%</td>
                          <td className="px-3 py-2.5 text-right tabular-nums font-bold text-slate-900">
                            Rs. {formatNepaliDecimal(entry.tdsAmount)}
                          </td>
                          <td className="px-3.5 py-2.5">
                            {entry.status === 'Deposited' ? (
                              <span className="text-emerald-700 font-semibold">
                                Deposited · {entry.depositVoucherNo}
                              </span>
                            ) : overdue ? (
                              <span className="text-rose-600 font-semibold">Overdue (Due {entry.dueDateBs})</span>
                            ) : (
                              <span className="text-amber-700 font-medium">Due {entry.dueDateBs}</span>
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
        </div>
      )}

      {/* ================= TAB 2: EXCISE DUTY (SCHEDULE 13) ================= */}
      {activeTab === 'excise' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">BS Month</label>
                <select
                  value={selectedBsMonth}
                  onChange={(e) => setSelectedBsMonth(Number(e.target.value))}
                  className="h-9 px-2.5 border border-slate-300 rounded-lg text-xs bg-white"
                >
                  {FY_MONTH_ORDER.map((m) => (
                    <option key={m} value={m}>
                      {BS_MONTH_NAMES[m - 1]} ({m >= 4 ? fyStartYear : fyStartYear + 1})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Opening Credit B/F (Rs)</label>
                <input
                  type="number"
                  min={0}
                  value={exciseOpeningCredit}
                  onChange={(e) => setExciseOpeningCredit(Math.max(0, Number(e.target.value) || 0))}
                  className="h-9 w-36 px-2.5 border border-slate-300 rounded-lg text-xs tabular-nums"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setEditableExciseRates(activeExciseRates);
                  setShowExciseRatesModal(true);
                }}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Domestic Excise Rates
              </button>
              <button
                onClick={handleExportExciseExcel}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Excel
              </button>
              <button
                onClick={handleMarkExciseFiled}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#2450e6] text-[#2450e6] text-xs font-semibold hover:bg-blue-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Mark Return Filed
              </button>
              <button
                onClick={() => setShowExciseModal(true)}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4]"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Excise Entry
              </button>
            </div>
          </div>

          {exciseSummary.modifiedAfterFiling && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
              <span>
                <strong>Modified After Filing:</strong> Excise entries for {activeBsMonthKey} changed after return ({exciseSummary.filing?.bsMonthKey}) was filed. Re-verify before revising with IRD.
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Output Excise (Sales)</div>
              <div className="text-base font-bold font-mono text-slate-900 mt-0.5 tabular-nums">Rs. {formatNepaliDecimal(exciseSummary.outputExcise)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Input Credit (Dom + Import)</div>
              <div className="text-base font-bold font-mono text-emerald-700 mt-0.5 tabular-nums">Rs. {formatNepaliDecimal(exciseSummary.totalInputCredit)}</div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Dom {formatNepaliDecimal(exciseSummary.domesticInputExcise)} · Imp {formatNepaliDecimal(exciseSummary.importInputExcise)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Net Excise Payable</div>
              <div className="text-base font-bold font-mono text-[#2450e6] mt-0.5 tabular-nums">Rs. {formatNepaliDecimal(exciseSummary.netPayable)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Credit Carried Forward</div>
              <div className="text-base font-bold font-mono text-slate-800 mt-0.5 tabular-nums">Rs. {formatNepaliDecimal(exciseSummary.closingCreditCarryForward)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5">
              <div className="text-[11px] font-medium text-slate-500">25th Return Due · Late Fee</div>
              <div className={`text-sm font-bold font-mono mt-0.5 ${exciseSummary.isOverdue ? 'text-rose-600' : 'text-slate-900'}`}>
                {exciseSummary.dueDateBs} BS
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {exciseSummary.filing
                  ? `Filed ${(exciseSummary.filing.filedAt || '').slice(0, 10)}`
                  : exciseSummary.isOverdue
                    ? `Est. Late Fee Rs. ${formatNepaliDecimal(exciseSummary.estimatedLateFee)}`
                    : 'On time'}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {monthExciseEntries.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No Schedule 13 Excise entries recorded for {activeBsMonthKey}. Apply percentage or fixed per-unit Excise before 13% VAT.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                    <tr>
                      <th className="text-left px-3.5 py-2.5 font-semibold">Date (BS) &amp; Doc</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Direction</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Product / Party</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Base Value</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Excise</th>
                      <th className="text-right px-3 py-2.5 font-semibold">VAT Base</th>
                      <th className="text-right px-3.5 py-2.5 font-semibold">VAT 13%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthExciseEntries.map((entry) => (
                      <tr key={entry.id}>
                        <td className="px-3.5 py-2.5">
                          <div className="font-semibold text-slate-900">{entry.dateBs}</div>
                          <div className="text-[11px] text-slate-500">{entry.refDocNumber}</div>
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-700">{entry.direction}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-800">{entry.itemName}</div>
                          <div className="text-[11px] text-slate-500">{entry.partyName} · Qty {entry.quantity}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatNepaliDecimal(entry.baseValue)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-bold text-[#2450e6]">
                          {formatNepaliDecimal(entry.exciseAmount)}
                          <div className="text-[10px] font-normal text-slate-400">
                            {entry.exciseMode === 'percent' ? `${entry.exciseRate}%` : `Rs.${entry.exciseRate}/unit`}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatNepaliDecimal(entry.vatBaseAfterExcise)}</td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums">{formatNepaliDecimal(round2(entry.vatBaseAfterExcise * 0.13))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 3: ADVANCE INCOME TAX ================= */}
      {activeTab === 'advance_tax' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Estimated Annual Profit (Rs) · GL: {formatNepaliDecimal(glEstimatedProfit)}
              </label>
              <input
                type="number"
                placeholder={String(glEstimatedProfit)}
                value={manualEstimatedProfit}
                onChange={(e) => setManualEstimatedProfit(e.target.value)}
                className="h-9 w-full px-2.5 border border-slate-300 rounded-lg text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Applicable Income Tax Rate (%)</label>
              <input
                type="number"
                step="0.5"
                value={corporateTaxRatePct}
                onChange={(e) => setCorporateTaxRatePct(Math.max(0, Number(e.target.value) || 0))}
                className="h-9 w-full px-2.5 border border-slate-300 rounded-lg text-xs tabular-nums"
              />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-slate-500">Estimated Annual Tax</div>
              <div className="text-base font-bold font-mono text-[#2450e6] tabular-nums mt-0.5">
                Rs. {formatNepaliDecimal(totalEstimatedAnnualTax)}
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                onClick={() => setShowCustTdsModal(true)}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Customer TDS Credit
              </button>
              <button
                onClick={() => setShowAdvTaxModal(true)}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold hover:bg-[#1d42c4]"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                Record Instalment
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
              Nepal Income Tax Act Sec 94 — Advance Tax Instalment Schedule (FY {selectedFy})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 text-[11px] text-slate-600">
                  <tr>
                    <th className="text-left px-3.5 py-2.5 font-semibold">Instalment</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Due Date (BS)</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Cumulative Required</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Paid This Term</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Cum. Paid + TDS Credits</th>
                    <th className="text-right px-3.5 py-2.5 font-semibold">Balance Payable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {advanceSchedule.map((row) => (
                    <tr key={row.term}>
                      <td className="px-3.5 py-2.5 font-semibold text-slate-900">{row.term}</td>
                      <td className="px-3 py-2.5 text-slate-600">{row.dueBs} BS</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">Rs. {formatNepaliDecimal(row.cumRequired)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">Rs. {formatNepaliDecimal(row.termPaid)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">Rs. {formatNepaliDecimal(row.cumPaid)}</td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums font-bold text-[#2450e6]">
                        Rs. {formatNepaliDecimal(row.balanceDue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide mb-2.5">Recorded Advance Tax Vouchers ({fyAdvancePayments.length})</h3>
              {fyAdvancePayments.length === 0 ? (
                <p className="text-xs text-slate-500">No instalments recorded for FY {selectedFy} yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {fyAdvancePayments.map((p) => (
                    <div key={p.id} className="py-2 flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-slate-800">{p.instalmentTerm} · {p.voucherNumber}</div>
                        <div className="text-[11px] text-slate-500">{p.paymentDateBs} BS {p.journalEntryNumber ? `· GL ${p.journalEntryNumber}` : ''}</div>
                      </div>
                      <span className="font-bold tabular-nums text-slate-900">Rs. {formatNepaliDecimal(p.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide mb-2.5">
                Customer-Withheld TDS Credits ({fyCustomerTdsCredits.length} · Total Rs. {formatNepaliDecimal(totalCustTdsCredit)})
              </h3>
              {fyCustomerTdsCredits.length === 0 ? (
                <p className="text-xs text-slate-500">No customer TDS certificates recorded for FY {selectedFy} yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {fyCustomerTdsCredits.map((c) => (
                    <div key={c.id} className="py-2 flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-slate-800">{c.customerName}</div>
                        <div className="text-[11px] text-slate-500">Cert #{c.tdsCertificateNo} · {c.dateBs} BS</div>
                      </div>
                      <span className="font-bold tabular-nums text-emerald-700">Rs. {formatNepaliDecimal(c.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* RECORD TDS ENTRY MODAL */}
      {showTdsModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Record TDS Deduction (Credit Bill / Expense / Supplier)</h3>
              <button onClick={() => setShowTdsModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleCreateTdsEntry} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Party Name *</label>
                  <input required value={tdsForm.partyName} onChange={(e) => setTdsForm({ ...tdsForm, partyName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Party PAN</label>
                  <input value={tdsForm.partyPan} onChange={(e) => setTdsForm({ ...tdsForm, partyPan: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Source</label>
                  <select value={tdsForm.sourceType} onChange={(e) => setTdsForm({ ...tdsForm, sourceType: e.target.value as TdsLedgerEntry['sourceType'] })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                    <option value="Purchase Bill">Purchase Bill</option>
                    <option value="Supplier Partial Payment">Credit Bill Partial Payment</option>
                    <option value="Expense">Expense</option>
                    <option value="Loan Interest">Loan Interest</option>
                    <option value="Manual">Manual</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bill / Voucher Ref</label>
                  <input value={tdsForm.sourceRefNumber} onChange={(e) => setTdsForm({ ...tdsForm, sourceRefNumber: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">TDS Category (Auto-picks VAT / Non-VAT Rate)</label>
                <select value={tdsForm.tdsCategoryCode} onChange={(e) => setTdsForm({ ...tdsForm, tdsCategoryCode: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {activeTdsRates.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.label} (VAT {r.vatRegisteredRatePct}% / Non-VAT {r.nonVatRatePct}%)
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Gross Payment (Rs) *</label>
                  <input type="number" min={0} required value={tdsForm.grossPaymentAmount || ''} onChange={(e) => setTdsForm({ ...tdsForm, grossPaymentAmount: Number(e.target.value) || 0 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
                </div>
                <label className="inline-flex items-center gap-2 pb-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={tdsForm.partyVatRegistered} onChange={(e) => setTdsForm({ ...tdsForm, partyVatRegistered: e.target.checked })} />
                  Supplier is VAT-Registered
                </label>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs flex justify-between">
                <span>
                  Calculated Rate:{' '}
                  <strong>{resolveTdsRate(tdsForm.tdsCategoryCode, tdsForm.partyVatRegistered, activeTdsRates).ratePct}%</strong>
                </span>
                <span>
                  TDS Amount:{' '}
                  <strong className="text-[#2450e6]">
                    Rs.{' '}
                    {formatNepaliDecimal(
                      round2(
                        tdsForm.grossPaymentAmount *
                          (resolveTdsRate(tdsForm.tdsCategoryCode, tdsForm.partyVatRegistered, activeTdsRates).ratePct / 100)
                      )
                    )}
                  </strong>
                </span>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowTdsModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold">Save TDS</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RECORD TDS DEPOSIT VOUCHER MODAL */}
      {showDepositModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Record IRD TDS Deposit Voucher &amp; Post GL</h3>
              <button onClick={() => setShowDepositModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleRecordDepositSubmit} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">IRD EBP / Bank Receipt # *</label>
                  <input required value={depositForm.irdReceiptNo} onChange={(e) => setDepositForm({ ...depositForm, irdReceiptNo: e.target.value })} placeholder="e.g. EBP-2083-99421" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Deposit Date (AD)</label>
                  <input type="date" value={depositForm.depositDateAd} onChange={(e) => setDepositForm({ ...depositForm, depositDateAd: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Paid From Bank / Cash</label>
                <select value={depositForm.financialAccountId} onChange={(e) => setDepositForm({ ...depositForm, financialAccountId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {financialAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.displayName} ({a.glAccountCode})</option>
                  ))}
                </select>
              </div>
              <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                {pendingTdsForDeposit.map((t) => {
                  const checked = depositForm.selectedIds.includes(t.id);
                  return (
                    <label key={t.id} className="flex items-center justify-between px-3 py-2 text-xs cursor-pointer hover:bg-slate-50">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setDepositForm((p) => ({
                              ...p,
                              selectedIds: checked
                                ? p.selectedIds.filter((id) => id !== t.id)
                                : [...p.selectedIds, t.id],
                            }))
                          }
                        />
                        {t.partyName} ({t.bsMonthKey})
                      </span>
                      <span className="font-semibold tabular-nums">Rs. {formatNepaliDecimal(t.tdsAmount)}</span>
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowDepositModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold">Post Deposit Voucher</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDITABLE TDS RATES MODAL */}
      {showTdsRatesModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Editable Nepal Finance Act TDS Rates</h3>
              <button onClick={() => setShowTdsRatesModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="p-5 max-h-[70vh] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="text-left py-2">Category</th>
                    <th className="text-right py-2">VAT Reg (%)</th>
                    <th className="text-right py-2">Non-VAT (%)</th>
                    <th className="text-right py-2">Rev Code</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {editableTdsRates.map((r) => (
                    <tr key={r.code}>
                      <td className="py-2 font-medium text-slate-800">{r.label}</td>
                      <td className="py-2 text-right">
                        <input type="number" step="0.5" value={r.vatRegisteredRatePct} onChange={(e) => setEditableTdsRates((prev) => prev.map((x) => (x.code === r.code ? { ...x, vatRegisteredRatePct: Number(e.target.value) || 0 } : x)))} className="w-16 px-2 py-1 text-right border border-slate-200 rounded" />
                      </td>
                      <td className="py-2 text-right">
                        <input type="number" step="0.5" value={r.nonVatRatePct} onChange={(e) => setEditableTdsRates((prev) => prev.map((x) => (x.code === r.code ? { ...x, nonVatRatePct: Number(e.target.value) || 0 } : x)))} className="w-16 px-2 py-1 text-right border border-slate-200 rounded" />
                      </td>
                      <td className="py-2 text-right font-mono">{r.revenueCode}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button onClick={() => setShowTdsRatesModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
              <button
                onClick={() => {
                  onSaveTdsRates(editableTdsRates);
                  setShowTdsRatesModal(false);
                  setBanner('Saved updated Finance Act TDS rates.');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold"
              >
                <Save className="w-3.5 h-3.5" />
                Save Rates
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD EXCISE ENTRY MODAL */}
      {showExciseModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-lg shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Record Schedule 13 Excise Entry</h3>
              <button onClick={() => setShowExciseModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleCreateExciseEntry} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Direction</label>
                  <select value={exciseForm.direction} onChange={(e) => setExciseForm({ ...exciseForm, direction: e.target.value as ExciseLedgerEntry['direction'] })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                    <option value="Output (Sale)">Output (Sale / Self-Release)</option>
                    <option value="Input (Domestic Material)">Input (Domestic Material)</option>
                    <option value="Input (Import Customs)">Input (Import Customs Pragyanpatra)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Date (AD)</label>
                  <input type="date" value={exciseForm.dateAd} onChange={(e) => setExciseForm({ ...exciseForm, dateAd: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Invoice / Pragyanpatra #</label>
                  <input value={exciseForm.documentNumber} onChange={(e) => setExciseForm({ ...exciseForm, documentNumber: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Customer / Supplier</label>
                  <input value={exciseForm.partyName} onChange={(e) => setExciseForm({ ...exciseForm, partyName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Excise Rate Category</label>
                <select value={exciseForm.rateConfigId} onChange={(e) => setExciseForm({ ...exciseForm, rateConfigId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {activeExciseRates.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.productCategory} ({r.mode === 'percent' ? `${r.rate}%` : `Rs.${r.rate}/${r.unit}`})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Product *</label>
                  <input required value={exciseForm.productName} onChange={(e) => setExciseForm({ ...exciseForm, productName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Qty</label>
                  <input type="number" min={1} value={exciseForm.quantity} onChange={(e) => setExciseForm({ ...exciseForm, quantity: Number(e.target.value) || 1 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Base Value (Rs)</label>
                  <input type="number" min={0} value={exciseForm.baseValue || ''} onChange={(e) => setExciseForm({ ...exciseForm, baseValue: Number(e.target.value) || 0 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowExciseModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold">Save Excise Entry</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDITABLE EXCISE RATES MODAL */}
      {showExciseRatesModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Editable Domestic Excise Duty Rates</h3>
              <button onClick={() => setShowExciseRatesModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto">
              {editableExciseRates.map((r) => (
                <div key={r.id} className="grid grid-cols-12 gap-2 items-center text-xs">
                  <input
                    value={r.productCategory}
                    onChange={(e) => setEditableExciseRates((prev) => prev.map((x) => (x.id === r.id ? { ...x, productCategory: e.target.value } : x)))}
                    className="col-span-6 px-2.5 py-1.5 border border-slate-200 rounded"
                  />
                  <select
                    value={r.mode}
                    onChange={(e) => setEditableExciseRates((prev) => prev.map((x) => (x.id === r.id ? { ...x, mode: e.target.value as 'percent' | 'per_unit' } : x)))}
                    className="col-span-3 px-2 py-1.5 border border-slate-200 rounded bg-white"
                  >
                    <option value="percent">% of Value</option>
                    <option value="per_unit">Fixed Rs / Unit</option>
                  </select>
                  <input
                    type="number"
                    step="0.5"
                    value={r.rate}
                    onChange={(e) => setEditableExciseRates((prev) => prev.map((x) => (x.id === r.id ? { ...x, rate: Number(e.target.value) || 0 } : x)))}
                    className="col-span-3 px-2 py-1.5 text-right border border-slate-200 rounded tabular-nums"
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setEditableExciseRates((prev) => [
                    ...prev,
                    {
                      id: generateUniqueId('EXC'),
                      code: `EX-${prev.length + 1}`,
                      productCategory: 'New Excisable Item',
                      mode: 'percent',
                      rate: 5,
                      unit: 'pcs',
                      updatedAt: new Date().toISOString(),
                    },
                  ])
                }
                className="text-xs font-semibold text-[#2450e6] hover:underline"
              >
                + Add Excise Category
              </button>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button onClick={() => setShowExciseRatesModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
              <button
                onClick={() => {
                  onSaveExciseRates(editableExciseRates);
                  setShowExciseRatesModal(false);
                  setBanner('Saved updated domestic Excise rates.');
                }}
                className="px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold"
              >
                Save Rates
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RECORD ADVANCE TAX INSTALMENT MODAL */}
      {showAdvTaxModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Record Advance Income Tax Instalment</h3>
              <button onClick={() => setShowAdvTaxModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleRecordAdvanceTaxSubmit} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Instalment Term</label>
                <select value={advTaxForm.instalmentTerm} onChange={(e) => setAdvTaxForm({ ...advTaxForm, instalmentTerm: e.target.value as AdvanceTaxInstallment['instalmentTerm'] })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  <option value="Poush (40%)">Poush (40%)</option>
                  <option value="Chaitra (70%)">Chaitra (70%)</option>
                  <option value="Ashadh (100%)">Ashadh (100%)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">IRD Voucher # *</label>
                  <input required value={advTaxForm.voucherNumber} onChange={(e) => setAdvTaxForm({ ...advTaxForm, voucherNumber: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Date (AD)</label>
                  <input type="date" value={advTaxForm.paymentDateAd} onChange={(e) => setAdvTaxForm({ ...advTaxForm, paymentDateAd: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Amount Paid (Rs) *</label>
                <input type="number" min={1} required value={advTaxForm.amount || ''} onChange={(e) => setAdvTaxForm({ ...advTaxForm, amount: Number(e.target.value) || 0 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Paid From Account</label>
                <select value={advTaxForm.financialAccountId} onChange={(e) => setAdvTaxForm({ ...advTaxForm, financialAccountId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {financialAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.displayName}</option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAdvTaxModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold">Post &amp; Save</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CUSTOMER TDS CREDIT MODAL */}
      {showCustTdsModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Record Customer-Withheld TDS Credit</h3>
              <button onClick={() => setShowCustTdsModal(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleAddCustomerTdsSubmit} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Customer Name *</label>
                <input required value={custTdsForm.customerName} onChange={(e) => setCustTdsForm({ ...custTdsForm, customerName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">TDS Certificate # *</label>
                  <input required value={custTdsForm.tdsCertificateNo} onChange={(e) => setCustTdsForm({ ...custTdsForm, tdsCertificateNo: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">TDS Amount (Rs) *</label>
                  <input type="number" min={1} required value={custTdsForm.amount || ''} onChange={(e) => setCustTdsForm({ ...custTdsForm, amount: Number(e.target.value) || 0 })} className="w-full px-3 py-2 border border-slate-300 rounded-lg tabular-nums" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCustTdsModal(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white text-xs font-semibold">Save Credit</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
