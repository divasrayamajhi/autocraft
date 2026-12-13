import React, { useMemo, useState } from 'react';
import {
  Database,
  ShieldCheck,
  RefreshCw,
  RotateCcw,
  ArrowUpRight,
  CheckCircle2,
  AlertTriangle,
  History,
  Lock,
  Power,
  HardDrive,
  X,
} from 'lucide-react';
import {
  TenantBackupLog,
  TenantBackupPolicy,
  TenantBackupRecord,
  TenantBillingMigrationRecord,
  TenantModuleHistoryRecord,
} from '../../types';
import {
  apiClient,
  getTenantBillingMode,
  loadDemoTenantWorkspaceSnapshot,
  TenantRecord,
} from '../../services/apiClient';
import {
  createTenantBackup,
  deactivateTenantIrdControlled,
  listBackupLogs,
  listBillingMigrations,
  listModuleHistory,
  listTenantBackups,
  loadBackupPolicy,
  restoreTenantFromVerifiedBackup,
  saveBackupPolicy,
  upgradeTenantNonIrdToIrd,
  verifyTenantBackup,
} from '../../services/tenantBackupMigrationService';
import { storage } from '../../services/storageService';

interface TenantBackupMigrationPanelProps {
  tenants: TenantRecord[];
  developerEmail: string;
  onRefreshTenants: () => Promise<void> | void;
}

export const TenantBackupMigrationPanel: React.FC<TenantBackupMigrationPanelProps> = ({
  tenants,
  developerEmail,
  onRefreshTenants,
}) => {
  const [selectedTenantId, setSelectedTenantId] = useState<string>(tenants[0]?.id || '');
  const [policy, setPolicy] = useState<TenantBackupPolicy>(() => loadBackupPolicy());
  const [backups, setBackups] = useState<TenantBackupRecord[]>(() => listTenantBackups());
  const [backupLogs, setBackupLogs] = useState<TenantBackupLog[]>(() => listBackupLogs());
  const [migrations, setMigrations] = useState<TenantBillingMigrationRecord[]>(() => listBillingMigrations());
  const [moduleHistory, setModuleHistory] = useState<TenantModuleHistoryRecord[]>(() => listModuleHistory());

  // IRD Upgrade Wizard state
  const [irdPan, setIrdPan] = useState('302849182');
  const [irdPrefix, setIrdPrefix] = useState('TAX');
  const [irdStartSeq, setIrdStartSeq] = useState('1');
  const [simulateFailure, setSimulateFailure] = useState(false);

  // Restore Confirmation Modal state
  const [restoreTarget, setRestoreTarget] = useState<TenantBackupRecord | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null);

  const selectedTenant = useMemo(
    () => tenants.find((t) => t.id === selectedTenantId) || tenants[0] || null,
    [tenants, selectedTenantId]
  );

  const reloadVaultState = () => {
    setBackups(listTenantBackups());
    setBackupLogs(listBackupLogs());
    setMigrations(listBillingMigrations());
    setModuleHistory(listModuleHistory());
  };

  const handleSavePolicy = (next: TenantBackupPolicy) => {
    setPolicy(saveBackupPolicy(next));
    setBanner({ type: 'success', text: 'Automatic tenant backup policy updated.' });
  };

  const handleCreateManualBackup = async () => {
    if (!selectedTenant) return;
    setBusy(true);
    setBanner(null);
    try {
      const dbSnap = loadDemoTenantWorkspaceSnapshot(selectedTenant.subdomain) || storage.getDatabase();
      const bkp = await createTenantBackup({
        tenant: selectedTenant,
        databaseSnapshot: dbSnap,
        backupType: 'manual',
        createdBy: developerEmail,
        notes: 'Manual encrypted backup triggered from Developer Portal → Backup & Migration',
      });
      reloadVaultState();
      setBanner({
        type: 'success',
        text: `Encrypted backup ${bkp.id} created & SHA-256 verified for ${selectedTenant.companyName} (${(bkp.sizeBytes / 1024).toFixed(1)} KB, AES-256-GCM).`,
      });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Manual backup failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyBackup = async (record: TenantBackupRecord) => {
    setBusy(true);
    try {
      const res = await verifyTenantBackup(
        record.tenantId,
        record.tenantSubdomain,
        record.id,
        developerEmail
      );
      reloadVaultState();
      setBanner({
        type: res.valid ? 'success' : 'error',
        text: res.valid
          ? `Backup ${record.id} passed AES-256-GCM decryption & SHA-256 integrity verification.`
          : `Integrity check failed for ${record.id}: ${res.error || 'Corrupted'}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteRestore = async () => {
    if (!restoreTarget) return;
    if (restoreConfirmText.trim().toUpperCase() !== restoreTarget.tenantSubdomain.toUpperCase()) {
      setBanner({
        type: 'error',
        text: `Please type "${restoreTarget.tenantSubdomain.toUpperCase()}" to confirm restore.`,
      });
      return;
    }

    setBusy(true);
    try {
      const res = await restoreTenantFromVerifiedBackup({
        requestTenantId: restoreTarget.tenantId,
        requestTenantSubdomain: restoreTarget.tenantSubdomain,
        backupId: restoreTarget.id,
        actorEmail: developerEmail,
      });

      if (res.success && res.restoredModules) {
        const tenantObj = tenants.find((t) => t.id === restoreTarget.tenantId);
        if (tenantObj) {
          await apiClient.updateTenantAsDeveloper(tenantObj.subdomain, { enabledModules: res.restoredModules });
        }
        await onRefreshTenants();
      }

      reloadVaultState();
      setRestoreTarget(null);
      setRestoreConfirmText('');
      setBanner({
        type: res.success ? 'success' : 'error',
        text: res.success
          ? `Tenant ${restoreTarget.tenantName} cleanly restored from verified backup ${restoreTarget.id}.`
          : `Restore failed: ${res.error}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpgradeToIrd = async () => {
    if (!selectedTenant) return;
    setBusy(true);
    setBanner(null);
    try {
      const dbSnap = loadDemoTenantWorkspaceSnapshot(selectedTenant.subdomain) || storage.getDatabase();
      const res = await upgradeTenantNonIrdToIrd({
        tenant: selectedTenant,
        databaseSnapshot: dbSnap,
        irdConfig: {
          panVatNumber: irdPan.trim(),
          invoicePrefix: irdPrefix.trim() || 'TAX',
          startingSequence: Number(irdStartSeq) || 1,
        },
        performedBy: developerEmail,
        simulateFailureAfterBackup: simulateFailure,
      });

      if (res.success) {
        await apiClient.updateTenantAsDeveloper(selectedTenant.subdomain, {
          enabledModules: res.updatedModules,
          panVatNumber: irdPan.trim(),
        });
        await onRefreshTenants();
        setBanner({
          type: 'success',
          text: `Zero-loss upgrade complete for ${selectedTenant.companyName}! Backup ${res.backup.id} verified, ${res.migration.preservedManualInvoicesCount} manual invoices preserved untouched, ${res.migration.preservedJournalEntriesCount} GL entries retained with zero duplicates.`,
        });
      } else {
        setBanner({
          type: 'warning',
          text: `Migration aborted (${res.error}). Status: ${res.migration.status} — ${res.migration.rollbackStatus} from verified backup ${res.backup.id}.`,
        });
      }
      reloadVaultState();
    } finally {
      setBusy(false);
    }
  };

  const handleControlledDeactivateIrd = async () => {
    if (!selectedTenant) return;
    setBusy(true);
    setBanner(null);
    try {
      const dbSnap = loadDemoTenantWorkspaceSnapshot(selectedTenant.subdomain) || storage.getDatabase();
      const res = await deactivateTenantIrdControlled({
        tenant: selectedTenant,
        databaseSnapshot: dbSnap,
        performedBy: developerEmail,
        reason: 'Controlled IRD deactivation from Developer Portal — statutory historical records preserved',
      });
      await apiClient.updateTenantAsDeveloper(selectedTenant.subdomain, { enabledModules: res.updatedModules });
      await onRefreshTenants();
      reloadVaultState();
      setBanner({
        type: 'success',
        text: `IRD module deactivated cleanly for ${selectedTenant.companyName}. Backup ${res.backup.id} stored, Financial Accounting remains active, and all ${(dbSnap.invoices || []).length} historical IRD invoices were preserved.`,
      });
    } finally {
      setBusy(false);
    }
  };

  const selectedMode = selectedTenant ? getTenantBillingMode(selectedTenant) : 'non_ird';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-[#2450e6]/10 text-[#2450e6]">
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Tenant Backup &amp; Zero-Loss Migration Center</h2>
            <p className="text-xs text-slate-500">
              Isolated AES-256-GCM encrypted backups, SHA-256 integrity checks, verified restore, and zero-loss Non-IRD ↔ IRD billing transitions
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedTenant?.id || ''}
            onChange={(e) => setSelectedTenantId(e.target.value)}
            className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.companyName} ({t.subdomain}) — {getTenantBillingMode(t) === 'ird_integrated' ? 'IRD-Integrated' : 'Non-IRD'}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy || !selectedTenant}
            onClick={handleCreateManualBackup}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#2450e6] text-white text-xs font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            <Database className="w-3.5 h-3.5" />
            Create Manual Backup
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-medium flex items-center gap-2 border ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : banner.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {banner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Top Row: Automatic Backup Policy + Non-IRD <-> IRD Upgrade & Controlled Deactivation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Automatic Backup Policy */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#2450e6]" /> Automatic Backup Policy (AES-256-GCM)
            </h3>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">
              SHA-256 VERIFIED
            </span>
          </div>
          <div className="space-y-3 text-xs">
            <label className="flex items-center justify-between p-2.5 bg-slate-50 rounded-lg border border-slate-200">
              <span className="font-medium text-slate-700">Auto-backup before Non-IRD → IRD Migration</span>
              <input
                type="checkbox"
                checked={policy.autoBackupBeforeMigration}
                onChange={(e) => handleSavePolicy({ ...policy, autoBackupBeforeMigration: e.target.checked })}
                className="accent-[#2450e6]"
              />
            </label>
            <label className="flex items-center justify-between p-2.5 bg-slate-50 rounded-lg border border-slate-200">
              <span className="font-medium text-slate-700">Auto-backup before Module Activation / Deactivation</span>
              <input
                type="checkbox"
                checked={policy.autoBackupBeforeModuleChange}
                onChange={(e) => handleSavePolicy({ ...policy, autoBackupBeforeModuleChange: e.target.checked })}
                className="accent-[#2450e6]"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Scheduled Frequency</label>
                <select
                  value={policy.scheduledFrequency}
                  onChange={(e) =>
                    handleSavePolicy({
                      ...policy,
                      scheduledFrequency: e.target.value as TenantBackupPolicy['scheduledFrequency'],
                    })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  <option value="Daily">Daily Encrypted Snapshot</option>
                  <option value="Weekly">Weekly Encrypted Snapshot</option>
                  <option value="Off">Manual &amp; Event-Triggered Only</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Retention Policy (Days)</label>
                <input
                  type="number"
                  min={7}
                  max={3650}
                  value={policy.retentionDays}
                  onChange={(e) => handleSavePolicy({ ...policy, retentionDays: Number(e.target.value) || 90 })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Zero-Loss Billing Mode Upgrade / Controlled Deactivation */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ArrowUpRight className="w-4 h-4 text-[#2450e6]" /> Billing Configuration Transition
            </h3>
            <span
              className={`px-2.5 py-0.5 rounded text-[11px] font-bold ${
                selectedMode === 'ird_integrated'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-blue-50 text-[#2450e6]'
              }`}
            >
              Current: {selectedMode === 'ird_integrated' ? 'IRD-Integrated' : 'Non-IRD'}
            </span>
          </div>

          {selectedMode === 'non_ird' ? (
            <div className="space-y-3 text-xs">
              <p className="text-slate-600">
                Upgrade <strong>{selectedTenant?.companyName}</strong> to IRD-Integrated billing with automatic encrypted backup. All historical manual invoices stay tagged as Manual (never regenerated) and all GL entries remain deduplicated.
              </p>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">9-Digit IRD PAN/VAT</label>
                  <input
                    type="text"
                    value={irdPan}
                    onChange={(e) => setIrdPan(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Invoice Prefix</label>
                  <input
                    type="text"
                    value={irdPrefix}
                    onChange={(e) => setIrdPrefix(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">Start Sequence</label>
                  <input
                    type="number"
                    min={1}
                    value={irdStartSeq}
                    onChange={(e) => setIrdStartSeq(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
                <input
                  type="checkbox"
                  checked={simulateFailure}
                  onChange={(e) => setSimulateFailure(e.target.checked)}
                />
                <span>DR Test Mode: Simulate migration failure after backup to verify automatic rollback</span>
              </label>
              <button
                type="button"
                disabled={busy || !selectedTenant}
                onClick={handleUpgradeToIrd}
                className="w-full py-2.5 bg-[#2450e6] text-white font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                Backup, Verify &amp; Upgrade Tenant to IRD-Integrated
              </button>
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <p className="text-slate-600">
                <strong>{selectedTenant?.companyName}</strong> is currently running in <strong>IRD-Integrated</strong> mode. Controlled IRD deactivation automatically creates an encrypted backup, disables new CBMS tax invoice generation, keeps Financial Accounting active, and preserves all historical IRD invoices intact.
              </p>
              <button
                type="button"
                disabled={busy || !selectedTenant}
                onClick={handleControlledDeactivateIrd}
                className="w-full py-2.5 bg-slate-800 text-white font-semibold rounded-lg hover:bg-slate-900 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Power className="w-4 h-4" />
                Controlled IRD Deactivation (Preserve Historical Statutory Records)
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Backup History & Restore Management */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Backup History &amp; Restore Management ({backups.length})</h3>
            <p className="text-xs text-slate-500">Per-tenant isolated AES-256-GCM encrypted vault with SHA-256 integrity verification</p>
          </div>
          <button
            type="button"
            onClick={reloadVaultState}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5">Backup ID</th>
                <th className="px-4 py-2.5">Tenant</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Date / Time</th>
                <th className="px-4 py-2.5">Size / SHA-256</th>
                <th className="px-4 py-2.5">Status / Verify</th>
                <th className="px-4 py-2.5">Created By</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    No tenant backups recorded yet. Trigger a manual backup or run a billing upgrade above.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{b.id}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">{b.tenantName}</div>
                      <div className="text-[10px] font-mono text-slate-500">{b.tenantId} ({b.tenantSubdomain})</div>
                    </td>
                    <td className="px-4 py-2.5 capitalize">{b.backupType.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">{b.createdAt.replace('T', ' ').slice(0, 19)}</td>
                    <td className="px-4 py-2.5">
                      <div>{(b.sizeBytes / 1024).toFixed(1)} KB</div>
                      <div className="text-[10px] font-mono text-slate-400">{b.checksumSha256.slice(0, 12)}…</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                          {b.status}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            b.verificationStatus === 'Verified'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {b.verificationStatus}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-[11px] text-slate-600">{b.createdBy}</td>
                    <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleVerifyBackup(b)}
                        className="px-2 py-1 text-[11px] font-semibold bg-blue-50 text-[#2450e6] rounded hover:bg-blue-100"
                      >
                        <ShieldCheck className="w-3 h-3 inline mr-0.5" /> Verify
                      </button>
                      {b.restoreAvailable && b.verificationStatus === 'Verified' && (
                        <button
                          type="button"
                          onClick={() => {
                            setRestoreTarget(b);
                            setRestoreConfirmText('');
                          }}
                          className="px-2 py-1 text-[11px] font-semibold bg-amber-50 text-amber-800 rounded hover:bg-amber-100"
                        >
                          <RotateCcw className="w-3 h-3 inline mr-0.5" /> Restore
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Migration History Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 flex items-center gap-2">
          <History className="w-4 h-4 text-[#2450e6]" />
          <h3 className="text-sm font-bold text-slate-900">Billing Migration &amp; Module Change History ({migrations.length} migrations / {moduleHistory.length} module events)</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5">Migration Date</th>
                <th className="px-4 py-2.5">Tenant</th>
                <th className="px-4 py-2.5">Transition</th>
                <th className="px-4 py-2.5">Backup ID</th>
                <th className="px-4 py-2.5">Preserved Records</th>
                <th className="px-4 py-2.5">Status / Rollback</th>
                <th className="px-4 py-2.5">Performed By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {migrations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    No billing configuration migrations recorded yet.
                  </td>
                </tr>
              ) : (
                migrations.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5 font-mono text-[11px]">{m.migrationDate.replace('T', ' ').slice(0, 19)}</td>
                    <td className="px-4 py-2.5 font-semibold">{m.tenantName}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px]">
                      {m.previousConfig} → <strong>{m.newConfig}</strong>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#2450e6]">{m.backupId}</td>
                    <td className="px-4 py-2.5 text-[11px] text-slate-600">
                      {m.preservedManualInvoicesCount} Manual / {m.preservedJournalEntriesCount} GL
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          m.status === 'Completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : m.status === 'Rolled Back'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {m.status} ({m.rollbackStatus})
                      </span>
                      {m.errorLogs.length > 0 && (
                        <div className="text-[10px] text-rose-600 mt-0.5">{m.errorLogs[0]}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-[11px]">{m.performedBy}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Restore Audit Log */}
      {backupLogs.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
            Recent Backup &amp; Restore Audit Trail ({backupLogs.length})
          </h3>
          <div className="space-y-1.5 max-h-48 overflow-y-auto text-[11px]">
            {backupLogs.slice(0, 20).map((log) => (
              <div key={log.id} className="flex items-center justify-between py-1 border-b border-slate-100">
                <div>
                  <span className="font-mono font-bold text-[#2450e6] mr-2">{log.action}</span>
                  <span className="text-slate-700">{log.details}</span>
                </div>
                <span className="text-slate-400 font-mono shrink-0 ml-2">
                  {log.timestamp.replace('T', ' ').slice(0, 19)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Explicit Restore Confirmation Modal */}
      {restoreTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setRestoreTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full shadow-[0_24px_64px_-16px_rgba(16,24,40,0.18)] border border-[#E8EBF0] overflow-hidden flex flex-col"
          >
            <div className="bg-white border-b border-[#ECEEF2] px-6 py-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#D97706] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold text-[#111827] tracking-tight leading-tight">
                    Confirm Verified Tenant Backup Restore
                  </h3>
                  <p className="text-xs text-[#6B7280] mt-0.5">
                    Restores snapshot records for {restoreTarget.tenantName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F8F9FB] text-[#6B7280] hover:text-[#111827] flex items-center justify-center transition cursor-pointer shrink-0"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 bg-[#F8F9FB]">
              <div className="bg-white border border-[#E8EBF0] rounded-xl p-4 text-xs text-[#374151] space-y-1.5">
                <div>
                  <strong className="text-[#111827]">Tenant:</strong> {restoreTarget.tenantName} ({restoreTarget.tenantSubdomain})
                </div>
                <div>
                  <strong className="text-[#111827]">Backup ID:</strong> <span className="font-mono text-[#2450e6]">{restoreTarget.id}</span>
                </div>
                <div>
                  <strong className="text-[#111827]">Captured:</strong> {restoreTarget.createdAt.replace('T', ' ').slice(0, 19)}
                </div>
                <div>
                  <strong className="text-[#111827]">Snapshot Contents:</strong> {restoreTarget.recordCounts.manualInvoices} Manual Invoices,{' '}
                  {restoreTarget.recordCounts.irdInvoices} IRD Invoices, {restoreTarget.recordCounts.journalEntries} GL Entries
                </div>
                <div className="break-all">
                  <strong className="text-[#111827]">SHA-256:</strong> <span className="font-mono text-[10px] text-[#6B7280]">{restoreTarget.checksumSha256}</span>
                </div>
              </div>

              <div className="bg-white border border-[#E8EBF0] rounded-xl p-4">
                <label className="block text-xs font-semibold text-[#374151] mb-1.5">
                  Type <span className="font-mono text-[#DC2626]">{restoreTarget.tenantSubdomain.toUpperCase()}</span> to execute restore:
                </label>
                <input
                  type="text"
                  value={restoreConfirmText}
                  onChange={(e) => setRestoreConfirmText(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#E5E7EB] rounded-xl font-mono uppercase text-[#111827] outline-none focus:border-[#D97706] focus:ring-2 focus:ring-[#D97706]/15 transition"
                />
              </div>
            </div>

            <div className="bg-white border-t border-[#ECEEF2] px-6 py-4 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="h-9 px-4 text-xs font-semibold text-[#374151] bg-white border border-[#E5E7EB] hover:bg-[#F8F9FB] rounded-xl transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleExecuteRestore}
                className="h-9 px-5 text-xs font-semibold bg-[#D97706] text-white rounded-xl hover:bg-[#B45309] disabled:opacity-60 shadow-xs transition cursor-pointer"
              >
                Confirm &amp; Restore Verified Backup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
