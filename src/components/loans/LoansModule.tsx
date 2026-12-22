import React, { useEffect, useMemo, useState } from 'react';
import {
  Landmark,
  Plus,
  X,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Calendar,
  CreditCard,
  Calculator,
  Trash2,
} from 'lucide-react';
import type {
  FinancialAccount,
  LoanAccount,
  LoanDisbursementTarget,
  LoanFacilityType,
  LoanInstallment,
  LoanLenderCategory,
  LoanOrigin,
  PostedLoanInterestRun,
  WorkshopProfile,
} from '../../types';
import {
  addBsMonths,
  calculateMonthlyEmi,
  computeLoanNfrsSplit,
  computeYearEndLoanInterest,
  downloadLoansReportExcel,
  generateLoanSchedule,
  getDefaultTdsRateForLender,
} from '../../utils/loansEngine';
import {
  NEPAL_FISCAL_YEARS,
  bsStringToAd,
  formatNepaliDecimal,
  getNepalFiscalYearFromBsString,
  normalizeFiscalYear3,
} from '../../utils/fixedAssetsEngine';
import { adToBs, getTodayAd } from '../../utils/nepaliDate';
import { generateUniqueId, round2 } from '../../utils/accountingEngine';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';

export type LoansSubTab = 'loans_list' | 'year_end_interest';

interface LoansModuleProps {
  loans: LoanAccount[];
  postedInterestRuns: PostedLoanInterestRun[];
  financialAccounts: FinancialAccount[];
  profile: WorkshopProfile;
  currentUserName: string;
  externalSubTab?: string;
  onSubTabChange?: (subTab: LoansSubTab) => void;
  onAddLoan: (loan: LoanAccount) => void;
  onRecordInstallmentPayment: (
    loanId: string,
    installmentNumber: number,
    payment: {
      paidDateBs: string;
      paidDateAd: string;
      financialAccountId?: string;
      paymentReference?: string;
    }
  ) => { success: boolean; message: string };
  onDeleteLoan?: (loanId: string) => void;
  onPostYearEndInterest: (fiscalYear: string) => { success: boolean; message: string };
  onApplyRateChange?: (
    loanId: string,
    newRatePct: number,
    effectiveDateBs: string,
    effectiveDateAd: string,
    note?: string
  ) => { success: boolean; message: string };
  onApplyExtraRepayment?: (
    loanId: string,
    amount: number,
    dateBs: string,
    dateAd: string,
    financialAccountId?: string,
    note?: string
  ) => { success: boolean; message: string };
}

const VALID_SUBTABS: LoansSubTab[] = ['loans_list', 'year_end_interest'];

const LENDER_CATEGORIES: LoanLenderCategory[] = [
  'Bank or financial institution',
  'Finance company / Cooperative',
  'Hire purchase / Leasing company',
  'Individual / Director / Related party',
];

const LOAN_TYPE_DESCRIPTIONS: Record<LoanFacilityType, string> = {
  'Term loan (EMI)': 'Equal monthly instalments of principal and interest',
  'Hire purchase': 'Vehicle or equipment financed via fixed monthly instalments',
  'Overdraft / Working capital': 'Interest serviced monthly with revolving or bullet principal',
  'Interest-only loan': 'Interest paid monthly with full principal due at maturity',
  'Loan from a person': 'Private, director or related-party loan with 15% interest TDS',
};

export const LoansModule: React.FC<LoansModuleProps> = ({
  loans,
  postedInterestRuns,
  financialAccounts,
  profile,
  currentUserName,
  externalSubTab,
  onSubTabChange,
  onAddLoan,
  onRecordInstallmentPayment,
  onDeleteLoan,
  onPostYearEndInterest,
  onApplyRateChange,
  onApplyExtraRepayment,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<LoansSubTab>(() =>
    externalSubTab && VALID_SUBTABS.includes(externalSubTab as LoansSubTab)
      ? (externalSubTab as LoansSubTab)
      : 'loans_list'
  );

  useEffect(() => {
    if (externalSubTab && VALID_SUBTABS.includes(externalSubTab as LoansSubTab)) {
      setActiveSubTab(externalSubTab as LoansSubTab);
    }
  }, [externalSubTab]);

  const handleTabSelect = (tab: LoansSubTab) => {
    setActiveSubTab(tab);
    onSubTabChange?.(tab);
  };

  const activeFinancialAccounts = useMemo(
    () => (financialAccounts || []).filter((fa) => fa.isActive),
    [financialAccounts]
  );

  const defaultBankAccount = useMemo(
    () =>
      activeFinancialAccounts.find((a) => a.accountType === 'bank') ||
      activeFinancialAccounts[0],
    [activeFinancialAccounts]
  );

  const defaultTodayBs = useMemo(() => adToBs(getTodayAd()).formatted, []);
  const defaultFirstDueBs = useMemo(() => addBsMonths(defaultTodayBs, 1).bs, [defaultTodayBs]);

  // Selected FY for Year-End Interest
  const [selectedFy, setSelectedFy] = useState<string>(() => {
    const raw = profile?.fiscalYear || getNepalFiscalYearFromBsString(adToBs(getTodayAd()).formatted);
    const normalized = normalizeFiscalYear3(raw);
    return NEPAL_FISCAL_YEARS.includes(normalized) ? normalized : '2083/084';
  });

  const [expandedLoanId, setExpandedLoanId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  // Add a Loan Dialog State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [lenderCategory, setLenderCategory] = useState<LoanLenderCategory>('Bank or financial institution');
  const [lenderName, setLenderName] = useState('');
  const [loanType, setLoanType] = useState<LoanFacilityType>('Term loan (EMI)');
  const [origin, setOrigin] = useState<LoanOrigin>('received_in_app');
  const [loanAmount, setLoanAmount] = useState('');
  const [openingBalanceInput, setOpeningBalanceInput] = useState('');
  const [receivedDateBs, setReceivedDateBs] = useState(defaultTodayBs);
  const [disbursementTarget, setDisbursementTarget] = useState<LoanDisbursementTarget>('our_account');
  const [receivedFinancialAccountId, setReceivedFinancialAccountId] = useState('');
  const [supplierDealerName, setSupplierDealerName] = useState('');
  const [processingFee, setProcessingFee] = useState('0');
  const [interestRateAnnual, setInterestRateAnnual] = useState('');
  const [tenureMonths, setTenureMonths] = useState('');
  const [firstInstallmentDueBs, setFirstInstallmentDueBs] = useState(defaultFirstDueBs);
  const [monthlyEmiInput, setMonthlyEmiInput] = useState('');
  const [isEmiManuallyEdited, setIsEmiManuallyEdited] = useState(false);
  const [tdsRatePct, setTdsRatePct] = useState('0');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Record Instalment Payment Modal State
  const [payModal, setPayModal] = useState<{
    loan: LoanAccount;
    installment: LoanInstallment;
  } | null>(null);
  const [payDateBs, setPayDateBs] = useState(() => adToBs(getTodayAd()).formatted);
  const [payAccountId, setPayAccountId] = useState('');
  const [payReference, setPayReference] = useState('');

  // Change Interest Rate & Extra Principal Repayment Modals
  const [rateChangeLoan, setRateChangeLoan] = useState<LoanAccount | null>(null);
  const [newRateInput, setNewRateInput] = useState('');
  const [rateNoteInput, setRateNoteInput] = useState('');
  const [extraRepayLoan, setExtraRepayLoan] = useState<LoanAccount | null>(null);
  const [extraAmountInput, setExtraAmountInput] = useState('');
  const [extraAccountId, setExtraAccountId] = useState('');
  const [extraNoteInput, setExtraNoteInput] = useState('');

  useEscapeKey(isAddModalOpen, () => setIsAddModalOpen(false));
  useEscapeKey(Boolean(payModal), () => setPayModal(null));
  useEscapeKey(Boolean(rateChangeLoan), () => setRateChangeLoan(null));
  useEscapeKey(Boolean(extraRepayLoan), () => setExtraRepayLoan(null));

  // Auto-calculate EMI live whenever amount, rate, tenure, or facility type changes (unless user manually overrode EMI)
  useEffect(() => {
    if (isEmiManuallyEdited) return;
    const baseAmt =
      origin === 'taken_before_app' && Number(openingBalanceInput) > 0
        ? Number(openingBalanceInput)
        : Number(loanAmount) || 0;
    const r = Number(interestRateAnnual) || 0;
    const n = Number(tenureMonths) || 0;
    if (baseAmt > 0 && n > 0) {
      const calc =
        loanType === 'Overdraft / Working capital'
          ? round2(baseAmt * (r / 12 / 100))
          : calculateMonthlyEmi(baseAmt, r, n);
      setMonthlyEmiInput(calc > 0 ? calc.toFixed(2) : '');
    } else {
      setMonthlyEmiInput('');
    }
  }, [loanAmount, openingBalanceInput, origin, interestRateAnnual, tenureMonths, loanType, isEmiManuallyEdited]);

  const receivedAdPreview = useMemo(
    () => bsStringToAd(receivedDateBs) || 'Invalid BS date',
    [receivedDateBs]
  );
  const firstDueAdPreview = useMemo(
    () => bsStringToAd(firstInstallmentDueBs) || 'Invalid BS date',
    [firstInstallmentDueBs]
  );
  const payDateAdPreview = useMemo(
    () => bsStringToAd(payDateBs) || 'Invalid BS date',
    [payDateBs]
  );

  // Portfolio NFRS Summary across all active loans
  const portfolioSummary = useMemo(() => {
    let totalOutstanding = 0;
    let totalShortTerm = 0;
    let totalLongTerm = 0;
    let totalInterestPaid = 0;
    let totalTdsWithheld = 0;

    (loans || []).forEach((loan) => {
      const split = computeLoanNfrsSplit(loan);
      totalOutstanding += split.outstandingPrincipal;
      totalShortTerm += split.currentPortionShortTerm;
      totalLongTerm += split.nonCurrentPortionLongTerm;
      totalInterestPaid += split.totalPaidInterest;
      totalTdsWithheld += split.totalPaidTds;
    });

    return {
      totalOutstanding: round2(totalOutstanding),
      totalShortTerm: round2(totalShortTerm),
      totalLongTerm: round2(totalLongTerm),
      totalInterestPaid: round2(totalInterestPaid),
      totalTdsWithheld: round2(totalTdsWithheld),
    };
  }, [loans]);

  // Year-End Accrued Interest Summary
  const yearEndSummary = useMemo(
    () => computeYearEndLoanInterest(loans || [], selectedFy),
    [loans, selectedFy]
  );

  const postedInterestRunForFy = useMemo(
    () =>
      (postedInterestRuns || []).find(
        (r) => normalizeFiscalYear3(r.fiscalYear) === normalizeFiscalYear3(selectedFy)
      ),
    [postedInterestRuns, selectedFy]
  );

  const openAddLoanModal = () => {
    const todayBs = adToBs(getTodayAd()).formatted;
    const nextDueBs = addBsMonths(todayBs, 1).bs;
    setLenderCategory('Bank or financial institution');
    setLenderName('');
    setLoanType('Term loan (EMI)');
    setOrigin('received_in_app');
    setLoanAmount('');
    setOpeningBalanceInput('');
    setReceivedDateBs(todayBs);
    setDisbursementTarget('our_account');
    setReceivedFinancialAccountId(defaultBankAccount?.id || '');
    setSupplierDealerName('');
    setProcessingFee('0');
    setInterestRateAnnual('');
    setTenureMonths('');
    setFirstInstallmentDueBs(nextDueBs);
    setMonthlyEmiInput('');
    setIsEmiManuallyEdited(false);
    setTdsRatePct('0');
    setNotes('');
    setFormError(null);
    setIsAddModalOpen(true);
  };

  const handleLenderCategoryChange = (next: LoanLenderCategory) => {
    setLenderCategory(next);
    setTdsRatePct(String(getDefaultTdsRateForLender(next, loanType)));
  };

  const handleLoanTypeChange = (next: LoanFacilityType) => {
    setLoanType(next);
    setTdsRatePct(String(getDefaultTdsRateForLender(lenderCategory, next)));
    if (next === 'Hire purchase') {
      setDisbursementTarget('supplier_direct');
    }
  };

  const handleSubmitLoan = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanLender = lenderName.trim();
    if (!cleanLender) {
      setFormError("Please enter the lender's name.");
      return;
    }

    const parsedAmount = round2(Number(loanAmount) || 0);
    if (parsedAmount <= 0) {
      setFormError('Loan amount (Rs) must be greater than zero.');
      return;
    }

    const parsedRate = Number(interestRateAnnual);
    if (interestRateAnnual.trim() === '' || isNaN(parsedRate) || parsedRate < 0) {
      setFormError('Please enter a valid annual interest rate (%).');
      return;
    }

    const parsedTenure = Math.floor(Number(tenureMonths) || 0);
    if (parsedTenure <= 0 || parsedTenure > 360) {
      setFormError('Tenure (months) must be between 1 and 360.');
      return;
    }

    const receivedAd = bsStringToAd(receivedDateBs);
    if (!receivedAd) {
      setFormError('Enter a valid Received on (BS) date (e.g. 2083-08-29).');
      return;
    }

    const firstDueAd = bsStringToAd(firstInstallmentDueBs);
    if (!firstDueAd) {
      setFormError('Enter a valid First instalment due (BS) date (e.g. 2083-10-01).');
      return;
    }

    const parsedFee =
      origin === 'received_in_app' ? round2(Math.max(0, Number(processingFee) || 0)) : 0;
    const parsedTds = Math.max(0, Math.min(35, Number(tdsRatePct) || 0));
    const effectiveOpeningPrincipal =
      origin === 'taken_before_app' && Number(openingBalanceInput) > 0
        ? round2(Math.min(parsedAmount, Number(openingBalanceInput)))
        : parsedAmount;
    const parsedEmi =
      Number(monthlyEmiInput) > 0
        ? round2(Number(monthlyEmiInput))
        : loanType === 'Overdraft / Working capital'
          ? round2(effectiveOpeningPrincipal * (parsedRate / 12 / 100))
          : calculateMonthlyEmi(effectiveOpeningPrincipal, parsedRate, parsedTenure);

    const schedule = generateLoanSchedule({
      principal: effectiveOpeningPrincipal,
      annualRatePct: parsedRate,
      tenureMonths: parsedTenure,
      firstInstallmentDueBs: firstInstallmentDueBs.trim(),
      monthlyEmi: parsedEmi,
      tdsRatePct: parsedTds,
      loanType,
    });

    const chosenAccount = activeFinancialAccounts.find(
      (a) => a.id === receivedFinancialAccountId
    );
    const loanNumber = `LN-${String((loans || []).length + 1).padStart(4, '0')}`;

    const newLoan: LoanAccount = {
      id: generateUniqueId('LOAN'),
      loanNumber,
      lenderCategory,
      lenderName: cleanLender,
      loanType,
      origin,
      loanAmount: parsedAmount,
      openingPrincipalBalance: origin === 'taken_before_app' ? effectiveOpeningPrincipal : undefined,
      receivedDateBs: receivedDateBs.trim(),
      receivedDateAd: receivedAd,
      disbursementTarget,
      receivedFinancialAccountId:
        origin === 'received_in_app' && disbursementTarget === 'our_account'
          ? chosenAccount?.id || undefined
          : undefined,
      receivedAccountLabel:
        origin === 'received_in_app' && disbursementTarget === 'our_account'
          ? chosenAccount?.displayName || 'Bank Account'
          : undefined,
      supplierDealerName:
        origin === 'received_in_app' && disbursementTarget === 'supplier_direct'
          ? supplierDealerName.trim() || undefined
          : undefined,
      processingFee: parsedFee,
      interestRateAnnualPct: parsedRate,
      tenureMonths: parsedTenure,
      firstInstallmentDueBs: firstInstallmentDueBs.trim(),
      firstInstallmentDueAd: firstDueAd,
      monthlyEmi: parsedEmi,
      tdsRatePct: parsedTds,
      notes: notes.trim() || undefined,
      status: 'Active',
      schedule,
      createdBy: currentUserName,
      createdAt: new Date().toISOString(),
    };

    onAddLoan(newLoan);
    setExpandedLoanId(newLoan.id);
    setIsAddModalOpen(false);
    setBanner({
      tone: 'success',
      text: `Added ${newLoan.loanType} from ${newLoan.lenderName} (${newLoan.loanNumber}) with ${schedule.length} EMI instalments and posted NFRS short/long-term liability entries.`,
    });
  };

  const handleConfirmInstallmentPay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModal) return;
    const paidAd = bsStringToAd(payDateBs);
    if (!paidAd) return;

    const res = onRecordInstallmentPayment(
      payModal.loan.id,
      payModal.installment.installmentNumber,
      {
        paidDateBs: payDateBs.trim(),
        paidDateAd: paidAd,
        financialAccountId: payAccountId || defaultBankAccount?.id,
        paymentReference: payReference.trim() || undefined,
      }
    );
    setBanner({ tone: res.success ? 'success' : 'error', text: res.message });
    setPayModal(null);
  };

  const handlePostYearEndInterestClick = () => {
    const res = onPostYearEndInterest(selectedFy);
    setBanner({ tone: res.success ? 'success' : 'error', text: res.message });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] flex items-center justify-center text-[#2450e6] shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-[#111827] tracking-tight">Loans</h2>
            <p className="text-xs sm:text-[13px] text-[#6B7280] leading-snug">
              Money the business borrowed: what is owed, instalments due, interest and TDS
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadLoansReportExcel(
                profile?.name || 'Business',
                profile?.panVatNumber || '',
                loans,
                selectedFy
              )
            }
            disabled={loans.length === 0}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-[#D0D5DD] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#374151] inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <span>Loans Report (.xls)</span>
          </button>
          <button
            type="button"
            onClick={openAddLoanModal}
            className="w-full sm:w-auto min-h-[42px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#2450e6] hover:bg-[#1d42c4] text-white transition whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add loan</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs: Loans | Year-end interest */}
      <div className="flex items-center gap-1 border-b border-[#E8EBF0] overflow-x-auto no-scrollbar -mx-3 px-3 sm:mx-0 sm:px-0">
        {(
          [
            { id: 'loans_list', label: 'Loans' },
            { id: 'year_end_interest', label: 'Year-end interest' },
          ] as Array<{ id: LoansSubTab; label: string }>
        ).map((tab) => {
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabSelect(tab.id)}
              className={`min-h-[42px] px-3.5 py-2.5 text-xs sm:text-[13px] font-semibold border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'border-[#2450e6] text-[#2450e6]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            banner.tone === 'success'
              ? 'bg-[#ECFDF3] border-[#D1FADF] text-[#15803D]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {banner.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="font-medium">{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="p-1 rounded hover:bg-black/5 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 1: LOANS                                                     */}
      {/* ==================================================================== */}
      {activeSubTab === 'loans_list' && (
        <>
          {(loans || []).length === 0 ? (
            <div className="bg-white border border-[#E8EBF0] rounded-2xl px-6 py-14 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#EEF2FF] border border-[#C7D2FE] flex items-center justify-center mx-auto text-[#2450e6]">
                <Landmark className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 max-w-lg mx-auto">
                <h3 className="text-base font-bold text-[#111827]">No loans yet</h3>
                <p className="text-xs sm:text-[13px] text-[#6B7280] leading-relaxed">
                  Add a bank loan, hire purchase, overdraft or a loan from a person. The app works out the EMI schedule, splits each instalment into principal and interest, keeps TDS on interest where needed and shows the loan as short and long term in the NFRS statements.
                </p>
              </div>
              <button
                type="button"
                onClick={openAddLoanModal}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-lg text-xs font-semibold bg-[#2450e6] hover:bg-[#1d42c4] text-white transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add loan</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* NFRS Short-Term vs Long-Term Classification KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border border-[#E8EBF0] rounded-xl p-3.5">
                  <p className="text-[11px] font-medium text-[#6B7280]">Total Principal Owed</p>
                  <p className="text-lg font-bold text-[#111827] font-mono tabular-nums mt-1">
                    Rs. {formatNepaliDecimal(portfolioSummary.totalOutstanding)}
                  </p>
                  <p className="text-[11px] text-[#6B7280] mt-0.5">
                    {loans.filter((l) => l.status === 'Active').length} active facilit
                    {loans.filter((l) => l.status === 'Active').length === 1 ? 'y' : 'ies'}
                  </p>
                </div>
                <div className="bg-white border border-[#E8EBF0] rounded-xl p-3.5">
                  <p className="text-[11px] font-medium text-[#6B7280]">Short-Term (≤ 12m · GL 2210)</p>
                  <p className="text-lg font-bold text-[#2450e6] font-mono tabular-nums mt-1">
                    Rs. {formatNepaliDecimal(portfolioSummary.totalShortTerm)}
                  </p>
                  <p className="text-[11px] text-[#6B7280] mt-0.5">NFRS Current Liability</p>
                </div>
                <div className="bg-white border border-[#E8EBF0] rounded-xl p-3.5">
                  <p className="text-[11px] font-medium text-[#6B7280]">Long-Term (&gt; 12m · GL 2510)</p>
                  <p className="text-lg font-bold text-[#111827] font-mono tabular-nums mt-1">
                    Rs. {formatNepaliDecimal(portfolioSummary.totalLongTerm)}
                  </p>
                  <p className="text-[11px] text-[#6B7280] mt-0.5">NFRS Non-Current Liability</p>
                </div>
                <div className="bg-white border border-[#E8EBF0] rounded-xl p-3.5">
                  <p className="text-[11px] font-medium text-[#6B7280]">Interest &amp; TDS Paid</p>
                  <p className="text-lg font-bold text-[#111827] font-mono tabular-nums mt-1">
                    Rs. {formatNepaliDecimal(portfolioSummary.totalInterestPaid)}
                  </p>
                  <p className="text-[11px] text-[#6B7280] mt-0.5 font-mono tabular-nums">
                    TDS withheld: Rs. {formatNepaliDecimal(portfolioSummary.totalTdsWithheld)}
                  </p>
                </div>
              </div>

              {/* Loan Cards with Expandable EMI Schedule */}
              <div className="space-y-3">
                {loans.map((loan) => {
                  const split = computeLoanNfrsSplit(loan);
                  const isExpanded = expandedLoanId === loan.id;
                  return (
                    <div
                      key={loan.id}
                      className="bg-white border border-[#E8EBF0] rounded-xl overflow-hidden"
                    >
                      <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-sm font-bold text-[#111827]">{loan.lenderName}</span>
                            <span className="text-xs text-[#6B7280]">
                              · {loan.loanType} · {loan.loanNumber}
                            </span>
                            <span
                              className={`text-xs font-semibold ${
                                loan.status === 'Active' ? 'text-[#15803D]' : 'text-[#6B7280]'
                              }`}
                            >
                              · {loan.status}
                            </span>
                          </div>
                          <div className="text-xs text-[#6B7280] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{loan.lenderCategory}</span>
                            <span>·</span>
                            <span className="font-mono tabular-nums">{loan.interestRateAnnualPct}% p.a.</span>
                            <span>·</span>
                            <span className="font-mono tabular-nums">{loan.tenureMonths} months</span>
                            <span>·</span>
                            <span className="font-mono tabular-nums">
                              EMI Rs. {formatNepaliDecimal(loan.monthlyEmi)}
                            </span>
                            {loan.tdsRatePct > 0 && (
                              <>
                                <span>·</span>
                                <span className="font-mono tabular-nums text-[#EA580C] font-medium">
                                  {loan.tdsRatePct}% Interest TDS
                                </span>
                              </>
                            )}
                          </div>
                          {loan.notes && (
                            <p className="text-[11px] text-[#6B7280] truncate">{loan.notes}</p>
                          )}
                        </div>

                        {/* Right Metrics + Schedule Toggle */}
                        <div className="flex flex-wrap items-center gap-4 sm:gap-6 shrink-0">
                          <div>
                            <div className="text-[10.5px] text-[#6B7280]">Principal Owed</div>
                            <div className="text-sm font-bold font-mono tabular-nums text-[#111827]">
                              Rs. {formatNepaliDecimal(split.outstandingPrincipal)}
                            </div>
                            <div className="text-[10.5px] text-[#6B7280] font-mono tabular-nums">
                              ST {formatNepaliDecimal(split.currentPortionShortTerm)} · LT{' '}
                              {formatNepaliDecimal(split.nonCurrentPortionLongTerm)}
                            </div>
                          </div>

                          {split.nextDueInstallment && (
                            <div>
                              <div className="text-[10.5px] text-[#6B7280]">Next Instalment</div>
                              <div className="text-xs font-semibold font-mono tabular-nums text-[#2450e6]">
                                #{split.nextDueInstallment.installmentNumber} ·{' '}
                                {split.nextDueInstallment.dueDateBs} BS
                              </div>
                              <div className="text-[10.5px] text-[#6B7280] font-mono tabular-nums">
                                Rs. {formatNepaliDecimal(split.nextDueInstallment.emiAmount)}
                              </div>
                            </div>
                          )}

                          <div className="flex items-center gap-2 w-full sm:w-auto">
                            {split.nextDueInstallment && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPayModal({ loan, installment: split.nextDueInstallment! });
                                  setPayDateBs(adToBs(getTodayAd()).formatted);
                                  setPayAccountId(
                                    loan.receivedFinancialAccountId || defaultBankAccount?.id || ''
                                  );
                                  setPayReference('');
                                }}
                                className="flex-1 sm:flex-none min-h-[38px] px-3 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                                <span>Pay EMI #{split.nextDueInstallment.installmentNumber}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedLoanId(isExpanded ? null : loan.id)}
                              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#D0D5DD] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#374151] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <span>Schedule ({split.paidCount}/{loan.schedule.length})</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {loan.status !== 'Closed' && onApplyRateChange && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRateChangeLoan(loan);
                                  setNewRateInput(String(loan.interestRateAnnualPct));
                                  setRateNoteInput('Bank base rate revision');
                                }}
                                className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#D0D5DD] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#374151] whitespace-nowrap cursor-pointer"
                              >
                                Rate %
                              </button>
                            )}
                            {loan.status !== 'Closed' && onApplyExtraRepayment && (
                              <button
                                type="button"
                                onClick={() => {
                                  setExtraRepayLoan(loan);
                                  setExtraAmountInput('');
                                  setExtraAccountId(loan.receivedFinancialAccountId || defaultBankAccount?.id || '');
                                  setExtraNoteInput('Lump-sum principal prepayment');
                                }}
                                className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#D0D5DD] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#2450e6] whitespace-nowrap cursor-pointer"
                              >
                                Extra Repay
                              </button>
                            )}
                            {onDeleteLoan && split.paidCount === 0 && (
                              <button
                                type="button"
                                title="Remove loan"
                                onClick={() => {
                                  onDeleteLoan(loan.id);
                                  setBanner({
                                    tone: 'success',
                                    text: `Removed loan "${loan.lenderName}" (${loan.loanNumber}).`,
                                  });
                                }}
                                className="min-h-[38px] px-2.5 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#FEF2F2] hover:border-[#FECACA] text-[#6B7280] hover:text-[#B91C1C] transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Expandable EMI Amortization Schedule */}
                      {isExpanded && (
                        <div className="border-t border-[#E8EBF0]">
                          {/* Desktop Table */}
                          <div className="hidden md:block overflow-x-auto max-h-[420px] overflow-y-auto">
                            <table className="w-full text-left border-collapse">
                              <thead className="sticky top-0 z-10">
                                <tr className="border-b border-[#E8EBF0]">
                                  <th className="px-3.5 py-2.5">#</th>
                                  <th className="px-3.5 py-2.5">Due Date (BS)</th>
                                  <th className="px-3.5 py-2.5 text-right">Opening</th>
                                  <th className="px-3.5 py-2.5 text-right">EMI</th>
                                  <th className="px-3.5 py-2.5 text-right">Principal</th>
                                  <th className="px-3.5 py-2.5 text-right">Interest</th>
                                  <th className="px-3.5 py-2.5 text-right">TDS</th>
                                  <th className="px-3.5 py-2.5 text-right">Net Payable</th>
                                  <th className="px-3.5 py-2.5 text-right">Closing</th>
                                  <th className="px-3.5 py-2.5 text-right">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#F1F3F7] text-xs">
                                {loan.schedule.map((inst) => (
                                  <tr key={inst.installmentNumber}>
                                    <td className="px-3.5 py-2.5 font-mono tabular-nums text-[#6B7280]">
                                      {inst.installmentNumber}
                                    </td>
                                    <td className="px-3.5 py-2.5 font-mono tabular-nums text-[#111827]">
                                      {inst.dueDateBs}
                                      <span className="text-[10.5px] text-[#6B7280] ml-1.5">
                                        ({inst.dueDateAd})
                                      </span>
                                    </td>
                                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#4B5563]">
                                      {formatNepaliDecimal(inst.openingPrincipal)}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-medium text-[#111827]">
                                      {formatNepaliDecimal(inst.emiAmount)}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#111827]">
                                      {formatNepaliDecimal(inst.principalComponent)}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#374151]">
                                      {formatNepaliDecimal(inst.interestComponent)}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#EA580C]">
                                      {formatNepaliDecimal(inst.tdsAmount)}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-semibold text-[#111827]">
                                      {formatNepaliDecimal(inst.netPayableToLender)}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#4B5563]">
                                      {formatNepaliDecimal(inst.closingPrincipal)}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-right">
                                      {inst.status === 'Paid' ? (
                                        <span className="text-[#15803D] font-semibold">
                                          Paid {inst.paidDateBs || ''}
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setPayModal({ loan, installment: inst });
                                            setPayDateBs(adToBs(getTodayAd()).formatted);
                                            setPayAccountId(
                                              loan.receivedFinancialAccountId ||
                                                defaultBankAccount?.id ||
                                                ''
                                            );
                                            setPayReference('');
                                          }}
                                          className="px-2.5 py-1 rounded-md bg-[#EEF2FF] text-[#2450e6] hover:bg-[#2450e6] hover:text-white font-semibold transition cursor-pointer"
                                        >
                                          Record payment
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          {/* Mobile Schedule List */}
                          <div className="md:hidden divide-y divide-[#F1F3F7] max-h-[380px] overflow-y-auto">
                            {loan.schedule.map((inst) => (
                              <div key={inst.installmentNumber} className="p-3.5 space-y-2 text-xs">
                                <div className="flex items-center justify-between">
                                  <span className="font-mono font-semibold text-[#111827]">
                                    #{inst.installmentNumber} · {inst.dueDateBs} BS
                                  </span>
                                  {inst.status === 'Paid' ? (
                                    <span className="text-[#15803D] font-semibold">Paid</span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPayModal({ loan, installment: inst });
                                        setPayDateBs(adToBs(getTodayAd()).formatted);
                                        setPayAccountId(
                                          loan.receivedFinancialAccountId ||
                                            defaultBankAccount?.id ||
                                            ''
                                        );
                                        setPayReference('');
                                      }}
                                      className="px-2.5 py-1 rounded-md bg-[#EEF2FF] text-[#2450e6] font-semibold cursor-pointer"
                                    >
                                      Pay Rs. {formatNepaliDecimal(inst.netPayableToLender)}
                                    </button>
                                  )}
                                </div>
                                <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums text-[#4B5563]">
                                  <div>Principal: {formatNepaliDecimal(inst.principalComponent)}</div>
                                  <div>Interest: {formatNepaliDecimal(inst.interestComponent)}</div>
                                  <div>TDS: {formatNepaliDecimal(inst.tdsAmount)}</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 2: YEAR-END INTEREST ACCRUAL                                 */}
      {/* ==================================================================== */}
      {activeSubTab === 'year_end_interest' && (
        <div className="bg-white border border-[#E8EBF0] rounded-xl overflow-hidden">
          <div className="px-4 py-3.5 border-b border-[#E8EBF0] flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="loans-ye-fy"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]"
                >
                  Fiscal year
                </label>
                <select
                  id="loans-ye-fy"
                  value={selectedFy}
                  onChange={(e) => setSelectedFy(e.target.value)}
                  className="h-10 sm:h-9 min-w-[140px] px-3 rounded-lg bg-white border border-[#D0D5DD] text-xs font-semibold text-[#111827] font-mono tabular-nums focus:outline-none focus:border-[#2450e6]"
                >
                  {NEPAL_FISCAL_YEARS.map((fy) => (
                    <option key={fy} value={fy}>
                      {fy}
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-[11px] text-[#6B7280] font-mono tabular-nums sm:pt-4">
                Accrued up to {yearEndSummary.endBs} BS (AD {yearEndSummary.endAd})
              </div>
            </div>

            {postedInterestRunForFy ? (
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#ECFDF3] border border-[#D1FADF] text-xs font-semibold text-[#15803D]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  Posted for {selectedFy} ({postedInterestRunForFy.journalEntryNumber})
                </span>
              </div>
            ) : (
              <button
                type="button"
                disabled={yearEndSummary.totalAccruedInterest <= 0}
                onClick={handlePostYearEndInterestClick}
                className="w-full sm:w-auto min-h-[42px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#2450e6] hover:bg-[#1d42c4] text-white transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>Post year-end interest for {selectedFy}</span>
              </button>
            )}
          </div>

          {yearEndSummary.rows.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-[#6B7280]">
              No accrued loan interest pending for fiscal year{' '}
              <span className="font-mono font-semibold">{selectedFy}</span>.
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E8EBF0]">
                      <th className="px-4 py-3">Lender &amp; Loan</th>
                      <th className="px-4 py-3 text-right">Principal</th>
                      <th className="px-4 py-3 text-right">Rate</th>
                      <th className="px-4 py-3 text-right">Accrued Days</th>
                      <th className="px-4 py-3 text-right">Accrued Interest</th>
                      <th className="px-4 py-3 text-right">TDS</th>
                      <th className="px-4 py-3 text-right">Net Payable</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F7] text-[13px]">
                    {yearEndSummary.rows.map((row) => (
                      <tr key={row.loan.id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#111827]">{row.loan.lenderName}</div>
                          <div className="text-[11px] text-[#6B7280]">
                            {row.loan.loanType} · {row.loan.loanNumber}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatNepaliDecimal(row.outstandingPrincipal)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#4B5563]">
                          {row.annualRatePct}%
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#4B5563]">
                          {row.accruedDays} d
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#111827]">
                          {formatNepaliDecimal(row.accruedInterest)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#EA580C]">
                          {formatNepaliDecimal(row.tdsAmount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#2450e6]">
                          {formatNepaliDecimal(row.netPayable)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-[#E8EBF0] bg-[#F8F9FB] font-bold text-[13px]">
                      <td className="px-4 py-3" colSpan={4}>
                        Total Year-End Accrual ({selectedFy})
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatNepaliDecimal(yearEndSummary.totalAccruedInterest)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#EA580C]">
                        {formatNepaliDecimal(yearEndSummary.totalTds)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#2450e6]">
                        {formatNepaliDecimal(yearEndSummary.totalNetPayable)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Mobile Accrual Cards */}
              <div className="md:hidden divide-y divide-[#F1F3F7]">
                {yearEndSummary.rows.map((row) => (
                  <div key={row.loan.id} className="p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#111827]">{row.loan.lenderName}</span>
                      <span className="font-mono text-[#6B7280]">{row.accruedDays} days</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                      <div className="bg-[#F8F9FB] p-2 rounded-lg">
                        <div className="text-[10px] text-[#6B7280] font-sans">Interest</div>
                        <div className="font-semibold text-[#111827]">
                          {formatNepaliDecimal(row.accruedInterest)}
                        </div>
                      </div>
                      <div className="bg-[#F8F9FB] p-2 rounded-lg">
                        <div className="text-[10px] text-[#6B7280] font-sans">TDS</div>
                        <div className="font-semibold text-[#EA580C]">
                          {formatNepaliDecimal(row.tdsAmount)}
                        </div>
                      </div>
                      <div className="bg-[#EEF2FF] p-2 rounded-lg">
                        <div className="text-[10px] text-[#2450e6] font-sans">Net Accrued</div>
                        <div className="font-bold text-[#2450e6]">
                          {formatNepaliDecimal(row.netPayable)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="px-4 py-3 border-t border-[#E8EBF0] bg-[#FAFBFD] text-xs text-[#6B7280] leading-relaxed">
            Posting records one year-end accrual journal entry dated Ashadh end (Dr Loan Interest Expense 6060, Cr Accrued Interest Payable 2060 and Cr TDS Payable on Loan Interest 2050 where applicable).
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* ADD A LOAN DIALOG BOX                                                */}
      {/* ==================================================================== */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#111827]/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <div className="bg-white w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl border border-[#E8EBF0] max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E8EBF0] flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-[#111827]">Add a loan</h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitLoan} className="flex-1 overflow-y-auto p-5 space-y-4">
              {formError && (
                <div className="px-3.5 py-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
                  {formError}
                </div>
              )}

              {/* Lender */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111827]">Lender</label>
                <select
                  value={lenderCategory}
                  onChange={(e) => handleLenderCategoryChange(e.target.value as LoanLenderCategory)}
                  className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                >
                  {LENDER_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Lender's name * */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111827]">
                  Lender&apos;s name <span className="text-[#EF4444]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={lenderName}
                  onChange={(e) => setLenderName(e.target.value)}
                  placeholder="e.g. NIC Asia Bank"
                  className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#2450e6]"
                />
              </div>

              {/* Type of loan */}
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111827]">Type of loan</label>
                <select
                  value={loanType}
                  onChange={(e) => handleLoanTypeChange(e.target.value as LoanFacilityType)}
                  className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                >
                  {(Object.keys(LOAN_TYPE_DESCRIPTIONS) as LoanFacilityType[]).map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[#6B7280]">{LOAN_TYPE_DESCRIPTIONS[loanType]}</p>
              </div>

              {/* Origin Toggle: Received while using the app | Taken before using the app */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    { id: 'received_in_app', label: 'Received while using the app' },
                    { id: 'taken_before_app', label: 'Taken before using the app' },
                  ] as Array<{ id: LoanOrigin; label: string }>
                ).map((opt) => {
                  const selected = origin === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOrigin(opt.id)}
                      className={`min-h-[42px] px-3 py-2 rounded-lg border text-xs font-semibold text-left transition cursor-pointer ${
                        selected
                          ? 'bg-[#EEF2FF] border-[#2450e6] text-[#2450e6]'
                          : 'bg-white border-[#D0D5DD] text-[#4B5563] hover:bg-[#F8F9FB]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {/* Loan amount (Rs) * & Received on (BS) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#111827]">
                    Loan amount (Rs) <span className="text-[#EF4444]">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    value={loanAmount}
                    onChange={(e) => setLoanAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#111827]">
                    Received on (BS)
                  </label>
                  <input
                    type="text"
                    required
                    value={receivedDateBs}
                    onChange={(e) => setReceivedDateBs(e.target.value)}
                    placeholder="2083-08-29"
                    className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                  />
                  <p className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    AD {receivedAdPreview}
                  </p>
                </div>
              </div>

              {origin === 'taken_before_app' && (
                <div className="rounded-xl bg-[#F8F9FB] border border-[#E8EBF0] p-3.5 space-y-1.5">
                  <label className="block text-xs font-semibold text-[#111827]">
                    Remaining principal taken over (Rs)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={openingBalanceInput}
                    onChange={(e) => setOpeningBalanceInput(e.target.value)}
                    placeholder="Leave blank to use full loan amount"
                    className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                  />
                  <p className="text-[11px] text-[#6B7280]">
                    If instalments were already paid before starting this app, enter the remaining unpaid principal so the EMI schedule and NFRS balance sheet start accurately.
                  </p>
                </div>
              )}

              {/* The money went (when received while using the app) */}
              {origin === 'received_in_app' && (
                <div className="rounded-xl bg-[#F8F9FB] border border-[#E8EBF0] p-3.5 space-y-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#111827]">
                      The money went
                    </label>
                    <div className="space-y-2">
                      <label className="flex items-start gap-2.5 text-xs text-[#111827] cursor-pointer">
                        <input
                          type="radio"
                          name="disbursementTarget"
                          checked={disbursementTarget === 'our_account'}
                          onChange={() => setDisbursementTarget('our_account')}
                          className="mt-0.5 accent-[#2450e6]"
                        />
                        <span className="font-medium">Into our account</span>
                      </label>
                      <label className="flex items-start gap-2.5 text-xs text-[#111827] cursor-pointer">
                        <input
                          type="radio"
                          name="disbursementTarget"
                          checked={disbursementTarget === 'supplier_direct'}
                          onChange={() => setDisbursementTarget('supplier_direct')}
                          className="mt-0.5 accent-[#2450e6]"
                        />
                        <span className="font-medium">
                          Straight to a supplier (hire purchase: the lender paid the dealer)
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {disbursementTarget === 'our_account' ? (
                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-[#111827]">
                          Received into
                        </label>
                        <select
                          value={receivedFinancialAccountId}
                          onChange={(e) => setReceivedFinancialAccountId(e.target.value)}
                          className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                        >
                          {activeFinancialAccounts.length === 0 ? (
                            <option value="">Bank Account</option>
                          ) : (
                            activeFinancialAccounts.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                {acc.displayName}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <label className="block text-xs font-semibold text-[#111827]">
                          Supplier / Dealer name
                        </label>
                        <input
                          type="text"
                          value={supplierDealerName}
                          onChange={(e) => setSupplierDealerName(e.target.value)}
                          placeholder="e.g. Sipradi Trading Pvt. Ltd."
                          className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] text-sm sm:text-xs text-[#111827]"
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-[#111827]">
                        Processing fee kept by the lender (Rs)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={processingFee}
                        onChange={(e) => setProcessingFee(e.target.value)}
                        placeholder="0"
                        className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Interest rate (% a year) * & Tenure (months) * */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#111827]">
                    Interest rate (% a year) <span className="text-[#EF4444]">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    max="60"
                    step="0.05"
                    value={interestRateAnnual}
                    onChange={(e) => setInterestRateAnnual(e.target.value)}
                    placeholder="e.g. 11.5"
                    className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#111827]">
                    Tenure (months) <span className="text-[#EF4444]">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    max="360"
                    step="1"
                    value={tenureMonths}
                    onChange={(e) => setTenureMonths(e.target.value)}
                    placeholder="e.g. 60"
                    className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                  />
                </div>
              </div>

              {/* First instalment due (BS) & TDS Rate */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#111827]">
                    First instalment due (BS)
                  </label>
                  <input
                    type="text"
                    required
                    value={firstInstallmentDueBs}
                    onChange={(e) => setFirstInstallmentDueBs(e.target.value)}
                    placeholder="2083-10-01"
                    className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                  />
                  <p className="text-[11px] font-mono tabular-nums text-[#6B7280]">
                    AD {firstDueAdPreview}
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#111827]">
                    TDS on interest (% · Sec 88)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="35"
                    step="0.5"
                    value={tdsRatePct}
                    onChange={(e) => setTdsRatePct(e.target.value)}
                    className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                  />
                  <p className="text-[11px] text-[#6B7280]">
                    0% for Nepal BFIs · 15% for personal / non-BFI loans
                  </p>
                </div>
              </div>

              {/* Monthly instalment, EMI (Rs) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-[#111827]">
                    Monthly instalment, EMI (Rs)
                  </label>
                  {isEmiManuallyEdited && (
                    <button
                      type="button"
                      onClick={() => setIsEmiManuallyEdited(false)}
                      className="text-[11px] font-semibold text-[#2450e6] hover:underline cursor-pointer"
                    >
                      Recalculate EMI
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={monthlyEmiInput}
                  onChange={(e) => {
                    setIsEmiManuallyEdited(true);
                    setMonthlyEmiInput(e.target.value);
                  }}
                  placeholder="Calculated automatically"
                  className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums text-sm sm:text-xs text-[#111827] focus:outline-none focus:border-[#2450e6]"
                />
                <p className="text-[11px] text-[#6B7280]">
                  Worked out from the amount, rate and months. Change it to match the lender&apos;s letter.
                </p>
              </div>

              {/* Notes */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#111827]">Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Security, guarantor, loan account number…"
                  className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] text-sm sm:text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#2450e6]"
                />
              </div>

              {/* Footer Actions */}
              <div className="pt-3 border-t border-[#E8EBF0] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="min-h-[42px] sm:min-h-[38px] px-4 py-2 rounded-lg border border-[#D0D5DD] bg-white hover:bg-[#F8F9FB] text-xs font-semibold text-[#374151] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] sm:min-h-[38px] px-5 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-xs font-semibold text-white cursor-pointer"
                >
                  Add loan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* RECORD EMI INSTALMENT PAYMENT MODAL                                  */}
      {/* ==================================================================== */}
      {payModal && (
        <div className="fixed inset-0 z-50 bg-[#111827]/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-[#E8EBF0] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E8EBF0] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#2450e6]" />
                <h3 className="text-sm font-bold text-[#111827]">
                  Record EMI #{payModal.installment.installmentNumber} Payment
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPayModal(null)}
                className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmInstallmentPay} className="p-5 space-y-4">
              <div className="rounded-xl bg-[#F8F9FB] border border-[#E8EBF0] p-3.5 space-y-1.5 text-xs">
                <div className="font-semibold text-[#111827]">
                  {payModal.loan.lenderName} ({payModal.loan.loanNumber})
                </div>
                <div className="grid grid-cols-2 gap-y-1 font-mono tabular-nums text-[11.5px] pt-1">
                  <span className="text-[#6B7280] font-sans">Principal (Dr 2210):</span>
                  <span className="text-right font-semibold text-[#111827]">
                    Rs. {formatNepaliDecimal(payModal.installment.principalComponent)}
                  </span>
                  <span className="text-[#6B7280] font-sans">Interest (Dr 6060):</span>
                  <span className="text-right font-semibold text-[#111827]">
                    Rs. {formatNepaliDecimal(payModal.installment.interestComponent)}
                  </span>
                  {payModal.installment.tdsAmount > 0 && (
                    <>
                      <span className="text-[#6B7280] font-sans">TDS Withheld (Cr 2050):</span>
                      <span className="text-right font-semibold text-[#EA580C]">
                        - Rs. {formatNepaliDecimal(payModal.installment.tdsAmount)}
                      </span>
                    </>
                  )}
                  <span className="text-[#111827] font-sans font-semibold pt-1 border-t border-[#E8EBF0]">
                    Net Cash/Bank Paid:
                  </span>
                  <span className="text-right font-bold text-[#2450e6] pt-1 border-t border-[#E8EBF0]">
                    Rs. {formatNepaliDecimal(payModal.installment.netPayableToLender)}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111827]">Payment date (BS)</label>
                <input
                  type="text"
                  required
                  value={payDateBs}
                  onChange={(e) => setPayDateBs(e.target.value)}
                  className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono text-xs"
                />
                <p className="text-[11px] font-mono text-[#6B7280]">AD {payDateAdPreview}</p>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111827]">Paid from account</label>
                <select
                  value={payAccountId}
                  onChange={(e) => setPayAccountId(e.target.value)}
                  className="w-full h-11 sm:h-10 px-3 rounded-lg bg-white border border-[#D0D5DD] text-xs"
                >
                  {activeFinancialAccounts.length === 0 ? (
                    <option value="">Bank Account</option>
                  ) : (
                    activeFinancialAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.displayName} ({acc.glAccountCode})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#111827]">
                  Bank / Cheque / Reference #
                </label>
                <input
                  type="text"
                  value={payReference}
                  onChange={(e) => setPayReference(e.target.value)}
                  placeholder="Optional payment reference…"
                  className="w-full h-11 sm:h-10 px-3 rounded-lg border border-[#D0D5DD] text-xs"
                />
              </div>

              <div className="pt-2 border-t border-[#E8EBF0] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPayModal(null)}
                  className="min-h-[40px] px-4 rounded-lg border border-[#D0D5DD] bg-white text-xs font-semibold text-[#374151] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-xs font-semibold text-white cursor-pointer"
                >
                  Post EMI payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CHANGE INTEREST RATE MODAL */}
      {rateChangeLoan && onApplyRateChange && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#E8EBF0] w-full max-w-md shadow-xl">
            <div className="px-5 py-4 border-b border-[#E8EBF0] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#111827]">
                Change Interest Rate · {rateChangeLoan.lenderName}
              </h3>
              <button type="button" onClick={() => setRateChangeLoan(null)}>
                <X className="w-4 h-4 text-[#6B7280]" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const rateVal = Number(newRateInput);
                if (isNaN(rateVal) || rateVal < 0) return;
                const todayAd = getTodayAd();
                const res = onApplyRateChange(
                  rateChangeLoan.id,
                  rateVal,
                  adToBs(todayAd).formatted,
                  todayAd,
                  rateNoteInput.trim() || undefined
                );
                setBanner({ tone: res.success ? 'success' : 'error', text: res.message });
                setRateChangeLoan(null);
              }}
              className="p-5 space-y-3.5 text-xs"
            >
              <p className="text-[#6B7280]">
                Current rate: <strong>{rateChangeLoan.interestRateAnnualPct}%</strong>. Rebuilds all remaining unpaid instalments from today forward while preserving paid history.
              </p>
              <div>
                <label className="block font-semibold text-[#111827] mb-1">New Annual Interest Rate (%) *</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  required
                  value={newRateInput}
                  onChange={(e) => setNewRateInput(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#111827] mb-1">Note</label>
                <input
                  value={rateNoteInput}
                  onChange={(e) => setRateNoteInput(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D0D5DD]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setRateChangeLoan(null)} className="px-4 py-2 rounded-lg border border-[#D0D5DD] font-semibold">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white font-semibold">
                  Apply New Rate
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EXTRA PRINCIPAL REPAYMENT MODAL */}
      {extraRepayLoan && onApplyExtraRepayment && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#E8EBF0] w-full max-w-md shadow-xl">
            <div className="px-5 py-4 border-b border-[#E8EBF0] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#111827]">
                Extra Principal Repayment · {extraRepayLoan.lenderName}
              </h3>
              <button type="button" onClick={() => setExtraRepayLoan(null)}>
                <X className="w-4 h-4 text-[#6B7280]" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const amt = Number(extraAmountInput);
                if (isNaN(amt) || amt <= 0) return;
                const todayAd = getTodayAd();
                const res = onApplyExtraRepayment(
                  extraRepayLoan.id,
                  amt,
                  adToBs(todayAd).formatted,
                  todayAd,
                  extraAccountId || defaultBankAccount?.id,
                  extraNoteInput.trim() || undefined
                );
                setBanner({ tone: res.success ? 'success' : 'error', text: res.message });
                setExtraRepayLoan(null);
              }}
              className="p-5 space-y-3.5 text-xs"
            >
              <div>
                <label className="block font-semibold text-[#111827] mb-1">Principal Prepayment Amount (Rs) *</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={extraAmountInput}
                  onChange={(e) => setExtraAmountInput(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D0D5DD] font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#111827] mb-1">Paid From Bank / Cash</label>
                <select
                  value={extraAccountId}
                  onChange={(e) => setExtraAccountId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D0D5DD] bg-white"
                >
                  {activeFinancialAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.displayName} ({acc.glAccountCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#111827] mb-1">Note</label>
                <input
                  value={extraNoteInput}
                  onChange={(e) => setExtraNoteInput(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D0D5DD]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setExtraRepayLoan(null)} className="px-4 py-2 rounded-lg border border-[#D0D5DD] font-semibold">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#2450e6] text-white font-semibold">
                  Post Extra Repayment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
