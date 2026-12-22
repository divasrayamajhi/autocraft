import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, isFirestoreQuotaError, OperationType } from '../firebase';
import { AppDatabase } from './storageService';
import {
  Appointment,
  CashierVoucher,
  Customer,
  GatePass,
  GLAccount,
  GLJournalEntry,
  InsuranceClaim,
  Invoice,
  JobCard,
  PartsQuotation,
  PartsSalesOrder,
  PartsSalesReturn,
  PurchaseOrder,
  ReadyNotificationLog,
  ServicePriceItem,
  SparePart,
  StaffVerificationStatus,
  Technician,
  UserAccount,
  VatLedgerEntry,
  WarrantyClaim,
  WarrantyRecord,
  WorkshopBay,
  WorkshopProfile,
  ManualInvoiceRecord,
  SalesPaymentReceipt,
  ManualSalesReturnRecord,
  FinancialAccount,
  PaymentAllocation,
  ExpenseRecord,
  SupplierPaymentRecord,
  CashierDayCloseRecord,
  ConcurrencyConflict,
  FixedAsset,
  FixedAssetTaxPoolOpening,
  PostedDepreciationRun,
  LoanAccount,
  PostedLoanInterestRun,
  DraftInvoice,
  PayrollEmployee,
  PayrollRun,
  PayrollTaxSlab,
  TdsRateConfig,
  TdsLedgerEntry,
  TdsDepositVoucher,
  ExciseRateConfig,
  ExciseLedgerEntry,
  ExciseReturnFiling,
  AdvanceTaxInstallment,
  CustomerTdsCredit,
  BillOfMaterial,
  ProductionRun,
  StockBatch,
  SerialUnitRecord,
  OpeningBalancesState,
  VatPeriodFiling,
  AuditReportConfig,
  DocumentAttachment,
  BillingTemplateConfig,
} from '../types';

export const COLLECTIONS = {
  workshopProfiles: 'workshop_profiles',
  staffAccounts: 'staff_accounts',
  workshopMasters: 'workshop_masters',
  customers: 'customers',
  spareParts: 'spare_parts',
  jobCards: 'job_cards',
  appointments: 'appointments',
  invoices: 'invoices',
  gatePasses: 'gate_passes',
  partsOperations: 'parts_operations',
  accountingRecords: 'accounting_records',
  warrantyAndNotifications: 'warranty_and_notifications',
  salesBillingRecords: 'sales_billing_records',
} as const;

type CollectionName = (typeof COLLECTIONS)[keyof typeof COLLECTIONS];

const VALID_ROLES = new Set([
  'Admin',
  'Service Advisor',
  'Billing Cashier',
  'Parts Manager',
  'Technician',
]);

const VALID_INVOICE_STATUSES = new Set(['Paid', 'Partially Paid', 'Unpaid', 'Voided']);
const VALID_GATE_PASS_STATUSES = new Set(['Cleared for Exit', 'Exited', 'On Hold']);

// Strictly append-only posted ledger types (never updated or deleted once written)
const APPEND_ONLY_ACCOUNTING_TYPES = new Set([
  'journal_entry',
  'vat_ledger',
  'cashier_voucher',
  'supplier_payment',
  'cashier_day_close',
  'loan_interest_run',
]);

const APPEND_ONLY_SALES_TYPES = new Set(['sales_payment', 'sales_return_note']);

// Collections protected by optimistic concurrency version checks in firestore.rules
const VERSIONED_COLLECTIONS = new Set<CollectionName>([
  COLLECTIONS.customers,
  COLLECTIONS.spareParts,
  COLLECTIONS.jobCards,
  COLLECTIONS.invoices,
  COLLECTIONS.accountingRecords,
  COLLECTIONS.salesBillingRecords,
]);

const extractRecordLabel = (colName: CollectionName, fields?: Record<string, unknown>): string => {
  if (!fields) return colName;
  const candidate =
    fields.invoiceNumber ||
    fields.jobCardNumber ||
    fields.docNumber ||
    fields.erpSalesId ||
    fields.partNumber ||
    fields.name ||
    fields.customerName ||
    fields.id;
  return String(candidate || colName);
};

/**
 * Verbatim enforcement of blueprint pattern `^[a-zA-Z0-9_\\-]+$` and maxLength 128.
 * Prefixes new documents with the user's UID segment so two accounts never collide
 * on shared demo IDs (e.g. CUST-01, USR-01, PART-01).
 */
export const toSafeDocId = (prefix: string, rawId: string, uid?: string): string => {
  const cleaned = String(rawId || 'item')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 80);
  const uidPart = uid
    ? `u_${uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)}_`
    : '';
  const combined = `${uidPart}${prefix}_${cleaned || 'doc'}`;
  return combined.slice(0, 128);
};

const clampString = (value: unknown, maxLen: number, fallback = ''): string => {
  const str = typeof value === 'string' ? value.trim() : String(value ?? '').trim();
  const effective = str.length > 0 ? str : fallback;
  return effective.slice(0, maxLen);
};

const clampEmail = (value: unknown, fallback: string): string => {
  const str = typeof value === 'string' ? value.trim() : '';
  return str.length >= 3 ? str.slice(0, 254) : fallback.slice(0, 254);
};

const toSafeNumber = (value: unknown, fallback = 0): number => {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
};

/**
 * Recursively removes undefined values and non-finite numbers so native Firestore Maps/Lists
 * never fail serialization. Never uses JSON.stringify for storage.
 */
const sanitizeForFirestore = (input: unknown): unknown => {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? input : 0;
  if (typeof input === 'string' || typeof input === 'boolean') return input;
  if (Array.isArray(input)) {
    return input
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item));
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      if (val !== undefined) {
        out[key] = sanitizeForFirestore(val);
      }
    }
    return out;
  }
  return String(input);
};

/**
 * Deterministic key-sorted JSON serializer so Firestore maps (alphabetical key order)
 * and JavaScript object literals (insertion order) always produce identical fingerprints.
 */
const canonicalStringify = (value: unknown): string => {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`)
    .join(',')}}`;
};

/**
 * Evaluates whether an existing Firestore document is already in a terminal/immutable
 * state enforced by firestore.rules so syncDatabaseDiff never submits forbidden updates/deletes.
 */
const classifyCloudTerminalState = (
  colName: CollectionName,
  raw: Record<string, unknown>
): { irdLocked: boolean; terminalUpdate: boolean; terminalDelete: boolean } => {
  if (colName === COLLECTIONS.invoices) {
    // Statutory Nepal IRD Rule: NO invoice may ever be hard-deleted.
    // Controlled updates (payment settlement, print-count tracking, CBMS sync ACK, or formal Void cancellation)
    // are allowed by firestore.rules while invoiceNumber, grandTotal, and line items remain immutable.
    return {
      irdLocked: true,
      terminalUpdate: false,
      terminalDelete: true,
    };
  }
  if (colName === COLLECTIONS.jobCards) {
    const isClosed = raw.isClosed === true;
    return { irdLocked: false, terminalUpdate: isClosed, terminalDelete: isClosed };
  }
  if (colName === COLLECTIONS.gatePasses) {
    const isExited = String(raw.status || '') === 'Exited';
    return { irdLocked: false, terminalUpdate: isExited, terminalDelete: isExited };
  }
  if (colName === COLLECTIONS.appointments) {
    const isCancelled = String(raw.status || '') === 'Cancelled';
    return { irdLocked: false, terminalUpdate: isCancelled, terminalDelete: false };
  }
  if (colName === COLLECTIONS.accountingRecords) {
    const isAppendOnly = APPEND_ONLY_ACCOUNTING_TYPES.has(String(raw.recordType || ''));
    return { irdLocked: isAppendOnly, terminalUpdate: isAppendOnly, terminalDelete: isAppendOnly };
  }
  if (colName === COLLECTIONS.salesBillingRecords) {
    const isAppendOnly = APPEND_ONLY_SALES_TYPES.has(String(raw.recordType || ''));
    return { irdLocked: isAppendOnly, terminalUpdate: isAppendOnly, terminalDelete: isAppendOnly };
  }
  return { irdLocked: false, terminalUpdate: false, terminalDelete: false };
};

interface PreparedDoc {
  collectionName: CollectionName;
  docId: string;
  fields: Record<string, unknown>; // Excludes ownerUid, createdAt, updatedAt
  fingerprint: string;
  isTerminal?: boolean;
}

const buildAllPreparedDocs = (
  uid: string,
  state: AppDatabase,
  existingKeys: Set<string>
): PreparedDoc[] => {
  const docsByKey = new Map<string, PreparedDoc>();

  // Prefer an already-loaded legacy docId if this user already owns it; otherwise use UID-scoped docId
  const resolveDocId = (collectionName: CollectionName, prefix: string, rawId: string): string => {
    const legacyId = toSafeDocId(prefix, rawId);
    if (existingKeys.has(`${collectionName}/${legacyId}`)) {
      return legacyId;
    }
    return toSafeDocId(prefix, rawId, uid);
  };

  const pushDoc = (
    collectionName: CollectionName,
    docId: string,
    fields: Record<string, unknown>,
    isTerminal = false
  ) => {
    const sanitized = sanitizeForFirestore(fields) as Record<string, unknown>;
    docsByKey.set(`${collectionName}/${docId}`, {
      collectionName,
      docId,
      fields: sanitized,
      fingerprint: canonicalStringify(sanitized),
      isTerminal,
    });
  };

  // 1. Workshop Profile
  const p = state.profile;
  if (p) {
    const profileDocId = toSafeDocId('profile', uid);
    pushDoc(COLLECTIONS.workshopProfiles, profileDocId, {
      id: profileDocId,
      name: clampString(p.name, 160, 'AutoCraft Pro Workshop'),
      legalEntityName: clampString(p.legalEntityName || p.name, 200, 'AutoCraft Pro Pvt. Ltd.'),
      panVatNumber: clampString(p.panVatNumber, 40, '000000000'),
      address: clampString(p.address, 240, 'Kathmandu'),
      city: clampString(p.city, 100, 'Kathmandu'),
      contactNumber: clampString(p.contactNumber, 80, '+977-1-0000000'),
      email: clampEmail(p.email, 'admin@autocraftpro.net'),
      fiscalYear: clampString(p.fiscalYear, 30, '2081/2082'),
      defaultVatRate: Math.min(100, Math.max(0, toSafeNumber(p.defaultVatRate, 13))),
      data: p,
    });
  }

  // 2. Staff Accounts (strip plaintext passwords before persisting to cloud)
  (state.users || []).forEach((u) => {
    const cleanUserId = String(u.id || u.username || 'USR-01')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 128) || 'USR-01';
    const docId = resolveDocId(COLLECTIONS.staffAccounts, 'staff', cleanUserId);
    const role = VALID_ROLES.has(u.role) ? u.role : 'Service Advisor';
    const packedPermissions: Record<string, unknown> = {
      ...(u.permissions || {}),
      ...(u.verificationStatus ? { _verificationStatus: u.verificationStatus } : {}),
      ...(u.requestedBy ? { _requestedBy: u.requestedBy } : {}),
      ...(u.requestedAt ? { _requestedAt: u.requestedAt } : {}),
      ...(u.approvedBy ? { _approvedBy: u.approvedBy } : {}),
      ...(u.approvedAt ? { _approvedAt: u.approvedAt } : {}),
      ...(u.rejectionReason ? { _rejectionReason: u.rejectionReason } : {}),
    };
    const fields: Record<string, unknown> = {
      id: cleanUserId,
      name: clampString(u.name, 120, 'Workshop Staff'),
      username: clampString(u.username, 64, 'staff'),
      email: clampEmail(u.email, `${u.username || 'staff'}@autocraftpro.net`),
      phone: clampString(u.phone, 40, ''),
      role,
      isActive: u.verificationStatus === 'Pending Developer Approval' || u.verificationStatus === 'Rejected'
        ? false
        : Boolean(u.isActive),
      permissions: packedPermissions,
    };
    pushDoc(COLLECTIONS.staffAccounts, docId, fields);
  });

  // 3. Workshop Masters (Service Price Book, Bays, Technicians)
  (state.servicePriceBook || []).forEach((srv) => {
    const safeId = resolveDocId(COLLECTIONS.workshopMasters, 'srv', srv.id || srv.code);
    pushDoc(COLLECTIONS.workshopMasters, safeId, {
      id: safeId,
      masterType: 'service_price',
      name: clampString(srv.name, 200, 'Workshop Service'),
      data: srv,
    });
  });
  (state.bays || []).forEach((bay) => {
    const safeId = resolveDocId(COLLECTIONS.workshopMasters, 'bay', bay.id || bay.bayNumber);
    pushDoc(COLLECTIONS.workshopMasters, safeId, {
      id: safeId,
      masterType: 'bay',
      name: clampString(bay.name || bay.bayNumber, 200, 'Service Bay'),
      data: bay,
    });
  });
  (state.technicians || []).forEach((tech) => {
    const safeId = resolveDocId(COLLECTIONS.workshopMasters, 'tech', tech.id || tech.name);
    pushDoc(COLLECTIONS.workshopMasters, safeId, {
      id: safeId,
      masterType: 'technician',
      name: clampString(tech.name, 200, 'Technician'),
      data: tech,
    });
  });

  // 4. Customers
  (state.customers || []).forEach((c) => {
    const safeId = resolveDocId(COLLECTIONS.customers, 'cust', c.id);
    const totalVisits = (c.vehicles || []).reduce(
      (sum, v) => sum + toSafeNumber(v?.totalServiceCount, 0),
      0
    );
    const fields: Record<string, unknown> = {
      id: safeId,
      name: clampString(c.name, 160, 'Walk-in Customer'),
      phone: clampString(c.phone, 40, ''),
      email: clampString(c.email, 254, ''),
      panVatNumber: clampString(c.panVatNumber || c.panNumber, 40, ''),
      customerType: clampString(c.customerType, 60, 'Individual'),
      totalVisits,
      totalSpent: toSafeNumber(c.totalSpent, 0),
      data: c,
    };
    pushDoc(COLLECTIONS.customers, safeId, fields);
  });

  // 5. Spare Parts
  (state.parts || []).forEach((part) => {
    const safeId = resolveDocId(COLLECTIONS.spareParts, 'part', part.id || part.partNumber);
    pushDoc(COLLECTIONS.spareParts, safeId, {
      id: safeId,
      partNumber: clampString(part.partNumber, 80, safeId),
      name: clampString(part.name, 200, 'Spare Part'),
      category: clampString(part.category, 80, 'General'),
      currentStock: toSafeNumber(part.currentStock, 0),
      minReorderLevel: toSafeNumber(part.minReorderLevel, 0),
      sellingPrice: toSafeNumber(part.sellingPrice, 0),
      data: part,
    });
  });

  // 6. Job Cards
  (state.jobCards || []).forEach((jc) => {
    const safeId = resolveDocId(COLLECTIONS.jobCards, 'jc', jc.id || jc.jobCardNumber);
    const laborTotal = (jc.laborItems || []).reduce(
      (s, l) => s + toSafeNumber(l.totalAmount ?? toSafeNumber(l.hours ?? l.hoursEstimated, 1) * toSafeNumber(l.ratePerHour, 0), 0),
      0
    );
    const partsTotal = (jc.partsItems || jc.partsRequested || []).reduce(
      (s, p) => s + toSafeNumber(p.totalAmount ?? toSafeNumber(p.quantity, 0) * toSafeNumber(p.unitPrice, 0), 0),
      0
    );
    const isClosed = Boolean(jc.isLocked && jc.status === 'Delivered');
    pushDoc(
      COLLECTIONS.jobCards,
      safeId,
      {
        id: safeId,
        jobCardNumber: clampString(jc.jobCardNumber, 80, safeId),
        status: clampString(jc.status, 80, 'Received'),
        customerName: clampString(jc.customerName, 160, 'Customer'),
        vehicleReg: clampString(jc.vehicle?.registrationNumber, 60, 'UNREGISTERED'),
        isClosed,
        grandTotal: Math.round((laborTotal + partsTotal) * 100) / 100,
        data: jc,
      },
      isClosed
    );
  });

  // 7. Appointments
  (state.appointments || []).forEach((apt) => {
    const safeId = resolveDocId(COLLECTIONS.appointments, 'apt', apt.id);
    const status = clampString(apt.status, 60, 'Scheduled');
    pushDoc(
      COLLECTIONS.appointments,
      safeId,
      {
        id: safeId,
        customerName: clampString(apt.customerName, 160, 'Customer'),
        vehicleReg: clampString(apt.vehicleReg, 60, 'UNREGISTERED'),
        scheduledDate: clampString(apt.scheduledDate, 40, new Date().toISOString().slice(0, 10)),
        status,
        data: apt,
      },
      status === 'Cancelled'
    );
  });

  // 8. Invoices
  (state.invoices || []).forEach((inv) => {
    const safeId = resolveDocId(COLLECTIONS.invoices, 'inv', inv.id || inv.invoiceNumber);
    const rawStatus = inv.status || inv.paymentStatus || 'Unpaid';
    const status = VALID_INVOICE_STATUSES.has(rawStatus) ? rawStatus : 'Unpaid';
    const fields: Record<string, unknown> = {
      id: safeId,
      invoiceNumber: clampString(inv.invoiceNumber, 80, safeId),
      status,
      customerName: clampString(inv.customerName, 160, 'Customer'),
      grandTotal: toSafeNumber(inv.grandTotal, 0),
      balanceDue: toSafeNumber(inv.balanceDue, 0),
      discountAmount: toSafeNumber(inv.discountTotal ?? inv.totalDiscount, 0),
      isLocked: Boolean(inv.isLocked),
      data: inv,
    };
    if (inv.discountType === 'percent' || inv.discountType === 'amount') {
      fields.discountType = inv.discountType;
    }
    if (inv.discountValue !== undefined && Number.isFinite(Number(inv.discountValue))) {
      fields.discountValue = Number(inv.discountValue);
    }
    // Invoices are never hard-deleted; controlled post-issue updates (payment, print count, CBMS sync, void) remain syncable.
    pushDoc(COLLECTIONS.invoices, safeId, fields, false);
  });

  // 9. Gate Passes
  (state.gatePasses || []).forEach((gp) => {
    const safeId = resolveDocId(COLLECTIONS.gatePasses, 'gp', gp.id || gp.passNumber);
    const status = VALID_GATE_PASS_STATUSES.has(gp.status) ? gp.status : 'Cleared for Exit';
    pushDoc(
      COLLECTIONS.gatePasses,
      safeId,
      {
        id: safeId,
        passNumber: clampString(gp.passNumber, 80, safeId),
        invoiceNumber: clampString(gp.invoiceNumber, 80, 'N/A'),
        vehicleReg: clampString(gp.vehicleReg, 60, 'UNREGISTERED'),
        status,
        data: gp,
      },
      status === 'Exited'
    );
  });

  // 10. Parts Operations (Quotations, OTC Sales Orders, Sales Returns, Purchase Orders)
  (state.partsQuotations || []).forEach((qt) => {
    const safeId = resolveDocId(COLLECTIONS.partsOperations, 'qt', qt.id || qt.quotationNumber);
    pushDoc(COLLECTIONS.partsOperations, safeId, {
      id: safeId,
      opType: 'quotation',
      docNumber: clampString(qt.quotationNumber, 80, safeId),
      status: clampString(qt.status, 80, 'Draft'),
      totalAmount: toSafeNumber(qt.grandTotal, 0),
      data: qt,
    });
  });
  (state.partsSalesOrders || []).forEach((so) => {
    const safeId = resolveDocId(COLLECTIONS.partsOperations, 'otc', so.id || so.orderNumber);
    pushDoc(COLLECTIONS.partsOperations, safeId, {
      id: safeId,
      opType: 'otc_order',
      docNumber: clampString(so.orderNumber, 80, safeId),
      status: clampString(so.dispatchStatus || so.invoiceStatus, 80, 'Pending'),
      totalAmount: toSafeNumber(so.grandTotal, 0),
      data: so,
    });
  });
  (state.partsSalesReturns || []).forEach((ret) => {
    const safeId = resolveDocId(COLLECTIONS.partsOperations, 'ret', ret.id || ret.creditNoteNumber);
    pushDoc(COLLECTIONS.partsOperations, safeId, {
      id: safeId,
      opType: 'sales_return',
      docNumber: clampString(ret.creditNoteNumber, 80, safeId),
      status: clampString(ret.status, 80, 'Completed'),
      totalAmount: toSafeNumber(ret.totalRefundAmount, 0),
      data: ret,
    });
  });
  (state.purchaseOrders || []).forEach((po) => {
    const safeId = resolveDocId(COLLECTIONS.partsOperations, 'po', po.id || po.poNumber);
    pushDoc(COLLECTIONS.partsOperations, safeId, {
      id: safeId,
      opType: 'purchase_order',
      docNumber: clampString(po.poNumber, 80, safeId),
      status: clampString(po.status, 80, 'Pending'),
      totalAmount: toSafeNumber(po.totalAmount, 0),
      data: po,
    });
  });
  (state.boms || []).forEach((bom) => {
    const safeId = resolveDocId(COLLECTIONS.partsOperations, 'bom', bom.id || bom.finishedPartId);
    pushDoc(COLLECTIONS.partsOperations, safeId, {
      id: safeId,
      opType: 'bom',
      docNumber: clampString(bom.bomCode || bom.finishedPartName || bom.id, 80, safeId),
      status: 'Active',
      totalAmount: toSafeNumber(bom.overheadCostPerUnit, 0),
      data: bom,
    });
  });
  (state.productionRuns || []).forEach((run) => {
    const safeId = resolveDocId(COLLECTIONS.partsOperations, 'prod', run.id || run.runNumber);
    pushDoc(COLLECTIONS.partsOperations, safeId, {
      id: safeId,
      opType: 'production_run',
      docNumber: clampString(run.runNumber, 80, safeId),
      status: 'Completed',
      totalAmount: toSafeNumber(run.totalFinishedCost, 0),
      data: run,
    });
  });
  (state.stockBatches || []).forEach((b) => {
    const safeId = resolveDocId(COLLECTIONS.partsOperations, 'batch', b.id || b.batchNumber);
    pushDoc(COLLECTIONS.partsOperations, safeId, {
      id: safeId,
      opType: 'stock_batch',
      docNumber: clampString(b.batchNumber, 80, safeId),
      status: clampString(b.status, 80, 'Active'),
      totalAmount: toSafeNumber(b.remainingQty * b.unitCost, 0),
      data: b,
    });
  });
  (state.serialUnits || []).forEach((su) => {
    const safeId = resolveDocId(COLLECTIONS.partsOperations, 'ser', su.id || su.serialNumber);
    pushDoc(COLLECTIONS.partsOperations, safeId, {
      id: safeId,
      opType: 'serial_unit',
      docNumber: clampString(su.serialNumber, 80, safeId),
      status: clampString(su.status, 80, 'In Stock'),
      totalAmount: toSafeNumber(su.unitCost, 0),
      data: su,
    });
  });

  // 11. Accounting Records (GL Accounts, Journal Entries, VAT Ledger, Cashier Vouchers)
  (state.glAccounts || []).forEach((gl) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'gl', gl.accountCode || gl.id || gl.accountName);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'gl_account',
      docNumber: clampString(gl.accountCode, 80, safeId),
      date: '',
      amount: toSafeNumber(gl.currentBalance, 0),
      data: gl,
    });
  });
  (state.journalEntries || []).forEach((jv) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'jv', jv.id || jv.entryNumber);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'journal_entry',
      docNumber: clampString(jv.entryNumber, 80, safeId),
      date: clampString(jv.date, 40, ''),
      amount: toSafeNumber(jv.totalAmount, 0),
      data: jv,
    });
  });
  (state.vatLedger || []).forEach((vat) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'vat', vat.id || vat.invoiceNumber);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'vat_ledger',
      docNumber: clampString(vat.invoiceNumber, 80, safeId),
      date: clampString(vat.date, 40, ''),
      amount: toSafeNumber(vat.vatAmount, 0),
      data: vat,
    });
  });
  (state.cashierVouchers || []).forEach((cv) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'cv', cv.id || cv.voucherNumber);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'cashier_voucher',
      docNumber: clampString(cv.voucherNumber, 80, safeId),
      date: clampString(cv.transactionDate, 40, ''),
      amount: toSafeNumber(cv.amount, 0),
      data: cv,
    });
  });
  (state.financialAccounts || []).forEach((fa) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'fa', fa.id || fa.code);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'financial_account',
      docNumber: clampString(fa.code, 80, safeId),
      date: clampString((fa.createdAt || '').slice(0, 10), 40, ''),
      amount: 0,
      data: fa,
    });
  });
  (state.paymentAllocations || []).forEach((al) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'al', al.id);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'payment_allocation',
      docNumber: clampString(al.targetDocNumber || al.id, 80, safeId),
      date: clampString((al.allocatedAt || '').slice(0, 10), 40, ''),
      amount: toSafeNumber(al.allocatedAmount, 0),
      data: al,
    });
  });
  (state.expenses || []).forEach((ex) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'ex', ex.id || ex.expenseNumber);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'expense_record',
      docNumber: clampString(ex.expenseNumber, 80, safeId),
      date: clampString(ex.date, 40, ''),
      amount: toSafeNumber(ex.totalAmount, 0),
      data: ex,
    });
  });
  (state.supplierPayments || []).forEach((sp) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'sp', sp.id || sp.paymentNumber);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'supplier_payment',
      docNumber: clampString(sp.paymentNumber, 80, safeId),
      date: clampString(sp.date, 40, ''),
      amount: toSafeNumber(sp.amount, 0),
      data: sp,
    });
  });
  (state.cashierDayCloses || []).forEach((dc) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'dc', dc.id);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'cashier_day_close',
      docNumber: clampString(dc.businessDate || dc.id, 80, safeId),
      date: clampString(dc.businessDate, 40, ''),
      amount: toSafeNumber(dc.actualClosingBalance, 0),
      data: dc,
    });
  });
  (state.fixedAssets || []).forEach((fa) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'fixasset', fa.id || fa.assetCode);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'fixed_asset',
      docNumber: clampString(fa.assetCode || fa.name, 80, safeId),
      date: clampString(fa.datePutToUseAd, 40, ''),
      amount: toSafeNumber(fa.costWithoutVat, 0),
      data: fa,
    });
  });
  (state.fixedAssetTaxPoolOpenings || []).forEach((po) => {
    const keyId = `${po.fiscalYear}_${po.pool}`.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'fapool', keyId);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'fixed_asset_pool_opening',
      docNumber: clampString(`${po.fiscalYear}-${po.pool}`, 80, safeId),
      date: clampString((po.updatedAt || '').slice(0, 10), 40, ''),
      amount: toSafeNumber(po.openingWdv, 0),
      data: po,
    });
  });
  (state.postedDepreciationRuns || []).forEach((dr) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'deprun', dr.id || dr.fiscalYear);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'depreciation_run',
      docNumber: clampString(dr.journalEntryNumber || dr.fiscalYear, 80, safeId),
      date: clampString(dr.postingDateAd, 40, ''),
      amount: toSafeNumber(dr.totalDepreciation, 0),
      data: dr,
    });
  });
  (state.loans || []).forEach((ln) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'loan', ln.id || ln.loanNumber);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'loan_account',
      docNumber: clampString(ln.loanNumber || ln.lenderName, 80, safeId),
      date: clampString(ln.receivedDateAd, 40, ''),
      amount: toSafeNumber(ln.loanAmount, 0),
      data: ln,
    });
  });
  (state.postedLoanInterestRuns || []).forEach((lr) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'lintrun', lr.id || lr.fiscalYear);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'loan_interest_run',
      docNumber: clampString(lr.journalEntryNumber || lr.fiscalYear, 80, safeId),
      date: clampString(lr.postingDateAd, 40, ''),
      amount: toSafeNumber(lr.totalAccruedInterest, 0),
      data: lr,
    }, true);
  });
  Object.entries(state.invoiceSequenceCounters || {}).forEach(([counterKey, seqVal]) => {
    const cleanKey = counterKey.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'invseq', cleanKey);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'invoice_sequence_counter',
      docNumber: clampString(counterKey, 80, safeId),
      date: new Date().toISOString().slice(0, 10),
      amount: toSafeNumber(seqVal, 0),
      data: { counterKey, lastSequence: toSafeNumber(seqVal, 0) },
    });
  });
  (state.draftInvoices || []).forEach((drf) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'draftinv', drf.id || drf.draftNumber);
    const estTotal = (drf.items || []).reduce((s, i) => s + (i.quantity || 0) * (i.unitPrice || 0), 0);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'draft_invoice',
      docNumber: clampString(drf.draftNumber, 80, safeId),
      date: clampString((drf.updatedAt || drf.createdAt || '').slice(0, 10), 40, ''),
      amount: toSafeNumber(estTotal, 0),
      data: drf,
    });
  });
  (state.payrollEmployees || []).forEach((emp) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'payemp', emp.id || emp.employeeCode);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'payroll_employee',
      docNumber: clampString(emp.employeeCode || emp.fullName, 80, safeId),
      date: clampString(emp.joinDateAd, 40, ''),
      amount: toSafeNumber(emp.basicSalary, 0),
      data: emp,
    });
  });
  (state.payrollRuns || []).forEach((run) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'payrun', run.id || run.bsMonthKey);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'payroll_run',
      docNumber: clampString(run.bsMonthKey, 80, safeId),
      date: clampString(run.runDateAd, 40, ''),
      amount: toSafeNumber(run.totalNetPay, 0),
      data: run,
    });
  });
  if (Array.isArray(state.payrollTaxSlabs) && state.payrollTaxSlabs.length > 0) {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'payslab', 'current');
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'payroll_tax_slabs',
      docNumber: 'PAYROLL-SLABS',
      date: '',
      amount: state.payrollTaxSlabs.length,
      data: { slabs: state.payrollTaxSlabs },
    });
  }
  (state.tdsRates || []).forEach((tr) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'tdsrate', tr.code);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'tds_rate_config',
      docNumber: clampString(tr.code, 80, safeId),
      date: '',
      amount: toSafeNumber(tr.nonVatRatePct, 0),
      data: tr,
    });
  });
  (state.tdsEntries || []).forEach((te) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'tdsent', te.id);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'tds_ledger',
      docNumber: clampString(te.sourceRefNumber || te.id, 80, safeId),
      date: clampString(te.dateAd, 40, ''),
      amount: toSafeNumber(te.tdsAmount, 0),
      data: te,
    });
  });
  (state.tdsDeposits || []).forEach((td) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'tdsdep', td.id || td.voucherNumber);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'tds_deposit',
      docNumber: clampString(td.voucherNumber, 80, safeId),
      date: clampString(td.depositDateAd, 40, ''),
      amount: toSafeNumber(td.totalAmount, 0),
      data: td,
    });
  });
  (state.exciseRates || []).forEach((er) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'exrate', er.id || er.code);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'excise_rate_config',
      docNumber: clampString(er.code, 80, safeId),
      date: clampString((er.updatedAt || '').slice(0, 10), 40, ''),
      amount: toSafeNumber(er.rate, 0),
      data: er,
    });
  });
  (state.exciseEntries || []).forEach((ee) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'exent', ee.id);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'excise_ledger',
      docNumber: clampString(ee.refDocNumber || ee.entryNumber || ee.id, 80, safeId),
      date: clampString(ee.dateAd, 40, ''),
      amount: toSafeNumber(ee.exciseAmount, 0),
      data: ee,
    });
  });
  (state.exciseFilings || []).forEach((ef) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'exfil', ef.id || ef.bsMonthKey);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'excise_filing',
      docNumber: clampString(ef.bsMonthKey, 80, safeId),
      date: clampString((ef.filedAt || '').slice(0, 10), 40, ''),
      amount: toSafeNumber(ef.netPayable, 0),
      data: ef,
    });
  });
  (state.advanceTaxInstallments || []).forEach((at) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'advtax', at.id);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'advance_tax_installment',
      docNumber: clampString(at.voucherNumber || at.instalmentTerm, 80, safeId),
      date: clampString(at.paymentDateAd, 40, ''),
      amount: toSafeNumber(at.amount, 0),
      data: at,
    });
  });
  (state.customerTdsCredits || []).forEach((ct) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'ctds', ct.id);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'customer_tds_credit',
      docNumber: clampString(ct.tdsCertificateNo || ct.customerName, 80, safeId),
      date: clampString(ct.dateAd, 40, ''),
      amount: toSafeNumber(ct.amount, 0),
      data: ct,
    });
  });
  if (state.openingBalances) {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'openbal', state.openingBalances.fiscalYear || 'initial');
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'opening_balances',
      docNumber: clampString(state.openingBalances.fiscalYear, 80, 'OB'),
      date: clampString(state.openingBalances.booksStartDateAd, 40, ''),
      amount: toSafeNumber(state.openingBalances.priorVatCreditCarryForward, 0),
      data: state.openingBalances,
    });
  }
  (state.vatPeriodFilings || []).forEach((vf) => {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'vatfil', vf.id || vf.bsMonthKey);
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'vat_period_filing',
      docNumber: clampString(vf.bsMonthKey, 80, safeId),
      date: clampString((vf.filedDateAd || vf.lockedAt || '').slice(0, 10), 40, ''),
      amount: toSafeNumber(vf.filedNetPayable, 0),
      data: vf,
    });
  });
  if (state.auditReportConfig) {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'auditcfg', 'primary');
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'audit_report_config',
      docNumber: 'AUDIT-CONFIG',
      date: '',
      amount: 0,
      data: state.auditReportConfig,
    });
  }
  (state.documents || []).forEach((docItem) => {
    // Keep large base64 dataUrls safely below Firestore 1MB doc ceiling
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'docatt', docItem.id);
    const payload =
      docItem.dataUrl && docItem.dataUrl.length > 650_000
        ? { ...docItem, dataUrl: undefined }
        : docItem;
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'document_attachment',
      docNumber: clampString(docItem.entityRef || docItem.title, 80, safeId),
      date: clampString((docItem.uploadedAt || '').slice(0, 10), 40, ''),
      amount: toSafeNumber(docItem.sizeBytes, 0),
      data: payload,
    });
  });
  if (state.billingTemplateConfig) {
    const safeId = resolveDocId(COLLECTIONS.accountingRecords, 'billtpl', 'primary');
    pushDoc(COLLECTIONS.accountingRecords, safeId, {
      id: safeId,
      recordType: 'billing_template_config',
      docNumber: clampString(state.billingTemplateConfig.layoutId || 'default', 80, 'TPL'),
      date: '',
      amount: 0,
      data: state.billingTemplateConfig,
    });
  }

  // 12. Warranty Records, Warranty Claims, Insurance Claims, Ready Notifications
  (state.warrantyRecords || []).forEach((wr) => {
    const safeId = resolveDocId(COLLECTIONS.warrantyAndNotifications, 'wr', wr.id);
    pushDoc(COLLECTIONS.warrantyAndNotifications, safeId, {
      id: safeId,
      itemType: 'warranty_record',
      status: clampString(wr.status, 80, 'Active'),
      data: wr,
    });
  });
  (state.warrantyClaims || []).forEach((wc) => {
    const safeId = resolveDocId(COLLECTIONS.warrantyAndNotifications, 'wc', wc.id || wc.claimNumber);
    pushDoc(COLLECTIONS.warrantyAndNotifications, safeId, {
      id: safeId,
      itemType: 'warranty_claim',
      status: clampString(wc.status, 80, 'Draft'),
      data: wc,
    });
  });
  (state.insuranceClaims || []).forEach((ic) => {
    const safeId = resolveDocId(COLLECTIONS.warrantyAndNotifications, 'ic', ic.id || ic.claimNumber);
    pushDoc(COLLECTIONS.warrantyAndNotifications, safeId, {
      id: safeId,
      itemType: 'insurance_claim',
      status: clampString(ic.status, 80, 'Pending'),
      data: ic,
    });
  });
  (state.readyNotifications || []).forEach((rn) => {
    const safeId = resolveDocId(COLLECTIONS.warrantyAndNotifications, 'rn', rn.id);
    pushDoc(COLLECTIONS.warrantyAndNotifications, safeId, {
      id: safeId,
      itemType: 'ready_notification',
      status: rn.isRead ? 'Read' : 'Sent',
      data: rn,
    });
  });

  // 13. Sales & Billing Records (Non-IRD Manual Invoice Register, Payment Receipts, Manual Returns)
  (state.manualInvoices || []).forEach((mi) => {
    const safeId = resolveDocId(COLLECTIONS.salesBillingRecords, 'minv', mi.id || mi.erpSalesId);
    pushDoc(COLLECTIONS.salesBillingRecords, safeId, {
      id: safeId,
      recordType: 'manual_invoice',
      erpSalesId: clampString(mi.erpSalesId, 80, safeId),
      docNumber: clampString(mi.physicalInvoiceNumber, 80, ''),
      customerName: clampString(mi.customerName, 160, 'Customer'),
      date: clampString(mi.invoiceDate, 40, new Date().toISOString().slice(0, 10)),
      status: clampString(mi.paymentStatus, 60, 'Unpaid'),
      totalAmount: toSafeNumber(mi.totalAmount, 0),
      data: mi,
    });
  });
  (state.manualSalesPayments || []).forEach((mp) => {
    const safeId = resolveDocId(COLLECTIONS.salesBillingRecords, 'mpay', mp.id || mp.receiptNumber);
    pushDoc(COLLECTIONS.salesBillingRecords, safeId, {
      id: safeId,
      recordType: 'sales_payment',
      erpSalesId: clampString(mp.erpSalesId, 80, safeId),
      docNumber: clampString(mp.receiptNumber, 80, ''),
      customerName: clampString(mp.customerName, 160, 'Customer'),
      date: clampString(mp.date, 40, new Date().toISOString().slice(0, 10)),
      status: clampString(mp.method, 60, 'Cash'),
      totalAmount: toSafeNumber(mp.amount, 0),
      data: mp,
    });
  });
  (state.manualSalesReturns || []).forEach((mr) => {
    const safeId = resolveDocId(COLLECTIONS.salesBillingRecords, 'mret', mr.id || mr.returnNumber);
    pushDoc(COLLECTIONS.salesBillingRecords, safeId, {
      id: safeId,
      recordType: 'sales_return_note',
      erpSalesId: clampString(mr.erpSalesId, 80, safeId),
      docNumber: clampString(mr.creditNoteNumber || mr.returnNumber, 80, ''),
      customerName: clampString(mr.customerName, 160, 'Customer'),
      date: clampString(mr.date, 40, new Date().toISOString().slice(0, 10)),
      status: clampString(mr.status, 60, 'Completed'),
      totalAmount: toSafeNumber(mr.totalAdjustment, 0),
      data: mr,
    });
  });

  return Array.from(docsByKey.values());
};

interface RawCollectionBuckets {
  workshop_profiles: Record<string, Record<string, unknown>>;
  staff_accounts: Record<string, Record<string, unknown>>;
  workshop_masters: Record<string, Record<string, unknown>>;
  customers: Record<string, Record<string, unknown>>;
  spare_parts: Record<string, Record<string, unknown>>;
  job_cards: Record<string, Record<string, unknown>>;
  appointments: Record<string, Record<string, unknown>>;
  invoices: Record<string, Record<string, unknown>>;
  gate_passes: Record<string, Record<string, unknown>>;
  parts_operations: Record<string, Record<string, unknown>>;
  accounting_records: Record<string, Record<string, unknown>>;
  warranty_and_notifications: Record<string, Record<string, unknown>>;
  sales_billing_records: Record<string, Record<string, unknown>>;
}

const createEmptyBuckets = (): RawCollectionBuckets => ({
  workshop_profiles: {},
  staff_accounts: {},
  workshop_masters: {},
  customers: {},
  spare_parts: {},
  job_cards: {},
  appointments: {},
  invoices: {},
  gate_passes: {},
  parts_operations: {},
  accounting_records: {},
  warranty_and_notifications: {},
  sales_billing_records: {},
});

const reconstructPartialDbFromBuckets = (buckets: RawCollectionBuckets): Partial<AppDatabase> => {
  const profileDocs = Object.values(buckets.workshop_profiles);
  const profile =
    profileDocs.length > 0 && profileDocs[0].data
      ? (profileDocs[0].data as WorkshopProfile)
      : undefined;

  const users: UserAccount[] = Object.values(buckets.staff_accounts).map((docData) => {
    const rawPerms = (docData.permissions as Record<string, unknown>) || {};
    const verificationStatus = rawPerms._verificationStatus as StaffVerificationStatus | undefined;
    return {
      id: String(docData.id || ''),
      name: String(docData.name || 'Staff'),
      username: String(docData.username || 'staff'),
      email: String(docData.email || ''),
      phone: docData.phone ? String(docData.phone) : undefined,
      role: (docData.role as UserAccount['role']) || 'Service Advisor',
      isActive:
        verificationStatus === 'Pending Developer Approval' || verificationStatus === 'Rejected'
          ? false
          : Boolean(docData.isActive),
      verificationStatus: verificationStatus || 'Verified',
      requestedBy: rawPerms._requestedBy ? String(rawPerms._requestedBy) : undefined,
      requestedAt: rawPerms._requestedAt ? String(rawPerms._requestedAt) : undefined,
      approvedBy: rawPerms._approvedBy ? String(rawPerms._approvedBy) : undefined,
      approvedAt: rawPerms._approvedAt ? String(rawPerms._approvedAt) : undefined,
      rejectionReason: rawPerms._rejectionReason ? String(rawPerms._rejectionReason) : undefined,
      permissions: {
        canEditMasters: Boolean(rawPerms.canEditMasters),
        canCreateJobCard: rawPerms.canCreateJobCard !== undefined ? Boolean(rawPerms.canCreateJobCard) : true,
        canEditJobCard: rawPerms.canEditJobCard !== undefined ? Boolean(rawPerms.canEditJobCard) : true,
        canIssueBill: Boolean(rawPerms.canIssueBill),
        canManageInventory: Boolean(rawPerms.canManageInventory),
        canViewFinancials: Boolean(rawPerms.canViewFinancials),
        canManageWarranty: Boolean(rawPerms.canManageWarranty),
      },
    };
  });

  const servicePriceBook: ServicePriceItem[] = [];
  const bays: WorkshopBay[] = [];
  const technicians: Technician[] = [];
  Object.values(buckets.workshop_masters).forEach((docData) => {
    if (!docData.data) return;
    if (docData.masterType === 'service_price') servicePriceBook.push(docData.data as ServicePriceItem);
    else if (docData.masterType === 'bay') bays.push(docData.data as WorkshopBay);
    else if (docData.masterType === 'technician') technicians.push(docData.data as Technician);
  });

  const customers = Object.values(buckets.customers)
    .map((d) => d.data as Customer)
    .filter(Boolean);

  const parts = Object.values(buckets.spare_parts)
    .map((d) => d.data as SparePart)
    .filter(Boolean);

  const jobCards = Object.values(buckets.job_cards)
    .map((d) => d.data as JobCard)
    .filter(Boolean);

  const appointments = Object.values(buckets.appointments)
    .map((d) => d.data as Appointment)
    .filter(Boolean);

  const invoices = Object.values(buckets.invoices)
    .map((d) => d.data as Invoice)
    .filter(Boolean);

  const gatePasses = Object.values(buckets.gate_passes)
    .map((d) => d.data as GatePass)
    .filter(Boolean);

  const partsQuotations: PartsQuotation[] = [];
  const partsSalesOrders: PartsSalesOrder[] = [];
  const partsSalesReturns: PartsSalesReturn[] = [];
  const purchaseOrders: PurchaseOrder[] = [];
  const boms: BillOfMaterial[] = [];
  const productionRuns: ProductionRun[] = [];
  const stockBatches: StockBatch[] = [];
  const serialUnits: SerialUnitRecord[] = [];
  Object.values(buckets.parts_operations).forEach((docData) => {
    if (!docData.data) return;
    if (docData.opType === 'quotation') partsQuotations.push(docData.data as PartsQuotation);
    else if (docData.opType === 'otc_order') partsSalesOrders.push(docData.data as PartsSalesOrder);
    else if (docData.opType === 'sales_return') partsSalesReturns.push(docData.data as PartsSalesReturn);
    else if (docData.opType === 'purchase_order') purchaseOrders.push(docData.data as PurchaseOrder);
    else if (docData.opType === 'bom') boms.push(docData.data as BillOfMaterial);
    else if (docData.opType === 'production_run') productionRuns.push(docData.data as ProductionRun);
    else if (docData.opType === 'stock_batch') stockBatches.push(docData.data as StockBatch);
    else if (docData.opType === 'serial_unit') serialUnits.push(docData.data as SerialUnitRecord);
  });

  const glAccounts: GLAccount[] = [];
  const journalEntries: GLJournalEntry[] = [];
  const vatLedger: VatLedgerEntry[] = [];
  const cashierVouchers: CashierVoucher[] = [];
  const financialAccounts: FinancialAccount[] = [];
  const paymentAllocations: PaymentAllocation[] = [];
  const expenses: ExpenseRecord[] = [];
  const supplierPayments: SupplierPaymentRecord[] = [];
  const cashierDayCloses: CashierDayCloseRecord[] = [];
  const fixedAssets: FixedAsset[] = [];
  const fixedAssetTaxPoolOpenings: FixedAssetTaxPoolOpening[] = [];
  const postedDepreciationRuns: PostedDepreciationRun[] = [];
  const loans: LoanAccount[] = [];
  const postedLoanInterestRuns: PostedLoanInterestRun[] = [];
  const invoiceSequenceCounters: Record<string, number> = {};
  const draftInvoices: DraftInvoice[] = [];
  const payrollEmployees: PayrollEmployee[] = [];
  const payrollRuns: PayrollRun[] = [];
  let payrollTaxSlabs: PayrollTaxSlab[] = [];
  const tdsRates: TdsRateConfig[] = [];
  const tdsEntries: TdsLedgerEntry[] = [];
  const tdsDeposits: TdsDepositVoucher[] = [];
  const exciseRates: ExciseRateConfig[] = [];
  const exciseEntries: ExciseLedgerEntry[] = [];
  const exciseFilings: ExciseReturnFiling[] = [];
  const advanceTaxInstallments: AdvanceTaxInstallment[] = [];
  const customerTdsCredits: CustomerTdsCredit[] = [];
  let openingBalances: OpeningBalancesState | undefined;
  const vatPeriodFilings: VatPeriodFiling[] = [];
  let auditReportConfig: AuditReportConfig | undefined;
  const documents: DocumentAttachment[] = [];
  let billingTemplateConfig: BillingTemplateConfig | undefined;
  Object.values(buckets.accounting_records).forEach((docData) => {
    if (!docData.data) return;
    if (docData.recordType === 'gl_account') glAccounts.push(docData.data as GLAccount);
    else if (docData.recordType === 'journal_entry') journalEntries.push(docData.data as GLJournalEntry);
    else if (docData.recordType === 'vat_ledger') vatLedger.push(docData.data as VatLedgerEntry);
    else if (docData.recordType === 'cashier_voucher') cashierVouchers.push(docData.data as CashierVoucher);
    else if (docData.recordType === 'financial_account') financialAccounts.push(docData.data as FinancialAccount);
    else if (docData.recordType === 'payment_allocation') paymentAllocations.push(docData.data as PaymentAllocation);
    else if (docData.recordType === 'expense_record') expenses.push(docData.data as ExpenseRecord);
    else if (docData.recordType === 'supplier_payment') supplierPayments.push(docData.data as SupplierPaymentRecord);
    else if (docData.recordType === 'cashier_day_close') cashierDayCloses.push(docData.data as CashierDayCloseRecord);
    else if (docData.recordType === 'fixed_asset') fixedAssets.push(docData.data as FixedAsset);
    else if (docData.recordType === 'fixed_asset_pool_opening') fixedAssetTaxPoolOpenings.push(docData.data as FixedAssetTaxPoolOpening);
    else if (docData.recordType === 'depreciation_run') postedDepreciationRuns.push(docData.data as PostedDepreciationRun);
    else if (docData.recordType === 'loan_account') loans.push(docData.data as LoanAccount);
    else if (docData.recordType === 'loan_interest_run') postedLoanInterestRuns.push(docData.data as PostedLoanInterestRun);
    else if (docData.recordType === 'draft_invoice') draftInvoices.push(docData.data as DraftInvoice);
    else if (docData.recordType === 'payroll_employee') payrollEmployees.push(docData.data as PayrollEmployee);
    else if (docData.recordType === 'payroll_run') payrollRuns.push(docData.data as PayrollRun);
    else if (docData.recordType === 'payroll_tax_slabs') {
      const wrapped = docData.data as { slabs?: PayrollTaxSlab[] } | PayrollTaxSlab[];
      payrollTaxSlabs = Array.isArray(wrapped) ? wrapped : (Array.isArray(wrapped?.slabs) ? wrapped.slabs : []);
    }
    else if (docData.recordType === 'tds_rate_config') tdsRates.push(docData.data as TdsRateConfig);
    else if (docData.recordType === 'tds_ledger') tdsEntries.push(docData.data as TdsLedgerEntry);
    else if (docData.recordType === 'tds_deposit') tdsDeposits.push(docData.data as TdsDepositVoucher);
    else if (docData.recordType === 'excise_rate_config') exciseRates.push(docData.data as ExciseRateConfig);
    else if (docData.recordType === 'excise_ledger') exciseEntries.push(docData.data as ExciseLedgerEntry);
    else if (docData.recordType === 'excise_filing') exciseFilings.push(docData.data as ExciseReturnFiling);
    else if (docData.recordType === 'advance_tax_installment') advanceTaxInstallments.push(docData.data as AdvanceTaxInstallment);
    else if (docData.recordType === 'customer_tds_credit') customerTdsCredits.push(docData.data as CustomerTdsCredit);
    else if (docData.recordType === 'opening_balances') openingBalances = docData.data as OpeningBalancesState;
    else if (docData.recordType === 'vat_period_filing') vatPeriodFilings.push(docData.data as VatPeriodFiling);
    else if (docData.recordType === 'audit_report_config') auditReportConfig = docData.data as AuditReportConfig;
    else if (docData.recordType === 'document_attachment') documents.push(docData.data as DocumentAttachment);
    else if (docData.recordType === 'billing_template_config') billingTemplateConfig = docData.data as BillingTemplateConfig;
    else if (docData.recordType === 'invoice_sequence_counter') {
      const rec = docData.data as { counterKey?: string; lastSequence?: number };
      if (rec?.counterKey) {
        invoiceSequenceCounters[rec.counterKey] = Math.max(
          invoiceSequenceCounters[rec.counterKey] || 0,
          Math.floor(Number(rec.lastSequence || 0))
        );
      }
    }
  });

  const warrantyRecords: WarrantyRecord[] = [];
  const warrantyClaims: WarrantyClaim[] = [];
  const insuranceClaims: InsuranceClaim[] = [];
  const readyNotifications: ReadyNotificationLog[] = [];
  Object.values(buckets.warranty_and_notifications).forEach((docData) => {
    if (!docData.data) return;
    if (docData.itemType === 'warranty_record') warrantyRecords.push(docData.data as WarrantyRecord);
    else if (docData.itemType === 'warranty_claim') warrantyClaims.push(docData.data as WarrantyClaim);
    else if (docData.itemType === 'insurance_claim') insuranceClaims.push(docData.data as InsuranceClaim);
    else if (docData.itemType === 'ready_notification') readyNotifications.push(docData.data as ReadyNotificationLog);
  });

  const manualInvoices: ManualInvoiceRecord[] = [];
  const manualSalesPayments: SalesPaymentReceipt[] = [];
  const manualSalesReturns: ManualSalesReturnRecord[] = [];
  Object.values(buckets.sales_billing_records).forEach((docData) => {
    if (!docData.data) return;
    if (docData.recordType === 'manual_invoice') manualInvoices.push(docData.data as ManualInvoiceRecord);
    else if (docData.recordType === 'sales_payment') manualSalesPayments.push(docData.data as SalesPaymentReceipt);
    else if (docData.recordType === 'sales_return_note') manualSalesReturns.push(docData.data as ManualSalesReturnRecord);
  });

  const result: Partial<AppDatabase> = {
    servicePriceBook,
    servicePriceList: servicePriceBook,
    bays,
    technicians,
    customers,
    parts,
    jobCards,
    appointments,
    invoices,
    gatePasses,
    partsQuotations,
    partsSalesOrders,
    partsSalesReturns,
    purchaseOrders,
    boms,
    productionRuns,
    stockBatches,
    serialUnits,
    glAccounts,
    journalEntries,
    vatLedger,
    cashierVouchers,
    financialAccounts,
    paymentAllocations,
    expenses,
    supplierPayments,
    cashierDayCloses,
    fixedAssets,
    fixedAssetTaxPoolOpenings,
    postedDepreciationRuns,
    loans,
    postedLoanInterestRuns,
    invoiceSequenceCounters,
    draftInvoices,
    payrollEmployees,
    payrollRuns,
    ...(payrollTaxSlabs.length > 0 ? { payrollTaxSlabs } : {}),
    tdsRates,
    tdsEntries,
    tdsDeposits,
    exciseRates,
    exciseEntries,
    exciseFilings,
    advanceTaxInstallments,
    customerTdsCredits,
    ...(openingBalances ? { openingBalances } : {}),
    vatPeriodFilings,
    ...(auditReportConfig ? { auditReportConfig } : {}),
    documents,
    ...(billingTemplateConfig ? { billingTemplateConfig } : {}),
    warrantyRecords,
    warrantyClaims,
    insuranceClaims,
    readyNotifications,
    manualInvoices,
    manualSalesPayments,
    manualSalesReturns,
    lastCloudSync: new Date().toISOString(),
    isCloudSynced: true,
  };

  if (profile) result.profile = profile;
  if (users.length > 0) result.users = users;
  return result;
};

interface PendingOp {
  type: 'create' | 'update' | 'delete';
  collectionName: CollectionName;
  docId: string;
  fields?: Record<string, unknown>;
  fingerprint?: string;
}

class FirestoreSyncService {
  private syncedFingerprints = new Map<string, string>();
  private existingKeys = new Set<string>();
  private cloudVersions = new Map<string, number>();
  private cloudIrdLockedKeys = new Set<string>();
  private cloudTerminalUpdateKeys = new Set<string>();
  private cloudTerminalDeleteKeys = new Set<string>();
  private unsubscribers: Unsubscribe[] = [];
  private liveBuckets: RawCollectionBuckets = createEmptyBuckets();
  private activeUid: string | null = null;
  private isWriting = false;

  private docKey(collectionName: CollectionName, docId: string): string {
    return `${collectionName}/${docId}`;
  }

  private recordCloudDocState(
    colName: CollectionName,
    docId: string,
    raw: Record<string, unknown>
  ): void {
    const key = this.docKey(colName, docId);
    const {
      ownerUid: _o,
      createdAt: _c,
      updatedAt: _u,
      version,
      lastModifiedBy: _lmb,
      lastModifiedByRole: _lmbr,
      ...rest
    } = raw;
    this.existingKeys.add(key);
    this.syncedFingerprints.set(key, canonicalStringify(sanitizeForFirestore(rest)));
    if (typeof version === 'number' && Number.isFinite(version) && version >= 1) {
      this.cloudVersions.set(key, Math.floor(version));
    } else {
      this.cloudVersions.set(key, 0);
    }

    const terminal = classifyCloudTerminalState(colName, rest);
    if (terminal.irdLocked) this.cloudIrdLockedKeys.add(key);
    else this.cloudIrdLockedKeys.delete(key);

    if (terminal.terminalUpdate) this.cloudTerminalUpdateKeys.add(key);
    else this.cloudTerminalUpdateKeys.delete(key);

    if (terminal.terminalDelete) this.cloudTerminalDeleteKeys.add(key);
    else this.cloudTerminalDeleteKeys.delete(key);
  }

  private clearCloudDocState(key: string): void {
    this.existingKeys.delete(key);
    this.syncedFingerprints.delete(key);
    this.cloudVersions.delete(key);
    this.cloudIrdLockedKeys.delete(key);
    this.cloudTerminalUpdateKeys.delete(key);
    this.cloudTerminalDeleteKeys.delete(key);
  }

  public getLatestReconstructedDb(): Partial<AppDatabase> {
    return reconstructPartialDbFromBuckets(this.liveBuckets);
  }

  public resetTracking(): void {
    this.stopRealtimeListeners();
    this.syncedFingerprints.clear();
    this.existingKeys.clear();
    this.cloudVersions.clear();
    this.cloudIrdLockedKeys.clear();
    this.cloudTerminalUpdateKeys.clear();
    this.cloudTerminalDeleteKeys.clear();
    this.liveBuckets = createEmptyBuckets();
    this.activeUid = null;
  }

  public stopRealtimeListeners(): void {
    this.unsubscribers.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    });
    this.unsubscribers = [];
  }

  private getCollectionQueryLimit(colName: CollectionName): number {
    if (colName === COLLECTIONS.workshopProfiles) return 20;
    if (colName === COLLECTIONS.staffAccounts) return 100;
    return 500;
  }

  /**
   * Loads all 12 collections for the authenticated workshop owner from Firestore
   * using bounded queries to preserve daily free-tier read quota.
   */
  public async loadWorkspace(
    uid: string
  ): Promise<{ exists: boolean; partialDb?: Partial<AppDatabase> }> {
    this.resetTracking();
    this.activeUid = uid;
    const allCollections = Object.values(COLLECTIONS);

    await Promise.all(
      allCollections.map(async (colName) => {
        const q = query(
          collection(db, colName),
          where('ownerUid', '==', uid),
          limit(this.getCollectionQueryLimit(colName))
        );
        try {
          const snap = await getDocs(q);
          snap.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            this.liveBuckets[colName][docSnap.id] = raw;
            this.recordCloudDocState(colName, docSnap.id, raw);
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.LIST, colName);
        }
      })
    );

    const hasProfile = Object.keys(this.liveBuckets.workshop_profiles).length > 0;
    if (!hasProfile) {
      return { exists: false };
    }

    return {
      exists: true,
      partialDb: reconstructPartialDbFromBuckets(this.liveBuckets),
    };
  }

  /**
   * Single-pass initial load + real-time subscription across all 12 collections.
   * Eliminates the 2x duplicate reads of calling loadWorkspace() followed by startRealtimeListeners().
   */
  public async loadWorkspaceAndListen(
    uid: string,
    onRemoteChange: (partialDb: Partial<AppDatabase>) => void,
    onFatalError?: (err: Error) => void
  ): Promise<{ exists: boolean; partialDb?: Partial<AppDatabase> }> {
    this.stopRealtimeListeners();
    this.resetTracking();
    this.activeUid = uid;

    const allCollections = Object.values(COLLECTIONS);
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const initialSnapSeen = new Set<CollectionName>();

    return new Promise((resolve, reject) => {
      let settled = false;

      const maybeResolveInitial = () => {
        if (settled || initialSnapSeen.size < allCollections.length) return;
        settled = true;
        const hasProfile = Object.keys(this.liveBuckets.workshop_profiles).length > 0;
        if (!hasProfile) {
          resolve({ exists: false });
          return;
        }
        resolve({
          exists: true,
          partialDb: reconstructPartialDbFromBuckets(this.liveBuckets),
        });
      };

      allCollections.forEach((colName) => {
        const q = query(
          collection(db, colName),
          where('ownerUid', '==', uid),
          limit(this.getCollectionQueryLimit(colName))
        );
        const unsub = onSnapshot(
          q,
          (snapshot) => {
            if (initialSnapSeen.has(colName) && (snapshot.metadata.hasPendingWrites || this.isWriting)) {
              return;
            }

            const nextBucket: Record<string, Record<string, unknown>> = {};
            const seenDocIds = new Set<string>();

            snapshot.forEach((docSnap) => {
              const raw = docSnap.data() as Record<string, unknown>;
              nextBucket[docSnap.id] = raw;
              seenDocIds.add(docSnap.id);
              this.recordCloudDocState(colName, docSnap.id, raw);
            });

            for (const existingKey of Array.from(this.existingKeys)) {
              if (existingKey.startsWith(`${colName}/`)) {
                const idPart = existingKey.slice(colName.length + 1);
                if (!seenDocIds.has(idPart)) {
                  this.clearCloudDocState(existingKey);
                }
              }
            }

            this.liveBuckets[colName] = nextBucket;

            if (!initialSnapSeen.has(colName)) {
              initialSnapSeen.add(colName);
              maybeResolveInitial();
              return;
            }

            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
              debounceTimer = null;
              if (this.activeUid === uid) {
                onRemoteChange(reconstructPartialDbFromBuckets(this.liveBuckets));
              }
            }, 220);
          },
          (error) => {
            if (!settled) {
              settled = true;
              this.stopRealtimeListeners();
              try {
                handleFirestoreError(error, OperationType.LIST, colName);
              } catch (wrapped) {
                reject(wrapped instanceof Error ? wrapped : new Error(String(error)));
              }
              return;
            }
            if (isFirestoreQuotaError(error)) {
              // Stop hammering Firestore when quota is already exhausted
              this.stopRealtimeListeners();
            }
            try {
              handleFirestoreError(error, OperationType.LIST, colName);
            } catch (wrapped) {
              if (onFatalError && wrapped instanceof Error) {
                onFatalError(wrapped);
              }
            }
          }
        );

        this.unsubscribers.push(unsub);
      });
    });
  }

  /**
   * Attaches real-time onSnapshot listeners across all 12 collections after auth is confirmed.
   */
  public startRealtimeListeners(
    uid: string,
    onRemoteChange: (partialDb: Partial<AppDatabase>) => void,
    onFatalError?: (err: Error) => void
  ): void {
    this.stopRealtimeListeners();
    this.activeUid = uid;
    const allCollections = Object.values(COLLECTIONS);
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const initialSnapSeen = new Set<CollectionName>();

    allCollections.forEach((colName) => {
      const q = query(
        collection(db, colName),
        where('ownerUid', '==', uid),
        limit(this.getCollectionQueryLimit(colName))
      );
      const unsub = onSnapshot(
        q,
        (snapshot) => {
          // Ignore local optimistic echoes while a local batch write is in progress
          if (snapshot.metadata.hasPendingWrites || this.isWriting) return;

          const nextBucket: Record<string, Record<string, unknown>> = {};
          const seenDocIds = new Set<string>();

          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            nextBucket[docSnap.id] = raw;
            seenDocIds.add(docSnap.id);
            this.recordCloudDocState(colName, docSnap.id, raw);
          });

          // Clear tracking for remotely deleted docs in this collection
          for (const existingKey of Array.from(this.existingKeys)) {
            if (existingKey.startsWith(`${colName}/`)) {
              const idPart = existingKey.slice(colName.length + 1);
              if (!seenDocIds.has(idPart)) {
                this.clearCloudDocState(existingKey);
              }
            }
          }

          this.liveBuckets[colName] = nextBucket;

          if (!initialSnapSeen.has(colName)) {
            initialSnapSeen.add(colName);
            return;
          }

          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            debounceTimer = null;
            if (this.activeUid === uid) {
              onRemoteChange(reconstructPartialDbFromBuckets(this.liveBuckets));
            }
          }, 220);
        },
        (error) => {
          if (isFirestoreQuotaError(error)) {
            this.stopRealtimeListeners();
          }
          try {
            handleFirestoreError(error, OperationType.LIST, colName);
          } catch (wrapped) {
            if (onFatalError && wrapped instanceof Error) {
              onFatalError(wrapped);
            }
          }
        }
      );

      this.unsubscribers.push(unsub);
    });
  }

  private buildUpdatableFields(op: PendingOp): Record<string, unknown> {
    if (!op.fields) return {};
    // Strip immutable base fields from update payload so affectedKeys().hasOnly(...) passes cleanly
    const { id: _id, masterType: _mt, opType: _ot, recordType: _rt, itemType: _it, ...updatable } = op.fields;
    if (op.collectionName === COLLECTIONS.invoices) {
      delete updatable.invoiceNumber;
      delete updatable.customerName;
      delete updatable.isLocked;
    } else if (op.collectionName === COLLECTIONS.gatePasses) {
      delete updatable.passNumber;
      delete updatable.invoiceNumber;
      delete updatable.vehicleReg;
    } else if (op.collectionName === COLLECTIONS.salesBillingRecords) {
      delete updatable.erpSalesId;
    }
    return updatable;
  }

  private applyOpToBatch(
    batch: ReturnType<typeof writeBatch>,
    uid: string,
    op: PendingOp,
    actor?: { name: string; role: string }
  ): void {
    const docRef = doc(db, op.collectionName, op.docId);

    if (op.type === 'create' && op.fields) {
      const versionMeta = VERSIONED_COLLECTIONS.has(op.collectionName)
        ? {
            version: 1,
            lastModifiedBy: clampString(actor?.name || 'System', 160, 'System'),
            lastModifiedByRole: clampString(actor?.role || 'Staff', 80, 'Staff'),
          }
        : {};
      batch.set(docRef, {
        ...op.fields,
        ...versionMeta,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (op.type === 'update' && op.fields) {
      const updatable = this.buildUpdatableFields(op);
      batch.update(docRef, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
    } else if (op.type === 'delete') {
      batch.delete(docRef);
    }
  }

  /**
   * Executes an update on a versioned collection inside a Firestore runTransaction.
   * Rejects stale writes safely and returns a structured ConcurrencyConflict instead of
   * silently overwriting another user's concurrent edit.
   */
  private async commitVersionedUpdate(
    op: PendingOp,
    actor?: { name: string; role: string }
  ): Promise<{ committed: boolean; conflict?: ConcurrencyConflict }> {
    const key = this.docKey(op.collectionName, op.docId);
    const expectedBaseVersion = this.cloudVersions.get(key) ?? 0;
    const docRef = doc(db, op.collectionName, op.docId);
    const updatable = this.buildUpdatableFields(op);

    type TxOutcome =
      | { status: 'committed'; nextVersion: number }
      | { status: 'skipped_immutable' }
      | { status: 'conflict'; serverVersion: number; serverData: Record<string, unknown> };

    const outcome: TxOutcome = await runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists()) {
        return { status: 'skipped_immutable' };
      }

      const serverData = snap.data() as Record<string, unknown>;
      const serverTerminal = classifyCloudTerminalState(op.collectionName, serverData);
      if (serverTerminal.irdLocked) {
        return { status: 'skipped_immutable' };
      }

      const serverVersion =
        typeof serverData.version === 'number' && Number.isFinite(serverData.version)
          ? Math.floor(serverData.version)
          : 0;

      // Detect concurrent edit by another user/session
      if (serverVersion > expectedBaseVersion) {
        return {
          status: 'conflict',
          serverVersion,
          serverData,
        };
      }

      const nextVersion = serverVersion + 1;
      tx.update(docRef, {
        ...updatable,
        version: nextVersion,
        lastModifiedBy: clampString(actor?.name || 'System', 160, 'System'),
        lastModifiedByRole: clampString(actor?.role || 'Staff', 80, 'Staff'),
        updatedAt: serverTimestamp(),
      });

      return { status: 'committed', nextVersion };
    });

    if (outcome.status === 'committed') {
      this.cloudVersions.set(key, outcome.nextVersion);
      this.markOpsCommitted([op]);
      return { committed: true };
    }

    if (outcome.status === 'skipped_immutable') {
      this.cloudIrdLockedKeys.add(key);
      this.cloudTerminalUpdateKeys.add(key);
      return { committed: false };
    }

    // Conflict detected — refresh our local mirror of the server doc so future edits start from latest
    this.liveBuckets[op.collectionName][op.docId] = outcome.serverData;
    this.recordCloudDocState(op.collectionName, op.docId, outcome.serverData);

    const conflict: ConcurrencyConflict = {
      id: `CONF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      collectionName: op.collectionName,
      docId: op.docId,
      recordLabel: extractRecordLabel(op.collectionName, op.fields),
      localVersion: expectedBaseVersion,
      serverVersion: outcome.serverVersion,
      serverModifiedBy:
        typeof outcome.serverData.lastModifiedBy === 'string'
          ? outcome.serverData.lastModifiedBy
          : undefined,
      serverModifiedByRole:
        typeof outcome.serverData.lastModifiedByRole === 'string'
          ? outcome.serverData.lastModifiedByRole
          : undefined,
      detectedAt: new Date().toISOString(),
      serverData: outcome.serverData,
    };

    return { committed: false, conflict };
  }

  private markOpsCommitted(ops: PendingOp[]): { written: number; deleted: number } {
    let written = 0;
    let deleted = 0;
    for (const op of ops) {
      const key = this.docKey(op.collectionName, op.docId);
      if (op.type === 'delete') {
        this.clearCloudDocState(key);
        deleted++;
      } else {
        this.existingKeys.add(key);
        if (op.type === 'create' && VERSIONED_COLLECTIONS.has(op.collectionName)) {
          this.cloudVersions.set(key, 1);
        }
        if (op.fingerprint) {
          this.syncedFingerprints.set(key, op.fingerprint);
        }
        if (op.fields) {
          const terminal = classifyCloudTerminalState(op.collectionName, op.fields);
          if (terminal.irdLocked) this.cloudIrdLockedKeys.add(key);
          if (terminal.terminalUpdate) this.cloudTerminalUpdateKeys.add(key);
          if (terminal.terminalDelete) this.cloudTerminalDeleteKeys.add(key);
        }
        written++;
      }
    }
    return { written, deleted };
  }

  /**
   * Computes per-document diff against the last synced cloud snapshot and commits
   * changed/new/deleted documents. Mutable versioned updates use atomic Firestore
   * transactions to prevent concurrent silent overwrites.
   */
  public async syncDatabaseDiff(
    uid: string,
    nextDb: AppDatabase,
    options: {
      allowDeletes?: boolean;
      forceAll?: boolean;
      isAdmin?: boolean;
      actor?: { name: string; role: string };
    } = {}
  ): Promise<{ written: number; deleted: number; conflicts: ConcurrencyConflict[]; timestamp: string }> {
    const { allowDeletes = true, forceAll = false, isAdmin = false, actor } = options;

    // Ensure cloud key/terminal index is populated for this uid before diffing so we never
    // accidentally emit batch.set() (create) on already-existing documents (which fails createdAt immutability).
    if (this.activeUid !== uid) {
      await this.loadWorkspace(uid);
    }

    const prepared = buildAllPreparedDocs(uid, nextDb, this.existingKeys);
    const nextKeys = new Set<string>();
    const batchOps: PendingOp[] = [];
    const versionedUpdateOps: PendingOp[] = [];

    for (const item of prepared) {
      const key = this.docKey(item.collectionName, item.docId);
      nextKeys.add(key);
      const existsInCloud = this.existingKeys.has(key);
      const prevFp = this.syncedFingerprints.get(key);

      if (!existsInCloud) {
        batchOps.push({
          type: 'create',
          collectionName: item.collectionName,
          docId: item.docId,
          fields: item.fields,
          fingerprint: item.fingerprint,
        });
      } else {
        // Statutory Nepal IRD Audit Lock & Append-Only Posted Ledger Protection
        if (this.cloudIrdLockedKeys.has(key)) {
          continue;
        }
        // Terminal state locks (Closed job cards, Exited gate passes, Cancelled appointments) cannot be updated by non-admins
        if (!isAdmin && this.cloudTerminalUpdateKeys.has(key)) {
          continue;
        }
        if (prevFp !== item.fingerprint || (forceAll && !item.isTerminal)) {
          const updateOp: PendingOp = {
            type: 'update',
            collectionName: item.collectionName,
            docId: item.docId,
            fields: item.fields,
            fingerprint: item.fingerprint,
          };
          if (VERSIONED_COLLECTIONS.has(item.collectionName)) {
            versionedUpdateOps.push(updateOp);
          } else {
            batchOps.push(updateOp);
          }
        }
      }
    }

    if (allowDeletes) {
      for (const existingKey of Array.from(this.existingKeys)) {
        if (!nextKeys.has(existingKey)) {
          // Never attempt to delete IRD-locked/Paid invoices, append-only posted ledgers, or terminal docs locked for non-admins
          if (this.cloudIrdLockedKeys.has(existingKey)) {
            continue;
          }
          if (!isAdmin && this.cloudTerminalDeleteKeys.has(existingKey)) {
            continue;
          }
          const slashIdx = existingKey.indexOf('/');
          const colName = existingKey.slice(0, slashIdx) as CollectionName;
          const docId = existingKey.slice(slashIdx + 1);
          batchOps.push({
            type: 'delete',
            collectionName: colName,
            docId,
          });
        }
      }
    }

    if (batchOps.length === 0 && versionedUpdateOps.length === 0) {
      return { written: 0, deleted: 0, conflicts: [], timestamp: new Date().toISOString() };
    }

    const CHUNK_SIZE = 350;
    let written = 0;
    let deleted = 0;
    const conflicts: ConcurrencyConflict[] = [];
    this.isWriting = true;

    try {
      // 1. Execute version-guarded updates atomically via runTransaction
      for (const op of versionedUpdateOps) {
        try {
          const res = await this.commitVersionedUpdate(op, actor);
          if (res.committed) {
            written++;
          } else if (res.conflict) {
            conflicts.push(res.conflict);
          }
        } catch (txErr) {
          const errMsg = txErr instanceof Error ? txErr.message : String(txErr);
          const isPermissionErr =
            errMsg.toLowerCase().includes('permission') ||
            (typeof txErr === 'object' &&
              txErr !== null &&
              'code' in txErr &&
              String((txErr as { code?: string }).code) === 'permission-denied');
          if (isPermissionErr) {
            const protectedKey = this.docKey(op.collectionName, op.docId);
            this.cloudTerminalUpdateKeys.add(protectedKey);
            if (
              op.collectionName === COLLECTIONS.invoices ||
              op.collectionName === COLLECTIONS.accountingRecords ||
              op.collectionName === COLLECTIONS.salesBillingRecords
            ) {
              this.cloudIrdLockedKeys.add(protectedKey);
            }
            console.warn(
              `Skipped immutable/terminal cloud record ${protectedKey} during versioned update.`
            );
            continue;
          }
          handleFirestoreError(txErr, OperationType.UPDATE, `${op.collectionName}/${op.docId}`);
        }
      }

      // 2. Execute creates, deletes, and non-versioned updates via chunked writeBatches
      for (let i = 0; i < batchOps.length; i += CHUNK_SIZE) {
        const chunk = batchOps.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);

        for (const op of chunk) {
          this.applyOpToBatch(batch, uid, op, actor);
        }

        try {
          await batch.commit();
          const stats = this.markOpsCommitted(chunk);
          written += stats.written;
          deleted += stats.deleted;
        } catch (error) {
          if (chunk.length > 1) {
            let firstFailure: { error: unknown; op: PendingOp } | null = null;
            for (const op of chunk) {
              const singleBatch = writeBatch(db);
              this.applyOpToBatch(singleBatch, uid, op, actor);
              try {
                await singleBatch.commit();
                const stats = this.markOpsCommitted([op]);
                written += stats.written;
                deleted += stats.deleted;
              } catch (singleErr) {
                const errMsg = singleErr instanceof Error ? singleErr.message : String(singleErr);
                const isPermissionErr =
                  errMsg.toLowerCase().includes('permission') ||
                  (typeof singleErr === 'object' &&
                    singleErr !== null &&
                    'code' in singleErr &&
                    String((singleErr as { code?: string }).code) === 'permission-denied');
                const isProtectedCollection =
                  op.collectionName === COLLECTIONS.invoices ||
                  op.collectionName === COLLECTIONS.gatePasses ||
                  op.collectionName === COLLECTIONS.jobCards ||
                  op.collectionName === COLLECTIONS.appointments ||
                  op.collectionName === COLLECTIONS.accountingRecords ||
                  op.collectionName === COLLECTIONS.salesBillingRecords;

                if (isPermissionErr && op.type !== 'create' && isProtectedCollection) {
                  const protectedKey = this.docKey(op.collectionName, op.docId);
                  this.cloudTerminalUpdateKeys.add(protectedKey);
                  if (
                    op.collectionName === COLLECTIONS.invoices ||
                    op.collectionName === COLLECTIONS.accountingRecords ||
                    op.collectionName === COLLECTIONS.salesBillingRecords
                  ) {
                    this.cloudIrdLockedKeys.add(protectedKey);
                  }
                  console.warn(
                    `Skipped immutable/terminal cloud record ${protectedKey} (${op.type}) during sync.`
                  );
                  continue;
                }
                if (!firstFailure) {
                  firstFailure = { error: singleErr, op };
                }
              }
            }
            if (firstFailure) {
              const opType =
                firstFailure.op.type === 'create'
                  ? OperationType.CREATE
                  : firstFailure.op.type === 'update'
                    ? OperationType.UPDATE
                    : OperationType.DELETE;
              handleFirestoreError(
                firstFailure.error,
                opType,
                `${firstFailure.op.collectionName}/${firstFailure.op.docId}`
              );
            }
          } else {
            const single = chunk[0];
            const opType =
              single.type === 'create'
                ? OperationType.CREATE
                : single.type === 'update'
                  ? OperationType.UPDATE
                  : OperationType.DELETE;
            handleFirestoreError(error, opType, `${single.collectionName}/${single.docId}`);
          }
        }
      }
    } finally {
      this.isWriting = false;
    }

    return { written, deleted, conflicts, timestamp: new Date().toISOString() };
  }

  /**
   * Developer Portal helper: list all staff_accounts across tenants for approval review.
   */
  public async listAllStaffAccountsForDeveloper(): Promise<
    Array<{ docId: string; ownerUid: string; user: UserAccount }>
  > {
    try {
      const snap = await getDocs(query(collection(db, COLLECTIONS.staffAccounts), limit(200)));
      const results: Array<{ docId: string; ownerUid: string; user: UserAccount }> = [];
      snap.forEach((docSnap) => {
        const docData = docSnap.data() as Record<string, unknown>;
        const rawPerms = (docData.permissions as Record<string, unknown>) || {};
        const verificationStatus = (rawPerms._verificationStatus as StaffVerificationStatus | undefined) || 'Verified';
        const user: UserAccount = {
          id: String(docData.id || docSnap.id),
          name: String(docData.name || 'Workshop Staff'),
          username: String(docData.username || 'staff'),
          email: String(docData.email || ''),
          phone: docData.phone ? String(docData.phone) : undefined,
          role: (docData.role as UserAccount['role']) || 'Service Advisor',
          isActive:
            verificationStatus === 'Pending Developer Approval' || verificationStatus === 'Rejected'
              ? false
              : Boolean(docData.isActive),
          verificationStatus,
          requestedBy: rawPerms._requestedBy ? String(rawPerms._requestedBy) : undefined,
          requestedAt: rawPerms._requestedAt ? String(rawPerms._requestedAt) : undefined,
          approvedBy: rawPerms._approvedBy ? String(rawPerms._approvedBy) : undefined,
          approvedAt: rawPerms._approvedAt ? String(rawPerms._approvedAt) : undefined,
          rejectionReason: rawPerms._rejectionReason ? String(rawPerms._rejectionReason) : undefined,
          permissions: {
            canEditMasters: Boolean(rawPerms.canEditMasters),
            canCreateJobCard: rawPerms.canCreateJobCard !== undefined ? Boolean(rawPerms.canCreateJobCard) : true,
            canEditJobCard: rawPerms.canEditJobCard !== undefined ? Boolean(rawPerms.canEditJobCard) : true,
            canIssueBill: Boolean(rawPerms.canIssueBill),
            canManageInventory: Boolean(rawPerms.canManageInventory),
            canViewFinancials: Boolean(rawPerms.canViewFinancials),
            canManageWarranty: Boolean(rawPerms.canManageWarranty),
          },
        };
        results.push({
          docId: docSnap.id,
          ownerUid: String(docData.ownerUid || ''),
          user,
        });
      });
      return results;
    } catch (err) {
      console.warn('Unable to list staff_accounts from Firestore for developer:', err);
      return [];
    }
  }

  /**
   * Developer Portal helper: approve or reject a tenant-added staff account directly in Firestore.
   */
  public async updateStaffVerificationStatus(params: {
    docId: string;
    user: UserAccount;
    status: StaffVerificationStatus;
    actorEmail: string;
    rejectionReason?: string;
  }): Promise<void> {
    const { docId, user, status, actorEmail, rejectionReason } = params;
    const nowIso = new Date().toISOString();
    const nextPermissions: Record<string, unknown> = {
      ...(user.permissions || {}),
      _verificationStatus: status,
      ...(user.requestedBy ? { _requestedBy: user.requestedBy } : {}),
      ...(user.requestedAt ? { _requestedAt: user.requestedAt } : {}),
      _approvedBy: actorEmail,
      _approvedAt: nowIso,
      ...(status === 'Rejected' && rejectionReason ? { _rejectionReason: rejectionReason } : {}),
    };
    await updateDoc(doc(db, COLLECTIONS.staffAccounts, docId), {
      isActive: status === 'Verified',
      permissions: nextPermissions,
      updatedAt: serverTimestamp(),
    });
  }
}

export const firestoreSync = new FirestoreSyncService();
