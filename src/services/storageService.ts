import { 
  UserAccount,
  UserRole,
  getDefaultPermissionsForRole,
  WorkshopProfile,
  ServicePriceItem,
  WorkshopBay,
  Technician,
  Customer,
  SparePart,
  JobCard,
  Appointment,
  Invoice,
  WarrantyRecord,
  WarrantyClaim,
  PartsQuotation,
  PartsSalesOrder,
  PartsSalesReturn,
  GLAccount,
  GLJournalEntry,
  VatLedgerEntry,
  InsuranceClaim,
  PurchaseOrder,
  GatePass,
  CashierVoucher,
  ReadyNotificationLog,
  ManualInvoiceRecord,
  SalesPaymentReceipt,
  ManualSalesReturnRecord,
  DeliveryChallan,
  PurchaseReturnRecord,
  AreaAgentRecord,
  BankReconciliationEntry,
  VoucherLockConfig,
  TenantAuditLogEntry,
  PostDatedCheque,
  LetterOfCredit,
  ImportCostingRecord,
  BillingTemplateConfig,
  CbmsSubmissionLog,
  FinancialAccount,
  PaymentAllocation,
  ExpenseRecord,
  SupplierPaymentRecord,
  CashierDayCloseRecord,
  SupplierRecord,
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
  AutoBackupSnapshot
} from '../types';
import {
  recomputeGlBalancesFromJournal,
  STANDARD_GL_ACCOUNT_TEMPLATES,
} from '../utils/accountingEngine';
import { ensureCustomerUid } from '../utils/customerUid';

const STORAGE_KEY = 'NEPAL_WORKSHOP_ERP_V2';
const ACTIVE_USER_KEY = 'NEPAL_WORKSHOP_CURRENT_USER';
const AUTH_SESSION_KEY = 'NEPAL_WORKSHOP_IS_LOGGED_IN';
const IDB_NAME = 'NEPAL_WORKSHOP_ERP_IDB';
const IDB_STORE = 'erp_state';
const IDB_KEY = 'primary_db';
const LOCAL_STORAGE_MAX_CHARS = 3_200_000; // ~3.2MB safe ceiling below browser 5MB quota

const toFiniteNum = (value: unknown, fallback: number): number => {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const openErpIndexedDb = (): Promise<IDBDatabase | null> => {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const readFromIndexedDb = async (): Promise<any | null> => {
  const idb = await openErpIndexedDb();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const writeToIndexedDb = async (data: AppDatabase): Promise<void> => {
  const idb = await openErpIndexedDb();
  if (!idb) return;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(data, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
};

const clearIndexedDb = async (): Promise<void> => {
  const idb = await openErpIndexedDb();
  if (!idb) return;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
};

export interface AppDatabase {
  profile: WorkshopProfile;
  users: UserAccount[];
  currentUser: UserAccount;
  servicePriceBook: ServicePriceItem[];
  servicePriceList?: ServicePriceItem[];
  bays: WorkshopBay[];
  technicians: Technician[];
  customers: Customer[];
  parts: SparePart[];
  partsQuotations: PartsQuotation[];
  partsSalesOrders: PartsSalesOrder[];
  partsSalesReturns: PartsSalesReturn[];
  jobCards: JobCard[];
  appointments: Appointment[];
  invoices: Invoice[];
  gatePasses: GatePass[];
  warrantyRecords: WarrantyRecord[];
  warrantyClaims: WarrantyClaim[];
  glAccounts: GLAccount[];
  journalEntries: GLJournalEntry[];
  vatLedger: VatLedgerEntry[];
  insuranceClaims: InsuranceClaim[];
  purchaseOrders: PurchaseOrder[];
  cashierVouchers: CashierVoucher[];
  readyNotifications: ReadyNotificationLog[];
  manualInvoices: ManualInvoiceRecord[];
  manualSalesPayments: SalesPaymentReceipt[];
  manualSalesReturns: ManualSalesReturnRecord[];
  deliveryChallans?: DeliveryChallan[];
  purchaseReturns?: PurchaseReturnRecord[];
  areaAgents?: AreaAgentRecord[];
  bankReconciliations?: BankReconciliationEntry[];
  voucherLockConfig?: VoucherLockConfig;
  tenantAuditLogs?: TenantAuditLogEntry[];
  postDatedCheques?: PostDatedCheque[];
  lettersOfCredit?: LetterOfCredit[];
  importCostings?: ImportCostingRecord[];
  billingTemplateConfig?: BillingTemplateConfig;
  cbmsLogs?: CbmsSubmissionLog[];
  financialAccounts?: FinancialAccount[];
  paymentAllocations?: PaymentAllocation[];
  expenses?: ExpenseRecord[];
  supplierPayments?: SupplierPaymentRecord[];
  cashierDayCloses?: CashierDayCloseRecord[];
  suppliers?: SupplierRecord[];
  fixedAssets?: FixedAsset[];
  fixedAssetTaxPoolOpenings?: FixedAssetTaxPoolOpening[];
  postedDepreciationRuns?: PostedDepreciationRun[];
  loans?: LoanAccount[];
  postedLoanInterestRuns?: PostedLoanInterestRun[];
  invoiceSequenceCounters?: Record<string, number>;
  draftInvoices?: DraftInvoice[];
  payrollEmployees?: PayrollEmployee[];
  payrollRuns?: PayrollRun[];
  payrollTaxSlabs?: PayrollTaxSlab[];
  tdsRates?: TdsRateConfig[];
  tdsEntries?: TdsLedgerEntry[];
  tdsDeposits?: TdsDepositVoucher[];
  exciseRates?: ExciseRateConfig[];
  exciseEntries?: ExciseLedgerEntry[];
  exciseFilings?: ExciseReturnFiling[];
  advanceTaxInstallments?: AdvanceTaxInstallment[];
  customerTdsCredits?: CustomerTdsCredit[];
  boms?: BillOfMaterial[];
  productionRuns?: ProductionRun[];
  stockBatches?: StockBatch[];
  serialUnits?: SerialUnitRecord[];
  openingBalances?: OpeningBalancesState;
  vatPeriodFilings?: VatPeriodFiling[];
  auditReportConfig?: AuditReportConfig;
  documents?: DocumentAttachment[];
  autoBackupSnapshots?: AutoBackupSnapshot[];
  lastCloudSync: string;
  isCloudSynced: boolean;
}

/**
 * Idempotent migration that seeds 1:1 linked Cash/Bank FinancialAccounts from existing
 * Chart of Accounts (1010, 1020, 1030, 1040) without altering any historical GL balance,
 * backfills financialAccountId on legacy payment receipts & cashier vouchers, and derives
 * SupplierRecord entries from existing purchase orders.
 */
export function migrateFinancialAccountsAndBackfill(
  db: AppDatabase,
  tenantId = 'DEFAULT-TENANT'
): AppDatabase {
  const now = new Date().toISOString();
  const existingAccounts: FinancialAccount[] = Array.isArray(db.financialAccounts)
    ? db.financialAccounts.map((a) => ({ ...a }))
    : [];

  const postedGlCodes = new Set<string>();
  (db.journalEntries || []).forEach((je) => {
    (je.lines || []).forEach((l) => {
      if (l.accountCode) postedGlCodes.add(l.accountCode);
    });
  });

  const defaultSeeds: Array<{
    glCode: string;
    account: Omit<FinancialAccount, 'hasTransactions' | 'createdAt' | 'updatedAt'>;
  }> = [
    {
      glCode: '1010',
      account: {
        id: 'FIN-CASH-1010',
        tenantId,
        accountType: 'cash',
        displayName: 'Main Cash Counter',
        code: 'CASH-MAIN',
        currencyCode: 'NPR',
        glAccountCode: '1010',
        glAccountName: 'Cash in Hand (Cashier Drawer)',
        isActive: true,
        createdBy: 'System Migration',
      },
    },
    {
      glCode: '1020',
      account: {
        id: 'FIN-BANK-1020',
        tenantId,
        accountType: 'bank',
        displayName: 'Nabil Bank Current A/C',
        code: 'BANK-NABIL',
        currencyCode: 'NPR',
        bankName: 'Nabil Bank Limited',
        accountName: db.profile?.legalEntityName || db.profile?.name || 'Workshop Operating Account',
        accountNumber: '01201017500894',
        bankAccountType: 'Current',
        glAccountCode: '1020',
        glAccountName: 'Nabil Bank Ltd. - Current Account',
        isActive: true,
        createdBy: 'System Migration',
      },
    },
    {
      glCode: '1030',
      account: {
        id: 'FIN-BANK-1030',
        tenantId,
        accountType: 'bank',
        displayName: 'Fonepay Merchant Settlement',
        code: 'BANK-FONEPAY',
        currencyCode: 'NPR',
        bankName: 'Fonepay Settlement Clearing',
        accountName: db.profile?.name || 'Workshop Fonepay Merchant',
        accountNumber: '9001030004412',
        bankAccountType: 'Current',
        glAccountCode: '1030',
        glAccountName: 'Fonepay Settlement Clearing Account',
        isActive: true,
        createdBy: 'System Migration',
      },
    },
    {
      glCode: '1040',
      account: {
        id: 'FIN-BANK-1040',
        tenantId,
        accountType: 'bank',
        displayName: 'NepalPay / connectIPS Clearing',
        code: 'BANK-NCHL',
        currencyCode: 'NPR',
        bankName: 'NCHL connectIPS / NepalPay Clearing',
        accountName: db.profile?.name || 'Workshop NCHL Clearing',
        accountNumber: '9001040008821',
        bankAccountType: 'Current',
        glAccountCode: '1040',
        glAccountName: 'NCHL NepalPay / connectIPS Clearing',
        isActive: true,
        createdBy: 'System Migration',
      },
    },
  ];

  const byGl = new Map<string, FinancialAccount>();
  existingAccounts.forEach((acc) => {
    const hasTx = Boolean(acc.hasTransactions || postedGlCodes.has(acc.glAccountCode));
    byGl.set(acc.glAccountCode, {
      ...acc,
      tenantId: acc.tenantId || tenantId,
      currencyCode: acc.currencyCode || 'NPR',
      hasTransactions: hasTx,
    });
  });

  const hasLegacyTransactions =
    (db.journalEntries || []).length > 0 ||
    (db.invoices || []).length > 0 ||
    (db.manualSalesPayments || []).length > 0 ||
    (db.cashierVouchers || []).length > 0;

  if (byGl.size === 0) {
    if (hasLegacyTransactions) {
      defaultSeeds.forEach(({ glCode, account }) => {
        const matchedGl = (db.glAccounts || []).find((g) => g.accountCode === glCode);
        byGl.set(glCode, {
          ...account,
          glAccountName: matchedGl?.accountName || account.glAccountName,
          hasTransactions: postedGlCodes.has(glCode),
          createdAt: now,
          updatedAt: now,
        });
      });
    }
  } else {
    // Ensure at least one cash account exists linked to 1010 if missing
    if (!Array.from(byGl.values()).some((a) => a.accountType === 'cash')) {
      const cashSeed = defaultSeeds[0];
      byGl.set(cashSeed.glCode, {
        ...cashSeed.account,
        hasTransactions: postedGlCodes.has(cashSeed.glCode),
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  const financialAccounts = Array.from(byGl.values());
  const defaultCashId = financialAccounts.find((a) => a.accountType === 'cash')?.id || 'FIN-CASH-1010';
  const defaultBankId = financialAccounts.find((a) => a.accountType === 'bank')?.id || 'FIN-BANK-1020';
  const defaultQrId =
    financialAccounts.find((a) => a.glAccountCode === '1030')?.id || defaultBankId;

  const resolveAccountIdForMethod = (method?: string): string => {
    const m = (method || '').toLowerCase();
    if (m.includes('cash')) return defaultCashId;
    if (m.includes('qr') || m.includes('fonepay')) return defaultQrId;
    return defaultBankId;
  };

  const manualSalesPayments = (db.manualSalesPayments || []).map((p) =>
    p.financialAccountId
      ? p
      : { ...p, financialAccountId: resolveAccountIdForMethod(p.method), currencyCode: p.currencyCode || 'NPR' }
  );

  const cashierVouchers = (db.cashierVouchers || []).map((v) =>
    v.financialAccountId ? v : { ...v, financialAccountId: defaultCashId }
  );

  // Derive Suppliers from existing Purchase Orders if none exist yet
  const existingSuppliers: SupplierRecord[] = Array.isArray(db.suppliers) ? [...db.suppliers] : [];
  const supplierNames = new Set(existingSuppliers.map((s) => s.name.trim().toLowerCase()));
  (db.purchaseOrders || []).forEach((po, idx) => {
    const name = (po.supplierName || po.vendorName || '').trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (!supplierNames.has(key)) {
      supplierNames.add(key);
      existingSuppliers.push({
        id: po.supplierId || `SUP-${String(existingSuppliers.length + idx + 1).padStart(3, '0')}`,
        tenantId,
        code: `SUP-${String(existingSuppliers.length + 1).padStart(3, '0')}`,
        name,
        phone: po.supplierContact,
        address: po.supplierAddress,
        panVatNumber: po.supplierPanVat,
        paymentTermsDays: 30,
        openingBalance: 0,
        isActive: true,
        createdAt: po.createdAt || now,
      });
    }
  });

  // Backfill supplierId & balanceDue on Purchase Orders without altering amounts
  const supplierByName = new Map<string, SupplierRecord>();
  existingSuppliers.forEach((s) => supplierByName.set(s.name.trim().toLowerCase(), s));
  const purchaseOrders = (db.purchaseOrders || []).map((po) => {
    const matched = supplierByName.get((po.supplierName || po.vendorName || '').trim().toLowerCase());
    const paid = Number(po.paidAmount ?? 0);
    const total = Number(po.totalAmount ?? 0);
    return {
      ...po,
      supplierId: po.supplierId || matched?.id || `SUP-GEN-${po.id}`,
      paidAmount: paid,
      balanceDue: po.balanceDue !== undefined ? po.balanceDue : Math.max(0, Math.round((total - paid) * 100) / 100),
      paymentStatus:
        po.paymentStatus || (paid >= total - 0.01 && total > 0 ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Unpaid'),
      currencyCode: po.currencyCode || 'NPR',
    };
  });

  return {
    ...db,
    financialAccounts,
    paymentAllocations: Array.isArray(db.paymentAllocations) ? db.paymentAllocations : [],
    expenses: Array.isArray(db.expenses) ? db.expenses : [],
    supplierPayments: Array.isArray(db.supplierPayments) ? db.supplierPayments : [],
    cashierDayCloses: Array.isArray(db.cashierDayCloses) ? db.cashierDayCloses : [],
    suppliers: existingSuppliers,
    manualSalesPayments,
    cashierVouchers,
    purchaseOrders,
  };
}

const INITIAL_PROFILE: WorkshopProfile = {
  name: 'Sagarmatha Multi-Care Auto Workshop',
  legalEntityName: 'Sagarmatha Automobile Engineering & Repair Pvt. Ltd.',
  panVatNumber: '302849182',
  address: 'Ring Road, Sukedhara-04, Ward No. 4',
  city: 'Kathmandu',
  district: 'Kathmandu',
  province: 'Bagmati Province',
  contactNumber: '+977-1-4378912 / 9851087654',
  email: 'service@sagarmathaauto.com.np',
  website: 'https://sagarmathaauto.com.np',
  fiscalYear: '2081/2082',
  irdCbmsEnabled: true,
  irdApiUrl: 'https://cbms.ird.gov.np/api/v1/realtime-bill',
  irdUsername: 'SAGAR_CBMS_302849182',
  currencySymbol: 'Rs.',
  currencyCode: 'NPR',
  defaultVatRate: 13
};

const INITIAL_USERS: UserAccount[] = [
  {
    id: 'USR-01',
    name: 'Suman Sharma (Admin)',
    username: 'admin',
    email: 'suman.admin@sagarmathaauto.com.np',
    phone: '+977-9851011223',
    role: 'Admin',
    password: 'admin',
    isActive: true,
    permissions: {
      canEditMasters: true,
      canCreateJobCard: true,
      canEditJobCard: true,
      canIssueBill: true,
      canManageInventory: true,
      canViewFinancials: true,
      canManageWarranty: true
    }
  }
];

const INITIAL_SERVICE_PRICE_BOOK: ServicePriceItem[] = [
  {
    id: 'SRV-01',
    code: 'SRV-GEN-PMS',
    name: 'Periodic Maintenance Service (PMS) - 45-Point Checkup',
    category: 'General Service',
    standardHours: 2.5,
    baseLaborRate: 2500,
    vatRate: 13,
    isTaxable: true,
    description: 'Complete engine oil flushing, air/oil filter inspection, spark plug cleaning, underbody inspection and fluid top-ups.'
  },
  {
    id: 'SRV-02',
    code: 'SRV-BRK-PAD',
    name: 'Front Brake Disc & Pad Replacement Labor',
    category: 'Brake & Suspension',
    standardHours: 1.5,
    baseLaborRate: 1800,
    vatRate: 13,
    isTaxable: true,
    description: 'Caliper pin greasing, rotor turning inspection, pad replacement and hydraulic brake bleeding.'
  },
  {
    id: 'SRV-03',
    code: 'SRV-CLUTCH-OVR',
    name: 'Complete Clutch Plate & Flywheel Overhaul',
    category: 'Engine & Transmission',
    standardHours: 5.0,
    baseLaborRate: 5500,
    vatRate: 13,
    isTaxable: true,
    description: 'Gearbox drop, clutch pressure plate and friction disc alignment, release bearing replacement.'
  },
  {
    id: 'SRV-04',
    code: 'SRV-AC-GAS',
    name: 'Automotive AC Vacuuming, Leak Test & Gas Refill (R134a)',
    category: 'Electrical & AC',
    standardHours: 2.0,
    baseLaborRate: 3200,
    vatRate: 13,
    isTaxable: true,
    description: 'PAG compressor oil refill, nitrogen pressure leak testing, vacuum recovery and pure refrigerant recharge.'
  },
  {
    id: 'SRV-05',
    code: 'SRV-3D-ALIGN',
    name: '3D Computerized Wheel Alignment & High-Speed Balancing',
    category: 'Brake & Suspension',
    standardHours: 1.0,
    baseLaborRate: 1500,
    vatRate: 13,
    isTaxable: true,
    description: 'Laser sensor camber/caster/toe correction and 4-wheel lead balancing weights.'
  },
  {
    id: 'SRV-06',
    code: 'SRV-DENT-PAINT',
    name: 'Body Dent Pulling & Oven Baked PU Paint (Per Panel)',
    category: 'Dent & Paint',
    standardHours: 4.0,
    baseLaborRate: 4000,
    vatRate: 13,
    isTaxable: true,
    description: 'Spot dent repair, 2K epoxy primer, computerized paint matching and clear coat heating in booth.'
  }
];

const INITIAL_BAYS: WorkshopBay[] = [
  {
    id: 'BAY-01',
    bayNumber: 'Bay 1',
    name: 'Mechanical Bay 1 (Heavy Lift)',
    type: '2-Post Electro-Hydraulic Lift',
    status: 'Occupied',
    currentVehicleReg: 'BA 02 CHA 8892',
    currentJobCardId: 'JC-81-0021',
    assignedTechnicianId: 'TECH-01'
  },
  {
    id: 'BAY-02',
    bayNumber: 'Bay 2',
    name: 'Mechanical Bay 2 (General Lift)',
    type: '2-Post Electro-Hydraulic Lift',
    status: 'Occupied',
    currentVehicleReg: '02-031 PA 4455',
    currentJobCardId: 'JC-81-0022',
    assignedTechnicianId: 'TECH-02'
  },
  {
    id: 'BAY-03',
    bayNumber: 'Bay 3',
    name: 'Express PMS Pit',
    type: 'Scissor Express Lift',
    status: 'Available',
    assignedTechnicianId: 'TECH-03'
  },
  {
    id: 'BAY-04',
    bayNumber: 'Bay 4',
    name: '3D Laser Alignment Bay',
    type: '3D Wheel Alignment Bay',
    status: 'Available',
    assignedTechnicianId: 'TECH-01'
  },
  {
    id: 'BAY-05',
    bayNumber: 'Bay 5',
    name: 'Auto Electrical & OBD Diagnostic Lab',
    type: 'Diagnostics & Electrical',
    status: 'Occupied',
    currentVehicleReg: 'BA 18 CHA 1029',
    currentJobCardId: 'JC-81-0023',
    assignedTechnicianId: 'TECH-04'
  },
  {
    id: 'BAY-06',
    bayNumber: 'Bay 6',
    name: 'Infrared Heating Paint Booth & Oven',
    type: 'Paint Booth & Oven',
    status: 'Maintenance'
  }
];

const INITIAL_TECHNICIANS: Technician[] = [
  {
    id: 'TECH-01',
    name: 'Bikram Tamang',
    phone: '+977-9813445566',
    specialization: 'Engine & Transmission Overhaul',
    experienceYears: 9,
    assignedBayId: 'BAY-01',
    commissionPercentage: 7,
    isActive: true,
    monthlyTargetHours: 160,
    completedHoursThisMonth: 124
  },
  {
    id: 'TECH-02',
    name: 'Deepak Adhikari',
    phone: '+977-9841887766',
    specialization: 'Suspension, Steering & Brakes',
    experienceYears: 6,
    assignedBayId: 'BAY-02',
    commissionPercentage: 6,
    isActive: true,
    monthlyTargetHours: 150,
    completedHoursThisMonth: 110
  },
  {
    id: 'TECH-03',
    name: 'Manoj Chaudhary',
    phone: '+977-9803221199',
    specialization: 'Express PMS & Quick Lube',
    experienceYears: 4,
    assignedBayId: 'BAY-03',
    commissionPercentage: 5,
    isActive: true,
    monthlyTargetHours: 150,
    completedHoursThisMonth: 95
  },
  {
    id: 'TECH-04',
    name: 'Suresh Maharjan',
    phone: '+977-9860123456',
    specialization: 'Auto Electrical, ECU Diagnostics & AC',
    experienceYears: 8,
    assignedBayId: 'BAY-05',
    commissionPercentage: 8,
    isActive: true,
    monthlyTargetHours: 160,
    completedHoursThisMonth: 138
  }
];

const INITIAL_CUSTOMERS: Customer[] = [
  {
    id: 'CUST-01',
    name: 'Dr. Rameshwor Pokharel',
    phone: '+977-9851088776',
    email: 'dr.rameshwor@gmail.com',
    address: 'Baluwatar-04',
    district: 'Kathmandu',
    customerType: 'Individual',
    pricingTier: 'Retail',
    totalSpent: 128500,
    outstandingBalance: 0,
    createdAt: '2024-03-15',
    lastVisit: '2026-09-08',
    vehicles: [
      {
        id: 'VEH-01',
        registrationNumber: 'BA 02 CHA 8892',
        chassisNumber: 'MALC141EALM829104',
        engineNumber: 'G4LA-918231',
        make: 'Hyundai',
        model: 'Creta 1.5 SX',
        year: 2022,
        fuelType: 'Petrol',
        color: 'Polar White',
        odometerReading: 38400,
        customerName: 'Dr. Rameshwor Pokharel',
        insuranceCompany: 'Shikhar Insurance Co. Ltd.',
        insurancePolicyNumber: 'SHK-081-MOT-89211',
        lastServiceDate: new Date(Date.now() - 145 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        nextServiceDueDate: new Date(Date.now() - 25 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        nextServiceDueKm: 43400
      }
    ]
  },
  {
    id: 'CUST-02',
    name: 'Himalayan Adventure Travels Pvt. Ltd.',
    phone: '+977-1-4428901 / 9801234567',
    email: 'fleet@himalayanadventure.com.np',
    address: 'Thamel, Ward 26',
    district: 'Kathmandu',
    panVatNumber: '601928471',
    customerType: 'Corporate',
    pricingTier: 'Fleet',
    totalSpent: 485000,
    outstandingBalance: 24500,
    createdAt: '2023-08-10',
    lastVisit: '2026-09-10',
    vehicles: [
      {
        id: 'VEH-02',
        registrationNumber: '02-031 PA 4455',
        chassisNumber: 'MA1TA2SKLM8392102',
        engineNumber: 'D4EA-778891',
        make: 'Mahindra',
        model: 'Scorpio S11 4WD',
        year: 2021,
        fuelType: 'Diesel',
        color: 'Diamond Black',
        odometerReading: 78200,
        customerName: 'Himalayan Adventure Travels',
        insuranceCompany: 'Sagarmatha Lumbini Insurance',
        insurancePolicyNumber: 'SALICO-81-COM-1092',
        lastServiceDate: new Date(Date.now() - 116 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        nextServiceDueDate: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        nextServiceDueKm: 83200
      }
    ]
  },
  {
    id: 'CUST-03',
    name: 'Sunita Pradhan',
    phone: '+977-9841998877',
    email: 'sunita.pradhan@yahoo.com',
    address: 'Jawalakhel',
    district: 'Lalitpur',
    customerType: 'Individual',
    pricingTier: 'Retail',
    totalSpent: 64200,
    outstandingBalance: 0,
    createdAt: '2025-01-20',
    lastVisit: '2026-09-02',
    vehicles: [
      {
        id: 'VEH-03',
        registrationNumber: 'BA 18 CHA 1029',
        chassisNumber: 'MBHEC414LL8392019',
        engineNumber: 'K12M-849102',
        make: 'Suzuki',
        model: 'Swift ZXi',
        year: 2023,
        fuelType: 'Petrol',
        color: 'Fire Red',
        odometerReading: 21900,
        customerName: 'Sunita Pradhan',
        insuranceCompany: 'NLG Insurance Company Ltd.',
        insurancePolicyNumber: 'NLG-2081-PVT-4432',
        lastServiceDate: new Date(Date.now() - 12 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        nextServiceDueDate: new Date(Date.now() + 108 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        nextServiceDueKm: 26900
      }
    ]
  }
];

const INITIAL_PARTS: SparePart[] = [
  {
    id: 'PART-01',
    sku: 'SKU-FLTR-OIL-HY01',
    partNumber: '26300-35505',
    oemNumber: '26300-35505-HY',
    name: 'Genuine Engine Oil Filter (Spin-on)',
    category: 'Filters & Fluids',
    compatibleModels: ['Hyundai Creta', 'Kia Seltos', 'Hyundai Venue', 'Hyundai i20'],
    rackLocation: 'Bin-A1-04',
    barcode: '890123400101',
    costPrice: 420,
    sellingPrice: 750,
    vatRate: 13,
    hsnSacCode: '84212300',
    currentStock: 48,
    minReorderLevel: 15,
    maxStockLevel: 90,
    safetyStock: 10,
    monthlyConsumption: 40,
    unit: 'pcs',
    fmsClass: 'Fast',
    abcClass: 'C',
    substitutePartIds: ['PART-05'],
    leadTimeDays: 2,
    lastRestockedDate: '2026-09-01',
    preferredVendor: 'Laxmi Intercontinental (Hyundai Nepal)'
  },
  {
    id: 'PART-02',
    sku: 'SKU-BRK-PAD-FR01',
    partNumber: '58101-M0A00',
    oemNumber: '58101-1RA00',
    name: 'Ceramic Front Brake Pad Set (Low Dust)',
    category: 'Brakes',
    compatibleModels: ['Hyundai Creta 1.5', 'Kia Seltos 1.5'],
    rackLocation: 'Bin-B2-12',
    barcode: '890123400102',
    costPrice: 2800,
    sellingPrice: 4600,
    vatRate: 13,
    hsnSacCode: '87083000',
    currentStock: 14,
    minReorderLevel: 8,
    maxStockLevel: 30,
    safetyStock: 5,
    monthlyConsumption: 18,
    unit: 'sets',
    fmsClass: 'Fast',
    abcClass: 'A',
    substitutePartIds: [],
    leadTimeDays: 3,
    lastRestockedDate: '2026-08-25',
    preferredVendor: 'Brembo / Bosch Nepal Importers'
  },
  {
    id: 'PART-03',
    sku: 'SKU-CLT-PLT-MH01',
    partNumber: '0303BC0191N',
    oemNumber: 'MH-303-CLT',
    name: 'Clutch Disc & Cover Assembly (Heavy Duty)',
    category: 'Transmission',
    compatibleModels: ['Mahindra Scorpio 2.2 mHawk', 'Mahindra Bolero Pickup'],
    rackLocation: 'Bin-C3-08',
    barcode: '890123400103',
    costPrice: 7800,
    sellingPrice: 12500,
    vatRate: 13,
    hsnSacCode: '87089300',
    currentStock: 5,
    minReorderLevel: 4,
    maxStockLevel: 15,
    safetyStock: 2,
    monthlyConsumption: 6,
    unit: 'sets',
    fmsClass: 'Medium',
    abcClass: 'A',
    substitutePartIds: [],
    leadTimeDays: 5,
    lastRestockedDate: '2026-08-18',
    preferredVendor: 'Agni Incorporated (Mahindra Nepal)'
  },
  {
    id: 'PART-04',
    sku: 'SKU-FLTR-AIR-SZ01',
    partNumber: '13780-68P00',
    oemNumber: 'SZ-13780-68',
    name: 'Engine Air Filter High Flow (Dry Paper)',
    category: 'Filters & Fluids',
    compatibleModels: ['Suzuki Swift K12', 'Suzuki Baleno', 'Suzuki Dzire'],
    rackLocation: 'Bin-A2-02',
    barcode: '890123400104',
    costPrice: 380,
    sellingPrice: 680,
    vatRate: 13,
    hsnSacCode: '84213100',
    currentStock: 22,
    minReorderLevel: 10,
    maxStockLevel: 45,
    safetyStock: 6,
    monthlyConsumption: 25,
    unit: 'pcs',
    fmsClass: 'Fast',
    abcClass: 'C',
    substitutePartIds: [],
    leadTimeDays: 2,
    lastRestockedDate: '2026-09-05',
    preferredVendor: 'CG Motocorp (Suzuki Nepal)'
  },
  {
    id: 'PART-05',
    sku: 'SKU-BOSCH-OIL-UNIV',
    partNumber: '0986AF0059',
    oemNumber: 'BOSCH-FLTR-F059',
    name: 'Bosch Premium Synthetic Oil Filter (Interchangeable)',
    category: 'Filters & Fluids',
    compatibleModels: ['Hyundai Creta', 'Suzuki Swift', 'Honda City'],
    rackLocation: 'Bin-A1-06',
    barcode: '890123400105',
    costPrice: 390,
    sellingPrice: 700,
    vatRate: 13,
    hsnSacCode: '84212300',
    currentStock: 30,
    minReorderLevel: 12,
    maxStockLevel: 60,
    safetyStock: 8,
    monthlyConsumption: 20,
    unit: 'pcs',
    fmsClass: 'Fast',
    abcClass: 'C',
    substitutePartIds: ['PART-01'],
    leadTimeDays: 2,
    lastRestockedDate: '2026-08-30',
    preferredVendor: 'Bosch Automotive Nepal'
  }
];

const INITIAL_JOB_CARDS: JobCard[] = [
  {
    id: 'JC-81-0021',
    jobCardNumber: 'JC-81-0021',
    customerId: 'CUST-01',
    customerName: 'Dr. Rameshwor Pokharel',
    customerPhone: '+977-9851088776',
    vehicle: INITIAL_CUSTOMERS[0].vehicles[0],
    serviceType: 'Periodic Maintenance Service',
    assignedTechnicianId: 'TECH-01',
    assignedTechnicianName: 'Bikram Tamang',
    bayNumber: 'Bay 1',
    status: 'Bay In-Progress',
    createdAt: '2026-09-12T08:30:00Z',
    estimatedCompletionTime: '2026-09-12T16:00:00Z',
    isInsuranceClaim: false,
    isWarrantyClaim: false,
    isLocked: false,
    inspection: {
      fuelLevel: 65,
      odometer: 38400,
      inventoryBelongings: {
        spareWheel: true,
        toolKit: true,
        jack: true,
        mats: true,
        stereo: true,
        penDriveOrCd: false
      },
      damages: [
        { location: 'Rear Bumper Left Corner', description: 'Light scratch 4 cm', type: 'Scratch' }
      ],
      customerVoiceComplaints: [
        '30,000 km Scheduled General Service',
        'Slight brake squeak while reversing in morning'
      ],
      advisorsObservations: [
        'Front brake pads at 35% life, recommended replacement',
        'Engine oil dark amber, needs 5W30 full synthetic'
      ]
    },
    laborItems: [
      {
        id: 'LBR-01',
        serviceId: 'SRV-01',
        code: 'SRV-GEN-PMS',
        description: 'Periodic Maintenance Service PMS - 45-Point Checkup',
        hours: 2.5,
        hoursEstimated: 2.5,
        ratePerHour: 1000,
        vatRate: 13,
        totalAmount: 2500,
        technicianId: 'TECH-01',
        technicianName: 'Bikram Tamang',
        status: 'In Progress'
      },
      {
        id: 'LBR-02',
        serviceId: 'SRV-02',
        code: 'SRV-BRK-PAD',
        description: 'Front Brake Disc Cleaning & Pad Replacement Labor',
        hours: 1.5,
        hoursEstimated: 1.5,
        ratePerHour: 1200,
        vatRate: 13,
        totalAmount: 1800,
        technicianId: 'TECH-01',
        technicianName: 'Bikram Tamang',
        status: 'Pending'
      }
    ],
    partsItems: [
      {
        id: 'JCP-01',
        partId: 'PART-01',
        partNumber: '26300-35505',
        name: 'Genuine Engine Oil Filter (Spin-on)',
        partName: 'Genuine Engine Oil Filter (Spin-on)',
        quantity: 1,
        unitPrice: 750,
        totalAmount: 750,
        vatRate: 13,
        discount: 0
      },
      {
        id: 'JCP-02',
        partId: 'PART-02',
        partNumber: '58101-M0A00',
        name: 'Ceramic Front Brake Pad Set (Low Dust)',
        partName: 'Ceramic Front Brake Pad Set (Low Dust)',
        quantity: 1,
        unitPrice: 4600,
        totalAmount: 4400,
        vatRate: 13,
        discount: 200
      }
    ],
    partsRequested: [
      {
        id: 'JCP-01',
        partId: 'PART-01',
        partNumber: '26300-35505',
        name: 'Genuine Engine Oil Filter (Spin-on)',
        partName: 'Genuine Engine Oil Filter (Spin-on)',
        quantity: 1,
        unitPrice: 750,
        totalAmount: 750,
        vatRate: 13,
        discount: 0
      },
      {
        id: 'JCP-02',
        partId: 'PART-02',
        partNumber: '58101-M0A00',
        name: 'Ceramic Front Brake Pad Set (Low Dust)',
        partName: 'Ceramic Front Brake Pad Set (Low Dust)',
        quantity: 1,
        unitPrice: 4600,
        totalAmount: 4400,
        vatRate: 13,
        discount: 200
      }
    ]
  },
  {
    id: 'JC-81-0020',
    jobCardNumber: 'JC-81-0020',
    customerId: 'CUST-03',
    customerName: 'Sunita Pradhan',
    customerPhone: '+977-9841998877',
    vehicle: INITIAL_CUSTOMERS[2].vehicles[0],
    serviceType: 'Running Repair',
    assignedTechnicianId: 'TECH-04',
    assignedTechnicianName: 'Suresh Maharjan',
    bayNumber: 'Bay 5',
    status: 'Billed & Locked',
    createdAt: '2026-09-10T09:15:00Z',
    estimatedCompletionTime: '2026-09-10T14:30:00Z',
    actualDeliveredTime: '2026-09-10T15:10:00Z',
    isInsuranceClaim: false,
    isWarrantyClaim: false,
    isLocked: true,
    lockedAt: '2026-09-10T15:05:00Z',
    lockedBy: 'Pooja Gurung (Accounts)',
    lockHash: 'SHA256:7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069',
    inspection: {
      fuelLevel: 40,
      odometer: 21900,
      inventoryBelongings: {
        spareWheel: true,
        toolKit: true,
        jack: true,
        mats: true,
        stereo: true,
        penDriveOrCd: true
      },
      damages: [],
      customerVoiceComplaints: ['AC blower cooling insufficient on hot afternoon'],
      advisorsObservations: ['Cabin AC filter choked with dust, low gas pressure in suction line']
    },
    laborItems: [
      {
        id: 'LBR-03',
        serviceId: 'SRV-04',
        code: 'SRV-AC-GAS',
        description: 'AC System Vacuuming, Leak Test & Gas Refill',
        hours: 2.0,
        hoursEstimated: 2.0,
        ratePerHour: 1600,
        vatRate: 13,
        totalAmount: 3200,
        technicianId: 'TECH-04',
        technicianName: 'Suresh Maharjan',
        status: 'Completed'
      }
    ],
    partsItems: [
      {
        id: 'JCP-03',
        partId: 'PART-04',
        partNumber: '13780-68P00',
        name: 'Engine Air Filter High Flow (Dry Paper)',
        partName: 'Engine Air Filter High Flow (Dry Paper)',
        quantity: 1,
        unitPrice: 680,
        totalAmount: 680,
        vatRate: 13,
        discount: 0
      }
    ],
    partsRequested: [
      {
        id: 'JCP-03',
        partId: 'PART-04',
        partNumber: '13780-68P00',
        name: 'Engine Air Filter High Flow (Dry Paper)',
        partName: 'Engine Air Filter High Flow (Dry Paper)',
        quantity: 1,
        unitPrice: 680,
        totalAmount: 680,
        vatRate: 13,
        discount: 0
      }
    ]
  }
];

const INITIAL_INVOICES: Invoice[] = [
  {
    id: 'INV-81-0194',
    invoiceNumber: 'INV-81/82-0194',
    fiscalYear: '2081/2082',
    jobCardId: 'JC-81-0020',
    jobCardNumber: 'JC-81-0020',
    date: '2026-09-10',
    createdAt: '2026-09-10T15:05:00Z',
    bsDate: '2081-05-25',
    customerId: 'CUST-03',
    customerName: 'Sunita Pradhan',
    customerPhone: '+977-9841998877',
    vehicleReg: 'BA 18 CHA 1029',
    vehicleModel: 'Suzuki Swift ZXi',
    type: 'Tax Invoice',
    subTotal: 3880,
    taxableAmount: 3880,
    vatAmount: 504.4,
    partsTaxableAmount: 680,
    partsVatAmount: 88.4,
    laborTaxableAmount: 3200,
    laborVatAmount: 416,
    totalTaxableAmount: 3880,
    totalNonTaxableAmount: 0,
    totalVatAmount: 504.4,
    totalDiscount: 0,
    roundOff: 0.6,
    grandTotal: 4385,
    paidAmount: 4385,
    amountPaid: 4385,
    balanceDue: 0,
    status: 'Paid',
    paymentStatus: 'Paid',
    irdCompliance: {
      isTransmittedToCbms: true,
      cbmsSyncTimestamp: '2026-09-10T15:05:32Z',
      irdAcknowledgementCode: 'CBMS-ACK-81-99201',
      irdQrData: 'https://cbms.ird.gov.np/verify?bill_no=INV-81/82-0194&seller_pan=302849182&amount=4385',
      fiscalYearTag: '2081/2082',
      sellerPan: '302849182'
    },
    isLocked: true,
    lockedAt: '2026-09-10T15:05:00Z',
    lockedBy: 'Pooja Gurung (Accounts)',
    cryptographicSignature: 'HMAC_SHA256:8829a1b9204cdfe9821034ba9821ef34',
    payments: [
      {
        id: 'PAY-01',
        method: 'Fonepay (Dynamic QR)',
        amount: 4385,
        referenceNumber: 'FP-8192039102',
        gatewayTransactionId: 'TXN-FONEPAY-9921',
        date: '2026-09-10T15:04:15Z'
      }
    ]
  }
];

const INITIAL_WARRANTY_RECORDS: WarrantyRecord[] = [
  {
    id: 'WAR-01',
    warrantyCode: 'WAR-2081-089',
    partId: 'PART-02',
    partName: 'Ceramic Front Brake Pad Set',
    sku: 'SKU-BRK-PAD-FR01',
    jobCardNumber: 'JC-81-0020',
    vehicleReg: 'BA 18 CHA 1029',
    customerName: 'Sunita Pradhan',
    customerPhone: '+977-9841998877',
    startDate: '2026-09-10',
    expiryDate: '2027-03-10',
    durationMonths: 6,
    oemManufacturer: 'Bosch Automotive Nepal',
    terms: 'Covers friction pad bonding failure and rotor scoring defect. Excludes natural pad wear-and-tear.',
    status: 'Active'
  },
  {
    id: 'WAR-02',
    warrantyCode: 'WAR-2081-042',
    partId: 'PART-03',
    partName: 'Heavy Duty Starter Motor Unit',
    sku: 'SKU-ELEC-STRT-01',
    jobCardNumber: 'JC-81-0015',
    vehicleReg: '02-031 PA 4455',
    customerName: 'Himalayan Adventure Travels',
    customerPhone: '+977-9801234567',
    startDate: '2026-05-10',
    expiryDate: '2027-05-10',
    durationMonths: 12,
    oemManufacturer: 'Minda Valeo OEM',
    terms: 'Full replacement against solenoid armature winding short-circuit or pinion gear seizure.',
    status: 'Claim Initiated'
  }
];

const INITIAL_WARRANTY_CLAIMS: WarrantyClaim[] = [
  {
    id: 'WCLM-81-012',
    claimNumber: 'WCLM-81-012',
    warrantyRecordId: 'WAR-02',
    jobCardId: 'JC-81-0015',
    jobCardNumber: 'JC-81-0015',
    vehicleReg: '02-031 PA 4455',
    customerName: 'Himalayan Adventure Travels',
    oemManufacturer: 'Minda Valeo OEM',
    defectivePartName: 'Heavy Duty Starter Motor Unit',
    defectivePartSku: 'SKU-ELEC-STRT-01',
    serialNumber: 'MV-STR-2024-99812',
    failureMileage: 71200,
    defectDescription: 'Internal solenoid magnetic pull failure causing intermittent cranking failure during cold starts.',
    symptomType: 'Electrical Short',
    claimLaborAmount: 1800,
    claimPartsAmount: 9400,
    totalClaimAmount: 11200,
    status: 'OEM Inspection / Under Review',
    submissionDate: '2026-09-04',
    customerZeroInvoiceGenerated: true,
    partDisposition: 'Pending Inspection',
    reconciliationNotes: 'Awaiting OEM field surveyor inspection report at Sukedhara workshop.'
  }
];

const INITIAL_GL_ACCOUNTS_BASE: GLAccount[] = STANDARD_GL_ACCOUNT_TEMPLATES.map((tpl) => ({
  ...tpl,
  currentBalance: 0,
}));

const INITIAL_PURCHASE_ORDERS: PurchaseOrder[] = [
  {
    id: 'PO-81-001',
    poNumber: 'PO-2081-001',
    billNumber: 'SUP-TAX-83-0142',
    isPurchaseBill: true,
    isVatBill: true,
    linkedPoNumber: 'PO-2081-001',
    date: '2026-09-08',
    supplierInvoiceDate: '2026-09-08',
    expectedDeliveryDate: '2026-09-10',
    supplierName: 'Continental Spares Trading Pvt. Ltd.',
    supplierPanVat: '301298451',
    supplierAddress: 'Teku-12, Kathmandu',
    supplierContact: '+977-1-4245678',
    status: 'Received',
    paymentTerms: 'Credit 30 Days',
    subtotal: 48000,
    taxableAmount: 48000,
    vatTotal: 6240,
    totalAmount: 54240,
    notes: 'OEM brake pad sets and oil filters for Creta and Hilux fleet',
    items: [
      {
        partId: 'PART-02',
        partNumber: 'SKU-BRK-58101',
        partName: 'Front Ceramic Brake Pad Set (Brembo Spec)',
        orderedQuantity: 10,
        receivedQuantity: 10,
        unitCost: 3200,
        vatRate: 13,
        vatAmount: 4160,
        lineTotal: 36160
      },
      {
        partId: 'PART-01',
        partNumber: 'SKU-FLT-26300',
        partName: 'OEM Genuine Spin-on Engine Oil Filter',
        orderedQuantity: 20,
        receivedQuantity: 20,
        unitCost: 800,
        vatRate: 13,
        vatAmount: 2080,
        lineTotal: 18080
      }
    ]
  },
  {
    id: 'PO-81-002',
    poNumber: 'PO-2081-002',
    billNumber: 'SUP-TAX-83-0298',
    isPurchaseBill: true,
    isVatBill: true,
    linkedPoNumber: 'PO-2081-002',
    date: '2026-09-12',
    supplierInvoiceDate: '2026-09-12',
    expectedDeliveryDate: '2026-09-14',
    supplierName: 'Pioneer Motocorp Spares Distributor',
    supplierPanVat: '602384912',
    supplierAddress: 'Satdobato, Lalitpur',
    supplierContact: '+977-1-5532190',
    status: 'Received',
    paymentTerms: 'Cheque on Delivery',
    subtotal: 35000,
    taxableAmount: 35000,
    vatTotal: 4550,
    totalAmount: 39550,
    notes: 'Mobil 1 & Castrol Edge 20L bulk workshop drums',
    items: [
      {
        partId: 'PART-03',
        partNumber: 'SKU-LUB-M1-5W30',
        partName: 'Mobil 1 ESP 5W-30 Full Synthetic Engine Oil',
        orderedQuantity: 25,
        receivedQuantity: 25,
        unitCost: 1400,
        vatRate: 13,
        vatAmount: 4550,
        lineTotal: 39550
      }
    ]
  },
  {
    id: 'PO-81-003',
    poNumber: 'PO-2081-003',
    isPurchaseBill: false,
    date: '2026-09-18',
    expectedDeliveryDate: '2026-09-22',
    supplierName: 'Apex Automotive Importers Nepal',
    supplierPanVat: '601192834',
    supplierAddress: 'Balkhu Ring Road, Kathmandu',
    supplierContact: '+977-1-4289012',
    status: 'Ordered',
    paymentTerms: 'Credit 15 Days',
    subtotal: 62000,
    taxableAmount: 62000,
    vatTotal: 8060,
    totalAmount: 70060,
    notes: 'Monroe front & rear suspension struts',
    items: [
      {
        partId: 'PART-04',
        partNumber: 'SKU-SUS-48510',
        partName: 'Heavy-Duty Gas Strut Shock Absorber (Monroe Spec)',
        orderedQuantity: 10,
        receivedQuantity: 0,
        unitCost: 6200,
        vatRate: 13,
        vatAmount: 8060,
        lineTotal: 70060
      }
    ]
  }
];

const INITIAL_JOURNAL_ENTRIES: GLJournalEntry[] = [
  {
    id: 'JV-81-001',
    entryNumber: 'JV-2081-001',
    date: '2026-09-01',
    sourceDocument: 'OB-2081/82',
    narration: 'Opening balances posted for Fiscal Year 2081/2082 as per audited financial statements',
    totalAmount: 3693050,
    lines: [
      { accountCode: '1010', accountName: 'Cash in Hand (Cashier Drawer)', debit: 43450, credit: 0 },
      { accountCode: '1020', accountName: 'Nabil Bank Ltd. - Current Account', debit: 684200, credit: 0 },
      { accountCode: '1030', accountName: 'Fonepay Settlement Clearing Account', debit: 124500, credit: 0 },
      { accountCode: '1040', accountName: 'NCHL NepalPay / connectIPS Clearing', debit: 48900, credit: 0 },
      { accountCode: '1200', accountName: 'Spare Parts Inventory Asset', debit: 342000, credit: 0 },
      { accountCode: '1500', accountName: 'Workshop Equipment (Lifts, Paint Booth)', debit: 2450000, credit: 0 },
      { accountCode: '2010', accountName: 'Accounts Payable - Parts Vendors', debit: 0, credit: 165000 },
      { accountCode: '2020', accountName: 'Nepal IRD VAT Output Payable (13%)', debit: 0, credit: 48950 },
      { accountCode: '3010', accountName: "Owner's Capital & Retained Reserves", debit: 0, credit: 3479100 }
    ]
  },
  {
    id: 'JV-81-002',
    entryNumber: 'JV-2081-002',
    date: '2026-09-08',
    sourceDocument: 'PO-2081-001',
    narration: 'Goods Received (GRN) for OEM brake pad sets and filters from Continental Spares Trading (PAN: 301298451)',
    totalAmount: 54240,
    lines: [
      { accountCode: '1200', accountName: 'Spare Parts Inventory Asset', debit: 48000, credit: 0 },
      { accountCode: '1250', accountName: 'Nepal IRD VAT Input Tax Credit (13%)', debit: 6240, credit: 0 },
      { accountCode: '2010', accountName: 'Accounts Payable - Parts Vendors', debit: 0, credit: 54240 }
    ]
  },
  {
    id: 'JV-81-003',
    entryNumber: 'JV-2081-003',
    date: '2026-09-10',
    sourceDocument: 'INV-81/82-0194',
    narration: 'IRD Tax Invoice INV-81/82-0194 — Sunita Pradhan (BA 18 CHA 1029) settled via Fonepay Dynamic QR',
    totalAmount: 4385,
    lines: [
      { accountCode: '1030', accountName: 'Fonepay Settlement Clearing Account', debit: 4385, credit: 0 },
      { accountCode: '4010', accountName: 'Service Labor Revenue', debit: 0, credit: 3200 },
      { accountCode: '4020', accountName: 'Spare Parts Sales Revenue', debit: 0, credit: 680 },
      { accountCode: '2020', accountName: 'Nepal IRD VAT Output Payable (13%)', debit: 0, credit: 504.4 },
      { accountCode: '6090', accountName: 'Invoice Rounding Adjustment', debit: 0, credit: 0.6 }
    ]
  },
  {
    id: 'JV-81-004',
    entryNumber: 'JV-2081-004',
    date: '2026-09-12',
    sourceDocument: 'PO-2081-002',
    narration: 'Goods Received (GRN) for Mobil 1 & Castrol bulk oil drums from Pioneer Motocorp (PAN: 602384912)',
    totalAmount: 39550,
    lines: [
      { accountCode: '1200', accountName: 'Spare Parts Inventory Asset', debit: 35000, credit: 0 },
      { accountCode: '1250', accountName: 'Nepal IRD VAT Input Tax Credit (13%)', debit: 4550, credit: 0 },
      { accountCode: '2010', accountName: 'Accounts Payable - Parts Vendors', debit: 0, credit: 39550 }
    ]
  },
  {
    id: 'JV-81-005',
    entryNumber: 'JV-2081-005',
    date: '2026-09-14',
    sourceDocument: 'BANK-TRF-0914',
    narration: 'Payment of monthly workshop rent for Sukedhara facility via Nabil Bank Cheque',
    totalAmount: 85000,
    lines: [
      { accountCode: '6010', accountName: 'Workshop Electricity & Rent', debit: 85000, credit: 0 },
      { accountCode: '1020', accountName: 'Nabil Bank Ltd. - Current Account', debit: 0, credit: 85000 }
    ]
  },
  {
    id: 'JV-81-006',
    entryNumber: 'JV-2081-006',
    date: '2026-09-15',
    sourceDocument: 'NEA-BILL-BHD-81',
    narration: 'Payment of Nepal Electricity Authority (NEA) 3-phase workshop industrial power bill',
    totalAmount: 22000,
    lines: [
      { accountCode: '6010', accountName: 'Workshop Electricity & Rent', debit: 22000, credit: 0 },
      { accountCode: '1020', accountName: 'Nabil Bank Ltd. - Current Account', debit: 0, credit: 22000 }
    ]
  },
  {
    id: 'JV-81-007',
    entryNumber: 'JV-2081-007',
    date: '2026-09-10',
    sourceDocument: 'COGS-0194',
    narration: 'Cost of spare parts consumed on Job Card JC-81-0020 (INV-81/82-0194)',
    totalAmount: 420,
    lines: [
      { accountCode: '5010', accountName: 'Cost of Spare Parts Sold (COGS)', debit: 420, credit: 0 },
      { accountCode: '1200', accountName: 'Spare Parts Inventory Asset', debit: 0, credit: 420 }
    ]
  }
];

const INITIAL_GL_ACCOUNTS: GLAccount[] = recomputeGlBalancesFromJournal(
  INITIAL_GL_ACCOUNTS_BASE,
  INITIAL_JOURNAL_ENTRIES
);

const INITIAL_PARTS_QUOTATIONS: PartsQuotation[] = [
  {
    id: 'QUOT-01',
    quotationNumber: 'QTN-81-0012',
    customerId: 'CUST-02',
    customerName: 'Yeti Expeditions & Travels Pvt. Ltd.',
    date: '2026-09-10',
    expiryDate: '2026-09-24',
    items: [
      {
        partId: 'PART-02',
        partName: 'Front Ceramic Brake Pad Set (Brembo Spec)',
        sku: 'SKU-BRK-58101',
        quantity: 2,
        unitPrice: 4200,
        discount: 420,
        vatRate: 13,
        total: 7560
      },
      {
        partId: 'PART-03',
        partName: 'Mobil 1 ESP 5W-30 Full Synthetic Engine Oil',
        sku: 'SKU-LUB-M1-5W30',
        quantity: 4,
        unitPrice: 1650,
        discount: 165,
        vatRate: 13,
        total: 5940
      }
    ],
    subtotal: 13500,
    vatAmount: 1755,
    grandTotal: 15255,
    status: 'Sent'
  }
];

const INITIAL_PARTS_SALES_ORDERS: PartsSalesOrder[] = [
  {
    id: 'PSO-01',
    orderNumber: 'PSO-81-0028',
    customerId: 'CUST-03',
    customerName: 'Himalayan Logistics Cargo',
    date: '2026-09-11',
    items: [
      {
        partId: 'PART-01',
        partName: 'Hyundai OEM Engine Oil Filter Cartridge',
        sku: 'SKU-FLT-26300',
        quantity: 4,
        unitPrice: 650,
        discount: 65,
        vatRate: 13,
        total: 2340
      },
      {
        partId: 'PART-04',
        partName: 'NGK Iridium Spark Plug Set (Pack of 4)',
        sku: 'SKU-IGN-ILZKR7B',
        quantity: 1,
        unitPrice: 3800,
        discount: 380,
        vatRate: 13,
        total: 3420
      }
    ],
    subtotal: 5760,
    vatAmount: 748.8,
    grandTotal: 6508.8,
    dispatchStatus: 'Fully Dispatched',
    invoiceStatus: 'Invoiced'
  }
];

const INITIAL_PARTS_SALES_RETURNS: PartsSalesReturn[] = [
  {
    id: 'RET-01',
    returnNumber: 'RET-81-0004',
    originalInvoiceNumber: 'INV-81-0089',
    customerId: 'CUST-01',
    customerName: 'Dr. Rameshwor Pokharel',
    date: '2026-09-08',
    reason: 'Wrong SKU purchased for Creta 1.4 Turbo instead of 1.5 MPI. Packaging unsealed and verified intact.',
    items: [
      {
        partId: 'PART-04',
        partName: 'NGK Iridium Spark Plug Set (Pack of 4)',
        quantity: 1,
        unitPrice: 3800,
        vatAmount: 494,
        refundAmount: 4294
      }
    ],
    totalRefundAmount: 4294,
    creditNoteNumber: 'CN-81-0005',
    status: 'Restocked'
  }
];

const INITIAL_GATE_PASSES: GatePass[] = [
  {
    id: 'GP-01',
    passNumber: 'GP-81-0194',
    invoiceId: 'INV-01',
    invoiceNumber: 'INV-81/82-0194',
    jobCardId: 'JC-81-0020',
    jobCardNumber: 'JC-81-0020',
    vehicleReg: 'BA 18 CHA 1029',
    vehicleMake: 'Suzuki',
    vehicleModel: 'Swift ZXi',
    vinNumber: 'MBHEC414LL8392019',
    engineNumber: 'K12M-849102',
    customerName: 'Sunita Pradhan',
    customerPhone: '+977-9841998877',
    odometerReading: 21900,
    arrivalDate: '2026-09-10',
    entryTime: '09:30 AM',
    issueDate: '2026-09-10',
    issueTime: '15:10 PM',
    exitDate: '2026-09-10',
    exitTime: '15:25 PM',
    status: 'Exited',
    securityOfficerName: 'Bikram Thapa (Gate Security)',
    authorizedBy: 'Suman Sharma (Admin)',
    remarks: 'Payment cleared via Fonepay. Final inspection passed. Cleared for exit.',
    itemsDeliveredCount: 2,
    totalInvoiceAmount: 4385,
    paymentStatus: 'Paid'
  }
];

const INITIAL_MANUAL_INVOICES: ManualInvoiceRecord[] = [
  {
    id: 'MINV-000124',
    erpSalesId: 'SALE-000124',
    billingMethod: 'Manual',
    physicalInvoiceNumber: '2083/0845',
    invoiceDate: '2026-12-01',
    customerId: 'CUST-01',
    customerName: 'Ram Sharma',
    customerPhone: '+977-9851122334',
    vehicleReg: 'BA 14 CHA 8821',
    sourceType: 'Job Card',
    sourceRefId: 'JC-81-0021',
    sourceRefNumber: 'JC-81-0021',
    subtotal: 6460.18,
    vatRate: 13,
    vatAmount: 839.82,
    totalAmount: 7300,
    paidAmount: 7300,
    balanceDue: 0,
    paymentStatus: 'Paid',
    paymentMethod: 'QR',
    attachmentName: 'invoice_2083_0845_scan.pdf',
    notes: 'Periodic maintenance service & genuine oil filter — physical VAT bill issued at counter.',
    createdBy: 'Suman Sharma (Admin)',
    createdAt: '2026-12-01T09:15:00Z',
    updatedAt: '2026-12-01T09:20:00Z',
  },
  {
    id: 'MINV-000125',
    erpSalesId: 'SALE-000125',
    billingMethod: 'Manual',
    physicalInvoiceNumber: '2083/0846',
    invoiceDate: '2026-12-01',
    customerId: 'CUST-02',
    customerName: 'Himalayan Adventure Travels',
    customerPhone: '+977-9801234567',
    vehicleReg: '02-031 PA 4455',
    sourceType: 'OTC Parts Sale',
    sourceRefNumber: 'PSO-2083-0001',
    subtotal: 12000,
    vatRate: 13,
    vatAmount: 1560,
    totalAmount: 13560,
    paidAmount: 5000,
    balanceDue: 8560,
    paymentStatus: 'Partially Paid',
    paymentMethod: 'Bank',
    notes: 'Corporate fleet spares dispatch — partial bank deposit received, balance on 15-day credit.',
    createdBy: 'Suman Sharma (Admin)',
    createdAt: '2026-12-01T10:05:00Z',
    updatedAt: '2026-12-01T10:05:00Z',
  },
];

const INITIAL_MANUAL_SALES_PAYMENTS: SalesPaymentReceipt[] = [
  {
    id: 'MPAY-0001',
    receiptNumber: 'RCPT-000124',
    erpSalesId: 'SALE-000124',
    manualInvoiceId: 'MINV-000124',
    physicalInvoiceNumber: '2083/0845',
    customerName: 'Ram Sharma',
    date: '2026-12-01',
    amount: 7300,
    method: 'QR',
    referenceNumber: 'FP-83019284',
    notes: 'Full payment collected via Fonepay QR at workshop counter.',
    recordedBy: 'Suman Sharma (Admin)',
    createdAt: '2026-12-01T09:20:00Z',
  },
  {
    id: 'MPAY-0002',
    receiptNumber: 'RCPT-000125',
    erpSalesId: 'SALE-000125',
    manualInvoiceId: 'MINV-000125',
    physicalInvoiceNumber: '2083/0846',
    customerName: 'Himalayan Adventure Travels',
    date: '2026-12-01',
    amount: 5000,
    method: 'Bank',
    referenceNumber: 'CIPS-991024',
    notes: 'Advance bank settlement against corporate parts delivery.',
    recordedBy: 'Suman Sharma (Admin)',
    createdAt: '2026-12-01T10:05:00Z',
  },
];

export class StorageService {
  private static instance: StorageService;
  private db: AppDatabase;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private hasHydratedIdb = false;

  private constructor() {
    this.db = this.loadFromStorage();
  }

  public static getInstance(): StorageService {
    if (!StorageService.instance) {
      StorageService.instance = new StorageService();
    }
    return StorageService.instance;
  }

  private loadFromStorage(): AppDatabase {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') {
          return this.normalizeDatabase(parsed);
        }
      }
    } catch (e) {
      console.warn('Could not read from localStorage, using initial dataset', e);
    }

    const initialDb = this.getInitialDatabase();
    this.saveToStorage(initialDb);
    return initialDb;
  }

  private getInitialDatabase(): AppDatabase {
    return {
      profile: INITIAL_PROFILE,
      users: INITIAL_USERS,
      currentUser: INITIAL_USERS[0],
      servicePriceBook: INITIAL_SERVICE_PRICE_BOOK,
      servicePriceList: INITIAL_SERVICE_PRICE_BOOK,
      bays: INITIAL_BAYS,
      technicians: INITIAL_TECHNICIANS,
      customers: INITIAL_CUSTOMERS,
      parts: INITIAL_PARTS,
      partsQuotations: INITIAL_PARTS_QUOTATIONS,
      partsSalesOrders: INITIAL_PARTS_SALES_ORDERS,
      partsSalesReturns: INITIAL_PARTS_SALES_RETURNS,
      jobCards: INITIAL_JOB_CARDS,
      appointments: [],
      invoices: INITIAL_INVOICES,
      gatePasses: INITIAL_GATE_PASSES,
      warrantyRecords: INITIAL_WARRANTY_RECORDS,
      warrantyClaims: INITIAL_WARRANTY_CLAIMS,
      glAccounts: INITIAL_GL_ACCOUNTS,
      journalEntries: INITIAL_JOURNAL_ENTRIES,
      vatLedger: [],
      insuranceClaims: [
        {
          id: 'CLM-01',
          claimNumber: 'CLM-2081-081',
          jobCardId: 'JC-81-0021',
          jobCardNumber: 'JC-81-0021',
          insuranceCompany: 'Shikhar Insurance Co. Ltd.',
          surveyorName: 'Er. Ramesh Karki (License #SUR-092)',
          surveyorPhone: '+977-9851023456',
          accidentDate: '2024-05-10',
          totalClaimAmount: 65000,
          approvedAmount: 48500,
          customerLiabilityAmount: 16500,
          status: 'Approval Received'
        }
      ],
      purchaseOrders: INITIAL_PURCHASE_ORDERS,
      cashierVouchers: [],
      readyNotifications: [],
      manualInvoices: INITIAL_MANUAL_INVOICES,
      manualSalesPayments: INITIAL_MANUAL_SALES_PAYMENTS,
      manualSalesReturns: [],
      financialAccounts: [],
      paymentAllocations: [],
      expenses: [],
      supplierPayments: [],
      cashierDayCloses: [],
      suppliers: [],
      lastCloudSync: new Date().toISOString(),
      isCloudSynced: true
    };
  }

  private normalizeDatabase(parsed: any): AppDatabase {
    if (!parsed || typeof parsed !== 'object') {
      return migrateFinancialAccountsAndBackfill(this.getInitialDatabase());
    }

    const users: UserAccount[] = Array.isArray(parsed.users) ? parsed.users : [];
    const activeUsername =
      typeof localStorage !== 'undefined' ? localStorage.getItem(ACTIVE_USER_KEY) || 'admin' : 'admin';
    const currentUser: UserAccount =
      users.find((u: UserAccount) => u.username === activeUsername) ||
      users[0] ||
      parsed.currentUser || {
        id: 'USR-01',
        name: `${parsed.profile?.name || 'Workshop'} Admin`,
        username: 'admin',
        email: parsed.profile?.email || 'admin@autocraftpro.net',
        phone: parsed.profile?.contactNumber || '',
        role: 'Admin',
        isActive: true,
        permissions: {
          canEditMasters: true,
          canCreateJobCard: true,
          canEditJobCard: true,
          canIssueBill: true,
          canManageInventory: true,
          canViewFinancials: true,
          canManageWarranty: true,
        },
      };

    const rawJobCards = Array.isArray(parsed.jobCards) ? parsed.jobCards : [];
    const jobCards: JobCard[] = rawJobCards.map((jc: any, idx: number) => {
      const parts = Array.isArray(jc.partsRequested) 
        ? jc.partsRequested 
        : (Array.isArray(jc.partsItems) ? jc.partsItems : []);
      
      const normalizedParts = parts.map((p: any, pIdx: number) => {
        const qty = toFiniteNum(p.quantity, 1);
        const unitPrice = toFiniteNum(p.unitPrice, 0);
        const discount = toFiniteNum(p.discount, 0);
        return {
          id: p.id || `JCP-${idx}-${pIdx}`,
          partId: p.partId || 'PART-01',
          partNumber: p.partNumber || 'GEN-PART',
          name: p.name || p.partName || 'Spare Part',
          partName: p.partName || p.name || 'Spare Part',
          quantity: qty,
          unitPrice,
          vatRate: toFiniteNum(p.vatRate, 13),
          discount,
          totalAmount: toFiniteNum(p.totalAmount, qty * unitPrice - discount),
          isCoveredByInsurance: Boolean(p.isCoveredByInsurance),
          requisitionStatus: p.requisitionStatus || 'Issued'
        };
      });

      const laborItems = (Array.isArray(jc.laborItems) ? jc.laborItems : []).map((l: any, lIdx: number) => {
        const hrs = toFiniteNum(l.hours ?? l.hoursEstimated, 1);
        const rate = toFiniteNum(l.ratePerHour, 0);
        return {
          id: l.id || `LBR-${idx}-${lIdx}`,
          serviceId: l.serviceId || 'SRV-01',
          code: l.code || 'SRV-LBR',
          description: l.description || 'General Labor',
          hours: hrs,
          hoursEstimated: toFiniteNum(l.hoursEstimated ?? l.hours, 1),
          ratePerHour: rate,
          vatRate: toFiniteNum(l.vatRate, 13),
          totalAmount: toFiniteNum(l.totalAmount, hrs * rate),
          technicianId: l.technicianId || 'TECH-01',
          technicianName: l.technicianName || 'Technician',
          status: l.status || 'In Progress'
        };
      });

      return {
        ...jc,
        laborItems,
        partsRequested: normalizedParts,
        partsItems: normalizedParts,
        serviceType: jc.serviceType || 'Periodic Maintenance Service',
        status: jc.status || 'Vehicle Intake / Inspection',
        inspection: jc.inspection || {
          fuelLevel: 50,
          odometer: 10000,
          inventoryBelongings: { spareWheel: true, toolKit: true, jack: true, mats: true, stereo: true, penDriveOrCd: false },
          damages: [],
          customerVoiceComplaints: [],
          advisorsObservations: []
        },
        vehicle: jc.vehicle || {
          id: `VEH-${idx}`,
          registrationNumber: jc.vehicleReg || 'BA 01 PA 0001',
          chassisNumber: 'CHASSIS-0000',
          engineNumber: 'ENGINE-0000',
          make: 'Toyota',
          model: 'Corolla',
          year: 2022,
          fuelType: 'Petrol',
          color: 'White',
          odometerReading: 25000,
          customerName: jc.customerName || 'Customer'
        },
        isInsuranceClaim: Boolean(jc.isInsuranceClaim),
        isWarrantyClaim: Boolean(jc.isWarrantyClaim),
        isLocked: Boolean(jc.isLocked)
      };
    });

    const customers = (Array.isArray(parsed.customers) ? parsed.customers : []).map((c: any) =>
      ensureCustomerUid({
        ...c,
        vehicles: Array.isArray(c.vehicles) ? c.vehicles : []
      })
    );

    const invoices = (Array.isArray(parsed.invoices) ? parsed.invoices : []).map((inv: any) => {
      const createdAt = typeof inv.createdAt === 'string' && inv.createdAt ? inv.createdAt : (typeof inv.date === 'string' && inv.date ? `${inv.date}T00:00:00Z` : new Date().toISOString());
      const date = typeof inv.date === 'string' && inv.date ? inv.date : createdAt.slice(0, 10);
      const taxable = Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0);
      const vat = Number(inv.vatAmount ?? inv.totalVatAmount ?? Math.round(taxable * 0.13));
      const grandTotal = Number(inv.grandTotal ?? (taxable + vat));
      const isCN = inv.type === 'Credit Note' || grandTotal < 0;
      const rawPaid = Number(inv.paidAmount ?? inv.amountPaid ?? ((inv.status === 'Paid' || inv.paymentStatus === 'Paid') ? grandTotal : 0));
      const isSettled = !isCN && (grandTotal <= 0.01 || rawPaid >= grandTotal - 0.01 || inv.status === 'Paid' || inv.paymentStatus === 'Paid');
      const status = isCN
        ? 'Paid'
        : isSettled
          ? 'Paid'
          : rawPaid > 0.01
            ? 'Partially Paid'
            : (inv.status || inv.paymentStatus || 'Unpaid');
      const paymentStatus = status;
      const paidAmount = isCN ? rawPaid : (isSettled ? Math.max(rawPaid, grandTotal) : rawPaid);
      const balanceDue = isCN || isSettled ? 0 : Math.max(0, Number(inv.balanceDue ?? (grandTotal - paidAmount)));

      return {
        ...inv,
        createdAt,
        date,
        taxableAmount: taxable,
        totalTaxableAmount: taxable,
        subTotal: Number(inv.subTotal ?? taxable),
        vatAmount: vat,
        totalVatAmount: vat,
        grandTotal,
        status,
        paymentStatus,
        paidAmount,
        amountPaid: paidAmount,
        balanceDue,
        items: Array.isArray(inv.items) ? inv.items : [],
        payments: Array.isArray(inv.payments) ? inv.payments : []
      };
    });

    const parts = (Array.isArray(parsed.parts) ? parsed.parts : []).map((p: any) => ({
      ...p,
      compatibleModels: Array.isArray(p.compatibleModels) ? p.compatibleModels : [],
      substitutePartIds: Array.isArray(p.substitutePartIds) ? p.substitutePartIds : []
    }));

    // Preserve empty arrays on fresh onboarded tenants — never autofill demo journal entries or GL accounts
    const rawJournalEntries: GLJournalEntry[] = Array.isArray(parsed.journalEntries)
      ? parsed.journalEntries
      : [];

    // Auto-migrate legacy unbalanced opening JV-81-001 (where 1010 was 42350 instead of 43450)
    const normalizedJournalEntries = rawJournalEntries.map((entry: GLJournalEntry) => {
      if (entry.id === 'JV-81-001') {
        const dr = (entry.lines || []).reduce((s, l) => s + (Number(l.debit) || 0), 0);
        const cr = (entry.lines || []).reduce((s, l) => s + (Number(l.credit) || 0), 0);
        if (Math.abs(dr - cr) > 0.01) {
          return INITIAL_JOURNAL_ENTRIES[0];
        }
      }
      return entry;
    });

    const rawGlAccounts: GLAccount[] = Array.isArray(parsed.glAccounts)
      ? parsed.glAccounts
      : [];

    let normalizedGlAccounts: GLAccount[] = rawGlAccounts;
    if (normalizedJournalEntries.length > 0) {
      const hasArAccount = rawGlAccounts.some((a) => a.accountCode === '1100');
      const tbDr = rawGlAccounts.reduce((s, a) => {
        const isDrNature = a.category === 'Asset' || a.category === 'Expense';
        return s + (isDrNature ? (a.currentBalance >= 0 ? a.currentBalance : 0) : (a.currentBalance < 0 ? Math.abs(a.currentBalance) : 0));
      }, 0);
      const tbCr = rawGlAccounts.reduce((s, a) => {
        const isDrNature = a.category === 'Asset' || a.category === 'Expense';
        return s + (!isDrNature ? (a.currentBalance >= 0 ? a.currentBalance : 0) : (a.currentBalance < 0 ? Math.abs(a.currentBalance) : 0));
      }, 0);
      const needsGlRecompute = !hasArAccount || Math.abs(tbDr - tbCr) > 1;
      normalizedGlAccounts = needsGlRecompute
        ? recomputeGlBalancesFromJournal(rawGlAccounts, normalizedJournalEntries)
        : rawGlAccounts;
    }

    const safeProfile: WorkshopProfile = parsed.profile || {
      ...INITIAL_PROFILE,
      name: 'New Workshop',
      legalEntityName: 'New Workshop Pvt. Ltd.',
      panVatNumber: '',
      address: '',
      city: 'Kathmandu',
      contactNumber: '',
      email: '',
      website: '',
      fiscalYear: '2083/084',
    };

    const normalized: AppDatabase = {
      profile: safeProfile,
      users,
      currentUser,
      servicePriceBook: Array.isArray(parsed.servicePriceBook) ? parsed.servicePriceBook : [],
      servicePriceList: Array.isArray(parsed.servicePriceList)
        ? parsed.servicePriceList
        : (Array.isArray(parsed.servicePriceBook) ? parsed.servicePriceBook : []),
      bays: Array.isArray(parsed.bays) ? parsed.bays : [],
      technicians: Array.isArray(parsed.technicians) ? parsed.technicians : [],
      customers,
      parts,
      partsQuotations: Array.isArray(parsed.partsQuotations) ? parsed.partsQuotations : [],
      partsSalesOrders: Array.isArray(parsed.partsSalesOrders) ? parsed.partsSalesOrders : [],
      partsSalesReturns: Array.isArray(parsed.partsSalesReturns) ? parsed.partsSalesReturns : [],
      jobCards,
      appointments: Array.isArray(parsed.appointments) ? parsed.appointments : [],
      invoices,
      gatePasses: Array.isArray(parsed.gatePasses) ? parsed.gatePasses : [],
      warrantyRecords: Array.isArray(parsed.warrantyRecords) ? parsed.warrantyRecords : [],
      warrantyClaims: Array.isArray(parsed.warrantyClaims) ? parsed.warrantyClaims : [],
      glAccounts: normalizedGlAccounts,
      journalEntries: normalizedJournalEntries,
      vatLedger: Array.isArray(parsed.vatLedger) ? parsed.vatLedger : [],
      insuranceClaims: Array.isArray(parsed.insuranceClaims) ? parsed.insuranceClaims : [],
      purchaseOrders: Array.isArray(parsed.purchaseOrders) ? parsed.purchaseOrders : [],
      cashierVouchers: Array.isArray(parsed.cashierVouchers) ? parsed.cashierVouchers : [],
      readyNotifications: Array.isArray(parsed.readyNotifications) ? parsed.readyNotifications : [],
      manualInvoices: Array.isArray(parsed.manualInvoices) ? parsed.manualInvoices : [],
      manualSalesPayments: Array.isArray(parsed.manualSalesPayments) ? parsed.manualSalesPayments : [],
      manualSalesReturns: Array.isArray(parsed.manualSalesReturns) ? parsed.manualSalesReturns : [],
      deliveryChallans: Array.isArray(parsed.deliveryChallans) ? parsed.deliveryChallans : [],
      purchaseReturns: Array.isArray(parsed.purchaseReturns) ? parsed.purchaseReturns : [],
      areaAgents: Array.isArray(parsed.areaAgents) ? parsed.areaAgents : [],
      bankReconciliations: Array.isArray(parsed.bankReconciliations) ? parsed.bankReconciliations : [],
      voucherLockConfig: parsed.voucherLockConfig || {
        voucherLockedBeforeDate: '',
        auditorLocked: false,
        requireMakerCheckerForVouchers: false,
      },
      tenantAuditLogs: Array.isArray(parsed.tenantAuditLogs) ? parsed.tenantAuditLogs : [],
      postDatedCheques: Array.isArray(parsed.postDatedCheques) ? parsed.postDatedCheques : [],
      lettersOfCredit: Array.isArray(parsed.lettersOfCredit) ? parsed.lettersOfCredit : [],
      importCostings: Array.isArray(parsed.importCostings) ? parsed.importCostings : [],
      billingTemplateConfig: parsed.billingTemplateConfig || {
        headerTitle: safeProfile.name,
        footerNote: 'Thank you for your business.',
        showLogo: true,
        showTerms: true,
        termsText: '1. Goods once sold can be returned within 7 days in original packaging.\n2. Warranty applies as per OEM terms.',
        paperSize: 'A4',
        posQuickPrintEnabled: true,
      },
      cbmsLogs: Array.isArray(parsed.cbmsLogs) ? parsed.cbmsLogs : [],
      financialAccounts: Array.isArray(parsed.financialAccounts) ? parsed.financialAccounts : [],
      paymentAllocations: Array.isArray(parsed.paymentAllocations) ? parsed.paymentAllocations : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      supplierPayments: Array.isArray(parsed.supplierPayments) ? parsed.supplierPayments : [],
      cashierDayCloses: Array.isArray(parsed.cashierDayCloses) ? parsed.cashierDayCloses : [],
      suppliers: Array.isArray(parsed.suppliers) ? parsed.suppliers : [],
      fixedAssets: Array.isArray(parsed.fixedAssets) ? parsed.fixedAssets : [],
      fixedAssetTaxPoolOpenings: Array.isArray(parsed.fixedAssetTaxPoolOpenings)
        ? parsed.fixedAssetTaxPoolOpenings
        : [],
      postedDepreciationRuns: Array.isArray(parsed.postedDepreciationRuns)
        ? parsed.postedDepreciationRuns
        : [],
      loans: Array.isArray(parsed.loans) ? parsed.loans : [],
      postedLoanInterestRuns: Array.isArray(parsed.postedLoanInterestRuns)
        ? parsed.postedLoanInterestRuns
        : [],
      invoiceSequenceCounters:
        parsed.invoiceSequenceCounters && typeof parsed.invoiceSequenceCounters === 'object'
          ? parsed.invoiceSequenceCounters
          : {},
      draftInvoices: Array.isArray(parsed.draftInvoices) ? parsed.draftInvoices : [],
      payrollEmployees: Array.isArray(parsed.payrollEmployees) ? parsed.payrollEmployees : [],
      payrollRuns: Array.isArray(parsed.payrollRuns) ? parsed.payrollRuns : [],
      payrollTaxSlabs: Array.isArray(parsed.payrollTaxSlabs) ? parsed.payrollTaxSlabs : [],
      tdsRates: Array.isArray(parsed.tdsRates) ? parsed.tdsRates : [],
      tdsEntries: Array.isArray(parsed.tdsEntries) ? parsed.tdsEntries : [],
      tdsDeposits: Array.isArray(parsed.tdsDeposits) ? parsed.tdsDeposits : [],
      exciseRates: Array.isArray(parsed.exciseRates) ? parsed.exciseRates : [],
      exciseEntries: Array.isArray(parsed.exciseEntries) ? parsed.exciseEntries : [],
      exciseFilings: Array.isArray(parsed.exciseFilings) ? parsed.exciseFilings : [],
      advanceTaxInstallments: Array.isArray(parsed.advanceTaxInstallments) ? parsed.advanceTaxInstallments : [],
      customerTdsCredits: Array.isArray(parsed.customerTdsCredits) ? parsed.customerTdsCredits : [],
      boms: Array.isArray(parsed.boms) ? parsed.boms : [],
      productionRuns: Array.isArray(parsed.productionRuns) ? parsed.productionRuns : [],
      stockBatches: Array.isArray(parsed.stockBatches) ? parsed.stockBatches : [],
      serialUnits: Array.isArray(parsed.serialUnits) ? parsed.serialUnits : [],
      openingBalances: parsed.openingBalances || undefined,
      vatPeriodFilings: Array.isArray(parsed.vatPeriodFilings) ? parsed.vatPeriodFilings : [],
      auditReportConfig: parsed.auditReportConfig || undefined,
      documents: Array.isArray(parsed.documents) ? parsed.documents : [],
      autoBackupSnapshots: Array.isArray(parsed.autoBackupSnapshots) ? parsed.autoBackupSnapshots : [],
      lastCloudSync: parsed.lastCloudSync || new Date().toISOString(),
      isCloudSynced: typeof parsed.isCloudSynced === 'boolean' ? parsed.isCloudSynced : true
    };
    return migrateFinancialAccountsAndBackfill(normalized);
  }

  private flushPersistence(data: AppDatabase): void {
    // Always persist full dataset asynchronously to IndexedDB (handles 50MB–500MB+ 1-year datasets cleanly)
    void writeToIndexedDb(data);

    // Mirror to localStorage only when safely below the 5MB quota to prevent QuotaExceededError freezes
    try {
      if (typeof localStorage === 'undefined') return;
      if (data.currentUser) {
        localStorage.setItem(ACTIVE_USER_KEY, data.currentUser.username);
      }
      const estimatedLarge =
        (data.jobCards?.length || 0) +
        (data.invoices?.length || 0) +
        (data.journalEntries?.length || 0) >
        1500;
      if (estimatedLarge) {
        // Large high-volume database lives in IndexedDB; remove stale localStorage blob so quota stays free
        localStorage.removeItem(STORAGE_KEY);
        return;
      }
      const serialized = JSON.stringify(data);
      if (serialized.length <= LOCAL_STORAGE_MAX_CHARS) {
        localStorage.setItem(STORAGE_KEY, serialized);
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // IndexedDB remains authoritative when localStorage quota is exceeded
    }
  }

  private saveToStorage(data: AppDatabase, immediate = false): void {
    if (immediate) {
      if (this.persistTimer) {
        clearTimeout(this.persistTimer);
        this.persistTimer = null;
      }
      this.flushPersistence(data);
      return;
    }
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flushPersistence(this.db);
    }, 150);
  }

  public async hydrateFromIndexedDb(): Promise<AppDatabase | null> {
    if (this.hasHydratedIdb) return null;
    this.hasHydratedIdb = true;
    const stored = await readFromIndexedDb();
    if (stored && typeof stored === 'object' && stored.profile && Array.isArray(stored.jobCards)) {
      this.db = this.normalizeDatabase(stored);
      return { ...this.db };
    }
    return null;
  }

  public getDatabase(): AppDatabase {
    return { ...this.db };
  }

  public saveDatabase(updated: Partial<AppDatabase>): void {
    this.db = { ...this.db, ...updated };
    this.saveToStorage(this.db);
  }

  public replaceDatabase(nextDb: AppDatabase): AppDatabase {
    this.db = this.normalizeDatabase(nextDb);
    this.saveToStorage(this.db, true);
    return { ...this.db };
  }

  public createEmptyTenantDatabase(overrides?: {
    companyName?: string;
    legalEntityName?: string;
    panVatNumber?: string;
    city?: string;
    address?: string;
    contactNumber?: string;
    email?: string;
    website?: string;
    fiscalYear?: string;
    irdCbmsEnabled?: boolean;
    adminName?: string;
    adminEmail?: string;
  }): AppDatabase {
    const companyName = (overrides?.companyName || 'New Workshop').trim();
    const adminEmail = (overrides?.adminEmail || overrides?.email || 'admin@autocraftpro.net').trim();
    const adminName = (overrides?.adminName || `${companyName} Admin`).trim();

    const adminUser: UserAccount = {
      id: 'USR-01',
      name: adminName,
      username: 'admin',
      email: adminEmail,
      phone: (overrides?.contactNumber || '').trim(),
      role: 'Admin',
      isActive: true,
      verificationStatus: 'Verified',
      permissions: {
        canEditMasters: true,
        canCreateJobCard: true,
        canEditJobCard: true,
        canIssueBill: true,
        canManageInventory: true,
        canViewFinancials: true,
        canManageWarranty: true,
      },
    };

    const profile: WorkshopProfile = {
      name: companyName,
      legalEntityName: (overrides?.legalEntityName || `${companyName} Pvt. Ltd.`).trim(),
      panVatNumber: (overrides?.panVatNumber || '').trim(),
      address: (overrides?.address || (overrides?.city ? `${overrides.city}, Nepal` : '')).trim(),
      city: (overrides?.city || 'Kathmandu').trim(),
      district: (overrides?.city || 'Kathmandu').trim(),
      province: 'Bagmati Province',
      contactNumber: (overrides?.contactNumber || '').trim(),
      email: adminEmail,
      website: (overrides?.website || '').trim(),
      fiscalYear: (overrides?.fiscalYear || '2083/084').trim(),
      irdCbmsEnabled: Boolean(overrides?.irdCbmsEnabled),
      irdApiUrl: 'https://cbms.ird.gov.np/api/v1/realtime-bill',
      irdUsername: '',
      currencySymbol: 'Rs.',
      currencyCode: 'NPR',
      defaultVatRate: 13,
    };

    return {
      profile,
      users: [adminUser],
      currentUser: adminUser,
      servicePriceBook: [],
      servicePriceList: [],
      bays: [],
      technicians: [],
      customers: [],
      parts: [],
      partsQuotations: [],
      partsSalesOrders: [],
      partsSalesReturns: [],
      jobCards: [],
      appointments: [],
      invoices: [],
      gatePasses: [],
      warrantyRecords: [],
      warrantyClaims: [],
      glAccounts: [],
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
        voucherLockedBeforeDate: '',
        auditorLocked: false,
        requireMakerCheckerForVouchers: false,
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
        termsText: '1. Goods once sold can be returned within 7 days in original packaging.\n2. Warranty applies as per OEM terms.',
        paperSize: 'A4',
        posQuickPrintEnabled: true,
      },
      cbmsLogs: [],
      financialAccounts: [],
      paymentAllocations: [],
      expenses: [],
      supplierPayments: [],
      cashierDayCloses: [],
      suppliers: [],
      fixedAssets: [],
      fixedAssetTaxPoolOpenings: [],
      postedDepreciationRuns: [],
      loans: [],
      postedLoanInterestRuns: [],
      invoiceSequenceCounters: {},
      draftInvoices: [],
      payrollEmployees: [],
      payrollRuns: [],
      tdsRates: [],
      tdsEntries: [],
      tdsDeposits: [],
      exciseRates: [],
      exciseEntries: [],
      exciseFilings: [],
      advanceTaxInstallments: [],
      customerTdsCredits: [],
      boms: [],
      productionRuns: [],
      stockBatches: [],
      serialUnits: [],
      vatPeriodFilings: [],
      documents: [],
      autoBackupSnapshots: [],
      lastCloudSync: new Date().toISOString(),
      isCloudSynced: true,
    };
  }

  public initializeEmptyTenantWorkspace(overrides?: {
    companyName?: string;
    legalEntityName?: string;
    panVatNumber?: string;
    city?: string;
    address?: string;
    contactNumber?: string;
    email?: string;
    website?: string;
    fiscalYear?: string;
    irdCbmsEnabled?: boolean;
    adminName?: string;
    adminEmail?: string;
  }): AppDatabase {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(ACTIVE_USER_KEY);
    }
    void clearIndexedDb();
    this.db = this.createEmptyTenantDatabase(overrides);
    this.saveToStorage(this.db, true);
    return { ...this.db };
  }

  public applyRemoteDatabase(remotePartial: Partial<AppDatabase>): AppDatabase {
    const mergeAppendOnlyById = <T extends { id: string }>(
      localArr?: T[],
      remoteArr?: T[]
    ): T[] | undefined => {
      if (!remoteArr && !localArr) return undefined;
      const byId = new Map<string, T>();
      // Preserve locally posted immutable records that may still be in flight
      (localArr || []).forEach((item) => {
        if (item?.id) byId.set(item.id, item);
      });
      // Server-confirmed immutable entries take authoritative precedence on duplicate IDs
      (remoteArr || []).forEach((item) => {
        if (item?.id) byId.set(item.id, item);
      });
      return Array.from(byId.values());
    };

    const mergedJournalEntries = mergeAppendOnlyById(
      this.db.journalEntries,
      remotePartial.journalEntries
    );
    const baseGlAccounts = remotePartial.glAccounts ?? this.db.glAccounts;
    const recomputedGlAccounts =
      baseGlAccounts && mergedJournalEntries && mergedJournalEntries.length > 0
        ? recomputeGlBalancesFromJournal(baseGlAccounts, mergedJournalEntries)
        : baseGlAccounts;

    const merged: AppDatabase = {
      ...this.db,
      ...remotePartial,
      ...(mergedJournalEntries ? { journalEntries: mergedJournalEntries } : {}),
      ...(recomputedGlAccounts ? { glAccounts: recomputedGlAccounts } : {}),
      cashierVouchers:
        mergeAppendOnlyById(this.db.cashierVouchers, remotePartial.cashierVouchers) ||
        this.db.cashierVouchers,
      vatLedger:
        mergeAppendOnlyById(this.db.vatLedger, remotePartial.vatLedger) ||
        this.db.vatLedger,
      manualSalesPayments:
        mergeAppendOnlyById(this.db.manualSalesPayments, remotePartial.manualSalesPayments) ||
        this.db.manualSalesPayments,
      supplierPayments:
        mergeAppendOnlyById(this.db.supplierPayments, remotePartial.supplierPayments) ||
        this.db.supplierPayments,
      cashierDayCloses:
        mergeAppendOnlyById(this.db.cashierDayCloses, remotePartial.cashierDayCloses) ||
        this.db.cashierDayCloses,
      postedDepreciationRuns:
        mergeAppendOnlyById(this.db.postedDepreciationRuns, remotePartial.postedDepreciationRuns) ||
        this.db.postedDepreciationRuns ||
        [],
      postedLoanInterestRuns:
        mergeAppendOnlyById(this.db.postedLoanInterestRuns, remotePartial.postedLoanInterestRuns) ||
        this.db.postedLoanInterestRuns ||
        [],
      payrollRuns:
        mergeAppendOnlyById(this.db.payrollRuns, remotePartial.payrollRuns) ||
        this.db.payrollRuns ||
        [],
      tdsDeposits:
        mergeAppendOnlyById(this.db.tdsDeposits, remotePartial.tdsDeposits) ||
        this.db.tdsDeposits ||
        [],
      productionRuns:
        mergeAppendOnlyById(this.db.productionRuns, remotePartial.productionRuns) ||
        this.db.productionRuns ||
        [],
      tenantAuditLogs:
        mergeAppendOnlyById(this.db.tenantAuditLogs, remotePartial.tenantAuditLogs) ||
        this.db.tenantAuditLogs,
      autoBackupSnapshots: this.db.autoBackupSnapshots || [],
      invoiceSequenceCounters: (() => {
        const mergedCounters: Record<string, number> = { ...(this.db.invoiceSequenceCounters || {}) };
        Object.entries(remotePartial.invoiceSequenceCounters || {}).forEach(([k, v]) => {
          const num = Math.max(0, Math.floor(Number(v) || 0));
          mergedCounters[k] = Math.max(mergedCounters[k] || 0, num);
        });
        return mergedCounters;
      })(),
      currentUser: this.db.currentUser,
    };
    this.db = this.normalizeDatabase(merged);
    this.saveToStorage(this.db);
    return { ...this.db };
  }

  public bindAuthenticatedUser(email: string | null, displayName: string | null): UserAccount {
    const normalizedEmail = (email || '').trim().toLowerCase();
    const cleanDisplayName = (displayName || '').trim();
    const users = Array.isArray(this.db.users) ? [...this.db.users] : [];

    let matched = users.find(
      (u) => u.isActive && (u.email || '').trim().toLowerCase() === normalizedEmail
    );

    if (!matched) {
      // Link primary Admin account (USR-01) to the authenticated workspace owner without seeding fake demo staff
      const primaryIdx = users.findIndex((u) => u.id === 'USR-01' || u.role === 'Admin');
      const fallbackAdmin: UserAccount = {
        id: 'USR-01',
        name: cleanDisplayName || 'Workspace Admin',
        username: 'admin',
        email: email || this.db.profile?.email || 'admin@autocraftpro.net',
        phone: this.db.profile?.contactNumber || '',
        role: 'Admin',
        isActive: true,
        verificationStatus: 'Verified',
        permissions: {
          canEditMasters: true,
          canCreateJobCard: true,
          canEditJobCard: true,
          canIssueBill: true,
          canManageInventory: true,
          canViewFinancials: true,
          canManageWarranty: true,
        },
      };
      const baseAdmin = primaryIdx >= 0 ? users[primaryIdx] : fallbackAdmin;
      const linkedAdmin: UserAccount = {
        ...baseAdmin,
        name: cleanDisplayName
          ? (cleanDisplayName.toLowerCase().includes('admin') ? cleanDisplayName : `${cleanDisplayName} (Admin)`)
          : baseAdmin.name,
        email: email || baseAdmin.email,
        role: 'Admin',
        isActive: true,
      };
      if (primaryIdx >= 0) {
        users[primaryIdx] = linkedAdmin;
      } else {
        users.unshift(linkedAdmin);
      }
      matched = linkedAdmin;
    }

    this.db = {
      ...this.db,
      users,
      currentUser: matched,
    };
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTH_SESSION_KEY, 'true');
      localStorage.setItem(ACTIVE_USER_KEY, matched.username);
    }
    this.saveToStorage(this.db);
    return matched;
  }

  public setCurrentUser(userId: string): UserAccount | null {
    return this.switchUser(userId);
  }

  public isAuthenticated(): boolean {
    const sessionVal = localStorage.getItem(AUTH_SESSION_KEY);
    if (sessionVal === 'false') {
      return false;
    }
    return true;
  }

  public login(usernameOrEmail: string, password?: string): { success: boolean; user?: UserAccount; error?: string } {
    const query = (usernameOrEmail || '').trim().toLowerCase();
    const user = this.db.users.find(u => 
      (u.username || '').toLowerCase() === query || (u.email || '').toLowerCase() === query
    );

    if (!user) {
      return { success: false, error: 'User account not found with provided username or email' };
    }

    if (!user.isActive) {
      return { success: false, error: 'This user account is currently deactivated. Contact admin.' };
    }

    if (password && user.password && user.password !== password) {
      return { success: false, error: 'Invalid password. Please check your credentials.' };
    }

    this.db.currentUser = user;
    localStorage.setItem(AUTH_SESSION_KEY, 'true');
    localStorage.setItem(ACTIVE_USER_KEY, user.username);
    this.saveToStorage(this.db);

    return { success: true, user };
  }

  public logout(): void {
    localStorage.setItem(AUTH_SESSION_KEY, 'false');
    localStorage.removeItem(ACTIVE_USER_KEY);
  }

  public switchUser(userId: string): UserAccount | null {
    const user = this.db.users.find(u => u.id === userId);
    if (user) {
      this.db.currentUser = user;
      localStorage.setItem(AUTH_SESSION_KEY, 'true');
      localStorage.setItem(ACTIVE_USER_KEY, user.username);
      this.saveToStorage(this.db);
      return user;
    }
    return null;
  }

  public resetToDemo(): AppDatabase {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(ACTIVE_USER_KEY);
    }
    void clearIndexedDb();
    this.db = this.normalizeDatabase(this.getInitialDatabase());
    this.saveToStorage(this.db, true);
    return { ...this.db };
  }

  public syncCloud(): Promise<{ success: boolean; timestamp: string }> {
    return new Promise((resolve) => {
      const now = new Date().toISOString();
      this.db.lastCloudSync = now;
      this.db.isCloudSynced = true;
      this.saveToStorage(this.db, true);
      resolve({ success: true, timestamp: now });
    });
  }

  public exportBackupJson(): string {
    return JSON.stringify(this.db, null, 2);
  }

  public importBackupJson(jsonString: string): boolean {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed && parsed.profile && parsed.users && parsed.jobCards) {
        this.db = this.normalizeDatabase(parsed);
        this.saveToStorage(this.db, true);
        return true;
      }
    } catch (e) {
      console.error('Invalid JSON backup format:', e);
    }
    return false;
  }
}

export const storage = StorageService.getInstance();
