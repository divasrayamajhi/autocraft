import express, { type Response } from 'express';
import { z } from 'zod';
import type { TenantAuthenticatedRequest } from '../middleware/tenantAuth.ts';
import type {
  CashierDayCloseRecord,
  ExpenseRecord,
  FinancialAccount,
  GLAccount,
  GLJournalEntry,
  PaymentAllocation,
  SupplierPaymentRecord,
  TenantAuditLogEntry,
  VoucherLockConfig,
} from '../../types.ts';
import {
  buildAccountTransferJournalEntry,
  buildCashierVarianceJournalEntry,
  buildExpenseJournalEntry,
  buildReversingJournalEntry,
  buildSupplierPaymentJournalEntry,
  buildSupplierRefundJournalEntry,
  checkPostingAllowed,
  generateUniqueId,
  postJournalEntryIdempotent,
  round2,
  STANDARD_GL_ACCOUNT_TEMPLATES,
} from '../../utils/accountingEngine.ts';
import {
  canDeleteFinancialAccount,
  createFinancialAccountWithLedger,
  maskAccountNumber,
  reversePaymentAllocation,
  validateAndCreateAllocation,
  validateFinancialAccountInput,
} from '../../utils/allocationEngine.ts';

interface TenantFinanceState {
  glAccounts: GLAccount[];
  journalEntries: GLJournalEntry[];
  financialAccounts: FinancialAccount[];
  paymentAllocations: PaymentAllocation[];
  expenses: ExpenseRecord[];
  supplierPayments: SupplierPaymentRecord[];
  cashierDayCloses: CashierDayCloseRecord[];
  voucherLockConfig: VoucherLockConfig;
  auditLogs: TenantAuditLogEntry[];
}

// Per-tenant isolated in-memory finance ledger store keyed strictly by server-verified req.tenantId
const tenantFinanceStore = new Map<string, TenantFinanceState>();

function getTenantFinanceState(tenantId: string): TenantFinanceState {
  let state = tenantFinanceStore.get(tenantId);
  if (!state) {
    const glAccounts: GLAccount[] = STANDARD_GL_ACCOUNT_TEMPLATES.map((t) => ({
      ...t,
      currentBalance: 0,
    }));
    const now = new Date().toISOString();
    const defaultCash: FinancialAccount = {
      id: `FIN-CASH-${tenantId.slice(0, 8)}`,
      tenantId,
      accountType: 'cash',
      displayName: 'Main Cash Counter',
      code: 'CASH-MAIN',
      currencyCode: 'NPR',
      glAccountCode: '1010',
      glAccountName: 'Cash in Hand (Workshop Counter)',
      isActive: true,
      hasTransactions: false,
      createdAt: now,
      updatedAt: now,
    };
    state = {
      glAccounts,
      journalEntries: [],
      financialAccounts: [defaultCash],
      paymentAllocations: [],
      expenses: [],
      supplierPayments: [],
      cashierDayCloses: [],
      voucherLockConfig: { auditorLocked: false },
      auditLogs: [],
    };
    tenantFinanceStore.set(tenantId, state);
  }
  return state;
}

const SAFE_ID_REGEX = /^[A-Za-z0-9_-]{2,80}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const canManageAccounts = (role?: string): boolean =>
  role === 'owner' || role === 'admin' || role === 'accountant';

const canViewFullAccountNumber = (role?: string): boolean =>
  role === 'owner' || role === 'admin';

function toFinancialAccountDto(account: FinancialAccount, allowFullNumber: boolean): FinancialAccount {
  if (account.accountType !== 'bank') return account;
  return {
    ...account,
    accountNumber: maskAccountNumber(account.accountNumber, allowFullNumber),
  };
}

const createFinancialAccountSchema = z
  .object({
    accountType: z.enum(['cash', 'bank']),
    displayName: z.string().trim().min(1).max(120),
    code: z.string().trim().min(1).max(40),
    currencyCode: z.string().trim().min(3).max(6).optional(),
    bankName: z.string().trim().max(120).optional(),
    accountName: z.string().trim().max(120).optional(),
    accountNumber: z.string().trim().max(60).optional(),
    bankAccountType: z.enum(['Savings', 'Current', 'Overdraft', 'Call']).optional(),
    existingGlAccountCode: z.string().trim().max(20).optional(),
  })
  .strict();

const transferSchema = z
  .object({
    date: z.string().regex(ISO_DATE_REGEX),
    fromFinancialAccountId: z.string().regex(SAFE_ID_REGEX),
    toFinancialAccountId: z.string().regex(SAFE_ID_REGEX),
    amount: z.number().finite().positive().max(1_000_000_000),
    referenceNumber: z.string().trim().max(80).optional(),
    narration: z.string().trim().max(300).optional(),
  })
  .strict();

const createAllocationSchema = z
  .object({
    direction: z.enum(['customer', 'supplier']),
    partyId: z.string().trim().min(1).max(120),
    partyName: z.string().trim().min(1).max(160),
    paymentId: z.string().regex(SAFE_ID_REGEX),
    paymentPartyId: z.string().trim().min(1).max(120),
    paymentAmount: z.number().finite().positive().max(1_000_000_000),
    paymentCurrency: z.string().trim().min(3).max(6).optional(),
    targetDocType: z.enum(['manual_invoice', 'ird_invoice', 'purchase_bill', 'credit_expense']),
    targetDocId: z.string().regex(SAFE_ID_REGEX),
    targetDocNumber: z.string().trim().min(1).max(80),
    targetDocPartyId: z.string().trim().min(1).max(120),
    targetDocTotal: z.number().finite().positive().max(1_000_000_000),
    targetDocCurrency: z.string().trim().min(3).max(6).optional(),
    allocatedAmount: z.number().finite().positive().max(1_000_000_000),
  })
  .strict();

const reverseReasonSchema = z
  .object({
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

const createExpenseSchema = z
  .object({
    expenseNumber: z.string().trim().min(1).max(60).optional(),
    date: z.string().regex(ISO_DATE_REGEX),
    dueDate: z.string().regex(ISO_DATE_REGEX).optional(),
    supplierId: z.string().trim().max(80).optional(),
    supplierName: z.string().trim().max(160).optional(),
    category: z.string().trim().min(1).max(120),
    expenseGlAccountCode: z.string().trim().min(3).max(20),
    expenseGlAccountName: z.string().trim().min(1).max(120),
    paymentMode: z.enum(['Paid', 'Credit']),
    financialAccountId: z.string().regex(SAFE_ID_REGEX).optional(),
    taxableAmount: z.number().finite().positive().max(1_000_000_000),
    vatRate: z.number().finite().min(0).max(50).optional(),
    vatAmount: z.number().finite().min(0).max(1_000_000_000).optional(),
    referenceNumber: z.string().trim().max(80).optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

const createSupplierPaymentSchema = z
  .object({
    paymentNumber: z.string().trim().min(1).max(60).optional(),
    supplierId: z.string().trim().min(1).max(80),
    supplierName: z.string().trim().min(1).max(160),
    date: z.string().regex(ISO_DATE_REGEX),
    amount: z.number().finite().positive().max(1_000_000_000),
    financialAccountId: z.string().regex(SAFE_ID_REGEX),
    referenceNumber: z.string().trim().max(80).optional(),
    isRefund: z.boolean().optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict();

const cashierDayCloseSchema = z
  .object({
    date: z.string().regex(ISO_DATE_REGEX),
    financialAccountId: z.string().regex(SAFE_ID_REGEX),
    openingBalance: z.number().finite().min(-1_000_000_000).max(1_000_000_000),
    totalReceipts: z.number().finite().min(0).max(1_000_000_000),
    totalPayments: z.number().finite().min(0).max(1_000_000_000),
    physicalCashCount: z.number().finite().min(0).max(1_000_000_000),
    varianceReason: z.string().trim().max(300).optional(),
  })
  .strict();

export function createFinanceRouter() {
  const router = express.Router();

  // 1. CASH & BANK ACCOUNTS (1:1 GL LINKED)
  router.get('/accounts', (req: TenantAuthenticatedRequest, res: Response) => {
    const state = getTenantFinanceState(req.tenantId!);
    const allowFull = canViewFullAccountNumber(req.user?.role);
    res.json({
      items: state.financialAccounts.map((a) => toFinancialAccountDto(a, allowFull)),
    });
  });

  router.post('/accounts', (req: TenantAuthenticatedRequest, res: Response) => {
    if (!canManageAccounts(req.user?.role)) {
      res.status(403).json({ error: 'Forbidden: Only admins or accountants can create financial accounts.' });
      return;
    }
    const parsed = createFinancialAccountSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid financial account payload.', details: parsed.error.issues });
      return;
    }
    const state = getTenantFinanceState(req.tenantId!);
    try {
      const { account, glAccounts } = createFinancialAccountWithLedger(
        parsed.data,
        state.financialAccounts,
        state.glAccounts,
        req.tenantId!,
        req.user?.email
      );
      state.financialAccounts.push(account);
      state.glAccounts = glAccounts;
      res.status(201).json({
        account: toFinancialAccountDto(account, canViewFullAccountNumber(req.user?.role)),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to create financial account.' });
    }
  });

  router.put('/accounts/:id', (req: TenantAuthenticatedRequest, res: Response) => {
    if (!canManageAccounts(req.user?.role)) {
      res.status(403).json({ error: 'Forbidden: Only admins or accountants can edit financial accounts.' });
      return;
    }
    if (!SAFE_ID_REGEX.test(req.params.id || '')) {
      res.status(400).json({ error: 'Invalid account identifier.' });
      return;
    }
    const parsed = createFinancialAccountSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid financial account payload.', details: parsed.error.issues });
      return;
    }
    const state = getTenantFinanceState(req.tenantId!);
    const existing = state.financialAccounts.find((a) => a.id === req.params.id && a.tenantId === req.tenantId);
    if (!existing) {
      res.status(404).json({ error: 'Financial account not found for this tenant.' });
      return;
    }
    const validation = validateFinancialAccountInput(parsed.data, state.financialAccounts, req.tenantId!, {
      isEdit: true,
      existingAccount: existing,
    });
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }
    const updated: FinancialAccount = {
      ...existing,
      displayName: parsed.data.displayName.trim(),
      code: parsed.data.code.trim().toUpperCase(),
      currencyCode: (parsed.data.currencyCode || existing.currencyCode || 'NPR').trim().toUpperCase(),
      ...(existing.accountType === 'bank'
        ? {
            bankName: parsed.data.bankName?.trim(),
            accountName: parsed.data.accountName?.trim(),
            accountNumber: parsed.data.accountNumber?.trim(),
            bankAccountType: parsed.data.bankAccountType,
          }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    state.financialAccounts = state.financialAccounts.map((a) => (a.id === existing.id ? updated : a));
    res.json({
      account: toFinancialAccountDto(updated, canViewFullAccountNumber(req.user?.role)),
    });
  });

  router.patch('/accounts/:id/toggle-active', (req: TenantAuthenticatedRequest, res: Response) => {
    if (!canManageAccounts(req.user?.role)) {
      res.status(403).json({ error: 'Forbidden: Only admins or accountants can deactivate financial accounts.' });
      return;
    }
    if (!SAFE_ID_REGEX.test(req.params.id || '')) {
      res.status(400).json({ error: 'Invalid account identifier.' });
      return;
    }
    const state = getTenantFinanceState(req.tenantId!);
    const existing = state.financialAccounts.find((a) => a.id === req.params.id && a.tenantId === req.tenantId);
    if (!existing) {
      res.status(404).json({ error: 'Financial account not found for this tenant.' });
      return;
    }
    const updated: FinancialAccount = {
      ...existing,
      isActive: !existing.isActive,
      updatedAt: new Date().toISOString(),
    };
    state.financialAccounts = state.financialAccounts.map((a) => (a.id === existing.id ? updated : a));
    res.json({
      account: toFinancialAccountDto(updated, canViewFullAccountNumber(req.user?.role)),
    });
  });

  router.delete('/accounts/:id', (req: TenantAuthenticatedRequest, res: Response) => {
    if (!canManageAccounts(req.user?.role)) {
      res.status(403).json({ error: 'Forbidden: Only admins or accountants can delete financial accounts.' });
      return;
    }
    if (!SAFE_ID_REGEX.test(req.params.id || '')) {
      res.status(400).json({ error: 'Invalid account identifier.' });
      return;
    }
    const state = getTenantFinanceState(req.tenantId!);
    const existing = state.financialAccounts.find((a) => a.id === req.params.id && a.tenantId === req.tenantId);
    if (!existing) {
      res.status(404).json({ error: 'Financial account not found for this tenant.' });
      return;
    }
    const check = canDeleteFinancialAccount(existing);
    if (!check.allowed) {
      res.status(409).json({ error: check.reason });
      return;
    }
    state.financialAccounts = state.financialAccounts.filter((a) => a.id !== existing.id);
    res.json({ deleted: true, id: existing.id });
  });

  // 2. INTERNAL CASH / BANK TRANSFERS (ZERO P&L IMPACT, ZERO NET CASH FLOW IMPACT)
  router.post('/transfers', (req: TenantAuthenticatedRequest, res: Response) => {
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid transfer payload.', details: parsed.error.issues });
      return;
    }
    const state = getTenantFinanceState(req.tenantId!);
    const { fromFinancialAccountId, toFinancialAccountId, date, amount, referenceNumber, narration } = parsed.data;
    if (fromFinancialAccountId === toFinancialAccountId) {
      res.status(400).json({ error: 'Source and destination accounts must be different.' });
      return;
    }

    const fromLock = checkPostingAllowed({
      postingDate: date,
      financialAccountId: fromFinancialAccountId,
      voucherLockConfig: state.voucherLockConfig,
      cashierDayCloses: state.cashierDayCloses,
      financialAccounts: state.financialAccounts,
    });
    if (!fromLock.allowed) {
      res.status(409).json({ error: fromLock.reason });
      return;
    }
    const toLock = checkPostingAllowed({
      postingDate: date,
      financialAccountId: toFinancialAccountId,
      voucherLockConfig: state.voucherLockConfig,
      cashierDayCloses: state.cashierDayCloses,
      financialAccounts: state.financialAccounts,
    });
    if (!toLock.allowed) {
      res.status(409).json({ error: toLock.reason });
      return;
    }

    const fromAcc = state.financialAccounts.find((a) => a.id === fromFinancialAccountId);
    const toAcc = state.financialAccounts.find((a) => a.id === toFinancialAccountId);
    if (!fromAcc || !toAcc) {
      res.status(404).json({ error: 'One or both financial accounts were not found in this tenant.' });
      return;
    }

    const transferId = generateUniqueId('TRF');
    const jv = buildAccountTransferJournalEntry(
      {
        id: transferId,
        transferNumber: `TRF-${Date.now().toString().slice(-6)}`,
        date,
        fromAccountId: fromAcc.id,
        toAccountId: toAcc.id,
        amount,
        referenceNumber,
        narration,
        createdBy: req.user?.email,
      },
      state.financialAccounts,
      state.journalEntries.length
    );
    const posted = postJournalEntryIdempotent(state.journalEntries, state.glAccounts, jv);
    state.journalEntries = posted.journalEntries;
    state.glAccounts = posted.glAccounts;
    state.financialAccounts = state.financialAccounts.map((a) =>
      a.id === fromAcc.id || a.id === toAcc.id ? { ...a, hasTransactions: true, updatedAt: new Date().toISOString() } : a
    );

    res.status(201).json({ transferId, journalEntry: jv });
  });

  // 3. PAYMENT ALLOCATIONS (PURE SUB-LEDGER MATCHING — ZERO GL POSTINGS)
  router.get('/allocations', (req: TenantAuthenticatedRequest, res: Response) => {
    const state = getTenantFinanceState(req.tenantId!);
    res.json({ items: state.paymentAllocations });
  });

  router.post('/allocations', (req: TenantAuthenticatedRequest, res: Response) => {
    const parsed = createAllocationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid allocation payload.', details: parsed.error.issues });
      return;
    }
    const state = getTenantFinanceState(req.tenantId!);
    try {
      const { allocation, auditEntry } = validateAndCreateAllocation(
        {
          tenantId: req.tenantId!,
          ...parsed.data,
          allocatedBy: req.user?.email || 'system',
        },
        state.paymentAllocations
      );
      state.paymentAllocations.unshift(allocation);
      state.auditLogs.unshift(auditEntry);
      res.status(201).json({ allocation });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Allocation validation failed.' });
    }
  });

  router.post('/allocations/:id/reverse', (req: TenantAuthenticatedRequest, res: Response) => {
    if (!canManageAccounts(req.user?.role)) {
      res.status(403).json({ error: 'Forbidden: Only admins or accountants can reverse allocations.' });
      return;
    }
    if (!SAFE_ID_REGEX.test(req.params.id || '')) {
      res.status(400).json({ error: 'Invalid allocation identifier.' });
      return;
    }
    const parsed = reverseReasonSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Reversal reason is required (min 3 characters).' });
      return;
    }
    const state = getTenantFinanceState(req.tenantId!);
    try {
      const { allocations, reversed, auditEntry } = reversePaymentAllocation(
        req.params.id,
        state.paymentAllocations,
        req.user?.email || 'system',
        parsed.data.reason
      );
      state.paymentAllocations = allocations;
      state.auditLogs.unshift(auditEntry);
      res.json({ allocation: reversed });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to reverse allocation.' });
    }
  });

  // 4. EXPENSES (PAID VS CREDIT)
  router.get('/expenses', (req: TenantAuthenticatedRequest, res: Response) => {
    const state = getTenantFinanceState(req.tenantId!);
    res.json({ items: state.expenses });
  });

  router.post('/expenses', (req: TenantAuthenticatedRequest, res: Response) => {
    const parsed = createExpenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid expense payload.', details: parsed.error.issues });
      return;
    }
    const data = parsed.data;
    if (data.paymentMode === 'Paid' && !data.financialAccountId) {
      res.status(400).json({ error: 'Paid expenses require an active Cash or Bank financialAccountId.' });
      return;
    }
    const state = getTenantFinanceState(req.tenantId!);
    const lockCheck = checkPostingAllowed({
      postingDate: data.date,
      financialAccountId: data.paymentMode === 'Paid' ? data.financialAccountId : undefined,
      voucherLockConfig: state.voucherLockConfig,
      cashierDayCloses: state.cashierDayCloses,
      financialAccounts: state.financialAccounts,
    });
    if (!lockCheck.allowed) {
      res.status(409).json({ error: lockCheck.reason });
      return;
    }

    const vatAmount = round2(
      data.vatAmount !== undefined ? data.vatAmount : data.taxableAmount * ((data.vatRate || 0) / 100)
    );
    const totalAmount = round2(data.taxableAmount + vatAmount);
    const finAcc = data.financialAccountId
      ? state.financialAccounts.find((a) => a.id === data.financialAccountId)
      : undefined;

    const expense: ExpenseRecord = {
      id: generateUniqueId('EXP'),
      tenantId: req.tenantId!,
      expenseNumber: data.expenseNumber || `EXP-${Date.now().toString().slice(-6)}`,
      date: data.date,
      dueDate: data.dueDate,
      supplierId: data.supplierId,
      supplierName: data.supplierName,
      category: data.category,
      expenseGlCode: data.expenseGlAccountCode,
      expenseGlName: data.expenseGlAccountName,
      description: data.notes || data.category,
      paymentMode: data.paymentMode,
      financialAccountId: data.paymentMode === 'Paid' ? data.financialAccountId : undefined,
      subtotal: round2(data.taxableAmount),
      vatRate: data.vatRate ?? 0,
      vatAmount,
      totalAmount,
      paidAmount: data.paymentMode === 'Paid' ? totalAmount : 0,
      balanceDue: data.paymentMode === 'Paid' ? 0 : totalAmount,
      paymentStatus: data.paymentMode === 'Paid' ? 'Paid' : 'Unpaid',
      currencyCode: 'NPR',
      referenceNumber: data.referenceNumber,
      notes: data.notes,
      createdBy: req.user?.email || 'system',
      createdAt: new Date().toISOString(),
    };

    const jv = buildExpenseJournalEntry(expense, state.journalEntries.length, state.financialAccounts);
    const posted = postJournalEntryIdempotent(state.journalEntries, state.glAccounts, jv);
    state.journalEntries = posted.journalEntries;
    state.glAccounts = posted.glAccounts;
    state.expenses.unshift(expense);
    if (finAcc) {
      state.financialAccounts = state.financialAccounts.map((a) =>
        a.id === finAcc.id ? { ...a, hasTransactions: true, updatedAt: new Date().toISOString() } : a
      );
    }

    res.status(201).json({ expense, journalEntry: jv });
  });

  // 5. SUPPLIER PAYMENTS & REFUNDS
  router.get('/supplier-payments', (req: TenantAuthenticatedRequest, res: Response) => {
    const state = getTenantFinanceState(req.tenantId!);
    res.json({ items: state.supplierPayments });
  });

  router.post('/supplier-payments', (req: TenantAuthenticatedRequest, res: Response) => {
    const parsed = createSupplierPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid supplier payment payload.', details: parsed.error.issues });
      return;
    }
    const data = parsed.data;
    const state = getTenantFinanceState(req.tenantId!);
    const lockCheck = checkPostingAllowed({
      postingDate: data.date,
      financialAccountId: data.financialAccountId,
      voucherLockConfig: state.voucherLockConfig,
      cashierDayCloses: state.cashierDayCloses,
      financialAccounts: state.financialAccounts,
    });
    if (!lockCheck.allowed) {
      res.status(409).json({ error: lockCheck.reason });
      return;
    }

    const finAcc = state.financialAccounts.find((a) => a.id === data.financialAccountId);
    if (!finAcc) {
      res.status(404).json({ error: 'Selected Cash/Bank account not found in this tenant.' });
      return;
    }

    const record: SupplierPaymentRecord = {
      id: generateUniqueId(data.isRefund ? 'SRF' : 'SPAY'),
      tenantId: req.tenantId!,
      paymentNumber: data.paymentNumber || `${data.isRefund ? 'SRF' : 'SPAY'}-${Date.now().toString().slice(-6)}`,
      supplierId: data.supplierId,
      supplierName: data.supplierName,
      date: data.date,
      amount: round2(data.amount),
      currencyCode: 'NPR',
      financialAccountId: finAcc.id,
      paymentMethod: finAcc.accountType === 'cash' ? 'Cash' : 'Bank',
      referenceNumber: data.referenceNumber,
      isRefund: Boolean(data.isRefund),
      notes: data.notes,
      recordedBy: req.user?.email || 'system',
      createdAt: new Date().toISOString(),
    };

    const jv = record.isRefund
      ? buildSupplierRefundJournalEntry(record, state.journalEntries.length, state.financialAccounts)
      : buildSupplierPaymentJournalEntry(record, state.journalEntries.length, state.financialAccounts);
    const posted = postJournalEntryIdempotent(state.journalEntries, state.glAccounts, jv);
    state.journalEntries = posted.journalEntries;
    state.glAccounts = posted.glAccounts;
    state.supplierPayments.unshift(record);
    state.financialAccounts = state.financialAccounts.map((a) =>
      a.id === finAcc.id ? { ...a, hasTransactions: true, updatedAt: new Date().toISOString() } : a
    );

    res.status(201).json({ payment: record, journalEntry: jv });
  });

  // 6. CASHIER DAY CLOSE (LOCKS CASH ACCOUNT FOR DATE + POSTS VARIANCE JV)
  router.get('/cashier-day-close', (req: TenantAuthenticatedRequest, res: Response) => {
    const state = getTenantFinanceState(req.tenantId!);
    res.json({ items: state.cashierDayCloses });
  });

  router.post('/cashier-day-close', (req: TenantAuthenticatedRequest, res: Response) => {
    const parsed = cashierDayCloseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid cashier day close payload.', details: parsed.error.issues });
      return;
    }
    const data = parsed.data;
    const state = getTenantFinanceState(req.tenantId!);
    const cashAcc = state.financialAccounts.find((a) => a.id === data.financialAccountId);
    if (!cashAcc || cashAcc.accountType !== 'cash') {
      res.status(400).json({ error: 'Cashier Day Close requires a valid Cash account.' });
      return;
    }
    const alreadyClosed = state.cashierDayCloses.some(
      (c) => c.status !== 'Open' && c.businessDate === data.date && c.financialAccountId === cashAcc.id
    );
    if (alreadyClosed) {
      res.status(409).json({ error: `Cashier Day Book for ${data.date} is already closed for "${cashAcc.displayName}".` });
      return;
    }

    const expectedClosing = round2(data.openingBalance + data.totalReceipts - data.totalPayments);
    const variance = round2(data.physicalCashCount - expectedClosing);
    const closeRecord: CashierDayCloseRecord = {
      id: generateUniqueId('CDC'),
      tenantId: req.tenantId!,
      businessDate: data.date,
      financialAccountId: cashAcc.id,
      financialAccountName: cashAcc.displayName,
      openingBalance: round2(data.openingBalance),
      totalReceipts: round2(data.totalReceipts),
      totalPayments: round2(data.totalPayments),
      expectedClosingBalance: expectedClosing,
      actualClosingBalance: round2(data.physicalCashCount),
      variance,
      varianceReason: data.varianceReason,
      status: 'Closed',
      closedBy: req.user?.email || 'system',
      closedAt: new Date().toISOString(),
    };

    let varianceJv: GLJournalEntry | null = null;
    if (Math.abs(variance) >= 0.01) {
      varianceJv = buildCashierVarianceJournalEntry(
        closeRecord,
        state.financialAccounts,
        state.journalEntries.length
      );
      const posted = postJournalEntryIdempotent(state.journalEntries, state.glAccounts, varianceJv);
      state.journalEntries = posted.journalEntries;
      state.glAccounts = posted.glAccounts;
      closeRecord.varianceJournalEntryId = varianceJv?.id;
    }

    state.cashierDayCloses.unshift(closeRecord);
    state.financialAccounts = state.financialAccounts.map((a) =>
      a.id === cashAcc.id ? { ...a, hasTransactions: true, updatedAt: new Date().toISOString() } : a
    );
    res.status(201).json({ dayClose: closeRecord, varianceJournal: varianceJv });
  });

  // 7. POSTED JOURNAL REVERSAL (IMMUTABLE AUDIT TRAIL — NEVER DELETES POSTED JV)
  router.post('/journals/:id/reverse', (req: TenantAuthenticatedRequest, res: Response) => {
    if (!canManageAccounts(req.user?.role)) {
      res.status(403).json({ error: 'Forbidden: Only admins or accountants can reverse posted journals.' });
      return;
    }
    if (!SAFE_ID_REGEX.test(req.params.id || '')) {
      res.status(400).json({ error: 'Invalid journal identifier.' });
      return;
    }
    const parsed = reverseReasonSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Reversal reason is required (min 3 characters).' });
      return;
    }
    const state = getTenantFinanceState(req.tenantId!);
    const original = state.journalEntries.find((j) => j.id === req.params.id);
    if (!original) {
      res.status(404).json({ error: 'Journal entry not found for this tenant.' });
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const lockCheck = checkPostingAllowed({
      postingDate: today,
      voucherLockConfig: state.voucherLockConfig,
      cashierDayCloses: state.cashierDayCloses,
      financialAccounts: state.financialAccounts,
    });
    if (!lockCheck.allowed) {
      res.status(409).json({ error: lockCheck.reason });
      return;
    }

    const revJv = buildReversingJournalEntry(
      original,
      parsed.data.reason,
      req.user?.email || 'system',
      state.journalEntries.length,
      today
    );
    const posted = postJournalEntryIdempotent(state.journalEntries, state.glAccounts, revJv);
    if (!posted.posted) {
      res.status(409).json({ error: 'This journal entry has already been reversed.' });
      return;
    }
    state.journalEntries = posted.journalEntries;
    state.glAccounts = posted.glAccounts;
    res.status(201).json({ reversingJournal: revJv });
  });

  return router;
}
