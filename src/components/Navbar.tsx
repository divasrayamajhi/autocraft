import React, { useState } from 'react';
import {
  RefreshCw,
  ChevronRight,
  LogOut,
  Menu,
  X,
  Bell,
  Calendar,
  MessageSquare,
  Send,
  CheckCheck,
  Keyboard,
  Plus,
} from 'lucide-react';
import { ReadyNotificationLog, UserAccount, WorkshopProfile } from '../types';
import { TenantInfo } from '../services/apiClient';
import { BrandLogo } from './common/BrandLogo';
import { adToBs, formatAdDateReadable, getTodayAd } from '../utils/nepaliDate';
import { useEscapeKey } from '../hooks/useKeyboardShortcuts';

interface NavbarProps {
  profile: WorkshopProfile;
  activeTenant?: TenantInfo | null;
  currentUser: UserAccount;
  users?: UserAccount[];
  readyNotifications?: ReadyNotificationLog[];
  onMarkNotificationsRead?: () => void;
  onSwitchUser?: (userId: string) => void;
  onLogout: () => void;
  isCloudSynced: boolean;
  lastSyncTime: string;
  onOpenCloudModal: () => void;
  onOpenShortcuts?: () => void;
  onOpenProfileModal?: () => void;
  onToggleMobileMenu?: () => void;
  isMobileMenuOpen?: boolean;
  activeTab?: string;
  activeSubTabLabel?: string;
  onNewIntake?: () => void;
}

const TAB_TITLES: Record<string, string> = {
  dashboard: 'Overview Dashboard',
  jobcards: 'Job Cards & Bays',
  customers: 'Customer Garages',
  inventory: 'Spare Parts Master',
  warranty: 'Warranty & Claims',
  billing: 'Invoicing & IRD Tax',
  sales_billing: 'Sales & Billing',
  purchase: 'Purchase',
  accounting: 'Finance & Accounting',
  fixed_assets: 'Fixed Assets',
  loans: 'Loans',
  payroll: 'Payroll & Salary TDS',
  tax_compliance: 'TDS, Excise & Advance Tax',
  manufacturing: 'Manufacturing, Batches & Serials',
  year_end_audit: 'Year-End Filing & NFRS Audit',
  documents: 'Documents Vault & Auto-Backups',
  invoice_designer: 'Invoice Designer (60 Layouts)',
  reports: 'Reports',
  security_audit_vat: 'Security, Audit & VAT',
  trade_reports: 'Trade & Reports',
  analytics: 'BI & Performance',
  support: 'Support & Help Desk',
  admin_settings: 'Master Settings',
  admin: 'Master Settings',
};

export const Navbar: React.FC<NavbarProps> = ({
  profile,
  currentUser,
  readyNotifications = [],
  onMarkNotificationsRead,
  onLogout,
  isCloudSynced,
  onOpenCloudModal,
  onOpenShortcuts,
  onToggleMobileMenu,
  isMobileMenuOpen = false,
  activeTab = 'dashboard',
  activeSubTabLabel,
  onNewIntake,
}) => {
  const [isNotifOpen, setIsNotifOpen] = useState(false);

  useEscapeKey(isNotifOpen, () => setIsNotifOpen(false));

  const pageTitle = TAB_TITLES[activeTab] || profile.name;
  const todayAd = getTodayAd();
  const todayBs = adToBs(todayAd);
  const unreadCount = readyNotifications.filter((n) => !n.isRead).length;

  return (
    <header className="sticky top-0 z-20 bg-[#FFFFFF]/95 backdrop-blur-md border-b border-[#ECEEF2] print:hidden">
      <div className="px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
        {/* Left: Mobile Drawer Trigger + Crisp Page Title & Contextual Breadcrumb */}
        <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
          {onToggleMobileMenu && (
            <button
              onClick={onToggleMobileMenu}
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#111827] hover:bg-[#F8F9FB] transition border border-[#E5E7EB] shrink-0"
              aria-label="Toggle navigation drawer"
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          )}

          <BrandLogo size="xs" className="hidden xs:inline-flex lg:hidden" />

          <div className="min-w-0">
            <h1 className="text-[14px] sm:text-[17px] font-bold text-[#111827] tracking-tight truncate leading-snug">
              {activeTab === 'dashboard' ? pageTitle : activeSubTabLabel || pageTitle}
            </h1>
            <div className="hidden sm:flex items-center space-x-1.5 text-[11.5px] text-[#6B7280] mt-0.5">
              <span className="truncate max-w-[180px]">{profile.name}</span>
              <ChevronRight className="w-3 h-3 text-[#9CA3AF] shrink-0" />
              <span className={activeSubTabLabel ? 'text-[#6B7280]' : 'font-medium text-[#111827]'}>
                {pageTitle}
              </span>
              {activeSubTabLabel && activeTab !== 'dashboard' && (
                <>
                  <ChevronRight className="w-3 h-3 text-[#9CA3AF] shrink-0" />
                  <span className="font-medium text-[#111827] truncate">{activeSubTabLabel}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Clean Single-Row Utility Controls (Reference Image 2) */}
        <div className="flex items-center space-x-2 flex-shrink-0">
          {/* Date Readout (Unboxed Typographic Style) */}
          <div
            className="hidden xl:flex items-center space-x-1.5 px-2.5 py-1.5 text-xs text-[#4B5563]"
            title={`Nepal B.S.: ${todayBs.fullLabel} | Gregorian A.D.: ${formatAdDateReadable(todayAd)}`}
          >
            <Calendar className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
            <span className="font-medium text-[#111827] font-mono tabular-nums whitespace-nowrap">
              {formatAdDateReadable(todayAd)}
            </span>
            <span className="text-[#D1D5DB]">·</span>
            <span className="text-[#6B7280] font-mono tabular-nums whitespace-nowrap">
              {todayBs.fullLabel} BS
            </span>
          </div>

          {/* Alerts Dropdown Button (Reference Image 2) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setIsNotifOpen((prev) => !prev);
                if (!isNotifOpen && unreadCount > 0 && onMarkNotificationsRead) {
                  onMarkNotificationsRead();
                }
              }}
              className="relative h-9 px-3 flex items-center justify-center space-x-1.5 rounded-lg text-xs font-medium bg-white text-[#374151] hover:text-[#111827] hover:bg-[#F8F9FB] border border-[#E5E7EB] transition whitespace-nowrap shrink-0 cursor-pointer"
              title="Vehicle Ready & Service Alerts"
              aria-label="Vehicle Ready Alerts"
            >
              <Bell className="w-3.5 h-3.5 text-[#6B7280]" />
              <span className="hidden sm:inline">Alerts</span>
              {unreadCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold flex items-center justify-center font-mono tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {isNotifOpen && (
              <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 bg-[#FFFFFF] rounded-2xl shadow-xl border border-[#E8EBF0] z-50 overflow-hidden">
                <div className="px-4 py-3.5 bg-[#2450e6] text-white flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-semibold">Vehicle Ready &amp; Owner Alerts</h4>
                    <p className="text-[11px] text-white/80">
                      Automatic notifications when vehicles are ready for pickup
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsNotifOpen(false)}
                    className="p-1 text-white/80 hover:text-white rounded cursor-pointer"
                    aria-label="Close alerts"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-[#F1F3F7]">
                  {readyNotifications.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#6B7280]">
                      No vehicle-ready notifications sent yet. Alerts appear automatically once parts are issued and a vehicle reaches Ready for Pickup.
                    </div>
                  ) : (
                    readyNotifications.map((n) => {
                      const cleanOwnerPhone = (n.recipientPhone || '').replace(/[^0-9+]/g, '');
                      const cleanWaPhone = (n.recipientPhone || '').replace(/[^0-9]/g, '');
                      const smsHref = `sms:${cleanOwnerPhone}?body=${encodeURIComponent(n.message)}`;
                      const waHref = `https://wa.me/${cleanWaPhone}?text=${encodeURIComponent(n.message)}`;

                      return (
                        <div key={n.id} className="p-3.5 hover:bg-[#FAFBFD] space-y-2 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="font-mono font-semibold text-[#2450e6]">
                                {n.vehicleReg} · {n.jobCardNumber}
                              </span>
                              <div className="font-semibold text-[#111827]">{n.customerName}</div>
                            </div>
                            <span className="inline-flex items-center space-x-1 text-[10px] text-[#15803D] font-semibold bg-[#ECFDF3] border border-[#D1FADF] px-2 py-0.5 rounded-md">
                              <CheckCheck className="w-3 h-3" />
                              <span>Ready</span>
                            </span>
                          </div>
                          <p className="text-[11px] text-[#6B7280] leading-snug">{n.message}</p>
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[10px] text-[#6B7280] font-mono tabular-nums">
                              {n.bsDate} BS · {n.recipientPhone}
                            </span>
                            <div className="flex items-center space-x-1.5">
                              <a
                                href={smsHref}
                                className="px-2.5 py-1 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-md text-[10px] font-semibold inline-flex items-center space-x-1 transition"
                              >
                                <MessageSquare className="w-3 h-3" />
                                <span>SMS</span>
                              </a>
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2.5 py-1 bg-[#16A34A] hover:bg-[#15803D] text-white rounded-md text-[10px] font-semibold inline-flex items-center space-x-1 transition"
                              >
                                <Send className="w-3 h-3" />
                                <span>WhatsApp</span>
                              </a>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Sync Button (Reference Image 2) */}
          <button
            type="button"
            onClick={onOpenCloudModal}
            className="hidden md:inline-flex items-center space-x-1.5 h-9 px-3 rounded-lg text-xs font-medium bg-white text-[#374151] hover:text-[#111827] hover:bg-[#F8F9FB] border border-[#E5E7EB] transition whitespace-nowrap shrink-0 cursor-pointer"
            title="Backup & Sync Storage"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isCloudSynced ? 'text-[#16A34A]' : 'text-[#F97316]'}`} />
            <span>{isCloudSynced ? 'Sync' : 'Pending'}</span>
          </button>

          {/* Keyboard Shortcuts Icon */}
          {onOpenShortcuts && (
            <button
              type="button"
              onClick={onOpenShortcuts}
              className="hidden lg:inline-flex items-center justify-center h-9 w-9 rounded-lg text-[#6B7280] hover:text-[#111827] hover:bg-[#F8F9FB] border border-[#E5E7EB] transition shrink-0 cursor-pointer"
              title="Keyboard Shortcuts (Shift + ? or Alt + K)"
              aria-label="Open keyboard shortcuts"
            >
              <Keyboard className="w-4 h-4" />
            </button>
          )}

          {/* Primary Action Button */}
          {onNewIntake && (
            <>
              <span aria-hidden="true" className="hidden sm:block h-5 w-px bg-[#E8EBF0] mx-0.5" />
              <button
                type="button"
                onClick={onNewIntake}
                className="inline-flex items-center justify-center sm:space-x-1.5 h-9 w-9 sm:w-auto sm:px-3.5 rounded-lg text-xs font-semibold bg-[#2450e6] hover:bg-[#1d42c4] text-white transition whitespace-nowrap shrink-0 cursor-pointer"
                title="New Job Card Intake"
                aria-label="New Intake"
              >
                <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span className="hidden sm:inline">New Intake</span>
              </button>
            </>
          )}

          {/* Compact Logout Action (Preserves explicit log-out to switch accounts) */}
          <button
            id="navbar-btn-logout"
            type="button"
            onClick={onLogout}
            className="h-9 w-9 flex items-center justify-center rounded-lg text-xs font-medium bg-white text-[#6B7280] hover:text-[#EF4444] hover:bg-rose-50 border border-[#E5E7EB] hover:border-rose-200 transition whitespace-nowrap shrink-0 cursor-pointer"
            title={`Signed in as ${currentUser.name} (${currentUser.role}) — Click to Log Out`}
            aria-label="Log Out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
