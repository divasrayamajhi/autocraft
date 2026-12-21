import React, { useState, useMemo } from 'react';
import {
  BankReconciliationEntry,
  CashierDayCloseRecord,
  CashierVoucher,
  CbmsSubmissionLog,
  ExpenseRecord,
  FinancialAccount,
  Invoice,
  ManualInvoiceRecord,
  ManualSalesReturnRecord,
  PaymentAllocation,
  PurchaseReturnRecord,
  SalesPaymentReceipt,
  SparePart,
  SupplierPaymentRecord,
  WorkshopProfile,
  GLAccount,
  GLJournalEntry,
  PurchaseOrder,
  UserRole,
} from '../../types';
import { FinancialAccountInput } from '../../utils/allocationEngine';
import {
  BookOpen,
  FileSpreadsheet,
  TrendingUp,
  Download,
  CheckCircle2,
  ShieldCheck,
  Receipt,
  FileCheck,
  Printer,
  Plus,
  Search,
  Layers,
  X,
  AlertTriangle,
  RotateCcw,
  Scale,
} from 'lucide-react';
import { PrintIrdVatRegisterModal, PrintVatRegisterView } from './PrintIrdVatRegisterModal';
import { CreateJournalVoucherModal } from './CreateJournalVoucherModal';
import { CreateGLAccountModal } from './CreateGLAccountModal';
import { DraggableTabBar } from '../common/DraggableTabBar';
import { PaginationBar } from '../common/PaginationBar';
import {
  formatAccountingNPR,
  isCreditNoteInvoice,
  isEnteredPurchaseBill,
  isInvoiceSyncedToCbms,
  isPurchaseOrderItcEligible,
  round2,
} from '../../utils/accountingEngine';
import {
  summarizeVatOrdinancePortfolio,
  VAT_ORDINANCE_2083_BS_LABEL,
} from '../../utils/vatOrdinance2083';
import {
  formatBsYearMonthLabel,
  getBsYearMonthKey,
  getFiscalYearBsMonths,
} from '../../utils/nepaliDate';

import { FinancialAccountingExtrasPanel } from './FinancialAccountingExtrasPanel';
import { FinancialAccountsPanel } from './FinancialAccountsPanel';
import { VatStatutoryCompliancePanel } from './VatStatutoryCompliancePanel';
import { DaybookView } from '../billing/DaybookView';

interface AccountingReportsProps {
  invoices: Invoice[];
  manualInvoices?: ManualInvoiceRecord[];
  bankReconciliations?: BankReconciliationEntry[];
  financialAccounts?: FinancialAccount[];
  cashierVouchers?: CashierVoucher[];
  manualSalesPayments?: SalesPaymentReceipt[];
  supplierPayments?: SupplierPaymentRecord[];
  expenses?: ExpenseRecord[];
  cashierDayCloses?: CashierDayCloseRecord[];
  canManageFinancialAccounts?: boolean;
  canViewAccountNumber?: boolean;
  parts: SparePart[];
  profile: WorkshopProfile;
  glAccounts: GLAccount[];
  journalEntries: GLJournalEntry[];
  purchaseOrders?: PurchaseOrder[];
  purchaseReturns?: PurchaseReturnRecord[];
  manualSalesReturns?: ManualSalesReturnRecord[];
  paymentAllocations?: PaymentAllocation[];
  currentUserName?: string;
  isIrdMode?: boolean;
  onAddJournalEntry?: (entry: GLJournalEntry) => void;
  onAddGLAccount?: (account: GLAccount) => void;
  onUpdatePurchaseOrder?: (updatedPO: PurchaseOrder) => void;
  onVerifyAndSyncCbms?: (updatedInv: Invoice, log: CbmsSubmissionLog) => void;
  onUpsertBankRecon?: (entry: BankReconciliationEntry) => void;
  onSaveFinancialAccount?: (input: FinancialAccountInput, existingId?: string) => { success: boolean; error?: string };
  onToggleFinancialAccountActive?: (accountId: string) => { success: boolean; error?: string };
  onDeleteFinancialAccount?: (accountId: string) => { success: boolean; error?: string };
  onAddCashierVoucher?: (voucher: CashierVoucher) => void;
  onCloseCashierDay?: (record: CashierDayCloseRecord) => { success: boolean; error?: string } | void;
  userRole: UserRole;
  externalSubTab?: string;
  onSubTabChange?: (subTab: string) => void;
}

type AccountingTab =
  | 'cashier_daybook'
  | 'financial_accounts'
  | 'vat_sales'
  | 'vat_sales_returns'
  | 'vat_purchases'
  | 'vat_purchase_returns'
  | 'vat_180_day_ordinance'
  | 'vat_return'
  | 'gl_accounts'
  | 'cash_bank_vouchers'
  | 'journal_entries'
  | 'cash_bank_books'
  | 'cash_book'
  | 'bank_book'
  | 'account_ledger'
  | 'trial_balance'
  | 'ar_ap'
  | 'bank_recon'
  | 'pnl'
  | 'balance_sheet'
  | 'cash_flow';

const VALID_ACCOUNTING_TABS: AccountingTab[] = [
  'cashier_daybook',
  'financial_accounts',
  'vat_sales',
  'vat_sales_returns',
  'vat_purchases',
  'vat_purchase_returns',
  'vat_180_day_ordinance',
  'vat_return',
  'gl_accounts',
  'cash_bank_vouchers',
  'journal_entries',
  'cash_bank_books',
  'cash_book',
  'bank_book',
  'account_ledger',
  'trial_balance',
  'ar_ap',
  'bank_recon',
  'pnl',
  'balance_sheet',
  'cash_flow',
];

export const AccountingReports: React.FC<AccountingReportsProps> = ({
  invoices = [],
  manualInvoices = [],
  bankReconciliations = [],
  financialAccounts = [],
  cashierVouchers = [],
  manualSalesPayments = [],
  supplierPayments = [],
  expenses = [],
  cashierDayCloses = [],
  canManageFinancialAccounts = true,
  canViewAccountNumber = false,
  profile,
  glAccounts = [],
  journalEntries = [],
  purchaseOrders = [],
  purchaseReturns = [],
  manualSalesReturns = [],
  paymentAllocations = [],
  currentUserName,
  isIrdMode = true,
  onAddJournalEntry,
  onAddGLAccount,
  onUpdatePurchaseOrder,
  onVerifyAndSyncCbms,
  onUpsertBankRecon,
  onSaveFinancialAccount,
  onToggleFinancialAccountActive,
  onDeleteFinancialAccount,
  onAddCashierVoucher,
  onCloseCashierDay,
  userRole,
  externalSubTab,
  onSubTabChange,
}) => {
  const [activeTab, setActiveTab] = useState<AccountingTab>(() =>
    externalSubTab && VALID_ACCOUNTING_TABS.includes(externalSubTab as AccountingTab)
      ? (externalSubTab as AccountingTab)
      : 'cashier_daybook'
  );

  React.useEffect(() => {
    if (externalSubTab && VALID_ACCOUNTING_TABS.includes(externalSubTab as AccountingTab)) {
      setActiveTab((prev) =>
        prev === externalSubTab ? prev : (externalSubTab as AccountingTab)
      );
    }
  }, [externalSubTab]);

  const selectTab = (tab: AccountingTab) => {
    setActiveTab(tab);
    onSubTabChange?.(tab);
  };

  // Filter & Search States
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMonth, setFilterMonth] = useState('All');
  const [filterCategory, setFilterCategory] = useState<string>('All');
  const [selectedLedgerAccountCode, setSelectedLedgerAccountCode] = useState<string>(
    glAccounts[0]?.accountCode || '1010'
  );

  // Modals
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [printModalType, setPrintModalType] = useState<PrintVatRegisterView>('sales');
  const [isNewVoucherModalOpen, setIsNewVoucherModalOpen] = useState(false);
  const [isNewAccountModalOpen, setIsNewAccountModalOpen] = useState(false);

  // Pagination states (supports 10,000+ invoices & 22,000+ journal vouchers smoothly)
  const [pageSize, setPageSize] = useState(50);
  const [salesPage, setSalesPage] = useState(1);
  const [purchasePage, setPurchasePage] = useState(1);
  const [journalPage, setJournalPage] = useState(1);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [arPage, setArPage] = useState(1);

  // Dynamic Bikram Sambat month list (Shrawan..Ashadh of active FY + any historical BS months in records)
  const availableMonths = useMemo(() => {
    const fyMonths = getFiscalYearBsMonths(profile.fiscalYear).map((m) => m.key);
    const set = new Set<string>(fyMonths);
    invoices.forEach((inv) => {
      const m = getBsYearMonthKey(inv.date || inv.createdAt, inv.bsDate);
      if (m) set.add(m);
    });
    purchaseOrders.forEach((po) => {
      const m = getBsYearMonthKey(po.supplierInvoiceDate || po.date);
      if (m) set.add(m);
    });
    purchaseReturns.forEach((pr) => {
      const m = getBsYearMonthKey(pr.date);
      if (m) set.add(m);
    });
    const extra = Array.from(set)
      .filter((k) => !fyMonths.includes(k))
      .sort()
      .reverse();
    return [...fyMonths, ...extra];
  }, [invoices, purchaseOrders, purchaseReturns, profile.fiscalYear]);

  // Bikram Sambat month-scoped Invoices & Purchase Orders (for IRD Schedule 13 Books & VAT-01 Return)
  const monthScopedInvoices = useMemo(() => {
    if (filterMonth === 'All') return invoices;
    return invoices.filter(
      (inv) => getBsYearMonthKey(inv.date || inv.createdAt, inv.bsDate) === filterMonth
    );
  }, [invoices, filterMonth]);

  const monthScopedPurchases = useMemo(() => {
    if (filterMonth === 'All') return purchaseOrders;
    return purchaseOrders.filter(
      (po) => getBsYearMonthKey(po.supplierInvoiceDate || po.date) === filterMonth
    );
  }, [purchaseOrders, filterMonth]);

  // ONLY entered Supplier Purchase Bills belong in the IRD Statutory Purchase Book (Stock POs are excluded)
  const monthScopedPurchaseBills = useMemo(
    () => monthScopedPurchases.filter((po) => isEnteredPurchaseBill(po)),
    [monthScopedPurchases]
  );

  const unbilledStockPosCount = useMemo(
    () =>
      monthScopedPurchases.filter(
        (po) => !isEnteredPurchaseBill(po) && po.status !== 'Cancelled'
      ).length,
    [monthScopedPurchases]
  );

  // Filtered Sales Invoices (search + month)
  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return monthScopedInvoices.filter((inv) => {
      if (!q) return true;
      return (
        (inv.invoiceNumber || '').toLowerCase().includes(q) ||
        (inv.customerName || '').toLowerCase().includes(q) ||
        (inv.customerPan || '').toLowerCase().includes(q) ||
        (inv.vehicleReg || '').toLowerCase().includes(q)
      );
    });
  }, [monthScopedInvoices, searchQuery]);

  // Filtered Supplier Purchase Bills (search + month) — strictly excludes non-IRD Stock Purchase Orders
  const filteredPurchases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return monthScopedPurchaseBills.filter((po) => {
      if (!q) return true;
      return (
        (po.billNumber || '').toLowerCase().includes(q) ||
        (po.poNumber || '').toLowerCase().includes(q) ||
        (po.linkedPoNumber || '').toLowerCase().includes(q) ||
        (po.supplierName || '').toLowerCase().includes(q) ||
        (po.supplierPanVat || '').toLowerCase().includes(q)
      );
    });
  }, [monthScopedPurchaseBills, searchQuery]);

  // Filtered GL Accounts
  const filteredGlAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return glAccounts.filter((acc) => {
      const matchesCat = filterCategory === 'All' || acc.category === filterCategory;
      const matchesSearch =
        !q ||
        acc.accountCode.toLowerCase().includes(q) ||
        acc.accountName.toLowerCase().includes(q) ||
        (acc.subCategory || '').toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [glAccounts, searchQuery, filterCategory]);

  // Filtered Journal Entries
  const filteredJournalEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return journalEntries.filter((entry) => {
      if (!q) return true;
      return (
        entry.entryNumber.toLowerCase().includes(q) ||
        entry.narration.toLowerCase().includes(q) ||
        entry.sourceDocument.toLowerCase().includes(q) ||
        entry.lines.some(
          (l) =>
            l.accountName.toLowerCase().includes(q) || l.accountCode.toLowerCase().includes(q)
        )
      );
    });
  }, [journalEntries, searchQuery]);

  // Nepal VAT Ordinance of 23 Mangsir 2083 B.S. (180-Day Unpaid Supplier Input VAT Portfolio)
  const vatOrdinanceSummary = useMemo(
    () =>
      summarizeVatOrdinancePortfolio(
        purchaseOrders,
        paymentAllocations,
        supplierPayments,
        purchaseReturns
      ),
    [purchaseOrders, paymentAllocations, supplierPayments, purchaseReturns]
  );

  const monthScopedPurchaseReturns = useMemo(() => {
    if (filterMonth === 'All') return purchaseReturns;
    return purchaseReturns.filter((pr) => getBsYearMonthKey(pr.date) === filterMonth);
  }, [purchaseReturns, filterMonth]);

  const monthScopedManualSalesReturns = useMemo(() => {
    if (filterMonth === 'All') return manualSalesReturns;
    return manualSalesReturns.filter((sr) => getBsYearMonthKey(sr.date) === filterMonth);
  }, [manualSalesReturns, filterMonth]);

  // Chartered Accountant VAT Computations (Month-Scoped, Separating Credit Notes, Purchase Returns & 180-Day Ordinance Add-Backs)
  const vatMetrics = useMemo(() => {
    let grossTaxableSales = 0;
    let creditNoteTaxable = 0;
    let grossOutputVat = 0;
    let creditNoteVat = 0;
    let netGrossSales = 0;

    monthScopedInvoices.forEach((inv) => {
      const isCN = isCreditNoteInvoice(inv);
      const taxable = Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0);
      const vat = Number(inv.vatAmount ?? inv.totalVatAmount ?? 0);
      const grand = Number(inv.grandTotal ?? round2(taxable + vat));
      if (isCN) {
        creditNoteTaxable = round2(creditNoteTaxable + Math.abs(taxable));
        creditNoteVat = round2(creditNoteVat + Math.abs(vat));
      } else {
        grossTaxableSales = round2(grossTaxableSales + taxable);
        grossOutputVat = round2(grossOutputVat + vat);
      }
      netGrossSales = round2(netGrossSales + grand);
    });

    const netTaxableSales = round2(grossTaxableSales - creditNoteTaxable);
    const netOutputVat = round2(grossOutputVat - creditNoteVat);

    // Purchase ITC: STRICTLY ONLY Received / Billed Supplier Bills (Nepal VAT Act 2052 Sec 17)
    let grossClaimableTaxablePurchases = 0;
    let grossClaimableInputVat = 0;
    let claimableGrossPurchases = 0;
    let pendingTaxablePurchases = 0;
    let pendingInputVat = 0;

    monthScopedPurchases.forEach((po) => {
      const taxable = Number(po.taxableAmount ?? po.subtotal ?? 0);
      const vat = Number(po.vatTotal ?? 0);
      const grand = Number(po.totalAmount ?? round2(taxable + vat));

      if (isPurchaseOrderItcEligible(po)) {
        grossClaimableTaxablePurchases = round2(grossClaimableTaxablePurchases + taxable);
        grossClaimableInputVat = round2(grossClaimableInputVat + vat);
        claimableGrossPurchases = round2(claimableGrossPurchases + grand);
      } else {
        pendingTaxablePurchases = round2(pendingTaxablePurchases + taxable);
        pendingInputVat = round2(pendingInputVat + vat);
      }
    });

    // Deduct Supplier Purchase Returns / Debit Notes
    const purchaseReturnTaxable = round2(
      monthScopedPurchaseReturns.reduce((s, r) => s + Number(r.subtotal || 0), 0)
    );
    const purchaseReturnVat = round2(
      monthScopedPurchaseReturns.reduce((s, r) => s + Number(r.vatAmount || 0), 0)
    );

    // Deduct 180-Day Ordinance Disallowed Input VAT (add-back in the exact BS return period where 180d ends, or total if All)
    const disallowed180DayVat = round2(
      vatOrdinanceSummary.assessments.reduce((sum, a) => {
        if (a.disallowedInputVat <= 0) return sum;
        if (filterMonth === 'All' || a.addBackPeriodBs === filterMonth) {
          return round2(sum + a.disallowedInputVat);
        }
        return sum;
      }, 0)
    );

    const claimableTaxablePurchases = round2(Math.max(0, grossClaimableTaxablePurchases - purchaseReturnTaxable));
    const claimableInputVat = round2(
      Math.max(0, grossClaimableInputVat - purchaseReturnVat - disallowed180DayVat)
    );

    const netVatPayable = round2(Math.max(0, netOutputVat - claimableInputVat));
    const carryForwardItc = round2(Math.max(0, claimableInputVat - netOutputVat));

    return {
      grossTaxableSales,
      creditNoteTaxable,
      netTaxableSales,
      grossOutputVat,
      creditNoteVat,
      netOutputVat,
      netGrossSales,
      grossClaimableTaxablePurchases,
      grossClaimableInputVat,
      purchaseReturnTaxable,
      purchaseReturnVat,
      disallowed180DayVat,
      claimableTaxablePurchases,
      claimableInputVat,
      claimableGrossPurchases,
      pendingTaxablePurchases,
      pendingInputVat,
      netVatPayable,
      carryForwardItc,
    };
  }, [monthScopedInvoices, monthScopedPurchases, monthScopedPurchaseReturns, vatOrdinanceSummary, filterMonth]);

  // 12-Month Bikram Sambat VAT Summary (Shrawan -> Ashadh for the active Fiscal Year)
  const bsMonthlyVatSummary = useMemo(() => {
    const fyMonths = getFiscalYearBsMonths(profile.fiscalYear);
    return fyMonths.map((bm) => {
      const mInv = invoices.filter((inv) => getBsYearMonthKey(inv.date || inv.createdAt, inv.bsDate) === bm.key);
      const mPos = purchaseOrders.filter((po) => getBsYearMonthKey(po.supplierInvoiceDate || po.date) === bm.key);
      const mPr = purchaseReturns.filter((pr) => getBsYearMonthKey(pr.date) === bm.key);

      let netTaxableSales = 0;
      let netOutputVat = 0;
      mInv.forEach((inv) => {
        const isCN = isCreditNoteInvoice(inv);
        const t = Math.abs(Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0));
        const v = Math.abs(Number(inv.vatAmount ?? inv.totalVatAmount ?? 0));
        netTaxableSales = round2(netTaxableSales + (isCN ? -t : t));
        netOutputVat = round2(netOutputVat + (isCN ? -v : v));
      });

      let purchaseTaxable = 0;
      let purchaseInputVat = 0;
      mPos.forEach((po) => {
        if (!isPurchaseOrderItcEligible(po)) return;
        purchaseTaxable = round2(purchaseTaxable + Number(po.taxableAmount ?? po.subtotal ?? 0));
        purchaseInputVat = round2(purchaseInputVat + Number(po.vatTotal ?? 0));
      });

      const prTaxable = round2(mPr.reduce((s, r) => s + Number(r.subtotal || 0), 0));
      const prVat = round2(mPr.reduce((s, r) => s + Number(r.vatAmount || 0), 0));
      const disallowed180 = round2(
        vatOrdinanceSummary.assessments.reduce(
          (sum, a) => (a.disallowedInputVat > 0 && a.addBackPeriodBs === bm.key ? round2(sum + a.disallowedInputVat) : sum),
          0
        )
      );

      const netPurchaseTaxable = round2(Math.max(0, purchaseTaxable - prTaxable));
      const netInputVat = round2(Math.max(0, purchaseInputVat - prVat - disallowed180));
      const netPayable = round2(netOutputVat - netInputVat);

      return {
        ...bm,
        billCount: mInv.length,
        purchaseCount: mPos.filter((po) => isEnteredPurchaseBill(po)).length,
        netTaxableSales,
        netOutputVat,
        netPurchaseTaxable,
        disallowed180,
        netInputVat,
        netPayable,
      };
    });
  }, [invoices, purchaseOrders, purchaseReturns, vatOrdinanceSummary, profile.fiscalYear]);

  // Filtered Table Totals (so footer always matches visible rows)
  const visibleSalesTotals = useMemo(() => {
    return filteredInvoices.reduce(
      (acc, inv) => {
        const taxable = Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0);
        const vat = Number(inv.vatAmount ?? inv.totalVatAmount ?? 0);
        const grand = Number(inv.grandTotal ?? round2(taxable + vat));
        return {
          taxable: round2(acc.taxable + taxable),
          vat: round2(acc.vat + vat),
          grand: round2(acc.grand + grand),
        };
      },
      { taxable: 0, vat: 0, grand: 0 }
    );
  }, [filteredInvoices]);

  const visiblePurchaseTotals = useMemo(() => {
    return filteredPurchases.reduce(
      (acc, po) => {
        if (!isPurchaseOrderItcEligible(po)) return acc;
        const taxable = Number(po.taxableAmount ?? po.subtotal ?? 0);
        const vat = Number(po.vatTotal ?? 0);
        const grand = Number(po.totalAmount ?? round2(taxable + vat));
        return {
          taxable: round2(acc.taxable + taxable),
          vat: round2(acc.vat + vat),
          grand: round2(acc.grand + grand),
        };
      },
      { taxable: 0, vat: 0, grand: 0 }
    );
  }, [filteredPurchases]);

  // Trial Balance derived strictly from GL Accounts (handles abnormal negative balances properly)
  const trialBalanceData = useMemo(() => {
    let totalDebit = 0;
    let totalCredit = 0;

    const rows = glAccounts.map((acc) => {
      const isDrNature = acc.category === 'Asset' || acc.category === 'Expense';
      const bal = round2(acc.currentBalance || 0);
      let debit = 0;
      let credit = 0;

      if (isDrNature) {
        if (bal >= 0) debit = bal;
        else credit = Math.abs(bal);
      } else {
        if (bal >= 0) credit = bal;
        else debit = Math.abs(bal);
      }

      totalDebit = round2(totalDebit + debit);
      totalCredit = round2(totalCredit + credit);

      return { ...acc, debit, credit };
    });

    const difference = round2(Math.abs(totalDebit - totalCredit));
    return {
      rows,
      totalDebit,
      totalCredit,
      difference,
      isBalanced: difference < 0.05,
    };
  }, [glAccounts]);

  // Profit & Loss Statement derived 100% from actual GL Revenue & Expense accounts
  const pnlData = useMemo(() => {
    const revenueAccounts = glAccounts.filter((a) => a.category === 'Revenue');
    const directCostAccounts = glAccounts.filter(
      (a) => a.category === 'Expense' && a.accountCode.startsWith('5')
    );
    const overheadAccounts = glAccounts.filter(
      (a) => a.category === 'Expense' && !a.accountCode.startsWith('5')
    );

    const totalRevenue = round2(revenueAccounts.reduce((s, a) => s + (a.currentBalance || 0), 0));
    const totalDirectCost = round2(directCostAccounts.reduce((s, a) => s + (a.currentBalance || 0), 0));
    const grossProfit = round2(totalRevenue - totalDirectCost);
    const grossMarginPct = totalRevenue > 0 ? round2((grossProfit / totalRevenue) * 100) : 0;

    const totalOverheads = round2(overheadAccounts.reduce((s, a) => s + (a.currentBalance || 0), 0));
    const netProfit = round2(grossProfit - totalOverheads);

    return {
      revenueAccounts,
      directCostAccounts,
      overheadAccounts,
      totalRevenue,
      totalDirectCost,
      grossProfit,
      grossMarginPct,
      totalOverheads,
      netProfit,
    };
  }, [glAccounts]);

  // Balance Sheet derived 100% from actual GL Asset, Liability, Equity + Current Period Net Profit
  const balanceSheetData = useMemo(() => {
    const assetAccounts = glAccounts.filter((a) => a.category === 'Asset');
    const liabilityAccounts = glAccounts.filter((a) => a.category === 'Liability');
    const equityAccounts = glAccounts.filter((a) => a.category === 'Equity');

    const totalAssets = round2(assetAccounts.reduce((s, a) => s + (a.currentBalance || 0), 0));
    const totalLiabilities = round2(liabilityAccounts.reduce((s, a) => s + (a.currentBalance || 0), 0));
    const baseEquity = round2(equityAccounts.reduce((s, a) => s + (a.currentBalance || 0), 0));
    const currentPeriodProfit = pnlData.netProfit;
    const totalEquity = round2(baseEquity + currentPeriodProfit);
    const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquity);
    const difference = round2(Math.abs(totalAssets - totalLiabilitiesAndEquity));

    return {
      assetAccounts,
      liabilityAccounts,
      equityAccounts,
      totalAssets,
      totalLiabilities,
      baseEquity,
      currentPeriodProfit,
      totalEquity,
      totalLiabilitiesAndEquity,
      difference,
      isBalanced: difference < 0.05,
    };
  }, [glAccounts, pnlData.netProfit]);

  // Account Ledger Statement with chronological Running Balance
  const selectedAccount = useMemo(
    () => glAccounts.find((a) => a.accountCode === selectedLedgerAccountCode) || glAccounts[0],
    [glAccounts, selectedLedgerAccountCode]
  );

  const ledgerTransactions = useMemo(() => {
    if (!selectedAccount) return [];
    const isDrNature = selectedAccount.category === 'Asset' || selectedAccount.category === 'Expense';
    const raw: {
      date: string;
      entryNumber: string;
      sourceDocument: string;
      narration: string;
      debit: number;
      credit: number;
    }[] = [];

    journalEntries.forEach((entry) => {
      (entry.lines || []).forEach((line) => {
        if (line.accountCode === selectedAccount.accountCode) {
          raw.push({
            date: entry.date,
            entryNumber: entry.entryNumber,
            sourceDocument: entry.sourceDocument,
            narration: entry.narration,
            debit: Number(line.debit) || 0,
            credit: Number(line.credit) || 0,
          });
        }
      });
    });

    // Sort chronologically oldest -> newest so running balance flows accurately
    raw.sort((a, b) => a.date.localeCompare(b.date) || a.entryNumber.localeCompare(b.entryNumber));

    let running = 0;
    return raw.map((tx) => {
      running = isDrNature
        ? round2(running + tx.debit - tx.credit)
        : round2(running + tx.credit - tx.debit);
      return { ...tx, runningBalance: running };
    });
  }, [journalEntries, selectedAccount]);

  // Real-Time AR & AP Aging Schedule derived from actual unpaid invoices & received POs
  const agingData = useMemo(() => {
    const todayMs = Date.now();
    const bucketInit = () => ({ b0_15: 0, b16_30: 0, b31_60: 0, b60plus: 0, total: 0 });
    const ar = bucketInit();
    const ap = bucketInit();

    const arItems: {
      ref: string;
      party: string;
      date: string;
      days: number;
      amount: number;
      bucket: string;
    }[] = [];
    const apItems: {
      ref: string;
      party: string;
      date: string;
      days: number;
      amount: number;
      bucket: string;
    }[] = [];

    invoices.forEach((inv) => {
      if (isCreditNoteInvoice(inv)) return;
      const due = round2(inv.balanceDue ?? 0);
      if (due <= 0) return;
      const dt = (inv.date || inv.createdAt || new Date().toISOString()).slice(0, 10);
      const days = Math.max(0, Math.floor((todayMs - new Date(dt).getTime()) / 86400000));
      let bucket = '0-15 Days';
      if (days <= 15) ar.b0_15 = round2(ar.b0_15 + due);
      else if (days <= 30) {
        ar.b16_30 = round2(ar.b16_30 + due);
        bucket = '16-30 Days';
      } else if (days <= 60) {
        ar.b31_60 = round2(ar.b31_60 + due);
        bucket = '31-60 Days';
      } else {
        ar.b60plus = round2(ar.b60plus + due);
        bucket = '60+ Days';
      }
      ar.total = round2(ar.total + due);
      arItems.push({ ref: inv.invoiceNumber, party: inv.customerName, date: dt, days, amount: due, bucket });
    });

    purchaseOrders.forEach((po) => {
      if (!isPurchaseOrderItcEligible(po)) return;
      const amt = round2(po.totalAmount ?? 0);
      if (amt <= 0) return;
      const dt = (po.date || new Date().toISOString()).slice(0, 10);
      const days = Math.max(0, Math.floor((todayMs - new Date(dt).getTime()) / 86400000));
      let bucket = '0-15 Days';
      if (days <= 15) ap.b0_15 = round2(ap.b0_15 + amt);
      else if (days <= 30) {
        ap.b16_30 = round2(ap.b16_30 + amt);
        bucket = '16-30 Days';
      } else if (days <= 60) {
        ap.b31_60 = round2(ap.b31_60 + amt);
        bucket = '31-60 Days';
      } else {
        ap.b60plus = round2(ap.b60plus + amt);
        bucket = '60+ Days';
      }
      ap.total = round2(ap.total + amt);
      apItems.push({ ref: po.poNumber, party: po.supplierName, date: dt, days, amount: amt, bucket });
    });

    return { ar, ap, arItems, apItems };
  }, [invoices, purchaseOrders]);

  // GL Control Account figures for VAT reconciliation box
  const glOutputVatControl = glAccounts.find((a) => a.accountCode === '2020')?.currentBalance || 0;
  const glInputVatControl = glAccounts.find((a) => a.accountCode === '1250')?.currentBalance || 0;

  // Paginated slices for high-volume ledgers & registers (totals & CSVs still use full filtered datasets)
  const paginatedInvoices = useMemo(
    () => filteredInvoices.slice((salesPage - 1) * pageSize, salesPage * pageSize),
    [filteredInvoices, salesPage, pageSize]
  );
  const paginatedPurchases = useMemo(
    () => filteredPurchases.slice((purchasePage - 1) * pageSize, purchasePage * pageSize),
    [filteredPurchases, purchasePage, pageSize]
  );
  const paginatedJournalEntries = useMemo(
    () => filteredJournalEntries.slice((journalPage - 1) * pageSize, journalPage * pageSize),
    [filteredJournalEntries, journalPage, pageSize]
  );
  const paginatedLedgerTransactions = useMemo(
    () => ledgerTransactions.slice((ledgerPage - 1) * pageSize, ledgerPage * pageSize),
    [ledgerTransactions, ledgerPage, pageSize]
  );
  const paginatedArItems = useMemo(
    () => agingData.arItems.slice((arPage - 1) * pageSize, arPage * pageSize),
    [agingData.arItems, arPage, pageSize]
  );
  const ledgerTotals = useMemo(
    () =>
      ledgerTransactions.reduce(
        (acc, t) => ({
          debit: round2(acc.debit + t.debit),
          credit: round2(acc.credit + t.credit),
        }),
        { debit: 0, credit: 0 }
      ),
    [ledgerTransactions]
  );

  // CSV Exports
  const exportSalesBookCsv = () => {
    const headers = ['Date', 'Document #', 'Type', 'Buyer Name', 'Buyer PAN', 'Total Sales (NPR)', 'Exempt', 'Taxable Sales', '13% Output VAT', 'CBMS Ack'];
    const rows = filteredInvoices.map((inv) => {
      const taxable = inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0;
      const vat = inv.vatAmount ?? inv.totalVatAmount ?? 0;
      const grand = inv.grandTotal ?? round2(taxable + vat);
      const ack = inv.irdSyncDetails?.cbmsAckNumber || inv.irdCompliance?.irdAcknowledgementCode || 'PENDING';
      return [
        (inv.date || inv.createdAt || '').slice(0, 10),
        inv.invoiceNumber,
        inv.type || 'Tax Invoice',
        `"${inv.customerName.replace(/"/g, '""')}"`,
        inv.customerPan || 'Consumer',
        grand,
        0,
        taxable,
        vat,
        ack,
      ];
    });
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `IRD_Sales_Register_${filterMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPurchaseBookCsv = () => {
    const headers = [
      'Supplier Invoice Date',
      'Supplier Tax Bill #',
      'Linked Stock PO',
      'Supplier Name',
      'Supplier PAN',
      'Total Bill (NPR)',
      'Exempt',
      'Taxable Purchase',
      '13% Input VAT (ITC)',
      'ITC Eligibility',
    ];
    const rows = filteredPurchases.map((po) => {
      const eligible = isPurchaseOrderItcEligible(po);
      return [
        po.supplierInvoiceDate || po.date,
        po.billNumber || po.poNumber,
        po.linkedPoNumber || '',
        `"${po.supplierName.replace(/"/g, '""')}"`,
        po.supplierPanVat || '',
        po.totalAmount ?? 0,
        0,
        po.taxableAmount ?? po.subtotal ?? 0,
        eligible ? (po.vatTotal ?? 0) : 0,
        eligible ? 'Claimable Supplier Tax Bill' : 'Non-VAT Bill',
      ];
    });
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `IRD_Purchase_Register_${filterMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs: { id: AccountingTab; label: string; tag: string; icon: any }[] = [
    { id: 'cashier_daybook', label: 'Cashier Day Book', tag: 'Drawer', icon: Receipt },
    { id: 'financial_accounts', label: 'Cash & Bank Accounts', tag: 'Master', icon: Layers },
    { id: 'cash_book', label: 'Cash Book', tag: 'Cash', icon: BookOpen },
    { id: 'bank_book', label: 'Bank Book', tag: 'Bank', icon: BookOpen },
    { id: 'cash_bank_vouchers', label: 'Vouchers & Transfers', tag: 'CBV', icon: Receipt },
    { id: 'journal_entries', label: 'Journal Vouchers', tag: 'JV', icon: FileSpreadsheet },
    { id: 'gl_accounts', label: 'Chart of Accounts', tag: 'COA', icon: BookOpen },
    { id: 'account_ledger', label: 'Account Ledger', tag: 'GL', icon: Layers },
    { id: 'trial_balance', label: 'Trial Balance', tag: trialBalanceData.isBalanced ? 'Tallied' : 'Check', icon: CheckCircle2 },
    { id: 'ar_ap', label: 'AR & AP Aging', tag: 'Aging', icon: Layers },
    { id: 'bank_recon', label: 'Bank Reconciliation', tag: 'Recon', icon: ShieldCheck },
    { id: 'pnl', label: 'Profit & Loss', tag: 'P&L', icon: TrendingUp },
    { id: 'balance_sheet', label: 'Balance Sheet', tag: balanceSheetData.isBalanced ? 'Balanced' : 'Check', icon: FileSpreadsheet },
    { id: 'cash_flow', label: 'Cash Flow & Merged', tag: 'CF', icon: TrendingUp },
    { id: 'vat_sales', label: 'VAT Sales Book', tag: 'Sched 13', icon: FileCheck },
    { id: 'vat_sales_returns', label: 'Sales Return Register', tag: 'CN Book', icon: RotateCcw },
    { id: 'vat_purchases', label: 'VAT Purchase Book', tag: 'Sched 13', icon: Receipt },
    { id: 'vat_purchase_returns', label: 'Purchase Return Register', tag: 'DN Book', icon: BookOpen },
    {
      id: 'vat_180_day_ordinance',
      label: '180-Day VAT Rule (2083)',
      tag: vatOrdinanceSummary.disallowedCount > 0 ? `${vatOrdinanceSummary.disallowedCount} Due` : 'Ord 2083',
      icon: Scale,
    },
    { id: 'vat_return', label: 'VAT Return (VAT-01)', tag: 'Sched 10', icon: ShieldCheck },
  ];

  const activeTabLabel = tabs.find((t) => t.id === activeTab)?.label || 'Finance & Accounting';

  return (
    <div className="space-y-4">
      {/* Compact Sub-Tab Header & Actions */}
      {activeTab !== 'financial_accounts' && (
        <div className="bg-[#FFFFFF] px-4 py-3 rounded-xl border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-[#0F172A] tracking-tight">
              {activeTabLabel}
            </h2>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                trialBalanceData.isBalanced && balanceSheetData.isBalanced
                  ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                  : 'bg-red-50 text-[#DC2626] border-red-200'
              }`}
            >
              {trialBalanceData.isBalanced && balanceSheetData.isBalanced ? 'Balanced' : 'Check Balance'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                setPrintModalType(
                  activeTab === 'vat_purchases'
                    ? 'purchase'
                    : activeTab === 'vat_sales_returns'
                    ? 'sales_returns'
                    : activeTab === 'vat_purchase_returns'
                    ? 'purchase_returns'
                    : activeTab === 'vat_return' || activeTab === 'vat_180_day_ordinance'
                    ? 'vat_return'
                    : 'sales'
                );
                setIsPrintModalOpen(true);
              }}
              className="px-3 py-1.5 bg-white hover:bg-slate-50 text-[#0F172A] border border-[#CBD5E1] rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#2450e6]" />
              <span>Print IRD Registers</span>
            </button>

            {onAddJournalEntry && (
              <button
                onClick={() => setIsNewVoucherModalOpen(true)}
                className="px-3.5 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Post Journal Voucher</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* KPI Strip: Net Turnover, Net Output VAT, Claimable ITC, Net VAT Position */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0]">
          <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block">
            Net Taxable Sales
          </span>
          <div className="text-lg sm:text-xl font-bold text-[#0F172A] font-mono tabular-nums mt-1 truncate">
            {formatAccountingNPR(vatMetrics.netTaxableSales)}
          </div>
          <span className="text-[11px] text-[#64748B] block mt-0.5 truncate">
            Gross Incl. VAT: {formatAccountingNPR(vatMetrics.netGrossSales)}
          </span>
        </div>

        <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0]">
          <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block">
            Net Output VAT (13%)
          </span>
          <div className="text-lg sm:text-xl font-bold text-[#0284C7] font-mono tabular-nums mt-1 truncate">
            {formatAccountingNPR(vatMetrics.netOutputVat)}
          </div>
          <span className="text-[11px] text-[#64748B] block mt-0.5 truncate">
            {vatMetrics.creditNoteVat > 0
              ? `After ${formatAccountingNPR(vatMetrics.creditNoteVat)} CN reversal`
              : 'Schedule 13 Sales Register'}
          </span>
        </div>

        <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0]">
          <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block">
            Claimable ITC (13%)
          </span>
          <div className="text-lg sm:text-xl font-bold text-[#16A34A] font-mono tabular-nums mt-1 truncate">
            {formatAccountingNPR(vatMetrics.claimableInputVat)}
          </div>
          <span className="text-[11px] text-[#64748B] block mt-0.5 truncate">
            {unbilledStockPosCount > 0
              ? `${unbilledStockPosCount} unbilled stock PO(s) excluded`
              : 'Entered Supplier Bills Only'}
          </span>
        </div>

        <div className="bg-[#FFFFFF] p-4 rounded-xl border border-[#E2E8F0]">
          <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider block">
            {vatMetrics.netVatPayable > 0 ? 'Net VAT Payable (IRD)' : 'Excess ITC Carry-Forward'}
          </span>
          <div
            className={`text-lg sm:text-xl font-bold font-mono tabular-nums mt-1 truncate ${
              vatMetrics.netVatPayable > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
            }`}
          >
            {formatAccountingNPR(
              vatMetrics.netVatPayable > 0 ? vatMetrics.netVatPayable : vatMetrics.carryForwardItc
            )}
          </div>
          <span className="text-[11px] text-[#64748B] block mt-0.5">
            {vatMetrics.netVatPayable > 0 ? 'Sales VAT − Purchase VAT (Due 25th BS)' : 'Excess ITC carried to next cycle'}
          </span>
        </div>
      </div>

      {/* Electronic Invoice Procedure 2082 — 4 Statutory Registers & VAT Return Quick Bar */}
      {(activeTab === 'vat_sales' ||
        activeTab === 'vat_sales_returns' ||
        activeTab === 'vat_purchases' ||
        activeTab === 'vat_purchase_returns' ||
        activeTab === 'vat_180_day_ordinance' ||
        activeTab === 'vat_return') && (
        <div className="bg-[#FFFFFF] p-3 rounded-xl border border-[#E2E8F0] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              Electronic Invoice Procedure 2082 &mdash; 4 Mandatory IRD Registers &amp; Month-End Return
            </span>
            <span className="text-[11px] font-mono text-[#0F172A]">
              Month-End: <strong className="text-[#2450e6]">{formatAccountingNPR(vatMetrics.netOutputVat)}</strong> Sales VAT &minus;{' '}
              <strong className="text-[#16A34A]">{formatAccountingNPR(vatMetrics.claimableInputVat)}</strong> Purchase VAT ={' '}
              <strong className={vatMetrics.netVatPayable > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}>
                {vatMetrics.netVatPayable > 0
                  ? `${formatAccountingNPR(vatMetrics.netVatPayable)} Payable`
                  : `${formatAccountingNPR(vatMetrics.carryForwardItc)} Credit`}
              </strong>
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'vat_sales', label: '1. Sales Book (Auto)' },
                { id: 'vat_sales_returns', label: '2. Sales Return Register' },
                { id: 'vat_purchases', label: '3. Purchase Book (Entered Bills)' },
                { id: 'vat_purchase_returns', label: '4. Purchase Return Register' },
                {
                  id: 'vat_180_day_ordinance',
                  label:
                    vatOrdinanceSummary.disallowedCount > 0
                      ? `180-Day Rule (${vatOrdinanceSummary.disallowedCount} Due)`
                      : '180-Day Rule (2083)',
                },
                { id: 'vat_return', label: 'Month-End VAT Return (VAT-01)' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === item.id
                    ? 'bg-[#2450e6] text-white'
                    : 'bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Active Section Heading (Sub-tabs controlled from Sidebar) */}
      <div className="bg-[#FFFFFF] px-4 py-3 rounded-xl border border-[#E2E8F0]">
        <h3 className="text-base font-bold text-[#0F172A] tracking-tight">
          {tabs.find((tab) => tab.id === activeTab)?.label || 'Financial Accounting'}
        </h3>
      </div>

      {/* TAB 1: SCHEDULE 13 SALES BOOK */}
      {activeTab === 'vat_sales' && (
        <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#E2E8F0] gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A]">
                Schedule 13: Statutory Sales Register (Sales Book)
              </h3>
              <p className="text-xs text-[#64748B]">
                Builds itself automatically &mdash; every IRD Tax Invoice&apos;s date, number, customer PAN, taxable amount, and 13% Output VAT enters automatically (Electronic Invoice Procedure 2082 &bull; PAN: <strong className="font-mono text-[#0F172A]">{profile.panVatNumber}</strong>).
              </p>
            </div>
            <span className="px-2.5 py-1 bg-emerald-50 text-[#16A34A] text-[11px] font-semibold rounded-lg border border-emerald-200 flex items-center space-x-1 self-start">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Auto-Built &middot; IRD CBMS</span>
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search invoice #, credit note, buyer name, PAN, or vehicle reg..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSalesPage(1);
                }}
                className="w-full pl-9 pr-8 py-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
              />
              {searchQuery && (
                <button onClick={() => { setSearchQuery(''); setSalesPage(1); }} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B]">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="flex items-center space-x-2">
              <select
                value={filterMonth}
                onChange={(e) => {
                  setFilterMonth(e.target.value);
                  setSalesPage(1);
                  setPurchasePage(1);
                }}
                className="px-3 py-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs font-medium text-[#0F172A] outline-none"
              >
                <option value="All">All B.S. Months (FY {profile.fiscalYear})</option>
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatBsYearMonthLabel(m)}
                  </option>
                ))}
              </select>
              <button
                onClick={exportSalesBookCsv}
                className="px-3 py-2 bg-[#FFFFFF] hover:bg-[#F1F5F9] text-[#0F172A] rounded-lg text-xs font-semibold border border-[#E2E8F0] flex items-center space-x-1.5"
              >
                <Download className="w-3.5 h-3.5 text-[#64748B]" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[11px] font-semibold border-b border-[#E2E8F0]">
                  <th className="p-3">Date</th>
                  <th className="p-3">Document #</th>
                  <th className="p-3">Buyer Name</th>
                  <th className="p-3 text-center">Buyer PAN</th>
                  <th className="p-3 text-right">Total Sales</th>
                  <th className="p-3 text-right">Exempt</th>
                  <th className="p-3 text-right">Taxable Sales</th>
                  <th className="p-3 text-right">13% Output VAT</th>
                  <th className="p-3 text-center">CBMS Ack</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-[#64748B]">
                      No sales documents found for the selected filter.
                    </td>
                  </tr>
                ) : (
                  paginatedInvoices.map((inv) => {
                    const isCN = isCreditNoteInvoice(inv);
                    const taxable = Number(inv.taxableAmount ?? inv.totalTaxableAmount ?? inv.subTotal ?? 0);
                    const vat = Number(inv.vatAmount ?? inv.totalVatAmount ?? 0);
                    const grand = Number(inv.grandTotal ?? round2(taxable + vat));
                    const dateStr = (inv.date || inv.createdAt || '').slice(0, 10);
                    const ack =
                      inv.irdSyncDetails?.cbmsAckNumber ||
                      inv.irdCompliance?.irdAcknowledgementCode ||
                      (isInvoiceSyncedToCbms(inv) ? 'CBMS-SYNCED' : 'PENDING');

                    return (
                      <tr key={inv.id} className={`hover:bg-[#F8FAFC] ${isCN ? 'bg-red-50/30' : ''}`}>
                        <td className="p-3 font-mono text-[#64748B] whitespace-nowrap">{dateStr}</td>
                        <td className="p-3 whitespace-nowrap">
                          <span className={`font-mono font-bold ${isCN ? 'text-[#DC2626]' : 'text-[#0284C7]'}`}>
                            {inv.invoiceNumber}
                          </span>
                          {isCN && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-red-100 text-[#DC2626] text-[9px] font-bold">
                              CN
                            </span>
                          )}
                        </td>
                        <td className="p-3 font-semibold text-[#0F172A]">
                          {inv.customerName}
                          {inv.vehicleReg && (
                            <span className="block text-[10px] text-[#64748B] font-mono">{inv.vehicleReg}</span>
                          )}
                        </td>
                        <td className="p-3 text-center font-mono text-[#64748B]">
                          {inv.customerPan || 'Consumer'}
                        </td>
                        <td className={`p-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${isCN ? 'text-[#DC2626]' : 'text-[#0F172A]'}`}>
                          {formatAccountingNPR(grand)}
                        </td>
                        <td className="p-3 text-right font-mono text-[#64748B]">Rs. 0</td>
                        <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatAccountingNPR(taxable)}
                        </td>
                        <td className={`p-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${isCN ? 'text-[#DC2626]' : 'text-[#0284C7]'}`}>
                          {formatAccountingNPR(vat)}
                        </td>
                        <td className="p-3 text-center font-mono text-[10px] text-[#16A34A] font-semibold">
                          {ack}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="bg-[#F8FAFC] font-bold text-[#0F172A] border-t-2 border-[#CBD5E1]">
                  <td colSpan={4} className="p-3 text-right uppercase text-[11px]">
                    Filtered Net Total (NPR):
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums font-bold">
                    {formatAccountingNPR(visibleSalesTotals.grand)}
                  </td>
                  <td className="p-3 text-right font-mono">Rs. 0</td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatAccountingNPR(visibleSalesTotals.taxable)}
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums text-[#0284C7] font-bold">
                    {formatAccountingNPR(visibleSalesTotals.vat)}
                  </td>
                  <td className="p-3 text-center text-[10px] text-[#16A34A]">Schedule 13</td>
                </tr>
              </tfoot>
            </table>
            <PaginationBar
              totalItems={filteredInvoices.length}
              currentPage={salesPage}
              pageSize={pageSize}
              onPageChange={setSalesPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setSalesPage(1);
              }}
              itemLabel="sales invoices"
            />
          </div>
        </div>
      )}

      {/* TAB 2: SCHEDULE 13 PURCHASE BOOK */}
      {activeTab === 'vat_purchases' && (
        <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#E2E8F0] gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A]">
                Schedule 13: Statutory Purchase Register (Purchase Book)
              </h3>
              <p className="text-xs text-[#64748B]">
                Does <strong>not</strong> auto-build from Stock Purchase Orders. Enter your suppliers&apos; tax bills in <strong>Purchase &rarr; Purchase Bills</strong> so 13% VAT appears here as Input Tax Credit (Electronic Invoice Procedure 2082).
              </p>
            </div>
            <span className="px-2.5 py-1 bg-emerald-50 text-[#16A34A] text-[11px] font-semibold rounded-lg border border-emerald-200 self-start">
              Claimable ITC: {formatAccountingNPR(vatMetrics.claimableInputVat)}
            </span>
          </div>

          {unbilledStockPosCount > 0 && (
            <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <strong>{unbilledStockPosCount} operational Stock Purchase Order(s)</strong> are excluded from this IRD Purchase Book. Stock POs are non-IRD; enter the supplier&apos;s tax bill in <strong>Purchase &rarr; Purchase Bills</strong> to claim 13% Input VAT.
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search Supplier Tax Bill #, linked PO #, supplier name, or supplier PAN..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPurchasePage(1);
                }}
                className="w-full pl-9 pr-8 py-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
              />
            </div>
            <div className="flex items-center space-x-2">
              <select
                value={filterMonth}
                onChange={(e) => {
                  setFilterMonth(e.target.value);
                  setPurchasePage(1);
                  setSalesPage(1);
                }}
                className="px-3 py-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs font-medium text-[#0F172A] outline-none"
              >
                <option value="All">All B.S. Months (FY {profile.fiscalYear})</option>
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatBsYearMonthLabel(m)}
                  </option>
                ))}
              </select>
              <button
                onClick={exportPurchaseBookCsv}
                className="px-3 py-2 bg-[#FFFFFF] hover:bg-[#F1F5F9] text-[#0F172A] rounded-lg text-xs font-semibold border border-[#E2E8F0] flex items-center space-x-1.5"
              >
                <Download className="w-3.5 h-3.5 text-[#64748B]" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[11px] font-semibold border-b border-[#E2E8F0]">
                  <th className="p-3">Inv Date</th>
                  <th className="p-3">Supplier Tax Bill #</th>
                  <th className="p-3">Supplier Name</th>
                  <th className="p-3 text-center">Supplier PAN / VAT</th>
                  <th className="p-3 text-right">Total Amount</th>
                  <th className="p-3 text-right">Taxable Purchase</th>
                  <th className="p-3 text-right">13% Input VAT (ITC)</th>
                  <th className="p-3 text-center">ITC Status</th>
                  <th className="p-3 text-center">180-Day Rule (2083)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredPurchases.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-[#64748B]">
                      No Supplier Purchase Bills entered for this period. Enter your suppliers&apos; tax invoices under <strong>Purchase &rarr; Purchase Bills</strong> to claim 13% Input VAT credit.
                    </td>
                  </tr>
                ) : (
                  paginatedPurchases.map((po) => {
                    const eligible = isPurchaseOrderItcEligible(po);
                    const taxable = Number(po.taxableAmount ?? po.subtotal ?? 0);
                    const vat = Number(po.vatTotal ?? 0);
                    const grand = Number(po.totalAmount ?? round2(taxable + vat));
                    const assessment = vatOrdinanceSummary.byPoId[po.id];

                    return (
                      <tr key={po.id} className={`hover:bg-[#F8FAFC] ${!eligible ? 'opacity-70 bg-[#F8FAFC]/50' : ''}`}>
                        <td className="p-3 font-mono text-[#64748B] whitespace-nowrap">
                          {po.supplierInvoiceDate || po.date}
                        </td>
                        <td className="p-3 font-mono font-bold text-[#2450e6] whitespace-nowrap">
                          {po.billNumber || po.poNumber}
                          {po.linkedPoNumber && (
                            <span className="block text-[10px] font-normal text-[#64748B]">
                              Stock PO: {po.linkedPoNumber}
                            </span>
                          )}
                        </td>
                        <td className="p-3 font-semibold text-[#0F172A]">{po.supplierName}</td>
                        <td className="p-3 text-center font-mono text-[#64748B]">{po.supplierPanVat || '—'}</td>
                        <td className="p-3 text-right font-mono tabular-nums font-bold text-[#0F172A] whitespace-nowrap">
                          {formatAccountingNPR(grand)}
                        </td>
                        <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatAccountingNPR(taxable)}
                        </td>
                        <td className={`p-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${eligible ? 'text-[#16A34A]' : 'text-[#64748B] line-through'}`}>
                          {formatAccountingNPR(vat)}
                        </td>
                        <td className="p-3 text-center whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                              eligible
                                ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {eligible ? 'VAT Bill · ITC Claimable' : 'Non-VAT Bill'}
                          </span>
                        </td>
                        <td className="p-3 text-center whitespace-nowrap">
                          {!assessment ? (
                            <span className="text-[10px] text-[#64748B]">—</span>
                          ) : assessment.status === 'Disallowed - Add-Back Required' ? (
                            <button
                              type="button"
                              onClick={() => selectTab('vat_180_day_ordinance')}
                              className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
                            >
                              Add-Back {formatAccountingNPR(assessment.disallowedInputVat)}
                            </button>
                          ) : assessment.status === 'Protected by Written Agreement' ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              Agmt ({assessment.effectiveLimitDays}d)
                            </span>
                          ) : assessment.status === 'Expiring Soon' ? (
                            <button
                              type="button"
                              onClick={() => selectTab('vat_180_day_ordinance')}
                              className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200"
                            >
                              {assessment.daysRemaining}d left
                            </button>
                          ) : assessment.status === 'Paid Within Limit' ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700">
                              Paid &le;{assessment.effectiveLimitDays}d
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#EEF2FF] text-[#2450e6]">
                              {assessment.daysRemaining}d left
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="bg-[#F8FAFC] font-bold text-[#0F172A] border-t-2 border-[#CBD5E1]">
                  <td colSpan={4} className="p-3 text-right uppercase text-[11px]">
                    Claimable ITC Total (Entered Supplier Bills Only):
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatAccountingNPR(visiblePurchaseTotals.grand)}
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatAccountingNPR(visiblePurchaseTotals.taxable)}
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums text-[#16A34A]">
                    {formatAccountingNPR(visiblePurchaseTotals.vat)}
                  </td>
                  <td className="p-3 text-center text-[10px] text-[#16A34A]">Sec. 17 Verified</td>
                  <td className="p-3 text-center text-[10px] text-[#2450e6]">Ord. 2083</td>
                </tr>
              </tfoot>
            </table>
            <PaginationBar
              totalItems={filteredPurchases.length}
              currentPage={purchasePage}
              pageSize={pageSize}
              onPageChange={setPurchasePage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPurchasePage(1);
              }}
              itemLabel="supplier purchase bills"
            />
          </div>
        </div>
      )}

      {/* STATUTORY RETURN REGISTERS & 180-DAY VAT ORDINANCE (23 MANGSIR 2083) */}
      {(activeTab === 'vat_sales_returns' ||
        activeTab === 'vat_purchase_returns' ||
        activeTab === 'vat_180_day_ordinance') && (
        <VatStatutoryCompliancePanel
          mode={activeTab}
          profile={profile}
          filterMonth={filterMonth}
          availableMonths={availableMonths}
          onFilterMonthChange={setFilterMonth}
          invoices={invoices}
          manualSalesReturns={manualSalesReturns}
          purchaseOrders={purchaseOrders}
          purchaseReturns={purchaseReturns}
          supplierPayments={supplierPayments}
          paymentAllocations={paymentAllocations}
          glAccounts={glAccounts}
          ordinanceSummary={vatOrdinanceSummary}
          currentUserName={currentUserName}
          onUpdatePurchaseOrder={onUpdatePurchaseOrder}
          onAddJournalEntry={onAddJournalEntry}
          onAddGLAccount={onAddGLAccount}
          onVerifyAndSyncCbms={onVerifyAndSyncCbms}
          onOpenPrintModal={(view) => {
            setPrintModalType(view);
            setIsPrintModalOpen(true);
          }}
        />
      )}

      {/* TAB 3: SCHEDULE 10 MONTHLY VAT RETURN (VAT-01) */}
      {activeTab === 'vat_return' && (
        <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-5 sm:p-6 max-w-4xl space-y-5">
          <div className="border-b border-[#E2E8F0] pb-3 flex flex-wrap justify-between items-center gap-3">
            <div>
              <h3 className="text-base font-bold text-[#0F172A]">
                Schedule 10: Monthly Value Added Tax Return (Nepal IRD Form VAT-01)
              </h3>
              <p className="text-xs text-[#64748B]">
                Inland Revenue Department Self-Assessment Reconciliation • Tax Period:{' '}
                <strong>{filterMonth === 'All' ? `FY ${profile.fiscalYear} B.S. (All Months)` : formatBsYearMonthLabel(filterMonth)}</strong>
              </p>
            </div>
            <div className="flex items-center space-x-2">
              <select
                value={filterMonth}
                onChange={(e) => setFilterMonth(e.target.value)}
                className="px-3 py-1.5 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs font-medium text-[#0F172A]"
              >
                <option value="All">All B.S. Months (FY {profile.fiscalYear})</option>
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatBsYearMonthLabel(m)}
                  </option>
                ))}
              </select>
              <button
                onClick={() => {
                  setPrintModalType('vat_return');
                  setIsPrintModalOpen(true);
                }}
                className="px-3.5 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print A4 Return</span>
              </button>
            </div>
          </div>

          {/* Month-End Statutory Formula Banner */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE]">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#475569] block">
                1. Sales VAT (Net of Sales Returns)
              </span>
              <span className="text-lg font-bold font-mono tabular-nums text-[#2450e6]">
                {formatAccountingNPR(vatMetrics.netOutputVat)}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#475569] block">
                &minus; 2. Purchase VAT (Entered Bills &minus; Returns &minus; 180d)
              </span>
              <span className="text-lg font-bold font-mono tabular-nums text-[#16A34A]">
                {formatAccountingNPR(vatMetrics.claimableInputVat)}
              </span>
            </div>
            <div className="sm:border-l sm:border-[#C7D2FE] sm:pl-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#475569] block">
                = {vatMetrics.netVatPayable > 0 ? 'Net VAT You Pay (IRD)' : 'Excess ITC Carry-Forward'}
              </span>
              <span
                className={`text-lg font-bold font-mono tabular-nums ${
                  vatMetrics.netVatPayable > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                }`}
              >
                {formatAccountingNPR(
                  vatMetrics.netVatPayable > 0 ? vatMetrics.netVatPayable : vatMetrics.carryForwardItc
                )}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
            <div className="border border-[#E2E8F0] rounded-xl p-4 space-y-2.5 bg-[#F8FAFC]">
              <h4 className="font-bold text-[#2450e6] uppercase tracking-wider text-[11px] pb-1.5 border-b border-[#E2E8F0]">
                Section A: Sales &amp; Output VAT (13%) &mdash; Auto-Built
              </h4>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Gross Taxable Sales:</span>
                <span className="font-mono font-semibold tabular-nums">{formatAccountingNPR(vatMetrics.grossTaxableSales)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Less: Sales Return Register (Credit Notes):</span>
                <span className="font-mono font-semibold text-[#DC2626] tabular-nums">-{formatAccountingNPR(vatMetrics.creditNoteTaxable)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Net Taxable Sales Turnover:</span>
                <span className="font-mono font-bold tabular-nums">{formatAccountingNPR(vatMetrics.netTaxableSales)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E2E8F0] font-bold text-[#0284C7] text-sm">
                <span>Net Output VAT (13%):</span>
                <span className="font-mono tabular-nums">{formatAccountingNPR(vatMetrics.netOutputVat)}</span>
              </div>
            </div>

            <div className="border border-[#E2E8F0] rounded-xl p-4 space-y-2.5 bg-[#F8FAFC]">
              <h4 className="font-bold text-[#16A34A] uppercase tracking-wider text-[11px] pb-1.5 border-b border-[#E2E8F0]">
                Section B: Entered Supplier Purchase Bills &amp; ITC (13%)
              </h4>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Entered Supplier Tax Bills (Taxable):</span>
                <span className="font-mono font-bold tabular-nums">{formatAccountingNPR(vatMetrics.grossClaimableTaxablePurchases)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Less: Purchase Return Register (ITC Reversed):</span>
                <span className="font-mono font-semibold text-[#DC2626] tabular-nums">
                  -{formatAccountingNPR(vatMetrics.purchaseReturnVat)}
                </span>
              </div>
              <div className="flex justify-between items-center gap-2">
                <button
                  type="button"
                  onClick={() => selectTab('vat_180_day_ordinance')}
                  className="text-left text-[#64748B] hover:text-[#2450e6] underline decoration-dotted"
                >
                  Less: 180-Day Unpaid Supplier VAT Add-Back (Ord. {VAT_ORDINANCE_2083_BS_LABEL}):
                </button>
                <span className="font-mono font-semibold text-[#DC2626] tabular-nums">
                  -{formatAccountingNPR(vatMetrics.disallowed180DayVat)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Unbilled Stock Purchase Orders (Excluded):</span>
                <span className="font-mono text-[#64748B] tabular-nums">{formatAccountingNPR(vatMetrics.pendingTaxablePurchases)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E2E8F0] font-bold text-[#16A34A] text-sm">
                <span>Net Claimable ITC (13%):</span>
                <span className="font-mono tabular-nums">{formatAccountingNPR(vatMetrics.claimableInputVat)}</span>
              </div>
            </div>
          </div>

          <div className="p-5 rounded-xl bg-[#2450e6] text-white space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">Section C: Net VAT Payable to IRD</span>
              <span className="text-2xl font-bold font-mono tabular-nums text-[#0EA5E9]">
                {formatAccountingNPR(vatMetrics.netVatPayable)}
              </span>
            </div>
            {vatMetrics.carryForwardItc > 0 && (
              <div className="flex items-center justify-between text-xs text-emerald-300 pt-2 border-t border-white/10">
                <span>Excess Input Tax Credit Carry-Forward (Next Tax Period):</span>
                <span className="font-mono font-bold text-sm tabular-nums">
                  {formatAccountingNPR(vatMetrics.carryForwardItc)}
                </span>
              </div>
            )}
            <div className="text-[11px] text-sky-200 pt-2 border-t border-white/10 flex flex-wrap justify-between gap-2">
              <span>Filing &amp; Deposit Due Date: 25th of the following Bikram Sambat month.</span>
              <span className="font-mono">
                GL Control Balances — 2020 Output VAT: {formatAccountingNPR(glOutputVatControl)} | 1250 Input ITC: {formatAccountingNPR(glInputVatControl)}
              </span>
            </div>
          </div>

          {/* Bikram Sambat Monthly VAT Summary (Shrawan -> Ashadh) */}
          <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-[#0F172A]">
                  Bikram Sambat Monthly VAT Summary — FY {profile.fiscalYear} (Shrawan to Ashadh)
                </h4>
                <p className="text-[11px] text-[#64748B]">
                  Click any Bikram Sambat month to filter the Sales Book, Purchase Book, Return Registers, and VAT-01 figures above.
                </p>
              </div>
              {filterMonth !== 'All' && (
                <button
                  type="button"
                  onClick={() => setFilterMonth('All')}
                  className="text-[11px] font-semibold text-[#2450e6] hover:underline cursor-pointer"
                >
                  Show Full Fiscal Year
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[10px] font-semibold border-b border-[#E2E8F0]">
                    <th className="p-2.5">B.S. Month</th>
                    <th className="p-2.5 text-center">Bills</th>
                    <th className="p-2.5 text-right">Net Sales Taxable</th>
                    <th className="p-2.5 text-right">Output VAT (13%)</th>
                    <th className="p-2.5 text-right">Purchase Bills</th>
                    <th className="p-2.5 text-right">180d Add-Back</th>
                    <th className="p-2.5 text-right">Eligible Input VAT</th>
                    <th className="p-2.5 text-right">Net Payable / (ITC)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {bsMonthlyVatSummary.map((row) => {
                    const isSelected = filterMonth === row.key;
                    const hasActivity = row.billCount > 0 || row.purchaseCount > 0 || row.disallowed180 > 0;
                    return (
                      <tr
                        key={row.key}
                        onClick={() => setFilterMonth(isSelected ? 'All' : row.key)}
                        className={`cursor-pointer transition ${
                          isSelected
                            ? 'bg-[#EEF2FF] font-semibold'
                            : hasActivity
                              ? 'hover:bg-[#F8FAFC]'
                              : 'text-[#94A3B8] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <td className="p-2.5 whitespace-nowrap">
                          <span className="font-semibold text-[#0F172A]">{row.monthName}</span>{' '}
                          <span className="font-mono text-[10px] text-[#64748B]">({row.key})</span>
                        </td>
                        <td className="p-2.5 text-center font-mono">{row.billCount}</td>
                        <td className="p-2.5 text-right font-mono tabular-nums">{formatAccountingNPR(row.netTaxableSales)}</td>
                        <td className="p-2.5 text-right font-mono tabular-nums text-[#0284C7]">{formatAccountingNPR(row.netOutputVat)}</td>
                        <td className="p-2.5 text-right font-mono tabular-nums">{formatAccountingNPR(row.netPurchaseTaxable)}</td>
                        <td className="p-2.5 text-right font-mono tabular-nums text-[#DC2626]">
                          {row.disallowed180 > 0 ? `-${formatAccountingNPR(row.disallowed180)}` : '—'}
                        </td>
                        <td className="p-2.5 text-right font-mono tabular-nums text-[#16A34A]">{formatAccountingNPR(row.netInputVat)}</td>
                        <td
                          className={`p-2.5 text-right font-mono font-bold tabular-nums ${
                            row.netPayable > 0
                              ? 'text-[#DC2626]'
                              : row.netPayable < 0
                                ? 'text-[#16A34A]'
                                : 'text-[#64748B]'
                          }`}
                        >
                          {row.netPayable >= 0
                            ? formatAccountingNPR(row.netPayable)
                            : `(${formatAccountingNPR(Math.abs(row.netPayable))}) ITC`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: CHART OF ACCOUNTS */}
      {activeTab === 'gl_accounts' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search GL accounts by code, name, or classification..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
              />
            </div>
            <div className="flex items-center space-x-2">
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="px-3 py-2 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg text-xs font-medium text-[#0F172A]"
              >
                <option value="All">All Categories</option>
                <option value="Asset">Asset</option>
                <option value="Liability">Liability</option>
                <option value="Equity">Equity</option>
                <option value="Revenue">Revenue</option>
                <option value="Expense">Expense</option>
              </select>
              {onAddGLAccount && (
                <button
                  onClick={() => setIsNewAccountModalOpen(true)}
                  className="px-3.5 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Account</span>
                </button>
              )}
            </div>
          </div>

          <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[11px] font-semibold border-b border-[#E2E8F0]">
                    <th className="p-3.5">Code</th>
                    <th className="p-3.5">GL Account Name</th>
                    <th className="p-3.5">Category</th>
                    <th className="p-3.5">Sub-Category</th>
                    <th className="p-3.5 text-right">Debit (NPR)</th>
                    <th className="p-3.5 text-right">Credit (NPR)</th>
                    <th className="p-3.5 text-center">Ledger</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredGlAccounts.map((acc) => {
                    const isDrNature = acc.category === 'Asset' || acc.category === 'Expense';
                    const bal = round2(acc.currentBalance || 0);
                    const debitAmt = isDrNature ? (bal >= 0 ? bal : 0) : (bal < 0 ? Math.abs(bal) : 0);
                    const creditAmt = !isDrNature ? (bal >= 0 ? bal : 0) : (bal < 0 ? Math.abs(bal) : 0);

                    return (
                      <tr key={acc.accountCode} className="hover:bg-[#F8FAFC]">
                        <td className="p-3.5 font-mono font-bold text-[#0284C7]">{acc.accountCode}</td>
                        <td className="p-3.5 font-semibold text-[#0F172A]">{acc.accountName}</td>
                        <td className="p-3.5">
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#F1F5F9] text-[#2450e6] border border-[#E2E8F0]">
                            {acc.category}
                          </span>
                        </td>
                        <td className="p-3.5 text-[#64748B]">{acc.subCategory}</td>
                        <td className="p-3.5 text-right font-mono tabular-nums font-semibold text-[#0F172A]">
                          {debitAmt > 0 ? formatAccountingNPR(debitAmt) : '—'}
                        </td>
                        <td className="p-3.5 text-right font-mono tabular-nums font-semibold text-[#0F172A]">
                          {creditAmt > 0 ? formatAccountingNPR(creditAmt) : '—'}
                        </td>
                        <td className="p-3.5 text-center">
                          <button
                            onClick={() => {
                              setSelectedLedgerAccountCode(acc.accountCode);
                              selectTab('account_ledger');
                            }}
                            className="px-2.5 py-1 text-[11px] text-[#0284C7] hover:bg-sky-50 border border-sky-200 rounded-lg font-semibold"
                          >
                            Statement
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: JOURNAL VOUCHERS */}
      {activeTab === 'journal_entries' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search journal vouchers by voucher #, narration, account, or ref..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setJournalPage(1);
                }}
                className="w-full pl-9 pr-3 py-2 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
              />
            </div>
            {onAddJournalEntry && (
              <button
                onClick={() => setIsNewVoucherModalOpen(true)}
                className="px-4 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold flex items-center space-x-1.5 self-start"
              >
                <Plus className="w-4 h-4" />
                <span>New Journal Voucher</span>
              </button>
            )}
          </div>

          <div className="space-y-3">
            {paginatedJournalEntries.map((entry) => {
              const sumDr = round2(entry.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
              const sumCr = round2(entry.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0));
              const isEntryBalanced = Math.abs(sumDr - sumCr) < 0.05;

              return (
                <div key={entry.id} className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] overflow-hidden">
                  <div className="bg-[#F8FAFC] px-4 py-2.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[#0284C7]">{entry.entryNumber}</span>
                      <span className="text-[#CBD5E1]">|</span>
                      <span className="font-mono text-[#64748B]">{entry.date}</span>
                      <span className="text-[#CBD5E1]">|</span>
                      <span className="text-[#64748B]">
                        Ref: <strong className="font-mono text-[#0F172A]">{entry.sourceDocument}</strong>
                      </span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <span className="font-mono font-bold text-[#0F172A] tabular-nums">
                        {formatAccountingNPR(sumDr)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          isEntryBalanced
                            ? 'bg-emerald-50 text-[#16A34A] border border-emerald-200'
                            : 'bg-red-50 text-[#DC2626] border border-red-200'
                        }`}
                      >
                        {isEntryBalanced ? 'Balanced' : `Diff: ${formatAccountingNPR(Math.abs(sumDr - sumCr))}`}
                      </span>
                    </div>
                  </div>
                  <div className="px-4 py-2 bg-[#FFFFFF] text-[11px] text-[#64748B] border-b border-[#E2E8F0]">
                    {entry.narration}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="text-[#64748B] text-[11px] font-semibold border-b border-[#E2E8F0] bg-[#F8FAFC]/50">
                          <th className="p-2.5">GL Account</th>
                          <th className="p-2.5 text-right w-36">Debit (NPR)</th>
                          <th className="p-2.5 text-right w-36">Credit (NPR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {entry.lines.map((line, lIdx) => (
                          <tr key={lIdx}>
                            <td className="p-2.5">
                              <span className="font-mono font-bold text-[#2450e6] mr-2">{line.accountCode}</span>
                              <span className="text-[#0F172A]">{line.accountName}</span>
                            </td>
                            <td className="p-2.5 text-right font-mono tabular-nums font-semibold text-[#0F172A]">
                              {line.debit > 0 ? formatAccountingNPR(line.debit) : '—'}
                            </td>
                            <td className="p-2.5 text-right font-mono tabular-nums font-semibold text-[#0F172A]">
                              {line.credit > 0 ? formatAccountingNPR(line.credit) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] overflow-hidden">
            <PaginationBar
              totalItems={filteredJournalEntries.length}
              currentPage={journalPage}
              pageSize={pageSize}
              onPageChange={setJournalPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setJournalPage(1);
              }}
              itemLabel="journal vouchers"
            />
          </div>
        </div>
      )}

      {/* TAB 6: ACCOUNT LEDGER STATEMENT (WITH RUNNING BALANCE) */}
      {activeTab === 'account_ledger' && (
        <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-bold text-[#0F172A] uppercase">GL Account:</label>
              <select
                value={selectedLedgerAccountCode}
                onChange={(e) => {
                  setSelectedLedgerAccountCode(e.target.value);
                  setLedgerPage(1);
                }}
                className="px-3 py-2 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg text-xs font-semibold text-[#0F172A]"
              >
                {glAccounts.map((acc) => (
                  <option key={acc.accountCode} value={acc.accountCode}>
                    {acc.accountCode} - {acc.accountName} ({acc.category})
                  </option>
                ))}
              </select>
            </div>
            {selectedAccount && (
              <div className="text-xs flex items-center space-x-2">
                <span className="text-[#64748B]">Closing Balance:</span>
                <span className="font-mono font-bold text-sm text-[#2450e6] tabular-nums">
                  {formatAccountingNPR(selectedAccount.currentBalance)}{' '}
                  <span className="text-[10px] text-[#64748B]">
                    ({['Asset', 'Expense'].includes(selectedAccount.category) ? 'Dr' : 'Cr'})
                  </span>
                </span>
              </div>
            )}
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[11px] font-semibold border-b border-[#E2E8F0]">
                  <th className="p-3">Date</th>
                  <th className="p-3">Voucher #</th>
                  <th className="p-3">Ref</th>
                  <th className="p-3">Particulars</th>
                  <th className="p-3 text-right">Debit</th>
                  <th className="p-3 text-right">Credit</th>
                  <th className="p-3 text-right">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {ledgerTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-[#64748B]">
                      No journal entries posted for this account yet.
                    </td>
                  </tr>
                ) : (
                  paginatedLedgerTransactions.map((tx, idx) => (
                    <tr key={`${tx.entryNumber}-${idx}`} className="hover:bg-[#F8FAFC]">
                      <td className="p-3 font-mono text-[#64748B] whitespace-nowrap">{tx.date}</td>
                      <td className="p-3 font-mono font-bold text-[#0284C7] whitespace-nowrap">{tx.entryNumber}</td>
                      <td className="p-3 font-mono text-[#64748B] whitespace-nowrap">{tx.sourceDocument}</td>
                      <td className="p-3 text-[#0F172A]">{tx.narration}</td>
                      <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {tx.debit > 0 ? formatAccountingNPR(tx.debit) : '—'}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {tx.credit > 0 ? formatAccountingNPR(tx.credit) : '—'}
                      </td>
                      <td className="p-3 text-right font-mono tabular-nums font-bold text-[#2450e6] whitespace-nowrap">
                        {formatAccountingNPR(tx.runningBalance)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="bg-[#F8FAFC] font-bold text-[#0F172A] border-t-2 border-[#CBD5E1]">
                  <td colSpan={4} className="p-3 text-right uppercase text-[11px]">
                    Account Totals:
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatAccountingNPR(ledgerTotals.debit)}
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatAccountingNPR(ledgerTotals.credit)}
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums text-[#2450e6]">
                    {selectedAccount ? formatAccountingNPR(selectedAccount.currentBalance) : '—'}
                  </td>
                </tr>
              </tfoot>
            </table>
            <PaginationBar
              totalItems={ledgerTransactions.length}
              currentPage={ledgerPage}
              pageSize={pageSize}
              onPageChange={setLedgerPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setLedgerPage(1);
              }}
              itemLabel="ledger entries"
            />
          </div>
        </div>
      )}

      {/* TAB 7: TRIAL BALANCE */}
      {activeTab === 'trial_balance' && (
        <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-5 sm:p-6 max-w-4xl space-y-4">
          <div className="flex flex-wrap items-center justify-between pb-3 border-b border-[#E2E8F0] gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0F172A]">Trial Balance Statement</h3>
              <p className="text-xs text-[#64748B]">
                Double-Entry General Ledger Verification • FY {profile.fiscalYear} B.S.
              </p>
            </div>
            <span
              className={`px-3 py-1 text-xs font-bold rounded-lg border flex items-center space-x-1.5 ${
                trialBalanceData.isBalanced
                  ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                  : 'bg-red-50 text-[#DC2626] border-red-200'
              }`}
            >
              {trialBalanceData.isBalanced ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5" />
              )}
              <span>
                {trialBalanceData.isBalanced
                  ? 'Trial Balance Tallied (Diff: Rs. 0.00)'
                  : `Out of Balance by ${formatAccountingNPR(trialBalanceData.difference)}`}
              </span>
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAFC] text-[#64748B] uppercase text-[11px] font-semibold border-b border-[#E2E8F0]">
                  <th className="p-3">Code</th>
                  <th className="p-3">Account Particulars</th>
                  <th className="p-3">Category</th>
                  <th className="p-3 text-right w-40">Debit (NPR)</th>
                  <th className="p-3 text-right w-40">Credit (NPR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {trialBalanceData.rows.map((row) => (
                  <tr key={row.accountCode} className="hover:bg-[#F8FAFC]">
                    <td className="p-3 font-mono font-bold text-[#0284C7]">{row.accountCode}</td>
                    <td className="p-3 font-semibold text-[#0F172A]">{row.accountName}</td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#F1F5F9] text-[#64748B]">
                        {row.category}
                      </span>
                    </td>
                    <td className="p-3 text-right font-mono tabular-nums font-semibold text-[#0F172A]">
                      {row.debit > 0 ? formatAccountingNPR(row.debit) : '—'}
                    </td>
                    <td className="p-3 text-right font-mono tabular-nums font-semibold text-[#0F172A]">
                      {row.credit > 0 ? formatAccountingNPR(row.credit) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#F8FAFC] font-bold text-[#0F172A] border-t-2 border-[#2450e6]">
                  <td colSpan={3} className="p-3.5 text-right uppercase">
                    Grand Total (NPR):
                  </td>
                  <td className="p-3.5 text-right font-mono tabular-nums text-sm text-[#2450e6]">
                    {formatAccountingNPR(trialBalanceData.totalDebit, true)}
                  </td>
                  <td className="p-3.5 text-right font-mono tabular-nums text-sm text-[#2450e6]">
                    {formatAccountingNPR(trialBalanceData.totalCredit, true)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* TAB 8: PROFIT & LOSS STATEMENT (100% GL-DERIVED) */}
      {activeTab === 'pnl' && (
        <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-5 sm:p-6 max-w-4xl space-y-5">
          <div className="border-b border-[#E2E8F0] pb-3">
            <h3 className="text-base font-bold text-[#0F172A]">
              Statement of Profit &amp; Loss (Income Statement)
            </h3>
            <p className="text-xs text-[#64748B]">
              Derived directly from General Ledger Revenue (4xxx) &amp; Expense (5xxx/6xxx) accounts • FY {profile.fiscalYear} B.S.
            </p>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <h4 className="font-bold text-[#2450e6] uppercase tracking-wider text-[11px] mb-2">
                1. Operating Revenue (4xxx)
              </h4>
              <div className="space-y-2 bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0]">
                {pnlData.revenueAccounts.map((acc) => (
                  <div key={acc.accountCode} className="flex justify-between">
                    <span className="text-[#0F172A]">
                      <span className="font-mono text-[#64748B] mr-2">{acc.accountCode}</span>
                      {acc.accountName}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatAccountingNPR(acc.currentBalance)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between pt-2 border-t border-[#CBD5E1] font-bold text-[#0F172A] text-sm">
                  <span>Total Operating Revenue (Net of 13% VAT)</span>
                  <span className="font-mono tabular-nums">{formatAccountingNPR(pnlData.totalRevenue)}</span>
                </div>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-[#DC2626] uppercase tracking-wider text-[11px] mb-2">
                2. Direct Cost &amp; Cost of Goods Sold (5xxx)
              </h4>
              <div className="space-y-2 bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0]">
                {pnlData.directCostAccounts.map((acc) => (
                  <div key={acc.accountCode} className="flex justify-between">
                    <span className="text-[#0F172A]">
                      <span className="font-mono text-[#64748B] mr-2">{acc.accountCode}</span>
                      {acc.accountName}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatAccountingNPR(acc.currentBalance)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between pt-2 border-t border-[#CBD5E1] font-bold text-[#16A34A] text-sm">
                  <span>Gross Profit ({pnlData.grossMarginPct}% Margin)</span>
                  <span className="font-mono tabular-nums">{formatAccountingNPR(pnlData.grossProfit)}</span>
                </div>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-[#64748B] uppercase tracking-wider text-[11px] mb-2">
                3. Operating Expenses &amp; Overheads (6xxx)
              </h4>
              <div className="space-y-2 bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0]">
                {pnlData.overheadAccounts.map((acc) => (
                  <div key={acc.accountCode} className="flex justify-between">
                    <span className="text-[#0F172A]">
                      <span className="font-mono text-[#64748B] mr-2">{acc.accountCode}</span>
                      {acc.accountName}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatAccountingNPR(acc.currentBalance)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between pt-2 border-t border-[#CBD5E1] font-bold text-[#0F172A]">
                  <span>Total Operating Overheads</span>
                  <span className="font-mono tabular-nums">{formatAccountingNPR(pnlData.totalOverheads)}</span>
                </div>
              </div>
            </div>

            <div
              className={`p-4 rounded-xl border flex justify-between items-center font-bold text-sm sm:text-base ${
                pnlData.netProfit >= 0
                  ? 'bg-emerald-50 border-emerald-200 text-[#14532D]'
                  : 'bg-red-50 border-red-200 text-[#991B1B]'
              }`}
            >
              <span>Net Operating {pnlData.netProfit >= 0 ? 'Profit' : 'Loss'} Before Income Tax</span>
              <span className="font-mono text-lg tabular-nums">
                {formatAccountingNPR(pnlData.netProfit, true)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 9: BALANCE SHEET (100% GL-DERIVED & STRICTLY BALANCED) */}
      {activeTab === 'balance_sheet' && (
        <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-5 sm:p-6 max-w-4xl space-y-5">
          <div className="border-b border-[#E2E8F0] pb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0F172A]">
                Statement of Financial Position (Balance Sheet)
              </h3>
              <p className="text-xs text-[#64748B]">
                As of today • {profile.name} • Strictly reconciled with Trial Balance &amp; P&amp;L
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-lg text-xs font-bold border flex items-center space-x-1.5 ${
                balanceSheetData.isBalanced
                  ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                  : 'bg-red-50 text-[#DC2626] border-red-200'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {balanceSheetData.isBalanced
                  ? 'Assets = Liabilities + Equity (Balanced)'
                  : `Variance: ${formatAccountingNPR(balanceSheetData.difference)}`}
              </span>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            {/* ASSETS */}
            <div className="space-y-3">
              <h4 className="font-bold text-[#2450e6] text-sm border-b border-[#E2E8F0] pb-1.5">
                Assets (1xxx)
              </h4>
              <div className="space-y-2 bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0]">
                {balanceSheetData.assetAccounts.map((acc) => (
                  <div key={acc.accountCode} className="flex justify-between gap-2">
                    <span className="text-[#0F172A]">
                      <span className="font-mono text-[#64748B] mr-1.5">{acc.accountCode}</span>
                      {acc.accountName}
                    </span>
                    <span className="font-mono font-semibold tabular-nums whitespace-nowrap">
                      {formatAccountingNPR(acc.currentBalance)}
                    </span>
                  </div>
                ))}
                <div className="pt-2.5 border-t-2 border-[#2450e6] font-bold text-[#2450e6] flex justify-between text-sm">
                  <span>Total Assets</span>
                  <span className="font-mono tabular-nums">
                    {formatAccountingNPR(balanceSheetData.totalAssets, true)}
                  </span>
                </div>
              </div>
            </div>

            {/* LIABILITIES & EQUITY */}
            <div className="space-y-3">
              <h4 className="font-bold text-[#2450e6] text-sm border-b border-[#E2E8F0] pb-1.5">
                Liabilities &amp; Equity (2xxx / 3xxx)
              </h4>
              <div className="space-y-2 bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0]">
                <div className="text-[10px] font-bold uppercase text-[#64748B] tracking-wider">
                  Liabilities
                </div>
                {balanceSheetData.liabilityAccounts.map((acc) => (
                  <div key={acc.accountCode} className="flex justify-between gap-2">
                    <span className="text-[#0F172A]">
                      <span className="font-mono text-[#64748B] mr-1.5">{acc.accountCode}</span>
                      {acc.accountName}
                    </span>
                    <span className="font-mono font-semibold tabular-nums whitespace-nowrap">
                      {formatAccountingNPR(acc.currentBalance)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between font-semibold text-[#0F172A] pt-1 border-t border-[#E2E8F0]">
                  <span>Total Liabilities</span>
                  <span className="font-mono tabular-nums">{formatAccountingNPR(balanceSheetData.totalLiabilities)}</span>
                </div>

                <div className="text-[10px] font-bold uppercase text-[#64748B] tracking-wider pt-2">
                  Owner&apos;s Equity
                </div>
                {balanceSheetData.equityAccounts.map((acc) => (
                  <div key={acc.accountCode} className="flex justify-between gap-2">
                    <span className="text-[#0F172A]">
                      <span className="font-mono text-[#64748B] mr-1.5">{acc.accountCode}</span>
                      {acc.accountName}
                    </span>
                    <span className="font-mono font-semibold tabular-nums whitespace-nowrap">
                      {formatAccountingNPR(acc.currentBalance)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between gap-2">
                  <span className="text-[#0284C7] font-medium">Current Period Net Profit / (Loss)</span>
                  <span
                    className={`font-mono font-semibold tabular-nums whitespace-nowrap ${
                      balanceSheetData.currentPeriodProfit >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                    }`}
                  >
                    {formatAccountingNPR(balanceSheetData.currentPeriodProfit, true)}
                  </span>
                </div>

                <div className="pt-2.5 border-t-2 border-[#2450e6] font-bold text-[#2450e6] flex justify-between text-sm">
                  <span>Total Liabilities &amp; Equity</span>
                  <span className="font-mono tabular-nums">
                    {formatAccountingNPR(balanceSheetData.totalLiabilitiesAndEquity, true)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 10: REAL-TIME AR & AP AGING SCHEDULE */}
      {activeTab === 'ar_ap' && (
        <div className="space-y-5">
          {/* Accounts Receivable Aging */}
          <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A]">
                Accounts Receivable (Customer Debtors) Aging Schedule
              </h3>
              <p className="text-xs text-[#64748B]">
                Live aging computed from unpaid Tax Invoice issue dates.
              </p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200">
                <span className="text-[11px] font-semibold text-[#16A34A]">0 – 15 Days Current</span>
                <div className="text-lg font-bold text-[#0F172A] font-mono tabular-nums mt-1">
                  {formatAccountingNPR(agingData.ar.b0_15)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-sky-50 border border-sky-200">
                <span className="text-[11px] font-semibold text-[#0284C7]">16 – 30 Days</span>
                <div className="text-lg font-bold text-[#0F172A] font-mono tabular-nums mt-1">
                  {formatAccountingNPR(agingData.ar.b16_30)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200">
                <span className="text-[11px] font-semibold text-[#B45309]">31 – 60 Days</span>
                <div className="text-lg font-bold text-[#0F172A] font-mono tabular-nums mt-1">
                  {formatAccountingNPR(agingData.ar.b31_60)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200">
                <span className="text-[11px] font-semibold text-[#DC2626]">60+ Days Overdue</span>
                <div className="text-lg font-bold text-[#0F172A] font-mono tabular-nums mt-1">
                  {formatAccountingNPR(agingData.ar.b60plus)}
                </div>
              </div>
            </div>

            {agingData.arItems.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] text-[#64748B] font-semibold border-b border-[#E2E8F0]">
                      <th className="p-2.5">Invoice #</th>
                      <th className="p-2.5">Customer</th>
                      <th className="p-2.5">Issue Date</th>
                      <th className="p-2.5 text-center">Age (Days)</th>
                      <th className="p-2.5 text-right">Due Amount (NPR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {paginatedArItems.map((item, idx) => (
                      <tr key={`${item.ref}-${idx}`}>
                        <td className="p-2.5 font-mono font-bold text-[#0284C7]">{item.ref}</td>
                        <td className="p-2.5 font-medium text-[#0F172A]">{item.party}</td>
                        <td className="p-2.5 font-mono text-[#64748B]">{item.date}</td>
                        <td className="p-2.5 text-center font-mono">{item.days}d ({item.bucket})</td>
                        <td className="p-2.5 text-right font-mono font-bold text-[#DC2626] tabular-nums">
                          {formatAccountingNPR(item.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <PaginationBar
                  totalItems={agingData.arItems.length}
                  currentPage={arPage}
                  pageSize={pageSize}
                  onPageChange={setArPage}
                  onPageSizeChange={(size) => {
                    setPageSize(size);
                    setArPage(1);
                  }}
                  itemLabel="open receivables"
                />
              </div>
            )}
          </div>

          {/* Accounts Payable Aging */}
          <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A]">
                Accounts Payable (Spare Parts Vendors) Aging Schedule
              </h3>
              <p className="text-xs text-[#64748B]">
                Live vendor liabilities from Received / Billed Supplier Purchase Orders.
              </p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <span className="text-[11px] font-semibold text-[#64748B]">0 – 15 Days</span>
                <div className="text-lg font-bold text-[#0F172A] font-mono tabular-nums mt-1">
                  {formatAccountingNPR(agingData.ap.b0_15)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <span className="text-[11px] font-semibold text-[#64748B]">16 – 30 Days</span>
                <div className="text-lg font-bold text-[#0F172A] font-mono tabular-nums mt-1">
                  {formatAccountingNPR(agingData.ap.b16_30)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <span className="text-[11px] font-semibold text-[#64748B]">31 – 60 Days</span>
                <div className="text-lg font-bold text-[#0F172A] font-mono tabular-nums mt-1">
                  {formatAccountingNPR(agingData.ap.b31_60)}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <span className="text-[11px] font-semibold text-[#64748B]">60+ Days</span>
                <div className="text-lg font-bold text-[#0F172A] font-mono tabular-nums mt-1">
                  {formatAccountingNPR(agingData.ap.b60plus)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'cashier_daybook' && (
        <DaybookView
          invoices={invoices}
          cashierVouchers={cashierVouchers}
          financialAccounts={financialAccounts}
          manualSalesPayments={manualSalesPayments}
          supplierPayments={supplierPayments}
          expenses={expenses}
          cashierDayCloses={cashierDayCloses}
          isIrdMode={isIrdMode}
          profile={profile}
          userRole={userRole}
          currentUserName={currentUserName}
          onAddCashierVoucher={onAddCashierVoucher}
          onCloseCashierDay={onCloseCashierDay}
        />
      )}

      {activeTab === 'financial_accounts' && (
        <FinancialAccountsPanel
          financialAccounts={financialAccounts}
          glAccounts={glAccounts}
          canManage={canManageFinancialAccounts}
          canViewAccountNumber={canViewAccountNumber}
          onSaveAccount={
            onSaveFinancialAccount ||
            (() => ({ success: false, error: 'Account management handler not wired.' }))
          }
          onToggleActive={
            onToggleFinancialAccountActive ||
            (() => ({ success: false, error: 'Account toggle handler not wired.' }))
          }
          onDeleteAccount={onDeleteFinancialAccount}
        />
      )}

      {(activeTab === 'cash_bank_vouchers' ||
        activeTab === 'cash_bank_books' ||
        activeTab === 'cash_book' ||
        activeTab === 'bank_book' ||
        activeTab === 'bank_recon' ||
        activeTab === 'cash_flow') && (
        <FinancialAccountingExtrasPanel
          mode={activeTab}
          profile={profile}
          glAccounts={glAccounts}
          journalEntries={journalEntries}
          bankReconciliations={bankReconciliations}
          financialAccounts={financialAccounts}
          canViewAccountNumber={canViewAccountNumber}
          canManageFinancialAccounts={canManageFinancialAccounts}
          invoices={invoices}
          manualInvoices={manualInvoices}
          purchaseOrders={purchaseOrders}
          currentUserName={currentUserName}
          onAddJournalEntry={onAddJournalEntry}
          onAddGLAccount={onAddGLAccount}
          onSaveFinancialAccount={onSaveFinancialAccount}
          onUpsertBankRecon={onUpsertBankRecon}
        />
      )}

      {/* Print Modal */}
      {isPrintModalOpen && (
        <PrintIrdVatRegisterModal
          type={printModalType}
          invoices={monthScopedInvoices}
          purchaseOrders={monthScopedPurchases}
          purchaseReturns={monthScopedPurchaseReturns}
          manualSalesReturns={monthScopedManualSalesReturns}
          disallowed180DayVat={vatMetrics.disallowed180DayVat}
          profile={profile}
          filterMonth={filterMonth}
          onClose={() => setIsPrintModalOpen(false)}
        />
      )}

      {/* New Journal Voucher Modal */}
      {isNewVoucherModalOpen && onAddJournalEntry && (
        <CreateJournalVoucherModal
          glAccounts={glAccounts}
          existingEntriesCount={journalEntries.length}
          onSave={onAddJournalEntry}
          onClose={() => setIsNewVoucherModalOpen(false)}
        />
      )}

      {/* New GL Account Modal */}
      {isNewAccountModalOpen && onAddGLAccount && (
        <CreateGLAccountModal
          existingAccounts={glAccounts}
          onSave={onAddGLAccount}
          onClose={() => setIsNewAccountModalOpen(false)}
        />
      )}
    </div>
  );
};
