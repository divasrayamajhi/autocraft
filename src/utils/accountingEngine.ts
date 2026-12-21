import type {
  AccountingDocumentSource,
  CashierDayCloseRecord,
  CashierVoucher,
  ExpenseRecord,
  FinancialAccount,
  GLAccount,
  GLJournalEntry,
  GLJournalLine,
  Invoice,
  ManualInvoiceRecord,
  ManualSalesReturnRecord,
  NepalPaymentMethod,
  PurchaseOrder,
  PurchaseReturnRecord,
  SalesPaymentReceipt,
  SupplierPaymentRecord,
  VoucherLockConfig,
} from '../types.ts';
import { adToBs, getNepalFiscalYearFromAd } from './nepaliDate.ts';

export const round2 = (value: number): number =>
  Math.round(((Number(value) || 0) + Number.EPSILON) * 100) / 100;

let _idCounter = 0;

/**
 * Collision-proof unique identifier generator for high-volume concurrent / batch transactions.
 * Eliminates `Date.now().slice(-6)` collisions when multiple records are created within the same millisecond.
 */
export const generateUniqueId = (prefix: string): string => {
  _idCounter = (_idCounter + 1) % 1000000;
  const ts = Date.now().toString(36).toUpperCase();
  const seq = String(_idCounter).padStart(4, '0');
  const rnd = Math.floor(Math.random() * 1296)
    .toString(36)
    .toUpperCase()
    .padStart(2, '0');
  return `${prefix}-${ts}-${seq}${rnd}`;
};

/**
 * Generates strictly sequential, globally unique IRD-compliant document numbers
 * (e.g. TAX-83-00001, OTC-83-00001, CN-83-00001, GP-83-00001).
 * Eliminates 4-digit Math.random() invoice number collisions under high annual volume.
 */
export const getNextSequentialDocNumber = (
  existingNumbers: Iterable<string | undefined>,
  prefix: string,
  fiscalYear: string,
  padLength = 5,
  minCounter = 0
): string => {
  const fyShort = (fiscalYear || '2083/84').replace(/[^0-9]/g, '').slice(2, 4) || '83';
  const base = `${prefix}-${fyShort}-`;
  let maxSeq = Math.max(0, Math.floor(Number(minCounter) || 0));
  const existingSet = new Set<string>();

  for (const raw of existingNumbers) {
    if (!raw) continue;
    const upper = raw.toUpperCase();
    existingSet.add(upper);
    if (upper.startsWith(base.toUpperCase())) {
      const tail = upper.slice(base.length);
      if (/^\d+$/.test(tail)) {
        const parsed = parseInt(tail, 10);
        if (parsed > maxSeq) maxSeq = parsed;
      }
    }
  }

  let next = maxSeq + 1;
  let candidate = `${base}${String(next).padStart(padLength, '0')}`;
  while (existingSet.has(candidate.toUpperCase())) {
    next += 1;
    candidate = `${base}${String(next).padStart(padLength, '0')}`;
  }
  return candidate;
};

/**
 * Reserves the next strictly monotonic document number for a prefix & Nepal Fiscal Year
 * (restarting cleanly at 00001 every Shrawan 1) and returns updated persistent sequence counters
 * so a bill number can never be reused, skipped, or reset.
 */
export const reserveNextFiscalDocNumber = (
  existingNumbers: Iterable<string | undefined>,
  existingCounters: Record<string, number> | undefined,
  prefix: string,
  fiscalYear: string,
  padLength = 5
): {
  docNumber: string;
  counterKey: string;
  nextSequence: number;
  nextCounters: Record<string, number>;
} => {
  const fyShort = (fiscalYear || '2083/84').replace(/[^0-9]/g, '').slice(2, 4) || '83';
  const counterKey = `${prefix.toUpperCase()}:${fyShort}`;
  const persistedLast = Math.max(0, Math.floor(Number(existingCounters?.[counterKey] || 0)));
  const docNumber = getNextSequentialDocNumber(existingNumbers, prefix, fiscalYear, padLength, persistedLast);
  const seqMatch = docNumber.match(/(\d+)$/);
  const nextSequence = seqMatch ? parseInt(seqMatch[1], 10) : persistedLast + 1;
  return {
    docNumber,
    counterKey,
    nextSequence,
    nextCounters: {
      ...(existingCounters || {}),
      [counterKey]: Math.max(persistedLast, nextSequence),
    },
  };
};

/**
 * Free Car Service waives labor charges ONLY for Periodic Maintenance Service (PMS) - 45-Point Checkup.
 * All other labor tasks (brake overhaul, clutch, AC, alignment, dent/paint, custom jobs) remain billable.
 */
export const isFreeServicePmsLabor = (code?: string, name?: string): boolean => {
  const cleanCode = (code || '').trim().toUpperCase();
  if (cleanCode === 'SRV-GEN-PMS') return true;
  const cleanName = (name || '').trim().toLowerCase();
  if (!cleanName) return false;
  return (
    (cleanName.includes('periodic maintenance service') && (cleanName.includes('pms') || cleanName.includes('45-point') || cleanName.includes('45 point'))) ||
    (cleanName.includes('pms') && (cleanName.includes('45-point') || cleanName.includes('45 point')))
  );
};

export const formatAccountingNPR = (amount: number, showDecimals = false): string => {
  const num = Number(amount) || 0;
  const abs = Math.abs(num);
  const formatted = abs.toLocaleString('en-NP', {
    minimumFractionDigits: showDecimals ? 2 : (Math.abs(abs - Math.round(abs)) > 0.001 ? 2 : 0),
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-Rs. ${formatted}` : `Rs. ${formatted}`;
};

export const toNepalBsDate = (adDateStr?: string, includeLabel = false): string => {
  const bs = adToBs(adDateStr);
  return includeLabel ? bs.fullLabel : bs.formatted;
};

/**
 * Computes Nepal Fiscal Year (Shrawan 1 to Ashadh End) from an AD date string.
 */
export const getNepalFiscalYear = (adDateStr?: string): string => {
  return getNepalFiscalYearFromAd(adDateStr);
};

/**
 * Distinguishes operational Stock Purchase Orders (NOT IRD-linked) from
 * entered Supplier Purchase Bills (IRD VAT-linked).
 *
 * A record is an entered Supplier Purchase Bill ONLY when explicitly marked
 * `isPurchaseBill === true` OR when an explicit supplier `billNumber` was recorded
 * (and not explicitly flagged `isPurchaseBill === false`).
 */
export const isEnteredPurchaseBill = (po: PurchaseOrder): boolean => {
  if (po.isPurchaseBill === false) return false;
  if (po.isPurchaseBill === true) return true;
  return Boolean(po.billNumber && po.billNumber.trim().length > 0);
};

/**
 * Nepal VAT Act 2052 Section 17 & Electronic Invoice Procedure 2082:
 * Stock Purchase Orders are NOT IRD-linked and NEVER grant Input Tax Credit (ITC).
 * ITC is ONLY claimable on entered Supplier Tax Bills (Purchase Bills) with 13% VAT.
 */
export const isPurchaseOrderItcEligible = (po: PurchaseOrder): boolean => {
  const st = (po.status || '').toLowerCase();
  if (st === 'cancelled' || st === 'draft') return false;
  if (!isEnteredPurchaseBill(po)) return false;
  if (po.isVatBill === false) return false;
  return round2(Number(po.vatTotal || 0)) > 0;
};

export const isCreditNoteInvoice = (inv: Invoice): boolean => {
  return (
    inv.type === 'Credit Note' ||
    (inv.grandTotal ?? 0) < 0 ||
    (inv.invoiceNumber || '').toUpperCase().startsWith('CN-')
  );
};

export const isInvoiceSyncedToCbms = (inv: Invoice): boolean => {
  return Boolean(inv.irdSyncDetails?.isSynced || inv.irdCompliance?.isTransmittedToCbms);
};

export const getCashBankAccountForMethod = (
  method?: string
): { accountCode: string; accountName: string } => {
  const m = (method || '').toLowerCase();
  if (m.includes('cash')) {
    return { accountCode: '1010', accountName: 'Cash in Hand (Cashier Drawer)' };
  }
  if (m.includes('fonepay')) {
    return { accountCode: '1030', accountName: 'Fonepay Settlement Clearing Account' };
  }
  if (m.includes('nepalpay') || m.includes('connectips') || m.includes('esewa') || m.includes('khalti')) {
    return { accountCode: '1040', accountName: 'NCHL NepalPay / connectIPS Clearing' };
  }
  return { accountCode: '1020', accountName: 'Nabil Bank Ltd. - Current Account' };
};

export const STANDARD_GL_ACCOUNT_TEMPLATES: Omit<GLAccount, 'currentBalance'>[] = [
  { accountCode: '1010', accountName: 'Cash in Hand (Cashier Drawer)', category: 'Asset', subCategory: 'Current Assets' },
  { accountCode: '1020', accountName: 'Nabil Bank Ltd. - Current Account', category: 'Asset', subCategory: 'Bank Accounts' },
  { accountCode: '1030', accountName: 'Fonepay Settlement Clearing Account', category: 'Asset', subCategory: 'Payment Gateway Clearing' },
  { accountCode: '1040', accountName: 'NCHL NepalPay / connectIPS Clearing', category: 'Asset', subCategory: 'Payment Gateway Clearing' },
  { accountCode: '1100', accountName: 'Accounts Receivable - Trade Debtors', category: 'Asset', subCategory: 'Current Assets' },
  { accountCode: '1150', accountName: 'Staff & Supplier Advances', category: 'Asset', subCategory: 'Current Assets' },
  { accountCode: '1200', accountName: 'Spare Parts Inventory Asset', category: 'Asset', subCategory: 'Inventory' },
  { accountCode: '1250', accountName: 'Nepal IRD VAT Input Tax Credit (13%)', category: 'Asset', subCategory: 'Duties & Taxes' },
  { accountCode: '1500', accountName: 'Fixed Assets (Property, Plant & Equipment)', category: 'Asset', subCategory: 'Fixed Assets' },
  { accountCode: '1510', accountName: 'Accumulated Depreciation - Fixed Assets', category: 'Asset', subCategory: 'Contra Fixed Assets' },
  { accountCode: '2010', accountName: 'Accounts Payable - Parts Vendors', category: 'Liability', subCategory: 'Current Liabilities' },
  { accountCode: '2020', accountName: 'Nepal IRD VAT Output Payable (13%)', category: 'Liability', subCategory: 'Duties & Taxes' },
  { accountCode: '2030', accountName: 'Accrued Payroll & Technician Incentives', category: 'Liability', subCategory: 'Current Liabilities' },
  { accountCode: '2040', accountName: 'Customer Advances & Booking Deposits', category: 'Liability', subCategory: 'Current Liabilities' },
  { accountCode: '2050', accountName: 'TDS Payable on Loan Interest (IRD)', category: 'Liability', subCategory: 'Duties & Taxes' },
  { accountCode: '2060', accountName: 'Accrued Interest Payable (Year-End)', category: 'Liability', subCategory: 'Current Liabilities' },
  { accountCode: '2210', accountName: 'Short-Term Borrowings & Current Portion of Loans', category: 'Liability', subCategory: 'Current Liabilities' },
  { accountCode: '2510', accountName: 'Long-Term Borrowings & Term Loans', category: 'Liability', subCategory: 'Non-Current Liabilities' },
  { accountCode: '3010', accountName: "Owner's Capital & Retained Reserves", category: 'Equity', subCategory: 'Equity' },
  { accountCode: '4010', accountName: 'Service Labor Revenue', category: 'Revenue', subCategory: 'Operating Revenue' },
  { accountCode: '4020', accountName: 'Spare Parts Sales Revenue', category: 'Revenue', subCategory: 'Operating Revenue' },
  { accountCode: '4030', accountName: 'Sales Returns & Allowances', category: 'Revenue', subCategory: 'Contra Revenue' },
  { accountCode: '4090', accountName: 'Miscellaneous & Scrap Income', category: 'Revenue', subCategory: 'Other Income' },
  { accountCode: '5010', accountName: 'Cost of Spare Parts Sold (COGS)', category: 'Expense', subCategory: 'Direct Cost' },
  { accountCode: '5020', accountName: 'Direct Technician Labor Commission', category: 'Expense', subCategory: 'Direct Cost' },
  { accountCode: '5030', accountName: 'Purchase Returns & Allowances', category: 'Expense', subCategory: 'Direct Cost' },
  { accountCode: '6010', accountName: 'Workshop Electricity & Rent', category: 'Expense', subCategory: 'Overheads' },
  { accountCode: '6020', accountName: 'Petty Cash & Workshop Operating Expenses', category: 'Expense', subCategory: 'Overheads' },
  { accountCode: '6060', accountName: 'Loan Interest Expense', category: 'Expense', subCategory: 'Finance Costs' },
  { accountCode: '6065', accountName: 'Loan Processing & Finance Fees', category: 'Expense', subCategory: 'Finance Costs' },
  { accountCode: '6070', accountName: 'Depreciation Expense - Fixed Assets', category: 'Expense', subCategory: 'Depreciation' },
  { accountCode: '6080', accountName: 'Cash Over / Short Variance', category: 'Expense', subCategory: 'Overheads' },
  { accountCode: '6090', accountName: 'Invoice Rounding Adjustment', category: 'Expense', subCategory: 'Overheads' },
  { accountCode: '6095', accountName: 'Disallowed Input VAT Expense (Ord. 23 Mangsir 2083)', category: 'Expense', subCategory: 'Statutory Tax Adjustments' },
];

/**
 * Resolves the 1:1 linked GL ledger account for a FinancialAccount ID,
 * rejecting inactive accounts for new transactions, and falling back to method mapping for legacy flows.
 */
export const resolveFinancialAccountLedger = (
  financialAccountId: string | undefined,
  financialAccounts: FinancialAccount[] | undefined,
  fallbackMethod?: string,
  options: { requireActive?: boolean } = { requireActive: true }
): { accountCode: string; accountName: string; accountType: 'cash' | 'bank'; financialAccountId?: string } => {
  if (financialAccountId && Array.isArray(financialAccounts) && financialAccounts.length > 0) {
    const matched = financialAccounts.find((a) => a.id === financialAccountId);
    if (!matched) {
      throw new Error(`Financial account "${financialAccountId}" was not found.`);
    }
    if (options.requireActive !== false && !matched.isActive) {
      throw new Error(
        `Financial account "${matched.displayName}" (${matched.code}) is inactive and cannot be used for new transactions.`
      );
    }
    return {
      accountCode: matched.glAccountCode,
      accountName: matched.glAccountName,
      accountType: matched.accountType,
      financialAccountId: matched.id,
    };
  }
  const fallback = getCashBankAccountForMethod(fallbackMethod);
  return {
    accountCode: fallback.accountCode,
    accountName: fallback.accountName,
    accountType: fallback.accountCode === '1010' ? 'cash' : 'bank',
  };
};

/**
 * Enforces accounting period lock (`voucherLockedBeforeDate`), full auditor lock (`auditorLocked`),
 * and closed Cashier Day Book locks (`cashierDayCloses`) before posting any new transaction.
 */
export const checkPostingAllowed = (params: {
  postingDate: string;
  voucherLockConfig?: VoucherLockConfig;
  cashierDayCloses?: CashierDayCloseRecord[];
  financialAccountId?: string;
  financialAccounts?: FinancialAccount[];
}): { allowed: boolean; reason?: string } => {
  const dateStr = (params.postingDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  if (params.voucherLockConfig?.auditorLocked) {
    return {
      allowed: false,
      reason: 'Books are locked by Auditor Lock. Unlock via Security, Audit & VAT before posting new transactions.',
    };
  }
  const lockBefore = (params.voucherLockConfig?.voucherLockedBeforeDate || '').trim().slice(0, 10);
  if (lockBefore && dateStr <= lockBefore) {
    return {
      allowed: false,
      reason: `Accounting period is locked on or before ${lockBefore}. Cannot post entry dated ${dateStr}.`,
    };
  }
  if (params.financialAccountId && Array.isArray(params.financialAccounts)) {
    const acc = params.financialAccounts.find((a) => a.id === params.financialAccountId);
    if (acc && !acc.isActive) {
      return {
        allowed: false,
        reason: `Account "${acc.displayName}" (${acc.code}) is inactive and cannot be used for new postings.`,
      };
    }
  }
  if (params.financialAccountId && Array.isArray(params.cashierDayCloses)) {
    const closed = params.cashierDayCloses.find(
      (dc) =>
        dc.businessDate.slice(0, 10) === dateStr &&
        dc.financialAccountId === params.financialAccountId &&
        dc.status !== 'Open'
    );
    if (closed) {
      return {
        allowed: false,
        reason: `Cashier Day Book for ${closed.financialAccountName} on ${dateStr} is already closed & locked by ${closed.closedBy}.`,
      };
    }
  }
  return { allowed: true };
};

export const assertPostingAllowed = (params: {
  postingDate: string;
  voucherLockConfig?: VoucherLockConfig;
  cashierDayCloses?: CashierDayCloseRecord[];
  financialAccountId?: string;
  financialAccounts?: FinancialAccount[];
}): void => {
  const res = checkPostingAllowed(params);
  if (!res.allowed) {
    throw new Error(res.reason || 'Posting is blocked by an active accounting lock.');
  }
};

/**
 * Recomputes GL Account balances cleanly from a list of Double-Entry Journal Entries.
 * Guarantees Trial Balance (Debits === Credits) and Balance Sheet reconciliation.
 */
export const recomputeGlBalancesFromJournal = (
  baseAccounts: GLAccount[],
  entries: GLJournalEntry[]
): GLAccount[] => {
  const map = new Map<string, GLAccount>();

  // Ensure standard control accounts exist
  STANDARD_GL_ACCOUNT_TEMPLATES.forEach((tpl) => {
    map.set(tpl.accountCode, { ...tpl, currentBalance: 0 });
  });
  // Preserve any custom accounts added by user
  baseAccounts.forEach((acc) => {
    map.set(acc.accountCode, { ...acc, currentBalance: 0 });
  });

  entries.forEach((entry) => {
    (entry.lines || []).forEach((line) => {
      let acc = map.get(line.accountCode);
      if (!acc) {
        const inferredCat: GLAccount['category'] =
          line.accountCode.startsWith('1') ? 'Asset' :
          line.accountCode.startsWith('2') ? 'Liability' :
          line.accountCode.startsWith('3') ? 'Equity' :
          line.accountCode.startsWith('4') ? 'Revenue' : 'Expense';
        acc = {
          accountCode: line.accountCode,
          accountName: line.accountName,
          category: inferredCat,
          subCategory: 'General',
          currentBalance: 0,
        };
        map.set(line.accountCode, acc);
      }

      const debit = Number(line.debit) || 0;
      const credit = Number(line.credit) || 0;
      if (acc.category === 'Asset' || acc.category === 'Expense') {
        acc.currentBalance = round2(acc.currentBalance + debit - credit);
      } else {
        acc.currentBalance = round2(acc.currentBalance + credit - debit);
      }
    });
  });

  return Array.from(map.values()).sort((a, b) => a.accountCode.localeCompare(b.accountCode));
};

/**
 * Applies a single new balanced journal entry onto existing GL accounts in O(A + L).
 */
export const applyJournalEntryToAccounts = (
  glAccounts: GLAccount[],
  entry: GLJournalEntry
): GLAccount[] => {
  const existingMap = new Map<string, GLAccount>();
  glAccounts.forEach((acc) => existingMap.set(acc.accountCode, { ...acc }));

  STANDARD_GL_ACCOUNT_TEMPLATES.forEach((tpl) => {
    if (!existingMap.has(tpl.accountCode)) {
      existingMap.set(tpl.accountCode, { ...tpl, currentBalance: 0 });
    }
  });

  (entry.lines || []).forEach((line) => {
    let acc = existingMap.get(line.accountCode);
    if (!acc) {
      const inferredCat: GLAccount['category'] =
        line.accountCode.startsWith('1') ? 'Asset' :
        line.accountCode.startsWith('2') ? 'Liability' :
        line.accountCode.startsWith('3') ? 'Equity' :
        line.accountCode.startsWith('4') ? 'Revenue' : 'Expense';
      acc = {
        accountCode: line.accountCode,
        accountName: line.accountName,
        category: inferredCat,
        subCategory: 'General',
        currentBalance: 0,
      };
      existingMap.set(line.accountCode, acc);
    }

    const debit = Number(line.debit) || 0;
    const credit = Number(line.credit) || 0;
    if (acc.category === 'Asset' || acc.category === 'Expense') {
      acc.currentBalance = round2(acc.currentBalance + debit - credit);
    } else {
      acc.currentBalance = round2(acc.currentBalance + credit - debit);
    }
  });

  return Array.from(existingMap.values()).sort((a, b) => a.accountCode.localeCompare(b.accountCode));
};

const makeVoucherNumber = (existingCount: number, prefix = 'JV', adDateStr?: string): string => {
  const fyYear = getNepalFiscalYear(adDateStr).slice(0, 4) || '2083';
  const seq = String(existingCount + 1).padStart(5, '0');
  return `${prefix}-${fyYear}-${seq}`;
};

/**
 * Generates a deterministic idempotency key for any accounting source transaction.
 * Prevents duplicate ledger posting across retries, module toggles, and Non-IRD -> IRD migrations.
 */
export const makePostingKey = (
  documentSource: AccountingDocumentSource,
  sourceIdentifier: string
): string => `${documentSource}::${String(sourceIdentifier || '').trim().toUpperCase()}`;

export const hasAlreadyPostedTransaction = (
  existingEntries: GLJournalEntry[],
  postingKey?: string,
  sourceDocument?: string,
  documentSource?: AccountingDocumentSource
): boolean => {
  if (!Array.isArray(existingEntries) || existingEntries.length === 0) return false;
  if (postingKey) {
    if (existingEntries.some((e) => e.postingKey === postingKey)) return true;
  }
  if (sourceDocument && documentSource) {
    const normDoc = sourceDocument.trim().toUpperCase();
    return existingEntries.some(
      (e) =>
        e.documentSource === documentSource &&
        String(e.sourceDocument || '').trim().toUpperCase() === normDoc
    );
  }
  return false;
};

/**
 * Idempotently posts a balanced double-entry journal voucher into the shared GL ledger.
 * Guarantees:
 * 1. Total Debits === Total Credits (within 0.01 NPR tolerance).
 * 2. The exact same transaction (by postingKey or documentSource+sourceDocument) is NEVER posted twice.
 */
export const postJournalEntryIdempotent = (
  existingEntries: GLJournalEntry[],
  glAccounts: GLAccount[],
  entry: GLJournalEntry | null
): {
  posted: boolean;
  duplicatePrevented: boolean;
  journalEntries: GLJournalEntry[];
  glAccounts: GLAccount[];
} => {
  if (!entry) {
    return { posted: false, duplicatePrevented: false, journalEntries: existingEntries, glAccounts };
  }
  const totalDr = round2((entry.lines || []).reduce((s, l) => s + (Number(l.debit) || 0), 0));
  const totalCr = round2((entry.lines || []).reduce((s, l) => s + (Number(l.credit) || 0), 0));
  if (Math.abs(totalDr - totalCr) > 0.01 || totalDr <= 0) {
    return { posted: false, duplicatePrevented: false, journalEntries: existingEntries, glAccounts };
  }

  const key =
    entry.postingKey ||
    (entry.documentSource ? makePostingKey(entry.documentSource, entry.sourceDocument) : undefined);

  if (hasAlreadyPostedTransaction(existingEntries, key, entry.sourceDocument, entry.documentSource)) {
    return { posted: false, duplicatePrevented: true, journalEntries: existingEntries, glAccounts };
  }

  const stampedEntry: GLJournalEntry = {
    ...entry,
    postingKey: key,
    createdAt: entry.createdAt || new Date().toISOString(),
  };

  return {
    posted: true,
    duplicatePrevented: false,
    journalEntries: [stampedEntry, ...existingEntries],
    glAccounts: applyJournalEntryToAccounts(glAccounts, stampedEntry),
  };
};

/**
 * Builds a balanced Double-Entry Journal Voucher for a Sales Tax Invoice.
 * Dr Accounts Receivable (1100) [or Cash/Bank if settled immediately]
 *   Cr Service Labor Revenue (4010)
 *   Cr Spare Parts Sales Revenue (4020)
 *   Cr Nepal IRD VAT Output Payable 13% (2020)
 */
export const buildInvoiceJournalEntry = (
  inv: Invoice,
  existingEntriesCount: number,
  options?: { postFullToAr?: boolean; financialAccounts?: FinancialAccount[] }
): GLJournalEntry | null => {
  const grandTotal = round2(inv.grandTotal || 0);
  if (grandTotal <= 0) return null;

  const taxableTotal = round2(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0);
  const vatTotal = round2(inv.vatAmount ?? inv.totalVatAmount ?? 0);

  let laborTaxable = 0;
  let partsTaxable = 0;
  if (inv.laborTaxableAmount !== undefined || inv.partsTaxableAmount !== undefined) {
    laborTaxable = round2(inv.laborTaxableAmount || 0);
    partsTaxable = round2(inv.partsTaxableAmount || 0);
  } else if (Array.isArray(inv.items) && inv.items.length > 0) {
    inv.items.forEach((item) => {
      const amt = round2(item.taxableAmount ?? (item.quantity * item.unitPrice));
      if (item.itemType === 'Labor') laborTaxable = round2(laborTaxable + amt);
      else partsTaxable = round2(partsTaxable + amt);
    });
  } else {
    partsTaxable = taxableTotal;
  }

  // Reconcile revenue split to exact taxableTotal
  const splitSum = round2(laborTaxable + partsTaxable);
  if (Math.abs(splitSum - taxableTotal) > 0.005) {
    const diff = round2(taxableTotal - splitSum);
    if (partsTaxable > 0 || laborTaxable === 0) {
      partsTaxable = round2(partsTaxable + diff);
    } else {
      laborTaxable = round2(laborTaxable + diff);
    }
  }

  const lines: GLJournalLine[] = [];
  const paidAmt = options?.postFullToAr ? 0 : round2(inv.paidAmount ?? inv.amountPaid ?? 0);
  const arAmt = round2(Math.max(0, grandTotal - paidAmt));

  if (paidAmt > 0) {
    const cashAcc = resolveFinancialAccountLedger(
      inv.financialAccountId,
      options?.financialAccounts,
      inv.paymentMethod
    );
    lines.push({
      accountCode: cashAcc.accountCode,
      accountName: cashAcc.accountName,
      debit: Math.min(paidAmt, grandTotal),
      credit: 0,
    });
  }
  if (arAmt > 0) {
    lines.push({
      accountCode: '1100',
      accountName: 'Accounts Receivable - Trade Debtors',
      debit: arAmt,
      credit: 0,
    });
  }

  if (laborTaxable > 0) {
    lines.push({
      accountCode: '4010',
      accountName: 'Service Labor Revenue',
      debit: 0,
      credit: laborTaxable,
    });
  }
  if (partsTaxable > 0) {
    lines.push({
      accountCode: '4020',
      accountName: 'Spare Parts Sales Revenue',
      debit: 0,
      credit: partsTaxable,
    });
  }
  if (vatTotal > 0) {
    lines.push({
      accountCode: '2020',
      accountName: 'Nepal IRD VAT Output Payable (13%)',
      debit: 0,
      credit: vatTotal,
    });
  }

  // Balancing rounding adjustment line (if grandTotal != taxableTotal + vatTotal)
  const totalDr = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCr = round2(lines.reduce((s, l) => s + l.credit, 0));
  const diff = round2(totalDr - totalCr);
  if (Math.abs(diff) > 0.001) {
    lines.push({
      accountCode: '6090',
      accountName: 'Invoice Rounding Adjustment',
      debit: diff < 0 ? Math.abs(diff) : 0,
      credit: diff > 0 ? diff : 0,
    });
  }

  const balancedTotal = round2(lines.reduce((s, l) => s + l.debit, 0));

  const entryDate = (inv.date || inv.createdAt || new Date().toISOString()).slice(0, 10);

  return {
    id: generateUniqueId('JV-INV'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'JV', entryDate),
    date: entryDate,
    sourceDocument: inv.invoiceNumber,
    documentSource: 'ird_invoice',
    postingKey: makePostingKey('ird_invoice', inv.id || inv.invoiceNumber),
    voucherType: 'Sales',
    narration: `IRD Tax Invoice ${inv.invoiceNumber} — ${inv.customerName} (${inv.vehicleReg || 'Workshop'}) [Taxable + 13% IRD VAT]`,
    totalAmount: balancedTotal,
    lines,
  };
};

/**
 * Builds a balanced Double-Entry Journal Voucher for a Customer Payment Receipt.
 * Dr Cash / Bank / Fonepay / NepalPay
 *   Cr Accounts Receivable - Trade Debtors (1100)
 */
export const buildPaymentJournalEntry = (
  inv: Invoice,
  amount: number,
  method: NepalPaymentMethod | string,
  reference: string,
  dateStr: string,
  existingEntriesCount: number,
  options?: { financialAccountId?: string; financialAccounts?: FinancialAccount[] }
): GLJournalEntry | null => {
  const amt = round2(amount);
  if (amt <= 0) return null;

  const cashAcc = resolveFinancialAccountLedger(
    options?.financialAccountId,
    options?.financialAccounts,
    method
  );
  const entryDate = dateStr.slice(0, 10);
  return {
    id: generateUniqueId('JV-PAY'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'RV', entryDate),
    date: entryDate,
    sourceDocument: reference || inv.invoiceNumber,
    documentSource: 'payment_receipt',
    postingKey: makePostingKey('payment_receipt', `${inv.id}:${reference || entryDate}:${amt}`),
    voucherType: cashAcc.accountType === 'cash' ? 'Cash Receipt' : 'Bank Receipt',
    financialAccountId: cashAcc.financialAccountId,
    narration: `Payment receipt via ${method} against ${inv.invoiceNumber} from ${inv.customerName}`,
    totalAmount: amt,
    lines: [
      {
        accountCode: cashAcc.accountCode,
        accountName: cashAcc.accountName,
        debit: amt,
        credit: 0,
      },
      {
        accountCode: '1100',
        accountName: 'Accounts Receivable - Trade Debtors',
        debit: 0,
        credit: amt,
      },
    ],
  };
};

/**
 * Builds a balanced Double-Entry Journal Voucher for an IRD Credit Note / Sales Return.
 * Dr Spare Parts / Service Revenue (4020 / 4010)
 * Dr Nepal IRD VAT Output Payable 13% (2020)
 *   Cr Cash in Hand (1010) or Accounts Receivable (1100)
 */
export const buildCreditNoteJournalEntry = (
  creditNote: Invoice,
  refundViaCash: boolean,
  existingEntriesCount: number
): GLJournalEntry | null => {
  const absGrand = round2(Math.abs(creditNote.grandTotal || 0));
  if (absGrand <= 0) return null;

  const absTaxable = round2(Math.abs(creditNote.taxableAmount ?? creditNote.subTotal ?? round2(absGrand / 1.13)));
  const absVat = round2(Math.abs(creditNote.vatAmount ?? round2(absGrand - absTaxable)));

  const lines: GLJournalLine[] = [
    {
      accountCode: '4020',
      accountName: 'Spare Parts Sales Revenue',
      debit: absTaxable,
      credit: 0,
    },
  ];
  if (absVat > 0) {
    lines.push({
      accountCode: '2020',
      accountName: 'Nepal IRD VAT Output Payable (13%)',
      debit: absVat,
      credit: 0,
    });
  }

  const creditAcc = refundViaCash
    ? getCashBankAccountForMethod(creditNote.paymentMethod || 'Cash')
    : { accountCode: '1100', accountName: 'Accounts Receivable - Trade Debtors' };

  lines.push({
    accountCode: creditAcc.accountCode,
    accountName: creditAcc.accountName,
    debit: 0,
    credit: absGrand,
  });

  const totalDr = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCr = round2(lines.reduce((s, l) => s + l.credit, 0));
  const diff = round2(totalDr - totalCr);
  if (Math.abs(diff) > 0.001) {
    lines.push({
      accountCode: '6090',
      accountName: 'Invoice Rounding Adjustment',
      debit: diff < 0 ? Math.abs(diff) : 0,
      credit: diff > 0 ? diff : 0,
    });
  }

  const balancedTotal = round2(lines.reduce((s, l) => s + l.debit, 0));
  const entryDate = (creditNote.date || creditNote.createdAt || new Date().toISOString()).slice(0, 10);
  return {
    id: generateUniqueId('JV-CN'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'CN', entryDate),
    date: entryDate,
    sourceDocument: creditNote.invoiceNumber,
    documentSource: 'ird_credit_note',
    postingKey: makePostingKey('ird_credit_note', creditNote.id || creditNote.invoiceNumber),
    voucherType: 'Credit Note',
    narration: `IRD Credit Note ${creditNote.invoiceNumber} issued to ${creditNote.customerName} (${creditNote.vehicleModel || 'Sales Return'})`,
    totalAmount: balancedTotal,
    lines,
  };
};

/**
 * Builds a balanced Double-Entry Journal Voucher upon receiving a Supplier Purchase Order (GRN).
 * Dr Spare Parts Inventory Asset (1200)
 * Dr Nepal IRD VAT Input Tax Credit 13% (1250)
 *   Cr Accounts Payable - Parts Vendors (2010)
 */
export const buildPurchaseReceiptJournalEntry = (
  po: PurchaseOrder,
  existingEntriesCount: number
): GLJournalEntry | null => {
  const taxable = round2(po.taxableAmount ?? po.subtotal ?? 0);
  const vat = round2(po.vatTotal ?? round2(taxable * 0.13));
  const total = round2(po.totalAmount ?? round2(taxable + vat));
  if (total <= 0) return null;

  const lines: GLJournalLine[] = [
    {
      accountCode: '1200',
      accountName: 'Spare Parts Inventory Asset',
      debit: taxable,
      credit: 0,
    },
  ];
  if (vat > 0) {
    lines.push({
      accountCode: '1250',
      accountName: 'Nepal IRD VAT Input Tax Credit (13%)',
      debit: vat,
      credit: 0,
    });
  }
  lines.push({
    accountCode: '2010',
    accountName: 'Accounts Payable - Parts Vendors',
    debit: 0,
    credit: total,
  });

  const totalDr = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCr = round2(lines.reduce((s, l) => s + l.credit, 0));
  const diff = round2(totalDr - totalCr);
  if (Math.abs(diff) > 0.001) {
    lines.push({
      accountCode: '6090',
      accountName: 'Invoice Rounding Adjustment',
      debit: diff < 0 ? Math.abs(diff) : 0,
      credit: diff > 0 ? diff : 0,
    });
  }

  const poDate = (po.supplierInvoiceDate || po.date || new Date().toISOString()).slice(0, 10);
  const docRef = po.billNumber || po.poNumber;
  return {
    id: generateUniqueId('JV-PB'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'PV', poDate),
    date: poDate,
    sourceDocument: docRef,
    documentSource: 'purchase_order',
    postingKey: makePostingKey('purchase_order', po.id || docRef),
    voucherType: 'Purchase',
    narration: `Supplier Purchase Bill ${docRef}${po.linkedPoNumber ? ` (Ref PO: ${po.linkedPoNumber})` : ''} from ${po.supplierName} (PAN: ${po.supplierPanVat || 'N/A'})`,
    totalAmount: round2(lines.reduce((s, l) => s + l.debit, 0)),
    lines,
  };
};

export interface CashbookAccountHeadOption {
  label: string;
  glAccountCode: string;
  glAccountName: string;
  allowedFor: 'Cash In' | 'Cash Out' | 'Both';
}

export const CASHBOOK_ACCOUNT_HEADS: CashbookAccountHeadOption[] = [
  // Cash In (Receipt) Heads
  { label: 'Sales / Service Cash Receipt', glAccountCode: '4010', glAccountName: 'Service Labor Revenue', allowedFor: 'Cash In' },
  { label: 'Counter Spares Cash Sale', glAccountCode: '4020', glAccountName: 'Spare Parts Sales Revenue', allowedFor: 'Cash In' },
  { label: 'Customer Advance / Booking Deposit', glAccountCode: '2040', glAccountName: 'Customer Advances & Booking Deposits', allowedFor: 'Cash In' },
  { label: 'Debtors Recovery (AR Settlement)', glAccountCode: '1100', glAccountName: 'Accounts Receivable - Trade Debtors', allowedFor: 'Cash In' },
  { label: 'Bank Withdrawal / Drawer Float Top-Up', glAccountCode: '1020', glAccountName: 'Nabil Bank Ltd. - Current Account', allowedFor: 'Cash In' },
  { label: 'Scrap / Miscellaneous Cash Income', glAccountCode: '4090', glAccountName: 'Miscellaneous & Scrap Income', allowedFor: 'Cash In' },
  { label: 'Staff Advance Recovery', glAccountCode: '1150', glAccountName: 'Staff & Supplier Advances', allowedFor: 'Cash In' },
  { label: 'Owner Capital / Cash Injection', glAccountCode: '3010', glAccountName: "Owner's Capital & Retained Reserves", allowedFor: 'Cash In' },

  // Cash Out (Payment) Heads
  { label: 'Workshop Expense / Petty Cash', glAccountCode: '6020', glAccountName: 'Petty Cash & Workshop Operating Expenses', allowedFor: 'Cash Out' },
  { label: 'Electricity, Water & Facility Rent', glAccountCode: '6010', glAccountName: 'Workshop Electricity & Rent', allowedFor: 'Cash Out' },
  { label: 'Staff Advance / Petty Imprest', glAccountCode: '1150', glAccountName: 'Staff & Supplier Advances', allowedFor: 'Cash Out' },
  { label: 'Staff Salary / Technician Incentive', glAccountCode: '2030', glAccountName: 'Accrued Payroll & Technician Incentives', allowedFor: 'Cash Out' },
  { label: 'Supplier / Parts Vendor Payment (AP)', glAccountCode: '2010', glAccountName: 'Accounts Payable - Parts Vendors', allowedFor: 'Cash Out' },
  { label: 'Cash Parts Purchase (Local Market)', glAccountCode: '1200', glAccountName: 'Spare Parts Inventory Asset', allowedFor: 'Cash Out' },
  { label: 'Bank Cash Deposit (Counter to Bank)', glAccountCode: '1020', glAccountName: 'Nabil Bank Ltd. - Current Account', allowedFor: 'Cash Out' },
  { label: 'Customer Advance Refund', glAccountCode: '2040', glAccountName: 'Customer Advances & Booking Deposits', allowedFor: 'Cash Out' },
  { label: 'Owner Drawings / Cash Withdrawal', glAccountCode: '3010', glAccountName: "Owner's Capital & Retained Reserves", allowedFor: 'Cash Out' },
];

/**
 * Builds a balanced Double-Entry Journal Voucher for a Cashier Daybook Cash In (Receipt) or Cash Out (Payment).
 * - Cash In:  Dr 1010 Cash in Hand, Cr Mapped Account Head
 * - Cash Out: Dr Mapped Account Head, Cr 1010 Cash in Hand
 */
export const buildCashierVoucherJournalEntry = (
  voucher: CashierVoucher,
  existingEntriesCount: number,
  financialAccounts?: FinancialAccount[]
): GLJournalEntry | null => {
  const amt = round2(Math.abs(Number(voucher.amount) || 0));
  if (amt <= 0) return null;

  const cashAcc = resolveFinancialAccountLedger(
    voucher.financialAccountId,
    financialAccounts,
    'Cash'
  );

  const matchedHead = CASHBOOK_ACCOUNT_HEADS.find(
    (h) =>
      (voucher.glAccountCode && h.glAccountCode === voucher.glAccountCode) ||
      h.label.toLowerCase() === (voucher.accountHead || '').toLowerCase()
  );

  const counterCode =
    voucher.glAccountCode ||
    matchedHead?.glAccountCode ||
    (voucher.transactionType === 'Cash In' ? '4090' : '6020');

  const counterName =
    matchedHead?.glAccountName ||
    STANDARD_GL_ACCOUNT_TEMPLATES.find((t) => t.accountCode === counterCode)?.accountName ||
    voucher.accountHead;

  const isCashIn = voucher.transactionType === 'Cash In';
  const lines: GLJournalLine[] = isCashIn
    ? [
        {
          accountCode: cashAcc.accountCode,
          accountName: cashAcc.accountName,
          debit: amt,
          credit: 0,
        },
        {
          accountCode: counterCode,
          accountName: counterName,
          debit: 0,
          credit: amt,
        },
      ]
    : [
        {
          accountCode: counterCode,
          accountName: counterName,
          debit: amt,
          credit: 0,
        },
        {
          accountCode: cashAcc.accountCode,
          accountName: cashAcc.accountName,
          debit: 0,
          credit: amt,
        },
      ];

  const partyPrefix = isCashIn ? 'Received from' : 'Paid to';
  const entryDate = (voucher.transactionDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return {
    id: generateUniqueId('JV-CB'),
    entryNumber: makeVoucherNumber(existingEntriesCount, isCashIn ? 'CRV' : 'CPV', entryDate),
    date: entryDate,
    sourceDocument: voucher.voucherNumber,
    documentSource: 'cashier_voucher',
    postingKey: makePostingKey('cashier_voucher', voucher.id || voucher.voucherNumber),
    voucherType: isCashIn ? 'Cash Receipt' : 'Cash Payment',
    financialAccountId: cashAcc.financialAccountId,
    narration: `${voucher.transactionType} (${voucher.accountHead}) — ${partyPrefix} ${voucher.partyName}: ${voucher.particulars}${
      voucher.referenceNumber ? ` [Ref: ${voucher.referenceNumber}]` : ''
    }`,
    totalAmount: amt,
    lines,
  };
};

/**
 * SHARED ACCOUNTING ENGINE — NON-IRD MANUAL INVOICE JOURNAL ENTRY
 * Posts permitted physical/manual sales invoices into the exact same tenant double-entry GL.
 * Preserves documentSource: 'manual_invoice' so manual records are never confused with IRD electronic tax invoices.
 */
export const buildManualInvoiceJournalEntry = (
  inv: ManualInvoiceRecord,
  existingEntriesCount: number,
  options?: { postFullToAr?: boolean; financialAccounts?: FinancialAccount[] }
): GLJournalEntry | null => {
  const grandTotal = round2(inv.totalAmount || 0);
  if (grandTotal <= 0) return null;

  const subtotal = round2(inv.subtotal || round2(grandTotal / (1 + (inv.vatRate || 0) / 100)));
  const vat = round2(inv.vatAmount ?? round2(grandTotal - subtotal));
  const paidAmt = options?.postFullToAr ? 0 : round2(Math.min(grandTotal, Math.max(0, inv.paidAmount || 0)));
  const arAmt = round2(Math.max(0, grandTotal - paidAmt));

  const lines: GLJournalLine[] = [];
  if (paidAmt > 0) {
    const cashAcc = resolveFinancialAccountLedger(
      inv.financialAccountId,
      options?.financialAccounts,
      inv.paymentMethod || 'Cash'
    );
    lines.push({
      accountCode: cashAcc.accountCode,
      accountName: cashAcc.accountName,
      debit: paidAmt,
      credit: 0,
    });
  }
  if (arAmt > 0) {
    lines.push({
      accountCode: '1100',
      accountName: 'Accounts Receivable - Trade Debtors',
      debit: arAmt,
      credit: 0,
    });
  }

  const isServiceSource = inv.sourceType === 'Job Card';
  lines.push({
    accountCode: isServiceSource ? '4010' : '4020',
    accountName: isServiceSource ? 'Service Labor Revenue' : 'Spare Parts Sales Revenue',
    debit: 0,
    credit: subtotal,
  });

  if (vat > 0) {
    lines.push({
      accountCode: '2020',
      accountName: 'Nepal IRD VAT Output Payable (13%)',
      debit: 0,
      credit: vat,
    });
  }

  const totalDr = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCr = round2(lines.reduce((s, l) => s + l.credit, 0));
  const diff = round2(totalDr - totalCr);
  if (Math.abs(diff) > 0.001) {
    lines.push({
      accountCode: '6090',
      accountName: 'Invoice Rounding Adjustment',
      debit: diff < 0 ? Math.abs(diff) : 0,
      credit: diff > 0 ? diff : 0,
    });
  }

  const entryDate = (inv.invoiceDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return {
    id: generateUniqueId('JV-MINV'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'SV', entryDate),
    date: entryDate,
    sourceDocument: inv.erpSalesId,
    documentSource: 'manual_invoice',
    postingKey: makePostingKey('manual_invoice', inv.id || inv.erpSalesId),
    voucherType: 'Sales',
    narration: `Manual Sales Invoice ${inv.erpSalesId} (Physical #${inv.physicalInvoiceNumber}) — ${inv.customerName} [${inv.sourceType}]`,
    totalAmount: round2(lines.reduce((s, l) => s + l.debit, 0)),
    lines,
  };
};

/**
 * SHARED ACCOUNTING ENGINE — UNIFIED CUSTOMER PAYMENT / ADVANCE RECEIPT
 * Dr Selected Cash/Bank Account GL
 *   Cr Accounts Receivable - Trade Debtors (1100)
 */
export const buildManualPaymentJournalEntry = (
  receipt: SalesPaymentReceipt,
  existingEntriesCount: number,
  financialAccounts?: FinancialAccount[]
): GLJournalEntry | null => {
  const amt = round2(receipt.amount || 0);
  if (amt <= 0) return null;

  const cashAcc = resolveFinancialAccountLedger(
    receipt.financialAccountId,
    financialAccounts,
    receipt.method || 'Cash'
  );
  const entryDate = (receipt.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return {
    id: generateUniqueId('JV-MPAY'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'RV', entryDate),
    date: entryDate,
    sourceDocument: receipt.receiptNumber,
    documentSource: 'payment_receipt',
    postingKey: makePostingKey('payment_receipt', receipt.id || receipt.receiptNumber),
    voucherType: cashAcc.accountType === 'cash' ? 'Cash Receipt' : 'Bank Receipt',
    financialAccountId: cashAcc.financialAccountId,
    narration: receipt.isAdvance
      ? `Customer Advance Receipt ${receipt.receiptNumber} via ${cashAcc.accountName} from ${receipt.customerName}`
      : `Payment receipt ${receipt.receiptNumber} via ${cashAcc.accountName} against ${receipt.erpSalesId || 'Customer Account'} from ${receipt.customerName}`,
    totalAmount: amt,
    lines: [
      { accountCode: cashAcc.accountCode, accountName: cashAcc.accountName, debit: amt, credit: 0 },
      { accountCode: '1100', accountName: 'Accounts Receivable - Trade Debtors', debit: 0, credit: amt },
    ],
  };
};

export const buildCustomerPaymentJournalEntry = buildManualPaymentJournalEntry;

/**
 * SHARED ACCOUNTING ENGINE — CUSTOMER REFUND
 * Dr Accounts Receivable (1100)
 *   Cr Selected Cash/Bank Account GL
 */
export const buildCustomerRefundJournalEntry = (
  params: {
    id?: string;
    refundNumber: string;
    date: string;
    customerName: string;
    amount: number;
    financialAccountId?: string;
    method?: string;
    reason?: string;
    createdBy?: string;
  },
  existingEntriesCount: number,
  financialAccounts?: FinancialAccount[]
): GLJournalEntry | null => {
  const amt = round2(Math.abs(params.amount || 0));
  if (amt <= 0) return null;
  const cashAcc = resolveFinancialAccountLedger(
    params.financialAccountId,
    financialAccounts,
    params.method || 'Cash'
  );
  const entryDate = (params.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return {
    id: params.id || generateUniqueId('JV-CREF'),
    entryNumber: makeVoucherNumber(existingEntriesCount, cashAcc.accountType === 'cash' ? 'CPV' : 'BPV', entryDate),
    date: entryDate,
    sourceDocument: params.refundNumber,
    documentSource: 'customer_refund',
    postingKey: makePostingKey('customer_refund', params.id || params.refundNumber),
    voucherType: cashAcc.accountType === 'cash' ? 'Cash Payment' : 'Bank Payment',
    financialAccountId: cashAcc.financialAccountId,
    narration: `Customer Refund ${params.refundNumber} to ${params.customerName} via ${cashAcc.accountName}${params.reason ? ` — ${params.reason}` : ''}`,
    createdBy: params.createdBy,
    totalAmount: amt,
    lines: [
      { accountCode: '1100', accountName: 'Accounts Receivable - Trade Debtors', debit: amt, credit: 0 },
      { accountCode: cashAcc.accountCode, accountName: cashAcc.accountName, debit: 0, credit: amt },
    ],
  };
};

/**
 * SHARED ACCOUNTING ENGINE — SUPPLIER PAYMENT / ADVANCE
 * Dr Accounts Payable - Parts Vendors (2010)
 *   Cr Selected Cash/Bank Account GL
 */
export const buildSupplierPaymentJournalEntry = (
  payment: SupplierPaymentRecord,
  existingEntriesCount: number,
  financialAccounts?: FinancialAccount[]
): GLJournalEntry | null => {
  const amt = round2(Math.abs(payment.amount || 0));
  if (amt <= 0) return null;
  const cashAcc = resolveFinancialAccountLedger(
    payment.financialAccountId,
    financialAccounts,
    payment.paymentMethod || 'Bank'
  );
  const entryDate = (payment.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return {
    id: generateUniqueId('JV-SPAY'),
    entryNumber: makeVoucherNumber(existingEntriesCount, cashAcc.accountType === 'cash' ? 'CPV' : 'BPV', entryDate),
    date: entryDate,
    sourceDocument: payment.paymentNumber,
    documentSource: 'supplier_payment',
    postingKey: makePostingKey('supplier_payment', payment.id || payment.paymentNumber),
    voucherType: cashAcc.accountType === 'cash' ? 'Cash Payment' : 'Bank Payment',
    financialAccountId: cashAcc.financialAccountId,
    narration: `${payment.isAdvance ? 'Supplier Advance' : 'Supplier Payment'} ${payment.paymentNumber} to ${payment.supplierName} via ${cashAcc.accountName}`,
    createdBy: payment.recordedBy,
    totalAmount: amt,
    lines: [
      { accountCode: '2010', accountName: 'Accounts Payable - Parts Vendors', debit: amt, credit: 0 },
      { accountCode: cashAcc.accountCode, accountName: cashAcc.accountName, debit: 0, credit: amt },
    ],
  };
};

/**
 * SHARED ACCOUNTING ENGINE — SUPPLIER REFUND RECEIVED
 * Dr Selected Cash/Bank Account GL
 *   Cr Accounts Payable - Parts Vendors (2010)
 */
export const buildSupplierRefundJournalEntry = (
  refund: SupplierPaymentRecord,
  existingEntriesCount: number,
  financialAccounts?: FinancialAccount[]
): GLJournalEntry | null => {
  const amt = round2(Math.abs(refund.amount || 0));
  if (amt <= 0) return null;
  const cashAcc = resolveFinancialAccountLedger(
    refund.financialAccountId,
    financialAccounts,
    refund.paymentMethod || 'Bank'
  );
  const entryDate = (refund.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return {
    id: generateUniqueId('JV-SREF'),
    entryNumber: makeVoucherNumber(existingEntriesCount, cashAcc.accountType === 'cash' ? 'CRV' : 'BRV', entryDate),
    date: entryDate,
    sourceDocument: refund.paymentNumber,
    documentSource: 'supplier_refund',
    postingKey: makePostingKey('supplier_refund', refund.id || refund.paymentNumber),
    voucherType: cashAcc.accountType === 'cash' ? 'Cash Receipt' : 'Bank Receipt',
    financialAccountId: cashAcc.financialAccountId,
    narration: `Supplier Refund ${refund.paymentNumber} received from ${refund.supplierName} into ${cashAcc.accountName}`,
    createdBy: refund.recordedBy,
    totalAmount: amt,
    lines: [
      { accountCode: cashAcc.accountCode, accountName: cashAcc.accountName, debit: amt, credit: 0 },
      { accountCode: '2010', accountName: 'Accounts Payable - Parts Vendors', debit: 0, credit: amt },
    ],
  };
};

/**
 * SHARED ACCOUNTING ENGINE — WORKSHOP EXPENSE (PAID vs CREDIT)
 * - Paid:   Dr Expense GL + Dr VAT Input 1250 (if VAT > 0) / Cr Selected Cash/Bank GL
 * - Credit: Dr Expense GL + Dr VAT Input 1250 (if VAT > 0) / Cr Accounts Payable (2010)
 */
export const buildExpenseJournalEntry = (
  expense: ExpenseRecord,
  existingEntriesCount: number,
  financialAccounts?: FinancialAccount[]
): GLJournalEntry | null => {
  const total = round2(Math.abs(expense.totalAmount || 0));
  if (total <= 0) return null;

  const subtotal = round2(Math.abs(expense.subtotal || round2(total / (1 + (expense.vatRate || 0) / 100))));
  const vat = round2(Math.abs(expense.vatAmount ?? round2(total - subtotal)));

  const lines: GLJournalLine[] = [
    {
      accountCode: expense.expenseGlCode || '6020',
      accountName: expense.expenseGlName || 'Petty Cash & Workshop Operating Expenses',
      debit: subtotal,
      credit: 0,
    },
  ];
  if (vat > 0) {
    lines.push({
      accountCode: '1250',
      accountName: 'Nepal IRD VAT Input Tax Credit (13%)',
      debit: vat,
      credit: 0,
    });
  }

  let voucherType: GLJournalEntry['voucherType'] = 'Expense';
  let resolvedFinId: string | undefined;
  if (expense.paymentMode === 'Paid') {
    const cashAcc = resolveFinancialAccountLedger(
      expense.financialAccountId,
      financialAccounts,
      'Cash'
    );
    resolvedFinId = cashAcc.financialAccountId;
    voucherType = cashAcc.accountType === 'cash' ? 'Cash Payment' : 'Bank Payment';
    lines.push({
      accountCode: cashAcc.accountCode,
      accountName: cashAcc.accountName,
      debit: 0,
      credit: total,
    });
  } else {
    lines.push({
      accountCode: '2010',
      accountName: 'Accounts Payable - Parts Vendors',
      debit: 0,
      credit: total,
    });
  }

  const totalDr = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCr = round2(lines.reduce((s, l) => s + l.credit, 0));
  const diff = round2(totalDr - totalCr);
  if (Math.abs(diff) > 0.001) {
    lines.push({
      accountCode: '6090',
      accountName: 'Invoice Rounding Adjustment',
      debit: diff < 0 ? Math.abs(diff) : 0,
      credit: diff > 0 ? diff : 0,
    });
  }

  const entryDate = (expense.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return {
    id: generateUniqueId('JV-EXP'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'EXP', entryDate),
    date: entryDate,
    sourceDocument: expense.expenseNumber,
    documentSource: 'expense',
    postingKey: makePostingKey('expense', expense.id || expense.expenseNumber),
    voucherType,
    financialAccountId: resolvedFinId,
    narration: `${expense.paymentMode} Expense ${expense.expenseNumber} (${expense.category}) — ${expense.description}${
      expense.supplierName ? ` [${expense.supplierName}]` : ''
    }`,
    createdBy: expense.createdBy,
    totalAmount: round2(lines.reduce((s, l) => s + l.debit, 0)),
    lines,
  };
};

/**
 * SHARED ACCOUNTING ENGINE — INTERNAL ACCOUNT TRANSFER (Cash <-> Bank / Bank <-> Bank / Cash <-> Cash)
 * Dr Destination FinancialAccount GL / Cr Source FinancialAccount GL
 * Strictly zero P&L impact and zero consolidated Cash Flow change.
 */
export const buildAccountTransferJournalEntry = (
  params: {
    id?: string;
    transferNumber: string;
    date: string;
    fromAccountId: string;
    toAccountId: string;
    amount: number;
    referenceNumber?: string;
    narration?: string;
    createdBy?: string;
  },
  financialAccounts: FinancialAccount[],
  existingEntriesCount: number
): GLJournalEntry | null => {
  const amt = round2(Math.abs(params.amount || 0));
  if (amt <= 0) return null;
  if (params.fromAccountId === params.toAccountId) {
    throw new Error('Source and Destination financial accounts must be different for an internal transfer.');
  }
  const src = resolveFinancialAccountLedger(params.fromAccountId, financialAccounts, undefined, {
    requireActive: true,
  });
  const dst = resolveFinancialAccountLedger(params.toAccountId, financialAccounts, undefined, {
    requireActive: true,
  });
  const entryDate = (params.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return {
    id: params.id || generateUniqueId('JV-TRF'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'TRF', entryDate),
    date: entryDate,
    sourceDocument: params.transferNumber,
    documentSource: 'account_transfer',
    postingKey: makePostingKey('account_transfer', params.id || params.transferNumber),
    voucherType: 'Transfer',
    narration:
      params.narration ||
      `Internal Transfer ${params.transferNumber}: ${src.accountName} -> ${dst.accountName}${
        params.referenceNumber ? ` [Ref: ${params.referenceNumber}]` : ''
      }`,
    createdBy: params.createdBy,
    totalAmount: amt,
    lines: [
      { accountCode: dst.accountCode, accountName: dst.accountName, debit: amt, credit: 0 },
      { accountCode: src.accountCode, accountName: src.accountName, debit: 0, credit: amt },
    ],
  };
};

/**
 * SHARED ACCOUNTING ENGINE — CASHIER DAY CLOSE VARIANCE (SHORTAGE / EXCESS)
 * - Shortage (variance < 0): Dr 6080 Cash Over / Short Variance / Cr Cash Account GL
 * - Excess   (variance > 0): Dr Cash Account GL / Cr 6080 Cash Over / Short Variance
 */
export const buildCashierVarianceJournalEntry = (
  dayClose: CashierDayCloseRecord,
  financialAccounts: FinancialAccount[],
  existingEntriesCount: number
): GLJournalEntry | null => {
  const diff = round2(dayClose.variance || 0);
  if (Math.abs(diff) < 0.01) return null;
  const absDiff = round2(Math.abs(diff));
  const cashAcc = resolveFinancialAccountLedger(dayClose.financialAccountId, financialAccounts, 'Cash');
  const isExcess = diff > 0;
  const entryDate = (dayClose.businessDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return {
    id: generateUniqueId('JV-CVAR'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'JV', entryDate),
    date: entryDate,
    sourceDocument: dayClose.id,
    documentSource: 'cashier_variance',
    postingKey: makePostingKey('cashier_variance', dayClose.id),
    voucherType: 'Journal',
    financialAccountId: cashAcc.financialAccountId,
    narration: `Cashier Day Close ${isExcess ? 'Excess' : 'Shortage'} (${entryDate} · ${dayClose.financialAccountName}): ${
      dayClose.varianceReason || 'Physical count reconciliation'
    }`,
    createdBy: dayClose.closedBy,
    totalAmount: absDiff,
    lines: isExcess
      ? [
          { accountCode: cashAcc.accountCode, accountName: cashAcc.accountName, debit: absDiff, credit: 0 },
          { accountCode: '6080', accountName: 'Cash Over / Short Variance', debit: 0, credit: absDiff },
        ]
      : [
          { accountCode: '6080', accountName: 'Cash Over / Short Variance', debit: absDiff, credit: 0 },
          { accountCode: cashAcc.accountCode, accountName: cashAcc.accountName, debit: 0, credit: absDiff },
        ],
  };
};

/**
 * SHARED ACCOUNTING ENGINE — IMMUTABLE REVERSING JOURNAL ENTRY
 * Swaps every Debit and Credit line verbatim so historical audit trail is never deleted or mutated.
 */
export const buildReversingJournalEntry = (
  original: GLJournalEntry,
  reason: string,
  reversedBy: string,
  existingEntriesCount: number,
  reversalDate = new Date().toISOString().slice(0, 10)
): GLJournalEntry => {
  if (original.isReversed) {
    throw new Error(`Journal entry ${original.entryNumber} has already been reversed.`);
  }
  const swappedLines: GLJournalLine[] = (original.lines || []).map((l) => ({
    accountCode: l.accountCode,
    accountName: l.accountName,
    debit: round2(l.credit || 0),
    credit: round2(l.debit || 0),
  }));
  const entryDate = reversalDate.slice(0, 10);
  return {
    id: generateUniqueId('JV-REV'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'REV', entryDate),
    date: entryDate,
    sourceDocument: `REV-${original.entryNumber}`,
    documentSource: 'reversal',
    postingKey: makePostingKey('reversal', original.id),
    voucherType: 'Reversal',
    reversesEntryId: original.id,
    narration: `Reversal of ${original.entryNumber} (${original.sourceDocument}): ${reason || 'Authorized reversal'}`,
    createdBy: reversedBy,
    totalAmount: round2(swappedLines.reduce((s, l) => s + l.debit, 0)),
    lines: swappedLines,
  };
};

/**
 * SHARED ACCOUNTING ENGINE — MANUAL SALES RETURN / INTERNAL CREDIT NOTE
 */
export const buildManualSalesReturnJournalEntry = (
  ret: ManualSalesReturnRecord,
  existingEntriesCount: number
): GLJournalEntry | null => {
  const absGrand = round2(Math.abs(ret.totalAdjustment || 0));
  if (absGrand <= 0) return null;

  const absTaxable = round2(Math.abs(ret.subtotalAdjustment || round2(absGrand / 1.13)));
  const absVat = round2(Math.abs(ret.vatAdjustment ?? round2(absGrand - absTaxable)));
  const revAcc =
    ret.sourceType === 'Service'
      ? { accountCode: '4010', accountName: 'Service Labor Revenue' }
      : { accountCode: '4020', accountName: 'Spare Parts Sales Revenue' };

  const lines: GLJournalLine[] = [
    { accountCode: revAcc.accountCode, accountName: revAcc.accountName, debit: absTaxable, credit: 0 },
  ];
  if (absVat > 0) {
    lines.push({
      accountCode: '2020',
      accountName: 'Nepal IRD VAT Output Payable (13%)',
      debit: absVat,
      credit: 0,
    });
  }

  const creditAcc =
    ret.refundMethod === 'Credit'
      ? { accountCode: '1100', accountName: 'Accounts Receivable - Trade Debtors' }
      : getCashBankAccountForMethod(ret.refundMethod || 'Cash');

  lines.push({
    accountCode: creditAcc.accountCode,
    accountName: creditAcc.accountName,
    debit: 0,
    credit: absGrand,
  });

  const totalDr = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCr = round2(lines.reduce((s, l) => s + l.credit, 0));
  const diff = round2(totalDr - totalCr);
  if (Math.abs(diff) > 0.001) {
    lines.push({
      accountCode: '6090',
      accountName: 'Invoice Rounding Adjustment',
      debit: diff < 0 ? Math.abs(diff) : 0,
      credit: diff > 0 ? diff : 0,
    });
  }

  const entryDate = (ret.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return {
    id: generateUniqueId('JV-MSRET'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'SR', entryDate),
    date: entryDate,
    sourceDocument: ret.returnNumber,
    documentSource: 'sales_return',
    postingKey: makePostingKey('sales_return', ret.id || ret.returnNumber),
    voucherType: 'Credit Note',
    narration: `Manual Sales Return ${ret.returnNumber} (${ret.creditNoteNumber}) for ${ret.customerName} — ${ret.reason}`,
    totalAmount: round2(lines.reduce((s, l) => s + l.debit, 0)),
    lines,
  };
};

/**
 * SHARED ACCOUNTING ENGINE — PURCHASE RETURN (SUPPLIER DEBIT NOTE)
 * Dr Accounts Payable (2010)
 *   Cr Spare Parts Inventory Asset (1200)
 *   Cr Nepal IRD VAT Input Tax Credit 13% (1250)
 */
export const buildPurchaseReturnJournalEntry = (
  ret: PurchaseReturnRecord,
  existingEntriesCount: number
): GLJournalEntry | null => {
  const total = round2(Math.abs(ret.totalAmount || 0));
  if (total <= 0) return null;

  const subtotal = round2(Math.abs(ret.subtotal || round2(total / (1 + (ret.vatRate || 13) / 100))));
  const vat = round2(Math.abs(ret.vatAmount ?? round2(total - subtotal)));

  const lines: GLJournalLine[] = [
    { accountCode: '2010', accountName: 'Accounts Payable - Parts Vendors', debit: total, credit: 0 },
    { accountCode: '1200', accountName: 'Spare Parts Inventory Asset', debit: 0, credit: subtotal },
  ];
  if (vat > 0) {
    lines.push({
      accountCode: '1250',
      accountName: 'Nepal IRD VAT Input Tax Credit (13%)',
      debit: 0,
      credit: vat,
    });
  }

  const totalDr = round2(lines.reduce((s, l) => s + l.debit, 0));
  const totalCr = round2(lines.reduce((s, l) => s + l.credit, 0));
  const diff = round2(totalDr - totalCr);
  if (Math.abs(diff) > 0.001) {
    lines.push({
      accountCode: '6090',
      accountName: 'Invoice Rounding Adjustment',
      debit: diff < 0 ? Math.abs(diff) : 0,
      credit: diff > 0 ? diff : 0,
    });
  }

  const entryDate = (ret.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return {
    id: generateUniqueId('JV-PRDN'),
    entryNumber: makeVoucherNumber(existingEntriesCount, 'DN', entryDate),
    date: entryDate,
    sourceDocument: ret.debitNoteNumber,
    documentSource: 'purchase_return',
    postingKey: makePostingKey('purchase_return', ret.id || ret.debitNoteNumber),
    voucherType: 'Debit Note',
    narration: `Purchase Return Debit Note ${ret.debitNoteNumber} against ${ret.originalPoNumber} to ${ret.supplierName} — ${ret.reason}`,
    totalAmount: round2(lines.reduce((s, l) => s + l.debit, 0)),
    lines,
  };
};

/**
 * SHARED ACCOUNTING ENGINE — CASH / BANK RECEIPT & PAYMENT VOUCHERS
 */
export const buildBankOrCashVoucherJournalEntry = (
  params: {
    id?: string;
    voucherNumber: string;
    date: string;
    voucherType: 'Cash Receipt' | 'Cash Payment' | 'Bank Receipt' | 'Bank Payment';
    cashBankAccountCode: string; // '1010' | '1020' | '1030' | '1040'
    cashBankAccountName: string;
    counterAccountCode: string;
    counterAccountName: string;
    amount: number;
    partyName: string;
    narration: string;
    journalNote?: string;
    createdBy?: string;
  },
  existingEntriesCount: number
): GLJournalEntry | null => {
  const amt = round2(Math.abs(params.amount || 0));
  if (amt <= 0) return null;

  const isReceipt = params.voucherType === 'Cash Receipt' || params.voucherType === 'Bank Receipt';
  const lines: GLJournalLine[] = isReceipt
    ? [
        { accountCode: params.cashBankAccountCode, accountName: params.cashBankAccountName, debit: amt, credit: 0 },
        { accountCode: params.counterAccountCode, accountName: params.counterAccountName, debit: 0, credit: amt },
      ]
    : [
        { accountCode: params.counterAccountCode, accountName: params.counterAccountName, debit: amt, credit: 0 },
        { accountCode: params.cashBankAccountCode, accountName: params.cashBankAccountName, debit: 0, credit: amt },
      ];

  const isBank = params.voucherType.startsWith('Bank');
  const prefix = isBank ? (isReceipt ? 'BRV' : 'BPV') : isReceipt ? 'CRV' : 'CPV';
  const entryDate = (params.date || new Date().toISOString().slice(0, 10)).slice(0, 10);

  return {
    id: params.id || generateUniqueId('JV-CBV'),
    entryNumber: makeVoucherNumber(existingEntriesCount, prefix, entryDate),
    date: entryDate,
    sourceDocument: params.voucherNumber,
    documentSource: isBank ? 'bank_voucher' : 'cashier_voucher',
    postingKey: makePostingKey(isBank ? 'bank_voucher' : 'cashier_voucher', params.id || params.voucherNumber),
    voucherType: params.voucherType,
    narration: `${params.voucherType} — ${params.partyName}: ${params.narration}`,
    journalNote: params.journalNote,
    createdBy: params.createdBy,
    totalAmount: amt,
    lines,
  };
};

/**
 * SHARED ACCOUNTING ENGINE — CASH FLOW STATEMENT (INDIRECT / DIRECT OPERATING, INVESTING, FINANCING)
 */
export interface CashFlowSummary {
  operatingCashInflow: number;
  operatingCashOutflow: number;
  netOperatingCashFlow: number;
  investingCashFlow: number;
  financingCashFlow: number;
  netChangeInCash: number;
  endingCashAndBankBalance: number;
  cashDrawerBalance: number;
  bankAndDigitalBalance: number;
}

export const computeCashFlowStatement = (
  glAccounts: GLAccount[],
  journalEntries: GLJournalEntry[],
  financialAccounts?: FinancialAccount[]
): CashFlowSummary => {
  const cashOnlyCodes = new Set<string>(['1010']);
  const bankOnlyCodes = new Set<string>(['1020', '1030', '1040']);
  (financialAccounts || []).forEach((fa) => {
    if (!fa.glAccountCode) return;
    if (fa.accountType === 'cash') cashOnlyCodes.add(fa.glAccountCode);
    else bankOnlyCodes.add(fa.glAccountCode);
  });
  const cashAccountCodes = new Set<string>([...cashOnlyCodes, ...bankOnlyCodes]);
  let operatingIn = 0;
  let operatingOut = 0;
  let investingNet = 0;
  let financingNet = 0;

  (journalEntries || []).forEach((entry) => {
    const cashLines = (entry.lines || []).filter((l) => cashAccountCodes.has(l.accountCode));
    if (cashLines.length === 0) return;

    // Internal transfers between two Cash/Bank accounts net to 0 here automatically
    const netCashDelta = round2(cashLines.reduce((s, l) => s + (l.debit || 0) - (l.credit || 0), 0));
    if (Math.abs(netCashDelta) < 0.005) return;

    const nonCashCodes = (entry.lines || [])
      .filter((l) => !cashAccountCodes.has(l.accountCode))
      .map((l) => l.accountCode);

    const isInvesting = nonCashCodes.some((c) => c.startsWith('15'));
    const isFinancing = nonCashCodes.some((c) => c.startsWith('3'));

    if (isInvesting) {
      investingNet = round2(investingNet + netCashDelta);
    } else if (isFinancing) {
      financingNet = round2(financingNet + netCashDelta);
    } else if (netCashDelta > 0) {
      operatingIn = round2(operatingIn + netCashDelta);
    } else {
      operatingOut = round2(operatingOut + Math.abs(netCashDelta));
    }
  });

  const cashDrawerBalance = round2(
    glAccounts
      .filter((a) => cashOnlyCodes.has(a.accountCode))
      .reduce((s, a) => s + (a.currentBalance || 0), 0)
  );
  const bankAndDigitalBalance = round2(
    glAccounts
      .filter((a) => bankOnlyCodes.has(a.accountCode))
      .reduce((s, a) => s + (a.currentBalance || 0), 0)
  );
  const netOperatingCashFlow = round2(operatingIn - operatingOut);
  const netChangeInCash = round2(netOperatingCashFlow + investingNet + financingNet);

  return {
    operatingCashInflow: operatingIn,
    operatingCashOutflow: operatingOut,
    netOperatingCashFlow,
    investingCashFlow: investingNet,
    financingCashFlow: financingNet,
    netChangeInCash,
    endingCashAndBankBalance: round2(cashDrawerBalance + bankAndDigitalBalance),
    cashDrawerBalance,
    bankAndDigitalBalance,
  };
};

/**
 * UNIFIED VAT SUMMARY (Works identically for Non-IRD and IRD-Integrated tenants!)
 * Merges IRD Tax Invoices + Manual Invoices + Manual Sales Returns + Purchase Orders + Purchase Returns
 * while keeping documentSource cleanly distinguishable.
 */
export interface UnifiedVatSummary {
  irdSalesTaxable: number;
  irdSalesVat: number;
  manualSalesTaxable: number;
  manualSalesVat: number;
  totalSalesTaxable: number;
  totalOutputVat: number;
  totalPurchaseTaxable: number;
  totalInputVat: number;
  netVatPayable: number;
}

export const computeUnifiedVatSummary = (
  invoices: Invoice[],
  manualInvoices: ManualInvoiceRecord[],
  purchaseOrders: PurchaseOrder[],
  purchaseReturns: PurchaseReturnRecord[] = [],
  manualSalesReturns: ManualSalesReturnRecord[] = []
): UnifiedVatSummary => {
  const irdSalesTaxable = round2(
    (invoices || []).reduce((s, i) => s + (i.taxableAmount ?? i.subTotal ?? 0), 0)
  );
  const irdSalesVat = round2(
    (invoices || []).reduce((s, i) => s + (i.vatAmount ?? 0), 0)
  );

  const manualGrossTaxable = round2(
    (manualInvoices || []).reduce((s, m) => s + (m.subtotal || 0), 0)
  );
  const manualGrossVat = round2(
    (manualInvoices || []).reduce((s, m) => s + (m.vatAmount || 0), 0)
  );
  const manualReturnTaxable = round2(
    (manualSalesReturns || []).reduce((s, r) => s + Math.abs(r.subtotalAdjustment || 0), 0)
  );
  const manualReturnVat = round2(
    (manualSalesReturns || []).reduce((s, r) => s + Math.abs(r.vatAdjustment || 0), 0)
  );

  const manualSalesTaxable = round2(manualGrossTaxable - manualReturnTaxable);
  const manualSalesVat = round2(manualGrossVat - manualReturnVat);

  const poReceived = (purchaseOrders || []).filter((p) => p.status === 'Received');
  const poTaxable = round2(poReceived.reduce((s, p) => s + (p.taxableAmount ?? p.subtotal ?? 0), 0));
  const poVat = round2(poReceived.reduce((s, p) => s + (p.vatTotal ?? 0), 0));

  const prTaxable = round2((purchaseReturns || []).reduce((s, r) => s + Math.abs(r.subtotal || 0), 0));
  const prVat = round2((purchaseReturns || []).reduce((s, r) => s + Math.abs(r.vatAmount || 0), 0));

  const totalSalesTaxable = round2(irdSalesTaxable + manualSalesTaxable);
  const totalOutputVat = round2(irdSalesVat + manualSalesVat);
  const totalPurchaseTaxable = round2(Math.max(0, poTaxable - prTaxable));
  const totalInputVat = round2(Math.max(0, poVat - prVat));

  return {
    irdSalesTaxable,
    irdSalesVat,
    manualSalesTaxable,
    manualSalesVat,
    totalSalesTaxable,
    totalOutputVat,
    totalPurchaseTaxable,
    totalInputVat,
    netVatPayable: round2(totalOutputVat - totalInputVat),
  };
};
