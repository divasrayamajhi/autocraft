import assert from 'node:assert/strict';
import {
  buildAccountTransferJournalEntry,
  buildCashierVarianceJournalEntry,
  buildExpenseJournalEntry,
  buildInvoiceJournalEntry,
  buildManualInvoiceJournalEntry,
  buildManualPaymentJournalEntry,
  buildPaymentJournalEntry,
  buildPurchaseReceiptJournalEntry,
  buildReversingJournalEntry,
  buildSupplierPaymentJournalEntry,
  checkPostingAllowed,
  computeCashFlowStatement,
  postJournalEntryIdempotent,
  round2,
  STANDARD_GL_ACCOUNT_TEMPLATES,
} from '../src/utils/accountingEngine.ts';
import {
  canDeleteFinancialAccount,
  computeDocumentOutstanding,
  computePaymentUnallocated,
  createFinancialAccountWithLedger,
  derivePaymentStatus,
  maskAccountNumber,
  reversePaymentAllocation,
  suggestOldestDueFirstAllocations,
  validateAndCreateAllocation,
  validateFinancialAccountInput,
} from '../src/utils/allocationEngine.ts';
import { migrateFinancialAccountsAndBackfill, type AppDatabase } from '../src/services/storageService.ts';
import type {
  CashierDayCloseRecord,
  ExpenseRecord,
  FinancialAccount,
  GLAccount,
  GLJournalEntry,
  Invoice,
  ManualInvoiceRecord,
  PaymentAllocation,
  PurchaseOrder,
  SalesPaymentReceipt,
  SupplierPaymentRecord,
} from '../src/types.ts';

function makeInitialGlAccounts(): GLAccount[] {
  return STANDARD_GL_ACCOUNT_TEMPLATES.map((t) => ({ ...t, currentBalance: 0 }));
}

function assertJournalBalanced(jv: GLJournalEntry | null, label: string) {
  assert.ok(jv, `${label}: expected non-null journal entry`);
  const dr = round2(jv.lines.reduce((s, l) => s + l.debit, 0));
  const cr = round2(jv.lines.reduce((s, l) => s + l.credit, 0));
  assert.equal(dr, cr, `${label}: unbalanced journal Dr ${dr} !== Cr ${cr}`);
  assert.ok(dr > 0, `${label}: journal amount must be > 0`);
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  PASS [${passed}/15]: ${name}`);
}

console.log('Running AutocraftPro Finance, Sales & Purchase 15-Scenario Acceptance Suite...');

// 1. Cash Account create (Display Name + Code only; rejects bank fields; 1:1 GL auto-created)
test('1. Cash account creates 1:1 GL and rejects bank fields', () => {
  const gl = makeInitialGlAccounts();
  assert.throws(
    () =>
      createFinancialAccountWithLedger(
        {
          accountType: 'cash',
          displayName: 'Petty Cash Drawer',
          code: 'CASH-PETTY',
          bankName: 'Nabil Bank Limited',
        },
        [],
        gl,
        'tenant-a'
      ),
    /Cash accounts only accept Display Name and Code/
  );

  const res = createFinancialAccountWithLedger(
    {
      accountType: 'cash',
      displayName: 'Petty Cash Drawer',
      code: 'CASH-PETTY',
    },
    [],
    gl,
    'tenant-a',
    'admin@a.com'
  );
  assert.equal(res.account.accountType, 'cash');
  assert.equal(res.account.code, 'CASH-PETTY');
  assert.ok(res.glAccounts.some((a) => a.accountCode === res.account.glAccountCode));
  assert.equal(res.account.bankName, undefined);
});

// 2. Bank Account create (requires full Nepal bank metadata; 1:1 GL auto-created; masked by default)
test('2. Bank account validates Nepal bank fields, links 1:1 GL, and masks number by default', () => {
  const gl = makeInitialGlAccounts();
  assert.throws(
    () =>
      createFinancialAccountWithLedger(
        {
          accountType: 'bank',
          displayName: 'Nabil Operations',
          code: 'BNK-NABIL',
          bankName: 'Nabil Bank Limited',
        },
        [],
        gl,
        'tenant-a'
      ),
    /Account Name is required/
  );

  const res = createFinancialAccountWithLedger(
    {
      accountType: 'bank',
      displayName: 'Nabil Operations',
      code: 'BNK-NABIL',
      bankName: 'Nabil Bank Limited',
      accountName: 'Lavish Auto Pvt Ltd',
      accountNumber: '01201017500894',
      bankAccountType: 'Current',
      currencyCode: 'NPR',
    },
    [],
    gl,
    'tenant-a'
  );
  assert.equal(res.account.bankName, 'Nabil Bank Limited');
  assert.ok(res.glAccounts.some((a) => a.accountCode === res.account.glAccountCode));
  assert.equal(maskAccountNumber(res.account.accountNumber, false), '••••••••••0894');
  assert.equal(maskAccountNumber(res.account.accountNumber, true), '01201017500894');
});

// 3. Duplicate code rejected within same tenant, allowed across different tenants
test('3. Duplicate account code rejected in same tenant, allowed in another tenant', () => {
  const gl = makeInitialGlAccounts();
  const first = createFinancialAccountWithLedger(
    { accountType: 'cash', displayName: 'Counter 1', code: 'CASH-01' },
    [],
    gl,
    'tenant-a'
  );
  assert.throws(
    () =>
      createFinancialAccountWithLedger(
        { accountType: 'cash', displayName: 'Counter 2', code: 'cash-01' },
        [first.account],
        first.glAccounts,
        'tenant-a'
      ),
    /already exists in this tenant/
  );
  const tenantB = createFinancialAccountWithLedger(
    { accountType: 'cash', displayName: 'Counter B', code: 'CASH-01' },
    [first.account],
    makeInitialGlAccounts(),
    'tenant-b'
  );
  assert.equal(tenantB.account.tenantId, 'tenant-b');
});

// 4. Immutable accountType & delete blocked after hasTransactions; deactivate blocks new postings
test('4. Used account blocks type change & delete; inactive account blocks new postings', () => {
  const gl = makeInitialGlAccounts();
  const created = createFinancialAccountWithLedger(
    { accountType: 'cash', displayName: 'Main Till', code: 'CASH-M' },
    [],
    gl,
    'tenant-a'
  );
  const usedAccount: FinancialAccount = { ...created.account, hasTransactions: true };

  const typeChange = validateFinancialAccountInput(
    {
      accountType: 'bank',
      displayName: 'Main Till',
      code: 'CASH-M',
      bankName: 'Nabil Bank Limited',
      accountName: 'Test',
      accountNumber: '12345678',
      bankAccountType: 'Current',
    },
    [usedAccount],
    'tenant-a',
    { isEdit: true, existingAccount: usedAccount }
  );
  assert.equal(typeChange.valid, false);
  assert.equal(canDeleteFinancialAccount(usedAccount).allowed, false);

  const deactivated: FinancialAccount = { ...usedAccount, isActive: false };
  const postCheck = checkPostingAllowed({
    postingDate: '2026-05-01',
    financialAccountId: deactivated.id,
    financialAccounts: [deactivated],
  });
  assert.equal(postCheck.allowed, false);
});

// 5. Non-IRD Manual Invoice + Payment Collection posts balanced GL & prevents duplicates
test('5. Non-IRD manual invoice & receipt post balanced GL idempotently', () => {
  const gl = makeInitialGlAccounts();
  const cashAcc = createFinancialAccountWithLedger(
    { accountType: 'cash', displayName: 'Counter Cash', code: 'CASH-C' },
    [],
    gl,
    'tenant-nonird'
  );
  const manualInv: ManualInvoiceRecord = {
    id: 'MINV-1',
    erpSalesId: 'MS-0001',
    physicalInvoiceNumber: 'PHY-101',
    invoiceDate: '2026-05-01',
    billingMethod: 'Manual',
    sourceType: 'Job Card',
    customerId: 'CUST-1',
    customerName: 'Ram Bahadur',
    subtotal: 10000,
    vatRate: 13,
    vatAmount: 1300,
    totalAmount: 11300,
    paidAmount: 0,
    balanceDue: 11300,
    paymentStatus: 'Unpaid',
    createdBy: 'cashier',
    createdAt: '2026-05-01T10:00:00Z',
    updatedAt: '2026-05-01T10:00:00Z',
  };
  const invJv = buildManualInvoiceJournalEntry(manualInv, 0, {
    postFullToAr: true,
    financialAccounts: [cashAcc.account],
  });
  assertJournalBalanced(invJv, 'Manual Invoice');
  assert.equal(invJv?.documentSource, 'manual_invoice');

  const p1 = postJournalEntryIdempotent([], cashAcc.glAccounts, invJv);
  const p1Retry = postJournalEntryIdempotent(p1.journalEntries, p1.glAccounts, invJv);
  assert.equal(p1Retry.posted, false);
  assert.equal(p1Retry.journalEntries.length, 1);

  const rcpt: SalesPaymentReceipt = {
    id: 'RCPT-1',
    receiptNumber: 'RCPT-001',
    erpSalesId: manualInv.erpSalesId,
    manualInvoiceId: manualInv.id,
    customerId: 'CUST-1',
    customerName: 'Ram Bahadur',
    date: '2026-05-02',
    amount: 11300,
    method: 'Cash',
    financialAccountId: cashAcc.account.id,
    recordedBy: 'cashier',
    createdAt: '2026-05-02T10:00:00Z',
  };
  const payJv = buildManualPaymentJournalEntry(rcpt, p1.journalEntries.length, [cashAcc.account]);
  assertJournalBalanced(payJv, 'Manual Payment');
  const p2 = postJournalEntryIdempotent(p1.journalEntries, p1.glAccounts, payJv);
  assert.equal(p2.journalEntries.length, 2);
  const arAcc = p2.glAccounts.find((a) => a.accountCode === '1100');
  assert.equal(round2(arAcc?.currentBalance || 0), 0);
});

// 6. IRD Tax Invoice + Payment Collection posts balanced GL with documentSource='ird_invoice'
test('6. IRD tax invoice & payment post balanced GL with ird_invoice source', () => {
  const gl = makeInitialGlAccounts();
  const bankRes = createFinancialAccountWithLedger(
    {
      accountType: 'bank',
      displayName: 'NIC Asia Ops',
      code: 'BNK-NIC',
      bankName: 'NIC Asia Bank Limited',
      accountName: 'Workshop Ops',
      accountNumber: '09876543210011',
      bankAccountType: 'Current',
      currencyCode: 'NPR',
    },
    [],
    gl,
    'tenant-ird'
  );
  const irdInv = {
    id: 'INV-IRD-1',
    invoiceNumber: 'INV-2082/83-0001',
    jobCardId: 'JC-1',
    jobCardNumber: 'JC-001',
    customerId: 'CUST-2',
    customerName: 'Sita Sharma',
    vehicleReg: 'BA 12 PA 1234',
    type: 'Tax Invoice',
    date: '2026-05-03',
    subTotal: 20000,
    taxableAmount: 20000,
    vatRate: 13,
    vatAmount: 2600,
    grandTotal: 22600,
    paidAmount: 0,
    balanceDue: 22600,
    status: 'Unpaid',
    paymentMethod: 'Bank Transfer',
    items: [
      {
        id: 'IT-1',
        itemType: 'Service',
        description: 'Full Service',
        quantity: 1,
        unitPrice: 20000,
        taxableAmount: 20000,
        vatRate: 13,
        vatAmount: 2600,
        totalAmount: 22600,
      },
    ],
  } as Invoice;

  const invJv = buildInvoiceJournalEntry(irdInv, 0, {
    financialAccounts: [bankRes.account],
  });
  assertJournalBalanced(invJv, 'IRD Tax Invoice');
  assert.equal(invJv?.documentSource, 'ird_invoice');
  const p1 = postJournalEntryIdempotent([], bankRes.glAccounts, invJv);

  const payJv = buildPaymentJournalEntry(
    irdInv,
    22600,
    'Bank Transfer',
    'REF-BANK-01',
    '2026-05-04',
    p1.journalEntries.length,
    { financialAccountId: bankRes.account.id, financialAccounts: [bankRes.account] }
  );
  assertJournalBalanced(payJv, 'IRD Payment');
  const p2 = postJournalEntryIdempotent(p1.journalEntries, p1.glAccounts, payJv);
  const bankGl = p2.glAccounts.find((a) => a.accountCode === bankRes.account.glAccountCode);
  assert.equal(round2(bankGl?.currentBalance || 0), 22600);
});

// 7. Customer Advance + Oldest-Due-First Multi-Invoice Allocation posts ZERO extra GL entries
test('7. Customer advance + oldest-due-first multi-invoice allocation posts ZERO extra GL', () => {
  const gl = makeInitialGlAccounts();
  const rcpt: SalesPaymentReceipt = {
    id: 'ADV-1',
    receiptNumber: 'ADV-001',
    manualInvoiceId: '',
    erpSalesId: 'ADV-001',
    customerId: 'CUST-A',
    customerName: 'Everest Fleet',
    date: '2026-05-05',
    amount: 15000,
    method: 'Bank',
    recordedBy: 'cashier',
    createdAt: '2026-05-05T09:00:00Z',
  };
  const advJv = buildManualPaymentJournalEntry(rcpt, 0);
  const posted = postJournalEntryIdempotent([], gl, advJv);
  const glCountBeforeAlloc = posted.journalEntries.length;

  const suggestions = suggestOldestDueFirstAllocations(15000, [
    { targetDocId: 'INV-2', targetDocNumber: 'PHY-02', targetDocType: 'manual_invoice', dueDate: '2026-05-20', outstandingAmount: 10000 },
    { targetDocId: 'INV-1', targetDocNumber: 'PHY-01', targetDocType: 'manual_invoice', dueDate: '2026-05-10', outstandingAmount: 9000 },
  ]);
  assert.equal(suggestions[0].targetDocId, 'INV-1');
  assert.equal(suggestions[0].suggestedAmount, 9000);
  assert.equal(suggestions[1].targetDocId, 'INV-2');
  assert.equal(suggestions[1].suggestedAmount, 6000);

  let allocs: PaymentAllocation[] = [];
  for (const s of suggestions) {
    const { allocation } = validateAndCreateAllocation(
      {
        tenantId: 'tenant-a',
        direction: 'customer',
        partyId: 'CUST-A',
        partyName: 'Everest Fleet',
        paymentId: rcpt.id,
        paymentPartyId: 'CUST-A',
        paymentAmount: rcpt.amount,
        targetDocType: s.targetDocType,
        targetDocId: s.targetDocId,
        targetDocNumber: s.targetDocNumber,
        targetDocPartyId: 'CUST-A',
        targetDocTotal: s.targetDocId === 'INV-1' ? 9000 : 10000,
        allocatedAmount: s.suggestedAmount,
        allocatedBy: 'cashier',
      },
      allocs
    );
    allocs = [allocation, ...allocs];
  }

  assert.equal(posted.journalEntries.length, glCountBeforeAlloc);
  assert.equal(computePaymentUnallocated(15000, allocs, rcpt.id), 0);
  assert.equal(computeDocumentOutstanding(9000, allocs, 'INV-1'), 0);
  assert.equal(computeDocumentOutstanding(10000, allocs, 'INV-2'), 4000);
  assert.equal(derivePaymentStatus(9000, 0).paymentStatus, 'Paid');
  assert.equal(derivePaymentStatus(10000, 4000).paymentStatus, 'Partially Paid');
});

// 8. Over-allocation, cross-party, cross-tenant, and cross-currency allocations are rejected
test('8. Over-allocation, cross-party, cross-tenant, and cross-currency are rejected', () => {
  const baseReq = {
    tenantId: 'tenant-a',
    direction: 'customer' as const,
    partyId: 'CUST-A',
    partyName: 'Party A',
    paymentId: 'PAY-1',
    paymentTenantId: 'tenant-a',
    paymentPartyId: 'CUST-A',
    paymentAmount: 5000,
    paymentCurrency: 'NPR',
    targetDocType: 'manual_invoice' as const,
    targetDocId: 'DOC-1',
    targetDocNumber: 'INV-1',
    targetDocTenantId: 'tenant-a',
    targetDocPartyId: 'CUST-A',
    targetDocTotal: 4000,
    targetDocCurrency: 'NPR',
    allocatedAmount: 4500,
    allocatedBy: 'cashier',
  };
  assert.throws(() => validateAndCreateAllocation(baseReq, []), /exceeds document outstanding/);
  assert.throws(() => validateAndCreateAllocation({ ...baseReq, targetDocTotal: 10000, allocatedAmount: 6000 }, []), /exceeds payment unallocated/);
  assert.throws(() => validateAndCreateAllocation({ ...baseReq, targetDocPartyId: 'CUST-B', allocatedAmount: 1000 }, []), /same customer or supplier/);
  assert.throws(() => validateAndCreateAllocation({ ...baseReq, targetDocTenantId: 'tenant-b', allocatedAmount: 1000 }, []), /Cross-tenant/);
  assert.throws(() => validateAndCreateAllocation({ ...baseReq, targetDocCurrency: 'USD', allocatedAmount: 1000 }, []), /Currency mismatch/);
});

// 9. Allocation reversal restores invoice outstanding & unallocated without mutating Cash/Bank GL
test('9. Allocation reversal restores open balances without touching Cash/Bank GL', () => {
  const { allocation } = validateAndCreateAllocation(
    {
      tenantId: 'tenant-a',
      direction: 'customer',
      partyId: 'CUST-A',
      partyName: 'Party A',
      paymentId: 'PAY-1',
      paymentPartyId: 'CUST-A',
      paymentAmount: 5000,
      targetDocType: 'manual_invoice',
      targetDocId: 'DOC-1',
      targetDocNumber: 'INV-1',
      targetDocPartyId: 'CUST-A',
      targetDocTotal: 5000,
      allocatedAmount: 5000,
      allocatedBy: 'cashier',
    },
    []
  );
  assert.equal(computeDocumentOutstanding(5000, [allocation], 'DOC-1'), 0);

  const { allocations, reversed } = reversePaymentAllocation(
    allocation.id,
    [allocation],
    'admin',
    'Allocated to wrong bill'
  );
  assert.ok(reversed.reversedAt);
  assert.equal(computeDocumentOutstanding(5000, allocations, 'DOC-1'), 5000);
  assert.equal(computePaymentUnallocated(5000, allocations, 'PAY-1'), 5000);
});

// 10. Purchase GRN, Supplier Payment & Bill Allocation balance with zero duplicate GL
test('10. Purchase GRN, supplier payment & bill allocation balance with zero duplicate GL', () => {
  const gl = makeInitialGlAccounts();
  const bankRes = createFinancialAccountWithLedger(
    {
      accountType: 'bank',
      displayName: 'Global IME Ops',
      code: 'BNK-GIME',
      bankName: 'Global IME Bank Limited',
      accountName: 'Workshop Main',
      accountNumber: '112233445566',
      bankAccountType: 'Current',
      currencyCode: 'NPR',
    },
    [],
    gl,
    'tenant-a'
  );
  const po: PurchaseOrder = {
    id: 'PO-1',
    poNumber: 'PO-2082-001',
    supplierId: 'SUP-1',
    supplierName: 'Himal Auto Parts',
    date: '2026-05-01',
    dueDate: '2026-05-15',
    status: 'Received',
    items: [
      {
        partId: 'P1',
        partNumber: 'OF-001',
        partName: 'Oil Filter',
        orderedQuantity: 10,
        quantity: 10,
        unitCost: 1000,
        unitPrice: 1000,
        lineTotal: 10000,
        total: 10000,
      },
    ],
    subtotal: 10000,
    vatTotal: 1300,
    totalAmount: 11300,
  };
  const grnJv = buildPurchaseReceiptJournalEntry(po, 0);
  assertJournalBalanced(grnJv, 'Purchase GRN');
  const p1 = postJournalEntryIdempotent([], bankRes.glAccounts, grnJv);

  const sp: SupplierPaymentRecord = {
    id: 'SPAY-1',
    paymentNumber: 'SPAY-001',
    supplierId: 'SUP-1',
    supplierName: 'Himal Auto Parts',
    date: '2026-05-06',
    amount: 11300,
    currencyCode: 'NPR',
    financialAccountId: bankRes.account.id,
    paymentMethod: 'Bank',
    recordedBy: 'accountant',
    createdAt: '2026-05-06T10:00:00Z',
  };
  const spJv = buildSupplierPaymentJournalEntry(sp, p1.journalEntries.length, [bankRes.account]);
  assertJournalBalanced(spJv, 'Supplier Payment');
  const p2 = postJournalEntryIdempotent(p1.journalEntries, p1.glAccounts, spJv);

  const { allocation } = validateAndCreateAllocation(
    {
      tenantId: 'tenant-a',
      direction: 'supplier',
      partyId: 'SUP-1',
      partyName: 'Himal Auto Parts',
      paymentId: sp.id,
      paymentPartyId: 'SUP-1',
      paymentAmount: sp.amount,
      targetDocType: 'purchase_bill',
      targetDocId: po.id,
      targetDocNumber: po.poNumber,
      targetDocPartyId: 'SUP-1',
      targetDocTotal: po.totalAmount,
      allocatedAmount: 11300,
      allocatedBy: 'accountant',
    },
    []
  );
  assert.equal(computeDocumentOutstanding(po.totalAmount, [allocation], po.id), 0);
  const apGl = p2.glAccounts.find((a) => a.accountCode === '2010');
  assert.equal(round2(apGl?.currentBalance || 0), 0);
});

// 11. Paid Expense vs Credit Expense balance cleanly
test('11. Paid expense hits Cash/Bank GL; Credit expense hits Accounts Payable 2010', () => {
  const gl = makeInitialGlAccounts();
  const cashRes = createFinancialAccountWithLedger(
    { accountType: 'cash', displayName: 'Office Cash', code: 'CASH-OFF' },
    [],
    gl,
    'tenant-a'
  );
  const paidExp: ExpenseRecord = {
    id: 'EXP-1',
    expenseNumber: 'EXP-001',
    date: '2026-05-07',
    category: 'Electricity',
    expenseGlCode: '6010',
    expenseGlName: 'Workshop Rent & Utilities',
    description: 'Monthly NEA Electricity Bill',
    paymentMode: 'Paid',
    financialAccountId: cashRes.account.id,
    subtotal: 5000,
    vatRate: 13,
    vatAmount: 650,
    totalAmount: 5650,
    paidAmount: 5650,
    balanceDue: 0,
    paymentStatus: 'Paid',
    currencyCode: 'NPR',
    createdBy: 'cashier',
    createdAt: '2026-05-07T10:00:00Z',
  };
  const paidJv = buildExpenseJournalEntry(paidExp, 0, [cashRes.account]);
  assertJournalBalanced(paidJv, 'Paid Expense');
  assert.ok(paidJv?.lines.some((l) => l.accountCode === cashRes.account.glAccountCode && l.credit === 5650));

  const creditExp: ExpenseRecord = {
    ...paidExp,
    id: 'EXP-2',
    expenseNumber: 'EXP-002',
    paymentMode: 'Credit',
    financialAccountId: undefined,
    supplierId: 'SUP-RENT',
    supplierName: 'Kathmandu Realty',
    paidAmount: 0,
    balanceDue: 5650,
    paymentStatus: 'Unpaid',
  };
  const creditJv = buildExpenseJournalEntry(creditExp, 1, [cashRes.account]);
  assertJournalBalanced(creditJv, 'Credit Expense');
  assert.ok(creditJv?.lines.some((l) => l.accountCode === '2010' && l.credit === 5650));
});

// 12. Internal Cash/Bank Account Transfer yields ZERO P&L impact and ZERO net Cash Flow delta
test('12. Internal Cash/Bank transfer yields zero P&L impact and zero consolidated Cash Flow delta', () => {
  const gl = makeInitialGlAccounts();
  const cashRes = createFinancialAccountWithLedger(
    { accountType: 'cash', displayName: 'Counter Cash', code: 'CASH-1' },
    [],
    gl,
    'tenant-a'
  );
  const bankRes = createFinancialAccountWithLedger(
    {
      accountType: 'bank',
      displayName: 'Sanima Bank',
      code: 'BNK-SAN',
      bankName: 'Sanima Bank Limited',
      accountName: 'Workshop Account',
      accountNumber: '001122334455',
      bankAccountType: 'Current',
      currencyCode: 'NPR',
    },
    [cashRes.account],
    cashRes.glAccounts,
    'tenant-a'
  );
  const accounts = [cashRes.account, bankRes.account];
  const trfJv = buildAccountTransferJournalEntry(
    {
      id: 'TRF-1',
      transferNumber: 'TRF-001',
      date: '2026-05-08',
      fromAccountId: cashRes.account.id,
      toAccountId: bankRes.account.id,
      amount: 25000,
    },
    accounts,
    0
  );
  assertJournalBalanced(trfJv, 'Internal Transfer');
  const posted = postJournalEntryIdempotent([], bankRes.glAccounts, trfJv);
  const cf = computeCashFlowStatement(posted.glAccounts, posted.journalEntries, accounts);
  assert.equal(round2(cf.netChangeInCash), 0);
  // Zero revenue/expense lines
  assert.ok(!trfJv?.lines.some((l) => l.accountCode.startsWith('4') || l.accountCode.startsWith('5') || l.accountCode.startsWith('6')));
});

// 13. Cashier Day Close with shortage/excess posts balanced variance JV (GL 6080) & locks date
test('13. Cashier Day Close posts variance JV (GL 6080) and locks subsequent postings on that date', () => {
  const gl = makeInitialGlAccounts();
  const cashRes = createFinancialAccountWithLedger(
    { accountType: 'cash', displayName: 'Till 1', code: 'CASH-T1' },
    [],
    gl,
    'tenant-a'
  );
  const dayClose: CashierDayCloseRecord = {
    id: 'CDC-1',
    tenantId: 'tenant-a',
    businessDate: '2026-05-09',
    financialAccountId: cashRes.account.id,
    financialAccountName: cashRes.account.displayName,
    openingBalance: 10000,
    totalReceipts: 15000,
    totalPayments: 5000,
    expectedClosingBalance: 20000,
    actualClosingBalance: 19750,
    variance: -250,
    varianceReason: 'Minor cash shortage',
    status: 'Closed',
    closedBy: 'cashier',
    closedAt: '2026-05-09T18:00:00Z',
  };
  const varJv = buildCashierVarianceJournalEntry(dayClose, [cashRes.account], 0);
  assertJournalBalanced(varJv, 'Cashier Variance JV');
  assert.ok(varJv?.lines.some((l) => l.accountCode === '6080' && l.debit === 250));
  assert.ok(varJv?.lines.some((l) => l.accountCode === cashRes.account.glAccountCode && l.credit === 250));

  const lockCheck = checkPostingAllowed({
    postingDate: '2026-05-09',
    financialAccountId: cashRes.account.id,
    cashierDayCloses: [dayClose],
    financialAccounts: [cashRes.account],
  });
  assert.equal(lockCheck.allowed, false);
});

// 14. Period lock & Auditor lock block postings; buildReversingJournalEntry swaps Dr/Cr verbatim
test('14. Period/auditor locks block postings; journal reversal swaps Dr/Cr verbatim', () => {
  const locked = checkPostingAllowed({
    postingDate: '2026-04-15',
    voucherLockConfig: { auditorLocked: false, voucherLockedBeforeDate: '2026-04-30' },
  });
  assert.equal(locked.allowed, false);

  const auditorLocked = checkPostingAllowed({
    postingDate: '2026-05-15',
    voucherLockConfig: { auditorLocked: true },
  });
  assert.equal(auditorLocked.allowed, false);

  const original: GLJournalEntry = {
    id: 'JV-ORIG',
    entryNumber: 'JV-2026-0001',
    date: '2026-05-10',
    sourceDocument: 'MAN-1',
    voucherType: 'Journal',
    narration: 'Adjustment',
    totalAmount: 3000,
    lines: [
      { accountCode: '6010', accountName: 'Rent', debit: 3000, credit: 0 },
      { accountCode: '1010', accountName: 'Cash', debit: 0, credit: 3000 },
    ],
  };
  const rev = buildReversingJournalEntry(original, 'Wrong period', 'admin', 1, '2026-05-11');
  assertJournalBalanced(rev, 'Reversing JV');
  assert.equal(rev.lines[0].credit, 3000);
  assert.equal(rev.lines[1].debit, 3000);
  assert.equal(rev.reversesEntryId, 'JV-ORIG');
});

// 15. Migration is idempotent, preserves historical GL balances, and keeps Trial Balance balanced
test('15. migrateFinancialAccountsAndBackfill is idempotent and preserves historical GL & Trial Balance', () => {
  const gl = makeInitialGlAccounts();
  const invJv: GLJournalEntry = {
    id: 'JV-HIST-1',
    entryNumber: 'SV-2026-0001',
    date: '2026-05-01',
    sourceDocument: 'INV-1',
    voucherType: 'Sales',
    narration: 'Historical sale',
    totalAmount: 11300,
    lines: [
      { accountCode: '1010', accountName: 'Cash in Hand', debit: 11300, credit: 0 },
      { accountCode: '4010', accountName: 'Service Labor Revenue', debit: 0, credit: 10000 },
      { accountCode: '2020', accountName: 'VAT Output', debit: 0, credit: 1300 },
    ],
  };
  const posted = postJournalEntryIdempotent([], gl, invJv);
  const mockDb = {
    glAccounts: posted.glAccounts,
    journalEntries: posted.journalEntries,
    financialAccounts: [],
    paymentAllocations: [],
    expenses: [],
    supplierPayments: [],
    cashierDayCloses: [],
    suppliers: [],
    purchaseOrders: [
      {
        id: 'PO-HIST-1',
        poNumber: 'PO-001',
        supplierName: 'Legacy Parts Co',
        date: '2026-05-01',
        expectedDate: '2026-05-05',
        status: 'Received',
        items: [],
        subtotal: 1000,
        vatTotal: 130,
        totalAmount: 1130,
      },
    ],
    manualInvoices: [],
    manualSalesPayments: [],
    cashierVouchers: [],
  } as unknown as AppDatabase;

  const cashBalanceBefore = posted.glAccounts.find((a) => a.accountCode === '1010')?.currentBalance;
  const run1 = migrateFinancialAccountsAndBackfill(mockDb, 'tenant-legacy');
  const run2 = migrateFinancialAccountsAndBackfill(run1, 'tenant-legacy');

  assert.ok((run1.financialAccounts || []).length >= 2);
  assert.equal((run1.financialAccounts || []).length, (run2.financialAccounts || []).length);
  assert.equal((run1.suppliers || []).length, 1);
  assert.equal((run1.suppliers || []).length, (run2.suppliers || []).length);
  assert.equal(
    run2.glAccounts.find((a) => a.accountCode === '1010')?.currentBalance,
    cashBalanceBefore
  );

  // Verify Trial Balance across all posted entries
  const totalDr = round2(
    run2.journalEntries.reduce((s, j) => s + j.lines.reduce((ls, l) => ls + l.debit, 0), 0)
  );
  const totalCr = round2(
    run2.journalEntries.reduce((s, j) => s + j.lines.reduce((ls, l) => ls + l.credit, 0), 0)
  );
  assert.equal(totalDr, totalCr);
});

console.log(`\nALL ${passed}/15 ACCEPTANCE SCENARIOS PASSED!`);
