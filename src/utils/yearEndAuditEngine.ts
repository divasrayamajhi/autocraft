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
  OpeningBalancesState,
  PurchaseOrder,
  PurchaseReturnRecord,
  ManualSalesReturnRecord,
  SupplierRecord,
  VatPeriodFiling,
  WorkshopProfile,
} from '../types';
import { adToBs, BS_MONTH_NAMES } from './nepaliDate';
import { generateUniqueId, makePostingKey, round2 } from './accountingEngine';
import {
  computeAnnex5TaxDepreciation,
  computeBookDepreciationForYear,
  getFiscalYearBounds,
  getPreviousFiscalYear,
} from './fixedAssetsEngine';
import { computeLoanNfrsSplit } from './loansEngine';

// ============================================================================
// ANNEX 13 (> Rs. 1,00,000 Party Summary with Missing PAN Highlights)
// ============================================================================

export interface Annex13PartyRow {
  partyType: 'Customer' | 'Supplier';
  partyId: string;
  partyName: string;
  panVatNumber: string;
  isPanMissing: boolean;
  taxableAmount: number;
  vatAmount: number;
  totalAmount: number;
  documentCount: number;
}

export const computeAnnex13Parties = (
  fiscalYear: string,
  invoices: Invoice[],
  salesReturns: ManualSalesReturnRecord[],
  purchaseOrders: PurchaseOrder[],
  purchaseReturns: PurchaseReturnRecord[],
  customers: Customer[],
  suppliers: SupplierRecord[],
  thresholdRs = 100000
): Annex13PartyRow[] => {
  const bounds = getFiscalYearBounds(fiscalYear);
  const custMap = new Map<string, Customer>();
  customers.forEach((c) => custMap.set(c.id, c));
  const supMap = new Map<string, SupplierRecord>();
  suppliers.forEach((s) => supMap.set(s.id, s));

  const bucket = new Map<string, Annex13PartyRow>();

  const upsert = (
    partyType: 'Customer' | 'Supplier',
    partyId: string,
    partyName: string,
    pan: string,
    taxableDelta: number,
    vatDelta: number,
    countDelta: number
  ) => {
    const key = `${partyType}::${partyId || partyName.toLowerCase()}`;
    const existing = bucket.get(key) || {
      partyType,
      partyId,
      partyName,
      panVatNumber: pan.trim(),
      isPanMissing: !pan || pan.trim().length < 9,
      taxableAmount: 0,
      vatAmount: 0,
      totalAmount: 0,
      documentCount: 0,
    };
    if (!existing.panVatNumber && pan.trim()) {
      existing.panVatNumber = pan.trim();
      existing.isPanMissing = pan.trim().length < 9;
    }
    existing.taxableAmount = round2(existing.taxableAmount + taxableDelta);
    existing.vatAmount = round2(existing.vatAmount + vatDelta);
    existing.totalAmount = round2(existing.taxableAmount + existing.vatAmount);
    existing.documentCount += countDelta;
    bucket.set(key, existing);
  };

  invoices.forEach((inv) => {
    if (inv.isCancelled) return;
    const d = (inv.date || '').slice(0, 10);
    if (d < bounds.startAd || d > bounds.endAd) return;
    const c = inv.customerId ? custMap.get(inv.customerId) : undefined;
    const pan = inv.customerPan || inv.customerPanVat || c?.panNumber || '';
    const taxable = Math.max(0, Number(inv.taxableAmount ?? inv.subTotal) || 0);
    const vat = Math.max(0, Number(inv.vatAmount ?? inv.totalVatAmount) || 0);
    upsert('Customer', inv.customerId || inv.customerName, inv.customerName || c?.name || 'Walk-in Customer', pan, taxable, vat, 1);
  });

  salesReturns.forEach((sr) => {
    const d = (sr.date || '').slice(0, 10);
    if (d < bounds.startAd || d > bounds.endAd) return;
    upsert('Customer', sr.customerName, sr.customerName, '', -Math.abs(sr.subtotalAdjustment || 0), -Math.abs(sr.vatAdjustment || 0), 0);
  });

  purchaseOrders.forEach((po) => {
    if (po.status === 'Cancelled' || !po.isPurchaseBill) return;
    const d = (po.supplierInvoiceDate || po.date || '').slice(0, 10);
    if (d < bounds.startAd || d > bounds.endAd) return;
    const s = po.supplierId ? supMap.get(po.supplierId) : undefined;
    const pan = po.supplierPanVat || s?.panVatNumber || '';
    const taxable = Math.max(0, Number(po.taxableAmount ?? po.subtotal) || 0);
    const vat = Math.max(0, Number(po.vatTotal) || 0);
    upsert('Supplier', po.supplierId || po.supplierName, po.supplierName || s?.name || 'Supplier', pan, taxable, vat, 1);
  });

  purchaseReturns.forEach((pr) => {
    const d = (pr.date || '').slice(0, 10);
    if (d < bounds.startAd || d > bounds.endAd) return;
    upsert('Supplier', pr.supplierName, pr.supplierName, pr.supplierPanVat || '', -Math.abs(pr.subtotal || 0), -Math.abs(pr.vatAmount || 0), 0);
  });

  return Array.from(bucket.values())
    .filter((row) => Math.abs(row.taxableAmount) >= thresholdRs || Math.abs(row.totalAmount) >= thresholdRs)
    .sort((a, b) => b.totalAmount - a.totalAmount);
};

// ============================================================================
// MONTH-BY-MONTH VAT RECONCILIATION (Books vs Filed IRD Returns)
// ============================================================================

export interface MonthlyVatReconRow {
  bsYear: number;
  bsMonth: number;
  monthLabel: string;
  booksOutputVat: number;
  booksInputVat: number;
  booksNetVat: number;
  filedOutputVat: number;
  filedInputVat: number;
  filedNetVat: number;
  variance: number;
  isFiled: boolean;
  isLocked: boolean;
  filing?: VatPeriodFiling;
}

const FY_MONTH_SEQUENCE = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];

export const computeMonthlyVatReconciliation = (
  fiscalYear: string,
  invoices: Invoice[],
  salesReturns: ManualSalesReturnRecord[],
  purchaseOrders: PurchaseOrder[],
  purchaseReturns: PurchaseReturnRecord[],
  filings: VatPeriodFiling[]
): MonthlyVatReconRow[] => {
  const bounds = getFiscalYearBounds(fiscalYear);
  const filingMap = new Map<string, VatPeriodFiling>();
  filings.forEach((f) => filingMap.set(f.bsMonthKey, f));

  const monthBuckets = new Map<string, { outputVat: number; inputVat: number }>();

  const addToMonth = (adDate: string, outputDelta: number, inputDelta: number) => {
    if (!adDate || adDate < bounds.startAd || adDate > bounds.endAd) return;
    const bs = adToBs(adDate);
    const key = `${bs.year}-${String(bs.month).padStart(2, '0')}`;
    const cur = monthBuckets.get(key) || { outputVat: 0, inputVat: 0 };
    cur.outputVat = round2(cur.outputVat + outputDelta);
    cur.inputVat = round2(cur.inputVat + inputDelta);
    monthBuckets.set(key, cur);
  };

  invoices.forEach((inv) => {
    if (inv.isCancelled) return;
    addToMonth((inv.date || '').slice(0, 10), Number(inv.vatAmount ?? inv.totalVatAmount) || 0, 0);
  });
  salesReturns.forEach((sr) => {
    addToMonth((sr.date || '').slice(0, 10), -Math.abs(Number(sr.vatAdjustment) || 0), 0);
  });
  purchaseOrders.forEach((po) => {
    if (po.status === 'Cancelled' || !po.isPurchaseBill) return;
    addToMonth((po.supplierInvoiceDate || po.date || '').slice(0, 10), 0, Number(po.vatTotal) || 0);
  });
  purchaseReturns.forEach((pr) => {
    addToMonth((pr.date || '').slice(0, 10), 0, -Math.abs(Number(pr.vatAmount) || 0));
  });

  return FY_MONTH_SEQUENCE.map((m) => {
    const bsYear = m >= 4 ? bounds.startBsYear : bounds.endBsYear;
    const key = `${bsYear}-${String(m).padStart(2, '0')}`;
    const b = monthBuckets.get(key) || { outputVat: 0, inputVat: 0 };
    const booksNet = round2(b.outputVat - b.inputVat);
    const f = filingMap.get(key);
    const filedOut = f ? Number(f.filedOutputVat) || 0 : 0;
    const filedIn = f ? Number(f.filedInputVat) || 0 : 0;
    const filedNet = f ? round2(filedOut - filedIn) : 0;
    const variance = f ? round2(booksNet - filedNet) : 0;
    return {
      bsYear,
      bsMonth: m,
      monthLabel: `${BS_MONTH_NAMES[m - 1]} ${bsYear}`,
      booksOutputVat: b.outputVat,
      booksInputVat: b.inputVat,
      booksNetVat: booksNet,
      filedOutputVat: filedOut,
      filedInputVat: filedIn,
      filedNetVat: filedNet,
      variance,
      isFiled: Boolean(f),
      isLocked: Boolean(f?.isLocked),
      filing: f,
    };
  });
};

export const isDateInLockedVatPeriod = (
  adDate: string,
  filings: VatPeriodFiling[]
): VatPeriodFiling | null => {
  if (!adDate || filings.length === 0) return null;
  const bs = adToBs(adDate.slice(0, 10));
  const key = `${bs.year}-${String(bs.month).padStart(2, '0')}`;
  return filings.find((f) => f.isLocked && f.bsMonthKey === key) || null;
};

// ============================================================================
// INCOME TAX COMPUTATION & TAX PROVISION GL JOURNAL
// ============================================================================

export interface IncomeTaxComputationSummary {
  fiscalYear: string;
  accountingRevenue: number;
  accountingExpenses: number;
  accountingProfitBeforeTax: number;
  bookDepreciationAddBack: number;
  nonDeductibleAddBacks: number;
  taxDepreciationSchedule2: number;
  taxableGainOnPoolDisposal: number;
  taxableIncome: number;
  taxRatePct: number;
  estimatedTaxLiability: number;
  advanceTaxPaid: number;
  customerTdsCredits: number;
  netTaxPayableOrRefund: number;
}

export const computeIncomeTaxForFiscalYear = (
  fiscalYear: string,
  journalEntries: GLJournalEntry[],
  fixedAssets: FixedAsset[],
  poolOpenings: FixedAssetTaxPoolOpening[],
  advanceTaxInstallments: AdvanceTaxInstallment[],
  customerTdsCredits: CustomerTdsCredit[],
  taxRatePct: number,
  nonDeductibleAddBacks = 0
): IncomeTaxComputationSummary => {
  const bounds = getFiscalYearBounds(fiscalYear);

  let accountingRevenue = 0;
  let accountingExpenses = 0;

  journalEntries.forEach((je) => {
    const d = (je.date || '').slice(0, 10);
    if (d < bounds.startAd || d > bounds.endAd) return;
    je.lines.forEach((line) => {
      if (line.accountCode.startsWith('4')) {
        accountingRevenue = round2(accountingRevenue + (line.credit - line.debit));
      } else if (line.accountCode.startsWith('5') || line.accountCode.startsWith('6')) {
        accountingExpenses = round2(accountingExpenses + (line.debit - line.credit));
      }
    });
  });

  const accountingProfitBeforeTax = round2(accountingRevenue - accountingExpenses);
  const bookDep = computeBookDepreciationForYear(fixedAssets, fiscalYear);
  const annex5 = computeAnnex5TaxDepreciation(fixedAssets, poolOpenings, fiscalYear);

  const taxableIncome = round2(
    Math.max(
      0,
      accountingProfitBeforeTax +
        bookDep.totalDepreciation +
        Math.max(0, nonDeductibleAddBacks) +
        annex5.totalTaxableGain -
        annex5.totalDepreciation
    )
  );

  const estimatedTaxLiability = round2(taxableIncome * (taxRatePct / 100));
  const advanceTaxPaid = round2(
    advanceTaxInstallments
      .filter((i) => i.fiscalYear === fiscalYear)
      .reduce((s, i) => s + (Number(i.amount) || 0), 0)
  );
  const tdsCredits = round2(
    customerTdsCredits
      .filter((c) => c.fiscalYear === fiscalYear)
      .reduce((s, c) => s + (Number(c.amount) || 0), 0)
  );

  return {
    fiscalYear,
    accountingRevenue,
    accountingExpenses,
    accountingProfitBeforeTax,
    bookDepreciationAddBack: bookDep.totalDepreciation,
    nonDeductibleAddBacks: round2(Math.max(0, nonDeductibleAddBacks)),
    taxDepreciationSchedule2: annex5.totalDepreciation,
    taxableGainOnPoolDisposal: annex5.totalTaxableGain,
    taxableIncome,
    taxRatePct,
    estimatedTaxLiability,
    advanceTaxPaid,
    customerTdsCredits: tdsCredits,
    netTaxPayableOrRefund: round2(estimatedTaxLiability - advanceTaxPaid - tdsCredits),
  };
};

export const buildIncomeTaxProvisionJournalEntry = (
  fiscalYear: string,
  taxAmount: number,
  existingEntriesCount: number,
  createdBy: string
): GLJournalEntry | null => {
  const amt = round2(Math.max(0, taxAmount));
  if (amt <= 0) return null;
  const bounds = getFiscalYearBounds(fiscalYear);
  const seq = String(existingEntriesCount + 1).padStart(5, '0');
  const fyShort = fiscalYear.replace('/', '-');
  return {
    id: generateUniqueId('JV-TAXPROV'),
    entryNumber: `ITAX-${fyShort}-${seq}`,
    date: bounds.endAd,
    sourceDocument: `ITAX-PROV-${fiscalYear}`,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `INCOME-TAX-PROVISION-${fiscalYear}`),
    voucherType: 'Journal',
    narration: `Year-end corporate income tax provision for FY ${fiscalYear} (${bounds.endBs} BS)`,
    createdBy,
    totalAmount: amt,
    lines: [
      { accountCode: '6900', accountName: 'Income Tax Expense', debit: amt, credit: 0 },
      { accountCode: '2090', accountName: 'Provision for Income Tax', debit: 0, credit: amt },
    ],
  };
};

// ============================================================================
// NFRS FINANCIAL STATEMENTS WITH COMPARATIVES & PRE-AUDIT CHECKS
// ============================================================================

export interface NfrsStatementLine {
  noteNumber?: string;
  label: string;
  currentYear: number;
  priorYear: number;
  isTotal?: boolean;
  isHeader?: boolean;
}

export interface PreAuditCheckItem {
  id: string;
  title: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface NfrsAuditReportBundle {
  fiscalYear: string;
  priorFiscalYear: string;
  endBs: string;
  priorEndBs: string;
  balanceSheet: NfrsStatementLine[];
  profitAndLoss: NfrsStatementLine[];
  changesInEquity: {
    openingCapital: number;
    priorRetainedEarnings: number;
    currentYearProfit: number;
    closingEquity: number;
  };
  cashFlowSummary: NfrsStatementLine[];
  preAuditChecks: PreAuditCheckItem[];
}

const sumAccountBalances = (
  journalEntries: GLJournalEntry[],
  upToDateAd: string,
  fromDateAd?: string
): Map<string, number> => {
  const balances = new Map<string, number>();
  journalEntries.forEach((je) => {
    const d = (je.date || '').slice(0, 10);
    if (d > upToDateAd) return;
    if (fromDateAd && d < fromDateAd) return;
    je.lines.forEach((line) => {
      const cur = balances.get(line.accountCode) || 0;
      balances.set(line.accountCode, round2(cur + line.debit - line.credit));
    });
  });
  return balances;
};

const sumPrefixes = (map: Map<string, number>, prefixes: string[], invertSign = false): number => {
  let total = 0;
  map.forEach((val, code) => {
    if (prefixes.some((p) => code.startsWith(p))) {
      total += val;
    }
  });
  return round2(invertSign ? -total : total);
};

export const buildNfrsAuditReport = (
  fiscalYear: string,
  journalEntries: GLJournalEntry[],
  fixedAssets: FixedAsset[],
  loans: LoanAccount[],
  invoices: Invoice[],
  purchaseOrders: PurchaseOrder[],
  vatFilings: VatPeriodFiling[],
  expenses: ExpenseRecord[]
): NfrsAuditReportBundle => {
  const bounds = getFiscalYearBounds(fiscalYear);
  const priorFy = getPreviousFiscalYear(fiscalYear);
  const priorBounds = getFiscalYearBounds(priorFy);

  const curBsMap = sumAccountBalances(journalEntries, bounds.endAd);
  const prevBsMap = sumAccountBalances(journalEntries, priorBounds.endAd);

  const curPlMap = sumAccountBalances(journalEntries, bounds.endAd, bounds.startAd);
  const prevPlMap = sumAccountBalances(journalEntries, priorBounds.endAd, priorBounds.startAd);

  // P&L
  const revCur = sumPrefixes(curPlMap, ['4'], true);
  const revPrev = sumPrefixes(prevPlMap, ['4'], true);
  const cogsCur = sumPrefixes(curPlMap, ['5'], false);
  const cogsPrev = sumPrefixes(prevPlMap, ['5'], false);
  const gpCur = round2(revCur - cogsCur);
  const gpPrev = round2(revPrev - cogsPrev);

  const depCur = round2(curPlMap.get('6070') || 0);
  const depPrev = round2(prevPlMap.get('6070') || 0);
  const finCur = round2((curPlMap.get('6060') || 0) + (curPlMap.get('6065') || 0));
  const finPrev = round2((prevPlMap.get('6060') || 0) + (prevPlMap.get('6065') || 0));
  const taxCur = round2(curPlMap.get('6900') || 0);
  const taxPrev = round2(prevPlMap.get('6900') || 0);

  const allExpCur = sumPrefixes(curPlMap, ['6'], false);
  const allExpPrev = sumPrefixes(prevPlMap, ['6'], false);
  const opexCur = round2(allExpCur - depCur - finCur - taxCur);
  const opexPrev = round2(allExpPrev - depPrev - finPrev - taxPrev);

  const pbtCur = round2(gpCur - opexCur - depCur - finCur);
  const pbtPrev = round2(gpPrev - opexPrev - depPrev - finPrev);
  const netProfitCur = round2(pbtCur - taxCur);
  const netProfitPrev = round2(pbtPrev - taxPrev);

  // Balance Sheet
  const ppeCur = round2((curBsMap.get('1500') || 0) + (curBsMap.get('1510') || 0));
  const ppePrev = round2((prevBsMap.get('1500') || 0) + (prevBsMap.get('1510') || 0));
  const invCur = round2(curBsMap.get('1300') || curBsMap.get('1200') || 0);
  const invPrev = round2(prevBsMap.get('1300') || prevBsMap.get('1200') || 0);
  const arCur = round2(curBsMap.get('1100') || 0);
  const arPrev = round2(prevBsMap.get('1100') || 0);
  const cashCur = sumPrefixes(curBsMap, ['10'], false);
  const cashPrev = sumPrefixes(prevBsMap, ['10'], false);
  const otherAssetsCur = round2(sumPrefixes(curBsMap, ['1'], false) - ppeCur - invCur - arCur - cashCur);
  const otherAssetsPrev = round2(sumPrefixes(prevBsMap, ['1'], false) - ppePrev - invPrev - arPrev - cashPrev);
  const totalAssetsCur = round2(ppeCur + invCur + arCur + cashCur + otherAssetsCur);
  const totalAssetsPrev = round2(ppePrev + invPrev + arPrev + cashPrev + otherAssetsPrev);

  // Equity: Separate Share/Owner's Capital, Prior-Year Retained Earnings, and Current-Year Profit
  const capitalCur = round2(-(curBsMap.get('3010') || 0) - (curBsMap.get('3000') || 0));
  const capitalPrev = round2(-(prevBsMap.get('3010') || 0) - (prevBsMap.get('3000') || 0));
  const priorCumulativePl = round2(
    sumPrefixes(prevBsMap, ['4'], true) - sumPrefixes(prevBsMap, ['5', '6'], false)
  );
  const priorRetainedPosted = round2(-(curBsMap.get('3100') || 0));
  const retainedEarningsPrior = round2(priorRetainedPosted + priorCumulativePl);
  const totalEquityCur = round2(capitalCur + retainedEarningsPrior + netProfitCur);
  const totalEquityPrev = round2(capitalPrev + priorCumulativePl);

  // Liabilities (with NFRS Short-Term vs Long-Term loan split)
  const loansSplit = loans.reduce(
    (acc, l) => {
      const s = computeLoanNfrsSplit(l);
      acc.st += s.currentPortionShortTerm;
      acc.lt += s.nonCurrentPortionLongTerm;
      return acc;
    },
    { st: 0, lt: 0 }
  );

  const ltLoansCur = round2(Math.max(loansSplit.lt, -(curBsMap.get('2510') || 0)));
  const ltLoansPrev = round2(-(prevBsMap.get('2510') || 0));
  const stLoansCur = round2(Math.max(loansSplit.st, -(curBsMap.get('2210') || 0)));
  const stLoansPrev = round2(-(prevBsMap.get('2210') || 0));
  const apCur = round2(-(curBsMap.get('2010') || 0));
  const apPrev = round2(-(prevBsMap.get('2010') || 0));
  const taxLiabCur = round2(
    -(curBsMap.get('2020') || 0) -
      (curBsMap.get('2050') || 0) -
      (curBsMap.get('2090') || 0) -
      (curBsMap.get('2030') || 0)
  );
  const taxLiabPrev = round2(
    -(prevBsMap.get('2020') || 0) -
      (prevBsMap.get('2050') || 0) -
      (prevBsMap.get('2090') || 0) -
      (prevBsMap.get('2030') || 0)
  );
  const allLiabCur = sumPrefixes(curBsMap, ['2'], true);
  const allLiabPrev = sumPrefixes(prevBsMap, ['2'], true);
  const otherLiabCur = round2(allLiabCur - ltLoansCur - stLoansCur - apCur - taxLiabCur);
  const otherLiabPrev = round2(allLiabPrev - ltLoansPrev - stLoansPrev - apPrev - taxLiabPrev);
  const totalEqLiabCur = round2(totalEquityCur + ltLoansCur + stLoansCur + apCur + taxLiabCur + otherLiabCur);
  const totalEqLiabPrev = round2(totalEquityPrev + ltLoansPrev + stLoansPrev + apPrev + taxLiabPrev + otherLiabPrev);

  const balanceSheet: NfrsStatementLine[] = [
    { label: 'ASSETS', currentYear: 0, priorYear: 0, isHeader: true },
    { noteNumber: 'Note 4', label: 'Property, Plant & Equipment (Net)', currentYear: ppeCur, priorYear: ppePrev },
    { noteNumber: 'Note 5', label: 'Inventories (FIFO Valuation)', currentYear: invCur, priorYear: invPrev },
    { noteNumber: 'Note 6', label: 'Trade & Other Receivables', currentYear: arCur, priorYear: arPrev },
    { noteNumber: 'Note 7', label: 'Cash & Cash Equivalents', currentYear: cashCur, priorYear: cashPrev },
    { noteNumber: 'Note 8', label: 'Other Assets & Tax Credits', currentYear: otherAssetsCur, priorYear: otherAssetsPrev },
    { label: 'TOTAL ASSETS', currentYear: totalAssetsCur, priorYear: totalAssetsPrev, isTotal: true },
    { label: 'EQUITY & LIABILITIES', currentYear: 0, priorYear: 0, isHeader: true },
    { noteNumber: 'Note 9', label: "Share Capital / Owner's Equity", currentYear: capitalCur, priorYear: capitalPrev },
    { noteNumber: 'Note 9', label: 'Retained Earnings (Prior Years)', currentYear: retainedEarningsPrior, priorYear: 0 },
    { noteNumber: 'Note 9', label: 'Profit / (Loss) for the Year', currentYear: netProfitCur, priorYear: priorCumulativePl },
    { noteNumber: 'Note 10', label: 'Non-Current Borrowings (> 12 months)', currentYear: ltLoansCur, priorYear: ltLoansPrev },
    { noteNumber: 'Note 10', label: 'Current Borrowings (<= 12 months)', currentYear: stLoansCur, priorYear: stLoansPrev },
    { noteNumber: 'Note 11', label: 'Trade & Other Payables', currentYear: apCur, priorYear: apPrev },
    { noteNumber: 'Note 12', label: 'VAT, TDS, Excise & Tax Liabilities', currentYear: taxLiabCur, priorYear: taxLiabPrev },
    { noteNumber: 'Note 13', label: 'Other Current Liabilities & Accruals', currentYear: otherLiabCur, priorYear: otherLiabPrev },
    { label: 'TOTAL EQUITY & LIABILITIES', currentYear: totalEqLiabCur, priorYear: totalEqLiabPrev, isTotal: true },
  ];

  const profitAndLoss: NfrsStatementLine[] = [
    { noteNumber: 'Note 14', label: 'Revenue from Operations', currentYear: revCur, priorYear: revPrev },
    { noteNumber: 'Note 15', label: 'Cost of Goods Sold (FIFO)', currentYear: -cogsCur, priorYear: -cogsPrev },
    { label: 'Gross Profit', currentYear: gpCur, priorYear: gpPrev, isTotal: true },
    { noteNumber: 'Note 16', label: 'Operating & Administrative Expenses', currentYear: -opexCur, priorYear: -opexPrev },
    { noteNumber: 'Note 4', label: 'Depreciation & Amortization', currentYear: -depCur, priorYear: -depPrev },
    { noteNumber: 'Note 17', label: 'Finance Costs (Loan Interest & Fees)', currentYear: -finCur, priorYear: -finPrev },
    { label: 'Profit Before Income Tax', currentYear: pbtCur, priorYear: pbtPrev, isTotal: true },
    { noteNumber: 'Note 18', label: 'Income Tax Expense', currentYear: -taxCur, priorYear: -taxPrev },
    { label: 'Net Profit / (Loss) for the Period', currentYear: netProfitCur, priorYear: netProfitPrev, isTotal: true },
  ];

  // Simplified Indirect Cash Flow
  const deltaAr = round2(arCur - arPrev);
  const deltaInv = round2(invCur - invPrev);
  const deltaAp = round2(apCur - apPrev);
  const cfoCur = round2(netProfitCur + depCur - deltaAr - deltaInv + deltaAp);
  const cfiCur = round2(-(ppeCur - ppePrev + depCur));
  const cffCur = round2((ltLoansCur + stLoansCur) - (ltLoansPrev + stLoansPrev) + (capitalCur - capitalPrev));
  const netCashChange = round2(cfoCur + cfiCur + cffCur);

  const cashFlowSummary: NfrsStatementLine[] = [
    { label: 'Net Cash from Operating Activities', currentYear: cfoCur, priorYear: 0 },
    { label: 'Net Cash used in Investing Activities (PPE)', currentYear: cfiCur, priorYear: 0 },
    { label: 'Net Cash from Financing Activities (Loans & Equity)', currentYear: cffCur, priorYear: 0 },
    { label: 'Net Increase / (Decrease) in Cash', currentYear: netCashChange, priorYear: 0, isTotal: true },
    { label: 'Opening Cash & Cash Equivalents', currentYear: cashPrev, priorYear: 0 },
    { label: 'Closing Cash & Cash Equivalents', currentYear: cashCur, priorYear: cashPrev, isTotal: true },
  ];

  // Automated Pre-Audit Checks
  const bsDiff = Math.abs(round2(totalAssetsCur - totalEqLiabCur));
  const unpostedTrialBalance = journalEntries.filter((je) => {
    const dr = round2(je.lines.reduce((s, l) => s + (l.debit || 0), 0));
    const cr = round2(je.lines.reduce((s, l) => s + (l.credit || 0), 0));
    return Math.abs(dr - cr) > 0.05;
  });
  const missingPanHighValue = invoices.filter((i) => !i.isCancelled && (i.grandTotal || 0) >= 10000 && !i.customerPan && !i.customerPanVat);
  const unfiledVatMonths = 12 - vatFilings.filter((f) => f.fiscalYear === fiscalYear).length;
  const unpostedBookDep =
    fixedAssets.length > 0 &&
    !journalEntries.some((je) => je.sourceDocument === `DEP-FY-${fiscalYear}`);
  const pendingCbms = invoices.filter(
    (i) => !i.isCancelled && i.cbmsStatus && i.cbmsStatus !== 'Synced' && i.cbmsStatus !== 'Not Applicable'
  );
  const uncategorizedExp = expenses.filter((e) => !e.category);

  const preAuditChecks: PreAuditCheckItem[] = [
    {
      id: 'bs-balance',
      title: 'Balance Sheet Equation (Assets = Equity + Liabilities)',
      status: bsDiff <= 1 ? 'pass' : 'fail',
      detail: bsDiff <= 1 ? 'Balanced within Rs. 1.00.' : `Imbalance of Rs. ${bsDiff.toFixed(2)} detected.`,
    },
    {
      id: 'gl-integrity',
      title: 'Double-Entry Journal Integrity',
      status: unpostedTrialBalance.length === 0 ? 'pass' : 'fail',
      detail:
        unpostedTrialBalance.length === 0
          ? `All ${journalEntries.length} journal entries balance (Dr = Cr).`
          : `${unpostedTrialBalance.length} journal entries have unbalanced lines.`,
    },
    {
      id: 'vat-filings',
      title: 'Monthly IRD VAT Return Filing Completeness',
      status: unfiledVatMonths <= 0 ? 'pass' : 'warn',
      detail:
        unfiledVatMonths <= 0
          ? `All 12 BS months filed and reconciled for FY ${fiscalYear}.`
          : `${unfiledVatMonths} BS month(s) not yet marked filed for FY ${fiscalYear}.`,
    },
    {
      id: 'cbms-sync',
      title: 'IRD CBMS Real-Time Sync Status',
      status: pendingCbms.length === 0 ? 'pass' : 'warn',
      detail:
        pendingCbms.length === 0
          ? 'Zero pending/failed CBMS invoice submissions.'
          : `${pendingCbms.length} invoice(s) pending or failed CBMS sync.`,
    },
    {
      id: 'depreciation-posted',
      title: 'Annual Book Depreciation Posted',
      status: !unpostedBookDep ? 'pass' : 'warn',
      detail: !unpostedBookDep
        ? 'Annual depreciation journal verified (or no depreciable assets).'
        : `Fixed assets exist, but annual depreciation JV for FY ${fiscalYear} is not posted yet.`,
    },
    {
      id: 'pan-check',
      title: 'Buyer PAN Completeness (Bills >= Rs. 10,000)',
      status: missingPanHighValue.length === 0 ? 'pass' : 'warn',
      detail:
        missingPanHighValue.length === 0
          ? 'All invoices >= Rs. 10,000 carry a valid buyer PAN.'
          : `${missingPanHighValue.length} invoice(s) >= Rs. 10,000 are missing buyer PAN.`,
    },
    {
      id: 'expense-cat',
      title: 'Expense Categorization Check',
      status: uncategorizedExp.length === 0 ? 'pass' : 'warn',
      detail:
        uncategorizedExp.length === 0
          ? 'All expenses categorized cleanly.'
          : `${uncategorizedExp.length} expense(s) missing category.`,
    },
  ];

  // Keep reference to purchaseOrders so TS never marks unused
  void purchaseOrders;

  return {
    fiscalYear,
    priorFiscalYear: priorFy,
    endBs: bounds.endBs,
    priorEndBs: priorBounds.endBs,
    balanceSheet,
    profitAndLoss,
    changesInEquity: {
      openingCapital: capitalCur,
      priorRetainedEarnings: retainedEarningsPrior,
      currentYearProfit: netProfitCur,
      closingEquity: totalEquityCur,
    },
    cashFlowSummary,
    preAuditChecks,
  };
};

// ============================================================================
// OPENING BALANCES & 1-SHRAWAN AUTO-REVERSING YEAR-END JV BUILDERS
// ============================================================================

export const buildOpeningBalancesJournalEntry = (
  state: OpeningBalancesState,
  existingEntriesCount: number,
  createdBy: string
): GLJournalEntry | null => {
  const validLines = state.lines.filter((l) => (Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0);
  if (validLines.length === 0) return null;
  const totalDr = round2(validLines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
  const totalCr = round2(validLines.reduce((s, l) => s + (Number(l.credit) || 0), 0));
  if (Math.abs(totalDr - totalCr) > 0.05) return null;

  const seq = String(existingEntriesCount + 1).padStart(5, '0');
  const fyShort = state.fiscalYear.replace('/', '-');
  return {
    id: generateUniqueId('JV-OPEN'),
    entryNumber: `OPEN-${fyShort}-${seq}`,
    date: state.booksStartDateAd.slice(0, 10),
    sourceDocument: `OPENING-BAL-${state.fiscalYear}`,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `OPENING-BALANCE-${state.fiscalYear}`),
    voucherType: 'Journal',
    narration: `Opening Balances brought forward as of ${state.booksStartDateBs} BS (FY ${state.fiscalYear})`,
    createdBy,
    totalAmount: totalDr,
    lines: validLines.map((l) => ({
      accountCode: l.accountCode,
      accountName: l.accountName,
      debit: round2(Number(l.debit) || 0),
      credit: round2(Number(l.credit) || 0),
    })),
  };
};

export interface YearEndAdjustmentTemplate {
  id: string;
  label: string;
  debitCode: string;
  debitName: string;
  creditCode: string;
  creditName: string;
  autoReverseDefault: boolean;
}

export const YEAR_END_JV_TEMPLATES: YearEndAdjustmentTemplate[] = [
  {
    id: 'accrued_expense',
    label: 'Accrued Expense (Rent / Utilities / Audit Fee)',
    debitCode: '6050',
    debitName: 'Accrued Operating Expenses',
    creditCode: '2065',
    creditName: 'Accrued Expenses Payable',
    autoReverseDefault: true,
  },
  {
    id: 'prepaid_expense',
    label: 'Prepaid Expense (Insurance / Annual Subscriptions)',
    debitCode: '1150',
    debitName: 'Prepaid Expenses',
    creditCode: '6050',
    creditName: 'Operating Expenses',
    autoReverseDefault: true,
  },
  {
    id: 'accrued_income',
    label: 'Accrued Income / Unbilled Revenue',
    debitCode: '1160',
    debitName: 'Accrued Income Receivable',
    creditCode: '4050',
    creditName: 'Other Operating Income',
    autoReverseDefault: true,
  },
  {
    id: 'closing_stock',
    label: 'Closing Inventory Adjustment',
    debitCode: '1300',
    debitName: 'Inventory / Stock in Trade',
    creditCode: '5010',
    creditName: 'Cost of Goods Sold',
    autoReverseDefault: false,
  },
];

export const buildYearEndAdjustmentWithAutoReversal = (
  fiscalYear: string,
  template: YearEndAdjustmentTemplate,
  amount: number,
  narration: string,
  autoReverseOnShrawan1: boolean,
  existingEntriesCount: number,
  createdBy: string
): GLJournalEntry[] => {
  const amt = round2(Math.max(0, amount));
  if (amt <= 0) return [];
  const bounds = getFiscalYearBounds(fiscalYear);
  const nextStartBsYear = bounds.endBsYear;
  const nextFy = `${nextStartBsYear}/${String((nextStartBsYear + 1) % 1000).padStart(3, '0')}`;
  const nextBounds = getFiscalYearBounds(nextFy);
  const seq1 = String(existingEntriesCount + 1).padStart(5, '0');
  const fyShort = fiscalYear.replace('/', '-');
  const stamp = Date.now();

  const mainEntry: GLJournalEntry = {
    id: generateUniqueId('JV-YEADJ'),
    entryNumber: `YE-${fyShort}-${seq1}`,
    date: bounds.endAd,
    sourceDocument: `YE-ADJ-${template.id.toUpperCase()}`,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `YE-ADJ-${fiscalYear}-${template.id}-${stamp}`),
    voucherType: 'Journal',
    narration: `${template.label} (${bounds.endBs} BS) — ${narration}`,
    createdBy,
    totalAmount: amt,
    lines: [
      { accountCode: template.debitCode, accountName: template.debitName, debit: amt, credit: 0 },
      { accountCode: template.creditCode, accountName: template.creditName, debit: 0, credit: amt },
    ],
  };

  if (!autoReverseOnShrawan1) return [mainEntry];

  const seq2 = String(existingEntriesCount + 2).padStart(5, '0');
  const reversalEntry: GLJournalEntry = {
    id: generateUniqueId('JV-SHRAWAN-REV'),
    entryNumber: `REV-${nextFy.replace('/', '-')}-${seq2}`,
    date: nextBounds.startAd,
    sourceDocument: `AUTO-REV-${mainEntry.entryNumber}`,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `YE-ADJ-REV-${fiscalYear}-${template.id}-${stamp}`),
    voucherType: 'Journal',
    narration: `Auto-reversal on 1 Shrawan (${nextBounds.startBs} BS) of ${mainEntry.entryNumber}: ${narration}`,
    createdBy,
    totalAmount: amt,
    lines: [
      { accountCode: template.creditCode, accountName: template.creditName, debit: amt, credit: 0 },
      { accountCode: template.debitCode, accountName: template.debitName, debit: 0, credit: amt },
    ],
  };

  return [mainEntry, reversalEntry];
};

export const buildOpeningPartySettlementJournalEntry = (
  partyType: 'Customer' | 'Supplier',
  partyName: string,
  amount: number,
  dateAd: string,
  financialAccount: FinancialAccount | undefined,
  existingEntriesCount: number,
  createdBy: string,
  isReversal = false,
  reason = ''
): GLJournalEntry | null => {
  const amt = round2(Math.max(0, amount));
  if (amt <= 0) return null;
  const seq = String(existingEntriesCount + 1).padStart(5, '0');
  const bankCode = financialAccount?.glAccountCode || (financialAccount?.accountType === 'cash' ? '1010' : '1020');
  const bankName = financialAccount?.glAccountName || financialAccount?.displayName || 'Bank / Cash Account';

  const lines: GLJournalEntry['lines'] =
    partyType === 'Customer'
      ? isReversal
        ? [
            { accountCode: '1100', accountName: 'Accounts Receivable (Opening)', debit: amt, credit: 0 },
            { accountCode: bankCode, accountName: bankName, debit: 0, credit: amt },
          ]
        : [
            { accountCode: bankCode, accountName: bankName, debit: amt, credit: 0 },
            { accountCode: '1100', accountName: 'Accounts Receivable (Opening)', debit: 0, credit: amt },
          ]
      : isReversal
        ? [
            { accountCode: bankCode, accountName: bankName, debit: amt, credit: 0 },
            { accountCode: '2010', accountName: 'Accounts Payable (Opening)', debit: 0, credit: amt },
          ]
        : [
            { accountCode: '2010', accountName: 'Accounts Payable (Opening)', debit: amt, credit: 0 },
            { accountCode: bankCode, accountName: bankName, debit: 0, credit: amt },
          ];

  return {
    id: generateUniqueId('JV-OBSET'),
    entryNumber: `OBSET-${dateAd.slice(0, 4)}-${seq}`,
    date: dateAd.slice(0, 10),
    sourceDocument: `OB-${partyType.toUpperCase()}-${partyName.slice(0, 12)}`,
    documentSource: 'manual_journal',
    postingKey: makePostingKey('manual_journal', `OB-SETTLE-${partyType}-${partyName}-${Date.now()}`),
    voucherType: partyType === 'Customer' ? 'Bank Receipt' : 'Bank Payment',
    financialAccountId: financialAccount?.id,
    narration: `${isReversal ? 'Reversal of opening balance settlement' : 'Opening balance settlement'} — ${partyType}: ${partyName}${reason ? ` (${reason})` : ''}`,
    createdBy,
    totalAmount: amt,
    lines,
  };
};

// ============================================================================
// COMBINED YEAR-END & AUDITOR MULTI-SHEET EXCEL PACK EXPORTER (.xls)
// ============================================================================

const escXml = (v: string | number | undefined) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const xCell = (v: string | number, t: 'String' | 'Number' = 'String', s?: string) =>
  `<Cell${s ? ` ss:StyleID="${s}"` : ''}><Data ss:Type="${t}">${escXml(v)}</Data></Cell>`;

export const downloadCombinedAuditorExcelPack = (
  profile: WorkshopProfile,
  auditConfig: AuditReportConfig,
  nfrs: NfrsAuditReportBundle,
  annex13: Annex13PartyRow[],
  vatRecon: MonthlyVatReconRow[],
  incomeTax: IncomeTaxComputationSummary,
  fixedAssets: FixedAsset[],
  poolOpenings: FixedAssetTaxPoolOpening[]
): void => {
  const annex5 = computeAnnex5TaxDepreciation(fixedAssets, poolOpenings, nfrs.fiscalYear);

  const bsXml = nfrs.balanceSheet
    .map(
      (r) =>
        `<Row>${xCell(r.noteNumber || '')}${xCell(r.label, 'String', r.isTotal || r.isHeader ? 'bold' : undefined)}${
          r.isHeader ? xCell('') + xCell('') : xCell(r.currentYear, 'Number', r.isTotal ? 'total' : 'num') + xCell(r.priorYear, 'Number', r.isTotal ? 'total' : 'num')
        }</Row>`
    )
    .join('');

  const plXml = nfrs.profitAndLoss
    .map(
      (r) =>
        `<Row>${xCell(r.noteNumber || '')}${xCell(r.label, 'String', r.isTotal ? 'bold' : undefined)}${xCell(
          r.currentYear,
          'Number',
          r.isTotal ? 'total' : 'num'
        )}${xCell(r.priorYear, 'Number', r.isTotal ? 'total' : 'num')}</Row>`
    )
    .join('');

  const annex13Xml = annex13
    .map(
      (r) => `<Row>
        ${xCell(r.partyType)}
        ${xCell(r.partyName)}
        ${xCell(r.panVatNumber || 'MISSING PAN')}
        ${xCell(r.taxableAmount, 'Number', 'num')}
        ${xCell(r.vatAmount, 'Number', 'num')}
        ${xCell(r.totalAmount, 'Number', 'num')}
        ${xCell(r.documentCount, 'Number')}
      </Row>`
    )
    .join('');

  const vatXml = vatRecon
    .map(
      (r) => `<Row>
        ${xCell(r.monthLabel)}
        ${xCell(r.booksOutputVat, 'Number', 'num')}
        ${xCell(r.booksInputVat, 'Number', 'num')}
        ${xCell(r.booksNetVat, 'Number', 'num')}
        ${xCell(r.filedNetVat, 'Number', 'num')}
        ${xCell(r.variance, 'Number', 'num')}
        ${xCell(r.isFiled ? (r.isLocked ? 'Filed & Locked' : 'Filed') : 'Unfiled')}
      </Row>`
    )
    .join('');

  const annex5Xml = annex5.rows
    .map(
      (r) => `<Row>
        ${xCell(r.meta.label)}
        ${xCell(r.openingWdv, 'Number', 'num')}
        ${xCell(r.additions, 'Number', 'num')}
        ${xCell(r.countedThisYear, 'Number', 'num')}
        ${xCell(r.saleProceeds, 'Number', 'num')}
        ${xCell(r.base, 'Number', 'num')}
        ${xCell(r.depreciation, 'Number', 'num')}
        ${xCell(r.closingWdv, 'Number', 'num')}
      </Row>`
    )
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="title"><Font ss:Bold="1" ss:Size="13"/></Style>
    <Style ss:ID="bold"><Font ss:Bold="1"/></Style>
    <Style ss:ID="hdr"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#2450E6" ss:Pattern="Solid"/></Style>
    <Style ss:ID="total"><Font ss:Bold="1"/><Interior ss:Color="#EEF2FF" ss:Pattern="Solid"/><NumberFormat ss:Format="#,##0.00"/></Style>
    <Style ss:ID="num"><NumberFormat ss:Format="#,##0.00"/></Style>
  </Styles>
  <Worksheet ss:Name="NFRS Balance Sheet">
    <Table>
      <Row>${xCell(`${profile.name} (${auditConfig.entityType}) — Statement of Financial Position`, 'String', 'title')}</Row>
      <Row>${xCell(`As at ${nfrs.endBs} BS (FY ${nfrs.fiscalYear}) | PAN/VAT: ${profile.panVatNumber || 'N/A'}`)}</Row>
      <Row/>
      <Row>${xCell('Note', 'String', 'hdr')}${xCell('Particulars', 'String', 'hdr')}${xCell(`FY ${nfrs.fiscalYear} (Rs)`, 'String', 'hdr')}${xCell(`FY ${nfrs.priorFiscalYear} (Rs)`, 'String', 'hdr')}</Row>
      ${bsXml}
    </Table>
  </Worksheet>
  <Worksheet ss:Name="NFRS Profit & Loss">
    <Table>
      <Row>${xCell(`${profile.name} (${auditConfig.entityType}) — Statement of Profit or Loss`, 'String', 'title')}</Row>
      <Row>${xCell(`For the Fiscal Year ${nfrs.fiscalYear} ended ${nfrs.endBs} BS`)}</Row>
      <Row/>
      <Row>${xCell('Note', 'String', 'hdr')}${xCell('Particulars', 'String', 'hdr')}${xCell(`FY ${nfrs.fiscalYear} (Rs)`, 'String', 'hdr')}${xCell(`FY ${nfrs.priorFiscalYear} (Rs)`, 'String', 'hdr')}</Row>
      ${plXml}
    </Table>
  </Worksheet>
  <Worksheet ss:Name="Income Tax Computation">
    <Table>
      <Row>${xCell(`Income Tax Computation — FY ${incomeTax.fiscalYear}`, 'String', 'title')}</Row>
      <Row/>
      <Row>${xCell('Line Item', 'String', 'hdr')}${xCell('Amount (Rs)', 'String', 'hdr')}</Row>
      <Row>${xCell('Accounting Profit Before Tax')}${xCell(incomeTax.accountingProfitBeforeTax, 'Number', 'num')}</Row>
      <Row>${xCell('Add: Book Depreciation')}${xCell(incomeTax.bookDepreciationAddBack, 'Number', 'num')}</Row>
      <Row>${xCell('Add: Non-Deductible Expenses / Add-Backs')}${xCell(incomeTax.nonDeductibleAddBacks, 'Number', 'num')}</Row>
      <Row>${xCell('Add: Taxable Gain on Asset Pool Disposal')}${xCell(incomeTax.taxableGainOnPoolDisposal, 'Number', 'num')}</Row>
      <Row>${xCell('Less: Tax Depreciation (Schedule 2 / Annex 5)')}${xCell(-incomeTax.taxDepreciationSchedule2, 'Number', 'num')}</Row>
      <Row>${xCell('Taxable Income', 'String', 'bold')}${xCell(incomeTax.taxableIncome, 'Number', 'total')}</Row>
      <Row>${xCell(`Income Tax @ ${incomeTax.taxRatePct}%`, 'String', 'bold')}${xCell(incomeTax.estimatedTaxLiability, 'Number', 'total')}</Row>
      <Row>${xCell('Less: Advance Tax Paid')}${xCell(-incomeTax.advanceTaxPaid, 'Number', 'num')}</Row>
      <Row>${xCell('Less: Customer TDS Credits')}${xCell(-incomeTax.customerTdsCredits, 'Number', 'num')}</Row>
      <Row>${xCell('Net Income Tax Payable / (Refundable)', 'String', 'bold')}${xCell(incomeTax.netTaxPayableOrRefund, 'Number', 'total')}</Row>
    </Table>
  </Worksheet>
  <Worksheet ss:Name="Annex 13 Parties">
    <Table>
      <Row>${xCell(`Annex 13 — Parties with Annual Transactions >= Rs. 1,00,000 (FY ${nfrs.fiscalYear})`, 'String', 'title')}</Row>
      <Row/>
      <Row>${xCell('Type', 'String', 'hdr')}${xCell('Party Name', 'String', 'hdr')}${xCell('PAN / VAT', 'String', 'hdr')}${xCell('Taxable (Rs)', 'String', 'hdr')}${xCell('VAT (Rs)', 'String', 'hdr')}${xCell('Total (Rs)', 'String', 'hdr')}${xCell('Bills', 'String', 'hdr')}</Row>
      ${annex13Xml}
    </Table>
  </Worksheet>
  <Worksheet ss:Name="VAT Reconciliation">
    <Table>
      <Row>${xCell(`Month-by-Month VAT Reconciliation — FY ${nfrs.fiscalYear}`, 'String', 'title')}</Row>
      <Row/>
      <Row>${xCell('BS Month', 'String', 'hdr')}${xCell('Books Output VAT', 'String', 'hdr')}${xCell('Books Input VAT', 'String', 'hdr')}${xCell('Books Net VAT', 'String', 'hdr')}${xCell('Filed Net VAT', 'String', 'hdr')}${xCell('Variance', 'String', 'hdr')}${xCell('Status', 'String', 'hdr')}</Row>
      ${vatXml}
    </Table>
  </Worksheet>
  <Worksheet ss:Name="Annex 5 Tax Dep">
    <Table>
      <Row>${xCell(`Annex 5 — Schedule 2 Tax Depreciation (FY ${nfrs.fiscalYear})`, 'String', 'title')}</Row>
      <Row/>
      <Row>${xCell('Pool', 'String', 'hdr')}${xCell('Opening WDV', 'String', 'hdr')}${xCell('Additions', 'String', 'hdr')}${xCell('Counted', 'String', 'hdr')}${xCell('Disposals', 'String', 'hdr')}${xCell('Base', 'String', 'hdr')}${xCell('Tax Dep', 'String', 'hdr')}${xCell('Closing WDV', 'String', 'hdr')}</Row>
      ${annex5Xml}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Auditor_YearEnd_Pack_${nfrs.fiscalYear.replace(/[^0-9]/g, '_')}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
