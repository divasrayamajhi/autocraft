import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Wrench,
  Package,
  ShieldCheck,
  Receipt,
  Users,
  FileSpreadsheet,
  BarChart3,
  Settings,
  X,
  Cloud,
  LogOut,
  ChevronRight,
  ChevronDown,
  Headphones,
  Briefcase,
  Lock,
  ShoppingCart,
  FileBarChart2,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  BadgeCheck,
  Building2,
  Landmark,
  Wallet,
  Scale,
  Factory,
  FileCheck2,
  FolderLock,
} from 'lucide-react';
import { UserRole, WorkshopProfile, UserAccount } from '../types';
import {
  TenantInfo,
  getEnabledReportCategories,
  hasTenantModule,
  isIrdBillingMode,
  TenantModuleKey,
} from '../services/apiClient';
import { BrandLogo, BRAND_FAVICON_SRC } from './common/BrandLogo';
import { canViewReport, resolveReportPermissions } from '../reports/permissions';
import { REPORT_REGISTRY } from '../reports/registry';

export type TabType =
  | 'dashboard'
  | 'jobcards'
  | 'inventory'
  | 'warranty'
  | 'billing'
  | 'sales_billing'
  | 'purchase'
  | 'customers'
  | 'accounting'
  | 'fixed_assets'
  | 'loans'
  | 'payroll'
  | 'tax_compliance'
  | 'manufacturing'
  | 'year_end_audit'
  | 'documents'
  | 'invoice_designer'
  | 'reports'
  | 'security_audit_vat'
  | 'trade_reports'
  | 'analytics'
  | 'support'
  | 'admin_settings'
  | 'admin';

export interface NavigationBadges {
  lowStockCount?: number;
  activeJobCardsCount?: number;
  pendingWarrantyCount?: number;
  unpaidInvoicesCount?: number;
  supportAlertsCount?: number;
}

export interface NavigationSubTabConfig {
  id: string;
  label: string;
}

export const MODULE_SUBTABS: Partial<Record<TabType, NavigationSubTabConfig[]>> = {
  jobcards: [
    { id: 'kanban', label: 'Kanban Board' },
    { id: 'list', label: 'List Register' },
    { id: 'appointments', label: 'Appointments' },
  ],
  customers: [
    { id: 'reminders', label: 'Service Reminders' },
    { id: 'profiles', label: 'Customer Profiles' },
    { id: 'sales_reports', label: 'LTV & Sales Reports' },
  ],
  inventory: [
    { id: 'master', label: 'Parts Master' },
    { id: 'suppliers', label: 'Suppliers' },
    { id: 'purchase_orders', label: 'Purchase Orders' },
    { id: 'replenishment', label: 'Replenishment' },
    { id: 'fms_abc', label: 'FMS / ABC' },
    { id: 'otc_sales', label: 'OTC Counter Sales' },
    { id: 'quotations', label: 'Quotations' },
    { id: 'substitutes', label: 'Substitutes' },
    { id: 'returns', label: 'Sales Returns' },
  ],
  warranty: [
    { id: 'claims', label: 'Warranty Claims' },
    { id: 'register', label: 'Warranty Register' },
    { id: 'oem_settlement', label: 'OEM Settlement' },
  ],
  billing: [
    { id: 'invoices', label: 'IRD Tax Invoices' },
    { id: 'cbms_logs', label: 'CBMS Sync & Error Logs' },
  ],
  sales_billing: [
    { id: 'estimates', label: 'Estimates & Quotations' },
    { id: 'manual_invoices', label: 'Manual Invoice Register' },
    { id: 'sales_register', label: 'Sales Register' },
    { id: 'challans', label: 'Orders & Delivery Challans' },
    { id: 'payments', label: 'Customer Payments & Advances' },
    { id: 'returns', label: 'Sales Returns / Credit Notes' },
    { id: 'customer_ledger', label: 'Customer Ledger' },
    { id: 'party_analysis', label: 'Areas, Agents & Price History' },
  ],
  purchase: [
    { id: 'suppliers', label: 'Suppliers' },
    { id: 'purchase_orders', label: 'Purchase Orders' },
    { id: 'purchase_bills', label: 'Purchase Bills' },
    { id: 'purchase_returns', label: 'Returns / Debit Notes' },
    { id: 'supplier_payments', label: 'Supplier Payments' },
    { id: 'expenses', label: 'Expenses' },
    { id: 'supplier_ledger', label: 'Supplier Ledger & AP Aging' },
  ],
  accounting: [
    { id: 'cashier_daybook', label: 'Cashier Day Book' },
    { id: 'financial_accounts', label: 'Cash & Bank Accounts' },
    { id: 'cash_book', label: 'Cash Book' },
    { id: 'bank_book', label: 'Bank Book' },
    { id: 'cash_bank_vouchers', label: 'Vouchers & Transfers' },
    { id: 'journal_entries', label: 'Journal Vouchers' },
    { id: 'gl_accounts', label: 'Chart of Accounts' },
    { id: 'account_ledger', label: 'Account & General Ledger' },
    { id: 'trial_balance', label: 'Trial Balance' },
    { id: 'ar_ap', label: 'AR / AP & Aging' },
    { id: 'bank_recon', label: 'Bank Reconciliation' },
    { id: 'pnl', label: 'Profit & Loss' },
    { id: 'balance_sheet', label: 'Balance Sheet' },
    { id: 'cash_flow', label: 'Cash Flow & Merged Report' },
    { id: 'vat_sales', label: 'VAT Sales Register' },
    { id: 'vat_sales_returns', label: 'Sales Return Register' },
    { id: 'vat_purchases', label: 'VAT Purchase Register' },
    { id: 'vat_purchase_returns', label: 'Purchase Return Register' },
    { id: 'vat_180_day_ordinance', label: '180-Day VAT Rule (2083)' },
    { id: 'vat_return', label: 'VAT Return Summary' },
  ],
  fixed_assets: [
    { id: 'register', label: 'Register' },
    { id: 'depreciation', label: 'Depreciation' },
    { id: 'tax_depreciation', label: 'Tax Depreciation (Annex 5)' },
  ],
  loans: [
    { id: 'loans_list', label: 'Loans' },
    { id: 'year_end_interest', label: 'Year-end interest' },
  ],
  payroll: [
    { id: 'run', label: 'Monthly Payroll Run' },
    { id: 'staff', label: 'Staff Master' },
    { id: 'history', label: 'Payroll History & Payslips' },
    { id: 'slabs', label: 'Salary Tax Slabs (FY)' },
  ],
  tax_compliance: [
    { id: 'tds', label: 'TDS Ledger & ETDS' },
    { id: 'excise', label: 'Excise Duty (Sch. 13)' },
    { id: 'advance_tax', label: 'Advance Income Tax' },
  ],
  manufacturing: [
    { id: 'production', label: 'BOMs & Production Runs' },
    { id: 'batches', label: 'Batches, Expiry & Recall' },
    { id: 'serials', label: 'Serial / IMEI & Warranty' },
    { id: 'barcodes', label: 'Barcode Label Studio' },
  ],
  year_end_audit: [
    { id: 'vat_filing', label: 'VAT Filing & Period Locks' },
    { id: 'annex13_tax', label: 'Annex 13 & Income Tax' },
    { id: 'nfrs_audit', label: 'NFRS Audit Pack & Checks' },
    { id: 'opening_balances', label: 'Opening Balances' },
  ],
  documents: [
    { id: 'vault', label: 'Document Vault' },
    { id: 'backups', label: 'Auto-Backups & Restore' },
  ],
  reports: [
    { id: 'finance', label: 'Finance & Accounting' },
    { id: 'sales', label: 'Sales' },
    { id: 'purchase', label: 'Purchase' },
    { id: 'inventory', label: 'Stock (Inventory)' },
    { id: 'service', label: 'Service (Customer)' },
  ],
  security_audit_vat: [
    { id: 'rbac', label: 'Role-Based User Rights' },
    { id: 'locks', label: 'Voucher & Auditor Locks' },
    { id: 'backups', label: 'Encrypted Backups' },
    { id: 'audit_trail', label: 'Entry Logs & Audit Trail' },
    { id: 'vat_statutory', label: 'VAT Registers & Statutory' },
  ],
  trade_reports: [
    { id: 'pdc', label: 'Post-Dated Cheques' },
    { id: 'pos_custom', label: 'POS & Customised Billing' },
    { id: 'sales_marketing', label: 'Sales & Marketing Reports' },
    { id: 'lc_import', label: 'LC & Import Costing' },
    { id: 'order_monitoring', label: 'Real-Time Orders' },
    { id: 'exports', label: 'Word / Excel / HTML Exports' },
  ],
  analytics: [
    { id: 'overview', label: 'Executive Overview' },
    { id: 'revenue', label: 'Revenue & Billing' },
    { id: 'operations', label: 'Bay & Operations' },
    { id: 'technicians', label: 'Technicians' },
    { id: 'inventory', label: 'Inventory KPIs' },
    { id: 'claims', label: 'Warranty & Claims' },
  ],
  support: [
    { id: 'tickets', label: 'Tickets & Live Chat' },
    { id: 'remote_diagnostics', label: 'Remote Diagnostics' },
    { id: 'appointments', label: 'Support Appointments' },
  ],
  admin_settings: [
    { id: 'staff', label: 'Staff & Roles (RBAC)' },
    { id: 'services', label: 'Labor Price Book' },
    { id: 'bays', label: 'Workshop Bays & Lifts' },
    { id: 'technicians', label: 'Technician Master' },
    { id: 'profile', label: 'Workshop Profile' },
    { id: 'invoice_designer', label: 'Invoice Designer' },
  ],
};

export interface NavigationProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  activeSubTabs?: Partial<Record<TabType, string>>;
  onSelectSubTab?: (tab: TabType, subTab: string) => void;
  userRole: UserRole;
  activeTenant?: TenantInfo | null;
  badges?: NavigationBadges;
  profile?: WorkshopProfile;
  currentUser?: UserAccount;
  users?: UserAccount[];
  onSwitchUser?: (userId: string) => void;
  onLogout?: () => void;
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  isCloudSynced?: boolean;
  onOpenCloudModal?: () => void;
}

interface NavItemConfig {
  id: TabType;
  label: string;
  group: 'Operations' | 'Finance & Controls' | 'System';
  icon: React.FC<{ className?: string }>;
  allowedRoles: UserRole[];
  badge?: number;
  badgeTone?: 'primary' | 'amber' | 'danger';
}

export const Navigation: React.FC<NavigationProps> = ({
  activeTab,
  onTabChange,
  activeSubTabs = {},
  onSelectSubTab,
  userRole,
  activeTenant,
  badges,
  profile,
  currentUser,
  onLogout,
  isMobileOpen = false,
  onCloseMobile,
  isCollapsed = false,
  onToggleCollapse,
  isCloudSynced = true,
  onOpenCloudModal
}) => {
  const [navSearch, setNavSearch] = useState('');
  const [expandedModule, setExpandedModule] = useState<TabType | null>(() => {
    const normalized =
      activeTab === 'admin' || activeTab === 'invoice_designer' ? 'admin_settings' : activeTab;
    return MODULE_SUBTABS[normalized]?.length ? normalized : null;
  });

  useEffect(() => {
    const normalized =
      activeTab === 'admin' || activeTab === 'invoice_designer' ? 'admin_settings' : activeTab;
    setExpandedModule(MODULE_SUBTABS[normalized]?.length ? normalized : null);
  }, [activeTab]);

  const toggleModuleExpand = (tabId: TabType) => {
    setExpandedModule((prev) => (prev === tabId ? null : tabId));
  };

  const {
    lowStockCount,
    activeJobCardsCount,
    pendingWarrantyCount,
    unpaidInvoicesCount,
    supportAlertsCount
  } = badges || {};

  const navItems: NavItemConfig[] = [
    {
      id: 'dashboard',
      label: 'Workshop Pulse',
      group: 'Operations',
      icon: LayoutDashboard,
      allowedRoles: ['Admin', 'Service Advisor', 'Technician', 'Inventory Manager', 'Cashier']
    },
    {
      id: 'jobcards',
      label: 'Job Cards & Bays',
      group: 'Operations',
      icon: Wrench,
      allowedRoles: ['Admin', 'Service Advisor', 'Technician'],
      badge: activeJobCardsCount,
      badgeTone: 'primary'
    },
    {
      id: 'customers',
      label: 'Customer Garages',
      group: 'Operations',
      icon: Users,
      allowedRoles: ['Admin', 'Service Advisor', 'Cashier']
    },
    {
      id: 'inventory',
      label: 'Spare Parts Master',
      group: 'Operations',
      icon: Package,
      allowedRoles: ['Admin', 'Inventory Manager'],
      badge: lowStockCount,
      badgeTone: 'amber'
    },
    {
      id: 'warranty',
      label: 'Warranty & Claims',
      group: 'Operations',
      icon: ShieldCheck,
      allowedRoles: ['Admin', 'Service Advisor', 'Inventory Manager'],
      badge: pendingWarrantyCount,
      badgeTone: 'primary'
    },
    {
      id: 'sales_billing',
      label: 'Sales & Billing',
      group: 'Finance & Controls',
      icon: Receipt,
      allowedRoles: ['Admin', 'Service Advisor', 'Cashier', 'Inventory Manager'],
      badge: unpaidInvoicesCount,
      badgeTone: 'amber'
    },
    {
      id: 'purchase',
      label: 'Purchase',
      group: 'Finance & Controls',
      icon: ShoppingCart,
      allowedRoles: ['Admin', 'Inventory Manager', 'Cashier']
    },
    {
      id: 'accounting',
      label: 'Finance & Accounting',
      group: 'Finance & Controls',
      icon: FileSpreadsheet,
      allowedRoles: ['Admin', 'Cashier']
    },
    {
      id: 'fixed_assets',
      label: 'Fixed Assets',
      group: 'Finance & Controls',
      icon: Building2,
      allowedRoles: ['Admin', 'Cashier', 'Inventory Manager']
    },
    {
      id: 'loans',
      label: 'Loans',
      group: 'Finance & Controls',
      icon: Landmark,
      allowedRoles: ['Admin', 'Cashier']
    },
    {
      id: 'payroll',
      label: 'Payroll & Salary TDS',
      group: 'Finance & Controls',
      icon: Wallet,
      allowedRoles: ['Admin', 'Cashier']
    },
    {
      id: 'tax_compliance',
      label: 'TDS, Excise & Adv. Tax',
      group: 'Finance & Controls',
      icon: Scale,
      allowedRoles: ['Admin', 'Cashier']
    },
    {
      id: 'manufacturing',
      label: 'Mfg, Batches & Serials',
      group: 'Operations',
      icon: Factory,
      allowedRoles: ['Admin', 'Inventory Manager', 'Service Advisor']
    },
    {
      id: 'year_end_audit',
      label: 'Year-End & NFRS Audit',
      group: 'Finance & Controls',
      icon: FileCheck2,
      allowedRoles: ['Admin', 'Cashier']
    },
    {
      id: 'documents',
      label: 'Documents & Backups',
      group: 'System',
      icon: FolderLock,
      allowedRoles: ['Admin', 'Cashier', 'Inventory Manager', 'Service Advisor']
    },
    {
      id: 'reports',
      label: 'Reports',
      group: 'Finance & Controls',
      icon: FileBarChart2,
      allowedRoles: ['Admin', 'Service Advisor', 'Technician', 'Inventory Manager', 'Cashier']
    },
    {
      id: 'security_audit_vat',
      label: 'Security, Audit & VAT',
      group: 'Finance & Controls',
      icon: Lock,
      allowedRoles: ['Admin', 'Cashier']
    },
    {
      id: 'trade_reports',
      label: 'Trade & Reports',
      group: 'Finance & Controls',
      icon: Briefcase,
      allowedRoles: ['Admin', 'Service Advisor', 'Cashier', 'Inventory Manager']
    },
    {
      id: 'billing',
      label: 'Invoicing & IRD Tax',
      group: 'Finance & Controls',
      icon: Receipt,
      allowedRoles: ['Admin', 'Cashier'],
      badge: unpaidInvoicesCount,
      badgeTone: 'danger'
    },
    {
      id: 'analytics',
      label: 'BI & Performance',
      group: 'Finance & Controls',
      icon: BarChart3,
      allowedRoles: ['Admin', 'Service Advisor', 'Technician', 'Inventory Manager', 'Cashier']
    },
    {
      id: 'support',
      label: 'Support & Help Desk',
      group: 'System',
      icon: Headphones,
      allowedRoles: ['Admin', 'Service Advisor', 'Technician', 'Inventory Manager', 'Cashier'],
      badge: supportAlertsCount,
      badgeTone: 'primary'
    },
    {
      id: 'admin_settings',
      label: 'Master Settings',
      group: 'System',
      icon: Settings,
      allowedRoles: ['Admin', 'Service Advisor', 'Technician', 'Inventory Manager', 'Cashier']
    }
  ];

  const irdMode = isIrdBillingMode(activeTenant);
  const enabledReportCategorySet = new Set(getEnabledReportCategories(activeTenant));
  const reportPermissions = resolveReportPermissions({ user: currentUser, role: userRole });
  const permittedReportCategories = new Set(
    REPORT_REGISTRY.filter(
      (r) =>
        r.coverageStatus !== 'blocked' &&
        enabledReportCategorySet.has(r.category) &&
        canViewReport(reportPermissions, r)
    ).map((r) => r.category)
  );

  const hasAnyFinanceModule =
    irdMode ||
    hasTenantModule(activeTenant, 'sales_billing') ||
    hasTenantModule(activeTenant, 'accounting') ||
    hasTenantModule(activeTenant, 'fixed_assets') ||
    hasTenantModule(activeTenant, 'loans') ||
    hasTenantModule(activeTenant, 'payroll') ||
    hasTenantModule(activeTenant, 'tax_compliance') ||
    hasTenantModule(activeTenant, 'year_end_audit') ||
    hasTenantModule(activeTenant, 'security_audit_vat') ||
    hasTenantModule(activeTenant, 'trade_reports') ||
    hasTenantModule(activeTenant, 'analytics');

  const visibleItems = navItems
    .map((item) =>
      item.id === 'reports' && !hasAnyFinanceModule
        ? { ...item, group: 'Operations' as const }
        : item
    )
    .filter((item) => {
      if (!item.allowedRoles.includes(userRole)) return false;

      // Invoicing & IRD Tax is ONLY visible for IRD-integrated tenants
      if (item.id === 'billing') {
        return irdMode;
      }

      if (item.id === 'reports') {
        return permittedReportCategories.size > 0;
      }

      if (
        item.id === 'dashboard' ||
        item.id === 'jobcards' ||
        item.id === 'support' ||
        item.id === 'admin_settings' ||
        item.id === 'admin'
      ) {
        return true;
      }

      // Purchase finance hub requires Sales & Purchase (`sales_billing`) to be active
      if (item.id === 'purchase') {
        return hasTenantModule(activeTenant, 'sales_billing');
      }

      // Core & optional modules (sales_billing, accounting, fixed_assets, loans, security_audit_vat, trade_reports, customers, inventory, warranty, analytics)
      // are available to BOTH Non-IRD and IRD-integrated tenants strictly per their tenant module entitlement.
      return hasTenantModule(activeTenant, item.id as TenantModuleKey);
    });

  const trimmedSearch = navSearch.trim().toLowerCase();

  const getSubTabsForItem = (itemId: TabType): NavigationSubTabConfig[] => {
    const rawSubTabs = MODULE_SUBTABS[itemId] || [];
    const resolved =
      itemId === 'sales_billing'
        ? rawSubTabs.map((sub) =>
            sub.id === 'manual_invoices' && irdMode
              ? { id: 'tax_invoices', label: 'Sales Invoices (IRD)' }
              : sub
          )
        : itemId === 'reports'
          ? rawSubTabs.filter((sub) =>
              permittedReportCategories.has(
                sub.id as 'finance' | 'sales' | 'purchase' | 'inventory' | 'service'
              )
            )
          : itemId === 'admin_settings'
            ? rawSubTabs.filter((sub) =>
                sub.id === 'invoice_designer'
                  ? hasTenantModule(activeTenant, 'invoice_designer')
                  : true
              )
            : rawSubTabs;
    if (!trimmedSearch) return resolved;
    return resolved.filter((s) => s.label.toLowerCase().includes(trimmedSearch));
  };

  const searchFilteredItems = trimmedSearch
    ? visibleItems.filter((item) => {
        if (item.label.toLowerCase().includes(trimmedSearch)) return true;
        return getSubTabsForItem(item.id).length > 0;
      })
    : visibleItems;

  const groupLabels: Record<NavItemConfig['group'], string> = {
    Operations: 'Main',
    'Finance & Controls': 'Finance & Insights',
    System: 'System',
  };

  const groupOrder: Array<NavItemConfig['group']> = ['Operations', 'Finance & Controls', 'System'];
  const groupedItems = groupOrder
    .map((group) => ({
      group,
      label: groupLabels[group],
      items: searchFilteredItems.filter((item) => item.group === group),
    }))
    .filter((section) => section.items.length > 0);

  const getBadgeStyle = (tone: NavItemConfig['badgeTone']) => {
    if (tone === 'danger' || tone === 'amber') {
      return 'bg-[#EF4444] text-white';
    }
    return 'bg-[#EEF2FF] text-[#2450e6] border border-[#C7D2FE]';
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#FAFAFB] text-[#111827]">
      {/* Clean Brand Lockup + Top-Docked Collapse Control */}
      <div className={`relative px-4 py-3.5 border-b border-[#ECEEF2] bg-[#FAFAFB] ${isCollapsed ? 'lg:px-2.5' : ''}`}>
        <div className="flex items-center justify-between gap-2 min-h-[38px]">
          <div className={`min-w-0 flex items-center gap-2.5 ${isCollapsed ? 'lg:justify-center lg:w-full' : 'flex-1'}`}>
            {isCollapsed ? (
              <div
                className="hidden lg:flex w-9 h-9 rounded-xl bg-white border border-[#E8EBF0] shadow-[0_1px_2px_rgba(16,24,40,0.06)] items-center justify-center overflow-hidden p-0.5 shrink-0"
                title="AutoCraft Pro"
              >
                <img
                  src={BRAND_FAVICON_SRC}
                  alt="AutoCraft Pro"
                  className="w-full h-full object-cover rounded-lg select-none"
                  draggable={false}
                />
              </div>
            ) : null}
            <div className={isCollapsed ? 'lg:hidden' : 'min-w-0'}>
              <BrandLogo size="sm" className="h-8 sm:h-9 w-auto max-w-[165px]" />
            </div>
          </div>

          {onCloseMobile && (
            <button
              id="sidebar-btn-close-mobile"
              onClick={onCloseMobile}
              className="lg:hidden p-1.5 rounded-lg text-[#6B7280] hover:text-[#111827] hover:bg-[#ECEEF2] transition self-start"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Consistent Top-Edge Sidebar Collapse / Expand Toggle (Never at Bottom) */}
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden lg:inline-flex items-center justify-center w-6 h-6 rounded-md bg-white border border-[#E5E7EB] text-[#6B7280] hover:text-[#2450e6] hover:border-[#A5B4FC] shadow-[0_1px_3px_rgba(16,24,40,0.08)] transition absolute top-5 -right-3 z-50 cursor-pointer"
            title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {isCollapsed ? (
              <PanelLeftOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" />
            )}
          </button>
        )}

        {/* Live Quick Search Input (Reference Image 2) */}
        <div className={`mt-3 ${isCollapsed ? 'lg:hidden' : ''}`}>
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={navSearch}
              onChange={(e) => setNavSearch(e.target.value)}
              placeholder="Search menu..."
              className="w-full h-9 pl-8 pr-10 rounded-lg bg-white border border-[#E5E7EB] text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 transition"
            />
            {navSearch ? (
              <button
                type="button"
                onClick={() => setNavSearch('')}
                className="absolute right-2.5 text-[#9CA3AF] hover:text-[#374151] cursor-pointer"
                aria-label="Clear menu search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-[#F3F4F6] border border-[#E5E7EB] text-[10px] font-mono text-[#6B7280] absolute right-2 pointer-events-none">
                /
              </kbd>
            )}
          </div>
        </div>
      </div>

      {/* Grouped Minimal SaaS Navigation (Reference Image 1 & 2) */}
      <nav className={`flex-1 overflow-y-auto py-3.5 space-y-5 scrollbar-clean ${isCollapsed ? 'lg:px-2 px-3' : 'px-3'}`}>
        {groupedItems.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-[#6B7280]">
            No matching modules found.
          </div>
        ) : (
          groupedItems.map((section) => (
            <div key={section.group} className="space-y-1">
              <p
                className={`px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9CA3AF] ${
                  isCollapsed ? 'lg:hidden' : ''
                }`}
              >
                {section.label}
              </p>
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive =
                  activeTab === item.id || (item.id === 'admin_settings' && activeTab === 'admin');
                const subTabs = getSubTabsForItem(item.id);
                const fullSubTabs = MODULE_SUBTABS[item.id] || [];
                const hasSubTabs = fullSubTabs.length > 0 && (item.id !== 'reports' || subTabs.length > 0);
                const isExpanded =
                  !isCollapsed &&
                  (Boolean(trimmedSearch && subTabs.length > 0) || expandedModule === item.id);
                const currentSubTab = activeSubTabs[item.id] || (subTabs[0]?.id ?? '');

                return (
                  <div key={item.id} className="relative space-y-0.5">
                    {/* Sleek 3px Left Active Accent Indicator (Reference Image 2) */}
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute -left-3 top-2 bottom-2 w-[3px] rounded-r-full bg-[#2450e6]"
                      />
                    )}

                    <div className="flex items-center gap-0.5">
                      <button
                        id={`sidebar-btn-${item.id}`}
                        type="button"
                        title={isCollapsed ? item.label : undefined}
                        onClick={() => {
                          onTabChange(item.id);
                          if (!isCollapsed) {
                            setExpandedModule(hasSubTabs ? item.id : null);
                          }
                          if (onCloseMobile && !hasSubTabs) onCloseMobile();
                        }}
                        className={`flex-1 flex items-center ${
                          isCollapsed ? 'lg:justify-center lg:px-2' : 'justify-between px-2.5'
                        } py-2.5 lg:py-2 rounded-lg text-[13px] transition-all group text-left cursor-pointer ${
                          isActive
                            ? 'bg-[#FFFFFF] text-[#111827] font-semibold border border-[#E6E8EE] shadow-[0_1px_2px_rgba(16,24,40,0.05)]'
                            : 'text-[#4B5563] hover:text-[#111827] hover:bg-white/75 border border-transparent font-medium'
                        }`}
                      >
                        <div className={`flex items-center min-w-0 ${isCollapsed ? 'lg:justify-center' : 'space-x-2.5'}`}>
                          <Icon
                            className={`w-[17px] h-[17px] flex-shrink-0 transition-colors ${
                              isActive
                                ? 'text-[#2450e6]'
                                : 'text-[#6B7280] group-hover:text-[#111827]'
                            }`}
                          />
                          <span className={`truncate leading-tight ${isCollapsed ? 'lg:hidden' : ''}`}>
                            {item.label}
                          </span>
                        </div>

                        <div
                          className={`flex items-center space-x-1.5 flex-shrink-0 ml-2 ${
                            isCollapsed ? 'lg:hidden' : ''
                          }`}
                        >
                          {typeof item.badge === 'number' && item.badge > 0 && (
                            <span
                              className={`text-[10px] min-w-[19px] h-[19px] px-1.5 flex items-center justify-center rounded-full font-mono tabular-nums font-semibold ${getBadgeStyle(
                                item.badgeTone
                              )}`}
                            >
                              {item.badge}
                            </span>
                          )}
                          {hasSubTabs && !isCollapsed && (
                            <span
                              role="button"
                              tabIndex={-1}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleModuleExpand(item.id);
                              }}
                              aria-label={`Toggle ${item.label} sub-tabs`}
                              className="p-0.5 rounded text-[#9CA3AF] hover:text-[#111827] transition"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </span>
                          )}
                        </div>
                      </button>
                    </div>

                    {hasSubTabs && isExpanded && (
                      <div className="ml-4 pl-3 border-l border-[#E5E7EB] py-1 space-y-0.5">
                        {(trimmedSearch ? subTabs : getSubTabsForItem(item.id)).map((sub) => {
                          const isSubActive = isActive && currentSubTab === sub.id;
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => {
                                setExpandedModule(item.id);
                                if (onSelectSubTab) {
                                  onSelectSubTab(item.id, sub.id);
                                } else {
                                  onTabChange(item.id);
                                }
                                if (onCloseMobile) onCloseMobile();
                              }}
                              className={`w-full flex items-center justify-between px-2.5 py-2 lg:py-1.5 rounded-lg text-[12.5px] leading-snug text-left transition-colors cursor-pointer ${
                                isSubActive
                                  ? 'bg-[#EEF2FF] text-[#2450e6] font-semibold'
                                  : 'text-[#6B7280] hover:text-[#111827] hover:bg-white/80 font-medium'
                              }`}
                            >
                              <span className="truncate">{sub.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))
        )}
      </nav>

      {/* Pinned Clean User Profile & Sync Footer (Reference Image 1 & 2) */}
      <div className={`p-3 border-t border-[#ECEEF2] bg-[#FAFAFB] space-y-2 ${isCollapsed ? 'lg:px-2' : ''}`}>
        {onOpenCloudModal && !isCollapsed && (
          <button
            id="sidebar-btn-cloud-sync"
            onClick={onOpenCloudModal}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] text-[#4B5563] hover:text-[#111827] hover:bg-white border border-transparent hover:border-[#E8EBF0] transition cursor-pointer"
          >
            <div className="flex items-center space-x-2 min-w-0">
              <Cloud className={`w-3.5 h-3.5 shrink-0 ${isCloudSynced ? 'text-[#16A34A]' : 'text-[#F97316]'}`} />
              <span className="font-medium truncate">
                FY <span className="font-mono tabular-nums">{profile?.fiscalYear || '2081/82'}</span> · {isCloudSynced ? 'Synced' : 'Pending'}
              </span>
            </div>
            <span className="text-[11px] text-[#2450e6] font-semibold shrink-0">Backup</span>
          </button>
        )}

        {currentUser && (
          <div
            className={`flex items-center ${
              isCollapsed ? 'lg:justify-center lg:p-1.5' : 'justify-between p-2'
            } rounded-xl bg-white border border-[#E8EBF0] shadow-[0_1px_2px_rgba(16,24,40,0.03)]`}
          >
            <div className={`flex items-center min-w-0 ${isCollapsed ? 'lg:justify-center' : 'space-x-2.5'}`}>
              <div className="relative w-8 h-8 rounded-full bg-gradient-to-br from-[#2450e6] to-[#8B74F9] text-white flex items-center justify-center font-bold text-[11px] uppercase flex-shrink-0">
                {currentUser.name
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)}
              </div>
              <div className={`min-w-0 ${isCollapsed ? 'lg:hidden' : ''}`}>
                <div className="flex items-center gap-1">
                  <p className="text-xs font-semibold truncate leading-tight text-[#111827]">
                    {currentUser.name}
                  </p>
                  <BadgeCheck className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
                </div>
                <p className="text-[11px] text-[#6B7280] truncate mt-0.5">
                  {currentUser.role}
                </p>
              </div>
            </div>

            {onLogout && !isCollapsed && (
              <button
                id="sidebar-btn-logout"
                onClick={onLogout}
                className="p-1.5 text-[#6B7280] hover:text-[#EF4444] hover:bg-rose-50 rounded-lg transition cursor-pointer shrink-0"
                title="Log Out of System"
                aria-label="Log Out of System"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {onLogout && isCollapsed && (
          <button
            id="sidebar-btn-logout-collapsed"
            type="button"
            onClick={onLogout}
            className="hidden lg:flex w-full items-center justify-center py-2 rounded-lg text-[#6B7280] hover:text-[#EF4444] hover:bg-rose-50 transition cursor-pointer"
            title="Log Out of System"
            aria-label="Log Out of System"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {isMobileOpen && (
        <div
          id="sidebar-mobile-backdrop"
          className="fixed inset-0 bg-[#111827]/40 backdrop-blur-[1px] z-40 lg:hidden transition-opacity print:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        id="app-fixed-sidebar"
        className={`fixed top-0 left-0 bottom-0 z-40 ${
          isCollapsed ? 'w-64 lg:w-[76px]' : 'w-64 xl:w-[264px]'
        } bg-[#FAFAFB] border-r border-[#ECEEF2] flex flex-col select-none transition-all duration-200 ease-in-out print:hidden ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {renderSidebarContent()}
      </aside>
    </>
  );
};
