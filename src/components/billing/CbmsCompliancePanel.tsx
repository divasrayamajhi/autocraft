import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
  Server,
  FileCode2,
  X,
  Send,
  RotateCcw,
  FileText,
  Clock,
} from 'lucide-react';
import { CbmsSubmissionLog, Invoice, WorkshopProfile } from '../../types';
import {
  formatAccountingNPR,
  isCreditNoteInvoice,
  isInvoiceSyncedToCbms,
  round2,
} from '../../utils/accountingEngine';
import {
  buildIrdCbmsPayload,
  fetchIrdCbmsGatewayConfig,
  IrdCbmsGatewayConfig,
  transmitDocumentToIrdCbms,
} from '../../services/irdCbmsService';

interface CbmsCompliancePanelProps {
  profile?: WorkshopProfile;
  invoices: Invoice[];
  cbmsLogs: CbmsSubmissionLog[];
  onVerifyAndSyncInvoice?: (inv: Invoice, log: CbmsSubmissionLog) => void;
}

type CbmsFilterTab = 'all' | 'bills' | 'returns' | 'retry';

export const CbmsCompliancePanel: React.FC<CbmsCompliancePanelProps> = ({
  profile,
  invoices,
  cbmsLogs,
  onVerifyAndSyncInvoice,
}) => {
  const [banner, setBanner] = useState<{ tone: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [batchSyncing, setBatchSyncing] = useState(false);
  const [filterTab, setFilterTab] = useState<CbmsFilterTab>('all');
  const [environment, setEnvironment] = useState<'uat' | 'production'>(
    profile?.irdCbmsEnvironment || 'uat'
  );
  const [gatewayConfig, setGatewayConfig] = useState<IrdCbmsGatewayConfig | null>(null);
  const [inspectInvoice, setInspectInvoice] = useState<Invoice | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetchIrdCbmsGatewayConfig().then((cfg) => {
      if (!active) return;
      setGatewayConfig(cfg);
      if (!profile?.irdCbmsEnvironment) {
        setEnvironment(cfg.environment);
      }
    });
    return () => {
      active = false;
    };
  }, [profile?.irdCbmsEnvironment]);

  const stats = useMemo(() => {
    let syncedBills = 0;
    let totalBills = 0;
    let syncedReturns = 0;
    let totalReturns = 0;
    let pendingCount = 0;
    let totalOutputVat = 0;

    invoices.forEach((inv) => {
      const isCN = isCreditNoteInvoice(inv);
      const synced = isInvoiceSyncedToCbms(inv);
      if (isCN) {
        totalReturns += 1;
        if (synced) syncedReturns += 1;
      } else {
        totalBills += 1;
        if (synced) syncedBills += 1;
      }
      if (!synced) pendingCount += 1;
      totalOutputVat = round2(totalOutputVat + Number(inv.vatAmount ?? inv.totalVatAmount ?? 0));
    });

    const failedLogs = cbmsLogs.filter((l) => l.status === 'Failed' || l.status === 'Pending Retry').length;
    return {
      syncedBills,
      totalBills,
      syncedReturns,
      totalReturns,
      syncedTotal: syncedBills + syncedReturns,
      pendingCount,
      failedLogs,
      totalOutputVat,
    };
  }, [invoices, cbmsLogs]);

  const filteredDocuments = useMemo(() => {
    return invoices.filter((inv) => {
      const isCN = isCreditNoteInvoice(inv);
      const synced = isInvoiceSyncedToCbms(inv);
      if (filterTab === 'bills') return !isCN;
      if (filterTab === 'returns') return isCN;
      if (filterTab === 'retry') return !synced || inv.cbmsStatus === 'Failed' || inv.cbmsStatus === 'Pending';
      return true;
    });
  }, [invoices, filterTab]);

  const handleSyncInvoice = async (inv: Invoice) => {
    if (!onVerifyAndSyncInvoice || syncingId) return;
    setSyncingId(inv.id);
    setBanner(null);
    try {
      const outcome = await transmitDocumentToIrdCbms(inv, profile, environment);
      onVerifyAndSyncInvoice(outcome.updatedInvoice, outcome.log);
      if (outcome.success) {
        setBanner({
          tone: outcome.mode === 'uat_validation' ? 'warning' : 'success',
          text: `${inv.invoiceNumber} (${outcome.endpoint}) — ${outcome.log.message}`,
        });
      } else {
        setBanner({
          tone: 'error',
          text: `${inv.invoiceNumber} (${outcome.endpoint}) — ${outcome.log.message}`,
        });
      }
    } finally {
      setSyncingId(null);
    }
  };

  const handleSyncAllPending = async () => {
    if (!onVerifyAndSyncInvoice || batchSyncing) return;
    const pendingList = invoices.filter((inv) => !isInvoiceSyncedToCbms(inv));
    if (pendingList.length === 0) {
      setBanner({ tone: 'success', text: 'All Tax Invoices and Sales Return Credit Notes are already synced to IRD CBMS.' });
      return;
    }
    setBatchSyncing(true);
    let okCount = 0;
    let failCount = 0;
    for (const inv of pendingList.slice(0, 25)) {
      setSyncingId(inv.id);
      const outcome = await transmitDocumentToIrdCbms(inv, profile, environment);
      onVerifyAndSyncInvoice(outcome.updatedInvoice, outcome.log);
      if (outcome.success) okCount += 1;
      else failCount += 1;
    }
    setSyncingId(null);
    setBatchSyncing(false);
    setBanner({
      tone: failCount > 0 ? 'warning' : 'success',
      text: `Batch CBMS sync finished: ${okCount} accepted, ${failCount} queued/failed${pendingList.length > 25 ? ' (first 25 processed)' : ''}.`,
    });
  };

  const inspectedPayload = useMemo(() => {
    if (!inspectInvoice) return null;
    return buildIrdCbmsPayload(inspectInvoice, profile, environment);
  }, [inspectInvoice, profile, environment]);

  const activeEndpointUrl =
    environment === 'production'
      ? 'https://cbms.ird.gov.np/api/{bill|billreturn}'
      : 'https://cbapi.ird.gov.np/api/{bill|billreturn}';

  return (
    <div className="space-y-5">
      {/* Gateway Configuration & Mode Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#EEF2FF] text-[#2450e6] flex items-center justify-center shrink-0">
            <Server className="w-4 h-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900">Nepal IRD CBMS Real-Time API Gateway</h3>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  gatewayConfig?.credentialsConfigured
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                {gatewayConfig?.credentialsConfigured
                  ? `Live Server Credentials (${environment.toUpperCase()})`
                  : 'UAT Schema Validation Mode (Set IRD_CBMS_USERNAME / PASSWORD on Server)'}
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  isOnline
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {isOnline ? 'Online · Auto-Sync Active' : 'Offline · Queueing Bills'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
              Proxy: /api/ird/cbms/* &rarr; {activeEndpointUrl} &middot; Seller PAN {profile?.panVatNumber || '302849182'} &middot; Real-time on issue + automatic offline retry
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setEnvironment('uat')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                environment === 'uat'
                  ? 'bg-[#2450e6] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              IRD UAT
            </button>
            <button
              type="button"
              onClick={() => setEnvironment('production')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                environment === 'production'
                  ? 'bg-[#2450e6] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              IRD Production
            </button>
          </div>

          <button
            type="button"
            disabled={batchSyncing || stats.pendingCount === 0}
            onClick={handleSyncAllPending}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] disabled:opacity-50 text-white text-xs font-semibold transition-colors"
          >
            <Send className={`w-3.5 h-3.5 ${batchSyncing ? 'animate-pulse' : ''}`} />
            {batchSyncing ? 'Syncing Queue...' : `Sync Pending (${stats.pendingCount})`}
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Tax Invoices (/api/bill)</div>
          <div className="text-xl font-bold text-emerald-700 mt-1">
            {stats.syncedBills} / {stats.totalBills}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Real-Time Sales Sync</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Sales Returns (/api/billreturn)</div>
          <div className="text-xl font-bold text-[#2450e6] mt-1">
            {stats.syncedReturns} / {stats.totalReturns}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Credit Notes &amp; Reversals</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Pending / Retry Queue</div>
          <div className="text-xl font-bold text-amber-600 mt-1">{stats.pendingCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{stats.failedLogs} logged retry event(s)</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Net Output VAT Declared</div>
          <div className="text-xl font-bold text-slate-900 mt-1 font-mono">
            {formatAccountingNPR(stats.totalOutputVat)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Reconciled to GL 2020</div>
        </div>
      </div>

      {banner && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 border ${
            banner.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : banner.tone === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.tone === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            {banner.text}
          </span>
          <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Document Verification & Real-Time Transmission Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#2450e6]" />
            <h3 className="text-sm font-bold text-slate-900">
              IRD CBMS Document Synchronization ({filteredDocuments.length})
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'all', label: `All (${invoices.length})`, icon: ShieldCheck },
                { id: 'bills', label: `Tax Invoices (${stats.totalBills})`, icon: FileText },
                { id: 'returns', label: `Sales Returns (${stats.totalReturns})`, icon: RotateCcw },
                { id: 'retry', label: `Pending / Retry (${stats.pendingCount})`, icon: Clock },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold transition-colors ${
                    filterTab === tab.id
                      ? 'bg-[#2450e6] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5">Document #</th>
                <th className="px-4 py-2.5">Endpoint</th>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Customer / Ref</th>
                <th className="px-4 py-2.5 text-right">Total (NPR)</th>
                <th className="px-4 py-2.5">CBMS Ack</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDocuments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    No documents in this CBMS queue view.
                  </td>
                </tr>
              ) : (
                filteredDocuments.slice(0, 50).map((inv) => {
                  const synced = isInvoiceSyncedToCbms(inv);
                  const isCN = isCreditNoteInvoice(inv);
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                        <div>{inv.invoiceNumber}</div>
                        <div className="text-[10px] font-normal text-slate-500">
                          {isCN ? 'Credit Note (Sales Return)' : 'Tax Invoice'}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                            isCN
                              ? 'bg-purple-50 text-purple-700 border border-purple-200'
                              : 'bg-[#EEF2FF] text-[#2450e6] border border-[#C7D2FE]'
                          }`}
                        >
                          {isCN ? '/api/billreturn' : '/api/bill'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">
                        {(inv.date || inv.createdAt || '').slice(0, 10)}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-800">{inv.customerName}</div>
                        {isCN && inv.originalInvoiceNumber && (
                          <div className="text-[10px] text-slate-500 font-mono">
                            Ref Inv: {inv.originalInvoiceNumber}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold">
                        {formatAccountingNPR(inv.grandTotal)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                        {inv.irdSyncDetails?.cbmsAckNumber || inv.irdCompliance?.irdAcknowledgementCode || '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            synced
                              ? 'bg-emerald-50 text-emerald-700'
                              : inv.cbmsStatus === 'Failed'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {synced
                            ? 'CBMS SYNCED'
                            : inv.cbmsStatus === 'Failed'
                            ? 'FAILED - RETRY'
                            : 'PENDING SYNC'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setInspectInvoice(inv)}
                            title="Inspect official Nepal IRD CBMS JSON payload"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-[11px] font-semibold"
                          >
                            <FileCode2 className="w-3 h-3" />
                            JSON
                          </button>
                          <button
                            type="button"
                            disabled={syncingId === inv.id || batchSyncing}
                            onClick={() => handleSyncInvoice(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EEF2FF] text-[#2450e6] hover:bg-blue-100 disabled:opacity-50 text-[11px] font-semibold"
                          >
                            <RefreshCw className={`w-3 h-3 ${syncingId === inv.id ? 'animate-spin' : ''}`} />
                            {synced ? 'Re-Verify' : isCN ? 'Sync Return' : 'Sync Bill'}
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

      {/* CBMS Submission History & Error Logs */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            CBMS Transmission Audit Log ({cbmsLogs.length})
          </h3>
          <span className="text-[11px] text-slate-500">HTTP status, IRD code &amp; payload summary</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Document #</th>
                <th className="px-4 py-2.5">Endpoint / Env</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Ack / IRD Response</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cbmsLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    Click &ldquo;Sync Bill&rdquo; or &ldquo;Sync Return&rdquo; above to transmit to the Nepal IRD CBMS API proxy and record an immutable log.
                  </td>
                </tr>
              ) : (
                cbmsLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2 font-mono text-[11px] text-slate-500">
                      {l.timestamp.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="px-4 py-2 font-mono font-semibold">
                      <div>{l.invoiceNumber}</div>
                      <div className="text-[10px] font-normal text-slate-500">{l.documentType}</div>
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-slate-600">
                      <div>{l.endpoint || (l.documentType === 'Credit Note' ? '/api/billreturn' : '/api/bill')}</div>
                      <div className="text-[10px] uppercase text-slate-400">
                        {l.environment || 'uat'} &middot; HTTP {l.httpStatus || 200}
                      </div>
                    </td>
                    <td className="px-4 py-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                          l.status === 'Success'
                            ? 'bg-emerald-50 text-emerald-700'
                            : l.status === 'Pending Retry'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {l.status === 'Success' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        {l.status}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-slate-600">
                      <div>
                        {l.cbmsAckNumber ? `[${l.cbmsAckNumber}] ` : ''}
                        {l.message}
                      </div>
                      {l.requestPayloadSummary && (
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                          {l.requestPayloadSummary}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inspect Official IRD CBMS JSON Payload Modal */}
      {inspectInvoice && inspectedPayload && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Official IRD CBMS JSON Payload &mdash; {inspectInvoice.invoiceNumber}
                </h4>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  POST {inspectedPayload.endpoint} ({environment.toUpperCase()}) &middot; credentials injected strictly on server
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectInvoice(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 bg-slate-950 text-slate-100 overflow-x-auto max-h-[60vh]">
              <pre className="text-xs font-mono leading-relaxed">
                {JSON.stringify(
                  {
                    username: '<SERVER_ENV:IRD_CBMS_USERNAME>',
                    password: '<SERVER_ENV:IRD_CBMS_PASSWORD>',
                    ...inspectedPayload.payload,
                  },
                  null,
                  2
                )}
              </pre>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setInspectInvoice(null)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = inspectInvoice;
                  setInspectInvoice(null);
                  handleSyncInvoice(target);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#2450e6] hover:bg-[#1d42c4] text-white text-xs font-semibold"
              >
                <Send className="w-3.5 h-3.5" />
                Transmit Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
