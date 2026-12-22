/**
 * Nepal Statutory Tax Engine:
 * 1. Supplier & Expense TDS (Sec 88 / 89) + Monthly 25th Due Date + ETDS Sheet + Deposit Voucher GL
 * 2. Schedule 13 Excise Duty (Self-Release) + Input Excise Credit + Monthly Return + Late Fee Estimate
 * 3. Advance Income Tax (Poush 40%, Chaitra 70%, Ashadh 100%) + Customer-Withheld TDS Credits + GL
 */

import type {
  AdvanceTaxInstallment,
  ExciseLedgerEntry,
  ExciseRateConfig,
  ExciseReturnFiling,
  FinancialAccount,
  GLJournalEntry,
  TdsDepositVoucher,
  TdsLedgerEntry,
  TdsRateConfig,
} from '../types';
import { generateUniqueId, round2 } from './accountingEngine';
import { adToBs, bsToAd } from './nepaliDate';
import { getNextBsMonthDue25 } from './payrollEngine';

export const DEFAULT_NEPAL_TDS_RATES: TdsRateConfig[] = [
  {
    code: 'SERVICE_FEE',
    label: 'Service / Technical / Management Fee',
    section: 'Sec 88(1)',
    vatRegisteredRatePct: 1.5,
    nonVatRatePct: 15,
    thresholdNpr: 0,
    revenueCode: '11122',
  },
  {
    code: 'CONTRACT',
    label: 'Contract / Sub-Contract Payment (> Rs 50,000)',
    section: 'Sec 89(1)',
    vatRegisteredRatePct: 1.5,
    nonVatRatePct: 1.5,
    thresholdNpr: 50000,
    revenueCode: '11123',
  },
  {
    code: 'RENT',
    label: 'House / Office / Equipment Rent',
    section: 'Sec 88(1)',
    vatRegisteredRatePct: 10,
    nonVatRatePct: 10,
    thresholdNpr: 0,
    revenueCode: '11121',
  },
  {
    code: 'FREIGHT',
    label: 'Vehicle Hire / Freight & Carriage',
    section: 'Sec 88(1)',
    vatRegisteredRatePct: 1.5,
    nonVatRatePct: 2.5,
    thresholdNpr: 0,
    revenueCode: '11124',
  },
  {
    code: 'CONSULTING',
    label: 'Audit, Legal & Professional Consulting',
    section: 'Sec 88(1)',
    vatRegisteredRatePct: 1.5,
    nonVatRatePct: 15,
    thresholdNpr: 0,
    revenueCode: '11122',
  },
  {
    code: 'INTEREST',
    label: 'Interest to Person / Non-BFI Lender',
    section: 'Sec 88(1)',
    vatRegisteredRatePct: 15,
    nonVatRatePct: 15,
    thresholdNpr: 0,
    revenueCode: '11131',
  },
  {
    code: 'MEETING_FEE',
    label: 'Meeting Allowance / Commission',
    section: 'Sec 88(1)',
    vatRegisteredRatePct: 15,
    nonVatRatePct: 15,
    thresholdNpr: 0,
    revenueCode: '11139',
  },
];

export const DEFAULT_EXCISE_RATES: ExciseRateConfig[] = [
  {
    id: 'EXC-1',
    code: 'EX-LUBE',
    productCategory: 'Lubricating Oils & Greases (Domestic Mfg)',
    hsnCode: '2710.19',
    mode: 'percent',
    rate: 5,
    unit: 'liters',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'EXC-2',
    code: 'EX-BATT',
    productCategory: 'Automotive Batteries & Lead Accumulators',
    hsnCode: '8507.10',
    mode: 'percent',
    rate: 5,
    unit: 'pcs',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'EXC-3',
    code: 'EX-PAINT',
    productCategory: 'Industrial Paints & Coatings',
    hsnCode: '3208.90',
    mode: 'per_unit',
    rate: 45,
    unit: 'liters',
    updatedAt: new Date().toISOString(),
  },
];

export function resolveTdsRate(
  categoryCode: string,
  supplierVatRegistered: boolean,
  rates: TdsRateConfig[] = DEFAULT_NEPAL_TDS_RATES
): { ratePct: number; config?: TdsRateConfig } {
  const cfg = (rates.length > 0 ? rates : DEFAULT_NEPAL_TDS_RATES).find((r) => r.code === categoryCode);
  if (!cfg) return { ratePct: 0 };
  return {
    ratePct: supplierVatRegistered ? cfg.vatRegisteredRatePct : cfg.nonVatRatePct,
    config: cfg,
  };
}

export function isTdsDepositOverdue(dueDateBs: string, status: TdsLedgerEntry['status']): boolean {
  if (status === 'Deposited') return false;
  try {
    const [y, m, d] = dueDateBs.split('-').map(Number);
    const dueAd = bsToAd(y, m, d);
    const todayAd = new Date().toISOString().slice(0, 10);
    return todayAd > dueAd;
  } catch {
    return false;
  }
}

export function buildEtdsMonthlyCsv(entries: TdsLedgerEntry[], bsMonthKey: string): string {
  const headers = [
    'SN',
    'PAN',
    'Deductee Name',
    'Payment Date (BS)',
    'Payment Date (AD)',
    'Source Type',
    'Document Ref',
    'Revenue Code',
    'TDS Type',
    'Gross Amount (NPR)',
    'TDS Rate (%)',
    'TDS Amount (NPR)',
    'Status',
    'Deposit Voucher',
  ];
  const filtered = entries.filter((e) => !bsMonthKey || bsMonthKey === 'ALL' || e.bsMonthKey === bsMonthKey);
  const rows = filtered.map((e, idx) => [
    String(idx + 1),
    e.partyPan || '',
    `"${(e.partyName || '').replace(/"/g, '""')}"`,
    e.dateBs,
    e.dateAd,
    e.sourceType,
    e.sourceRefNumber,
    e.revenueCode,
    `"${(e.tdsCategoryLabel || '').replace(/"/g, '""')}"`,
    e.grossPaymentAmount.toFixed(2),
    e.tdsRatePct.toFixed(2),
    e.tdsAmount.toFixed(2),
    e.status,
    e.depositVoucherNo || '',
  ]);
  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

export function buildTdsDepositJournalEntry(
  voucher: TdsDepositVoucher,
  existingEntriesCount: number,
  financialAccounts: FinancialAccount[],
  actorName = 'Accounts'
): GLJournalEntry | null {
  if (voucher.totalAmount <= 0) return null;
  const acc = voucher.financialAccountId
    ? financialAccounts.find((a) => a.id === voucher.financialAccountId)
    : financialAccounts.find((a) => a.accountType === 'bank' && a.isActive) || financialAccounts[0];

  return {
    id: generateUniqueId('JV-TDS'),
    entryNumber: `JV-TDS-${String(existingEntriesCount + 1).padStart(4, '0')}`,
    date: voucher.depositDateAd,
    sourceDocument: voucher.irdReceiptNo || voucher.voucherNumber,
    documentSource: 'manual_journal',
    postingKey: `tds_deposit:${voucher.id}`,
    voucherType: acc?.accountType === 'cash' ? 'Cash Payment' : 'Bank Payment',
    financialAccountId: acc?.id,
    narration: `IRD TDS Deposit Voucher ${voucher.voucherNumber} (${voucher.bsMonthKey} · Rev ${voucher.revenueCode})`,
    createdBy: actorName,
    createdAt: new Date().toISOString(),
    lines: [
      {
        accountCode: '2050',
        accountName: 'TDS Payable (IRD)',
        debit: round2(voucher.totalAmount),
        credit: 0,
      },
      {
        accountCode: acc?.glAccountCode || '1020',
        accountName: acc?.glAccountName || 'Bank Account',
        debit: 0,
        credit: round2(voucher.totalAmount),
      },
    ],
    totalAmount: round2(voucher.totalAmount),
  };
}

/**
 * Schedule 13 Excise Duty calculation:
 * Excise is applied BEFORE 13% VAT, so VAT Base = Base Value + Excise Duty.
 */
export function computeSchedule13Excise(
  baseValue: number,
  quantity: number,
  mode: 'percent' | 'per_unit',
  rate: number
): { exciseAmount: number; vatBaseAfterExcise: number; vatAmount13: number; grandTotal: number } {
  const cleanBase = Math.max(0, round2(baseValue));
  const cleanQty = Math.max(0, Number(quantity) || 0);
  const cleanRate = Math.max(0, Number(rate) || 0);
  const exciseAmount =
    mode === 'per_unit' ? round2(cleanQty * cleanRate) : round2(cleanBase * (cleanRate / 100));
  const vatBaseAfterExcise = round2(cleanBase + exciseAmount);
  const vatAmount13 = round2(vatBaseAfterExcise * 0.13);
  return {
    exciseAmount,
    vatBaseAfterExcise,
    vatAmount13,
    grandTotal: round2(vatBaseAfterExcise + vatAmount13),
  };
}

export interface MonthlyExciseSummary {
  bsMonthKey: string;
  dueDateBs: string;
  isOverdue: boolean;
  daysLate: number;
  outputExcise: number;
  domesticInputExcise: number;
  importInputExcise: number;
  totalInputCredit: number;
  openingCredit: number;
  netPayable: number;
  closingCreditCarryForward: number;
  estimatedLateFee: number; // 0.05% per day or Rs 1,000 minimum estimate per Excise Act
  filing?: ExciseReturnFiling;
  modifiedAfterFiling: boolean;
}

export function computeMonthlyExciseSummary(
  entries: ExciseLedgerEntry[],
  filings: ExciseReturnFiling[],
  bsMonthKey: string,
  openingCredit = 0
): MonthlyExciseSummary {
  const monthEntries = entries.filter((e) => e.bsMonthKey === bsMonthKey);
  const outputExcise = round2(
    monthEntries.filter((e) => e.direction === 'Output (Sale)').reduce((s, e) => s + e.exciseAmount, 0)
  );
  const domesticInputExcise = round2(
    monthEntries
      .filter((e) => e.direction === 'Input (Domestic Material)')
      .reduce((s, e) => s + e.exciseAmount, 0)
  );
  const importInputExcise = round2(
    monthEntries
      .filter((e) => e.direction === 'Input (Import Customs)')
      .reduce((s, e) => s + e.exciseAmount, 0)
  );
  const totalInputCredit = round2(domesticInputExcise + importInputExcise);
  const availableCredit = round2(openingCredit + totalInputCredit);
  const rawNet = round2(outputExcise - availableCredit);
  const netPayable = rawNet > 0 ? rawNet : 0;
  const closingCreditCarryForward = rawNet < 0 ? round2(Math.abs(rawNet)) : 0;

  const dueDateBs = getNextBsMonthDue25(bsMonthKey);
  const filing = filings.find((f) => f.bsMonthKey === bsMonthKey);
  let daysLate = 0;
  let isOverdue = false;
  try {
    const [y, m, d] = dueDateBs.split('-').map(Number);
    const dueAd = bsToAd(y, m, d);
    const today = new Date().toISOString().slice(0, 10);
    if (!filing && today > dueAd && netPayable > 0) {
      isOverdue = true;
      daysLate = Math.max(
        1,
        Math.floor((new Date(today).getTime() - new Date(dueAd).getTime()) / (1000 * 60 * 60 * 24))
      );
    }
  } catch {
    // ignore invalid date
  }
  const estimatedLateFee = isOverdue
    ? round2(Math.max(1000, netPayable * 0.0005 * daysLate))
    : 0;

  const modifiedAfterFiling = Boolean(
    filing &&
      (filing.lastModifiedAfterFiling ||
        Math.abs(filing.outputExcise - outputExcise) > 0.5 ||
        Math.abs(filing.inputExciseCredit - totalInputCredit) > 0.5)
  );

  return {
    bsMonthKey,
    dueDateBs,
    isOverdue,
    daysLate,
    outputExcise,
    domesticInputExcise,
    importInputExcise,
    totalInputCredit,
    openingCredit,
    netPayable,
    closingCreditCarryForward,
    estimatedLateFee,
    filing,
    modifiedAfterFiling,
  };
}

export function buildAdvanceTaxJournalEntry(
  inst: AdvanceTaxInstallment,
  existingEntriesCount: number,
  financialAccounts: FinancialAccount[],
  actorName = 'Accounts'
): GLJournalEntry | null {
  if (inst.amount <= 0) return null;
  const acc = inst.financialAccountId
    ? financialAccounts.find((a) => a.id === inst.financialAccountId)
    : financialAccounts.find((a) => a.accountType === 'bank' && a.isActive) || financialAccounts[0];

  return {
    id: generateUniqueId('JV-ADVTAX'),
    entryNumber: `JV-ATAX-${String(existingEntriesCount + 1).padStart(4, '0')}`,
    date: inst.paymentDateAd,
    sourceDocument: inst.voucherNumber,
    documentSource: 'manual_journal',
    postingKey: `advance_tax:${inst.id}`,
    voucherType: acc?.accountType === 'cash' ? 'Cash Payment' : 'Bank Payment',
    financialAccountId: acc?.id,
    narration: `Advance Income Tax Instalment ${inst.instalmentTerm} (${inst.fiscalYear}) — ${inst.voucherNumber}`,
    createdBy: actorName,
    createdAt: new Date().toISOString(),
    lines: [
      {
        accountCode: '1180',
        accountName: 'Advance Income Tax Paid (Asset)',
        debit: round2(inst.amount),
        credit: 0,
      },
      {
        accountCode: acc?.glAccountCode || '1020',
        accountName: acc?.glAccountName || 'Bank Account',
        debit: 0,
        credit: round2(inst.amount),
      },
    ],
    totalAmount: round2(inst.amount),
  };
}
