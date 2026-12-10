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
  ShoppingCart
} from 'lucide-react';
import { UserRole, WorkshopProfile, UserAccount } from '../types';
import { TenantInfo, hasTenantModule, isIrdBillingMode, TenantModuleKey } from '../services/apiClient';
import { BrandLogo } from './common/BrandLogo';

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
    { id: 'vat_purchases', label: 'VAT Purchase Register' },
    { id: 'vat_return', label: 'VAT Return Summary' },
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
  isCloudSynced = true,
  onOpenCloudModal
}) => {
  const [expandedModule, setExpandedModule] = useState<TabType | null>(() => {
    const normalized = activeTab === 'admin' ? 'admin_settings' : activeTab;
    return MODULE_SUBTABS[normalized]?.length ? normalized : null;
  });

  useEffect(() => {
    const normalized = activeTab === 'admin' ? 'admin_settings' : activeTab;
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

  const visibleItems = navItems.filter((item) => {
    if (!item.allowedRoles.includes(userRole)) return false;

    // Invoicing & IRD Tax is ONLY visible for IRD-integrated tenants
    if (item.id === 'billing') {
      return irdMode;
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

    // Purchase hub is enabled whenever Sales/Billing or Inventory is enabled
    if (item.id === 'purchase') {
      return (
        hasTenantModule(activeTenant, 'sales_billing') ||
        hasTenantModule(activeTenant, 'inventory')
      );
    }

    // Core modules (sales_billing, accounting, security_audit_vat, trade_reports, customers, inventory, warranty, analytics)
    // are available to BOTH Non-IRD and IRD-integrated tenants per their tenant module entitlement!
    return hasTenantModule(activeTenant, item.id as TenantModuleKey);
  });

  const groupOrder: Array<NavItemConfig['group']> = ['Operations', 'Finance & Controls', 'System'];
  const groupedItems = groupOrder
    .map((group) => ({
      group,
      items: visibleItems.filter((item) => item.group === group)
    }))
    .filter((section) => section.items.length > 0);

  const getBadgeStyle = (tone: NavItemConfig['badgeTone'], isActive: boolean) => {
    if (isActive) {
      return 'bg-white/20 text-white';
    }
    if (tone === 'danger') {
      return 'bg-red-50 text-[#DC2626] border border-red-200';
    }
    if (tone === 'amber') {
      return 'bg-amber-50 text-[#B45309] border border-amber-200';
    }
    return 'bg-[#EEF2FF] text-[#2450e6] border border-[#C7D2FE]';
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#FFFFFF] text-[#0F172A]">
      {/* Pure White Brand Header for Crisp Logo Visibility */}
      <div className="px-4 py-4 border-b border-[#E2E8F0] bg-[#FFFFFF]">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1 flex items-center">
            <BrandLogo size="md" className="h-10 sm:h-11 w-auto max-w-full" />
          </div>

          {onCloseMobile && (
            <button
              id="sidebar-btn-close-mobile"
              onClick={onCloseMobile}
              className="lg:hidden p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition self-start"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Fiscal Year & PAN/VAT Metadata Row */}
        <div className="mt-2.5 pt-2.5 border-t border-[#F1F5F9] text-[11px] text-[#64748B]">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate">
              FY <strong className="text-[#0F172A] font-mono tabular-nums">{profile?.fiscalYear || '2081/82'}</strong>
            </span>
            <span className="truncate">
              PAN <strong className="text-[#0F172A] font-mono tabular-nums">{profile?.panVatNumber || '609812453'}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* SAP / Salesforce Grouped ERP Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3.5 space-y-4 scrollbar-clean">
        {groupedItems.map((section) => (
          <div key={section.group} className="space-y-1">
            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              {section.group}
            </p>
            {section.items.map((item) => {
              const Icon = item.icon;
              const isActive =
                activeTab === item.id || (item.id === 'admin_settings' && activeTab === 'admin');
              const rawSubTabs = MODULE_SUBTABS[item.id] || [];
              const subTabs =
                item.id === 'sales_billing'
                  ? rawSubTabs.map((sub) =>
                      sub.id === 'manual_invoices' && irdMode
                        ? { id: 'tax_invoices', label: 'Sales Invoices (IRD)' }
                        : sub
                    )
                  : rawSubTabs;
              const hasSubTabs = subTabs.length > 0;
              const isExpanded = expandedModule === item.id;
              const currentSubTab = activeSubTabs[item.id] || (subTabs[0]?.id ?? '');

              return (
                <div key={item.id} className="space-y-0.5">
                  <div className="flex items-center gap-1">
                    <button
                      id={`sidebar-btn-${item.id}`}
                      type="button"
                      onClick={() => {
                        onTabChange(item.id);
                        setExpandedModule(hasSubTabs ? item.id : null);
                        if (onCloseMobile && !hasSubTabs) onCloseMobile();
                      }}
                      className={`flex-1 flex items-center justify-between px-3 py-2 rounded-lg text-[13px] transition-colors group text-left cursor-pointer ${
                        isActive
                          ? 'bg-[#2450e6] text-white font-semibold shadow-xs'
                          : 'text-[#334155] hover:text-[#0F172A] hover:bg-[#F1F5F9] font-medium'
                      }`}
                    >
                      <div className="flex items-center space-x-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 flex-shrink-0 ${
                            isActive ? 'text-white' : 'text-[#64748B] group-hover:text-[#2450e6]'
                          }`}
                        />
                        <span className="truncate leading-tight">{item.label}</span>
                      </div>

                      <div className="flex items-center space-x-1.5 flex-shrink-0 ml-2">
                        {typeof item.badge === 'number' && item.badge > 0 && (
                          <span
                            className={`text-[10px] min-w-[20px] h-5 px-1.5 flex items-center justify-center rounded font-mono tabular-nums font-semibold ${getBadgeStyle(
                              item.badgeTone,
                              isActive
                            )}`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </div>
                    </button>

                    {hasSubTabs && (
                      <button
                        type="button"
                        onClick={() => toggleModuleExpand(item.id)}
                        aria-label={`Toggle ${item.label} sub-tabs`}
                        className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                          isActive
                            ? 'text-[#2450e6] bg-[#EEF2FF] hover:bg-[#E0E7FF]'
                            : 'text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9]'
                        }`}
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>

                  {hasSubTabs && isExpanded && (
                    <div className="ml-3.5 pl-3 border-l-2 border-[#E2E8F0] py-1.5 space-y-1">
                      {subTabs.map((sub) => {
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
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13.5px] leading-snug text-left transition-colors cursor-pointer ${
                              isSubActive
                                ? 'bg-[#EEF2FF] text-[#2450e6] font-semibold'
                                : 'text-[#334155] hover:text-[#0F172A] hover:bg-[#F8FAFC] font-medium'
                            }`}
                          >
                            <span className="truncate flex items-center gap-2.5">
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  isSubActive ? 'bg-[#2450e6]' : 'bg-[#94A3B8]'
                                }`}
                              />
                              <span className="truncate">{sub.label}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Clean Light Footer for User Profile & Cloud Sync */}
      <div className="p-3 border-t border-[#E2E8F0] space-y-2 bg-[#F8FAFC]">
        {currentUser && (
          <div className="flex items-center justify-between p-2 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0]">
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#EEF2FF] text-[#2450e6] border border-[#C7D2FE] flex items-center justify-center font-semibold text-xs uppercase flex-shrink-0">
                {currentUser.name.slice(0, 2)}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate leading-tight text-[#0F172A]">
                  {currentUser.name}
                </p>
                <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                  {currentUser.role}
                </p>
              </div>
            </div>

            {onLogout && (
              <button
                id="sidebar-btn-logout"
                onClick={onLogout}
                className="p-1.5 text-[#64748B] hover:text-[#DC2626] hover:bg-red-50 rounded-md transition cursor-pointer"
                title="Log Out of System"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {onOpenCloudModal && (
          <button
            id="sidebar-btn-cloud-sync"
            onClick={onOpenCloudModal}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] text-[#475569] hover:text-[#0F172A] hover:bg-[#FFFFFF] border border-transparent hover:border-[#E2E8F0] transition cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <Cloud className={`w-3.5 h-3.5 ${isCloudSynced ? 'text-[#16A34A]' : 'text-[#F59E0B]'}`} />
              <span className="font-medium">{isCloudSynced ? 'Data Synced' : 'Sync Pending'}</span>
            </div>
            <span className="text-[11px] text-[#2450e6] font-semibold">Backup</span>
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
          className="fixed inset-0 bg-[#0F172A]/45 backdrop-blur-xs z-40 lg:hidden transition-opacity print:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        id="app-fixed-sidebar"
        className={`fixed top-0 left-0 bottom-0 z-40 w-64 xl:w-72 bg-[#FFFFFF] border-r border-[#E2E8F0] flex flex-col select-none transition-transform duration-200 ease-in-out print:hidden ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {renderSidebarContent()}
      </aside>
    </>
  );
};
