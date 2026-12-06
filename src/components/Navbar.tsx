import React, { useState } from 'react';
import {
  Cloud,
  ChevronDown,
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
  users: UserAccount[];
  readyNotifications?: ReadyNotificationLog[];
  onMarkNotificationsRead?: () => void;
  onSwitchUser: (userId: string) => void;
  onLogout: () => void;
  isCloudSynced: boolean;
  lastSyncTime: string;
  onOpenCloudModal: () => void;
  onOpenShortcuts?: () => void;
  onOpenProfileModal?: () => void;
  onToggleMobileMenu?: () => void;
  isMobileMenuOpen?: boolean;
  activeTab?: string;
}

const TAB_TITLES: Record<string, string> = {
  dashboard: 'Workshop Pulse',
  jobcards: 'Job Cards & Bays',
  customers: 'Customer Garages',
  inventory: 'Spare Parts Master',
  warranty: 'Warranty & Claims',
  billing: 'Invoicing & IRD Tax',
  sales_billing: 'Sales & Billing',
  accounting: 'GL & VAT Ledger',
  analytics: 'BI & Performance',
  support: 'Support & Help Desk',
  admin_settings: 'Master Settings',
  admin: 'Master Settings',
};

export const Navbar: React.FC<NavbarProps> = ({
  profile,
  currentUser,
  users = [],
  readyNotifications = [],
  onMarkNotificationsRead,
  onSwitchUser,
  onLogout,
  isCloudSynced,
  onOpenCloudModal,
  onOpenShortcuts,
  onToggleMobileMenu,
  isMobileMenuOpen = false,
  activeTab = 'dashboard',
}) => {
  const [isNotifOpen, setIsNotifOpen] = useState(false);

  useEscapeKey(isNotifOpen, () => setIsNotifOpen(false));

  const pageTitle = TAB_TITLES[activeTab] || profile.name;
  const todayAd = getTodayAd();
  const todayBs = adToBs(todayAd);
  const unreadCount = readyNotifications.filter((n) => !n.isRead).length;

  return (
    <header className="sticky top-0 z-20 bg-[#FFFFFF] border-b border-[#E2E8F0] print:hidden">
      <div className="px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
        {/* Left: Mobile Toggle + Logo on White + SAP/Salesforce Breadcrumb */}
        <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
          {onToggleMobileMenu && (
            <button
              onClick={onToggleMobileMenu}
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#0F172A] hover:bg-[#F4F6F9] transition border border-[#E2E8F0] shrink-0"
              aria-label="Toggle navigation drawer"
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          )}

          <BrandLogo size="xs" className="lg:hidden" />

          <div className="min-w-0">
            <div className="flex items-center space-x-1.5 text-[11px] text-[#64748B] hidden sm:flex">
              <span className="font-medium text-[#2450e6] truncate max-w-[180px] lg:max-w-[240px]">
                {profile.name}
              </span>
              <ChevronRight className="w-3 h-3 text-[#94A3B8] shrink-0" />
              <span className="font-medium text-[#64748B] truncate">
                FY <span className="font-mono tabular-nums">{profile.fiscalYear}</span>
              </span>
              <span className="hidden xl:inline text-[#CBD5E1]">·</span>
              <span className="hidden xl:inline text-[#64748B]">
                PAN <span className="font-mono tabular-nums">{profile.panVatNumber}</span>
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-semibold text-[#0F172A] tracking-tight truncate leading-tight">
              {pageTitle}
            </h2>
          </div>
        </div>

        {/* Right: Date, Shortcuts, Notifications, Sync, User Switcher & Logout */}
        <div className="flex items-center space-x-1.5 sm:space-x-2 flex-shrink-0">
          {/* Synchronized Live Nepal B.S. & A.D. Date Indicator */}
          <div
            className="hidden 2xl:flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[11px]"
            title={`Nepal B.S.: ${todayBs.fullLabel} | Gregorian A.D.: ${formatAdDateReadable(todayAd)}`}
          >
            <Calendar className="w-3.5 h-3.5 text-[#2450e6]" />
            <span className="font-semibold text-[#0F172A] font-mono tabular-nums">{todayBs.fullLabel}</span>
            <span className="text-[#CBD5E1]">|</span>
            <span className="text-[#64748B] font-mono tabular-nums">{formatAdDateReadable(todayAd)} AD</span>
          </div>

          {/* Keyboard Shortcuts Reference Button */}
          {onOpenShortcuts && (
            <button
              type="button"
              onClick={onOpenShortcuts}
              className="hidden md:inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg text-[#64748B] hover:text-[#2450e6] hover:bg-[#F8FAFC] border border-[#E2E8F0] transition cursor-pointer"
              title="Keyboard Shortcuts (Shift + ? or Alt + K)"
              aria-label="Open keyboard shortcuts"
            >
              <Keyboard className="w-4 h-4" />
            </button>
          )}

          {/* Vehicle Ready SMS & Message Notifications Bell */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setIsNotifOpen((prev) => !prev);
                if (!isNotifOpen && unreadCount > 0 && onMarkNotificationsRead) {
                  onMarkNotificationsRead();
                }
              }}
              className="relative min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px] flex items-center justify-center rounded-lg text-[#334155] hover:text-[#2450e6] hover:bg-[#F8FAFC] border border-[#E2E8F0] transition cursor-pointer"
              title="Vehicle Ready SMS & Message Notifications"
              aria-label="Vehicle Ready Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-bold flex items-center justify-center font-mono tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {isNotifOpen && (
              <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 bg-[#FFFFFF] rounded-xl shadow-xl border border-[#E2E8F0] z-50 overflow-hidden">
                <div className="px-4 py-3 bg-[#2450e6] text-white flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-semibold">Vehicle Ready &amp; Owner SMS Alerts</h4>
                    <p className="text-[11px] text-white/80">
                      Automatic notifications when vehicles are ready for pickup
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsNotifOpen(false)}
                    className="p-1 text-white/80 hover:text-white rounded cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-[#E2E8F0]">
                  {readyNotifications.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#64748B]">
                      No vehicle-ready notifications sent yet. Notifications appear automatically once parts are issued and a vehicle reaches Ready for Billing / Pickup.
                    </div>
                  ) : (
                    readyNotifications.map((n) => {
                      const cleanOwnerPhone = (n.recipientPhone || '').replace(/[^0-9+]/g, '');
                      const cleanWaPhone = (n.recipientPhone || '').replace(/[^0-9]/g, '');
                      const smsHref = `sms:${cleanOwnerPhone}?body=${encodeURIComponent(n.message)}`;
                      const waHref = `https://wa.me/${cleanWaPhone}?text=${encodeURIComponent(n.message)}`;

                      return (
                        <div key={n.id} className="p-3.5 hover:bg-[#F8FAFC] space-y-2 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="font-mono font-semibold text-[#2450e6]">
                                {n.vehicleReg} • {n.jobCardNumber}
                              </span>
                              <div className="font-semibold text-[#0F172A]">{n.customerName}</div>
                            </div>
                            <span className="inline-flex items-center space-x-1 text-[10px] text-[#16A34A] font-semibold bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                              <CheckCheck className="w-3 h-3" />
                              <span>Ready</span>
                            </span>
                          </div>
                          <p className="text-[11px] text-[#64748B] leading-snug">{n.message}</p>
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[10px] text-[#64748B] font-mono tabular-nums">
                              {n.bsDate} BS • {n.recipientPhone}
                            </span>
                            <div className="flex items-center space-x-1.5">
                              <a
                                href={smsHref}
                                className="px-2 py-1 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded text-[10px] font-semibold inline-flex items-center space-x-1 transition"
                              >
                                <MessageSquare className="w-3 h-3" />
                                <span>SMS</span>
                              </a>
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2 py-1 bg-[#16A34A] hover:bg-green-700 text-white rounded text-[10px] font-semibold inline-flex items-center space-x-1 transition"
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

          <button
            type="button"
            onClick={onOpenCloudModal}
            className="hidden md:inline-flex items-center space-x-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white text-[#334155] hover:text-[#0F172A] hover:bg-[#F8FAFC] border border-[#E2E8F0] transition whitespace-nowrap cursor-pointer"
            title="Backup & Sync Storage"
          >
            <Cloud className={`w-3.5 h-3.5 ${isCloudSynced ? 'text-[#16A34A]' : 'text-[#F59E0B]'}`} />
            <span>{isCloudSynced ? 'Synced' : 'Pending'}</span>
          </button>

          {/* Active User Indicator / Admin-Only Switcher when Extra Staff Exist */}
          {currentUser.role === 'Admin' && (users || []).length > 1 ? (
            <div className="relative">
              <select
                aria-label="Switch User Role"
                value={currentUser.id}
                onChange={(e) => onSwitchUser(e.target.value)}
                className="appearance-none bg-[#F8FAFC] hover:bg-[#F4F6F9] border border-[#E2E8F0] text-[#0F172A] text-xs font-medium rounded-lg pl-2.5 pr-7 py-2 min-h-[38px] sm:min-h-0 max-w-[125px] sm:max-w-[185px] truncate cursor-pointer transition focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
              >
                {(users || []).map((user) => {
                  const isUnverified =
                    user.verificationStatus === 'Pending Developer Approval' ||
                    user.verificationStatus === 'Rejected';
                  return (
                    <option key={user.id} value={user.id} disabled={isUnverified}>
                      {user.name} ({user.role}){isUnverified ? ' — Unverified' : ''}
                    </option>
                  );
                })}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-[#64748B] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          ) : (
            <div
              className="px-2.5 sm:px-3 py-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-medium text-[#0F172A] whitespace-nowrap max-w-[130px] sm:max-w-[200px] truncate"
              title={`Signed in as ${currentUser.name} (${currentUser.role})`}
            >
              <span className="truncate font-semibold">{currentUser.name}</span>
              <span className="hidden sm:inline ml-1.5 text-[10px] font-semibold text-[#2450e6] uppercase">
                {currentUser.role}
              </span>
            </div>
          )}

          <button
            id="navbar-btn-logout"
            type="button"
            onClick={onLogout}
            className="min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-0 flex items-center justify-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-[#DC2626] hover:bg-red-50 border border-[#E2E8F0] hover:border-red-200 transition whitespace-nowrap shrink-0 cursor-pointer"
            title="Log Out of System"
            aria-label="Log Out"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
};
