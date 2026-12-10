import type {
  AllocationDirection,
  AllocationTargetDocType,
  BankAccountSubType,
  FinancialAccount,
  FinancialAccountType,
  GLAccount,
  PaymentAllocation,
  TenantAuditLogEntry,
} from '../types.ts';
import { generateUniqueId, round2 } from './accountingEngine.ts';

/**
 * Masks a bank account number (e.g., "01201017500894" -> "••••••••••0894")
 * unless caller explicitly holds `finance.account.view_account_number`.
 */
export const maskAccountNumber = (
  accountNumber?: string,
  canViewFull = false
): string => {
  const clean = (accountNumber || '').trim();
  if (!clean) return '—';
  if (canViewFull) return clean;
  if (clean.length <= 4) return '•'.repeat(clean.length);
  return `${'•'.repeat(Math.min(10, clean.length - 4))}${clean.slice(-4)}`;
};

export interface FinancialAccountInput {
  accountType: FinancialAccountType;
  displayName: string;
  code: string;
  currencyCode?: string;
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  bankAccountType?: BankAccountSubType;
  existingGlAccountCode?: string;
}

export const validateFinancialAccountInput = (
  input: FinancialAccountInput,
  existingAccounts: FinancialAccount[],
  tenantId: string,
  options: { isEdit?: boolean; existingAccount?: FinancialAccount } = {}
): { valid: boolean; error?: string } => {
  const displayName = (input.displayName || '').trim();
  const code = (input.code || '').trim().toUpperCase();
  if (!displayName) {
    return { valid: false, error: 'Display Name is required.' };
  }
  if (!code) {
    return { valid: false, error: 'Account Code is required.' };
  }

  // Unique code within the same tenant (allowed across different tenants)
  const duplicateCode = existingAccounts.find(
    (a) =>
      (a.tenantId || tenantId) === tenantId &&
      a.code.trim().toUpperCase() === code &&
      (!options.isEdit || a.id !== options.existingAccount?.id)
  );
  if (duplicateCode) {
    return {
      valid: false,
      error: `Account Code "${code}" already exists in this tenant (${duplicateCode.displayName}).`,
    };
  }

  // Immutable type after transactions exist
  if (
    options.isEdit &&
    options.existingAccount &&
    options.existingAccount.hasTransactions &&
    options.existingAccount.accountType !== input.accountType
  ) {
    return {
      valid: false,
      error: 'Account Type (Cash vs Bank) cannot be changed after transactions have been posted.',
    };
  }

  if (input.accountType === 'cash') {
    // Cash accounts MUST NOT store bank-specific details
    if (
      (input.bankName || '').trim() ||
      (input.accountName || '').trim() ||
      (input.accountNumber || '').trim() ||
      input.bankAccountType
    ) {
      return {
        valid: false,
        error: 'Cash accounts only accept Display Name and Code (bank details must not be provided).',
      };
    }
  } else {
    if (!(input.bankName || '').trim()) {
      return { valid: false, error: 'Select Bank is required for Bank accounts.' };
    }
    if (!(input.accountName || '').trim()) {
      return { valid: false, error: 'Account Name is required for Bank accounts.' };
    }
    if (!(input.accountNumber || '').trim()) {
      return { valid: false, error: 'Account Number is required for Bank accounts.' };
    }
    if (!input.bankAccountType) {
      return { valid: false, error: 'Account Type (Savings / Current / Overdraft / Call) is required for Bank accounts.' };
    }
    if (!(input.currencyCode || 'NPR').trim()) {
      return { valid: false, error: 'Currency Code is required for Bank accounts.' };
    }
  }

  return { valid: true };
};

/**
 * Generates the next available 4-digit GL Asset account code for a new Cash (101x) or Bank (102x–109x) account.
 */
export const allocateNextGlAccountCode = (
  accountType: FinancialAccountType,
  glAccounts: GLAccount[]
): string => {
  const existingCodes = new Set(glAccounts.map((a) => a.accountCode));
  const start = accountType === 'cash' ? 1011 : 1021;
  const end = accountType === 'cash' ? 1019 : 1099;
  for (let code = start; code <= end; code += 1) {
    const str = String(code);
    if (!existingCodes.has(str)) return str;
  }
  // Fallback range 1050-1099 if 1011-1019 is full
  for (let code = 1050; code <= 1099; code += 1) {
    const str = String(code);
    if (!existingCodes.has(str)) return str;
  }
  return `10${Math.floor(10 + Math.random() * 89)}`;
};

/**
 * Creates a FinancialAccount and guarantees a 1:1 linked GL account in Chart of Accounts.
 * Supports either linking an unlinked existing Cash/Bank GL account OR auto-creating a new GL ledger.
 */
export const createFinancialAccountWithLedger = (
  input: FinancialAccountInput,
  existingAccounts: FinancialAccount[],
  glAccounts: GLAccount[],
  tenantId: string,
  createdBy?: string
): {
  account: FinancialAccount;
  glAccounts: GLAccount[];
} => {
  const validation = validateFinancialAccountInput(input, existingAccounts, tenantId, { isEdit: false });
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid financial account details.');
  }

  let nextGlAccounts = [...glAccounts];
  let linkedGlCode = (input.existingGlAccountCode || '').trim();
  let linkedGlName = '';

  if (linkedGlCode) {
    const alreadyLinked = existingAccounts.find((a) => a.glAccountCode === linkedGlCode);
    if (alreadyLinked) {
      throw new Error(
        `GL Account ${linkedGlCode} is already linked to "${alreadyLinked.displayName}" (${alreadyLinked.code}).`
      );
    }
    const existingGl = nextGlAccounts.find((g) => g.accountCode === linkedGlCode);
    if (!existingGl) {
      throw new Error(`GL Account ${linkedGlCode} was not found in Chart of Accounts.`);
    }
    linkedGlName = existingGl.accountName;
  } else {
    linkedGlCode = allocateNextGlAccountCode(input.accountType, nextGlAccounts);
    linkedGlName =
      input.accountType === 'bank' && input.bankName
        ? `${input.displayName.trim()} (${input.bankName.trim()})`
        : input.displayName.trim();
    nextGlAccounts = [
      ...nextGlAccounts,
      {
        accountCode: linkedGlCode,
        accountName: linkedGlName,
        category: 'Asset' as const,
        subCategory: input.accountType === 'cash' ? 'Current Assets' : 'Bank Accounts',
        currentBalance: 0,
      },
    ].sort((a, b) => a.accountCode.localeCompare(b.accountCode));
  }

  const now = new Date().toISOString();
  const account: FinancialAccount = {
    id: generateUniqueId(input.accountType === 'cash' ? 'FIN-CASH' : 'FIN-BANK'),
    tenantId,
    accountType: input.accountType,
    displayName: input.displayName.trim(),
    code: input.code.trim().toUpperCase(),
    currencyCode: (input.currencyCode || 'NPR').trim().toUpperCase(),
    ...(input.accountType === 'bank'
      ? {
          bankName: input.bankName?.trim(),
          accountName: input.accountName?.trim(),
          accountNumber: input.accountNumber?.trim(),
          bankAccountType: input.bankAccountType,
        }
      : {}),
    glAccountCode: linkedGlCode,
    glAccountName: linkedGlName,
    isActive: true,
    hasTransactions: false,
    createdBy,
    createdAt: now,
    updatedAt: now,
  };

  return { account, glAccounts: nextGlAccounts };
};

export const canDeleteFinancialAccount = (account: FinancialAccount): { allowed: boolean; reason?: string } => {
  if (account.hasTransactions) {
    return {
      allowed: false,
      reason: `Cannot delete "${account.displayName}" because transactions have already been posted to it. Deactivate it instead to preserve ledger history.`,
    };
  }
  return { allowed: true };
};

// ============================================================================
// PAYMENT ALLOCATIONS & DERIVED SUB-LEDGER BALANCES (NO GL POSTING ON ALLOCATE)
// ============================================================================

export const getActiveAllocations = (allocations: PaymentAllocation[] = []): PaymentAllocation[] =>
  allocations.filter((a) => !a.reversedAt);

export const computePaymentAllocatedTotal = (
  allocations: PaymentAllocation[] = [],
  paymentId: string
): number =>
  round2(
    getActiveAllocations(allocations)
      .filter((a) => a.paymentId === paymentId)
      .reduce((sum, a) => sum + (Number(a.allocatedAmount) || 0), 0)
  );

export const computePaymentUnallocated = (
  paymentAmount: number,
  allocations: PaymentAllocation[] = [],
  paymentId: string
): number => {
  const allocated = computePaymentAllocatedTotal(allocations, paymentId);
  return round2(Math.max(0, round2(paymentAmount) - allocated));
};

export const computeDocumentAllocatedTotal = (
  allocations: PaymentAllocation[] = [],
  targetDocId: string
): number =>
  round2(
    getActiveAllocations(allocations)
      .filter((a) => a.targetDocId === targetDocId)
      .reduce((sum, a) => sum + (Number(a.allocatedAmount) || 0), 0)
  );

export const computeDocumentOutstanding = (
  documentTotal: number,
  allocations: PaymentAllocation[] = [],
  targetDocId: string,
  appliedAdjustments = 0
): number => {
  const allocated = computeDocumentAllocatedTotal(allocations, targetDocId);
  return round2(Math.max(0, round2(documentTotal) - allocated - round2(appliedAdjustments)));
};

export const derivePaymentStatus = (
  documentTotal: number,
  outstandingAmount: number,
  dueDate?: string,
  todayStr = new Date().toISOString().slice(0, 10)
): {
  paymentStatus: 'Unpaid' | 'Partially Paid' | 'Paid';
  isOverdue: boolean;
} => {
  const total = round2(documentTotal);
  const outstanding = round2(Math.max(0, outstandingAmount));
  let paymentStatus: 'Unpaid' | 'Partially Paid' | 'Paid';
  if (total <= 0.01 || outstanding <= 0.01) {
    paymentStatus = 'Paid';
  } else if (outstanding < total - 0.01) {
    paymentStatus = 'Partially Paid';
  } else {
    paymentStatus = 'Unpaid';
  }
  const isOverdue = Boolean(
    paymentStatus !== 'Paid' && dueDate && dueDate.slice(0, 10) < todayStr.slice(0, 10)
  );
  return { paymentStatus, isOverdue };
};

export interface AllocationCreateRequest {
  tenantId: string;
  direction: AllocationDirection;
  partyId: string;
  partyName: string;
  partyCurrency?: string;
  paymentId: string;
  paymentTenantId?: string;
  paymentPartyId: string;
  paymentAmount: number;
  paymentCurrency?: string;
  targetDocType: AllocationTargetDocType;
  targetDocId: string;
  targetDocNumber: string;
  targetDocTenantId?: string;
  targetDocPartyId: string;
  targetDocTotal: number;
  targetDocCurrency?: string;
  targetDocAppliedAdjustments?: number;
  allocatedAmount: number;
  allocatedBy: string;
  allocatedAt?: string;
}

/**
 * Validates and creates a PaymentAllocation record (sub-ledger matching ONLY — posts ZERO GL entries).
 * Enforces:
 * - Same tenant across payment & target document
 * - Same party (customer or supplier)
 * - Same currency
 * - allocatedAmount > 0
 * - allocatedAmount <= payment unallocated balance
 * - allocatedAmount <= document outstanding balance
 */
export const validateAndCreateAllocation = (
  req: AllocationCreateRequest,
  existingAllocations: PaymentAllocation[]
): { allocation: PaymentAllocation; auditEntry: TenantAuditLogEntry } => {
  const amount = round2(req.allocatedAmount);
  if (amount <= 0) {
    throw new Error('Allocation amount must be greater than zero.');
  }
  if (req.paymentTenantId && req.paymentTenantId !== req.tenantId) {
    throw new Error('Cross-tenant payment allocation is strictly forbidden.');
  }
  if (req.targetDocTenantId && req.targetDocTenantId !== req.tenantId) {
    throw new Error('Cross-tenant document allocation is strictly forbidden.');
  }
  if (
    req.paymentPartyId.trim().toLowerCase() !== req.targetDocPartyId.trim().toLowerCase()
  ) {
    throw new Error('Payment and target document must belong to the same customer or supplier.');
  }
  const payCurr = (req.paymentCurrency || 'NPR').toUpperCase();
  const docCurr = (req.targetDocCurrency || 'NPR').toUpperCase();
  if (payCurr !== docCurr) {
    throw new Error(`Currency mismatch: payment is in ${payCurr} but document is in ${docCurr}.`);
  }

  const unallocated = computePaymentUnallocated(req.paymentAmount, existingAllocations, req.paymentId);
  if (amount > unallocated + 0.01) {
    throw new Error(
      `Allocation amount (Rs. ${amount.toFixed(2)}) exceeds payment unallocated balance (Rs. ${unallocated.toFixed(2)}).`
    );
  }

  const outstanding = computeDocumentOutstanding(
    req.targetDocTotal,
    existingAllocations,
    req.targetDocId,
    req.targetDocAppliedAdjustments || 0
  );
  if (amount > outstanding + 0.01) {
    throw new Error(
      `Allocation amount (Rs. ${amount.toFixed(2)}) exceeds document outstanding balance (Rs. ${outstanding.toFixed(2)}).`
    );
  }

  const now = req.allocatedAt || new Date().toISOString();
  const allocation: PaymentAllocation = {
    id: generateUniqueId('ALLOC'),
    tenantId: req.tenantId,
    direction: req.direction,
    partyId: req.partyId,
    partyName: req.partyName,
    paymentId: req.paymentId,
    targetDocType: req.targetDocType,
    targetDocId: req.targetDocId,
    targetDocNumber: req.targetDocNumber,
    currencyCode: payCurr,
    allocatedAmount: amount,
    allocatedAt: now,
    allocatedBy: req.allocatedBy,
  };

  const auditEntry: TenantAuditLogEntry = {
    id: generateUniqueId('AUD'),
    timestamp: now,
    actorName: req.allocatedBy,
    actorRole: 'Accounts',
    module: req.direction === 'customer' ? 'Sales' : 'Purchase',
    action: 'ALLOCATE_PAYMENT',
    entityType: 'PaymentAllocation',
    entityRef: `${req.paymentId} -> ${req.targetDocNumber}`,
    details: `Allocated Rs. ${amount.toFixed(2)} of payment ${req.paymentId} to ${req.targetDocNumber} (${req.partyName}). Sub-ledger match only; no duplicate GL posting.`,
    severity: 'Info',
  };

  return { allocation, auditEntry };
};

/**
 * Reverses / de-allocates an existing allocation without deleting the row.
 * Restores document outstanding and payment unallocated amounts without touching Cash/Bank ledger.
 */
export const reversePaymentAllocation = (
  allocationId: string,
  existingAllocations: PaymentAllocation[],
  reversedBy: string,
  reason: string
): { allocations: PaymentAllocation[]; reversed: PaymentAllocation; auditEntry: TenantAuditLogEntry } => {
  const target = existingAllocations.find((a) => a.id === allocationId);
  if (!target) {
    throw new Error(`Allocation record ${allocationId} was not found.`);
  }
  if (target.reversedAt) {
    throw new Error(`Allocation record ${allocationId} has already been reversed.`);
  }
  const now = new Date().toISOString();
  const reversed: PaymentAllocation = {
    ...target,
    reversedAt: now,
    reversedBy,
    reversalReason: reason || 'Authorized de-allocation',
  };
  const nextAllocations = existingAllocations.map((a) => (a.id === allocationId ? reversed : a));
  const auditEntry: TenantAuditLogEntry = {
    id: generateUniqueId('AUD'),
    timestamp: now,
    actorName: reversedBy,
    actorRole: 'Accounts',
    module: target.direction === 'customer' ? 'Sales' : 'Purchase',
    action: 'DEALLOCATE_PAYMENT',
    entityType: 'PaymentAllocation',
    entityRef: `${target.paymentId} -> ${target.targetDocNumber}`,
    details: `Reversed allocation of Rs. ${target.allocatedAmount.toFixed(2)} on ${target.targetDocNumber} (${target.partyName}). Reason: ${reversed.reversalReason}. Cash/Bank ledger unchanged.`,
    severity: 'Warning',
  };
  return { allocations: nextAllocations, reversed, auditEntry };
};

export interface OpenDocumentCandidate {
  targetDocId: string;
  targetDocNumber: string;
  targetDocType: AllocationTargetDocType;
  dueDate: string;
  outstandingAmount: number;
}

/**
 * Oldest-due-first allocation suggestion helper.
 */
export const suggestOldestDueFirstAllocations = (
  unallocatedAmount: number,
  openDocuments: OpenDocumentCandidate[]
): Array<{ targetDocId: string; targetDocNumber: string; targetDocType: AllocationTargetDocType; suggestedAmount: number }> => {
  let remaining = round2(Math.max(0, unallocatedAmount));
  if (remaining <= 0.01) return [];

  const sorted = [...openDocuments]
    .filter((d) => round2(d.outstandingAmount) > 0.01)
    .sort((a, b) => (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31'));

  const suggestions: Array<{
    targetDocId: string;
    targetDocNumber: string;
    targetDocType: AllocationTargetDocType;
    suggestedAmount: number;
  }> = [];

  for (const doc of sorted) {
    if (remaining <= 0.01) break;
    const apply = round2(Math.min(remaining, round2(doc.outstandingAmount)));
    if (apply > 0) {
      suggestions.push({
        targetDocId: doc.targetDocId,
        targetDocNumber: doc.targetDocNumber,
        targetDocType: doc.targetDocType,
        suggestedAmount: apply,
      });
      remaining = round2(remaining - apply);
    }
  }
  return suggestions;
};

/**
 * Computes Customer Sub-ledger net balance:
 * Total Invoiced - Total Payments Received - Total Credit Notes + Total Refunds.
 * Positive => Receivable due from customer; Negative => Advance / credit balance owed to customer.
 */
export const computeCustomerSubLedgerBalance = (params: {
  totalInvoiced: number;
  totalPaymentsReceived: number;
  totalCreditNotes?: number;
  totalRefunds?: number;
}): {
  netBalance: number;
  receivableDue: number;
  advanceCredit: number;
} => {
  const net = round2(
    (params.totalInvoiced || 0) -
      (params.totalPaymentsReceived || 0) -
      (params.totalCreditNotes || 0) +
      (params.totalRefunds || 0)
  );
  return {
    netBalance: net,
    receivableDue: net > 0 ? net : 0,
    advanceCredit: net < 0 ? round2(Math.abs(net)) : 0,
  };
};

/**
 * Computes Supplier Sub-ledger net balance:
 * Total Bills & Credit Expenses - Total Supplier Payments - Total Debit Notes + Total Supplier Refunds.
 * Positive => Payable owed to supplier; Negative => Advance credit with supplier.
 */
export const computeSupplierSubLedgerBalance = (params: {
  totalBilled: number;
  totalPaymentsMade: number;
  totalDebitNotes?: number;
  totalRefundsReceived?: number;
}): {
  netBalance: number;
  payableDue: number;
  advanceCredit: number;
} => {
  const net = round2(
    (params.totalBilled || 0) -
      (params.totalPaymentsMade || 0) -
      (params.totalDebitNotes || 0) +
      (params.totalRefundsReceived || 0)
  );
  return {
    netBalance: net,
    payableDue: net > 0 ? net : 0,
    advanceCredit: net < 0 ? round2(Math.abs(net)) : 0,
  };
};
