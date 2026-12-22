/**
 * Nepal Payroll & Salary TDS Engine (Income Tax Act 2058 · FY 2083/84)
 *
 * Implements:
 * - Editable 2083/84 income tax slabs for Single & Married staff (1%, 10%, 20%, 27%, 29%)
 * - 10% tax rebate for resident women whose only income is employment salary
 * - SSF (11% employee + 20% employer) with automatic waiver of 1% Social Security Tax
 * - PF (EPF) and CIT deductions with statutory tax-exempt deduction cap (min of actual, 1/3rd annual income, Rs 3,00,000; Rs 5,00,000 for SSF)
 * - Bonus / mid-year raise catch-up across remaining months of the Bikram Sambat fiscal year (Shrawan = 1 .. Ashadh = 12)
 * - Double-entry GL Journal Voucher generation & ConnectIPS / corporate banking bulk CSV export
 */

import type {
  FinancialAccount,
  GLJournalEntry,
  PayrollEmployee,
  PayrollPayslipLine,
  PayrollRun,
  PayrollTaxSlab,
  TdsLedgerEntry,
} from '../types';
import { generateUniqueId, round2 } from './accountingEngine';
import { adToBs } from './nepaliDate';

export const DEFAULT_NEPAL_2083_84_TAX_SLABS: PayrollTaxSlab[] = [
  // Single (Individual)
  { id: 'S1', maritalStatus: 'Single', bandLabel: 'First Rs. 5,00,000 (SST)', upToAmount: 500000, ratePct: 1 },
  { id: 'S2', maritalStatus: 'Single', bandLabel: 'Next Rs. 2,00,000 (5L–7L)', upToAmount: 700000, ratePct: 10 },
  { id: 'S3', maritalStatus: 'Single', bandLabel: 'Next Rs. 3,00,000 (7L–10L)', upToAmount: 1000000, ratePct: 20 },
  { id: 'S4', maritalStatus: 'Single', bandLabel: 'Next Rs. 10,00,000 (10L–20L)', upToAmount: 2000000, ratePct: 27 },
  { id: 'S5', maritalStatus: 'Single', bandLabel: 'Above Rs. 20,00,000', upToAmount: null, ratePct: 29 },
  // Married (Couple)
  { id: 'M1', maritalStatus: 'Married', bandLabel: 'First Rs. 6,00,000 (SST)', upToAmount: 600000, ratePct: 1 },
  { id: 'M2', maritalStatus: 'Married', bandLabel: 'Next Rs. 2,00,000 (6L–8L)', upToAmount: 800000, ratePct: 10 },
  { id: 'M3', maritalStatus: 'Married', bandLabel: 'Next Rs. 3,00,000 (8L–11L)', upToAmount: 1100000, ratePct: 20 },
  { id: 'M4', maritalStatus: 'Married', bandLabel: 'Next Rs. 9,00,000 (11L–20L)', upToAmount: 2000000, ratePct: 27 },
  { id: 'M5', maritalStatus: 'Married', bandLabel: 'Above Rs. 20,00,000', upToAmount: null, ratePct: 29 },
];

export const BS_MONTH_INDEX_IN_FY: Record<number, number> = {
  4: 1, // Shrawan
  5: 2, // Bhadra
  6: 3, // Ashwin
  7: 4, // Kartik
  8: 5, // Mangsir
  9: 6, // Poush
  10: 7, // Magh
  11: 8, // Falgun
  12: 9, // Chaitra
  1: 10, // Baisakh
  2: 11, // Jestha
  3: 12, // Ashadh
};

export function getFyMonthIndexFromBsKey(bsMonthKey: string): number {
  const m = Number((bsMonthKey || '').split('-')[1] || 4);
  return BS_MONTH_INDEX_IN_FY[m] || 1;
}

export function getNextBsMonthDue25(bsMonthKey: string): string {
  const [yStr, mStr] = (bsMonthKey || '2083-04').split('-');
  let y = Number(yStr) || 2083;
  let m = (Number(mStr) || 4) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  return `${y}-${String(m).padStart(2, '0')}-25`;
}

export interface AnnualSalaryTaxBreakdown {
  annualTaxableIncome: number;
  annualSst: number;
  annualIncomeTax: number;
  womanRebateAmount: number;
  netAnnualTax: number;
  sstWaivedForSsf: boolean;
}

export function computeAnnualNepalSalaryTax(
  annualTaxableIncome: number,
  maritalStatus: 'Single' | 'Married',
  isSsfMember: boolean,
  isResidentWomanRebate: boolean,
  slabs: PayrollTaxSlab[] = DEFAULT_NEPAL_2083_84_TAX_SLABS
): AnnualSalaryTaxBreakdown {
  const cleanTaxable = Math.max(0, round2(annualTaxableIncome));
  const activeSlabs = (slabs && slabs.length > 0 ? slabs : DEFAULT_NEPAL_2083_84_TAX_SLABS)
    .filter((s) => s.maritalStatus === maritalStatus)
    .sort((a, b) => (a.upToAmount ?? Number.MAX_SAFE_INTEGER) - (b.upToAmount ?? Number.MAX_SAFE_INTEGER));

  let prevCap = 0;
  let annualSst = 0;
  let annualIncomeTax = 0;

  activeSlabs.forEach((slab, idx) => {
    const cap = slab.upToAmount ?? Number.MAX_SAFE_INTEGER;
    if (cleanTaxable <= prevCap) return;
    const bandSlice = Math.min(cleanTaxable, cap) - prevCap;
    const rate = Math.max(0, Number(slab.ratePct) || 0) / 100;
    if (idx === 0) {
      // First slab is 1% Social Security Tax — waived for SSF contributors
      if (!isSsfMember) {
        annualSst = round2(bandSlice * rate);
      }
    } else {
      annualIncomeTax = round2(annualIncomeTax + bandSlice * rate);
    }
    prevCap = cap;
  });

  const grossAnnualTax = round2(annualSst + annualIncomeTax);
  const womanRebateAmount = isResidentWomanRebate ? round2(grossAnnualTax * 0.1) : 0;
  const netAnnualTax = round2(Math.max(0, grossAnnualTax - womanRebateAmount));
  // Distribute rebate proportionally across SST & income tax
  const rebateRatio = grossAnnualTax > 0 ? netAnnualTax / grossAnnualTax : 1;

  return {
    annualTaxableIncome: cleanTaxable,
    annualSst: round2(annualSst * rebateRatio),
    annualIncomeTax: round2(annualIncomeTax * rebateRatio),
    womanRebateAmount,
    netAnnualTax,
    sstWaivedForSsf: isSsfMember,
  };
}

export interface MonthlyEmployeeAdjustment {
  bonus: number;
  advanceDeduction: number;
}

/**
 * Computes one employee's monthly payslip line with automatic bonus/raise catch-up over the
 * remaining months of the Nepal fiscal year (Shrawan = 1 .. Ashadh = 12).
 */
export function computeEmployeeMonthlyPayslip(
  employee: PayrollEmployee,
  monthIndexInFy: number,
  priorRunsThisFy: PayrollRun[],
  adjustment: MonthlyEmployeeAdjustment,
  slabs: PayrollTaxSlab[] = DEFAULT_NEPAL_2083_84_TAX_SLABS
): PayrollPayslipLine {
  const basic = round2(Math.max(0, employee.basicSalary || 0));
  const allowances = round2(Math.max(0, employee.allowances || 0));
  const bonus = round2(Math.max(0, adjustment.bonus || 0));
  const advanceDeduction = round2(Math.max(0, adjustment.advanceDeduction || 0));
  const grossEarnings = round2(basic + allowances + bonus);

  const isSsf = employee.fundScheme === 'SSF';
  const ssfEmployee = isSsf ? round2(basic * 0.11) : 0;
  const ssfEmployer = isSsf ? round2(basic * 0.2) : 0;

  const pfEmpPct = employee.fundScheme === 'PF_CIT' ? Math.max(0, employee.employeePfPct ?? 10) : 0;
  const pfEmprPct = employee.fundScheme === 'PF_CIT' ? Math.max(0, employee.employerPfPct ?? 10) : 0;
  const pfEmployee = round2(basic * (pfEmpPct / 100));
  const pfEmployer = round2(basic * (pfEmprPct / 100));
  const citDeduction = employee.fundScheme === 'PF_CIT' ? round2(Math.max(0, employee.monthlyCitAmount || 0)) : 0;

  // YTD figures from earlier posted runs in the same FY (for raise & bonus catch-up!)
  let ytdGross = 0;
  let ytdRetirement = 0;
  let ytdTaxPaid = 0;
  let ytdSstPaid = 0;
  priorRunsThisFy.forEach((run) => {
    const line = (run.lines || []).find((l) => l.employeeId === employee.id);
    if (!line) return;
    ytdGross += line.grossEarnings + line.ssfEmployer + line.pfEmployer;
    ytdRetirement += line.ssfEmployee + line.ssfEmployer + line.pfEmployee + line.pfEmployer + line.citDeduction;
    ytdTaxPaid += line.monthlySalaryTds;
    ytdSstPaid += line.monthlySst;
  });

  const remainingMonthsInclThis = Math.max(1, 13 - Math.min(12, Math.max(1, monthIndexInFy)));
  const futureRegularMonths = Math.max(0, remainingMonthsInclThis - 1);
  const currentMonthTaxableGross = grossEarnings + ssfEmployer + pfEmployer;
  const futureMonthlyGross = basic + allowances + ssfEmployer + pfEmployer;
  const annualProjectedIncome = round2(ytdGross + currentMonthTaxableGross + futureRegularMonths * futureMonthlyGross);

  const currentMonthRet = ssfEmployee + ssfEmployer + pfEmployee + pfEmployer + citDeduction;
  const annualRetirementRaw = round2(ytdRetirement + currentMonthRet + futureRegularMonths * currentMonthRet);
  const maxRetirementCap = isSsf ? 500000 : 300000;
  const allowableRetirementDeduction = round2(
    Math.min(annualRetirementRaw, annualProjectedIncome / 3, maxRetirementCap)
  );
  const annualTaxableIncome = round2(Math.max(0, annualProjectedIncome - allowableRetirementDeduction));

  const taxBreakdown = computeAnnualNepalSalaryTax(
    annualTaxableIncome,
    employee.maritalStatus,
    isSsf,
    employee.isResidentWomanRebate,
    slabs
  );

  // Catch-up remaining tax smoothly across remaining months of FY (including this month)
  const remainingSst = Math.max(0, round2(taxBreakdown.annualSst - ytdSstPaid));
  const remainingIncomeTax = Math.max(0, round2(taxBreakdown.annualIncomeTax - ytdTaxPaid));
  const monthlySst = round2(remainingSst / remainingMonthsInclThis);
  const monthlySalaryTds = round2(remainingIncomeTax / remainingMonthsInclThis);

  const totalDeductions = round2(
    ssfEmployee + pfEmployee + citDeduction + monthlySalaryTds + monthlySst + advanceDeduction
  );
  const netPayable = round2(Math.max(0, grossEarnings - totalDeductions));

  return {
    employeeId: employee.id,
    employeeCode: employee.employeeCode,
    employeeName: employee.fullName,
    designation: employee.designation,
    panNumber: employee.panNumber,
    bankName: employee.bankName,
    bankAccountNumber: employee.bankAccountNumber,
    basicSalary: basic,
    allowances,
    bonus,
    advanceDeduction,
    grossEarnings,
    ssfEmployee,
    ssfEmployer,
    pfEmployee,
    pfEmployer,
    citDeduction,
    annualProjectedIncome,
    annualTaxableIncome,
    annualTaxBeforeRebate: round2(taxBreakdown.netAnnualTax + taxBreakdown.womanRebateAmount),
    womanRebateAmount: taxBreakdown.womanRebateAmount,
    sstWaivedForSsf: taxBreakdown.sstWaivedForSsf,
    monthlySalaryTds,
    monthlySst,
    totalDeductions,
    netPayable,
  };
}

/**
 * Posts balanced Double-Entry Journal Voucher for a Monthly Payroll Run:
 *   Dr 6020 Salaries & Wages Expense (Gross + Employer SSF/PF)
 *   Cr 2050 Salary TDS & SST Payable
 *   Cr 2055 SSF / PF / CIT Fund Payable
 *   Cr 1120 Staff Salary Advances (when advances deducted)
 *   Cr 1020 Bank / Cash Account (Net Salary Payable)
 */
export function buildPayrollRunJournalEntry(
  run: PayrollRun,
  existingEntriesCount: number,
  financialAccounts: FinancialAccount[],
  paymentAccountId?: string,
  actorName = 'Payroll Desk'
): GLJournalEntry | null {
  const totalEmployerContrib = round2(run.totalSsfEmployer + run.totalPfEmployer);
  const totalExpense = round2(run.totalGross + totalEmployerContrib);
  if (totalExpense <= 0) return null;

  const totalTdsAndSst = round2(run.totalTds + run.totalSst);
  const totalEmployeeFunds = round2(
    run.lines.reduce((s, l) => s + l.ssfEmployee + l.pfEmployee + l.citDeduction, 0)
  );
  const totalFundsPayable = round2(totalEmployeeFunds + totalEmployerContrib);
  const totalAdvances = round2(run.lines.reduce((s, l) => s + l.advanceDeduction, 0));
  const netBankPay = round2(run.totalNetPay);

  const selectedAcc = paymentAccountId
    ? financialAccounts.find((a) => a.id === paymentAccountId)
    : financialAccounts.find((a) => a.accountType === 'bank' && a.isActive) || financialAccounts[0];
  const payGlCode = selectedAcc?.glAccountCode || '1020';
  const payGlName = selectedAcc?.glAccountName || 'Bank / Salary Disbursement Account';

  const lines: GLJournalEntry['lines'] = [
    {
      accountCode: '6020',
      accountName: 'Salaries, Wages & Staff Fund Expense',
      debit: totalExpense,
      credit: 0,
    },
  ];

  if (totalTdsAndSst > 0) {
    lines.push({
      accountCode: '2050',
      accountName: 'TDS & Social Security Tax Payable (IRD)',
      debit: 0,
      credit: totalTdsAndSst,
    });
  }
  if (totalFundsPayable > 0) {
    lines.push({
      accountCode: '2055',
      accountName: 'SSF / EPF / CIT Contributions Payable',
      debit: 0,
      credit: totalFundsPayable,
    });
  }
  if (totalAdvances > 0) {
    lines.push({
      accountCode: '1120',
      accountName: 'Staff Salary Advances Receivable',
      debit: 0,
      credit: totalAdvances,
    });
  }
  if (netBankPay > 0) {
    lines.push({
      accountCode: payGlCode,
      accountName: payGlName,
      debit: 0,
      credit: netBankPay,
    });
  }

  return {
    id: generateUniqueId('JV-PAY'),
    entryNumber: `JV-PAY-${String(existingEntriesCount + 1).padStart(4, '0')}`,
    date: run.runDateAd,
    sourceDocument: run.runNumber,
    documentSource: 'manual_journal',
    postingKey: `payroll_run:${run.id}`,
    voucherType: selectedAcc?.accountType === 'cash' ? 'Cash Payment' : 'Bank Payment',
    financialAccountId: selectedAcc?.id,
    narration: `Monthly Payroll Run ${run.runNumber} (${run.bsMonthLabel}) — ${run.lines.length} staff`,
    createdBy: actorName,
    createdAt: new Date().toISOString(),
    lines,
    totalAmount: totalExpense,
  };
}

/**
 * Generates TDS Ledger entries from a posted Payroll Run so Salary TDS & 1% SST automatically
 * appear in the monthly TDS deposit list & ETDS export sheet.
 */
export function buildSalaryTdsLedgerEntries(run: PayrollRun, actorName = 'Payroll Desk'): TdsLedgerEntry[] {
  const dueDateBs = getNextBsMonthDue25(run.bsMonthKey);
  const nowIso = new Date().toISOString();
  const entries: TdsLedgerEntry[] = [];

  run.lines.forEach((line) => {
    const totalStaffTax = round2(line.monthlySalaryTds + line.monthlySst);
    if (totalStaffTax <= 0) return;
    entries.push({
      id: generateUniqueId('TDS-SAL'),
      entryNumber: `TDS-SAL-${run.bsMonthKey.replace('-', '')}-${line.employeeCode}`,
      dateAd: run.runDateAd,
      dateBs: run.runDateBs,
      bsMonthKey: run.bsMonthKey,
      fiscalYear: run.fiscalYear,
      sourceType: 'Payroll Salary',
      sourceRefNumber: run.runNumber,
      partyName: line.employeeName,
      partyPan: line.panNumber,
      partyVatRegistered: false,
      tdsCategoryCode: line.monthlySalaryTds > 0 ? 'SAL_TAX' : 'SAL_SST',
      tdsCategoryLabel:
        line.monthlySalaryTds > 0 && line.monthlySst > 0
          ? 'Salary Income Tax + 1% SST'
          : line.monthlySalaryTds > 0
            ? 'Salary Income Tax (Sec 87)'
            : '1% Social Security Tax (SST)',
      revenueCode: line.monthlySalaryTds > 0 ? '11111' : '11112',
      grossPaymentAmount: line.grossEarnings,
      tdsRatePct: line.grossEarnings > 0 ? round2((totalStaffTax / line.grossEarnings) * 100) : 0,
      tdsAmount: totalStaffTax,
      netPaidToParty: line.netPayable,
      dueDateBs,
      status: 'Pending Deposit',
      createdBy: actorName,
      createdAt: nowIso,
    });
  });

  return entries;
}

/**
 * Exports a ConnectIPS / Corporate Banking bulk salary transfer CSV file.
 */
export function buildConnectIpsSalaryCsv(run: PayrollRun): string {
  const headers = [
    'SN',
    'Employee Code',
    'Beneficiary Name',
    'PAN',
    'Bank Name',
    'Bank Account Number',
    'Net Salary (NPR)',
    'Remarks',
  ];
  const rows = run.lines
    .filter((l) => l.netPayable > 0)
    .map((l, idx) => [
      String(idx + 1),
      l.employeeCode,
      `"${(l.employeeName || '').replace(/"/g, '""')}"`,
      l.panNumber || '',
      `"${(l.bankName || 'N/A').replace(/"/g, '""')}"`,
      `="${l.bankAccountNumber || ''}"`,
      l.netPayable.toFixed(2),
      `"Salary ${run.bsMonthLabel} (${run.runNumber})"`,
    ]);
  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}
