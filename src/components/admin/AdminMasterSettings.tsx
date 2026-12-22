import React, { useState } from 'react';
import { 
  Users, 
  Settings, 
  Building2, 
  Wrench, 
  Package, 
  DollarSign, 
  Layers, 
  CheckCircle2, 
  Edit3, 
  Plus, 
  Trash2, 
  Save, 
  X,
  ShieldAlert,
  Clock,
  Search,
  BadgeCheck,
  UserCog,
  Power,
} from 'lucide-react';
import { DraggableTabBar } from '../common/DraggableTabBar';
import { 
  UserAccount, 
  WorkshopProfile, 
  ServicePriceItem, 
  WorkshopBay, 
  Technician, 
  Customer, 
  SparePart,
  UserRole,
  BillingTemplateConfig,
  getDefaultPermissionsForRole
} from '../../types';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';
import { InvoiceDesignerModule } from '../billing/InvoiceDesignerModule';

interface AdminMasterSettingsProps {
  profile: WorkshopProfile;
  users?: UserAccount[];
  customers?: Customer[];
  parts?: SparePart[];
  priceBook?: ServicePriceItem[];
  bays?: WorkshopBay[];
  technicians?: Technician[];
  userRole?: UserRole;
  currentUser?: UserAccount;
  externalSubTab?: string;
  onSubTabChange?: (subTab: string) => void;
  targetOwnerUid?: string;
  onSwitchUser?: (userId: string) => void;
  onUpdateProfile: (profile: WorkshopProfile) => void;
  onUpdateUsers: (users: UserAccount[]) => void;
  onUpdateCustomers: (customers: Customer[]) => void;
  onUpdateParts: (parts: SparePart[]) => void;
  onUpdatePriceBook: (priceBook: ServicePriceItem[]) => void;
  onUpdateBays: (bays: WorkshopBay[]) => void;
  onUpdateTechnicians: (technicians: Technician[]) => void;
  showInvoiceDesigner?: boolean;
  billingTemplateConfig?: BillingTemplateConfig;
  onSaveBillingTemplateConfig?: (config: BillingTemplateConfig) => void;
}

type AdminSubTab = 'staff' | 'services' | 'bays' | 'technicians' | 'profile' | 'invoice_designer';

const VALID_ADMIN_SUBTABS: AdminSubTab[] = [
  'staff',
  'services',
  'bays',
  'technicians',
  'profile',
  'invoice_designer',
];

export const AdminMasterSettings: React.FC<AdminMasterSettingsProps> = ({
  profile,
  users = [],
  priceBook = [],
  bays = [],
  technicians = [],
  userRole = 'Admin',
  currentUser,
  externalSubTab,
  onSubTabChange,
  onUpdateProfile,
  onUpdateUsers,
  onUpdatePriceBook,
  onUpdateBays,
  onUpdateTechnicians,
  showInvoiceDesigner = false,
  billingTemplateConfig,
  onSaveBillingTemplateConfig,
}) => {
  const safeUsers = Array.isArray(users) ? users : [];
  const safePriceBook = Array.isArray(priceBook) ? priceBook : [];
  const safeBays = Array.isArray(bays) ? bays : [];
  const safeTechnicians = Array.isArray(technicians) ? technicians : [];

  const [activeSubTab, setActiveSubTab] = useState<AdminSubTab>(() => {
    if (
      externalSubTab &&
      VALID_ADMIN_SUBTABS.includes(externalSubTab as AdminSubTab) &&
      (externalSubTab !== 'invoice_designer' || showInvoiceDesigner)
    ) {
      return externalSubTab as AdminSubTab;
    }
    return 'staff';
  });
  const [profileForm, setProfileForm] = useState<WorkshopProfile>(profile);
  const [savedSuccess, setSavedSuccess] = useState<string | null>(null);
  const [viewReadOnly, setViewReadOnly] = useState(false);

  React.useEffect(() => {
    if (
      externalSubTab &&
      VALID_ADMIN_SUBTABS.includes(externalSubTab as AdminSubTab) &&
      (externalSubTab !== 'invoice_designer' || showInvoiceDesigner)
    ) {
      setActiveSubTab((prev) =>
        prev === externalSubTab ? prev : (externalSubTab as AdminSubTab)
      );
    }
  }, [externalSubTab, showInvoiceDesigner]);

  React.useEffect(() => {
    if (!showInvoiceDesigner && activeSubTab === 'invoice_designer') {
      setActiveSubTab('staff');
    }
  }, [showInvoiceDesigner, activeSubTab]);

  const handleSelectSubTab = (tab: AdminSubTab) => {
    setActiveSubTab(tab);
    onSubTabChange?.(tab);
  };

  React.useEffect(() => {
    if (profile) {
      setProfileForm(profile);
    }
  }, [profile]);

  // Staff edit modal & Vantus-style directory state
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [isNewUserModal, setIsNewUserModal] = useState(false);
  const [selectedModalRole, setSelectedModalRole] = useState<UserRole>('Service Advisor');
  const [staffFormError, setStaffFormError] = useState<string | null>(null);
  const [staffSearch, setStaffSearch] = useState('');
  const [staffRoleTab, setStaffRoleTab] = useState<'All' | UserRole>('All');
  const [staffSortBy, setStaffSortBy] = useState<'name' | 'role' | 'status'>('name');

  // Service item edit modal state
  const [editingService, setEditingService] = useState<ServicePriceItem | null>(null);
  const [isNewServiceModal, setIsNewServiceModal] = useState(false);

  // Bay edit modal state
  const [editingBay, setEditingBay] = useState<WorkshopBay | null>(null);

  // Technician edit modal state
  const [editingTech, setEditingTech] = useState<Technician | null>(null);
  const [isNewTechModal, setIsNewTechModal] = useState(false);

  useEscapeKey(isNewUserModal, () => {
    setIsNewUserModal(false);
    setStaffFormError(null);
  });
  useEscapeKey(isNewServiceModal, () => setIsNewServiceModal(false));
  useEscapeKey(Boolean(editingBay), () => setEditingBay(null));
  useEscapeKey(isNewTechModal, () => setIsNewTechModal(false));

  // Strict Admin-only guard — only Admin has defined role to create extra users and edit masters
  if (userRole !== 'Admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#E2E8F0] p-8 text-center max-w-lg mx-auto my-12 shadow-sm space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-[#0F172A]">Administrator Access Required</h3>
          <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
            Master Settings — including creating extra user accounts under <strong>Staff &amp; Roles (RBAC)</strong>, Labor Price Book, Workshop Bays, and IRD E-Billing — are restricted strictly to the Main Administrator account. Current Role:{' '}
            <span className="font-semibold text-[#0F172A] bg-[#F1F5F9] px-2 py-0.5 rounded">{userRole}</span>.
          </p>
        </div>
      </div>
    );
  }

  const showNotification = (msg: string) => {
    setSavedSuccess(msg);
    setTimeout(() => setSavedSuccess(null), 3500);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProfile(profileForm);
    showNotification('Workshop Profile & Nepal IRD Configuration Updated Successfully');
  };

  // Staff Handlers (Admin-Only)
  const handleSaveUser = (user: UserAccount) => {
    if (userRole !== 'Admin') return;
    setStaffFormError(null);

    const normalizedUsername = user.username.trim().toLowerCase();
    const normalizedEmail = user.email.trim().toLowerCase();
    const duplicate = safeUsers.find(
      (u) =>
        u.id !== user.id &&
        ((u.username || '').toLowerCase() === normalizedUsername ||
          (u.email || '').toLowerCase() === normalizedEmail)
    );
    if (duplicate) {
      setStaffFormError('A user account with this username or email already exists.');
      return;
    }

    const isPrimaryAdmin = editingUser?.id === 'USR-01';
    if (!isPrimaryAdmin && user.role === 'Admin') {
      setStaffFormError('Only one primary Admin account is allowed per tenant workspace.');
      return;
    }

    if (editingUser) {
      const updated = safeUsers.map((u) => (u.id === user.id ? user : u));
      onUpdateUsers(updated);
      showNotification(`Staff User "${user.name}" Updated`);
    } else {
      const newUser: UserAccount = {
        ...user,
        id: `USR-${Date.now().toString().slice(-4)}`,
        isActive: false,
        verificationStatus: 'Pending Developer Approval',
        requestedBy: currentUser?.name || currentUser?.email || 'Workshop Co-Admin',
        requestedAt: new Date().toISOString(),
      };
      onUpdateUsers([...safeUsers, newUser]);
      showNotification(
        `User "${user.name}" (@${newUser.username}) created as Unverified — awaiting Developer Portal approval`
      );
    }
    setEditingUser(null);
    setIsNewUserModal(false);
    setStaffFormError(null);
  };

  const handleToggleUserActive = (target: UserAccount) => {
    if (userRole !== 'Admin' || target.id === 'USR-01') return;
    if (
      target.verificationStatus === 'Pending Developer Approval' ||
      target.verificationStatus === 'Rejected'
    ) {
      showNotification(
        `Account "@${target.username}" is unverified and must be approved by a Platform Developer before activation.`
      );
      return;
    }
    const updated = safeUsers.map((u) =>
      u.id === target.id ? { ...u, isActive: !u.isActive } : u
    );
    onUpdateUsers(updated);
    showNotification(
      `Account "@${target.username}" ${target.isActive ? 'Deactivated' : 'Re-Activated'}`
    );
  };

  const handleDeleteUser = (target: UserAccount) => {
    if (userRole !== 'Admin' || target.id === 'USR-01') return;
    const updated = safeUsers.filter((u) => u.id !== target.id);
    onUpdateUsers(updated);
    showNotification(`Removed staff account "${target.name}" (@${target.username})`);
  };

  // Service Handlers
  const handleSaveService = (service: ServicePriceItem) => {
    if (editingService) {
      const updated = priceBook.map(s => s.id === service.id ? service : s);
      onUpdatePriceBook(updated);
      showNotification(`Service "${service.name}" Updated`);
    } else {
      const newSrv = { ...service, id: `SRV-${Date.now().toString().slice(-3)}` };
      onUpdatePriceBook([...priceBook, newSrv]);
      showNotification(`Service "${service.name}" Added to Price Book`);
    }
    setEditingService(null);
    setIsNewServiceModal(false);
  };

  // Bay Handlers
  const handleSaveBay = (bay: WorkshopBay) => {
    const updated = bays.map(b => b.id === bay.id ? bay : b);
    onUpdateBays(updated);
    showNotification(`Bay "${bay.bayNumber}" Updated`);
    setEditingBay(null);
  };

  // Technician Handlers
  const handleSaveTechnician = (tech: Technician) => {
    if (editingTech) {
      const updated = technicians.map(t => t.id === tech.id ? tech : t);
      onUpdateTechnicians(updated);
      showNotification(`Technician "${tech.name}" Updated`);
    } else {
      const newTech = { ...tech, id: `TECH-${Date.now().toString().slice(-3)}` };
      onUpdateTechnicians([...technicians, newTech]);
      showNotification(`New Technician "${tech.name}" Registered`);
    }
    setEditingTech(null);
    setIsNewTechModal(false);
  };

  return (
    <div className="space-y-4">
      {/* Compact Active Sub-Tab Heading + Sub-Tab Strip */}
      <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] overflow-hidden">
        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[#0F172A] tracking-tight">
            {
              (
                {
                  staff: 'Staff & Roles (RBAC)',
                  services: 'Labor Price Book',
                  bays: 'Workshop Bays & Lifts',
                  technicians: 'Technician Master',
                  profile: 'Workshop Profile',
                  invoice_designer: 'Invoice Designer (60 Layouts)',
                } as Record<AdminSubTab, string>
              )[activeSubTab]
            }
          </h2>

          {savedSuccess && (
            <div className="bg-green-50 border border-green-200 text-[#16A34A] px-3 py-1.5 rounded-lg text-xs flex items-center space-x-2">
              <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="font-semibold">{savedSuccess}</span>
            </div>
          )}
        </div>
        <div className="px-4 border-t border-slate-100 flex items-center gap-4 overflow-x-auto">
          {(
            [
              { id: 'staff', label: 'Staff & Roles' },
              { id: 'services', label: 'Labor Price Book' },
              { id: 'bays', label: 'Bays & Lifts' },
              { id: 'technicians', label: 'Technicians' },
              { id: 'profile', label: 'Workshop Profile' },
              ...(showInvoiceDesigner
                ? [{ id: 'invoice_designer' as AdminSubTab, label: 'Invoice Designer' }]
                : []),
            ] as { id: AdminSubTab; label: string }[]
          ).map((tab) => {
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectSubTab(tab.id)}
                className={`py-2 text-xs font-medium border-b-2 transition whitespace-nowrap ${
                  isActive
                    ? 'border-[#2450e6] text-[#2450e6] font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* SUBTAB 1: STAFF & USER ROLES (RBAC) — Modeled on Reference Image 1 */}
      {activeSubTab === 'staff' && (() => {
        const avatarPalette = [
          'from-[#2450e6] to-[#8B74F9]',
          'from-[#0EA5E9] to-[#38BDF8]',
          'from-[#10B981] to-[#34D399]',
          'from-[#F59E0B] to-[#FBBF24]',
          'from-[#EC4899] to-[#F472B6]',
        ];
        const getInitials = (name: string) =>
          (name || 'U')
            .split(' ')
            .map((p) => p[0])
            .join('')
            .slice(0, 2)
            .toUpperCase();

        const getUserStatusMeta = (u: UserAccount) => {
          const vs = u.verificationStatus || 'Verified';
          if (vs === 'Pending Developer Approval') {
            return { label: 'Pending', cls: 'bg-[#FFF7ED] text-[#C2410C]', verified: false };
          }
          if (vs === 'Rejected') {
            return { label: 'Rejected', cls: 'bg-[#FEF2F2] text-[#DC2626]', verified: false };
          }
          if (u.isActive) {
            return { label: 'Enabled', cls: 'bg-[#ECFDF3] text-[#15803D]', verified: true };
          }
          return { label: 'Disabled', cls: 'bg-[#F3F4F6] text-[#6B7280]', verified: true };
        };

        const getAccessSummary = (u: UserAccount) => {
          const p = u.permissions;
          if (p.canEditMasters && p.canViewFinancials && p.canIssueBill) return 'Full Access';
          if (p.canViewFinancials || p.canIssueBill) return 'Billing & Finance';
          if (p.canManageInventory) return 'Inventory & Spares';
          if (p.canCreateJobCard) return 'Operations & Intake';
          return 'Read-Only';
        };

        const roleCards: Array<{
          title: string;
          filterRole: 'All' | UserRole;
          members: UserAccount[];
        }> = [
          {
            title: 'Admin & Advisors',
            filterRole: 'Service Advisor',
            members: safeUsers.filter((u) => u.role === 'Admin' || u.role === 'Service Advisor'),
          },
          {
            title: 'Technicians',
            filterRole: 'Technician',
            members: safeUsers.filter((u) => u.role === 'Technician'),
          },
          {
            title: 'Cashier & Inventory',
            filterRole: 'Cashier',
            members: safeUsers.filter((u) => u.role === 'Cashier' || u.role === 'Inventory Manager'),
          },
        ];

        const roleTabs: Array<'All' | UserRole> = [
          'All',
          'Admin',
          'Service Advisor',
          'Technician',
          'Inventory Manager',
          'Cashier',
        ];

        const q = staffSearch.trim().toLowerCase();
        const filteredUsers = safeUsers
          .filter((u) => (staffRoleTab === 'All' ? true : u.role === staffRoleTab))
          .filter((u) => {
            if (!q) return true;
            return (
              (u.name || '').toLowerCase().includes(q) ||
              (u.email || '').toLowerCase().includes(q) ||
              (u.username || '').toLowerCase().includes(q) ||
              (u.role || '').toLowerCase().includes(q)
            );
          })
          .sort((a, b) => {
            if (staffSortBy === 'role') return (a.role || '').localeCompare(b.role || '');
            if (staffSortBy === 'status') {
              return Number(b.isActive) - Number(a.isActive);
            }
            return (a.name || '').localeCompare(b.name || '');
          });

        return (
          <div className="space-y-5">
            {/* Top Role Summary Card Container (Reference Image 1) */}
            <div className="bg-[#FFFFFF] rounded-2xl border border-[#E8EBF0] p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start space-x-2.5">
                  <UserCog className="w-5 h-5 text-[#111827] mt-0.5 shrink-0" />
                  <div>
                    <h3 className="text-[15px] font-bold text-[#111827]">
                      Administrators &amp; Workshop Staff
                    </h3>
                    <p className="text-xs text-[#6B7280] mt-0.5">
                      Access is based on role: Admin, Service Advisor, Technician, Inventory Manager, or Cashier. Each role unlocks specific menus and features.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingUser(null);
                    setSelectedModalRole('Service Advisor');
                    setStaffFormError(null);
                    setIsNewUserModal(true);
                  }}
                  className="inline-flex items-center space-x-1.5 px-4 py-2 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Add Member</span>
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* 3-Column Role Group Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {roleCards.map((card, cardIdx) => (
                  <div
                    key={card.title}
                    className="rounded-xl border border-[#ECEEF2] bg-white p-4 flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-[#111827]">{card.title}</h4>
                        <button
                          type="button"
                          onClick={() => setStaffRoleTab(card.filterRole)}
                          className="px-2.5 py-1 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[11px] font-medium text-[#374151] transition cursor-pointer"
                        >
                          See All
                        </button>
                      </div>

                      <div className="space-y-3">
                        {card.members.length === 0 ? (
                          <div className="py-6 text-center text-xs text-[#9CA3AF]">
                            No members assigned yet
                          </div>
                        ) : (
                          card.members.slice(0, 3).map((u, idx) => {
                            const statusMeta = getUserStatusMeta(u);
                            const grad = avatarPalette[(cardIdx * 2 + idx) % avatarPalette.length];
                            return (
                              <div key={u.id} className="flex items-center justify-between gap-2.5">
                                <div className="flex items-center space-x-2.5 min-w-0">
                                  <div className="relative shrink-0">
                                    <div
                                      className={`w-9 h-9 rounded-full bg-gradient-to-br ${grad} text-white flex items-center justify-center font-bold text-xs`}
                                    >
                                      {getInitials(u.name)}
                                    </div>
                                    {statusMeta.verified && (
                                      <BadgeCheck className="w-3.5 h-3.5 text-[#3B82F6] fill-white absolute -top-0.5 -right-0.5" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-[13px] font-semibold text-[#111827] truncate leading-tight">
                                      {u.name}
                                    </p>
                                    <p className="text-[11px] text-[#6B7280] truncate mt-0.5">
                                      {u.email || `@${u.username}`}
                                    </p>
                                  </div>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0 ${statusMeta.cls}`}
                                >
                                  {statusMeta.label}
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setStaffRoleTab(card.filterRole)}
                      className="w-full py-2 rounded-lg bg-[#F8F9FB] hover:bg-[#F1F3F7] text-[#374151] text-xs font-medium inline-flex items-center justify-center space-x-1.5 transition cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5 text-[#6B7280]" />
                      <span>Manage</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Bottom Staff Accounts Directory Card (Reference Image 1) */}
            <div className="bg-[#FFFFFF] rounded-2xl border border-[#E8EBF0] overflow-hidden">
              <div className="px-5 pt-5 pb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center space-x-2">
                  <Users className="w-4 h-4 text-[#111827]" />
                  <h3 className="text-sm font-bold text-[#111827]">Staff Accounts</h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={staffSearch}
                      onChange={(e) => setStaffSearch(e.target.value)}
                      placeholder="Search..."
                      className="h-9 w-52 sm:w-64 pl-8 pr-3 rounded-lg bg-white border border-[#E5E7EB] text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#2450e6]"
                    />
                  </div>
                  <select
                    value={staffSortBy}
                    onChange={(e) => setStaffSortBy(e.target.value as 'name' | 'role' | 'status')}
                    aria-label="Sort staff accounts"
                    className="h-9 px-3 rounded-lg bg-white border border-[#E5E7EB] text-xs font-medium text-[#374151] focus:outline-none focus:border-[#2450e6]"
                  >
                    <option value="name">Sort by Name</option>
                    <option value="role">Sort by Role</option>
                    <option value="status">Sort by Status</option>
                  </select>
                </div>
              </div>

              {/* Underline Role Filter Tabs */}
              <div className="px-5 border-b border-[#ECEEF2] flex items-center gap-6 overflow-x-auto no-scrollbar">
                {roleTabs.map((roleKey) => {
                  const count =
                    roleKey === 'All'
                      ? safeUsers.length
                      : safeUsers.filter((u) => u.role === roleKey).length;
                  const isActiveTab = staffRoleTab === roleKey;
                  return (
                    <button
                      key={roleKey}
                      type="button"
                      onClick={() => setStaffRoleTab(roleKey)}
                      className={`pb-3 pt-1 text-xs font-medium whitespace-nowrap border-b-2 transition cursor-pointer ${
                        isActiveTab
                          ? 'border-[#2450e6] text-[#111827] font-semibold'
                          : 'border-transparent text-[#6B7280] hover:text-[#111827]'
                      }`}
                    >
                      {roleKey} ({count})
                    </button>
                  );
                })}
              </div>

              {/* Accounts Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr>
                      <th className="px-5 py-3">Account</th>
                      <th className="px-4 py-3">Email Address</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Access</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F7]">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-5 py-8 text-center text-xs text-[#6B7280]">
                          No staff accounts match your current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u, idx) => {
                        const isPrimaryAdmin = u.id === 'USR-01';
                        const statusMeta = getUserStatusMeta(u);
                        const grad = avatarPalette[idx % avatarPalette.length];
                        const isPendingOrRejected =
                          u.verificationStatus === 'Pending Developer Approval' ||
                          u.verificationStatus === 'Rejected';

                        return (
                          <tr key={u.id} className="hover:bg-[#FAFBFD] transition-colors">
                            <td className="px-5 py-3.5">
                              <div className="flex items-center space-x-3">
                                <div className="relative shrink-0">
                                  <div
                                    className={`w-9 h-9 rounded-full bg-gradient-to-br ${grad} text-white flex items-center justify-center font-bold text-xs`}
                                  >
                                    {getInitials(u.name)}
                                  </div>
                                  {statusMeta.verified && (
                                    <BadgeCheck className="w-3.5 h-3.5 text-[#3B82F6] fill-white absolute -top-0.5 -right-0.5" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-[#111827] truncate">
                                      {u.name}
                                    </span>
                                    {isPrimaryAdmin && (
                                      <span className="text-[10px] font-semibold text-[#2450e6]">
                                        · Primary
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-[#6B7280] font-mono">
                                    @{u.username}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-[#4B5563]">{u.email}</td>
                            <td className="px-4 py-3.5 text-[#374151] font-medium whitespace-nowrap">
                              {u.role}
                            </td>
                            <td className="px-4 py-3.5 text-[#4B5563] whitespace-nowrap">
                              {getAccessSummary(u)}
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium ${statusMeta.cls}`}
                              >
                                {u.verificationStatus === 'Pending Developer Approval' && (
                                  <Clock className="w-3 h-3" />
                                )}
                                {statusMeta.label}
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center space-x-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUser(u);
                                    setSelectedModalRole(u.role);
                                    setStaffFormError(null);
                                    setIsNewUserModal(true);
                                  }}
                                  className="p-1.5 text-[#6B7280] hover:text-[#2450e6] hover:bg-[#EEF2FF] rounded-lg transition cursor-pointer"
                                  title="Edit Staff Account"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                {!isPrimaryAdmin && !isPendingOrRejected && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleUserActive(u)}
                                    className="p-1.5 text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-lg transition cursor-pointer"
                                    title={u.isActive ? 'Disable Account' : 'Enable Account'}
                                  >
                                    <Power className="w-4 h-4" />
                                  </button>
                                )}
                                {!isPrimaryAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteUser(u)}
                                    className="p-1.5 text-[#6B7280] hover:text-[#EF4444] hover:bg-[#FEF2F2] rounded-lg transition cursor-pointer"
                                    title="Remove Staff Account"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      })()}

      {/* SUBTAB 2: LABOR PRICE BOOK (FIXED PRICE) */}
      {activeSubTab === 'services' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">Standard Labor Price Book (Fixed Price Master)</h3>
              <p className="text-xs text-slate-500">
                Admin-editable fixed labor prices in Nepalese Rupees (NPR). Used automatically across Job Cards by typing Task Codes.
              </p>
            </div>
            <button
              onClick={() => {
                setEditingService(null);
                setIsNewServiceModal(true);
              }}
              className="inline-flex items-center space-x-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Fixed Price Task</span>
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                  <th className="p-3.5">Task Code</th>
                  <th className="p-3.5">Labor Task Name & Description</th>
                  <th className="p-3.5">Category</th>
                  <th className="p-3.5 text-right">Fixed Price (excl. VAT)</th>
                  <th className="p-3.5 text-center">VAT Rate</th>
                  <th className="p-3.5 text-right">Total (incl. 13% VAT)</th>
                  <th className="p-3.5 text-center">Quick Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {safePriceBook.map((srv) => {
                  const fixedPrice = srv.fixedPrice ?? srv.baseLaborRate;
                  const vatAmount = srv.isTaxable ? fixedPrice * 0.13 : 0;
                  const totalWithVat = fixedPrice + vatAmount;
                  return (
                    <tr key={srv.id} className="hover:bg-slate-50/80 transition">
                      <td className="p-3.5 font-mono font-bold text-indigo-700">{srv.code}</td>
                      <td className="p-3.5">
                        <div className="font-bold text-slate-900">{srv.name}</div>
                        <div className="text-[11px] text-slate-500 line-clamp-1">{srv.description}</div>
                      </td>
                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700">
                          {srv.category}
                        </span>
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="inline-flex items-center space-x-1.5 font-mono font-bold text-slate-900">
                          <span>Rs.</span>
                          <input
                            type="number"
                            min="0"
                            step="50"
                            defaultValue={fixedPrice}
                            onBlur={(e) => {
                              const newRate = parseFloat(e.target.value) || 0;
                              if (newRate !== fixedPrice) {
                                handleSaveService({
                                  ...srv,
                                  baseLaborRate: newRate,
                                  fixedPrice: newRate
                                });
                              }
                            }}
                            className="w-24 text-right px-2 py-1 border border-slate-300 rounded-lg text-xs font-mono font-bold focus:ring-2 focus:ring-indigo-500 outline-none"
                            title="Edit fixed price directly"
                          />
                        </div>
                      </td>
                      <td className="p-3.5 text-center">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700">
                          {srv.isTaxable ? '13%' : 'Exempt'}
                        </span>
                      </td>
                      <td className="p-3.5 text-right font-mono font-extrabold text-emerald-700">
                        Rs. {Math.round(totalWithVat).toLocaleString()}
                      </td>
                      <td className="p-3.5 text-center">
                        <button
                          onClick={() => {
                            setEditingService(srv);
                            setIsNewServiceModal(true);
                          }}
                          className="p-1.5 text-slate-400 hover:text-indigo-600 rounded-lg hover:bg-slate-100"
                          title="Full Edit Details"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 3: WORKSHOP BAYS & EQUIPMENT */}
      {activeSubTab === 'bays' && (
        <div className="space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">Workshop Bays, Lifts & Specialized Equipment</h3>
            <p className="text-xs text-slate-500">Configure bay occupancy, lift types, technician allocations, and maintenance schedules.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {safeBays.map((bay) => (
              <div key={bay.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-0.5 rounded-lg text-xs font-black bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {bay.bayNumber}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      bay.status === 'Available' ? 'bg-emerald-100 text-emerald-800' :
                      bay.status === 'Occupied' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
                    }`}>
                      {bay.status}
                    </span>
                  </div>

                  <h4 className="text-sm font-bold text-slate-900 mt-2">{bay.name}</h4>
                  <p className="text-xs text-slate-500 mt-0.5">{bay.type}</p>

                  <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs space-y-1">
                    <p><span className="font-semibold text-slate-500">Assigned Tech:</span> {
                      technicians.find(t => t.id === bay.assignedTechnicianId)?.name || 'Unassigned'
                    }</p>
                    <p><span className="font-semibold text-slate-500">Current Job:</span> {bay.currentJobCardId || 'None (Idle)'}</p>
                    <p><span className="font-semibold text-slate-500">Active Vehicle:</span> {bay.currentVehicleReg || '—'}</p>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <button
                    onClick={() => setEditingBay(bay)}
                    className="text-xs text-indigo-600 hover:text-indigo-800 font-bold flex items-center space-x-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Bay Setup</span>
                  </button>
                  <span className="text-[10px] text-slate-400">{bay.id}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 4: TECHNICIANS MASTER */}
      {activeSubTab === 'technicians' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">Workshop Technicians & Specialists</h3>
              <p className="text-xs text-slate-500">Track technician monthly target hours, labor commission percentage, and specialization.</p>
            </div>
            <button
              onClick={() => {
                setEditingTech(null);
                setIsNewTechModal(true);
              }}
              className="inline-flex items-center space-x-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Register Technician</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {safeTechnicians.map((t) => (
              <div key={t.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <div className="flex items-start justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">{t.name}</h4>
                    <p className="text-xs text-indigo-600 font-medium">{t.specialization}</p>
                  </div>
                  <button
                    onClick={() => {
                      setEditingTech(t);
                      setIsNewTechModal(true);
                    }}
                    className="p-1 text-slate-400 hover:text-indigo-600"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                  <p><span className="text-slate-400">Phone:</span> {t.phone}</p>
                  <p><span className="text-slate-400">Experience:</span> {t.experienceYears} Years</p>
                  <p><span className="text-slate-400">Commission Rate:</span> <span className="font-bold text-emerald-700">{t.commissionPercentage}%</span></p>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100">
                  <div className="flex justify-between text-xs font-semibold text-slate-700 mb-1">
                    <span>Monthly Target:</span>
                    <span>{t.completedHoursThisMonth} / {t.monthlyTargetHours} hrs</span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-2">
                    <div
                      className="bg-indigo-600 h-2 rounded-full"
                      style={{ width: `${Math.min(100, Math.round((t.completedHoursThisMonth / t.monthlyTargetHours) * 100))}%` }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 5: WORKSHOP PROFILE */}
      {activeSubTab === 'profile' && (
        <form onSubmit={handleSaveProfile} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm max-w-4xl space-y-6">
          <div>
            <h3 className="text-base font-bold text-slate-900">Independent Single Workshop Profile</h3>
            <p className="text-xs text-slate-500">Legal entity information printed on all IRD Tax Invoices and Job Cards.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Trading Workshop Name</label>
              <input
                type="text"
                value={profileForm.name}
                onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                required
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Registered Legal Entity Name</label>
              <input
                type="text"
                value={profileForm.legalEntityName}
                onChange={(e) => setProfileForm({ ...profileForm, legalEntityName: e.target.value })}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                required
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Nepal PAN/VAT Number (9 Digits)</label>
              <input
                type="text"
                value={profileForm.panVatNumber}
                onChange={(e) => setProfileForm({ ...profileForm, panVatNumber: e.target.value })}
                className="w-full font-mono font-bold border border-slate-300 rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                required
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Active Fiscal Year (B.S.)</label>
              <input
                type="text"
                value={profileForm.fiscalYear}
                onChange={(e) => setProfileForm({ ...profileForm, fiscalYear: e.target.value })}
                className="w-full font-mono border border-slate-300 rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                placeholder="2081/2082"
                required
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Workshop Address</label>
              <input
                type="text"
                value={profileForm.address}
                onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                required
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">City & District</label>
              <input
                type="text"
                value={`${profileForm.city}, ${profileForm.district}`}
                onChange={(e) => {
                  const parts = e.target.value.split(',');
                  setProfileForm({ 
                    ...profileForm, 
                    city: parts[0]?.trim() || '', 
                    district: parts[1]?.trim() || '' 
                  });
                }}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                required
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Telephone / Hotline</label>
              <input
                type="text"
                value={profileForm.contactNumber}
                onChange={(e) => setProfileForm({ ...profileForm, contactNumber: e.target.value })}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                required
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Official Email</label>
              <input
                type="email"
                value={profileForm.email}
                onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                className="w-full border border-slate-300 rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
                required
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center space-x-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow transition"
            >
              <Save className="w-4 h-4" />
              <span>Save Workshop Profile</span>
            </button>
          </div>
        </form>
      )}

      {/* SUBTAB 6: INVOICE DESIGNER (60 LAYOUTS) */}
      {activeSubTab === 'invoice_designer' && showInvoiceDesigner && onSaveBillingTemplateConfig && (
        <InvoiceDesignerModule
          workshopProfile={profile}
          templateConfig={billingTemplateConfig}
          onSaveTemplateConfig={(cfg) => {
            onSaveBillingTemplateConfig(cfg);
            showNotification('Invoice template layout saved');
          }}
          embedded
        />
      )}

      {/* MODAL: STAFF USER EDIT / CREATE EXTRA USER (ADMIN ONLY) */}
      {isNewUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-xl w-full border border-[#E8EBF0] my-auto overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#ECEEF2] shrink-0">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
                  <UserCog className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-[16px] font-bold text-[#111827] tracking-tight">
                    {editingUser ? `Edit User: ${editingUser.name}` : 'Create Extra User Account'}
                  </h4>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Admin-controlled RBAC user provisioning
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsNewUserModal(false);
                  setStaffFormError(null);
                }}
                aria-label="Close staff account modal"
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const getVal = (name: string, fallback = '') =>
                  ((form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)?.value || fallback).trim();
                const safeRole: UserRole =
                  editingUser?.id === 'USR-01'
                    ? 'Admin'
                    : selectedModalRole === 'Admin'
                    ? 'Service Advisor'
                    : selectedModalRole;
                const role = safeRole;
                const passwordVal = getVal('password');
                if (!editingUser && passwordVal.length < 4) {
                  setStaffFormError('Please enter a password of at least 4 characters for the new user.');
                  return;
                }
                const updated: UserAccount = {
                  ...(editingUser || {}),
                  id: editingUser?.id || `USR-${Date.now().toString().slice(-4)}`,
                  name: getVal('name', 'Staff Member'),
                  username: getVal('username', `user.${Date.now().toString().slice(-4)}`).toLowerCase().replace(/\s+/g, '.'),
                  email: getVal('email', 'staff@workshop.np'),
                  phone: getVal('phone', '+977-9800000000'),
                  role,
                  password: passwordVal || editingUser?.password || 'password123',
                  isActive: editingUser ? editingUser.isActive : false,
                  verificationStatus: editingUser ? (editingUser.verificationStatus || 'Verified') : 'Pending Developer Approval',
                  permissions: getDefaultPermissionsForRole(role)
                };
                handleSaveUser(updated);
              }}
              className="flex flex-col flex-1 min-h-0"
            >
              <div className="p-6 bg-[#F8F9FB] overflow-y-auto space-y-4 text-xs flex-1">
                {!editingUser && (
                  <div className="p-3 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] text-[11px] leading-relaxed">
                    <strong>Developer Verification Required:</strong> Newly created staff accounts stay <strong>Unverified</strong> on the tenant side until approved by a Platform Developer.
                  </div>
                )}

                {staffFormError && (
                  <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs font-semibold">
                    {staffFormError}
                  </div>
                )}

                <div className="bg-white rounded-xl border border-[#E8EBF0] p-5 space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Full Name *</label>
                    <input
                      name="name"
                      defaultValue={editingUser?.name || ''}
                      placeholder="e.g. Aayush Thapa"
                      className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1">Username *</label>
                      <input
                        name="username"
                        defaultValue={editingUser?.username || ''}
                        placeholder="e.g. aayush.advisor"
                        className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 font-mono"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1">
                        Password {editingUser ? '(Optional)' : '*'}
                      </label>
                      <input
                        name="password"
                        type="password"
                        defaultValue=""
                        placeholder={editingUser ? 'Leave blank to keep' : 'Min 4 characters'}
                        className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 font-mono"
                        required={!editingUser}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Defined Role Assignment *</label>
                    <select
                      name="role"
                      value={
                        editingUser?.id === 'USR-01'
                          ? 'Admin'
                          : selectedModalRole === 'Admin'
                          ? 'Service Advisor'
                          : selectedModalRole
                      }
                      disabled={editingUser?.id === 'USR-01'}
                      onChange={(e) => setSelectedModalRole(e.target.value as UserRole)}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 bg-white font-semibold text-[#111827] disabled:bg-[#F3F4F6]"
                    >
                      <option value="Service Advisor">Service Advisor (Intake, Job Cards, Garages)</option>
                      <option value="Technician">Technician (Bay Tasks &amp; Part Requisitions)</option>
                      <option value="Inventory Manager">Inventory Manager (Stock Master, Barcode, Sales)</option>
                      <option value="Cashier">Cashier / Accountant (Billing, Payments, VAT)</option>
                      {editingUser?.id === 'USR-01' && (
                        <option value="Admin">Admin (Primary Tenant Administrator)</option>
                      )}
                    </select>
                    {editingUser?.id !== 'USR-01' && (
                      <p className="text-[11px] text-[#6B7280] mt-1">
                        Each tenant workspace has one primary Admin. Extra accounts can be assigned operational roles only.
                      </p>
                    )}
                  </div>

                  {/* Live Role Permission Preview */}
                  {(() => {
                    const effectivePreviewRole: UserRole =
                      editingUser?.id === 'USR-01'
                        ? 'Admin'
                        : selectedModalRole === 'Admin'
                        ? 'Service Advisor'
                        : selectedModalRole;
                    const previewPerms = getDefaultPermissionsForRole(effectivePreviewRole);
                    return (
                      <div className="p-3 rounded-xl bg-[#F8F9FB] border border-[#ECEEF2]">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280] mb-1.5">
                          Defined Access Rights for {editingUser?.id === 'USR-01' ? 'Admin' : selectedModalRole}
                        </p>
                        <div className="grid grid-cols-2 gap-1 text-[11px]">
                          <span className={previewPerms.canEditMasters ? 'text-[#15803D] font-semibold' : 'text-[#9CA3AF] line-through'}>• Edit Masters &amp; RBAC</span>
                          <span className={previewPerms.canCreateJobCard ? 'text-[#15803D] font-semibold' : 'text-[#9CA3AF] line-through'}>• Intake &amp; Job Card</span>
                          <span className={previewPerms.canIssueBill ? 'text-[#15803D] font-semibold' : 'text-[#9CA3AF] line-through'}>• Issue Tax Bills</span>
                          <span className={previewPerms.canManageInventory ? 'text-[#15803D] font-semibold' : 'text-[#9CA3AF] line-through'}>• Manage Spares</span>
                          <span className={previewPerms.canViewFinancials ? 'text-[#15803D] font-semibold' : 'text-[#9CA3AF] line-through'}>• View Financials</span>
                          <span className={previewPerms.canManageWarranty ? 'text-[#15803D] font-semibold' : 'text-[#9CA3AF] line-through'}>• Warranty Claims</span>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1">Phone *</label>
                      <input
                        name="phone"
                        defaultValue={editingUser?.phone || '+977-'}
                        className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1">Work Email *</label>
                      <input
                        name="email"
                        type="email"
                        defaultValue={editingUser?.email || ''}
                        placeholder="name@workshop.com.np"
                        className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                        required
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsNewUserModal(false);
                    setStaffFormError(null);
                  }}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] rounded-xl hover:bg-[#F8F9FB] font-semibold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl font-semibold shadow-xs transition cursor-pointer"
                >
                  {editingUser ? 'Save Changes' : 'Create User Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SERVICE PRICE BOOK ITEM */}
      {isNewServiceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-xl w-full border border-[#E8EBF0] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#ECEEF2]">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
                  <DollarSign className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-[16px] font-bold text-[#111827] tracking-tight">
                    {editingService ? `Edit Service: ${editingService.code}` : 'Add Service Item'}
                  </h4>
                  <p className="text-xs text-[#6B7280] mt-0.5">Standardized labor catalog task and fixed pricing</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewServiceModal(false)}
                aria-label="Close service item modal"
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const getVal = (name: string, fallback = '') =>
                  ((form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)?.value || fallback).trim();
                const getNum = (name: string, fallback = 0) =>
                  parseFloat((form.elements.namedItem(name) as HTMLInputElement)?.value || '') || fallback;

                const updated: ServicePriceItem = {
                  id: editingService?.id || `SRV-${Date.now()}`,
                  code: getVal('code', `SRV-${Math.floor(100 + Math.random()*900)}`),
                  name: getVal('name', 'Service Item'),
                  category: (getVal('category', 'Mechanical') as any),
                  standardHours: 1,
                  fixedPrice: getNum('fixedPrice', 1500),
                  baseLaborRate: getNum('fixedPrice', 1500),
                  vatRate: 13,
                  isTaxable: true,
                  description: getVal('desc', '')
                };
                handleSaveService(updated);
              }}
            >
              <div className="p-6 bg-[#F8F9FB] text-xs">
                <div className="bg-white rounded-xl border border-[#E8EBF0] p-5 space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Task Code *</label>
                    <input
                      name="code"
                      defaultValue={editingService?.code || `SRV-${Math.floor(100 + Math.random()*900)}`}
                      placeholder="e.g. SRV-GEN-01, SRV-BRK-02"
                      className="w-full bg-white font-mono font-bold uppercase border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                      required
                    />
                    <p className="text-[11px] text-[#6B7280] mt-1">Typing this code in Job Card labor section will automatically pull this service task and its price.</p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Labor Task Name *</label>
                    <input
                      name="name"
                      defaultValue={editingService?.name || ''}
                      placeholder="e.g. Periodic Full Maintenance & Oil Inspection"
                      className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15 font-semibold text-[#111827]"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1">Category</label>
                      <select
                        name="category"
                        defaultValue={editingService?.category || 'General Service'}
                        className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none bg-white font-medium text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                      >
                        <option value="General Service">General Service</option>
                        <option value="Brake & Suspension">Brake &amp; Suspension</option>
                        <option value="Engine & Transmission">Engine &amp; Transmission</option>
                        <option value="Electrical & AC">Electrical &amp; AC</option>
                        <option value="Dent & Paint">Dent &amp; Paint</option>
                        <option value="Detailing">Detailing</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1">Fixed Labor Price (NPR, excl. 13% VAT) *</label>
                      <input
                        name="fixedPrice"
                        type="number"
                        min="0"
                        step="50"
                        defaultValue={editingService?.fixedPrice ?? editingService?.baseLaborRate ?? 1500}
                        className="w-full bg-white font-mono font-bold text-[#2450e6] border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Service Scope &amp; Description</label>
                    <textarea
                      name="desc"
                      defaultValue={editingService?.description || ''}
                      rows={2}
                      className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    />
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsNewServiceModal(false)}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F8F9FB] rounded-xl font-semibold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl font-semibold shadow-xs transition cursor-pointer"
                >
                  Save Service
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: BAY EDIT */}
      {editingBay && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-xl w-full border border-[#E8EBF0] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#ECEEF2]">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-[16px] font-bold text-[#111827] tracking-tight">Edit Bay: {editingBay.bayNumber}</h4>
                  <p className="text-xs text-[#6B7280] mt-0.5">Configure lift equipment, availability status &amp; assigned technician</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingBay(null)}
                aria-label="Close edit bay modal"
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const getVal = (name: string, fallback = '') =>
                  ((form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)?.value || fallback).trim();

                const updated: WorkshopBay = {
                  ...editingBay,
                  name: getVal('name', editingBay.name),
                  type: (getVal('type', editingBay.type) as any),
                  status: (getVal('status', editingBay.status) as any),
                  assignedTechnicianId: getVal('tech') || undefined
                };
                handleSaveBay(updated);
              }}
            >
              <div className="p-6 bg-[#F8F9FB] text-xs">
                <div className="bg-white rounded-xl border border-[#E8EBF0] p-5 space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Bay Description</label>
                    <input
                      name="name"
                      defaultValue={editingBay.name}
                      className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none font-semibold text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Lift / Equipment Type</label>
                    <select
                      name="type"
                      defaultValue={editingBay.type}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none bg-white font-medium text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    >
                      <option value="2-Post Electro-Hydraulic Lift">2-Post Electro-Hydraulic Lift</option>
                      <option value="Scissor Express Lift">Scissor Express Lift</option>
                      <option value="3D Wheel Alignment Bay">3D Wheel Alignment Bay</option>
                      <option value="Diagnostics & Electrical">Diagnostics &amp; Electrical</option>
                      <option value="Paint Booth & Oven">Paint Booth &amp; Oven</option>
                      <option value="Washing & Detailing Bay">Washing &amp; Detailing Bay</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Operational Status</label>
                    <select
                      name="status"
                      defaultValue={editingBay.status}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none bg-white font-medium text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    >
                      <option value="Available">Available (Ready for Inflow)</option>
                      <option value="Occupied">Occupied</option>
                      <option value="Maintenance">Under Maintenance</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Assigned Lead Technician</label>
                    <select
                      name="tech"
                      defaultValue={editingBay.assignedTechnicianId || ''}
                      className="w-full border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none bg-white font-medium text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                    >
                      <option value="">Unassigned</option>
                      {safeTechnicians.map(t => (
                        <option key={t.id} value={t.id}>{t.name} ({t.specialization})</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingBay(null)}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F8F9FB] rounded-xl font-semibold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl font-semibold shadow-xs transition cursor-pointer"
                >
                  Save Bay
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: TECHNICIAN EDIT / NEW */}
      {isNewTechModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 backdrop-blur-[2px] p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] max-w-xl w-full border border-[#E8EBF0] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-[#ECEEF2]">
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center shrink-0">
                  <Wrench className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-[16px] font-bold text-[#111827] tracking-tight">
                    {editingTech ? `Edit Technician: ${editingTech.name}` : 'Register New Technician'}
                  </h4>
                  <p className="text-xs text-[#6B7280] mt-0.5">Workshop mechanic specialization, commission rate &amp; monthly hours target</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNewTechModal(false)}
                aria-label="Close technician modal"
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const getVal = (name: string, fallback = '') =>
                  ((form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)?.value || fallback).trim();
                const getNum = (name: string, fallback = 0) =>
                  parseFloat((form.elements.namedItem(name) as HTMLInputElement)?.value || '') || fallback;
                const getInt = (name: string, fallback = 0) =>
                  parseInt((form.elements.namedItem(name) as HTMLInputElement)?.value || '', 10) || fallback;

                const updated: Technician = {
                  id: editingTech?.id || `TECH-${Date.now()}`,
                  name: getVal('name', 'Technician'),
                  phone: getVal('phone', '+977-9800000000'),
                  specialization: getVal('spec', 'General Maintenance'),
                  experienceYears: getInt('exp', 3),
                  commissionPercentage: getNum('comm', 5),
                  isActive: true,
                  monthlyTargetHours: getInt('target', 160),
                  completedHoursThisMonth: editingTech?.completedHoursThisMonth || 0
                };
                handleSaveTechnician(updated);
              }}
            >
              <div className="p-6 bg-[#F8F9FB] text-xs">
                <div className="bg-white rounded-xl border border-[#E8EBF0] p-5 space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Technician Name</label>
                    <input
                      name="name"
                      defaultValue={editingTech?.name || ''}
                      className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none font-semibold text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#374151] mb-1">Specialization</label>
                    <input
                      name="spec"
                      defaultValue={editingTech?.specialization || 'Engine & Diagnostics'}
                      className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1">Experience (Years)</label>
                      <input
                        name="exp"
                        type="number"
                        defaultValue={editingTech?.experienceYears || 5}
                        className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1">Labor Commission (%)</label>
                      <input
                        name="comm"
                        type="number"
                        step="0.5"
                        defaultValue={editingTech?.commissionPercentage || 6}
                        className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none font-bold text-[#15803D] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                        required
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1">Monthly Target Hours</label>
                      <input
                        name="target"
                        type="number"
                        defaultValue={editingTech?.monthlyTargetHours || 160}
                        className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#374151] mb-1">Phone Number</label>
                      <input
                        name="phone"
                        defaultValue={editingTech?.phone || '+977-'}
                        className="w-full bg-white border border-[#E5E7EB] rounded-xl px-3 py-2 outline-none text-[#111827] focus:border-[#2450e6] focus:ring-2 focus:ring-[#2450e6]/15"
                        required
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="px-6 py-4 bg-white border-t border-[#ECEEF2] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsNewTechModal(false)}
                  className="h-9 px-4 border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F8F9FB] rounded-xl font-semibold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 px-5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-xl font-semibold shadow-xs transition cursor-pointer"
                >
                  Save Technician
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
