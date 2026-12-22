import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  auth,
  formatFirestoreUserError,
  getFirebaseUpgradeLink,
  googleProvider,
  isFirestoreQuotaError,
} from './firebase';
import { firestoreSync } from './services/firestoreSyncService';
import {
  apiClient,
  APP_ROOT_DOMAIN,
  checkIsPlatformDeveloper,
  clearBrowserPortalParams,
  getDemoSessionMode,
  getUrlSubdomainIfPresent,
  hasTenantModule,
  getEnabledReportCategories,
  isDemoSessionActive,
  isDeveloperSubdomainHost,
  isIrdBillingMode,
  TenantModuleKey,
  loadDemoTenantWorkspaceSnapshot,
  matchesTenantCompanyInput,
  normalizeCompanySlug,
  readDemoDevelopers,
  readLiveTenantsMirror,
  saveDemoTenantWorkspaceSnapshot,
  setActiveTenantSubdomain,
  setDemoSessionMode,
  syncBrowserPortalPath,
  syncBrowserToTenantSubdomain,
  TenantRecord,
  verifyDemoAccountPassword,
  waitForOnboardingIfActive,
} from './services/apiClient';
import { 
  storage, 
  AppDatabase 
} from './services/storageService';
import { 
  TabType, 
  Navigation,
  MODULE_SUBTABS,
} from './components/Navigation';
import { ensureCustomerUid, generatePassengerUid } from './utils/customerUid';
import { Navbar } from './components/Navbar';
import { WorkshopOverview } from './components/dashboard/WorkshopOverview';
import { InventoryManagement } from './components/inventory/InventoryManagement';
import { JobCardManagement } from './components/jobcards/JobCardManagement';
import { CustomerManagement } from './components/customers/CustomerManagement';
import { BillingManagement } from './components/billing/BillingManagement';
import { SalesBillingModule } from './components/billing/SalesBillingModule';
import { PurchaseModule } from './components/purchase/PurchaseModule';
import { PrintEstimateBillModal, EstimateBillData } from './components/billing/PrintEstimateBillModal';
import { AccountingReports } from './components/accounting/AccountingReports';
import { FixedAssetsModule } from './components/fixedAssets/FixedAssetsModule';
import { LoansModule } from './components/loans/LoansModule';
import { PayrollModule, PayrollSubTab } from './components/payroll/PayrollModule';
import { TaxComplianceModule, TaxComplianceSubTab } from './components/tax/TaxComplianceModule';
import { ManufacturingBatchModule, ManufacturingSubTab } from './components/manufacturing/ManufacturingBatchModule';
import { YearEndAuditModule, YearEndSubTab } from './components/yearEnd/YearEndAuditModule';
import { DocumentsVaultModule } from './components/documents/DocumentsVaultModule';
import { MobileBottomNav } from './components/MobileBottomNav';
import { ReportsModule } from './components/reports/ReportsModule';
import type { ReportCategory } from './reports/types';
import { SecurityAuditVatModule } from './components/security/SecurityAuditVatModule';
import { TradeReportsModule } from './components/trade/TradeReportsModule';
import { WarrantyManagement } from './components/warranty/WarrantyManagement';
import { AdminMasterSettings } from './components/admin/AdminMasterSettings';
import { AnalyticsDashboard } from './components/analytics/AnalyticsDashboard';
import { WorkshopSupportHub } from './components/support/WorkshopSupportHub';
import { DeveloperConsole } from './components/developer/DeveloperConsole';
import { PublicWebsite } from './components/marketing/PublicWebsite';
import {
  loadDeveloperPortalOps,
  subscribeDeveloperPortalOps,
} from './services/developerPortalStore';
import { subscribeSupportCloudForWorkshop } from './services/supportRealtimeService';
import { CloudSyncModal } from './components/common/CloudSyncModal';
import { PrintInvoiceModal } from './components/common/PrintInvoiceModal';
import { PrintGatePassModal } from './components/common/PrintGatePassModal';
import { KeyboardShortcutsModal } from './components/common/KeyboardShortcutsModal';
import { ConcurrencyConflictModal } from './components/common/RecordLockBanner';
import { ConcurrencyProvider } from './context/ConcurrencyContext';
import { BrandLogo } from './components/common/BrandLogo';
import { AuthScreen, AuthScreenMode } from './components/auth/AuthScreen';
import {
  ensureGlobalEscapeListener,
  isEditableTarget,
  useEscapeKey,
} from './hooks/useKeyboardShortcuts';
import { 
  JobCard, 
  Invoice, 
  Appointment, 
  SparePart, 
  PurchaseOrder, 
  Customer, 
  Vehicle,
  NepalPaymentMethod,
  UserAccount,
  WarrantyClaim,
  WarrantyRecord,
  WorkshopProfile,
  Technician,
  ServicePriceItem,
  BayArea,
  PartsQuotation,
  PartsSalesOrder,
  PartsSalesReturn,
  GatePass,
  GLAccount,
  GLJournalEntry,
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
  SupplierRecord,
  SupplierPaymentRecord,
  ExpenseRecord,
  CashierDayCloseRecord,
  ConcurrencyConflict,
  LockableRecordType,
  RecordEditLock,
  FixedAsset,
  FixedAssetTaxPool,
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
} from './types';
import {
  buildAnnualDepreciationJournalEntry,
  buildAssetDisposalGainLossJournalEntry,
  buildFixedAssetRecognitionJournalEntry,
  buildUndoDepreciationJournalEntry,
  computeBookDepreciationForYear,
  normalizeFiscalYear3,
} from './utils/fixedAssetsEngine';
import {
  applyLoanExtraRepayment,
  applyLoanRateChange,
  buildLoanDisbursementJournalEntry,
  buildLoanInstallmentPaymentJournalEntry,
  buildLoanYearEndInterestJournalEntry,
  computeYearEndLoanInterest,
} from './utils/loansEngine';
import {
  buildPayrollRunJournalEntry,
  buildSalaryTdsLedgerEntries,
  DEFAULT_NEPAL_2083_84_TAX_SLABS,
} from './utils/payrollEngine';
import {
  buildAdvanceTaxJournalEntry,
  buildTdsDepositJournalEntry,
  DEFAULT_EXCISE_RATES,
  DEFAULT_NEPAL_TDS_RATES,
} from './utils/taxComplianceEngine';
import { buildProductionRunJournalEntry } from './utils/manufacturingEngine';
import { isDateInLockedVatPeriod } from './utils/yearEndAuditEngine';
import { buildAuditDiffEntry, stampVersionedMutation } from './utils/auditDiff';
import { TaxInvoiceGenerationOptions } from './components/billing/GenerateTaxInvoiceModal';
import {
  applyJournalEntryToAccounts,
  buildCashierVarianceJournalEntry,
  buildCashierVoucherJournalEntry,
  buildCreditNoteJournalEntry,
  buildCustomerRefundJournalEntry,
  buildExpenseJournalEntry,
  buildInvoiceJournalEntry,
  buildManualInvoiceJournalEntry,
  buildManualPaymentJournalEntry,
  buildManualSalesReturnJournalEntry,
  buildPaymentJournalEntry,
  buildPurchaseReceiptJournalEntry,
  buildPurchaseReturnJournalEntry,
  buildSupplierPaymentJournalEntry,
  buildSupplierRefundJournalEntry,
  checkPostingAllowed,
  generateUniqueId,
  getNepalFiscalYear,
  getNextSequentialDocNumber,
  isCreditNoteInvoice,
  isInvoiceSyncedToCbms,
  postJournalEntryIdempotent,
  recomputeGlBalancesFromJournal,
  reserveNextFiscalDocNumber,
  round2,
  toNepalBsDate,
} from './utils/accountingEngine';
import {
  buildOfflineQueuedCbmsLog,
  isBrowserOnline,
  transmitDocumentToIrdCbms,
} from './services/irdCbmsService';
import {
  canDeleteFinancialAccount,
  computeDocumentOutstanding,
  createFinancialAccountWithLedger,
  derivePaymentStatus,
  FinancialAccountInput,
  reversePaymentAllocation,
  suggestOldestDueFirstAllocations,
  validateAndCreateAllocation,
  validateFinancialAccountInput,
} from './utils/allocationEngine';
import { adToBs } from './utils/nepaliDate';
import { Bell, Loader2, Lock, MessageSquare, Send, Unlock, Wrench, X } from 'lucide-react';

type SurfaceMode =
  | 'public_site'
  | 'workspace_login'
  | 'developer_login'
  | 'developer_portal'
  | 'tenant_workspace';

const LAST_SURFACE_STORAGE_KEY = 'AUTOCRAFT_LAST_SURFACE';

interface UrlPortalIntent {
  portal: 'site' | 'developer' | 'workspace' | null;
  demo: boolean;
  tenantSlug: string | null;
  companyHint: string;
}

function resolveUrlPortalIntent(): UrlPortalIntent {
  if (typeof window === 'undefined') {
    return { portal: null, demo: false, tenantSlug: null, companyHint: '' };
  }
  try {
    const pathname = window.location.pathname.replace(/\/+$/, '').toLowerCase() || '/';
    const params = new URLSearchParams(window.location.search);
    const portalParam = params.get('portal')?.trim().toLowerCase();
    const demo = params.get('demo') === '1' || params.get('demo') === 'true';
    const tenantSlug = getUrlSubdomainIfPresent();
    const companyHint = params.get('company')?.trim() || tenantSlug || '';

    if (portalParam === 'site') {
      return { portal: 'site', demo: false, tenantSlug: null, companyHint: '' };
    }
    if (
      pathname === '/developer' ||
      pathname.startsWith('/developer/') ||
      portalParam === 'developer' ||
      isDeveloperSubdomainHost()
    ) {
      return { portal: 'developer', demo, tenantSlug: null, companyHint: '' };
    }
    if (
      pathname === '/workspace' ||
      pathname.startsWith('/workspace/') ||
      portalParam === 'workspace' ||
      Boolean(tenantSlug)
    ) {
      return { portal: 'workspace', demo, tenantSlug, companyHint };
    }
    return { portal: null, demo, tenantSlug: null, companyHint };
  } catch {
    return { portal: null, demo: false, tenantSlug: null, companyHint: '' };
  }
}

function getInitialSurfaceMode(): SurfaceMode {
  if (typeof window === 'undefined') return 'public_site';
  const urlIntent = resolveUrlPortalIntent();

  if (urlIntent.portal === 'site') {
    setDemoSessionMode(null);
    return 'public_site';
  }

  if (urlIntent.portal === 'developer') {
    if (urlIntent.demo) {
      setDemoSessionMode('developer');
      return 'developer_portal';
    }
    if (getDemoSessionMode() === 'developer') {
      return 'developer_portal';
    }
    if (getDemoSessionMode() === 'workspace') {
      setDemoSessionMode(null);
    }
    return 'developer_login';
  }

  if (urlIntent.portal === 'workspace') {
    if (urlIntent.tenantSlug) {
      setActiveTenantSubdomain(urlIntent.tenantSlug);
    }
    if (urlIntent.demo) {
      setDemoSessionMode('workspace');
      return 'tenant_workspace';
    }
    if (getDemoSessionMode() === 'workspace') {
      return 'tenant_workspace';
    }
    if (getDemoSessionMode() === 'developer') {
      setDemoSessionMode(null);
    }
    return 'workspace_login';
  }

  const demoMode = getDemoSessionMode();
  if (demoMode === 'developer') return 'developer_portal';
  if (demoMode === 'workspace') return 'tenant_workspace';
  return 'public_site';
}

function getInitialCompanyHint(): string {
  return resolveUrlPortalIntent().companyHint;
}

export default function App() {
  const [db, setDb] = useState<AppDatabase>(() => storage.getDatabase());
  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>(() => getInitialSurfaceMode());
  const [workspaceCompanyHint, setWorkspaceCompanyHint] = useState<string>(() => getInitialCompanyHint());
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [developerIdentity, setDeveloperIdentity] = useState<{ name: string; email: string }>({
    name: 'Platform Developer',
    email: `dev@${APP_ROOT_DOMAIN}`,
  });
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => isDemoSessionActive());
  const [allTenants, setAllTenants] = useState<TenantRecord[]>([]);
  const [activeTenant, setActiveTenant] = useState<TenantRecord | null>(null);
  const [activeWorkspaceOwnerUid, setActiveWorkspaceOwnerUid] = useState<string | null>(null);
  const activeTenantRef = useRef<TenantRecord | null>(null);
  const loginIntentRef = useRef<
    { type: 'developer' } | { type: 'workspace'; companyName: string } | null
  >(null);
  const manualAuthFlowRef = useRef<boolean>(false);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isCloudHydrating, setIsCloudHydrating] = useState<boolean>(false);
  const isCloudHydratingRef = useRef<boolean>(false);
  const isDeveloperSessionRef = useRef<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [fatalSyncError, setFatalSyncError] = useState<Error | null>(null);
  const [syncWarningBanner, setSyncWarningBanner] = useState<string | null>(null);
  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [activeTab, setActiveTab] = useState<TabType>(() => {
    if (typeof window !== 'undefined' && /^\/reports(\/|$)/i.test(window.location.pathname)) {
      return 'reports';
    }
    return 'dashboard';
  });
  const [activeSubTabs, setActiveSubTabs] = useState<Partial<Record<TabType, string>>>(() => {
    if (typeof window !== 'undefined') {
      const m = window.location.pathname.match(/^\/reports\/(finance|sales|purchase|inventory|service)/i);
      if (m) return { reports: m[1].toLowerCase() };
    }
    return {};
  });
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  const handleSelectSidebarSubTab = useCallback((tab: TabType, subTab: string) => {
    setActiveTab(tab);
    setActiveSubTabs((prev) => ({ ...prev, [tab]: subTab }));
    setIsMobileNavOpen(false);
  }, []);

  const handleModuleSubTabChange = useCallback((tab: TabType, subTab: string) => {
    setActiveSubTabs((prev) => (prev[tab] === subTab ? prev : { ...prev, [tab]: subTab }));
  }, []);
  const [isCloudModalOpen, setIsCloudModalOpen] = useState(false);
  const [printInvoice, setPrintInvoice] = useState<Invoice | null>(null);
  const [printGatePass, setPrintGatePass] = useState<GatePass | null>(null);
  const [printEstimateBill, setPrintEstimateBill] = useState<EstimateBillData | null>(null);
  const [activeReadyToast, setActiveReadyToast] = useState<ReadyNotificationLog | null>(null);
  const [lifecycleToast, setLifecycleToast] = useState<{
    title: string;
    message: string;
    variant: 'locked' | 'reopened';
  } | null>(null);
  const [activeConflicts, setActiveConflicts] = useState<ConcurrencyConflict[]>([]);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [quickIntakeTrigger, setQuickIntakeTrigger] = useState(0);
  const [pendingOpenJobCardRef, setPendingOpenJobCardRef] = useState<{
    jobCardId?: string;
    jobCardNumber?: string;
    nonce: number;
  } | null>(null);

  const isIrdMode = isIrdBillingMode(activeTenant);
  const effectiveProfile = useMemo<WorkshopProfile>(
    () => ({
      ...db.profile,
      irdCbmsEnabled: isIrdMode ? db.profile.irdCbmsEnabled : false
    }),
    [db.profile, isIrdMode]
  );

  if (fatalSyncError) {
    throw fatalSyncError;
  }

  const showLifecycleToast = (title: string, message: string, variant: 'locked' | 'reopened') => {
    setLifecycleToast({ title, message, variant });
  };

  useEffect(() => {
    if (!lifecycleToast) return;
    const timer = window.setTimeout(() => setLifecycleToast(null), 5500);
    return () => window.clearTimeout(timer);
  }, [lifecycleToast]);

  // Register global ESC listener & close top-level overlays via LIFO stack
  useEscapeKey(isMobileNavOpen, () => setIsMobileNavOpen(false));
  useEscapeKey(Boolean(printGatePass), () => setPrintGatePass(null));
  useEscapeKey(Boolean(printEstimateBill), () => setPrintEstimateBill(null));

  const handleConcurrencyConflicts = useCallback((conflicts: ConcurrencyConflict[]) => {
    if (!conflicts || conflicts.length === 0) return;
    setActiveConflicts((prev) => {
      const seen = new Set(prev.map((c) => `${c.collectionName}/${c.docId}@${c.serverVersion}`));
      const fresh = conflicts.filter(
        (c) => !seen.has(`${c.collectionName}/${c.docId}@${c.serverVersion}`)
      );
      return fresh.length > 0 ? [...fresh, ...prev] : prev;
    });
    const live = storage.getDatabase();
    const actor = live.currentUser || { id: 'system', name: 'Workshop User', role: 'Staff' };
    const conflictLogs: TenantAuditLogEntry[] = conflicts.map((c) =>
      buildAuditDiffEntry({
        actor,
        module: 'Concurrency Guard',
        action: 'CONCURRENCY_CONFLICT_BLOCKED',
        entityType: c.collectionName,
        entityRef: c.recordLabel,
        details: `Blocked stale update (v${c.localVersion} vs server v${c.serverVersion} modified by ${c.serverModifiedBy || 'another user'}${c.serverModifiedByRole ? ` (${c.serverModifiedByRole})` : ''}).`,
        severity: 'Warning',
        conflictDetected: true,
      })
    );
    storage.saveDatabase({
      tenantAuditLogs: [...conflictLogs, ...(live.tenantAuditLogs || [])].slice(0, 500),
    });
    setDb(storage.getDatabase());
  }, []);

  const handleReloadAfterConflict = useCallback(() => {
    const latestRemote = firestoreSync.getLatestReconstructedDb();
    if (latestRemote && Object.keys(latestRemote).length > 0) {
      const merged = storage.applyRemoteDatabase(latestRemote);
      setDb(merged);
    }
    setActiveConflicts([]);
  }, []);

  // Schedule debounced diff-sync to Firestore whenever workshop state changes
  const scheduleCloudSync = useCallback(
    (ownerUid: string, allowDeletes = true) => {
      if (isCloudHydratingRef.current) return;
      if (cloudSyncTimerRef.current) {
        clearTimeout(cloudSyncTimerRef.current);
      }
      cloudSyncTimerRef.current = setTimeout(() => {
        cloudSyncTimerRef.current = null;
        if (isCloudHydratingRef.current) return;
        const snapshot = storage.getDatabase();
        const actor = snapshot.currentUser
          ? { name: snapshot.currentUser.name, role: snapshot.currentUser.role }
          : undefined;
        void firestoreSync
          .syncDatabaseDiff(ownerUid, snapshot, {
            allowDeletes,
            isAdmin: isDeveloperSessionRef.current,
            actor,
          })
          .then((res) => {
            storage.saveDatabase({
              lastCloudSync: res.timestamp,
              isCloudSynced: true,
            });
            setDb(storage.getDatabase());
            if (res.conflicts && res.conflicts.length > 0) {
              handleConcurrencyConflicts(res.conflicts);
            }
            if (activeTenantRef.current && (res.written > 0 || res.deleted > 0)) {
              const payloadBytes = new TextEncoder().encode(JSON.stringify(snapshot)).length;
              void apiClient.recordTenantNetworkActivity(activeTenantRef.current.subdomain, {
                bytesTransferred: Math.max(512, Math.round(payloadBytes * 0.12)),
                writes: res.written + res.deleted,
                storageUsedBytes: payloadBytes,
                activeUsersCount:
                  (snapshot.users || []).filter((u) => u.isActive !== false).length || 1,
              });
            }
          })
          .catch((err) => {
            console.error('Firestore background sync error:', err);
            if (isFirestoreQuotaError(err)) {
              setSyncWarningBanner(formatFirestoreUserError(err));
              return;
            }
            setFatalSyncError(err instanceof Error ? err : new Error(String(err)));
          });
      }, 280);
    },
    [handleConcurrencyConflicts]
  );

  // Hydrate and attach realtime listeners for any target tenant workspace
  const hydrateCloudTenantWorkspace = useCallback(
    async (
      tenant: TenantRecord,
      fbUser: FirebaseUser,
      isActiveRef?: () => boolean
    ) => {
      const stillActive = () => (isActiveRef ? isActiveRef() : true);
      isCloudHydratingRef.current = true;
      try {
        firestoreSync.stopRealtimeListeners();
        firestoreSync.resetTracking();
        setActiveTenantSubdomain(tenant.subdomain);
        setActiveTenant(tenant);
        activeTenantRef.current = tenant;
        setActiveWorkspaceOwnerUid(tenant.ownerUid);

        let loaded: { exists: boolean; partialDb?: Partial<AppDatabase> };
        let usedLocalQuotaFallback = false;
        try {
          loaded = await firestoreSync.loadWorkspaceAndListen(
            tenant.ownerUid,
            (remotePartial) => {
              if (!stillActive()) return;
              const merged = storage.applyRemoteDatabase(remotePartial);
              setDb(merged);
            },
            (err) => {
              if (!stillActive()) return;
              if (isFirestoreQuotaError(err)) {
                setSyncWarningBanner(formatFirestoreUserError(err));
                return;
              }
              setFatalSyncError(err);
            }
          );
        } catch (err) {
          if (isFirestoreQuotaError(err)) {
            usedLocalQuotaFallback = true;
            setSyncWarningBanner(formatFirestoreUserError(err));
            loaded = { exists: true, partialDb: storage.getDatabase() };
          } else {
            throw err;
          }
        }
        if (!stillActive()) return;

        if (loaded.exists && loaded.partialDb) {
          if (!usedLocalQuotaFallback) {
            // Clear any stale local state from a previously opened tenant before applying this tenant's cloud records
            storage.initializeEmptyTenantWorkspace({
              companyName: tenant.companyName,
              legalEntityName: `${tenant.companyName} Pvt. Ltd.`,
              panVatNumber: tenant.panVatNumber || '',
              city: tenant.city || 'Kathmandu',
              address: tenant.address || `${tenant.city || 'Kathmandu'}, Nepal`,
              contactNumber: tenant.contactNumber || '',
              email: tenant.adminEmail || fbUser.email || '',
              website: `https://${tenant.subdomain}.${APP_ROOT_DOMAIN}`,
              fiscalYear: tenant.fiscalYear || '2083/084',
              irdCbmsEnabled: isIrdBillingMode(tenant),
              adminName: fbUser.displayName || `${tenant.companyName} Admin`,
              adminEmail: tenant.adminEmail || fbUser.email || '',
            });
            storage.applyRemoteDatabase(loaded.partialDb);
          }
          storage.bindAuthenticatedUser(fbUser.email, fbUser.displayName);
          const syncedState = storage.getDatabase();
          const patchedProfile = {
            ...syncedState.profile,
            name: syncedState.profile.name || tenant.companyName,
            panVatNumber: syncedState.profile.panVatNumber || tenant.panVatNumber || '',
            website: `https://${tenant.subdomain}.${APP_ROOT_DOMAIN}`,
          };
          storage.saveDatabase({ profile: patchedProfile });
          const finalState = storage.getDatabase();
          setDb(finalState);
          if (!usedLocalQuotaFallback) {
            const bytes = new TextEncoder().encode(JSON.stringify(finalState)).length;
            void apiClient.recordTenantNetworkActivity(tenant.subdomain, {
              bytesTransferred: bytes,
              reads: 12,
              storageUsedBytes: bytes,
              activeUsersCount: (finalState.users || []).filter((u) => u.isActive !== false).length || 1,
            });
          }
        } else {
          // Brand-new onboarded tenant starts 100% EMPTY (0 records) until data is migrated post-onboarding or entered by the user
          storage.initializeEmptyTenantWorkspace({
            companyName: tenant.companyName,
            legalEntityName: `${tenant.companyName} Pvt. Ltd.`,
            panVatNumber: tenant.panVatNumber || '',
            city: tenant.city || 'Kathmandu',
            address: tenant.address || `${tenant.city || 'Kathmandu'}, Nepal`,
            contactNumber: tenant.contactNumber || '',
            email: tenant.adminEmail || fbUser.email || '',
            website: `https://${tenant.subdomain}.${APP_ROOT_DOMAIN}`,
            fiscalYear: tenant.fiscalYear || '2083/084',
            irdCbmsEnabled: isIrdBillingMode(tenant),
            adminName: fbUser.displayName || `${tenant.companyName} Admin`,
            adminEmail: tenant.adminEmail || fbUser.email || '',
          });
          storage.bindAuthenticatedUser(fbUser.email, fbUser.displayName);
          const initialState = storage.getDatabase();
          const seeded = await firestoreSync.syncDatabaseDiff(tenant.ownerUid, initialState, {
            allowDeletes: false,
            isAdmin: isDeveloperSessionRef.current,
          });
          if (!stillActive()) return;
          storage.saveDatabase({
            lastCloudSync: seeded.timestamp,
            isCloudSynced: true,
          });
          const finalState = storage.getDatabase();
          setDb(finalState);
          const bytes = new TextEncoder().encode(JSON.stringify(finalState)).length;
          void apiClient.recordTenantNetworkActivity(tenant.subdomain, {
            bytesTransferred: bytes,
            writes: seeded.written,
            storageUsedBytes: bytes,
            docCount: 0,
            activeUsersCount: (finalState.users || []).filter((u) => u.isActive !== false).length || 1,
          });
        }
      } finally {
        isCloudHydratingRef.current = false;
      }
    },
    []
  );

  // Firebase Authentication & Strict 3-Surface Resolution Lifecycle
  useEffect(() => {
    let active = true;

    const unsubscribeAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;

      // If an explicit login handler is orchestrating verification, let it complete cleanly
      if (manualAuthFlowRef.current) {
        return;
      }

      if (cloudSyncTimerRef.current) {
        clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = null;
      }

      if (!fbUser) {
        firestoreSync.resetTracking();
        isDeveloperSessionRef.current = false;
        setFirebaseUser(null);
        setIsCloudHydrating(false);

        const urlIntent = resolveUrlPortalIntent();
        if (urlIntent.portal === 'site') {
          setDemoSessionMode(null);
          setSurfaceMode('public_site');
        } else if (urlIntent.portal === 'developer' && urlIntent.demo) {
          setDemoSessionMode('developer');
        } else if (urlIntent.portal === 'workspace' && urlIntent.demo) {
          setDemoSessionMode('workspace');
          if (urlIntent.tenantSlug) setActiveTenantSubdomain(urlIntent.tenantSlug);
        }

        const demoMode = getDemoSessionMode();
        if (demoMode === 'developer') {
          const demoTenants = await apiClient.listAllTenants();
          if (!active) return;
          setDeveloperIdentity({
            name: 'Divas Rayamajhi',
            email: 'divasrayamajhi2@gmail.com',
          });
          setAllTenants(demoTenants);
          setIsDemoMode(true);
          syncBrowserPortalPath('/developer', { demo: '1' });
          setSurfaceMode('developer_portal');
        } else if (demoMode === 'workspace') {
          const demoTenants = await apiClient.listAllTenants();
          if (!active) return;
          const urlSub = urlIntent.tenantSlug || getUrlSubdomainIfPresent();
          const selected =
            (urlSub && demoTenants.find((t) => t.subdomain === urlSub)) || demoTenants[0] || null;
          setAllTenants(demoTenants);
          setActiveTenant(selected);
          activeTenantRef.current = selected;
          setActiveWorkspaceOwnerUid(selected?.ownerUid || null);
          if (selected) {
            setActiveTenantSubdomain(selected.subdomain);
            const snap = loadDemoTenantWorkspaceSnapshot(selected);
            storage.replaceDatabase(snap);
            storage.bindAuthenticatedUser(
              selected.adminEmail || `admin@${selected.subdomain}.${APP_ROOT_DOMAIN}`,
              `${selected.companyName} Admin`
            );
            syncBrowserToTenantSubdomain(selected.subdomain, { demo: true });
          }
          setDb(storage.getDatabase());
          setIsDemoMode(true);
          setSurfaceMode('tenant_workspace');
        } else {
          setIsDemoMode(false);
          setAllTenants([]);
          setActiveTenant(null);
          activeTenantRef.current = null;
          setActiveWorkspaceOwnerUid(null);
        }
        setAuthReady(true);
        return;
      }

      await waitForOnboardingIfActive();
      if (!active || !auth.currentUser) return;

      try {
        await fbUser.reload();
        if (fbUser.emailVerified) {
          await fbUser.getIdToken(true);
        }
      } catch {
        // Continue with current auth state if token refresh is transiently unavailable
      }
      if (!active || !auth.currentUser) return;

      if (!fbUser.emailVerified) {
        setAuthError(
          'Please verify your email address before signing in. Check your inbox or click Resend Verification Email below.'
        );
        firestoreSync.resetTracking();
        isDeveloperSessionRef.current = false;
        setFirebaseUser(null);
        setAllTenants([]);
        setActiveTenant(null);
        activeTenantRef.current = null;
        setActiveWorkspaceOwnerUid(null);
        setIsCloudHydrating(false);
        setAuthReady(true);
        void signOut(auth);
        return;
      }

      setDemoSessionMode(null);
      setIsDemoMode(false);
      setAuthError(null);
      setFirebaseUser(fbUser);
      setIsCloudHydrating(true);
      setAuthReady(true);

      try {
        const developerFlag = await checkIsPlatformDeveloper(fbUser.uid, fbUser.email);
        isDeveloperSessionRef.current = developerFlag;
        if (!active) return;

        const savedSurface = (() => {
          try {
            return window.sessionStorage.getItem(LAST_SURFACE_STORAGE_KEY);
          } catch {
            return null;
          }
        })();

        const intent = loginIntentRef.current;
        loginIntentRef.current = null;
        const urlIntent = resolveUrlPortalIntent();

        // Route A: Developer Portal Session
        if (
          intent?.type === 'developer' ||
          (!intent && urlIntent.portal === 'developer') ||
          (!intent && urlIntent.portal === null && savedSurface === 'developer_portal')
        ) {
          if (!developerFlag) {
            setAuthError(
              'This account is not registered in Developer Accounts. Contact the platform owner to grant developer access.'
            );
            setFirebaseUser(null);
            syncBrowserPortalPath('/developer');
            setSurfaceMode('developer_login');
            void signOut(auth);
            return;
          }

          const resolved = await apiClient.resolveAuthenticatedTenant(
            fbUser.uid,
            fbUser.email,
            true
          );
          if (!active) return;

          setDeveloperIdentity({
            name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Platform Developer',
            email: fbUser.email || `developer@${APP_ROOT_DOMAIN}`,
          });
          setAllTenants(resolved.allTenants);
          setActiveTenant(null);
          activeTenantRef.current = null;
          setActiveWorkspaceOwnerUid(null);
          try {
            window.sessionStorage.setItem(LAST_SURFACE_STORAGE_KEY, 'developer_portal');
          } catch {
            // Ignore storage restrictions
          }
          syncBrowserPortalPath('/developer');
          setSurfaceMode('developer_portal');
          return;
        }

        // Route B: Tenant Workspace Session (either from Workspace Login or reloaded tenant tab)
        const targetCompany =
          intent?.type === 'workspace'
            ? intent.companyName
            : getUrlSubdomainIfPresent() || '';

        if (targetCompany) {
          const wsResult = await apiClient.resolveTenantForWorkspaceLogin(
            targetCompany,
            fbUser.uid,
            fbUser.email,
            developerFlag
          );
          if (!active) return;

          if (wsResult.status === 'quota_exceeded') {
            setAuthError(
              `Unable to verify workspace "${targetCompany}" right now because the cloud database free daily read quota has been reached. Quota resets at midnight Pacific Time, or upgrade in Firebase Console.`
            );
            setFirebaseUser(null);
            setSurfaceMode('workspace_login');
            void signOut(auth);
            return;
          }
          if (wsResult.status === 'not_found') {
            setAuthError(`No provisioned company workspace found for "${targetCompany}".`);
            setFirebaseUser(null);
            setSurfaceMode('workspace_login');
            void signOut(auth);
            return;
          }
          if (wsResult.status === 'suspended') {
            setAuthError(
              `The workspace for "${targetCompany}" is currently suspended. Contact your platform administrator.`
            );
            setFirebaseUser(null);
            setSurfaceMode('workspace_login');
            void signOut(auth);
            return;
          }
          if (wsResult.status === 'maintenance') {
            setAuthError(
              wsResult.tenant?.maintenanceMessage ||
                `Workspace "${targetCompany}" is temporarily in maintenance mode. Please try again shortly.`
            );
            setFirebaseUser(null);
            setSurfaceMode('workspace_login');
            void signOut(auth);
            return;
          }
          if (wsResult.status === 'unauthorized' || !wsResult.tenant) {
            setAuthError(
              `Your account is not authorized to sign in to "${targetCompany}". Enter your tenant Admin credentials or an authorized Developer account.`
            );
            setFirebaseUser(null);
            setSurfaceMode('workspace_login');
            void signOut(auth);
            return;
          }

          await hydrateCloudTenantWorkspace(wsResult.tenant, fbUser, () => active);
          if (!active) return;
          syncBrowserToTenantSubdomain(wsResult.tenant.subdomain);
          try {
            window.sessionStorage.setItem(LAST_SURFACE_STORAGE_KEY, 'tenant_workspace');
          } catch {
            // Ignore storage restrictions
          }
          setActiveTab('dashboard');
          setSurfaceMode('tenant_workspace');
          return;
        }

        // Route C: Reloaded session without explicit tenant parameter
        const resolved = await apiClient.resolveAuthenticatedTenant(
          fbUser.uid,
          fbUser.email,
          developerFlag
        );
        if (!active) return;

        if (developerFlag) {
          setDeveloperIdentity({
            name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Platform Developer',
            email: fbUser.email || `developer@${APP_ROOT_DOMAIN}`,
          });
          setAllTenants(resolved.allTenants);
          setSurfaceMode('developer_portal');
          return;
        }

        if (resolved.status !== 'ok' || !resolved.tenant) {
          setAuthError(
            resolved.status === 'suspended'
              ? 'This company workspace is currently suspended.'
              : 'No active tenant workspace is assigned to this account.'
          );
          setFirebaseUser(null);
          setSurfaceMode('workspace_login');
          void signOut(auth);
          return;
        }

        await hydrateCloudTenantWorkspace(resolved.tenant, fbUser, () => active);
        if (!active) return;
        syncBrowserToTenantSubdomain(resolved.tenant.subdomain);
        setActiveTab('dashboard');
        setSurfaceMode('tenant_workspace');
      } catch (err) {
        if (!active) return;
        if (isFirestoreQuotaError(err)) {
          setAuthError(
            'Cloud database free daily read quota has been reached. Quota resets at midnight Pacific Time, or upgrade in Firebase Console.'
          );
          setSyncWarningBanner(formatFirestoreUserError(err));
          return;
        }
        setFatalSyncError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        if (active) {
          setIsCloudHydrating(false);
        }
      }
    });

    return () => {
      active = false;
      unsubscribeAuth();
      if (cloudSyncTimerRef.current) {
        clearTimeout(cloudSyncTimerRef.current);
      }
      firestoreSync.stopRealtimeListeners();
    };
  }, [hydrateCloudTenantWorkspace]);

  useEffect(() => {
    ensureGlobalEscapeListener();

    const TAB_SHORTCUTS: Record<string, TabType> = {
      '1': 'dashboard',
      '2': 'jobcards',
      '3': 'customers',
      '4': 'inventory',
      '5': 'billing',
      '6': 'accounting',
      '7': 'warranty',
      '8': 'analytics',
      '9': 'admin_settings',
    };

    const isModuleEnabled = (tab: TabType): boolean => {
      if (tab === 'dashboard' || tab === 'jobcards' || tab === 'admin_settings' || tab === 'admin' || tab === 'support') return true;
      if (tab === 'billing') return isIrdMode;
      if (tab === 'purchase') return hasTenantModule(activeTenant, 'sales_billing');
      return hasTenantModule(activeTenant, tab as TenantModuleKey);
    };

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (surfaceMode !== 'tenant_workspace') return;

      // Alt + K or Shift + ? (outside editable inputs) -> Keyboard Shortcuts dialog
      if ((e.altKey && e.key.toLowerCase() === 'k') || (e.key === '?' && !isEditableTarget(e.target))) {
        e.preventDefault();
        setIsShortcutsModalOpen((prev) => !prev);
        return;
      }

      // Alt + N -> Quick New Vehicle Intake (Job Cards)
      if (e.altKey && e.key.toLowerCase() === 'n') {
        if (!isModuleEnabled('jobcards')) return;
        e.preventDefault();
        setActiveTab('jobcards');
        setQuickIntakeTrigger((n) => n + 1);
        return;
      }

      // Alt + 1..9 / 0 -> Switch primary modules
      if (e.altKey && !e.ctrlKey && !e.metaKey && TAB_SHORTCUTS[e.key]) {
        const rawTab = TAB_SHORTCUTS[e.key];
        const nextTab = !isIrdMode && rawTab === 'billing' ? 'sales_billing' : rawTab;
        if (!isModuleEnabled(nextTab)) return;
        e.preventDefault();
        setActiveTab(nextTab);
        setIsMobileNavOpen(false);
        return;
      }

      // "/" outside inputs -> Focus current module's search input
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isEditableTarget(e.target)) {
        const searchInput = document.querySelector<HTMLInputElement>(
          'main input[type="text"], main input[type="search"]'
        );
        if (searchInput) {
          e.preventDefault();
          searchInput.focus();
          searchInput.select();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [surfaceMode, activeTenant, isIrdMode]);

  // Guard activeTab if a developer disables a module or switches IRD vs Non-IRD billing mode
  useEffect(() => {
    if (
      activeTab === 'dashboard' ||
      activeTab === 'jobcards' ||
      activeTab === 'reports' ||
      activeTab === 'support' ||
      activeTab === 'admin_settings' ||
      activeTab === 'admin'
    ) {
      return;
    }
    if (!isIrdMode && activeTab === 'billing') {
      setActiveTab(hasTenantModule(activeTenant, 'sales_billing') ? 'sales_billing' : 'dashboard');
      return;
    }
    if (activeTab === 'purchase') {
      if (!hasTenantModule(activeTenant, 'sales_billing')) {
        setActiveTab('dashboard');
      }
      return;
    }

    if (!hasTenantModule(activeTenant, activeTab as TenantModuleKey)) {
      setActiveTab('dashboard');
    }
  }, [activeTab, activeTenant, isIrdMode]);

  // Real-time badge counter for Support & Help Desk (waiting for workshop, unread escalations, pending admin consent)
  const [supportOpsTick, setSupportOpsTick] = useState(0);
  useEffect(() => {
    return subscribeDeveloperPortalOps(() => setSupportOpsTick((n) => n + 1));
  }, []);

  // Real-time Cloud Firestore support subscription — active only while Support & Help Desk tab is open to preserve daily read quota
  useEffect(() => {
    if (isDemoMode || activeTab !== 'support' || !firebaseUser?.uid || !firebaseUser.emailVerified) return;
    return subscribeSupportCloudForWorkshop({
      ownerUid: activeWorkspaceOwnerUid || firebaseUser.uid,
      tenantAdminEmail: activeTenant?.adminEmail || firebaseUser.email || undefined,
    });
  }, [isDemoMode, activeTab, firebaseUser?.uid, firebaseUser?.emailVerified, firebaseUser?.email, activeWorkspaceOwnerUid, activeTenant?.adminEmail]);

  // Sync state changes with local cache & Cloud Firestore persistence (scoped to active tenant ownerUid)
  const updateDb = (partial: Partial<AppDatabase>) => {
    const effectiveOwnerUid = activeWorkspaceOwnerUid || firebaseUser?.uid;
    const canSyncFirestore = Boolean(firebaseUser?.uid && firebaseUser.emailVerified && effectiveOwnerUid);
    storage.saveDatabase({
      ...partial,
      ...(canSyncFirestore ? { isCloudSynced: false } : {}),
    });
    const nextSnapshot = storage.getDatabase();
    setDb(nextSnapshot);

    if (canSyncFirestore && effectiveOwnerUid) {
      scheduleCloudSync(effectiveOwnerUid, true);
    } else if (isDemoMode && activeTenantRef.current) {
      saveDemoTenantWorkspaceSnapshot(activeTenantRef.current.subdomain, nextSnapshot);
      const bytes = new TextEncoder().encode(JSON.stringify(nextSnapshot)).length;
      void apiClient.recordTenantNetworkActivity(activeTenantRef.current.subdomain, {
        bytesTransferred: Math.max(512, Math.round(bytes * 0.08)),
        writes: 1,
        storageUsedBytes: bytes,
        activeUsersCount: (nextSnapshot.users || []).filter((u) => u.isActive !== false).length || 1,
      });
    }
  };

  const currentUser = db.currentUser;

  // --- NEPAL IRD CBMS REAL-TIME DISPATCH & OFFLINE QUEUE AUTO-FLUSH ---
  const cbmsFlushInFlightRef = useRef(false);

  const dispatchInvoiceToIrdCbms = useCallback(
    async (inv: Invoice, isRealtime: boolean = true) => {
      if (!isIrdMode || effectiveProfile.irdCbmsEnabled === false) return;
      const env = effectiveProfile.irdCbmsEnvironment || 'uat';
      const nowIso = new Date().toISOString();

      if (!isBrowserOnline()) {
        const live = storage.getDatabase();
        const queuedLog = buildOfflineQueuedCbmsLog(inv, effectiveProfile, env);
        const queuedAudit: TenantAuditLogEntry = {
          id: generateUniqueId('AUD'),
          timestamp: nowIso,
          actorName: currentUser?.name || 'System',
          actorRole: currentUser?.role || 'System',
          module: 'IRD CBMS Sync',
          action: 'CBMS_QUEUED_OFFLINE',
          entityType: isCreditNoteInvoice(inv) ? 'CreditNote' : 'Invoice',
          entityRef: inv.invoiceNumber,
          details: `${inv.invoiceNumber} queued locally while offline — will auto-transmit to IRD CBMS (isrealtime: false) once online.`,
          severity: 'Warning',
        };
        updateDb({
          invoices: (live.invoices || []).map((i) =>
            i.id === inv.id
              ? {
                  ...i,
                  cbmsStatus: 'Pending',
                  isRealtimeSynced: false,
                  cbmsQueuedAt: i.cbmsQueuedAt || nowIso,
                }
              : i
          ),
          cbmsLogs: [queuedLog, ...(live.cbmsLogs || [])].slice(0, 1000),
          tenantAuditLogs: [queuedAudit, ...(live.tenantAuditLogs || [])].slice(0, 5000),
        });
        return;
      }

      try {
        const outcome = await transmitDocumentToIrdCbms(inv, effectiveProfile, env, isRealtime);
        const live = storage.getDatabase();
        const syncAudit: TenantAuditLogEntry = {
          id: generateUniqueId('AUD'),
          timestamp: new Date().toISOString(),
          actorName: currentUser?.name || 'System',
          actorRole: currentUser?.role || 'System',
          module: 'IRD CBMS Sync',
          action: outcome.success ? 'CBMS_TRANSMIT_SUCCESS' : 'CBMS_QUEUED_OFFLINE',
          entityType: isCreditNoteInvoice(inv) ? 'CreditNote' : 'Invoice',
          entityRef: inv.invoiceNumber,
          details: outcome.success
            ? `${inv.invoiceNumber} synced to IRD CBMS (${isRealtime ? 'Real-Time' : 'Queued Retry'}) — ACK ${outcome.updatedInvoice.irdSyncDetails?.cbmsAckNumber || 'OK'}.`
            : `${inv.invoiceNumber} CBMS transmission deferred (${outcome.log.message || 'gateway unreachable'}) — retained in retry queue.`,
          severity: outcome.success ? 'Info' : 'Warning',
        };

        updateDb({
          invoices: (live.invoices || []).map((i) =>
            i.id === inv.id
              ? {
                  ...i,
                  cbmsStatus: outcome.updatedInvoice.cbmsStatus,
                  isRealtimeSynced: outcome.updatedInvoice.isRealtimeSynced,
                  cbmsQueuedAt: outcome.updatedInvoice.cbmsQueuedAt,
                  irdSyncDetails: outcome.updatedInvoice.irdSyncDetails,
                  irdCompliance: outcome.updatedInvoice.irdCompliance,
                }
              : i
          ),
          cbmsLogs: [outcome.log, ...(live.cbmsLogs || [])].slice(0, 1000),
          tenantAuditLogs: [syncAudit, ...(live.tenantAuditLogs || [])].slice(0, 5000),
        });
      } catch {
        // Never block billing if network request fails unexpectedly; invoice remains Pending in queue.
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isIrdMode, effectiveProfile, currentUser?.name, currentUser?.role]
  );

  const flushPendingCbmsQueue = useCallback(async () => {
    if (!isIrdMode || effectiveProfile.irdCbmsEnabled === false) return;
    if (!isBrowserOnline() || cbmsFlushInFlightRef.current) return;

    const live = storage.getDatabase();
    const pendingInvoices = (live.invoices || [])
      .filter(
        (inv) =>
          !isInvoiceSyncedToCbms(inv) &&
          (inv.cbmsStatus === 'Pending' ||
            inv.cbmsStatus === 'Failed' ||
            Boolean(inv.cbmsQueuedAt))
      )
      .slice()
      .reverse(); // oldest first so fiscal sequence order is preserved

    if (pendingInvoices.length === 0) return;
    cbmsFlushInFlightRef.current = true;
    try {
      for (const queuedInv of pendingInvoices) {
        if (!isBrowserOnline()) break;
        await dispatchInvoiceToIrdCbms(queuedInv, false);
      }
    } finally {
      cbmsFlushInFlightRef.current = false;
    }
  }, [isIrdMode, effectiveProfile.irdCbmsEnabled, dispatchInvoiceToIrdCbms]);

  useEffect(() => {
    if (surfaceMode !== 'tenant_workspace' || !isIrdMode) return;
    const handleOnline = () => {
      void flushPendingCbmsQueue();
    };
    window.addEventListener('online', handleOnline);
    const startupTimer = window.setTimeout(() => {
      if (isBrowserOnline()) {
        void flushPendingCbmsQueue();
      }
    }, 2000);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.clearTimeout(startupTimer);
    };
  }, [surfaceMode, isIrdMode, activeTenant?.id, flushPendingCbmsQueue]);

  // --- SEPARATED AUTHENTICATION HANDLERS (WEBSITE, DEVELOPER PORTAL, TENANT WORKSPACE) ---
  const enterDemoTenantWorkspace = useCallback(
    async (tenant: TenantRecord, actorEmail: string, actorName: string) => {
      setDemoSessionMode('workspace');
      setIsDemoMode(true);
      setAuthError(null);
      setFatalSyncError(null);
      setActiveTenantSubdomain(tenant.subdomain);
      setActiveTenant(tenant);
      activeTenantRef.current = tenant;
      setActiveWorkspaceOwnerUid(tenant.ownerUid);
      const snap = loadDemoTenantWorkspaceSnapshot(tenant);
      storage.replaceDatabase(snap);
      storage.bindAuthenticatedUser(actorEmail, actorName);
      const nextDb = storage.getDatabase();
      setDb(nextDb);
      const bytes = new TextEncoder().encode(JSON.stringify(nextDb)).length;
      await apiClient.recordTenantNetworkActivity(tenant.subdomain, {
        bytesTransferred: bytes,
        reads: 12,
        storageUsedBytes: bytes,
        activeUsersCount: (nextDb.users || []).filter((u) => u.isActive !== false).length || 1,
      });
      syncBrowserToTenantSubdomain(tenant.subdomain, { demo: true });
      setActiveTab('dashboard');
      setSurfaceMode('tenant_workspace');
      setIsCloudHydrating(false);
      setAuthReady(true);
    },
    []
  );

  const handleEnterWorkspaceDemo = useCallback(
    (companyHint?: string) => {
      setDemoSessionMode('workspace');
      void apiClient.listAllTenants().then((demoTenants) => {
        const slug = companyHint ? normalizeCompanySlug(companyHint) : '';
        const matched =
          (slug &&
            demoTenants.find(
              (t) =>
                t.subdomain.toLowerCase() === slug ||
                t.companyName.toLowerCase() === (companyHint || '').trim().toLowerCase()
            )) ||
          demoTenants[0];
        if (matched) {
          void enterDemoTenantWorkspace(
            matched,
            matched.adminEmail || `admin@${matched.subdomain}.${APP_ROOT_DOMAIN}`,
            `${matched.companyName} Admin`
          );
        }
      });
    },
    [enterDemoTenantWorkspace]
  );

  const handleEnterDeveloperDemo = useCallback(() => {
    setDemoSessionMode('developer');
    setIsDemoMode(true);
    setAuthError(null);
    setFatalSyncError(null);
    setActiveTenant(null);
    activeTenantRef.current = null;
    setActiveWorkspaceOwnerUid(null);
    syncBrowserPortalPath('/developer', { demo: '1' }, true);
    setDeveloperIdentity({
      name: 'Divas Rayamajhi',
      email: 'divasrayamajhi2@gmail.com',
    });
    void apiClient.listAllTenants().then((demoTenants) => {
      setAllTenants(demoTenants);
      setSurfaceMode('developer_portal');
      setIsCloudHydrating(false);
      setAuthReady(true);
    });
  }, []);

  // Support browser Back/Forward navigation across the 3 independent portal routes
  useEffect(() => {
    const handlePopState = () => {
      const intent = resolveUrlPortalIntent();
      setAuthError(null);
      if (intent.portal === 'developer') {
        if (intent.demo) {
          handleEnterDeveloperDemo();
        } else {
          setDemoSessionMode(null);
          setIsDemoMode(false);
          setSurfaceMode('developer_login');
        }
        return;
      }
      if (intent.portal === 'workspace') {
        if (intent.demo) {
          handleEnterWorkspaceDemo(intent.companyHint || undefined);
        } else {
          setDemoSessionMode(null);
          setIsDemoMode(false);
          setWorkspaceCompanyHint(intent.companyHint);
          setSurfaceMode('workspace_login');
        }
        return;
      }
      setDemoSessionMode(null);
      setIsDemoMode(false);
      setSurfaceMode('public_site');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [handleEnterDeveloperDemo, handleEnterWorkspaceDemo]);

  const handleDeveloperGoogleSignIn = useCallback(async () => {
    setAuthError(null);
    loginIntentRef.current = { type: 'developer' };
    await signInWithPopup(auth, googleProvider);
  }, []);

  const handleDeveloperEmailSignIn = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    const normalizedEmail = email.trim().toLowerCase();
    loginIntentRef.current = { type: 'developer' };
    try {
      await signInWithEmailAndPassword(auth, normalizedEmail, password);
    } catch (err) {
      // Allow sandbox developer testing when Email/Password is not enabled in Firebase Auth
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      const matchedDemoDev = readDemoDevelopers().find(
        (d) => d.isActive && d.email.toLowerCase() === normalizedEmail
      );
      if (
        matchedDemoDev &&
        password.length >= 6 &&
        (code === 'auth/operation-not-allowed' ||
          code === 'auth/invalid-credential' ||
          code === 'auth/user-not-found')
      ) {
        const passwordValid = await verifyDemoAccountPassword(normalizedEmail, password);
        if (!passwordValid) {
          throw new Error('Invalid password for this developer account. Use Forgot Password if needed.');
        }
        if (matchedDemoDev.emailVerified === false) {
          throw new Error(
            'Please verify your developer email address before signing in. (In Sandbox mode, you can also toggle verification inside Developer Accounts.)'
          );
        }
        setDemoSessionMode('developer');
        setIsDemoMode(true);
        setDeveloperIdentity({ name: matchedDemoDev.name, email: matchedDemoDev.email });
        const demoTenants = await apiClient.listAllTenants();
        setAllTenants(demoTenants);
        syncBrowserPortalPath('/developer', { demo: '1' });
        setSurfaceMode('developer_portal');
        return;
      }
      throw err;
    }
  }, []);

  const handleWorkspaceSignIn = useCallback(
    async (companyName: string, email: string, password: string) => {
      setAuthError(null);
      const normalizedEmail = email.trim().toLowerCase();
      manualAuthFlowRef.current = true;
      loginIntentRef.current = { type: 'workspace', companyName };

      try {
        let fbUser: FirebaseUser | null = null;
        let firebaseErr: unknown = null;
        try {
          const cred = await signInWithEmailAndPassword(auth, normalizedEmail, password);
          fbUser = cred.user;
        } catch (err) {
          firebaseErr = err;
        }

        if (fbUser) {
          try {
            await fbUser.reload();
            if (fbUser.emailVerified) {
              await fbUser.getIdToken(true);
            }
          } catch {
            // Continue with fresh sign-in credentials
          }
          if (!fbUser.emailVerified) {
            await signOut(auth).catch(() => {});
            throw new Error(
              'Please verify your work email address before signing into your workspace. Check your inbox or click Resend Verification Email below.'
            );
          }

          setDemoSessionMode(null);
          setIsDemoMode(false);
          const developerFlag = await checkIsPlatformDeveloper(fbUser.uid, fbUser.email);
          isDeveloperSessionRef.current = developerFlag;
          const wsResult = await apiClient.resolveTenantForWorkspaceLogin(
            companyName,
            fbUser.uid,
            fbUser.email,
            developerFlag
          );

          if (wsResult.status === 'quota_exceeded') {
            await signOut(auth).catch(() => {});
            throw new Error(
              `Your email & password were verified, but workspace "${companyName}" could not be read because the cloud database free daily read quota has been reached. Quota resets at midnight Pacific Time, or upgrade the database in Firebase Console.`
            );
          }
          if (wsResult.status === 'not_found') {
            await signOut(auth).catch(() => {});
            throw new Error(`No provisioned workspace found for "${companyName}".`);
          }
          if (wsResult.status === 'suspended') {
            await signOut(auth).catch(() => {});
            throw new Error(
              `Workspace "${companyName}" is currently suspended. Please contact your platform administrator.`
            );
          }
          if (wsResult.status === 'maintenance') {
            await signOut(auth).catch(() => {});
            throw new Error(
              wsResult.tenant?.maintenanceMessage ||
                `Workspace "${companyName}" is temporarily under maintenance. Please retry shortly.`
            );
          }
          if (wsResult.status === 'unauthorized' || !wsResult.tenant) {
            await signOut(auth).catch(() => {});
            throw new Error(
              `Account "${normalizedEmail}" is not authorized for "${companyName}". Sign in with your Tenant Admin credentials or an authorized Developer account.`
            );
          }

          setFirebaseUser(fbUser);
          setIsCloudHydrating(true);
          await hydrateCloudTenantWorkspace(wsResult.tenant, fbUser);
          syncBrowserToTenantSubdomain(wsResult.tenant.subdomain);
          try {
            window.sessionStorage.setItem(LAST_SURFACE_STORAGE_KEY, 'tenant_workspace');
          } catch {
            // Ignore storage restrictions
          }
          setActiveTab('dashboard');
          setSurfaceMode('tenant_workspace');
          setIsCloudHydrating(false);
          return;
        }

        // Sandbox credential fallback: enables testing newly onboarded tenants & added Developer Accounts
        const errCode =
          typeof firebaseErr === 'object' && firebaseErr !== null && 'code' in firebaseErr
            ? String((firebaseErr as { code?: string }).code)
            : '';

        if (
          password.length >= 6 &&
          (errCode === 'auth/operation-not-allowed' ||
            errCode === 'auth/invalid-credential' ||
            errCode === 'auth/wrong-password' ||
            errCode === 'auth/user-not-found')
        ) {
          setDemoSessionMode('workspace');
          const demoTenants = await apiClient.listAllTenants();
          const matchedDemoTenant = demoTenants.find((t) =>
            matchesTenantCompanyInput(t, companyName)
          );
          const matchedLiveMirrorTenant = readLiveTenantsMirror().find((t) =>
            matchesTenantCompanyInput(t, companyName)
          );

          const matchedTenant =
            matchedDemoTenant ||
            (matchedLiveMirrorTenant &&
            (errCode === 'auth/operation-not-allowed' ||
              matchedLiveMirrorTenant.authProvisionStatus?.authCreated === false)
              ? matchedLiveMirrorTenant
              : undefined);

          if (!matchedTenant) {
            setDemoSessionMode(null);
            if (matchedLiveMirrorTenant) {
              throw new Error(
                `Invalid email or password for "${matchedLiveMirrorTenant.companyName}". Check your credentials, sign in with Google, or click Forgot Password.`
              );
            }
            if (errCode !== 'auth/operation-not-allowed') {
              throw new Error(
                `Invalid email or password for "${companyName}". Verify your work email and password, use "Sign in with Google", or click "Forgot Password".`
              );
            }
            throw new Error(`No provisioned company workspace found for "${companyName}".`);
          }

          const matchedDev = readDemoDevelopers().find(
            (d) => d.isActive && d.email.toLowerCase() === normalizedEmail
          );
          const isTenantAdmin = matchedTenant.adminEmail?.toLowerCase() === normalizedEmail;

          if (!matchedTenant.isActive && !matchedDev) {
            setDemoSessionMode(null);
            throw new Error(`Workspace "${matchedTenant.companyName}" is currently suspended.`);
          }

          if (matchedTenant.maintenanceMode && !matchedDev) {
            setDemoSessionMode(null);
            throw new Error(
              matchedTenant.maintenanceMessage ||
                `Workspace "${matchedTenant.companyName}" is currently in maintenance mode.`
            );
          }

          if (matchedDev || isTenantAdmin) {
            const passwordValid = await verifyDemoAccountPassword(normalizedEmail, password);
            if (!passwordValid) {
              setDemoSessionMode(null);
              throw new Error('Invalid password. Verify your password or use Forgot Password.');
            }
            if (matchedDev && matchedDev.emailVerified === false) {
              setDemoSessionMode(null);
              throw new Error(
                'Please verify your developer email address before signing into a tenant workspace.'
              );
            }
            if (!matchedDev && isTenantAdmin && matchedTenant.adminEmailVerified === false) {
              setDemoSessionMode(null);
              throw new Error(
                'Please verify your Tenant Admin email address before signing in. (Check your verification email or toggle verification inside Developer Portal Sandbox.)'
              );
            }
            await enterDemoTenantWorkspace(
              matchedTenant,
              normalizedEmail,
              matchedDev
                ? `${matchedDev.name} (Developer Support)`
                : `${matchedTenant.companyName} Admin`
            );
            return;
          }

          setDemoSessionMode(null);
          throw new Error(
            `Email "${normalizedEmail}" is not authorized for "${matchedTenant.companyName}". Use the tenant Admin email (${matchedTenant.adminEmail || 'assigned admin'}) or an active Developer account.`
          );
        }

        throw firebaseErr;
      } finally {
        manualAuthFlowRef.current = false;
        loginIntentRef.current = null;
      }
    },
    [enterDemoTenantWorkspace, hydrateCloudTenantWorkspace]
  );

  const handleRequestPasswordReset = useCallback(
    async (email: string, mode: AuthScreenMode, companyHint?: string): Promise<string> => {
      const slug = companyHint ? normalizeCompanySlug(companyHint) : undefined;
      const res = await apiClient.sendPasswordReset(email, {
        type: mode === 'developer' ? 'developer' : 'tenant',
        targetId: slug && slug.length >= 2 ? slug : undefined,
        companyName: companyHint,
      });
      return res.message;
    },
    []
  );

  const handleResendVerification = useCallback(
    async (email: string, password: string): Promise<string> => {
      const normalizedEmail = email.trim().toLowerCase();
      manualAuthFlowRef.current = true;
      try {
        const cred = await signInWithEmailAndPassword(auth, normalizedEmail, password);
        if (cred.user.emailVerified) {
          await signOut(auth).catch(() => {});
          return 'Your email address is already verified. You can sign in now.';
        }
        await sendEmailVerification(cred.user);
        await signOut(auth).catch(() => {});
        return `Verification email resent to ${normalizedEmail}. Open the link in your inbox, then sign in again.`;
      } catch (err) {
        await signOut(auth).catch(() => {});
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: string }).code)
            : '';
        if (code === 'auth/too-many-requests') {
          throw new Error('Verification email was sent recently. Please check your inbox or spam folder before requesting another.');
        }
        throw new Error(
          err instanceof Error
            ? err.message
            : 'Unable to resend verification email. Confirm your email and password are correct.'
        );
      } finally {
        manualAuthFlowRef.current = false;
      }
    },
    []
  );

  // From Developer Portal: routes strictly to Workspace Login (forces Developer ID & Password entry)
  const handleOpenTenantSignInFromDevPortal = useCallback((tenantSubdomain: string) => {
    if (cloudSyncTimerRef.current) {
      clearTimeout(cloudSyncTimerRef.current);
      cloudSyncTimerRef.current = null;
    }
    firestoreSync.resetTracking();
    isDeveloperSessionRef.current = false;
    setDemoSessionMode(null);
    setIsDemoMode(false);
    setActiveTenant(null);
    activeTenantRef.current = null;
    setActiveWorkspaceOwnerUid(null);
    try {
      window.sessionStorage.removeItem(LAST_SURFACE_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }
    void signOut(auth);
    setWorkspaceCompanyHint(tenantSubdomain);
    setAuthError(null);
    syncBrowserPortalPath('/workspace', { company: tenantSubdomain }, true);
    setSurfaceMode('workspace_login');
  }, []);

  const handleLogout = () => {
    if (cloudSyncTimerRef.current) {
      clearTimeout(cloudSyncTimerRef.current);
      cloudSyncTimerRef.current = null;
    }
    firestoreSync.resetTracking();
    isDeveloperSessionRef.current = false;
    setDemoSessionMode(null);
    setIsDemoMode(false);
    setAllTenants([]);
    setActiveTenant(null);
    activeTenantRef.current = null;
    setActiveWorkspaceOwnerUid(null);
    setActiveTab('dashboard');
    setWorkspaceCompanyHint('');
    setAuthError(null);
    try {
      window.sessionStorage.removeItem(LAST_SURFACE_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }
    clearBrowserPortalParams();
    storage.logout();
    void signOut(auth);
    setSurfaceMode('public_site');
  };

  // Badges Calculation for Navigation
  const partsList = db.parts || [];
  const jobCardsList = db.jobCards || [];
  const invoicesList = db.invoices || [];
  const warrantyClaimsList = db.warrantyClaims || [];

  const lowStockCount = partsList.filter(p => p && p.currentStock <= p.minReorderLevel).length;
  const activeJobCardsCount = jobCardsList.filter(jc => jc && jc.status !== 'Delivered').length;
  const unpaidInvoicesCount = isIrdMode
    ? invoicesList.filter(i => i && i.status !== 'Paid').length
    : (db.manualInvoices || []).filter(m => m && m.paymentStatus !== 'Paid').length;
  const pendingWarrantyCount = warrantyClaimsList.filter(w => w && (w.status === 'Submitted to OEM' || w.status === 'OEM Inspection / Under Review')).length;
  const supportAlertsCount = (() => {
    void supportOpsTick;
    const slug = (activeTenant?.subdomain || 'lavish').toLowerCase();
    const ops = loadDeveloperPortalOps();
    return ops.supportTickets.filter(
      (t) =>
        t.tenantSubdomain.toLowerCase() === slug &&
        (t.status === 'Waiting for Workshop' ||
          t.remoteSession?.status === 'Pending Admin Consent' ||
          (t.escalationNotifications || []).some((n) => !n.readByTenant))
    ).length;
  })();

  // --- USER SWITCHER (DISABLED — Logout required to switch accounts) ---
  const handleSwitchUser = (_userId: string) => {
    // Profile switching while authenticated is disallowed; users must log out and sign in with credentials.
  };

  // --- JOB CARDS HANDLERS ---
  const syncJobCardContactToCustomers = (jc: JobCard, customersList: Customer[]): Customer[] => {
    const cleanPhone = (jc.customerPhone || '').trim();
    const cleanPhoneDigits = cleanPhone.replace(/[^0-9]/g, '');
    const cleanName = (jc.customerName || '').trim();
    const rawReg = (jc.vehicle?.registrationNumber || '').trim().toUpperCase();
    const cleanReg = rawReg.replace(/[^A-Z0-9]/g, '');
    const rawVin = (jc.vehicle?.vinNumber || jc.vehicle?.chassisNumber || '').trim().toUpperCase();
    const cleanVin = rawVin.replace(/[^A-Z0-9]/g, '');
    const visitDate = (jc.arrivalDate || jc.createdAt || new Date().toISOString()).slice(0, 10);
    if (!cleanPhone && !cleanName && !cleanReg) return customersList;

    const list = customersList || [];
    const buildVehicleSnapshot = (): Vehicle | null => {
      if (!rawReg && !jc.vehicle) return null;
      return {
        id: jc.vehicle?.id || generateUniqueId('VEH'),
        registrationNumber: rawReg || jc.vehicle?.registrationNumber || 'UNREGISTERED',
        make: jc.vehicle?.make || jc.vehicle?.brand || 'Generic',
        brand: jc.vehicle?.brand || jc.vehicle?.make || 'Generic',
        model: jc.vehicle?.model || 'Vehicle',
        year: jc.vehicle?.year || new Date().getFullYear(),
        fuelType: jc.vehicle?.fuelType || 'Petrol',
        color: jc.vehicle?.color || 'Standard',
        odometerReading: Number(jc.vehicle?.odometerReading ?? 0),
        vinNumber: rawVin || undefined,
        chassisNumber: rawVin || undefined,
        engineNumber: jc.vehicle?.engineNumber || undefined,
        customerName: cleanName || undefined,
        totalServiceCount: jc.vehicle?.totalServiceCount || 1,
        totalBilledAmount: jc.vehicle?.totalBilledAmount || 0,
        lastServiceDate: visitDate,
        lastServiceType: jc.serviceType || jc.vehicle?.lastServiceType,
        lastJobCardNumber: jc.jobCardNumber,
      };
    };

    let matchedExisting = false;
    const updatedList = list.map((cust) => {
      const matchesId = Boolean(jc.customerId && cust.id === jc.customerId);
      const custPhoneDigits = (cust.phone || '').replace(/[^0-9]/g, '');
      const matchesPhone = Boolean(
        cleanPhoneDigits.length >= 7 &&
        custPhoneDigits.length >= 7 &&
        (custPhoneDigits === cleanPhoneDigits ||
          custPhoneDigits.endsWith(cleanPhoneDigits) ||
          cleanPhoneDigits.endsWith(custPhoneDigits))
      );
      const matchesReg = Boolean(
        (cleanReg || cleanVin) &&
        (cust.vehicles || []).some((v) => {
          const vReg = (typeof v === 'string' ? v : v?.registrationNumber || '')
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '');
          const vVin = (typeof v === 'string' ? '' : v?.vinNumber || v?.chassisNumber || '')
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '');
          return (cleanReg && vReg === cleanReg) || (cleanVin && vVin === cleanVin);
        })
      );

      if (!matchesId && !matchesPhone && !matchesReg) return cust;
      matchedExisting = true;

      // Ensure the job card's vehicle is present and updated in the customer's garage
      const existingVehicles = Array.isArray(cust.vehicles) ? [...cust.vehicles] : [];
      const vehicleSnap = buildVehicleSnapshot();
      if (vehicleSnap) {
        const vehIdx = existingVehicles.findIndex((v) => {
          const vReg = (typeof v === 'string' ? v : v?.registrationNumber || '')
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '');
          const vVin = (typeof v === 'string' ? '' : v?.vinNumber || v?.chassisNumber || '')
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '');
          return (cleanReg && vReg === cleanReg) || (cleanVin && vVin === cleanVin);
        });
        if (vehIdx === -1) {
          existingVehicles.push(vehicleSnap);
        } else {
          const existingVeh = existingVehicles[vehIdx];
          if (typeof existingVeh === 'object' && existingVeh) {
            existingVehicles[vehIdx] = {
              ...existingVeh,
              odometerReading: vehicleSnap.odometerReading || existingVeh.odometerReading,
              vinNumber: vehicleSnap.vinNumber || existingVeh.vinNumber,
              chassisNumber: vehicleSnap.chassisNumber || existingVeh.chassisNumber,
              engineNumber: vehicleSnap.engineNumber || existingVeh.engineNumber,
              customerName: cleanName || existingVeh.customerName,
              lastServiceDate: visitDate,
              lastJobCardNumber: jc.jobCardNumber || existingVeh.lastJobCardNumber,
            };
          } else {
            existingVehicles[vehIdx] = vehicleSnap;
          }
        }
      }

      return ensureCustomerUid({
        ...cust,
        phone: cleanPhone || cust.phone,
        name: cleanName || cust.name,
        lastVisit: visitDate || cust.lastVisit,
        vehicles: existingVehicles,
      });
    });

    if (!matchedExisting && (cleanName || cleanPhone)) {
      const vehicleSnap = buildVehicleSnapshot();
      const createdCustomer: Customer = {
        id: jc.customerId || generateUniqueId('CUST'),
        customerUid: generatePassengerUid(updatedList),
        name: cleanName || `Customer (${cleanPhone})`,
        phone: cleanPhone,
        email: cleanName ? `${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@nepalmail.com` : '',
        address: 'Kathmandu, Nepal',
        panVatNumber: jc.customerPan || undefined,
        customerType: 'Individual',
        createdAt: new Date().toISOString().slice(0, 10),
        lastVisit: visitDate,
        totalSpent: 0,
        outstandingBalance: 0,
        vehicles: vehicleSnap ? [vehicleSnap] : [],
      };
      return [createdCustomer, ...updatedList];
    }

    return updatedList;
  };

  const handleCreateJobCard = (newJc: JobCard) => {
    const liveDb = storage.getDatabase();
    const updatedCards = [newJc, ...(liveDb.jobCards || [])];
    const syncedCustomers = syncJobCardContactToCustomers(newJc, liveDb.customers || []);
    const updatedBays = (liveDb.bays || []).map((b) => {
      if (b.status === 'Maintenance') return b;
      const matchesTarget =
        Boolean(newJc.bayNumber) &&
        (b.name === newJc.bayNumber ||
          b.bayNumber === newJc.bayNumber ||
          (b.name && newJc.bayNumber.toLowerCase().includes(b.name.toLowerCase())));
      if (matchesTarget && newJc.status !== 'Delivered' && newJc.status !== 'Ready for Billing') {
        return {
          ...b,
          status: 'Occupied' as const,
          currentJobCardId: newJc.id,
          currentVehicleReg: newJc.vehicle?.registrationNumber,
        };
      }
      return b;
    });
    updateDb({ jobCards: updatedCards, customers: syncedCustomers, bays: updatedBays });
  };

  const hasLinkedRegularInvoice = (jc: JobCard, invoicesList: Invoice[] = db.invoices || []) => {
    if (jc.invoiceId || jc.invoiceNumber) return true;
    return invoicesList.some(
      (inv) =>
        !isCreditNoteInvoice(inv) &&
        ((inv.jobCardId && inv.jobCardId === jc.id) ||
          (inv.jobCardNumber && inv.jobCardNumber === jc.jobCardNumber))
    );
  };

  const sealDeliveredInvoicedJobCard = (jc: JobCard, actorName: string): JobCard => {
    const nowIso = new Date().toISOString();
    return {
      ...jc,
      status: 'Delivered',
      isLocked: true,
      lockedAt: nowIso,
      lockedBy: actorName,
      lockHash:
        jc.lockHash ||
        `NPL-JC-${jc.jobCardNumber}-${Date.now().toString(36).toUpperCase()}-${Math.random()
          .toString(36)
          .substring(2, 8)
          .toUpperCase()}`,
      reopenedByAdmin: false,
    };
  };

  const handleUpdateJobCard = (updatedJc: JobCard) => {
    const liveDb = storage.getDatabase();
    const prevJc = (liveDb.jobCards || []).find((jc) => jc.id === updatedJc.id);

    // Hard role enforcement: Once closed & locked, ONLY Admin can reopen or modify a Job Card
    if (prevJc?.isLocked && currentUser.role !== 'Admin') {
      return;
    }

    const isAdminReopening = Boolean(
      prevJc?.isLocked && !updatedJc.isLocked && currentUser.role === 'Admin'
    );

    // Auto-close & lock when vehicle is marked Delivered AND an invoice is already generated
    let finalJc: JobCard = updatedJc;
    let didAutoClose = false;
    if (
      !isAdminReopening &&
      updatedJc.status === 'Delivered' &&
      hasLinkedRegularInvoice(updatedJc, liveDb.invoices || []) &&
      !updatedJc.isLocked
    ) {
      finalJc = sealDeliveredInvoicedJobCard(updatedJc, currentUser?.name || 'System Auto-Close');
      didAutoClose = true;
    } else if (
      !isAdminReopening &&
      updatedJc.isLocked &&
      !prevJc?.isLocked &&
      !updatedJc.lockedAt
    ) {
      finalJc = {
        ...updatedJc,
        lockedAt: new Date().toISOString(),
        lockedBy: updatedJc.lockedBy || currentUser?.name || 'Workshop Staff',
      };
    }

    const versionedFinalJc = stampVersionedMutation(finalJc, currentUser);
    const updatedCards = (liveDb.jobCards || []).map((jc) =>
      jc.id === versionedFinalJc.id ? versionedFinalJc : jc
    );
    const syncedCustomers = syncJobCardContactToCustomers(versionedFinalJc, liveDb.customers || []);

    // Sync bay availability automatically while never overriding a bay under Maintenance
    const isReleasingStage = versionedFinalJc.status === 'Delivered' || versionedFinalJc.status === 'Ready for Billing';
    const bayMatches = (b: BayArea, bayLabel?: string) =>
      Boolean(bayLabel) &&
      (b.name === bayLabel ||
        b.bayNumber === bayLabel ||
        (b.name && bayLabel!.toLowerCase().includes(b.name.toLowerCase())));

    const updatedBays = (liveDb.bays || []).map((b) => {
      const wasHoldingThisJc = b.currentJobCardId === finalJc.id || bayMatches(b, prevJc?.bayNumber);
      const matchesNewBay = bayMatches(b, finalJc.bayNumber);

      if (isReleasingStage) {
        if (wasHoldingThisJc || matchesNewBay) {
          return {
            ...b,
            status: b.status === 'Maintenance' ? ('Maintenance' as const) : ('Available' as const),
            currentJobCardId: undefined,
            currentVehicleReg: undefined,
          };
        }
        return b;
      }

      // Active stage: if bay changed, release old bay (unless Maintenance) and occupy new bay (unless Maintenance)
      if (prevJc && prevJc.bayNumber !== finalJc.bayNumber) {
        if (matchesNewBay && b.status !== 'Maintenance') {
          return {
            ...b,
            status: 'Occupied' as const,
            currentJobCardId: finalJc.id,
            currentVehicleReg: finalJc.vehicle?.registrationNumber,
          };
        }
        if (wasHoldingThisJc && !matchesNewBay) {
          return {
            ...b,
            status: b.status === 'Maintenance' ? ('Maintenance' as const) : ('Available' as const),
            currentJobCardId: undefined,
            currentVehicleReg: undefined,
          };
        }
      }
      return b;
    });

    const jcAuditEntry = buildAuditDiffEntry({
      actor: currentUser,
      module: 'Job Cards',
      action: isAdminReopening ? 'REOPEN_JOB_CARD' : didAutoClose ? 'AUTO_CLOSE_JOB_CARD' : 'UPDATE_JOB_CARD',
      entityType: 'JobCard',
      entityRef: versionedFinalJc.jobCardNumber || versionedFinalJc.id,
      before: prevJc as unknown as Record<string, unknown>,
      after: versionedFinalJc as unknown as Record<string, unknown>,
      severity: isAdminReopening ? 'Warning' : 'Info',
    });

    updateDb({
      jobCards: updatedCards,
      customers: syncedCustomers,
      bays: updatedBays,
      tenantAuditLogs: [jcAuditEntry, ...(liveDb.tenantAuditLogs || [])].slice(0, 500),
    });

    if (didAutoClose) {
      showLifecycleToast(
        `Job Card ${finalJc.jobCardNumber} Closed & Locked`,
        'Vehicle marked Delivered with Tax Invoice generated. Job Card is now closed — only an Admin can reopen it.',
        'locked'
      );
    } else if (isAdminReopening) {
      showLifecycleToast(
        `Job Card ${finalJc.jobCardNumber} Re-Opened by Admin`,
        `Unlocked by ${currentUser.name} for authorized adjustments. Marking Delivered or generating a new invoice will auto-close it again.`,
        'reopened'
      );
    }
  };

  const handleCreateAppointment = (newApt: Appointment) => {
    const updatedApts = [newApt, ...db.appointments];
    updateDb({ appointments: updatedApts });
  };

  // --- VEHICLE READY / PICKUP SMS & MESSAGE NOTIFICATION HANDLER ---
  const handleTriggerReadyNotification = (jc: JobCard) => {
    const nowIso = new Date().toISOString();
    const todayDate = nowIso.slice(0, 10);
    const workshopName = db.profile?.name || 'Continental Auto Kraft';
    const workshopPhone = db.profile?.contactNumber || '+977-1-4378920';
    const customerContact = (jc.customerPhone || '').trim();
    const message = `Vehicle Ready for Pickup: ${jc.vehicle?.registrationNumber || ''} (${jc.vehicle?.brand || jc.vehicle?.make || ''} ${jc.vehicle?.model || ''}) under ${jc.jobCardNumber} is Ready for Billing & Pickup at ${workshopName}. Customer: ${jc.customerName}. Workshop Helpline: ${workshopPhone}.`;

    const newLog: ReadyNotificationLog = {
      id: generateUniqueId('NTF'),
      jobCardId: jc.id,
      jobCardNumber: jc.jobCardNumber,
      vehicleReg: jc.vehicle?.registrationNumber || '',
      vehicleLabel: `${jc.vehicle?.brand || jc.vehicle?.make || ''} ${jc.vehicle?.model || ''}`.trim() || 'Vehicle',
      customerName: jc.customerName,
      recipientPhone: customerContact,
      channel: 'SMS & Message',
      message,
      sentAt: nowIso,
      bsDate: adToBs(todayDate).formatted,
      isRead: false,
    };

    const updatedCards = (db.jobCards || []).map((card) =>
      card.id === jc.id ? { ...card, readyNotificationSentAt: nowIso } : card
    );

    updateDb({
      jobCards: updatedCards,
      readyNotifications: [newLog, ...(db.readyNotifications || [])],
    });
    setActiveReadyToast(newLog);
  };

  const handleMarkNotificationsRead = () => {
    const updated = (db.readyNotifications || []).map((n) => ({ ...n, isRead: true }));
    updateDb({ readyNotifications: updated });
  };

  // Convert Job Card to Nepal IRD Tax Invoice (13% VAT) — supports Individual/Company Billing & Separate Supplementary Invoices for Re-Opened Paid Job Cards
  const handleConvertJobCardToInvoice = (jc: JobCard, options?: TaxInvoiceGenerationOptions) => {
    // Check existing regular (non-credit-note) invoices for this Job Card
    const existingRegularInvoices = (db.invoices || []).filter(
      (inv) =>
        !isCreditNoteInvoice(inv) &&
        (inv.jobCardId === jc.id ||
          inv.jobCardNumber === jc.jobCardNumber ||
          (jc.invoiceId && inv.id === jc.invoiceId) ||
          (jc.invoiceNumber && inv.invoiceNumber === jc.invoiceNumber))
    );

    const hasExistingInvoice = existingRegularInvoices.length > 0;
    const allExistingPaid =
      hasExistingInvoice && existingRegularInvoices.every((inv) => inv.status === 'Paid');

    const billedLaborSet = new Set(jc.billedLaborIds || []);
    const billedPartSet = new Set(jc.billedPartIds || []);
    const allParts = jc.partsRequested || jc.partsItems || [];
    const allLabor = jc.laborItems || [];

    const isSupplementary =
      hasExistingInvoice && (Boolean(options?.onlyUnbilledItems) || allExistingPaid);

    // If an UNPAID invoice already exists for this job card, open it instead of duplicating
    if (hasExistingInvoice && !isSupplementary) {
      setActiveTab('billing');
      setPrintInvoice(existingRegularInvoices[0]);
      return;
    }

    // For a re-opened Paid Job Card, bill ONLY newly added unbilled items under a separate new Tax Invoice
    // while keeping the earlier Paid invoice permanently Paid and untouched
    const rawParts = isSupplementary
      ? allParts.filter((p) => !billedPartSet.has(p.id))
      : allParts;
    const rawLabor = isSupplementary
      ? allLabor.filter((l) => !billedLaborSet.has(l.id))
      : allLabor;

    if (isSupplementary && rawParts.length === 0 && rawLabor.length === 0) {
      setActiveTab('billing');
      setPrintInvoice(existingRegularInvoices[0]);
      return;
    }

    const partsSubtotal = round2(
      rawParts.reduce(
        (acc, p) => acc + (p.totalAmount ?? ((p.quantity || 1) * (p.unitPrice || 0) - (p.discount || 0))),
        0
      )
    );
    const laborSubtotal = round2(
      rawLabor.reduce(
        (acc, l) => acc + (l.totalAmount ?? ((l.hours || 1) * (l.ratePerHour ?? 0))),
        0
      )
    );
    const grossSubtotal = round2(partsSubtotal + laborSubtotal);
    const optDiscType = options?.discountType || 'percent';
    const rawOptDiscVal = Math.max(0, Number(options?.discountValue) || 0);
    const clampedOptDiscVal =
      optDiscType === 'percent' ? Math.min(100, rawOptDiscVal) : Math.min(grossSubtotal, rawOptDiscVal);
    const appliedDiscount =
      optDiscType === 'percent'
        ? round2((grossSubtotal * clampedOptDiscVal) / 100)
        : round2(clampedOptDiscVal);
    const taxableAmount = round2(Math.max(0, grossSubtotal - appliedDiscount));
    const vatAmount = round2(taxableAmount * 0.13);
    const grandTotal = round2(taxableAmount + vatAmount);
    const isZeroDue = grandTotal <= 0.01;
    const netRatio = grossSubtotal > 0 ? taxableAmount / grossSubtotal : 1;
    const netLaborTaxable = round2(laborSubtotal * netRatio);
    const netPartsTaxable = round2(taxableAmount - netLaborTaxable);

    const cb = options?.companyBilling;
    const isCompanyBill = Boolean(cb?.isCompanyBill && cb.companyName?.trim());
    const todayIso = new Date().toISOString();
    const todayDate = todayIso.slice(0, 10);
    const fiscalYear = getNepalFiscalYear(todayDate) || db.profile.fiscalYear || '2083/84';
    const reservedSeq = reserveNextFiscalDocNumber(
      (db.invoices || []).map((i) => i.invoiceNumber),
      db.invoiceSequenceCounters,
      'TAX',
      fiscalYear
    );
    const nextInvoiceNumber = reservedSeq.docNumber;
    const issuerName = currentUser?.name || 'Billing Desk';
    const onlineNow = isBrowserOnline();

    const newInvoice: Invoice = {
      id: generateUniqueId('INV'),
      invoiceNumber: nextInvoiceNumber,
      fiscalYear,
      date: todayDate,
      bsDate: toNepalBsDate(todayDate),
      jobCardId: jc.id,
      jobCardNumber: jc.jobCardNumber,
      customerId: jc.customerId,
      customerName: isCompanyBill ? cb!.companyName.trim() : jc.customerName,
      customerPhone: isCompanyBill ? cb!.phone.trim() : jc.customerPhone,
      customerAddress: isCompanyBill ? cb!.address.trim() : options?.customerAddress,
      customerPan: isCompanyBill ? cb!.panVatNumber.trim() : (options?.customerPan || jc.customerPan),
      customerPanVat: isCompanyBill ? cb!.panVatNumber.trim() : (options?.customerPan || jc.customerPan),
      billedToType: isCompanyBill ? 'Company' : 'Individual',
      companyName: isCompanyBill ? cb!.companyName.trim() : undefined,
      companyAddress: isCompanyBill ? cb!.address.trim() : undefined,
      companyPhone: isCompanyBill ? cb!.phone.trim() : undefined,
      buyerContactPerson: jc.customerName,
      vehicleReg: jc.vehicle?.registrationNumber || 'BA 01 PA 0001',
      vehicleBrand: jc.vehicle?.brand || 'Generic',
      vehicleModel: jc.vehicle?.model || 'Model',
      subTotal: grossSubtotal,
      taxableAmount,
      totalTaxableAmount: taxableAmount,
      laborTaxableAmount: netLaborTaxable,
      partsTaxableAmount: netPartsTaxable,
      discountType: appliedDiscount > 0 ? optDiscType : undefined,
      discountValue: appliedDiscount > 0 ? clampedOptDiscVal : 0,
      discountTotal: appliedDiscount,
      totalDiscount: appliedDiscount,
      vatRate: 13,
      vatAmount,
      totalVatAmount: vatAmount,
      grandTotal,
      paidAmount: 0,
      amountPaid: 0,
      balanceDue: isZeroDue ? 0 : grandTotal,
      paymentMethod: options?.paymentMethod || 'Fonepay',
      status: isZeroDue ? 'Paid' : 'Unpaid',
      paymentStatus: isZeroDue ? 'Paid' : 'Unpaid',
      createdAt: todayIso,
      type: 'Tax Invoice',
      isLocked: true,
      lockedAt: todayIso,
      lockedBy: issuerName,
      enteredBy: issuerName,
      isPrinted: false,
      printCount: 0,
      cbmsStatus: isIrdMode ? 'Pending' : undefined,
      isRealtimeSynced: false,
      cbmsQueuedAt: isIrdMode && !onlineNow ? todayIso : undefined,
      irdSyncDetails: {
        isSynced: false,
        syncedAt: '',
        cbmsAckNumber: '',
        fiscalYear
      },
      items: [
        ...rawLabor.map((l, idx) => ({
          id: generateUniqueId(`ITEM-L${idx}`),
          itemType: 'Labor' as const,
          description: l.description,
          hsnSacCode: '998714',
          quantity: l.hours || l.hoursEstimated || 1,
          unitPrice: l.ratePerHour ?? l.totalAmount ?? 0,
          taxableAmount: l.totalAmount ?? ((l.hours || 1) * (l.ratePerHour || 0)),
          vatRate: 13,
          vatAmount: round2((l.totalAmount ?? ((l.hours || 1) * (l.ratePerHour || 0))) * 0.13),
          totalAmount: round2((l.totalAmount ?? ((l.hours || 1) * (l.ratePerHour || 0))) * 1.13)
        })),
        ...rawParts.map((p, idx) => ({
          id: generateUniqueId(`ITEM-P${idx}`),
          itemType: 'Part' as const,
          description: `${p.partName || p.name || 'Spare Part'} (${p.partNumber || 'GEN'})`,
          hsnSacCode: '87082900',
          quantity: p.quantity || 1,
          unitPrice: p.unitPrice || 0,
          taxableAmount: p.totalAmount ?? ((p.quantity || 1) * (p.unitPrice || 0) - (p.discount || 0)),
          vatRate: 13,
          vatAmount: round2((p.totalAmount ?? ((p.quantity || 1) * (p.unitPrice || 0))) * 0.13),
          totalAmount: round2((p.totalAmount ?? ((p.quantity || 1) * (p.unitPrice || 0))) * 1.13)
        }))
      ]
    };

    const mergedBilledLaborIds = Array.from(
      new Set([...(jc.billedLaborIds || []), ...rawLabor.map((l) => l.id)])
    );
    const mergedBilledPartIds = Array.from(
      new Set([...(jc.billedPartIds || []), ...rawParts.map((p) => p.id)])
    );

    const existingHistory = jc.invoiceHistory || existingRegularInvoices.map((inv) => ({
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      date: inv.date || inv.createdAt?.slice(0, 10) || todayDate,
      amount: inv.grandTotal,
      status: inv.status,
    }));

    const closeTimestamp = new Date().toISOString();
    const updatedJc: JobCard = { 
      ...jc, 
      status: 'Delivered',
      isLocked: true,
      lockedAt: closeTimestamp,
      lockedBy: currentUser?.name || 'System Auto-Close',
      lockHash:
        jc.lockHash ||
        `NPL-JC-${jc.jobCardNumber}-${Date.now().toString(36).toUpperCase()}-${Math.random()
          .toString(36)
          .substring(2, 8)
          .toUpperCase()}`,
      reopenedByAdmin: false,
      invoiceId: newInvoice.id,
      invoiceNumber: newInvoice.invoiceNumber,
      billedLaborIds: mergedBilledLaborIds,
      billedPartIds: mergedBilledPartIds,
      invoiceHistory: [
        ...existingHistory,
        {
          invoiceId: newInvoice.id,
          invoiceNumber: newInvoice.invoiceNumber,
          date: todayDate,
          amount: newInvoice.grandTotal,
          status: newInvoice.status,
        },
      ],
    };
    const updatedCards = db.jobCards.map(c => c.id === jc.id ? updatedJc : c);
    const updatedInvoices = [newInvoice, ...db.invoices];

    // Release the assigned workshop bay automatically upon invoicing/delivery (never overwrite Maintenance)
    const updatedBays = (db.bays || []).map((b) =>
      b.currentJobCardId === jc.id || b.name === jc.bayNumber || b.bayNumber === jc.bayNumber
        ? {
            ...b,
            status: b.status === 'Maintenance' ? ('Maintenance' as const) : ('Available' as const),
            currentJobCardId: undefined,
            currentVehicleReg: undefined,
          }
        : b
    );

    // User requirement: "once the invoice is generated, create a gate pass of individual vehicle with information."
    const now = new Date();
    const vehicleGatePass: GatePass = {
      id: generateUniqueId('GP'),
      passNumber: getNextSequentialDocNumber(
        (db.gatePasses || []).map((g) => g.passNumber),
        'GP',
        fiscalYear
      ),
      invoiceId: newInvoice.id,
      invoiceNumber: newInvoice.invoiceNumber,
      jobCardId: jc.id,
      jobCardNumber: newInvoice.jobCardNumber,
      vehicleReg: newInvoice.vehicleReg,
      vehicleMake: jc.vehicle?.brand || newInvoice.vehicleBrand,
      vehicleModel: jc.vehicle?.model || newInvoice.vehicleModel,
      vinNumber: jc.vehicle?.vinNumber || jc.vehicle?.chassisNumber || 'N/A',
      engineNumber: jc.vehicle?.engineNumber || 'N/A',
      odometerReading: jc.vehicle?.odometerReading || 0,
      arrivalDate: jc.arrivalDate || jc.createdAt.slice(0, 10),
      entryTime: jc.entryTime || '09:30 AM',
      customerName: newInvoice.customerName,
      customerPhone: newInvoice.customerPhone,
      issueDate: now.toISOString().slice(0, 10),
      issueTime: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      authorizedBy: currentUser?.name || 'Workshop Manager',
      securityOfficerName: 'Main Gate Security',
      status: 'Cleared for Exit',
      totalInvoiceAmount: newInvoice.grandTotal,
      paymentStatus: newInvoice.status
    };
    const updatedGatePasses = [vehicleGatePass, ...(db.gatePasses || [])];

    // Automatically update customer directory: aggregate lifetime totalSpent, last visit date, and vehicle garage records
    const invoiceCustName = (jc.customerName || newInvoice.customerName || '').trim().toLowerCase();
    const invoiceVehReg = (newInvoice.vehicleReg || '').trim().toUpperCase();
    const updatedCustomers = (db.customers || []).map(cust => {
      const matchesId = newInvoice.customerId && cust.id === newInvoice.customerId;
      const matchesName = cust.name.trim().toLowerCase() === invoiceCustName;
      const matchesVeh = (cust.vehicles || []).some(v => (typeof v === 'string' ? v : v?.registrationNumber || '').toUpperCase() === invoiceVehReg);
      if (!matchesId && !matchesName && !matchesVeh) return cust;

      const updatedVehicles = (cust.vehicles || []).map(v => {
        const reg = (typeof v === 'string' ? v : v?.registrationNumber || '').toUpperCase();
        if (reg === invoiceVehReg) {
          return {
            ...(typeof v === 'object' ? v : {}),
            registrationNumber: typeof v === 'string' ? v : v?.registrationNumber || invoiceVehReg,
            totalServiceCount: ((typeof v === 'object' && v?.totalServiceCount) || 0) + 1,
            totalBilledAmount: ((typeof v === 'object' && v?.totalBilledAmount) || 0) + newInvoice.grandTotal,
            lastServiceDate: now.toISOString().slice(0, 10),
            nextServiceDueDate: new Date(now.getTime() + 120 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
            nextServiceDueKm: (jc.vehicle?.odometerReading || (typeof v === 'object' ? v?.odometerReading : 0) || 0) + 5000,
            lastJobCardNumber: newInvoice.jobCardNumber,
            odometerReading: jc.vehicle?.odometerReading || (typeof v === 'object' ? v?.odometerReading : 0)
          };
        }
        return v;
      });

      return {
        ...cust,
        totalSpent: (cust.totalSpent || 0) + newInvoice.grandTotal,
        lastVisit: now.toISOString().slice(0, 10),
        vehicles: updatedVehicles
      };
    });

    // Post balanced Double-Entry GL Journal Entry for non-zero IRD Tax Invoices
    const invJv = grandTotal > 0.01
      ? buildInvoiceJournalEntry(newInvoice, (db.journalEntries || []).length)
      : null;
    const updatedJournalEntries = invJv ? [invJv, ...(db.journalEntries || [])] : (db.journalEntries || []);
    const updatedGlAccounts = invJv ? applyJournalEntryToAccounts(db.glAccounts || [], invJv) : (db.glAccounts || []);

    const issueAuditEntry: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: todayIso,
      actorName: issuerName,
      actorRole: currentUser?.role || 'Staff',
      module: 'Billing & Payments',
      action: 'ISSUE_TAX_INVOICE',
      entityType: 'Invoice',
      entityRef: newInvoice.invoiceNumber,
      details: `Issued locked IRD Tax Invoice ${newInvoice.invoiceNumber} (${fiscalYear}) for ${newInvoice.customerName} — NPR ${grandTotal.toLocaleString('en-IN')}.`,
      severity: 'Info',
    };

    updateDb({ 
      jobCards: updatedCards, 
      bays: updatedBays,
      invoices: updatedInvoices, 
      invoiceSequenceCounters: reservedSeq.nextCounters,
      gatePasses: updatedGatePasses,
      customers: updatedCustomers,
      journalEntries: updatedJournalEntries,
      glAccounts: updatedGlAccounts,
      tenantAuditLogs: [issueAuditEntry, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
    void dispatchInvoiceToIrdCbms(newInvoice, true);
    showLifecycleToast(
      `Job Card ${updatedJc.jobCardNumber} Closed & Locked`,
      `Vehicle marked Delivered and IRD Tax Invoice ${newInvoice.invoiceNumber} issued & locked. Only a Credit Note or Cancel Bill can adjust it.`,
      'locked'
    );
    setActiveTab('billing');
    setPrintInvoice(newInvoice);
  };

  // --- INVOICE & PAYMENT HANDLERS ---
  const handleCreateInvoice = (newInv: Invoice) => {
    // Check if an invoice already exists for this job card
    if (newInv.jobCardId || newInv.jobCardNumber) {
      const duplicate = db.invoices.find(inv => 
        (newInv.jobCardId && inv.jobCardId === newInv.jobCardId) ||
        (newInv.jobCardNumber && inv.jobCardNumber === newInv.jobCardNumber)
      );
      if (duplicate) {
        setActiveTab('billing');
        setPrintInvoice(duplicate);
        return;
      }
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const invFy = newInv.fiscalYear || getNepalFiscalYear(newInv.date) || db.profile.fiscalYear || '2083/84';
    const isCN = isCreditNoteInvoice(newInv);
    const reservedSeq = reserveNextFiscalDocNumber(
      (db.invoices || []).map((i) => i.invoiceNumber),
      db.invoiceSequenceCounters,
      isCN ? 'CN' : 'TAX',
      invFy
    );
    const issuerName = currentUser?.name || 'Billing Desk';
    const stampedInv: Invoice = {
      ...newInv,
      invoiceNumber: reservedSeq.docNumber,
      fiscalYear: invFy,
      date: newInv.date || nowIso.slice(0, 10),
      bsDate: newInv.bsDate || toNepalBsDate(newInv.date || nowIso.slice(0, 10)),
      createdAt: newInv.createdAt || nowIso,
      isLocked: true,
      lockedAt: nowIso,
      lockedBy: issuerName,
      enteredBy: newInv.enteredBy || issuerName,
      isPrinted: false,
      printCount: 0,
      cbmsStatus: isIrdMode ? 'Pending' : newInv.cbmsStatus,
      isRealtimeSynced: false,
      cbmsQueuedAt: isIrdMode && !isBrowserOnline() ? nowIso : undefined,
      irdSyncDetails: {
        isSynced: false,
        syncedAt: '',
        cbmsAckNumber: '',
        fiscalYear: invFy,
      },
    };
    const updated = [stampedInv, ...db.invoices];
    // Automatically create vehicle gate pass upon invoice generation
    const correspondingJc = db.jobCards.find(jc => jc.id === stampedInv.jobCardId || jc.jobCardNumber === stampedInv.jobCardNumber);
    const vehicleGatePass: GatePass = {
      id: generateUniqueId('GP'),
      passNumber: getNextSequentialDocNumber(
        (db.gatePasses || []).map((g) => g.passNumber),
        'GP',
        invFy
      ),
      invoiceId: stampedInv.id,
      invoiceNumber: stampedInv.invoiceNumber,
      jobCardId: stampedInv.jobCardId,
      jobCardNumber: stampedInv.jobCardNumber,
      vehicleReg: stampedInv.vehicleReg,
      vehicleMake: stampedInv.vehicleBrand || correspondingJc?.vehicle?.brand || 'Multi-Brand',
      vehicleModel: stampedInv.vehicleModel,
      vinNumber: correspondingJc?.vehicle?.vinNumber || correspondingJc?.vehicle?.chassisNumber || 'N/A',
      engineNumber: correspondingJc?.vehicle?.engineNumber || 'N/A',
      odometerReading: correspondingJc?.vehicle?.odometerReading || 0,
      arrivalDate: correspondingJc?.arrivalDate || (stampedInv.createdAt || nowIso).slice(0, 10),
      entryTime: correspondingJc?.entryTime || '09:30 AM',
      customerName: stampedInv.customerName,
      customerPhone: stampedInv.customerPhone,
      issueDate: now.toISOString().slice(0, 10),
      issueTime: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      authorizedBy: currentUser?.name || 'Workshop Manager',
      securityOfficerName: 'Main Gate Security',
      status: 'Cleared for Exit',
      totalInvoiceAmount: stampedInv.grandTotal,
      paymentStatus: stampedInv.status
    };
    const updatedGatePasses = [vehicleGatePass, ...(db.gatePasses || [])];

    // Automatically mark Delivered, close & lock the linked job card and release its bay
    let updatedCards = db.jobCards;
    let updatedBays = db.bays;
    let closedJobCardNumber: string | null = null;
    if (stampedInv.jobCardId || stampedInv.jobCardNumber) {
      const closeIso = now.toISOString();
      updatedCards = db.jobCards.map(jc => {
        if (jc.id === stampedInv.jobCardId || jc.jobCardNumber === stampedInv.jobCardNumber) {
          closedJobCardNumber = jc.jobCardNumber;
          return {
            ...jc,
            status: 'Delivered',
            isLocked: true,
            lockedAt: closeIso,
            lockedBy: currentUser?.name || 'System Auto-Close',
            lockHash:
              jc.lockHash ||
              `NPL-JC-${jc.jobCardNumber}-${Date.now().toString(36).toUpperCase()}-${Math.random()
                .toString(36)
                .substring(2, 8)
                .toUpperCase()}`,
            reopenedByAdmin: false,
            invoiceId: stampedInv.id,
            invoiceNumber: stampedInv.invoiceNumber
          };
        }
        return jc;
      });
      if (correspondingJc) {
        updatedBays = (db.bays || []).map((b) =>
          b.currentJobCardId === correspondingJc.id ||
          (correspondingJc.bayNumber &&
            (b.name === correspondingJc.bayNumber || b.bayNumber === correspondingJc.bayNumber))
            ? {
                ...b,
                status: b.status === 'Maintenance' ? ('Maintenance' as const) : ('Available' as const),
                currentJobCardId: undefined,
                currentVehicleReg: undefined,
              }
            : b
        );
      }
    }

    // Automatically update customer directory: aggregate lifetime totalSpent, last visit date, and vehicle garage records
    const invoiceCustName = (stampedInv.customerName || '').trim().toLowerCase();
    const invoiceVehReg = (stampedInv.vehicleReg || '').trim().toUpperCase();
    const updatedCustomers = (db.customers || []).map(cust => {
      const matchesId = stampedInv.customerId && cust.id === stampedInv.customerId;
      const matchesName = cust.name.trim().toLowerCase() === invoiceCustName;
      const matchesVeh = (cust.vehicles || []).some(v => (typeof v === 'string' ? v : v?.registrationNumber || '').toUpperCase() === invoiceVehReg);
      if (!matchesId && !matchesName && !matchesVeh) return cust;

      const updatedVehicles = (cust.vehicles || []).map(v => {
        const reg = (typeof v === 'string' ? v : v?.registrationNumber || '').toUpperCase();
        if (reg === invoiceVehReg) {
          return {
            ...(typeof v === 'object' ? v : {}),
            registrationNumber: typeof v === 'string' ? v : v?.registrationNumber || invoiceVehReg,
            totalServiceCount: ((typeof v === 'object' && v?.totalServiceCount) || 0) + 1,
            totalBilledAmount: ((typeof v === 'object' && v?.totalBilledAmount) || 0) + stampedInv.grandTotal,
            lastServiceDate: now.toISOString().slice(0, 10),
            nextServiceDueDate: new Date(now.getTime() + 120 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
            nextServiceDueKm: (correspondingJc?.vehicle?.odometerReading || (typeof v === 'object' ? v?.odometerReading : 0) || 0) + 5000,
            lastJobCardNumber: stampedInv.jobCardNumber,
            odometerReading: correspondingJc?.vehicle?.odometerReading || (typeof v === 'object' ? v?.odometerReading : 0)
          };
        }
        return v;
      });

      return {
        ...cust,
        totalSpent: (cust.totalSpent || 0) + stampedInv.grandTotal,
        lastVisit: now.toISOString().slice(0, 10),
        vehicles: updatedVehicles
      };
    });

    // Post balanced Double-Entry GL Journal Entry
    const invJv = isCN
      ? buildCreditNoteJournalEntry(stampedInv, (stampedInv.paidAmount ?? 0) !== 0, (db.journalEntries || []).length)
      : buildInvoiceJournalEntry(stampedInv, (db.journalEntries || []).length);
    const updatedJournalEntries = invJv ? [invJv, ...(db.journalEntries || [])] : (db.journalEntries || []);
    const updatedGlAccounts = invJv ? applyJournalEntryToAccounts(db.glAccounts || [], invJv) : (db.glAccounts || []);

    const issueAudit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: nowIso,
      actorName: issuerName,
      actorRole: currentUser?.role || 'Staff',
      module: 'Billing & Payments',
      action: isCN ? 'ISSUE_CREDIT_NOTE' : 'ISSUE_TAX_INVOICE',
      entityType: isCN ? 'CreditNote' : 'Invoice',
      entityRef: stampedInv.invoiceNumber,
      details: `Issued locked ${isCN ? 'Credit Note' : 'IRD Tax Invoice'} ${stampedInv.invoiceNumber} (${invFy}) for ${stampedInv.customerName} — NPR ${Math.abs(stampedInv.grandTotal).toLocaleString('en-IN')}.`,
      severity: 'Info',
    };

    updateDb({
      invoices: updated,
      invoiceSequenceCounters: reservedSeq.nextCounters,
      gatePasses: updatedGatePasses,
      jobCards: updatedCards,
      bays: updatedBays,
      customers: updatedCustomers,
      journalEntries: updatedJournalEntries,
      glAccounts: updatedGlAccounts,
      tenantAuditLogs: [issueAudit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
    void dispatchInvoiceToIrdCbms(stampedInv, true);
    if (closedJobCardNumber) {
      showLifecycleToast(
        `Job Card ${closedJobCardNumber} Closed & Locked`,
        `Vehicle marked Delivered and Tax Invoice ${stampedInv.invoiceNumber} issued & locked.`,
        'locked'
      );
    }
  };

  const handleUpdateInvoice = (updatedInv: Invoice) => {
    const existing = (db.invoices || []).find((i) => i.id === updatedInv.id);
    if (!existing) return;
    // Nepal IRD immutability: once issued/locked, never allow altering invoice number, financial totals, line items, customer, or unlocking.
    const safeInv: Invoice = existing.isLocked
      ? stampVersionedMutation(
          {
            ...existing,
            status: updatedInv.status,
            paymentStatus: updatedInv.paymentStatus,
            paidAmount: updatedInv.paidAmount,
            amountPaid: updatedInv.amountPaid,
            balanceDue: updatedInv.balanceDue,
            paymentMethod: updatedInv.paymentMethod,
            paymentReference: updatedInv.paymentReference,
            payments: updatedInv.payments,
            cbmsStatus: updatedInv.cbmsStatus,
            isRealtimeSynced: updatedInv.isRealtimeSynced,
            cbmsQueuedAt: updatedInv.cbmsQueuedAt,
            irdSyncDetails: updatedInv.irdSyncDetails,
            irdCompliance: updatedInv.irdCompliance,
            isPrinted: updatedInv.isPrinted,
            printCount: updatedInv.printCount,
            printedTime: updatedInv.printedTime,
            printedBy: updatedInv.printedBy,
            isLocked: true,
          },
          currentUser
        )
      : stampVersionedMutation(updatedInv, currentUser);
    const updated = db.invoices.map((i) => (i.id === safeInv.id ? safeInv : i));
    updateDb({ invoices: updated });
  };

  const handleRecordPayment = (invoiceId: string, amount: number, method: NepalPaymentMethod, ref: string) => {
    const inv = db.invoices.find(i => i.id === invoiceId);
    if (!inv) return;
    if (isCreditNoteInvoice(inv)) return;

    const grandTotal = round2(inv.grandTotal ?? 0);
    const currentPaid = round2(inv.paidAmount ?? inv.amountPaid ?? 0);
    const currentDue = round2(Math.max(0, grandTotal - currentPaid));
    const appliedAmount = round2(Math.min(Math.max(0, Number(amount) || 0), currentDue));

    // If balance is already Rs. 0 (e.g., Free Service Rs. 0 invoice or settled bill still stuck on Unpaid), normalize to Paid
    if (appliedAmount <= 0 && currentDue > 0.01) return;

    const newPaid = round2(currentPaid + appliedAmount);
    const newBalance = round2(Math.max(0, grandTotal - newPaid));
    const newStatus: Invoice['status'] = newBalance <= 0.01 ? 'Paid' : 'Partially Paid';
    const nowIso = new Date().toISOString();

    const newPaymentRecord = appliedAmount > 0
      ? {
          id: generateUniqueId('PAY'),
          method: method as any,
          amount: appliedAmount,
          referenceNumber: ref || generateUniqueId('RCPT'),
          date: nowIso
        }
      : null;

    const updatedInv: Invoice = stampVersionedMutation(
      {
        ...inv,
        paidAmount: newPaid,
        amountPaid: newPaid,
        balanceDue: newBalance <= 0.01 ? 0 : newBalance,
        status: newStatus,
        paymentStatus: newStatus,
        paymentMethod: method,
        paymentReference: ref || newPaymentRecord?.referenceNumber || inv.paymentReference,
        payments: newPaymentRecord ? [...(inv.payments || []), newPaymentRecord] : (inv.payments || [])
      },
      currentUser
    );

    const updatedInvoices = db.invoices.map(i => i.id === updatedInv.id ? updatedInv : i);

    // Sync corresponding Gate Pass payment status
    const updatedGatePasses = (db.gatePasses || []).map(gp =>
      gp.invoiceId === updatedInv.id || gp.invoiceNumber === updatedInv.invoiceNumber
        ? { ...gp, paymentStatus: newStatus }
        : gp
    );

    const lockCheck = checkPostingAllowed({
      postingDate: nowIso.slice(0, 10),
      voucherLockConfig: db.voucherLockConfig,
      cashierDayCloses: db.cashierDayCloses,
      financialAccounts: db.financialAccounts,
    });
    if (!lockCheck.allowed) return;

    // Post balanced Double-Entry Receipt Voucher only when cash/bank movement > 0
    const payJv = appliedAmount > 0
      ? buildPaymentJournalEntry(
          updatedInv,
          appliedAmount,
          method,
          newPaymentRecord?.referenceNumber || `RCPT-${Date.now().toString().slice(-5)}`,
          nowIso.slice(0, 10),
          (db.journalEntries || []).length,
          { financialAccounts: db.financialAccounts }
        )
      : null;
    const postedPay = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], payJv);
    const updatedJournalEntries = postedPay.journalEntries;
    const updatedGlAccounts = postedPay.glAccounts;

    // Update customer lastVisit only (totalSpent was already aggregated on invoice generation — prevents double counting!)
    const updatedCustomers = (db.customers || []).map(c => {
      if (c.id === inv.customerId || c.name.trim().toLowerCase() === inv.customerName.trim().toLowerCase()) {
        return {
          ...c,
          lastVisit: nowIso.slice(0, 10)
        };
      }
      return c;
    });

    // Keep Job Card invoiceHistory status synchronized when invoice is paid
    const updatedJobCards = (db.jobCards || []).map((jc) => {
      if (jc.id !== updatedInv.jobCardId && jc.jobCardNumber !== updatedInv.jobCardNumber) return jc;
      if (!jc.invoiceHistory || jc.invoiceHistory.length === 0) return jc;
      return {
        ...jc,
        invoiceHistory: jc.invoiceHistory.map((h) =>
          h.invoiceId === updatedInv.id || h.invoiceNumber === updatedInv.invoiceNumber
            ? { ...h, status: newStatus }
            : h
        ),
      };
    });

    const paymentAuditEntry = buildAuditDiffEntry({
      actor: currentUser,
      module: 'Billing & Payments',
      action: 'RECORD_INVOICE_PAYMENT',
      entityType: 'Invoice',
      entityRef: updatedInv.invoiceNumber,
      before: inv as unknown as Record<string, unknown>,
      after: updatedInv as unknown as Record<string, unknown>,
      details: `Recorded NPR ${appliedAmount.toLocaleString('en-IN')} payment via ${method} on ${updatedInv.invoiceNumber}.`,
      severity: 'Info',
    });

    updateDb({
      invoices: updatedInvoices,
      jobCards: updatedJobCards,
      gatePasses: updatedGatePasses,
      customers: updatedCustomers,
      journalEntries: updatedJournalEntries,
      glAccounts: updatedGlAccounts,
      tenantAuditLogs: [paymentAuditEntry, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
  };

  // Issue an IRD-compliant Credit Note (VAT Rule 20 Sales Adjustment / Return)
  const handleCreateCreditNote = (
    originalInv: Invoice,
    refundTaxable: number,
    reason: string,
    refundMethod: NepalPaymentMethod
  ) => {
    const cleanTaxable = round2(Math.max(0, refundTaxable));
    if (cleanTaxable <= 0) return;

    const vatAmount = round2(cleanTaxable * 0.13);
    const grandTotal = round2(cleanTaxable + vatAmount);
    const now = new Date();
    const nowIso = now.toISOString();
    const todayStr = nowIso.slice(0, 10);
    const fy = getNepalFiscalYear(todayStr) || db.profile.fiscalYear || '2083/84';
    const reservedSeq = reserveNextFiscalDocNumber(
      (db.invoices || []).map((i) => i.invoiceNumber),
      db.invoiceSequenceCounters,
      'CN',
      fy
    );
    const cnNumber = reservedSeq.docNumber;
    const issuerName = currentUser?.name || 'Billing Desk';
    const onlineNow = isBrowserOnline();

    // If original invoice had paid amount, treat refund as settled via selected payment mode; otherwise adjust AR
    const refundViaCash = (originalInv.paidAmount ?? 0) > 0;

    const creditNote: Invoice = {
      id: generateUniqueId('CN'),
      invoiceNumber: cnNumber,
      fiscalYear: fy,
      jobCardId: originalInv.jobCardId || 'JC-CN',
      jobCardNumber: originalInv.jobCardNumber || 'TAX-ADJ',
      originalInvoiceId: originalInv.id,
      originalInvoiceNumber: originalInv.invoiceNumber,
      creditNoteReason: reason,
      customerId: originalInv.customerId,
      customerName: originalInv.customerName,
      customerPhone: originalInv.customerPhone,
      customerPan: originalInv.customerPan,
      customerPanVat: originalInv.customerPanVat || originalInv.customerPan,
      customerAddress: originalInv.customerAddress,
      billedToType: originalInv.billedToType,
      companyName: originalInv.companyName,
      companyAddress: originalInv.companyAddress,
      companyPhone: originalInv.companyPhone,
      vehicleReg: originalInv.vehicleReg,
      vehicleBrand: originalInv.vehicleBrand,
      vehicleModel: `Credit Note vs ${originalInv.invoiceNumber}`,
      type: 'Credit Note',
      date: todayStr,
      bsDate: toNepalBsDate(todayStr),
      createdAt: nowIso,
      subTotal: -cleanTaxable,
      taxableAmount: -cleanTaxable,
      totalTaxableAmount: -cleanTaxable,
      vatRate: 13,
      vatAmount: -vatAmount,
      totalVatAmount: -vatAmount,
      grandTotal: -grandTotal,
      paidAmount: refundViaCash ? -grandTotal : 0,
      amountPaid: refundViaCash ? -grandTotal : 0,
      balanceDue: 0,
      status: 'Paid',
      paymentStatus: 'Paid',
      paymentMethod: refundMethod,
      paymentReference: `CN-REF-${originalInv.invoiceNumber}`,
      isLocked: true,
      lockedAt: nowIso,
      lockedBy: issuerName,
      enteredBy: issuerName,
      isPrinted: false,
      printCount: 0,
      cbmsStatus: isIrdMode ? 'Pending' : undefined,
      isRealtimeSynced: false,
      cbmsQueuedAt: isIrdMode && !onlineNow ? nowIso : undefined,
      irdSyncDetails: {
        isSynced: false,
        syncedAt: '',
        cbmsAckNumber: '',
        fiscalYear: fy
      },
      items: [
        {
          id: generateUniqueId('CN-ITEM'),
          itemType: 'Part',
          description: `Credit Note Adjustment (${originalInv.invoiceNumber}): ${reason}`,
          hsnSacCode: '998714',
          quantity: 1,
          unitPrice: -cleanTaxable,
          taxableAmount: -cleanTaxable,
          vatRate: 13,
          vatAmount: -vatAmount,
          totalAmount: -grandTotal
        }
      ],
      payments: refundViaCash
        ? [
            {
              id: generateUniqueId('PAY-CN'),
              method: refundMethod as any,
              amount: -grandTotal,
              referenceNumber: cnNumber,
              date: nowIso
            }
          ]
        : []
    };

    const cnJv = buildCreditNoteJournalEntry(creditNote, refundViaCash, (db.journalEntries || []).length);
    const updatedJournalEntries = cnJv ? [cnJv, ...(db.journalEntries || [])] : (db.journalEntries || []);
    const updatedGlAccounts = cnJv ? applyJournalEntryToAccounts(db.glAccounts || [], cnJv) : (db.glAccounts || []);

    const updatedCustomers = (db.customers || []).map(c => {
      if (c.id === originalInv.customerId || c.name.trim().toLowerCase() === originalInv.customerName.trim().toLowerCase()) {
        return {
          ...c,
          totalSpent: Math.max(0, round2((c.totalSpent || 0) - grandTotal))
        };
      }
      return c;
    });

    const cnAudit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: nowIso,
      actorName: issuerName,
      actorRole: currentUser?.role || 'Staff',
      module: 'Billing & Payments',
      action: 'ISSUE_CREDIT_NOTE',
      entityType: 'CreditNote',
      entityRef: cnNumber,
      details: `Issued IRD Credit Note ${cnNumber} against ${originalInv.invoiceNumber} — NPR ${grandTotal.toLocaleString('en-IN')} (${reason}).`,
      severity: 'Warning',
    };

    updateDb({
      invoices: [creditNote, ...(db.invoices || [])],
      invoiceSequenceCounters: reservedSeq.nextCounters,
      customers: updatedCustomers,
      journalEntries: updatedJournalEntries,
      glAccounts: updatedGlAccounts,
      tenantAuditLogs: [cnAudit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
    void dispatchInvoiceToIrdCbms(creditNote, true);
    setPrintInvoice(creditNote);
  };

  // Track original print & every reprint ("Copy of Original") for IRD Materialised View & Audit Trail
  const handleRecordInvoicePrint = (inv: Invoice) => {
    const live = storage.getDatabase();
    const liveInv = (live.invoices || []).find((i) => i.id === inv.id) || inv;
    const nextPrintCount = (liveInv.printCount || 0) + 1;
    const nowIso = new Date().toISOString();
    const actorName = currentUser?.name || 'Billing Desk';

    const updatedInv: Invoice = stampVersionedMutation(
      {
        ...liveInv,
        isPrinted: true,
        printCount: nextPrintCount,
        printedTime: nowIso,
        printedBy: actorName,
      },
      currentUser
    );

    const printAudit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: nowIso,
      actorName,
      actorRole: currentUser?.role || 'Staff',
      module: 'Billing & Payments',
      action: nextPrintCount === 1 ? 'PRINT_TAX_INVOICE' : 'REPRINT_TAX_INVOICE',
      entityType: isCreditNoteInvoice(liveInv) ? 'CreditNote' : 'Invoice',
      entityRef: liveInv.invoiceNumber,
      details:
        nextPrintCount === 1
          ? `Printed Original of ${liveInv.invoiceNumber} (Print #1).`
          : `Reprinted ${liveInv.invoiceNumber} stamped "COPY OF ORIGINAL (Copy #${nextPrintCount - 1})" (Total Prints: ${nextPrintCount}).`,
      severity: nextPrintCount === 1 ? 'Info' : 'Warning',
    };

    updateDb({
      invoices: (live.invoices || []).map((i) => (i.id === liveInv.id ? updatedInv : i)),
      tenantAuditLogs: [printAudit, ...(live.tenantAuditLogs || [])].slice(0, 5000),
    });
  };

  // Formal IRD Bill Cancellation / Voiding — never hard-deletes; marks bill Voided on record + issues reversing Credit Note
  const handleCancelInvoice = (
    originalInv: Invoice,
    reason: string,
    refundMethod: NepalPaymentMethod
  ) => {
    if (isCreditNoteInvoice(originalInv) || originalInv.isCancelled || originalInv.status === 'Voided') {
      return;
    }
    const cleanReason = reason.trim();
    if (!cleanReason) return;

    const cleanTaxable = round2(
      Math.abs(originalInv.taxableAmount ?? originalInv.totalTaxableAmount ?? originalInv.subTotal ?? 0)
    );
    const vatAmount = round2(Math.abs(originalInv.vatAmount ?? originalInv.totalVatAmount ?? cleanTaxable * 0.13));
    const grandTotal = round2(Math.abs(originalInv.grandTotal ?? cleanTaxable + vatAmount));
    const now = new Date();
    const nowIso = now.toISOString();
    const todayStr = nowIso.slice(0, 10);
    const fy = getNepalFiscalYear(todayStr) || db.profile.fiscalYear || '2083/84';
    const reservedSeq = reserveNextFiscalDocNumber(
      (db.invoices || []).map((i) => i.invoiceNumber),
      db.invoiceSequenceCounters,
      'CN',
      fy
    );
    const cnNumber = reservedSeq.docNumber;
    const actorName = currentUser?.name || 'Billing Desk';
    const onlineNow = isBrowserOnline();
    const refundViaCash = (originalInv.paidAmount ?? 0) > 0;

    const creditNote: Invoice = {
      id: generateUniqueId('CN'),
      invoiceNumber: cnNumber,
      fiscalYear: fy,
      jobCardId: originalInv.jobCardId || 'JC-VOID',
      jobCardNumber: originalInv.jobCardNumber || 'BILL-CANCEL',
      originalInvoiceId: originalInv.id,
      originalInvoiceNumber: originalInv.invoiceNumber,
      creditNoteReason: `Bill Cancelled / Voided: ${cleanReason}`,
      customerId: originalInv.customerId,
      customerName: originalInv.customerName,
      customerPhone: originalInv.customerPhone,
      customerPan: originalInv.customerPan,
      customerPanVat: originalInv.customerPanVat || originalInv.customerPan,
      customerAddress: originalInv.customerAddress,
      billedToType: originalInv.billedToType,
      companyName: originalInv.companyName,
      companyAddress: originalInv.companyAddress,
      companyPhone: originalInv.companyPhone,
      vehicleReg: originalInv.vehicleReg,
      vehicleBrand: originalInv.vehicleBrand,
      vehicleModel: `Cancellation Credit Note vs ${originalInv.invoiceNumber}`,
      type: 'Credit Note',
      date: todayStr,
      bsDate: toNepalBsDate(todayStr),
      createdAt: nowIso,
      subTotal: -cleanTaxable,
      taxableAmount: -cleanTaxable,
      totalTaxableAmount: -cleanTaxable,
      vatRate: 13,
      vatAmount: -vatAmount,
      totalVatAmount: -vatAmount,
      grandTotal: -grandTotal,
      paidAmount: refundViaCash ? -grandTotal : 0,
      amountPaid: refundViaCash ? -grandTotal : 0,
      balanceDue: 0,
      status: 'Paid',
      paymentStatus: 'Paid',
      paymentMethod: refundMethod,
      paymentReference: `VOID-${originalInv.invoiceNumber}`,
      isLocked: true,
      lockedAt: nowIso,
      lockedBy: actorName,
      enteredBy: actorName,
      isPrinted: false,
      printCount: 0,
      cbmsStatus: isIrdMode ? 'Pending' : undefined,
      isRealtimeSynced: false,
      cbmsQueuedAt: isIrdMode && !onlineNow ? nowIso : undefined,
      irdSyncDetails: {
        isSynced: false,
        syncedAt: '',
        cbmsAckNumber: '',
        fiscalYear: fy,
      },
      items: [
        {
          id: generateUniqueId('VOID-ITEM'),
          itemType: 'Part',
          description: `Full Cancellation / Void of ${originalInv.invoiceNumber}: ${cleanReason}`,
          hsnSacCode: '998714',
          quantity: 1,
          unitPrice: -cleanTaxable,
          taxableAmount: -cleanTaxable,
          vatRate: 13,
          vatAmount: -vatAmount,
          totalAmount: -grandTotal,
        },
      ],
      payments: refundViaCash
        ? [
            {
              id: generateUniqueId('PAY-VOID'),
              method: refundMethod as any,
              amount: -grandTotal,
              referenceNumber: cnNumber,
              date: nowIso,
            },
          ]
        : [],
    };

    const voidedOriginal: Invoice = stampVersionedMutation(
      {
        ...originalInv,
        status: 'Voided',
        paymentStatus: 'Voided',
        documentStatus: 'Voided',
        balanceDue: 0,
        isLocked: true,
        isCancelled: true,
        cancelledAt: nowIso,
        cancelledBy: actorName,
        cancellationReason: cleanReason,
        cancellationCreditNoteNumber: cnNumber,
      },
      currentUser
    );

    const cnJv = buildCreditNoteJournalEntry(creditNote, refundViaCash, (db.journalEntries || []).length);
    const updatedJournalEntries = cnJv ? [cnJv, ...(db.journalEntries || [])] : (db.journalEntries || []);
    const updatedGlAccounts = cnJv ? applyJournalEntryToAccounts(db.glAccounts || [], cnJv) : (db.glAccounts || []);

    const updatedCustomers = (db.customers || []).map((c) => {
      if (c.id === originalInv.customerId || c.name.trim().toLowerCase() === originalInv.customerName.trim().toLowerCase()) {
        return {
          ...c,
          totalSpent: Math.max(0, round2((c.totalSpent || 0) - grandTotal)),
        };
      }
      return c;
    });

    const cancelAudit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: nowIso,
      actorName,
      actorRole: currentUser?.role || 'Staff',
      module: 'Billing & Payments',
      action: 'CANCEL_VOID_INVOICE',
      entityType: 'Invoice',
      entityRef: originalInv.invoiceNumber,
      details: `Cancelled/Voided ${originalInv.invoiceNumber} (retained permanently on record) and issued reversing Credit Note ${cnNumber} for NPR ${grandTotal.toLocaleString('en-IN')}. Reason: ${cleanReason}`,
      severity: 'Warning',
    };

    updateDb({
      invoices: [
        creditNote,
        ...(db.invoices || []).map((i) => (i.id === originalInv.id ? voidedOriginal : i)),
      ],
      invoiceSequenceCounters: reservedSeq.nextCounters,
      customers: updatedCustomers,
      journalEntries: updatedJournalEntries,
      glAccounts: updatedGlAccounts,
      tenantAuditLogs: [cancelAudit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });

    void dispatchInvoiceToIrdCbms(creditNote, true);
    showLifecycleToast(
      `Bill ${originalInv.invoiceNumber} Voided & Reversed`,
      `Original bill stays on record as Voided. Reversing Credit Note ${cnNumber} issued and queued for IRD CBMS.`,
      'locked'
    );
    setPrintInvoice(creditNote);
  };

  // --- INVENTORY HANDLERS ---
  const handleAddPart = (newPart: SparePart) => {
    const updated = [newPart, ...(db.parts || [])];
    updateDb({ parts: updated });
  };

  const handleUpdatePart = (updatedPart: SparePart) => {
    const prevPart = (db.parts || []).find((p) => p.id === updatedPart.id);
    const versionedPart = stampVersionedMutation(updatedPart, currentUser);
    const updated = (db.parts || []).map((p) => (p.id === versionedPart.id ? versionedPart : p));
    const partAudit = buildAuditDiffEntry({
      actor: currentUser,
      module: 'Inventory',
      action: 'UPDATE_SPARE_PART',
      entityType: 'SparePart',
      entityRef: versionedPart.partNumber || versionedPart.sku || versionedPart.id,
      before: prevPart as unknown as Record<string, unknown>,
      after: versionedPart as unknown as Record<string, unknown>,
    });
    updateDb({
      parts: updated,
      tenantAuditLogs: [partAudit, ...(db.tenantAuditLogs || [])].slice(0, 500),
    });
  };

  const handleCreatePurchaseOrder = (newPO: PurchaseOrder) => {
    // Inventory rule: Creating a PO does NOT increase stock. Stock increases ONLY upon receipt.
    const updatedPOs = [newPO, ...(db.purchaseOrders || [])];
    updateDb({ purchaseOrders: updatedPOs });
  };

  const handleUpdatePurchaseOrder = (updatedPO: PurchaseOrder) => {
    const updatedPOs = (db.purchaseOrders || []).map(po => po.id === updatedPO.id ? updatedPO : po);
    updateDb({ purchaseOrders: updatedPOs });
  };

  const handleReceivePurchaseOrder = (receivedPO: PurchaseOrder) => {
    // Rule: Stock increases ONLY when spare parts are marked as received.
    const updatedPO: PurchaseOrder = {
      ...receivedPO,
      status: 'Received',
      updatedAt: new Date().toISOString()
    };

    const updatedPOs = (db.purchaseOrders || []).map(po => po.id === updatedPO.id ? updatedPO : po);
    if (!updatedPOs.some(po => po.id === updatedPO.id)) {
      updatedPOs.unshift(updatedPO);
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const updatedParts = (db.parts || []).map(p => {
      const match = updatedPO.items.find(item => item.partId === p.id || item.partNumber === p.partNumber || item.partNumber === p.sku);
      if (match) {
        const qty = match.orderedQuantity || match.quantity || 1;
        const newStock = (p.currentStock || 0) + qty;
        const purchaseHistory = [
          ...(p.purchaseHistory || []),
          {
            date: todayStr,
            poNumber: updatedPO.poNumber,
            supplier: updatedPO.supplierName,
            quantity: qty,
            unitCost: match.unitCost || match.unitPrice || p.purchasePrice
          }
        ];
        const stockMovements = [
          ...(p.stockMovements || []),
          {
            id: `SM-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
            date: todayStr,
            type: 'IN' as const,
            quantity: qty,
            reference: `PO Received: ${updatedPO.poNumber}`,
            currentStockAfter: newStock
          }
        ];
        return {
          ...p,
          currentStock: newStock,
          purchasePrice: match.unitCost || match.unitPrice || p.purchasePrice,
          purchaseHistory,
          stockMovements
        };
      }
      return p;
    });

    // Check if any items in the PO were new and not in parts list
    const existingPartIds = new Set(updatedParts.map(p => p.id));
    const existingPartNumbers = new Set(updatedParts.map(p => p.partNumber));
    updatedPO.items.forEach(item => {
      const matchFound = updatedParts.some(p => p.id === item.partId || p.partNumber === item.partNumber || p.sku === item.partNumber);
      if (!matchFound) {
        const qty = item.orderedQuantity || item.quantity || 1;
        const unitCost = item.unitCost || item.unitPrice || 0;
        const newPart: any = {
          id: item.partId || `PART-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          sku: item.partNumber || `SKU-${Date.now().toString().slice(-4)}`,
          partNumber: item.partNumber || 'OEM-PART',
          oemNumber: item.partNumber || 'OEM-PART',
          name: item.partName,
          category: 'Filters & Fluids',
          compatibleModels: ['All Vehicles'],
          rackLocation: 'Rack-A-01',
          barcode: `890${Date.now().toString().slice(-9)}`,
          costPrice: unitCost,
          sellingPrice: Math.round(unitCost * 1.3),
          vatRate: 13,
          hsnSacCode: '8708',
          currentStock: qty,
          minReorderLevel: 2,
          maxStockLevel: 20,
          safetyStock: 1,
          monthlyConsumption: 2,
          unit: 'pcs',
          fmsClass: 'Fast',
          abcClass: 'B',
          substitutePartIds: [],
          leadTimeDays: 3,
          lastRestockedDate: todayStr,
          preferredVendor: updatedPO.supplierName,
          purchaseHistory: [
            {
              date: todayStr,
              poNumber: updatedPO.poNumber,
              supplier: updatedPO.supplierName,
              quantity: qty,
              unitCost
            }
          ],
          stockMovements: [
            {
              id: `SM-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
              date: todayStr,
              type: 'IN' as const,
              quantity: qty,
              reference: `PO Received: ${updatedPO.poNumber}`,
              currentStockAfter: qty
            }
          ]
        };
        updatedParts.push(newPart);
      }
    });

    // Stock Purchase Orders are operational procurement documents and are NOT IRD-linked.
    // Receiving a Stock PO updates inventory stock only. Input VAT (1250) and Accounts Payable (2010)
    // are posted when the actual Supplier Purchase Bill is entered in Purchase -> Purchase Bills.
    updateDb({
      purchaseOrders: updatedPOs,
      parts: updatedParts,
    });
  };

  /**
   * Enters an IRD-linked Supplier Purchase Bill (either standalone or linked to a received Stock PO).
   * Posts balanced GL Purchase Voucher (Dr Inventory/Purchases 1200 + Dr Nepal IRD Input VAT 1250 / Cr AP 2010)
   * so Input Tax Credit appears in the VAT Purchase Register ONLY after the supplier's tax bill is entered.
   */
  const handleEnterPurchaseBill = (bill: PurchaseOrder, linkedStockPoId?: string) => {
    const nowIso = new Date().toISOString();
    const normalizedBill: PurchaseOrder = {
      ...bill,
      isPurchaseBill: true,
      isVatBill: bill.isVatBill !== false,
      status: 'Received',
      purchaseBillEnteredAt: bill.purchaseBillEnteredAt || nowIso,
      purchaseBillEnteredBy: bill.purchaseBillEnteredBy || currentUser.name,
      updatedAt: nowIso,
    };

    const existingList = db.purchaseOrders || [];
    let updatedPOs: PurchaseOrder[];
    if (linkedStockPoId && existingList.some((p) => p.id === linkedStockPoId)) {
      // Upgrade the received Stock PO in-place with the entered Supplier Tax Bill details
      updatedPOs = existingList.map((p) =>
        p.id === linkedStockPoId
          ? {
              ...p,
              ...normalizedBill,
              id: p.id,
              poNumber: p.poNumber,
              linkedPoId: p.id,
              linkedPoNumber: p.poNumber,
            }
          : p
      );
    } else if (existingList.some((p) => p.id === normalizedBill.id)) {
      updatedPOs = existingList.map((p) => (p.id === normalizedBill.id ? normalizedBill : p));
    } else {
      updatedPOs = [normalizedBill, ...existingList];
    }

    const billTarget =
      linkedStockPoId
        ? updatedPOs.find((p) => p.id === linkedStockPoId) || normalizedBill
        : normalizedBill;

    // Prevent duplicate GL voucher posting via idempotent postingKey
    const candidateKey = `purchase_order::${billTarget.id || billTarget.billNumber || billTarget.poNumber}`;
    const alreadyPosted = (db.journalEntries || []).some((j) => j.postingKey === candidateKey);
    const billJv = !alreadyPosted
      ? buildPurchaseReceiptJournalEntry(billTarget, (db.journalEntries || []).length)
      : null;
    let updatedJournalEntries = billJv ? [billJv, ...(db.journalEntries || [])] : (db.journalEntries || []);
    let updatedGlAccounts = billJv ? applyJournalEntryToAccounts(db.glAccounts || [], billJv) : (db.glAccounts || []);

    let updatedSupplierPayments = db.supplierPayments || [];
    let updatedAllocations = db.paymentAllocations || [];
    let updatedFinAccounts = db.financialAccounts || [];

    // If paid immediately (Cash, Bank Transfer, Cheque, eSewa, Khalti, connectIPS),
    // automatically post Supplier Payment + Payment Allocation + balanced Payment GL Voucher
    const paidBy = billTarget.paidByMethod;
    const isPaidNow = Boolean(paidBy && paidBy !== 'Credit (Not Paid)' && (billTarget.totalAmount || 0) > 0);
    const existingBillAlloc = updatedAllocations.some(
      (a) => !a.reversedAt && a.direction === 'supplier' && a.targetDocId === billTarget.id
    );

    if (isPaidNow && !existingBillAlloc) {
      const paymentDate = (billTarget.date || nowIso.slice(0, 10)).slice(0, 10);
      const isCashMethod = paidBy === 'Cash';
      const activeAccounts = updatedFinAccounts.filter((fa) => fa.isActive);
      const chosenAccount =
        (billTarget.paidByFinancialAccountId
          ? activeAccounts.find((fa) => fa.id === billTarget.paidByFinancialAccountId)
          : undefined) ||
        activeAccounts.find((fa) => fa.accountType === (isCashMethod ? 'cash' : 'bank')) ||
        activeAccounts[0];

      const mappedPaymentMethod: SupplierPaymentRecord['paymentMethod'] =
        paidBy === 'Cash'
          ? 'Cash'
          : paidBy === 'Cheque'
            ? 'Cheque'
            : paidBy === 'eSewa' || paidBy === 'Khalti'
              ? 'QR'
              : paidBy === 'connectIPS' || paidBy === 'Bank Transfer'
                ? 'Transfer'
                : 'Bank';

      const paymentNumber = `SPAY-${String(updatedSupplierPayments.length + 1).padStart(4, '0')}`;
      const autoPayment: SupplierPaymentRecord = {
        id: generateUniqueId('SPAY'),
        tenantId: activeTenantIdKey,
        paymentNumber,
        supplierId: billTarget.supplierId || billTarget.supplierName,
        supplierName: billTarget.supplierName,
        date: paymentDate,
        amount: round2(billTarget.totalAmount),
        paymentMethod: mappedPaymentMethod,
        financialAccountId: chosenAccount?.id || '',
        currencyCode: 'NPR',
        referenceNumber: billTarget.paidByReference || billTarget.billNumber || billTarget.poNumber,
        notes: `Immediate bill settlement (${paidBy}) for ${billTarget.billNumber || billTarget.poNumber}`,
        recordedBy: currentUser.name,
        createdAt: nowIso,
      };

      const payJv = buildSupplierPaymentJournalEntry(
        autoPayment,
        updatedJournalEntries.length,
        updatedFinAccounts
      );
      const payPosted = postJournalEntryIdempotent(updatedJournalEntries, updatedGlAccounts, payJv);
      updatedJournalEntries = payPosted.journalEntries;
      updatedGlAccounts = payPosted.glAccounts;
      updatedSupplierPayments = [autoPayment, ...updatedSupplierPayments];

      if (chosenAccount && !chosenAccount.hasTransactions) {
        updatedFinAccounts = updatedFinAccounts.map((fa) =>
          fa.id === chosenAccount.id ? { ...fa, hasTransactions: true, updatedAt: nowIso } : fa
        );
      }

      const autoAlloc: PaymentAllocation = {
        id: generateUniqueId('ALLOC'),
        tenantId: activeTenantIdKey,
        direction: 'supplier',
        partyId: billTarget.supplierId || billTarget.supplierName,
        partyName: billTarget.supplierName,
        paymentId: autoPayment.id,
        targetDocType: 'purchase_bill',
        targetDocId: billTarget.id,
        targetDocNumber: billTarget.billNumber || billTarget.poNumber,
        currencyCode: 'NPR',
        allocatedAmount: round2(billTarget.totalAmount),
        allocatedAt: nowIso,
        allocatedBy: currentUser.name,
      };
      updatedAllocations = [autoAlloc, ...updatedAllocations];
    }

    updateDb({
      purchaseOrders: updatedPOs,
      supplierPayments: updatedSupplierPayments,
      paymentAllocations: updatedAllocations,
      financialAccounts: updatedFinAccounts,
      journalEntries: updatedJournalEntries,
      glAccounts: updatedGlAccounts,
    });
  };

  const handleCreateQuotation = (quotation: PartsQuotation) => {
    const updated = [quotation, ...(db.partsQuotations || [])];
    updateDb({ partsQuotations: updated });
  };

  const buildOtcTaxInvoiceAndRecords = (order: PartsSalesOrder, existingInvoices: Invoice[], existingGatePasses: GatePass[]) => {
    const otcDate = order.date || new Date().toISOString().slice(0, 10);
    const otcFy = getNepalFiscalYear(otcDate) || db.profile.fiscalYear || '2083/84';
    const now = new Date();
    const nowIso = now.toISOString();

    const otcCb = order.companyBilling;
    const isOtcCompany = Boolean(otcCb?.isCompanyBill && otcCb.companyName?.trim());
    const reservedSeq = reserveNextFiscalDocNumber(
      existingInvoices.map((i) => i.invoiceNumber),
      db.invoiceSequenceCounters,
      'OTC',
      otcFy
    );
    const otcInvoiceNumber = reservedSeq.docNumber;
    const issuerName = currentUser?.name || 'Store Incharge';
    const onlineNow = isBrowserOnline();
    const isOtcPaid = order.paymentStatus !== 'Unpaid' && order.dispatchStatus === 'Fully Dispatched';
    const resolvedMethod: NepalPaymentMethod = order.paymentMethod || 'Cash';
    const matchedCustomer = (db.customers || []).find((c) => c.id === order.customerId);
    const resolvedPhone = isOtcCompany
      ? otcCb!.phone.trim()
      : order.customerPhone?.trim() || matchedCustomer?.phone || 'N/A';

    const otcInvoice: Invoice = {
      id: generateUniqueId('INV-OTC'),
      invoiceNumber: otcInvoiceNumber,
      fiscalYear: otcFy,
      jobCardId: 'JC-OTC',
      jobCardNumber: order.orderNumber,
      salesOrderId: order.id,
      salesOrderNumber: order.orderNumber,
      customerId: order.customerId !== 'walkin' ? order.customerId : undefined,
      customerName: isOtcCompany ? otcCb!.companyName.trim() : order.customerName,
      customerPhone: resolvedPhone,
      customerAddress: isOtcCompany ? otcCb!.address.trim() : matchedCustomer?.address,
      customerPan: isOtcCompany ? otcCb!.panVatNumber.trim() : matchedCustomer?.panVatNumber || matchedCustomer?.panNumber,
      customerPanVat: isOtcCompany ? otcCb!.panVatNumber.trim() : matchedCustomer?.panVatNumber || matchedCustomer?.panNumber,
      billedToType: isOtcCompany ? 'Company' : 'Individual',
      companyName: isOtcCompany ? otcCb!.companyName.trim() : undefined,
      companyAddress: isOtcCompany ? otcCb!.address.trim() : undefined,
      companyPhone: isOtcCompany ? otcCb!.phone.trim() : undefined,
      buyerContactPerson: order.customerName,
      vehicleReg: 'OTC-WALKIN',
      vehicleModel: 'Over-the-Counter Spares Sale',
      type: 'Tax Invoice',
      date: otcDate,
      createdAt: nowIso,
      bsDate: toNepalBsDate(otcDate),
      isLocked: true,
      lockedAt: nowIso,
      lockedBy: issuerName,
      enteredBy: issuerName,
      isPrinted: false,
      printCount: 0,
      cbmsStatus: isIrdMode ? 'Pending' : undefined,
      isRealtimeSynced: false,
      cbmsQueuedAt: isIrdMode && !onlineNow ? nowIso : undefined,
      items: order.items.map((item, idx) => {
        const lineTaxable = round2(item.total ?? (item.quantity * item.unitPrice - (item.discount || 0)));
        const lineVat = round2(lineTaxable * 0.13);
        const catalogPart = (db.parts || []).find((p) => p.id === item.partId || p.sku === item.sku);
        return {
          id: generateUniqueId(`OTC-ITEM-${idx}`),
          itemType: 'Part' as const,
          type: 'Part' as const,
          description: `${item.partName}${item.sku ? ` [${item.sku}]` : ''}`,
          hsnSacCode: catalogPart?.hsnSacCode || '87082900',
          quantity: item.quantity,
          unitPrice: round2(item.unitPrice),
          taxableAmount: lineTaxable,
          vatRate: 13,
          vatAmount: lineVat,
          totalAmount: round2(lineTaxable + lineVat)
        };
      }),
      subTotal: round2(order.grossSubtotal ?? order.subtotal),
      discountType: (order.discountAmount ?? 0) > 0 ? order.discountType : undefined,
      discountValue: (order.discountAmount ?? 0) > 0 ? (order.discountValue ?? 0) : 0,
      discountTotal: round2(order.discountAmount ?? 0),
      totalDiscount: round2(order.discountAmount ?? 0),
      taxableAmount: round2(order.subtotal),
      totalTaxableAmount: round2(order.subtotal),
      partsTaxableAmount: round2(order.subtotal),
      partsVatAmount: round2(order.vatAmount),
      laborTaxableAmount: 0,
      laborVatAmount: 0,
      vatRate: 13,
      vatAmount: round2(order.vatAmount),
      totalVatAmount: round2(order.vatAmount),
      grandTotal: round2(order.grandTotal),
      paidAmount: isOtcPaid ? round2(order.grandTotal) : 0,
      amountPaid: isOtcPaid ? round2(order.grandTotal) : 0,
      balanceDue: isOtcPaid ? 0 : round2(order.grandTotal),
      status: isOtcPaid ? 'Paid' : 'Unpaid',
      paymentStatus: isOtcPaid ? 'Paid' : 'Unpaid',
      paymentMethod: resolvedMethod,
      paymentReference: order.orderNumber,
      payments: isOtcPaid
        ? [
            {
              id: generateUniqueId('PAY-OTC'),
              method: resolvedMethod as any,
              amount: round2(order.grandTotal),
              referenceNumber: order.orderNumber,
              date: nowIso
            }
          ]
        : [],
      irdSyncDetails: {
        isSynced: false,
        syncedAt: '',
        cbmsAckNumber: '',
        fiscalYear: otcFy
      }
    };

    const otcGatePass: GatePass = {
      id: generateUniqueId('GP'),
      passNumber: getNextSequentialDocNumber(
        existingGatePasses.map((g) => g.passNumber),
        'GP',
        otcFy
      ),
      invoiceId: otcInvoice.id,
      invoiceNumber: otcInvoice.invoiceNumber,
      jobCardNumber: order.orderNumber,
      vehicleReg: 'OTC-WALKIN',
      vehicleMake: 'Over-The-Counter',
      vehicleModel: 'Direct Spares Sale',
      odometerReading: 0,
      customerName: otcInvoice.customerName,
      customerPhone: otcInvoice.customerPhone,
      issueDate: otcDate,
      issueTime: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      authorizedBy: currentUser?.name || 'Store Incharge',
      securityOfficerName: 'Main Store Gate',
      status: 'Cleared for Exit',
      totalInvoiceAmount: otcInvoice.grandTotal,
      paymentStatus: otcInvoice.status
    };

    const linkedOrder: PartsSalesOrder = {
      ...order,
      invoiceId: otcInvoice.id,
      invoiceNumber: otcInvoice.invoiceNumber,
      invoiceStatus: 'Invoiced'
    };

    // Double-entry GL: Post Sales Revenue + 13% Output VAT JV, and if paid immediately, post Cash/Bank Settlement JV
    let nextEntries = [...(db.journalEntries || [])];
    let nextAccounts = [...(db.glAccounts || [])];

    const salesJv = buildInvoiceJournalEntry(otcInvoice, nextEntries.length);
    if (salesJv) {
      nextEntries = [salesJv, ...nextEntries];
      nextAccounts = applyJournalEntryToAccounts(nextAccounts, salesJv);
    }

    if (isOtcPaid && otcInvoice.grandTotal > 0) {
      const payJv = buildPaymentJournalEntry(
        otcInvoice,
        otcInvoice.grandTotal,
        resolvedMethod,
        order.orderNumber,
        otcDate,
        nextEntries.length
      );
      if (payJv) {
        nextEntries = [payJv, ...nextEntries];
        nextAccounts = applyJournalEntryToAccounts(nextAccounts, payJv);
      }
    }

    return {
      linkedOrder,
      otcInvoice,
      otcGatePass,
      nextEntries,
      nextAccounts,
      nextSequenceCounters: reservedSeq.nextCounters,
    };
  };

  const handleCreateSalesOrder = (order: PartsSalesOrder, deductStock: boolean = true) => {
    const otcDate = order.date || new Date().toISOString().slice(0, 10);

    // Deduct stock for immediate dispatch and append stock movement audit trail
    let updatedParts = db.parts || [];
    if (deductStock || order.dispatchStatus === 'Fully Dispatched') {
      updatedParts = (db.parts || []).map(p => {
        const orderItem = order.items.find(item => item.partId === p.id || item.sku === p.sku);
        if (orderItem) {
          const nextStock = Math.max(0, p.currentStock - orderItem.quantity);
          return {
            ...p,
            currentStock: nextStock,
            stockMovements: [
              ...(p.stockMovements || []),
              {
                id: generateUniqueId('SM'),
                date: otcDate,
                type: 'OUT' as const,
                quantity: orderItem.quantity,
                reference: `OTC Sale: ${order.orderNumber}`,
                currentStockAfter: nextStock
              }
            ]
          };
        }
        return p;
      });
    }

    // If converted from quotation, update quotation status
    let updatedQuotations = db.partsQuotations || [];
    if (order.quotationId) {
      updatedQuotations = (db.partsQuotations || []).map(q =>
        q.id === order.quotationId ? { ...q, status: 'Converted to Order' as const } : q
      );
    }

    // NON-IRD MODE: Prepare VAT-Included Estimate Bill & Gate Pass (no electronic IRD Tax Invoice, no GL posting)
    if (!isIrdMode) {
      const fy = db.profile.fiscalYear || getNepalFiscalYear(otcDate);
      const estNum = getNextSequentialDocNumber(
        (db.partsSalesOrders || []).map((o) => o.estimateNumber),
        'EST-OTC',
        fy
      );
      const gpNum = getNextSequentialDocNumber(
        (db.gatePasses || []).map((gp) => gp.passNumber),
        'GP',
        fy
      );
      const nowTime = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });
      const otcGatePass: GatePass = {
        id: generateUniqueId('GP'),
        passNumber: gpNum,
        invoiceId: order.id,
        invoiceNumber: estNum,
        jobCardNumber: order.orderNumber,
        vehicleReg: 'OTC COUNTER',
        vehicleMake: 'Spare Parts',
        vehicleModel: 'Counter Dispatch',
        customerName: order.customerName,
        customerPhone: order.customerPhone || '',
        odometerReading: 0,
        issueDate: otcDate,
        issueTime: nowTime,
        status: 'Cleared for Exit',
        authorizedBy: currentUser.name,
        remarks: `Non-IRD OTC Estimate ${estNum} (${order.items.length} line items)`,
        itemsDeliveredCount: order.items.reduce((s, it) => s + it.quantity, 0),
        totalInvoiceAmount: order.grandTotal,
        paymentStatus: order.paymentStatus || 'Estimate Issued'
      };

      const linkedOrder: PartsSalesOrder = {
        ...order,
        invoiceStatus: 'Estimate Issued',
        estimateNumber: estNum,
        gatePassId: otcGatePass.id,
        gatePassNumber: otcGatePass.passNumber
      };

      updateDb({
        partsSalesOrders: [linkedOrder, ...(db.partsSalesOrders || [])],
        parts: updatedParts,
        partsQuotations: updatedQuotations,
        gatePasses: [otcGatePass, ...(db.gatePasses || [])]
      });

      setPrintEstimateBill({
        estimateNumber: estNum,
        date: otcDate,
        sourceType: 'OTC Parts Sale',
        sourceRefId: linkedOrder.id,
        sourceRefNumber: linkedOrder.orderNumber,
        customerId: linkedOrder.customerId,
        customerName: linkedOrder.companyBilling?.isCompanyBill
          ? linkedOrder.companyBilling.companyName
          : linkedOrder.customerName,
        customerPhone: linkedOrder.customerPhone,
        items: linkedOrder.items.map((it) => ({
          description: it.partName,
          code: it.sku,
          type: 'Part',
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          total: round2(it.quantity * it.unitPrice)
        })),
        grossSubtotal: linkedOrder.grossSubtotal ?? linkedOrder.subtotal,
        discountAmount: linkedOrder.discountAmount ?? 0,
        subtotal: linkedOrder.subtotal,
        vatAmount: linkedOrder.vatAmount,
        grandTotal: linkedOrder.grandTotal,
        paymentStatus: linkedOrder.paymentStatus || 'Estimate Issued',
        notes: `OTC Order ${linkedOrder.orderNumber} — Counter Dispatch`,
        preparedBy: currentUser.name,
        gatePass: otcGatePass
      });
      return;
    }

    const { linkedOrder, otcInvoice, otcGatePass, nextEntries, nextAccounts, nextSequenceCounters } =
      buildOtcTaxInvoiceAndRecords(order, db.invoices || [], db.gatePasses || []);

    const updatedOrders = [linkedOrder, ...(db.partsSalesOrders || [])];
    const otcAudit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: new Date().toISOString(),
      actorName: currentUser?.name || 'Store Incharge',
      actorRole: currentUser?.role || 'Staff',
      module: 'Billing & Payments',
      action: 'ISSUE_TAX_INVOICE',
      entityType: 'Invoice',
      entityRef: otcInvoice.invoiceNumber,
      details: `Issued locked OTC IRD Tax Invoice ${otcInvoice.invoiceNumber} for ${otcInvoice.customerName} — NPR ${otcInvoice.grandTotal.toLocaleString('en-IN')}.`,
      severity: 'Info',
    };

    updateDb({
      partsSalesOrders: updatedOrders,
      parts: updatedParts,
      partsQuotations: updatedQuotations,
      invoices: [otcInvoice, ...(db.invoices || [])],
      invoiceSequenceCounters: nextSequenceCounters,
      gatePasses: [otcGatePass, ...(db.gatePasses || [])],
      journalEntries: nextEntries,
      glAccounts: nextAccounts,
      tenantAuditLogs: [otcAudit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });

    void dispatchInvoiceToIrdCbms(otcInvoice, true);
    // Open printable A4 IRD Tax Invoice immediately for counter printing / PDF
    setPrintInvoice(otcInvoice);
  };

  const handleOpenOtcEstimateBill = (order: PartsSalesOrder) => {
    const otcDate = order.date || new Date().toISOString().slice(0, 10);
    const fy = db.profile.fiscalYear || getNepalFiscalYear(otcDate);
    const estNum =
      order.estimateNumber ||
      getNextSequentialDocNumber(
        (db.partsSalesOrders || []).map((o) => o.estimateNumber),
        'EST-OTC',
        fy
      );

    let gp =
      (db.gatePasses || []).find(
        (g) => g.id === order.gatePassId || g.invoiceNumber === estNum || g.jobCardNumber === order.orderNumber
      ) || null;

    if (!gp) {
      const gpNum = getNextSequentialDocNumber(
        (db.gatePasses || []).map((g) => g.passNumber),
        'GP',
        fy
      );
      gp = {
        id: generateUniqueId('GP'),
        passNumber: gpNum,
        invoiceId: order.id,
        invoiceNumber: estNum,
        jobCardNumber: order.orderNumber,
        vehicleReg: 'OTC COUNTER',
        vehicleMake: 'Spare Parts',
        vehicleModel: 'Counter Dispatch',
        customerName: order.customerName,
        customerPhone: order.customerPhone || '',
        odometerReading: 0,
        issueDate: otcDate,
        issueTime: new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' }),
        status: 'Cleared for Exit',
        authorizedBy: currentUser.name,
        totalInvoiceAmount: order.grandTotal,
        paymentStatus: order.paymentStatus || 'Estimate Issued'
      };

      const updatedOrders = (db.partsSalesOrders || []).map((o) =>
        o.id === order.id
          ? {
              ...o,
              invoiceStatus: 'Estimate Issued' as const,
              estimateNumber: estNum,
              gatePassId: gp!.id,
              gatePassNumber: gp!.passNumber
            }
          : o
      );

      updateDb({
        partsSalesOrders: updatedOrders,
        gatePasses: [gp, ...(db.gatePasses || [])]
      });
    }

    setPrintEstimateBill({
      estimateNumber: estNum,
      date: otcDate,
      sourceType: 'OTC Parts Sale',
      sourceRefId: order.id,
      sourceRefNumber: order.orderNumber,
      customerId: order.customerId,
      customerName: order.companyBilling?.isCompanyBill ? order.companyBilling.companyName : order.customerName,
      customerPhone: order.customerPhone,
      items: order.items.map((it) => ({
        description: it.partName,
        code: it.sku,
        type: 'Part',
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        total: round2(it.quantity * it.unitPrice)
      })),
      grossSubtotal: order.grossSubtotal ?? order.subtotal,
      discountAmount: order.discountAmount ?? 0,
      subtotal: order.subtotal,
      vatAmount: order.vatAmount,
      grandTotal: order.grandTotal,
      paymentStatus: order.paymentStatus || 'Estimate Issued',
      notes: `OTC Order ${order.orderNumber} — Counter Dispatch`,
      preparedBy: currentUser.name,
      gatePass: gp
    });
  };

  const handleGenerateOtcInvoice = (order: PartsSalesOrder) => {
    if (!isIrdMode) {
      handleOpenOtcEstimateBill(order);
      return;
    }

    // Check if an IRD Tax Invoice is already linked to this OTC sales order
    const existing = (db.invoices || []).find(
      (inv) =>
        (order.invoiceId && inv.id === order.invoiceId) ||
        (order.invoiceNumber && inv.invoiceNumber === order.invoiceNumber) ||
        inv.salesOrderId === order.id ||
        inv.salesOrderNumber === order.orderNumber ||
        inv.jobCardNumber === order.orderNumber ||
        inv.paymentReference === order.orderNumber
    );

    if (existing) {
      setPrintInvoice(existing);
      return;
    }

    const { linkedOrder, otcInvoice, otcGatePass, nextEntries, nextAccounts, nextSequenceCounters } =
      buildOtcTaxInvoiceAndRecords(order, db.invoices || [], db.gatePasses || []);

    const updatedOrders = (db.partsSalesOrders || []).map((o) =>
      o.id === order.id ? linkedOrder : o
    );
    const otcAudit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: new Date().toISOString(),
      actorName: currentUser?.name || 'Store Incharge',
      actorRole: currentUser?.role || 'Staff',
      module: 'Billing & Payments',
      action: 'ISSUE_TAX_INVOICE',
      entityType: 'Invoice',
      entityRef: otcInvoice.invoiceNumber,
      details: `Issued locked OTC IRD Tax Invoice ${otcInvoice.invoiceNumber} from order ${order.orderNumber} — NPR ${otcInvoice.grandTotal.toLocaleString('en-IN')}.`,
      severity: 'Info',
    };

    updateDb({
      partsSalesOrders: updatedOrders,
      invoices: [otcInvoice, ...(db.invoices || [])],
      invoiceSequenceCounters: nextSequenceCounters,
      gatePasses: [otcGatePass, ...(db.gatePasses || [])],
      journalEntries: nextEntries,
      glAccounts: nextAccounts,
      tenantAuditLogs: [otcAudit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });

    void dispatchInvoiceToIrdCbms(otcInvoice, true);
    setPrintInvoice(otcInvoice);
  };

  const handleDispatchOrder = (orderId: string, isPartial: boolean) => {
    const targetOrder = (db.partsSalesOrders || []).find(o => o.id === orderId);
    if (!targetOrder) return;
    const todayStr = new Date().toISOString().slice(0, 10);
    
    const updatedParts = (db.parts || []).map(p => {
      const orderItem = targetOrder.items.find(item => item.partId === p.id || item.sku === p.sku);
      if (orderItem) {
        const nextStock = Math.max(0, p.currentStock - orderItem.quantity);
        return {
          ...p,
          currentStock: nextStock,
          stockMovements: [
            ...(p.stockMovements || []),
            {
              id: generateUniqueId('SM'),
              date: todayStr,
              type: 'OUT' as const,
              quantity: orderItem.quantity,
              reference: `OTC Dispatch: ${targetOrder.orderNumber}`,
              currentStockAfter: nextStock
            }
          ]
        };
      }
      return p;
    });

    const updatedOrders = (db.partsSalesOrders || []).map(o => 
      o.id === orderId 
        ? { 
            ...o, 
            dispatchStatus: isPartial ? ('Partially Dispatched' as const) : ('Fully Dispatched' as const),
            invoiceStatus: 'Invoiced' as const
          } 
        : o
    );

    updateDb({
      partsSalesOrders: updatedOrders,
      parts: updatedParts
    });
  };

  const handleAddJournalEntry = (newEntry: GLJournalEntry) => {
    const lockCheck = checkPostingAllowed({
      postingDate: newEntry.date,
      voucherLockConfig: db.voucherLockConfig,
      cashierDayCloses: db.cashierDayCloses,
      financialAccounts: db.financialAccounts,
    });
    if (!lockCheck.allowed) return;

    const result = postJournalEntryIdempotent(
      db.journalEntries || [],
      db.glAccounts || [],
      newEntry
    );
    if (!result.posted) return;

    // Mark any financial account whose GL code appears in this journal as having transactions
    const touchedGlCodes = new Set((newEntry.lines || []).map((l) => l.accountCode));
    const nextFinAccounts = (db.financialAccounts || []).map((fa) =>
      touchedGlCodes.has(fa.glAccountCode) && !fa.hasTransactions
        ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
        : fa
    );

    updateDb({
      journalEntries: result.journalEntries,
      glAccounts: result.glAccounts,
      financialAccounts: nextFinAccounts,
    });
  };

  const handleAddGLAccount = (newAccount: GLAccount) => {
    const updatedAccounts = [...(db.glAccounts || []), newAccount];
    updateDb({ glAccounts: updatedAccounts });
  };

  const handleCreateSalesReturn = (returnData: PartsSalesReturn) => {
    const updatedReturns = [returnData, ...(db.partsSalesReturns || [])];

    // Re-stock inventory items: Add returned quantity back to stock
    const updatedParts = (db.parts || []).map(p => {
      const returnItem = returnData.items.find(item => item.partId === p.id || item.partName === p.name);
      if (returnItem) {
        return {
          ...p,
          currentStock: p.currentStock + returnItem.quantity
        };
      }
      return p;
    });

    // Update customer spending / credit if customer identified
    const matchingCustomer = (db.customers || []).find(c => 
      c.id === returnData.customerId || 
      c.name.toLowerCase().trim() === returnData.customerName.toLowerCase().trim()
    );

    const updatedCustomers = (db.customers || []).map(c => {
      if (c.id === returnData.customerId || c.name.toLowerCase().trim() === returnData.customerName.toLowerCase().trim()) {
        return {
          ...c,
          totalSpent: Math.max(0, (c.totalSpent || 0) - returnData.totalRefundAmount)
        };
      }
      return c;
    });

    // Update Sales Orders if return was logged against an order
    const updatedSalesOrders = (db.partsSalesOrders || []).map(o => {
      if (o.orderNumber === returnData.originalInvoiceNumber || o.id === returnData.originalInvoiceNumber) {
        return {
          ...o,
          dispatchStatus: 'Fully Dispatched' as const,
          invoiceStatus: 'Invoiced' as const
        };
      }
      return o;
    });

    // NON-IRD MODE: Sync return directly to Sales & Purchase (ManualSalesReturnRecord) AND post idempotently into Shared Financial Accounting!
    if (!isIrdMode) {
      const subAdj = round2(returnData.totalRefundAmount / 1.13);
      const vatAdj = round2(returnData.totalRefundAmount - subAdj);
      const manualReturn: ManualSalesReturnRecord = {
        id: `msret-${Date.now()}`,
        returnNumber: returnData.returnNumber,
        creditNoteNumber: returnData.creditNoteNumber,
        erpSalesId: returnData.originalInvoiceNumber || 'OTC-RETURN',
        customerName: returnData.customerName,
        date: returnData.date || new Date().toISOString().slice(0, 10),
        returnType: 'Sales Return',
        sourceType: 'Spare Parts',
        reason: returnData.reason,
        subtotalAdjustment: subAdj,
        vatAdjustment: vatAdj,
        totalAdjustment: returnData.totalRefundAmount,
        refundMethod: returnData.reason.includes('Bank')
          ? 'Bank'
          : returnData.reason.includes('Credit')
            ? 'Credit'
            : 'Cash',
        restockParts: returnData.status === 'Restocked',
        items: returnData.items.map((it) => ({
          partId: it.partId,
          description: it.partName,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          total: it.refundAmount
        })),
        status: 'Completed',
        recordedBy: currentUser.name,
        createdAt: new Date().toISOString()
      };

      const retJv = buildManualSalesReturnJournalEntry(manualReturn, (db.journalEntries || []).length);
      const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], retJv);

      updateDb({
        partsSalesReturns: updatedReturns,
        manualSalesReturns: [manualReturn, ...(db.manualSalesReturns || [])],
        parts: updatedParts,
        customers: updatedCustomers,
        partsSalesOrders: updatedSalesOrders,
        journalEntries: posted.journalEntries,
        glAccounts: posted.glAccounts
      });
      return;
    }

    // Create Credit Note Invoice entry in invoices with unbroken fiscal-year CN sequence
    const nowIso = new Date().toISOString();
    const retDate = returnData.date || nowIso.slice(0, 10);
    const retFy = getNepalFiscalYear(retDate) || db.profile.fiscalYear || '2083/84';
    const reservedSeq = reserveNextFiscalDocNumber(
      (db.invoices || []).map((i) => i.invoiceNumber),
      db.invoiceSequenceCounters,
      'CN',
      retFy
    );
    const actorName = currentUser?.name || 'Store Incharge';
    const onlineNow = isBrowserOnline();
    const returnSub = round2(returnData.totalRefundAmount / 1.13);
    const returnVat = round2(returnData.totalRefundAmount - returnSub);

    const creditNoteInvoice: Invoice = {
      id: `CN-${returnData.id}`,
      invoiceNumber: reservedSeq.docNumber,
      fiscalYear: retFy,
      jobCardId: 'JC-RETURN',
      jobCardNumber: 'SALES-RETURN',
      originalInvoiceNumber: returnData.originalInvoiceNumber,
      creditNoteReason: returnData.reason,
      customerId: returnData.customerId,
      customerName: returnData.customerName,
      customerPhone: matchingCustomer?.phone || '+977-9800000000',
      customerPan: matchingCustomer?.panVatNumber || matchingCustomer?.panNumber,
      customerPanVat: matchingCustomer?.panVatNumber || matchingCustomer?.panNumber,
      vehicleReg: 'SALES-RETURN',
      vehicleModel: `Credit Note for ${returnData.originalInvoiceNumber}`,
      type: 'Credit Note',
      date: retDate,
      bsDate: toNepalBsDate(retDate),
      createdAt: nowIso,
      isLocked: true,
      lockedAt: nowIso,
      lockedBy: actorName,
      enteredBy: actorName,
      isPrinted: false,
      printCount: 0,
      items: returnData.items.map((item, idx) => ({
        id: `CN-ITEM-${idx}`,
        itemType: 'Part' as const,
        description: `Credit Note / Restock: ${item.partName}`,
        hsnSacCode: '87082900',
        quantity: item.quantity,
        unitPrice: -item.unitPrice,
        taxableAmount: -round2(item.quantity * item.unitPrice),
        vatRate: 13,
        vatAmount: -round2(item.quantity * item.unitPrice * 0.13),
        totalAmount: -round2(item.quantity * item.unitPrice * 1.13)
      })),
      subTotal: -returnSub,
      taxableAmount: -returnSub,
      totalTaxableAmount: -returnSub,
      vatRate: 13,
      vatAmount: -returnVat,
      totalVatAmount: -returnVat,
      grandTotal: -round2(returnData.totalRefundAmount),
      paidAmount: -round2(returnData.totalRefundAmount),
      amountPaid: -round2(returnData.totalRefundAmount),
      balanceDue: 0,
      status: 'Paid',
      paymentStatus: 'Paid',
      paymentMethod: 'Cash',
      cbmsStatus: 'Pending',
      isRealtimeSynced: false,
      cbmsQueuedAt: !onlineNow ? nowIso : undefined,
      irdSyncDetails: {
        isSynced: false,
        syncedAt: '',
        cbmsAckNumber: '',
        fiscalYear: retFy
      }
    };

    const cnJv = buildCreditNoteJournalEntry(creditNoteInvoice, true, (db.journalEntries || []).length);
    const updatedJournalEntries = cnJv ? [cnJv, ...(db.journalEntries || [])] : (db.journalEntries || []);
    const updatedGlAccounts = cnJv ? applyJournalEntryToAccounts(db.glAccounts || [], cnJv) : (db.glAccounts || []);
    const retAudit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: nowIso,
      actorName,
      actorRole: currentUser?.role || 'Staff',
      module: 'Billing & Payments',
      action: 'ISSUE_CREDIT_NOTE',
      entityType: 'CreditNote',
      entityRef: creditNoteInvoice.invoiceNumber,
      details: `Issued Parts Return Credit Note ${creditNoteInvoice.invoiceNumber} vs ${returnData.originalInvoiceNumber} — NPR ${returnData.totalRefundAmount.toLocaleString('en-IN')}.`,
      severity: 'Warning',
    };

    updateDb({
      partsSalesReturns: updatedReturns.map((r, idx) =>
        idx === 0 ? { ...r, creditNoteNumber: creditNoteInvoice.invoiceNumber } : r
      ),
      parts: updatedParts,
      customers: updatedCustomers,
      partsSalesOrders: updatedSalesOrders,
      invoices: [creditNoteInvoice, ...(db.invoices || [])],
      invoiceSequenceCounters: reservedSeq.nextCounters,
      journalEntries: updatedJournalEntries,
      glAccounts: updatedGlAccounts,
      tenantAuditLogs: [retAudit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
    void dispatchInvoiceToIrdCbms(creditNoteInvoice, true);
  };

  // --- NON-IRD SALES & BILLING + ESTIMATE BILL & GATE PASS HANDLERS ---
  const handlePrepareJobCardEstimateAndGatePass = (jc: JobCard) => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const fy = db.profile.fiscalYear || getNepalFiscalYear(todayStr);

    const existingQuo = (db.partsQuotations || []).find(
      (q) => q.jobCardId === jc.id || q.jobCardNumber === jc.jobCardNumber
    );
    const estNumber =
      existingQuo?.quotationNumber ||
      getNextSequentialDocNumber(
        (db.partsQuotations || []).map((q) => q.quotationNumber),
        'EST',
        fy
      );

    const partLines = (jc.partsRequested || jc.partsItems || []).map((p) => {
      const qty = Math.max(1, Number(p.quantity) || 1);
      const unitPrice = Number(p.unitPrice) || 0;
      const lineTotal = typeof p.totalAmount === 'number' ? p.totalAmount : round2(qty * unitPrice);
      return {
        description: p.partName || p.name || p.partNumber,
        code: p.partNumber,
        type: 'Part' as const,
        quantity: qty,
        unitPrice,
        total: lineTotal
      };
    });

    const laborLines = (jc.laborItems || []).map((l) => {
      const qty = Number(l.hours ?? l.hoursEstimated ?? 1) || 1;
      const rate = Number(l.ratePerHour) || 0;
      const lineTotal = typeof l.totalAmount === 'number' ? l.totalAmount : round2(qty * rate);
      return {
        description: l.description,
        code: l.code || 'LABOR',
        type: 'Labor' as const,
        quantity: qty,
        unitPrice: rate,
        total: lineTotal
      };
    });

    const allItems = [...partLines, ...laborLines];
    const subtotal = round2(allItems.reduce((sum, it) => sum + it.total, 0));
    const vatAmount = round2(subtotal * 0.13);
    const grandTotal = round2(subtotal + vatAmount);

    let gp =
      (db.gatePasses || []).find(
        (g) => g.jobCardId === jc.id || g.jobCardNumber === jc.jobCardNumber || g.invoiceNumber === estNumber
      ) || null;

    const nowTime = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });
    if (!gp) {
      const gpNum = getNextSequentialDocNumber(
        (db.gatePasses || []).map((g) => g.passNumber),
        'GP',
        fy
      );
      gp = {
        id: generateUniqueId('GP'),
        passNumber: gpNum,
        invoiceId: existingQuo?.id || jc.id,
        invoiceNumber: estNumber,
        jobCardId: jc.id,
        jobCardNumber: jc.jobCardNumber,
        vehicleReg: jc.vehicle.registrationNumber,
        vehicleMake: jc.vehicle.make,
        vehicleModel: jc.vehicle.model,
        vinNumber: jc.vehicle.vinNumber,
        engineNumber: jc.vehicle.engineNumber,
        customerName: jc.customerName,
        customerPhone: jc.customerPhone,
        odometerReading: jc.vehicle.odometerReading || 0,
        arrivalDate: jc.arrivalDate,
        entryTime: jc.entryTime,
        issueDate: todayStr,
        issueTime: nowTime,
        status: 'Cleared for Exit',
        authorizedBy: currentUser.name,
        remarks: `Non-IRD Estimate Bill (${estNumber}) prepared from Job Card ${jc.jobCardNumber}`,
        itemsDeliveredCount: allItems.length,
        totalInvoiceAmount: grandTotal,
        paymentStatus: 'Estimate Issued'
      };
    }

    const expiryDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const estimateQuotation: PartsQuotation = {
      id: existingQuo?.id || generateUniqueId('QUO'),
      quotationNumber: estNumber,
      customerId: jc.customerId,
      customerName: jc.customerName,
      customerPhone: jc.customerPhone,
      date: todayStr,
      expiryDate,
      items: allItems.map((it, idx) => ({
        partId: `${it.type.toLowerCase()}-${idx}`,
        partName: it.type === 'Labor' ? `[Labor] ${it.description}` : it.description,
        sku: it.code || (it.type === 'Labor' ? 'LABOR' : 'PART'),
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        discount: 0,
        vatRate: 13,
        total: it.total
      })),
      subtotal,
      vatAmount,
      grandTotal,
      status: 'Approved',
      gatePassId: gp.id,
      gatePassNumber: gp.passNumber,
      isEstimateBill: true,
      jobCardId: jc.id,
      jobCardNumber: jc.jobCardNumber,
      vehicleReg: jc.vehicle.registrationNumber,
      vehicleMake: jc.vehicle.make,
      vehicleModel: jc.vehicle.model,
      notes: `Job Card ${jc.jobCardNumber} — VAT-Included Estimate Bill & Vehicle Gate Pass`
    };

    const nextQuotations = existingQuo
      ? (db.partsQuotations || []).map((q) => (q.id === existingQuo.id ? estimateQuotation : q))
      : [estimateQuotation, ...(db.partsQuotations || [])];

    const nextGatePasses = (db.gatePasses || []).some((g) => g.id === gp!.id)
      ? (db.gatePasses || []).map((g) =>
          g.id === gp!.id ? { ...g, totalInvoiceAmount: grandTotal, invoiceNumber: estNumber } : g
        )
      : [gp, ...(db.gatePasses || [])];

    const nextJobCards = (db.jobCards || []).map((card) =>
      card.id === jc.id && card.status !== 'Delivered'
        ? { ...card, status: 'Ready for Billing' as const }
        : card
    );

    updateDb({
      partsQuotations: nextQuotations,
      gatePasses: nextGatePasses,
      jobCards: nextJobCards
    });

    setPrintEstimateBill({
      estimateNumber: estNumber,
      date: todayStr,
      sourceType: 'Job Card',
      sourceRefId: jc.id,
      sourceRefNumber: jc.jobCardNumber,
      customerId: jc.customerId,
      customerName: jc.customerName,
      customerPhone: jc.customerPhone,
      vehicleReg: jc.vehicle.registrationNumber,
      vehicleLabel: `${jc.vehicle.make} ${jc.vehicle.model}`,
      odometerReading: jc.vehicle.odometerReading,
      items: allItems,
      grossSubtotal: subtotal,
      discountAmount: 0,
      subtotal,
      vatAmount,
      grandTotal,
      paymentStatus: 'Estimate Issued (VAT Included)',
      notes: `Prepared from Job Card ${jc.jobCardNumber}. Log physical invoice in Sales & Billing -> Manual Invoice Register.`,
      preparedBy: currentUser.name,
      gatePass: gp
    });
  };

  const handleUpdateQuotation = (updated: PartsQuotation) => {
    updateDb({
      partsQuotations: (db.partsQuotations || []).map((q) => (q.id === updated.id ? updated : q))
    });
  };

  const handleAddManualInvoice = (inv: ManualInvoiceRecord, initialReceipt?: SalesPaymentReceipt) => {
    const lockCheck = checkPostingAllowed({
      postingDate: inv.invoiceDate,
      financialAccountId: initialReceipt?.financialAccountId || inv.financialAccountId,
      voucherLockConfig: db.voucherLockConfig,
      cashierDayCloses: db.cashierDayCloses,
      financialAccounts: db.financialAccounts,
    });
    if (!lockCheck.allowed) return;

    const tenantId = activeTenant?.id || activeTenant?.subdomain || 'default-tenant';
    const invJv = buildManualInvoiceJournalEntry(inv, (db.journalEntries || []).length, {
      postFullToAr: Boolean(initialReceipt),
      financialAccounts: db.financialAccounts,
    });
    let posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], invJv);
    let nextAllocations = db.paymentAllocations || [];
    let nextAuditLogs = db.tenantAuditLogs || [];
    let nextFinAccounts = db.financialAccounts || [];

    if (initialReceipt) {
      const payJv = buildManualPaymentJournalEntry(
        initialReceipt,
        posted.journalEntries.length,
        db.financialAccounts
      );
      posted = postJournalEntryIdempotent(posted.journalEntries, posted.glAccounts, payJv);
      if (initialReceipt.financialAccountId) {
        nextFinAccounts = nextFinAccounts.map((fa) =>
          fa.id === initialReceipt.financialAccountId && !fa.hasTransactions
            ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
            : fa
        );
      }
      if (initialReceipt.manualInvoiceId === inv.id && initialReceipt.amount > 0) {
        try {
          const partyKey = inv.customerId || inv.customerName;
          const { allocation, auditEntry } = validateAndCreateAllocation(
            {
              tenantId,
              direction: 'customer',
              partyId: partyKey,
              partyName: inv.customerName,
              paymentId: initialReceipt.id,
              paymentPartyId: initialReceipt.customerId || initialReceipt.customerName,
              paymentAmount: initialReceipt.amount,
              targetDocType: 'manual_invoice',
              targetDocId: inv.id,
              targetDocNumber: inv.physicalInvoiceNumber || inv.erpSalesId,
              targetDocPartyId: partyKey,
              targetDocTotal: inv.totalAmount,
              allocatedAmount: Math.min(initialReceipt.amount, inv.totalAmount),
              allocatedBy: currentUser.name,
            },
            nextAllocations
          );
          nextAllocations = [allocation, ...nextAllocations];
          nextAuditLogs = [auditEntry, ...nextAuditLogs].slice(0, 500);
        } catch {
          // Keep payment unallocated if validation blocks auto-match
        }
      }
    }

    updateDb({
      manualInvoices: [inv, ...(db.manualInvoices || [])],
      manualSalesPayments: initialReceipt
        ? [initialReceipt, ...(db.manualSalesPayments || [])]
        : db.manualSalesPayments || [],
      paymentAllocations: nextAllocations,
      tenantAuditLogs: nextAuditLogs,
      financialAccounts: nextFinAccounts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts
    });
  };

  const handleUpdateManualInvoice = (inv: ManualInvoiceRecord) => {
    updateDb({
      manualInvoices: (db.manualInvoices || []).map((m) => (m.id === inv.id ? inv : m))
    });
  };

  const handleDeleteManualInvoice = (id: string) => {
    updateDb({
      manualInvoices: (db.manualInvoices || []).filter((m) => m.id !== id)
    });
  };

  const handleRecordManualPayment = (receipt: SalesPaymentReceipt) => {
    const lockCheck = checkPostingAllowed({
      postingDate: receipt.date,
      financialAccountId: receipt.financialAccountId,
      voucherLockConfig: db.voucherLockConfig,
      cashierDayCloses: db.cashierDayCloses,
      financialAccounts: db.financialAccounts,
    });
    if (!lockCheck.allowed) return;

    const tenantId = activeTenant?.id || activeTenant?.subdomain || 'default-tenant';
    const nextReceipts = [receipt, ...(db.manualSalesPayments || [])];
    let nextAllocations = db.paymentAllocations || [];
    let nextAuditLogs = db.tenantAuditLogs || [];

    const matchedInv = receipt.manualInvoiceId
      ? (db.manualInvoices || []).find((m) => m.id === receipt.manualInvoiceId)
      : undefined;

    if (matchedInv && receipt.amount > 0) {
      const currentOut = computeDocumentOutstanding(matchedInv.totalAmount, nextAllocations, matchedInv.id);
      const applyAmt = round2(Math.min(receipt.amount, currentOut > 0.01 ? currentOut : matchedInv.balanceDue));
      if (applyAmt > 0.01) {
        try {
          const partyKey = matchedInv.customerId || matchedInv.customerName;
          const { allocation, auditEntry } = validateAndCreateAllocation(
            {
              tenantId,
              direction: 'customer',
              partyId: partyKey,
              partyName: matchedInv.customerName,
              paymentId: receipt.id,
              paymentPartyId: receipt.customerId || receipt.customerName,
              paymentAmount: receipt.amount,
              targetDocType: 'manual_invoice',
              targetDocId: matchedInv.id,
              targetDocNumber: matchedInv.physicalInvoiceNumber || matchedInv.erpSalesId,
              targetDocPartyId: partyKey,
              targetDocTotal: matchedInv.totalAmount,
              allocatedAmount: applyAmt,
              allocatedBy: currentUser.name,
            },
            nextAllocations
          );
          nextAllocations = [allocation, ...nextAllocations];
          nextAuditLogs = [auditEntry, ...nextAuditLogs].slice(0, 500);
        } catch {
          // Leave excess/unmatched amount unallocated on customer advance
        }
      }
    }

    const nextInvoices = (db.manualInvoices || []).map((inv) => {
      if (inv.id !== receipt.manualInvoiceId) return inv;
      const newBalance = computeDocumentOutstanding(inv.totalAmount, nextAllocations, inv.id);
      const newPaid = round2(Math.max(0, inv.totalAmount - newBalance));
      const { paymentStatus } = derivePaymentStatus(inv.totalAmount, newBalance, inv.dueDate);
      const updatedManualInv = stampVersionedMutation(
        {
          ...inv,
          paidAmount: newPaid,
          balanceDue: newBalance,
          paymentStatus,
          paymentMethod: receipt.method,
          updatedAt: new Date().toISOString()
        },
        currentUser
      );
      nextAuditLogs = [
        buildAuditDiffEntry({
          actor: currentUser,
          module: 'Sales & Billing',
          action: 'RECORD_MANUAL_PAYMENT',
          entityType: 'ManualInvoice',
          entityRef: inv.physicalInvoiceNumber || inv.erpSalesId,
          before: inv as unknown as Record<string, unknown>,
          after: updatedManualInv as unknown as Record<string, unknown>,
          details: `Recorded NPR ${receipt.amount.toLocaleString('en-IN')} (${receipt.method}) against ${inv.physicalInvoiceNumber || inv.erpSalesId}.`,
        }),
        ...nextAuditLogs,
      ].slice(0, 500);
      return updatedManualInv;
    });

    const payJv = buildManualPaymentJournalEntry(
      receipt,
      (db.journalEntries || []).length,
      db.financialAccounts
    );
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], payJv);
    const nextFinAccounts = (db.financialAccounts || []).map((fa) =>
      receipt.financialAccountId && fa.id === receipt.financialAccountId && !fa.hasTransactions
        ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
        : fa
    );

    updateDb({
      manualSalesPayments: nextReceipts,
      manualInvoices: nextInvoices,
      paymentAllocations: nextAllocations,
      tenantAuditLogs: nextAuditLogs,
      financialAccounts: nextFinAccounts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts
    });
  };

  const handleAddManualSalesReturn = (ret: ManualSalesReturnRecord) => {
    let nextParts = db.parts || [];
    if (ret.restockParts && ret.items && ret.items.length > 0) {
      nextParts = nextParts.map((p) => {
        const hit = ret.items?.find((it) => it.partId === p.id);
        if (!hit) return p;
        return { ...p, currentStock: p.currentStock + hit.quantity };
      });
    }

    const retJv = buildManualSalesReturnJournalEntry(ret, (db.journalEntries || []).length);
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], retJv);

    updateDb({
      manualSalesReturns: [ret, ...(db.manualSalesReturns || [])],
      parts: nextParts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts
    });
  };

  // --- EXTENDED SALES & PURCHASE, ACCOUNTING, SECURITY/AUDIT/VAT & TRADE HANDLERS ---
  const handleAddDeliveryChallan = (challan: DeliveryChallan) => {
    updateDb({ deliveryChallans: [challan, ...(db.deliveryChallans || [])] });
  };

  const handleAddPurchaseReturn = (ret: PurchaseReturnRecord) => {
    const prJv = buildPurchaseReturnJournalEntry(ret, (db.journalEntries || []).length);
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], prJv);
    updateDb({
      purchaseReturns: [ret, ...(db.purchaseReturns || [])],
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts
    });
  };

  const handleAddAreaAgent = (record: AreaAgentRecord) => {
    updateDb({ areaAgents: [record, ...(db.areaAgents || [])] });
  };

  const handleUpsertBankRecon = (entry: BankReconciliationEntry) => {
    const existing = db.bankReconciliations || [];
    const next = existing.some((r) => r.id === entry.id)
      ? existing.map((r) => (r.id === entry.id ? entry : r))
      : [entry, ...existing];
    updateDb({ bankReconciliations: next });
  };

  const handleUpdateVoucherLockConfig = (config: VoucherLockConfig) => {
    updateDb({ voucherLockConfig: config });
  };

  const handleAppendAuditLog = (log: Omit<TenantAuditLogEntry, 'id' | 'timestamp'>) => {
    const entry: TenantAuditLogEntry = {
      ...log,
      id: generateUniqueId('AUD'),
      timestamp: new Date().toISOString()
    };
    updateDb({ tenantAuditLogs: [entry, ...(db.tenantAuditLogs || [])].slice(0, 5000) });
  };

  const handleAddPdc = (pdc: PostDatedCheque) => {
    updateDb({ postDatedCheques: [pdc, ...(db.postDatedCheques || [])] });
  };

  const handleUpdatePdcStatus = (id: string, status: PostDatedCheque['status']) => {
    updateDb({
      postDatedCheques: (db.postDatedCheques || []).map((p) =>
        p.id === id ? { ...p, status, clearedDate: status === 'Cleared' ? new Date().toISOString().slice(0, 10) : p.clearedDate } : p
      )
    });
  };

  const handleAddLc = (lc: LetterOfCredit) => {
    updateDb({ lettersOfCredit: [lc, ...(db.lettersOfCredit || [])] });
  };

  const handleAddImportCosting = (rec: ImportCostingRecord) => {
    updateDb({ importCostings: [rec, ...(db.importCostings || [])] });
  };

  const handleSaveBillingTemplate = (cfg: BillingTemplateConfig) => {
    updateDb({ billingTemplateConfig: cfg });
  };

  const handleVerifyAndSyncCbms = (updatedInv: Invoice, log: CbmsSubmissionLog) => {
    const cbmsAudit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: new Date().toISOString(),
      actorName: currentUser?.name || 'System',
      actorRole: currentUser?.role || 'Staff',
      module: 'IRD CBMS Sync',
      action: log.status === 'Success' ? 'CBMS_TRANSMIT_SUCCESS' : 'CBMS_TRANSMIT_FAILED',
      entityType: isCreditNoteInvoice(updatedInv) ? 'CreditNote' : 'Invoice',
      entityRef: updatedInv.invoiceNumber,
      details: `${log.documentType} ${updatedInv.invoiceNumber} CBMS status: ${log.status} (${log.message}).`,
      severity: log.status === 'Success' ? 'Info' : 'Warning',
    };
    updateDb({
      invoices: (db.invoices || []).map((i) => (i.id === updatedInv.id ? updatedInv : i)),
      cbmsLogs: [log, ...(db.cbmsLogs || [])].slice(0, 1000),
      tenantAuditLogs: [cbmsAudit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
  };

  const handleIssueGatePassForManualSale = (inv: ManualInvoiceRecord) => {
    const existing = (db.gatePasses || []).find(
      (gp) =>
        gp.id === inv.gatePassId ||
        gp.invoiceNumber === inv.erpSalesId ||
        gp.invoiceNumber === inv.physicalInvoiceNumber
    );
    if (existing) {
      setPrintGatePass(existing);
      return;
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const fy = db.profile.fiscalYear || getNepalFiscalYear(todayStr);
    const gpNum = getNextSequentialDocNumber(
      (db.gatePasses || []).map((g) => g.passNumber),
      'GP',
      fy
    );
    const newGp: GatePass = {
      id: generateUniqueId('GP'),
      passNumber: gpNum,
      invoiceId: inv.id,
      invoiceNumber: `${inv.erpSalesId} / #${inv.physicalInvoiceNumber}`,
      jobCardNumber: inv.sourceRefNumber,
      vehicleReg: inv.vehicleReg || 'COUNTER DISPATCH',
      vehicleMake: inv.sourceType,
      vehicleModel: 'Manual Billing',
      customerName: inv.customerName,
      customerPhone: inv.customerPhone || '',
      odometerReading: 0,
      issueDate: todayStr,
      issueTime: new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' }),
      status: 'Cleared for Exit',
      authorizedBy: currentUser.name,
      remarks: `Manual Invoice #${inv.physicalInvoiceNumber} (${inv.erpSalesId})`,
      totalInvoiceAmount: inv.totalAmount,
      paymentStatus: inv.paymentStatus
    };

    const nextManualInvoices = (db.manualInvoices || []).map((m) =>
      m.id === inv.id ? { ...m, gatePassId: newGp.id, gatePassNumber: newGp.passNumber } : m
    );

    updateDb({
      gatePasses: [newGp, ...(db.gatePasses || [])],
      manualInvoices: nextManualInvoices
    });
    setPrintGatePass(newGp);
  };

  // --- CASHIER DAYBOOK VOUCHER HANDLER (CASH IN / CASH OUT + AUTO DOUBLE-ENTRY GL) ---
  const handleAddCashierVoucher = (voucher: CashierVoucher) => {
    const lockCheck = checkPostingAllowed({
      postingDate: (voucher.transactionDate || new Date().toISOString()).slice(0, 10),
      financialAccountId: voucher.financialAccountId,
      voucherLockConfig: db.voucherLockConfig,
      cashierDayCloses: db.cashierDayCloses,
      financialAccounts: db.financialAccounts,
    });
    if (!lockCheck.allowed) return;

    const updatedVouchers = [voucher, ...(db.cashierVouchers || [])];
    const cbJv = buildCashierVoucherJournalEntry(
      voucher,
      (db.journalEntries || []).length,
      db.financialAccounts
    );
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], cbJv);
    const nextFinAccounts = (db.financialAccounts || []).map((fa) =>
      fa.id === voucher.financialAccountId && !fa.hasTransactions
        ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
        : fa
    );

    updateDb({
      cashierVouchers: updatedVouchers,
      financialAccounts: nextFinAccounts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
  };

  // --- UNIFIED FINANCE & ACCOUNTING HANDLERS (CASH/BANK ACCOUNTS, DAY CLOSE, ALLOCATIONS, SUPPLIERS, EXPENSES) ---
  const activeTenantIdKey = activeTenant?.id || activeTenant?.subdomain || 'default-tenant';
  const canManageFinancialAccounts =
    currentUser.role === 'Admin' || Boolean(currentUser.permissions?.canManageFinancialAccounts);
  const canViewBankAccountNumber =
    currentUser.role === 'Admin' || Boolean(currentUser.permissions?.canViewBankAccountNumber);

  const handleSaveFinancialAccount = (
    input: FinancialAccountInput,
    existingId?: string
  ): { success: boolean; error?: string } => {
    if (!canManageFinancialAccounts) {
      return { success: false, error: 'You do not have permission to create or edit Cash/Bank accounts.' };
    }
    try {
      const existingAccounts = db.financialAccounts || [];
      const now = new Date().toISOString();

      if (existingId) {
        const currentAcc = existingAccounts.find((a) => a.id === existingId);
        if (!currentAcc) {
          return { success: false, error: 'Account not found.' };
        }
        const validation = validateFinancialAccountInput(input, existingAccounts, activeTenantIdKey, {
          isEdit: true,
          existingAccount: currentAcc,
        });
        if (!validation.valid) {
          return { success: false, error: validation.error };
        }
        const updatedAcc: FinancialAccount = stampVersionedMutation(
          {
            ...currentAcc,
            displayName: input.displayName.trim(),
            code: input.code.trim().toUpperCase(),
            currencyCode: (input.currencyCode || currentAcc.currencyCode || 'NPR').trim().toUpperCase(),
            ...(currentAcc.accountType === 'bank'
              ? {
                  bankName: input.bankName?.trim(),
                  accountName: input.accountName?.trim(),
                  accountNumber: input.accountNumber?.trim(),
                  bankAccountType: input.bankAccountType,
                }
              : {
                  bankName: undefined,
                  accountName: undefined,
                  accountNumber: undefined,
                  bankAccountType: undefined,
                }),
            updatedAt: now,
          },
          currentUser
        );
        const auditEntry: TenantAuditLogEntry = buildAuditDiffEntry({
          actor: currentUser,
          module: 'Accounting',
          action: 'UPDATE_FINANCIAL_ACCOUNT',
          entityType: 'FinancialAccount',
          entityRef: `${updatedAcc.code} (${updatedAcc.glAccountCode})`,
          before: currentAcc as unknown as Record<string, unknown>,
          after: updatedAcc as unknown as Record<string, unknown>,
          details: `Updated ${updatedAcc.accountType.toUpperCase()} account "${updatedAcc.displayName}".`,
          severity: 'Info',
        });
        updateDb({
          financialAccounts: existingAccounts.map((a) => (a.id === existingId ? updatedAcc : a)),
          tenantAuditLogs: [auditEntry, ...(db.tenantAuditLogs || [])].slice(0, 500),
        });
        return { success: true };
      }

      const { account, glAccounts } = createFinancialAccountWithLedger(
        input,
        existingAccounts,
        db.glAccounts || [],
        activeTenantIdKey,
        currentUser.name
      );
      const auditEntry: TenantAuditLogEntry = {
        id: generateUniqueId('AUD'),
        timestamp: now,
        actorName: currentUser.name,
        actorRole: currentUser.role,
        module: 'Accounting',
        action: 'CREATE_FINANCIAL_ACCOUNT',
        entityType: 'FinancialAccount',
        entityRef: `${account.code} -> GL ${account.glAccountCode}`,
        details: `Created ${account.accountType.toUpperCase()} account "${account.displayName}" linked 1:1 to GL ${account.glAccountCode}.`,
        severity: 'Info',
      };
      updateDb({
        financialAccounts: [...existingAccounts, account],
        glAccounts,
        tenantAuditLogs: [auditEntry, ...(db.tenantAuditLogs || [])].slice(0, 500),
      });
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Unable to save financial account.' };
    }
  };

  const handleToggleFinancialAccountActive = (accountId: string): { success: boolean; error?: string } => {
    if (!canManageFinancialAccounts) {
      return { success: false, error: 'You do not have permission to change account status.' };
    }
    const existingAccounts = db.financialAccounts || [];
    const target = existingAccounts.find((a) => a.id === accountId);
    if (!target) return { success: false, error: 'Account not found.' };

    const nextActive = !target.isActive;
    const now = new Date().toISOString();
    const updatedTarget = stampVersionedMutation(
      { ...target, isActive: nextActive, updatedAt: now },
      currentUser
    );
    const auditEntry: TenantAuditLogEntry = buildAuditDiffEntry({
      actor: currentUser,
      module: 'Accounting',
      action: nextActive ? 'ACTIVATE_FINANCIAL_ACCOUNT' : 'DEACTIVATE_FINANCIAL_ACCOUNT',
      entityType: 'FinancialAccount',
      entityRef: `${target.code} (${target.glAccountCode})`,
      before: target as unknown as Record<string, unknown>,
      after: updatedTarget as unknown as Record<string, unknown>,
      details: `${nextActive ? 'Activated' : 'Deactivated'} ${target.accountType.toUpperCase()} account "${target.displayName}".`,
      severity: 'Warning',
    });
    updateDb({
      financialAccounts: existingAccounts.map((a) => (a.id === accountId ? updatedTarget : a)),
      tenantAuditLogs: [auditEntry, ...(db.tenantAuditLogs || [])].slice(0, 500),
    });
    return { success: true };
  };

  const handleDeleteFinancialAccount = (accountId: string): { success: boolean; error?: string } => {
    if (!canManageFinancialAccounts) {
      return { success: false, error: 'You do not have permission to delete financial accounts.' };
    }
    const existingAccounts = db.financialAccounts || [];
    const target = existingAccounts.find((a) => a.id === accountId);
    if (!target) return { success: false, error: 'Account not found.' };
    const check = canDeleteFinancialAccount(target);
    if (!check.allowed) {
      return { success: false, error: check.reason };
    }
    const now = new Date().toISOString();
    const auditEntry: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: now,
      actorName: currentUser.name,
      actorRole: currentUser.role,
      module: 'Accounting',
      action: 'DELETE_FINANCIAL_ACCOUNT',
      entityType: 'FinancialAccount',
      entityRef: `${target.code} (${target.glAccountCode})`,
      details: `Deleted unused ${target.accountType.toUpperCase()} account "${target.displayName}".`,
      severity: 'Warning',
    };
    updateDb({
      financialAccounts: existingAccounts.filter((a) => a.id !== accountId),
      tenantAuditLogs: [auditEntry, ...(db.tenantAuditLogs || [])].slice(0, 500),
    });
    return { success: true };
  };

  const handleCloseCashierDay = (record: CashierDayCloseRecord): { success: boolean; error?: string } => {
    const existingClosed = (db.cashierDayCloses || []).find(
      (c) =>
        c.status !== 'Open' &&
        c.businessDate.slice(0, 10) === record.businessDate.slice(0, 10) &&
        c.financialAccountId === record.financialAccountId
    );
    if (existingClosed) {
      return { success: false, error: `Cashier Day Book for ${record.businessDate} is already closed for this Cash account.` };
    }

    let posted = { journalEntries: db.journalEntries || [], glAccounts: db.glAccounts || [], posted: false };
    let varianceJournalEntryId: string | undefined;

    if (Math.abs(record.variance) >= 0.01) {
      const varianceJv = buildCashierVarianceJournalEntry(
        record,
        db.financialAccounts || [],
        (db.journalEntries || []).length
      );
      posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], varianceJv);
      varianceJournalEntryId = varianceJv?.id;
    }

    const finalRecord: CashierDayCloseRecord = {
      ...record,
      tenantId: activeTenantIdKey,
      varianceJournalEntryId,
    };

    const nextFinAccounts = (db.financialAccounts || []).map((fa) =>
      fa.id === record.financialAccountId && !fa.hasTransactions
        ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
        : fa
    );

    const auditEntry: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: new Date().toISOString(),
      actorName: currentUser.name,
      actorRole: currentUser.role,
      module: 'Accounting',
      action: 'CLOSE_CASHIER_DAY',
      entityType: 'CashierDayCloseRecord',
      entityRef: `${record.businessDate} / ${record.financialAccountName}`,
      details: `Closed Cashier Day Book (${record.financialAccountName}) for ${record.businessDate}. Expected Rs. ${record.expectedClosingBalance.toFixed(2)}, Physical Rs. ${record.actualClosingBalance.toFixed(2)}, Variance Rs. ${record.variance.toFixed(2)}.`,
      severity: Math.abs(record.variance) >= 0.01 ? 'Warning' : 'Info',
    };

    updateDb({
      cashierDayCloses: [finalRecord, ...(db.cashierDayCloses || [])],
      financialAccounts: nextFinAccounts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
      tenantAuditLogs: [auditEntry, ...(db.tenantAuditLogs || [])].slice(0, 500),
    });
    return { success: true };
  };

  const handleSaveSupplier = (supplier: SupplierRecord) => {
    const existing = db.suppliers || [];
    const next = existing.some((s) => s.id === supplier.id)
      ? existing.map((s) => (s.id === supplier.id ? supplier : s))
      : [supplier, ...existing];
    updateDb({ suppliers: next });
  };

  const handleAllocatePayment = (params: {
    direction: 'customer' | 'supplier';
    paymentId: string;
    targetDocType: 'manual_invoice' | 'ird_invoice' | 'purchase_bill' | 'credit_expense';
    targetDocId: string;
    targetDocNumber: string;
    allocatedAmount: number;
  }): { success: boolean; error?: string } => {
    try {
      const existingAllocations = db.paymentAllocations || [];
      let partyId = '';
      let partyName = '';
      let paymentPartyId = '';
      let paymentAmount = 0;
      let targetDocPartyId = '';
      let targetDocTotal = 0;

      if (params.direction === 'customer') {
        const payment = (db.manualSalesPayments || []).find((p) => p.id === params.paymentId);
        if (!payment) return { success: false, error: 'Customer payment receipt not found.' };
        paymentPartyId = payment.customerId || payment.customerName;
        paymentAmount = payment.amount;
        partyId = paymentPartyId;
        partyName = payment.customerName;

        if (params.targetDocType === 'manual_invoice') {
          const doc = (db.manualInvoices || []).find((m) => m.id === params.targetDocId);
          if (!doc) return { success: false, error: 'Manual invoice not found.' };
          targetDocPartyId = doc.customerId || doc.customerName;
          targetDocTotal = doc.totalAmount;
        } else {
          const doc = (db.invoices || []).find((i) => i.id === params.targetDocId);
          if (!doc) return { success: false, error: 'Tax invoice not found.' };
          targetDocPartyId = doc.customerId || doc.customerName;
          targetDocTotal = doc.grandTotal;
        }
      } else {
        const payment = (db.supplierPayments || []).find((p) => p.id === params.paymentId);
        if (!payment) return { success: false, error: 'Supplier payment not found.' };
        paymentPartyId = payment.supplierId || payment.supplierName;
        paymentAmount = payment.amount;
        partyId = paymentPartyId;
        partyName = payment.supplierName;

        if (params.targetDocType === 'purchase_bill') {
          const po = (db.purchaseOrders || []).find((p) => p.id === params.targetDocId);
          if (!po) return { success: false, error: 'Purchase bill not found.' };
          targetDocPartyId = po.supplierId || po.supplierName;
          targetDocTotal = po.totalAmount;
        } else {
          const exp = (db.expenses || []).find((e) => e.id === params.targetDocId);
          if (!exp) return { success: false, error: 'Credit expense not found.' };
          targetDocPartyId = exp.supplierId || exp.supplierName || '';
          targetDocTotal = exp.totalAmount;
        }
      }

      // Pure sub-ledger match — posts ZERO GL entries!
      const { allocation, auditEntry } = validateAndCreateAllocation(
        {
          tenantId: activeTenantIdKey,
          direction: params.direction,
          partyId,
          partyName,
          paymentId: params.paymentId,
          paymentPartyId,
          paymentAmount,
          targetDocType: params.targetDocType,
          targetDocId: params.targetDocId,
          targetDocNumber: params.targetDocNumber,
          targetDocPartyId,
          targetDocTotal,
          allocatedAmount: params.allocatedAmount,
          allocatedBy: currentUser.name,
        },
        existingAllocations
      );

      const nextAllocations = [allocation, ...existingAllocations];
      const nextPatch: Partial<AppDatabase> = {
        paymentAllocations: nextAllocations,
        tenantAuditLogs: [auditEntry, ...(db.tenantAuditLogs || [])].slice(0, 500),
      };

      if (params.targetDocType === 'manual_invoice') {
        nextPatch.manualInvoices = (db.manualInvoices || []).map((m) => {
          if (m.id !== params.targetDocId) return m;
          const out = computeDocumentOutstanding(m.totalAmount, nextAllocations, m.id);
          const { paymentStatus } = derivePaymentStatus(m.totalAmount, out, m.dueDate);
          return { ...m, paidAmount: round2(m.totalAmount - out), balanceDue: out, paymentStatus };
        });
      } else if (params.targetDocType === 'ird_invoice') {
        nextPatch.invoices = (db.invoices || []).map((i) => {
          if (i.id !== params.targetDocId) return i;
          const out = computeDocumentOutstanding(i.grandTotal, nextAllocations, i.id);
          const { paymentStatus } = derivePaymentStatus(i.grandTotal, out, i.dueDate);
          const paid = round2(i.grandTotal - out);
          return { ...i, paidAmount: paid, amountPaid: paid, balanceDue: out, status: paymentStatus, paymentStatus };
        });
      } else if (params.targetDocType === 'purchase_bill') {
        nextPatch.purchaseOrders = (db.purchaseOrders || []).map((po) => {
          if (po.id !== params.targetDocId) return po;
          const out = computeDocumentOutstanding(po.totalAmount, nextAllocations, po.id);
          const { paymentStatus } = derivePaymentStatus(po.totalAmount, out, po.dueDate);
          return { ...po, paidAmount: round2(po.totalAmount - out), balanceDue: out, paymentStatus };
        });
      } else if (params.targetDocType === 'credit_expense') {
        nextPatch.expenses = (db.expenses || []).map((exp) => {
          if (exp.id !== params.targetDocId) return exp;
          const out = computeDocumentOutstanding(exp.totalAmount, nextAllocations, exp.id);
          const { paymentStatus } = derivePaymentStatus(exp.totalAmount, out, exp.dueDate);
          return { ...exp, paidAmount: round2(exp.totalAmount - out), balanceDue: out, paymentStatus };
        });
      }

      updateDb(nextPatch);
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Allocation failed.' };
    }
  };

  const handleReverseAllocation = (
    allocationId: string,
    reason: string
  ): { success: boolean; error?: string } => {
    try {
      const { allocations, reversed, auditEntry } = reversePaymentAllocation(
        allocationId,
        db.paymentAllocations || [],
        currentUser.name,
        reason
      );

      const nextPatch: Partial<AppDatabase> = {
        paymentAllocations: allocations,
        tenantAuditLogs: [auditEntry, ...(db.tenantAuditLogs || [])].slice(0, 500),
      };

      if (reversed.targetDocType === 'manual_invoice') {
        nextPatch.manualInvoices = (db.manualInvoices || []).map((m) => {
          if (m.id !== reversed.targetDocId) return m;
          const out = computeDocumentOutstanding(m.totalAmount, allocations, m.id);
          const { paymentStatus } = derivePaymentStatus(m.totalAmount, out, m.dueDate);
          return { ...m, paidAmount: round2(m.totalAmount - out), balanceDue: out, paymentStatus };
        });
      } else if (reversed.targetDocType === 'ird_invoice') {
        nextPatch.invoices = (db.invoices || []).map((i) => {
          if (i.id !== reversed.targetDocId) return i;
          const out = computeDocumentOutstanding(i.grandTotal, allocations, i.id);
          const { paymentStatus } = derivePaymentStatus(i.grandTotal, out, i.dueDate);
          const paid = round2(i.grandTotal - out);
          return { ...i, paidAmount: paid, amountPaid: paid, balanceDue: out, status: paymentStatus, paymentStatus };
        });
      } else if (reversed.targetDocType === 'purchase_bill') {
        nextPatch.purchaseOrders = (db.purchaseOrders || []).map((po) => {
          if (po.id !== reversed.targetDocId) return po;
          const out = computeDocumentOutstanding(po.totalAmount, allocations, po.id);
          const { paymentStatus } = derivePaymentStatus(po.totalAmount, out, po.dueDate);
          return { ...po, paidAmount: round2(po.totalAmount - out), balanceDue: out, paymentStatus };
        });
      } else if (reversed.targetDocType === 'credit_expense') {
        nextPatch.expenses = (db.expenses || []).map((exp) => {
          if (exp.id !== reversed.targetDocId) return exp;
          const out = computeDocumentOutstanding(exp.totalAmount, allocations, exp.id);
          const { paymentStatus } = derivePaymentStatus(exp.totalAmount, out, exp.dueDate);
          return { ...exp, paidAmount: round2(exp.totalAmount - out), balanceDue: out, paymentStatus };
        });
      }

      updateDb(nextPatch);
      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Failed to reverse allocation.' };
    }
  };

  const handleRecordSupplierPayment = (
    payment: SupplierPaymentRecord,
    autoAllocateOldest = false
  ): { success: boolean; error?: string } => {
    const lockCheck = checkPostingAllowed({
      postingDate: payment.date,
      financialAccountId: payment.financialAccountId,
      voucherLockConfig: db.voucherLockConfig,
      cashierDayCloses: db.cashierDayCloses,
      financialAccounts: db.financialAccounts,
    });
    if (!lockCheck.allowed) {
      return { success: false, error: lockCheck.reason };
    }

    const spJv = buildSupplierPaymentJournalEntry(
      payment,
      (db.journalEntries || []).length,
      db.financialAccounts
    );
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], spJv);
    let nextAllocations = db.paymentAllocations || [];
    let nextAuditLogs = db.tenantAuditLogs || [];
    let nextPOs = db.purchaseOrders || [];
    let nextExpenses = db.expenses || [];

    if (autoAllocateOldest) {
      const supKey = (payment.supplierId || payment.supplierName).trim().toLowerCase();
      const openDocs = [
        ...nextPOs
          .filter(
            (po) =>
              po.status === 'Received' &&
              (po.supplierId || po.supplierName).trim().toLowerCase() === supKey
          )
          .map((po) => ({
            targetDocId: po.id,
            targetDocNumber: po.poNumber,
            targetDocType: 'purchase_bill' as const,
            dueDate: po.dueDate || po.date,
            outstandingAmount: computeDocumentOutstanding(po.totalAmount, nextAllocations, po.id),
            partyId: po.supplierId || po.supplierName,
            totalAmount: po.totalAmount,
          })),
        ...nextExpenses
          .filter(
            (exp) =>
              exp.paymentMode === 'Credit' &&
              (exp.supplierId || exp.supplierName || '').trim().toLowerCase() === supKey
          )
          .map((exp) => ({
            targetDocId: exp.id,
            targetDocNumber: exp.expenseNumber,
            targetDocType: 'credit_expense' as const,
            dueDate: exp.dueDate || exp.date,
            outstandingAmount: computeDocumentOutstanding(exp.totalAmount, nextAllocations, exp.id),
            partyId: exp.supplierId || exp.supplierName || '',
            totalAmount: exp.totalAmount,
          })),
      ].filter((d) => d.outstandingAmount > 0.01);

      const suggestions = suggestOldestDueFirstAllocations(payment.amount, openDocs);
      for (const s of suggestions) {
        const meta = openDocs.find((d) => d.targetDocId === s.targetDocId);
        if (!meta) continue;
        try {
          const { allocation, auditEntry } = validateAndCreateAllocation(
            {
              tenantId: activeTenantIdKey,
              direction: 'supplier',
              partyId: payment.supplierId || payment.supplierName,
              partyName: payment.supplierName,
              paymentId: payment.id,
              paymentPartyId: payment.supplierId || payment.supplierName,
              paymentAmount: payment.amount,
              targetDocType: s.targetDocType,
              targetDocId: s.targetDocId,
              targetDocNumber: s.targetDocNumber,
              targetDocPartyId: meta.partyId,
              targetDocTotal: meta.totalAmount,
              allocatedAmount: s.suggestedAmount,
              allocatedBy: currentUser.name,
            },
            nextAllocations
          );
          nextAllocations = [allocation, ...nextAllocations];
          nextAuditLogs = [auditEntry, ...nextAuditLogs].slice(0, 500);
        } catch {
          // Skip invalid suggestion safely
        }
      }

      nextPOs = nextPOs.map((po) => {
        const out = computeDocumentOutstanding(po.totalAmount, nextAllocations, po.id);
        const { paymentStatus } = derivePaymentStatus(po.totalAmount, out, po.dueDate);
        return { ...po, paidAmount: round2(po.totalAmount - out), balanceDue: out, paymentStatus };
      });
      nextExpenses = nextExpenses.map((exp) => {
        if (exp.paymentMode !== 'Credit') return exp;
        const out = computeDocumentOutstanding(exp.totalAmount, nextAllocations, exp.id);
        const { paymentStatus } = derivePaymentStatus(exp.totalAmount, out, exp.dueDate);
        return { ...exp, paidAmount: round2(exp.totalAmount - out), balanceDue: out, paymentStatus };
      });
    }

    const nextFinAccounts = (db.financialAccounts || []).map((fa) =>
      fa.id === payment.financialAccountId && !fa.hasTransactions
        ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
        : fa
    );

    updateDb({
      supplierPayments: [payment, ...(db.supplierPayments || [])],
      paymentAllocations: nextAllocations,
      purchaseOrders: nextPOs,
      expenses: nextExpenses,
      tenantAuditLogs: nextAuditLogs,
      financialAccounts: nextFinAccounts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
    return { success: true };
  };

  const handleRecordSupplierRefund = (
    refund: SupplierPaymentRecord
  ): { success: boolean; error?: string } => {
    const lockCheck = checkPostingAllowed({
      postingDate: refund.date,
      financialAccountId: refund.financialAccountId,
      voucherLockConfig: db.voucherLockConfig,
      cashierDayCloses: db.cashierDayCloses,
      financialAccounts: db.financialAccounts,
    });
    if (!lockCheck.allowed) {
      return { success: false, error: lockCheck.reason };
    }

    const refundJv = buildSupplierRefundJournalEntry(
      refund,
      (db.journalEntries || []).length,
      db.financialAccounts
    );
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], refundJv);
    const nextFinAccounts = (db.financialAccounts || []).map((fa) =>
      fa.id === refund.financialAccountId && !fa.hasTransactions
        ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
        : fa
    );

    updateDb({
      supplierPayments: [{ ...refund, isRefund: true }, ...(db.supplierPayments || [])],
      financialAccounts: nextFinAccounts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
    return { success: true };
  };

  const handleAddExpense = (expense: ExpenseRecord): { success: boolean; error?: string } => {
    const lockCheck = checkPostingAllowed({
      postingDate: expense.date,
      financialAccountId: expense.paymentMode === 'Paid' ? expense.financialAccountId : undefined,
      voucherLockConfig: db.voucherLockConfig,
      cashierDayCloses: db.cashierDayCloses,
      financialAccounts: db.financialAccounts,
    });
    if (!lockCheck.allowed) {
      return { success: false, error: lockCheck.reason };
    }

    const expJv = buildExpenseJournalEntry(
      expense,
      (db.journalEntries || []).length,
      db.financialAccounts
    );
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], expJv);
    const nextFinAccounts = (db.financialAccounts || []).map((fa) =>
      expense.paymentMode === 'Paid' && expense.financialAccountId && fa.id === expense.financialAccountId && !fa.hasTransactions
        ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
        : fa
    );

    updateDb({
      expenses: [expense, ...(db.expenses || [])],
      financialAccounts: nextFinAccounts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
    return { success: true };
  };

  const handleRecordCustomerRefund = (params: {
    customerId?: string;
    customerName: string;
    date: string;
    amount: number;
    financialAccountId: string;
    reason?: string;
  }): { success: boolean; error?: string } => {
    const lockCheck = checkPostingAllowed({
      postingDate: params.date,
      financialAccountId: params.financialAccountId,
      voucherLockConfig: db.voucherLockConfig,
      cashierDayCloses: db.cashierDayCloses,
      financialAccounts: db.financialAccounts,
    });
    if (!lockCheck.allowed) {
      return { success: false, error: lockCheck.reason };
    }

    const finAcc = (db.financialAccounts || []).find((a) => a.id === params.financialAccountId);
    const refundId = generateUniqueId('CRF');
    const refundNumber = `CRF-${Date.now().toString().slice(-6)}`;
    const refundJv = buildCustomerRefundJournalEntry(
      {
        id: refundId,
        refundNumber,
        date: params.date,
        customerName: params.customerName,
        amount: params.amount,
        financialAccountId: params.financialAccountId,
        reason: params.reason,
      },
      (db.journalEntries || []).length,
      db.financialAccounts
    );
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], refundJv);
    const refundReceipt: SalesPaymentReceipt = {
      id: refundId,
      receiptNumber: refundNumber,
      manualInvoiceId: '',
      erpSalesId: refundNumber,
      customerId: params.customerId,
      customerName: params.customerName,
      date: params.date,
      amount: round2(params.amount),
      method: finAcc?.accountType === 'cash' ? 'Cash' : 'Bank',
      financialAccountId: params.financialAccountId,
      isRefund: true,
      notes: params.reason || 'Customer advance refund',
      recordedBy: currentUser.name,
      createdAt: new Date().toISOString(),
    };
    const nextFinAccounts = (db.financialAccounts || []).map((fa) =>
      fa.id === params.financialAccountId && !fa.hasTransactions
        ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
        : fa
    );

    updateDb({
      manualSalesPayments: [refundReceipt, ...(db.manualSalesPayments || [])],
      financialAccounts: nextFinAccounts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
    return { success: true };
  };

  // --- FIXED ASSETS & INCOME TAX ACT SCHEDULE 2 (ANNEX 5) HANDLERS ---
  const handleAddFixedAsset = (asset: FixedAsset) => {
    const recognitionJv = buildFixedAssetRecognitionJournalEntry(
      asset,
      (db.journalEntries || []).length,
      db.financialAccounts || [],
      currentUser.name
    );
    const posted = postJournalEntryIdempotent(
      db.journalEntries || [],
      db.glAccounts || [],
      recognitionJv
    );
    const nextFinAccounts = (db.financialAccounts || []).map((fa) =>
      asset.purchaseFinancialAccountId &&
      fa.id === asset.purchaseFinancialAccountId &&
      !fa.hasTransactions
        ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
        : fa
    );
    updateDb({
      fixedAssets: [asset, ...(db.fixedAssets || [])],
      financialAccounts: nextFinAccounts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
  };

  const handleDisposeFixedAsset = (
    assetId: string,
    disposal: {
      status: 'sold' | 'scrapped';
      disposalDateBs: string;
      disposalDateAd: string;
      saleProceeds: number;
      disposalNote?: string;
    }
  ) => {
    const nowIso = new Date().toISOString();
    const targetAsset = (db.fixedAssets || []).find((a) => a.id === assetId);
    const updatedAssets = (db.fixedAssets || []).map((a) =>
      a.id === assetId
        ? {
            ...a,
            status: disposal.status,
            disposalDateBs: disposal.disposalDateBs,
            disposalDateAd: disposal.disposalDateAd,
            saleProceeds: disposal.saleProceeds,
            disposalNote: disposal.disposalNote,
            updatedAt: nowIso,
          }
        : a
    );
    let nextJournalEntries = db.journalEntries || [];
    let nextGlAccounts = db.glAccounts || [];
    if (targetAsset) {
      const fyNorm = normalizeFiscalYear3(db.profile.fiscalYear || '2083/084');
      const schedule = computeBookDepreciationForYear([targetAsset], fyNorm);
      const bookValAtDisposal =
        schedule.rows[0]?.bookValueAtStart ??
        Math.max(0, round2((targetAsset.costWithoutVat || 0) - (targetAsset.priorDepreciation || 0)));
      const { journalEntry } = buildAssetDisposalGainLossJournalEntry(
        targetAsset,
        disposal.disposalDateAd,
        disposal.saleProceeds,
        bookValAtDisposal,
        undefined,
        db.financialAccounts || [],
        nextJournalEntries.length,
        currentUser.name
      );
      if (journalEntry) {
        const posted = postJournalEntryIdempotent(nextJournalEntries, nextGlAccounts, journalEntry);
        nextJournalEntries = posted.journalEntries;
        nextGlAccounts = posted.glAccounts;
      }
    }
    updateDb({
      fixedAssets: updatedAssets,
      journalEntries: nextJournalEntries,
      glAccounts: nextGlAccounts,
    });
  };

  const handleSetTaxPoolOpening = (
    fiscalYear: string,
    pool: FixedAssetTaxPool,
    openingWdv: number
  ) => {
    const fyNorm = normalizeFiscalYear3(fiscalYear);
    const existing = db.fixedAssetTaxPoolOpenings || [];
    const nextRecord: FixedAssetTaxPoolOpening = {
      fiscalYear: fyNorm,
      pool,
      openingWdv: round2(Math.max(0, openingWdv)),
      setFromReturn: true,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser.name,
    };
    const filtered = existing.filter(
      (o) => !(normalizeFiscalYear3(o.fiscalYear) === fyNorm && o.pool === pool)
    );
    updateDb({ fixedAssetTaxPoolOpenings: [nextRecord, ...filtered] });
  };

  const handleResetTaxPoolOpening = (fiscalYear: string, pool: FixedAssetTaxPool) => {
    const fyNorm = normalizeFiscalYear3(fiscalYear);
    const filtered = (db.fixedAssetTaxPoolOpenings || []).filter(
      (o) => !(normalizeFiscalYear3(o.fiscalYear) === fyNorm && o.pool === pool)
    );
    updateDb({ fixedAssetTaxPoolOpenings: filtered });
  };

  const handleDeleteFixedAsset = (assetId: string) => {
    const target = (db.fixedAssets || []).find((a) => a.id === assetId);
    const audit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: new Date().toISOString(),
      actorName: currentUser?.name || 'Admin',
      actorRole: currentUser?.role || 'Admin',
      module: 'Fixed Assets',
      action: 'ARCHIVE_FIXED_ASSET',
      entityType: 'FixedAsset',
      entityRef: target?.name || assetId,
      details: `Removed fixed asset register entry "${target?.name || assetId}" (Cost NPR ${(target?.cost || 0).toLocaleString('en-IN')}).`,
      severity: 'Warning',
    };
    updateDb({
      fixedAssets: (db.fixedAssets || []).filter((a) => a.id !== assetId),
      tenantAuditLogs: [audit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
  };

  const handlePostAnnualDepreciation = (
    fiscalYear: string
  ): { success: boolean; message: string } => {
    const fyNorm = normalizeFiscalYear3(fiscalYear);
    const alreadyPosted = (db.postedDepreciationRuns || []).find(
      (r) => normalizeFiscalYear3(r.fiscalYear) === fyNorm
    );
    if (alreadyPosted) {
      return {
        success: false,
        message: `Book depreciation for ${fyNorm} was already posted (${alreadyPosted.journalEntryNumber}).`,
      };
    }

    const schedule = computeBookDepreciationForYear(db.fixedAssets || [], fyNorm);
    if (schedule.totalDepreciation <= 0) {
      return {
        success: false,
        message: `No depreciation amount to post for fiscal year ${fyNorm}.`,
      };
    }

    const depJv = buildAnnualDepreciationJournalEntry(
      schedule,
      (db.journalEntries || []).length,
      currentUser.name
    );
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], depJv);
    if (!posted.posted || !depJv) {
      return {
        success: false,
        message: `Depreciation entry for ${fyNorm} already exists in the General Ledger.`,
      };
    }

    const runRecord: PostedDepreciationRun = {
      id: generateUniqueId('DEPRUN'),
      fiscalYear: fyNorm,
      postingDateAd: schedule.bounds.endAd,
      postingDateBs: schedule.bounds.endBs,
      totalDepreciation: schedule.totalDepreciation,
      assetCount: schedule.rows.length,
      journalEntryId: depJv.id,
      journalEntryNumber: depJv.entryNumber,
      postedBy: currentUser.name,
      postedAt: new Date().toISOString(),
    };

    updateDb({
      postedDepreciationRuns: [runRecord, ...(db.postedDepreciationRuns || [])],
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
    return {
      success: true,
      message: `Posted ${depJv.entryNumber} dated ${schedule.bounds.endBs} BS (Dr 6070 Depreciation Expense / Cr 1510 Accumulated Depreciation).`,
    };
  };

  const handleUndoAnnualDepreciation = (
    fiscalYear: string
  ): { success: boolean; message: string } => {
    const fyNorm = normalizeFiscalYear3(fiscalYear);
    const existingRun = (db.postedDepreciationRuns || []).find(
      (r) => normalizeFiscalYear3(r.fiscalYear) === fyNorm
    );
    if (!existingRun) {
      return {
        success: false,
        message: `No posted depreciation run found for FY ${fyNorm}.`,
      };
    }
    const revJv = buildUndoDepreciationJournalEntry(
      fyNorm,
      existingRun.totalDepreciation,
      existingRun.postingDateAd,
      (db.journalEntries || []).length,
      currentUser.name
    );
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], revJv);
    const audit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: new Date().toISOString(),
      actorName: currentUser.name,
      actorRole: currentUser.role,
      module: 'Fixed Assets',
      action: 'UNDO_DEPRECIATION_RUN',
      entityType: 'PostedDepreciationRun',
      entityRef: existingRun.journalEntryNumber || fyNorm,
      details: `Reversed FY ${fyNorm} book depreciation (NPR ${existingRun.totalDepreciation.toLocaleString('en-IN')}) via ${revJv?.entryNumber || 'reversing JV'}.`,
      severity: 'Warning',
    };
    updateDb({
      postedDepreciationRuns: (db.postedDepreciationRuns || []).filter((r) => r.id !== existingRun.id),
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
      tenantAuditLogs: [audit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
    return {
      success: true,
      message: `Reversed FY ${fyNorm} depreciation via ${revJv?.entryNumber || 'reversing JV'}. You may re-run depreciation whenever ready.`,
    };
  };

  // --- LOANS, EMI SCHEDULE, TDS & YEAR-END INTEREST HANDLERS ---
  const handleAddLoan = (loan: LoanAccount) => {
    const disbJv = buildLoanDisbursementJournalEntry(
      loan,
      (db.journalEntries || []).length,
      db.financialAccounts || [],
      currentUser.name
    );
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], disbJv);
    const stampedLoan: LoanAccount = {
      ...loan,
      disbursementJournalNumber: disbJv?.entryNumber,
    };
    const nextFinAccounts = (db.financialAccounts || []).map((fa) =>
      loan.receivedFinancialAccountId &&
      fa.id === loan.receivedFinancialAccountId &&
      !fa.hasTransactions
        ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
        : fa
    );
    updateDb({
      loans: [stampedLoan, ...(db.loans || [])],
      financialAccounts: nextFinAccounts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
  };

  const handleRecordLoanInstallmentPayment = (
    loanId: string,
    installmentNumber: number,
    payment: {
      paidDateBs: string;
      paidDateAd: string;
      financialAccountId?: string;
      paymentReference?: string;
    }
  ): { success: boolean; message: string } => {
    const targetLoan = (db.loans || []).find((l) => l.id === loanId);
    if (!targetLoan) {
      return { success: false, message: 'Loan record not found.' };
    }
    const targetInst = (targetLoan.schedule || []).find(
      (i) => i.installmentNumber === installmentNumber
    );
    if (!targetInst) {
      return { success: false, message: 'Instalment not found.' };
    }
    if (targetInst.status === 'Paid') {
      return { success: false, message: `EMI #${installmentNumber} is already recorded as Paid.` };
    }

    const emiJv = buildLoanInstallmentPaymentJournalEntry(
      targetLoan,
      targetInst,
      payment.paidDateAd,
      payment.financialAccountId,
      db.financialAccounts || [],
      (db.journalEntries || []).length,
      currentUser.name
    );
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], emiJv);

    const updatedLoans = (db.loans || []).map((l) => {
      if (l.id !== loanId) return l;
      const nextSchedule = l.schedule.map((inst) =>
        inst.installmentNumber === installmentNumber
          ? {
              ...inst,
              status: 'Paid' as const,
              paidDateBs: payment.paidDateBs,
              paidDateAd: payment.paidDateAd,
              paidFinancialAccountId: payment.financialAccountId,
              paymentReference: payment.paymentReference,
              journalEntryNumber: emiJv?.entryNumber,
            }
          : inst
      );
      const allPaid = nextSchedule.every((inst) => inst.status === 'Paid');
      return {
        ...l,
        schedule: nextSchedule,
        status: allPaid ? ('Closed' as const) : ('Active' as const),
        updatedAt: new Date().toISOString(),
      };
    });

    const nextFinAccounts = (db.financialAccounts || []).map((fa) =>
      payment.financialAccountId && fa.id === payment.financialAccountId && !fa.hasTransactions
        ? { ...fa, hasTransactions: true, updatedAt: new Date().toISOString() }
        : fa
    );

    updateDb({
      loans: updatedLoans,
      financialAccounts: nextFinAccounts,
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
    return {
      success: true,
      message: `Recorded EMI #${installmentNumber} payment for ${targetLoan.lenderName}${emiJv ? ` (${emiJv.entryNumber})` : ''}.`,
    };
  };

  const handlePostLoanYearEndInterest = (
    fiscalYear: string
  ): { success: boolean; message: string } => {
    const fyNorm = normalizeFiscalYear3(fiscalYear);
    const alreadyPosted = (db.postedLoanInterestRuns || []).find(
      (r) => normalizeFiscalYear3(r.fiscalYear) === fyNorm
    );
    if (alreadyPosted) {
      return {
        success: false,
        message: `Year-end loan interest for ${fyNorm} was already posted (${alreadyPosted.journalEntryNumber}).`,
      };
    }

    const summary = computeYearEndLoanInterest(db.loans || [], fyNorm);
    if (summary.totalAccruedInterest <= 0) {
      return {
        success: false,
        message: `No accrued loan interest to post for ${fyNorm}.`,
      };
    }

    const intJv = buildLoanYearEndInterestJournalEntry(
      summary,
      (db.journalEntries || []).length,
      currentUser.name
    );
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], intJv);
    if (!posted.posted || !intJv) {
      return {
        success: false,
        message: `Year-end interest entry for ${fyNorm} already exists in the General Ledger.`,
      };
    }

    const runRecord: PostedLoanInterestRun = {
      id: generateUniqueId('LINTRUN'),
      fiscalYear: fyNorm,
      postingDateAd: summary.endAd,
      postingDateBs: summary.endBs,
      totalAccruedInterest: summary.totalAccruedInterest,
      totalTds: summary.totalTds,
      loanCount: summary.rows.length,
      journalEntryId: intJv.id,
      journalEntryNumber: intJv.entryNumber,
      postedBy: currentUser.name,
      postedAt: new Date().toISOString(),
    };

    updateDb({
      postedLoanInterestRuns: [runRecord, ...(db.postedLoanInterestRuns || [])],
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
    return {
      success: true,
      message: `Posted ${intJv.entryNumber} dated ${summary.endBs} BS for accrued loan interest.`,
    };
  };

  const handleDeleteLoan = (loanId: string) => {
    const target = (db.loans || []).find((l) => l.id === loanId);
    const audit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: new Date().toISOString(),
      actorName: currentUser?.name || 'Admin',
      actorRole: currentUser?.role || 'Admin',
      module: 'Loans',
      action: 'REMOVE_LOAN_RECORD',
      entityType: 'LoanAccount',
      entityRef: target?.lenderName || loanId,
      details: `Removed loan record "${target?.lenderName || loanId}" (Principal NPR ${(target?.loanAmount || 0).toLocaleString('en-IN')}).`,
      severity: 'Warning',
    };
    updateDb({
      loans: (db.loans || []).filter((l) => l.id !== loanId),
      tenantAuditLogs: [audit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
  };

  const handleApplyLoanRateChange = (
    loanId: string,
    newRatePct: number,
    effectiveDateBs: string,
    effectiveDateAd: string,
    note?: string
  ): { success: boolean; message: string } => {
    const target = (db.loans || []).find((l) => l.id === loanId);
    if (!target) return { success: false, message: 'Loan not found.' };
    const updated = applyLoanRateChange(target, newRatePct, effectiveDateBs, effectiveDateAd, note);
    const audit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: new Date().toISOString(),
      actorName: currentUser.name,
      actorRole: currentUser.role,
      module: 'Loans',
      action: 'LOAN_RATE_CHANGE',
      entityType: 'LoanAccount',
      entityRef: target.loanNumber || target.lenderName,
      details: `Updated interest rate on ${target.lenderName} from ${target.interestRateAnnualPct}% to ${newRatePct}% effective ${effectiveDateBs} BS.`,
      severity: 'Info',
    };
    updateDb({
      loans: (db.loans || []).map((l) => (l.id === loanId ? updated : l)),
      tenantAuditLogs: [audit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
    return {
      success: true,
      message: `Updated ${target.lenderName} interest rate to ${newRatePct}% and rebuilt remaining schedule.`,
    };
  };

  const handleApplyLoanExtraRepayment = (
    loanId: string,
    amount: number,
    dateBs: string,
    dateAd: string,
    financialAccountId?: string,
    note?: string
  ): { success: boolean; message: string } => {
    const target = (db.loans || []).find((l) => l.id === loanId);
    if (!target) return { success: false, message: 'Loan not found.' };
    const { updatedLoan, journalEntry } = applyLoanExtraRepayment(
      target,
      amount,
      dateBs,
      dateAd,
      financialAccountId,
      db.financialAccounts || [],
      (db.journalEntries || []).length,
      currentUser.name,
      note
    );
    const posted = postJournalEntryIdempotent(
      db.journalEntries || [],
      db.glAccounts || [],
      journalEntry
    );
    updateDb({
      loans: (db.loans || []).map((l) => (l.id === loanId ? updatedLoan : l)),
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
    return {
      success: true,
      message: `Recorded extra principal repayment of NPR ${amount.toLocaleString('en-IN')} on ${target.lenderName}${journalEntry ? ` (${journalEntry.entryNumber})` : ''}.`,
    };
  };

  // --- DRAFT BILLS & PAN BILLS HANDLERS ---
  const handleSaveDraftInvoice = (draft: DraftInvoice) => {
    const existing = db.draftInvoices || [];
    const next = existing.some((d) => d.id === draft.id)
      ? existing.map((d) => (d.id === draft.id ? draft : d))
      : [draft, ...existing];
    updateDb({ draftInvoices: next });
  };

  const handleDeleteDraftInvoice = (draftId: string) => {
    updateDb({ draftInvoices: (db.draftInvoices || []).filter((d) => d.id !== draftId) });
  };

  const handleIssueDraftInvoice = (draft: DraftInvoice): { ok: boolean; message: string } => {
    const issueDateAd = new Date().toISOString().slice(0, 10);
    const lockedPeriod = isDateInLockedVatPeriod(issueDateAd, db.vatPeriodFilings || []);
    if (lockedPeriod) {
      return {
        ok: false,
        message: `VAT period ${lockedPeriod.bsMonthKey} is locked as filed. Unlock it in Year-End & NFRS Audit before issuing bills in this period.`,
      };
    }
    const isPanBill = draft.billCategory === 'PAN';
    const computedItems = draft.items.map((it) => {
      const lineSub = round2(it.quantity * it.unitPrice);
      const exciseAmt =
        it.exciseMode === 'percent' && it.exciseRate
          ? round2((lineSub * it.exciseRate) / 100)
          : it.exciseMode === 'per_unit' && it.exciseRate
            ? round2(it.quantity * it.exciseRate)
            : 0;
      const taxableAmt = round2(lineSub + exciseAmt);
      const vatRate = isPanBill ? 0 : 13;
      const vatAmt = isPanBill ? 0 : round2(taxableAmt * 0.13);
      return {
        id: it.id,
        itemType: 'Part' as const,
        description: it.description,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        exciseAmount: exciseAmt,
        taxableAmount: taxableAmt,
        vatRate,
        vatAmount: vatAmt,
        totalAmount: round2(taxableAmt + vatAmt),
        batchNumber: it.batchNumber,
        expiryDate: it.expiryDate,
        serialNumbers: it.serialNumbers,
      };
    });
    const rawSubTotal = round2(computedItems.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
    const discountAmt =
      draft.discountType === 'percent'
        ? round2((rawSubTotal * (draft.discountValue || 0)) / 100)
        : round2(Math.min(rawSubTotal, draft.discountValue || 0));
    const exciseTotal = round2(computedItems.reduce((s, i) => s + (i.exciseAmount || 0), 0));
    const taxableTotal = round2(Math.max(0, rawSubTotal - discountAmt + exciseTotal));
    const vatTotal = isPanBill ? 0 : round2(taxableTotal * 0.13);
    const grandTotal = round2(taxableTotal + vatTotal);
    const isPaid = !String(draft.paymentMethod || '').toLowerCase().includes('credit');

    const inv: Invoice = {
      id: generateUniqueId('INV'),
      invoiceNumber: 'PENDING',
      jobCardId: '',
      jobCardNumber: '',
      fiscalYear: db.profile.fiscalYear || '2083/084',
      date: issueDateAd,
      bsDate: toNepalBsDate(issueDateAd),
      createdAt: new Date().toISOString(),
      customerId: draft.customerId || 'WALK-IN',
      customerName: draft.customerName,
      customerPhone: draft.customerPhone || '',
      customerPan: draft.customerPan,
      vehicleReg: draft.vehicleReg || 'COUNTER',
      vehicleModel: 'Direct Counter Sale',
      type: isPanBill ? 'PAN Bill' : 'Tax Invoice',
      billCategory: isPanBill ? 'PAN' : 'VAT',
      items: computedItems,
      subTotal: rawSubTotal,
      taxableAmount: taxableTotal,
      totalTaxableAmount: isPanBill ? 0 : taxableTotal,
      totalNonTaxableAmount: isPanBill ? taxableTotal : 0,
      exciseAmount: exciseTotal,
      vatRate: isPanBill ? 0 : 13,
      vatAmount: vatTotal,
      totalVatAmount: vatTotal,
      totalDiscount: discountAmt,
      discountTotal: discountAmt,
      grandTotal,
      paidAmount: isPaid ? grandTotal : 0,
      amountPaid: isPaid ? grandTotal : 0,
      balanceDue: isPaid ? 0 : grandTotal,
      status: isPaid ? 'Paid' : 'Unpaid',
      paymentStatus: isPaid ? 'Paid' : 'Unpaid',
      paymentMethod: draft.paymentMethod,
      payments: isPaid
        ? [
            {
              id: generateUniqueId('PAY'),
              method: draft.paymentMethod,
              amount: grandTotal,
              date: new Date().toISOString(),
              referenceNumber: 'COUNTER-SETTLED',
            },
          ]
        : [],
      isLocked: true,
    };
    handleCreateInvoice(inv);
    updateDb({
      draftInvoices: (db.draftInvoices || []).filter((d) => d.id !== draft.id),
    });
    return {
      ok: true,
      message: `Issued ${isPanBill ? 'PAN Bill (0% Non-VAT)' : 'IRD 13% VAT Tax Invoice'} for ${draft.customerName}.`,
    };
  };

  // --- PAYROLL & SALARY TDS HANDLERS ---
  const handleSavePayrollEmployee = (emp: PayrollEmployee) => {
    const existing = db.payrollEmployees || [];
    const next = existing.some((e) => e.id === emp.id)
      ? existing.map((e) => (e.id === emp.id ? emp : e))
      : [emp, ...existing];
    updateDb({ payrollEmployees: next });
  };

  const handlePostPayrollRun = (run: PayrollRun, paymentAccountId?: string) => {
    const jv = buildPayrollRunJournalEntry(
      run,
      (db.journalEntries || []).length,
      db.financialAccounts || [],
      paymentAccountId,
      currentUser.name
    );
    const posted = jv
      ? postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], jv)
      : { journalEntries: db.journalEntries || [], glAccounts: db.glAccounts || [] };
    const salaryTdsEntries = buildSalaryTdsLedgerEntries(run, currentUser.name);
    const stampedRun: PayrollRun = {
      ...run,
      journalEntryId: jv?.id,
      journalEntryNumber: jv?.entryNumber,
      tdsPushedToLedger: true,
    };
    const audit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: new Date().toISOString(),
      actorName: currentUser.name,
      actorRole: currentUser.role,
      module: 'Payroll',
      action: 'POST_PAYROLL_RUN',
      entityType: 'PayrollRun',
      entityRef: run.bsMonthKey,
      details: `Posted payroll run for ${run.bsMonthLabel} (${run.lines.length} staff, Net NPR ${run.totalNetPay.toLocaleString('en-IN')}, Salary TDS/SST NPR ${(run.totalTds + run.totalSst).toLocaleString('en-IN')}).`,
      severity: 'Info',
    };
    updateDb({
      payrollRuns: [stampedRun, ...(db.payrollRuns || [])],
      tdsEntries: [...salaryTdsEntries, ...(db.tdsEntries || [])],
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
      tenantAuditLogs: [audit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
  };

  const handleSavePayrollTaxSlabs = (slabs: PayrollTaxSlab[]) => {
    updateDb({ payrollTaxSlabs: slabs });
  };

  // --- TDS, EXCISE & ADVANCE INCOME TAX HANDLERS ---
  const handleSaveTdsRates = (rates: TdsRateConfig[]) => {
    updateDb({ tdsRates: rates });
  };

  const handleAddTdsEntry = (entry: TdsLedgerEntry) => {
    updateDb({ tdsEntries: [entry, ...(db.tdsEntries || [])] });
  };

  const handleRecordTdsDeposit = (voucher: TdsDepositVoucher, entryIds: string[]) => {
    const jv = buildTdsDepositJournalEntry(voucher, db.financialAccounts || [], currentUser.name);
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], jv);
    const stampedVoucher: TdsDepositVoucher = {
      ...voucher,
      journalEntryId: jv.id,
      journalEntryNumber: jv.entryNumber,
    };
    const idSet = new Set(entryIds);
    const updatedEntries = (db.tdsEntries || []).map((e) =>
      idSet.has(e.id)
        ? {
            ...e,
            status: 'Deposited' as const,
            depositVoucherId: voucher.id,
            depositDateBs: voucher.depositDateBs,
          }
        : e
    );
    updateDb({
      tdsEntries: updatedEntries,
      tdsDeposits: [stampedVoucher, ...(db.tdsDeposits || [])],
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
  };

  const handleSaveExciseRates = (rates: ExciseRateConfig[]) => {
    updateDb({ exciseRates: rates });
  };

  const handleAddExciseEntry = (entry: ExciseLedgerEntry) => {
    // Flag filed month as modified after filing if an entry is added to an already-filed BS month
    const nowIso = new Date().toISOString();
    const nextFilings = (db.exciseFilings || []).map((f) =>
      f.bsMonthKey === entry.bsMonthKey
        ? { ...f, lastModifiedAfterFiling: true, modifiedAfterFilingAt: nowIso }
        : f
    );
    updateDb({
      exciseEntries: [entry, ...(db.exciseEntries || [])],
      exciseFilings: nextFilings,
    });
  };

  const handleMarkExciseFiled = (filing: ExciseReturnFiling) => {
    const existing = db.exciseFilings || [];
    const next = existing.some((f) => f.bsMonthKey === filing.bsMonthKey)
      ? existing.map((f) => (f.bsMonthKey === filing.bsMonthKey ? filing : f))
      : [filing, ...existing];
    updateDb({ exciseFilings: next });
  };

  const handleRecordAdvanceTax = (inst: AdvanceTaxInstallment) => {
    const jv = buildAdvanceTaxJournalEntry(inst, db.financialAccounts || [], currentUser.name);
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], jv);
    const stamped: AdvanceTaxInstallment = {
      ...inst,
      journalEntryId: jv.id,
      journalEntryNumber: jv.entryNumber,
    };
    updateDb({
      advanceTaxInstallments: [stamped, ...(db.advanceTaxInstallments || [])],
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
  };

  const handleAddCustomerTdsCredit = (credit: CustomerTdsCredit) => {
    updateDb({ customerTdsCredits: [credit, ...(db.customerTdsCredits || [])] });
  };

  // --- MANUFACTURING, BATCHES, SERIALS & BARCODES HANDLERS ---
  const handleSaveBom = (bom: BillOfMaterial) => {
    const existing = db.boms || [];
    const next = existing.some((b) => b.id === bom.id)
      ? existing.map((b) => (b.id === bom.id ? bom : b))
      : [bom, ...existing];
    updateDb({ boms: next });
  };

  const handleExecuteProductionRun = (
    run: ProductionRun,
    consumedBatchPicks: { batchId: string; qty: number }[],
    outputBatch?: StockBatch
  ) => {
    const pickMap = new Map<string, number>();
    consumedBatchPicks.forEach((p) => {
      pickMap.set(p.batchId, (pickMap.get(p.batchId) || 0) + p.qty);
    });
    const nextBatches: StockBatch[] = (db.stockBatches || []).map((b) => {
      const deducted = pickMap.get(b.id) || 0;
      if (deducted <= 0) return b;
      const rem = round2(Math.max(0, b.remainingQty - deducted));
      return {
        ...b,
        remainingQty: rem,
        status: rem <= 0 ? ('Depleted' as const) : b.status,
      };
    });
    if (outputBatch) {
      nextBatches.unshift(outputBatch);
    }

    const rawConsumption = new Map<string, number>();
    run.materialsConsumed.forEach((m) => {
      rawConsumption.set(m.partId, (rawConsumption.get(m.partId) || 0) + m.quantityUsed);
    });
    const nextParts = (db.parts || []).map((p) => {
      let nextQty = p.currentStock;
      let nextCost = p.costPrice;
      const used = rawConsumption.get(p.id) || 0;
      if (used > 0) {
        nextQty = Math.max(0, round2(nextQty - used));
      }
      if (p.id === run.finishedPartId) {
        nextQty = round2(nextQty + run.quantityProduced);
        if (run.unitFinishedCost > 0) nextCost = run.unitFinishedCost;
      }
      return nextQty !== p.currentStock || nextCost !== p.costPrice
        ? { ...p, currentStock: nextQty, costPrice: nextCost }
        : p;
    });

    const jv = buildProductionRunJournalEntry(run, currentUser.name);
    const posted = postJournalEntryIdempotent(db.journalEntries || [], db.glAccounts || [], jv);
    const stampedRun: ProductionRun = {
      ...run,
      journalEntryId: jv.id,
      journalEntryNumber: jv.entryNumber,
    };

    updateDb({
      parts: nextParts,
      stockBatches: nextBatches,
      productionRuns: [stampedRun, ...(db.productionRuns || [])],
      journalEntries: posted.journalEntries,
      glAccounts: posted.glAccounts,
    });
  };

  const handleSaveBatch = (batch: StockBatch) => {
    const existing = db.stockBatches || [];
    const next = existing.some((b) => b.id === batch.id)
      ? existing.map((b) => (b.id === batch.id ? batch : b))
      : [batch, ...existing];
    updateDb({ stockBatches: next });
  };

  const handleUpdateBatch = (batch: StockBatch) => {
    updateDb({
      stockBatches: (db.stockBatches || []).map((b) => (b.id === batch.id ? batch : b)),
    });
  };

  const handleSaveSerialUnit = (unit: SerialUnitRecord) => {
    const existing = db.serialUnits || [];
    const next = existing.some((s) => s.id === unit.id)
      ? existing.map((s) => (s.id === unit.id ? unit : s))
      : [unit, ...existing];
    updateDb({ serialUnits: next });
  };

  const handleBulkUpdatePartTracking = (
    updates: Array<{
      partId: string;
      trackingMode: 'quantity' | 'batch_expiry' | 'serial_imei';
      warrantyMonths?: number;
      barcode?: string;
    }>
  ) => {
    const byId = new Map(updates.map((u) => [u.partId, u]));
    const nextParts = (db.parts || []).map((p) => {
      const upd = byId.get(p.id);
      if (!upd) return p;
      return {
        ...p,
        trackingMode: upd.trackingMode,
        ...(upd.warrantyMonths !== undefined ? { defaultWarrantyMonths: upd.warrantyMonths } : {}),
        ...(upd.barcode ? { barcode: upd.barcode } : {}),
      };
    });
    updateDb({ parts: nextParts });
  };

  // --- YEAR-END FILING, VAT PERIOD LOCKS, OPENING BALANCES & NFRS AUDIT HANDLERS ---
  const handleSaveVatPeriodFiling = (filing: VatPeriodFiling) => {
    const existing = db.vatPeriodFilings || [];
    const next = existing.some((f) => f.bsMonthKey === filing.bsMonthKey)
      ? existing.map((f) => (f.bsMonthKey === filing.bsMonthKey ? filing : f))
      : [filing, ...existing];
    updateDb({ vatPeriodFilings: next });
  };

  const handleToggleVatPeriodLock = (bsMonthKey: string, isLocked: boolean) => {
    const existing = db.vatPeriodFilings || [];
    const found = existing.find((f) => f.bsMonthKey === bsMonthKey);
    const nowIso = new Date().toISOString();
    const updatedFiling: VatPeriodFiling = found
      ? { ...found, isLocked, lockedAt: isLocked ? nowIso : undefined, lockedBy: isLocked ? currentUser.name : undefined }
      : {
          id: generateUniqueId('VATF'),
          fiscalYear: db.profile.fiscalYear || '2083/084',
          bsMonthKey,
          bsMonthLabel: bsMonthKey,
          filedOutputVat: 0,
          filedInputVat: 0,
          filedNetPayable: 0,
          isLocked,
          lockedAt: isLocked ? nowIso : undefined,
          lockedBy: isLocked ? currentUser.name : undefined,
        };
    const next = found
      ? existing.map((f) => (f.bsMonthKey === bsMonthKey ? updatedFiling : f))
      : [updatedFiling, ...existing];
    const audit: TenantAuditLogEntry = {
      id: generateUniqueId('AUD'),
      timestamp: nowIso,
      actorName: currentUser.name,
      actorRole: currentUser.role,
      module: 'Year-End & VAT',
      action: isLocked ? 'LOCK_VAT_PERIOD' : 'UNLOCK_VAT_PERIOD',
      entityType: 'VatPeriodFiling',
      entityRef: bsMonthKey,
      details: `${isLocked ? 'Locked' : 'Unlocked'} BS VAT period ${bsMonthKey}.`,
      severity: isLocked ? 'Info' : 'Warning',
    };
    updateDb({
      vatPeriodFilings: next,
      tenantAuditLogs: [audit, ...(db.tenantAuditLogs || [])].slice(0, 5000),
    });
  };

  const handlePostJournalEntries = (entries: GLJournalEntry[]) => {
    let nextEntries = db.journalEntries || [];
    let nextGl = db.glAccounts || [];
    entries.forEach((jv) => {
      const posted = postJournalEntryIdempotent(nextEntries, nextGl, jv);
      nextEntries = posted.journalEntries;
      nextGl = posted.glAccounts;
    });
    updateDb({ journalEntries: nextEntries, glAccounts: nextGl });
  };

  const handleSaveOpeningBalances = (
    state: OpeningBalancesState,
    journalEntry?: GLJournalEntry | null
  ) => {
    let nextEntries = db.journalEntries || [];
    let nextGl = db.glAccounts || [];
    if (journalEntry) {
      const posted = postJournalEntryIdempotent(nextEntries, nextGl, journalEntry);
      nextEntries = posted.journalEntries;
      nextGl = posted.glAccounts;
    }
    updateDb({
      openingBalances: state,
      journalEntries: nextEntries,
      glAccounts: nextGl,
    });
  };

  const handleSaveAuditReportConfig = (config: AuditReportConfig) => {
    updateDb({ auditReportConfig: config });
  };

  // --- DOCUMENTS VAULT & AUTO-BACKUPS HANDLERS ---
  const handleAddDocument = (docItem: DocumentAttachment) => {
    updateDb({ documents: [docItem, ...(db.documents || [])] });
  };

  const handleUpdateDocument = (docItem: DocumentAttachment) => {
    updateDb({
      documents: (db.documents || []).map((d) => (d.id === docItem.id ? docItem : d)),
    });
  };

  const handleCreateManualBackup = () => {
    const nowIso = new Date().toISOString();
    const jsonPayload = storage.exportBackupJson();
    const totalRecords =
      (db.invoices || []).length +
      (db.purchaseOrders || []).length +
      (db.journalEntries || []).length +
      (db.customers || []).length +
      (db.parts || []).length;
    const snap: AutoBackupSnapshot = {
      id: generateUniqueId('BKP'),
      backupDate: nowIso.slice(0, 10),
      createdAt: nowIso,
      trigger: 'Manual',
      recordCount: totalRecords,
      documentCount: (db.documents || []).length,
      sizeBytes: jsonPayload.length,
      notes: `Manual snapshot by ${currentUser.name}`,
    };
    updateDb({
      autoBackupSnapshots: [snap, ...(db.autoBackupSnapshots || [])].slice(0, 30),
    });
  };

  const handleExportFullBackupJson = () => {
    const jsonPayload = storage.exportBackupJson();
    const blob = new Blob([jsonPayload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `AutoCraftPro_FullBackup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportFullBackupJson = (rawJson: string): { ok: boolean; message: string } => {
    const ok = storage.importBackupJson(rawJson);
    if (!ok) {
      return {
        ok: false,
        message: 'Invalid backup file. Please select a valid AutoCraft Pro JSON backup.',
      };
    }
    const restored = storage.getDatabase();
    setDb(restored);
    return {
      ok: true,
      message: `Restored backup (${(restored.invoices || []).length} invoices, ${(restored.journalEntries || []).length} JVs, ${(restored.documents || []).length} vault documents).`,
    };
  };

  // --- INVOICE DESIGNER (60 LAYOUTS) HANDLER ---
  const handleSaveBillingTemplateConfig = (config: BillingTemplateConfig) => {
    updateDb({ billingTemplateConfig: config });
  };

  // Automatic silent daily local backup snapshot (Your Data, Your Computer)
  useEffect(() => {
    if (surfaceMode !== 'tenant_workspace') return;
    const todayStr = new Date().toISOString().slice(0, 10);
    const existingSnaps = db.autoBackupSnapshots || [];
    const hasTodayAuto = existingSnaps.some(
      (s) => s.trigger === 'Auto Daily' && (s.backupDate || (s.createdAt || '').slice(0, 10)) === todayStr
    );
    if (!hasTodayAuto) {
      const jsonSize = storage.exportBackupJson().length;
      const totalRecords =
        (db.invoices || []).length +
        (db.purchaseOrders || []).length +
        (db.journalEntries || []).length +
        (db.customers || []).length +
        (db.parts || []).length;
      const autoSnap: AutoBackupSnapshot = {
        id: generateUniqueId('BKP-AUTO'),
        backupDate: todayStr,
        createdAt: new Date().toISOString(),
        trigger: 'Auto Daily',
        recordCount: totalRecords,
        documentCount: (db.documents || []).length,
        sizeBytes: jsonSize,
        notes: 'Automatic daily local snapshot',
      };
      updateDb({
        autoBackupSnapshots: [autoSnap, ...existingSnaps].slice(0, 30),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaceMode]);

  // --- CUSTOMER HANDLERS ---
  const handleAddCustomer = (customer: Customer) => {
    const liveDb = storage.getDatabase();
    const existing = liveDb.customers || [];
    const normalizedCustomer: Customer = customer.customerUid
      ? customer
      : { ...customer, customerUid: generatePassengerUid(existing) };
    const updated = existing.some((c) => c.id === normalizedCustomer.id)
      ? existing.map((c) => (c.id === normalizedCustomer.id ? normalizedCustomer : c))
      : [normalizedCustomer, ...existing];
    updateDb({ customers: updated });
  };

  const handleUpdateCustomer = (customer: Customer) => {
    const liveDb = storage.getDatabase();
    const existing = liveDb.customers || [];
    const prevCustomer = existing.find((c) => c.id === customer.id);
    const normalizedCustomer = stampVersionedMutation(ensureCustomerUid(customer), currentUser);
    const updated = existing.some((c) => c.id === normalizedCustomer.id)
      ? existing.map((c) => (c.id === normalizedCustomer.id ? normalizedCustomer : c))
      : [normalizedCustomer, ...existing];
    const custAudit = buildAuditDiffEntry({
      actor: currentUser,
      module: 'Customer Garages',
      action: 'UPDATE_CUSTOMER',
      entityType: 'Customer',
      entityRef: normalizedCustomer.customerUid || normalizedCustomer.name,
      before: prevCustomer as unknown as Record<string, unknown>,
      after: normalizedCustomer as unknown as Record<string, unknown>,
    });
    updateDb({
      customers: updated,
      tenantAuditLogs: [custAudit, ...(liveDb.tenantAuditLogs || [])].slice(0, 500),
    });
  };

  // --- WARRANTY HANDLERS ---
  const handleAddWarrantyRecord = (record: WarrantyRecord) => {
    const updated = [record, ...(db.warrantyRecords || [])];
    updateDb({ warrantyRecords: updated });
  };

  const handleAddWarrantyClaim = (claim: WarrantyClaim) => {
    const updated = [claim, ...(db.warrantyClaims || [])];
    updateDb({ warrantyClaims: updated });
  };

  const handleUpdateWarrantyClaim = (claim: WarrantyClaim) => {
    const updated = (db.warrantyClaims || []).map(w => w.id === claim.id ? claim : w);
    updateDb({ warrantyClaims: updated });
  };

  // --- ADMIN MASTER DATA HANDLERS ---
  const handleUpdateProfile = (profile: WorkshopProfile) => {
    updateDb({ profile });
    const targetTenant = activeTenantRef.current || activeTenant;
    if (targetTenant) {
      const targetSub = targetTenant.subdomain;
      const updatedTenant: TenantRecord = {
        ...targetTenant,
        companyName: profile.name || targetTenant.companyName,
        panVatNumber: profile.panVatNumber || targetTenant.panVatNumber,
        city: profile.city || targetTenant.city,
        address: profile.address || targetTenant.address,
        contactNumber: profile.contactNumber || targetTenant.contactNumber,
        fiscalYear: profile.fiscalYear || targetTenant.fiscalYear,
        updatedAt: new Date().toISOString(),
      };
      activeTenantRef.current = updatedTenant;
      setActiveTenant(updatedTenant);
      setAllTenants((prev) => prev.map((t) => (t.subdomain === targetSub ? updatedTenant : t)));
      void apiClient
        .syncTenantProfileMetadata(targetSub, {
          companyName: updatedTenant.companyName,
          panVatNumber: updatedTenant.panVatNumber,
          city: updatedTenant.city,
          address: updatedTenant.address,
          contactNumber: updatedTenant.contactNumber,
          fiscalYear: updatedTenant.fiscalYear,
        })
        .catch(() => {});
    }
  };

  const handleUpdateUsers = (users: UserAccount[]) => {
    if (currentUser?.role !== 'Admin') return;
    const updatedCurrent = users.find((u) => u.id === currentUser.id) || currentUser;
    updateDb({ users, currentUser: updatedCurrent });
  };

  const handleUpdateTechnicians = (technicians: Technician[]) => {
    updateDb({ technicians });
  };

  const handleUpdateServicePriceList = (servicePriceList: ServicePriceItem[]) => {
    updateDb({ servicePriceList });
  };

  const handleUpdateBays = (bays: BayArea[]) => {
    updateDb({ bays });
  };

  // --- CLOUD SYNC & RESTORE ---
  const handleSyncCloud = async () => {
    const effectiveOwnerUid = activeWorkspaceOwnerUid || firebaseUser?.uid;
    if (firebaseUser?.uid && firebaseUser.emailVerified && effectiveOwnerUid) {
      const syncRes = await firestoreSync.syncDatabaseDiff(
        effectiveOwnerUid,
        storage.getDatabase(),
        {
          allowDeletes: true,
          forceAll: true,
          isAdmin: isDeveloperSessionRef.current,
          actor: { name: currentUser.name, role: currentUser.role },
        }
      );
      storage.saveDatabase({
        lastCloudSync: syncRes.timestamp,
        isCloudSynced: true,
      });
      setDb(storage.getDatabase());
      if (syncRes.conflicts && syncRes.conflicts.length > 0) {
        handleConcurrencyConflicts(syncRes.conflicts);
      }
      return { success: true, timestamp: syncRes.timestamp };
    }
    const res = await storage.syncCloud();
    setDb(storage.getDatabase());
    return res;
  };

  const handleResetDemo = () => {
    const effectiveOwnerUid = activeWorkspaceOwnerUid || firebaseUser?.uid;
    storage.resetToDemo();
    if (firebaseUser) {
      storage.bindAuthenticatedUser(firebaseUser.email, firebaseUser.displayName);
      const next = storage.getDatabase();
      setDb(next);
      if (firebaseUser.emailVerified && effectiveOwnerUid) {
        scheduleCloudSync(effectiveOwnerUid, true);
      }
    } else if (isDemoMode) {
      const t = activeTenantRef.current;
      storage.bindAuthenticatedUser(
        t?.adminEmail || `demo@${APP_ROOT_DOMAIN}`,
        t ? `${t.companyName} Admin` : 'Workshop Admin'
      );
      const next = storage.getDatabase();
      if (t) {
        saveDemoTenantWorkspaceSnapshot(t.subdomain, next);
      }
      setDb(next);
    } else {
      setDb(storage.getDatabase());
    }
  };

  const handleImportBackup = (json: string) => {
    const effectiveOwnerUid = activeWorkspaceOwnerUid || firebaseUser?.uid;
    const ok = storage.importBackupJson(json);
    if (ok) {
      if (firebaseUser) {
        storage.bindAuthenticatedUser(firebaseUser.email, firebaseUser.displayName);
        if (firebaseUser.emailVerified && effectiveOwnerUid) {
          scheduleCloudSync(effectiveOwnerUid, true);
        }
      }
      setDb(storage.getDatabase());
    }
    return ok;
  };

  if (!authReady || isCloudHydrating) {
    return (
      <div className="min-h-screen bg-[#F8F9FB] flex items-center justify-center p-6 font-sans text-[#111827]">
        <div className="bg-[#FFFFFF] rounded-2xl shadow-[0_1px_2px_rgba(16,24,40,0.04)] border border-[#E8EBF0] px-8 py-7 max-w-sm w-full text-center space-y-4">
          <div className="flex justify-center">
            <BrandLogo size="lg" />
          </div>
          <p className="text-xs text-[#6B7280]">
            {isCloudHydrating ? 'Loading your workshop workspace...' : 'Verifying session...'}
          </p>
          <Loader2 className="w-5 h-5 animate-spin text-[#2450e6] mx-auto" />
        </div>
      </div>
    );
  }

  // Surface 1: Full-Fledged Public Website (autocraftpro.net)
  if (surfaceMode === 'public_site') {
    return (
      <PublicWebsite
        onOpenWorkspaceLogin={(hint) => {
          setAuthError(null);
          setWorkspaceCompanyHint(hint || '');
          syncBrowserPortalPath('/workspace', hint ? { company: hint } : undefined, true);
          setSurfaceMode('workspace_login');
        }}
        onOpenDeveloperLogin={() => {
          setAuthError(null);
          syncBrowserPortalPath('/developer', undefined, true);
          setSurfaceMode('developer_login');
        }}
      />
    );
  }

  // Surface 2 & 3 Login Pages: Strictly Separated Workspace Login vs Developer Login
  if (surfaceMode === 'workspace_login' || surfaceMode === 'developer_login') {
    return (
      <AuthScreen
        mode={surfaceMode === 'workspace_login' ? 'workspace' : 'developer'}
        authError={authError}
        initialCompanyHint={workspaceCompanyHint}
        onBackToWebsite={() => {
          setAuthError(null);
          syncBrowserPortalPath('/', undefined, true);
          setSurfaceMode('public_site');
        }}
        onSwitchMode={(nextMode) => {
          setAuthError(null);
          syncBrowserPortalPath(nextMode === 'workspace' ? '/workspace' : '/developer', undefined, true);
          setSurfaceMode(nextMode === 'workspace' ? 'workspace_login' : 'developer_login');
        }}
        onWorkspaceSignIn={handleWorkspaceSignIn}
        onDeveloperEmailSignIn={handleDeveloperEmailSignIn}
        onDeveloperGoogleSignIn={handleDeveloperGoogleSignIn}
        onRequestPasswordReset={handleRequestPasswordReset}
        onResendVerification={handleResendVerification}
        onEnterWorkspaceDemo={handleEnterWorkspaceDemo}
        onEnterDeveloperDemo={handleEnterDeveloperDemo}
      />
    );
  }

  // Surface 2 (Authenticated): Standalone Developer Portal (Completely Separate from Workshop Workspace)
  if (surfaceMode === 'developer_portal') {
    return (
      <DeveloperConsole
        developerEmail={developerIdentity.email}
        developerName={developerIdentity.name}
        isDemoMode={isDemoMode}
        tenants={allTenants}
        onTenantsChange={setAllTenants}
        onOpenTenantSignIn={handleOpenTenantSignInFromDevPortal}
        onGoToPublicWebsite={handleLogout}
        onLogout={handleLogout}
      />
    );
  }

  const activeSubTabLabel = (() => {
    const normalizedTab: TabType = activeTab === 'admin' ? 'admin_settings' : activeTab;
    const list = MODULE_SUBTABS[normalizedTab];
    if (!list || list.length === 0) return undefined;
    const currentId = activeSubTabs[normalizedTab] || list[0]?.id;
    const match = list.find((s) => s.id === currentId) || list[0];
    if (normalizedTab === 'sales_billing' && match?.id === 'manual_invoices' && isIrdMode) {
      return 'Sales Invoices (IRD)';
    }
    return match?.label;
  })();

  const effectiveLockOwnerUid = activeWorkspaceOwnerUid || firebaseUser?.uid || null;
  const isCloudLockEnabled = Boolean(
    firebaseUser?.uid && firebaseUser.emailVerified && effectiveLockOwnerUid
  );
  const canTakeOverLocks =
    currentUser.role === 'Admin' || Boolean(currentUser.permissions?.canEditMasters);

  const handleLockTakeoverAudit = (
    recordType: LockableRecordType,
    recordLabel: string,
    previousHolder: RecordEditLock
  ) => {
    const takeoverEntry = buildAuditDiffEntry({
      actor: currentUser,
      module: 'Concurrency Guard',
      action: 'LOCK_TAKEOVER',
      entityType: recordType,
      entityRef: recordLabel,
      details: `${currentUser.name} (${currentUser.role}) took over edit lock on "${recordLabel}" previously held by ${previousHolder.lockedByName} (${previousHolder.lockedByRole}).`,
      severity: 'Warning',
    });
    updateDb({
      tenantAuditLogs: [takeoverEntry, ...(storage.getDatabase().tenantAuditLogs || [])].slice(0, 500),
    });
  };

  // Surface 3 (Authenticated): Isolated Tenant Workshop Workspace (<company>.autocraftpro.net)
  return (
    <ConcurrencyProvider
      value={{
        ownerUid: effectiveLockOwnerUid,
        isCloudLockEnabled,
        currentUser,
        canTakeOverLocks,
        onLockTakeoverAudit: handleLockTakeoverAudit,
      }}
    >
      <div className="min-h-screen bg-[#F8F9FB] text-[#111827] font-sans">
      {/* Fixed Responsive Left Sidebar (Pure Tenant Workshop ERP — Zero Developer Controls) */}
      <Navigation
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          setIsMobileNavOpen(false);
        }}
        activeSubTabs={activeSubTabs}
        onSelectSubTab={handleSelectSidebarSubTab}
        userRole={currentUser.role}
        activeTenant={activeTenant}
        badges={{
          lowStockCount,
          activeJobCardsCount,
          unpaidInvoicesCount,
          pendingWarrantyCount,
          supportAlertsCount
        }}
        profile={db.profile}
        currentUser={currentUser}
        onLogout={handleLogout}
        isMobileOpen={isMobileNavOpen}
        onCloseMobile={() => setIsMobileNavOpen(false)}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed((prev) => !prev)}
        isCloudSynced={db.isCloudSynced}
        onOpenCloudModal={() => setIsCloudModalOpen(true)}
      />

      {/* Main Content Area (Offset on desktop screens by fixed left sidebar) */}
      <div
        id="app-main-shell"
        className={`${
          isSidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-64 xl:pl-[264px]'
        } flex flex-col min-h-screen min-w-0 w-full transition-[padding] duration-200 ease-in-out`}
      >
        {/* Top Universal Navbar with Contextual Breadcrumbs & Clean Utility Bar */}
        <Navbar
          profile={db.profile}
          activeTenant={activeTenant}
          currentUser={currentUser}
          users={db.users}
          readyNotifications={db.readyNotifications || []}
          onMarkNotificationsRead={handleMarkNotificationsRead}
          onSwitchUser={handleSwitchUser}
          onLogout={handleLogout}
          isCloudSynced={db.isCloudSynced}
          lastSyncTime={db.lastCloudSync}
          onOpenCloudModal={() => setIsCloudModalOpen(true)}
          onOpenShortcuts={() => setIsShortcutsModalOpen(true)}
          onToggleMobileMenu={() => setIsMobileNavOpen(!isMobileNavOpen)}
          isMobileMenuOpen={isMobileNavOpen}
          activeTab={activeTab}
          activeSubTabLabel={activeSubTabLabel}
          onNewIntake={() => {
            setActiveTab('jobcards');
            setQuickIntakeTrigger(Date.now());
          }}
        />

        {/* Mobile Horizontal Sub-Tab Bar (App-Like Quick Section Switching) */}
        {(() => {
          const normalizedTab: TabType = activeTab === 'admin' ? 'admin_settings' : activeTab;
          const mobileSubTabs = MODULE_SUBTABS[normalizedTab];
          if (
            !mobileSubTabs ||
            mobileSubTabs.length <= 1 ||
            normalizedTab === 'fixed_assets' ||
            normalizedTab === 'loans'
          ) {
            return null;
          }
          const activeId = activeSubTabs[normalizedTab] || mobileSubTabs[0]?.id;
          return (
            <div className="lg:hidden bg-white border-b border-[#ECEEF2] px-3 overflow-x-auto no-scrollbar print:hidden">
              <div className="flex items-center gap-1.5 py-2">
                {mobileSubTabs.map((sub) => {
                  const resolvedId =
                    normalizedTab === 'sales_billing' && sub.id === 'manual_invoices' && isIrdMode
                      ? 'tax_invoices'
                      : sub.id;
                  const resolvedLabel =
                    normalizedTab === 'sales_billing' && sub.id === 'manual_invoices' && isIrdMode
                      ? 'Sales Invoices (IRD)'
                      : sub.label;
                  const isActiveSub = activeId === resolvedId || activeId === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => handleSelectSidebarSubTab(normalizedTab, resolvedId)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                        isActiveSub
                          ? 'bg-[#EEF2FF] text-[#2450e6] border border-[#C7D2FE]'
                          : 'bg-[#F8F9FB] text-[#4B5563] border border-transparent'
                      }`}
                    >
                      {resolvedLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* View Routing */}
        <main className="flex-1 min-w-0 w-full max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-5 pb-24 lg:pb-12 overflow-x-clip">
          {syncWarningBanner && (
            <div className="mb-4 px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="font-semibold">Cloud Sync Notice (Running in Cached Local Mode)</p>
                <p className="text-[#B91C1C] leading-relaxed">
                  Cloud database free daily quota has been reached. Your local changes remain cached on this device until quota resets at midnight Pacific Time.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={getFirebaseUpgradeLink()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center px-3 py-1.5 rounded-lg bg-white border border-[#FECACA] text-[#2450e6] hover:bg-[#EEF2FF] font-semibold whitespace-nowrap transition-colors"
                >
                  Open Firebase Console
                </a>
                <button
                  type="button"
                  onClick={() => setSyncWarningBanner(null)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#FECACA] text-[#991B1B] hover:bg-white/60 font-medium cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          {/* TAB 1: Workshop Dashboard */}
          {activeTab === 'dashboard' && (
            <WorkshopOverview
              jobCards={db.jobCards}
              appointments={db.appointments}
              parts={db.parts}
              invoices={db.invoices}
              manualInvoices={db.manualInvoices || []}
              purchaseOrders={db.purchaseOrders || []}
              expenses={db.expenses || []}
              technicians={db.technicians}
              warrantyClaims={db.warrantyClaims}
              bays={db.bays || []}
              profile={db.profile}
              activeTenant={activeTenant}
              isIrdMode={isIrdMode}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onNavigateSubTab={(tab, sub) => {
                setActiveTab(tab);
                if (sub) handleModuleSubTabChange(tab, sub);
              }}
              onSelectJobCard={(jc) => {
                setPendingOpenJobCardRef({
                  jobCardId: jc.id,
                  jobCardNumber: jc.jobCardNumber,
                  nonce: Date.now(),
                });
                setActiveTab('jobcards');
              }}
              onNewIntake={() => {
                setActiveTab('jobcards');
                setQuickIntakeTrigger(Date.now());
              }}
            />
          )}

          {/* TAB 2: Spares Inventory (ABC/FMS, Barcode, Reorder, OTC, Returns) */}
          {activeTab === 'inventory' && (
            <InventoryManagement
              parts={db.parts || []}
              customers={db.customers || []}
              quotations={db.partsQuotations || []}
              salesOrders={db.partsSalesOrders || []}
              salesReturns={db.partsSalesReturns || []}
              purchaseOrders={db.purchaseOrders || []}
              invoices={db.invoices || []}
              profile={effectiveProfile}
              userRole={currentUser.role}
              onAddPart={handleAddPart}
              onUpdatePart={handleUpdatePart}
              onCreatePurchaseOrder={handleCreatePurchaseOrder}
              onUpdatePurchaseOrder={handleUpdatePurchaseOrder}
              onReceivePurchaseOrder={handleReceivePurchaseOrder}
              onCreateQuotation={handleCreateQuotation}
              onCreateSalesOrder={handleCreateSalesOrder}
              onDispatchOrder={handleDispatchOrder}
              onCreateSalesReturn={handleCreateSalesReturn}
              onViewJobCard={(jobCardNumber, jobCardId) => {
                setPendingOpenJobCardRef({
                  jobCardId,
                  jobCardNumber,
                  nonce: Date.now(),
                });
                setActiveTab('jobcards');
              }}
              onViewInvoice={(inv) => setPrintInvoice(inv)}
              onGenerateOtcInvoice={handleGenerateOtcInvoice}
              isIrdMode={isIrdMode}
              onOpenOtcEstimateBill={handleOpenOtcEstimateBill}
              externalSubTab={activeSubTabs.inventory}
              onSubTabChange={(sub) => handleModuleSubTabChange('inventory', sub)}
            />
          )}

          {/* TAB 3: Job Card Management & Bays (Locked & Immutable) */}
          {activeTab === 'jobcards' && (
            <JobCardManagement
              jobCards={db.jobCards}
              appointments={db.appointments}
              customers={db.customers}
              technicians={db.technicians}
              availableParts={db.parts}
              servicePrices={db.servicePriceBook || db.servicePriceList || []}
              bays={db.bays}
              invoices={db.invoices}
              gatePasses={db.gatePasses || []}
              currentUser={currentUser}
              profile={effectiveProfile}
              onCreateJobCard={handleCreateJobCard}
              onUpdateJobCard={handleUpdateJobCard}
              onUpdatePart={handleUpdatePart}
              onUpdateBay={(bay) => updateDb({ bays: (db.bays || []).map(b => b.id === bay.id ? bay : b) })}
              onCreateAppointment={handleCreateAppointment}
              onConvertToInvoice={handleConvertJobCardToInvoice}
              onAddCustomer={handleAddCustomer}
              onUpdateCustomer={handleUpdateCustomer}
              onViewInvoice={(invoice) => {
                if (isIrdMode) {
                  setActiveTab('billing');
                } else if (hasTenantModule(activeTenant, 'sales_billing')) {
                  setActiveTab('sales_billing');
                }
                setPrintInvoice(invoice);
              }}
              onCreateQuotation={handleCreateQuotation}
              onCreateCreditNote={handleCreateCreditNote}
              onTriggerReadyNotification={handleTriggerReadyNotification}
              isIrdMode={isIrdMode}
              onPrepareEstimateBillAndGatePass={handlePrepareJobCardEstimateAndGatePass}
              openIntakeTrigger={quickIntakeTrigger}
              initialOpenJobCardRef={pendingOpenJobCardRef}
              onConsumeInitialOpenJobCard={() => setPendingOpenJobCardRef(null)}
              externalSubTab={activeSubTabs.jobcards}
              onSubTabChange={(sub) => handleModuleSubTabChange('jobcards', sub)}
            />
          )}

          {/* TAB 4A: Invoicing & IRD Tax (Optional Integration — IRD-Integrated Tenants Only) */}
          {activeTab === 'billing' && isIrdMode && (
            <BillingManagement
              invoices={db.invoices}
              jobCards={db.jobCards}
              customers={db.customers}
              availableParts={db.parts}
              cbmsLogs={db.cbmsLogs || []}
              userRole={currentUser.role}
              gatePasses={db.gatePasses || []}
              profile={effectiveProfile}
              currentUserName={currentUser.name}
              onCreateInvoice={handleCreateInvoice}
              onConvertJobCardToInvoice={handleConvertJobCardToInvoice}
              onUpdateInvoice={handleUpdateInvoice}
              onRecordPayment={handleRecordPayment}
              onCreateCreditNote={handleCreateCreditNote}
              onCancelInvoice={handleCancelInvoice}
              onRecordInvoicePrint={handleRecordInvoicePrint}
              onVerifyAndSyncCbms={handleVerifyAndSyncCbms}
              onViewGatePass={(gp) => setPrintGatePass(gp)}
              externalSubTab={activeSubTabs.billing}
              onSubTabChange={(sub) => handleModuleSubTabChange('billing', sub)}
              templateConfig={db.billingTemplateConfig}
              draftInvoices={db.draftInvoices || []}
              vatPeriodFilings={db.vatPeriodFilings || []}
              onSaveDraftInvoice={handleSaveDraftInvoice}
              onDeleteDraftInvoice={handleDeleteDraftInvoice}
              onIssueDraftInvoice={handleIssueDraftInvoice}
            />
          )}

          {/* TAB 4B: Sales & Billing (Shared Core Module — Available to BOTH Non-IRD and IRD Tenants) */}
          {activeTab === 'sales_billing' && hasTenantModule(activeTenant, 'sales_billing') && (
            <SalesBillingModule
              profile={effectiveProfile}
              currentUser={currentUser}
              isIrdMode={isIrdMode}
              customers={db.customers || []}
              vehicles={(db.customers || []).flatMap((c) => c.vehicles || [])}
              jobCards={db.jobCards || []}
              parts={db.parts || []}
              quotations={db.partsQuotations || []}
              salesOrders={db.partsSalesOrders || []}
              purchaseOrders={db.purchaseOrders || []}
              invoices={db.invoices || []}
              manualInvoices={db.manualInvoices || []}
              paymentReceipts={db.manualSalesPayments || []}
              salesReturns={db.manualSalesReturns || []}
              deliveryChallans={db.deliveryChallans || []}
              purchaseReturns={db.purchaseReturns || []}
              areaAgents={db.areaAgents || []}
              gatePasses={db.gatePasses || []}
              financialAccounts={db.financialAccounts || []}
              paymentAllocations={db.paymentAllocations || []}
              canViewAccountNumber={canViewBankAccountNumber}
              onCreateQuotation={handleCreateQuotation}
              onUpdateQuotation={handleUpdateQuotation}
              onAddManualInvoice={handleAddManualInvoice}
              onUpdateManualInvoice={handleUpdateManualInvoice}
              onDeleteManualInvoice={handleDeleteManualInvoice}
              onRecordPayment={handleRecordManualPayment}
              onRecordCustomerRefund={handleRecordCustomerRefund}
              onAllocateCustomerPayment={(params) =>
                handleAllocatePayment({ ...params, direction: 'customer' })
              }
              onReverseAllocation={handleReverseAllocation}
              onNavigateToIrdBilling={() => setActiveTab('billing')}
              onAddSalesReturn={handleAddManualSalesReturn}
              onAddChallan={handleAddDeliveryChallan}
              onAddPurchaseReturn={handleAddPurchaseReturn}
              onAddAreaAgent={handleAddAreaAgent}
              onPrintEstimateBill={(data) => setPrintEstimateBill(data)}
              onIssueGatePassForManualSale={handleIssueGatePassForManualSale}
              onOpenGatePass={(gp) => setPrintGatePass(gp)}
              externalSubTab={activeSubTabs.sales_billing}
              onSubTabChange={(sub) => handleModuleSubTabChange('sales_billing', sub)}
            />
          )}

          {/* TAB 4C: Purchase Hub (Suppliers, POs, Bills, Returns, Supplier Payments, Expenses & AP Ledger) */}
          {activeTab === 'purchase' &&
            hasTenantModule(activeTenant, 'sales_billing') && (
              <PurchaseModule
                profile={effectiveProfile}
                suppliers={db.suppliers || []}
                purchaseOrders={db.purchaseOrders || []}
                purchaseReturns={db.purchaseReturns || []}
                supplierPayments={db.supplierPayments || []}
                expenses={db.expenses || []}
                financialAccounts={db.financialAccounts || []}
                paymentAllocations={db.paymentAllocations || []}
                glAccounts={db.glAccounts || []}
                parts={db.parts || []}
                currentUserName={currentUser.name}
                canViewAccountNumber={canViewBankAccountNumber}
                externalSubTab={activeSubTabs.purchase}
                onSubTabChange={(sub) => handleModuleSubTabChange('purchase', sub)}
                onSaveSupplier={handleSaveSupplier}
                onCreatePurchaseOrder={handleCreatePurchaseOrder}
                onUpdatePurchaseOrder={handleUpdatePurchaseOrder}
                onEnterPurchaseBill={handleEnterPurchaseBill}
                onReceivePurchaseOrder={(poId) => {
                  const po = (db.purchaseOrders || []).find((p) => p.id === poId);
                  if (po) handleReceivePurchaseOrder(po);
                }}
                onAddPurchaseReturn={handleAddPurchaseReturn}
                onRecordSupplierPayment={handleRecordSupplierPayment}
                onRecordSupplierRefund={handleRecordSupplierRefund}
                onAddExpense={handleAddExpense}
                onAddGLAccount={handleAddGLAccount}
                onAllocateSupplierPayment={(params) =>
                  handleAllocatePayment({ ...params, direction: 'supplier' })
                }
                onReverseAllocation={handleReverseAllocation}
                tdsRates={db.tdsRates && db.tdsRates.length > 0 ? db.tdsRates : DEFAULT_NEPAL_TDS_RATES}
                onAddTdsEntry={handleAddTdsEntry}
              />
            )}

          {/* TAB 5: Warranty Management & OEM Claims */}
          {activeTab === 'warranty' && (
            <WarrantyManagement
              warrantyRecords={db.warrantyRecords || []}
              warrantyClaims={db.warrantyClaims || []}
              jobCards={db.jobCards || []}
              customers={db.customers || []}
              userRole={currentUser.role}
              externalSubTab={activeSubTabs.warranty}
              onSubTabChange={(sub) => handleModuleSubTabChange('warranty', sub)}
              onAddWarrantyRecord={handleAddWarrantyRecord}
              onCreateWarrantyClaim={handleAddWarrantyClaim}
              onUpdateWarrantyClaim={handleUpdateWarrantyClaim}
            />
          )}

          {/* TAB 7: Customer Directory & Sales Reports */}
          {activeTab === 'customers' && (
            <CustomerManagement
              customers={db.customers}
              invoices={db.invoices}
              jobCards={db.jobCards}
              gatePasses={db.gatePasses || []}
              userRole={currentUser.role}
              profile={db.profile}
              onAddCustomer={handleAddCustomer}
              onUpdateCustomer={handleUpdateCustomer}
              onViewJobCard={() => setActiveTab('jobcards')}
              externalSubTab={activeSubTabs.customers}
              onSubTabChange={(sub) => handleModuleSubTabChange('customers', sub)}
            />
          )}

          {/* TAB 8: Shared Financial Accounting Engine (Available to BOTH Non-IRD and IRD Tenants) */}
          {activeTab === 'accounting' && hasTenantModule(activeTenant, 'accounting') && (
            <AccountingReports
              invoices={db.invoices || []}
              manualInvoices={db.manualInvoices || []}
              bankReconciliations={db.bankReconciliations || []}
              financialAccounts={db.financialAccounts || []}
              cashierVouchers={db.cashierVouchers || []}
              manualSalesPayments={db.manualSalesPayments || []}
              supplierPayments={db.supplierPayments || []}
              expenses={db.expenses || []}
              cashierDayCloses={db.cashierDayCloses || []}
              canManageFinancialAccounts={canManageFinancialAccounts}
              canViewAccountNumber={canViewBankAccountNumber}
              parts={db.parts || []}
              profile={effectiveProfile}
              glAccounts={db.glAccounts || []}
              journalEntries={db.journalEntries || []}
              purchaseOrders={db.purchaseOrders || []}
              purchaseReturns={db.purchaseReturns || []}
              manualSalesReturns={db.manualSalesReturns || []}
              paymentAllocations={db.paymentAllocations || []}
              currentUserName={currentUser.name}
              isIrdMode={isIrdMode}
              onAddJournalEntry={handleAddJournalEntry}
              onAddGLAccount={handleAddGLAccount}
              onUpdatePurchaseOrder={handleUpdatePurchaseOrder}
              onVerifyAndSyncCbms={handleVerifyAndSyncCbms}
              onUpsertBankRecon={handleUpsertBankRecon}
              onSaveFinancialAccount={handleSaveFinancialAccount}
              onToggleFinancialAccountActive={handleToggleFinancialAccountActive}
              onDeleteFinancialAccount={handleDeleteFinancialAccount}
              onAddCashierVoucher={handleAddCashierVoucher}
              onCloseCashierDay={handleCloseCashierDay}
              userRole={currentUser.role}
              externalSubTab={activeSubTabs.accounting}
              onSubTabChange={(sub) => handleModuleSubTabChange('accounting', sub)}
            />
          )}

          {/* TAB 8FA: Fixed Assets (Register, Book Depreciation & Tax Depreciation Annex 5) */}
          {activeTab === 'fixed_assets' && hasTenantModule(activeTenant, 'fixed_assets') && (
            <FixedAssetsModule
              assets={db.fixedAssets || []}
              taxPoolOpenings={db.fixedAssetTaxPoolOpenings || []}
              postedDepreciationRuns={db.postedDepreciationRuns || []}
              financialAccounts={db.financialAccounts || []}
              profile={effectiveProfile}
              currentUserName={currentUser.name}
              externalSubTab={activeSubTabs.fixed_assets}
              onSubTabChange={(sub) => handleModuleSubTabChange('fixed_assets', sub)}
              onAddAsset={handleAddFixedAsset}
              onDisposeAsset={handleDisposeFixedAsset}
              onSetTaxPoolOpening={handleSetTaxPoolOpening}
              onResetTaxPoolOpening={handleResetTaxPoolOpening}
              onDeleteAsset={handleDeleteFixedAsset}
              onPostDepreciation={handlePostAnnualDepreciation}
              onUndoDepreciation={handleUndoAnnualDepreciation}
            />
          )}

          {/* TAB 8LN: Loans (EMI Amortization, Principal/Interest/TDS Split & NFRS Classification) */}
          {activeTab === 'loans' && hasTenantModule(activeTenant, 'loans') && (
            <LoansModule
              loans={db.loans || []}
              postedInterestRuns={db.postedLoanInterestRuns || []}
              financialAccounts={db.financialAccounts || []}
              profile={effectiveProfile}
              currentUserName={currentUser.name}
              externalSubTab={activeSubTabs.loans}
              onSubTabChange={(sub) => handleModuleSubTabChange('loans', sub)}
              onAddLoan={handleAddLoan}
              onRecordInstallmentPayment={handleRecordLoanInstallmentPayment}
              onDeleteLoan={handleDeleteLoan}
              onPostYearEndInterest={handlePostLoanYearEndInterest}
              onApplyRateChange={handleApplyLoanRateChange}
              onApplyExtraRepayment={handleApplyLoanExtraRepayment}
            />
          )}

          {/* TAB 8PY: Payroll & Salary TDS (Nepal FY Slabs, SSF/PF/CIT, ConnectIPS & Payslips) */}
          {activeTab === 'payroll' && hasTenantModule(activeTenant, 'payroll') && (
            <PayrollModule
              initialTab={(activeSubTabs.payroll as PayrollSubTab) || 'run'}
              workshopProfile={effectiveProfile}
              employees={db.payrollEmployees || []}
              payrollRuns={db.payrollRuns || []}
              taxSlabs={
                db.payrollTaxSlabs && db.payrollTaxSlabs.length > 0
                  ? db.payrollTaxSlabs
                  : DEFAULT_NEPAL_2083_84_TAX_SLABS
              }
              financialAccounts={db.financialAccounts || []}
              currentUserName={currentUser.name}
              onSaveEmployee={handleSavePayrollEmployee}
              onPostPayrollRun={handlePostPayrollRun}
              onSaveTaxSlabs={handleSavePayrollTaxSlabs}
            />
          )}

          {/* TAB 8TC: TDS, Schedule 13 Excise Duty & Advance Income Tax */}
          {activeTab === 'tax_compliance' && hasTenantModule(activeTenant, 'tax_compliance') && (
            <TaxComplianceModule
              initialTab={(activeSubTabs.tax_compliance as TaxComplianceSubTab) || 'tds'}
              workshopProfile={effectiveProfile}
              financialAccounts={db.financialAccounts || []}
              journalEntries={db.journalEntries || []}
              tdsRates={
                db.tdsRates && db.tdsRates.length > 0 ? db.tdsRates : DEFAULT_NEPAL_TDS_RATES
              }
              tdsEntries={db.tdsEntries || []}
              tdsDeposits={db.tdsDeposits || []}
              exciseRates={
                db.exciseRates && db.exciseRates.length > 0 ? db.exciseRates : DEFAULT_EXCISE_RATES
              }
              exciseEntries={db.exciseEntries || []}
              exciseFilings={db.exciseFilings || []}
              advanceTaxInstallments={db.advanceTaxInstallments || []}
              customerTdsCredits={db.customerTdsCredits || []}
              currentUserName={currentUser.name}
              onSaveTdsRates={handleSaveTdsRates}
              onAddTdsEntry={handleAddTdsEntry}
              onRecordTdsDeposit={handleRecordTdsDeposit}
              onSaveExciseRates={handleSaveExciseRates}
              onAddExciseEntry={handleAddExciseEntry}
              onMarkExciseFiled={handleMarkExciseFiled}
              onRecordAdvanceTax={handleRecordAdvanceTax}
              onAddCustomerTdsCredit={handleAddCustomerTdsCredit}
            />
          )}

          {/* TAB 8MF: Manufacturing (BOMs & Production Runs), Batches/Expiry (FEFO), Serial/IMEI & Barcodes */}
          {activeTab === 'manufacturing' && hasTenantModule(activeTenant, 'manufacturing') && (
            <ManufacturingBatchModule
              initialTab={(activeSubTabs.manufacturing as ManufacturingSubTab) || 'production'}
              workshopProfile={effectiveProfile}
              parts={db.parts || []}
              boms={db.boms || []}
              productionRuns={db.productionRuns || []}
              stockBatches={db.stockBatches || []}
              serialUnits={db.serialUnits || []}
              currentUserName={currentUser.name}
              onSaveBom={handleSaveBom}
              onExecuteProductionRun={handleExecuteProductionRun}
              onSaveBatch={handleSaveBatch}
              onUpdateBatch={handleUpdateBatch}
              onSaveSerialUnit={handleSaveSerialUnit}
              onBulkUpdatePartTracking={handleBulkUpdatePartTracking}
            />
          )}

          {/* TAB 8YE: Year-End Filing (Annex 13, VAT Locks, Income Tax, Opening Balances & NFRS Audit Pack) */}
          {activeTab === 'year_end_audit' && hasTenantModule(activeTenant, 'year_end_audit') && (
            <YearEndAuditModule
              initialTab={(activeSubTabs.year_end_audit as YearEndSubTab) || 'vat_filing'}
              workshopProfile={effectiveProfile}
              invoices={db.invoices || []}
              salesReturns={db.manualSalesReturns || []}
              purchaseOrders={db.purchaseOrders || []}
              purchaseReturns={db.purchaseReturns || []}
              customers={db.customers || []}
              suppliers={db.suppliers || []}
              expenses={db.expenses || []}
              journalEntries={db.journalEntries || []}
              fixedAssets={db.fixedAssets || []}
              poolOpenings={db.fixedAssetTaxPoolOpenings || []}
              loans={db.loans || []}
              financialAccounts={db.financialAccounts || []}
              advanceTaxInstallments={db.advanceTaxInstallments || []}
              customerTdsCredits={db.customerTdsCredits || []}
              vatPeriodFilings={db.vatPeriodFilings || []}
              openingBalances={db.openingBalances}
              auditReportConfig={db.auditReportConfig}
              currentUserName={currentUser.name}
              onSaveVatPeriodFiling={handleSaveVatPeriodFiling}
              onToggleVatPeriodLock={handleToggleVatPeriodLock}
              onPostJournalEntries={handlePostJournalEntries}
              onSaveOpeningBalances={handleSaveOpeningBalances}
              onSaveAuditReportConfig={handleSaveAuditReportConfig}
            />
          )}

          {/* TAB 8DC: Documents Vault & Local Auto-Backups */}
          {activeTab === 'documents' && hasTenantModule(activeTenant, 'documents') && (
            <DocumentsVaultModule
              initialView={activeSubTabs.documents === 'backups' ? 'backups' : 'vault'}
              documents={db.documents || []}
              backupSnapshots={db.autoBackupSnapshots || []}
              currentUserName={currentUser.name}
              onAddDocument={handleAddDocument}
              onUpdateDocument={handleUpdateDocument}
              onCreateManualBackup={handleCreateManualBackup}
              onExportFullBackupJson={handleExportFullBackupJson}
              onImportFullBackupJson={handleImportFullBackupJson}
            />
          )}

          {/* TAB 8R: Unified Read-Only Reports Module (Finance, Sales, Purchase, Stock, Service) */}
          {activeTab === 'reports' && (
            <ReportsModule
              dataSource={{
                tenantId: activeTenant?.id || 'local-tenant',
                isIrdMode,
                profile: effectiveProfile,
                customers: db.customers || [],
                suppliers: db.suppliers || [],
                parts: db.parts || [],
                servicePriceBook: db.servicePriceBook || [],
                bays: db.bays || [],
                technicians: db.technicians || [],
                jobCards: db.jobCards || [],
                appointments: db.appointments || [],
                invoices: db.invoices || [],
                manualInvoices: db.manualInvoices || [],
                manualSalesPayments: db.manualSalesPayments || [],
                manualSalesReturns: db.manualSalesReturns || [],
                partsQuotations: db.partsQuotations || [],
                partsSalesOrders: db.partsSalesOrders || [],
                partsSalesReturns: db.partsSalesReturns || [],
                deliveryChallans: db.deliveryChallans || [],
                purchaseOrders: db.purchaseOrders || [],
                purchaseReturns: db.purchaseReturns || [],
                expenses: db.expenses || [],
                supplierPayments: db.supplierPayments || [],
                paymentAllocations: db.paymentAllocations || [],
                financialAccounts: db.financialAccounts || [],
                glAccounts: db.glAccounts || [],
                journalEntries: db.journalEntries || [],
                vatLedger: db.vatLedger || [],
                cashierVouchers: db.cashierVouchers || [],
                cashierDayCloses: db.cashierDayCloses || [],
                bankReconciliations: db.bankReconciliations || [],
                lettersOfCredit: db.lettersOfCredit || [],
                importCostings: db.importCostings || [],
                warrantyClaims: db.warrantyClaims || [],
                insuranceClaims: db.insuranceClaims || [],
                readyNotifications: db.readyNotifications || [],
                users: db.users || [],
              }}
              currentUser={currentUser}
              userRole={currentUser.role}
              enabledCategories={getEnabledReportCategories(activeTenant)}
              activeCategory={(activeSubTabs.reports as ReportCategory) || undefined}
              onCategoryChange={(cat) => handleModuleSubTabChange('reports', cat)}
              onDrillDown={(target) => {
                const targetTab = (target.tab === 'billing' && !isIrdMode
                  ? 'sales_billing'
                  : target.tab) as TabType;
                setActiveTab(targetTab);
                if (target.subTab) {
                  handleModuleSubTabChange(targetTab, target.subTab);
                }
              }}
              onOpenLegacyModule={(tab, subTab) => {
                const targetTab = (tab === 'billing' && !isIrdMode ? 'sales_billing' : tab) as TabType;
                setActiveTab(targetTab);
                if (subTab) {
                  handleModuleSubTabChange(targetTab, subTab);
                }
              }}
              onAuditEvent={(ev) => {
                handleAppendAuditLog({
                  actorName: currentUser.name,
                  actorRole: currentUser.role,
                  module: 'Reports',
                  action: ev.action,
                  entityType: 'Report',
                  entityRef: ev.reportKey,
                  details: `${ev.action === 'REPORT_EXPORT' ? `Exported (${(ev.format || 'csv').toUpperCase()})` : 'Executed'} "${ev.reportName}" — ${ev.rowCount} rows`,
                  severity: ev.action === 'REPORT_EXPORT' ? 'Warning' : 'Info',
                });
              }}
            />
          )}

          {/* TAB 8B: Security, Audit & VAT Compliance (Shared Core Module) */}
          {activeTab === 'security_audit_vat' && hasTenantModule(activeTenant, 'security_audit_vat') && (
            <SecurityAuditVatModule
              profile={effectiveProfile}
              users={db.users || []}
              currentUser={currentUser}
              activeTenant={activeTenant}
              isIrdMode={isIrdMode}
              dbSnapshot={db}
              invoices={db.invoices || []}
              manualInvoices={db.manualInvoices || []}
              manualSalesReturns={db.manualSalesReturns || []}
              purchaseOrders={db.purchaseOrders || []}
              purchaseReturns={db.purchaseReturns || []}
              journalEntries={db.journalEntries || []}
              voucherLockConfig={db.voucherLockConfig || { auditorLocked: false }}
              auditLogs={db.tenantAuditLogs || []}
              onUpdateVoucherLockConfig={handleUpdateVoucherLockConfig}
              onAppendAuditLog={handleAppendAuditLog}
              activeSubTab={activeSubTabs.security_audit_vat}
              onSubTabChange={(sub) => handleModuleSubTabChange('security_audit_vat', sub)}
            />
          )}

          {/* TAB 8C: Trade & Reports (Shared Core Module) */}
          {activeTab === 'trade_reports' && hasTenantModule(activeTenant, 'trade_reports') && (
            <TradeReportsModule
              profile={effectiveProfile}
              isIrdMode={isIrdMode}
              postDatedCheques={db.postDatedCheques || []}
              lettersOfCredit={db.lettersOfCredit || []}
              importCostings={db.importCostings || []}
              billingTemplateConfig={
                db.billingTemplateConfig || {
                  headerTitle: effectiveProfile.name,
                  footerNote: 'Thank you for your business.',
                  showLogo: true,
                  showTerms: true,
                  termsText: 'Standard warranty terms apply.',
                  paperSize: 'A4',
                  posQuickPrintEnabled: true,
                }
              }
              partsSalesOrders={db.partsSalesOrders || []}
              purchaseOrders={db.purchaseOrders || []}
              manualInvoices={db.manualInvoices || []}
              invoices={db.invoices || []}
              onAddPdc={handleAddPdc}
              onUpdatePdcStatus={handleUpdatePdcStatus}
              onAddLc={handleAddLc}
              onAddImportCosting={handleAddImportCosting}
              onSaveBillingTemplate={handleSaveBillingTemplate}
              activeSubTab={activeSubTabs.trade_reports}
              onSubTabChange={(sub) => handleModuleSubTabChange('trade_reports', sub)}
            />
          )}

          {/* TAB 8: BI & Performance Analytics */}
          {activeTab === 'analytics' && (
            <AnalyticsDashboard
              jobCards={db.jobCards || []}
              invoices={db.invoices || []}
              parts={db.parts || []}
              technicians={db.technicians || []}
              bays={db.bays || []}
              customers={db.customers || []}
              warrantyClaims={db.warrantyClaims || []}
              profile={db.profile}
              userRole={currentUser.role}
              onNavigateTab={(tab) => setActiveTab(tab)}
              externalSubTab={activeSubTabs.analytics}
              onSubTabChange={(sub) => handleModuleSubTabChange('analytics', sub)}
            />
          )}

          {/* TAB 9: Support & Help Desk (Real-Time Synced with Developer Portal) */}
          {activeTab === 'support' && (
            <WorkshopSupportHub
              activeTenant={activeTenant}
              db={db}
              currentUser={currentUser}
              userRole={currentUser.role}
              isCloudSynced={db.isCloudSynced}
              ownerUid={activeWorkspaceOwnerUid || firebaseUser?.uid || undefined}
              externalSubTab={activeSubTabs.support}
              onSubTabChange={(sub) => handleModuleSubTabChange('support', sub)}
            />
          )}

          {/* TAB 10: Admin Master Settings (Staff, Rates, Bays, Profile, Invoice Designer) */}
          {(activeTab === 'admin_settings' || activeTab === 'admin' || activeTab === 'invoice_designer') && (
            <AdminMasterSettings
              profile={effectiveProfile}
              users={db.users || []}
              customers={db.customers || []}
              parts={db.parts || []}
              priceBook={db.servicePriceBook || db.servicePriceList || []}
              bays={db.bays || []}
              technicians={db.technicians || []}
              userRole={currentUser.role}
              currentUser={currentUser}
              externalSubTab={
                activeTab === 'invoice_designer' ? 'invoice_designer' : activeSubTabs.admin_settings
              }
              onSubTabChange={(sub) => {
                if (activeTab === 'invoice_designer') {
                  setActiveTab('admin_settings');
                }
                handleModuleSubTabChange('admin_settings', sub);
              }}
              targetOwnerUid={activeWorkspaceOwnerUid || undefined}
              onSwitchUser={handleSwitchUser}
              onUpdateProfile={handleUpdateProfile}
              onUpdateUsers={handleUpdateUsers}
              onUpdateCustomers={(customers) => updateDb({ customers })}
              onUpdateParts={(parts) => updateDb({ parts })}
              onUpdatePriceBook={(priceBook) => updateDb({ servicePriceBook: priceBook, servicePriceList: priceBook })}
              onUpdateBays={handleUpdateBays}
              onUpdateTechnicians={handleUpdateTechnicians}
              showInvoiceDesigner={hasTenantModule(activeTenant, 'invoice_designer')}
              billingTemplateConfig={db.billingTemplateConfig}
              onSaveBillingTemplateConfig={handleSaveBillingTemplateConfig}
            />
          )}
        </main>
      </div>

      {/* Native-Feel Mobile Bottom Navigation Bar */}
      <MobileBottomNav
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          setIsMobileNavOpen(false);
        }}
        onOpenMenu={() => setIsMobileNavOpen(true)}
        userRole={currentUser.role}
        activeTenant={activeTenant}
        activeJobCardsCount={activeJobCardsCount}
      />

      {/* Global Cloud Sync & Storage Management Modal */}
      {isCloudModalOpen && (
        <CloudSyncModal
          isSynced={db.isCloudSynced}
          lastSyncTime={db.lastCloudSync}
          onClose={() => setIsCloudModalOpen(false)}
          onSyncNow={handleSyncCloud}
          onResetDemo={handleResetDemo}
          onExportData={() => storage.exportBackupJson()}
          onImportData={handleImportBackup}
        />
      )}

      {/* Global Printable Nepal IRD Tax Invoice Modal (Live-Resolved with Integrated Gate Pass Footer) */}
      {(() => {
        const activePrintInvoice = printInvoice
          ? (db.invoices || []).find((i) => i.id === printInvoice.id) || printInvoice
          : null;
        if (!activePrintInvoice) return null;
        return (
          <PrintInvoiceModal
            invoice={activePrintInvoice}
            jobCard={(db.jobCards || []).find(
              jc => jc.id === activePrintInvoice.jobCardId || jc.jobCardNumber === activePrintInvoice.jobCardNumber
            )}
            gatePass={(db.gatePasses || []).find(
              gp => gp.invoiceId === activePrintInvoice.id || gp.invoiceNumber === activePrintInvoice.invoiceNumber
            )}
            profile={db.profile}
            templateConfig={db.billingTemplateConfig}
            onClose={() => setPrintInvoice(null)}
            onCreateCreditNote={handleCreateCreditNote}
            onRecordPrint={handleRecordInvoicePrint}
          />
        );
      })()}

      {/* Keyboard Shortcuts Reference Dialog */}
      <KeyboardShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
      />

      {/* Global Printable VAT-Included Estimate Bill & Gate Pass Modal (Non-IRD Mode) */}
      {printEstimateBill && (
        <PrintEstimateBillModal
          estimate={printEstimateBill}
          profile={effectiveProfile}
          onClose={() => setPrintEstimateBill(null)}
          onLogManualInvoice={() => {
            setPrintEstimateBill(null);
            setActiveTab('sales_billing');
          }}
          onMarkGatePassExited={(gatePassId) => {
            const updated = (db.gatePasses || []).map((gp) =>
              gp.id === gatePassId ? { ...gp, status: 'Exited' as const } : gp
            );
            updateDb({ gatePasses: updated });
            setPrintEstimateBill((prev) =>
              prev && prev.gatePass && prev.gatePass.id === gatePassId
                ? { ...prev, gatePass: { ...prev.gatePass, status: 'Exited' } }
                : prev
            );
          }}
        />
      )}

      {/* Global Printable Nepal Vehicle Gate Pass Modal */}
      {printGatePass && (
        <PrintGatePassModal
          gatePass={printGatePass}
          profile={effectiveProfile}
          isIrdMode={isIrdMode}
          onClose={() => setPrintGatePass(null)}
          onMarkExited={(gatePassId) => {
            const updated = (db.gatePasses || []).map(gp => gp.id === gatePassId ? { ...gp, status: 'Exited' as const, exitTimestamp: new Date().toISOString() } : gp);
            updateDb({ gatePasses: updated });
            setPrintGatePass(prev => prev && prev.id === gatePassId ? { ...prev, status: 'Exited', exitTimestamp: new Date().toISOString() } : prev);
          }}
        />
      )}

      {/* Job Card Auto-Close / Admin Re-Open Confirmation Toast */}
      {lifecycleToast && (
        <div
          className={`fixed bottom-20 lg:bottom-4 left-4 lg:left-[18.5rem] z-[60] max-w-md w-[calc(100%-2rem)] bg-white rounded-xl shadow-2xl border overflow-hidden ${
            lifecycleToast.variant === 'locked' ? 'border-amber-300' : 'border-emerald-300'
          }`}
        >
          <div
            className={`px-4 py-2.5 flex items-center justify-between text-white ${
              lifecycleToast.variant === 'locked' ? 'bg-[#2450e6]' : 'bg-[#16A34A]'
            }`}
          >
            <div className="flex items-center space-x-2">
              {lifecycleToast.variant === 'locked' ? (
                <Lock className="w-4 h-4 text-amber-300" />
              ) : (
                <Unlock className="w-4 h-4 text-white" />
              )}
              <span className="text-xs font-bold">{lifecycleToast.title}</span>
            </div>
            <button
              type="button"
              onClick={() => setLifecycleToast(null)}
              className="text-white/75 hover:text-white p-0.5 rounded"
              aria-label="Close lifecycle notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="px-4 py-3 text-xs text-[#0F172A] leading-relaxed">
            {lifecycleToast.message}
          </div>
        </div>
      )}

      {/* Non-Blocking Vehicle Ready & Pickup SMS Notification Banner */}
      {activeReadyToast && (
        <div className="fixed bottom-20 lg:bottom-4 right-4 z-[60] max-w-md w-[calc(100%-2rem)] bg-white border border-[#16A34A] rounded-xl shadow-2xl overflow-hidden">
          <div className="bg-[#2450e6] text-white px-4 py-2.5 flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <Bell className="w-4 h-4 text-white" />
              <span className="text-xs font-bold">Vehicle Ready for Pickup — SMS Alert</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveReadyToast(null)}
              className="text-white/80 hover:text-white p-0.5"
              aria-label="Close notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-3.5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-mono font-bold text-[#0F172A]">
                {activeReadyToast.vehicleReg} · {activeReadyToast.jobCardNumber}
              </span>
              <span className="text-[10px] font-mono text-[#2450e6] font-semibold">
                B.S. {activeReadyToast.bsDate}
              </span>
            </div>
            <p className="text-[11px] text-[#64748B] leading-relaxed">{activeReadyToast.message}</p>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <a
                href={`sms:${(activeReadyToast.recipientPhone || '').replace(/[^0-9+]/g, '')}?body=${encodeURIComponent(activeReadyToast.message)}`}
                className="px-3 py-1.5 bg-[#2450e6] hover:bg-[#1d42c4] text-white rounded-lg text-[11px] font-bold inline-flex items-center space-x-1.5 transition shadow-sm"
              >
                <Send className="w-3 h-3" />
                <span>SMS Customer ({activeReadyToast.recipientPhone})</span>
              </a>
              <a
                href={`https://wa.me/${(activeReadyToast.recipientPhone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(activeReadyToast.message)}`}
                target="_blank"
                rel="noreferrer"
                className="px-2.5 py-1.5 bg-[#16A34A] hover:bg-[#15803D] text-white rounded-lg text-[11px] font-bold inline-flex items-center space-x-1 transition shadow-sm"
              >
                <MessageSquare className="w-3 h-3" />
                <span>WhatsApp</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Optimistic Concurrency Conflict Resolution Modal */}
      <ConcurrencyConflictModal
        conflicts={activeConflicts}
        onReloadLatest={handleReloadAfterConflict}
        onDismiss={() => setActiveConflicts([])}
      />
      </div>
    </ConcurrencyProvider>
  );
}
