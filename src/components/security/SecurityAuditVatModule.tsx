import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Unlock,
  Database,
  FileText,
  History,
  CheckCircle2,
  AlertTriangle,
  Download,
  KeyRound,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import {
  GLJournalEntry,
  Invoice,
  ManualInvoiceRecord,
  ManualSalesReturnRecord,
  PurchaseOrder,
  PurchaseReturnRecord,
  TenantAuditLogEntry,
  TenantBackupRecord,
  UserAccount,
  VoucherLockConfig,
  WorkshopProfile,
} from '../../types';
import { TenantRecord } from '../../services/apiClient';
import { AppDatabase } from '../../services/storageService';
import {
  createTenantBackup,
  listTenantBackups,
  verifyTenantBackup,
} from '../../services/tenantBackupMigrationService';
import { computeUnifiedVatSummary, round2 } from '../../utils/accountingEngine';
import { formatDiffValue } from '../../utils/auditDiff';
import { exportTableToExcel, exportTableToHtml, exportTableToWord } from '../../utils/documentExport';

export type SecurityAuditVatSubTab =
  | 'rbac'
  | 'locks'
  | 'backups'
  | 'audit_trail'
  | 'vat_statutory';

interface SecurityAuditVatModuleProps {
  profile: WorkshopProfile;
  users: UserAccount[];
  currentUser: UserAccount;
  activeTenant?: TenantRecord | null;
  isIrdMode: boolean;
  dbSnapshot: AppDatabase;
  invoices: Invoice[];
  manualInvoices: ManualInvoiceRecord[];
  manualSalesReturns: ManualSalesReturnRecord[];
  purchaseOrders: PurchaseOrder[];
  purchaseReturns: PurchaseReturnRecord[];
  journalEntries: GLJournalEntry[];
  voucherLockConfig: VoucherLockConfig;
  auditLogs: TenantAuditLogEntry[];
  onUpdateVoucherLockConfig: (config: VoucherLockConfig) => void;
  onAppendAuditLog: (log: Omit<TenantAuditLogEntry, 'id' | 'timestamp'>) => void;
  activeSubTab?: string;
  onSubTabChange?: (subTab: string) => void;
}

const VALID_SUBTABS: SecurityAuditVatSubTab[] = [
  'rbac',
  'locks',
  'backups',
  'audit_trail',
  'vat_statutory',
];

export const SecurityAuditVatModule: React.FC<SecurityAuditVatModuleProps> = ({
  profile,
  users,
  currentUser,
  activeTenant,
  isIrdMode,
  dbSnapshot,
  invoices,
  manualInvoices,
  manualSalesReturns,
  purchaseOrders,
  purchaseReturns,
  journalEntries,
  voucherLockConfig,
  auditLogs,
  onUpdateVoucherLockConfig,
  onAppendAuditLog,
  activeSubTab,
  onSubTabChange,
}) => {
  const [internalTab, setInternalTab] = useState<SecurityAuditVatSubTab>('rbac');
  const currentTab: SecurityAuditVatSubTab =
    activeSubTab && VALID_SUBTABS.includes(activeSubTab as SecurityAuditVatSubTab)
      ? (activeSubTab as SecurityAuditVatSubTab)
      : internalTab;

  const selectTab = (tab: SecurityAuditVatSubTab) => {
    setInternalTab(tab);
    onSubTabChange?.(tab);
  };

  const safeVoucherLockConfig: VoucherLockConfig = voucherLockConfig || { auditorLocked: false };
  const safeAuditLogs = Array.isArray(auditLogs) ? auditLogs : [];
  const safeInvoices = Array.isArray(invoices) ? invoices : [];
  const safeManualInvoices = Array.isArray(manualInvoices) ? manualInvoices : [];
  const safeManualSalesReturns = Array.isArray(manualSalesReturns) ? manualSalesReturns : [];
  const safePurchaseOrders = Array.isArray(purchaseOrders) ? purchaseOrders : [];
  const safePurchaseReturns = Array.isArray(purchaseReturns) ? purchaseReturns : [];
  const safeJournalEntries = Array.isArray(journalEntries) ? journalEntries : [];
  const safeFiscalYear = profile?.fiscalYear || '2081/82';

  const [lockCutoffDate, setLockCutoffDate] = useState(safeVoucherLockConfig.voucherLockedBeforeDate || '');
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [expandedAuditIds, setExpandedAuditIds] = useState<Record<string, boolean>>({});
  const [backups, setBackups] = useState<TenantBackupRecord[]>(() =>
    listTenantBackups(activeTenant?.id)
  );

  const toggleAuditDiff = (id: string) => {
    setExpandedAuditIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const tenantId = activeTenant?.id || 'local-tenant';
  const tenantSubdomain = activeTenant?.subdomain || 'lavish';
  const tenantName = activeTenant?.companyName || profile?.name || 'Workshop Workspace';

  const vatSummary = useMemo(
    () =>
      computeUnifiedVatSummary(
        safeInvoices,
        safeManualInvoices,
        safePurchaseOrders,
        safePurchaseReturns,
        safeManualSalesReturns
      ),
    [safeInvoices, safeManualInvoices, safePurchaseOrders, safePurchaseReturns, safeManualSalesReturns]
  );

  const lockedVouchersCount = useMemo(() => {
    if (!safeVoucherLockConfig.voucherLockedBeforeDate && !safeVoucherLockConfig.auditorLocked) return 0;
    return safeJournalEntries.filter((e) => {
      if (safeVoucherLockConfig.auditorLocked) return true;
      return Boolean(
        safeVoucherLockConfig.voucherLockedBeforeDate &&
          e.date <= safeVoucherLockConfig.voucherLockedBeforeDate
      );
    }).length;
  }, [safeJournalEntries, safeVoucherLockConfig]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return safeAuditLogs;
    return safeAuditLogs.filter(
      (l) =>
        (l.actorName || '').toLowerCase().includes(q) ||
        (l.module || '').toLowerCase().includes(q) ||
        (l.action || '').toLowerCase().includes(q) ||
        (l.entityRef || '').toLowerCase().includes(q) ||
        (l.details || '').toLowerCase().includes(q)
    );
  }, [safeAuditLogs, auditSearch]);

  const handleSaveVoucherLock = () => {
    const nextConfig: VoucherLockConfig = {
      ...safeVoucherLockConfig,
      voucherLockedBeforeDate: lockCutoffDate,
    };
    onUpdateVoucherLockConfig(nextConfig);
    onAppendAuditLog({
      actorName: currentUser.name,
      actorRole: currentUser.role,
      module: 'Security, Audit & VAT',
      action: 'UPDATE_VOUCHER_LOCK',
      entityType: 'VoucherLockConfig',
      entityRef: lockCutoffDate || 'UNLOCKED',
      details: lockCutoffDate
        ? `Locked all accounting vouchers dated on or before ${lockCutoffDate}.`
        : 'Cleared voucher cutoff date lock.',
      severity: 'Warning',
    });
    setStatusBanner({
      type: 'success',
      text: lockCutoffDate
        ? `Voucher lock active: all vouchers on or before ${lockCutoffDate} are protected.`
        : 'Voucher cutoff lock cleared.',
    });
  };

  const handleToggleAuditorLock = () => {
    const nextLocked = !safeVoucherLockConfig.auditorLocked;
    const nextConfig: VoucherLockConfig = {
      ...safeVoucherLockConfig,
      auditorLocked: nextLocked,
      auditorLockedAt: nextLocked ? new Date().toISOString() : undefined,
      auditorLockedBy: nextLocked ? currentUser.name : undefined,
      fiscalYearSealed: nextLocked ? safeFiscalYear : undefined,
    };
    onUpdateVoucherLockConfig(nextConfig);
    onAppendAuditLog({
      actorName: currentUser.name,
      actorRole: currentUser.role,
      module: 'Security, Audit & VAT',
      action: nextLocked ? 'ENABLE_AUDITOR_LOCK' : 'RELEASE_AUDITOR_LOCK',
      entityType: 'FiscalPeriod',
      entityRef: safeFiscalYear,
      details: nextLocked
        ? `Statutory Auditor Lock enabled for FY ${safeFiscalYear}. Financial ledger sealed against backdated modification.`
        : `Statutory Auditor Lock released for FY ${safeFiscalYear}.`,
      severity: 'Critical',
    });
    setStatusBanner({
      type: 'success',
      text: nextLocked
        ? `Auditor Lock enabled for FY ${safeFiscalYear}.`
        : `Auditor Lock released for FY ${safeFiscalYear}.`,
    });
  };

  const handleTriggerManualBackup = async () => {
    setIsBackingUp(true);
    setStatusBanner(null);
    try {
      const record = await createTenantBackup({
        tenant: {
          id: tenantId,
          subdomain: tenantSubdomain,
          companyName: tenantName,
          enabledModules: activeTenant?.enabledModules,
        },
        databaseSnapshot: dbSnapshot,
        backupType: 'manual',
        createdBy: currentUser.email || currentUser.name,
        notes: 'Manual encrypted tenant snapshot created from Security, Audit & VAT console',
      });
      setBackups(listTenantBackups(tenantId));
      onAppendAuditLog({
        actorName: currentUser.name,
        actorRole: currentUser.role,
        module: 'Security, Audit & VAT',
        action: 'MANUAL_ENCRYPTED_BACKUP',
        entityType: 'TenantBackup',
        entityRef: record.id,
        details: `Created AES-256-GCM encrypted backup ${record.id} (${record.sizeBytes} bytes, SHA-256 ${record.checksumSha256.slice(0, 12)}...).`,
        severity: 'Info',
      });
      setStatusBanner({
        type: 'success',
        text: `Encrypted backup ${record.id} created & SHA-256 verified (${record.recordCounts.journalEntries} GL entries, ${record.recordCounts.manualInvoices + record.recordCounts.irdInvoices} invoices).`,
      });
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        text: err?.message || 'Backup creation failed.',
      });
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleVerifyBackup = async (backupId: string) => {
    const res = await verifyTenantBackup(tenantId, tenantSubdomain, backupId, currentUser.email || currentUser.name);
    setBackups(listTenantBackups(tenantId));
    setStatusBanner({
      type: res.valid ? 'success' : 'error',
      text: res.valid
        ? `Backup ${backupId} passed AES-256-GCM decryption and SHA-256 checksum verification.`
        : `Backup ${backupId} failed verification: ${res.error || 'Corrupted'}`,
    });
  };

  const handleExportVat = (format: 'word' | 'excel' | 'html') => {
    const rows: Array<Array<string | number>> = [
      ...manualInvoices.map((m) => [
        m.invoiceDate,
        m.erpSalesId,
        m.physicalInvoiceNumber,
        'Manual Invoice (Non-IRD)',
        m.customerName,
        round2(m.subtotal).toFixed(2),
        round2(m.vatAmount).toFixed(2),
        round2(m.totalAmount).toFixed(2),
      ]),
      ...invoices.map((i) => [
        (i.date || i.createdAt || '').slice(0, 10),
        i.invoiceNumber,
        i.irdSyncDetails?.cbmsAckNumber || 'Pending CBMS',
        i.type === 'Credit Note' ? 'IRD Credit Note' : 'IRD Electronic Tax Invoice',
        i.customerName,
        round2(i.taxableAmount ?? i.subTotal ?? 0).toFixed(2),
        round2(i.vatAmount ?? 0).toFixed(2),
        round2(i.grandTotal ?? 0).toFixed(2),
      ]),
    ];
    const payload = {
      title: `Statutory VAT Sales Register (FY ${safeFiscalYear})`,
      subtitle: `Configuration: ${isIrdMode ? 'IRD-Integrated (CBMS + Manual Historical)' : 'Non-IRD Manual Billing + Statutory VAT Reporting'}`,
      companyName: profile?.legalEntityName || profile?.name || 'Workshop Workspace',
      panVatNumber: profile?.panVatNumber || '',
      headers: ['Date', 'ERP Ref / Invoice #', 'Physical / CBMS Ref', 'Source Type', 'Customer', 'Taxable (NPR)', 'VAT 13% (NPR)', 'Total (NPR)'],
      rows,
    };
    const fileName = `VAT_Register_${safeFiscalYear.replace('/', '-')}`;
    if (format === 'word') exportTableToWord(payload, fileName);
    else if (format === 'excel') exportTableToExcel(payload, fileName);
    else exportTableToHtml(payload, fileName);
  };

  const tabs: Array<{ id: SecurityAuditVatSubTab; label: string; icon: React.ComponentType<any> }> = [
    { id: 'rbac', label: 'Role-Based User Rights', icon: KeyRound },
    { id: 'locks', label: 'Voucher & Auditor Locks', icon: Lock },
    { id: 'backups', label: 'Encrypted Backups', icon: HardDrive },
    { id: 'audit_trail', label: 'Entry Logs & Audit Trail', icon: History },
    { id: 'vat_statutory', label: 'VAT Registers & Statutory', icon: FileText },
  ];

  return (
    <div className="space-y-4">
      {/* Compact Active Sub-Tab Heading */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <h2 className="text-base font-bold text-slate-900 tracking-tight">
          {tabs.find((tab) => tab.id === currentTab)?.label || 'Security, Audit & VAT Compliance'}
        </h2>
        <span
          className={`inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
            isIrdMode
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-blue-50 text-[#2450e6] border-blue-200'
          }`}
        >
          {isIrdMode ? 'IRD-Integrated Tenant' : 'Non-IRD Tenant'}
        </span>
      </div>

      {statusBanner && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-medium flex items-center gap-2 border ${
            statusBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {statusBanner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* TAB 1: ROLE-BASED USER RIGHTS */}
      {currentTab === 'rbac' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">User Rights & Permission Matrix</h2>
              <p className="text-xs text-slate-500">
                Granular module access control across {users.length} active tenant staff accounts
              </p>
            </div>
            <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-1 rounded-lg">
              Tenant Scope: {tenantSubdomain}.autocraftpro.net
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">User</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-center">Masters</th>
                  <th className="px-4 py-3 font-semibold text-center">Job Cards</th>
                  <th className="px-4 py-3 font-semibold text-center">Sales/Billing</th>
                  <th className="px-4 py-3 font-semibold text-center">Inventory</th>
                  <th className="px-4 py-3 font-semibold text-center">Financials</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{u.name}</div>
                      <div className="text-[11px] text-slate-500">{u.email || u.username}</div>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-700">{u.role}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          u.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {u.isActive ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    {[
                      u.permissions?.canEditMasters,
                      u.permissions?.canEditJobCard,
                      u.permissions?.canIssueBill,
                      u.permissions?.canManageInventory,
                      u.permissions?.canViewFinancials,
                    ].map((allowed, idx) => (
                      <td key={idx} className="px-4 py-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                            allowed ? 'bg-blue-50 text-[#2450e6]' : 'bg-slate-100 text-slate-400'
                          }`}
                        >
                          {allowed ? 'GRANTED' : 'DENIED'}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: VOUCHER & AUDITOR LOCKING */}
      {currentTab === 'locks' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
            <div className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-[#2450e6]" />
              <h2 className="text-sm font-bold text-slate-900">Voucher Cutoff Locking</h2>
            </div>
            <p className="text-xs text-slate-600">
              Lock accounting vouchers posted on or before a specified cutoff date to prevent backdated edits or unauthorized alterations after monthly VAT filing.
            </p>
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">Lock Vouchers On or Before Date</label>
              <input
                type="date"
                value={lockCutoffDate}
                onChange={(e) => setLockCutoffDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-slate-500">
                Protected Vouchers: <strong className="text-slate-900">{lockedVouchersCount}</strong> of {journalEntries.length}
              </span>
              <button
                type="button"
                onClick={handleSaveVoucherLock}
                className="px-4 py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg hover:bg-blue-700"
              >
                Apply Voucher Lock
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {safeVoucherLockConfig.auditorLocked ? (
                  <Lock className="w-5 h-5 text-rose-600" />
                ) : (
                  <Unlock className="w-5 h-5 text-emerald-600" />
                )}
                <h2 className="text-sm font-bold text-slate-900">Statutory Auditor Period Seal</h2>
              </div>
              <span
                className={`px-2.5 py-1 rounded text-[11px] font-bold ${
                  safeVoucherLockConfig.auditorLocked
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-emerald-100 text-emerald-700'
                }`}
              >
                {safeVoucherLockConfig.auditorLocked ? 'SEALED BY AUDITOR' : 'OPEN FISCAL YEAR'}
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Once external statutory audit is completed for Fiscal Year <strong>{safeFiscalYear}</strong>, seal the books to freeze all historical GL, VAT, and inventory valuation entries.
            </p>
            {safeVoucherLockConfig.auditorLocked && (
              <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-xs text-rose-800">
                Sealed by <strong>{safeVoucherLockConfig.auditorLockedBy}</strong> on{' '}
                {safeVoucherLockConfig.auditorLockedAt?.slice(0, 10)} for FY {safeVoucherLockConfig.fiscalYearSealed}.
              </div>
            )}
            <button
              type="button"
              onClick={handleToggleAuditorLock}
              className={`w-full py-2.5 rounded-lg text-xs font-semibold text-white ${
                safeVoucherLockConfig.auditorLocked
                  ? 'bg-slate-700 hover:bg-slate-800'
                  : 'bg-[#2450e6] hover:bg-blue-700'
              }`}
            >
              {safeVoucherLockConfig.auditorLocked
                ? 'Release Auditor Seal (Admin Override)'
                : `Seal Fiscal Year ${safeFiscalYear} (Auditor Lock)`}
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: AUTOMATIC & MANUAL ENCRYPTED BACKUPS */}
      {currentTab === 'backups' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Tenant Encrypted Backup Vault (AES-256-GCM)</h2>
              <p className="text-xs text-slate-500">
                Automatic pre-migration/pre-module-change snapshots & on-demand encrypted backups with SHA-256 integrity checks
              </p>
            </div>
            <button
              type="button"
              disabled={isBackingUp}
              onClick={handleTriggerManualBackup}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isBackingUp ? 'animate-spin' : ''}`} />
              {isBackingUp ? 'Encrypting Snapshot...' : 'Create Manual Encrypted Backup'}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">Backup ID</th>
                  <th className="px-4 py-3 font-semibold">Trigger Type</th>
                  <th className="px-4 py-3 font-semibold">Captured At</th>
                  <th className="px-4 py-3 font-semibold">Size / Encryption</th>
                  <th className="px-4 py-3 font-semibold">Records</th>
                  <th className="px-4 py-3 font-semibold">Verification</th>
                  <th className="px-4 py-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {backups.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No tenant backups recorded yet. Click "Create Manual Encrypted Backup" to capture your first AES-256-GCM snapshot.
                    </td>
                  </tr>
                ) : (
                  backups.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">{b.id}</td>
                      <td className="px-4 py-3 capitalize">{b.backupType.replace(/_/g, ' ')}</td>
                      <td className="px-4 py-3 text-slate-600">{b.createdAt.replace('T', ' ').slice(0, 19)}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{(b.sizeBytes / 1024).toFixed(1)} KB</div>
                        <div className="text-[10px] text-slate-500">{b.encryptionAlgorithm} • {b.checksumSha256.slice(0, 10)}…</div>
                      </td>
                      <td className="px-4 py-3 text-[11px] text-slate-600">
                        {b.recordCounts.manualInvoices} Manual / {b.recordCounts.irdInvoices} IRD / {b.recordCounts.journalEntries} GL
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                            b.verificationStatus === 'Verified'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {b.verificationStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleVerifyBackup(b.id)}
                          className="px-2.5 py-1 text-[11px] font-semibold text-[#2450e6] bg-blue-50 hover:bg-blue-100 rounded-md"
                        >
                          Verify SHA-256
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: ENTRY LOGS & AUDIT TRAIL */}
      {currentTab === 'audit_trail' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Immutable Entry Logs & Audit Trail</h2>
              <p className="text-xs text-slate-500">
                Chronological trace of financial postings, voucher locks, module changes, and backup operations
              </p>
            </div>
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter actor, module, or reference..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-full sm:w-64"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Actor</th>
                  <th className="px-4 py-3 font-semibold">Module / Action</th>
                  <th className="px-4 py-3 font-semibold">Reference</th>
                  <th className="px-4 py-3 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Audit trail is active. Actions such as voucher locks, backups, and accounting postings appear here automatically.
                    </td>
                  </tr>
                ) : (
                  filteredAuditLogs.map((log) => {
                    const hasDiff = Array.isArray(log.changedFields) && log.changedFields.length > 0;
                    const isExpanded = Boolean(expandedAuditIds[log.id]);
                    return (
                      <React.Fragment key={log.id}>
                        <tr className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                            {log.timestamp.replace('T', ' ').slice(0, 19)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-800">{log.actorName}</div>
                            <div className="text-[10px] text-slate-500">{log.actorRole}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-800">{log.module}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] font-mono text-[#2450e6]">{log.action}</span>
                              {log.conflictDetected && (
                                <span className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                                  Conflict Blocked
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[11px]">{log.entityRef}</td>
                          <td className="px-4 py-3 text-slate-600">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <span>{log.details}</span>
                              {hasDiff && (
                                <button
                                  type="button"
                                  onClick={() => toggleAuditDiff(log.id)}
                                  className="shrink-0 rounded-md border border-[#E8EBF0] bg-[#F8F9FB] px-2 py-0.5 text-[10px] font-semibold text-[#2450e6] transition hover:bg-indigo-50"
                                >
                                  {isExpanded
                                    ? 'Hide Diff'
                                    : `View Diff (${log.changedFields!.length})`}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {hasDiff && isExpanded && (
                          <tr className="bg-[#F8F9FB]">
                            <td colSpan={5} className="px-4 py-3">
                              <div className="rounded-lg border border-[#E8EBF0] bg-white p-3">
                                <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                  Recorded Field Changes (Before → After)
                                </div>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                  {log.changedFields!.map((field) => (
                                    <div
                                      key={field}
                                      className="rounded-md border border-[#E8EBF0] bg-[#F8F9FB] px-2.5 py-1.5 text-[11px]"
                                    >
                                      <div className="font-mono text-[10px] font-semibold text-slate-500">
                                        {field}
                                      </div>
                                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 line-through">
                                          {formatDiffValue(log.beforeSnapshot?.[field])}
                                        </span>
                                        <span className="text-slate-400">→</span>
                                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700">
                                          {formatDiffValue(log.afterSnapshot?.[field])}
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: VAT REGISTERS & STATUTORY REPORTS (WORKS FOR BOTH NON-IRD & IRD TENANTS) */}
      {currentTab === 'vat_statutory' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">Total Taxable Sales</div>
              <div className="text-xl font-bold text-slate-900 mt-1">
                NPR {vatSummary.totalSalesTaxable.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Manual: NPR {vatSummary.manualSalesTaxable.toLocaleString()} • IRD: NPR {vatSummary.irdSalesTaxable.toLocaleString()}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">Output VAT (13%)</div>
              <div className="text-xl font-bold text-[#2450e6] mt-1">
                NPR {vatSummary.totalOutputVat.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">Combined Sales Output Liability</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">Input VAT Credit (13%)</div>
              <div className="text-xl font-bold text-emerald-700 mt-1">
                NPR {vatSummary.totalInputVat.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Purchases: NPR {vatSummary.totalPurchaseTaxable.toLocaleString()}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">Net VAT Payable / (Credit)</div>
              <div className="text-xl font-bold text-slate-900 mt-1">
                NPR {vatSummary.netVatPayable.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {vatSummary.netVatPayable >= 0 ? 'Payable to IRD Nepal' : 'Carry-Forward Input Credit'}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Statutory VAT Sales & Purchase Register</h2>
                <p className="text-xs text-slate-500">
                  Unified statutory VAT register preserving clear distinction between Manual Invoice Records and IRD Electronic Tax Invoices
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExportVat('excel')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white text-xs font-semibold rounded-lg hover:bg-emerald-700"
                >
                  <Download className="w-3.5 h-3.5" /> Excel
                </button>
                <button
                  type="button"
                  onClick={() => handleExportVat('word')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2450e6] text-white text-xs font-semibold rounded-lg hover:bg-blue-700"
                >
                  <Download className="w-3.5 h-3.5" /> Word
                </button>
                <button
                  type="button"
                  onClick={() => handleExportVat('html')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-700 text-white text-xs font-semibold rounded-lg hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" /> HTML
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Document #</th>
                    <th className="px-4 py-3 font-semibold">Source Type</th>
                    <th className="px-4 py-3 font-semibold">Party Name</th>
                    <th className="px-4 py-3 font-semibold text-right">Taxable</th>
                    <th className="px-4 py-3 font-semibold text-right">VAT (13%)</th>
                    <th className="px-4 py-3 font-semibold text-right">Gross Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {manualInvoices.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">{m.invoiceDate}</td>
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                        {m.erpSalesId} <span className="text-slate-400">(#{m.physicalInvoiceNumber})</span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-[#2450e6] text-[10px] font-bold">
                          MANUAL INVOICE
                        </span>
                      </td>
                      <td className="px-4 py-2.5">{m.customerName}</td>
                      <td className="px-4 py-2.5 text-right">{round2(m.subtotal).toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right">{round2(m.vatAmount).toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{round2(m.totalAmount).toLocaleString()}</td>
                    </tr>
                  ))}
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">{(inv.date || inv.createdAt || '').slice(0, 10)}</td>
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{inv.invoiceNumber}</td>
                      <td className="px-4 py-2.5">
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                          {inv.type === 'Credit Note' ? 'IRD CREDIT NOTE' : 'IRD TAX INVOICE'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">{inv.customerName}</td>
                      <td className="px-4 py-2.5 text-right">
                        {round2(inv.taxableAmount ?? inv.subTotal ?? 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right">{round2(inv.vatAmount ?? 0).toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{round2(inv.grandTotal ?? 0).toLocaleString()}</td>
                    </tr>
                  ))}
                  {manualInvoices.length === 0 && invoices.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        No sales VAT transactions recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
