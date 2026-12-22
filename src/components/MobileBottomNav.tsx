import React from 'react';
import {
  LayoutDashboard,
  Wrench,
  Receipt,
  ShoppingCart,
  Menu,
} from 'lucide-react';
import type { TabType } from './Navigation';
import type { UserRole } from '../types';
import { TenantInfo, hasTenantModule, isIrdBillingMode } from '../services/apiClient';

interface MobileBottomNavProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
  onOpenMenu: () => void;
  userRole: UserRole;
  activeTenant?: TenantInfo | null;
  activeJobCardsCount?: number;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  onTabChange,
  onOpenMenu,
  userRole,
  activeTenant,
  activeJobCardsCount = 0,
}) => {
  const irdMode = isIrdBillingMode(activeTenant);
  const canBilling =
    hasTenantModule(activeTenant, 'sales_billing') &&
    (['Admin', 'Service Advisor', 'Cashier', 'Inventory Manager'] as UserRole[]).includes(userRole);
  const canPurchase =
    hasTenantModule(activeTenant, 'sales_billing') &&
    (['Admin', 'Inventory Manager', 'Cashier'] as UserRole[]).includes(userRole);
  const canJobs = (['Admin', 'Service Advisor', 'Technician'] as UserRole[]).includes(userRole);

  const billingTab: TabType = irdMode ? 'billing' : 'sales_billing';
  const isBillingActive = activeTab === 'billing' || activeTab === 'sales_billing';

  const items: Array<{
    key: string;
    label: string;
    icon: React.FC<{ className?: string }>;
    isActive: boolean;
    badge?: number;
    onClick: () => void;
  }> = [
    {
      key: 'dashboard',
      label: 'Home',
      icon: LayoutDashboard,
      isActive: activeTab === 'dashboard',
      onClick: () => onTabChange('dashboard'),
    },
    ...(canJobs
      ? [
          {
            key: 'jobcards',
            label: 'Jobs',
            icon: Wrench,
            isActive: activeTab === 'jobcards',
            badge: activeJobCardsCount > 0 ? activeJobCardsCount : undefined,
            onClick: () => onTabChange('jobcards'),
          },
        ]
      : []),
    ...(canBilling
      ? [
          {
            key: 'billing',
            label: 'Billing',
            icon: Receipt,
            isActive: isBillingActive,
            onClick: () => onTabChange(billingTab),
          },
        ]
      : []),
    ...(canPurchase
      ? [
          {
            key: 'purchase',
            label: 'Purchase',
            icon: ShoppingCart,
            isActive: activeTab === 'purchase',
            onClick: () => onTabChange('purchase'),
          },
        ]
      : []),
    {
      key: 'more',
      label: 'More',
      icon: Menu,
      isActive:
        activeTab === 'fixed_assets' ||
        activeTab === 'loans' ||
        activeTab === 'payroll' ||
        activeTab === 'tax_compliance' ||
        activeTab === 'manufacturing' ||
        activeTab === 'year_end_audit' ||
        activeTab === 'documents' ||
        activeTab === 'invoice_designer' ||
        activeTab === 'accounting' ||
        activeTab === 'inventory' ||
        activeTab === 'reports' ||
        activeTab === 'customers' ||
        activeTab === 'warranty' ||
        activeTab === 'admin_settings',
      onClick: onOpenMenu,
    },
  ];

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#FFFFFF]/95 backdrop-blur-md border-t border-[#E8EBF0] shadow-[0_-4px_16px_rgba(16,24,40,0.06)] print:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div
        className="grid items-stretch h-[58px]"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={item.onClick}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 transition-colors cursor-pointer ${
                item.isActive ? 'text-[#2450e6]' : 'text-[#6B7280] active:text-[#111827]'
              }`}
            >
              {item.isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] rounded-b-full bg-[#2450e6]"
                />
              )}
              <div className="relative">
                <Icon className="w-[19px] h-[19px]" />
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#2450e6] text-white text-[9px] font-bold font-mono flex items-center justify-center">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </div>
              <span className={`text-[10.5px] leading-tight truncate ${item.isActive ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
