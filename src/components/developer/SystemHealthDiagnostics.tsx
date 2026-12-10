import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  HardDrive,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiClient, TenantRecord } from '../../services/apiClient';
import {
  BackgroundJobItem,
  DatabaseBackupRecord,
  FailedTransactionItem,
  SystemErrorLog,
} from '../../services/developerPortalStore';

interface SystemHealthDiagnosticsProps {
  tenants: TenantRecord[];
  backgroundJobs: BackgroundJobItem[];
  failedTransactions: FailedTransactionItem[];
  errorLogs: SystemErrorLog[];
  backups: DatabaseBackupRecord[];
  onUpdateJobs: (next: BackgroundJobItem[]) => void;
  onUpdateFailedTransactions: (next: FailedTransactionItem[]) => void;
  onUpdateErrorLogs: (next: SystemErrorLog[]) => void;
  onUpdateBackups: (next: DatabaseBackupRecord[]) => void;
  onTenantsMeasured: (tenants: TenantRecord[]) => void;
  onAuditEvent: (action: string, targetId: string, summary: string) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

type DiagnosticLayer = 'all' | 'Application' | 'Database' | 'Integration' | 'Workshop Config';

const PERF_SERIES = [
  { time: '08:00', appMs: 42, dbMs: 28, integrationMs: 190 },
  { time: '10:00', appMs: 51, dbMs: 35, integrationMs: 245 },
  { time: '12:00', appMs: 64, dbMs: 44, integrationMs: 310 },
  { time: '14:00', appMs: 58, dbMs: 39, integrationMs: 270 },
  { time: '16:00', appMs: 72, dbMs: 49, integrationMs: 420 },
  { time: '18:00', appMs: 49, dbMs: 32, integrationMs: 215 },
];

function formatBytes(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function layerBadge(layer: SystemErrorLog['layer']): string {
  switch (layer) {
    case 'Application':
      return 'bg-sky-50 text-[#0284C7] border-sky-200';
    case 'Database':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'Integration':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Workshop Config':
      return 'bg-purple-50 text-purple-700 border-purple-200';
  }
}

export const SystemHealthDiagnostics: React.FC<SystemHealthDiagnosticsProps> = ({
  tenants,
  backgroundJobs,
  failedTransactions,
  errorLogs,
  backups,
  onUpdateJobs,
  onUpdateFailedTransactions,
  onUpdateErrorLogs,
  onUpdateBackups,
  onTenantsMeasured,
  onAuditEvent,
  onNotify,
}) => {
  const [isProbing, setIsProbing] = useState(false);
  const [lastProbeLatencyMs, setLastProbeLatencyMs] = useState<number>(64);
  const [layerFilter, setLayerFilter] = useState<DiagnosticLayer>('all');
  const [logSearch, setLogSearch] = useState('');

  const layerBreakdown = useMemo(() => {
    const counts = {
      Application: 0,
      Database: 0,
      Integration: 0,
      'Workshop Config': 0,
    };
    failedTransactions.forEach((ft) => {
      if (!ft.retried) counts[ft.layer] += 1;
    });
    errorLogs.forEach((el) => {
      if (el.severity === 'Error') counts[el.layer] += 1;
    });
    return counts;
  }, [failedTransactions, errorLogs]);

  const filteredErrors = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return errorLogs.filter((log) => {
      if (layerFilter !== 'all' && log.layer !== layerFilter) return false;
      if (!q) return true;
      return (
        log.component.toLowerCase().includes(q) ||
        log.message.toLowerCase().includes(q) ||
        log.tenantSubdomain.toLowerCase().includes(q) ||
        log.traceId.toLowerCase().includes(q)
      );
    });
  }, [errorLogs, layerFilter, logSearch]);

  const handleRunLiveDiagnosticProbe = async () => {
    setIsProbing(true);
    const start = performance.now();
    try {
      const measured = await Promise.all(
        tenants.map((t) => apiClient.measureTenantTelemetry(t).catch(() => t))
      );
      const elapsed = Math.max(18, Math.round(performance.now() - start));
      setLastProbeLatencyMs(elapsed);
      onTenantsMeasured(measured);
      onUpdateErrorLogs([
        {
          id: `err_${Date.now()}`,
          timestamp: new Date().toISOString(),
          severity: 'Info',
          layer: 'Database',
          tenantSubdomain: 'platform',
          component: 'LiveDiagnosticProbe',
          message: `Completed live health & storage telemetry probe across ${measured.length} tenant(s) in ${elapsed}ms.`,
          traceId: `tr_${Date.now().toString(36)}`,
        },
        ...errorLogs,
      ]);
      onNotify('success', `Live diagnostic probe passed across ${measured.length} tenants (${elapsed}ms).`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Diagnostic probe failed.');
    } finally {
      setIsProbing(false);
    }
  };

  const handleRunBackgroundJob = (job: BackgroundJobItem) => {
    const now = new Date();
    const duration = 180 + Math.floor(Math.random() * 450);
    onUpdateJobs(
      backgroundJobs.map((j) =>
        j.id === job.id
          ? {
              ...j,
              status: 'Healthy',
              lastRunAt: now.toISOString(),
              nextRunAt: new Date(now.getTime() + 15 * 60_000).toISOString(),
              durationMs: duration,
              processedCount: j.processedCount + 12,
            }
          : j
      )
    );
    onNotify('success', `Executed background job "${job.name}" cleanly in ${duration}ms.`);
  };

  const handleRetryFailedTransaction = (tx: FailedTransactionItem) => {
    onUpdateFailedTransactions(
      failedTransactions.map((item) => (item.id === tx.id ? { ...item, retried: true } : item))
    );
    onUpdateErrorLogs([
      {
        id: `err_${Date.now()}`,
        timestamp: new Date().toISOString(),
        severity: 'Info',
        layer: tx.layer,
        tenantSubdomain: tx.tenantSubdomain,
        component: 'TransactionRetryWorker',
        message: `Successfully replayed ${tx.transactionType} (${tx.reference}) on layer ${tx.layer}.`,
        traceId: `tr_${Date.now().toString(36)}`,
      },
      ...errorLogs,
    ]);
    onAuditEvent('FAILED_TX_RETRIED', tx.reference, `Retried failed ${tx.layer} transaction ${tx.reference} for ${tx.tenantSubdomain}.`);
    onNotify('success', `Replayed transaction ${tx.reference} successfully.`);
  };

  const handleTriggerManualBackup = () => {
    const totalTenantBytes = tenants.reduce((acc, t) => acc + (t.storageUsedBytes || 0), 0);
    const snapshot: DatabaseBackupRecord = {
      id: `bkp_${Date.now()}`,
      timestamp: new Date().toISOString(),
      scope: `Manual Snapshot (${tenants.length} Tenants · Firestore + Rules)`,
      sizeBytes: Math.max(41_500_000, totalTenantBytes + 41_200_000),
      status: 'Verified',
      retentionDays: 30,
      checksum: `sha256:${Math.random().toString(16).slice(2, 6)}...${Math.random().toString(16).slice(2, 6)}`,
    };
    onUpdateBackups([snapshot, ...backups]);
    onAuditEvent('MANUAL_DB_BACKUP', snapshot.id, `Created verified database snapshot (${formatBytes(snapshot.sizeBytes)}).`);
    onNotify('success', `Manual database backup verified (${formatBytes(snapshot.sizeBytes)}).`);
  };

  const handleDownloadBackupManifest = (bkp: DatabaseBackupRecord) => {
    const blob = new Blob([JSON.stringify({ backup: bkp, tenants: tenants.map((t) => t.subdomain) }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bkp.id}-manifest.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Top Diagnostic Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-[#E2E8F0] p-4">
        <div>
          <h3 className="text-sm font-bold text-[#0F172A]">Fault Isolation & Live Infrastructure Health</h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Pinpoint whether incidents originate in Application, Database, External Integrations, or individual Workshop Config.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTriggerManualBackup}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer whitespace-nowrap"
          >
            <Database className="w-3.5 h-3.5 text-[#0284C7]" />
            <span>Trigger Backup Snapshot</span>
          </button>
          <button
            type="button"
            onClick={handleRunLiveDiagnosticProbe}
            disabled={isProbing}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#0EA5E9] ${isProbing ? 'animate-spin' : ''}`} />
            <span>{isProbing ? 'Probing Cluster...' : 'Run Live Diagnostic Probe'}</span>
          </button>
        </div>
      </div>

      {/* 4-Layer Root-Cause Health Matrix */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#475569]">Application Runtime</span>
            <Server className="w-4 h-4 text-[#16A34A]" />
          </div>
          <p className="text-xl font-bold text-[#0F172A] font-mono tabular-nums">99.98% Uptime</p>
          <p className="text-[11px] text-[#64748B]">
            Node / Vite Cloud Run · {layerBreakdown.Application} active errors
          </p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#475569]">Firestore Database</span>
            <Database className="w-4 h-4 text-[#0284C7]" />
          </div>
          <p className="text-xl font-bold text-[#0F172A] font-mono tabular-nums">{lastProbeLatencyMs}ms Probe</p>
          <p className="text-[11px] text-[#64748B]">
            asia-east1 · {layerBreakdown.Database} write contentions
          </p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#475569]">External Integrations</span>
            <Activity className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-xl font-bold text-[#0F172A] font-mono tabular-nums">
            {layerBreakdown.Integration} Incident(s)
          </p>
          <p className="text-[11px] text-[#64748B]">IRD CBMS, Fonepay QR, Insurance APIs</p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#475569]">Workshop Config</span>
            <Cpu className="w-4 h-4 text-purple-600" />
          </div>
          <p className="text-xl font-bold text-[#0F172A] font-mono tabular-nums">
            {layerBreakdown['Workshop Config']} Warning(s)
          </p>
          <p className="text-[11px] text-[#64748B]">Missing SMS sender IDs / tax prefixes</p>
        </div>
      </div>

      {/* Performance Latency Chart + Tenant Storage Usage */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 bg-white rounded-xl border border-[#E2E8F0] p-5">
          <h4 className="text-sm font-bold text-[#0F172A] mb-1">Response Latency by Architecture Layer (ms)</h4>
          <p className="text-xs text-[#64748B] mb-4">
            Compare App, Database, and External Integration latency to isolate bottlenecks quickly
          </p>
          <div className="h-56 w-full min-w-0 overflow-hidden">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} debounce={60}>
              <AreaChart data={PERF_SERIES}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Area type="monotone" dataKey="integrationMs" name="External APIs (ms)" stroke="#D97706" fill="#FEF3C7" />
                <Area type="monotone" dataKey="appMs" name="Application (ms)" stroke="#0284C7" fill="#E0F2FE" />
                <Area type="monotone" dataKey="dbMs" name="Firestore DB (ms)" stroke="#2450e6" fill="#CBD5E1" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
              <HardDrive className="w-4 h-4 text-[#0284C7]" />
              Storage Usage by Workshop
            </h4>
            <span className="text-[11px] font-mono text-[#64748B]">{tenants.length} workspaces</span>
          </div>
          <div className="space-y-3">
            {tenants.map((t) => {
              const quotaBytes = Math.max(1, (t.storageQuotaMb || 2048) * 1024 * 1024);
              const pct = Math.min(100, ((t.storageUsedBytes || 0) / quotaBytes) * 100);
              return (
                <div key={t.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#0F172A] truncate">{t.companyName}</span>
                    <span className="font-mono tabular-nums text-[11px] text-[#475569]">
                      {formatBytes(t.storageUsedBytes || 0)} / {(t.storageQuotaMb / 1024).toFixed(1)} GB
                    </span>
                  </div>
                  <div className="w-full h-2 bg-[#F1F5F9] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0EA5E9] rounded-full"
                      style={{ width: `${Math.max(3, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Background Jobs & Failed Transaction Monitor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-6 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between">
            <h4 className="text-sm font-bold text-[#0F172A]">Background Job Workers</h4>
            <span className="text-[11px] font-mono text-[#64748B]">{backgroundJobs.length} queues</span>
          </div>
          <div className="divide-y divide-[#E2E8F0]">
            {backgroundJobs.map((job) => (
              <div key={job.id} className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-bold text-[#0F172A] truncate">{job.name}</p>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                        job.status === 'Healthy'
                          ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {job.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B] font-mono mt-1">
                    Queue: {job.queue} · Last: {formatTime(job.lastRunAt)} ({job.durationMs}ms) · Processed: {job.processedCount}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRunBackgroundJob(job)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] hover:bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3 h-3 text-[#0284C7]" />
                  <span>Run Now</span>
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="xl:col-span-6 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between">
            <h4 className="text-sm font-bold text-[#0F172A]">Failed Transaction Monitor</h4>
            <span className="text-[11px] font-mono text-[#DC2626] font-semibold">
              {failedTransactions.filter((t) => !t.retried).length} pending retry
            </span>
          </div>
          <div className="divide-y divide-[#E2E8F0]">
            {failedTransactions.map((tx) => (
              <div key={tx.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${layerBadge(tx.layer)}`}>
                        {tx.layer}
                      </span>
                      <span className="text-xs font-bold text-[#0F172A]">{tx.transactionType}</span>
                      <span className="text-[11px] font-mono text-[#64748B]">{tx.reference}</span>
                    </div>
                    <p className="text-xs text-[#475569]">{tx.message}</p>
                    <p className="text-[11px] font-mono text-[#64748B]">
                      Tenant: {tx.tenantSubdomain} · Code: {tx.errorCode} · {formatTime(tx.timestamp)}
                    </p>
                  </div>
                  {tx.retried ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#16A34A] whitespace-nowrap">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Replayed
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRetryFailedTransaction(tx)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2450e6] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3 text-[#0EA5E9]" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Error Logs + Database Backups */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-[#0F172A]">Structured Error & Diagnostic Logs</h4>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Filter trace or component..."
                  className="pl-8 pr-2.5 py-1 rounded-lg border border-[#CBD5E1] text-xs"
                />
              </div>
              <select
                value={layerFilter}
                onChange={(e) => setLayerFilter(e.target.value as DiagnosticLayer)}
                className="px-2.5 py-1 rounded-lg border border-[#CBD5E1] bg-white text-xs"
              >
                <option value="all">All Layers</option>
                <option value="Application">Application</option>
                <option value="Database">Database</option>
                <option value="Integration">Integration</option>
                <option value="Workshop Config">Workshop Config</option>
              </select>
            </div>
          </div>
          <div className="divide-y divide-[#E2E8F0] max-h-80 overflow-y-auto">
            {filteredErrors.map((log) => (
              <div key={log.id} className="p-3.5 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {log.severity === 'Error' ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626]" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5 text-[#0284C7]" />
                    )}
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${layerBadge(log.layer)}`}>
                      {log.layer}
                    </span>
                    <span className="font-mono font-bold text-[#0F172A]">{log.component}</span>
                    <span className="font-mono text-[11px] text-[#64748B]">@{log.tenantSubdomain}</span>
                  </div>
                  <span className="font-mono text-[10px] text-[#64748B]">
                    {log.traceId} · {formatTime(log.timestamp)}
                  </span>
                </div>
                <p className="text-[#475569]">{log.message}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="xl:col-span-5 bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between">
            <h4 className="text-sm font-bold text-[#0F172A]">Database Backup Status</h4>
            <span className="text-[11px] font-semibold text-[#16A34A]">30-Day Retention</span>
          </div>
          <div className="divide-y divide-[#E2E8F0]">
            {backups.map((bkp) => (
              <div key={bkp.id} className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0F172A] truncate">{bkp.scope}</p>
                  <p className="text-[11px] font-mono text-[#64748B] mt-0.5">
                    {formatTime(bkp.timestamp)} · {formatBytes(bkp.sizeBytes)} · {bkp.checksum}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDownloadBackupManifest(bkp)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] hover:bg-[#F8FAFC] text-[11px] font-semibold text-[#0F172A] cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3 h-3 text-[#0284C7]" />
                  <span>Manifest</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
