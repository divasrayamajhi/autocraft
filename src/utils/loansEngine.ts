import type {
  FinancialAccount,
  GLJournalEntry,
  LoanAccount,
  LoanFacilityType,
  LoanInstallment,
  LoanLenderCategory,
} from '../types';
import { bsToAd, getBsMonthDays } from './nepaliDate';
import {
  generateUniqueId,
  makePostingKey,
  resolveFinancialAccountLedger,
  round2,
} from './accountingEngine';
import {
  formatNepaliDecimal,
  getFiscalYearBounds,
  parseBsDateParts,
} from './fixedAssetsEngine';

/**
 * Default Nepal Income Tax Act 2058 Sec 88 TDS rate on loan interest:
 * - Licensed BFIs (Banks / Financial Institutions): 0% (exempt)
 * - Individual / Person / Non-BFI / Related party: 15%
 */
export const getDefaultTdsRateForLender = (
  lenderCategory: LoanLenderCategory,
  loanType: LoanFacilityType
): number => {
  if (
    lenderCategory === 'Individual / Director / Related party' ||
    loanType === 'Loan from a person'
  ) {
    return 15;
  }
  return 0;
};

/**
 * Standard reducing-balance monthly EMI calculator.
 */
export const calculateMonthlyEmi = (
  principal: number,
  annualRatePct: number,
  tenureMonths: number
): number => {
  const P = Math.max(0, Number(principal) || 0);
  const n = Math.max(1, Math.floor(Number(tenureMonths) || 1));
  const annual = Math.max(0, Number(annualRatePct) || 0);
  if (P <= 0) return 0;
  const r = annual / 12 / 100;
  if (r === 0) return round2(P / n);
  const factor = Math.pow(1 + r, n);
  return round2((P * r * factor) / (factor - 1));
};

/**
 * Steps a Bikram Sambat date string forward by `monthsToAdd` BS months,
 * clamping the day to the exact calendar length of the destination BS month.
 */
export const addBsMonths = (
  bsDateStr: string,
  monthsToAdd: number
): { bs: string; ad: string } => {
  const parts = parseBsDateParts(bsDateStr) || { year: 2083, month: 10, day: 1 };
  const totalMonths = parts.year * 12 + (parts.month - 1) + monthsToAdd;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (totalMonths % 12) + 1;
  const maxDay = getBsMonthDays(nextYear, nextMonth);
  const nextDay = Math.min(parts.day, maxDay);
  const bs = `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(nextDay).padStart(2, '0')}`;
  const ad = bsToAd(nextYear, nextMonth, nextDay);
  return { bs, ad };
};

export interface GenerateScheduleParams {
  principal: number;
  annualRatePct: number;
  tenureMonths: number;
  firstInstallmentDueBs: string;
  monthlyEmi?: number;
  tdsRatePct: number;
  loanType: LoanFacilityType;
}

export const generateLoanSchedule = (params: GenerateScheduleParams): LoanInstallment[] => {
  const principal = round2(Math.max(0, Number(params.principal) || 0));
  const n = Math.max(1, Math.min(360, Math.floor(Number(params.tenureMonths) || 12)));
  const r = Math.max(0, Number(params.annualRatePct) || 0) / 12 / 100;
  const tdsRatePct = Math.max(0, Number(params.tdsRatePct) || 0);
  const computedEmi =
    params.monthlyEmi && params.monthlyEmi > 0
      ? round2(params.monthlyEmi)
      : calculateMonthlyEmi(principal, params.annualRatePct, n);

  const schedule: LoanInstallment[] = [];
  let balance = principal;

  for (let i = 0; i < n; i++) {
    if (balance <= 0.01) break;
    const { bs, ad } = addBsMonths(params.firstInstallmentDueBs, i);
    const interest = round2(balance * r);

    let principalPart: number;
    let emiAmt: number;

    if (
      params.loanType === 'Overdraft / Working capital' ||
      params.loanType === 'Interest-only loan'
    ) {
      // Interest-only monthly servicing with bullet principal on final period
      principalPart = i === n - 1 ? balance : 0;
      emiAmt = round2(principalPart + interest);
    } else if (i === n - 1 || balance + interest <= computedEmi + 0.05) {
      principalPart = balance;
      emiAmt = round2(principalPart + interest);
    } else {
      principalPart = round2(Math.max(0, computedEmi - interest));
      if (principalPart > balance) principalPart = balance;
      emiAmt = round2(principalPart + interest);
    }

    const tdsAmount = round2(interest * (tdsRatePct / 100));
    const netPayableToLender = round2(emiAmt - tdsAmount);
    const closingPrincipal = round2(Math.max(0, balance - principalPart));

    schedule.push({
      installmentNumber: i + 1,
      dueDateBs: bs,
      dueDateAd: ad,
      openingPrincipal: balance,
      emiAmount: emiAmt,
      principalComponent: principalPart,
      interestComponent: interest,
      tdsRatePct,
      tdsAmount,
      netPayableToLender,
      closingPrincipal,
      status: 'Upcoming',
    });

    balance = closingPrincipal;
  }

  return schedule;
};

export interface LoanNfrsSummary {
  outstandingPrincipal: number;
  currentPortionShortTerm: number; // Due within 12 months (GL 2210)
  nonCurrentPortionLongTerm: number; // Due after 12 months (GL 2510)
  totalPaidPrincipal: number;
  totalPaidInterest: number;
  totalPaidTds: number;
  paidCount: number;
  remainingCount: number;
  nextDueInstallment: LoanInstallment | null;
}

/**
 * Computes NFRS / NAS 1 Current (Short-Term <= 12 months) vs
 * Non-Current (Long-Term > 12 months) classification for a loan.
 */
export const computeLoanNfrsSplit = (loan: LoanAccount): LoanNfrsSummary => {
  const unpaid = (loan.schedule || []).filter((inst) => inst.status !== 'Paid');
  const paid = (loan.schedule || []).filter((inst) => inst.status === 'Paid');

  const outstandingPrincipal = round2(
    unpaid.reduce((s, inst) => s + (Number(inst.principalComponent) || 0), 0)
  );

  let currentPortionShortTerm: number;
  if (loan.loanType === 'Overdraft / Working capital') {
    currentPortionShortTerm = outstandingPrincipal;
  } else {
    currentPortionShortTerm = round2(
      unpaid.slice(0, 12).reduce((s, inst) => s + (Number(inst.principalComponent) || 0), 0)
    );
  }

  const nonCurrentPortionLongTerm = round2(
    Math.max(0, outstandingPrincipal - currentPortionShortTerm)
  );

  return {
    outstandingPrincipal,
    currentPortionShortTerm,
    nonCurrentPortionLongTerm,
    totalPaidPrincipal: round2(paid.reduce((s, i) => s + (Number(i.principalComponent) || 0), 0)),
    totalPaidInterest: round2(paid.reduce((s, i) => s + (Number(i.interestComponent) || 0), 0)),
    totalPaidTds: round2(paid.reduce((s, i) => s + (Number(i.tdsAmount) || 0), 0)),
    paidCount: paid.length,
    remainingCount: unpaid.length,
    nextDueInstallment: unpaid[0] || null,
  };
};

export interface YearEndLoanInterestRow {
  loan: LoanAccount;
  outstandingPrincipal: number;
  accrualStartAd: string;
  accrualEndAd: string;
  accruedDays: number;
  annualRatePct: number;
  accruedInterest: number;
  tdsRatePct: number;
  tdsAmount: number;
  netPayable: number;
}

export interface YearEndLoanInterestSummary {
  fiscalYear: string;
  endBs: string;
  endAd: string;
  rows: YearEndLoanInterestRow[];
  totalAccruedInterest: number;
  totalTds: number;
  totalNetPayable: number;
}

const daysBetweenAd = (startAd: string, endAd: string): number => {
  const [sy, sm, sd] = startAd.slice(0, 10).split('-').map(Number);
  const [ey, em, ed] = endAd.slice(0, 10).split('-').map(Number);
  if (!sy || !ey) return 0;
  const diff = Math.floor((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
  return Math.max(0, diff);
};

export const computeYearEndLoanInterest = (
  loans: LoanAccount[],
  fyInput: string
): YearEndLoanInterestSummary => {
  const bounds = getFiscalYearBounds(fyInput);
  const rows: YearEndLoanInterestRow[] = [];

  for (const loan of loans) {
    if (loan.status === 'Closed') continue;
    const receivedAd = loan.receivedDateAd || bounds.startAd;
    if (receivedAd > bounds.endAd) continue;

    const split = computeLoanNfrsSplit(loan);
    if (split.outstandingPrincipal <= 0.01) continue;

    // Determine last paid instalment date on or before FY end, otherwise receivedDateAd (clamped to FY start)
    const paidUpToFyEnd = (loan.schedule || [])
      .filter((i) => i.status === 'Paid' && (i.paidDateAd || i.dueDateAd) <= bounds.endAd)
      .sort((a, b) => (b.paidDateAd || b.dueDateAd).localeCompare(a.paidDateAd || a.dueDateAd));

    const rawStart = paidUpToFyEnd[0]?.paidDateAd || paidUpToFyEnd[0]?.dueDateAd || receivedAd;
    const accrualStartAd = rawStart < bounds.startAd ? bounds.startAd : rawStart;
    const accruedDays = Math.min(365, daysBetweenAd(accrualStartAd, bounds.endAd));
    if (accruedDays <= 0) continue;

    const accruedInterest = round2(
      split.outstandingPrincipal * ((Number(loan.interestRateAnnualPct) || 0) / 100) * (accruedDays / 365)
    );
    const tdsRatePct = Number(loan.tdsRatePct) || 0;
    const tdsAmount = round2(accruedInterest * (tdsRatePct / 100));
    const netPayable = round2(accruedInterest - tdsAmount);

    rows.push({
      loan,
      outstandingPrincipal: split.outstandingPrincipal,
      accrualStartAd,
      accrualEndAd: bounds.endAd,
      accruedDays,
      annualRatePct: loan.interestRateAnnualPct,
      accruedInterest,
      tdsRatePct,
      tdsAmount,
      netPayable,
    });
  }

  return {
    fiscalYear: bounds.fiscalYear,
    endBs: bounds.endBs,
    endAd: bounds.endAd,
    rows,
    totalAccruedInterest: round2(rows.reduce((s, r) => s + r.accruedInterest, 0)),
    totalTds: round2(rows.reduce((s, r) => s + r.tdsAmount, 0)),
    totalNetPayable: round2(rows.reduce((s, r) => s + r.netPayable, 0)),
  };
};

// ============================================================================
// LOANS DOUBLE-ENTRY GL JOURNAL BUILDERS
// ============================================================================

export const buildLoanDisbursementJournalEntry = (
  loan: LoanAccount,
  existingEntriesCount: number,
  financialAccounts: FinancialAccount[],
  createdBy: string
): GLJournalEntry | null => {
  const principal = round2(
    loan.origin === 'taken_before_app'
      ? Number(loan.openingPrincipalBalance ?? loan.loanAmount) || 0
      : Number(loan.loanAmount) || 0
  );
  if (principal <= 0) return null;

  const split = computeLoanNfrsSplit(loan);
  const shortTerm = round2(Math.min(principal, split.currentPortionShortTerm));
  const longTerm = round2(Math.max(0, principal - shortTerm));
  const processingFee =
    loan.origin === 'received_in_app'
      ? round2(Math.min(principal, Math.max(0, Number(loan.processingFee) || 0)))
      : 0;
  const netDisbursed = round2(principal - processingFee);
  const entryDate = (loan.receivedDateAd || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const seq = String(existingEntriesCount + 1).padStart(5, '0');

  const lines: GLJournalEntry['lines'] = [];
  let financialAccountId: string | undefined;
  let voucherType: GLJournalEntry['voucherType'] = 'Journal';

  if (loan.origin === 'taken_before_app') {
    lines.push({
      accountCode: '3010',
      accountName: "Owner's Capital / Equity",
      debit: principal,
      credit: 0,
    });
  } else if (loan.disbursementTarget === 'supplier_direct') {
    if (netDisbursed > 0) {
      lines.push({
        accountCode: '1500',
        accountName: 'Fixed Assets (Property, Plant & Equipment)',
        debit: netDisbursed,
        credit: 0,
      });
    }
    if (processingFee > 0) {
      lines.push({
        accountCode: '6065',
        accountName: 'Loan Processing & Finance Fees',
        debit: processingFee,
        credit: 0,
      });
    }
  } else {
    const ledger = resolveFinancialAccountLedger(
      loan.receivedFinancialAccountId,
      financialAccounts,
      'Bank'
    );
    financialAccountId = ledger.financialAccountId;
    voucherType = ledger.accountType === 'cash' ? 'Cash Receipt' : 'Bank Receipt';
    if (netDisbursed > 0) {
      lines.push({
        accountCode: ledger.accountCode,
        accountName: ledger.accountName,
        debit: netDisbursed,
        credit: 0,
      });
    }
    if (processingFee > 0) {
      lines.push({
        accountCode: '6065',
        accountName: 'Loan Processing & Finance Fees',
        debit: processingFee,
        credit: 0,
      });
    }
  }

  if (shortTerm > 0) {
    lines.push({
      accountCode: '2210',
      accountName: 'Short-Term Borrowings & Current Portion of Loans',
      debit: 0,
      credit: shortTerm,
    });
  }
  if (longTerm > 0) {
    lines.push({
      accountCode: '2510',
      accountName: 'Long-Term Borrowings & Term Loans',
      debit: 0,
      credit: longTerm,
    });
  }

  return {
    id: generateUniqueId('JV-LOAN'),
    entryNumber: `LN-${entryDate.slice(0, 4)}-${seq}`,
    date: entryDate,
    sourceDocument: loan.loanNumber,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `LOAN-INIT-${loan.id}`),
    voucherType,
    financialAccountId,
    narration: `${loan.origin === 'taken_before_app' ? 'Opening loan balance' : 'Loan disbursement'} — ${loan.lenderName} (${loan.loanType}, Rs. ${formatNepaliDecimal(principal)})`,
    createdBy,
    totalAmount: principal,
    lines,
  };
};

export const buildLoanInstallmentPaymentJournalEntry = (
  loan: LoanAccount,
  installment: LoanInstallment,
  paymentDateAd: string,
  financialAccountId: string | undefined,
  financialAccounts: FinancialAccount[],
  existingEntriesCount: number,
  createdBy: string
): GLJournalEntry | null => {
  const principalPart = round2(Math.max(0, installment.principalComponent));
  const interestPart = round2(Math.max(0, installment.interestComponent));
  const tdsPart = round2(Math.max(0, installment.tdsAmount));
  const netCashOut = round2(principalPart + interestPart - tdsPart);
  const totalDebit = round2(principalPart + interestPart);
  if (totalDebit <= 0) return null;

  const ledger = resolveFinancialAccountLedger(financialAccountId, financialAccounts, 'Bank');
  const seq = String(existingEntriesCount + 1).padStart(5, '0');
  const entryDate = paymentDateAd.slice(0, 10);

  const lines: GLJournalEntry['lines'] = [];
  if (principalPart > 0) {
    lines.push({
      accountCode: '2210',
      accountName: 'Short-Term Borrowings & Current Portion of Loans',
      debit: principalPart,
      credit: 0,
    });
  }
  if (interestPart > 0) {
    lines.push({
      accountCode: '6060',
      accountName: 'Loan Interest Expense',
      debit: interestPart,
      credit: 0,
    });
  }
  if (tdsPart > 0) {
    lines.push({
      accountCode: '2050',
      accountName: 'TDS Payable on Loan Interest',
      debit: 0,
      credit: tdsPart,
    });
  }
  if (netCashOut > 0) {
    lines.push({
      accountCode: ledger.accountCode,
      accountName: ledger.accountName,
      debit: 0,
      credit: netCashOut,
    });
  }

  return {
    id: generateUniqueId('JV-EMI'),
    entryNumber: `EMI-${entryDate.slice(0, 4)}-${seq}`,
    date: entryDate,
    sourceDocument: `${loan.loanNumber}-INST-${installment.installmentNumber}`,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `LOAN-EMI-${loan.id}-${installment.installmentNumber}`),
    voucherType: ledger.accountType === 'cash' ? 'Cash Payment' : 'Bank Payment',
    financialAccountId: ledger.financialAccountId,
    narration: `Loan EMI #${installment.installmentNumber} to ${loan.lenderName} — Principal Rs. ${formatNepaliDecimal(principalPart)}, Interest Rs. ${formatNepaliDecimal(interestPart)}${tdsPart > 0 ? `, TDS Rs. ${formatNepaliDecimal(tdsPart)}` : ''}`,
    createdBy,
    totalAmount: totalDebit,
    lines,
  };
};

export const buildLoanYearEndInterestJournalEntry = (
  summary: YearEndLoanInterestSummary,
  existingEntriesCount: number,
  createdBy: string
): GLJournalEntry | null => {
  const totalInterest = round2(summary.totalAccruedInterest);
  if (totalInterest <= 0) return null;
  const totalTds = round2(summary.totalTds);
  const netAccrued = round2(totalInterest - totalTds);
  const seq = String(existingEntriesCount + 1).padStart(5, '0');
  const fyShort = summary.fiscalYear.replace('/', '-');

  const lines: GLJournalEntry['lines'] = [
    {
      accountCode: '6060',
      accountName: 'Loan Interest Expense',
      debit: totalInterest,
      credit: 0,
    },
  ];
  if (totalTds > 0) {
    lines.push({
      accountCode: '2050',
      accountName: 'TDS Payable on Loan Interest',
      debit: 0,
      credit: totalTds,
    });
  }
  if (netAccrued > 0) {
    lines.push({
      accountCode: '2060',
      accountName: 'Accrued Interest Payable',
      debit: 0,
      credit: netAccrued,
    });
  }

  return {
    id: generateUniqueId('JV-LINT'),
    entryNumber: `LINT-${fyShort}-${seq}`,
    date: summary.endAd,
    sourceDocument: `LOAN-INT-FY-${summary.fiscalYear}`,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `LOAN-YE-INT-${summary.fiscalYear}`),
    voucherType: 'Journal',
    narration: `Year-end loan interest accrual for FY ${summary.fiscalYear} (${summary.endBs} BS) across ${summary.rows.length} active loan(s)`,
    createdBy,
    totalAmount: totalInterest,
    lines,
  };
};

/**
 * Applies an interest rate change to an existing loan, preserving all paid instalments
 * and rebuilding all remaining unpaid instalments at the new annual rate.
 */
export const applyLoanRateChange = (
  loan: LoanAccount,
  newAnnualRatePct: number,
  effectiveDateBs: string,
  effectiveDateAd: string,
  note?: string
): LoanAccount => {
  const paid = (loan.schedule || []).filter((i) => i.status === 'Paid');
  const unpaid = (loan.schedule || []).filter((i) => i.status !== 'Paid');
  if (unpaid.length === 0) {
    return {
      ...loan,
      interestRateAnnualPct: newAnnualRatePct,
      rateChanges: [
        ...(loan.rateChanges || []),
        {
          id: generateUniqueId('LRC'),
          effectiveDateBs,
          effectiveDateAd,
          previousRatePct: loan.interestRateAnnualPct,
          newRatePct: newAnnualRatePct,
          note,
        },
      ],
    };
  }

  const remainingPrincipal = round2(unpaid.reduce((s, i) => s + (Number(i.principalComponent) || 0), 0));
  const rebuilt = generateLoanSchedule({
    principal: remainingPrincipal,
    annualRatePct: newAnnualRatePct,
    tenureMonths: unpaid.length,
    firstInstallmentDueBs: unpaid[0].dueDateBs,
    tdsRatePct: loan.tdsRatePct,
    loanType: loan.loanType,
  }).map((inst, idx) => ({
    ...inst,
    installmentNumber: paid.length + idx + 1,
  }));

  const newEmi = rebuilt[0]?.emiAmount || loan.monthlyEmi;

  return {
    ...loan,
    interestRateAnnualPct: newAnnualRatePct,
    monthlyEmi: newEmi,
    schedule: [...paid, ...rebuilt],
    rateChanges: [
      ...(loan.rateChanges || []),
      {
        id: generateUniqueId('LRC'),
        effectiveDateBs,
        effectiveDateAd,
        previousRatePct: loan.interestRateAnnualPct,
        newRatePct: newAnnualRatePct,
        note,
      },
    ],
  };
};

/**
 * Applies an extra lump-sum principal prepayment, rebuilds the remaining amortization schedule
 * (reducing remaining instalments or EMI), and builds the corresponding GL payment journal entry.
 */
export const applyLoanExtraRepayment = (
  loan: LoanAccount,
  amount: number,
  dateBs: string,
  dateAd: string,
  financialAccountId: string | undefined,
  financialAccounts: FinancialAccount[],
  existingEntriesCount: number,
  createdBy: string,
  note?: string
): { updatedLoan: LoanAccount; journalEntry: GLJournalEntry | null } => {
  const paid = (loan.schedule || []).filter((i) => i.status === 'Paid');
  const unpaid = (loan.schedule || []).filter((i) => i.status !== 'Paid');
  const remainingPrincipal = round2(unpaid.reduce((s, i) => s + (Number(i.principalComponent) || 0), 0));
  const prepayAmount = round2(Math.min(remainingPrincipal, Math.max(0, Number(amount) || 0)));

  if (prepayAmount <= 0) {
    return { updatedLoan: loan, journalEntry: null };
  }

  const newRemaining = round2(Math.max(0, remainingPrincipal - prepayAmount));
  let rebuilt: LoanInstallment[] = [];
  if (newRemaining > 0.01 && unpaid.length > 0) {
    rebuilt = generateLoanSchedule({
      principal: newRemaining,
      annualRatePct: loan.interestRateAnnualPct,
      tenureMonths: unpaid.length,
      firstInstallmentDueBs: unpaid[0].dueDateBs,
      tdsRatePct: loan.tdsRatePct,
      loanType: loan.loanType,
    }).map((inst, idx) => ({
      ...inst,
      installmentNumber: paid.length + idx + 1,
    }));
  }

  const ledger = resolveFinancialAccountLedger(financialAccountId, financialAccounts, 'Bank');
  const seq = String(existingEntriesCount + 1).padStart(5, '0');
  const entryDate = dateAd.slice(0, 10);

  const journalEntry: GLJournalEntry = {
    id: generateUniqueId('JV-LPRE'),
    entryNumber: `LPRE-${entryDate.slice(0, 4)}-${seq}`,
    date: entryDate,
    sourceDocument: `${loan.loanNumber}-PREPAY`,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `LOAN-PREPAY-${loan.id}-${Date.now()}`),
    voucherType: ledger.accountType === 'cash' ? 'Cash Payment' : 'Bank Payment',
    financialAccountId: ledger.financialAccountId,
    narration: `Extra principal prepayment on ${loan.loanNumber} (${loan.lenderName}) — Rs. ${formatNepaliDecimal(prepayAmount)}${note ? ` · ${note}` : ''}`,
    createdBy,
    totalAmount: prepayAmount,
    lines: [
      {
        accountCode: newRemaining <= 0.01 ? '2210' : '2510',
        accountName:
          newRemaining <= 0.01
            ? 'Short-Term Borrowings & Current Portion of Loans'
            : 'Long-Term Borrowings & Term Loans',
        debit: prepayAmount,
        credit: 0,
      },
      {
        accountCode: ledger.accountCode,
        accountName: ledger.accountName,
        debit: 0,
        credit: prepayAmount,
      },
    ],
  };

  const updatedLoan: LoanAccount = {
    ...loan,
    status: newRemaining <= 0.01 ? 'Closed' : 'Active',
    monthlyEmi: rebuilt[0]?.emiAmount || loan.monthlyEmi,
    schedule: [...paid, ...rebuilt],
    extraRepayments: [
      ...(loan.extraRepayments || []),
      {
        id: generateUniqueId('LEX'),
        dateBs,
        dateAd: entryDate,
        amount: prepayAmount,
        financialAccountId: ledger.financialAccountId,
        journalEntryId: journalEntry.id,
        note,
      },
    ],
  };

  return { updatedLoan, journalEntry };
};

export const downloadLoansReportExcel = (
  companyName: string,
  panVatNumber: string,
  loans: LoanAccount[],
  fiscalYear: string
): void => {
  const esc = (v: string | number | undefined) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const cell = (v: string | number, t: 'String' | 'Number' = 'String', s?: string) =>
    `<Cell${s ? ` ss:StyleID="${s}"` : ''}><Data ss:Type="${t}">${esc(v)}</Data></Cell>`;

  const summaryRows = loans
    .map((loan) => {
      const split = computeLoanNfrsSplit(loan);
      return `<Row>
        ${cell(loan.loanNumber)}
        ${cell(loan.lenderName)}
        ${cell(loan.loanType)}
        ${cell(loan.receivedDateBs)}
        ${cell(loan.interestRateAnnualPct, 'Number', 'num')}
        ${cell(loan.loanAmount, 'Number', 'num')}
        ${cell(split.totalPaidPrincipal, 'Number', 'num')}
        ${cell(split.totalPaidInterest, 'Number', 'num')}
        ${cell(split.totalPaidTds, 'Number', 'num')}
        ${cell(split.currentPortionShortTerm, 'Number', 'num')}
        ${cell(split.nonCurrentPortionLongTerm, 'Number', 'num')}
        ${cell(split.outstandingPrincipal, 'Number', 'num')}
        ${cell(loan.status)}
      </Row>`;
    })
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="title"><Font ss:Bold="1" ss:Size="13"/></Style>
    <Style ss:ID="hdr"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#2450E6" ss:Pattern="Solid"/></Style>
    <Style ss:ID="num"><NumberFormat ss:Format="#,##0.00"/></Style>
  </Styles>
  <Worksheet ss:Name="Loans NFRS Summary">
    <Table>
      <Row>${cell(`${companyName} — Loans & Borrowings Schedule (NFRS) — FY ${fiscalYear}`, 'String', 'title')}</Row>
      <Row>${cell(`PAN/VAT: ${panVatNumber || 'N/A'}`)}</Row>
      <Row/>
      <Row>
        ${cell('Loan #', 'String', 'hdr')}
        ${cell('Lender', 'String', 'hdr')}
        ${cell('Type', 'String', 'hdr')}
        ${cell('Received (BS)', 'String', 'hdr')}
        ${cell('Rate (%)', 'String', 'hdr')}
        ${cell('Principal (Rs)', 'String', 'hdr')}
        ${cell('Paid Principal', 'String', 'hdr')}
        ${cell('Paid Interest', 'String', 'hdr')}
        ${cell('TDS Withheld', 'String', 'hdr')}
        ${cell('Short-Term <=12m', 'String', 'hdr')}
        ${cell('Long-Term >12m', 'String', 'hdr')}
        ${cell('Closing Principal', 'String', 'hdr')}
        ${cell('Status', 'String', 'hdr')}
      </Row>
      ${summaryRows}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Loans_Report_${fiscalYear.replace(/[^0-9]/g, '_')}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
