import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrandLogo } from '../common/BrandLogo';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  HardDrive,
  Headphones,
  HeartPulse,
  KeyRound,
  Layers,
  ListChecks,
  Loader2,
  LogOut,
  Mail,
  MailCheck,
  Menu,
  Network,
  PauseCircle,
  PlayCircle,
  Plug,
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  Search,
  Send,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  ToggleRight,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ALL_TENANT_MODULES,
  apiClient,
  APP_ROOT_DOMAIN,
  CreateDeveloperPayload,
  CreateTenantPayload,
  DEFAULT_ENABLED_MODULES,
  DeveloperAccount,
  DeveloperAuditLogRecord,
  DeveloperRole,
  enforceModuleDependencies,
  ONBOARDING_DEFAULT_MODULES,
  TenantModuleKey,
  TenantRecord,
  toggleTenantModuleWithDependencies,
  UpdateTenantPayload,
} from '../../services/apiClient';
import {
  DeveloperPortalOpsState,
  listLocalDemoStaffApprovals,
  loadDeveloperPortalOps,
  MigrationHistoryRecord,
  mutateDeveloperPortalOps,
  RemoteSessionAuditEntry,
  SupportAppointment,
  SupportTicket,
  subscribeDeveloperPortalOps,
  TenantOnboardingProfile,
  TenantStaffApprovalEntry,
  updateLocalDemoStaffVerificationStatus,
} from '../../services/developerPortalStore';
import { firestoreSync } from '../../services/firestoreSyncService';
import { auth } from '../../firebase';
import { StaffVerificationStatus, UserAccount } from '../../types';
import {
  subscribeSupportCloudForDeveloper,
  syncRemoteSessionLogToCloud,
  syncSupportAppointmentToCloud,
  syncSupportTicketToCloud,
} from '../../services/supportRealtimeService';
import { DataMigrationCentre } from './DataMigrationCentre';
import { TenantBackupMigrationPanel } from './TenantBackupMigrationPanel';
import { TenantOnboardingWizard } from './TenantOnboardingWizard';
import { LiveSupportDesk } from './LiveSupportDesk';
import { ApiIntegrationHub } from './ApiIntegrationHub';
import { SystemHealthDiagnostics } from './SystemHealthDiagnostics';
import {
  FeatureFlagManagerView,
  KnowledgeBaseView,
  ReleaseManagementView,
} from './ReleaseAndKnowledgeHub';
import {
  createTenantBackup,
  listTenantBackups,
  recordModuleHistory,
} from '../../services/tenantBackupMigrationService';
import { getTenantBillingMode, loadDemoTenantWorkspaceSnapshot } from '../../services/apiClient';
import { storage } from '../../services/storageService';
import { useEscapeKey } from '../../hooks/useKeyboardShortcuts';

export type DeveloperPortalSection =
  | 'overview'
  | 'tenants'
  | 'backup_migration'
  | 'staff_approvals'
  | 'feature_flags'
  | 'migration'
  | 'support'
  | 'api_hub'
  | 'health'
  | 'releases'
  | 'knowledge'
  | 'developers'
  | 'audit';

type ManageTenantTab = 'identity' | 'users' | 'onboarding' | 'security' | 'modules' | 'telemetry';

interface DeveloperConsoleProps {
  developerEmail: string;
  developerName: string;
  isDemoMode?: boolean;
  tenants: TenantRecord[];
  onTenantsChange: (tenants: TenantRecord[]) => void;
  onOpenTenantSignIn: (tenantSubdomain: string) => void;
  onGoToPublicWebsite: () => void;
  onLogout: () => void;
}

function formatBytes(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatNumber(n: number): string {
  return (Number(n) || 0).toLocaleString();
}

function formatShortTimestamp(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => {
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      const arr = new Uint32Array(1);
      window.crypto.getRandomValues(arr);
      return pool[arr[0] % pool.length];
    }
    return pool[Math.floor(Math.random() * pool.length)];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  // Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function downloadJsonFile(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

const DEFAULT_NEW_DEV_FORM: CreateDeveloperPayload = {
  name: '',
  email: '',
  password: '',
  role: 'Platform Engineer',
  uid: '',
};

export const DeveloperConsole: React.FC<DeveloperConsoleProps> = ({
  developerEmail,
  developerName,
  isDemoMode = false,
  tenants,
  onTenantsChange,
  onOpenTenantSignIn,
  onGoToPublicWebsite,
  onLogout,
}) => {
  const [activeSection, setActiveSection] = useState<DeveloperPortalSection>('overview');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Extended Developer Operations State (Migration, Support, API Hub, Health, Releases, KB, Onboarding Profiles)
  const [opsState, setOpsState] = useState<DeveloperPortalOpsState>(() => loadDeveloperPortalOps());

  useEffect(() => {
    return subscribeDeveloperPortalOps((fresh) => {
      setOpsState(fresh);
    });
  }, []);

  // Real-time Cloud Firestore subscription across all workshop tenants for Live Technical Support
  useEffect(() => {
    if (isDemoMode) return;
    return subscribeSupportCloudForDeveloper();
  }, [isDemoMode]);

  const updateOpsState = useCallback(
    (updater: (prev: DeveloperPortalOpsState) => DeveloperPortalOpsState) => {
      const next = mutateDeveloperPortalOps(updater);
      setOpsState(next);
    },
    []
  );

  const resolveTenantCloudMeta = useCallback(
    (subdomain: string) => {
      const target = tenants.find(
        (t) => t.subdomain.toLowerCase() === String(subdomain || '').toLowerCase()
      );
      return {
        ownerUid: target?.ownerUid,
        tenantAdminEmail: target?.adminEmail,
        actorIsDeveloper: true,
      };
    },
    [tenants]
  );

  const handleCreateSupportTicket = useCallback(
    (ticket: SupportTicket) => {
      const next = mutateDeveloperPortalOps((prev) => ({
        ...prev,
        supportTickets: [ticket, ...prev.supportTickets],
      }));
      setOpsState(next);
      void syncSupportTicketToCloud(ticket, resolveTenantCloudMeta(ticket.tenantSubdomain));
    },
    [resolveTenantCloudMeta]
  );

  const handleMutateSupportTicket = useCallback(
    (ticketId: string, updater: (t: SupportTicket) => SupportTicket) => {
      let updatedTicket: SupportTicket | null = null;
      const next = mutateDeveloperPortalOps((prev) => ({
        ...prev,
        supportTickets: prev.supportTickets.map((t) => {
          if (t.id !== ticketId) return t;
          updatedTicket = updater(t);
          return updatedTicket;
        }),
      }));
      setOpsState(next);
      if (updatedTicket) {
        const snapshot = updatedTicket as SupportTicket;
        void syncSupportTicketToCloud(snapshot, resolveTenantCloudMeta(snapshot.tenantSubdomain));
      }
    },
    [resolveTenantCloudMeta]
  );

  const handleMutateTicketAndRemoteLog = useCallback(
    (
      ticketId: string,
      updater: (t: SupportTicket) => SupportTicket,
      auditEntry: RemoteSessionAuditEntry
    ) => {
      let updatedTicket: SupportTicket | null = null;
      const next = mutateDeveloperPortalOps((prev) => ({
        ...prev,
        remoteSessionLogs: [auditEntry, ...prev.remoteSessionLogs],
        supportTickets: prev.supportTickets.map((t) => {
          if (t.id !== ticketId) return t;
          updatedTicket = updater(t);
          return updatedTicket;
        }),
      }));
      setOpsState(next);
      if (updatedTicket) {
        const snapshot = updatedTicket as SupportTicket;
        const meta = resolveTenantCloudMeta(snapshot.tenantSubdomain);
        void syncSupportTicketToCloud(snapshot, meta);
        void syncRemoteSessionLogToCloud(auditEntry, meta);
      } else {
        void syncRemoteSessionLogToCloud(
          auditEntry,
          resolveTenantCloudMeta(auditEntry.tenantSubdomain)
        );
      }
    },
    [resolveTenantCloudMeta]
  );

  const handleUpdateSupportAppointment = useCallback(
    (aptId: string, updater: (a: SupportAppointment) => SupportAppointment) => {
      let updatedApt: SupportAppointment | null = null;
      const next = mutateDeveloperPortalOps((prev) => ({
        ...prev,
        supportAppointments: prev.supportAppointments.map((a) => {
          if (a.id !== aptId) return a;
          updatedApt = updater(a);
          return updatedApt;
        }),
      }));
      setOpsState(next);
      if (updatedApt) {
        const snapshot = updatedApt as SupportAppointment;
        void syncSupportAppointmentToCloud(
          snapshot,
          resolveTenantCloudMeta(snapshot.tenantSubdomain)
        );
      }
    },
    [resolveTenantCloudMeta]
  );

  // Tenant Fleet State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'maintenance' | 'suspended'>('all');
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);
  const [measuringTenantId, setMeasuringTenantId] = useState<string | null>(null);
  const [inspectedTenantId, setInspectedTenantId] = useState<string | null>(null);
  const [resettingEmailId, setResettingEmailId] = useState<string | null>(null);
  const [copiedUrlSubdomain, setCopiedUrlSubdomain] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create Tenant Onboarding Wizard State
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Full Tenant Control / Edit Modal State
  const [editingTenant, setEditingTenant] = useState<TenantRecord | null>(null);
  const [manageTab, setManageTab] = useState<ManageTenantTab>('identity');
  const [editForm, setEditForm] = useState<UpdateTenantPayload>({});
  const [deletingTenant, setDeletingTenant] = useState<TenantRecord | null>(null);
  const [isResettingTelemetry, setIsResettingTelemetry] = useState(false);

  // Developer Accounts Settings State
  const [developerAccounts, setDeveloperAccounts] = useState<DeveloperAccount[]>([]);
  const [isLoadingDevs, setIsLoadingDevs] = useState(false);
  const [isAddDevOpen, setIsAddDevOpen] = useState(false);
  const [newDevForm, setNewDevForm] = useState<CreateDeveloperPayload>({ ...DEFAULT_NEW_DEV_FORM });
  const [devConfirmPassword, setDevConfirmPassword] = useState('');
  const [showDevPassword, setShowDevPassword] = useState(false);
  const [showAdvancedDevUid, setShowAdvancedDevUid] = useState(false);
  const [deletingDev, setDeletingDev] = useState<DeveloperAccount | null>(null);

  // Audit Log State
  const [auditLogs, setAuditLogs] = useState<DeveloperAuditLogRecord[]>([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const [auditFilter, setAuditFilter] = useState<'all' | 'tenant' | 'developer'>('all');

  // Tenant Staff Verification / Approval Queue State
  const [staffApprovalEntries, setStaffApprovalEntries] = useState<TenantStaffApprovalEntry[]>([]);
  const [isLoadingStaffApprovals, setIsLoadingStaffApprovals] = useState(false);
  const [staffApprovalFilter, setStaffApprovalFilter] = useState<'pending' | 'verified' | 'rejected' | 'all'>('pending');
  const [processingStaffKey, setProcessingStaffKey] = useState<string | null>(null);

  const hasAutoMeasuredRef = useRef(false);
  const deletedTenantKeysRef = useRef<Set<string>>(new Set());

  // Intentionally do NOT attach Escape auto-close to TenantOnboardingWizard (isCreateOpen)
  // so pressing Escape while interacting with inputs/autofill/selects never closes onboarding mid-flow.
  useEscapeKey(Boolean(editingTenant), () => setEditingTenant(null));
  useEscapeKey(Boolean(deletingTenant), () => setDeletingTenant(null));
  useEscapeKey(isAddDevOpen, () => setIsAddDevOpen(false));
  useEscapeKey(Boolean(deletingDev), () => setDeletingDev(null));
  useEscapeKey(isMobileSidebarOpen, () => setIsMobileSidebarOpen(false));

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setBannerMessage({ type, text });
    window.setTimeout(() => {
      setBannerMessage((prev) => (prev?.text === text ? null : prev));
    }, 7000);
  }, []);

  const loadDeveloperAccounts = useCallback(async () => {
    setIsLoadingDevs(true);
    try {
      const list = await apiClient.listDeveloperAccounts();
      setDeveloperAccounts(list);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load developer accounts.');
    } finally {
      setIsLoadingDevs(false);
    }
  }, [notify]);

  const loadAuditLogs = useCallback(async () => {
    setIsLoadingAudit(true);
    try {
      const list = await apiClient.listDeveloperAuditLogs();
      setAuditLogs(list);
    } catch {
      // Non-blocking audit fetch
    } finally {
      setIsLoadingAudit(false);
    }
  }, []);

  const loadStaffApprovalEntries = useCallback(async () => {
    setIsLoadingStaffApprovals(true);
    try {
      const localEntries = listLocalDemoStaffApprovals(tenants);
      const mergedByIdentity = new Map<string, TenantStaffApprovalEntry>();
      localEntries.forEach((entry) => {
        mergedByIdentity.set(`${entry.ownerUid || entry.tenantSubdomain}:${entry.user.id}`, entry);
      });

      if (auth.currentUser) {
        const cloudStaff = await firestoreSync.listAllStaffAccountsForDeveloper();
        cloudStaff.forEach((item) => {
          const matchedTenant = tenants.find((t) => t.ownerUid === item.ownerUid);
          const tenantSub = matchedTenant?.subdomain || item.ownerUid.slice(0, 12);
          const tenantName = matchedTenant?.companyName || `Workshop (${item.ownerUid.slice(0, 8)})`;
          mergedByIdentity.set(`${item.ownerUid}:${item.user.id}`, {
            key: `cloud:${item.docId}`,
            docId: item.docId,
            ownerUid: item.ownerUid,
            tenantSubdomain: tenantSub,
            tenantName,
            source: 'cloud',
            user: item.user,
          });
        });
      }

      const sorted = Array.from(mergedByIdentity.values()).sort((a, b) => {
        const rank = (s?: StaffVerificationStatus) =>
          s === 'Pending Developer Approval' ? 0 : s === 'Rejected' ? 1 : 2;
        return rank(a.user.verificationStatus) - rank(b.user.verificationStatus);
      });
      setStaffApprovalEntries(sorted);
    } catch {
      // Non-blocking approval list fetch
    } finally {
      setIsLoadingStaffApprovals(false);
    }
  }, [tenants]);

  useEffect(() => {
    void loadDeveloperAccounts();
    void loadAuditLogs();
  }, [loadDeveloperAccounts, loadAuditLogs]);

  useEffect(() => {
    void loadStaffApprovalEntries();
  }, [loadStaffApprovalEntries]);

  const getTenantUsersDirectory = useCallback(
    (tenant: TenantRecord): Array<{
      id: string;
      name: string;
      username: string;
      email: string;
      phone: string;
      role: UserAccount['role'];
      isActive: boolean;
      isPrimaryAdmin: boolean;
      verificationStatus: StaffVerificationStatus;
      requestedBy?: string;
      requestedAt?: string;
      approvedBy?: string;
      approvedAt?: string;
      rejectionReason?: string;
      permissions?: UserAccount['permissions'];
      source: 'cloud' | 'local' | 'tenant_admin';
      approvalEntry?: TenantStaffApprovalEntry;
    }> => {
      const resultMap = new Map<
        string,
        {
          id: string;
          name: string;
          username: string;
          email: string;
          phone: string;
          role: UserAccount['role'];
          isActive: boolean;
          isPrimaryAdmin: boolean;
          verificationStatus: StaffVerificationStatus;
          requestedBy?: string;
          requestedAt?: string;
          approvedBy?: string;
          approvedAt?: string;
          rejectionReason?: string;
          permissions?: UserAccount['permissions'];
          source: 'cloud' | 'local' | 'tenant_admin';
          approvalEntry?: TenantStaffApprovalEntry;
        }
      >();

      const normalizedAdminEmail = (tenant.adminEmail || '').trim().toLowerCase();

      // 1. Always seed the Primary Tenant Admin from the provisioned tenant record
      if (normalizedAdminEmail) {
        resultMap.set(`email:${normalizedAdminEmail}`, {
          id: 'USR-01',
          name: `${tenant.companyName} Admin`,
          username: normalizedAdminEmail.split('@')[0] || 'admin',
          email: tenant.adminEmail || normalizedAdminEmail,
          phone: tenant.contactNumber || '—',
          role: 'Admin',
          isActive: tenant.isActive,
          isPrimaryAdmin: true,
          verificationStatus:
            tenant.adminEmailVerified === false ? 'Pending Developer Approval' : 'Verified',
          permissions: {
            canEditMasters: true,
            canCreateJobCard: true,
            canEditJobCard: true,
            canIssueBill: true,
            canManageInventory: true,
            canViewFinancials: true,
            canManageWarranty: true,
          },
          source: 'tenant_admin',
        });
      }

      // 2. Include local workspace snapshot users (covers sandbox/demo & local records)
      try {
        const snapshot = loadDemoTenantWorkspaceSnapshot(tenant);
        (snapshot.users || []).forEach((u) => {
          const emailKey = (u.email || '').trim().toLowerCase();
          const mapKey = emailKey ? `email:${emailKey}` : `id:${u.id}`;
          const isPrimary = u.id === 'USR-01' || (Boolean(normalizedAdminEmail) && emailKey === normalizedAdminEmail);
          resultMap.set(mapKey, {
            id: u.id,
            name: u.name,
            username: u.username,
            email: u.email || '—',
            phone: u.phone || '—',
            role: u.role,
            isActive: u.isActive,
            isPrimaryAdmin: isPrimary,
            verificationStatus:
              u.verificationStatus ||
              (isPrimary && tenant.adminEmailVerified === false
                ? 'Pending Developer Approval'
                : 'Verified'),
            requestedBy: u.requestedBy,
            requestedAt: u.requestedAt,
            approvedBy: u.approvedBy,
            approvedAt: u.approvedAt,
            rejectionReason: u.rejectionReason,
            permissions: u.permissions,
            source: 'local',
          });
        });
      } catch {
        // Ignore snapshot read issues
      }

      // 3. Merge authoritative Cloud Firestore + Staff Approval records for this tenant
      staffApprovalEntries
        .filter(
          (entry) =>
            entry.tenantSubdomain.toLowerCase() === tenant.subdomain.toLowerCase() ||
            (Boolean(tenant.ownerUid) && entry.ownerUid === tenant.ownerUid)
        )
        .forEach((entry) => {
          const u = entry.user;
          const emailKey = (u.email || '').trim().toLowerCase();
          const mapKey = emailKey ? `email:${emailKey}` : `id:${u.id}`;
          const isPrimary = u.id === 'USR-01' || (Boolean(normalizedAdminEmail) && emailKey === normalizedAdminEmail);
          resultMap.set(mapKey, {
            id: u.id,
            name: u.name,
            username: u.username,
            email: u.email || '—',
            phone: u.phone || '—',
            role: u.role,
            isActive: u.isActive,
            isPrimaryAdmin: isPrimary,
            verificationStatus: u.verificationStatus || 'Verified',
            requestedBy: u.requestedBy,
            requestedAt: u.requestedAt,
            approvedBy: u.approvedBy,
            approvedAt: u.approvedAt,
            rejectionReason: u.rejectionReason,
            permissions: u.permissions,
            source: entry.source,
            approvalEntry: entry,
          });
        });

      return Array.from(resultMap.values()).sort((a, b) => {
        if (a.isPrimaryAdmin !== b.isPrimaryAdmin) return a.isPrimaryAdmin ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    },
    [staffApprovalEntries]
  );

  const handleStaffVerificationDecision = useCallback(
    async (
      entry: TenantStaffApprovalEntry,
      status: StaffVerificationStatus,
      rejectionReason?: string
    ) => {
      setProcessingStaffKey(entry.key);
      try {
        if (entry.source === 'cloud' && entry.docId && auth.currentUser) {
          await firestoreSync.updateStaffVerificationStatus({
            docId: entry.docId,
            user: entry.user,
            status,
            actorEmail: developerEmail,
            rejectionReason,
          });
        }
        const matchedTenant = tenants.find(
          (t) => t.ownerUid === entry.ownerUid || t.subdomain === entry.tenantSubdomain
        );
        if (matchedTenant) {
          updateLocalDemoStaffVerificationStatus({
            tenant: matchedTenant,
            userId: entry.user.id,
            status,
            actorEmail: developerEmail,
            rejectionReason,
          });
        }
        setStaffApprovalEntries((prev) =>
          prev.map((item) =>
            item.key === entry.key
              ? {
                  ...item,
                  user: {
                    ...item.user,
                    verificationStatus: status,
                    isActive: status === 'Verified',
                    approvedBy: developerEmail,
                    approvedAt: new Date().toISOString(),
                    rejectionReason: status === 'Rejected' ? rejectionReason : undefined,
                  },
                }
              : item
          )
        );
        notify(
          'success',
          status === 'Verified'
            ? `Approved & verified ${entry.user.name} (${entry.user.role}) for ${entry.tenantName}.`
            : `Marked ${entry.user.name} (${entry.tenantName}) as ${status}.`
        );
      } catch (err) {
        notify(
          'error',
          err instanceof Error ? err.message : 'Unable to update staff verification status.'
        );
      } finally {
        setProcessingStaffKey(null);
      }
    },
    [developerEmail, notify, tenants]
  );

  // Measure live telemetry automatically once when unmeasured tenants first arrive
  useEffect(() => {
    if (hasAutoMeasuredRef.current) return;
    if (tenants.length > 0 && tenants.every((t) => !t.collectionBreakdown)) {
      hasAutoMeasuredRef.current = true;
      let active = true;
      void Promise.all(
        tenants.map((t) => apiClient.measureTenantTelemetry(t).catch(() => t))
      ).then((measured) => {
        if (!active) return;
        const filtered = measured.filter(
          (t) =>
            !deletedTenantKeysRef.current.has(t.id) &&
            !deletedTenantKeysRef.current.has(t.subdomain.toLowerCase())
        );
        onTenantsChange(filtered);
      });
      return () => {
        active = false;
      };
    }
  }, [tenants, onTenantsChange]);

  const handleRefreshAllTelemetry = useCallback(async () => {
    setIsRefreshingAll(true);
    try {
      const freshList = await apiClient.listAllTenants();
      const nonDeleted = freshList.filter(
        (t) =>
          !deletedTenantKeysRef.current.has(t.id) &&
          !deletedTenantKeysRef.current.has(t.subdomain.toLowerCase())
      );
      const measured = await Promise.all(
        nonDeleted.map((tenant) => apiClient.measureTenantTelemetry(tenant).catch(() => tenant))
      );
      onTenantsChange(measured);
      void loadAuditLogs();
      notify(
        'success',
        `Measured live storage, bandwidth, and network operations across ${measured.length} tenant(s).`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to refresh tenant telemetry.');
    } finally {
      setIsRefreshingAll(false);
    }
  }, [loadAuditLogs, notify, onTenantsChange]);

  const handleMeasureSingle = async (tenant: TenantRecord) => {
    setMeasuringTenantId(tenant.id);
    try {
      const updated = await apiClient.measureTenantTelemetry(tenant);
      onTenantsChange(tenants.map((t) => (t.id === updated.id ? updated : t)));
      setInspectedTenantId(updated.id);
      if (editingTenant?.id === updated.id) {
        setEditingTenant(updated);
      }
      notify('success', `Updated live telemetry for ${updated.companyName}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to inspect tenant telemetry.');
    } finally {
      setMeasuringTenantId(null);
    }
  };

  const recordOpsAudit = useCallback(
    (action: string, targetId: string, summary: string, targetType: 'tenant' | 'platform' = 'platform') => {
      void apiClient
        .recordDeveloperAuditLog({
          action: action.slice(0, 80),
          targetType,
          targetId: targetId.slice(0, 120),
          summary: summary.slice(0, 480),
        })
        .then(() => loadAuditLogs())
        .catch(() => {
          // Non-blocking audit log
        });
    },
    [loadAuditLogs]
  );

  const handleOpenCreateTenantModal = () => {
    setIsCreateOpen(true);
  };

  const handleProvisionTenantWizard = async (
    payload: CreateTenantPayload,
    onboardingProfile: TenantOnboardingProfile
  ) => {
    setIsSaving(true);
    try {
      const created = await apiClient.createTenantAsDeveloper(payload);
      deletedTenantKeysRef.current.delete(created.id);
      deletedTenantKeysRef.current.delete(created.subdomain.toLowerCase());
      const measured = await apiClient.measureTenantTelemetry(created).catch(() => created);
      const finalRecord: TenantRecord = {
        ...measured,
        authProvisionStatus: created.authProvisionStatus,
      };
      onTenantsChange(
        [...tenants, finalRecord].sort((a, b) => a.companyName.localeCompare(b.companyName))
      );

      updateOpsState((prev) => ({
        ...prev,
        onboardingProfiles: {
          ...prev.onboardingProfiles,
          [finalRecord.subdomain]: {
            ...onboardingProfile,
            subdomain: finalRecord.subdomain,
          },
        },
        tenantRollouts: {
          ...prev.tenantRollouts,
          [finalRecord.subdomain]: {
            subdomain: finalRecord.subdomain,
            currentVersion: 'v3.8.2',
            channel: 'Stable',
            rolloutStatus: 'Up to Date',
            lastUpdatedAt: new Date().toISOString(),
          },
        },
      }));

      setIsCreateOpen(false);
      setActiveSection('tenants');
      void loadAuditLogs();

      const verifyNote = created.authProvisionStatus?.verificationEmailSent
        ? ` Verification email sent to ${finalRecord.adminEmail}.`
        : created.authProvisionStatus?.notice
          ? ` ${created.authProvisionStatus.notice}`
          : '';
      notify(
        'success',
        `Onboarded "${finalRecord.companyName}" (${finalRecord.subdomain}.${APP_ROOT_DOMAIN}) with ${onboardingProfile.branches.length} branch(es) & ${onboardingProfile.assignedBrands.length} brand(s).${verifyNote}`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to onboard tenant.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveFeatureFlags = async (tenant: TenantRecord, nextModules: TenantModuleKey[]) => {
    try {
      // Automatic encrypted pre-module-change backup before modifying tenant entitlements
      const prevMode = getTenantBillingMode(tenant);
      const nextMode = nextModules.includes('billing') ? 'ird_integrated' : 'non_ird';
      const dbSnap = loadDemoTenantWorkspaceSnapshot(tenant) || storage.getDatabase();
      const backup = await createTenantBackup({
        tenant,
        databaseSnapshot: dbSnap,
        backupType: 'automatic_module_change',
        createdBy: developerEmail,
        notes: `Automatic encrypted backup before module change (${prevMode} -> ${nextMode})`,
      });

      const updated = await apiClient.updateTenantAsDeveloper(tenant.subdomain, {
        enabledModules: nextModules,
      });
      const merged: TenantRecord = {
        ...tenant,
        ...updated,
        collectionBreakdown: tenant.collectionBreakdown,
      };
      recordModuleHistory({
        tenantId: tenant.id,
        tenantSubdomain: tenant.subdomain,
        tenantName: tenant.companyName,
        previousBillingMode: prevMode,
        newBillingMode: nextMode,
        previousModules: tenant.enabledModules || [],
        newModules: nextModules,
        backupId: backup.id,
        performedBy: developerEmail,
        reason: 'Updated module entitlements via Developer Portal Feature Flags',
      });
      onTenantsChange(tenants.map((t) => (t.id === merged.id ? merged : t)));
      void loadAuditLogs();
      notify(
        'success',
        `Auto-backed up (${backup.id}) & updated modules for "${tenant.companyName}" (${nextModules.length} active modules, ${nextMode === 'ird_integrated' ? 'IRD-Integrated' : 'Non-IRD'}).`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update tenant feature flags.');
    }
  };

  const handleToggleOnboardingChecklistItem = (subdomain: string, itemId: string) => {
    const nowIso = new Date().toISOString();
    updateOpsState((prev) => {
      const existing = prev.onboardingProfiles[subdomain];
      if (!existing) return prev;
      return {
        ...prev,
        onboardingProfiles: {
          ...prev.onboardingProfiles,
          [subdomain]: {
            ...existing,
            updatedAt: nowIso,
            checklist: existing.checklist.map((item) =>
              item.id === itemId
                ? {
                    ...item,
                    completed: !item.completed,
                    completedAt: !item.completed ? nowIso : undefined,
                  }
                : item
            ),
          },
        },
      };
    });
  };

  const handleAddMigrationRecord = (record: MigrationHistoryRecord) => {
    updateOpsState((prev) => {
      const existingProfile = prev.onboardingProfiles[record.tenantSubdomain];
      const nextProfiles = existingProfile
        ? {
            ...prev.onboardingProfiles,
            [record.tenantSubdomain]: {
              ...existingProfile,
              updatedAt: new Date().toISOString(),
              checklist: existingProfile.checklist.map((c) =>
                c.id === 'chk_8' ? { ...c, completed: true, completedAt: new Date().toISOString() } : c
              ),
            },
          }
        : prev.onboardingProfiles;
      return {
        ...prev,
        migrationHistory: [record, ...prev.migrationHistory],
        onboardingProfiles: nextProfiles,
      };
    });
    recordOpsAudit(
      'DATA_MIGRATION_EXECUTED',
      record.id,
      `Imported ${record.succeededCount}/${record.totalRows} ${record.domain} records into ${record.tenantSubdomain} (checkpoint ${record.checkpointId}).`,
      'tenant'
    );
  };

  const handleRollbackMigrationRecord = (migrationId: string, rolledBackBy: string) => {
    const nowIso = new Date().toISOString();
    updateOpsState((prev) => ({
      ...prev,
      migrationHistory: prev.migrationHistory.map((item) =>
        item.id === migrationId
          ? {
              ...item,
              status: 'Rolled Back',
              rolledBackAt: nowIso,
              rolledBackBy,
              logs: [
                ...item.logs,
                {
                  time: nowIso,
                  level: 'warn',
                  message: `Rolled back to pre-migration checkpoint ${item.checkpointId} by ${rolledBackBy}.`,
                },
              ],
            }
          : item
      ),
    }));
    recordOpsAudit(
      'DATA_MIGRATION_ROLLBACK',
      migrationId,
      `Rolled back migration ${migrationId} to pre-import checkpoint.`,
      'tenant'
    );
  };

  const openManageModal = (tenant: TenantRecord, initialTab: ManageTenantTab = 'identity') => {
    setEditingTenant(tenant);
    setManageTab(initialTab);
    setEditForm({
      companyName: tenant.companyName,
      adminEmail: tenant.adminEmail || '',
      adminEmailVerified: tenant.adminEmailVerified !== false,
      panVatNumber: tenant.panVatNumber || '',
      city: tenant.city || '',
      address: tenant.address || '',
      contactNumber: tenant.contactNumber || '',
      fiscalYear: tenant.fiscalYear || '2081/2082',
      storageQuotaMb: tenant.storageQuotaMb,
      bandwidthQuotaGb: tenant.bandwidthQuotaGb,
      maxStaffUsers: tenant.maxStaffUsers || 25,
      maintenanceMode: Boolean(tenant.maintenanceMode),
      maintenanceMessage: tenant.maintenanceMessage || '',
      enabledModules:
        tenant.enabledModules && tenant.enabledModules.length > 0
          ? [...tenant.enabledModules]
          : [...DEFAULT_ENABLED_MODULES],
      notes: tenant.notes || '',
      isActive: tenant.isActive,
    });
  };

  const handleSaveEditTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTenant) return;
    setIsSaving(true);
    try {
      const updated = await apiClient.updateTenantAsDeveloper(editingTenant.subdomain, editForm);
      const merged: TenantRecord = {
        ...editingTenant,
        ...updated,
        collectionBreakdown: editingTenant.collectionBreakdown,
      };
      onTenantsChange(tenants.map((t) => (t.id === merged.id ? merged : t)));
      setEditingTenant(null);
      void loadAuditLogs();
      notify('success', `Saved full account configuration for ${merged.companyName}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update tenant.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleTenantActive = async (tenant: TenantRecord) => {
    try {
      const updated = await apiClient.updateTenantAsDeveloper(tenant.subdomain, {
        isActive: !tenant.isActive,
      });
      const merged: TenantRecord = {
        ...tenant,
        ...updated,
        collectionBreakdown: tenant.collectionBreakdown,
      };
      onTenantsChange(tenants.map((t) => (t.id === merged.id ? merged : t)));
      void loadAuditLogs();
      notify(
        'success',
        merged.isActive
          ? `Reactivated "${merged.companyName}".`
          : `Suspended "${merged.companyName}". Workspace sign-in is now paused.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to change tenant status.');
    }
  };

  const handleSendTenantPasswordReset = async (tenant: TenantRecord) => {
    const email = tenant.adminEmail?.trim();
    if (!email) {
      notify('error', `No Tenant Admin email is configured for "${tenant.companyName}".`);
      return;
    }
    setResettingEmailId(`tenant:${tenant.id}`);
    try {
      const res = await apiClient.sendPasswordReset(email, {
        type: 'tenant',
        targetId: tenant.subdomain,
        companyName: tenant.companyName,
      });
      const updatedTenants = tenants.map((t) =>
        t.id === tenant.id ? { ...t, lastPasswordResetSentAt: res.sentAt } : t
      );
      onTenantsChange(updatedTenants);
      if (editingTenant?.id === tenant.id) {
        setEditingTenant((prev) => (prev ? { ...prev, lastPasswordResetSentAt: res.sentAt } : prev));
      }
      void loadAuditLogs();
      notify('success', res.message);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      setResettingEmailId(null);
    }
  };

  const handleResetTenantTelemetry = async (tenant: TenantRecord) => {
    setIsResettingTelemetry(true);
    try {
      const updated = await apiClient.resetTenantTelemetry(tenant.subdomain);
      const merged: TenantRecord = {
        ...tenant,
        ...updated,
        collectionBreakdown: tenant.collectionBreakdown,
      };
      onTenantsChange(tenants.map((t) => (t.id === merged.id ? merged : t)));
      if (editingTenant?.id === merged.id) {
        setEditingTenant(merged);
      }
      void loadAuditLogs();
      notify('success', `Reset bandwidth & network telemetry counters for "${tenant.companyName}".`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reset tenant telemetry.');
    } finally {
      setIsResettingTelemetry(false);
    }
  };

  const handleCopyTenantUrl = async (subdomain: string) => {
    const url = `https://${subdomain}.${APP_ROOT_DOMAIN}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
      setCopiedUrlSubdomain(subdomain);
      window.setTimeout(() => {
        setCopiedUrlSubdomain((prev) => (prev === subdomain ? null : prev));
      }, 2200);
    } catch {
      notify('success', `Tenant URL: ${url}`);
    }
  };

  const handleConfirmDeleteTenant = async () => {
    if (!deletingTenant) return;
    const targetTenant = deletingTenant;
    setIsSaving(true);
    try {
      deletedTenantKeysRef.current.add(targetTenant.id);
      deletedTenantKeysRef.current.add(targetTenant.subdomain.toLowerCase());
      await apiClient.deleteTenantAsDeveloper(targetTenant.subdomain, targetTenant.id);
      onTenantsChange(
        tenants.filter(
          (t) =>
            t.id !== targetTenant.id &&
            t.subdomain.toLowerCase() !== targetTenant.subdomain.toLowerCase()
        )
      );
      if (inspectedTenantId === targetTenant.id) {
        setInspectedTenantId(null);
      }
      if (editingTenant?.id === targetTenant.id) {
        setEditingTenant(null);
      }
      void loadAuditLogs();
      notify('success', `Removed tenant "${targetTenant.companyName}" from the platform registry.`);
      setDeletingTenant(null);
    } catch (err) {
      deletedTenantKeysRef.current.delete(targetTenant.id);
      deletedTenantKeysRef.current.delete(targetTenant.subdomain.toLowerCase());
      notify('error', err instanceof Error ? err.message : 'Failed to delete tenant.');
    } finally {
      setIsSaving(false);
    }
  };

  // Developer Account CRUD Handlers
  const handleOpenAddDevModal = () => {
    setNewDevForm({ ...DEFAULT_NEW_DEV_FORM });
    setDevConfirmPassword('');
    setShowDevPassword(false);
    setShowAdvancedDevUid(false);
    setIsAddDevOpen(true);
  };

  const handleAddDeveloperSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((newDevForm.password || '').length < 8) {
      notify('error', 'Developer account password must be at least 8 characters long.');
      return;
    }
    if (newDevForm.password !== devConfirmPassword) {
      notify('error', 'Developer password and Confirm Password do not match.');
      return;
    }
    setIsSaving(true);
    try {
      const created = await apiClient.addDeveloperAccount(newDevForm);
      setDeveloperAccounts((prev) => [...prev, created]);
      setIsAddDevOpen(false);
      setNewDevForm({ ...DEFAULT_NEW_DEV_FORM });
      setDevConfirmPassword('');
      void loadAuditLogs();

      const verifyNote = created.authProvisionStatus?.verificationEmailSent
        ? ` Verification email sent to ${created.email}.`
        : created.authProvisionStatus?.notice
          ? ` ${created.authProvisionStatus.notice}`
          : '';
      notify(
        'success',
        `Added developer account "${created.name}" (${created.email}).${verifyNote}`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to add developer account.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendDeveloperPasswordReset = async (dev: DeveloperAccount) => {
    setResettingEmailId(`dev:${dev.uid}`);
    try {
      const res = await apiClient.sendPasswordReset(dev.email, {
        type: 'developer',
        targetId: dev.uid,
      });
      setDeveloperAccounts((prev) =>
        prev.map((d) => (d.uid === dev.uid ? { ...d, lastPasswordResetSentAt: res.sentAt } : d))
      );
      void loadAuditLogs();
      notify('success', res.message);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      setResettingEmailId(null);
    }
  };

  const handleToggleDeveloperActive = async (dev: DeveloperAccount) => {
    try {
      const updated = await apiClient.updateDeveloperAccount(dev.uid, {
        isActive: !dev.isActive,
      });
      setDeveloperAccounts((prev) => prev.map((d) => (d.uid === dev.uid ? { ...d, ...updated } : d)));
      notify(
        'success',
        updated.isActive
          ? `Reactivated developer account ${dev.email}.`
          : `Suspended developer account ${dev.email}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update developer account.');
    }
  };

  const handleToggleDeveloperVerifiedSandbox = async (dev: DeveloperAccount) => {
    try {
      const nextVerified = !(dev.emailVerified !== false);
      const updated = await apiClient.updateDeveloperAccount(dev.uid, {
        emailVerified: nextVerified,
      });
      setDeveloperAccounts((prev) => prev.map((d) => (d.uid === dev.uid ? { ...d, ...updated } : d)));
      notify(
        'success',
        nextVerified
          ? `Marked ${dev.email} as email verified.`
          : `Marked ${dev.email} as pending email verification.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update verification status.');
    }
  };

  const handleUpdateDeveloperRole = async (dev: DeveloperAccount, nextRole: DeveloperRole) => {
    try {
      const updated = await apiClient.updateDeveloperAccount(dev.uid, { role: nextRole });
      setDeveloperAccounts((prev) => prev.map((d) => (d.uid === dev.uid ? { ...d, ...updated } : d)));
      notify('success', `Updated role for ${dev.email} to ${nextRole}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update developer role.');
    }
  };

  const handleConfirmDeleteDeveloper = async () => {
    if (!deletingDev) return;
    setIsSaving(true);
    try {
      await apiClient.deleteDeveloperAccount(deletingDev.uid);
      setDeveloperAccounts((prev) => prev.filter((d) => d.uid !== deletingDev.uid));
      void loadAuditLogs();
      notify('success', `Removed developer account "${deletingDev.email}".`);
      setDeletingDev(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to delete developer account.');
    } finally {
      setIsSaving(false);
    }
  };

  const toggleEditModule = (moduleKey: TenantModuleKey) => {
    setEditForm((prev) => {
      const current = prev.enabledModules || [...DEFAULT_ENABLED_MODULES];
      const next = toggleTenantModuleWithDependencies(current, moduleKey);
      return { ...prev, enabledModules: next };
    });
  };

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenants.filter((t) => {
      if (statusFilter === 'active' && (!t.isActive || t.maintenanceMode)) return false;
      if (statusFilter === 'maintenance' && !t.maintenanceMode) return false;
      if (statusFilter === 'suspended' && t.isActive) return false;
      if (!q) return true;
      return (
        t.companyName.toLowerCase().includes(q) ||
        t.subdomain.toLowerCase().includes(q) ||
        (t.adminEmail || '').toLowerCase().includes(q) ||
        (t.panVatNumber || '').toLowerCase().includes(q) ||
        (t.city || '').toLowerCase().includes(q)
      );
    });
  }, [tenants, searchQuery, statusFilter]);

  const filteredAuditLogs = useMemo(() => {
    if (auditFilter === 'all') return auditLogs;
    return auditLogs.filter((l) => l.targetType === auditFilter);
  }, [auditLogs, auditFilter]);

  const fleetTotals = useMemo(() => {
    let activeCount = 0;
    let maintenanceCount = 0;
    let totalStorageBytes = 0;
    let totalStorageQuotaMb = 0;
    let totalBandwidthBytes = 0;
    let totalBandwidthQuotaGb = 0;
    let totalNetworkRequests = 0;
    let totalReads = 0;
    let totalWrites = 0;
    let totalDocs = 0;

    tenants.forEach((t) => {
      if (t.isActive) activeCount += 1;
      if (t.maintenanceMode) maintenanceCount += 1;
      totalStorageBytes += t.storageUsedBytes || 0;
      totalStorageQuotaMb += t.storageQuotaMb || 0;
      totalBandwidthBytes += t.bandwidthUsedBytes || 0;
      totalBandwidthQuotaGb += t.bandwidthQuotaGb || 0;
      totalNetworkRequests += t.networkRequestsCount || 0;
      totalReads += t.readOpsCount || 0;
      totalWrites += t.writeOpsCount || 0;
      totalDocs += t.docCount || 0;
    });

    const storagePct =
      totalStorageQuotaMb > 0
        ? Math.min(100, (totalStorageBytes / (totalStorageQuotaMb * 1024 * 1024)) * 100)
        : 0;
    const bandwidthPct =
      totalBandwidthQuotaGb > 0
        ? Math.min(100, (totalBandwidthBytes / (totalBandwidthQuotaGb * 1024 * 1024 * 1024)) * 100)
        : 0;

    return {
      activeCount,
      maintenanceCount,
      suspendedCount: tenants.length - activeCount,
      totalStorageBytes,
      totalStorageQuotaMb,
      storagePct,
      totalBandwidthBytes,
      totalBandwidthQuotaGb,
      bandwidthPct,
      totalNetworkRequests,
      totalReads,
      totalWrites,
      totalDocs,
    };
  }, [tenants]);

  const telemetryChartData = useMemo(() => {
    return tenants.map((t) => ({
      name: t.subdomain,
      company: t.companyName,
      storageKb: Number(((t.storageUsedBytes || 0) / 1024).toFixed(1)),
      bandwidthMb: Number(((t.bandwidthUsedBytes || 0) / (1024 * 1024)).toFixed(2)),
      reads: t.readOpsCount || 0,
      writes: t.writeOpsCount || 0,
    }));
  }, [tenants]);

  const inspectedTenant = useMemo(
    () => tenants.find((t) => t.id === inspectedTenantId) || tenants[0] || null,
    [tenants, inspectedTenantId]
  );

  const openSupportCount = opsState.supportTickets.filter(
    (t) => t.status !== 'Resolved' && t.status !== 'Closed'
  ).length;

  const pendingStaffApprovalCount = staffApprovalEntries.filter(
    (entry) => entry.user.verificationStatus === 'Pending Developer Approval'
  ).length;

  const navGroups: Array<{
    groupLabel: string;
    items: Array<{
      id: DeveloperPortalSection;
      label: string;
      icon: React.FC<{ className?: string }>;
      count?: number;
    }>;
  }> = [
    {
      groupLabel: 'Platform & Tenants',
      items: [
        { id: 'overview', label: 'Overview & Telemetry', icon: BarChart3 },
        { id: 'tenants', label: 'Tenants & Onboarding', icon: Building2, count: tenants.length },
        { id: 'backup_migration', label: 'Backup & Migration', icon: HardDrive, count: listTenantBackups().length },
        { id: 'staff_approvals', label: 'Staff Approvals', icon: UserCheck, count: pendingStaffApprovalCount },
        { id: 'feature_flags', label: 'Feature Flags', icon: ToggleRight },
        { id: 'migration', label: 'Data Migration Centre', icon: FileSpreadsheet, count: opsState.migrationHistory.length },
      ],
    },
    {
      groupLabel: 'Operations & Engineering',
      items: [
        { id: 'support', label: 'Live Technical Support', icon: Headphones, count: openSupportCount },
        { id: 'api_hub', label: 'API & Integration Hub', icon: Plug },
        { id: 'health', label: 'System Health', icon: HeartPulse },
      ],
    },
    {
      groupLabel: 'Releases, Docs & Access',
      items: [
        { id: 'releases', label: 'Releases & Updates', icon: Rocket },
        { id: 'knowledge', label: 'Knowledge Base', icon: BookOpen },
        { id: 'developers', label: 'Developer Accounts', icon: Users, count: developerAccounts.length },
        { id: 'audit', label: 'Governance Audit Log', icon: ClipboardList, count: auditLogs.length },
      ],
    },
  ];

  const sectionTitles: Record<DeveloperPortalSection, { title: string; subtitle: string }> = {
    overview: {
      title: 'Platform Telemetry Overview',
      subtitle: `Storage, bandwidth, and network read/write activity across ${APP_ROOT_DOMAIN} tenants`,
    },
    tenants: {
      title: 'Client Tenants & Workshop Onboarding',
      subtitle: 'Provision workshops, brands, financial settings, onboarding checklists & recovery',
    },
    backup_migration: {
      title: 'Tenant Backup Vault & Zero-Loss Migration',
      subtitle: 'AES-256-GCM encrypted per-tenant backups, SHA-256 verification, verified restore & Non-IRD ↔ IRD transitions',
    },
    staff_approvals: {
      title: 'Tenant Staff Verification & Approvals',
      subtitle: 'Review and verify new workshop staff accounts submitted by tenant admins & co-admins',
    },
    feature_flags: {
      title: 'Feature Flag & Module Management',
      subtitle: 'Enable or disable ERP modules per workshop tenant with automatic pre-change encrypted backup',
    },
    migration: {
      title: 'Data Migration Centre',
      subtitle: '7-step guided legacy DMS, Excel, CSV & SQL import with validation, checkpoints & rollback',
    },
    support: {
      title: 'Live Technical Support Desk',
      subtitle: 'Live chat, priority SLA tickets, file attachments, remote sessions & dev escalation',
    },
    api_hub: {
      title: 'API & Integration Hub',
      subtitle: 'Scoped API keys, HMAC webhooks, IRD/Fonepay/SMS integrations, request logs & sandbox',
    },
    health: {
      title: 'System Health & Diagnostics',
      subtitle: 'App, database, integration & workshop config fault isolation, backups & performance',
    },
    releases: {
      title: 'Release & Update Management',
      subtitle: 'System versions, release notes, maintenance windows & workshop-specific rollout control',
    },
    knowledge: {
      title: 'Knowledge Base & Documentation',
      subtitle: 'Searchable developer guides, API docs, database schema, error playbooks & video tutorials',
    },
    developers: {
      title: 'Developer Accounts & Access Settings',
      subtitle: 'Provision verified developer accounts with passwords, roles, and password recovery',
    },
    audit: {
      title: 'Platform Governance Audit Log',
      subtitle: 'Immutable record of tenant onboarding, migrations, feature flags, resets & access updates',
    },
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-[#0F172A] font-sans">
      {/* Mobile Sidebar Backdrop */}
      {isMobileSidebarOpen && (
        <div
          className="fixed inset-0 bg-[#0F172A]/45 backdrop-blur-xs z-40 lg:hidden"
          onClick={() => setIsMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Standalone Developer Portal Left Sidebar — Pure White Surface for Logo Clarity */}
      <aside
        className={`fixed top-0 left-0 bottom-0 z-40 w-64 bg-[#FFFFFF] text-[#0F172A] border-r border-[#E2E8F0] flex flex-col transition-transform duration-200 ${
          isMobileSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-4 py-4 border-b border-[#E2E8F0] flex items-center justify-between shrink-0 gap-2 bg-[#FFFFFF]">
          <div className="min-w-0 flex-1 flex items-center">
            <BrandLogo size="md" className="h-10 sm:h-11 w-auto max-w-full" />
          </div>

          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9]"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-3.5 space-y-4 overflow-y-auto scrollbar-clean">
          {navGroups.map((group) => (
            <div key={group.groupLabel} className="space-y-1">
              <p className="px-3 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                {group.groupLabel}
              </p>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    id={`dev-nav-${item.id}`}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setIsMobileSidebarOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] transition-colors cursor-pointer group ${
                      active
                        ? 'bg-[#2450e6] text-white font-semibold shadow-xs'
                        : 'text-[#334155] hover:text-[#0F172A] hover:bg-[#F1F5F9] font-medium'
                    }`}
                  >
                    <div className="flex items-center space-x-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-white' : 'text-[#64748B] group-hover:text-[#2450e6]'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {typeof item.count === 'number' && (
                      <span
                        className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded font-semibold ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-[#EEF2FF] text-[#2450e6] border border-[#C7D2FE]'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Strict Isolation Notice */}
        <div className="mx-3 mb-3 p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] text-[#475569] leading-relaxed">
          <p className="font-semibold text-[#0F172A] mb-1 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-[#2450e6]" />
            <span>Isolated Boundary</span>
          </p>
          Tenant workspaces are strictly separated. Authenticate on the Workspace Sign-In page to enter a client tenant.
        </div>

        {/* Developer Account Footer */}
        <div className="p-3 border-t border-[#E2E8F0] bg-[#F8FAFC] space-y-2">
          <div className="flex items-center justify-between p-2 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0]">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#0F172A] truncate">{developerName}</p>
              <p className="text-[11px] text-[#64748B] truncate">{developerEmail}</p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="p-1.5 text-[#64748B] hover:text-[#DC2626] hover:bg-red-50 rounded-md transition cursor-pointer shrink-0"
              title="Log Out of Developer Portal"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Standalone Developer Shell */}
      <div className="lg:pl-64 flex flex-col min-h-screen min-w-0 w-full">
        {/* Top Portal Header — Pure White SAP/Salesforce Breadcrumb Bar */}
        <header className="sticky top-0 z-20 bg-[#FFFFFF] border-b border-[#E2E8F0] h-14 sm:h-16 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-[#E2E8F0] text-[#0F172A] hover:bg-[#F4F6F9] shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <BrandLogo size="xs" className="lg:hidden" />
            <div className="min-w-0">
              <div className="hidden sm:flex items-center space-x-1.5 text-[11px] text-[#64748B]">
                <span className="font-semibold text-[#2450e6]">Developer Console</span>
                <span className="text-[#CBD5E1]">/</span>
                <span className="truncate">{sectionTitles[activeSection].title}</span>
              </div>
              <h2 className="text-sm sm:text-base font-semibold text-[#0F172A] tracking-tight truncate">
                {sectionTitles[activeSection].title}
              </h2>
            </div>
          </div>

          <div className="flex items-center space-x-1.5 sm:space-x-2 shrink-0">
            {isDemoMode && (
              <span className="hidden xl:inline-block text-[11px] font-mono text-[#2450e6] font-semibold px-2.5 py-1 rounded-md bg-[#EEF2FF] border border-[#C7D2FE]">
                Sandbox
              </span>
            )}

            <button
              type="button"
              onClick={handleRefreshAllTelemetry}
              disabled={isRefreshingAll}
              className="min-h-[36px] inline-flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-xs font-medium text-[#0F172A] transition cursor-pointer whitespace-nowrap disabled:opacity-60"
              title="Refresh Live Telemetry"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#2450e6] ${isRefreshingAll ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">{isRefreshingAll ? 'Measuring...' : 'Refresh Telemetry'}</span>
            </button>

            <button
              type="button"
              onClick={onGoToPublicWebsite}
              className="hidden sm:inline-flex min-h-[36px] items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-xs font-medium text-[#475569] hover:text-[#0F172A] transition cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-[#2450e6]" />
              <span className="hidden md:inline">Website</span>
            </button>

            <button
              id="dev-btn-logout"
              type="button"
              onClick={onLogout}
              className="min-h-[36px] inline-flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-red-50 text-xs font-medium text-[#DC2626] transition cursor-pointer whitespace-nowrap"
              title="Logout"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 min-w-0 w-full max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5 sm:space-y-6 overflow-x-clip">
          {/* Feedback Banner */}
          {bannerMessage && (
            <div
              className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
                bannerMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-[#16A34A]'
                  : 'bg-red-50 border-red-200 text-[#DC2626]'
              }`}
            >
              <span className="leading-relaxed">{bannerMessage.text}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                className="p-1 hover:opacity-75 cursor-pointer shrink-0"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* =================================================================
              SECTION 1: OVERVIEW & TELEMETRY
              ================================================================= */}
          {activeSection === 'overview' && (
            <div className="space-y-5">
              {/* Top Action Bar */}
              <div className="bg-[#FFFFFF] rounded-xl border border-[#E2E8F0] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#0F172A]">Platform Fleet Operations</p>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Live metrics aggregated across <strong className="text-[#0F172A] font-mono tabular-nums">{tenants.length}</strong> client workspaces and{' '}
                    <strong className="text-[#0F172A] font-mono tabular-nums">{developerAccounts.filter((d) => d.isActive).length}</strong> active developer accounts.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      downloadJsonFile(
                        `autocraft-fleet-report-${new Date().toISOString().slice(0, 10)}.json`,
                        {
                          exportedAt: new Date().toISOString(),
                          exportedBy: developerEmail,
                          totals: fleetTotals,
                          tenants,
                        }
                      )
                    }
                    className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F172A] text-xs font-medium transition cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 text-[#2450e6]" />
                    <span>Export Fleet JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenCreateTenantModal}
                    className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shadow-xs"
                  >
                    <Plus className="w-4 h-4 text-white" />
                    <span>Onboard New Tenant</span>
                  </button>
                </div>
              </div>

              {/* 4-Column Platform-Wide KPI Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#64748B]">
                    <span className="font-medium">Provisioned Tenants</span>
                    <Building2 className="w-4 h-4 text-[#2450e6]" />
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums">
                      {fleetTotals.activeCount}
                    </span>
                    <span className="text-xs text-[#64748B] font-mono tabular-nums">
                      / {tenants.length} total
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B]">
                    {fleetTotals.maintenanceCount > 0
                      ? `${fleetTotals.maintenanceCount} maintenance · `
                      : ''}
                    {fleetTotals.suspendedCount > 0
                      ? `${fleetTotals.suspendedCount} suspended · ${formatNumber(fleetTotals.totalDocs)} docs`
                      : `${formatNumber(fleetTotals.totalDocs)} cloud docs`}
                  </p>
                </div>

                <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#64748B]">
                    <span className="font-medium">Total Storage Used</span>
                    <HardDrive className="w-4 h-4 text-[#2450e6]" />
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums">
                      {formatBytes(fleetTotals.totalStorageBytes)}
                    </span>
                    <span className="text-xs text-[#64748B] font-mono tabular-nums">
                      / {(fleetTotals.totalStorageQuotaMb / 1024).toFixed(1)} GB
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-[#F1F5F9] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0EA5E9] rounded-full"
                      style={{ width: `${Math.max(2, fleetTotals.storagePct)}%` }}
                    />
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#64748B]">
                    <span className="font-medium">Bandwidth Transfer</span>
                    <Network className="w-4 h-4 text-[#0284C7]" />
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums">
                      {formatBytes(fleetTotals.totalBandwidthBytes)}
                    </span>
                    <span className="text-xs text-[#64748B] font-mono tabular-nums">
                      / {formatNumber(fleetTotals.totalBandwidthQuotaGb)} GB
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-[#F1F5F9] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#2450e6] rounded-full"
                      style={{ width: `${Math.max(2, fleetTotals.bandwidthPct)}%` }}
                    />
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#64748B]">
                    <span className="font-medium">Network Operations</span>
                    <Activity className="w-4 h-4 text-[#16A34A]" />
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold text-[#0F172A] font-mono tabular-nums">
                      {formatNumber(fleetTotals.totalNetworkRequests)}
                    </span>
                    <span className="text-xs text-[#64748B]">requests</span>
                  </div>
                  <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                    {formatNumber(fleetTotals.totalReads)} reads · {formatNumber(fleetTotals.totalWrites)} writes
                  </p>
                </div>
              </div>

              {/* Resource Telemetry Charts */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
                  <div className="mb-4">
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Storage (KB) &amp; Bandwidth (MB) by Tenant
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Measured Firestore document footprint and cumulative transfer per workspace
                    </p>
                  </div>
                  <div className="h-64 w-full min-w-0 overflow-hidden">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={60}>
                      <BarChart data={telemetryChartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                        <Tooltip
                          contentStyle={{
                            borderRadius: '10px',
                            border: '1px solid #E2E8F0',
                            fontSize: '12px',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Bar dataKey="storageKb" name="Storage (KB)" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="bandwidthMb" name="Bandwidth (MB)" fill="#2450e6" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
                  <div className="mb-4">
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Network Operations (Reads vs Writes)
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Firestore read and write operations tracked per tenant workspace
                    </p>
                  </div>
                  <div className="h-64 w-full min-w-0 overflow-hidden">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={60}>
                      <BarChart data={telemetryChartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                        <Tooltip
                          contentStyle={{
                            borderRadius: '10px',
                            border: '1px solid #E2E8F0',
                            fontSize: '12px',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Bar dataKey="reads" name="Read Ops" stackId="ops" fill="#0284C7" radius={[0, 0, 0, 0]} />
                        <Bar dataKey="writes" name="Write Ops" stackId="ops" fill="#16A34A" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Quick Jump Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">Data Migration Centre</h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Run 7-step legacy DMS, CSV, or SQL imports with validation &amp; rollback checkpoints.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSection('migration')}
                    className="px-3.5 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    Open Migration
                  </button>
                </div>

                <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">Live Technical Support</h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      {openSupportCount} open ticket(s) with SLA response timers, live chat &amp; remote sessions.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSection('support')}
                    className="px-3.5 py-2 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F172A] text-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    Open Support
                  </button>
                </div>

                <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">Feature Flags &amp; API Hub</h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Toggle per-tenant ERP modules or manage IRD, Fonepay &amp; SMS integrations.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveSection('feature_flags')}
                    className="px-3.5 py-2 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F172A] text-xs font-semibold shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    Feature Flags
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 2: CLIENT TENANTS & FULL ACCOUNT CONTROL
              ================================================================= */}
          {activeSection === 'tenants' && (
            <div className="space-y-6">
              <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Client Tenants Directory ({filteredTenants.length})
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Provisioned tenants run on &lt;company&gt;.{APP_ROOT_DOMAIN}. Control identity, modules, quotas, maintenance mode, and password recovery below.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search company, subdomain, admin..."
                        className="pl-8 pr-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2450e6] w-56"
                      />
                    </div>

                    <div className="flex items-center p-1 bg-[#F1F5F9] rounded-lg">
                      {(['all', 'active', 'maintenance', 'suspended'] as const).map((tab) => (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setStatusFilter(tab)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap ${
                            statusFilter === tab
                              ? 'bg-white text-[#0F172A] shadow-xs'
                              : 'text-[#64748B] hover:text-[#0F172A]'
                          }`}
                        >
                          {tab}
                        </button>
                      ))}
                    </div>

                    <button
                      id="btn-dev-onboard-tenant"
                      type="button"
                      onClick={handleOpenCreateTenantModal}
                      className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#0EA5E9]" />
                      <span>Onboard New Tenant</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold text-[#64748B]">
                        <th className="py-3 px-4">Tenant &amp; Admin Verification</th>
                        <th className="py-3 px-4">Status &amp; Modules</th>
                        <th className="py-3 px-4 text-right">Storage Used / Quota</th>
                        <th className="py-3 px-4 text-right">Bandwidth &amp; Network</th>
                        <th className="py-3 px-4 text-right">Docs / Staff Limit</th>
                        <th className="py-3 px-4 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] text-xs">
                      {filteredTenants.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-[#64748B]">
                            No tenants match your filter. Click &ldquo;Onboard New Tenant&rdquo; to provision a client workspace.
                          </td>
                        </tr>
                      ) : (
                        filteredTenants.map((tenant) => {
                          const storagePct = Math.min(
                            100,
                            ((tenant.storageUsedBytes || 0) /
                              Math.max(1, tenant.storageQuotaMb * 1024 * 1024)) *
                              100
                          );
                          const bandwidthPct = Math.min(
                            100,
                            ((tenant.bandwidthUsedBytes || 0) /
                              Math.max(1, tenant.bandwidthQuotaGb * 1024 * 1024 * 1024)) *
                              100
                          );
                          const moduleCount = (tenant.enabledModules || DEFAULT_ENABLED_MODULES).length;
                          const isVerified = tenant.adminEmailVerified !== false;
                          const isSendingReset = resettingEmailId === `tenant:${tenant.id}`;

                          return (
                            <tr
                              key={tenant.id}
                              className={`hover:bg-[#F8FAFC] transition-colors ${
                                inspectedTenant?.id === tenant.id ? 'bg-sky-50/40' : ''
                              }`}
                            >
                              <td className="py-3.5 px-4">
                                <div className="font-bold text-[#0F172A]">{tenant.companyName}</div>
                                <div className="text-[11px] text-[#64748B] font-mono mt-0.5 flex flex-wrap items-center gap-x-1.5">
                                  <Globe className="w-3 h-3 text-[#0284C7] shrink-0" />
                                  <span>
                                    {tenant.subdomain}.{APP_ROOT_DOMAIN}
                                  </span>
                                  {tenant.panVatNumber && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>PAN {tenant.panVatNumber}</span>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleCopyTenantUrl(tenant.subdomain)}
                                    className="text-[#64748B] hover:text-[#0284C7] p-0.5 cursor-pointer"
                                    title="Copy workspace URL"
                                  >
                                    {copiedUrlSubdomain === tenant.subdomain ? (
                                      <Check className="w-3 h-3 text-[#16A34A]" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                </div>
                                {tenant.adminEmail && (
                                  <div className="text-[11px] text-[#64748B] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <span>
                                      Admin: <span className="text-[#0F172A]">{tenant.adminEmail}</span>
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1 font-semibold ${
                                        isVerified ? 'text-[#16A34A]' : 'text-[#D97706]'
                                      }`}
                                    >
                                      {isVerified ? (
                                        <>
                                          <MailCheck className="w-3 h-3" />
                                          <span>Verified</span>
                                        </>
                                      ) : (
                                        <>
                                          <AlertTriangle className="w-3 h-3" />
                                          <span>Pending Verification</span>
                                        </>
                                      )}
                                    </span>
                                  </div>
                                )}
                              </td>

                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <div
                                  className={`text-[11px] font-semibold inline-flex items-center gap-1 ${
                                    !tenant.isActive
                                      ? 'text-[#DC2626]'
                                      : tenant.maintenanceMode
                                        ? 'text-[#D97706]'
                                        : 'text-[#16A34A]'
                                  }`}
                                >
                                  {!tenant.isActive ? (
                                    <>
                                      <PauseCircle className="w-3.5 h-3.5" />
                                      <span>Suspended</span>
                                    </>
                                  ) : tenant.maintenanceMode ? (
                                    <>
                                      <Wrench className="w-3.5 h-3.5" />
                                      <span>Maintenance Mode</span>
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Active</span>
                                    </>
                                  )}
                                </div>
                                <div className="text-[11px] text-[#64748B] mt-1 flex items-center gap-1">
                                  <Layers className="w-3 h-3 text-[#0284C7]" />
                                  <span>
                                    {moduleCount} / {ALL_TENANT_MODULES.length} ERP modules
                                  </span>
                                </div>
                                {(() => {
                                  const profile = opsState.onboardingProfiles[tenant.subdomain];
                                  if (!profile) return null;
                                  const done = profile.checklist.filter((c) => c.completed).length;
                                  const total = profile.checklist.length;
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => openManageModal(tenant, 'onboarding')}
                                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-mono text-[#0284C7] hover:underline cursor-pointer"
                                    >
                                      <ListChecks className="w-3 h-3" />
                                      <span>
                                        Onboarding {done}/{total}
                                      </span>
                                    </button>
                                  );
                                })()}
                              </td>

                              <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                <div className="font-mono font-semibold text-[#0F172A] tabular-nums">
                                  {formatBytes(tenant.storageUsedBytes)}
                                  <span className="text-[#64748B] font-normal">
                                    {' '}
                                    / {tenant.storageQuotaMb >= 1024 ? `${(tenant.storageQuotaMb / 1024).toFixed(1)} GB` : `${tenant.storageQuotaMb} MB`}
                                  </span>
                                </div>
                                <div className="w-28 ml-auto h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden mt-1.5">
                                  <div
                                    className={`h-full rounded-full ${
                                      storagePct > 85 ? 'bg-[#DC2626]' : 'bg-[#0EA5E9]'
                                    }`}
                                    style={{ width: `${Math.max(2, storagePct)}%` }}
                                  />
                                </div>
                              </td>

                              <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                <div className="font-mono font-semibold text-[#0F172A] tabular-nums">
                                  {formatBytes(tenant.bandwidthUsedBytes)}
                                  <span className="text-[#64748B] font-normal">
                                    {' '}
                                    / {tenant.bandwidthQuotaGb} GB
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
                                  {formatNumber(tenant.networkRequestsCount)} req · {formatNumber(tenant.readOpsCount)}R / {formatNumber(tenant.writeOpsCount)}W
                                </div>
                                <div className="w-28 ml-auto h-1 bg-[#E2E8F0] rounded-full overflow-hidden mt-1">
                                  <div
                                    className="h-full bg-[#2450e6] rounded-full"
                                    style={{ width: `${Math.max(2, bandwidthPct)}%` }}
                                  />
                                </div>
                              </td>

                              <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono tabular-nums">
                                <div className="font-semibold text-[#0F172A]">
                                  {formatNumber(tenant.docCount)} docs
                                </div>
                                {(() => {
                                  const tenantUsers = getTenantUsersDirectory(tenant);
                                  const pendingUsers = tenantUsers.filter(
                                    (u) => u.verificationStatus === 'Pending Developer Approval'
                                  ).length;
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => openManageModal(tenant, 'users')}
                                      className="text-[11px] text-[#2450e6] hover:underline mt-0.5 inline-flex items-center gap-1 cursor-pointer"
                                      title="View all user accounts in this tenant"
                                    >
                                      <span>
                                        {Math.max(tenant.activeUsersCount || 1, tenantUsers.length)} / {tenant.maxStaffUsers || 25} users
                                      </span>
                                      {pendingUsers > 0 && (
                                        <span className="px-1 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                                          {pendingUsers} pending
                                        </span>
                                      )}
                                    </button>
                                  );
                                })()}
                              </td>

                              <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => onOpenTenantSignIn(tenant.subdomain)}
                                    title="Open Workspace Login for this tenant (requires Developer credentials)"
                                    className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-[11px] font-semibold transition cursor-pointer"
                                  >
                                    <span>Workspace Login</span>
                                    <ExternalLink className="w-3 h-3 text-[#0EA5E9]" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => openManageModal(tenant, 'users')}
                                    title="Inspect all user accounts & details for this tenant"
                                    className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#EEF2FF] text-[#2450e6] text-[11px] font-semibold transition cursor-pointer"
                                  >
                                    <Users className="w-3.5 h-3.5" />
                                    <span>Users ({getTenantUsersDirectory(tenant).length})</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => openManageModal(tenant, 'identity')}
                                    title="Full Tenant Controls (Identity, Security, Modules, Quotas, Telemetry)"
                                    className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F172A] text-[11px] font-semibold transition cursor-pointer"
                                  >
                                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#0284C7]" />
                                    <span>Manage</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleSendTenantPasswordReset(tenant)}
                                    disabled={isSendingReset}
                                    title={`Send Forgot Password Reset Email to ${tenant.adminEmail || 'admin'}`}
                                    className="p-1.5 rounded-lg border border-[#E2E8F0] hover:bg-sky-50 text-[#0284C7] transition cursor-pointer disabled:opacity-50"
                                  >
                                    {isSendingReset ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Mail className="w-3.5 h-3.5" />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleMeasureSingle(tenant)}
                                    disabled={measuringTenantId === tenant.id}
                                    title="Inspect Live Per-Collection Storage"
                                    className="p-1.5 rounded-lg border border-[#E2E8F0] hover:bg-[#F1F5F9] text-[#2450e6] transition cursor-pointer disabled:opacity-50"
                                  >
                                    {measuringTenantId === tenant.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0284C7]" />
                                    ) : (
                                      <Database className="w-3.5 h-3.5" />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleToggleTenantActive(tenant)}
                                    title={tenant.isActive ? 'Suspend Tenant' : 'Activate Tenant'}
                                    className={`p-1.5 rounded-lg border border-[#E2E8F0] transition cursor-pointer ${
                                      tenant.isActive
                                        ? 'hover:bg-amber-50 text-[#D97706]'
                                        : 'hover:bg-emerald-50 text-[#16A34A]'
                                    }`}
                                  >
                                    {tenant.isActive ? (
                                      <PauseCircle className="w-3.5 h-3.5" />
                                    ) : (
                                      <PlayCircle className="w-3.5 h-3.5" />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setDeletingTenant(tenant)}
                                    title="Remove Tenant from Registry"
                                    className="p-1.5 rounded-lg border border-[#E2E8F0] hover:bg-red-50 text-[#DC2626] transition cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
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

              {/* Live Per-Collection Storage Inspector */}
              {inspectedTenant && (
                <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#0F172A]">
                        Storage Breakdown — {inspectedTenant.companyName}{' '}
                        <span className="font-mono text-xs text-[#0284C7] font-normal">
                          ({inspectedTenant.subdomain}.{APP_ROOT_DOMAIN})
                        </span>
                      </h3>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        Exact document counts and UTF-8 serialized byte usage across every Firestore collection
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openManageModal(inspectedTenant, 'security')}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-xs font-semibold text-[#0F172A] transition cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-[#0284C7]" />
                        <span>Security &amp; Reset</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMeasureSingle(inspectedTenant)}
                        disabled={measuringTenantId === inspectedTenant.id}
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-xs font-semibold text-[#0F172A] transition cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 text-[#0284C7] ${
                            measuringTenantId === inspectedTenant.id ? 'animate-spin' : ''
                          }`}
                        />
                        <span>Recalculate Bytes</span>
                      </button>
                    </div>
                  </div>

                  {inspectedTenant.collectionBreakdown && inspectedTenant.collectionBreakdown.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                      {inspectedTenant.collectionBreakdown.map((item) => (
                        <div
                          key={item.collection}
                          className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3"
                        >
                          <p className="text-xs font-semibold text-[#0F172A] truncate">{item.label}</p>
                          <div className="flex items-baseline justify-between mt-1.5 font-mono tabular-nums">
                            <span className="text-sm font-bold text-[#2450e6]">
                              {formatBytes(item.bytes)}
                            </span>
                            <span className="text-[11px] text-[#64748B]">{item.docs} docs</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-[#64748B] py-4 text-center bg-[#F8FAFC] rounded-lg border border-dashed border-[#CBD5E1]">
                      Click &ldquo;Recalculate Bytes&rdquo; to inspect collection-level storage for this tenant.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* =================================================================
              SECTION 3: DEVELOPER ACCOUNTS SETTINGS
              ================================================================= */}
          {activeSection === 'developers' && (
            <div className="space-y-6">
              <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F172A]">
                      Authorized Developer Accounts ({developerAccounts.length})
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      New developer accounts are provisioned with a password and automatic email verification before signing in.
                    </p>
                  </div>

                  <button
                    id="btn-dev-add-account"
                    type="button"
                    onClick={handleOpenAddDevModal}
                    className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-[#0EA5E9]" />
                    <span>Add Developer Account</span>
                  </button>
                </div>

                {isLoadingDevs ? (
                  <div className="py-12 flex items-center justify-center text-xs text-[#64748B] gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#0284C7]" />
                    <span>Loading developer accounts...</span>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold text-[#64748B]">
                          <th className="py-3 px-4">Developer &amp; Email</th>
                          <th className="py-3 px-4">Email Verification</th>
                          <th className="py-3 px-4">Role</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] text-xs">
                        {developerAccounts.map((dev) => {
                          const isVerified = dev.emailVerified !== false;
                          const isSendingReset = resettingEmailId === `dev:${dev.uid}`;
                          return (
                            <tr key={dev.uid} className="hover:bg-[#F8FAFC] transition-colors">
                              <td className="py-3.5 px-4">
                                <div className="font-bold text-[#0F172A] flex items-center gap-2">
                                  <span>{dev.name}</span>
                                  {dev.isBootstrapped && (
                                    <span className="text-[10px] font-mono text-[#0284C7] font-semibold">
                                      Primary Owner
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-[#64748B] mt-0.5">{dev.email}</div>
                                {dev.lastPasswordResetSentAt && (
                                  <div className="text-[10px] text-[#64748B] font-mono mt-0.5">
                                    Last password reset: {formatShortTimestamp(dev.lastPasswordResetSentAt)}
                                  </div>
                                )}
                              </td>

                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <div
                                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                                    isVerified ? 'text-[#16A34A]' : 'text-[#D97706]'
                                  }`}
                                >
                                  {isVerified ? (
                                    <>
                                      <MailCheck className="w-3.5 h-3.5" />
                                      <span>Verified</span>
                                    </>
                                  ) : (
                                    <>
                                      <AlertTriangle className="w-3.5 h-3.5" />
                                      <span>Pending Verification</span>
                                    </>
                                  )}
                                </div>
                                {dev.verificationSentAt && !isVerified && (
                                  <div className="text-[10px] text-[#64748B] mt-0.5">
                                    Sent {formatShortTimestamp(dev.verificationSentAt)}
                                  </div>
                                )}
                                {isDemoMode && !dev.isBootstrapped && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleDeveloperVerifiedSandbox(dev)}
                                    className="block mt-1 text-[10px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                                  >
                                    {isVerified ? 'Mark Unverified (Sandbox)' : 'Verify Now (Sandbox)'}
                                  </button>
                                )}
                              </td>

                              <td className="py-3.5 px-4">
                                {dev.isBootstrapped ? (
                                  <span className="font-semibold text-[#2450e6]">{dev.role}</span>
                                ) : (
                                  <select
                                    value={dev.role}
                                    onChange={(e) =>
                                      handleUpdateDeveloperRole(dev, e.target.value as DeveloperRole)
                                    }
                                    className="px-2.5 py-1 rounded-lg border border-[#E2E8F0] bg-white text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                                  >
                                    <option value="Super Developer">Super Developer</option>
                                    <option value="Platform Engineer">Platform Engineer</option>
                                    <option value="Support Engineer">Support Engineer</option>
                                  </select>
                                )}
                              </td>

                              <td className="py-3.5 px-4">
                                <span
                                  className={`inline-flex items-center gap-1 font-semibold text-[11px] ${
                                    dev.isActive ? 'text-[#16A34A]' : 'text-[#DC2626]'
                                  }`}
                                >
                                  {dev.isActive ? (
                                    <>
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Active</span>
                                    </>
                                  ) : (
                                    <>
                                      <PauseCircle className="w-3.5 h-3.5" />
                                      <span>Suspended</span>
                                    </>
                                  )}
                                </span>
                              </td>

                              <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleSendDeveloperPasswordReset(dev)}
                                    disabled={isSendingReset}
                                    title={`Send Password Reset Email to ${dev.email}`}
                                    className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] hover:bg-sky-50 text-[#0284C7] text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                                  >
                                    {isSendingReset ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Mail className="w-3 h-3" />
                                    )}
                                    <span>Reset Password</span>
                                  </button>

                                  {!dev.isBootstrapped && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleToggleDeveloperActive(dev)}
                                        title={dev.isActive ? 'Suspend Developer' : 'Activate Developer'}
                                        className={`p-1.5 rounded-lg border border-[#E2E8F0] transition cursor-pointer ${
                                          dev.isActive
                                            ? 'hover:bg-amber-50 text-[#D97706]'
                                            : 'hover:bg-emerald-50 text-[#16A34A]'
                                        }`}
                                      >
                                        {dev.isActive ? (
                                          <PauseCircle className="w-3.5 h-3.5" />
                                        ) : (
                                          <PlayCircle className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeletingDev(dev)}
                                        title="Remove Developer Account"
                                        className="p-1.5 rounded-lg border border-[#E2E8F0] hover:bg-red-50 text-[#DC2626] transition cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Security Boundary Explainer */}
              <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 flex items-start space-x-3.5 text-xs">
                <div className="w-9 h-9 rounded-lg bg-sky-50 border border-sky-200 text-[#0284C7] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-bold text-[#0F172A]">
                    Verified Credentials &amp; Workspace Separation
                  </h4>
                  <p className="text-[#475569] leading-relaxed">
                    Every newly added developer receives an automatic email verification link and must verify their inbox before signing in. When troubleshooting a client tenant, developers sign in on that tenant&rsquo;s Workspace Login page using their own verified Developer Email &amp; Password — never via an unauthenticated bypass.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 4: PLATFORM GOVERNANCE AUDIT LOG
              ================================================================= */}
          {activeSection === 'audit' && (
            <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A]">
                    Governance Audit Trail ({filteredAuditLogs.length})
                  </h3>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Every tenant onboarding, quota adjustment, module change, password reset, and developer access update is logged permanently.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex items-center p-1 bg-[#F1F5F9] rounded-lg">
                    {(['all', 'tenant', 'developer'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setAuditFilter(tab)}
                        className={`px-3 py-1 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                          auditFilter === tab
                            ? 'bg-white text-[#0F172A] shadow-xs'
                            : 'text-[#64748B] hover:text-[#0F172A]'
                        }`}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadAuditLogs()}
                    disabled={isLoadingAudit}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-[#0284C7] ${isLoadingAudit ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {isLoadingAudit ? (
                <div className="py-12 flex items-center justify-center text-xs text-[#64748B] gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0284C7]" />
                  <span>Loading audit history...</span>
                </div>
              ) : filteredAuditLogs.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#64748B]">
                  No governance events recorded yet. Actions you perform in the Developer Portal appear here automatically.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold text-[#64748B]">
                        <th className="py-3 px-4">Timestamp</th>
                        <th className="py-3 px-4">Action</th>
                        <th className="py-3 px-4">Target</th>
                        <th className="py-3 px-4">Summary</th>
                        <th className="py-3 px-4">Actor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] text-xs">
                      {filteredAuditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-[#F8FAFC]">
                          <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-[#64748B]">
                            {formatShortTimestamp(log.createdAt)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-mono text-[11px] font-semibold text-[#2450e6] bg-sky-50 border border-sky-200/70 px-2 py-0.5 rounded">
                              {log.action}
                            </span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-[#475569]">
                            {log.targetType}:{log.targetId}
                          </td>
                          <td className="py-3 px-4 text-[#0F172A] max-w-md">{log.summary}</td>
                          <td className="py-3 px-4 whitespace-nowrap text-[11px] text-[#64748B]">
                            {log.actorEmail}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeSection === 'backup_migration' && (
            <TenantBackupMigrationPanel
              tenants={tenants}
              developerEmail={developerEmail}
              onRefreshTenants={async () => {
                try {
                  const refreshed = await apiClient.listAllTenants();
                  onTenantsChange(refreshed);
                } catch {
                  // Retain current list if offline
                }
              }}
            />
          )}

          {/* =================================================================
              SECTION 5: DATA MIGRATION CENTRE (7-STEP WORKFLOW + ROLLBACK)
              ================================================================= */}
          {activeSection === 'migration' && (
            <DataMigrationCentre
              tenants={tenants}
              onboardingProfiles={opsState.onboardingProfiles}
              migrationHistory={opsState.migrationHistory}
              developerEmail={developerEmail}
              onAddMigrationRecord={handleAddMigrationRecord}
              onRollbackMigrationRecord={handleRollbackMigrationRecord}
              onNotify={notify}
            />
          )}

          {/* =================================================================
              SECTION 6: LIVE TECHNICAL SUPPORT DESK
              ================================================================= */}
          {activeSection === 'support' && (
            <LiveSupportDesk
              tenants={tenants}
              tickets={opsState.supportTickets}
              remoteSessionLogs={opsState.remoteSessionLogs}
              supportAppointments={opsState.supportAppointments}
              developerName={developerName}
              developerEmail={developerEmail}
              onCreateTicket={handleCreateSupportTicket}
              onMutateTicket={handleMutateSupportTicket}
              onMutateTicketAndLog={handleMutateTicketAndRemoteLog}
              onUpdateAppointment={handleUpdateSupportAppointment}
              onAuditEvent={(action, targetId, summary) =>
                recordOpsAudit(action, targetId, summary, 'tenant')
              }
              onNotify={notify}
            />
          )}

          {/* =================================================================
              SECTION 7: API & INTEGRATION HUB
              ================================================================= */}
          {activeSection === 'api_hub' && (
            <ApiIntegrationHub
              tenants={tenants}
              apiKeys={opsState.apiKeys}
              webhooks={opsState.webhooks}
              integrations={opsState.integrations}
              apiRequestLogs={opsState.apiRequestLogs}
              onUpdateApiKeys={(next) => updateOpsState((prev) => ({ ...prev, apiKeys: next }))}
              onUpdateWebhooks={(next) => updateOpsState((prev) => ({ ...prev, webhooks: next }))}
              onUpdateIntegrations={(next) =>
                updateOpsState((prev) => ({ ...prev, integrations: next }))
              }
              onAppendRequestLog={(log) =>
                updateOpsState((prev) => ({
                  ...prev,
                  apiRequestLogs: [log, ...prev.apiRequestLogs].slice(0, 100),
                }))
              }
              onAuditEvent={(action, targetId, summary) =>
                recordOpsAudit(action, targetId, summary, 'platform')
              }
              onNotify={notify}
            />
          )}

          {/* =================================================================
              SECTION 8: SYSTEM HEALTH & DIAGNOSTICS
              ================================================================= */}
          {activeSection === 'health' && (
            <SystemHealthDiagnostics
              tenants={tenants}
              backgroundJobs={opsState.backgroundJobs}
              failedTransactions={opsState.failedTransactions}
              errorLogs={opsState.errorLogs}
              backups={opsState.backups}
              onUpdateJobs={(next) => updateOpsState((prev) => ({ ...prev, backgroundJobs: next }))}
              onUpdateFailedTransactions={(next) =>
                updateOpsState((prev) => ({ ...prev, failedTransactions: next }))
              }
              onUpdateErrorLogs={(next) =>
                updateOpsState((prev) => ({ ...prev, errorLogs: next.slice(0, 120) }))
              }
              onUpdateBackups={(next) => updateOpsState((prev) => ({ ...prev, backups: next }))}
              onTenantsMeasured={onTenantsChange}
              onAuditEvent={(action, targetId, summary) =>
                recordOpsAudit(action, targetId, summary, 'platform')
              }
              onNotify={notify}
            />
          )}

          {/* =================================================================
              SECTION 9: RELEASE & UPDATE MANAGEMENT
              ================================================================= */}
          {activeSection === 'releases' && (
            <ReleaseManagementView
              tenants={tenants}
              releases={opsState.releases}
              maintenanceSchedules={opsState.maintenanceSchedules}
              tenantRollouts={opsState.tenantRollouts}
              onUpdateMaintenance={(next) =>
                updateOpsState((prev) => ({ ...prev, maintenanceSchedules: next }))
              }
              onUpdateRollouts={(next) =>
                updateOpsState((prev) => ({ ...prev, tenantRollouts: next }))
              }
              onAuditEvent={(action, targetId, summary) =>
                recordOpsAudit(action, targetId, summary, 'tenant')
              }
              onNotify={notify}
            />
          )}

          {/* =================================================================
              SECTION 10: KNOWLEDGE BASE & DOCUMENTATION
              ================================================================= */}
          {activeSection === 'knowledge' && (
            <KnowledgeBaseView
              articles={opsState.kbArticles}
              onUpdateArticles={(next) =>
                updateOpsState((prev) => ({ ...prev, kbArticles: next }))
              }
              onNotify={notify}
            />
          )}

          {/* =================================================================
              SECTION 11: FEATURE FLAG MANAGEMENT
              ================================================================= */}
          {activeSection === 'feature_flags' && (
            <FeatureFlagManagerView
              tenants={tenants}
              onSaveTenantModules={handleSaveFeatureFlags}
            />
          )}

          {/* =================================================================
              SECTION 12: TENANT STAFF VERIFICATION & APPROVALS
              ================================================================= */}
          {activeSection === 'staff_approvals' && (
            <div className="space-y-5">
              <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                    <UserCheck className="w-5 h-5 text-[#2450e6]" />
                    <span>Tenant Staff Approval Queue</span>
                  </h2>
                  <p className="text-xs text-[#64748B] mt-1">
                    Users added by tenant co-admins remain <strong>Unverified</strong> on the workshop side until approved here by a Platform Developer.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: 'pending', label: `Pending (${pendingStaffApprovalCount})` },
                      {
                        id: 'verified',
                        label: `Verified (${staffApprovalEntries.filter((e) => (e.user.verificationStatus || 'Verified') === 'Verified').length})`,
                      },
                      {
                        id: 'rejected',
                        label: `Rejected (${staffApprovalEntries.filter((e) => e.user.verificationStatus === 'Rejected').length})`,
                      },
                      { id: 'all', label: `All (${staffApprovalEntries.length})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setStaffApprovalFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                        staffApprovalFilter === f.id
                          ? 'bg-[#2450e6] text-white border-[#2450e6]'
                          : 'bg-white text-[#475569] border-[#E2E8F0] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => void loadStaffApprovalEntries()}
                    disabled={isLoadingStaffApprovals}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F172A] cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStaffApprovals ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
                {(() => {
                  const visibleEntries = staffApprovalEntries.filter((entry) => {
                    const st = entry.user.verificationStatus || 'Verified';
                    if (staffApprovalFilter === 'pending') return st === 'Pending Developer Approval';
                    if (staffApprovalFilter === 'verified') return st === 'Verified';
                    if (staffApprovalFilter === 'rejected') return st === 'Rejected';
                    return true;
                  });
                  if (isLoadingStaffApprovals && visibleEntries.length === 0) {
                    return (
                      <div className="p-10 text-center text-xs text-[#64748B] flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-[#2450e6]" />
                        <span>Loading tenant staff accounts...</span>
                      </div>
                    );
                  }
                  if (visibleEntries.length === 0) {
                    return (
                      <div className="p-10 text-center">
                        <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                        <p className="text-sm font-semibold text-[#0F172A]">
                          {staffApprovalFilter === 'pending'
                            ? 'No pending staff approvals'
                            : 'No staff accounts match this filter'}
                        </p>
                        <p className="text-xs text-[#64748B] mt-1">
                          When a tenant co-admin adds a new staff user in Master Settings, it will appear here immediately for developer verification.
                        </p>
                      </div>
                    );
                  }
                  return (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B] uppercase tracking-wider text-[10px]">
                            <th className="py-3 px-4 font-semibold">Tenant Workshop</th>
                            <th className="py-3 px-4 font-semibold">Staff User</th>
                            <th className="py-3 px-4 font-semibold">Role</th>
                            <th className="py-3 px-4 font-semibold">Requested By</th>
                            <th className="py-3 px-4 font-semibold">Status</th>
                            <th className="py-3 px-4 font-semibold text-right">Developer Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0]">
                          {visibleEntries.map((entry) => {
                            const status = entry.user.verificationStatus || 'Verified';
                            const isPending = status === 'Pending Developer Approval';
                            const isRejected = status === 'Rejected';
                            const isBusy = processingStaffKey === entry.key;
                            return (
                              <tr key={entry.key} className="hover:bg-[#F8FAFC]">
                                <td className="py-3.5 px-4">
                                  <div className="font-semibold text-[#0F172A]">{entry.tenantName}</div>
                                  <div className="text-[11px] font-mono text-[#64748B]">
                                    {entry.tenantSubdomain}.{APP_ROOT_DOMAIN}
                                  </div>
                                </td>
                                <td className="py-3.5 px-4">
                                  <div className="font-semibold text-[#0F172A]">{entry.user.name}</div>
                                  <div className="text-[11px] text-[#64748B]">
                                    @{entry.user.username} · {entry.user.email}
                                  </div>
                                </td>
                                <td className="py-3.5 px-4">
                                  <span className="inline-flex px-2 py-0.5 rounded bg-slate-100 text-[#0F172A] font-medium">
                                    {entry.user.role}
                                  </span>
                                </td>
                                <td className="py-3.5 px-4 text-[#475569]">
                                  <div>{entry.user.requestedBy || 'Initial / Admin'}</div>
                                  {entry.user.requestedAt && (
                                    <div className="text-[10px] text-[#64748B] font-mono">
                                      {new Date(entry.user.requestedAt).toLocaleString()}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3.5 px-4">
                                  {isPending ? (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-semibold text-[11px]">
                                      Unverified · Pending Approval
                                    </span>
                                  ) : isRejected ? (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-50 border border-red-200 text-red-700 font-semibold text-[11px]">
                                      Rejected
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold text-[11px]">
                                      Verified &amp; Active
                                    </span>
                                  )}
                                </td>
                                <td className="py-3.5 px-4 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    {(isPending || isRejected) && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          void handleStaffVerificationDecision(entry, 'Verified')
                                        }
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white font-semibold cursor-pointer disabled:opacity-50"
                                      >
                                        {isBusy ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Check className="w-3.5 h-3.5" />
                                        )}
                                        <span>Approve &amp; Verify</span>
                                      </button>
                                    )}
                                    {!isRejected && isPending && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() =>
                                          void handleStaffVerificationDecision(
                                            entry,
                                            'Rejected',
                                            'Rejected by Platform Developer'
                                          )
                                        }
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 font-semibold cursor-pointer disabled:opacity-50"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                        <span>Reject</span>
                                      </button>
                                    )}
                                    {!isPending && !isRejected && (
                                      <span className="text-[11px] text-[#64748B]">
                                        {entry.user.approvedBy
                                          ? `Verified by ${entry.user.approvedBy}`
                                          : 'Verified'}
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* =================================================================
          MODAL 1: UPGRADED 5-STEP WORKSHOP ONBOARDING & TENANT PROVISIONING WIZARD
          ================================================================= */}
      <TenantOnboardingWizard
        isOpen={isCreateOpen}
        isSaving={isSaving}
        onClose={() => setIsCreateOpen(false)}
        onProvisionTenant={handleProvisionTenantWizard}
        onValidationError={(msg) => notify('error', msg)}
      />

      {/* =================================================================
          MODAL 2: FULL TENANT ACCOUNT CONTROL (4 TABS: IDENTITY, SECURITY, MODULES, TELEMETRY)
          ================================================================= */}
      {editingTenant && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-[#E2E8F0] overflow-hidden max-h-[92vh] flex flex-col">
            <div className="bg-[#2450e6] text-white px-5 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-2.5 min-w-0">
                <SlidersHorizontal className="w-4 h-4 text-[#0EA5E9] shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold truncate">
                    Tenant Control — {editingTenant.companyName}
                  </h3>
                  <p className="text-[11px] font-mono text-sky-200/90 truncate">
                    {editingTenant.subdomain}.{APP_ROOT_DOMAIN} · UID: {editingTenant.ownerUid}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingTenant(null)}
                className="text-sky-200 hover:text-white p-1 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Control Tabs */}
            <div className="px-5 pt-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center space-x-1 overflow-x-auto shrink-0">
              {(
                [
                  { id: 'identity', label: 'Identity & Contact', icon: Building2 },
                  {
                    id: 'users',
                    label: `Tenant Users (${getTenantUsersDirectory(editingTenant).length})`,
                    icon: Users,
                  },
                  { id: 'onboarding', label: 'Onboarding & Checklist', icon: ListChecks },
                  { id: 'security', label: 'Security & Recovery', icon: KeyRound },
                  { id: 'modules', label: 'Modules & Quotas', icon: Layers },
                  { id: 'telemetry', label: 'Telemetry & Danger Zone', icon: Activity },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const isActive = manageTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setManageTab(tab.id)}
                    className={`inline-flex items-center space-x-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'border-[#0EA5E9] text-[#2450e6]'
                        : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={handleSaveEditTenant}
              className="p-5 space-y-4 text-xs overflow-y-auto flex-1"
            >
              {/* TAB 1A: TENANT USERS DIRECTORY */}
              {manageTab === 'users' && (() => {
                const tenantUsers = getTenantUsersDirectory(editingTenant);
                const verifiedCount = tenantUsers.filter(
                  (u) => u.verificationStatus === 'Verified'
                ).length;
                const pendingCount = tenantUsers.filter(
                  (u) => u.verificationStatus === 'Pending Developer Approval'
                ).length;

                return (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5">
                      <div>
                        <h4 className="text-sm font-bold text-[#0F172A]">
                          Tenant User Accounts — {editingTenant.companyName}
                        </h4>
                        <p className="text-[11px] text-[#64748B] mt-0.5">
                          {tenantUsers.length} total user{tenantUsers.length === 1 ? '' : 's'} ({verifiedCount} verified, {pendingCount} pending) · Quota: {tenantUsers.length} / {editingTenant.maxStaffUsers || 25} seats
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void loadStaffApprovalEntries()}
                        disabled={isLoadingStaffApprovals}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-[#0F172A] text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 text-[#2450e6] ${
                            isLoadingStaffApprovals ? 'animate-spin' : ''
                          }`}
                        />
                        <span>Refresh Users</span>
                      </button>
                    </div>

                    {tenantUsers.length === 0 ? (
                      <div className="p-6 text-center text-xs text-[#64748B] bg-[#F8FAFC] rounded-xl border border-dashed border-[#CBD5E1]">
                        No tenant user accounts found for this workspace yet.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {tenantUsers.map((u) => {
                          const perms = u.permissions;
                          const permList = perms
                            ? [
                                perms.canEditMasters ? 'Masters & RBAC' : null,
                                perms.canCreateJobCard ? 'Job Cards' : null,
                                perms.canIssueBill ? 'Billing & Invoices' : null,
                                perms.canManageInventory ? 'Inventory' : null,
                                perms.canViewFinancials ? 'Financials' : null,
                                perms.canManageWarranty ? 'Warranty' : null,
                              ].filter(Boolean)
                            : [];

                          return (
                            <div
                              key={`${u.id}-${u.email}`}
                              className="bg-white rounded-xl border border-[#E2E8F0] p-4 space-y-3"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="flex items-start gap-3 min-w-0">
                                  <div className="w-9 h-9 rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] text-[#2450e6] flex items-center justify-center font-bold text-xs uppercase shrink-0">
                                    {(u.name || u.username || 'U').slice(0, 2)}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-bold text-sm text-[#0F172A]">
                                        {u.name}
                                      </span>
                                      <span className="font-mono text-[11px] text-[#64748B]">
                                        @{u.username}
                                      </span>
                                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569]">
                                        {u.id}
                                      </span>
                                      {u.isPrimaryAdmin && (
                                        <span className="px-2 py-0.5 rounded bg-[#EEF2FF] text-[#2450e6] border border-[#C7D2FE] text-[10px] font-bold">
                                          Primary Tenant Admin
                                        </span>
                                      )}
                                    </div>

                                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#475569]">
                                      <span>
                                        Email:{' '}
                                        <strong className="font-mono text-[#0F172A]">
                                          {u.email}
                                        </strong>
                                      </span>
                                      <span>
                                        Phone:{' '}
                                        <strong className="font-mono text-[#0F172A]">
                                          {u.phone}
                                        </strong>
                                      </span>
                                      <span>
                                        Role:{' '}
                                        <strong className="text-[#2450e6]">{u.role}</strong>
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                      u.verificationStatus === 'Verified'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : u.verificationStatus === 'Rejected'
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                  >
                                    {u.verificationStatus}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                      u.isActive
                                        ? 'bg-blue-50 text-[#2450e6] border-blue-200'
                                        : 'bg-slate-100 text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    {u.isActive ? 'Active' : 'Inactive'}
                                  </span>
                                  {u.approvalEntry &&
                                    u.verificationStatus === 'Pending Developer Approval' && (
                                      <button
                                        type="button"
                                        disabled={processingStaffKey === u.approvalEntry.key}
                                        onClick={() =>
                                          void handleStaffVerificationDecision(
                                            u.approvalEntry!,
                                            'Verified'
                                          )
                                        }
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                                      >
                                        <UserCheck className="w-3 h-3" />
                                        <span>Approve &amp; Verify</span>
                                      </button>
                                    )}
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[#F1F5F9] text-[11px] text-[#64748B]">
                                <div>
                                  <span className="font-semibold text-[#475569]">Access Rights: </span>
                                  <span>
                                    {permList.length > 0 ? permList.join(' · ') : 'Standard Role Scope'}
                                  </span>
                                </div>
                                <div className="sm:text-right">
                                  {u.requestedBy && (
                                    <span>
                                      Requested by <strong className="text-[#0F172A]">{u.requestedBy}</strong>
                                      {u.requestedAt ? ` (${formatShortTimestamp(u.requestedAt)})` : ''}
                                    </span>
                                  )}
                                  {u.approvedBy && (
                                    <span className="ml-2">
                                      · Approved by <strong className="text-[#0F172A]">{u.approvedBy}</strong>
                                    </span>
                                  )}
                                  {!u.requestedBy && !u.approvedBy && (
                                    <span>
                                      Source:{' '}
                                      <strong className="text-[#0F172A]">
                                        {u.source === 'cloud'
                                          ? 'Firestore Staff Directory'
                                          : u.source === 'tenant_admin'
                                          ? 'Provisioned Tenant Registry'
                                          : 'Workspace Directory'}
                                      </strong>
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
              {/* TAB 1: IDENTITY & CONTACT */}
              {manageTab === 'identity' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-[#0F172A] mb-1">Company Name</label>
                    <input
                      type="text"
                      required
                      value={editForm.companyName || ''}
                      onChange={(e) =>
                        setEditForm((prev) => ({ ...prev, companyName: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      Tenant Admin Email
                    </label>
                    <input
                      type="email"
                      value={editForm.adminEmail || ''}
                      onChange={(e) =>
                        setEditForm((prev) => ({ ...prev, adminEmail: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      PAN / VAT Number
                    </label>
                    <input
                      type="text"
                      value={editForm.panVatNumber || ''}
                      onChange={(e) =>
                        setEditForm((prev) => ({ ...prev, panVatNumber: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6] font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">City</label>
                    <input
                      type="text"
                      value={editForm.city || ''}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, city: e.target.value }))}
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">Contact Phone</label>
                    <input
                      type="text"
                      value={editForm.contactNumber || ''}
                      onChange={(e) =>
                        setEditForm((prev) => ({ ...prev, contactNumber: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">Street Address</label>
                    <input
                      type="text"
                      value={editForm.address || ''}
                      onChange={(e) =>
                        setEditForm((prev) => ({ ...prev, address: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">Fiscal Year</label>
                    <input
                      type="text"
                      value={editForm.fiscalYear || ''}
                      onChange={(e) =>
                        setEditForm((prev) => ({ ...prev, fiscalYear: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6] font-mono"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      Internal Developer Notes
                    </label>
                    <textarea
                      rows={3}
                      value={editForm.notes || ''}
                      onChange={(e) => setEditForm((prev) => ({ ...prev, notes: e.target.value }))}
                      placeholder="Account notes visible only to platform developers..."
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                    />
                  </div>
                </div>
              )}

              {/* TAB 1B: ONBOARDING PROFILE, BRANDS, BRANCHES & COMPLETION CHECKLIST */}
              {manageTab === 'onboarding' && (() => {
                const profile = opsState.onboardingProfiles[editingTenant.subdomain];
                if (!profile) {
                  return (
                    <div className="p-6 text-center text-xs text-[#64748B] bg-[#F8FAFC] rounded-xl border border-dashed border-[#CBD5E1]">
                      No extended onboarding profile recorded for this legacy tenant yet.
                    </div>
                  );
                }
                const completedCount = profile.checklist.filter((c) => c.completed).length;
                const pct = Math.round((completedCount / Math.max(1, profile.checklist.length)) * 100);
                return (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#0F172A]">Onboarding Completion Status</span>
                        <span className="font-mono font-bold text-[#0284C7]">
                          {completedCount}/{profile.checklist.length} ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2 bg-[#E2E8F0] rounded-full overflow-hidden">
                        <div className="h-full bg-[#0EA5E9] rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white space-y-1.5">
                        <p className="font-bold text-[#0F172A]">Assigned Automotive Brands</p>
                        <p className="text-[11px] text-[#475569] leading-relaxed">
                          {profile.assignedBrands.join(' · ') || 'Multi-Brand Universal'}
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white space-y-1.5">
                        <p className="font-bold text-[#0F172A]">Financial &amp; Tax Settings</p>
                        <p className="text-[11px] text-[#475569] font-mono">
                          {profile.financialConfig.currency} · {profile.financialConfig.defaultVatRate}% VAT · Prefix {profile.financialConfig.invoicePrefix}
                        </p>
                        <p className="text-[11px] text-[#64748B]">CoA: {profile.financialConfig.coaPreset}</p>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white space-y-2">
                      <p className="font-bold text-[#0F172A]">
                        Configured Branches ({profile.branches.length})
                      </p>
                      <div className="divide-y divide-[#E2E8F0]">
                        {profile.branches.map((br) => (
                          <div key={br.id} className="py-1.5 flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-[#0F172A]">
                              {br.name} ({br.city})
                            </span>
                            <span className="font-mono text-[#64748B]">
                              {br.bayCount} bays · Mgr: {br.managerName || '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="font-bold text-[#0F172A]">Go-Live Onboarding Checklist</p>
                      <div className="space-y-1.5">
                        {profile.checklist.map((item) => (
                          <label
                            key={item.id}
                            className={`flex items-center justify-between gap-3 p-2.5 rounded-lg border cursor-pointer ${
                              item.completed
                                ? 'bg-emerald-50/50 border-emerald-200'
                                : 'bg-white border-[#E2E8F0]'
                            }`}
                          >
                            <span className="flex items-center gap-2 text-xs text-[#0F172A]">
                              <input
                                type="checkbox"
                                checked={item.completed}
                                onChange={() =>
                                  handleToggleOnboardingChecklistItem(editingTenant.subdomain, item.id)
                                }
                                className="rounded border-[#CBD5E1]"
                              />
                              <span className={item.completed ? 'line-through text-[#64748B]' : 'font-medium'}>
                                {item.label}
                              </span>
                            </span>
                            <span className="text-[10px] font-mono text-[#64748B] shrink-0">
                              {item.completed ? 'Done' : 'Pending'}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* TAB 2: SECURITY, FORGOT PASSWORD & MAINTENANCE MODE */}
              {manageTab === 'security' && (
                <div className="space-y-4">
                  {/* Password Recovery Provisioning */}
                  <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h4 className="font-bold text-[#0F172A] flex items-center gap-1.5">
                          <KeyRound className="w-4 h-4 text-[#0284C7]" />
                          <span>Forgot Password Provisioning</span>
                        </h4>
                        <p className="text-[11px] text-[#64748B] mt-0.5 leading-relaxed">
                          Dispatch an official Firebase password reset email to{' '}
                          <strong className="text-[#0F172A]">{editingTenant.adminEmail || 'not set'}</strong>.
                          Completing the reset link also verifies their email address automatically.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSendTenantPasswordReset(editingTenant)}
                        disabled={resettingEmailId === `tenant:${editingTenant.id}`}
                        className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        {resettingEmailId === `tenant:${editingTenant.id}` ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0EA5E9]" />
                        ) : (
                          <Send className="w-3.5 h-3.5 text-[#0EA5E9]" />
                        )}
                        <span>Send Reset Email</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-[#64748B] pt-2 border-t border-[#E2E8F0]">
                      <span>
                        Email Verification:{' '}
                        <strong
                          className={
                            editForm.adminEmailVerified !== false
                              ? 'text-[#16A34A]'
                              : 'text-[#D97706]'
                          }
                        >
                          {editForm.adminEmailVerified !== false ? 'Verified' : 'Pending Verification'}
                        </strong>
                      </span>
                      {editingTenant.verificationSentAt && (
                        <span>
                          Verification sent:{' '}
                          <span className="font-mono">
                            {formatShortTimestamp(editingTenant.verificationSentAt)}
                          </span>
                        </span>
                      )}
                      {editingTenant.lastPasswordResetSentAt && (
                        <span>
                          Last reset sent:{' '}
                          <span className="font-mono">
                            {formatShortTimestamp(editingTenant.lastPasswordResetSentAt)}
                          </span>
                        </span>
                      )}
                    </div>
                    {isDemoMode && (
                      <label className="inline-flex items-center space-x-2 text-[11px] text-[#2450e6] font-medium pt-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editForm.adminEmailVerified !== false}
                          onChange={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              adminEmailVerified: e.target.checked,
                            }))
                          }
                          className="rounded border-[#CBD5E1]"
                        />
                        <span>Mark Tenant Admin Email as Verified (Sandbox Toggle)</span>
                      </label>
                    )}
                  </div>

                  {/* Account Active / Suspension Control */}
                  <div className="p-4 rounded-xl border border-[#E2E8F0] bg-white space-y-2">
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <div>
                        <span className="font-bold text-[#0F172A] block">Workspace Active</span>
                        <span className="text-[11px] text-[#64748B]">
                          When unchecked, the entire tenant workspace is suspended and sign-in is blocked for client staff.
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={editForm.isActive !== false}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, isActive: e.target.checked }))
                        }
                        className="w-4 h-4 rounded border-[#CBD5E1] text-[#2450e6] focus:ring-[#2450e6]"
                      />
                    </label>
                  </div>

                  {/* Maintenance Mode Control */}
                  <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 space-y-3">
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <div>
                        <span className="font-bold text-[#0F172A] flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5 text-[#D97706]" />
                          <span>Maintenance Mode</span>
                        </span>
                        <span className="text-[11px] text-[#64748B]">
                          Temporarily pauses client staff logins with a custom maintenance message while allowing Platform Developers to sign in for troubleshooting.
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(editForm.maintenanceMode)}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, maintenanceMode: e.target.checked }))
                        }
                        className="w-4 h-4 rounded border-[#CBD5E1] text-[#D97706] focus:ring-[#D97706]"
                      />
                    </label>

                    {editForm.maintenanceMode && (
                      <div>
                        <label className="block font-semibold text-[#0F172A] mb-1">
                          Custom Maintenance Notice
                        </label>
                        <input
                          type="text"
                          value={editForm.maintenanceMessage || ''}
                          onChange={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              maintenanceMessage: e.target.value,
                            }))
                          }
                          placeholder="Scheduled database optimization in progress. Please retry in 15 minutes."
                          className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#D97706]"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: MODULES & RESOURCE QUOTAS */}
              {manageTab === 'modules' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div>
                      <label className="block font-semibold text-[#0F172A] mb-1">
                        Storage Quota (MB)
                      </label>
                      <input
                        type="number"
                        min={64}
                        max={102400}
                        value={editForm.storageQuotaMb ?? 2048}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            storageQuotaMb: Number(e.target.value) || 2048,
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6] font-mono"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-[#0F172A] mb-1">
                        Bandwidth Quota (GB / mo)
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={10240}
                        value={editForm.bandwidthQuotaGb ?? 100}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            bandwidthQuotaGb: Number(e.target.value) || 100,
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6] font-mono"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-[#0F172A] mb-1">
                        Max Staff Seats
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={editForm.maxStaffUsers ?? 25}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            maxStaffUsers: Number(e.target.value) || 25,
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6] font-mono"
                      />
                    </div>
                  </div>

                  <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-[#0F172A]">Per-Tenant ERP Feature Flags</p>
                        <p className="text-[11px] text-[#64748B]">
                          Job Cards &amp; Bays is mandatory. Enabling Invoicing &amp; IRD Tax auto-enables GL &amp; VAT Ledger; disabling it switches the tenant to Non-IRD Sales &amp; Billing mode.
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            setEditForm((prev) => ({
                              ...prev,
                              enabledModules: [...ONBOARDING_DEFAULT_MODULES],
                            }))
                          }
                          className="text-[11px] font-semibold text-[#64748B] hover:text-[#0F172A] hover:underline shrink-0 cursor-pointer"
                        >
                          Default Only
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditForm((prev) => ({
                              ...prev,
                              enabledModules: [...DEFAULT_ENABLED_MODULES],
                            }))
                          }
                          className="text-[11px] font-semibold text-[#0284C7] hover:underline shrink-0 cursor-pointer"
                        >
                          Enable All
                        </button>
                      </div>
                    </div>

                    {(() => {
                      const activeMods = enforceModuleDependencies(
                        editForm.enabledModules || DEFAULT_ENABLED_MODULES
                      );
                      const hasIrd = activeMods.includes('billing');
                      return (
                        <>
                          {hasIrd ? (
                            <div className="p-2.5 rounded-lg border border-sky-200 bg-sky-50/70 text-[11px] text-[#2450e6]">
                              <strong>CBMS / IRD Tax Mode:</strong> Electronic Nepal IRD Tax Invoices &amp; GL/VAT Ledger are enabled.
                            </div>
                          ) : (
                            <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50/80 text-[11px] text-[#92400E]">
                              <strong>Non-IRD Sales &amp; Billing Mode:</strong> Not CBMS/IRD linked. Tenant uses Estimate Bills (VAT incl.), Gate Passes, Manual Invoice Register, Sales Register, Payment Collection &amp; Sales Returns.
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                            {ALL_TENANT_MODULES.map((mod) => {
                              const checked = activeMods.includes(mod.key);
                              const isMandatory = Boolean(mod.isMandatory);
                              const isAutoLockedGl = mod.key === 'accounting' && hasIrd;
                              const isLockedChecked = isMandatory || isAutoLockedGl;
                              return (
                                <label
                                  key={mod.key}
                                  className={`flex items-start space-x-2.5 p-2.5 rounded-lg border transition ${
                                    isLockedChecked ? 'cursor-default' : 'cursor-pointer'
                                  } ${
                                    checked
                                      ? 'border-[#0EA5E9] bg-sky-50/50'
                                      : 'border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={isLockedChecked}
                                    onChange={() => toggleEditModule(mod.key)}
                                    className="mt-0.5 rounded border-[#CBD5E1] text-[#2450e6] focus:ring-[#2450e6] disabled:opacity-75"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="font-semibold text-[#0F172A] leading-tight">
                                        {mod.label}
                                      </p>
                                      {isMandatory ? (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-[#2450e6] text-white">
                                          Default
                                        </span>
                                      ) : isAutoLockedGl ? (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-sky-100 text-[#0369A1] border border-sky-200">
                                          Auto (IRD)
                                        </span>
                                      ) : (
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase bg-[#E2E8F0] text-[#475569]">
                                          Optional
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-[#64748B] mt-0.5">{mod.description}</p>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* TAB 4: TELEMETRY & DANGER ZONE */}
              {manageTab === 'telemetry' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
                      <p className="text-[11px] text-[#64748B]">Storage Used</p>
                      <p className="text-sm font-bold font-mono text-[#0F172A] mt-0.5">
                        {formatBytes(editingTenant.storageUsedBytes)}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
                      <p className="text-[11px] text-[#64748B]">Bandwidth Used</p>
                      <p className="text-sm font-bold font-mono text-[#0F172A] mt-0.5">
                        {formatBytes(editingTenant.bandwidthUsedBytes)}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
                      <p className="text-[11px] text-[#64748B]">Network Requests</p>
                      <p className="text-sm font-bold font-mono text-[#0F172A] mt-0.5">
                        {formatNumber(editingTenant.networkRequestsCount)}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
                      <p className="text-[11px] text-[#64748B]">Cloud Docs</p>
                      <p className="text-sm font-bold font-mono text-[#0F172A] mt-0.5">
                        {formatNumber(editingTenant.docCount)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleMeasureSingle(editingTenant)}
                      disabled={measuringTenantId === editingTenant.id}
                      className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-[#0284C7] ${
                          measuringTenantId === editingTenant.id ? 'animate-spin' : ''
                        }`}
                      />
                      <span>Recalculate Storage</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleResetTenantTelemetry(editingTenant)}
                      disabled={isResettingTelemetry}
                      className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer disabled:opacity-50"
                    >
                      {isResettingTelemetry ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0284C7]" />
                      ) : (
                        <RotateCcw className="w-3.5 h-3.5 text-[#0284C7]" />
                      )}
                      <span>Reset Monthly Bandwidth &amp; Ops</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        downloadJsonFile(
                          `tenant-${editingTenant.subdomain}-${new Date().toISOString().slice(0, 10)}.json`,
                          editingTenant
                        )
                      }
                      className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#0284C7]" />
                      <span>Export Tenant JSON</span>
                    </button>
                  </div>

                  <div className="p-4 rounded-xl border border-red-200 bg-red-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <h4 className="font-bold text-[#DC2626] flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4" />
                        <span>Remove Tenant from Registry</span>
                      </h4>
                      <p className="text-[11px] text-[#7F1D1D] mt-0.5">
                        Removes &ldquo;{editingTenant.companyName}&rdquo; and disconnects its subdomain immediately.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDeletingTenant(editingTenant)}
                      className="px-3.5 py-2 rounded-lg bg-[#DC2626] hover:bg-red-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      Remove Tenant
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setEditingTenant(null)}
                  className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white font-semibold inline-flex items-center space-x-2 disabled:opacity-60 cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0EA5E9]" />}
                  <span>Save Tenant Configuration</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================
          MODAL 3: ADD DEVELOPER ACCOUNT (WITH PASSWORD + EMAIL VERIFICATION)
          ================================================================= */}
      {isAddDevOpen && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-[#E2E8F0] overflow-hidden max-h-[92vh] flex flex-col">
            <div className="bg-[#2450e6] text-white px-5 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-2.5">
                <UserPlus className="w-4 h-4 text-[#0EA5E9]" />
                <div>
                  <h3 className="text-sm font-bold">Add Developer Account</h3>
                  <p className="text-[11px] text-sky-200/90">
                    Creates password credentials and sends automatic email verification
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddDevOpen(false)}
                className="text-sky-200 hover:text-white p-1 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleAddDeveloperSubmit}
              className="p-5 space-y-3.5 text-xs overflow-y-auto"
            >
              <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-[#2450e6] flex items-start space-x-2">
                <MailCheck className="w-4 h-4 text-[#0284C7] shrink-0 mt-0.5" />
                <p className="text-[11px] leading-relaxed">
                  An <strong>Email Verification</strong> link will be sent automatically. The developer must verify their email before signing into the Developer Portal.
                </p>
              </div>

              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={newDevForm.name}
                  onChange={(e) => setNewDevForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Aarav Shrestha"
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">
                  Developer Email *
                </label>
                <input
                  type="email"
                  required
                  value={newDevForm.email}
                  onChange={(e) => setNewDevForm((prev) => ({ ...prev, email: e.target.value }))}
                  placeholder="aarav@autocraftpro.net"
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-semibold text-[#0F172A]">Password *</label>
                  <button
                    type="button"
                    onClick={() => {
                      const pwd = generateStrongPassword(14);
                      setNewDevForm((prev) => ({ ...prev, password: pwd }));
                      setDevConfirmPassword(pwd);
                      setShowDevPassword(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0284C7] hover:text-[#2450e6] cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Generate Strong Password</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showDevPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newDevForm.password}
                    onChange={(e) =>
                      setNewDevForm((prev) => ({ ...prev, password: e.target.value }))
                    }
                    placeholder="Minimum 8 characters"
                    autoComplete="new-password"
                    className="w-full px-3 pr-9 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6] font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDevPassword(!showDevPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] p-0.5 cursor-pointer"
                    aria-label={showDevPassword ? 'Hide password' : 'Show password'}
                  >
                    {showDevPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">
                  Confirm Password *
                </label>
                <input
                  type={showDevPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={devConfirmPassword}
                  onChange={(e) => setDevConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  autoComplete="new-password"
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6] font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">Developer Role</label>
                <select
                  value={newDevForm.role}
                  onChange={(e) =>
                    setNewDevForm((prev) => ({ ...prev, role: e.target.value as DeveloperRole }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6]"
                >
                  <option value="Super Developer">Super Developer</option>
                  <option value="Platform Engineer">Platform Engineer</option>
                  <option value="Support Engineer">Support Engineer</option>
                </select>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedDevUid((v) => !v)}
                  className="text-[11px] font-semibold text-[#64748B] hover:text-[#2450e6] cursor-pointer"
                >
                  {showAdvancedDevUid
                    ? 'Hide Advanced Firebase UID Override'
                    : '+ Advanced: Link Existing Firebase UID (Optional)'}
                </button>
                {showAdvancedDevUid && (
                  <div className="mt-2">
                    <input
                      type="text"
                      value={newDevForm.uid || ''}
                      onChange={(e) => setNewDevForm((prev) => ({ ...prev, uid: e.target.value }))}
                      placeholder="Auto-bound from newly created Auth user if left blank"
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2450e6] font-mono"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setIsAddDevOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white font-semibold inline-flex items-center space-x-2 disabled:opacity-60 cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0EA5E9]" />}
                  <span>Create Account &amp; Send Verification</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================
          MODAL 4: CONFIRM DELETE TENANT
          ================================================================= */}
      {deletingTenant && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-[#E2E8F0] overflow-hidden p-5 space-y-4">
            <div className="flex items-start space-x-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 text-[#DC2626] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Remove Client Tenant?</h3>
                <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
                  Are you sure you want to remove{' '}
                  <strong className="text-[#0F172A]">{deletingTenant.companyName}</strong> (
                  <span className="font-mono">
                    {deletingTenant.subdomain}.{APP_ROOT_DOMAIN}
                  </span>
                  ) from the active platform registry?
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setDeletingTenant(null)}
                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteTenant}
                disabled={isSaving}
                className="px-4 py-2 rounded-lg bg-[#DC2626] hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center space-x-2 disabled:opacity-60 cursor-pointer"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Remove Tenant</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          MODAL 5: CONFIRM DELETE DEVELOPER ACCOUNT
          ================================================================= */}
      {deletingDev && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-[#E2E8F0] overflow-hidden p-5 space-y-4">
            <div className="flex items-start space-x-3">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 text-[#DC2626] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#0F172A]">Remove Developer Account?</h3>
                <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
                  Are you sure you want to revoke Developer Portal access for{' '}
                  <strong className="text-[#0F172A]">{deletingDev.name}</strong> ({deletingDev.email})?
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setDeletingDev(null)}
                className="px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteDeveloper}
                disabled={isSaving}
                className="px-4 py-2 rounded-lg bg-[#DC2626] hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center space-x-2 disabled:opacity-60 cursor-pointer"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Remove Account</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
