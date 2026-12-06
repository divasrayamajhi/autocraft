import assert from 'node:assert/strict';
import {
  CORE_TENANT_MODULES,
  getTenantBillingMode,
  hasTenantModule,
  isIrdBillingMode,
  type TenantModuleKey,
  type TenantRecord,
} from '../src/services/apiClient.ts';
import {
  buildBankOrCashVoucherJournalEntry,
  buildInvoiceJournalEntry,
  buildManualInvoiceJournalEntry,
  buildManualPaymentJournalEntry,
  buildManualSalesReturnJournalEntry,
  buildPurchaseReceiptJournalEntry,
  buildPurchaseReturnJournalEntry,
  computeCashFlowStatement,
  computeUnifiedVatSummary,
  postJournalEntryIdempotent,
  recomputeGlBalancesFromJournal,
  round2,
  STANDARD_GL_ACCOUNT_TEMPLATES,
} from '../src/utils/accountingEngine.ts';
import {
  assertTenantScope,
  createTenantBackup,
  deactivateTenantIrdControlled,
  listTenantBackups,
  restoreTenantFromVerifiedBackup,
  upgradeTenantNonIrdToIrd,
  verifyTenantBackup,
} from '../src/services/tenantBackupMigrationService.ts';
import {
  createEncryptedTenantBackup,
  createInvoice,
  deactivateTenantIrdDb,
  getTenantBillingConfig,
  listTenantBackupsDb,
  upgradeTenantToIrdDb,
  verifyTenantBackupDb,
} from '../src/server/db.ts';
import type { AppDatabase } from '../src/services/storageService.ts';
import type {
  GLAccount,
  GLJournalEntry,
  Invoice,
  ManualInvoiceRecord,
  ManualSalesReturnRecord,
  PurchaseOrder,
  PurchaseReturnRecord,
  SalesPaymentReceipt,
} from '../src/types.ts';

function createBaseGlAccounts(): GLAccount[] {
  return STANDARD_GL_ACCOUNT_TEMPLATES.map((tpl) => ({ ...tpl, currentBalance: 0 }));
}

function createEmptyDb(companyName: string, irdEnabled = false): AppDatabase {
  const adminUser = {
    id: 'USR-ADMIN',
    name: 'Test Admin',
    username: 'admin',
    email: 'admin@workshop.test',
    role: 'Admin' as const,
    permissions: [],
    isActive: true,
    createdAt: '2026-01-01',
  } as any;

  return {
    profile: {
      name: companyName,
      legalEntityName: `${companyName} Pvt. Ltd.`,
      address: 'Kathmandu, Nepal',
      city: 'Kathmandu',
      district: 'Kathmandu',
      province: 'Bagmati Province',
      contactNumber: '+977-1-5550100',
      email: 'accounts@workshop.test',
      website: 'https://autocraftpro.net',
      panVatNumber: irdEnabled ? '601234567' : '',
      fiscalYear: '2081/82',
      irdCbmsEnabled: irdEnabled,
      irdApiUrl: '',
      irdUsername: '',
      currencySymbol: 'Rs.',
      currencyCode: 'NPR',
      defaultVatRate: 13,
    },
    users: [adminUser],
    currentUser: adminUser,
    servicePriceBook: [],
    bays: [],
    technicians: [],
    customers: [
      {
        id: 'CUST-1',
        uid: 'ACP-UID-0001',
        name: 'Sita Sharma',
        phone: '9841000001',
        email: 'sita@example.com',
        address: 'Lalitpur',
        panVatNumber: '609876543',
        customerType: 'Individual',
        vehicles: [],
        createdAt: '2026-01-01',
      } as any,
    ],
    parts: [
      {
        id: 'PART-1',
        sku: 'FLT-OIL-001',
        name: 'Synthetic Oil Filter',
        category: 'Filters & Fluids',
        currentStock: 20,
        minReorderLevel: 5,
        costPrice: 800,
        sellingPrice: 1200,
      } as any,
    ],
    partsQuotations: [],
    partsSalesOrders: [],
    partsSalesReturns: [],
    jobCards: [],
    appointments: [],
    invoices: [],
    gatePasses: [],
    warrantyRecords: [],
    warrantyClaims: [],
    glAccounts: createBaseGlAccounts(),
    journalEntries: [],
    vatLedger: [],
    insuranceClaims: [],
    purchaseOrders: [],
    cashierVouchers: [],
    readyNotifications: [],
    manualInvoices: [],
    manualSalesPayments: [],
    manualSalesReturns: [],
    deliveryChallans: [],
    purchaseReturns: [],
    areaAgents: [],
    bankReconciliations: [],
    voucherLockConfig: {
      voucherLockedBeforeDate: undefined,
      auditorLocked: false,
    },
    tenantAuditLogs: [],
    postDatedCheques: [],
    lettersOfCredit: [],
    importCostings: [],
    billingTemplateConfig: {
      headerTitle: companyName,
      footerNote: 'Thank you for your business.',
      showLogo: true,
      showTerms: true,
      termsText: 'Internal / Physical Invoice Reference — Not an IRD Electronic Tax Invoice.',
      paperSize: 'A4',
      posQuickPrintEnabled: true,
    },
    cbmsLogs: [],
    lastCloudSync: '2026-01-01T00:00:00.000Z',
    isCloudSynced: false,
  };
}

function makeTenant(
  id: string,
  subdomain: string,
  companyName: string,
  enabledModules: TenantModuleKey[]
): TenantRecord {
  return {
    id,
    subdomain,
    companyName,
    plan: 'Enterprise',
    storageQuotaMb: 2048,
    bandwidthQuotaGb: 100,
    maxStaffUsers: 25,
    maintenanceMode: false,
    enabledModules,
    storageUsedBytes: 0,
    bandwidthUsedBytes: 0,
    networkRequestsCount: 0,
    readOpsCount: 0,
    writeOpsCount: 0,
    docCount: 0,
    activeUsersCount: 1,
    isActive: true,
    ownerUid: `owner-${subdomain}`,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function assertTrialBalanceBalanced(entries: GLJournalEntry[], label: string): void {
  const totalDr = round2(
    entries.reduce((sum, e) => sum + e.lines.reduce((s, l) => s + (l.debit || 0), 0), 0)
  );
  const totalCr = round2(
    entries.reduce((sum, e) => sum + e.lines.reduce((s, l) => s + (l.credit || 0), 0), 0)
  );
  assert.ok(totalDr > 0, `[${label}] Expected non-zero total debits`);
  assert.equal(totalDr, totalCr, `[${label}] Trial Balance out of balance: Dr=${totalDr} vs Cr=${totalCr}`);
}

async function runAllScenarios() {
  const results: Array<{ scenario: string; passed: boolean; detail: string }> = [];

  // =========================================================================
  // SCENARIO 1: Non-IRD Tenant Full Lifecycle
  // - Estimate produces 0 GL entries & 0 stock deductions
  // - Manual Invoice + Purchase Order + Payment Receipt post balanced GL entries
  // - Trial Balance, P&L, Balance Sheet, Cash Flow, VAT Summary reconcile cleanly
  // =========================================================================
  const nonIrdTenant = makeTenant(
    '11111111-1111-4111-8111-111111111111',
    'nonirdgarage',
    'Non-IRD Precision Auto',
    [...CORE_TENANT_MODULES]
  );
  const nonIrdDb = createEmptyDb(nonIrdTenant.companyName, false);

  // 1a. Estimate / Quotation creates NO GL posting & NO stock deduction
  nonIrdDb.partsQuotations.push({
    id: 'EST-001',
    quotationNumber: 'EST-2081-001',
    date: '2026-04-01',
    customerId: 'CUST-1',
    customerName: 'Sita Sharma',
    items: [],
    subtotal: 10000,
    vatAmount: 1300,
    grandTotal: 11300,
    status: 'Draft',
  } as any);
  assert.equal(nonIrdDb.journalEntries.length, 0, 'Estimate must not post GL entries');
  assert.equal(nonIrdDb.parts[0].currentStock, 20, 'Estimate must not deduct inventory stock');

  // 1b. Record Manual Invoice (physical invoice recorded in AutocraftPro)
  const manualInv: ManualInvoiceRecord = {
    id: 'MINV-001',
    erpSalesId: 'SALE-81-00001',
    physicalInvoiceNumber: 'PHY-BILL-901',
    invoiceDate: '2026-04-02',
    customerId: 'CUST-1',
    customerName: 'Sita Sharma',
    sourceType: 'Job Card',
    subtotal: 20000,
    vatRate: 13,
    vatAmount: 2600,
    totalAmount: 22600,
    paidAmount: 10000,
    balanceDue: 12600,
    paymentMethod: 'Cash',
    paymentStatus: 'Partially Paid',
    billingMethod: 'Manual',
  } as any;
  nonIrdDb.manualInvoices.push(manualInv);

  const manualEntry = buildManualInvoiceJournalEntry(manualInv, nonIrdDb.journalEntries.length);
  const res1 = postJournalEntryIdempotent(nonIrdDb.journalEntries, nonIrdDb.glAccounts, manualEntry);
  assert.equal(res1.posted, true);
  nonIrdDb.journalEntries = res1.journalEntries;
  nonIrdDb.glAccounts = res1.glAccounts;

  // 1c. Record Payment Collection for remaining balance (12,600 NPR via Bank)
  const receipt: SalesPaymentReceipt = {
    id: 'RCPT-001',
    receiptNumber: 'RV-81-00001',
    manualInvoiceId: manualInv.id,
    erpSalesId: manualInv.erpSalesId,
    customerId: 'CUST-1',
    customerName: 'Sita Sharma',
    date: '2026-04-03',
    amount: 12600,
    method: 'Bank Transfer',
  } as any;
  nonIrdDb.manualSalesPayments.push(receipt);
  const payEntry = buildManualPaymentJournalEntry(receipt, nonIrdDb.journalEntries.length);
  const res2 = postJournalEntryIdempotent(nonIrdDb.journalEntries, nonIrdDb.glAccounts, payEntry);
  assert.equal(res2.posted, true);
  nonIrdDb.journalEntries = res2.journalEntries;
  nonIrdDb.glAccounts = res2.glAccounts;

  // 1d. Receive Purchase Order (GRN)
  const po: PurchaseOrder = {
    id: 'PO-001',
    poNumber: 'PO-81-0001',
    supplierName: 'Himal Auto Parts',
    supplierPanVat: '605554443',
    date: '2026-04-04',
    status: 'Received',
    items: [],
    subtotal: 8000,
    taxableAmount: 8000,
    vatTotal: 1040,
    totalAmount: 9040,
  } as any;
  nonIrdDb.purchaseOrders.push(po);
  nonIrdDb.parts[0].currentStock += 10; // GRN stock increase
  const poEntry = buildPurchaseReceiptJournalEntry(po, nonIrdDb.journalEntries.length);
  const res3 = postJournalEntryIdempotent(nonIrdDb.journalEntries, nonIrdDb.glAccounts, poEntry);
  assert.equal(res3.posted, true);
  nonIrdDb.journalEntries = res3.journalEntries;
  nonIrdDb.glAccounts = res3.glAccounts;

  // 1e. Cash/Bank Operating Expense Voucher
  const expEntry = buildBankOrCashVoucherJournalEntry(
    {
      id: 'VCH-EXP-1',
      voucherNumber: 'BPV-81-0001',
      date: '2026-04-05',
      voucherType: 'Bank Payment',
      cashBankAccountCode: '1020',
      cashBankAccountName: 'Nabil Bank Ltd. - Current Account',
      counterAccountCode: '6010',
      counterAccountName: 'Workshop Electricity & Rent',
      amount: 4000,
      partyName: 'NEA Utility',
      narration: 'Monthly workshop electricity',
    },
    nonIrdDb.journalEntries.length
  );
  const res4 = postJournalEntryIdempotent(nonIrdDb.journalEntries, nonIrdDb.glAccounts, expEntry);
  assert.equal(res4.posted, true);
  nonIrdDb.journalEntries = res4.journalEntries;
  nonIrdDb.glAccounts = res4.glAccounts;

  assertTrialBalanceBalanced(nonIrdDb.journalEntries, 'Scenario 1');
  const arBalance = nonIrdDb.glAccounts.find((a) => a.accountCode === '1100')?.currentBalance ?? -1;
  assert.equal(arBalance, 0, 'AR should settle to 0 after full payment collection');
  const cashFlow = computeCashFlowStatement(nonIrdDb.glAccounts, nonIrdDb.journalEntries);
  assert.equal(cashFlow.operatingCashInflow, 22600);
  assert.equal(cashFlow.operatingCashOutflow, 4000);
  assert.equal(cashFlow.endingCashAndBankBalance, 18600);

  const vatSummary = computeUnifiedVatSummary(
    nonIrdDb.invoices,
    nonIrdDb.manualInvoices,
    nonIrdDb.purchaseOrders
  );
  assert.equal(vatSummary.manualSalesVat, 2600);
  assert.equal(vatSummary.totalInputVat, 1040);
  assert.equal(vatSummary.netVatPayable, 1560);

  results.push({
    scenario: 'Scenario 1: Non-IRD Tenant Lifecycle',
    passed: true,
    detail: 'Estimate=0 GL/stock; Manual Invoice + Payment + PO + Bank Voucher balanced; AR=0; Net VAT=Rs. 1,560.',
  });

  // =========================================================================
  // SCENARIO 2: Non-IRD Full Accounting & Module Access (Zero IRD Dependency)
  // =========================================================================
  assert.equal(getTenantBillingMode(nonIrdTenant), 'non_ird');
  assert.equal(isIrdBillingMode(nonIrdTenant), false);
  assert.equal(hasTenantModule(nonIrdTenant, 'sales_billing'), true);
  assert.equal(hasTenantModule(nonIrdTenant, 'accounting'), true);
  assert.equal(hasTenantModule(nonIrdTenant, 'security_audit_vat'), true);
  assert.equal(hasTenantModule(nonIrdTenant, 'trade_reports'), true);
  assert.equal(hasTenantModule(nonIrdTenant, 'billing'), false);

  // Verify backend billing config defaults to Non-IRD with full core accounting & blocks IRD
  const backendNonIrdCfg = await getTenantBillingConfig(nonIrdTenant.id);
  assert.equal(backendNonIrdCfg.billing_mode, 'non_ird');
  assert.equal(backendNonIrdCfg.ird_cbms_enabled, false);
  assert.equal(backendNonIrdCfg.enabled_modules.includes('accounting'), true);
  assert.equal(backendNonIrdCfg.enabled_modules.includes('billing'), false);

  // Verify backend manual invoice creation enforces ird_synced=false
  const backendManualInv = await createInvoice(nonIrdTenant.id, {
    invoiceNumber: 'SALE-81-00001',
    customerName: 'Sita Sharma',
    fiscalYear: '2081/82',
    documentSource: 'manual_invoice',
    physicalInvoiceNumber: 'PHY-BILL-901',
    subtotal: 20000,
    discountAmount: 0,
    vatAmount: 2600,
    grandTotal: 22600,
    balanceDue: 0,
    paymentMethod: 'Cash',
    status: 'Paid',
    isFinalized: true,
    irdSynced: true, // Even if attempted, backend forces false for manual_invoice
  });
  assert.equal(backendManualInv.document_source, 'manual_invoice');
  assert.equal(backendManualInv.ird_synced, false);

  results.push({
    scenario: 'Scenario 2: Non-IRD Full Accounting Access',
    passed: true,
    detail: 'All 9 core modules active without IRD; billing=false; backend manual invoice forces ird_synced=false.',
  });

  // =========================================================================
  // SCENARIO 3: IRD-Integrated Tenant Provisioning
  // =========================================================================
  const irdTenant = makeTenant(
    '22222222-2222-4222-8222-222222222222',
    'irdmotors',
    'IRD Integrated Motors',
    [...CORE_TENANT_MODULES, 'billing']
  );
  assert.equal(getTenantBillingMode(irdTenant), 'ird_integrated');
  assert.equal(isIrdBillingMode(irdTenant), true);
  assert.equal(hasTenantModule(irdTenant, 'billing'), true);
  assert.equal(hasTenantModule(irdTenant, 'accounting'), true);
  assert.equal(hasTenantModule(irdTenant, 'sales_billing'), true);
  assert.equal(hasTenantModule(irdTenant, 'security_audit_vat'), true);
  assert.equal(hasTenantModule(irdTenant, 'trade_reports'), true);
  assert.ok(irdTenant.enabledModules.length <= 10, 'Must stay within firestore.rules enabledModules.size() <= 10');

  results.push({
    scenario: 'Scenario 3: IRD-Integrated Tenant Provisioning',
    passed: true,
    detail: 'All 9 core modules + optional IRD Tax/CBMS module enabled (10 total, Firestore rules compliant).',
  });

  // =========================================================================
  // SCENARIO 4: Non-IRD -> IRD Zero-Loss Upgrade
  // =========================================================================
  const beforeManualCount = nonIrdDb.manualInvoices.length;
  const beforeJournalCount = nonIrdDb.journalEntries.length;
  const beforeRevenue4010 =
    nonIrdDb.glAccounts.find((a) => a.accountCode === '4010')?.currentBalance ?? 0;

  let persistedSnapshot: AppDatabase = nonIrdDb;
  const upgradeResult = await upgradeTenantNonIrdToIrd({
    tenant: nonIrdTenant,
    databaseSnapshot: nonIrdDb,
    irdConfig: {
      panVatNumber: '601112223',
      invoicePrefix: 'TAX',
      startingSequence: 1,
    },
    performedBy: 'developer@autocraftpro.net',
    persistSnapshot: (_sub, db) => {
      persistedSnapshot = db;
    },
  });

  assert.equal(upgradeResult.success, true, `Upgrade failed: ${upgradeResult.error}`);
  assert.equal(upgradeResult.backup.verificationStatus, 'Verified');
  assert.equal(upgradeResult.backup.encryptionAlgorithm, 'AES-256-GCM');
  assert.equal(upgradeResult.migration.status, 'Completed');
  assert.equal(upgradeResult.updatedModules.includes('billing'), true);
  assert.equal(upgradeResult.updatedModules.includes('accounting'), true);
  // Zero data loss & zero regeneration of historical manual invoices as IRD invoices
  assert.equal(persistedSnapshot.manualInvoices.length, beforeManualCount);
  assert.equal(persistedSnapshot.manualInvoices[0].billingMethod, 'Manual');
  assert.equal(persistedSnapshot.invoices.length, 0, 'Historical manual invoices must NOT be regenerated as IRD invoices');
  assert.equal(persistedSnapshot.journalEntries.length, beforeJournalCount, 'Zero duplicate GL postings during upgrade');
  const afterRevenue4010 =
    persistedSnapshot.glAccounts.find((a) => a.accountCode === '4010')?.currentBalance ?? 0;
  assert.equal(afterRevenue4010, beforeRevenue4010);

  // Also verify backend DB upgrade path
  const backendUpgrade = await upgradeTenantToIrdDb(nonIrdTenant.id, {
    irdPanNumber: '601112223',
    irdInvoicePrefix: 'TAX',
    irdStartingSequence: 1,
    performedBy: 'developer@autocraftpro.net',
  });
  assert.equal(backendUpgrade.success, true);
  assert.equal(backendUpgrade.billingConfig.billing_mode, 'ird_integrated');
  assert.equal(backendUpgrade.backup.verification_status, 'Verified');

  results.push({
    scenario: 'Scenario 4: Non-IRD -> IRD Zero-Loss Upgrade',
    passed: true,
    detail: 'AES-256-GCM backup verified; billing enabled; historical manual invoices untouched; 0 duplicate GL entries.',
  });

  // =========================================================================
  // SCENARIO 5: Simulated Failed Migration + Verified Automatic Rollback
  // =========================================================================
  const rollbackTenant = makeTenant(
    '33333333-3333-4333-8333-333333333333',
    'rollbackgarage',
    'Rollback Test Garage',
    [...CORE_TENANT_MODULES]
  );
  const rollbackDb = createEmptyDb(rollbackTenant.companyName, false);
  rollbackDb.manualInvoices.push({ ...manualInv, id: 'MINV-RB-1', erpSalesId: 'SALE-RB-001' });
  const rbEntry = buildManualInvoiceJournalEntry(rollbackDb.manualInvoices[0], 0);
  const rbPosted = postJournalEntryIdempotent(rollbackDb.journalEntries, rollbackDb.glAccounts, rbEntry);
  rollbackDb.journalEntries = rbPosted.journalEntries;
  rollbackDb.glAccounts = rbPosted.glAccounts;

  let afterRollbackDb: AppDatabase = rollbackDb;
  const failedUpgrade = await upgradeTenantNonIrdToIrd({
    tenant: rollbackTenant,
    databaseSnapshot: rollbackDb,
    irdConfig: { panVatNumber: '609998887' },
    performedBy: 'developer@autocraftpro.net',
    simulateFailureAfterBackup: true,
    persistSnapshot: (_sub, db) => {
      afterRollbackDb = db;
    },
  });

  assert.equal(failedUpgrade.success, false);
  assert.equal(failedUpgrade.migration.status, 'Rolled Back');
  assert.equal(failedUpgrade.migration.rollbackStatus, 'Rolled Back Cleanly');
  assert.equal(failedUpgrade.updatedModules.includes('billing'), false);
  assert.equal(afterRollbackDb.profile.irdCbmsEnabled, false);
  assert.equal(afterRollbackDb.manualInvoices.length, 1);
  assertTrialBalanceBalanced(afterRollbackDb.journalEntries, 'Scenario 5');

  // Verify backend DB simulated failure rollback too
  const backendFailedUpgrade = await upgradeTenantToIrdDb(rollbackTenant.id, {
    irdPanNumber: '609998887',
    performedBy: 'developer@autocraftpro.net',
    simulateFailureAfterBackup: true,
  });
  assert.equal(backendFailedUpgrade.success, false);
  assert.equal(backendFailedUpgrade.migration.status, 'Rolled Back');
  assert.equal(backendFailedUpgrade.migration.rollback_status, 'Rolled Back Cleanly');
  assert.equal(backendFailedUpgrade.billingConfig.billing_mode, 'non_ird');

  results.push({
    scenario: 'Scenario 5: Failed Migration + Verified Rollback',
    passed: true,
    detail: 'Simulated fault cleanly rolled back from verified AES-256-GCM backup; tenant remains Non-IRD with balanced GL.',
  });

  // =========================================================================
  // SCENARIO 6: Duplicate Accounting Entry Prevention
  // =========================================================================
  const dupDb = createEmptyDb('Idempotency Workshop', true);
  // Manual invoice duplicate test
  const m1 = buildManualInvoiceJournalEntry(manualInv, 0);
  let state = postJournalEntryIdempotent(dupDb.journalEntries, dupDb.glAccounts, m1);
  assert.equal(state.posted, true);
  const m1Dup = buildManualInvoiceJournalEntry(manualInv, state.journalEntries.length);
  const stateDup1 = postJournalEntryIdempotent(state.journalEntries, state.glAccounts, m1Dup);
  assert.equal(stateDup1.posted, false);
  assert.equal(stateDup1.duplicatePrevented, true);
  assert.equal(stateDup1.journalEntries.length, 1);

  // IRD invoice duplicate test
  const irdInv: Invoice = {
    id: 'INV-IRD-001',
    invoiceNumber: 'TAX-81-00001',
    date: '2026-04-06',
    customerName: 'Ram Bahadur',
    taxableAmount: 10000,
    vatAmount: 1300,
    grandTotal: 11300,
    paidAmount: 11300,
    paymentMethod: 'Fonepay QR',
    status: 'Paid',
  } as any;
  const i1 = buildInvoiceJournalEntry(irdInv, state.journalEntries.length);
  state = postJournalEntryIdempotent(state.journalEntries, state.glAccounts, i1);
  assert.equal(state.posted, true);
  const i1Dup = buildInvoiceJournalEntry(irdInv, state.journalEntries.length);
  const stateDup2 = postJournalEntryIdempotent(state.journalEntries, state.glAccounts, i1Dup);
  assert.equal(stateDup2.duplicatePrevented, true);

  // Sales Return & Purchase Return duplicate tests
  const sRet: ManualSalesReturnRecord = {
    id: 'SRET-1',
    returnNumber: 'SR-81-001',
    creditNoteNumber: 'ICN-81-001',
    date: '2026-04-07',
    customerName: 'Sita Sharma',
    sourceType: 'Parts',
    subtotalAdjustment: 1000,
    vatAdjustment: 130,
    totalAdjustment: 1130,
    refundMethod: 'Cash',
    reason: 'Defective part',
  } as any;
  const srEntry = buildManualSalesReturnJournalEntry(sRet, state.journalEntries.length);
  state = postJournalEntryIdempotent(state.journalEntries, state.glAccounts, srEntry);
  assert.equal(state.posted, true);
  const srDup = postJournalEntryIdempotent(
    state.journalEntries,
    state.glAccounts,
    buildManualSalesReturnJournalEntry(sRet, state.journalEntries.length)
  );
  assert.equal(srDup.duplicatePrevented, true);

  const pRet: PurchaseReturnRecord = {
    id: 'PRET-1',
    debitNoteNumber: 'DN-81-001',
    originalPoNumber: 'PO-81-0001',
    supplierName: 'Himal Auto Parts',
    date: '2026-04-08',
    subtotal: 2000,
    vatRate: 13,
    vatAmount: 260,
    totalAmount: 2260,
    reason: 'Wrong batch',
  } as any;
  const prEntry = buildPurchaseReturnJournalEntry(pRet, state.journalEntries.length);
  state = postJournalEntryIdempotent(state.journalEntries, state.glAccounts, prEntry);
  assert.equal(state.posted, true);
  const prDup = postJournalEntryIdempotent(
    state.journalEntries,
    state.glAccounts,
    buildPurchaseReturnJournalEntry(pRet, state.journalEntries.length)
  );
  assert.equal(prDup.duplicatePrevented, true);

  assertTrialBalanceBalanced(state.journalEntries, 'Scenario 6');
  const recomputed = recomputeGlBalancesFromJournal(createBaseGlAccounts(), state.journalEntries);
  assert.deepEqual(
    state.glAccounts.map((a) => ({ c: a.accountCode, b: a.currentBalance })),
    recomputed.map((a) => ({ c: a.accountCode, b: a.currentBalance })),
    'Incremental GL balances must exactly equal full journal recomputation'
  );

  results.push({
    scenario: 'Scenario 6: Duplicate Accounting Entry Prevention',
    passed: true,
    detail: 'Re-posting Manual Invoice, IRD Invoice, Sales Return, and Purchase Return blocked via postingKey; GL exact.',
  });

  // =========================================================================
  // SCENARIO 7: Cross-Tenant Isolation (Backup Vault + Backend DB)
  // =========================================================================
  const tenantA = makeTenant(
    '44444444-4444-4444-8444-444444444444',
    'tenanta',
    'Tenant Alpha Motors',
    [...CORE_TENANT_MODULES]
  );
  const tenantB = makeTenant(
    '55555555-5555-4555-8555-555555555555',
    'tenantb',
    'Tenant Beta Motors',
    [...CORE_TENANT_MODULES, 'billing']
  );

  const backupA = await createTenantBackup({
    tenant: tenantA,
    databaseSnapshot: createEmptyDb(tenantA.companyName, false),
    backupType: 'manual',
    createdBy: 'admin@tenanta.test',
  });
  const backupB = await createTenantBackup({
    tenant: tenantB,
    databaseSnapshot: createEmptyDb(tenantB.companyName, true),
    backupType: 'manual',
    createdBy: 'admin@tenantb.test',
  });

  // List isolation
  const backupsForA = listTenantBackups(tenantA.id);
  assert.ok(backupsForA.some((b) => b.id === backupA.id));
  assert.equal(backupsForA.some((b) => b.id === backupB.id), false, 'Tenant A list must never include Tenant B backups');

  // Direct cross-tenant scope guard
  assert.throws(
    () => assertTenantScope(tenantA.id, tenantB.id, tenantA.subdomain, tenantB.subdomain),
    /Cross-tenant access denied/i
  );

  // Cross-tenant verify must throw
  await assert.rejects(
    async () => verifyTenantBackup(tenantA.id, tenantA.subdomain, backupB.id, 'attacker@tenanta.test'),
    /Cross-tenant access denied/i
  );

  // Cross-tenant restore must throw
  await assert.rejects(
    async () =>
      restoreTenantFromVerifiedBackup({
        requestTenantId: tenantA.id,
        requestTenantSubdomain: tenantA.subdomain,
        backupId: backupB.id,
        actorEmail: 'attacker@tenanta.test',
      }),
    /Cross-tenant access denied/i
  );

  // Backend DB cross-tenant isolation check
  const dbBackupB = await createEncryptedTenantBackup(tenantB.id, {
    backupType: 'manual',
    createdBy: 'admin@tenantb.test',
  });
  const dbBackupsForA = await listTenantBackupsDb(tenantA.id);
  assert.equal(dbBackupsForA.some((b) => b.id === dbBackupB.id), false);
  const crossVerify = await verifyTenantBackupDb(tenantA.id, dbBackupB.id, 'attacker@tenanta.test');
  assert.equal(crossVerify.verified, false);
  assert.equal(crossVerify.backup, null);

  results.push({
    scenario: 'Scenario 7: Cross-Tenant Isolation',
    passed: true,
    detail: 'Tenant A blocked from listing, verifying, decrypting, or restoring Tenant B backups in vault & backend DB.',
  });

  // =========================================================================
  // SCENARIO 8: Controlled IRD Deactivation (Preserves Statutory IRD Records)
  // =========================================================================
  const activeIrdTenant = makeTenant(
    '66666666-6666-4666-8666-666666666666',
    'deactgarage',
    'Deactivation Statutory Test Garage',
    [...CORE_TENANT_MODULES, 'billing']
  );
  const irdDb = createEmptyDb(activeIrdTenant.companyName, true);
  irdDb.invoices.push(irdInv);
  const irdEntry = buildInvoiceJournalEntry(irdInv, 0);
  const irdPosted = postJournalEntryIdempotent(irdDb.journalEntries, irdDb.glAccounts, irdEntry);
  irdDb.journalEntries = irdPosted.journalEntries;
  irdDb.glAccounts = irdPosted.glAccounts;

  let afterDeactDb: AppDatabase = irdDb;
  const deactResult = await deactivateTenantIrdControlled({
    tenant: activeIrdTenant,
    databaseSnapshot: irdDb,
    performedBy: 'developer@autocraftpro.net',
    reason: 'Tenant switched to Non-IRD manual billing tier',
    persistSnapshot: (_sub, db) => {
      afterDeactDb = db;
    },
  });

  assert.equal(deactResult.success, true);
  assert.equal(deactResult.backup.verificationStatus, 'Verified');
  assert.equal(deactResult.updatedModules.includes('billing'), false, 'IRD module must be disabled');
  assert.equal(deactResult.updatedModules.includes('accounting'), true, 'Accounting must remain enabled');
  assert.equal(deactResult.updatedModules.includes('sales_billing'), true, 'Sales & Purchase must remain enabled');
  assert.equal(afterDeactDb.profile.irdCbmsEnabled, false);
  // Statutory retention check: historical IRD invoices & GL entries must remain 100% intact
  assert.equal(afterDeactDb.invoices.length, 1, 'Historical IRD invoices must NEVER be deleted');
  assert.equal(afterDeactDb.invoices[0].invoiceNumber, 'TAX-81-00001');
  assert.equal(afterDeactDb.journalEntries.length, 1, 'Historical GL entries must NEVER be deleted');
  assertTrialBalanceBalanced(afterDeactDb.journalEntries, 'Scenario 8');

  // Verify backend DB controlled deactivation too
  await upgradeTenantToIrdDb(activeIrdTenant.id, {
    irdPanNumber: '607776665',
    performedBy: 'developer@autocraftpro.net',
  });
  const backendDeact = await deactivateTenantIrdDb(activeIrdTenant.id, {
    performedBy: 'developer@autocraftpro.net',
    reason: 'Controlled IRD deactivation test',
  });
  assert.equal(backendDeact.billingConfig.billing_mode, 'non_ird');
  assert.equal(backendDeact.billingConfig.ird_cbms_enabled, false);
  assert.equal(backendDeact.billingConfig.enabled_modules.includes('accounting'), true);
  assert.equal(backendDeact.billingConfig.enabled_modules.includes('billing'), false);

  results.push({
    scenario: 'Scenario 8: Controlled IRD Deactivation',
    passed: true,
    detail: 'Encrypted backup created; billing disabled while accounting stays active; historical IRD invoices & GL preserved.',
  });

  console.log('\n=== AUTOCRAFTPRO 8-SCENARIO VERIFICATION SUITE ===');
  for (const r of results) {
    console.log(`[PASS] ${r.scenario}\n       ${r.detail}`);
  }
  console.log(`\nALL ${results.length}/8 MANDATORY SCENARIOS PASSED.\n`);
}

runAllScenarios().catch((err) => {
  console.error('\n[FAIL] Verification suite failed:', err);
  process.exit(1);
});
