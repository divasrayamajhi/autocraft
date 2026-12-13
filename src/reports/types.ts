import type {
  Appointment,
  BankReconciliationEntry,
  CashierDayCloseRecord,
  CashierVoucher,
  Customer,
  DeliveryChallan,
  ExpenseRecord,
  FinancialAccount,
  GLAccount,
  GLJournalEntry,
  ImportCostingRecord,
  InsuranceClaim,
  Invoice,
  JobCard,
  LetterOfCredit,
  ManualInvoiceRecord,
  ManualSalesReturnRecord,
  PartsQuotation,
  PartsSalesOrder,
  PartsSalesReturn,
  PaymentAllocation,
  PurchaseOrder,
  PurchaseReturnRecord,
  ReadyNotificationLog,
  SalesPaymentReceipt,
  ServicePriceItem,
  SparePart,
  SupplierPaymentRecord,
  SupplierRecord,
  Technician,
  UserAccount,
  VatLedgerEntry,
  WarrantyClaim,
  WorkshopBay,
  WorkshopProfile,
} from '../types.ts';

export type ReportCategory = 'finance' | 'sales' | 'purchase' | 'inventory' | 'service';

export type ReportTemplateType =
  | 'T1_detail_ledger'
  | 'T2_ledger_summary'
  | 'T3_aged_balance'
  | 'T4_vat_book'
  | 'T5_stock_position'
  | 'T6_stock_movement'
  | 'T7_document_register'
  | 'T8_analysis_kpi';

export type ReportCoverageStatus = 'exists_reuse' | 'exists_modify' | 'build' | 'blocked';

export type ReportFieldPermission = 'reports.view_cost' | 'reports.view_contact_details';

export type DatePresetKey =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'this_fiscal_year'
  | 'last_fiscal_year'
  | 'custom';

export type ReportEntityType =
  | 'customer'
  | 'supplier'
  | 'item'
  | 'vehicle'
  | 'gl_account'
  | 'cash_account'
  | 'bank_account'
  | 'financial_account'
  | 'technician'
  | 'lc'
  | 'bay';

export type ReportFilterType =
  | 'date_range'
  | 'as_of_date'
  | 'entity_search'
  | 'multi_select'
  | 'enum'
  | 'text'
  | 'number_range'
  | 'boolean';

export interface ReportFilterDef {
  key: string;
  label: string;
  type: ReportFilterType;
  required?: boolean;
  defaultValue?: unknown;
  entity?: ReportEntityType;
  multi?: boolean;
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
  irdOnly?: boolean;
}

export type ReportColumnType =
  | 'text'
  | 'date'
  | 'bs_date'
  | 'currency'
  | 'number'
  | 'percent'
  | 'status'
  | 'cbms_status'
  | 'dr_cr_balance'
  | 'boolean';

export interface ReportDrillDownTarget {
  type: 'invoice' | 'jobcard' | 'customer' | 'supplier' | 'part' | 'account' | 'purchase_order' | 'cash_book' | 'bank_book';
  tab: string;
  subTab?: string;
  idField: string;
}

export interface ReportColumnDef {
  key: string;
  label: string;
  type: ReportColumnType;
  align?: 'left' | 'right' | 'center';
  sortable?: boolean;
  defaultVisible?: boolean;
  requiresPermission?: ReportFieldPermission;
  irdOnly?: boolean;
  drillDown?: ReportDrillDownTarget;
  unitField?: string;
}

export interface ReportDefinition {
  code: string; // e.g. F1, S9, P4, I7, V14
  key: string; // e.g. "sales.bill_summary"
  slug: string; // e.g. "bill-summary"
  category: ReportCategory;
  name: string;
  description: string;
  template: ReportTemplateType;
  coverageStatus: ReportCoverageStatus;
  reusesExistingTarget?: { tab: string; subTab?: string; label: string };
  blockedReason?: string;
  permission: string; // reports.<category>.<slug>.view
  exportPermission: string; // reports.<category>.<slug>.export
  requiresContactPermission?: boolean;
  hasCostColumns?: boolean;
  maxDateRangeDays?: number;
  filters: ReportFilterDef[];
  columns: ReportColumnDef[];
  groupByOptions?: Array<{ value: string; label: string }>;
  defaultGroupBy?: string;
  totals?: string[];
  defaultSort?: { column: string; direction: 'asc' | 'desc' };
  supportsExpand?: boolean;
  supportsChart?: boolean;
  isStatutory?: boolean;
}

export interface ReportFilterValues {
  date_preset?: DatePresetKey;
  date_from?: string;
  date_to?: string;
  as_of_date?: string;
  quick_search?: string;
  group_by?: string;
  [key: string]: unknown;
}

export interface ReportRunRequest {
  reportKey: string;
  filters: ReportFilterValues;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  exportAll?: boolean;
}

export interface ReportRow {
  _rowId: string;
  _rowType?: 'opening' | 'data' | 'subtotal' | 'closing' | 'group_header' | 'reconciliation';
  _indentLevel?: number;
  _groupKey?: string;
  _expandRows?: ReportRow[];
  _drillId?: string;
  [key: string]: unknown;
}

export interface ReportSummaryCard {
  label: string;
  value: string | number;
  tone?: 'neutral' | 'primary' | 'success' | 'warning' | 'danger';
  subtext?: string;
}

export interface ReportChartPoint {
  name: string;
  primary: number;
  secondary?: number;
}

export interface ReportRunResponse {
  reportKey: string;
  reportName: string;
  category: ReportCategory;
  template: ReportTemplateType;
  generatedAt: string;
  isIrdMode: boolean;
  appliedFilters: ReportFilterValues;
  columns: ReportColumnDef[];
  rows: ReportRow[];
  totalRowCount: number;
  page: number;
  pageSize: number;
  totals: Record<string, number>;
  summaryCards?: ReportSummaryCard[];
  chartData?: {
    primaryLabel: string;
    secondaryLabel?: string;
    points: ReportChartPoint[];
  };
  reconciliationNote?: {
    label: string;
    reportAmount: number;
    controlAccountCode: string;
    controlAccountName: string;
    controlAmount: number;
    difference: number;
    isMatched: boolean;
  };
  omittedSensitiveFields?: string[];
  validationError?: string;
}

export interface SavedReportSearch {
  id: string;
  tenantId: string;
  userId: string;
  reportKey: string;
  name: string;
  filters: ReportFilterValues;
  sharedWithRole?: string;
  createdAt: string;
}

export interface ReportDataSource {
  tenantId: string;
  isIrdMode: boolean;
  profile: WorkshopProfile;
  customers: Customer[];
  suppliers: SupplierRecord[];
  parts: SparePart[];
  servicePriceBook: ServicePriceItem[];
  bays: WorkshopBay[];
  technicians: Technician[];
  jobCards: JobCard[];
  appointments: Appointment[];
  invoices: Invoice[];
  manualInvoices: ManualInvoiceRecord[];
  manualSalesPayments: SalesPaymentReceipt[];
  manualSalesReturns: ManualSalesReturnRecord[];
  partsQuotations: PartsQuotation[];
  partsSalesOrders: PartsSalesOrder[];
  partsSalesReturns: PartsSalesReturn[];
  deliveryChallans: DeliveryChallan[];
  purchaseOrders: PurchaseOrder[];
  purchaseReturns: PurchaseReturnRecord[];
  expenses: ExpenseRecord[];
  supplierPayments: SupplierPaymentRecord[];
  paymentAllocations: PaymentAllocation[];
  financialAccounts: FinancialAccount[];
  glAccounts: GLAccount[];
  journalEntries: GLJournalEntry[];
  vatLedger: VatLedgerEntry[];
  cashierVouchers: CashierVoucher[];
  cashierDayCloses: CashierDayCloseRecord[];
  bankReconciliations: BankReconciliationEntry[];
  lettersOfCredit: LetterOfCredit[];
  importCostings: ImportCostingRecord[];
  warrantyClaims: WarrantyClaim[];
  insuranceClaims: InsuranceClaim[];
  readyNotifications: ReadyNotificationLog[];
  users?: UserAccount[];
}
